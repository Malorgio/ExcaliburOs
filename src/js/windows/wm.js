// Gerenciador de janelas: abrir, focar, arrastar, redimensionar, minimizar, maximizar, restaurar.
import { el, errMsg, overlayHooks, usarCss } from '../util.js';
export { usarCss };
import { APPS, APP_CSS, AUSENTES } from './registry.js';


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

/** Janela visível mais acima na mesa atual (a única em que o WebView nativo pode aparecer sem cobrir outras). */
export function topVisible() {
  let best = null;
  for (const w of wins.values()) if (w.state !== 'min' && w.espaco === espacoAtual && (!best || w.z > best.z)) best = w;
  return best;
}

// ---------- mesas (áreas de trabalho, como os Espaços do macOS; decisão #57)
// Cada janela pertence a uma mesa; só as da mesa atual aparecem. Ids crescentes, ordem = ordem de criação.
let espacosIds = [1], espacoAtual = 1, proxEspaco = 2;
export const espacos = () => ({ lista: espacosIds.slice(), atual: espacoAtual });
const aplicarEspaco = () => wins.forEach((w) => w.el.classList.toggle('outra-mesa', w.espaco !== espacoAtual));
function focarTopo() {
  const next = topVisible();
  focusedId = next ? next.id : null;
  wins.forEach((x) => x.el.classList.toggle('focused', x.id === focusedId));
}
export function irParaEspaco(n) {
  if (!espacosIds.includes(n) || n === espacoAtual) return;
  espacoAtual = n;
  aplicarEspaco(); focarTopo();
  emit('espaco', { atual: n }); emit('change');
}
export function novoEspaco() {
  if (espacosIds.length >= 9) return null;
  const n = proxEspaco++;
  espacosIds.push(n);
  emit('espaco', { atual: espacoAtual }); emit('change');
  return n;
}
/** Remove a mesa; as janelas dela vão para a vizinha (nada fecha). */
export function removerEspaco(n) {
  const i = espacosIds.indexOf(n);
  if (i < 0 || espacosIds.length < 2) return;
  const destino = i > 0 ? espacosIds[i - 1] : espacosIds[1];
  wins.forEach((w) => { if (w.espaco === n) w.espaco = destino; });
  espacosIds.splice(i, 1);
  if (espacoAtual === n) espacoAtual = destino;
  aplicarEspaco(); focarTopo();
  emit('espaco', { atual: espacoAtual }); emit('change');
}
export function moverParaEspaco(id, n) {
  const w = wins.get(id);
  if (!w || !espacosIds.includes(n) || w.espaco === n) return;
  w.espaco = n;
  aplicarEspaco();
  if (focusedId === id && n !== espacoAtual) focarTopo();
  emit('espaco', { atual: espacoAtual }); emit('change');
}

const area = () => layer.getBoundingClientRect();

function fit(w) {
  const a = area();
  Object.assign(w.el.style, { left: '0px', top: '0px', width: a.width + 'px', height: a.height - dockReserve + 'px' });
}

// ids antigos: `home` virou parte da Avalon (`browser`)
const ALIAS = { home: 'browser' };

