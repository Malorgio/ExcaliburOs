// Pincéis: cada traço acumula cobertura num plano de 1 canal e é aplicado sobre o estado anterior, então a opacidade
// do traço não passa do valor escolhido, como nos originais. Também: clonagem, recuperação, desfoque, tons e borrar.
import { Plano } from './plano.js';
import { misturar } from './mistura.js';
import { gauss } from './filtros.js';
import { hex2rgb, rgb2hsl, hsl2rgb } from '../cor.js';

/** Ponta do pincel: { r, dur (0–1), red (0–1 arredondamento), ang (graus) } → carimbo { n, d }. */
const cache = new Map();
export function ponta(r, dur = 1, red = 1, ang = 0, fx = 0, fy = 0) {
  fx = Math.round(fx * 4) / 4; fy = Math.round(fy * 4) / 4;
  const k = [r.toFixed(2), dur, red, ang, fx, fy].join(); if (cache.has(k)) return cache.get(k);
  const R = Math.ceil(r + 1), n = 2 * R + 1, d = new Uint8ClampedArray(n * n), c = Math.cos((ang * Math.PI) / 180), s = Math.sin((ang * Math.PI) / 180), dz = Math.min(dur, 1 - 1 / Math.max(2, r + 1));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const X = x - R - fx, Y = y - R - fy, a = X * c - Y * s, b = (X * s + Y * c) / red, q = Math.hypot(a, b) / r; let v = 0; if (r <= 0.75) v = Math.max(0, 1 - Math.hypot(X, Y)) * Math.min(1, r * 2); else if (q < 1 + 0.5 / r) { if (dur >= 1) v = Math.min(1, (1 - q) * r + 0.5); else { const t = Math.max(0, (q - dz) / (1 - dz)); v = t >= 1 ? 0 : (Math.cos(t * Math.PI) + 1) / 2; } } d[y * n + x] = v * 255; }
  const o = { n, R, d }; if (cache.size > 300) cache.clear(); cache.set(k, o); return o;
}
/** Traço em andamento. `ao(rect)` recebe cada região alterada. */
export class Traco {
  constructor({ r = 10, dur = 1, fluxo = 1, esp = 0.25, red = 1, ang = 0, disp = 0, tamRand = 0, duro = false, suav = 0 }) { Object.assign(this, { r, dur, fluxo, esp, red, ang, disp, tamRand, duro, suav }); this.cob = new Plano(1); this.u = null; this.resto = 0; this.suj = null; }
  carimbar(x, y, p = 1) {
    let r = Math.max(0.5, this.r * p * (1 - Math.random() * this.tamRand)); if (this.disp) { x += (Math.random() - 0.5) * 2 * this.disp * this.r * 2; y += (Math.random() - 0.5) * 2 * this.disp * this.r * 2; }
    const ix = Math.floor(x), iy = Math.floor(y), t = this.duro ? ponta(r, 1, this.red, this.ang, 0, 0) : ponta(r, this.dur, this.red, this.ang, x - ix - 0.5, y - iy - 0.5), X = ix - t.R, Y = iy - t.R, b = this.cob.ler(X, Y, t.n, t.n), f = this.fluxo;
    for (let i = 0; i < b.length; i++) { let v = t.d[i]; if (!v) continue; if (this.duro) v = v > 127 ? 255 : 0; b[i] += (255 - b[i]) * (v / 255) * f; }
    this.cob.gravar(X, Y, t.n, t.n, b); this.sujar(X, Y, t.n, t.n); this.ultimo = { x, y, X, Y, t };
  }
  sujar(x, y, w, h) { const s = this.suj; this.suj = s ? { x: Math.min(s.x, x), y: Math.min(s.y, y), w: Math.max(s.x + s.w, x + w) - Math.min(s.x, x), h: Math.max(s.y + s.h, y + h) - Math.min(s.y, y) } : { x, y, w, h }; }
  /** Vai até (x, y), espaçando carimbos. `cada(x, y)` opcional (borrar, clonar ao vivo…). */
  ate(x, y, p = 1, cada) {
    const c = cada || ((a, b) => this.carimbar(a, b, p));
    if (!this.u) { this.u = { x, y }; c(x, y); return this.pegar(); }
    const dx = x - this.u.x, dy = y - this.u.y, d = Math.hypot(dx, dy), e = Math.max(0.5, this.r * 2 * this.esp * p); let t = e - this.resto;
    for (; t <= d; t += e) c(this.u.x + (dx * t) / d, this.u.y + (dy * t) / d);
    this.resto = d - (t - e); this.u = { x, y }; return this.pegar();
  }
  pegar() { const s = this.suj; this.suj = null; return s; }
}
/**
 * Aplica a cobertura do traço na camada: base (antes) + fonte → px. `fonte(x,y,w,h)` devolve RGBA; modo 'apagar' tira alfa.
 * Coordenadas do documento; a camada fica em (c.x, c.y). `sel` = plano da seleção.
 */
