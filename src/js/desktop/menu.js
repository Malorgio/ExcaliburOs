// Menu popup reutilizável (barra superior, Dock e apps). Esconde o WebView nativo enquanto aberto.
// Itens: { label, kbd?, action?, disabled?, checked?, items? (submenu) } | 'sep'.
import { el } from '../util.js';
import { pushOverlay, popOverlay } from '../windows/wm.js';

let current = null;

export function closeMenu() {
  if (!current) return;
  const { node, off } = current;
  current = null;
  node.remove(); off(); popOverlay();
}

function place(node, x, y, anchor) {
  const r = node.getBoundingClientRect();
  const left = Math.max(6, Math.min(x, innerWidth - r.width - 6));
  const top = anchor === 'bottom' ? Math.max(6, y - r.height) : Math.max(6, Math.min(y, innerHeight - r.height - 6));
  Object.assign(node.style, { left: left + 'px', top: top + 'px' });
}

/** Monta um painel de menu; submenus abrem ao passar o mouse (ou → no teclado). */
function panel(items, done, depth = 0) {
  const node = el('div', { class: 'menu', role: 'menu', 'data-depth': String(depth) });
  let sub = null;
  const closeSub = () => { sub?.remove(); sub = null; node.querySelectorAll('.it.sub-open').forEach((x) => x.classList.remove('sub-open')); };
  const anyChecks = items.some((it) => it !== 'sep' && typeof it.checked === 'boolean');
  for (const it of items) {
    if (it === 'sep') { node.append(el('div', { class: 'sep', role: 'separator' })); continue; }
    const hasSub = Array.isArray(it.items) || typeof it.items === 'function';
    const row = el('div', {
      class: 'it' + (it.disabled ? ' dis' : '') + (hasSub ? ' has-sub' : ''), tabindex: '-1',
      role: typeof it.checked === 'boolean' ? 'menuitemcheckbox' : 'menuitem',
      'aria-checked': typeof it.checked === 'boolean' ? String(it.checked) : null,
      'aria-disabled': it.disabled ? 'true' : null, 'aria-haspopup': hasSub ? 'menu' : null,
    },
    anyChecks ? el('span', { class: 'ck', 'aria-hidden': 'true', text: it.checked ? '✓' : '' }) : null,
    el('span', { class: 'lb', text: it.label }),
    it.kbd ? el('span', { class: 'kbd', text: it.kbd }) : null,
    hasSub ? el('span', { class: 'arrow', 'aria-hidden': 'true', text: '›' }) : null);
    const openSub = () => {
      if (it.disabled || !hasSub) return;
      if (row.classList.contains('sub-open')) return;
      closeSub();
      row.classList.add('sub-open');
      sub = panel(typeof it.items === 'function' ? it.items() : it.items, done, depth + 1);
      document.body.append(sub);
      const r = row.getBoundingClientRect(), sr = sub.getBoundingClientRect();
      const x = r.right + sr.width + 4 > innerWidth ? r.left - sr.width - 2 : r.right + 2;
      place(sub, x, r.top - 5, 'top');
      current?.subs.add(sub);
    };
    row.addEventListener('mouseenter', () => { row.focus({ preventScroll: true }); if (hasSub) openSub(); else closeSub(); });
    row.addEventListener('click', () => { if (hasSub) { openSub(); return; } if (it.disabled) return; done(); it.action?.(); });
    row.addEventListener('keydown', (e) => {
      const rows = [...node.querySelectorAll(':scope > .it:not(.dis)')];
      const i = rows.indexOf(row);
      if (e.key === 'ArrowDown') { e.preventDefault(); rows[(i + 1) % rows.length]?.focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); rows[(i - 1 + rows.length) % rows.length]?.focus(); }
      else if (e.key === 'ArrowRight' && hasSub) { e.preventDefault(); openSub(); sub?.querySelector('.it:not(.dis)')?.focus(); }
      else if (e.key === 'ArrowLeft' && depth > 0) { e.preventDefault(); node.remove(); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); row.click(); }
    });
    node.append(row);
  }
  return node;
}

/** `anchor: 'bottom'` abre para cima a partir de y. */
export function popMenu(x, y, items, { anchor = 'top', onClose } = {}) {
  closeMenu();
  const done = () => { closeMenu(); onClose?.(); };
  const subs = new Set();
  current = { node: null, subs, off: () => {} };
  const node = panel(items, done);
  document.body.append(node);
  place(node, x, y, anchor);
  const inside = (t) => node.contains(t) || [...subs].some((s) => s.isConnected && s.contains(t));
  const down = (e) => { if (!inside(e.target)) done(); };
  const key = (e) => { if (e.key === 'Escape') done(); };
  setTimeout(() => addEventListener('pointerdown', down, true), 0);
  addEventListener('keydown', key);
  current.node = node;
  current.off = () => { removeEventListener('pointerdown', down, true); removeEventListener('keydown', key); subs.forEach((s) => s.remove()); };
  pushOverlay();
}
