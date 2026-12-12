// Documento da Página: páginas espelhadas, páginas-mestre, matérias em quadros encadeados e estilos.
// Os objetos são os do Vetor; um quadro é um caminho com `q` ('img' ou 'texto'). Pontos, y para baixo.
import * as V from '../vetor/doc.js';
import * as C from '../caminho.js';
import * as T from './texto.js';
import { fluxo, posEmLinha, xEmLinha, tracosTab } from './compor.js';
export const MM = 72 / 25.4, VAO = 90;
export const TEXTO = { q: 'texto', fill: null, stroke: null, col: 1, med: 12, ins: [0, 0, 0, 0], vj: 'topo' };
const CORPO = () => [...T.ESTILOS(), { id: V.novoId(), nome: 'Título', base: 'basico', prox: 'basico', p: { ed: 8, cp: true }, c: { tam: 28, peso: '700', ent: 32 } }, { id: V.novoId(), nome: 'Subtítulo', base: 'basico', prox: 'basico', p: { ea: 10, ed: 4, cp: true }, c: { tam: 15, peso: '600' } }, { id: V.novoId(), nome: 'Corpo', base: 'basico', prox: null, p: { al: 'justify', hif: true }, c: { tam: 10.5, ent: 14 } }];

export function novoDoc({ nome = 'Sem título-1', w = 595.28, h = 841.89, esp = true, n = 1, marg = { t: 36, b: 36, i: 36, e: 36 }, cols = { n: 1, g: 12 }, sang = 0, principal = false, unid = 'mm' } = {}) {
  const d = { ...V.novoDoc({ nome, w, h, unid }), w, h, esp, marg, cols, sang, mestres: [], mat: {}, ep: CORPO(), ec: [], eo: [], grade: { ini: 36, inc: 14 }, sec: [], ed: null, pausa: null, pr: [], notas: {}, mk: {}, vars: [], cond: [], criado: Date.now() };
  const M = novoMestre(d, 'A'); d.mestres.push(M); d.pr = Array.from({ length: n }, () => pagina(d, M.id)); posicionar(d, d.pr); if (principal) { for (const p of M.pr) M.camadas[0].filhos.push(quadroDe(d, area(d, p), { pri: true })); encadear(d, M.camadas[0].filhos.map((o) => o.id)); d.principal = true; principais(d); } return d;
}
export const pagina = (d, mestre = null, x = {}) => ({ id: V.novoId(), nome: '', x: 0, y: 0, w: d.w, h: d.h, mestre, sub: [], ...x });
export function novoMestre(d, pref, nome = 'Página-mestre') { const pr = (d.esp ? [0, 1] : [1]).map((l) => ({ id: V.novoId(), nome: '', x: d.esp && !l ? -d.w : 0, y: 0, w: d.w, h: d.h, sub: [] })), c = V.camada(1); return { id: V.novoId(), pref, nome, pr, camadas: [c], guias: [] }; }
export const nomeMestre = (m) => (m ? `${m.pref}-${m.nome}` : '[Nenhuma]');
/** Lado da página: 'e' (esquerda), 'd' (direita) ou 'u' (sem páginas espelhadas). */
export const lado = (d, i) => (!d.esp ? 'u' : i % 2 ? 'e' : 'd');
export const espelhadas = (d, l = d.pr) => { const o = []; l.forEach((p, i) => { if (d.esp && i % 2 === 0 && i > 0) o[o.length - 1].push(p); else o.push([p]); }); return o; };
function posicionar(d, l) { if (!d.esp) { let y = 0; for (const p of l) { p.x = 0; p.y = y; y += p.h + VAO; } return; } let y = 0; l.forEach((p, i) => { const par = i % 2 === 0; if (i && !par) y += Math.max(l[i - 1].h, l[i - 2]?.h && i > 1 ? l[i - 2].h : 0) + VAO; p.x = par ? 0 : -p.w; p.y = y; }); }
/** Página em que o objeto está (pelo centro; fora de todas, a mais próxima). */
export function pagDe(d, o, l = d.pr) { const b = o.w != null && o.x != null ? o : V.caixa(o); if (!b) return l[0]; const x = b.x + b.w / 2, y = b.y + b.h / 2; let m = l[0], dm = Infinity; for (const p of l) { const dx = Math.max(p.x - x, 0, x - p.x - p.w), dy = Math.max(p.y - y, 0, y - p.y - p.h), q = dx * dx + dy * dy; if (q < dm) { dm = q; m = p; } } return m; }
/** Nova lista de páginas: os objetos acompanham a página; os de páginas excluídas saem. */
export function repaginar(d, nova) {
  const de = new Map(); for (const c of d.camadas) for (const o of c.filhos) de.set(o, pagDe(d, o)); const an = new Map(d.pr.map((p) => [p, [p.x, p.y]])); d.pr = nova; posicionar(d, nova); const fora = [];
  for (const [o, p] of de) { if (!nova.includes(p)) fora.push(o.id); else { const [x, y] = an.get(p); if (x !== p.x || y !== p.y) V.transformar(o, [1, 0, 0, 1, p.x - x, p.y - y]); } } if (fora.length) V.remover(d, fora); d.pa = Math.min(Math.max(0, d.pa), nova.length - 1); arrumar(d); principais(d);
}
export const margens = (d, p, i = d.pr.indexOf(p)) => { const m = p.marg || d.marg, e = d.ed ? (d.esp && p.x < 0 ? 'e' : 'd') : lado(d, i); return e === 'e' ? { l: m.e, r: m.i, t: m.t, b: m.b } : { l: m.i, r: m.e, t: m.t, b: m.b }; };
export const area = (d, p, i) => { const m = !d.pr.includes(p) && p.x < 0 ? { l: d.marg.e, r: d.marg.i, t: d.marg.t, b: d.marg.b } : margens(d, p, i); return { x: p.x + m.l, y: p.y + m.t, w: Math.max(10, p.w - m.l - m.r), h: Math.max(10, p.h - m.t - m.b) }; };
export function quadroDe(d, r, x = {}) { const id = V.novoId(); d.mat = { ...d.mat, [id]: { ps: [T.P()], qs: [] } }; const o = V.obj({ ...V.AP, tipo: 'cam', subs: C.retangulo(r.x, r.y, r.w, r.h), ...TEXTO, ...x, mt: id }); d.mat[id].qs = [o.id]; return o; }

