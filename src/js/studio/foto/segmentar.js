// Separação entre objeto e fundo por cor e contraste (Seleção de objeto, Assunto e Céu). Sem rede neural. Puro, sem DOM.
const N = 12, q = (v) => Math.min(N - 1, (v * N) >> 8);
/** Reduz RGBA para até `max` pixels de lado, por média. */
export function reduzir(d, w, h, max = 240) {
  const k = Math.max(1, Math.max(w, h) / max), W = Math.max(2, Math.round(w / k)), H = Math.max(2, Math.round(h / k)), o = new Float32Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const x0 = Math.floor((x * w) / W), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * w) / W)), y0 = Math.floor((y * h) / H), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * h) / H)), px = Math.max(1, (x1 - x0) >> 2), py = Math.max(1, (y1 - y0) >> 2); let n = 0, r = 0, g = 0, b = 0, a = 0; for (let j = y0; j < y1; j += py) for (let i = x0; i < x1; i += px) { const s = (j * w + i) * 4; r += d[s]; g += d[s + 1]; b += d[s + 2]; a += d[s + 3]; n++; } const t = (y * W + x) * 4; o[t] = r / n; o[t + 1] = g / n; o[t + 2] = b / n; o[t + 3] = a / n; }
  return { d: o, w: W, h: H };
}
/** p0: probabilidade inicial de ser objeto (0–1); fixo: 1 = certamente fundo. Alterna modelo de cor e suavização que respeita arestas. */
export function separar({ d, w, h }, p0, fixo = null, voltas = 5) {
  const n = w * h, p = Float32Array.from(p0), idx = new Uint16Array(n); for (let i = 0; i < n; i++) idx[i] = (q(d[i * 4]) * N + q(d[i * 4 + 1])) * N + q(d[i * 4 + 2]);
  let s = 0; const ex = new Float32Array(n), ey = new Float32Array(n), df = (a, b) => (d[a * 4] - d[b * 4]) ** 2 + (d[a * 4 + 1] - d[b * 4 + 1]) ** 2 + (d[a * 4 + 2] - d[b * 4 + 2]) ** 2;
  for (let i = 0; i < n; i++) { if (i % w < w - 1) s += ex[i] = df(i, i + 1); if (i + w < n) s += ey[i] = df(i, i + w); } const be = 1 / (2 * Math.max(8, s / (2 * n))); for (let i = 0; i < n; i++) { ex[i] = i % w < w - 1 ? 0.02 + Math.exp(-ex[i] * be) : 0; ey[i] = i + w < n ? 0.02 + Math.exp(-ey[i] * be) : 0; }
  const suave = (H) => { const o = new Float32Array(H.length); for (let r = 0; r < N; r++) for (let g = 0; g < N; g++) for (let b = 0; b < N; b++) { let t = 0; for (let k = -1; k <= 1; k++) for (let l = -1; l <= 1; l++) for (let m = -1; m <= 1; m++) { const R = r + k, G = g + l, B = b + m; if (R >= 0 && G >= 0 && B >= 0 && R < N && G < N && B < N) t += H[(R * N + G) * N + B] * [1, 0.35, 0.12, 0.04][Math.abs(k) + Math.abs(l) + Math.abs(m)]; } o[(r * N + g) * N + b] = t; } return o; };
  for (let v = 0; v < voltas; v++) {
    let F = new Float32Array(N ** 3), B = new Float32Array(N ** 3), sf = 1e-6, sb = 1e-6; for (let i = 0; i < n; i++) { const a = d[i * 4 + 3] / 255; F[idx[i]] += p[i] * a; sf += p[i] * a; const z = 1 - p[i] * a; B[idx[i]] += z; sb += z; } F = suave(F); B = suave(B);
    const u = new Float32Array(n); for (let i = 0; i < n; i++) { const a = F[idx[i]] / sf + 1e-5, b = B[idx[i]] / sb + 1e-5; u[i] = d[i * 4 + 3] < 8 || fixo?.[i] ? 0 : a / (a + b); }
    for (let k = 0; k < 60; k++) for (let i = k & 1; i < n; i++) { const x = i % w; let t = u[i] * 0.12, z = 0.12; if (x) { const e = ex[i - 1]; t += p[i - 1] * e; z += e; } if (x < w - 1) { t += p[i + 1] * ex[i]; z += ex[i]; } if (i >= w) { const e = ey[i - w]; t += p[i - w] * e; z += e; } if (i + w < n) { t += p[i + w] * ey[i]; z += ey[i]; } p[i] = fixo?.[i] ? 0 : t / z; }
    if (v < voltas - 1) for (let i = 0; i < n; i++) p[i] = Math.min(1, Math.max(0, (p[i] - 0.5) * 3 + 0.5));
  }
  return p;
}
/** Fica só com os pedaços grandes (≥ `min` do maior) e tapa buracos pequenos. */
export function limpar(p, w, h, min = 0.15, lim = 0.5) {
  const n = w * h, r = new Int32Array(n), t = [0], o = Float32Array.from(p); let m = 0; const st = [];
  for (let i = 0; i < n; i++) { if (r[i]) continue; const v = p[i] > lim; let c = 0, borda = false; m++; st.push(i); r[i] = m; while (st.length) { const k = st.pop(), x = k % w; c++; if (!x || x === w - 1 || k < w || k + w >= n) borda = true; for (const z of [x ? k - 1 : -1, x < w - 1 ? k + 1 : -1, k - w, k + w]) if (z >= 0 && z < n && !r[z] && p[z] > lim === v) { r[z] = m; st.push(z); } } t.push({ c, v, borda }); }
  const mx = Math.max(1, ...t.filter((x) => x && x.v).map((x) => x.c)); for (let i = 0; i < n; i++) { const q2 = t[r[i]]; if (q2.v && q2.c < mx * min) o[i] = 0; else if (!q2.v && !q2.borda && q2.c < mx * 0.03) o[i] = 1; } return o;
}
/** Volta ao tamanho original, com a borda seguindo a cor da imagem. */
export function ampliar(p, w, h, d, W, H) {
  const m = new Uint8ClampedArray(W * H); for (let y = 0; y < H; y++) { const fy = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / H - 0.5)), j = Math.min(h - 2, Math.floor(fy)), t = fy - j; for (let x = 0; x < W; x++) { const fx = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / W - 0.5)), i = Math.min(w - 2, Math.floor(fx)), u = fx - i, a = j * w + i; let v = (p[a] * (1 - u) + p[a + 1] * u) * (1 - t) + (p[a + w] * (1 - u) + p[a + w + 1] * u) * t;
    if (v > 0.04 && v < 0.96) { // borda: pesa os vizinhos da grade pequena pela semelhança de cor
      const s = (y * W + x) * 4; let z = 0, k2 = 0; for (let dy = -1; dy <= 2; dy++) for (let dx = -1; dx <= 2; dx++) { const X = Math.min(w - 1, Math.max(0, i + dx)), Y = Math.min(h - 1, Math.max(0, j + dy)), c = (Math.min(H - 1, Math.floor(((Y + 0.5) * H) / h)) * W + Math.min(W - 1, Math.floor(((X + 0.5) * W) / w))) * 4, e = (d[c] - d[s]) ** 2 + (d[c + 1] - d[s + 1]) ** 2 + (d[c + 2] - d[s + 2]) ** 2, g = Math.exp(-e / 900 - ((fx - X) ** 2 + (fy - Y) ** 2) / 2) + 1e-6; z += g; k2 += g * p[Y * w + X]; } v = k2 / z; }
    m[y * W + x] = Math.min(1, Math.max(0, (v - 0.5) * 4 + 0.5)) * 255; } }
  return m;
}
/** Caixas (coordenadas do documento) das regiões que se destacam da cor do fundo — a mediana da borda da imagem —,
 * maiores que `min` da área, da maior para a menor, no máximo `max`. Sem rede neural: cor e vizinhança. */
