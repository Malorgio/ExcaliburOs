// Partes puras do Fonte (testadas com node --test).

export const CATEGORIES = ['Sem serifa', 'Serifada', 'Decorativa', 'Manuscrita', 'Monoespaçada'];

export const SAMPLES = [
  'Jovem craque belga prediz o fim da sua tão vasta perícia.',
  'À noite, vovô Kowalsky vê o ímã cair no pé do pinguim queixoso e vovó põe açúcar no chá de tâmaras do jabuti feliz.',
  'ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789 (&!?@#%)',
];

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Filtra o catálogo: busca no nome, categoria, alfabeto (subset) e só favoritos. Mantém a ordem recebida. */
export function filterCatalog(list, { q = '', cat = '', subset = '', onlyFav = false, favs = [] } = {}) {
  const f = fold(q).trim(), fav = new Set(favs);
  return list.filter((x) => (!f || fold(x.family).includes(f)) && (!cat || x.category === cat) && (!subset || (x.subsets || []).includes(subset)) && (!onlyFav || fav.has(x.family)));
}

/** Ordena por nome ou popularidade (1 = mais usada; 0 = sem dado vai para o fim). */
export function sortCatalog(list, by = 'nome') {
  const l = [...list];
  if (by === 'popular') l.sort((a, b) => (a.popularity || 1e9) - (b.popularity || 1e9) || a.family.localeCompare(b.family));
  else l.sort((a, b) => a.family.localeCompare(b.family, 'pt-BR', { sensitivity: 'base' }));
  return l;
}

const WEIGHT = { 100: 'Fina', 200: 'Extraleve', 300: 'Leve', 400: 'Regular', 500: 'Média', 600: 'Seminegrito', 700: 'Negrito', 800: 'Extranegrito', 900: 'Preta' };

/** "700i" → "Negrito itálico"; "400" → "Regular". */
export function styleLabel(s) {
  const it = String(s).endsWith('i'), w = parseInt(s, 10) || 400;
  const name = WEIGHT[w] || String(w);
  return it ? (w === 400 ? 'Itálico' : `${name} itálico`) : name;
}

/** Descritores para `new FontFace(...)` a partir de um arquivo da biblioteca (variável = faixa de pesos). */
export function faceDescriptors(f) {
  return { weight: f.wmin !== f.wmax ? `${f.wmin} ${f.wmax}` : String(f.weight), style: f.style === 'italic' ? 'italic' : 'normal' };
}

/** Pesos disponíveis numa família baixada (para a amostra): estáticos + passos de 100 dentro das variáveis. */
export function weightsOf(files) {
  const w = new Set();
  for (const f of files) {
    if (f.wmin !== f.wmax) for (let x = Math.ceil(f.wmin / 100) * 100; x <= f.wmax; x += 100) w.add(x);
    else w.add(f.weight);
  }
  return [...w].sort((a, b) => a - b);
}

/** Nome de licença legível. */
export function licenseName(l) {
  const u = String(l || '').toUpperCase();
  if (u.startsWith('OFL')) return 'SIL Open Font License 1.1';
  if (u.startsWith('APACHE')) return 'Apache 2.0';
  if (u.startsWith('UFL')) return 'Ubuntu Font Licence 1.0';
  return u || 'desconhecida';
}

/** `font-family` CSS seguro para um nome de família. */
export const cssFamily = (name) => `"${String(name).replace(/["\\]/g, '')}", system-ui`;