// ---------- matérias
const IX = new WeakMap();
/** Todos os quadros do documento, inclusive nas páginas-mestre e na parte guardada durante a edição de uma delas. */
export function indice(d, ger) { let x = IX.get(d); if (x && x.g === ger && ger != null) return x.m; const m = new Map(); const an = (cs) => { for (const o of V.todos(cs)) if (o.q) m.set(o.id, o); }; an(d.camadas); for (const M of d.mestres) if (M.id !== d.ed) an(M.camadas); if (d.pausa) an(d.pausa.camadas); IX.set(d, { g: ger, m }); return m; }
/** Junta os quadros (ids na ordem) numa matéria só: a do primeiro continua nos outros. */
export function encadear(d, ids) { const ix = indice(d), p = ix.get(ids[0]), k = p.mt, M = d.mat[k], mat = { ...d.mat }; let ps = M.ps; const qs = [...M.qs]; for (const id of ids.slice(1)) { const o = ix.get(id); if (!o || o.mt === k) continue; const v = mat[o.mt]; if (v) { const r = v.qs.slice(v.qs.indexOf(id)); for (const q of r) ix.get(q).mt = k; qs.push(...r); if (T.tam(v.ps) || v.ps[0].tab) ps = T.tam(ps) || ps[0].tab ? [...ps, ...v.ps] : v.ps; mat[o.mt] = { ...v, qs: v.qs.filter((q) => !r.includes(q)) }; if (!mat[o.mt].qs.length) delete mat[o.mt]; } } mat[k] = { ps, qs }; d.mat = mat; }
/** Corta a corrente depois do quadro: o texto fica antes, os outros quadros ficam vazios. */
export function desencadear(d, id) { const ix = indice(d), o = ix.get(id), M = d.mat[o.mt], i = M.qs.indexOf(id), r = M.qs.slice(i + 1); if (!r.length) return; const k = V.novoId(); for (const q of r) ix.get(q).mt = k; d.mat = { ...d.mat, [o.mt]: { ...M, qs: M.qs.slice(0, i + 1) }, [k]: { ps: [T.P()], qs: r } }; }
/** Depois de qualquer mudança: cópias ganham a própria matéria, quadros apagados saem da corrente. */
export function arrumar(d) {
  const ix = indice(d); let mat = { ...d.mat }, mudou = false; const novas = new Map(); for (const [id, o] of ix) if (o.q === 'texto') { const M = mat[o.mt]; if (M?.qs.includes(id)) continue; const v = o.mt; let k = novas.get(v); if (!k) { k = V.novoId(); novas.set(v, k); mat[k] = { ps: M ? M.ps : [T.P()], qs: [] }; } mat[k] = { ...mat[k], qs: [...mat[k].qs, id] }; o.mt = k; mudou = true; }
  for (const k of Object.keys(mat)) { const q = mat[k].qs.filter((i) => ix.get(i)?.mt === k); if (q.length !== mat[k].qs.length) { mudou = true; if (q.length) mat[k] = { ...mat[k], qs: q }; else delete mat[k]; } } if (mudou) d.mat = mat; return mudou;
}
/** Quadro de texto principal: cada página nova recebe o seu, na mesma matéria. */
export function principais(d) { if (!d.principal || d.ed) return; const ix = indice(d), tem = new Set([...ix.values()].filter((o) => o.pg).map((o) => o.pg)), novos = []; let prim = [...ix.values()].find((o) => o.pg && d.mat[o.mt]?.qs[0] === o.id) || [...ix.values()].find((o) => o.pg); d.pr.forEach((p, i) => { if (tem.has(p.id)) return; const o = quadroDe(d, area(d, p, i), { pg: p.id }); d.camadas[0].filhos.push(o); novos.push(o); }); if (!novos.length) return; const M = d.mat[(prim || novos[0]).mt], ids = [...new Set([...M.qs, ...novos.map((o) => o.id)])]; encadear(d, ids); const x2 = indice(d), pos = new Map(d.pr.map((p, i) => [p.id, i])), K = d.mat[(prim || novos[0]).mt]; d.mat = { ...d.mat, [(prim || novos[0]).mt]: { ...K, qs: [...K.qs].sort((a, b) => (pos.get(x2.get(a).pg) ?? 1e9) - (pos.get(x2.get(b).pg) ?? 1e9)) } }; }

