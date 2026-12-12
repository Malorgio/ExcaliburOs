// Ícones de contorno do sistema (grade 24, traço 1,5, pontas arredondadas — o mesmo desenho dos ícones da Dock).
// Desenhos próprios do Excalibur, SVG estático (nunca texto externo). Use `iconBtn` no lugar de botões com
// texto quando o gesto é conhecido: ocupa menos espaço, e o nome vai em aria-label + dica (title).
import { el } from './util.js';

const P = {
  mic: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/>',
  expand: '<path d="M14 4.5h5.5V10M10 19.5H4.5V14M19.5 4.5L13.5 10.5M4.5 19.5l6-6"/>',
  musica: '<path d="M9 17.5V6l10-2v11.5"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/>',
  filme: '<rect x="4" y="5" width="16" height="14" rx="3"/><path d="M10.3 10.1a.6.6 0 0 1 .9-.5l3.2 1.9a.6.6 0 0 1 0 1l-3.2 1.9a.6.6 0 0 1-.9-.5z"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
  tune: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  grid: '<rect x="4.5" y="4.5" width="6" height="6" rx="1.5"/><rect x="13.5" y="4.5" width="6" height="6" rx="1.5"/><rect x="4.5" y="13.5" width="6" height="6" rx="1.5"/><rect x="13.5" y="13.5" width="6" height="6" rx="1.5"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.8" cy="6" r=".9"/><circle cx="4.8" cy="12" r=".9"/><circle cx="4.8" cy="18" r=".9"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  ladoEsq: '<rect x="4" y="5" width="16" height="14" rx="2.5"/><path d="M9.5 5v14"/>',
  girarE: '<path d="M8 4L4.5 7.5 8 11"/><path d="M4.5 7.5H15a4.5 4.5 0 0 1 4.5 4.5v7.5"/>',
  girarD: '<path d="M16 4l3.5 3.5L16 11"/><path d="M19.5 7.5H9A4.5 4.5 0 0 0 4.5 12v7.5"/>',
  assinar: '<path d="M4 19.5h16"/><path d="M5 15c2-5 5-9.5 7-9.5 2.4 0-2 9.5 0 9.5 1.6 0 2.4-3.5 3.6-3.5S16 15 19 14"/>',
  juntar: '<rect x="4.5" y="4" width="10" height="12.5" rx="2"/><path d="M9.5 19.5h8a2 2 0 0 0 2-2v-9"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  apagar: '<path d="M9.6 5.5H18a2.5 2.5 0 0 1 2.5 2.5v8a2.5 2.5 0 0 1-2.5 2.5H9.6a2.5 2.5 0 0 1-1.9-.9l-3.8-4.5a1.7 1.7 0 0 1 0-2.2l3.8-4.5a2.5 2.5 0 0 1 1.9-.9z"/><path d="M11.8 9.8l4.4 4.4M16.2 9.8l-4.4 4.4"/>',
  entrar: '<path d="M19 5.5v5a3 3 0 0 1-3 3H5.5"/><path d="M9.5 9.5l-4 4 4 4"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  forward: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  chevronDown: '<path d="M6 9l6 6 6-6"/>',
  chevronRight: '<path d="M9.5 5l7 7-7 7"/>',
  chevronLeft: '<path d="M14.5 5l-7 7 7 7"/>',
  arrowUp: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  more: '<circle cx="5.5" cy="12" r="1.1"/><circle cx="12" cy="12" r="1.1"/><circle cx="18.5" cy="12" r="1.1"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14"/>',
  upload: '<path d="M12 16V5M7 9.5l5-5 5 5M5 19.5h14"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/>',
  star: '<path d="M12 4.2l2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.5-4.8 2.5.9-5.4-3.9-3.8 5.4-.8z"/>',
  bookmark: '<path d="M7 6.5A2.5 2.5 0 0 1 9.5 4h5A2.5 2.5 0 0 1 17 6.5v12a.8.8 0 0 1-1.3.6L12 16.4l-3.7 2.7a.8.8 0 0 1-1.3-.6z"/>',
  bag: '<path d="M6 9a1.2 1.2 0 0 1 1.2-1h9.6A1.2 1.2 0 0 1 18 9l.8 8.3a2 2 0 0 1-2 2.2H7.2a2 2 0 0 1-2-2.2z"/><path d="M9 10.5V7a3 3 0 0 1 6 0v3.5"/>',
  folder: '<path d="M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4l2 2h8a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 18.5H5A1.5 1.5 0 0 1 3.5 17z"/>',
  folderPlus: '<path d="M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4l2 2h8a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 18.5H5A1.5 1.5 0 0 1 3.5 17z"/><path d="M12 10.5v5M9.5 13h5"/>',
  computer: '<rect x="4" y="5" width="16" height="11" rx="2.5"/><path d="M9 19.5h6M12 16v3.5"/>',
  cloud: '<path d="M7 18.5h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 11 3.75 3.75 0 0 0 7 18.5z"/>',
  power: '<path d="M12 4v7"/><path d="M7.2 7a7 7 0 1 0 9.6 0"/>',
  trash: '<path d="M5 7h14M9.5 7V5.7A1.2 1.2 0 0 1 10.7 4.5h2.6a1.2 1.2 0 0 1 1.2 1.2V7M6.8 7l.7 10.2a2.5 2.5 0 0 0 2.5 2.3h4a2.5 2.5 0 0 0 2.5-2.3L17.2 7"/>',
  code: '<path d="M9 7l-5 5 5 5M15 7l5 5-5 5"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="1.5"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>',
  info: '<circle cx="12" cy="12" r="8"/><path d="M12 11v5"/><circle cx="12" cy="8" r=".6"/>',
  external: '<path d="M14 4.5h5.5V10M19.5 4.5L11 13M17 14v4.5a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1H10"/>',
  compare: '<rect x="4" y="5" width="6.5" height="14" rx="2"/><rect x="13.5" y="5" width="6.5" height="14" rx="2"/>',
  textSize: '<path d="M3 18L8 6l5 12M5 14h6"/><path d="M14.5 18l3-7.5 3 7.5M15.6 15.5h3.8"/>',
  lineHeight: '<path d="M10 6.5h10M10 12h10M10 17.5h10M5 5v14M3 7l2-2 2 2M3 17l2 2 2-2"/>',
  alignLeft: '<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>',
  alignCenter: '<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>',
  alignRight: '<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>',
  contrast: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z"/>',
  caseAa: '<path d="M3 18L7.5 6 12 18M4.7 14h5.6"/><circle cx="17" cy="15" r="3"/><path d="M20 12v6"/>',
  glyphs: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 4v16M4 12h16"/>',
  license: '<path d="M9 4h4.7a2 2 0 0 1 1.4.6l2.8 2.8a2 2 0 0 1 .6 1.4V17a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z"/><path d="M9.5 12h5M9.5 15.5h5"/>',
  type: '<path d="M5.5 8V6.5A1.5 1.5 0 0 1 7 5h10a1.5 1.5 0 0 1 1.5 1.5V8"/><path d="M12 5v14M9.5 19h5"/>',
  sliders: '<path d="M6 4v16M12 4v16M18 4v16"/><circle cx="6" cy="14" r="1.8"/><circle cx="12" cy="8" r="1.8"/><circle cx="18" cy="15" r="1.8"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  edit: '<path d="M5 19l.8-3.3a2 2 0 0 1 .5-.9l8.9-8.9a2 2 0 0 1 2.8 0l.1.1a2 2 0 0 1 0 2.8l-8.9 8.9a2 2 0 0 1-.9.5z"/>',
  save: '<path d="M7.5 4.5h7.7a2 2 0 0 1 1.4.6l2.3 2.3a2 2 0 0 1 .6 1.4v7.7a3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3v-9a3 3 0 0 1 3-3z"/><path d="M9 4.5v3.8h5V4.5M8.5 19.5v-5a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5"/>',
  print: '<path d="M7.5 9V5.5a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1V9M7.5 16.5H6A2 2 0 0 1 4 14.5V11a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3.5a2 2 0 0 1-2 2h-1.5"/><rect x="7.5" y="13.5" width="9" height="6" rx="1.2"/>',
  share: '<circle cx="17.5" cy="6" r="2.2"/><circle cx="6.5" cy="12" r="2.2"/><circle cx="17.5" cy="18" r="2.2"/><path d="M8.5 11l7-4M8.5 13l7 4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4L18 18M6 18l1.6-1.6M16.4 7.6L18 6"/>',
  filter: '<path d="M5.3 5.5h13.4a.9.9 0 0 1 .7 1.5l-5 5.7v4.7a1 1 0 0 1-.6.9l-2.7 1.2a1 1 0 0 1-1.4-.9v-5.9L4.6 7a.9.9 0 0 1 .7-1.5z"/>',
  filterOff: '<path d="M8.5 5.5H20l-6 7M10.2 12.7v7.3l3.6-1.5v-2.7M10.2 12.7L4 5.5M4 3.5l16 17"/>',
  sort: '<path d="M7 5v14M4 16l3 3 3-3M17 19V5M14 8l3-3 3 3"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M8.5 3v4M15.5 3v4"/>',
  user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c.8-3.4 3.6-5.3 7-5.3s6.2 1.9 7 5.3"/>',
  // a mesma estrela do app Nova na Dock
  nova: '<path d="M12 3.2c.7 5.4 3.4 8.1 8.8 8.8-5.4.7-8.1 3.4-8.8 8.8-.7-5.4-3.4-8.1-8.8-8.8 5.4-.7 8.1-3.4 8.8-8.8z"/>',
  bold: '<path d="M7.5 6a1 1 0 0 1 1-1H13a3.4 3.4 0 0 1 0 6.8H7.5zM7.5 11.8h6.3a3.6 3.6 0 0 1 0 7.2H8.5a1 1 0 0 1-1-1z"/>',
  italic: '<path d="M10.5 5h7M6.5 19h7M14 5l-4 14"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  table: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M4 10h16M4 14.5h16M10 5v14"/>',
  image: '<rect x="4" y="5" width="16" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.5"/><path d="M5 17.5l4.5-4 3 2.5 3.5-3.5 4 3.5"/>',
  history: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4M12 8v4.5l3 2"/>',
  graph: '<circle cx="6" cy="7" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><path d="M8 7l8-.8M7 8.8l4 7.4M17 7.8l-4 8.4"/>',
  note: '<path d="M19.5 12.5v-5a3 3 0 0 0-3-3h-9a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3h5a2 2 0 0 0 1.4-.6l5-5a2 2 0 0 0 .6-1.4z"/><path d="M13.5 19.3v-2.8a2 2 0 0 1 2-2h2.8"/>',
  sidebar: '<rect x="4" y="5" width="16" height="14" rx="2.5"/><path d="M14.5 5v14"/>',
  eyeOff: '<path d="M4 4l16 16M9.5 6a9 9 0 0 1 2.5-.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3 3.6M6.5 8A17 17 0 0 0 2.5 12S6 18.5 12 18.5a9 9 0 0 0 4-.9"/>',
  logout: '<path d="M13 5H7a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h6M10 12h10M16 8l4 4-4 4"/>',
  clip: '<path d="M19 11.5l-7.2 7.2a4.2 4.2 0 0 1-6-6l7.5-7.4a2.8 2.8 0 0 1 4 4L10 16.500a1.400 1.400 0 0 1-2-2l6.500-6.500"/>',
  play: '<path d="M8 6.7a1.3 1.3 0 0 1 2-1.1l8 5.3a1.3 1.3 0 0 1 0 2.2l-8 5.3a1.3 1.3 0 0 1-2-1.1z"/>',
  pause: '<path d="M9 6v12M15 6v12"/>',
  undo: '<path d="M9 14L4.5 9.5 9 5"/><path d="M4.5 9.5H14a5.5 5.5 0 0 1 0 11h-3"/>',
  cavalo: '<path d="M8.4 17.2c0-2.6 1.4-4.1 3.1-5.6.9-.8 1.3-1.5 1.2-2.5-.9.9-1.9 1.2-2.9 1.3-.5.1-.8.4-1.1.7-.5.5-1.2.5-1.7 0l-.6-.6c-.5-.5-.5-1.1-.2-1.7.8-1.2 1.3-2.2 1.7-3.2.5-1.2 1.3-1.9 2.4-2.2l.3-1c.1-.5.6-.6.9-.3l1.3 1.2c3.5.5 5.5 3.3 5.4 6.9-.1 2.7-.6 4.8-1.5 7z"/><path d="M7 20.3h11.2"/>',
  lupaGraf: '<path d="M4.5 19.5h15"/><path d="M7 15.5v-3M11 15.5V8.5M15 15.5v-5M19 15.5V5.5"/>',
  quebra: '<path d="M9.5 5.8a2.2 2.2 0 1 1 4.3 0c0 .5.3.9.8.9h2.4a1.5 1.5 0 0 1 1.5 1.5v2.3c0 .5-.4.8-.9.8a2.1 2.1 0 0 0 0 4.2c.5 0 .9.3.9.8V18a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 18V8.2A1.5 1.5 0 0 1 7 6.7h1.7c.5 0 .8-.4.8-.9z"/>',
  globo: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.3 2.2 3.5 4.9 3.5 8s-1.2 5.8-3.5 8c-2.3-2.2-3.5-4.9-3.5-8s1.2-5.8 3.5-8z"/>',
  pilha: '<rect x="4.5" y="9" width="15" height="10.5" rx="2.5"/><path d="M6.5 6.2h11M8.5 3.8h7"/>',
  redo: '<path d="M15 14l4.5-4.5L15 5"/><path d="M19.5 9.5H10a5.5 5.5 0 0 0 0 11h3"/>',
};

