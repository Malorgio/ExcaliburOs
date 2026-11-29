// Merlim: catálogo dos apps instalados (o registro real), com busca, abrir, fixar na Dock
// (botão ou arrastar até a Dock) e consumo medido de verdade (`system_stats`).
import { invoke } from '../api.js';
import { el, clear } from '../util.js';
import { APPS, iconSvg } from '../windows/registry.js';
import * as wm from '../windows/wm.js';
import * as dock from '../dock/dock.js';

let timer = null, offChange = null;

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
      const card = el('div', { class: 'merlim-app', role: 'listitem', draggable: 'true', title: 'Arraste para a Dock para fixar',
        ondragstart: (e) => { e.dataTransfer.setData(dock.DRAG_TYPE, id); e.dataTransfer.effectAllowed = 'copy'; } },
      el('button', { class: 'merlim-open', 'aria-label': 'Abrir ' + APPS[id].title, onclick: () => ctx.openApp(id) },
        icon, el('span', { class: 'merlim-name', text: APPS[id].title }),
        running.has(id) ? el('span', { class: 'merlim-run', text: 'Aberto' }) : null),
      el('button', { class: 'btn merlim-pin', 'aria-pressed': String(pinned),
        text: pinned ? 'Remover da Dock' : 'Fixar na Dock',
        onclick: () => { dock.togglePin(id); paint(); } }));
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
  root.append(el('div', { class: 'merlim' },
    el('div', { class: 'merlim-head' }, el('h2', { text: 'Apps' }), q),
    grid, foot));
  paint(); stats();
  timer = setInterval(stats, 5000);
  const onChange = () => paint();
  wm.bus.addEventListener('change', onChange);
  offChange = () => wm.bus.removeEventListener('change', onChange);
  q.focus();
}

export function unmount() { clearInterval(timer); timer = null; offChange?.(); offChange = null; }