// ---------- páginas-mestre
export function entrarMestre(d, id) { if (d.ed === id) return; sairMestre(d); const M = d.mestres.find((m) => m.id === id); d.pausa = { pr: d.pr, camadas: d.camadas, pa: d.pa, ca: d.ca, guias: d.guias }; d.pr = M.pr; d.camadas = M.camadas; d.guias = M.guias; d.ca = M.camadas[0].id; d.pa = 0; d.sel = []; d.ed = id; }
export function sairMestre(d) { if (!d.ed) return; d.mestres = d.mestres.map((m) => (m.id === d.ed ? { ...m, pr: d.pr, camadas: d.camadas, guias: d.guias } : m)); Object.assign(d, d.pausa, { ed: null, pausa: null, sel: [] }); }
/** Itens da mestre que aparecem na página, com o deslocamento. */
export function daMestre(d, p, i = d.pr.indexOf(p)) { const M = d.mestres.find((m) => m.id === p.mestre); if (!M || d.ed) return null; const mp = M.pr[d.esp ? (i % 2 ? 0 : 1) : M.pr.length - 1] || M.pr[0], k = (o) => pagDe(d, o, M.pr) === mp && !p.sub.includes(o.id) && !o.pri; return { M, mp, dx: p.x - mp.x, dy: p.y - mp.y, camadas: M.camadas.map((c) => ({ ...c, filhos: c.filhos.filter(k) })) }; }
/** Item da mestre vira objeto da página (substituição). */
export function substituir(d, p, id) { const m = daMestre(d, p), r = m && m.camadas.flatMap((c) => c.filhos).find((o) => o.id === id); if (!r) return null; const o = V.duplicar(r); V.transformar(o, [1, 0, 0, 1, m.dx, m.dy]); p.sub = [...p.sub, id]; (V.ativa(d) || d.camadas[0]).filhos.push(o); arrumar(d); return o; }

// ---------- numeração
const ROM = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
export const numero = (n, e = '1') => { if (e === 'i' || e === 'I') { let s = ''; for (const [v, t] of ROM) while (n >= v) { s += t; n -= v; } return e === 'I' ? s.toUpperCase() : s; } if (e === 'a' || e === 'A') { let s = ''; while (n > 0) { s = String.fromCharCode(97 + ((n - 1) % 26)) + s; n = Math.floor((n - 1) / 26); } return e === 'A' ? s.toUpperCase() : s; } return String(n); };
export function secao(d, i) { let s = { p: 0, ini: 1, est: '1', pref: '', marc: '' }; const l = d.pausa?.pr || d.pr; for (const x of d.sec) { const k = l.findIndex((p) => p.id === x.p); if (k >= 0 && k <= i && k >= s.p) s = { ...x, p: k }; } return s; }
export const rotuloPag = (d, i) => { const s = secao(d, i); return s.pref + numero(s.ini + i - s.p, s.est); };

