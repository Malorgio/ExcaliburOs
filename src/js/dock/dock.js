// Dock inferior: abrir, alternar, minimizar/restaurar, favoritos, reordenar (arrastar) e menu de contexto.
import { invoke } from '../api.js';
import { el, clear, toast, usarCss } from '../util.js';
import { APPS, DEFAULT_DOCK, iconSvg } from '../windows/registry.js';
import * as missao from '../desktop/missao.js';
import * as wm from '../windows/wm.js';
import { popMenu } from '../desktop/menu.js';
import { placed, dockLook, TILE_COLORS, TILE_FALLBACK } from './dock-core.js';

const dock = document.getElementById('dock');
let pinned = [...DEFAULT_DOCK];
let hideTimer = null;
let side = 'bottom', autohide = false;
let look = dockLook();

// ---------- dica com o nome do app (pílula acima do ícone; ao lado quando o Dock fica na lateral)
const tip = el('div', { class: 'dk-tip', role: 'tooltip', 'aria-hidden': 'true' });
document.body.append(tip);
function showTip(b, text) {
  const r = b.getBoundingClientRect();
  tip.textContent = text;
  tip.dataset.side = side === 'left' ? 'right' : side === 'right' ? 'left' : 'top';
  const x = side === 'left' ? r.right + 12 : side === 'right' ? r.left - 12 : r.left + r.width / 2;
  const y = side === 'bottom' ? r.top - 12 : r.top + r.height / 2;
  Object.assign(tip.style, { left: x + 'px', top: y + 'px' });
  tip.classList.add('on');
}
const hideTip = () => tip.classList.remove('on');

function ids() {
  const running = [...new Set(wm.list().map((w) => w.appId))].filter((a) => !pinned.includes(a));
  return [...pinned.filter((a) => APPS[a]), ...running];
}

function click(appId) {
  const ws = wm.byApp(appId).sort((a, b) => b.z - a.z);
  if (!ws.length) return wm.open(appId);
  const top = ws[0];
  if (top.state === 'min') { wm.restore(top.id); wm.focus(top.id); }
  else if (wm.focusedWin()?.id === top.id) wm.minimize(top.id);
  else wm.focus(top.id);
}

async function persist() {
  try { await invoke('settings_set', { patch: { dock_order: pinned } }); } catch { /* a UI segue funcionando */ }
}

function move(appId, delta) {
  const i = pinned.indexOf(appId), j = i + delta;
  if (i < 0 || j < 0 || j >= pinned.length) return;
  [pinned[i], pinned[j]] = [pinned[j], pinned[i]];
  persist(); render();
}

// Menus próprios do app (ctx.menus da janela mais à frente dele: Reprodução, Partida, Quadro…), como no clique direito
// do ícone na Dock do macOS. A Albion não repete esses menus (decisão #110).
function menusDoApp(ws) {
  const w = [...ws].sort((a, b) => b.z - a.z)[0];
  let l = [];
  try { l = w?.ctx?.menus?.() || []; } catch { l = []; }
  const ir = (fn) => () => { wm.restore(w.id); wm.focus(w.id); fn?.(); };
  const comFoco = (items) => (typeof items === 'function' ? items() : items).map((it) => (it === 'sep' ? it
    : { ...it, action: it.action && ir(it.action), items: it.items && (() => comFoco(it.items)) }));
  return l.filter((m) => m?.label && m.items).map((m) => ({ label: m.label, items: () => comFoco(m.items) }));
}

