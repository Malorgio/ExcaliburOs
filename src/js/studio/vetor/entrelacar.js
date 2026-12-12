// Vetor › Objeto › Entrelaçar (decisão #209): dois objetos que se cruzam viram um grupo `entre`, em que cada zona de
// cruzamento escolhe quem fica na frente. O grupo guarda os dois originais (filhos 0 e 1) e, para cada zona trazida para
// a frente, um grupo de recorte com a cópia do objeto de trás recortada pela zona — desenho, .svg e PDF saem sem motor novo.
import { arranjo, ilhas, contornar } from '../booleana.js';
import * as C from '../caminho.js';
import * as D from './doc.js';

/** Área visível de um caminho: preenchimento mais o contorno do traçado. */
export function areaVisivel(o) {
  const g = D.geo(o), f = [];
  if (o.fill) f.push({ subs: g.map((s) => ({ ...s, f: true })), regra: o.regra || 'nonzero' });
  if (o.stroke && o.sw > 0) { const c = contornar(g, o.sw, { cap: o.cap, join: o.join, mit: o.mit }); if (c.length) f.push({ subs: c, regra: 'nonzero' }); }
  return f;
}
/** Zonas de cruzamento de a e b: as ilhas da interseção das áreas visíveis, da esquerda para a direita. */
export function zonasCruzamento(a, b) {
  const fa = areaVisivel(a), fb = areaVisivel(b); if (!fa.length || !fb.length) return [];
  const A = arranjo([...fa, ...fb]), na = fa.length, sub = A.extrair((d) => d.slice(0, na).some(Boolean) && d.slice(na).some(Boolean));
  return ilhas(sub).filter((z) => { const r = C.limites(z); return r.w > 0.3 && r.h > 0.3; }).sort((p, q) => { const r = C.limites(p), s = C.limites(q); return r.x + r.w / 2 - (s.x + s.w / 2) || r.y - s.y; });
}
/** Monta os filhos do grupo: a, b e um recorte por zona em que o de trás (a) vem para a frente. */
export function montar(a, b, frente) {
  const zs = zonasCruzamento(a, b), clips = [];
  zs.forEach((z, k) => { if (frente[k]) clips.push(D.obj({ tipo: 'grupo', recorte: true, entreZ: true, filhos: [{ ...D.duplicar(a), nome: '' }, D.obj({ ...D.AP, tipo: 'cam', subs: z, fill: null, stroke: null })] })); });
  return { filhos: [a, b, ...clips], n: zs.length };
}
export const ehEntre = (o) => o?.tipo === 'grupo' && !!o.entre && o.filhos?.length >= 2;
