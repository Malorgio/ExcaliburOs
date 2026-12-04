// Gera src/js/studio/<app>/menus.js a partir das tabelas de docs/studio/<app>-spec.md (a especificação é a fonte única).
// Uso: node tools/studio-menus.mjs [foto|vetor|pagina …]. Com --conferir, só falha se algum arquivo estiver desatualizado.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('../', import.meta.url));
// nomes de produtos de terceiros não aparecem na interface; traduções que faltavam na especificação entram aqui
const TROCAS = JSON.parse(readFileSync(raiz + 'docs/studio/rotulos.json', 'utf8'));

const fora = (id, app) => TROCAS.remover.includes(id) || TROCAS.remover.includes(`${id}@${app}`);

const celulas = (l) => l.slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
const limpo = (s) => s.replace(/\*\*/g, '').replace(/&nbsp;/g, ' ').replace(/[†∅]/g, '').replace(/↳/g, '').replace(/▸/g, '').replace(/&amp;/g, '&').replace(/\\/g, '').trim();

export function rotulo(pt, en, id, app) {
  const base = pt.replace(/ ?\(nome, não traduzido\)/, '');
  let t = TROCAS[app]?.[id] ?? TROCAS.porArgs[base] ?? base;
  for (const [de, para] of TROCAS.termos) t = t.replaceAll(de, para);
  return t.replace(/(PhotoCraft|VectorCraft|Photoshop|Illustrator|InDesign|Adobe) ?/g, '').trim() || en;
}

/** Tabelas de "## 2. Barra de menus" → [{ label, items: [{ label, id, kbd?, args?, items? } | 'sep'] }] */
export function lerMenus(md, app) {
  const ini = md.indexOf('## 2. Barra de menus'), fim = md.indexOf('\n## 3', ini);
  const menus = [];
  let pilha = null; // [lista por nível]
  for (const linha of md.slice(ini, fim).split('\n')) {
    const h = /^### (.+?) — (.+)$/.exec(linha);
    if (h) {
      const menu = { label: rotulo(limpo(h[1]), h[2], '>' + h[2], app), en: h[2], items: [] };
      if (/Craft/.test(menu.en)) { pilha = null; continue; } // o menu do aplicativo do Mac é o do sistema
      menus.push(menu); pilha = [menu.items]; continue;
    }
    if (!pilha || !linha.startsWith('|') || /^\|[-| ]+\|$/.test(linha)) continue;
    const c = celulas(linha);
    if (c[0] === 'pt-BR') continue;
    const nivel = Math.floor((c[0].match(/&nbsp;/g) || []).length / 4);
    const nome = limpo(c[0]);
    while (pilha.length > nivel + 1) pilha.pop();
    const lista = pilha[pilha.length - 1];
    if (/^—+$/.test(nome)) { if (lista.length && lista[lista.length - 1] !== 'sep') lista.push('sep'); continue; }
    if (/^\*/.test(nome) || /^\(/.test(nome)) { const d = /`([\w.]+?)(?:\.?<n>|1…\d+| )/.exec(c[0]); lista.push({ dinamico: d ? d[1] : nome.slice(0, 60) }); continue; }
    if (/▸/.test(c[0]) || c[3] === 'submenu') { const it = { label: rotulo(nome, limpo(c[1]), '>' + limpo(c[1]), app), en: limpo(c[1]), items: [] }; if (!fora('>' + limpo(c[1]), app)) lista.push(it); pilha.push(it.items); continue; }
    const id = /`([^`]+)`/.exec(c[3] || '');
    if (!id) { lista.push({ dinamico: nome.slice(0, 60) }); continue; }
    const it = { label: rotulo(nome, c[1], id[1], app), id: id[1] };
    if (fora(id[1], app)) continue;
    const args = /`(\{[^`]*\})`/.exec(c[3]);
    if (args) { try { it.args = JSON.parse(args[1]); } catch { it.args = args[1]; } }
    if ((!it.args || typeof it.args === 'string' || !Object.keys(it.args).length) && /^(effect\.|window\.(swatch|graphicStyle|brush|symbol)Library$)/.test(it.id)) it.args = { q: limpo(c[1]).replace('…', '') };
    const k = limpo(c[2]).replace(/`/g, '').replace(/^⌦ .*/, '⌫'); if (k) it.kbd = k === '' ? '`' : k;
    lista.push(it);
  }
  const grupo = (l, g) => l.forEach((i) => { if (i.items) grupo(i.items, /^3D/.test(i.en || '') ? '3D: ' : i.en === 'Warp' ? 'Warp: ' : g); else if (g && i.args?.q) i.args.q = g + i.args.q; });
  menus.forEach((m) => grupo(m.items, ''));
  const podar = (l) => { // sem separador no começo, no fim ou repetido; sem submenu vazio
    l.forEach((i) => i.items && podar(i.items));
    for (let i = l.length - 1; i >= 0; i--) if ((l[i] === 'sep' && (i === 0 || i === l.length - 1 || l[i - 1] === 'sep')) || (l[i].items && !l[i].items.length)) l.splice(i, 1);
    return l;
  };
  menus.forEach((m) => podar(m.items));
  return menus;
}

export const contar = (items) => items.reduce((n, i) => n + (i === 'sep' || i.dinamico ? 0 : i.items ? contar(i.items) : 1), 0);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const conferir = process.argv.includes('--conferir');
  const pedidos = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  let velho = 0;
  for (const app of pedidos.length ? pedidos : ['foto', 'vetor', 'pagina']) {
    const arq = `${raiz}docs/studio/${app}-spec.md`;
    if (!existsSync(arq)) { console.log(`${app}: sem especificação`); continue; }
    const menus = lerMenus(readFileSync(arq, 'utf8'), app);
    const txt = `// GERADO por tools/studio-menus.mjs a partir de docs/studio/${app}-spec.md — não edite à mão.\nexport const MENUS = ${JSON.stringify(menus.map(({ en, ...m }) => m), (k, v) => (k === 'en' ? undefined : v)).replace(/\},\{/g, '},\n{')};\n`;
    const dest = `${raiz}src/js/studio/${app}/menus.js`;
    if (conferir) { if (!existsSync(dest) || readFileSync(dest, 'utf8') !== txt) { console.error(`${app}: menus.js desatualizado`); velho++; } continue; }
    mkdirSync(`${raiz}src/js/studio/${app}`, { recursive: true });
    writeFileSync(dest, txt);
    console.log(app, menus.map((m) => `${m.label} ${contar(m.items)}`).join(' · '), '=', menus.reduce((n, m) => n + contar(m.items), 0), `(${(txt.length / 1024).toFixed(0)} KB)`);
  }
  process.exit(velho ? 1 : 0);
}