// ---------- composição
let ctx = null; const med = new Map(), met = new Map(); let nmed = 0;
const g2 = () => (ctx = ctx || document.createElement('canvas').getContext('2d'));
export const env = {
  medir(css, t) { let m = med.get(css); if (!m) med.set(css, (m = new Map())); let w = m.get(t); if (w == null) { if (nmed++ > 2e5) { med.clear(); med.set(css, (m = new Map())); nmed = 0; } const g = g2(); if (g.font !== css) g.font = css; m.set(t, (w = g.measureText(t).width)); } return w; },
  metr(css, tam) { let m = met.get(css); if (!m) { g2().font = css; const q = g2().measureText('Hg'); met.set(css, (m = [q.fontBoundingBoxAscent || tam * 0.95, q.fontBoundingBoxDescent || tam * 0.22])); } return m; }, asc: (css, t) => env.metr(css, t)[0], desc: (css, t) => env.metr(css, t)[1],
};
export const fontesMudaram = () => { med.clear(); met.clear(); CX.clear(); V.fontesMudaram(); };
const inv = (t) => C.inversa([...(t || [1, 0, 0, 1]), 0, 0]); export const local = (o) => (o.t ? C.transformar(o.subs, inv(o.t)) : o.subs);
/** Faixas livres numa tira horizontal de um polígono (cantos arredondados, elipse…). */
function tira(polis, y0, y1) { let r = null; for (const y of [y0 + 0.01, (y0 + y1) / 2, y1 - 0.01]) { const xs = []; for (const p of polis) for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; if (a[1] <= y !== b[1] <= y) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1])); } xs.sort((a, b) => a - b); const l = []; for (let i = 0; i + 1 < xs.length; i += 2) l.push([xs[i], xs[i + 1]]); r = r ? r.flatMap((a) => l.map((b) => [Math.max(a[0], b[0]), Math.min(a[1], b[1])]).filter((z) => z[1] > z[0])) : l; } return r || []; }
const ehRet = (s) => s.length === 1 && s[0].p.length === 4 && s[0].p.every((q, i, l) => { const b = l[(i + 1) % 4]; return q.ox === q.x && q.oy === q.y && (Math.abs(q.x - b.x) < 0.01 || Math.abs(q.y - b.y) < 0.01); });
const obst = (d, cs) => { const r = []; for (const c of cs) if (c.vis) for (const o of V.todos(c.filhos)) if (o.tw && o.vis && !o.anc) r.push(o); return r; };
/** Colunas do quadro, em coordenadas locais. */
export function areasDe(d, o, obs = []) {
  const s = local(o), b = C.limites(s); if (!b) return []; const [t, r, bx, l] = o.ins || [0, 0, 0, 0], n = o.col || 1, W = (b.w - l - r - (n - 1) * o.med) / n, ret = ehRet(s), pol = ret ? null : s.map((q) => C.achatar(q, 0.5)), obq = o.igc ? [] : obs.filter((x) => x !== o && x.id !== o.id).map((x) => { const sx = o.t ? C.transformar(x.subs, inv(o.t)) : x.subs, e = x.tw.o; return { m: x.tw.m, b: C.limites(sx), e, pol: x.tw.m === 'forma' ? sx.map((q) => C.achatar(q, 0.5)) : null }; }).filter((x) => x.b && x.b.x - x.e[3] < b.x + b.w && x.b.x + x.b.w + x.e[1] > b.x && x.b.y - x.e[0] < b.y + b.h && x.b.y + x.b.h + x.e[2] > b.y);
  return Array.from({ length: n }, (_, i) => {
    const a = { q: o.id, c: i, x: b.x + l + i * (W + o.med), y: b.y + t, w: W, h: b.h - t - bx, pag: o._pag ?? 0, gy: o._gy ?? 0 }; if (pol || obq.length) { a.vagas = (y0, y1) => { let v = pol ? tira(pol, y0, y1).map((z) => [Math.max(a.x, z[0] + l), Math.min(a.x + a.w, z[1] - r)]) : [[a.x, a.x + a.w]]; for (const q of obq) { if (y1 <= q.b.y - q.e[0] || y0 >= q.b.y + q.b.h + q.e[2]) continue; let f = [[q.b.x - q.e[3], q.b.x + q.b.w + q.e[1]]]; if (q.m === 'saltar' || q.m === 'coluna') f = [[-1e9, 1e9]]; else if (q.pol) { const z = []; for (let y = Math.max(y0 - q.e[2], q.b.y + 0.1); y <= Math.min(y1 + q.e[0], q.b.y + q.b.h); y += 3) z.push(...tira(q.pol, y, y + 0.1)); if (!z.length) continue; f = [[Math.min(...z.map((k) => k[0])) - q.e[3], Math.max(...z.map((k) => k[1])) + q.e[1]]]; } v = v.flatMap(([x0, x1]) => [[x0, Math.min(x1, f[0][0])], [Math.max(x0, f[0][1]), x1]].filter((z) => z[1] - z[0] > 1)); } return v; }; a.saltar = (y0, y1) => (obq.some((q) => q.m === 'coluna' && y1 > q.b.y - q.e[0] && y0 < q.b.y + q.b.h + q.e[2]) ? Infinity : 0); }
    return a; });
}
const compondo = new Set(), CX = new Map(), MARC = /[-]/;
/** Matéria composta: { areas (mesma ordem de `ar`), ar, sobra, pos }. `ger` evita refazer a conta no mesmo estado. */
export function compor(d, k, ger, pag = null) {
  const M = d.mat[k]; if (!M) return null; const ch = `${k}|${pag ?? ''}`, c = CX.get(ch); if (c && c.d === d && c.g === ger && ger != null) return c.r;
  if (compondo.has(ch)) return c?.r || null; compondo.add(ch); try { return recompor(d, k, ger, pag, M, ch, c); } finally { compondo.delete(ch); }
}
function recompor(d, k, ger, pag, M, ch, c) {
  const ix = indice(d, ger), L = d.pausa?.pr || d.pr, noM = d.mestres.some((m) => m.id !== d.ed && m.camadas.some((q) => q.filhos.some((o) => M.qs.includes(o.id)))), cs = noM ? [] : d.camadas, ob = obst(d, cs), qs = M.qs.map((i) => ix.get(i)).filter(Boolean), ar = qs.flatMap((o) => { const p = pagDe(d, o, noM || d.ed ? d.pr : L), i = pag ?? (d.ed ? 0 : L.indexOf(p)); Object.defineProperties(o, { _pag: { value: i + 1, writable: true, configurable: true }, _gy: { value: noM || o.t ? 0 : p.y, writable: true, configurable: true } }); return areasDe(d, o, ob); });
  const vs = T.especiais(M.ps, T.X.variavel), as = T.especiais(M.ps, T.X.ancora), valor = (a, id) => varTexto(d, ger, d.vars?.find((v) => v.id === id), pag ?? (a?.pag ?? 1) - 1, ix.get(a?.q)), objs = as.length ? ancorados(d) : null, tamAnc = (id) => { const o = objs?.get(id), b = o && o.anc.m === 'linha' && V.caixa(o, true); return b ? { w: b.w, h: Math.max(0, b.h + (o.anc.y || 0)) } : null; };
  const key = JSON.stringify([qs.map((o) => [o.subs, o.t, o.ins, o.col, o.med, o.vj, o.igc, o._pag]), ob.map((o) => [o.subs, o.tw]), d.grade, M.ps.some((p) => p.r.some((r) => MARC.test(r.t))) ? [pag, d.sec, L.length, d.ed] : 0, vs.map((x) => ar.map((a) => valor(a, x.x))), as.map((x) => [x.x, tamAnc(x.x)]), d.tav || 0, d.listas || 0]); if (c && c.ps === M.ps && c.ep === d.ep && c.ec === d.ec && c.no === d.notas && c.on === d.optN && c.co === d.cond && c.key === key) { c.g = ger; c.d = d; return c.r; }
  const marca = (f, a, id) => { if (f === T.X.variavel) return valor(a, id); const i = pag ?? (a?.pag ?? 1) - 1; if (d.ed || (noM && pag == null)) return f === T.X.secao ? 'Seção' : d.mestres.find((m) => m.id === d.ed)?.pref || 'A'; if (f === T.X.secao) return secao(d, i).marc; return rotuloPag(d, i + (f === T.X.proxima ? 1 : f === T.X.anterior ? -1 : 0)); };
  const r = fluxo(d, M.ps, ar, env, { marca, ancora: tamAnc }); r.ar = ar; qs.forEach((o) => { if (o.vj && o.vj !== 'topo') r.areas.forEach((a, i) => { if (ar[i].q !== o.id || !a.l.length) return; const s = ar[i].y + ar[i].h - a.usado - a.nh; if (s <= 0) return; if (o.vj === 'just') { const ys = [...new Set(a.l.map((l) => l.y))]; a.l = a.l.map((l) => ({ ...l, y: l.y + (ys.length > 1 ? (s * ys.indexOf(l.y)) / (ys.length - 1) : 0) })); } else { const k = o.vj === 'centro' ? s / 2 : s; a.l = a.l.map((l) => ({ ...l, y: l.y + k })); a.t = a.t.map((t) => ({ ...t, y: t.y + k, cel: t.cel.map((z) => ({ ...z, y: z.y + k })) })); } }); });
  if (CX.size > 800) CX.clear(); CX.set(ch, { d, g: ger, ps: M.ps, ep: d.ep, ec: d.ec, no: d.notas, on: d.optN, co: d.cond, key, r }); return r;
}
// ---------- variáveis de texto, referências e objetos ancorados
const comporS = (d, k, ger) => compor(d, k, ger), MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'], dois = (n) => String(n).padStart(2, '0');
export const data = (t, f = 'dd/MM/aaaa') => { const x = new Date(t); return f.replace(/aaaa|aa|MMMM|MM|dd|d|HH|mm/g, (k) => ({ aaaa: x.getFullYear(), aa: dois(x.getFullYear() % 100), MMMM: MES[x.getMonth()], MM: dois(x.getMonth() + 1), dd: dois(x.getDate()), d: x.getDate(), HH: dois(x.getHours()), mm: dois(x.getMinutes()) })[k]); };
const semEsp = (t) => t.replace(/[\n\t]/g, ' ').replace(/[\ue000-\uf8ff\u00ad]/g, ''), nomeArq = (n) => n.replace(/\.\w+$/, '');
let TI = { d: null, g: null, m: null };
/** Parágrafos com o estilo, na ordem do documento: [{ pag, y, t }]. */
function comEstilo(d, ger, e) {
  if (TI.d !== d || TI.g !== ger || ger == null) TI = { d, g: ger, m: new Map() }; let l = TI.m.get(e); if (l) return l; l = []; const ix = indice(d, ger), P = d.pausa?.pr || d.pr, L = d.pausa?.camadas || d.camadas, nos = new Set([...V.todos(L)].map((o) => o.id));
  for (const [k, M] of Object.entries(d.mat)) { if (!M.ps.some((p) => p.e === e) || !nos.has(M.qs[0])) continue; const r = comporS(d, k, ger); if (!r) continue; r.areas.forEach((a, i) => { const q = ix.get(r.ar[i].q), pag = q ? P.indexOf(pagDe(d, q, P)) : -1; let u = -1; for (const z of a.l) if (z.pi !== u) { u = z.pi; const p = M.ps[u]; if (p?.e === e && z.a === T.inicio(M.ps, u) && T.tamP(p)) l.push({ pag, y: z.y, t: semEsp(T.txtP(p)) }); } }); }
  l.sort((a, b) => a.pag - b.pag || a.y - b.y); TI.m.set(e, l); return l;
}
/** Onde está uma marca de texto: { mt, pos, pi, pag }. */
export function acharMarca(d, ger, id, c = T.X.marca) { for (const [k, M] of Object.entries(d.mat)) { const m = T.especiais(M.ps, c).find((x) => x.x === id); if (!m) continue; const r = comporS(d, k, ger), i = r ? r.areas.findIndex((a) => a.l.some((l) => m.pos >= l.a && m.pos < Math.max(l.b, l.a + 1))) : -1, q = i >= 0 && indice(d, ger).get(r.ar[i].q), P = d.pausa?.pr || d.pr; return { mt: k, pos: m.pos, pi: m.pi, pag: q ? P.indexOf(pagDe(d, q, P)) : -1, y: i >= 0 ? r.areas[i].l.find((l) => m.pos >= l.a && m.pos < Math.max(l.b, l.a + 1)).y : 0 }; } return null; }
export const VARS = { arquivo: 'Nome do arquivo', criado: 'Data de criação', modif: 'Data de modificação', saida: 'Data de saída', ultima: 'Número da última página', cabecalho: 'Cabeçalho contínuo', texto: 'Texto personalizado' };
export function varTexto(d, ger, v, i, q) {
  if (!v) return ''; const L = d.pausa?.pr || d.pr, A = v.antes || '', D2 = v.depois || ''; let t = '';
  if (v.t === 'arquivo') t = nomeArq(d.nome); else if (v.t === 'texto') t = v.tx || ''; else if (v.t === 'ultima') t = rotuloPag(d, L.length - 1); else if (v.t === 'saida') t = data(Date.now(), v.f); else if (v.t === 'criado' || v.t === 'modif') { if (!d[v.t]) return '—'; t = data(d[v.t], v.f); }
  else if (v.t === 'legenda') { const o = [...V.todos(d.camadas)].find((x) => x.id === q?.leg); t = o?.im ? nomeArq(o.im.nome || '') : 'Sem imagem'; } else if (v.t === 'ref') { const m = acharMarca(d, ger, v.m); if (!m) return '?'; t = v.o === 'par' ? semEsp(T.txtP(d.mat[m.mt].ps[m.pi])) : m.pag < 0 ? '?' : rotuloPag(d, m.pag); }
  else if (v.t === 'cabecalho') { if (d.ed) return `<${v.nome}>`; const l = comEstilo(d, ger, v.e), n = l.filter((x) => x.pag === i); t = (n.length ? n[v.q === 'ult' ? n.length - 1 : 0] : l.filter((x) => x.pag < i).pop())?.t || ''; } return t && A + t + D2;
}
export const ancorados = (d) => { const m = new Map(); for (const o of V.todos(d.camadas)) if (o.anc && !m.has(o.anc.id)) m.set(o.anc.id, o); return m; };
/** Põe cada objeto ancorado no lugar do seu caractere. Devolve true quando algo mudou. */
export function ancorar(d, ger) {
  const A = ancorados(d); if (!A.size) return false; const ix = indice(d, ger), falta = new Set(A.keys()); let mudou = false;
  for (const o of V.todos(d.camadas)) if (o.anc && A.get(o.anc.id) !== o) { delete o.anc; mudou = true; } // cópia: fica solta
  for (const [k, M] of Object.entries(d.mat)) { const l = T.especiais(M.ps, T.X.ancora).filter((x) => A.has(x.x)); if (!l.length) continue; const r = compor(d, k, ger); if (!r) continue; r.areas.forEach((a, i) => { for (const L of a.l) for (const z of L.pc) { if (!z.anc || !falta.has(z.anc)) continue; const o = A.get(z.anc), q = ix.get(r.ar[i].q); if (!q) continue; falta.delete(z.anc); const p = C.aplicar([...(q.t || [1, 0, 0, 1]), 0, 0], z.x, L.y); if (o.anc.fora) { delete o.anc.fora; o.vis = true; mudou = true; } let dx, dy; if (o.anc.m === 'linha') { const b = V.caixa(o, true); dx = p[0] - b.x; dy = p[1] - (o.anc.y || 0) - b.y - b.h; } else { const u = o.anc.p || p; dx = p[0] - u[0]; dy = p[1] - u[1]; } if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) { V.transformar(o, [1, 0, 0, 1, dx, dy]); mudou = true; } if (!o.anc.p || o.anc.p[0] !== p[0] || o.anc.p[1] !== p[1]) o.anc = { ...o.anc, p }; } }); }
  for (const id of falta) { const o = A.get(id); if (o.vis) { o.vis = false; o.anc = { ...o.anc, fora: true }; mudou = true; } } return mudou; // o caractere saiu ou não coube
}
export const doQuadro = (r, id) => r.ar.map((a, i) => [a, r.areas[i]]).filter(([a]) => a.q === id);

