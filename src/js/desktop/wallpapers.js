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

/** Aplica o papel de parede `id` num elemento (mesa ou tela de bloqueio). */
export function applyWallpaper(node, id, color = '') {
  const w = byId.get(id) || byId.get('grid');
  node.classList.remove(...WALLPAPERS.map((x) => 'wp-' + x.id), 'wp-img');
  node.classList.add('wp-' + w.id);
  if (w.img) { node.classList.add('wp-img'); node.style.setProperty('--wp', cssUrl(w.id)); }
  else node.style.removeProperty('--wp');
  node.style.backgroundColor = /^#[0-9a-fA-F]{6}$/.test(color || '') ? color : '';
}
