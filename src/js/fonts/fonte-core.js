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

// ---------------------------------------------------------------- famílias de todas as origens (estilo Google Fonts)

export const SOURCES = { google: 'Google Fonts', biblioteca: 'Baixadas', sistema: 'Sistema', pasta: 'Pastas' };
const lc = (s) => String(s || '').toLowerCase();

/** Face "regular" de uma família: a mais perto de 400 e não itálica. */
export function regularFace(faces) {
  return [...faces].sort((a, b) => (a.italic - b.italic) || Math.abs(a.weight - 400) - Math.abs(b.weight - 400) || a.width - b.width)[0] || null;
}

/** Faixa de peso de uma face (eixo wght nas variáveis). */
export function weightRange(face) {
  const w = face.axes?.find((a) => a.tag === 'wght');
  return w ? [Math.round(w.min), Math.round(w.max)] : [face.weight, face.weight];
}

/**
 * Junta faces locais (sistema, pastas, biblioteca) e o catálogo do Google Fonts numa lista de famílias.
 * Mesma família em várias origens vira um cartão só (com todas as origens).
 */
export function buildFamilies(faces = [], catalog = []) {
  const map = new Map();
  const get = (name) => {
    const k = lc(name);
    if (!map.has(k)) map.set(k, { key: k, family: name, sources: [], faces: [], remote: false, category: '', styles: 0, subsets: [], popularity: 0, designer: '', variable: false, monospace: false, active: false, activatable: false });
    return map.get(k);
  };
  for (const f of faces) {
    const fam = get(f.family);
    fam.faces.push(f);
    const src = f.source === 'biblioteca' ? 'biblioteca' : f.source;
    if (!fam.sources.includes(src)) fam.sources.push(src);
  }
  for (const c of catalog) {
    const fam = get(c.family);
    if (!fam.sources.includes('google')) fam.sources.push('google');
    fam.category = c.category; fam.subsets = c.subsets || []; fam.popularity = c.popularity || 0;
    fam.catalogStyles = c.styles || [];
  }
  for (const fam of map.values()) {
    fam.faces.sort((a, b) => a.weight - b.weight || a.italic - b.italic || a.width - b.width);
    fam.remote = fam.faces.length === 0;
    fam.styles = fam.faces.length || fam.catalogStyles?.length || 0;
    fam.variable = fam.faces.some((f) => f.axes?.length);
    fam.monospace = fam.faces.length > 0 && fam.faces.every((f) => f.monospace);
    if (!fam.category && fam.monospace) fam.category = 'Monoespaçada';
    fam.designer = fam.faces.find((f) => f.designer)?.designer || fam.faces.find((f) => f.manufacturer)?.manufacturer || '';
    const own = fam.faces.filter((f) => f.source !== 'sistema');
    fam.activatable = own.length > 0;
    fam.active = fam.sources.includes('sistema') || (own.length > 0 && own.every((f) => f.active));
  }
  return [...map.values()];
}

/** Lugar da barra lateral (origem, pasta, coleção, favoritas, ativas) e filtros. `sources`/`cats` vazios = todos. */
export function filterFamilies(list, { q = '', sources = [], cats = [], variable = false, onlyFav = false, onlyActive = false, favs = [], subset = '', collection = null, folder = '' } = {}) {
  const f = fold(q).trim(), fav = new Set(favs), inCol = collection ? new Set(collection.map(lc)) : null;
  return list.filter((x) => (!f || fold(x.family).includes(f) || fold(x.designer).includes(f))
    && (!sources.length || sources.some((s) => x.sources.includes(s)))
    && (!cats.length || cats.includes(x.category))
    && (!variable || x.variable || (x.catalogStyles || []).length > 9)
    && (!onlyFav || fav.has(x.family))
    && (!onlyActive || x.active)
    && (!subset || (x.subsets || []).includes(subset) || (x.remote ? false : subset === 'latin'))
    && (!folder || x.faces.some((y) => y.source === 'pasta' && y.folder === folder))
    && (!inCol || inCol.has(x.key)));
}

/** Ordenação: populares (Google primeiro por popularidade), nome ou número de estilos. */
export function sortFamilies(list, by = 'popular') {
  const l = [...list];
  if (by === 'nome') return l.sort((a, b) => a.family.localeCompare(b.family, 'pt-BR', { sensitivity: 'base' }));
  if (by === 'estilos') return l.sort((a, b) => b.styles - a.styles || a.family.localeCompare(b.family));
  return l.sort((a, b) => (a.popularity || 1e9) - (b.popularity || 1e9) || a.family.localeCompare(b.family, 'pt-BR', { sensitivity: 'base' }));
}

/** Blocos Unicode para filtrar a grade de glifos. */
export const BLOCKS = [
  ['Todos', 0, 0x10ffff], ['Latim básico', 0x20, 0x7f], ['Latim estendido', 0x80, 0x24f], ['Grego', 0x370, 0x3ff], ['Cirílico', 0x400, 0x52f],
  ['Pontuação', 0x2000, 0x206f], ['Moedas', 0x20a0, 0x20cf], ['Números e setas', 0x2150, 0x21ff], ['Matemática', 0x2200, 0x22ff], ['Formas e símbolos', 0x2300, 0x2bff],
];
export const hexCode = (cp) => 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');

/** `font-feature-settings` a partir dos recursos ligados/desligados. */
export const featureCss = (on) => Object.entries(on).filter(([, v]) => v != null).map(([t, v]) => `"${t.replace(/[^A-Za-z0-9 ]/g, '')}" ${v ? 1 : 0}`).join(', ') || 'normal';
/** `font-variation-settings` a partir dos valores dos eixos. */
export const variationCss = (vals) => Object.entries(vals).map(([t, v]) => `"${t.replace(/[^A-Za-z0-9 ]/g, '')}" ${Number(v)}`).join(', ') || 'normal';

/** Nome legível de recursos OpenType comuns. */
export const FEATURE_NAMES = { liga: 'Ligaduras', dlig: 'Ligaduras raras', calt: 'Alternativas contextuais', salt: 'Alternativas estilísticas', swsh: 'Floreios', smcp: 'Versaletes', c2sc: 'Maiúsculas em versalete', onum: 'Algarismos de texto', lnum: 'Algarismos alinhados', tnum: 'Algarismos tabulares', pnum: 'Algarismos proporcionais', frac: 'Frações', sups: 'Sobrescrito', subs: 'Subscrito', ordn: 'Ordinais', zero: 'Zero cortado', case: 'Formas de maiúsculas', kern: 'Kerning', ss01: 'Conjunto 1', ss02: 'Conjunto 2', ss03: 'Conjunto 3', ss04: 'Conjunto 4', ss05: 'Conjunto 5', ss06: 'Conjunto 6', ss07: 'Conjunto 7', ss08: 'Conjunto 8' };