export function aplicar(px, base, ox, oy, r, traco, { fonte, op = 1, modo = 'normal', sel, travaT, apagar }) {
  const { x, y, w, h } = r, d = base.ler(x - ox, y - oy, w, h), m = traco.cob.ler(x, y, w, h);
  if (sel) { const s = sel.ler(x, y, w, h); for (let i = 0; i < m.length; i++) m[i] = (m[i] * s[i]) / 255; }
  if (apagar) { for (let i = 0, p = 3; i < m.length; i++, p += 4) if (m[i]) d[p] *= 1 - (m[i] / 255) * op; }
  else misturar(d, fonte(x, y, w, h), modo, op, m, !!travaT, w, x, y);
  px.gravar(x - ox, y - oy, w, h, d);
}
export function corFonte(hex) { const [r, g, b] = hex2rgb(hex); return (x, y, w, h) => { const o = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < o.length; i += 4) { o[i] = r; o[i + 1] = g; o[i + 2] = b; o[i + 3] = 255; } return o; }; }
/** Pincel de máscara (1 canal): pinta o cinza da cor. */
export function aplicarMascara(mask, base, ox, oy, r, traco, cinza, op, sel) { const { x, y, w, h } = r, d = base.ler(x - ox, y - oy, w, h), m = traco.cob.ler(x, y, w, h), s = sel?.ler(x, y, w, h); for (let i = 0; i < d.length; i++) if (m[i]) d[i] += (cinza - d[i]) * (m[i] / 255) * op * (s ? s[i] / 255 : 1); mask.gravar(x - ox, y - oy, w, h, d); }

/** Transformações locais por cobertura: dodge, burn, sponge, blur, sharpen. fn(d, w, h) → alvo RGBA. */
export function tons(tipo, { faixa = 'm', exp = 0.5, sat = true, satura = false } = {}) {
  return (d) => { const o = new Uint8ClampedArray(d); for (let i = 0; i < d.length; i += 4) { const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
    if (tipo === 'sponge') { const c = rgb2hsl(d[i], d[i + 1], d[i + 2]), n = hsl2rgb(c[0], satura ? c[1] + (100 - c[1]) * exp * (c[1] > 1 ? 1 : 0) : c[1] * (1 - exp), c[2]); o[i] = n[0]; o[i + 1] = n[1]; o[i + 2] = n[2]; continue; }
    const p = (faixa === 's' ? 1 - l : faixa === 'h' ? l : 1 - Math.abs(2 * l - 1) * 0.6) * exp * 0.6; for (let k = 0; k < 3; k++) o[i + k] = tipo === 'dodge' ? d[i + k] + (255 - d[i + k]) * p * (faixa === 's' ? 0.5 : 1) * (0.25 + l) : d[i + k] * (1 - p); } return o; };
}
export const foco = (tipo, r) => (d, w, h) => { const g = gauss(d, w, h, r); if (tipo === 'blur') return g; const o = new Uint8ClampedArray(d); for (let i = 0; i < d.length; i++) if (i % 4 < 3) o[i] = 2 * d[i] - g[i]; return o; };

