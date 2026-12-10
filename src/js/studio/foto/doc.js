// Documento da Foto: árvore de camadas (índice 0 = embaixo), composição e histórico. Puro, sem DOM.
import { Plano, dePixels } from './plano.js';
import { misturar } from './mistura.js';
import { AJUSTES } from './ajustes.js';
import { calcular, margem, temEstilo, pintarDegrade } from './estilos.js';
import { hex2rgb } from '../cor.js';

let N = 1;
export const novoId = () => N++;
export const camada = (o = {}) => ({ id: novoId(), nome: 'Camada', tipo: 'px', vis: true, op: 1, fill: 1, modo: 'normal', x: 0, y: 0, px: null, mask: null, maskOn: true, maskLig: true, mx: 0, my: 0, clip: false, trava: {}, cor: '', est: null, ...o, ...(o.tipo === 'grupo' ? { filhos: o.filhos || [], aberto: o.aberto ?? true, modo: o.modo || 'passar' } : {}), ...(!o.tipo || o.tipo === 'px' ? { px: o.px || new Plano(4) } : {}) });
export function novoDoc({ w = 1920, h = 1080, res = 72, fundo = '#ffffff', nome = 'Sem título-1' } = {}) {
  const d = { w, h, res, nome, path: null, camadas: [], ativas: [], sel: null, alfas: [], guias: [], caminhos: [], contagem: [], notas: [] };
  const c = fundo === 'transparente' ? camada({ nome: 'Camada 1' }) : camada({ nome: 'Plano de Fundo', fundo: true, px: cheio(w, h, fundo) });
  d.camadas.push(c); d.ativas = [c.id];
  return d;
}
export function cheio(w, h, hex, a = 255) { const [r, g, b] = hex2rgb(hex), d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < d.length; i += 4) { d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a; } return dePixels(w, h, d); }

// ---------- árvore
export function* todas(lista) { for (const c of lista) { yield c; if (c.filhos) yield* todas(c.filhos); } }
export function achar(doc, id, lista = doc.camadas, pai = null) { for (let i = 0; i < lista.length; i++) { const c = lista[i]; if (c.id === id) return { c, lista, i, pai }; if (c.filhos) { const r = achar(doc, id, c.filhos, c); if (r) return r; } } return null; }
export const ativa = (doc) => achar(doc, doc.ativas[doc.ativas.length - 1])?.c || null;
/** Camadas selecionadas na ordem da árvore, sem filhos de grupos já selecionados. */
export function selecionadas(doc) { const o = [], an = (l) => l.forEach((c) => { if (doc.ativas.includes(c.id)) o.push(c); else if (c.filhos) an(c.filhos); }); an(doc.camadas); return o; }
/** Camadas escolhidas e as vinculadas a elas (andam juntas). */
export function comVinculos(doc) { const l = selecionadas(doc), e = new Set(l.map((c) => c.elo).filter(Boolean)); if (!e.size) return l; return [...l, ...[...todas(doc.camadas)].filter((c) => e.has(c.elo) && !l.includes(c))]; }
export function inserir(doc, nova, acimaDe = doc.ativas[doc.ativas.length - 1]) { const r = acimaDe != null && achar(doc, acimaDe); if (!r) doc.camadas.push(nova); else if (r.c.tipo === 'grupo' && r.c.aberto) r.c.filhos.push(nova); else r.lista.splice(r.i + 1, 0, nova); doc.ativas = [nova.id]; return nova; }
export function remover(doc, id) { const r = achar(doc, id); if (r) r.lista.splice(r.i, 1); return r; }
const cp = (o) => (o ? JSON.parse(JSON.stringify(o)) : o);
const clonarC = (c) => ({ ...c, ...(c.txt ? { txt: cp(c.txt) } : {}), ...(c.forma ? { forma: cp(c.forma) } : {}), ...(c.vm ? { vm: { ...c.vm, subs: cp(c.vm.subs) } } : {}), px: c.px?.clone() || null, mask: c.mask?.clone() || null, trava: { ...c.trava }, ...(c.filhos ? { filhos: c.filhos.map(clonarC) } : {}) });
/** Cópia rasa para o histórico: ladrilhos de pixel são compartilhados até alguém escrever neles. */
export const clonar = (d) => ({ ...d, camadas: d.camadas.map(clonarC), ativas: [...d.ativas], sel: d.sel?.clone() || null, alfas: d.alfas.map((a) => ({ ...a, p: a.p.clone() })), guias: d.guias.map((g) => ({ ...g })), caminhos: JSON.parse(JSON.stringify(d.caminhos)), contagem: [...d.contagem], amostras: (d.amostras || []).map((a) => [...a]), notas: d.notas.map((n) => ({ ...n })), comps: cp(d.comps || []), estTx: cp(d.estTx || []) });
export function duplicar(c, sufixo = ' copiar') { const q = clonarC(c), r = (x) => { x.id = novoId(); x.filhos?.forEach(r); }; r(q); q.nome += sufixo; if (q.fundo) { q.fundo = false; } return q; }

