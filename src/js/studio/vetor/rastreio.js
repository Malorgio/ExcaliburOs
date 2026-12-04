// Rastreamento de imagem: pixels → áreas de cor com contorno em curvas. Puro.
import { ajustar, area } from '../caminho.js';
const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
/** Paleta por cortes na mediana. */
function paleta(p, n) { let cx = [[]]; const st = Math.max(1, Math.floor(p.length / 4 / 20000)); for (let i = 0; i < p.length / 4; i += st) if (p[i * 4 + 3] > 127) cx[0].push([p[i * 4], p[i * 4 + 1], p[i * 4 + 2]]); if (!cx[0].length) return []; while (cx.length < n) { let m = [-1]; cx.forEach((c, i) => { for (let k = 0; k < 3; k++) { let a = 255, b = 0; for (const q of c) { if (q[k] < a) a = q[k]; if (q[k] > b) b = q[k]; } if ((b - a) * Math.sqrt(c.length) > m[0]) m = [(b - a) * Math.sqrt(c.length), i, k, (a + b) / 2]; } }); if (m[0] <= 0) break; const c = cx[m[1]], a = c.filter((q) => q[m[2]] <= m[3]), b = c.filter((q) => q[m[2]] > m[3]); cx.splice(m[1], 1, a, b); } return cx.filter((c) => c.length).map((c) => [0, 1, 2].map((k) => c.reduce((s, q) => s + q[k], 0) / c.length)); }
/** Contornos fechados da máscara, com a área preenchida sempre à direita do percurso. */
export function contornosMasc(m, w, h) {
  const em = (x, y) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x], W = w + 1, sai = new Map(), por = (a, b) => { const l = sai.get(a); l ? l.push(b) : sai.set(a, [b]); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x]) { const k = y * W + x; if (!em(x, y - 1)) por(k, k + 1); if (!em(x + 1, y)) por(k + 1, k + 1 + W); if (!em(x, y + 1)) por(k + W + 1, k + W); if (!em(x - 1, y)) por(k + W, k); }
  const o = []; for (const [k0] of sai) while (sai.get(k0)?.length) { const c = [k0]; let a = -1, k = k0; do { const l = sai.get(k); let i = 0; if (l.length > 1 && a >= 0) { const d = k - a; i = l.findIndex((b) => b - k === (d === 1 ? W : d === W ? -1 : d === -1 ? -W : 1)); if (i < 0) i = 0; } const b = l.splice(i, 1)[0]; a = k; k = b; c.push(k); } while (k !== k0); c.pop(); o.push(c.map((q) => [q % W, Math.floor(q / W)])); } return o;
}
const dsD = (q, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); return L ? Math.abs((q[0] - a[0]) * dy - (q[1] - a[1]) * dx) / L : Math.hypot(q[0] - a[0], q[1] - a[1]); };
function dp(l, i, j, t, o) { let m = 0, k = 0; for (let q = i + 1; q < j; q++) { const d = dsD(l[q], l[i], l[j]); if (d > m) { m = d; k = q; } } if (m > t) { dp(l, i, k, t, o); o.push(k); dp(l, k, j, t, o); } }
/** Contorno em degraus → pontos médios → curvas, com os cantos preservados. */
export function curva(c, t) {
  const n = c.length, M = c.map((q, i) => [(q[0] + c[(i + 1) % n][0]) / 2, (q[1] + c[(i + 1) % n][1]) / 2]); if (n < 8) return { f: true, p: c.map(([x, y]) => ({ x, y, ix: x, iy: y, ox: x, oy: y })) };
  let lo = 0; M.forEach((q, i) => { if (Math.hypot(q[0] - M[0][0], q[1] - M[0][1]) > Math.hypot(M[lo][0] - M[0][0], M[lo][1] - M[0][1])) lo = i; }); const R = [...M.slice(lo), ...M.slice(0, lo + 1)], k = []; dp(R, 0, R.length - 1 >> 1, 1.1, k); k.push(R.length - 1 >> 1); dp(R, R.length - 1 >> 1, R.length - 1, 1.1, k); const V = [0, ...k], cn = [0]; for (let i = 1; i < V.length; i++) { const a = R[V[i - 1]], b = R[V[i]], d = R[V[(i + 1) % V.length]]; let g = Math.abs(Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(d[1] - b[1], d[0] - b[0])); if (g > Math.PI) g = 2 * Math.PI - g; if (g > 0.95) cn.push(V[i]); } cn.push(R.length - 1);
  const p = []; for (let i = 1; i < cn.length; i++) { if (cn[i] <= cn[i - 1]) continue; const q = ajustar(R.slice(cn[i - 1], cn[i] + 1), t).p; if (p.length) { p[p.length - 1].ox = q[0].ox; p[p.length - 1].oy = q[0].oy; p.push(...q.slice(1)); } else p.push(...q); } const u = p.pop(); if (!p.length) return null; p[0].ix = u.ix; p[0].iy = u.iy; return { f: true, p };
}
/** p: RGBA. v: { n cores, t suavidade, r mancha mínima, b ignora branco, m: 'c'|'g'|'p' }. Cada cor cobre as que vêm depois dela, sem frestas. */
export function vetorizar(p, w, h, v) {
  const q = new Uint8ClampedArray(p); if (v.m === 'g' || v.m === 'p') for (let i = 0; i < q.length; i += 4) { const l = 0.299 * q[i] + 0.587 * q[i + 1] + 0.114 * q[i + 2]; q[i] = q[i + 1] = q[i + 2] = v.m === 'p' ? (l < 128 ? 0 : 255) : l; }
  const P = v.m === 'p' ? [[0, 0, 0], [255, 255, 255]] : paleta(q, v.n), N = w * h, id = new Int16Array(N).fill(-1), qt = P.map(() => 0); for (let i = 0; i < N; i++) if (q[i * 4 + 3] > 127) { let m = Infinity, k = 0; P.forEach((c, j) => { const d = (c[0] - q[i * 4]) ** 2 + (c[1] - q[i * 4 + 1]) ** 2 + (c[2] - q[i * 4 + 2]) ** 2; if (d < m) { m = d; k = j; } }); id[i] = k; qt[k]++; }
  const or = P.map((_, i) => i).filter((i) => qt[i]).sort((a, b) => qt[b] - qt[a]), o = []; const vale = or.filter((k) => !(v.b && P[k].every((x) => x > 240))), pos = new Map(vale.map((k, i) => [k, i]));
  vale.forEach((k, i) => { const m = new Uint8Array(N); for (let j = 0; j < N; j++) if (id[j] >= 0 && (pos.get(id[j]) ?? -1) >= i) m[j] = 1; const subs = contornosMasc(m, w, h).filter((c) => Math.abs(area(c)) >= (v.r || 0)).map((c) => curva(c, v.t || 1)).filter(Boolean); if (subs.length) o.push({ cor: hex(...P[k]), subs }); }); return o;
}