// ---------- desenho
export function pintarLinhas(g, l, dx = 0, dy = 0) {
  for (const L of l) for (const z of L.pc) {
    const c = z.st.c, x = z.x + dx, y = L.y + (z.dy ?? z.st.dy) + dy; if (z.tipo === 'e' && !c.sub && !c.tac) continue; g.fillStyle = c.cor; g.font = z.st.css; if (z.tipo === 't') { if (z.guia) { const w = env.medir(z.st.css, z.guia) + 1; for (let k = Math.ceil((x + 2) / w) * w; k < x + z.w - w; k += w) g.fillText(z.guia, k, y); } continue; } if (!z.t) continue;
    const sx = c.eh / 100, sy = c.ev / 100; if (sx !== 1 || sy !== 1 || c.trk) { g.save(); g.translate(x, y); g.scale(sx, sy); if (c.trk) { let k = 0; for (const ch of z.t) { g.fillText(ch, k, 0); k += env.medir(z.st.css, ch) + (c.trk * c.tam) / 1000 / sx; } } else g.fillText(z.t, 0, 0); g.restore(); } else if (z.t !== ' ') g.fillText(z.t, x, y);
    if (c.sub) g.fillRect(x, y + c.tam * 0.1, z.w, c.tam * 0.055); if (c.tac) g.fillRect(x, y - c.tam * 0.28, z.w, c.tam * 0.055);
  }
}
export function pintarTabela(g, T0, tab) { for (const c of T0.cel) { if (c.fill) { g.fillStyle = c.fill; g.fillRect(c.x, c.y, c.w, c.h); } } for (const s of tracosTab(T0, tab)) { g.strokeStyle = s.c; g.lineWidth = s.w; g.beginPath(); g.moveTo(...s.a); g.lineTo(...s.b); g.stroke(); } for (const c of T0.cel) pintarLinhas(g, c.l, c.x + c.dx, c.y + c.dy); }
/** Conteúdo do quadro: imagem recortada ou linhas de texto. `pag`: índice da página quando o quadro vem da mestre. */
export function pintarQuadro(g, d, o, p, { ger, pag = null, pronto, disp } = {}) {
  if (o.im && disp === 'rapida') { g.save(); g.fillStyle = '#bdbdc2'; g.fill(p, o.regra || 'nonzero'); g.restore(); } else if (o.im && o.disp === 'rapida' && disp !== 'alta') { g.save(); g.fillStyle = '#bdbdc2'; g.fill(p, o.regra || 'nonzero'); g.restore(); } else if (o.im) { const i = V.imagem(o.im.src, pronto); if (i.complete && i.naturalWidth) { g.save(); g.clip(p, o.regra || 'nonzero'); g.shadowColor = 'transparent'; g.transform(...o.im.m); if (o.im.rec?.length) { g.beginPath(); C.tracar(g, o.im.rec); g.clip('evenodd'); } if (disp === 'alta' || o.disp === 'alta') g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, o.im.w, o.im.h); g.restore(); } }
  if (o.q !== 'texto') return; const r = compor(d, o.mt, ger, pag); if (!r) return; g.save(); if (o.t) g.transform(...o.t, 0, 0); g.textBaseline = 'alphabetic'; for (const [, a] of doQuadro(r, o.id)) { pintarLinhas(g, a.l); for (const t of a.t) pintarTabela(g, t, d.mat[o.mt].ps[t.pi].tab); if (a.regua) { g.fillStyle = a.regua.c; g.fillRect(a.regua.x, a.regua.y, a.regua.w, a.regua.e); } for (const n of a.n) pintarLinhas(g, n.l, n.x, n.y); } g.restore();
}

