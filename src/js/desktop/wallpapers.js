// Papéis de parede: Pontos (padrão), Cor sólida e as imagens em src/assets/wallpapers (desenhos de Felipe).
// A lista espelha settings::IMAGES no Rust, que valida o valor salvo.
export const WALLPAPERS = [
  { id: 'grid', name: 'Pontos' },
  { id: 'plain', name: 'Cor sólida' },
  { id: 'ondas', name: 'Ondas', img: true },
  { id: 'mares', name: 'Marés', img: true },
  { id: 'poente', name: 'Poente', img: true },
  { id: 'floresta', name: 'Floresta', img: true },
  { id: 'brumas', name: 'Brumas', img: true },
];
const byId = new Map(WALLPAPERS.map((w) => [w.id, w]));
export const wallpaperUrl = (id) => `assets/wallpapers/${id}.svg`;
// --wp é usado dentro de styles/*.css, e url() em variável resolve relativo à folha de estilo.
const cssUrl = (id) => `url("../assets/wallpapers/${id}.svg")`;

/** Fundo claro o bastante para texto escuro (luminância relativa). */
const claro = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18;
};

/** Aplica o papel de parede `id` num elemento (mesa ou tela de bloqueio). */
export function applyWallpaper(node, id, color = '') {
  const w = byId.get(id) || byId.get('grid');
  node.classList.remove(...WALLPAPERS.map((x) => 'wp-' + x.id), 'wp-img');
  node.classList.add('wp-' + w.id);
  if (w.img) { node.classList.add('wp-img'); node.style.setProperty('--wp', cssUrl(w.id)); }
  else node.style.removeProperty('--wp');
  const cor = /^#[0-9a-fA-F]{6}$/.test(color || '') ? color : '';
  node.style.backgroundColor = cor;
  // cor lisa escolhida pela pessoa: o nome dos ícones da Mesa fica claro ou escuro conforme ela, não conforme o tema
  if (cor && !w.img) node.dataset.tinta = claro(cor) ? 'escura' : 'clara'; else delete node.dataset.tinta;
}
