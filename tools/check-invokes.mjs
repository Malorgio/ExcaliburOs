// Confere se cada invoke('cmd', { args }) do frontend bate com a assinatura do #[tauri::command] em Rust
// (nomes em camelCase, argumentos obrigatórios presentes, sem argumentos desconhecidos).
// Uso: node tools/check-invokes.mjs   (sai com código 1 se houver divergência)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const walk = (d, ext) => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? walk(p, ext) : p.endsWith(ext) ? [p] : [];
});
const camel = (s) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
const INJECTED = /^(AppHandle|tauri::AppHandle|State<|tauri::State|Window|tauri::Window|Webview|tauri::Webview|tauri::ipc::Request|Request<)/; // Request = corpo binário (não é argumento JSON)

// --- Rust: nome do comando -> { required:Set, optional:Set }
const cmds = new Map();
for (const f of walk(join(root, 'src-tauri/src'), '.rs')) {
  const src = readFileSync(f, 'utf8');
  const re = /#\[tauri::command(?:\(async\))?\]\s*pub (?:async )?fn (\w+)\s*(?:<[^>]*>)?\(([^)]*)\)/g;
  for (const m of src.matchAll(re)) {
    const required = new Set(), optional = new Set();
    for (const raw of m[2].split(/,(?![^<]*>)/)) {
      const p = raw.trim().replace(/^mut\s+/, '');
      if (!p) continue;
      const [name, ...ty] = p.split(':');
      const type = ty.join(':').trim();
      if (INJECTED.test(type)) continue;
      (type.startsWith('Option<') ? optional : required).add(camel(name.trim()));
    }
    cmds.set(m[1], { required, optional, file: f.replace(root, '') });
  }
  // comandos gerados por macro local: cmd!(nome(arg: Tipo, ...) -> Retorno => ...)
  for (const m of src.matchAll(/\bcmd!\(\s*(\w+)\(([^)]*)\)/g)) {
    const required = new Set(), optional = new Set();
    for (const raw of m[2].split(/,(?![^<]*>)/)) {
      const p = raw.trim(); if (!p) continue;
      const [name, ...ty] = p.split(':');
      (ty.join(':').trim().startsWith('Option<') ? optional : required).add(camel(name.trim()));
    }
    cmds.set(m[1], { required, optional, file: f.replace(root, '') });
  }
}

/** Extrai o objeto literal que começa em src[i] === '{' (respeita aninhamento, strings e templates). */
function objectAt(src, i) {
  let depth = 0, q = null;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (q) { if (c === '\\') { j++; continue; } if (c === q) q = null; else if (q === '`' && c === '$' && src[j + 1] === '{') { const end = objectAt(src, j + 1); j = j + end.length; } continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return src.slice(i, j + 1);
  }
  return src.slice(i);
}
/** Chaves de primeiro nível de um objeto literal (ignora o conteúdo aninhado). */
function topKeys(obj) {
  const inner = obj.slice(1, -1);
  let depth = 0, q = null, cur = '';
  const parts = [];
  for (let j = 0; j < inner.length; j++) {
    const c = inner[j];
    if (q) { cur += c; if (c === '\\') { cur += inner[++j] ?? ''; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; cur += c; continue; }
    if ('{[('.includes(c)) depth++;
    if ('}])'.includes(c)) depth--;
    if (c === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += c;
  }
  parts.push(cur);
  return parts.map((p) => p.trim()).filter(Boolean).map((p) => (p.startsWith('...') ? '...' : p.match(/^([A-Za-z_$][\w$]*)/)?.[1])).filter(Boolean);
}

// --- JS: invoke('cmd'...) / call('cmd'...)
const problems = [];
let calls = 0;
for (const f of walk(join(root, 'src/js'), '.js')) {
  const src = readFileSync(f, 'utf8');
  const re = /\b(?:invoke|call)\(\s*'([a-z_]+)'\s*(,\s*\{)?/g;
  for (const m of src.matchAll(re)) {
    const name = m[1];
    const keysList = m[2] ? topKeys(objectAt(src, m.index + m[0].length - 1)) : [];
    const where = `${f.replace(root, '')}:${src.slice(0, m.index).split('\n').length}`;
    calls++;
    const c = cmds.get(name);
    if (!c) { problems.push(`${where}: comando inexistente ou não registrado: ${name}`); continue; }
    if (keysList.includes('...')) continue; // espalhamento: não dá para checar estaticamente
    const keys = new Set(keysList);
    for (const r of c.required) if (!keys.has(r)) problems.push(`${where}: ${name} sem argumento obrigatório "${r}"`);
    for (const k of keys) if (!c.required.has(k) && !c.optional.has(k)) problems.push(`${where}: ${name} com argumento desconhecido "${k}"`);
  }
}

// --- comandos chamados no JS mas não registrados no generate_handler!
const lib = readFileSync(join(root, 'src-tauri/src/lib.rs'), 'utf8');
const registered = new Set([...lib.matchAll(/^\s*(?:\w+::)+(\w+),\s*$/gm)].map((m) => m[1]));
for (const name of cmds.keys()) if (!registered.has(name)) problems.push(`lib.rs: ${name} é #[tauri::command] mas não está no generate_handler!`);

console.log(`${cmds.size} comandos Rust, ${calls} chamadas no JS`);
problems.forEach((p) => console.log('DIVERGÊNCIA ' + p));
process.exit(problems.length ? 1 : 0);
