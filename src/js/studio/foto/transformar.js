// Transformação livre (escala, rotação, inclinação, distorção e perspectiva) e operações que mexem no documento inteiro.
import { el } from '../../util.js';
import { num, btnIcone, lista } from '../ui.js';
import { I } from '../icones.js';
import * as D from './doc.js';
import * as C from '../caminho.js';
import { Plano, dePixels } from './plano.js';
import { misturar } from './mistura.js';
import { tela, paraTela, deTela } from './foto.js';
import { redesenhar } from './texto.js';
import { desenharObj, rasterVm, fonteObj } from './inteligente.js';
import { deformarMalha, bezier, controles, grade, marionete, ajustarBezier, deformaTexto, ESTILOS_TEXTO } from './malha.js';

/** Homografia 3×3 que leva o retângulo r aos quatro cantos q. */
export function homografia(r, q) {
  const [a, b, c, d] = q, sx = a[0] - b[0] + c[0] - d[0], sy = a[1] - b[1] + c[1] - d[1]; let g = 0, h = 0;
  if (Math.abs(sx) > 1e-6 || Math.abs(sy) > 1e-6) { const x1 = b[0] - c[0], y1 = b[1] - c[1], x2 = d[0] - c[0], y2 = d[1] - c[1], k = x1 * y2 - x2 * y1 || 1e-9; g = (sx * y2 - x2 * sy) / k; h = (x1 * sy - sx * y1) / k; }
  const m = [b[0] - a[0] + g * b[0], d[0] - a[0] + h * d[0], a[0], b[1] - a[1] + g * b[1], d[1] - a[1] + h * d[1], a[1], g, h, 1], w = r.w || 1, v = r.h || 1;
  return [m[0] / w, m[1] / v, m[2] - (m[0] * r.x) / w - (m[1] * r.y) / v, m[3] / w, m[4] / v, m[5] - (m[3] * r.x) / w - (m[4] * r.y) / v, g / w, h / v, 1 - (g * r.x) / w - (h * r.y) / v];
}
export const ap = (m, x, y) => { const w = m[6] * x + m[7] * y + m[8]; return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w]; };
export function inv3(m) { const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = f * g - d * i, K = d * h - e * g, k = a * A + b * B + c * K || 1e-12; return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, K, b * g - a * h, a * e - b * d].map((v) => v / k); }
const afim = (m) => Math.abs(m[6]) < 1e-9 && Math.abs(m[7]) < 1e-9;
export const deAfim = (m) => [m[0], m[2], m[4], m[1], m[3], m[5], 0, 0, 1];
/** Deforma a região { x, y, w, h, d } por m (3×3). */
export function deformar(s, m, suave = true) {
  const k = [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]].map((q) => ap(m, ...q)), X = Math.floor(Math.min(...k.map((q) => q[0])) + 1e-4), Y = Math.floor(Math.min(...k.map((q) => q[1])) + 1e-4), W = Math.max(1, Math.ceil(Math.max(...k.map((q) => q[0])) - 1e-4) - X), H = Math.max(1, Math.ceil(Math.max(...k.map((q) => q[1])) - 1e-4) - Y);
  if (W * H > 2e8 || !Number.isFinite(W * H)) throw new Error('Transformação grande demais.');
  if (afim(m)) { const c = tela(W, H), g = c.getContext('2d'); g.imageSmoothingEnabled = suave; g.imageSmoothingQuality = 'high'; g.setTransform(m[0], m[3], m[1], m[4], m[2] - X, m[5] - Y); s.cv = s.cv || paraTela(s.d, s.w, s.h); g.drawImage(s.cv, s.x, s.y); return { x: X, y: Y, w: W, h: H, d: deTela(c) }; }
  const v = inv3(m), o = new Uint8ClampedArray(W * H * 4), d = s.d, w = s.w, h = s.h;
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
    const [px, py] = ap(v, X + x + 0.5, Y + y + 0.5), fx = px - s.x - 0.5, fy = py - s.y - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy); if (x0 < -1 || y0 < -1 || x0 >= w || y0 >= h) continue; const u = fx - x0, t = fy - y0; let a = 0, R = 0, G = 0, B = 0;
    for (let q = 0; q < 4; q++) { const X2 = x0 + (q & 1), Y2 = y0 + (q >> 1); if (X2 < 0 || Y2 < 0 || X2 >= w || Y2 >= h) continue; const j = (Y2 * w + X2) * 4, p = (q & 1 ? u : 1 - u) * (q >> 1 ? t : 1 - t) * d[j + 3]; a += p; R += d[j] * p; G += d[j + 1] * p; B += d[j + 2] * p; }
    if (a) { o[i] = R / a; o[i + 1] = G / a; o[i + 2] = B / a; o[i + 3] = a; }
  }
  return { x: X, y: Y, w: W, h: H, d: o };
}
const regiao = (p) => { const l = p.limites(); return l && { ...l, d: p.ler(l.x, l.y, l.w, l.h) }; };
export const mul3 = (p, q) => [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => p[i * 3] * q[j] + p[i * 3 + 1] * q[3 + j] + p[i * 3 + 2] * q[6 + j]));
const desl = (m, x, y, X = x, Y = y) => mul3([1, 0, -X, 0, 1, -Y, 0, 0, 1], mul3(m, [1, 0, x, 0, 1, y, 0, 0, 1]));
const pontos = (subs, m) => subs.map((s) => ({ ...s, p: s.p.map((q) => { const a = ap(m, q.x, q.y), b = ap(m, q.ix, q.iy), c = ap(m, q.ox, q.oy); return C.pt(...a, ...b, ...c); }) }));
const deformaPlano = (p, m, suave) => { const r = regiao(p); if (!r) return new Plano(p.n, p.fundo); const o = deformar(r, m, suave); return dePixels(o.w, o.h, o.d, 4, o.x, o.y); };
export function deformaMasc(p, m, suave, area) { const r = p.fundo ? area || p.limites() : p.limites(); if (!r) return p; const a = p.ler(r.x, r.y, r.w, r.h), d = new Uint8ClampedArray(a.length * 4), f = p.fundo; for (let i = 0; i < a.length; i++) d[i * 4 + 3] = f ? 255 - a[i] : a[i]; const o = deformar({ ...r, d }, m, suave), b = new Uint8ClampedArray(o.w * o.h); for (let i = 0; i < b.length; i++) b[i] = f ? 255 - o.d[i * 4 + 3] : o.d[i * 4 + 3]; return new Plano(1, f).gravar(o.x, o.y, o.w, o.h, b); }
/** Deforma uma camada (texto e forma continuam editáveis quando a transformação é afim). */
function deformaCamada(c, m, suave = true, px0 = c.px) {
  if (c.mask && c.maskLig !== false) { c.mask = deformaMasc(c.mask, desl(m, c.mx, c.my), suave); }
  if (c.vm && c.vm.lig !== false) { c.vm = { ...c.vm, subs: pontos(c.vm.subs, desl(m, c.x + (c.vm.x || 0), c.y + (c.vm.y || 0))) }; rasterVm(c); }
  if (!c.px) return;
  if (c.so) { const k = desl(m, c.x, c.y), s = mul3(k, c.so.m); return desenharObj(c, { ...c.so, m: s.map((v) => v / s[8]), ...(c.so.wp ? { wp: c.so.wp.map((p) => ap(k, ...p)) } : {}) }); }
  if (afim(m) && c.txt) { const t = c.txt, o = t.m || [1, 0, 0, 1, 0, 0], L = [m[0], m[3], m[1], m[4], 0, 0], [x, y] = ap(m, c.x + t.x + o[4], c.y + t.y + o[5]); t.m = C.mult(L, [o[0], o[1], o[2], o[3], 0, 0]); t.x = x - c.x; t.y = y - c.y; return redesenhar(c); }
  if (afim(m) && c.forma) { const k = desl(m, c.x, c.y); c.forma = { ...c.forma, subs: C.transformar(c.forma.subs, [k[0], k[3], k[1], k[4], k[2], k[5]]) }; return redesenhar(c); }
  if (c.txt || c.forma) { c.tipo = 'px'; c.txt = c.forma = null; } c.px = deformaPlano(px0, desl(m, c.x, c.y), suave);
}