export const ICONS = Object.keys(P);

/** Desenho (conteúdo do <svg>) de um ícone do sistema, para quem monta o próprio <svg> (ex.: Avalon). */
export const caminho = (name) => P[name] || '';

/** <svg> de um ícone. `filled` preenche formas fechadas (ex.: estrela marcada). */
export function icon(name, { size = 20, filled = false } = {}) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', String(size)); s.setAttribute('height', String(size));
  s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
  s.setAttribute('class', 'ic' + (filled ? ' ic-fill' : ''));
  s.innerHTML = P[name] || P.info; // SVG estático deste arquivo
  return s;
}

/** Botão só com ícone: nome acessível e dica obrigatórios. `on` marca botões de alternar (aria-pressed). */
export function iconBtn(name, label, onclick, { on, filled, cls = '', disabled = false, badge = null, size = 20 } = {}) {
  const b = el('button', { class: 'icb ' + cls + (on ? ' on' : ''), type: 'button', title: label, 'aria-label': label, 'aria-pressed': on === undefined ? null : String(!!on), disabled: disabled || null, onclick },
    icon(name, { size, filled: filled ?? (on && (name === 'star' || name === 'bookmark')) }));
  if (badge != null && badge !== 0 && badge !== '') b.append(el('span', { class: 'icb-badge', text: String(badge) }));
  return b;
}
