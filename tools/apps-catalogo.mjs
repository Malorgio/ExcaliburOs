#!/usr/bin/env node
// Atualização por app (decisão #202). Cada app tem versão, notas e arquivos próprios em apps/<id>/,
// e o shell (mesa, Dock, janelas, util, tokens) tem os seus em shell/shell.json. Uma atualização de app
// só pode trocar arquivos do próprio app; `verificar` falha se algum arquivo cair em dois donos.
//
//   node tools/apps-catalogo.mjs mapa                      recalcula os arquivos de cada app e do shell
//   node tools/apps-catalogo.mjs verificar                 confere donos únicos e manifestos válidos
//   node tools/apps-catalogo.mjs versao <app> <patch|minor|major> "nota"   sobe a versão, anota e cria a tag <app>@<versão>
//   node tools/apps-catalogo.mjs catalogo [saída]          gera o catálogo lido pelo sistema (padrão: site/catalogo.json)
//
// Sem dependências: só node (≥ 18). Funções puras exportadas para os testes em tests/js/apps-catalogo.test.mjs.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, normalize, relative, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(RAIZ, 'src');

/* ---------- funções puras ---------- */

/** Lê as entradas do registro: { id, nome, icone, modulo } a partir do texto de registry.js. */
export function lerRegistro(texto) {
  const re = /^\s*([a-z]+):\s*app\('([^']+)',\s*'([a-z]+)',\s*\(\)\s*=>\s*import\('([^']+)'\)/gm;
  const out = [];
  let m;
  while ((m = re.exec(texto))) out.push({ id: m[1], nome: m[2], icone: m[3], modulo: normalize(join('js/windows', m[4])) });
  return out;
}

/** Dependências diretas de um módulo. modo 'estatico': só import/export ... from (o que carrega junto);
 *  modo 'dinamico': só import('...') e usarCss('x') (o que carrega depois, sob demanda); 'todos': os dois. */
export function dependencias(texto, arquivo, modo = 'todos') {
  const base = dirname(arquivo);
  const deps = new Set();
  let m;
  if (modo !== 'dinamico') {
    const est = /(?:import|export)\s[^'"()]*?from\s*['"](\.{1,2}\/[^'"]+)['"]|^\s*import\s*['"](\.{1,2}\/[^'"]+)['"]/gm;
    while ((m = est.exec(texto))) deps.add(normalize(join(base, m[1] || m[2])));
  }
  if (modo !== 'estatico') {
    const din = /import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g;
    while ((m = din.exec(texto))) deps.add(normalize(join(base, m[1])));
    const css = /usarCss\(\s*['"]([\w/-]+)['"]\s*\)/g;
    while ((m = css.exec(texto))) deps.add(normalize(join('styles', m[1] + '.css')));
  }
  return [...deps];
}

/** CSS de cada app a partir de APP_CSS no registro: { id: ['styles/apps/x.css', ...] }. */
export function lerCssApps(texto) {
  const bloco = /APP_CSS\s*=\s*\{([\s\S]*?)\n\};/.exec(texto);
  const out = {};
  if (!bloco) return out;
  for (const m of bloco[1].matchAll(/([a-z]+):\s*\[([^\]]*)\]/g)) out[m[1]] = [...m[2].matchAll(/'([\w/-]+)'/g)].map((x) => normalize(join('styles', x[1] + '.css')));
  return out;
}

/** Fecho transitivo a partir de `inicio`, parando nos arquivos de `parar` (que pertencem a outro dono). */
export function fecho(inicio, lerDeps, parar = new Set()) {
  const vistos = new Set();
  const pilha = [...inicio];
  while (pilha.length) {
    const f = pilha.pop();
    if (vistos.has(f) || parar.has(f)) continue;
    vistos.add(f);
    if (f.endsWith('.js')) for (const d of lerDeps(f)) pilha.push(d);
  }
  return vistos;
}

/** Reparte os arquivos: o que o shell alcança é do shell; o que só um app alcança é do app;
 *  o que dois ou mais apps alcançam vira "compartilhado" e é entregue junto com o shell. */
export function repartir(shellArqs, porApp) {
  const contagem = new Map();
  for (const arqs of Object.values(porApp)) for (const f of arqs) if (!shellArqs.has(f)) contagem.set(f, (contagem.get(f) || 0) + 1);
  const apps = {};
  const compartilhado = new Set();
  for (const [id, arqs] of Object.entries(porApp)) {
    apps[id] = [...arqs].filter((f) => !shellArqs.has(f) && contagem.get(f) === 1).sort();
    for (const f of arqs) if (!shellArqs.has(f) && contagem.get(f) > 1) compartilhado.add(f);
  }
  return { apps, compartilhado: [...compartilhado].sort() };
}