function menuFor(appId, e) {
  const ws = wm.byApp(appId);
  const isPinned = pinned.includes(appId);
  const r = e.currentTarget.getBoundingClientRect();
  const doApp = menusDoApp(ws);
  popMenu(r.left + r.width / 2 - 100, r.top - 6, [
    { label: ws.length && APPS[appId].single ? 'Mostrar' : 'Nova janela', action: () => (ws.length && APPS[appId].single ? click(appId) : wm.open(appId, { })) },
    ...ws.map((w) => ({ label: `• ${w.titleEl.textContent}`, action: () => { wm.restore(w.id); wm.focus(w.id); } })),
    ...(doApp.length ? ['sep', ...doApp] : []),
    'sep',
    { label: isPinned ? 'Remover da Dock' : 'Manter na Dock', action: () => togglePin(appId) },
    { label: 'Pôr ou tirar da Mesa', action: () => import('../desktop/mesa.js').then((m) => m.alternarApp(appId)) },
    { label: 'Mover para a esquerda', disabled: !isPinned || pinned.indexOf(appId) === 0, action: () => move(appId, -1) },
    { label: 'Mover para a direita', disabled: !isPinned || pinned.indexOf(appId) === pinned.length - 1, action: () => move(appId, 1) },
    'sep',
    { label: 'Fechar janelas', disabled: !ws.length, action: () => ws.forEach((w) => wm.close(w.id)) },
  ], { anchor: 'bottom' });
}

let renderLater = false;
export function render() {
  // redesenhar durante um arraste tira o ícone de origem da página e o WebKit cancela o arraste
  if (dragging) { renderLater = true; return; }
  renderLater = false;
  clear(dock);
  // visão geral das janelas (decisão #131): o primeiro botão, como a Visão de Tarefas do Windows e as Atividades do GNOME
  const vg = el('button', { class: 'dk dk-visao', 'aria-label': 'Visão geral das janelas', 'aria-keyshortcuts': 'Shift Shift',
    onmouseenter: () => showTip(vg, 'Visão geral (Shift duas vezes)'), onmouseleave: hideTip, onfocus: () => showTip(vg, 'Visão geral (Shift duas vezes)'), onblur: hideTip,
    onclick: () => { hideTip(); missao.alternar(); } });
  vg.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="7.5" height="6.5" rx="1.6"/><rect x="13" y="4.5" width="7.5" height="6.5" rx="1.6"/><rect x="3.5" y="13" width="7.5" height="6.5" rx="1.6"/><rect x="13" y="13" width="7.5" height="6.5" rx="1.6"/></svg>'; // SVG estático
  vg.style.setProperty('--tile', TILE_FALLBACK);
  dock.append(vg);
  const focusedApp = wm.focusedWin()?.appId;
  // sem separadores entre grupos (pedido de Felipe, decisão #50): apps abertos e não fixados vêm no fim
  ids().forEach((appId) => {
    const app = APPS[appId];
    const ws = wm.byApp(appId);
    const allMin = ws.length > 0 && ws.every((w) => w.state === 'min');
    const b = el('button', {
      class: 'dk' + (ws.length ? ' run' : '') + (focusedApp === appId ? ' active' : '') + (allMin ? ' mini' : ''),
      'aria-label': app.title, 'aria-description': ws.length ? (allMin ? 'minimizado' : 'aberto') : null, 'data-app': appId, draggable: 'true',
      onmouseenter: () => showTip(b, app.title), onmouseleave: hideTip, onfocus: () => showTip(b, app.title), onblur: hideTip,
      onclick: () => { hideTip(); click(appId); },
      oncontextmenu: (e) => { e.preventDefault(); hideTip(); menuFor(appId, e); },
      ondragstart: (e) => {
        hideTip(); dragging = appId; lastPt = null;
        // o WebKit só inicia o arraste com algum dado no dataTransfer
        e.dataTransfer.setData(DRAG_TYPE, appId); e.dataTransfer.setData('text/plain', app.title);
        e.dataTransfer.effectAllowed = 'copyMove';
        b.classList.add('dragging');
      },
      ondragend: (e) => {
        b.classList.remove('dragging');
        const id = dragging; dragging = null;
        if (renderLater) render();
        // solto longe da Dock: remove, como no macOS (um soltar na própria Dock já zerou `dragging` em placeAt)
        if (id && pinned.includes(id) && outsideDock(lastPt || e)) unpinQuiet(id);
      },
      ondragover: (e) => { if (isAppDrag(e)) { e.preventDefault(); e.dataTransfer.dropEffect = dragging ? 'move' : 'copy'; b.classList.add('drag-over'); } },
      ondragleave: () => b.classList.remove('drag-over'),
      ondrop: (e) => {
        b.classList.remove('drag-over');
        const id = e.dataTransfer.getData(DRAG_TYPE) || dragging;
        if (!id || !APPS[id]) return;
        e.preventDefault(); e.stopPropagation();
        const r = b.getBoundingClientRect();
        placeAt(id, appId, side === 'bottom' ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2);
      },
    });
    b.style.setProperty('--tile', TILE_COLORS[appId] || TILE_FALLBACK);
    b.innerHTML = iconSvg(appId); // SVG estático do registro (não contém dados externos)
    b.append(el('span', { class: 'dot' }));
    dock.append(b);
  });
}

