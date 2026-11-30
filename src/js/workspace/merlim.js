// Merlim: catálogo dos apps instalados (o registro real), com busca, abrir, fixar na Dock
// (botão ou arrastar até a Dock) e consumo medido de verdade (`system_stats`).
// Aba Utilidades (merlim-utils.js): área de transferência, trechos, monitor, captura com OCR, desinstalador…
import { invoke } from '../api.js';
import { el, clear, toast } from '../util.js';
import { APPS, iconSvg } from '../windows/registry.js';
import * as wm from '../windows/wm.js';
import * as dock from '../dock/dock.js';

let timer = null, offChange = null, utils = null, setTab = null;

export async function mount(root, ctx) {
  const q = el('input', { type: 'search', placeholder: 'Buscar apps…', 'aria-label': 'Buscar apps', spellcheck: 'false' });
  const grid = el('div', { class: 'merlim-grid', role: 'list' });
  const foot = el('div', { class: 'merlim-foot muted' });

  const paint = () => {
    clear(grid);
    const term = q.value.trim().toLowerCase();
    const running = new Set(wm.list().map((w) => w.appId));
    const ids = Object.keys(APPS).filter((id) => id !== 'apps' && APPS[id].title.toLowerCase().includes(term));
    if (!ids.length) { grid.append(el('div', { class: 'empty', text: 'Nenhum app encontrado.' })); return; }
    for (const id of ids) {
      const pinned = dock.isPinned(id);
      const icon = el('div', { class: 'merlim-ico' });
      icon.innerHTML = iconSvg(id); // SVG estático do registro
      // Só o ícone/nome é arrastável: no WebKit, um botão dentro de um elemento `draggable` pode perder o
      // clique real do mouse (era o "Remover da Dock" que não respondia).
      const card = el('div', { class: 'merlim-app', role: 'listitem' },
        el('button', { class: 'merlim-open', 'aria-label': 'Abrir ' + APPS[id].title, title: 'Abrir, ou arraste para a Dock para fixar', draggable: 'true',
          onclick: () => ctx.openApp(id),
          ondragstart: (e) => { e.dataTransfer.setData(dock.DRAG_TYPE, id); e.dataTransfer.effectAllowed = 'copy'; } },
        icon, el('span', { class: 'merlim-name', text: APPS[id].title })),
        el('span', { class: 'merlim-run', text: running.has(id) ? 'Aberto' : '' }),
        el('button', { class: 'btn merlim-pin', 'aria-pressed': String(pinned),
          text: pinned ? 'Remover da Dock' : 'Fixar na Dock',
          onclick: (e) => {
            e.stopPropagation();
            dock.togglePin(id);
            const nowPinned = dock.isPinned(id);
            if (!nowPinned && running.has(id)) toast(`${APPS[id].title} sai da Dock quando você fechar a janela (apps abertos sempre aparecem).`);
            else toast(nowPinned ? `${APPS[id].title} fixado na Dock.` : `${APPS[id].title} removido da Dock.`);
            paint();
          } }));
      grid.append(card);
    }
  };

  const stats = async () => {
    try {
      const s = await invoke('system_stats');
      const mem = s.rss_kb ? `${(s.rss_kb / 1024).toFixed(0)} MB em uso pelo processo principal` : 'Memória do processo indisponível';
      foot.textContent = `${mem} · ${s.tabs_live} abas ativas, ${s.tabs_hibernated} hibernadas · ${s.note}`;
    } catch { foot.textContent = 'Consumo indisponível.'; }
  };

  q.addEventListener('input', paint);
  const appsView = el('div', { class: 'merlim-apps' }, grid, foot);
  const utilsView = el('div', { class: 'merlim-utils-host', hidden: true });
  const tabBtn = (id, label) => el('button', { class: 'seg-btn merlim-tab', role: 'tab', 'aria-selected': 'false', 'data-tab': id, text: label, onclick: () => show(id) });
  const tabs = el('div', { class: 'seg merlim-tabs', role: 'tablist', 'aria-label': 'Merlim' }, tabBtn('apps', 'Apps'), tabBtn('utilidades', 'Utilidades'));
  async function show(id, tool) {
    tabs.querySelectorAll('.merlim-tab').forEach((b) => { const on = b.dataset.tab === id; b.setAttribute('aria-selected', String(on)); b.setAttribute('aria-pressed', String(on)); });
    appsView.hidden = id !== 'apps'; q.hidden = id !== 'apps';
    utilsView.hidden = id !== 'utilidades';
    if (id === 'utilidades') {
      if (!utils) { utils = await import('./merlim-utils.js'); await utils.mount(utilsView, ctx); }
      if (tool) utils.open(tool);
    }
  }
  setTab = show;
  root.append(el('div', { class: 'merlim' },
    el('div', { class: 'merlim-head' }, el('h2', { text: 'Merlim' }), tabs, q),
    appsView, utilsView));
  const p = ctx?.payload;
  show(p?.tab === 'utilidades' ? 'utilidades' : 'apps', p?.tool);
  paint(); stats();
  timer = setInterval(stats, 5000);
  const onChange = () => paint();
  wm.bus.addEventListener('change', onChange);
  offChange = () => wm.bus.removeEventListener('change', onChange);
  q.focus();
}

export function onOpen(opts) { if (opts?.payload?.tab) setTab?.(opts.payload.tab, opts.payload.tool); }
export function unmount() { clearInterval(timer); timer = null; offChange?.(); offChange = null; utils?.unmount(); utils = null; setTab = null; }
