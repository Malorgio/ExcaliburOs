// Procura `algo.append(...)` / `.prepend(` / `.replaceChildren(` / `.before(` / `.after(` nativos cujos argumentos de
// primeiro nível podem ser `null`/`undefined` (`cond ? x : null`, `cond && x`): o DOM escreve a palavra "null" na tela.
// O helper `el()` já ignora null; o problema é só o método nativo. Uso: node tools/check-append-null.mjs (sai 1 se achar).
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('../src/js/', import.meta.url));
const arquivos = [];
const corrigir = process.argv.includes('--corrigir');
const trocas = [];
(function andar(d) { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) andar(p); else if (p.endsWith('.js')) arquivos.push(p); } })(raiz);

/** Argumentos de primeiro nível de uma chamada que começa logo depois de `(`. */
function argumentos(s, i) {
  const args = []; let prof = 0, ini = i, str = null;
  for (; i < s.length; i++) {
    const c = s[i];
    if (str) { if (c === '\\') { i++; continue; } if (c === str) str = null; else if (str === '`' && c === '$' && s[i + 1] === '{') { /* simplificação: template com ${} conta como string */ } continue; }
    if (c === '"' || c === "'" || c === '`') { str = c; continue; }
    if ('([{'.includes(c)) prof++;
    else if (')]}'.includes(c)) { if (prof === 0) { args.push(s.slice(ini, i)); return args; } prof--; }
    else if (c === ',' && prof === 0) { args.push(s.slice(ini, i)); ini = i + 1; }
  }
  return args;
}
/** O argumento pode dar null/undefined no primeiro nível? (ternário com null, ou `a && b`) */
function podeSerNulo(a) {
  let prof = 0, str = null, t = '';
  for (let i = 0; i < a.length; i++) { // remove o que está dentro de parênteses/colchetes/chaves e strings
    const c = a[i];
    if (str) { if (c === '\\') i++; else if (c === str) str = null; continue; }
    if (c === '"' || c === "'" || c === '`') { str = c; continue; }
    if ('([{'.includes(c)) { prof++; continue; }
    if (')]}'.includes(c)) { prof--; continue; }
    if (prof === 0) t += c;
  }
  return /:\s*(null|undefined)\s*$/.test(t.trim()) || (/&&/.test(t) && !/\?/.test(t));
}

const achados = [];
for (const f of arquivos) {
  const s = readFileSync(f, 'utf8');
  for (const m of s.matchAll(/\.(append|prepend|replaceChildren|before|after)\(/g)) {
    const antes = s.slice(Math.max(0, m.index - 12), m.index);
    if (/\bel$/.test(antes)) continue;
    const args = argumentos(s, m.index + m[0].length);
    for (const a of args) {
      const x = a.trim().replace(/^\.\.\./, '');
      if (a.trim().startsWith('...')) continue; // espalhamento: quem monta a lista decide (filter(Boolean))
      if (podeSerNulo(x)) {
        achados.push(`${f.slice(raiz.length)}:${s.slice(0, m.index).split('\n').length}  ${x.replace(/\s+/g, ' ').slice(0, 90)}`);
        if (corrigir && /:\s*null\s*$/.test(a)) trocas.push([a, a.replace(/:\s*null(\s*)$/, ": ''$1")]);
      }
    }
  }
  if (corrigir && trocas.length) {
    let t = s;
    for (const [de, para] of trocas.splice(0)) t = t.replace(de, para);
    writeFileSync(f, t);
  }
}
if (corrigir) { console.log(`corrigidos: ${achados.length}`); process.exit(0); }
if (achados.length) { console.log(`append nativo com argumento que pode ser null (${achados.length}):\n` + achados.join('\n')); process.exit(1); }
console.log(`ok: nenhum append nativo com null em ${arquivos.length} arquivos`);
