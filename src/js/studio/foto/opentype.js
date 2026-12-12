// Estúdio › Foto › Texto › OpenType (PhotoCraft, foto-spec §2 Texto): recursos OpenType por camada de texto.
// O canvas não aceita font-feature-settings; então cada combinação (fonte, peso, itálico, recursos) vira uma variante
// registrada com FontFace({ featureSettings }) — confirmado no WebKit do app (autoteste "Sondagem OpenType").
// As partes puras (recursos, texto CSS, chave) são testadas com node --test.
// api.js e fontes.js entram só ao carregar uma variante: o Vetor importa este módulo no doc.js, que roda no node.
const invoke = async (...a) => (await import('../../api.js')).invoke(...a), indiceFaces = async () => (await import('../fontes.js')).indiceFaces();

/** Recursos ligados por padrão nas fontes (como no Photoshop: Ligaduras padrão e Alternativas contextuais). */
export const PADRAO = { liga: 1, calt: 1 };
const SIMPLES = {
  standardLigatures: 'liga', contextualAlternates: 'calt', discretionaryLigatures: 'dlig', swash: 'swsh', oldstyle: 'onum',
  stylisticAlternates: 'salt', titlingAlternates: 'titl', ornaments: 'ornm', ordinals: 'ordn', fractions: 'frac',
};
/** Numerais: escolha única entre combinações de figura (alinhado/estilo antigo) e espaçamento (proporcional/tabular). */
export const NUMERAIS = {
  default: {}, lining: { lnum: 1 }, oldstyle: { onum: 1 }, proportional: { pnum: 1 }, tabular: { tnum: 1 },
  proportionalLining: { pnum: 1, lnum: 1 }, tabularLining: { tnum: 1, lnum: 1 }, proportionalOldstyle: { pnum: 1, onum: 1 }, tabularOldstyle: { tnum: 1, onum: 1 },
};
const NUM = ['lnum', 'onum', 'pnum', 'tnum'];

const ligado = (ot, tag) => (ot?.[tag] ?? PADRAO[tag] ?? 0) === 1;

/** Liga/desliga um recurso; guarda só o que difere do padrão. */
export function alternar(ot = {}, tag) {
  const o = { ...ot }, v = ligado(ot, tag) ? 0 : 1;
  if (v === (PADRAO[tag] ?? 0)) delete o[tag]; else o[tag] = v;
  return o;
}

/** Troca o grupo de numerais (lnum/onum/pnum/tnum) pela combinação escolhida. */
export function numerais(ot = {}, modo) {
  const o = { ...ot };
  for (const t of NUM) delete o[t];
  return Object.assign(o, NUMERAIS[modo] || {});
}
export const modoNumerais = (ot = {}) => Object.entries(NUMERAIS).find(([, v]) => NUM.every((t) => (ot[t] ?? 0) === (v[t] ?? 0)))?.[0] || 'default';

/** Texto de font-feature-settings só com o que difere do padrão (ordem estável); '' se nada. */
export const textoRecursos = (ot = {}) => Object.keys(ot).filter((t) => /^[a-z0-9]{4}$/.test(t)).sort().map((t) => `"${t}" ${ot[t] ? 1 : 0}`).join(', ');

/** Nome da variante para (fonte, peso, itálico, recursos); null quando não há recurso fora do padrão. */
export function apelido(t) {
  const r = textoRecursos(t.ot);
  if (!r) return null;
  let h = 5381;
  for (const ch of `${t.fonte}|${t.peso}|${t.it}|${r}`) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return `excot-${h.toString(36)}`;
}

// ---------------------------------------------------------------- variantes registradas (DOM)

const estado = new Map(); // apelido → 'carregando' | 'pronto' | 'falha'
const ouvintes = new Set();
/** Avisa quando uma variante fica pronta (a Foto redesenha os textos que a usam). */
export const aoCarregar = (fn) => { ouvintes.add(fn); return () => ouvintes.delete(fn); };

async function face(fonte, peso, it) {
  const { f } = await indiceFaces();
  const nota = (x) => Math.abs((x.weight || 400) - Number(peso || 400)) + (x.italic !== !!it ? 1000 : 0) + (x.width && x.width !== 5 ? 300 : 0);
  return f.filter((x) => x.family === fonte).sort((a, b) => nota(a) - nota(b))[0] || null;
}

/** Nome CSS da família para desenhar `t`: a variante, se pronta; senão a fonte normal (e começa a carregar). */
export function familiaCss(t) {
  const a = apelido(t);
  if (!a) return t.fonte;
  const st = estado.get(a);
  if (st === 'pronto') return a;
  if (!st && typeof FontFace !== 'undefined') {
    estado.set(a, 'carregando');
    (async () => {
      const x = await face(t.fonte, t.peso, t.it);
      const fonte = x && x.source !== 'sistema' ? await invoke('font_face_bytes', { id: x.id }) : `local("${(x?.postscript || t.fonte).replace(/["\\]/g, '')}"), local("${t.fonte.replace(/["\\]/g, '')}")`;
      const ff = new FontFace(a, fonte, { weight: String(t.peso || 400), style: t.it ? 'italic' : 'normal', featureSettings: textoRecursos(t.ot) });
      await ff.load(); document.fonts.add(ff);
      estado.set(a, 'pronto');
      for (const fn of ouvintes) fn(a);
    })().catch(() => estado.set(a, 'falha'));
  }
  return t.fonte;
}

// ---------------------------------------------------------------- recursos que a fonte tem (para habilitar o menu)

const temRecursos = new Map(); // "fonte|peso|it" → Set de tags | 'carregando'
function recursosDa(t) {
  const k = `${t.fonte}|${t.peso}|${!!t.it}`, v = temRecursos.get(k);
  if (v) return v === 'carregando' ? null : v;
  temRecursos.set(k, 'carregando');
  face(t.fonte, t.peso, t.it).then((x) => (x ? invoke('font_face_detail', { id: x.id }) : { features: [] })).then((d) => temRecursos.set(k, new Set(d.features))).catch(() => temRecursos.set(k, new Set()));
  return null;
}
/** A fonte da camada tem o recurso? Enquanto não sabe, deixa habilitado. */
const fonteTem = (A, tags) => { const s = recursosDa(A.c.txt); return !s || tags.every((t) => s.has(t)); };

// ---------------------------------------------------------------- comandos

const txt = (A) => !!A.c?.txt;
export const COMANDOS_OT = {};
for (const [k, tag] of Object.entries(SIMPLES)) {
  COMANDOS_OT[`type.openType.${k}`] = { on: (A) => txt(A) && fonteTem(A, [tag]), ck: (A) => txt(A) && ligado(A.c.txt.ot, tag), run: (A) => A.mudarTexto({ ot: alternar(A.c.txt.ot, tag) }) };
}
for (const [k, tags] of Object.entries(NUMERAIS)) {
  COMANDOS_OT[`type.openType.numerals.${k}`] = { on: (A) => txt(A) && fonteTem(A, Object.keys(tags)), ck: (A) => txt(A) && modoNumerais(A.c.txt.ot) === k, run: (A) => A.mudarTexto({ ot: numerais(A.c.txt.ot, k) }) };
}
for (let n = 1; n <= 20; n++) {
  const tag = `ss${String(n).padStart(2, '0')}`;
  COMANDOS_OT[`type.openType.stylisticSets.set${n}`] = { on: (A) => txt(A) && fonteTem(A, [tag]), ck: (A) => txt(A) && ligado(A.c.txt.ot, tag), run: (A) => A.mudarTexto({ ot: alternar(A.c.txt.ot, tag) }) };
}
