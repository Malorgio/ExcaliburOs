// Peças de tela comuns aos módulos próprios do Camelot (Estoque, Compras): coluna de seções com o botão de voltar à
// grade e a tabela no estilo do Operador (classes de operador.css).
import { el, clear } from '../../util.js';
import { popMenu } from '../../desktop/menu.js';

/** SVG estático (ícones escritos neste código, nunca texto externo). */
export const svg = (d) => { const v = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); v.setAttribute('viewBox', '0 0 24 24'); v.setAttribute('aria-hidden', 'true'); v.innerHTML = d; return v; };
const GRADE = '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>';

/** Redesenha a coluna: encolher, "Camelot" (volta à grade), título e as seções [id, nome, svg]. */
export function pintarNav(nav, opcoes, titulo, secoes, atual, ir) {
  const voltar = opcoes.voltar ? el('button', { class: 'st-nav-btn cm-voltar', title: 'Voltar aos módulos do Camelot', onclick: opcoes.voltar }, svg(GRADE), el('span', { text: 'Camelot' })) : null;
  clear(nav).append(...[nav.botaoEncolher, voltar].filter(Boolean), el('div', { class: 'st-nav-title', text: opcoes.titulo || titulo }),
    ...secoes.map(([k, n, d]) => el('button', { class: 'st-nav-btn' + (atual === k ? ' on' : ''), 'aria-current': atual === k ? 'page' : null, title: n, onclick: () => ir(k) }, svg(d), el('span', { text: n }))));
}

export const cabeca = (titulo, ...acoes) => el('div', { class: 'op-head' }, el('h2', { text: titulo }), el('div', { class: 'grow' }), ...acoes);
export const chip = (text, cls) => el('span', { class: 'op-chip ' + (cls || ''), text });

/** Menu de contexto ancorado na linha (clique ou Enter). */
export function menuDaLinha(e, itens) {
  const r = e.currentTarget.getBoundingClientRect();
  popMenu(e.clientX || r.left + 24, e.clientY || r.bottom, itens);
}

/** Tabela: cols [{ label, num?, w? }], linhas [{ cells, onclick?, menu? }]. Sem linhas: estado vazio. */
export function tabela(cols, linhas, vazio) {
  if (!linhas.length) return el('div', { class: 'empty op-empty', text: vazio });
  return el('div', { class: 'op-table', role: 'table', style: `--grid:${cols.map((c) => c.w || '1fr').join(' ')}` },
    el('div', { class: 'op-tr op-th', role: 'row' }, ...cols.map((c) => el('span', { role: 'columnheader', class: c.num ? 'num' : '', text: c.label }))),
    ...linhas.map((r) => {
      const abrir = r.onclick || (r.menu ? (e) => menuDaLinha(e, r.menu()) : null);
      return el('div', { class: 'op-tr' + (abrir ? ' click' : ''), role: 'row', tabindex: abrir ? '0' : null, onclick: abrir,
        onkeydown: (e) => { if (e.key === 'Enter' && abrir) abrir(e); },
        oncontextmenu: r.menu ? (e) => { e.preventDefault(); popMenu(e.clientX, e.clientY, r.menu()); } : null },
      ...r.cells.map((c, i) => (c instanceof Node ? el('span', { class: cols[i].num ? 'num' : '' }, c) : el('span', { class: cols[i].num ? 'num' : '', text: String(c ?? '') }))));
    }));
}

export const dataBr = (ymd) => (ymd ? ymd.split('-').reverse().join('/') : '');