/** Sobe uma versão semântica. */
export function subir(versao, nivel) {
  const [a, b, c] = versao.split('.').map(Number);
  if (nivel === 'major') return `${a + 1}.0.0`;
  if (nivel === 'minor') return `${a}.${b + 1}.0`;
  if (nivel === 'patch') return `${a}.${b}.${c + 1}`;
  throw new Error(`nível inválido: ${nivel} (use patch, minor ou major)`);
}

/** Donos repetidos entre manifestos: [{ arquivo, donos: [...] }]. Lista vazia = tudo certo. */
export function conflitos(manifestos) {
  const dono = new Map();
  for (const m of manifestos) for (const f of m.arquivos) dono.set(f, [...(dono.get(f) || []), m.id]);
  return [...dono].filter(([, d]) => d.length > 1).map(([arquivo, donos]) => ({ arquivo, donos }));
}

/** Primeira entrada de um NOTAS.md: "## 0.1.1 · 2026-12-12" seguida das linhas da nota. */
export function ultimaNota(md) {
  const m = /^##\s+([\d.]+)\s*·\s*([\d-]+)\s*\n([\s\S]*?)(?=^##\s|$(?![\s\S]))/m.exec(md || '');
  return m ? { versao: m[1], data: m[2], texto: m[3].trim().replace(/^-\s*/gm, '').replace(/\n+/g, ' ') } : null;
}

/* ---------- disco ---------- */

const ler = (p) => readFileSync(join(SRC, p), 'utf8');
const lerJson = (p, padrao) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : padrao);
const gravarJson = (p, v) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, JSON.stringify(v, null, 2) + '\n'); };
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const lerDeps = (f) => (existsSync(join(SRC, f)) ? dependencias(ler(f), f) : []);
const lerEstaticas = (f) => (existsSync(join(SRC, f)) ? dependencias(ler(f), f, 'estatico') : []);
const lerDinamicas = (f) => (existsSync(join(SRC, f)) && f.endsWith('.js') ? dependencias(ler(f), f, 'dinamico') : []);

/** O boot do shell: CSS e scripts do index.html e tudo o que app.js alcança por import estático. */
function bootDoShell() {
  const html = ler('index.html');
  const ini = [];
  for (const m of html.matchAll(/(?:href|src)="([^"]+\.(?:css|js))"/g)) ini.push(normalize(m[1]));
  const s = fecho(ini, lerEstaticas);
  s.add('index.html');
  return s;
}

function mapa() {
  const regTxt = ler('js/windows/registry.js');
  const reg = lerRegistro(regTxt);
  const cssApps = lerCssApps(regTxt);
  const boot = bootDoShell();
  const porApp = {};
  for (const r of reg) porApp[r.id] = fecho([r.modulo, ...(cssApps[r.id] || [])], lerDeps, boot);
  const doApps = new Set(Object.values(porApp).flatMap((x) => [...x]));
  // Partes do shell que carregam sob demanda (busca, bloqueio, Sobre, CSS sob demanda, ferramentas de desenvolvimento):
  // o que os módulos do boot importam depois e que nenhum app usa.
  const lazyIni = [...boot].flatMap(lerDinamicas).filter((f) => !doApps.has(f));
  const shell = new Set([...boot, ...fecho(lazyIni, lerDeps, new Set([...boot, ...doApps]))]);
  for (const pasta of ['assets', 'assets/wallpapers', 'assets/avatares'])
    if (existsSync(join(SRC, pasta))) for (const f of readdirSync(join(SRC, pasta))) if (/\.(svg|png|webp)$/.test(f)) shell.add(join(pasta, f));
  const { apps, compartilhado } = repartir(shell, porApp);
  for (const r of reg) {
    const p = join(RAIZ, 'apps', r.id, 'app.json');
    const atual = lerJson(p, {});
    gravarJson(p, { id: r.id, nome: r.nome, icone: r.icone, versao: atual.versao || '0.1.0', starter: atual.starter ?? false, modulo: r.modulo, arquivos: apps[r.id] });
    const notas = join(RAIZ, 'apps', r.id, 'NOTAS.md');
    if (!existsSync(notas)) writeFileSync(notas, `# ${r.nome}: notas das versões\n\n## 0.1.0 · ${hoje()}\n\n- Primeira versão no catálogo de atualizações.\n`);
  }
  const sp = join(RAIZ, 'shell', 'shell.json');
  const s = lerJson(sp, {});
  gravarJson(sp, { id: 'shell', nome: 'Shell do Excalibur', versao: s.versao || '0.1.0', arquivos: [...shell].sort(), compartilhado });
  console.log(`${reg.length} apps mapeados; shell com ${shell.size} arquivos; ${compartilhado.length} arquivos compartilhados entre apps.`);
}

