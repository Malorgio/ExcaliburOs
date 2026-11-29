// Dock inferior: abrir, alternar, minimizar/restaurar, favoritos, reordenar (arrastar) e menu de contexto.
import { invoke } from '../api.js';
import { el, clear } from '../util.js';
import { APPS, DEFAULT_DOCK, iconSvg } from '../windows/registry.js';
import * as wm from '../windows/wm.js';
import { popMenu } from '../desktop/menu.js';

const dock = document.getElementById('dock');
let pinned = [...DEFAULT_DOCK];
let hideTimer = null;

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

function menuFor(appId, e) {
  const ws = wm.byApp(appId);
  const isPinned = pinned.includes(appId);
  const r = e.currentTarget.getBoundingClientRect();
  popMenu(r.left + r.width / 2 - 100, r.top - 6, [
    { label: ws.length && APPS[appId].single ? 'Mostrar' : 'Nova janela', action: () => (ws.length && APPS[appId].single ? click(appId) : wm.open(appId, { })) },
    ...ws.map((w) => ({ label: `• ${w.titleEl.textContent}`, action: () => { wm.restore(w.id); wm.focus(w.id); } })),
    'sep',
    { label: isPinned ? 'Remover da Dock' : 'Manter na Dock', action: () => { pinned = isPinned ? pinned.filter((a) => a !== appId) : [...pinned, appId]; persist(); render(); } },
    { label: 'Mover para a esquerda', disabled: !isPinned || pinned.indexOf(appId) === 0, action: () => move(appId, -1) },
    { label: 'Mover para a direita', disabled: !isPinned || pinned.indexOf(appId) === pinned.length - 1, action: () => move(appId, 1) },
    'sep',
    { label: 'Fechar janelas', disabled: !ws.length, action: () => ws.forEach((w) => wm.close(w.id)) },
  ], { anchor: 'bottom' });
}

export function render() {
  clear(dock);
  const focusedApp = wm.focusedWin()?.appId;
  let lastGroup = null, dragId = null;
  ids().forEach((appId) => {
    const app = APPS[appId];
    if (lastGroup !== null && app.group !== lastGroup) dock.append(el('div', { class: 'dk-sep' }));
    lastGroup = app.group;
    const ws = wm.byApp(appId);
    const allMin = ws.length > 0 && ws.every((w) => w.state === 'min');
    const b = el('button', {
      class: 'dk' + (ws.length ? ' run' : '') + (focusedApp === appId ? ' active' : '') + (allMin ? ' mini' : ''),
      title: app.title + (ws.length ? (allMin ? ' (minimizado)' : ' (aberto)') : ''),
      'aria-label': app.title, draggable: 'true',
      onclick: () => click(appId),
      oncontextmenu: (e) => { e.preventDefault(); menuFor(appId, e); },
      ondragstart: (e) => { dragId = appId; e.dataTransfer.effectAllowed = 'move'; },
      ondragover: (e) => { if (dragId && dragId !== appId) { e.preventDefault(); b.classList.add('drag-over'); } },
      ondragleave: () => b.classList.remove('drag-over'),
      ondrop: (e) => {
        e.preventDefault();
        if (!dragId || dragId === appId || !pinned.includes(dragId) || !pinned.includes(appId)) return;
        pinned.splice(pinned.indexOf(dragId), 1);
        pinned.splice(pinned.indexOf(appId), 0, dragId);
        persist(); render();
      },
    });
    b.innerHTML = iconSvg(appId); // SVG estático do registro (não contém dados externos)
    b.append(el('span', { class: 'dot' }));
    dock.append(b);
  });
}

export function setAutohide(on) {
  document.body.classList.toggle('dock-auto', on);
  dock.classList.toggle('hidden', on);
  wm.setDockReserve(on ? 16 : 84);
}

export function init(settings) {
  // ordens salvas antes da Avalon virar o navegador: `home` -> `browser`, sem repetir
  if (settings.dock_order?.length) {
    // migrações: `home` virou a Avalon (`browser`); o Editor de Documentos virou o Escritório
    const hasOffice = settings.dock_order.includes('office');
    const map = (a) => (a === 'home' ? 'browser' : a === 'editor' && !hasOffice ? 'office' : a);
    pinned = [...new Set(settings.dock_order.map(map))].filter((a) => APPS[a]);
    // apps novos entram uma vez no Dock de quem já tinha um Dock salvo (depois, removê-los é respeitado)
    for (const [id, after] of [['studio', 'office']]) {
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
  setAutohide(!!settings.dock_autohide);
}

export const setPinned = (list) => { pinned = list.filter((a) => APPS[a]); render(); };

/** Fixar/desafixar a partir de outros apps (Merlim). */
export const DRAG_TYPE = 'application/x-excalibur-app';
export const isPinned = (appId) => pinned.includes(appId);
export function togglePin(appId) {
  if (!APPS[appId]) return;
  pinned = pinned.includes(appId) ? pinned.filter((a) => a !== appId) : [...pinned, appId];
  persist(); render();
}
// Arrastar um app do Merlim até a Dock fixa o app no fim.
dock.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); dock.classList.add('drop'); } });
dock.addEventListener('dragleave', () => dock.classList.remove('drop'));
dock.addEventListener('drop', (e) => {
  dock.classList.remove('drop');
  const id = e.dataTransfer.getData(DRAG_TYPE);
  if (!id || !APPS[id] || pinned.includes(id)) return;
  e.preventDefault();
  pinned = [...pinned, id]; persist(); render();
});