// ---------- fontes de pixel
const padroes = new Map();
export const definirPadroes = (l) => { padroes.clear(); for (const p of l) padroes.set(p.id, p); };
export const padrao = (id) => padroes.get(id) || [...padroes.values()][0];
function fonte(c, R, doc) {
  const { x, y, w, h, passo } = R;
  if (c.tipo !== 'cheia') return c.px ? c.px.ler(x - c.x, y - c.y, w, h, passo) : new Uint8ClampedArray(w * h * 4);
  const o = new Uint8ClampedArray(w * h * 4), q = c.cheia;
  if (q.tipo === 'cor') { const [r, g, b] = hex2rgb(q.cor); for (let i = 0; i < o.length; i += 4) { o[i] = r; o[i + 1] = g; o[i + 2] = b; o[i + 3] = 255; } return o; }
  if (q.tipo === 'degrade') { const k = `${doc.w},${doc.h},${JSON.stringify(q.v)}`; if (c._dg?.k !== k) c._dg = { k, e: Math.max(1, Math.ceil(Math.max(doc.w, doc.h) / 1024)) }; if (!c._dg.d) { const e = c._dg.e; c._dg.w = Math.ceil(doc.w / e); c._dg.h = Math.ceil(doc.h / e); c._dg.d = pintarDegrade(c._dg.w, c._dg.h, q.v.g && { tipo: 'linear', ang: 90, ...q.v }); }
    const g = c._dg; for (let j = 0, i = 0; j < h; j++) { const Y = Math.min(g.h - 1, Math.max(0, ((y + j * passo) / g.e) | 0)); for (let k2 = 0; k2 < w; k2++, i += 4) { const s = (Y * g.w + Math.min(g.w - 1, Math.max(0, ((x + k2 * passo) / g.e) | 0))) * 4; o[i] = g.d[s]; o[i + 1] = g.d[s + 1]; o[i + 2] = g.d[s + 2]; o[i + 3] = g.d[s + 3]; } } return o; }
  const P = padrao(q.v.pad); if (P) { const e = 100 / (q.v.esc || 100), m = (a, b) => ((a % b) + b) % b; for (let j = 0, i = 0; j < h; j++) for (let k = 0; k < w; k++, i += 4) { const s = (m(Math.floor((y + j * passo) * e), P.h) * P.w + m(Math.floor((x + k * passo) * e), P.w)) * 4; o[i] = P.d[s]; o[i + 1] = P.d[s + 1]; o[i + 2] = P.d[s + 2]; o[i + 3] = P.d[s + 3]; } }
  return o;
}
function mascara(c, R) {
  const m = c.mask && c.maskOn ? c.mask.ler(R.x - c.mx, R.y - c.my, R.w, R.h, R.passo) : null, v = c.vm; if (!v?.p || v.on === false) return m;
  const q = v.p.ler(R.x - c.x - (v.x || 0), R.y - c.y - (v.y || 0), R.w, R.h, R.passo); if (m) for (let i = 0; i < q.length; i++) q[i] = (q[i] * m[i]) / 255; return q;
}