export function open(appId, opts = {}) {
  appId = ALIAS[appId] || appId;
  if (appId === 'code' && AUSENTES.code && opts.payload?.path) appId = 'editor'; // build leve: o arquivo abre no Editor de Texto
  const app = APPS[appId];
  if (!app) {
    if (AUSENTES[appId]) ctxBase.toast?.(`${AUSENTES[appId]} não vem na versão leve do Excalibur.`);
    return null;
  }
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
      el('button', { class: 'c', title: 'Fechar', 'aria-label': 'Fechar', onclick: () => close(id) }),
      el('button', { class: 'm', title: 'Minimizar', 'aria-label': 'Minimizar', onclick: () => minimize(id) }),
      el('button', { class: 'z', title: 'Maximizar', 'aria-label': 'Maximizar', onclick: () => toggleMax(id) })),
    titleEl);
  // a cascata nunca empurra a janela para fora da área visível (acima da Dock)
  const left = Math.max(10, Math.min((a.width - w) / 2 - 60 + off, a.width - w - 10));
  const top = Math.max(0, Math.min(14 + off, a.height - dockReserve - h));
  const node = el('div', { class: 'win', role: 'dialog', 'aria-label': app.title, 'data-app': appId, style: `left:${left}px;top:${top}px;width:${w}px;height:${h}px` },
    bar, body, ...['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map((d) => el('div', { class: 'rz ' + d, 'data-d': d })));
  const win = { id, appId, el: node, body, titleEl, state: 'normal', prev: null, z: ++zTop, mod: null, ctx: null, espaco: espacoAtual };
  wins.set(id, win);
  layer.append(node);
  node.addEventListener('pointerdown', () => focus(id), true);
  bar.addEventListener('pointerdown', (e) => startDrag(e, win));
  bar.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) toggleMax(id); });
  node.querySelectorAll('.rz').forEach((r) => r.addEventListener('pointerdown', (e) => startResize(e, win, r.dataset.d)));

  win.ctx = { ...ctxBase, win: { id, setTitle: (t) => { titleEl.textContent = t ? `${t} — ${app.title}` : app.title; }, close: () => close(id) }, payload: opts.payload, query: new URLSearchParams(opts.query || ''), getText: null };
  focus(id);
  // `ready` resolve quando o mount termina: fechar a janela antes disso precisa esperar por ele,
  // senão o mount continua depois do fechamento e deixa recursos órfãos (ex.: abas nativas do Browser).
  // CSS: o compartilhado entre apps (uma vez, no primeiro app aberto) e o do próprio app, antes do mount
  win.ready = Promise.all([app.load(), usarCss('apps/compartilhado'), ...(APP_CSS[appId] || []).map(usarCss)])
    .then(([mod]) => { win.mod = mod; return mod.mount(body, win.ctx); })
    .catch((e) => { body.replaceChildren(el('div', { class: 'page', text: 'Falha ao carregar o aplicativo: ' + errMsg(e) })); });
  emit('change');
  return win;
}