/**
 * Recuperação: preenche a máscara com a origem, ajustando o tom para encontrar a borda do destino
 * (interpola a diferença das bordas para dentro, resolvendo Laplace por relaxamento em níveis).
 */
export function curar(dest, orig, m, w, h, it = 120) {
  const N = w * h, D = new Float32Array(N * 3), dentro = new Uint8Array(N); let a = [0, 0, 0], n = 0;
  for (let p = 0; p < N; p++) { dentro[p] = m[p] > 8 ? 1 : 0; if (!dentro[p] && dest[p * 4 + 3]) { for (let c = 0; c < 3; c++) { D[p * 3 + c] = dest[p * 4 + c] - orig[p * 4 + c]; } } }
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const p = y * w + x; if (!dentro[p] && (dentro[p - 1] || dentro[p + 1] || dentro[p - w] || dentro[p + w])) { for (let c = 0; c < 3; c++) a[c] += D[p * 3 + c]; n++; } }
  if (n) a = a.map((v) => v / n); for (let p = 0; p < N; p++) if (dentro[p]) for (let c = 0; c < 3; c++) D[p * 3 + c] = a[c];
  for (let k = 0; k < it; k++) for (let y = 1; y < h - 1; y++) for (let x = 1 + ((y + k) & 1); x < w - 1; x += 2) { const p = y * w + x; if (dentro[p]) for (let c = 0; c < 3; c++) { const q = p * 3 + c; D[q] += 1.85 * ((D[q - 3] + D[q + 3] + D[q - w * 3] + D[q + w * 3]) / 4 - D[q]); } }
  const o = new Uint8ClampedArray(dest); for (let p = 0; p < N; p++) if (dentro[p]) for (let c = 0; c < 3; c++) o[p * 4 + c] = orig[p * 4 + c] + D[p * 3 + c];
  return o;
}
/**
 * Preenchimento sensível ao conteúdo: PatchMatch simples em pirâmide. Copia da região fora da máscara os retalhos que
 * melhor continuam a vizinhança. `m` > 0 = preencher. Devolve RGBA novo.
 */