export function caixasObjetos(d, W, H, { min = 0.004, max = 12 } = {}) {
  const s = reduzir(d, W, H), n = s.w * s.h, D = s.d, med = (k) => { const v = []; for (let x = 0; x < s.w; x++) v.push(D[x * 4 + k], D[((s.h - 1) * s.w + x) * 4 + k]); for (let y = 0; y < s.h; y++) v.push(D[y * s.w * 4 + k], D[(y * s.w + s.w - 1) * 4 + k]); v.sort((a, b) => a - b); return v[v.length >> 1]; }, bg = [med(0), med(1), med(2)];
  const p = new Float32Array(n); let mu = 0; for (let i = 0; i < n; i++) { p[i] = Math.hypot(D[i * 4] - bg[0], D[i * 4 + 1] - bg[1], D[i * 4 + 2] - bg[2]) * (D[i * 4 + 3] / 255); mu += p[i]; } mu /= n;
  let sd = 0; for (let i = 0; i < n; i++) sd += (p[i] - mu) ** 2; sd = Math.sqrt(sd / n); const lim = Math.max(30, mu + 0.25 * sd), vis = new Uint8Array(n), out = [];
  for (let i = 0; i < n; i++) { if (vis[i] || p[i] < lim) continue; const st = [i]; vis[i] = 1; let x0 = s.w, y0 = s.h, x1 = 0, y1 = 0, c = 0; while (st.length) { const k = st.pop(), x = k % s.w, y = (k / s.w) | 0; c++; if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; for (const t of [x ? k - 1 : -1, x < s.w - 1 ? k + 1 : -1, k - s.w, k + s.w]) if (t >= 0 && t < n && !vis[t] && p[t] >= lim) { vis[t] = 1; st.push(t); } } if (c >= n * min) out.push({ c, x: (x0 * W) / s.w, y: (y0 * H) / s.h, w: ((x1 - x0 + 1) * W) / s.w, h: ((y1 - y0 + 1) * H) / s.h }); }
  return out.sort((a, b) => b.c - a.c).slice(0, max).map(({ x, y, w, h }) => ({ x, y, w, h }));
}
/** modo: objeto (retângulo r) | assunto | ceu | objetos (lista de máscaras, uma por objeto). Devolve a máscara do documento. */
export function segmentar(d, W, H, { modo, r }) {
  if (modo === 'objetos') return caixasObjetos(d, W, H).map((b) => segmentar(d, W, H, { modo: 'objeto', r: b })).filter((m) => m.some((v) => v > 127));
  if (modo === 'objeto') {
    const g = Math.round(Math.max(r.w, r.h) * 0.12) + 4, x = Math.max(0, Math.floor(r.x - g)), y = Math.max(0, Math.floor(r.y - g)), w = Math.min(W, Math.ceil(r.x + r.w + g)) - x, h = Math.min(H, Math.ceil(r.y + r.h + g)) - y, b = new Uint8ClampedArray(w * h * 4); for (let j = 0; j < h; j++) b.set(d.subarray(((y + j) * W + x) * 4, ((y + j) * W + x + w) * 4), j * w * 4);
    const s = reduzir(b, w, h), p = new Float32Array(s.w * s.h), f = new Uint8Array(p.length); for (let i = 0; i < p.length; i++) { const X = x + (((i % s.w) + 0.5) * w) / s.w, Y = y + ((Math.floor(i / s.w) + 0.5) * h) / s.h, u = (X - r.x) / r.w, v = (Y - r.y) / r.h; if (u < 0 || v < 0 || u > 1 || v > 1) f[i] = 1; else p[i] = Math.min(0.95, 0.35 + 2.2 * Math.min(u, v, 1 - u, 1 - v)); }
    const m = ampliar(limpar(separar(s, p, f), s.w, s.h), s.w, s.h, b, w, h), o = new Uint8ClampedArray(W * H); for (let j = 0; j < h; j++) o.set(m.subarray(j * w, (j + 1) * w), (y + j) * W + x); return o;
  }
  const s = reduzir(d, W, H), n = s.w * s.h, p = new Float32Array(n), D = s.d;
  if (modo === 'ceu') { // começa no topo: claro ou azulado e sem textura
    for (let i = 0; i < n; i++) { const x = i % s.w, y = Math.floor(i / s.w) / s.h, a = i * 4, v = i + s.w < n ? a + s.w * 4 : a, e = Math.abs(D[a] - D[v]) + Math.abs(D[a + 1] - D[v + 1]) + (x ? Math.abs(D[a + 1] - D[a - 3]) : 0), az = D[a + 2] - D[a], l = D[a + 1]; p[i] = Math.max(0, 1 - y * 1.5) * Math.exp(-e / 30) * (az > -15 ? 1 : 0.35) * (l > 70 ? 1 : 0.3); }
    const z = limpar(separar(s, p), s.w, s.h, 0.3), topo = new Uint8Array(n), st = []; for (let x = 0; x < s.w; x++) if (z[x] > 0.5) { topo[x] = 1; st.push(x); } while (st.length) { const k = st.pop(), x = k % s.w; for (const t of [x ? k - 1 : -1, x < s.w - 1 ? k + 1 : -1, k - s.w, k + s.w]) if (t >= 0 && t < n && !topo[t] && z[t] > 0.5) { topo[t] = 1; st.push(t); } } for (let i = 0; i < n; i++) if (z[i] > 0.5 && !topo[i]) z[i] = 0; return ampliar(z, s.w, s.h, d, W, H);
  }
  // assunto: difere das cores da borda da imagem e está perto do centro
  const am = []; for (let i = 0; i < n; i++) { const x = i % s.w, y = Math.floor(i / s.w); if (Math.min(x, s.w - 1 - x, y * 1.4, (s.h - 1 - y) * 3) < s.w * 0.05 && (x * 7 + y * 13) % 5 === 0) am.push(i * 4); }
  const ps = Math.max(1, Math.floor(am.length / 260)); for (let i = 0; i < n; i++) { const X = ((i % s.w) + 0.5) / s.w - 0.5, Y = (Math.floor(i / s.w) + 0.5) / s.h - 0.52, a = i * 4; let f = 0, k = 0; for (let j = 0; j < am.length; j += ps, k++) { const b = am[j], e = (D[a] - D[b]) ** 2 + (D[a + 1] - D[b + 1]) ** 2 + (D[a + 2] - D[b + 2]) ** 2; f += Math.exp(-e / 1400); } p[i] = Math.exp(-(X * X + Y * Y) / 0.14) / (1 + (f / k) * 70); }
  // área provável (média e espalhamento do que se destaca) → mesma separação da Seleção de objeto
  const z = limpar(p, s.w, s.h, 0.3, 0.5 * Math.max(...p)); let t2 = 0, mx = 0, my = 0, vx = 0, vy = 0; const pw = (i) => (z[i] ? p[i] * p[i] : 0);
  for (let i = 0; i < n; i++) { const q2 = pw(i); t2 += q2; mx += q2 * (i % s.w); my += q2 * Math.floor(i / s.w); } if (!t2) return new Uint8ClampedArray(W * H); mx /= t2; my /= t2; for (let i = 0; i < n; i++) { const q2 = pw(i); vx += q2 * ((i % s.w) - mx) ** 2; vy += q2 * (Math.floor(i / s.w) - my) ** 2; } const sx = Math.max(s.w * 0.05, Math.sqrt(vx / t2) * 2.5), sy = Math.max(s.h * 0.05, Math.sqrt(vy / t2) * 2.5), kx = W / s.w, ky = H / s.h, x0 = Math.max(0, (mx - sx) * kx), y0 = Math.max(0, (my - sy) * ky);
  return segmentar(d, W, H, { modo: 'objeto', r: { x: x0, y: y0, w: Math.min(W, (mx + sx) * kx) - x0, h: Math.min(H, (my + sy) * ky) - y0 } });
}