export function focus(id) {
  const w = wins.get(id);
  if (!w) return;
  if (w.espaco !== espacoAtual) irParaEspaco(w.espaco); // como no macOS: focar uma janela leva à mesa dela
  if (w.state === 'min') restore(id);
  // já em foco: nada muda. Sem isto, todo clique dentro de uma janela emitia 'change' e quem redesenha nesse evento
  // (Merlim, barra superior) trocava os botões entre o mousedown e o mouseup — o clique se perdia.
  if (focusedId === id && w.el.classList.contains('focused')) return;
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

export async function close(id, { force = false } = {}) {
  const w = wins.get(id);
  if (!w) return;
  // o app pode segurar o fechamento (ex.: documento com alterações não salvas)
  if (!force && w.ctx?.beforeClose) {
    let ok = true;
    try { ok = await w.ctx.beforeClose(); } catch { ok = true; }
    if (!ok || !wins.has(id)) return;
  }
  // some da tela na hora; o unmount só roda depois que o mount terminar (ver `ready` em open)
  w.el.remove();
  wins.delete(id);
  if (focusedId === id) {
    const next = topVisible();
    focusedId = next ? next.id : null;
    wins.forEach((x) => x.el.classList.toggle('focused', x.id === focusedId));
  }
  emit('change');
  try { await w.ready; } catch { /* o próprio open já mostrou o erro */ }
  try { await w.mod?.unmount?.(w.ctx); } catch { /* ignora */ }
}

// ---------- arrastar / redimensionar
// Magnetismo (DESIGN-SYSTEM.md): soltar com o ponteiro na borda esquerda/direita = meia tela;
// nos cantos = quarto; na borda de cima = maximizar. Uma prévia mostra o encaixe antes de soltar.
const SNAP_EDGE = 14, SNAP_CORNER = 64;
let ghost = null;

function snapZone(x, y) {
  const a = area();
  const lx = x - a.left, ly = y - a.top, H = a.height - dockReserve;
  const L = lx <= SNAP_EDGE, R = lx >= a.width - SNAP_EDGE, T = ly <= SNAP_EDGE;
  if ((L || R) && ly <= SNAP_CORNER) return L ? 'nw' : 'ne';
  if ((L || R) && ly >= H - SNAP_CORNER) return L ? 'sw' : 'se';
  if (L) return 'w';
  if (R) return 'e';
  if (T) return 'max';
  return null;
}

function zoneRect(z) {
  const a = area(), W = a.width, H = a.height - dockReserve, hw = Math.round(W / 2), hh = Math.round(H / 2);
  return {
    max: [0, 0, W, H], w: [0, 0, hw, H], e: [hw, 0, W - hw, H],
    nw: [0, 0, hw, hh], ne: [hw, 0, W - hw, hh], sw: [0, hh, hw, H - hh], se: [hw, hh, W - hw, H - hh],
  }[z];
}

function showGhost(z) {
  if (!z) { ghost?.remove(); ghost = null; return; }
  if (!ghost) { ghost = el('div', { class: 'snap-ghost', 'aria-hidden': 'true' }); layer.append(ghost); }
  const [l, t, w, h] = zoneRect(z);
  Object.assign(ghost.style, { left: l + 'px', top: t + 'px', width: w + 'px', height: h + 'px', zIndex: zTop + 1 });
}

function startDrag(e, w) {
  if (e.target.closest('button') || w.state === 'max' || e.button !== 0) return;
  const s = w.el.style;
  // Janela encaixada volta ao tamanho anterior ao ser arrastada, mantendo o ponteiro na mesma proporção da barra.
  if (w.snapPrev) {
    const ratio = (e.clientX - w.el.getBoundingClientRect().left) / parseFloat(s.width);
    s.width = w.snapPrev.width; s.height = w.snapPrev.height;
    s.left = (e.clientX - area().left - ratio * parseFloat(s.width)) + 'px';
    w.snapPrev = null;
  }
  const ox = e.clientX - parseFloat(s.left), oy = e.clientY - parseFloat(s.top);
  let zone = null;
  document.body.classList.add('dragging-win');
  const move = (ev) => {
    const a = area(), ww = parseFloat(s.width);
    s.left = Math.min(a.width - 80, Math.max(80 - ww, ev.clientX - ox)) + 'px';
    s.top = Math.min(a.height - 40, Math.max(0, ev.clientY - oy)) + 'px';
    const z = snapZone(ev.clientX, ev.clientY);
    if (z !== zone) { zone = z; showGhost(z); }
    emit('geometry', { id: w.id });
  };
  const up = () => {
    document.body.classList.remove('dragging-win'); removeEventListener('pointermove', move); removeEventListener('pointerup', up);
    showGhost(null);
    if (zone === 'max') toggleMax(w.id);
    else if (zone) {
      const [l, t, ww, hh] = zoneRect(zone);
      w.snapPrev = { width: s.width, height: s.height };
      Object.assign(s, { left: l + 'px', top: t + 'px', width: ww + 'px', height: hh + 'px' });
    }
    emit('geometry', { id: w.id });
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
}

/** Encaixa a janela numa zona do magnetismo ('w' esquerda, 'e' direita, 'nw'…'se' quartos, 'max'), como ao arrastar. */
export function snap(id, zone) {
  const w = wins.get(id);
  if (!w || !zoneRect(zone)) return;
  if (w.state === 'min') restore(id);
  if (zone === 'max') { if (w.state !== 'max') toggleMax(id); return; }
  if (w.state === 'max') toggleMax(id);
  const s = w.el.style, [l, t, ww, hh] = zoneRect(zone);
  if (!w.snapPrev) w.snapPrev = { width: s.width, height: s.height };
  Object.assign(s, { left: l + 'px', top: t + 'px', width: ww + 'px', height: hh + 'px' });
  focus(id);
  emit('geometry', { id }); emit('change');
}

function startResize(e, w, d) {
  if (w.state === 'max' || e.button !== 0) return;
  w.snapPrev = null; // redimensionar à mão desfaz o encaixe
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

/** O elemento está mesmo à vista? (Excalibur visível, nada oculto, mesa atual, janela não coberta por inteiro por outra) */
export function visivel(node) {
  if (document.hidden || !node?.isConnected || !node.getClientRects().length) return false; // min, outra mesa e display:none
  const w = list().find((x) => x.el.contains(node));
  if (!w) return true;
  const r = w.el.getBoundingClientRect();
  return !list().some((x) => {
    if (x === w || x.state === 'min' || x.espaco !== espacoAtual || x.z <= w.z) return false;
    const a = x.el.getBoundingClientRect();
    return a.left <= r.left && a.top <= r.top && a.right >= r.right && a.bottom >= r.bottom;
  });
}
/** Para consultas periódicas: `setInterval(soVisivel(node, consulta), ms)` só consulta com a tela à vista (decisão #66). */
export const soVisivel = (node, fn) => () => { if (visivel(node)) fn(); };

/** Fontes de contexto para a IA: janelas abertas cujo app expõe `ctx.getText`. */
export function contextSources(excludeApp) {
  return list().filter((w) => w.appId !== excludeApp && typeof w.ctx?.getText === 'function')
    .map((w) => ({ id: w.id, label: w.titleEl.textContent, get: () => w.ctx.getText() }));
}
