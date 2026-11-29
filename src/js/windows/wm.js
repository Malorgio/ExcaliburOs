// Gerenciador de janelas: abrir, focar, arrastar, redimensionar, minimizar, maximizar, restaurar.
import { el, errMsg, overlayHooks } from '../util.js';
import { APPS } from './registry.js';

export const bus = new EventTarget();
const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));

/** Preenchido por app.js (evita dependência circular): openApp, call, toast, ... */
export const ctxBase = {};

const layer = document.getElementById('windows');
const wins = new Map();
let seq = 1, zTop = 10, focusedId = null, cascade = 0, overlays = 0, dockReserve = 84;

export const list = () => [...wins.values()];
export const byApp = (appId) => list().filter((w) => w.appId === appId);
export const get = (id) => wins.get(id);
export const focusedWin = () => wins.get(focusedId) || null;
export const setDockReserve = (px) => { dockReserve = px; list().forEach((w) => w.state === 'max' && fit(w)); };

/** Overlays (menus, busca, diálogos) escondem o WebView nativo das abas, que ficaria por cima. */
export const pushOverlay = () => { overlays++; emit('change'); };
export const popOverlay = () => { overlays = Math.max(0, overlays - 1); emit('change'); };
export const overlayActive = () => overlays > 0;
overlayHooks.push = pushOverlay;
overlayHooks.pop = popOverlay;

/** Janela visível mais acima (a única em que o WebView nativo pode aparecer sem cobrir outras). */
export function topVisible() {
  let best = null;
  for (const w of wins.values()) if (w.state !== 'min' && (!best || w.z > best.z)) best = w;
  return best;
}

const area = () => layer.getBoundingClientRect();

function fit(w) {
  const a = area();
  Object.assign(w.el.style, { left: '0px', top: '0px', width: a.width + 'px', height: a.height - dockReserve + 'px' });
}

export function open(appId, opts = {}) {
  const app = APPS[appId];
  if (!app) return null;
  if (app.single) {
    const ex = byApp(appId)[0];
    if (ex) {
      restore(ex.id); focus(ex.id);
      try { ex.mod?.onOpen?.(opts, ex.ctx); } catch { /* app decide */ }
      return ex;
    }
  }
  const a = area();
  const w = Math.min(app.size[0], a.width - 30), h = Math.min(app.size[1], a.height - dockReserve - 10);
  const off = (cascade++ % 8) * 26;
  const id = 'w' + seq++;
  const titleEl = el('div', { class: 'win-title', text: app.title });
  const body = el('div', { class: 'win-body' });
  const bar = el('div', { class: 'win-bar' },
    el('div', { class: 'win-ctl' },
      el('button', { class: 'c', title: 'Fechar', 'aria-label': 'Fechar', text: '×', onclick: () => close(id) }),
      el('button', { class: 'm', title: 'Minimizar', 'aria-label': 'Minimizar', text: '–', onclick: () => minimize(id) }),
      el('button', { class: 'z', title: 'Maximizar', 'aria-label': 'Maximizar', text: '+', onclick: () => toggleMax(id) })),
    titleEl);
  const node = el('div', { class: 'win', role: 'dialog', 'aria-label': app.title, style: `left:${Math.max(10, (a.width - w) / 2 - 60 + off)}px;top:${14 + off}px;width:${w}px;height:${h}px` },
    bar, body, ...['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map((d) => el('div', { class: 'rz ' + d, 'data-d': d })));
  const win = { id, appId, el: node, body, titleEl, state: 'normal', prev: null, z: ++zTop, mod: null, ctx: null };
  wins.set(id, win);
  layer.append(node);
  node.addEventListener('pointerdown', () => focus(id), true);
  bar.addEventListener('pointerdown', (e) => startDrag(e, win));
  bar.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) toggleMax(id); });
  node.querySelectorAll('.rz').forEach((r) => r.addEventListener('pointerdown', (e) => startResize(e, win, r.dataset.d)));

  win.ctx = { ...ctxBase, win: { id, setTitle: (t) => { titleEl.textContent = t ? `${t} — ${app.title}` : app.title; }, close: () => close(id) }, payload: opts.payload, query: new URLSearchParams(opts.query || ''), getText: null };
  focus(id);
  app.load()
    .then((mod) => { win.mod = mod; return mod.mount(body, win.ctx); })
    .catch((e) => { body.replaceChildren(el('div', { class: 'page', text: 'Falha ao carregar o aplicativo: ' + errMsg(e) })); });
  emit('change');
  return win;
}