function manifestos() {
  const dir = join(RAIZ, 'apps');
  const apps = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => lerJson(join(dir, d.name, 'app.json'), null)).filter(Boolean);
  const shell = lerJson(join(RAIZ, 'shell', 'shell.json'), null);
  return { apps, shell };
}

function verificar() {
  const { apps, shell } = manifestos();
  const erros = [];
  if (!shell) erros.push('shell/shell.json não existe: rode `mapa` primeiro.');
  const todos = shell ? [{ id: 'shell', arquivos: [...shell.arquivos, ...shell.compartilhado] }, ...apps] : apps;
  for (const c of conflitos(todos)) erros.push(`${c.arquivo} tem mais de um dono: ${c.donos.join(', ')}`);
  for (const a of apps) {
    if (!/^\d+\.\d+\.\d+$/.test(a.versao)) erros.push(`${a.id}: versão inválida "${a.versao}"`);
    for (const f of a.arquivos) if (!existsSync(join(SRC, f))) erros.push(`${a.id}: arquivo listado não existe: src/${f}`);
    const n = ultimaNota(existsSync(join(RAIZ, 'apps', a.id, 'NOTAS.md')) ? readFileSync(join(RAIZ, 'apps', a.id, 'NOTAS.md'), 'utf8') : '');
    if (!n || n.versao !== a.versao) erros.push(`${a.id}: NOTAS.md não tem a versão ${a.versao} no topo`);
  }
  if (erros.length) { console.error(erros.join('\n')); process.exit(1); }
  console.log(`ok: ${apps.length} apps e o shell com donos únicos.`);
}

function versao(id, nivel, nota) {
  if (!id || !nivel || !nota) throw new Error('uso: versao <app> <patch|minor|major> "nota"');
  const p = join(RAIZ, 'apps', id, 'app.json');
  const a = lerJson(p, null);
  if (!a) throw new Error(`app desconhecido: ${id}`);
  a.versao = subir(a.versao, nivel);
  gravarJson(p, a);
  const np = join(RAIZ, 'apps', id, 'NOTAS.md');
  const md = readFileSync(np, 'utf8');
  const i = md.indexOf('\n## ');
  writeFileSync(np, md.slice(0, i + 1) + `## ${a.versao} · ${hoje()}\n\n- ${nota}\n\n` + md.slice(i + 1));
  execFileSync('git', ['add', p, np], { cwd: RAIZ });
  execFileSync('git', ['commit', '-m', `${a.nome} ${a.versao}: ${nota}`], { cwd: RAIZ, stdio: 'inherit' });
  execFileSync('git', ['tag', `${id}@${a.versao}`], { cwd: RAIZ });
  console.log(`${id}@${a.versao} criado. Envie com: git push origin ${id}@${a.versao}`);
}

function catalogo(saida) {
  const { apps, shell } = manifestos();
  const hash = (arqs) => { const h = createHash('sha256'); for (const f of arqs) { h.update(f); h.update(readFileSync(join(SRC, f))); } return h.digest('hex'); };
  const nota = (id) => ultimaNota(readFileSync(join(RAIZ, 'apps', id, 'NOTAS.md'), 'utf8'));
  const out = {
    formato: 1,
    gerado: hoje(),
    shell: { versao: shell.versao, sha256: hash([...shell.arquivos, ...shell.compartilhado].filter((f) => existsSync(join(SRC, f)))) },
    apps: apps.sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR')).map((a) => ({ id: a.id, nome: a.nome, versao: a.versao, starter: a.starter, tag: `${a.id}@${a.versao}`, arquivos: a.arquivos.length, sha256: hash(a.arquivos), notas: nota(a.id) })),
  };
  const p = resolve(RAIZ, saida || 'site/catalogo.json');
  gravarJson(p, out);
  console.log(`catálogo gravado em ${relative(RAIZ, p)} (${out.apps.length} apps).`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...args] = process.argv.slice(2);
  try {
    if (cmd === 'mapa') mapa();
    else if (cmd === 'verificar') verificar();
    else if (cmd === 'versao') versao(...args);
    else if (cmd === 'catalogo') catalogo(args[0]);
    else { console.log('uso: node tools/apps-catalogo.mjs mapa | verificar | versao <app> <nível> "nota" | catalogo [saída]'); process.exit(cmd ? 1 : 0); }
  } catch (e) { console.error(e.message); process.exit(1); }
}
