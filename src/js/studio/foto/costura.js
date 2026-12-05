// Escala sensível ao conteúdo: tira (ou repete) as costuras de menor contraste. Puro, sem DOM.
/** Estreita ou alarga na horizontal. `protege` (1 canal) encarece a área. Devolve { d, w, h }. */
export function horizontal(d, w, h, W, protege) {
  const n = Math.min(w - 2, Math.abs(W - w)); if (n < 1) return { d, w, h }; const U = new Uint32Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.length)), orig = new Uint32Array(U), idx = new Int32Array(w * h), L = new Float32Array(w * h), P = protege ? new Float32Array(w * h) : null; for (let i = 0; i < w * h; i++) { idx[i] = i % w; L[i] = (0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2]) * (d[i * 4 + 3] / 255); if (P) P[i] = protege[i] * 8; }
  const M = new Float32Array(w * h), marca = new Uint8Array(w * h); let c = w;
  for (let k = 0; k < n; k++, c--) {
    for (let y = 0; y < h; y++) { const o = y * w, a = o - w; for (let x = 0; x < c; x++) { const i = o + x, e = Math.abs(L[x ? i - 1 : i] - L[x < c - 1 ? i + 1 : i]) + (y ? Math.abs(L[i] - L[i - w]) : 0) + (P ? P[i] : 0); if (!y) { M[i] = e; continue; } let m = M[a + x]; if (x && M[a + x - 1] < m) m = M[a + x - 1]; if (x < c - 1 && M[a + x + 1] < m) m = M[a + x + 1]; M[i] = e + m; } }
    let x = 0; const u = (h - 1) * w; for (let i = 1; i < c; i++) if (M[u + i] < M[u + x]) x = i;
    for (let y = h - 1; y >= 0; y--) { const o = y * w; marca[o + idx[o + x]] = 1; for (const q of P ? [U, idx, L, P] : [U, idx, L]) q.copyWithin(o + x, o + x + 1, o + c); if (y) { const a = o - w; let b = x; if (x && M[a + x - 1] < M[a + b]) b = x - 1; if (x < c - 1 && M[a + x + 1] < M[a + b]) b = x + 1; x = b; } }
  }
  const T = W < w ? w - n : w + n, o = new Uint32Array(T * h); for (let y = 0; y < h; y++) { if (W < w) { o.set(U.subarray(y * w, y * w + T), y * T); continue; } for (let x = 0, k = y * T; x < w; x++) { o[k++] = orig[y * w + x]; if (marca[y * w + x]) o[k++] = orig[y * w + x]; } } return { d: new Uint8ClampedArray(o.buffer), w: T, h };
}
const virar = (d, w, h, n = 4) => { const o = new d.constructor(d.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < n; c++) o[(x * h + y) * n + c] = d[(y * w + x) * n + c]; return o; };
export function escalar(d, w, h, W, H, protege) {
  let r = { d, w, h }; while (r.w !== W) { const a = r.w; r = horizontal(r.d, r.w, r.h, W > a * 1.4 ? Math.round(a * 1.4) : W, protege?.length === r.w * r.h ? protege : null); if (r.w === a) break; } if (H === h) return r;
  r = { d: virar(r.d, r.w, r.h), w: r.h, h: r.w }; while (r.w !== H) { const a = r.w; r = horizontal(r.d, r.w, r.h, H > a * 1.4 ? Math.round(a * 1.4) : H, null); if (r.w === a) break; } return { d: virar(r.d, r.w, r.h), w: r.h, h: r.w };
}
