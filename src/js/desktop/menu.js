// Menu popup reutilizável (barra superior e Dock). Esconde o WebView nativo enquanto aberto.
import { el } from '../util.js';
import { pushOverlay, popOverlay } from '../windows/wm.js';

let current = null;

export function closeMenu() {
  if (!current) return;
  const { node, off } = current;
  current = null;
  node.remove(); off(); popOverlay();
}

/** items: { label, kbd?, action?, disabled?, checked? } | 'sep'. `checked` (true/false) reserva a coluna do ✓. `anchor: 'bottom'` abre para cima a partir de y. */
export function popMenu(x, y, items, { anchor = 'top', onClose } = {}) {
  closeMenu();
  const node = el('div', { class: 'menu', role: 'menu' }, ...items.map((it) =>
    it === 'sep' ? el('div', { class: 'sep' })
      : el('div', { class: 'it' + (it.disabled ? ' dis' : ''), role: typeof it.checked === 'boolean' ? 'menuitemradio' : 'menuitem', 'aria-checked': typeof it.checked === 'boolean' ? String(it.checked) : null, onclick: () => { closeMenu(); onClose?.(); it.action?.(); } },
        typeof it.checked === 'boolean' ? el('span', { class: 'ck', 'aria-hidden': 'true', text: it.checked ? '✓' : '' }) : null,
        el('span', { text: it.label }), it.kbd ? el('span', { class: 'kbd', text: it.kbd }) : null)));
  document.body.append(node);
  const r = node.getBoundingClientRect();
  const left = Math.max(6, Math.min(x, innerWidth - r.width - 6));
  const top = anchor === 'bottom' ? Math.max(6, y - r.height) : Math.min(y, innerHeight - r.height - 6);
  Object.assign(node.style, { left: left + 'px', top: top + 'px' });
  const down = (e) => { if (!node.contains(e.target)) { closeMenu(); onClose?.(); } };
  const key = (e) => { if (e.key === 'Escape') { closeMenu(); onClose?.(); } };
  setTimeout(() => addEventListener('pointerdown', down, true), 0);
  addEventListener('keydown', key);
  current = { node, off: () => { removeEventListener('pointerdown', down, true); removeEventListener('keydown', key); } };
  pushOverlay();
}