/** Planos dos efeitos da camada, em cache enquanto pixels, máscara e estilo não mudam. */
export function efeitos(c) {
  const k = `${c.px.ver}|${c.mask && c.maskOn ? c.mask.ver + ',' + (c.mx - c.x) + ',' + (c.my - c.y) : ''}|${c.vm?.p && c.vm.on !== false ? c.vm.p.ver + ',' + (c.vm.x || 0) + ',' + (c.vm.y || 0) : ''}|${JSON.stringify(c.est)}`;
  if (c._ef?.k === k) return c._ef;
  const l = c.px.limites(); if (!l) return (c._ef = { k, sob: [], sobre: [] });
  const m = margem(c.est), x = l.x - m, y = l.y - m, w = l.w + 2 * m, h = l.h + 2 * m, d = c.px.ler(x, y, w, h), A = new Uint8ClampedArray(w * h), M = mascara(c, { x: x + c.x, y: y + c.y, w, h, passo: 1 });
  for (let i = 0; i < A.length; i++) A[i] = M ? (d[i * 4 + 3] * M[i]) / 255 : d[i * 4 + 3];
  const r = calcular(A, w, h, c.est, { x: m, y: m, w: l.w, h: l.h }, padrao), emb = (e) => ({ n: e.n, p: dePixels(w, h, e.d, 4, x, y), modo: e.modo, op: e.op });
  return (c._ef = { k, sob: r.sob.map(emb), sobre: r.sobre.map(emb) });
}

function aplicarAjuste(dst, c, R, mask) {
  const t = dst.slice(), a = AJUSTES[c.aj.id], k = c.aj; if (!k._f || k._v !== k.v) { Object.defineProperty(k, '_f', { value: a.fn(k.v), writable: true, configurable: true }); Object.defineProperty(k, '_v', { value: k.v, writable: true, configurable: true }); }
  k._f(t); for (let i = 3; i < t.length; i += 4) t[i] = 255;
  misturar(dst, t, c.modo === 'passar' ? 'normal' : c.modo, c.op * c.fill, mask, true, R.w, R.x, R.y);
}
/** Prancheta (#176): o conteúdo do grupo fica recortado no retângulo dela, sobre a cor de fundo (se houver). */
function prancha(buf, c, R) {
  const b = retPb(c), f = c.pb.fundo ? hex2rgb(c.pb.fundo) : null;
  for (let j = 0, i = 0; j < R.h; j++) { const Y = R.y + j * R.passo, dy = Y >= b.y && Y < b.y + b.h; for (let k = 0; k < R.w; k++, i += 4) { const X = R.x + k * R.passo; if (!dy || X < b.x || X >= b.x + b.w) { buf[i] = buf[i + 1] = buf[i + 2] = buf[i + 3] = 0; continue; } if (f) { const a = buf[i + 3] / 255; buf[i] = buf[i] * a + f[0] * (1 - a); buf[i + 1] = buf[i + 1] * a + f[1] * (1 - a); buf[i + 2] = buf[i + 2] * a + f[2] * (1 - a); buf[i + 3] = 255; } } }
}
/** Retângulo da prancheta no documento (o pb é relativo ao x, y do grupo, que acompanha cortes e deslocamentos). */
export const retPb = (c) => ({ x: c.pb.x + c.x, y: c.pb.y + c.y, w: c.pb.w, h: c.pb.h });
/** Pranchetas do documento (grupos de topo com pb). */
export const pranchetas = (doc) => doc.camadas.filter((c) => c.tipo === 'grupo' && c.pb);
function comporLista(lista, R, dst, doc, so) {
  for (let i = 0; i < lista.length; i++) {
    const c = lista[i], cortes = []; if (!c.clip || !i) while (lista[i + 1]?.clip) { cortes.push(lista[i + 1]); i++; }
    if (!c.vis) continue;
    const m = mascara(c, R);
    if (c.tipo === 'ajuste') { aplicarAjuste(dst, c, R, m); continue; }
    let buf;
    if (c.tipo === 'grupo') {
      if (c.modo === 'passar' && !cortes.length && !c.pb) {
        if (c.op >= 1 && !m) { comporLista(c.filhos, R, dst, doc, so); continue; }
        const t = dst.slice(); comporLista(c.filhos, R, t, doc, so);
        for (let p = 0, q = 0; p < dst.length; p += 4, q++) { const k = c.op * (m ? m[q] / 255 : 1); if (!k) continue; const a0 = dst[p + 3], a1 = t[p + 3], a = a0 + (a1 - a0) * k; for (let z = 0; z < 3; z++) dst[p + z] = a ? (dst[p + z] * a0 * (1 - k) + t[p + z] * a1 * k) / a : 0; dst[p + 3] = a; }
        continue;
      }
      buf = new Uint8ClampedArray(dst.length); comporLista(c.filhos, R, buf, doc, so); if (c.pb) prancha(buf, c, R);
    } else buf = fonte(c, R, doc);
    for (const k of cortes) { if (!k.vis) continue; const km = mascara(k, R); if (k.tipo === 'ajuste') aplicarAjuste(buf, k, R, km); else { let s; if (k.tipo === 'grupo') { s = new Uint8ClampedArray(dst.length); comporLista(k.filhos, R, s, doc, so); } else s = fonte(k, R, doc); misturar(buf, s, k.modo === 'passar' ? 'normal' : k.modo, k.op * k.fill, km, true, R.w, R.x, R.y); } }
    const ef = c.px && temEstilo(c) ? efeitos(c) : null;
    if (ef) for (const e of ef.sob) misturar(dst, e.p.ler(R.x - c.x, R.y - c.y, R.w, R.h, R.passo), e.modo, e.op * c.op);
    misturar(dst, buf, c.modo === 'passar' ? 'normal' : c.modo, c.op * c.fill, m, false, R.w, R.x, R.y);
    if (ef) for (const e of ef.sobre) misturar(dst, e.p.ler(R.x - c.x, R.y - c.y, R.w, R.h, R.passo), e.modo, e.op * c.op);
  }
  return dst;
}
/** RGBA composto da região; `passo` > 1 amostra (prévia rápida). `lista` limita a algumas camadas. */
export const compor = (doc, x = 0, y = 0, w = doc.w, h = doc.h, passo = 1, lista = doc.camadas) => comporLista(lista, { x, y, w, h, passo }, new Uint8ClampedArray(w * h * 4), doc);
/** Pixels da própria camada com máscara, estilo e opacidade (para mesclar e rasterizar). */
export const comporCamada = (doc, c, x = 0, y = 0, w = doc.w, h = doc.h) => comporLista([{ ...c, vis: true, clip: false, modo: c.tipo === 'grupo' && c.modo === 'passar' ? 'passar' : 'normal' }], { x, y, w, h, passo: 1 }, new Uint8ClampedArray(w * h * 4), doc);