// ---------- ponto ↔ posição no texto
/** Posição no texto em (x, y) do documento: { mt, cel, pos }. */
export function posEm(d, o, x, y, ger) {
  const r = compor(d, o.mt, ger), [X, Y] = o.t ? C.aplicar(inv(o.t), x, y) : [x, y], as = doQuadro(r, o.id); let m = null, md = Infinity;
  for (const [a, f] of as) { for (const n of f.n) if (X >= n.x - 2 && X <= n.x + n.w + 2 && Y >= n.y && Y <= n.y + n.h) return { mt: o.mt, cel: ['n', n.id], pos: emLinhas(n.l, X - n.x, Y - n.y) }; for (const t of f.t) if (X >= t.x && X <= t.x + t.w && Y >= t.y && Y <= t.y + t.h) { const c = t.cel.find((q) => X >= q.x && X <= q.x + q.w && Y >= q.y && Y <= q.y + q.h); if (c) return { mt: o.mt, cel: [t.pi, c.i, c.j], pos: emLinhas(c.l, X - c.x - c.dx, Y - c.y - c.dy) }; } const dx = Math.max(a.x - X, 0, X - a.x - a.w); for (const L of f.l) { const dy = Math.max(L.y - L.asc - Y, 0, Y - L.y - L.desc), lx = L.pc[0]?.x ?? L.x, u = L.pc[L.pc.length - 1], q = dx * 1e4 + dy * 10 + Math.max(lx - X, 0, X - (u ? u.x + u.w : lx)) * 0.001; if (q < md) { md = q; m = L; } } }
  if (!m) { const t = T.tam(d.mat[o.mt].ps); return { mt: o.mt, cel: null, pos: Math.min(t, Math.max(0, r.pos ?? t)) }; } return { mt: o.mt, cel: null, pos: posEmLinha(env, m, X) };
}
function emLinhas(l, x, y) { let m = l[0], d = Infinity; for (const L of l) { const q = Math.max(L.y - L.asc - y, 0, y - L.y - L.desc); if (q < d) { d = q; m = L; } } return m ? posEmLinha(env, m, x) : 0; }
/** Todas as linhas em que o cursor pode estar: [{ L, o (quadro), dx, dy }]. */
export function linhasDe(d, mt, cel, ger) { const r = compor(d, mt, ger), ix = indice(d, ger), l = []; if (!r) return l; r.areas.forEach((a, i) => { const o = ix.get(r.ar[i].q); if (cel?.[0] === 'n') { for (const n of a.n) if (n.id === cel[1]) for (const L of n.l) l.push({ L, o, dx: n.x, dy: n.y }); } else if (cel) { for (const t of a.t) if (t.pi === cel[0]) for (const c of t.cel) if (c.i === cel[1] && c.j === cel[2] && !c.rep) for (const L of c.l) l.push({ L, o, dx: c.x + c.dx, dy: c.y + c.dy }); } else for (const L of a.l) l.push({ L, o, dx: 0, dy: 0 }); }); return l; }
export function linhaDe(ls, pos) { let k = ls.findIndex(({ L }) => pos >= L.a && pos < L.b); if (k < 0) { for (let i = ls.length - 1; i >= 0; i--) if (pos >= ls[i].L.a && pos <= ls[i].L.b) return i; k = ls.length - 1; } return k; }
export const xDe = (L, pos) => xEmLinha(env, L, pos); export const posX = (L, x) => posEmLinha(env, L, x);

export const clonar = (d) => ({ ...V.clonar(d), mestres: d.mestres.map((m) => (m.id === d.ed ? m : { ...m, camadas: V.clonar({ ...d, camadas: m.camadas, pr: m.pr }).camadas, pr: m.pr.map((p) => ({ ...p })) })), pausa: d.pausa ? { ...d.pausa, pr: d.pausa.pr.map((p) => ({ ...p })), camadas: V.clonar({ ...d, camadas: d.pausa.camadas }).camadas } : null });