export function focus(id) {
  const w = wins.get(id);
  if (!w) return;
  if (w.state === 'min') restore(id);
  focusedId = id;
  w.z = ++zTop;
  w.el.style.zIndex = w.z;
  wins.forEach((x) => x.el.classList.toggle('focused', x.id === id));
  emit('change');
}

export function minimize(id) {
  const w = wins.get(id);
  if (!w) return;
  w.wasMax = w.state === 'max';
  w.state = 'min';
  w.el.classList.add('min');
  if (focusedId === id) {
    const next = topVisible();
    focusedId = next ? next.id : null;
    wins.forEach((x) => x.el.classList.toggle('focused', x.id === focusedId));
  }
  emit('change');
}

export function restore(id) {
  const w = wins.get(id);
  if (!w || w.state !== 'min') return;
  w.el.classList.remove('min');
  w.state = w.wasMax ? 'max' : 'normal';
  emit('change');
}

export function toggleMax(id) {
  const w = wins.get(id);
  if (!w) return;
  if (w.state === 'max') {
    Object.assign(w.el.style, w.prev || {});
    w.prev = null; w.state = 'normal'; w.el.classList.remove('max');
  } else {
    const s = w.el.style;
    w.prev = { left: s.left, top: s.top, width: s.width, height: s.height };
    w.state = 'max'; w.el.classList.add('max'); fit(w);
  }
  emit('geometry', { id }); emit('change');
}

export async function close(id) {
  const w = wins.get(id);
  if (!w) return;
  try { await w.mod?.unmount?.(w.ctx); } catch { /* ignora */ }
  w.el.remove();
  wins.delete(id);
  if (focusedId === id) {
    const next = topVisible();
    focusedId = next ? next.id : null;
    wins.forEach((x) => x.el.classList.toggle('focused', x.id === focusedId));
  }
  emit('change');
}

// ---------- arrastar / redimensionar
function startDrag(e, w) {
  if (e.target.closest('button') || w.state === 'max' || e.button !== 0) return;
  const s = w.el.style, ox = e.clientX - parseFloat(s.left), oy = e.clientY - parseFloat(s.top);
  document.body.classList.add('dragging-win');
  const move = (ev) => {
    const a = area(), ww = parseFloat(s.width);
    s.left = Math.min(a.width - 80, Math.max(80 - ww, ev.clientX - ox)) + 'px';
    s.top = Math.min(a.height - 40, Math.max(0, ev.clientY - oy)) + 'px';
    emit('geometry', { id: w.id });
  };
  const up = () => { document.body.classList.remove('dragging-win'); removeEventListener('pointermove', move); removeEventListener('pointerup', up); emit('geometry', { id: w.id }); };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
}

function startResize(e, w, d) {
  if (w.state === 'max' || e.button !== 0) return;
  e.preventDefault();
  const s = w.el.style;
  const st = { x: e.clientX, y: e.clientY, l: parseFloat(s.left), t: parseFloat(s.top), w: parseFloat(s.width), h: parseFloat(s.height) };
  const MINW = 360, MINH = 240;
  document.body.classList.add('dragging-win');
  const move = (ev) => {
    const dx = ev.clientX - st.x, dy = ev.clientY - st.y;
    let { l, t, w: ww, h: hh } = st;
    if (d.includes('e')) ww = Math.max(MINW, st.w + dx);
    if (d.includes('s')) hh = Math.max(MINH, st.h + dy);
    if (d.includes('w')) { ww = Math.max(MINW, st.w - dx); l = st.l + (st.w - ww); }
    if (d.includes('n')) { hh = Math.max(MINH, st.h - dy); t = Math.max(0, st.t + (st.h - hh)); hh = st.h + (st.t - t); }
    Object.assign(s, { left: l + 'px', top: t + 'px', width: ww + 'px', height: hh + 'px' });
    emit('geometry', { id: w.id });
  };
  const up = () => { document.body.classList.remove('dragging-win'); removeEventListener('pointermove', move); removeEventListener('pointerup', up); emit('geometry', { id: w.id }); };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
}

addEventListener('resize', () => { list().forEach((w) => w.state === 'max' && fit(w)); emit('geometry', {}); });

/** Fontes de contexto para a IA: janelas abertas cujo app expõe `ctx.getText`. */
export function contextSources(excludeApp) {
  return list().filter((w) => w.appId !== excludeApp && typeof w.ctx?.getText === 'function')
    .map((w) => ({ id: w.id, label: w.titleEl.textContent, get: () => w.ctx.getText() }));
}
