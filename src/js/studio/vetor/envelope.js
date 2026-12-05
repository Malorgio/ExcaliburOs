// Envelope com objeto superior. Puro.
import * as C from '../caminho.js';
import * as D from './doc.js';

/** Envelope com objeto superior: leva a caixa do conteúdo para dentro da forma, coluna por coluna (topo e base da forma em cada x). */
export function envelopar(forma, lista) {
  const pol = forma.flatMap((s) => (s.f ? [C.achatar(s, 0.5).map((q) => [q[0], q[1]])] : [])), F = C.limites(forma), B = lista.reduce((r, o) => { const b = C.limites(o.subs); return r ? { x: Math.min(r.x, b.x), y: Math.min(r.y, b.y), w: Math.max(r.x + r.w, b.x + b.w) - Math.min(r.x, b.x), h: Math.max(r.y + r.h, b.y + b.h) - Math.min(r.y, b.y) } : b; }, null);
  if (!pol.length || !B || !F.w || !F.h) return null; const N = 200, col = [];
  for (let i = 0; i <= N; i++) { const x = F.x + (F.w * Math.min(Math.max(i / N, 0.0005), 0.9995)); let a = Infinity, b = -Infinity; for (const p of pol) for (let j = 0; j < p.length; j++) { const [x1, y1] = p[j], [x2, y2] = p[(j + 1) % p.length]; if ((x1 <= x && x2 > x) || (x2 <= x && x1 > x)) { const y = y1 + ((x - x1) / (x2 - x1)) * (y2 - y1); a = Math.min(a, y); b = Math.max(b, y); } } col.push(a <= b ? [a, b] : null); }
  for (let i = 0; i <= N; i++) if (!col[i]) col[i] = col.slice(0, i).reverse().find(Boolean) || col.slice(i).find(Boolean) || [F.y, F.y + F.h];
  const leva = (x, y) => { const u = B.w ? (x - B.x) / B.w : 0.5, v = B.h ? (y - B.y) / B.h : 0.5, k = Math.min(N, Math.max(0, u * N)), i = Math.floor(k), t = k - i, c0 = col[i], c1 = col[Math.min(N, i + 1)], a = c0[0] + (c1[0] - c0[0]) * t, b = c0[1] + (c1[1] - c0[1]) * t; return [F.x + u * F.w, a + v * (b - a)]; };
  return lista.map((o) => ({ ...o, id: D.novoId(), subs: o.subs.map((s) => { const p = C.achatar(s, 0.3), q = []; for (let j = 0; j < p.length; j++) { const [x, y] = p[j], [X, Y] = p[j + 1] || p[j]; const n = Math.max(1, Math.ceil(Math.hypot(X - x, Y - y) / 4)); for (let k = 0; k < (j + 1 < p.length ? n : 1); k++) q.push(leva(x + ((X - x) * k) / n, y + ((Y - y) * k) / n)); } if (s.f && q.length > 1) q.pop(); return { f: s.f, p: q.map(([x, y]) => C.pt(x, y)) }; }) }));
}