function layout() {
  document.body.classList.toggle('dock-auto', autohide);
  for (const s of ['bottom', 'left', 'right']) document.body.classList.toggle('dock-' + s, side === s);
  dock.classList.toggle('hidden', autohide);
  // embaixo: reserva a faixa do Dock na área das janelas; nas laterais o CSS recua #windows
  wm.setDockReserve(side === 'bottom' ? (autohide ? look.reserveAuto : look.reserve) : 0);
}
/** Visual (Ajustes › Mesa e Dock): estilo dos ícones, barra e tamanho; aplica na hora. */
export function setLook(s) {
  look = dockLook(s);
  if (look.icons === 'tiles') usarCss('sob-demanda/caixas'); // CSS das caixas coloridas só com esse visual ligado
  dock.dataset.icons = look.icons;
  document.body.dataset.icons = look.icons; // o Merlim segue o mesmo visual
  dock.dataset.bar = look.bar;
  document.body.dataset.bar = look.bar; // a notch da Albion usa a mesma superfície da Dock
  dock.dataset.size = look.size;
  const root = document.documentElement.style;
  root.setProperty('--dock-h', look.h + 'px'); // as laterais recuam #windows por esta altura
  root.setProperty('--dk', look.px + 'px');
  layout(); hideTip();
}
export function setAutohide(on) { autohide = !!on; layout(); }
export function setPosition(p) { side = ['left', 'right'].includes(p) ? p : 'bottom'; layout(); hideTip(); }

export function init(settings) {
  // ordens salvas antes da Avalon virar o navegador: `home` -> `browser`, sem repetir
  if (settings.dock_order?.length) {
    // migrações: `home` virou a Avalon (`browser`); o Editor de Documentos virou o Escritório; Hub e Operador viraram o Camelot (#144)
    const hasOffice = settings.dock_order.includes('office');
    const map = (a) => (a === 'home' ? 'browser' : a === 'editor' && !hasOffice ? 'office' : a === 'hub' || a === 'ops' ? 'camelot' : a);
    pinned = [...new Set(settings.dock_order.map(map))].filter((a) => APPS[a]);
    // apps novos entram uma vez no Dock de quem já tinha um Dock salvo (depois, removê-los é respeitado)
    for (const [id, after] of [['studio', 'office'], ['agenda', 'fluxo'], ['mosaic', 'studio'], ['library', 'reader'], ['git', 'studio'], ['code', 'studio'], ['camelot', 'agenda'], ['player', 'library']]) {
      let seen = false;
      try { seen = localStorage.getItem('exc.dock.seen.' + id) === '1'; localStorage.setItem('exc.dock.seen.' + id, '1'); } catch { seen = true; }
      if (!seen && !pinned.includes(id)) { const i = pinned.indexOf(after); pinned.splice(i < 0 ? pinned.length : i + 1, 0, id); persist(); }
    }
  }
  render();
  wm.bus.addEventListener('change', render);
  document.getElementById('dock-hot').addEventListener('mouseenter', () => { clearTimeout(hideTimer); dock.classList.remove('hidden'); });
  dock.addEventListener('mouseenter', () => clearTimeout(hideTimer));
  dock.addEventListener('mouseleave', () => {
    if (!document.body.classList.contains('dock-auto')) return;
    hideTimer = setTimeout(() => dock.classList.add('hidden'), 450);
  });
  autohide = !!settings.dock_autohide;
  setPosition(settings.dock_position);
  // rolagem quando os ícones não cabem: a roda do mouse anda no sentido do Dock
  // sem ícones sobrando, rolar para cima sobre a Dock abre a visão geral e para baixo fecha (decisão #131): o equivalente
  // do gesto de três dedos para quem usa mouse. "Para cima" é o movimento do dedo/roda, com ou sem rolagem natural.
  let soma = 0, zera = 0;
  dock.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    if (side === 'bottom' && dock.scrollWidth > dock.clientWidth) { dock.scrollLeft += e.deltaY; return; }
    soma += e.webkitDirectionInvertedFromDevice ? -e.deltaY : e.deltaY;
    clearTimeout(zera); zera = setTimeout(() => { soma = 0; }, 350);
    if (soma < -40) { soma = 0; missao.abrir(); } else if (soma > 40) { soma = 0; missao.fechar(); }
  }, { passive: false });
  dock.addEventListener('scroll', hideTip);
}