export function criarTransformar(A) {
  let t = null, g = null; const S2 = () => A.palco;
  const iniciar = (modo = 'livre', { copia = false, selecao = false } = {}) => {
    if (t) { t.modo = modo; if (modo === 'warp' || modo === 'marionete') entrarMalha(modo); A.casca.pintarOpcoes(); A.palco.sobrepor(); return; } const d = A.d;
    if (selecao) { const r = d.sel.limites(); t = { modo, r, sel: d.sel, so: true }; }
    else if (d.sel && A.c?.tipo === 'px') { const c = A.c, orig = c.px.clone(), p = A.recortar(c, d.sel, !copia); t = { modo, r: p.l, fl: { c, orig, base: c.px.clone(), s: { ...p.l, d: p.d } }, sel: d.sel }; }
    else {
      if (copia) d.ativas = D.selecionadas(d).map((c) => { const r = D.achar(d, c.id), q = D.duplicar(c); r.lista.splice(r.i + 1, 0, q); return q.id; });
      const l = [...D.todas(D.selecionadas(d))].filter((c) => c.px && !c.fundo && !c.trava?.p && !c.trava?.o), r = l.reduce((a, c) => D.uniao(a, D.caixa(c)), null); if (!r) { A.aviso(A.c?.fundo ? 'Desbloqueie o Plano de Fundo (duplo clique na camada) para transformar.' : 'Nada para transformar nesta camada.'); return; }
      t = { modo, r, l: l.map((c) => ({ c, px: c.px, mask: c.mask, x: c.x, y: c.y, txt: c.txt && { ...c.txt }, forma: c.forma, tipo: c.tipo, s: regiao(c.px) })) };
    }
    const r = t.r; t.q = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]]; t.q0 = t.q.map((k) => [...k]); t.antes = r; if (modo === 'warp' || modo === 'marionete') entrarMalha(modo); A.semFormigas = true; A.casca.pintarOpcoes(); A.palco.sobrepor(); A.cursor();
  };
  const m = () => homografia(t.r, t.q);
  // ---- malha: Deformar (superfície 4×4) e marionete (pinos)
  function entrarMalha(modo) {
    if (t.so) { t.modo = 'livre'; return; } if (t.q.some((p, i) => Math.hypot(p[0] - t.q0[i][0], p[1] - t.q0[i][1]) > 0.01)) { const antes = t; fim(true); t = null; iniciar(modo); void antes; return; }
    const o = t.l?.length === 1 && t.l[0].c.so && modo === 'warp' ? t.l[0] : null; t.malha = modo; t.pinos = []; t.est = { estilo: 'livre', dobra: 50, hor: 0, vert: 0 };
    if (o) { const so = o.c.so, { w, h } = so.doc; o.src = fonteObj(so); t.qs = [[0, 0], [w, 0], [w, h], [0, h]].map((p) => { const k = ap(so.m, ...p); return [k[0] + o.c.x, k[1] + o.c.y]; }); t.wp = so.wp ? so.wp.map((p) => [p[0] + o.c.x, p[1] + o.c.y]) : controles(t.qs); } else t.wp = controles((t.qs = t.q));
    t.wp0 = JSON.stringify(t.wp);
  }
  const gradeT = () => { if (t.malha === 'warp') return grade(16, 16, (u, v) => bezier(t.wp, u, v)); const f = marionete(t.pinos), r = t.r; return grade(24, 24, (u, v) => f(r.x + u * r.w, r.y + v * r.h)); }, nG = () => (t.malha === 'warp' ? 16 : 24);
  const orig = (k) => k.src || (k.sm = k.sm || { w: t.r.w, h: t.r.h, d: k.px.ler(t.r.x - k.x, t.r.y - k.y, t.r.w, t.r.h) });
  const mascMalha = (p, x, y, P, n) => { const r = t.r, f = p.fundo, a = p.ler(r.x - x, r.y - y, r.w, r.h), d = new Uint8ClampedArray(a.length * 4); for (let i = 0; i < a.length; i++) d[i * 4 + 3] = f ? 255 - a[i] : a[i]; const o = deformarMalha({ w: r.w, h: r.h, d }, n, n, P), b = new Uint8ClampedArray(o.w * o.h); for (let i = 0; i < b.length; i++) b[i] = f ? 255 - o.d[i * 4 + 3] : o.d[i * 4 + 3]; return new Plano(1, f).gravar(o.x - x, o.y - y, o.w, o.h, b); };
  const mudouMalha = () => (t.malha === 'warp' ? JSON.stringify(t.wp) !== t.wp0 : t.pinos.some(([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.01));
  const predef = () => { const e = t.est, q = t.qs, w = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]), h = Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]), f = deformaTexto(e, w, h), M = homografia({ x: 0, y: 0, w, h }, q); t.wp = e.estilo === 'livre' ? controles(q) : ajustarBezier((u, v) => ap(M, ...f(u, v))); previa(); };
  const caixaQ = () => { const xs = t.q.map((k) => k[0]), ys = t.q.map((k) => k[1]), x = Math.floor(Math.min(...xs)) - 2, y = Math.floor(Math.min(...ys)) - 2; return { x, y, w: Math.ceil(Math.max(...xs)) + 2 - x, h: Math.ceil(Math.max(...ys)) + 2 - y }; };
  let q1 = 0;
  const previa = () => { if (!q1) q1 = requestAnimationFrame(() => { q1 = 0; if (t) aplicar(); }); A.palco.sobrepor(); A.casca.pintarOpcoes(); };
  function aplicar() {
    try {
      if (t.malha) {
        const P = gradeT(), n = nG(), xs = P.map((p) => p[0]), ys = P.map((p) => p[1]), cx = { x: Math.floor(Math.min(...xs)) - 2, y: Math.floor(Math.min(...ys)) - 2 }; cx.w = Math.ceil(Math.max(...xs)) + 2 - cx.x; cx.h = Math.ceil(Math.max(...ys)) + 2 - cx.y;
        if (t.fl) { const { c, base, s } = t.fl, o = deformarMalha(s, n, n, P); c.px = base.clone(); const b = c.px.ler(o.x - c.x, o.y - c.y, o.w, o.h); misturar(b, o.d); c.px.gravar(o.x - c.x, o.y - c.y, o.w, o.h, b); } else for (const k of t.l) { const o = deformarMalha(orig(k), n, n, P); k.c.px = dePixels(o.w, o.h, o.d, 4, o.x - k.c.x, o.y - k.c.y); }
        A.mudou(t.l?.some((k) => k.c.est) ? null : D.uniao(cx, t.antes)); t.antes = cx; return;
      }
      const M = m(); if (t.so) return; if (t.fl) { const { c, base, s } = t.fl, o = deformar(s, M); c.px = base.clone(); const b = c.px.ler(o.x - c.x, o.y - c.y, o.w, o.h); misturar(b, o.d); c.px.gravar(o.x - c.x, o.y - c.y, o.w, o.h, b); }
      else for (const k of t.l) { if (!k.s) continue; const o = deformar({ ...k.s, x: k.s.x + k.x, y: k.s.y + k.y, cv: k.cv }, M); k.cv = k.cv || paraTela(k.s.d, k.s.w, k.s.h); k.c.px = dePixels(o.w, o.h, o.d, 4, o.x - k.c.x, o.y - k.c.y); }
      const n = caixaQ(); A.mudou(t.l?.some((k) => k.c.est) ? null : D.uniao(n, t.antes)); t.antes = n;
    } catch (e) { A.erro(e); }
  }
  function fim(ok) {
    if (!t) return;
    if (t.malha) {
      const k = t, P = gradeT(), n = nG(), mudou = ok && mudouMalha(); if (mudou && k.fl) aplicar(); cancelAnimationFrame(q1); q1 = 0; A.semFormigas = false;
      if (k.l) for (const x of k.l) { const c = x.c; c.px = x.px; if (!mudou) continue; if (x.src) { desenharObj(c, { ...c.so, wp: k.wp.map((p) => [p[0] - c.x, p[1] - c.y]) }); continue; } const o = deformarMalha(orig(x), n, n, P); if (c.mask && c.maskLig !== false) c.mask = mascMalha(c.mask, c.mx, c.my, P, n); if (c.tipo !== 'px') { c.tipo = 'px'; c.txt = c.forma = c.so = null; } c.px = dePixels(o.w, o.h, o.d, 4, o.x - c.x, o.y - c.y); }
      if (!mudou && k.fl) k.fl.c.px = k.fl.orig; if (mudou && k.sel) A.d.sel = mascMalha(k.sel, 0, 0, P, n); t = null; A.mudou(); A.casca.pintarOpcoes(); A.cursor(); if (mudou) A.registrar(k.malha === 'warp' ? 'Deformar' : 'Distorção de marionete'); A.casca.atualizar(); return;
    }
    const k = t, M = m(); t = null; cancelAnimationFrame(q1); q1 = 0; A.semFormigas = false; const mudou = k.q.some((p, i) => Math.hypot(p[0] - k.q0[i][0], p[1] - k.q0[i][1]) > 0.01);
    if (k.l) for (const x of k.l) { x.c.px = x.px; x.c.mask = x.mask; } if (!ok || !mudou) { if (k.fl) k.fl.c.px = k.fl.orig; A.d.sel = k.sel || A.d.sel; }
    else { if (k.l) for (const x of k.l) deformaCamada(x.c, M); if (k.sel) A.d.sel = deformaMasc(k.sel, M, true); A.ultimaTr = M; }
    A.mudou(); A.casca.pintarOpcoes(); A.cursor(); if (ok && mudou) A.registrar(k.so ? 'Transformar seleção' : 'Transformação livre'); A.casca.atualizar();
  }
  const meio = () => [(t.q[0][0] + t.q[2][0]) / 2, (t.q[0][1] + t.q[2][1]) / 2], alcas = () => t.q.map((k, i) => ({ k, i })).concat(t.q.map((k, i) => ({ k: [(k[0] + t.q[(i + 1) % 4][0]) / 2, (k[1] + t.q[(i + 1) % 4][1]) / 2], i, e: true })));
  const onde = (p) => { for (const a of alcas()) { const s = S2().paraTela(...a.k); if (Math.hypot(s[0] - p.sx, s[1] - p.sy) < 8) return a; } const P = new Path2D(); t.q.forEach((k, i) => P[i ? 'lineTo' : 'moveTo'](...k)); P.closePath(); return tela(1, 1).getContext('2d').isPointInPath(P, p.x, p.y) ? { dentro: true } : { fora: true }; };
  const T = {
    ativo: () => !!t, iniciar, fim, cursor: () => T.cur || 'default',
    /** Ponto da superfície mais perto do clique: [u, v]. */
    uv(p) { let b = [0.5, 0.5], d = Infinity; for (let j = 0; j <= 20; j++) for (let i = 0; i <= 20; i++) { const q = bezier(t.wp, i / 20, j / 20), k = Math.hypot(q[0] - p.x, q[1] - p.y); if (k < d) { d = k; b = [i / 20, j / 20]; } } return b; },
    malhaDown(p) {
      const perto = (q) => { const s = S2().paraTela(...q); return Math.hypot(s[0] - p.sx, s[1] - p.sy) < 9; };
      if (t.malha === 'warp') { let i = [0, 3, 12, 15].find((k) => perto(t.wp[k])); if (i == null) i = t.wp.findIndex(perto); t.est.estilo = 'livre'; g = { p, w0: t.wp.map((q) => [...q]), i, uv: i < 0 ? T.uv(p) : null }; return; }
      let i = t.pinos.findIndex((q) => perto(q[1])); if (i >= 0 && p.e.altKey) { t.pinos.splice(i, 1); g = null; return previa(); } if (i < 0) { const at = gradeT(), r = t.r; let b = 0, d = Infinity; at.forEach((q, k) => { const z = Math.hypot(q[0] - p.x, q[1] - p.y); if (z < d) { d = z; b = k; } }); const de = [r.x + ((b % 25) / 24) * r.w + p.x - at[b][0], r.y + (Math.floor(b / 25) / 24) * r.h + p.y - at[b][1]]; t.pinos.push([de, [p.x, p.y]]); i = t.pinos.length - 1; } t.pin = i; g = { p, i }; previa();
    },
    malhaMove(p) {
      if (!g) return; const dx = p.x - g.p.x, dy = p.y - g.p.y; if (t.malha !== 'warp') { t.pinos[g.i][1] = [p.x, p.y]; return previa(); }
      if (g.i >= 0) { const viz = { 0: [0, 1, 4, 5], 3: [3, 2, 7, 6], 12: [12, 13, 8, 9], 15: [15, 14, 11, 10] }[g.i] || [g.i]; for (const k of viz) t.wp[k] = [g.w0[k][0] + dx, g.w0[k][1] + dy]; }
      else { const B = (x) => [(1 - x) ** 3, 3 * x * (1 - x) ** 2, 3 * x * x * (1 - x), x ** 3], a = B(g.uv[0]), b = B(g.uv[1]), w = t.wp.map((_, k) => a[k % 4] * b[k >> 2]), z = w.reduce((s, q) => s + q * q, 0); t.wp = g.w0.map((q, k) => [q[0] + (dx * w[k]) / z, q[1] + (dy * w[k]) / z]); } previa();
    },
    down(p) { if (t.malha) return T.malhaDown(p); const a = onde(p); g = { a, p, q: t.q.map((k) => [...k]), c: meio() }; }, hover(p) { if (t.malha) { T.cur = t.malha === 'warp' ? 'move' : 'crosshair'; return A.cursor(); } const a = onde(p); T.cur = a.fora ? 'crosshair' : a.dentro ? 'move' : 'pointer'; A.cursor(); },
    move(p) {
      if (t.malha) return T.malhaMove(p); if (!g) return; const { a, q } = g, e = p.e, dx = p.x - g.p.x, dy = p.y - g.p.y, M2 = t.modo, dist = M2 === 'distort' || (M2 === 'livre' && e.metaKey && !e.shiftKey), persp = M2 === 'perspective' || (M2 === 'livre' && e.metaKey && e.altKey && e.shiftKey), incl = M2 === 'skew' || (M2 === 'livre' && e.metaKey);
      if (a.dentro) { let x = dx, y = dy; if (e.shiftKey) Math.abs(x) > Math.abs(y) ? (y = 0) : (x = 0); t.q = q.map((k) => [k[0] + x, k[1] + y]); }
      else if (a.fora || M2 === 'rotate') { let an = Math.atan2(p.y - g.c[1], p.x - g.c[0]) - Math.atan2(g.p.y - g.c[1], g.p.x - g.c[0]); if (e.shiftKey) an = Math.round(an / (Math.PI / 12)) * (Math.PI / 12); const c = Math.cos(an), s = Math.sin(an); t.q = q.map(([x, y]) => [g.c[0] + (x - g.c[0]) * c - (y - g.c[1]) * s, g.c[1] + (x - g.c[0]) * s + (y - g.c[1]) * c]); }
      else if (persp && !a.e) { t.q = q.map((k) => [...k]); const h = Math.abs(dx) > Math.abs(dy), o = h ? [1, 0, 3, 2][a.i] : [3, 2, 1, 0][a.i], z = h ? 0 : 1, v = h ? dx : dy; t.q[a.i][z] += v; t.q[o][z] -= v; }
      else if (dist && !a.e) { t.q = q.map((k) => [...k]); t.q[a.i] = [p.x, p.y]; }
      else if (incl && a.e) { t.q = q.map((k) => [...k]); const j = (a.i + 1) % 4; for (const i of [a.i, j]) { t.q[i][0] += dist || e.metaKey ? dx : a.i % 2 ? 0 : dx; t.q[i][1] += dist || e.metaKey ? dy : a.i % 2 ? dy : 0; } }
      else { // escala no sistema da própria caixa
        const u = [q[1][0] - q[0][0], q[1][1] - q[0][1]], v = [q[3][0] - q[0][0], q[3][1] - q[0][1]], det = u[0] * v[1] - u[1] * v[0] || 1e-9, loc = (x, y) => [((x - q[0][0]) * v[1] - (y - q[0][1]) * v[0]) / det, (u[0] * (y - q[0][1]) - u[1] * (x - q[0][0])) / det], de = loc(g.p.x, g.p.y), para = loc(p.x, p.y), l = a.e ? [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]][a.i] : [[0, 0], [1, 0], [1, 1], [0, 1]][a.i], an = e.altKey ? [0.5, 0.5] : [1 - l[0], 1 - l[1]];
        let sx = l[0] === 0.5 ? 1 : (l[0] + para[0] - de[0] - an[0]) / (l[0] - an[0]), sy = l[1] === 0.5 ? 1 : (l[1] + para[1] - de[1] - an[1]) / (l[1] - an[1]); if (!a.e && !e.shiftKey) { const k = Math.abs(sx) > Math.abs(sy) ? sx : sy; sx = Math.abs(k) * Math.sign(sx || 1); sy = Math.abs(k) * Math.sign(sy || 1); }
        const f = (x, y) => { const X = an[0] + (x - an[0]) * sx, Y = an[1] + (y - an[1]) * sy; return [q[0][0] + u[0] * X + v[0] * Y, q[0][1] + u[1] * X + v[1] * Y]; }; t.q = [f(0, 0), f(1, 0), f(1, 1), f(0, 1)];
      }
      previa();
    },
    up() { g = null; }, seta(e) { if (t.malha) return true; const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], n = e.shiftKey ? 10 : 1; t.q = t.q.map((p) => [p[0] + k[0] * n, p[1] + k[1] * n]); previa(); return true; },
    sobre(c, p, M2) {
      if (t.malha) {
        c.save(); c.strokeStyle = '#1a85ff'; c.lineWidth = 1; const L = (f) => { c.beginPath(); for (let i = 0; i <= 24; i++) c[i ? 'lineTo' : 'moveTo'](...p.paraTela(...f(i / 24), M2)); c.stroke(); };
        if (t.malha === 'warp') { for (const k of [0, 1 / 3, 2 / 3, 1]) { L((x) => bezier(t.wp, x, k)); L((x) => bezier(t.wp, k, x)); } c.fillStyle = '#fff'; t.wp.forEach((q, i) => { if ([5, 6, 9, 10].includes(i)) return; const s = p.paraTela(...q, M2); if ([0, 3, 12, 15].includes(i)) { c.fillRect(s[0] - 3.5, s[1] - 3.5, 7, 7); c.strokeRect(s[0] - 3.5, s[1] - 3.5, 7, 7); } else { c.beginPath(); c.arc(s[0], s[1], 3.5, 0, 7); c.fill(); c.stroke(); } }); }
        else { const f = marionete(t.pinos), r = t.r; c.globalAlpha = A.ver.malha === false ? 0 : 0.35; for (let k = 0; k <= 12 && A.ver.malha !== false; k++) { L((x) => f(r.x + x * r.w, r.y + (k / 12) * r.h)); L((x) => f(r.x + (k / 12) * r.w, r.y + x * r.h)); } c.globalAlpha = 1; if (A.ver.alfinetes !== false) t.pinos.forEach((q, i) => { const s = p.paraTela(...q[1], M2); c.beginPath(); c.arc(s[0], s[1], 5, 0, 7); c.fillStyle = i === t.pin ? '#1a85ff' : '#fff'; c.fill(); c.stroke(); }); }
        c.restore(); return;
      }
      c.save(); c.strokeStyle = '#1a85ff'; c.fillStyle = '#fff'; const s = t.q.map((k) => p.paraTela(...k, M2)); c.beginPath(); s.forEach((k, i) => c[i ? 'lineTo' : 'moveTo'](...k)); c.closePath(); c.stroke(); for (const a of alcas()) { const k = p.paraTela(...a.k, M2); c.fillRect(k[0] - 3.5, k[1] - 3.5, 7, 7); c.strokeRect(k[0] - 3.5, k[1] - 3.5, 7, 7); } const k = p.paraTela(...meio(), M2); c.beginPath(); c.arc(k[0], k[1], 4, 0, 7); c.stroke(); c.restore(); },
    medidas() { const u = [t.q[1][0] - t.q[0][0], t.q[1][1] - t.q[0][1]], v = [t.q[3][0] - t.q[0][0], t.q[3][1] - t.q[0][1]]; return { x: meio()[0], y: meio()[1], w: (Math.hypot(...u) / t.r.w) * 100, h: (Math.hypot(...v) / t.r.h) * 100, a: (Math.atan2(u[1], u[0]) * 180) / Math.PI }; },
    definir(x) { const z = { ...T.medidas(), ...x }, c = Math.cos((z.a * Math.PI) / 180), s = Math.sin((z.a * Math.PI) / 180), w = (t.r.w * z.w) / 200, h = (t.r.h * z.h) / 200; t.q = [[-w, -h], [w, -h], [w, h], [-w, h]].map(([a, b]) => [z.x + a * c - b * s, z.y + a * s + b * c]); previa(); },
    opcoes() {
      if (t.malha) { const N = (k, r) => num({ rotulo: r, valor: t.est[k], min: -100, max: 100, sufixo: '%', larg: 60, on: (v) => { t.est[k] = v; predef(); } }), fimB = [el('span', { class: 'grow' }), btnIcone(I.cancela, 'Cancelar (Esc)', () => fim(false)), btnIcone(I.ok, 'Confirmar (Enter)', () => fim(true))]; return t.malha === 'warp' ? [lista({ rotulo: 'Deformar', valor: t.est.estilo, opcoes: [['livre', 'Personalizado'], ...ESTILOS_TEXTO], on: (v) => { t.est.estilo = v; predef(); A.casca.pintarOpcoes(); } }), ...(t.est.estilo === 'livre' ? [] : [N('dobra', 'Dobra'), N('hor', 'H'), N('vert', 'V')]), ...fimB] : [el('span', { class: 'muted', text: 'Clique para pôr pinos e arraste. ⌥ clique exclui.' }), ...fimB]; }
      const z = T.medidas(), N = (k, r, suf, x = {}) => num({ rotulo: r, valor: +z[k].toFixed(2), passo: 1, sufixo: suf, larg: 72, on: (v) => T.definir({ [k]: v }), ...x }); return [N('x', 'X', 'px'), N('y', 'Y', 'px'), N('w', 'L', '%'), N('h', 'A', '%'), N('a', 'Ângulo', '°'), el('span', { class: 'grow' }), btnIcone(I.cancela, 'Cancelar transformação (Esc)', () => fim(false)), btnIcone(I.ok, 'Confirmar transformação (Enter)', () => fim(true))]; },
    menu: () => [['livre', 'Transformação livre'], 'sep', ['scale', 'Dimensionar'], ['rotate', 'Girar'], ['skew', 'Inclinar'], ['distort', 'Distorcer'], ['perspective', 'Perspectiva'], ['warp', 'Deformar']].map((x) => (x === 'sep' ? x : { label: x[1], checked: t.modo === x[0], action: () => iniciar(x[0]) })),
  };
  return T;
}

