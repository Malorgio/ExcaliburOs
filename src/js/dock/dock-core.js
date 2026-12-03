// Partes puras da Dock (testadas com node --test).

/** Lista da Dock com `id` junto de `target` (antes, ou depois se `after`); sem alvo na lista, vai para o fim. */
export function placed(list, id, target, after = false) {
  const out = list.filter((a) => a !== id);
  const i = target ? out.indexOf(target) : -1;
  out.splice(i < 0 ? out.length : i + (after ? 1 : 0), 0, id);
  return out;
}

// ---------- visual da Dock (Ajustes › Mesa e Dock)
/** Cor da caixa de cada app no estilo "caixas coloridas" (tons sóbrios; glifo branco com contraste ≥ 3:1). */
export const TILE_COLORS = {
  apps: '#4b5a70', browser: '#1d8a66', ai: '#0f8a80', files: '#2f7fc1', notes: '#7a55d6', code: '#3d6b3a',
  git: '#3a3d44', ops: '#8a5a2b', hub: '#a83e6e', library: '#9a4a3a', player: '#7a3f8f', reader: '#c0392b', office: '#2b6cb0', editor: '#56606e',
  studio: '#c2410c', typeface: '#4b5a70', mosaic: '#5d7360', cloud: '#3b82c4', fluxo: '#3f63b8', agenda: '#b8323a',
  expenses: '#3f7664', mail: '#3e6fa8', chat: '#178a45', meet: '#6a4fb0', vault: '#0f766e', privacy: '#2f7d4f',
  settings: '#5f6875', trash: '#6b7280', torrents: '#5b6bb0', chess: '#5a4632',
};
export const TILE_FALLBACK = '#5f6875';

/** Tamanho do botão de cada ícone, em px. */
export const DOCK_SIZES = { small: 36, medium: 44, large: 52 };

/** Normaliza as preferências de visual e calcula a geometria (altura da barra e faixa reservada às janelas). */
export function dockLook(s = {}) {
  const icons = s.dock_icons === 'tiles' ? 'tiles' : 'plain';
  const bar = s.dock_bar === 'translucent' ? 'translucent' : 'solid';
  const size = DOCK_SIZES[s.dock_size] ? s.dock_size : 'medium';
  const px = DOCK_SIZES[size];
  const h = px + 16; // 6px de respiro em cima e embaixo + borda
  return { icons, bar, size, px, h, reserve: h + 24, reserveAuto: 16 };
}

/** Luminância relativa (WCAG) de #RRGGBB. */
export function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
/** Mistura #RRGGBB com branco (w de 0 a 1): o topo mais claro da caixa. */
export function lighten(hex, w) {
  const n = parseInt(hex.slice(1), 16);
  return '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (255 - v) * w).toString(16).padStart(2, '0')).join('');
}