/** Retângulo ocupado por uma camada na tela (com efeitos), ou null = documento inteiro. */
export function caixa(c) { if (c.pb) return retPb(c); if (c.filhos) { let r = null; for (const f of c.filhos) r = uniao(r, caixa(f)); return r; } const l = c.px?.limites(); return l ? { x: l.x + c.x, y: l.y + c.y, w: l.w, h: l.h } : null; }
export const uniao = (a, b) => (!a ? b : !b ? a : { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.max(a.x + a.w, b.x + b.w) - Math.min(a.x, b.x), h: Math.max(a.y + a.h, b.y + b.h) - Math.min(a.y, b.y) });
export const inter = (a, b) => { const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y), w = Math.min(a.x + a.w, b.x + b.w) - x, h = Math.min(a.y + a.h, b.y + b.h) - y; return w > 0 && h > 0 ? { x, y, w, h } : null; };

// ---------- histórico
export class Historico {
  constructor(doc, nome = 'Abrir', max = 50) { this.max = max; this.l = [{ nome, doc: clonar(doc) }]; this.i = 0; this.origem = this.l[0].doc; this.fotos = [{ nome: doc.nome, doc: this.l[0].doc }]; }
  registrar(doc, nome) { this.l.length = this.i + 1; this.l.push({ nome, doc: clonar(doc) }); if (this.l.length > this.max) this.l.shift(); this.i = this.l.length - 1; }
  ir(i) { if (i < 0 || i >= this.l.length) return null; this.i = i; return clonar(this.l[i].doc); }
}