export function preencherConteudo(d, m, w, h, rnd = Math.random) {
  const niveis = [{ d: Float32Array.from(d), m: Uint8Array.from(m, (v) => (v > 8 ? 1 : 0)), w, h }];
  while (Math.min(niveis[0].w, niveis[0].h) > 32 && niveis.length < 7) { const a = niveis[0], W = a.w >> 1, H = a.h >> 1, D = new Float32Array(W * H * 4), M = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let n = 0; const s = [0, 0, 0, 0]; for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const p = (2 * y + j) * a.w + 2 * x + i; if (!a.m[p]) { n++; for (let c = 0; c < 4; c++) s[c] += a.d[p * 4 + c]; } } const p = y * W + x; M[p] = n < 2 ? 1 : 0; for (let c = 0; c < 4; c++) D[p * 4 + c] = n ? s[c] / n : 0; } niveis.unshift({ d: D, m: M, w: W, h: H }); }
  const P = 3; let nnf = null, ant = null;
  for (const nv of niveis) {
    const { w: W, h: H, m: M } = nv, D = nv.d, alvo = [], N = W * H; for (let p = 0; p < N; p++) if (M[p]) alvo.push(p); if (!alvo.length) { ant = nv; continue; }
    const bom = new Uint8Array(N); let lista = []; for (const r of [P, 1, 0]) { lista = []; for (let y = r; y < H - r; y++) for (let x = r; x < W - r; x++) { let ok = 1; for (let j = -r; j <= r && ok; j += Math.max(1, r)) for (let i = -r; i <= r && ok; i += Math.max(1, r)) if (M[(y + j) * W + x + i]) ok = 0; if (ok) lista.push(y * W + x); } if (lista.length > 8) break; } if (!lista.length) return new Uint8ClampedArray(d); for (const p of lista) bom[p] = 1;
    const F = new Int32Array(N).fill(-1);
    for (const p of alvo) { let q = -1; if (nnf) { const x = Math.min(nnf.w - 1, (p % W) >> 1), y = Math.min(nnf.h - 1, ((p / W) | 0) >> 1), z = nnf.F[y * nnf.w + x]; if (z >= 0) { const X = (z % nnf.w) * 2 + ((p % W) & 1), Y = ((z / nnf.w) | 0) * 2 + (((p / W) | 0) & 1); if (X < W && Y < H && bom[Y * W + X]) q = Y * W + X; } } F[p] = q >= 0 ? q : lista[(rnd() * lista.length) | 0]; for (let c = 0; c < 4; c++) D[p * 4 + c] = D[F[p] * 4 + c]; }
    const dist = (p, q, lim) => { let s = 0; const px = p % W, py = (p / W) | 0, qx = q % W, qy = (q / W) | 0; for (let j = -P; j <= P; j++) { const a = py + j, b = qy + j; if (a < 0 || b < 0 || a >= H || b >= H) continue; for (let i = -P; i <= P; i++) { const u = px + i, v = qx + i; if (u < 0 || v < 0 || u >= W || v >= W) continue; const A = (a * W + u) * 4, B = (b * W + v) * 4; s += (D[A] - D[B]) ** 2 + (D[A + 1] - D[B + 1]) ** 2 + (D[A + 2] - D[B + 2]) ** 2; } if (s > lim) return s; } return s; };
    const IT = N > 4e5 ? 2 : 4;
    for (let it = 0; it < IT; it++) {
      const ida = it % 2 === 0, s = ida ? -1 : 1;
      for (let k = 0; k < alvo.length; k++) { const p = alvo[ida ? k : alvo.length - 1 - k], x = p % W; let q = F[p], m0 = dist(p, q, 1e12); const tenta = (c) => { if (c >= 0 && c < N && bom[c] && c !== q) { const e = dist(p, c, m0); if (e < m0) { m0 = e; q = c; } } };
        if (x + s >= 0 && x + s < W && F[p + s] >= 0) tenta(F[p + s] - s); if (F[p + s * W] >= 0) tenta(F[p + s * W] - s * W);
        for (let R = Math.max(W, H); R >= 1; R >>= 1) { const X = (q % W) + (((rnd() * 2 - 1) * R) | 0), Y = ((q / W) | 0) + (((rnd() * 2 - 1) * R) | 0); if (X >= 0 && Y >= 0 && X < W && Y < H) tenta(Y * W + X); } F[p] = q; }
      const novo = new Float32Array(alvo.length * 4); alvo.forEach((p, k) => { const x = p % W, y = (p / W) | 0; let n = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const f = F[Y * W + X]; if (f < 0) continue; const Q = f - j * W - i; if (Q < 0 || Q >= N || M[Q]) continue; for (let c = 0; c < 4; c++) novo[k * 4 + c] += D[Q * 4 + c]; n++; } if (n) for (let c = 0; c < 4; c++) novo[k * 4 + c] /= n; else for (let c = 0; c < 4; c++) novo[k * 4 + c] = D[F[p] * 4 + c]; });
      alvo.forEach((p, k) => { for (let c = 0; c < 4; c++) D[p * 4 + c] = novo[k * 4 + c]; });
    }
    nnf = { F, w: W, h: H }; ant = nv;
  }
  const o = new Uint8ClampedArray(d); for (let p = 0; p < w * h; p++) if (m[p]) { const t = Math.min(1, m[p] / 255); for (let c = 0; c < 4; c++) o[p * 4 + c] = d[p * 4 + c] * (1 - t) + ant.d[p * 4 + c] * t; } return o;
}
