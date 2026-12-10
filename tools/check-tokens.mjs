// Trava de tokens (decisão #186). Conta, por CSS de src/styles (menos tokens.css, que define os valores), o que fura o
// padrão visual e falha se algum arquivo passar da linha de base (tools/tokens-linha-de-base.json); arquivo novo começa em 0.
//   cor    — hex, rgb()/rgba(), hsl()/hsla() escritos à mão
//   sombra — box-shadow de elevação literal (anéis "0 0 0 Npx", sombras internas e none/var() não contam)
//   fonte  — font-size fora da escala (12/13/14/16/20/28/40 px, var(--fs-*), inherit, 100%, 1em)
//   tempo  — duração escrita à mão em transition/animation (use --dur-1/--dur/--dur-2)
// Uso: node tools/check-tokens.mjs              (sai 1 se piorou)
//      node tools/check-tokens.mjs --atualizar  (grava a linha de base atual; só depois de melhorar)
// Espelho para máquinas sem node: tools/check-tokens.ps1 (mesmas regras; mude as duas juntas).
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const FONTES = new Set(['12px', '13px', '14px', '16px', '20px', '28px', '40px', 'inherit', '100%', '1em']);
const CATS = ['cor', 'sombra', 'fonte', 'tempo'];

/** Contagens de um CSS. Exportada para o teste (tests/js/check-tokens.test.mjs). */
export function medir(css) {
  const c = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const cor = (c.match(/#[0-9a-fA-F]{3,8}\b/g) || []).length + (c.match(/\b(rgba?|hsla?)\(/g) || []).length;
  let sombra = 0;
  for (const m of c.matchAll(/box-shadow:\s*([^;}]*)/g)) {
    const v = m[1].replace(/\s*!important\s*$/, '').trim();
    if (/^(none|var\(--[\w-]+\))$/.test(v) || /^inset\b/.test(v) || /^0 0 0 [0-9.]+px/.test(v)) continue;
    sombra++;
  }
  let fonte = 0;
  for (const m of c.matchAll(/font-size:\s*([^;}]*)/g)) {
    const v = m[1].replace(/\s*!important\s*$/, '').trim();
    if (/^var\(--fs-/.test(v) || FONTES.has(v)) continue;
    fonte++;
  }
  let tempo = 0;
  for (const m of c.matchAll(/(?<![\w-])(transition|animation)(-duration|-delay)?:\s*([^;}]*)/g)) {
    tempo += (m[3].match(/(?<![\w.-])\d*\.?\d+m?s\b/g) || []).length;
  }
  return { cor, sombra, fonte, tempo };
}

/** Compara contagens atuais com a linha de base: { piorou: [texto], melhorou: n }. */
export function comparar(atual, base) {
  const piorou = []; let melhorou = 0;
  for (const [arq, v] of Object.entries(atual)) {
    for (const cat of CATS) {
      const lim = base[arq]?.[cat] ?? 0;
      if (v[cat] > lim) piorou.push(`  ${arq}: ${cat} ${v[cat]} > ${lim}`);
      else if (v[cat] < lim) melhorou++;
    }
  }
  return { piorou, melhorou };
}

function principal() {
  const estilos = fileURLToPath(new URL('../src/styles/', import.meta.url));
  const baseArq = fileURLToPath(new URL('./tokens-linha-de-base.json', import.meta.url));
  const arquivos = [];
  (function andar(d) { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) andar(p); else if (p.endsWith('.css')) arquivos.push(p); } })(estilos);
  const atual = {};
  for (const p of arquivos.sort()) {
    const rel = relative(estilos, p).split(sep).join('/');
    if (rel !== 'tokens.css') atual[rel] = medir(readFileSync(p, 'utf8'));
  }
  if (process.argv.includes('--atualizar')) {
    const chaves = Object.keys(atual).sort();
    const linhas = chaves.map((k) => `  "${k}": { "cor": ${atual[k].cor}, "sombra": ${atual[k].sombra}, "fonte": ${atual[k].fonte}, "tempo": ${atual[k].tempo} }`);
    writeFileSync(baseArq, `{\n${linhas.join(',\n')}\n}\n`);
    console.log(`linha de base gravada: ${chaves.length} arquivos`);
    return 0;
  }
  const base = existsSync(baseArq) ? JSON.parse(readFileSync(baseArq, 'utf8')) : {};
  const { piorou, melhorou } = comparar(atual, base);
  if (piorou.length) {
    console.log('Fora do padrão visual (use os tokens de tokens.css / refinamentos.css):');
    console.log(piorou.join('\n'));
    return 1;
  }
  console.log(`tokens ok: ${Object.keys(atual).length} arquivos dentro da linha de base${melhorou ? `; ${melhorou} contagens melhoraram (rode --atualizar para apertar a catraca)` : ''}`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = principal();