export const setPinned = (list) => { pinned = list.filter((a) => APPS[a]); render(); };

/** Fixar/desafixar a partir de outros apps (Merlim). */
export const DRAG_TYPE = 'application/x-excalibur-app';
export const isPinned = (appId) => pinned.includes(appId);
export function togglePin(appId) {
  if (!APPS[appId]) return;
  const was = pinned.includes(appId);
  pinned = was ? pinned.filter((a) => a !== appId) : [...pinned, appId];
  persist(); render();
  const open = wm.byApp(appId).length > 0;
  toast(was ? `${APPS[appId].title} saiu da Dock${open ? ' — o ícone some quando você fechar o app' : ''}.` : `${APPS[appId].title} fixado na Dock.`);
}
// ---------- arrastar e soltar
// Ícone da Dock sobre outro ícone: reordena. App do Merlim (ou aberto e não fixado) sobre um ícone: fixa ali;
// sobre o resto da Dock: fixa no fim. Ícone fixado solto fora da Dock: sai da Dock.
let dragging = null, lastPt = null;
const isAppDrag = (e) => [...(e.dataTransfer?.types || [])].includes(DRAG_TYPE) || !!dragging;

function placeAt(id, target, after = false) {
  dragging = null; // o soltar chega antes do dragend: libera o redesenho
  if (id === target) return;
  const was = pinned.includes(id);
  pinned = placed(pinned, id, pinned.includes(target) ? target : null, after);
  persist(); render();
  if (!was) toast(`${APPS[id].title} fixado na Dock.`);
}
function outsideDock(pt) {
  if (!pt || (!pt.clientX && !pt.clientY)) return false; // sem coordenadas confiáveis: não remove
  const r = dock.getBoundingClientRect(), m = 40;
  return pt.clientX < r.left - m || pt.clientX > r.right + m || pt.clientY < r.top - m || pt.clientY > r.bottom + m;
}
function unpinQuiet(id) {
  pinned = pinned.filter((a) => a !== id);
  persist(); render();
  const open = wm.byApp(id).length > 0;
  toast(`${APPS[id].title} saiu da Dock${open ? ' — o ícone some quando você fechar o app' : ''}.`);
}
document.addEventListener('dragover', (e) => { if (dragging) { lastPt = { clientX: e.clientX, clientY: e.clientY }; } });
dock.addEventListener('dragover', (e) => { if (isAppDrag(e)) { e.preventDefault(); dock.classList.add('drop'); } });
dock.addEventListener('dragleave', (e) => { if (!dock.contains(e.relatedTarget)) dock.classList.remove('drop'); });
// soltar sobre um ícone não chega aqui, e um arraste cancelado também não: nos dois casos o contorno sai
for (const ev of ['drop', 'dragend']) document.addEventListener(ev, () => dock.classList.remove('drop'), true);
dock.addEventListener('drop', (e) => {
  dock.classList.remove('drop');
  const id = e.dataTransfer.getData(DRAG_TYPE) || dragging;
  if (!id || !APPS[id]) return;
  e.preventDefault();
  placeAt(id, null);
});
