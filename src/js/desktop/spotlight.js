// Busca universal (⌘K): aplicativos, notas, arquivos, histórico/favoritos e web.
import { invoke } from '../api.js';
import { el, clear, debounce, toast, usarCss } from '../util.js';
import { APPS, iconSvg } from '../windows/registry.js';
import { icon } from '../icons.js';
import { TILE_COLORS, TILE_FALLBACK } from '../dock/dock-core.js';
import * as wm from '../windows/wm.js';
import { calcular, ehConta, formatar } from './calculo.js';
import { buscador } from '../navigation/buscadores.js';

const root = document.getElementById('spot');
let input, results, items = [], sel = 0, open = false, actions = null;

export function init(a) {
  actions = a; // { openApp, navigate, openFile }
  input = el('input', { type: 'text', class: 'campo-nu', placeholder: 'Buscar apps, notas, arquivos, histórico ou na web…', spellcheck: 'false', 'aria-label': 'Busca universal' });
  results = el('div', { class: 'spot-res', role: 'listbox' });
  root.replaceChildren(el('div', { class: 'spot-box' }, el('label', { class: 'spot-campo' }, icon('search', { size: 18 }), input, el('kbd', { class: 'spot-esc', text: 'esc' })), results));
  root.addEventListener('pointerdown', (e) => { if (e.target === root) hide(); });
  input.addEventListener('input', debounce(run, 120));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide();
    else if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); mark(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); mark(); e.preventDefault(); }
    else if (e.key === 'Enter') { items[sel]?.go(); hide(); }
  });
}

export function show() {
  if (open) return hide();
  open = true; wm.pushOverlay();
  usarCss('sob-demanda/busca').then(() => { if (open) root.classList.add('on'); input.focus(); });
  input.value = ''; run(); input.focus();
}
export function hide() {
  if (!open) return;
  open = false; root.classList.remove('on'); wm.popOverlay();
}

function mark() { [...results.querySelectorAll('.spot-it')].forEach((n, i) => n.classList.toggle('sel', i === sel)); results.querySelector('.sel')?.scrollIntoView({ block: 'nearest' }); }

// Cada linha com o seu ícone: app com o ladrilho colorido da Dock; o resto com o
// ícone do tipo (nota, arquivo, web, histórico) — sem o rótulo repetido “Aplicativo”.
function icone(it) {
  if (it.app) { const t = el('span', { class: 'spot-ico app' }); t.innerHTML = iconSvg(it.app); /* SVG estático do registro */ t.style.setProperty('--tile', TILE_COLORS[it.app] || TILE_FALLBACK); return t; }
  return el('span', { class: 'spot-ico' }, icon(it.ico || 'search', { size: 15 }));
}

async function run() {
  const q = input.value.trim(), ql = q.toLowerCase();
  const groups = [];
  const apps = Object.entries(APPS).filter(([, a]) => !ql || a.title.toLowerCase().includes(ql))
    .map(([id, a]) => ({ label: a.title, app: id, go: () => actions.openApp(id) }));
  if (ql && 'calculadora'.startsWith(ql)) apps.unshift({ label: 'Calculadora', sub: 'Albion', ico: 'grid', go: () => document.dispatchEvent(new CustomEvent('albion', { detail: 'calculadora' })) });
  if (ql && ('mesa'.startsWith(ql) || 'mostrar a mesa'.startsWith(ql))) apps.unshift({ label: 'Mostrar a Mesa', sub: 'Minimiza as janelas', ico: 'grid', go: () => import('./mesa.js').then((m) => m.mostrarMesa()) });
  if (ehConta(q)) { const r = formatar(calcular(q)); groups.push(['CONTA', [{ label: `${q} = ${r}`, sub: 'Copiar', ico: 'copy', go: () => navigator.clipboard?.writeText(r).then(() => toast('Resultado copiado.')) }]]); }
  if (apps.length) groups.push(['APLICATIVOS', apps.slice(0, 6)]);
  if (q) {
    groups.push(['WEB', [{ label: `Pesquisar “${q}” na web`, sub: buscador(), ico: 'search', go: () => actions.navigate(q) }]]);
    const [notes, files, hist] = await Promise.allSettled([
      invoke('notes_search', { query: q }),
      invoke('fs_search', { root: '~', query: q, limit: 8 }),
      invoke('history_list', { query: q, limit: 6 }),
    ]);
    if (input.value.trim() !== q) return; // resposta antiga
    if (notes.value?.length) groups.push(['NOTAS', notes.value.slice(0, 6).map((n) => ({ label: n.name, sub: n.snippet, ico: 'note', go: () => actions.openApp('notes', { query: 'open=' + encodeURIComponent(n.path) }) }))]);
    if (files.value?.length) groups.push(['ARQUIVOS', files.value.slice(0, 8).map((f) => ({ label: f.name, sub: f.path, ico: f.is_dir ? 'folder' : 'copy', go: () => (f.is_dir ? actions.openApp('files', { payload: { path: f.path } }) : actions.openFile(f.path)) }))]);
    if (hist.value?.length) groups.push(['HISTÓRICO', hist.value.map((h) => ({ label: h.title || h.url, sub: h.url, ico: 'history', go: () => actions.navigate(h.url) }))]);
  }
  items = []; clear(results); sel = 0;
  for (const [title, list] of groups) {
    results.append(el('div', { class: 'spot-sec', text: title }));
    for (const it of list) {
      const idx = items.push(it) - 1;
      results.append(el('div', { class: 'spot-it', role: 'option', onclick: () => { it.go(); hide(); }, onmousemove: () => { sel = idx; mark(); } }, icone(it), el('span', { class: 'rot', text: it.label }), it.sub ? el('span', { class: 'sub', text: it.sub }) : null));
    }
  }
  mark();
}