// ---------- documento inteiro
export const EDICAO = {
  /** Aplica a matriz afim [a,b,c,d,e,f] a tudo e muda o tamanho da tela. */
  transformarDoc(A, w, h, mt, suave = true) {
    const d = A.d, m = deAfim(mt), area = { x: 0, y: 0, w: d.w, h: d.h };
    for (const c of D.todas(d.camadas)) if (c.pb) { const q = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => C.aplicar(mt, c.pb.x + c.x + a * c.pb.w, c.pb.y + c.y + b * c.pb.h)), X = q.map((z) => z[0]), Y = q.map((z) => z[1]); c.pb = { ...c.pb, x: Math.round(Math.min(...X)) - c.x, y: Math.round(Math.min(...Y)) - c.y, w: Math.round(Math.max(...X) - Math.min(...X)), h: Math.round(Math.max(...Y) - Math.min(...Y)) }; } // prancheta (#176)
    for (const c of D.todas(d.camadas)) { if (c.mask) { c.mask = deformaMasc(c.mask, desl(m, c.mx, c.my, 0, 0), suave, { x: -c.mx, y: -c.my, w: d.w, h: d.h }); c.mx = c.my = 0; } if (c.px) { const k = c.mask, ms = c.maskLig; c.mask = null; const vm = c.vm; if (vm) { vm.subs = C.transformar(vm.subs, C.mult(mt, [1, 0, 0, 1, c.x + (vm.x || 0), c.y + (vm.y || 0)])); vm.x = vm.y = 0; rasterVm(c); c.vm = null; } if (c.so) c.so = { ...c.so, m: mul3([1, 0, c.x, 0, 1, c.y, 0, 0, 1], c.so.m), ...(c.so.wp ? { wp: c.so.wp.map((p) => [p[0] + c.x, p[1] + c.y]) } : {}) }; else if (c.txt) { c.txt.x += c.x; c.txt.y += c.y; } else if (c.forma) c.forma = { ...c.forma, subs: C.transformar(c.forma.subs, [1, 0, 0, 1, c.x, c.y]) }; else { const p = desl(m, c.x, c.y, 0, 0); c.px = deformaPlano(c.px, p, suave); } c.x = c.y = 0; if (c.txt || c.forma || c.so) deformaCamada(c, m); if (vm) c.vm = vm; c.mask = k; c.maskLig = ms; if (c.est) { const e = Math.sqrt(Math.abs(mt[0] * mt[3] - mt[1] * mt[2])); if (Math.abs(e - 1) > 1e-6) c.est = JSON.parse(JSON.stringify(c.est), (k2, v) => (['tam', 'dist', 'sua'].includes(k2) ? v * e : v)); } } }
    if (d.sel) d.sel = deformaMasc(d.sel, m, suave, area); for (const a of d.alfas) a.p = deformaMasc(a.p, m, suave, area); for (const k of d.caminhos) k.subs = C.transformar(k.subs, mt); d.guias = d.guias.map((g) => { const p = C.aplicar(mt, g.v ? g.p : 0, g.v ? 0 : g.p), gira = Math.abs(mt[0]) < 1e-6; return { v: gira ? !g.v : g.v, p: (gira ? !g.v : g.v) ? p[0] : p[1] }; }); d.contagem = d.contagem.map(([x, y]) => C.aplicar(mt, x, y));
    d.w = Math.max(1, Math.round(w)); d.h = Math.max(1, Math.round(h)); A.mudou();
  },
  /** Muda a tela sem tocar nos pixels (corte e tamanho da tela de pintura). */
  recortarTela(A, q, excluir = false, fundo = null) {
    const d = A.d; for (const c of D.todas(d.camadas)) { c.x -= q.x; c.y -= q.y; c.mx -= q.x; c.my -= q.y; if (c.px && excluir && !c.txt && !c.forma && !c.so) { const b = c.px.ler(-c.x, -c.y, q.w, q.h); c.px = dePixels(q.w, q.h, b, 4, -c.x, -c.y); } if (c.fundo) { const b = new Uint8ClampedArray(q.w * q.h * 4), f = D.cheio(1, 1, fundo || A.bg).px(0, 0); for (let i = 0; i < b.length; i += 4) b.set(f, i); misturar(b, c.px.ler(-c.x, -c.y, q.w, q.h)); c.px = dePixels(q.w, q.h, b); c.x = c.y = 0; } }
    const mv = (p) => { const l = D.inter(p.limites() || { x: 0, y: 0, w: 0, h: 0 }, q); return l ? new Plano(1).gravar(l.x - q.x, l.y - q.y, l.w, l.h, p.ler(l.x, l.y, l.w, l.h)) : null; }; if (d.sel) d.sel = mv(d.sel); for (const a of d.alfas) a.p = mv(a.p) || new Plano(1); for (const k of d.caminhos) k.subs = C.transformar(k.subs, [1, 0, 0, 1, -q.x, -q.y]); d.guias = d.guias.map((g) => ({ ...g, p: g.p - (g.v ? q.x : q.y) })); d.contagem = d.contagem.map(([x, y]) => [x - q.x, y - q.y]); d.w = q.w; d.h = q.h; A.mudou();
  },
  cortarPerspectiva(A, q) { const L = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), w = Math.round((L(q[0], q[1]) + L(q[3], q[2])) / 2), h = Math.round((L(q[0], q[3]) + L(q[1], q[2])) / 2), m = inv3(homografia({ x: 0, y: 0, w, h }, q)), d = A.d; for (const c of D.todas(d.camadas)) if (c.px) { const b = { x: 0, y: 0, w: d.w, h: d.h, d: c.px.ler(-c.x, -c.y, d.w, d.h) }, v = inv3(m), o = new Uint8ClampedArray(w * h * 4); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { const [X, Y] = ap(v, x + 0.5, y + 0.5), x0 = Math.floor(X - 0.5), y0 = Math.floor(Y - 0.5), u = X - 0.5 - x0, t = Y - 0.5 - y0; let a = 0, R = 0, G = 0, B = 0; for (let k = 0; k < 4; k++) { const A2 = Math.min(d.w - 1, Math.max(0, x0 + (k & 1))), B2 = Math.min(d.h - 1, Math.max(0, y0 + (k >> 1))), j = (B2 * d.w + A2) * 4, p = (k & 1 ? u : 1 - u) * (k >> 1 ? t : 1 - t) * b.d[j + 3]; a += p; R += b.d[j] * p; G += b.d[j + 1] * p; B += b.d[j + 2] * p; } if (a) { o[i] = R / a; o[i + 1] = G / a; o[i + 2] = B / a; o[i + 3] = a; } } c.px = dePixels(w, h, o); c.x = c.y = 0; if (c.txt || c.forma || c.so) { c.tipo = 'px'; c.txt = c.forma = c.so = null; } c.mask = c.vm = null; } d.sel = null; d.w = w; d.h = h; d.guias = []; A.mudou(); },
  alinhar(A, k, dist) {
    const d = A.d, l = D.selecionadas(d).filter((c) => !c.fundo), cx = l.map((c) => ({ c, b: D.caixa(c) })).filter((x) => x.b), alvo = d.sel ? d.sel.limites() : cx.length > 1 ? cx.reduce((r, x) => D.uniao(r, x.b), null) : { x: 0, y: 0, w: d.w, h: d.h }; if (!cx.length) return;
    const mv = (c, dx, dy) => { for (const q of D.todas([c])) { q.x += dx; q.y += dy; if (q.maskLig !== false) { q.mx += dx; q.my += dy; } } }, hz = ['leftEdges', 'horizontalCenters', 'rightEdges', 'horizontally'].includes(k), P = hz ? 'x' : 'y', W = hz ? 'w' : 'h', fr = /Centers/.test(k) ? 0.5 : /right|bottom/.test(k) ? 1 : 0, pos = (b) => b[P] + b[W] * fr, move = (x, v) => mv(x.c, hz ? Math.round(v) : 0, hz ? 0 : Math.round(v));
    if (!dist) for (const x of cx) move(x, pos(alvo) - pos(x.b)); else { if (cx.length < 3) return; const s = cx.sort((a, b) => pos(a.b) - pos(b.b)), n = s.length - 1; if (/ally$/.test(k)) { const esp = (s[n].b[P] + s[n].b[W] - s[0].b[P] - s.reduce((a, x) => a + x.b[W], 0)) / n; let q = s[0].b[P]; for (const x of s) { move(x, q - x.b[P]); q += x.b[W] + esp; } } else s.forEach((x, i) => move(x, pos(s[0].b) + ((pos(s[n].b) - pos(s[0].b)) * i) / n - pos(x.b))); }
    A.mudou(); A.registrar(dist ? 'Distribuir camadas' : 'Alinhar camadas');
  },
  endireitar(A) { const m = A.med, c = A.c; if (!m || !c?.px || c.fundo) return A.aviso('Selecione uma camada que não seja o Plano de Fundo.'); let a = (Math.atan2(m.b[1] - m.a[1], m.b[0] - m.a[0]) * 180) / Math.PI; a = -(((a + 45 + 360) % 90) - 45); deformaCamada(c, deAfim(C.mGirar(a, A.d.w / 2, A.d.h / 2))); A.med = null; A.mudou(); A.registrar('Endireitar camada'); },
  deformaCamada,
};
