// Busca universal (⌘K): aplicativos, notas, arquivos, histórico/favoritos e web.
import { invoke } from '../api.js';
import { el, clear, debounce, toast, usarCss } from '../util.js';
import { APPS } from '../windows/registry.js';
import * as wm from '../windows/wm.js';
import { calcular, ehConta, formatar } from './calculo.js';

const root = document.getElementById('spot');
let input, results, items = [], sel = 0, open = false, actions = null;

export function init(a) {
  actions = a; // { openApp, navigate, openFile }
  input = el('input', { type: 'text', placeholder: 'Buscar apps, notas, arquivos, histórico ou na web…', spellcheck: 'false', 'aria-label': 'Busca universal' });
  results = el('div', { class: 'spot-res', role: 'listbox' });
  root.replaceChildren(el('div', { class: 'spot-box' }, input, results));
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

async function run() {
  const q = input.value.trim(), ql = q.toLowerCase();
  const groups = [];
  const apps = Object.entries(APPS).filter(([, a]) => !ql || a.title.toLowerCase().includes(ql))
    .map(([id, a]) => ({ label: a.title, sub: 'Aplicativo', go: () => actions.openApp(id) }));
  if (ql && 'calculadora'.startsWith(ql)) apps.unshift({ label: 'Calculadora', sub: 'Albion', go: () => document.dispatchEvent(new CustomEvent('albion', { detail: 'calculadora' })) });
  if (ehConta(q)) { const r = formatar(calcular(q)); groups.push(['CONTA', [{ label: `${q} = ${r}`, sub: 'Copiar', go: () => navigator.clipboard?.writeText(r).then(() => toast('Resultado copiado.')) }]]); }
  if (apps.length) groups.push(['APLICATIVOS', apps.slice(0, 6)]);
  if (q) {
    groups.push(['WEB', [{ label: `Pesquisar “${q}” no DuckDuckGo`, sub: 'Navegador', go: () => actions.navigate(q) }]]);
    const [notes, files, hist] = await Promise.allSettled([
      invoke('notes_search', { query: q }),
      invoke('fs_search', { root: '~', query: q, limit: 8 }),
      invoke('history_list', { query: q, limit: 6 }),
    ]);
    if (input.value.trim() !== q) return; // resposta antiga
    if (notes.value?.length) groups.push(['NOTAS', notes.value.slice(0, 6).map((n) => ({ label: n.name, sub: n.snippet, go: () => actions.openApp('notes', { query: 'open=' + encodeURIComponent(n.path) }) }))]);
    if (files.value?.length) groups.push(['ARQUIVOS', files.value.slice(0, 8).map((f) => ({ label: f.name, sub: f.path, go: () => (f.is_dir ? actions.openApp('files', { payload: { path: f.path } }) : actions.openFile(f.path)) }))]);
    if (hist.value?.length) groups.push(['HISTÓRICO', hist.value.map((h) => ({ label: h.title || h.url, sub: h.url, go: () => actions.navigate(h.url) }))]);
  }
  items = []; clear(results); sel = 0;
  for (const [title, list] of groups) {
    results.append(el('div', { class: 'spot-sec', text: title }));
    for (const it of list) {
      const idx = items.push(it) - 1;
      results.append(el('div', { class: 'spot-it', role: 'option', onclick: () => { it.go(); hide(); }, onmousemove: () => { sel = idx; mark(); } }, el('span', { text: it.label }), el('span', { class: 'sub', text: it.sub || '' })));
    }
  }
  mark();
}
