// Filtros: funções puras (d, w, h, v) → novo buffer RGBA. Rodam num Worker (trabalho.js). Bordas repetem o pixel do canto.
import { hex2rgb, rgb2hsb, rgb2hsl, hsb2rgb, hsl2rgb, rgb2lab } from '../cor.js';
const F = (k, rotulo, min, max, padrao, x = {}) => ({ k, tipo: 'faixa', rotulo, min, max, padrao, ...x });
const L = (k, rotulo, opcoes, padrao) => ({ k, tipo: 'lista', rotulo, opcoes, padrao: padrao ?? opcoes[0][0] });
const C = (k, rotulo, padrao = false) => ({ k, tipo: 'caixa', rotulo, padrao });
const cl = (v, a, b) => (v < a ? a : v > b ? b : v);
const U8 = Uint8ClampedArray;
export function ruidoFixo(semente = 1) { let s = semente >>> 0 || 1; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---- desfoques (alfa pré-multiplicado, para não puxar cor do que é transparente)
const pre = (d) => { const o = new Float32Array(d.length); for (let i = 0; i < d.length; i += 4) { const a = d[i + 3] / 255; o[i] = d[i] * a; o[i + 1] = d[i + 1] * a; o[i + 2] = d[i + 2] * a; o[i + 3] = d[i + 3]; } return o; };
const unpre = (f) => { const o = new U8(f.length); for (let i = 0; i < f.length; i += 4) { const a = f[i + 3] / 255 || 1; o[i] = f[i] / a; o[i + 1] = f[i + 1] / a; o[i + 2] = f[i + 2] / a; o[i + 3] = f[i + 3]; } return o; };
/** Média móvel numa direção; `r` pode ser fracionário. n = canais. */
function caixa1(s, o, w, h, r, vert, n = 4) {
  const R = Math.floor(r), fr = r - R, div = 1 / (2 * r + 1), A = vert ? w : h, B = vert ? h : w, pa = (vert ? 1 : w) * n, pb = (vert ? w : 1) * n;
  for (let a = 0; a < A; a++) for (let c = 0; c < n; c++) {
    const b0 = a * pa + c, at = (i) => s[b0 + (i < 0 ? 0 : i >= B ? B - 1 : i) * pb];
    let soma = 0; for (let i = -R; i <= R; i++) soma += at(i);
    for (let i = 0; i < B; i++) { o[b0 + i * pb] = (soma + fr * (at(i - R - 1) + at(i + R + 1))) * div; soma += at(i + R + 1) - at(i - R); }
  }
}
export function gaussF(f, w, h, sigma, n = 4) {
  if (sigma < 0.1) return f; const r = (Math.sqrt(4 * sigma * sigma + 1) - 1) / 2; let t = new Float32Array(f.length);
  for (let i = 0; i < 3; i++) { caixa1(f, t, w, h, r, false, n); caixa1(t, f, w, h, r, true, n); }
  return f;
}
export const gauss = (d, w, h, s) => unpre(gaussF(pre(d), w, h, s));
/** Desfoque de 1 canal (máscaras, seleções e efeitos). */
export function gauss1(d, w, h, s) { const f = gaussF(Float32Array.from(d), w, h, s, 1), o = new U8(d.length); for (let i = 0; i < o.length; i++) o[i] = f[i]; return o; }
const caixa = (d, w, h, r) => { const f = pre(d), t = new Float32Array(f.length); caixa1(f, t, w, h, r, false); caixa1(t, f, w, h, r, true); return unpre(f); };
/** Amostra bilinear em coordenada fracionária. */
function amostra(d, w, h, x, y, o, i, modo) {
  if (modo === 'v') { x = ((x % w) + w) % w; y = ((y % h) + h) % h; } else { x = cl(x, 0, w - 1); y = cl(y, 0, h - 1); }
  const x0 = x | 0, y0 = y | 0, x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), u = x - x0, v = y - y0;
  const a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, e = (y1 * w + x1) * 4;
  for (let k = 0; k < 4; k++) o[i + k] = (d[a + k] * (1 - u) + d[b + k] * u) * (1 - v) + (d[c + k] * (1 - u) + d[e + k] * u) * v;
}
/** Remapeamento: f(x, y, p) escreve a coordenada de origem em p. */
const mapa = (d, w, h, f, modo) => { const o = new U8(d.length), p = [0, 0]; for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { f(x, y, p); amostra(d, w, h, p[0], p[1], o, i, modo); } return o; };
const porPx = (d, f) => { const o = new U8(d), c = [0, 0, 0, 0]; for (let i = 0; i < d.length; i += 4) { c[3] = d[i + 3]; f(d[i], d[i + 1], d[i + 2], c, i); o[i] = c[0]; o[i + 1] = c[1]; o[i + 2] = c[2]; o[i + 3] = c[3]; } return o; };
/** Núcleo n×n. */
function nucleo(d, w, h, k, div = 1, off = 0) {
  const n = Math.sqrt(k.length), r = n >> 1, o = new U8(d), t = []; k.forEach((p, i) => p && t.push([(i % n) - r, ((i / n) | 0) - r, p]));
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { let R = 0, G = 0, B = 0; for (const [dx, dy, p] of t) { const q = (cl(y + dy, 0, h - 1) * w + cl(x + dx, 0, w - 1)) * 4; R += d[q] * p; G += d[q + 1] * p; B += d[q + 2] * p; } o[i] = R / div + off; o[i + 1] = G / div + off; o[i + 2] = B / div + off; }
  return o;
}
const mascNitidez = (d, w, h, q, r, lim = 0) => { const b = gauss(d, w, h, r), o = new U8(d); for (let i = 0; i < d.length; i++) if (i % 4 < 3) { const x = d[i] - b[i]; if (Math.abs(x) >= lim) o[i] = d[i] + x * q; } return o; };
/** Máximo/mínimo com janela quadrada (van Herk não é preciso: dois passes com fila). n canais. */
export function morf(d, w, h, r, max, n = 4, soRgb = true) {
  r = Math.round(r); if (r < 1) return new U8(d);
  let s = d; for (const vert of [false, true]) {
    const o = new U8(s), A = vert ? w : h, B = vert ? h : w, pa = (vert ? 1 : w) * n, pb = (vert ? w : 1) * n, q = new Int32Array(B);
    for (let a = 0; a < A; a++) for (let c = 0; c < (n === 4 && soRgb ? 3 : n); c++) { const z = a * pa + c; let i0 = 0, i1 = 0;
      for (let i = 0; i < B + r; i++) { if (i < B) { const v = s[z + i * pb]; while (i1 > i0 && (max ? s[z + q[i1 - 1] * pb] <= v : s[z + q[i1 - 1] * pb] >= v)) i1--; q[i1++] = i; } const j = i - r; if (j >= 0) { while (q[i0] < j - r) i0++; o[z + j * pb] = s[z + q[i0] * pb]; } } }
    s = o;
  }
  return s;
}
/** Mediana por histograma deslizante. */
export function mediana(d, w, h, r, lim = 0) {
  r = Math.max(1, Math.round(r)); const o = new U8(d), meio = ((2 * r + 1) ** 2 + 1) >> 1;
  for (let c = 0; c < 3; c++) for (let y = 0; y < h; y++) {
    const H = new Uint16Array(256); const col = (x, s) => { x = cl(x, 0, w - 1); for (let j = -r; j <= r; j++) H[d[(cl(y + j, 0, h - 1) * w + x) * 4 + c]] += s; };
    for (let x = -r; x <= r; x++) col(x, 1);
    let m = 0, ab = 0; while (ab + H[m] < meio) ab += H[m++];
    for (let x = 0; x < w; x++) {
      if (x) { const sai = cl(x - r - 1, 0, w - 1), ent = cl(x + r, 0, w - 1); for (let j = -r; j <= r; j++) { const l = cl(y + j, 0, h - 1) * w, a = d[(l + sai) * 4 + c], b = d[(l + ent) * 4 + c]; H[a]--; if (a < m) ab--; H[b]++; if (b < m) ab++; } while (ab >= meio) ab -= H[--m]; while (ab + H[m] < meio) ab += H[m++]; }
      const i = (y * w + x) * 4 + c; if (Math.abs(d[i] - m) > lim || !lim) o[i] = m;
    }
  }
  return o;
}
function bilateral(d, w, h, r, lim) { // superfície: média só dos vizinhos parecidos, amostrando até ~100 pontos por pixel
  const o = new U8(d), st = Math.max(1, Math.ceil(r / 5)); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) for (let c = 0; c < 3; c++) { let s = 0, p = 0; const v = d[i + c]; for (let b = -r; b <= r; b += st) for (let a = -r; a <= r; a += st) { const q = d[(cl(y + b, 0, h - 1) * w + cl(x + a, 0, w - 1)) * 4 + c], k = 1 - Math.abs(q - v) / (2.5 * lim); if (k > 0) { s += q * k; p += k; } } o[i + c] = s / p; } return o; }
function nuvens(w, h, semente, esc = 1) {
  const o = new Float32Array(w * h), rnd = ruidoFixo(semente), T = new Float32Array(65536).map(() => rnd()); const s = (t) => t * t * (3 - 2 * t); let amp = 0.5, f = 2 / 256 / esc, tot = 0;
  for (let k = 0; k < 7; k++) { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = x * f + k * 37, Y = y * f + k * 91, i = X | 0, j = Y | 0, u = s(X - i), v = s(Y - j), a = (p, q) => T[((q & 255) << 8) | (p & 255)]; o[y * w + x] += amp * ((a(i, j) * (1 - u) + a(i + 1, j) * u) * (1 - v) + (a(i, j + 1) * (1 - u) + a(i + 1, j + 1) * u) * v); } tot += amp; amp /= 2; f *= 2; }
  for (let i = 0; i < o.length; i++) o[i] = cl((o[i] / tot - 0.5) * 1.9 + 0.5, 0, 1); return o;
}
/** Células de Voronoi em grade com deslocamento: devolve o índice da semente de cada pixel. */
function celulas(d, w, h, t, pinta, semente = 3) {
  const r = ruidoFixo(semente), W = Math.ceil(w / t) + 2, H = Math.ceil(h / t) + 2, S = []; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = (i - 0.5 + (r() - 0.5) * 0.9) * t, y = (j - 0.5 + (r() - 0.5) * 0.9) * t, q = (cl(Math.round(y), 0, h - 1) * w + cl(Math.round(x), 0, w - 1)) * 4; S.push([x, y, d[q], d[q + 1], d[q + 2], d[q + 3]]); }
  const o = new U8(d.length); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { const gi = Math.floor(x / t + 0.5) + 0, gj = Math.floor(y / t + 0.5); let m = 1e9, b = S[0]; for (let J = Math.max(0, gj - 1); J <= Math.min(H - 1, gj + 1); J++) for (let I = Math.max(0, gi - 1); I <= Math.min(W - 1, gi + 1); I++) { const s = S[J * W + I], e = (s[0] - x) ** 2 + (s[1] - y) ** 2; if (e < m) { m = e; b = s; } } pinta(o, i, b, Math.sqrt(m)); } return o;
}
const lumD = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
const misto = (a, b, m) => { const o = new U8(a.length); for (let i = 0, p = 0; i < a.length; i += 4, p++) for (let c = 0; c < 4; c++) o[i + c] = a[i + c] + (b[i + c] - a[i + c]) * m(p); return o; };

const G = (cat, o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [cat + '.' + k, v]));
export const FILTROS = {
  ...G('blur', {
    average: { nome: 'Média', fn: (d) => { let s = [0, 0, 0], n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3]) { s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; n++; } return porPx(d, (r, g, b, c) => { c[0] = s[0] / n; c[1] = s[1] / n; c[2] = s[2] / n; }); } },
    blur: { nome: 'Desfoque', fn: (d, w, h) => gauss(d, w, h, 0.7) }, blurMore: { nome: 'Desfocar mais', fn: (d, w, h) => gauss(d, w, h, 1.6) },
    boxBlur: { nome: 'Desfoque de caixa', campos: [F('r', 'Raio', 1, 500, 10, { sufixo: 'px' })], fn: (d, w, h, v) => caixa(d, w, h, v.r) },
    gaussianBlur: { nome: 'Desfoque gaussiano', campos: [F('r', 'Raio', 0.1, 250, 1, { passo: 0.1, sufixo: 'px' })], fn: (d, w, h, v) => gauss(d, w, h, v.r) },
    lensBlur: { nome: 'Desfoque de lente', campos: [F('r', 'Raio', 1, 60, 12), F('b', 'Brilho especular', 0, 100, 0)], fn: (d, w, h, v) => { // disco por linhas: soma acumulada em cada linha
      const P = pre(d), k = v.b / 100, R = Math.round(v.r), o = new Float32Array(P.length), ac = new Float64Array((w + 1) * 4 * h); for (let i = 0; i < P.length; i += 4) { const l = Math.max(P[i], P[i + 1], P[i + 2]) / 255, g = 1 + k * 8 * Math.max(0, l - 0.75); P[i] *= g; P[i + 1] *= g; P[i + 2] *= g; }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) ac[(y * (w + 1) + x + 1) * 4 + c] = ac[(y * (w + 1) + x) * 4 + c] + P[(y * w + x) * 4 + c];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let n = 0; const i = (y * w + x) * 4; for (let j = -R; j <= R; j++) { const yy = cl(y + j, 0, h - 1), m = Math.floor(Math.sqrt(R * R - j * j)), a = Math.max(0, x - m), b = Math.min(w, x + m + 1), l = yy * (w + 1); n += b - a; for (let c = 0; c < 4; c++) o[i + c] += ac[(l + b) * 4 + c] - ac[(l + a) * 4 + c]; } for (let c = 0; c < 4; c++) o[i + c] /= n; } return unpre(o); } },
    motionBlur: { nome: 'Desfoque de movimento', campos: [F('a', 'Ângulo', -180, 180, 0, { sufixo: '°' }), F('r', 'Distância', 1, 400, 10, { sufixo: 'px' })], fn: (d, w, h, v) => { const P = pre(d), o = new Float32Array(P.length), n = Math.max(2, Math.min(96, Math.round(v.r))), a = (v.a * Math.PI) / 180; for (let k = 0; k < n; k++) { const t = (k / (n - 1) - 0.5) * v.r, dx = Math.round(Math.cos(a) * t), dy = Math.round(-Math.sin(a) * t); for (let y = 0, i = 0; y < h; y++) { const l = cl(y + dy, 0, h - 1) * w; for (let x = 0; x < w; x++, i += 4) { const q = (l + cl(x + dx, 0, w - 1)) * 4; o[i] += P[q]; o[i + 1] += P[q + 1]; o[i + 2] += P[q + 2]; o[i + 3] += P[q + 3]; } } } for (let i = 0; i < o.length; i++) o[i] /= n; return unpre(o); } },
    radialBlur: { nome: 'Desfoque radial', campos: [F('q', 'Quantidade', 1, 100, 10), L('m', 'Método', [['giro', 'Giro'], ['zoom', 'Zoom']])], fn: (d, w, h, v) => { const P = pre(d), n = 24, o = new Float32Array(P.length), t = new Float32Array(4), X = w / 2, Y = h / 2; for (let k = 0; k < n; k++) { const q = (k / (n - 1) - 0.5) * (v.q / 100), c = Math.cos(q * 0.6), s = Math.sin(q * 0.6), z = 1 + q; for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { const a = x - X, b = y - Y; v.m === 'zoom' ? amostra(P, w, h, X + a * z, Y + b * z, t, 0) : amostra(P, w, h, X + a * c - b * s, Y + a * s + b * c, t, 0); o[i] += t[0]; o[i + 1] += t[1]; o[i + 2] += t[2]; o[i + 3] += t[3]; } } for (let i = 0; i < o.length; i++) o[i] /= n; return unpre(o); } },
    smartBlur: { nome: 'Desfoque inteligente', campos: [F('r', 'Raio', 1, 50, 3), F('t', 'Limiar', 1, 100, 25)], fn: (d, w, h, v) => bilateral(d, w, h, Math.round(v.r), v.t / 2) },
    surfaceBlur: { nome: 'Desfoque de superfície', campos: [F('r', 'Raio', 1, 100, 5, { sufixo: 'px' }), F('t', 'Limiar', 2, 255, 15)], fn: (d, w, h, v) => bilateral(d, w, h, Math.round(v.r), v.t) },
  }),
  ...G('blurGallery', {
    irisBlur: { nome: 'Desfoque de íris', campos: [F('r', 'Desfoque', 0, 150, 15, { sufixo: 'px' }), F('t', 'Tamanho da íris', 5, 100, 50, { sufixo: '%' }), F('f', 'Transição', 1, 100, 40, { sufixo: '%' })], fn: (d, w, h, v) => misto(d, gauss(d, w, h, v.r / 2), (p) => { const e = Math.hypot(((p % w) / w - 0.5) * 2, (((p / w) | 0) / h - 0.5) * 2); return cl((e - v.t / 100) / (v.f / 100) + 0.5, 0, 1); }) },
    tiltShift: { nome: 'Inclinação/Deslocamento', campos: [F('r', 'Desfoque', 0, 150, 15, { sufixo: 'px' }), F('c', 'Centro', 0, 100, 50, { sufixo: '%' }), F('t', 'Faixa nítida', 0, 100, 20, { sufixo: '%' }), F('f', 'Transição', 1, 100, 25, { sufixo: '%' })], fn: (d, w, h, v) => misto(d, gauss(d, w, h, v.r / 2), (p) => cl((Math.abs(((p / w) | 0) / h - v.c / 100) - v.t / 200) / (v.f / 100), 0, 1)) },
    spinBlur: { nome: 'Desfoque de rotação', campos: [F('q', 'Ângulo', 1, 100, 15)], fn: (d, w, h, v) => FILTROS['blur.radialBlur'].fn(d, w, h, { q: v.q, m: 'giro' }) },
  }),
  ...G('distort', {
    pinch: { nome: 'Pinçar', campos: [F('q', 'Quantidade', -100, 100, 50, { sufixo: '%' })], fn: (d, w, h, v) => mapa(d, w, h, (x, y, p) => { const a = (x / w - 0.5) * 2, b = (y / h - 0.5) * 2, r = Math.hypot(a, b), k = r < 1 && r > 0 ? Math.sin((Math.PI / 2) * r) ** (-v.q / 100) : 1; p[0] = (a * k + 1) * 0.5 * w; p[1] = (b * k + 1) * 0.5 * h; }) },
    polarCoordinates: { nome: 'Coordenadas polares', campos: [L('m', 'Conversão', [['p', 'Retangulares para polares'], ['r', 'Polares para retangulares']])], fn: (d, w, h, v) => mapa(d, w, h, v.m === 'p' ? (x, y, p) => { const a = x / w - 0.5, b = y / h - 0.5; p[0] = ((Math.atan2(a, -b) / (2 * Math.PI) + 1) % 1) * w; p[1] = Math.hypot(a, b) * 2 * h; } : (x, y, p) => { const t = (x / w) * 2 * Math.PI, r = y / h / 2; p[0] = (0.5 + Math.sin(t) * r) * w; p[1] = (0.5 - Math.cos(t) * r) * h; }) },
    ripple: { nome: 'Ondulação', campos: [F('q', 'Quantidade', -999, 999, 100, { sufixo: '%' }), L('t', 'Tamanho', [[8, 'Pequeno'], [18, 'Médio'], [40, 'Grande']], 18)], fn: (d, w, h, v) => mapa(d, w, h, (x, y, p) => { const a = (v.q / 100) * v.t * 0.15; p[0] = x + a * Math.sin((2 * Math.PI * y) / v.t); p[1] = y + a * Math.sin((2 * Math.PI * x) / v.t); }) },
    shear: { nome: 'Cisalhamento', campos: [F('t', 'Topo', -100, 100, 20), F('m', 'Meio', -100, 100, 0), F('b', 'Base', -100, 100, 20), L('f', 'Áreas indefinidas', [['r', 'Repetir pixels da borda'], ['v', 'Dar a volta']])], fn: (d, w, h, v) => mapa(d, w, h, (x, y, p) => { const t = y / h, q = (1 - t) ** 2 * v.t + 2 * t * (1 - t) * (2 * v.m - (v.t + v.b) / 2) + t * t * v.b; p[0] = x - (q / 200) * w; p[1] = y; }, v.f === 'v' ? 'v' : '') },
    spherize: { nome: 'Esferizar', campos: [F('q', 'Quantidade', -100, 100, 100, { sufixo: '%' }), L('m', 'Modo', [['n', 'Normal'], ['h', 'Só horizontal'], ['v', 'Só vertical']])], fn: (d, w, h, v) => mapa(d, w, h, (x, y, p) => { const a = (x / w - 0.5) * 2, b = (y / h - 0.5) * 2, r = v.m === 'h' ? Math.abs(a) : v.m === 'v' ? Math.abs(b) : Math.hypot(a, b); let k = 1; if (r < 1 && r > 0) { const e = v.q > 0 ? Math.asin(r) / (Math.PI / 2) / r : Math.sin((r * Math.PI) / 2) / r; k = 1 + (e - 1) * Math.abs(v.q / 100); } p[0] = ((v.m === 'v' ? a : a * k) + 1) * 0.5 * w; p[1] = ((v.m === 'h' ? b : b * k) + 1) * 0.5 * h; }) },
    twirl: { nome: 'Redemoinho', campos: [F('a', 'Ângulo', -999, 999, 50, { sufixo: '°' })], fn: (d, w, h, v) => mapa(d, w, h, (x, y, p) => { const a = (x / w - 0.5) * 2, b = (y / h - 0.5) * 2, r = Math.hypot(a, b), t = r < 1 ? (-(v.a * Math.PI) / 180) * (1 - r) ** 2 : 0, c = Math.cos(t), s = Math.sin(t); p[0] = (a * c - b * s + 1) * 0.5 * w; p[1] = (a * s + b * c + 1) * 0.5 * h; }) },
    wave: { nome: 'Onda', campos: [F('n', 'Geradores', 1, 10, 3), F('c', 'Comprimento', 5, 500, 100), F('a', 'Amplitude', 1, 200, 12), L('t', 'Tipo', [['s', 'Senoidal'], ['t', 'Triangular'], ['q', 'Quadrada']])], fn: (d, w, h, v) => { const r = ruidoFixo(7), g = [...Array(v.n)].map(() => [v.c * (0.6 + r() * 0.8), r() * 6.28, v.a * (0.5 + r() * 0.5) / Math.sqrt(v.n)]), f = v.t === 's' ? Math.sin : v.t === 't' ? (x) => (2 / Math.PI) * Math.asin(Math.sin(x)) : (x) => Math.sign(Math.sin(x)); return mapa(d, w, h, (x, y, p) => { p[0] = x; p[1] = y; for (const [c, k, a] of g) { p[0] += a * f((2 * Math.PI * y) / c + k); p[1] += a * f((2 * Math.PI * x) / c + k); } }); } },
    zigZag: { nome: 'Zigue-zague', campos: [F('q', 'Quantidade', -100, 100, 10), F('n', 'Cristas', 1, 20, 5), L('m', 'Estilo', [['l', 'Ondas do lago'], ['r', 'Em volta do centro'], ['f', 'Para fora do centro']])], fn: (d, w, h, v) => mapa(d, w, h, (x, y, p) => { const a = x - w / 2, b = y - h / 2, R = Math.min(w, h) / 2, r = Math.hypot(a, b) / R, e = r < 1 ? (v.q / 100) * (1 - r) * Math.sin(r * v.n * 2 * Math.PI) : 0; if (v.m === 'r') { const c = Math.cos(e), s = Math.sin(e); p[0] = w / 2 + a * c - b * s; p[1] = h / 2 + a * s + b * c; } else { const k = v.m === 'f' ? 1 + e : 1 + e / 2, g = v.m === 'l' ? (e * R) / 4 : 0; p[0] = w / 2 + a * k + g; p[1] = h / 2 + b * k + g; } }) },
  }),
  ...G('noise', {
    addNoise: { nome: 'Adicionar ruído', campos: [F('q', 'Quantidade', 0.1, 400, 12.5, { passo: 0.1, sufixo: '%' }), L('m', 'Distribuição', [['u', 'Uniforme'], ['g', 'Gaussiana']]), C('mono', 'Monocromático')], fn: (d, w, h, v) => { const r = ruidoFixo(11), a = v.q * 2.55, f = v.m === 'g' ? () => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(6.2832 * r()) * a * 0.5 : () => (r() - 0.5) * 2 * a * 0.5; return porPx(d, (R, G2, B, c) => { const n = f(); c[0] = R + n; c[1] = G2 + (v.mono ? n : f()); c[2] = B + (v.mono ? n : f()); }); } },
    despeckle: { nome: 'Remover granulação', fn: (d, w, h) => { const m = mediana(d, w, h, 1), g = nucleo(d, w, h, [-1, -1, -1, -1, 8, -1, -1, -1, -1]); return misto(m, d, (p) => cl(lumD(g, p * 4) / 60, 0, 1)); } },
    dustAndScratches: { nome: 'Poeira e riscos', campos: [F('r', 'Raio', 1, 60, 1, { sufixo: 'px' }), F('t', 'Limiar', 0, 255, 0)], fn: (d, w, h, v) => mediana(d, w, h, v.r, v.t) },
    median: { nome: 'Mediana', campos: [F('r', 'Raio', 1, 60, 1, { sufixo: 'px' })], fn: (d, w, h, v) => mediana(d, w, h, v.r) },
    reduceNoise: { nome: 'Reduzir ruído', campos: [F('q', 'Intensidade', 0, 10, 6), F('p', 'Preservar detalhes', 0, 100, 60, { sufixo: '%' }), F('n', 'Nitidez', 0, 100, 25, { sufixo: '%' })], fn: (d, w, h, v) => mascNitidez(bilateral(d, w, h, 3, 4 + v.q * (1.2 - v.p / 100) * 6), w, h, v.n / 100, 1) },
  }),
  ...G('pixelate', {
    colorHalftone: { nome: 'Meio-tom colorido', campos: [F('r', 'Raio máximo', 4, 127, 8, { sufixo: 'px' })], fn: (d, w, h, v) => { const an = [108, 162, 90].map((a) => (a * Math.PI) / 180), T = v.r * 1.4; return porPx(d, (r, g, b, c, i) => { const p = i / 4, x = p % w, y = (p / w) | 0; for (let k = 0; k < 3; k++) { const co = Math.cos(an[k]), s = Math.sin(an[k]), u = Math.round((x * co + y * s) / T) * T, q = Math.round((-x * s + y * co) / T) * T, cx = u * co - q * s, cy = u * s + q * co, z = d[(cl(Math.round(cy), 0, h - 1) * w + cl(Math.round(cx), 0, w - 1)) * 4 + k]; c[k] = cl((Math.hypot(x - cx, y - cy) - Math.sqrt(1 - z / 255) * T * 0.72) * 255 + 128, 0, 255); } }); } },
    crystallize: { nome: 'Cristalizar', campos: [F('t', 'Tamanho da célula', 3, 300, 10)], fn: (d, w, h, v) => celulas(d, w, h, v.t, (o, i, s) => { o[i] = s[2]; o[i + 1] = s[3]; o[i + 2] = s[4]; o[i + 3] = s[5]; }) },
    facet: { nome: 'Facetar', fn: (d, w, h) => mediana(mediana(d, w, h, 2), w, h, 2) },
    fragment: { nome: 'Fragmentar', fn: (d, w, h) => porPx(d, (r, g, b, c, i) => { const p = i / 4, x = p % w, y = (p / w) | 0; c[0] = c[1] = c[2] = 0; for (const [a, e] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) { const q = (cl(y + e, 0, h - 1) * w + cl(x + a, 0, w - 1)) * 4; c[0] += d[q] / 4; c[1] += d[q + 1] / 4; c[2] += d[q + 2] / 4; } }) },
    mezzotint: { nome: 'Meia-tinta', campos: [L('t', 'Tipo', [['f', 'Pontos finos'], ['m', 'Pontos médios'], ['l', 'Linhas']])], fn: (d, w, h, v) => { const r = ruidoFixo(5), n = new Float32Array(w * h); const q = v.t === 'm' ? 2 : 1, l = v.t === 'l' ? 12 : q; for (let y = 0; y < h; y += q) for (let x = 0; x < w; x += l) { const z = r() * 255; for (let b = 0; b < q && y + b < h; b++) for (let a = 0; a < l && x + a < w; a++) n[(y + b) * w + x + a] = z; } return porPx(d, (R, G2, B, c, i) => { const t = n[i / 4]; c[0] = R > t ? 255 : 0; c[1] = G2 > t ? 255 : 0; c[2] = B > t ? 255 : 0; }); } },
    mosaic: { nome: 'Mosaico', campos: [F('t', 'Tamanho da célula', 2, 200, 8)], fn: (d, w, h, v) => { const o = new U8(d.length), t = Math.round(v.t); for (let Y = 0; Y < h; Y += t) for (let X = 0; X < w; X += t) { const s = [0, 0, 0, 0]; let n = 0; const x1 = Math.min(w, X + t), y1 = Math.min(h, Y + t); for (let y = Y; y < y1; y++) for (let x = X; x < x1; x++) { const i = (y * w + x) * 4; for (let c = 0; c < 4; c++) s[c] += d[i + c]; n++; } for (let y = Y; y < y1; y++) for (let x = X; x < x1; x++) { const i = (y * w + x) * 4; for (let c = 0; c < 4; c++) o[i + c] = s[c] / n; } } return o; } },
    pointillize: { nome: 'Pontilhar', campos: [F('t', 'Tamanho da célula', 3, 300, 5)], fn: (d, w, h, v) => celulas(d, w, h, v.t, (o, i, s, e) => { const q = e < v.t * 0.5; o[i] = q ? s[2] : 255; o[i + 1] = q ? s[3] : 255; o[i + 2] = q ? s[4] : 255; o[i + 3] = 255; }) },
  }),
  ...G('render', {
    clouds: { nome: 'Nuvens', cores: true, fn: (d, w, h, v) => { const n = nuvens(w, h, v.semente || 1), a = hex2rgb(v.fg), b = hex2rgb(v.bg); return porPx(d, (r, g, l, c, i) => { const t = n[i / 4]; for (let k = 0; k < 3; k++) c[k] = b[k] + (a[k] - b[k]) * t; c[3] = 255; }); } },
    differenceClouds: { nome: 'Nuvens por diferença', cores: true, fn: (d, w, h, v) => { const n = nuvens(w, h, v.semente || 1), a = hex2rgb(v.fg), b = hex2rgb(v.bg); return porPx(d, (r, g, l, c, i) => { const t = n[i / 4], s = [r, g, l]; for (let k = 0; k < 3; k++) c[k] = Math.abs(s[k] - (b[k] + (a[k] - b[k]) * t)); c[3] = 255; }); } },
    fibers: { nome: 'Fibras', cores: true, campos: [F('v', 'Variação', 1, 64, 16), F('i', 'Intensidade', 1, 64, 4)], fn: (d, w, h, v) => { const r = ruidoFixo(v.semente || 1), a = hex2rgb(v.fg), b = hex2rgb(v.bg), n = new Float32Array(w * h); for (let x = 0; x < w; x++) { let t = r(); for (let y = 0; y < h; y++) { if (r() < v.v / 400) t = r(); n[y * w + x] = t; } } return porPx(d, (R, g, l, c, i) => { const p = i / 4, x = p % w, t = cl(((n[p] + n[p + (x + 1 < w ? 1 : 0)]) / 2 - 0.5) * (1 + v.i / 8) + 0.5, 0, 1); for (let k = 0; k < 3; k++) c[k] = b[k] + (a[k] - b[k]) * t; c[3] = 255; }); } },
    lensFlare: { nome: 'Reflexo de flash', campos: [F('b', 'Brilho', 10, 300, 100, { sufixo: '%' }), F('x', 'Posição X', 0, 100, 30, { sufixo: '%' }), F('y', 'Posição Y', 0, 100, 30, { sufixo: '%' })], fn: (d, w, h, v) => { const X = (v.x / 100) * w, Y = (v.y / 100) * h, D = Math.hypot(w, h), k = v.b / 100, g = [[0, 0.05, 1, 1, 0.9, 0.8], [0.5, 0.02, 0.35, 1, 0.6, 0.3], [0.9, 0.045, 0.2, 0.5, 1, 0.6], [1.4, 0.03, 0.3, 0.4, 0.6, 1], [1.8, 0.08, 0.15, 1, 0.8, 0.4]]; return porPx(d, (r, G2, b, c, i) => { const p = i / 4, x = p % w, y = (p / w) | 0, e = Math.hypot(x - X, y - Y) / D; let R = Math.exp(-e * 14) * 1.2 + Math.exp(-((e - 0.12) ** 2) * 3000) * 0.18, V = R * 0.92, A = R * 0.8; for (const [t, q, f, a, b2, c2] of g.slice(1)) { const s = Math.hypot(x - (X + (w / 2 - X) * 2 * t / 1), y - (Y + (h / 2 - Y) * 2 * t / 1)) / D; if (s < q) { const z = f * (0.5 + (s / q) * 0.5); R += z * a; V += z * b2; A += z * c2; } } c[0] = 255 - (255 - r) * (1 - Math.min(1, R * k)); c[1] = 255 - (255 - G2) * (1 - Math.min(1, V * k)); c[2] = 255 - (255 - b) * (1 - Math.min(1, A * k)); }); } },
  }),
  ...G('sharpen', {
    sharpen: { nome: 'Aplicar nitidez', fn: (d, w, h) => mascNitidez(d, w, h, 0.6, 0.8) }, sharpenMore: { nome: 'Aplicar mais nitidez', fn: (d, w, h) => mascNitidez(d, w, h, 1.6, 0.8) },
    sharpenEdges: { nome: 'Aplicar nitidez às arestas', fn: (d, w, h) => mascNitidez(d, w, h, 1, 1, 12) },
    smartSharpen: { nome: 'Aplicação inteligente de nitidez', campos: [F('q', 'Intensidade', 1, 500, 200, { sufixo: '%' }), F('r', 'Raio', 0.1, 64, 1, { passo: 0.1, sufixo: 'px' }), F('n', 'Reduzir ruído', 0, 100, 10, { sufixo: '%' })], fn: (d, w, h, v) => mascNitidez(v.n > 0 ? misto(d, bilateral(d, w, h, 2, 12), () => v.n / 100) : d, w, h, v.q / 100, v.r, 1) },
    unsharpMask: { nome: 'Máscara de nitidez', campos: [F('q', 'Intensidade', 1, 500, 50, { sufixo: '%' }), F('r', 'Raio', 0.1, 250, 1, { passo: 0.1, sufixo: 'px' }), F('t', 'Limiar', 0, 255, 0)], fn: (d, w, h, v) => mascNitidez(d, w, h, v.q / 100, v.r, v.t) },
  }),
  ...G('stylize', {
    diffuse: { nome: 'Difusão', campos: [L('m', 'Modo', [['n', 'Normal'], ['e', 'Só escurecer'], ['c', 'Só clarear']])], fn: (d, w, h, v) => { const r = ruidoFixo(9); return porPx(d, (R, g, b, c, i) => { const p = i / 4, x = p % w, y = (p / w) | 0, q = (cl(y + Math.round(r() * 4 - 2), 0, h - 1) * w + cl(x + Math.round(r() * 4 - 2), 0, w - 1)) * 4, t = lumD(d, q) - lumD(d, i), z = v.m === 'n' || (v.m === 'e' ? t < 0 : t > 0) ? q : i; c[0] = d[z]; c[1] = d[z + 1]; c[2] = d[z + 2]; }); } },
    emboss: { nome: 'Entalhe', campos: [F('a', 'Ângulo', -180, 180, 135, { sufixo: '°' }), F('r', 'Altura', 1, 100, 3, { sufixo: 'px' }), F('q', 'Quantidade', 1, 500, 100, { sufixo: '%' })], fn: (d, w, h, v) => { const a = (v.a * Math.PI) / 180, dx = Math.round((Math.cos(a) * v.r) / 1), dy = Math.round(-Math.sin(a) * v.r); return porPx(d, (R, g, b, c, i) => { const p = i / 4, x = p % w, y = (p / w) | 0, q = (X, Y) => (cl(Y, 0, h - 1) * w + cl(X, 0, w - 1)) * 4, A = q(x + dx, y + dy), B = q(x - dx, y - dy); for (let k = 0; k < 3; k++) c[k] = 128 + ((d[B + k] - d[A + k]) * v.q) / 100; }); } },
    findEdges: { nome: 'Localizar arestas', fn: (d, w, h) => { const a = nucleoF(d, w, h); return porPx(d, (R, g, b, c, i) => { for (let k = 0; k < 3; k++) c[k] = 255 - a[i + k]; }); } },
    oilPaint: { nome: 'Pintura a óleo', campos: [F('r', 'Estilização', 1, 8, 4), F('b', 'Brilho', 0, 100, 20)], fn: (d, w, h, v) => { const o = new U8(d), R = Math.round(v.r); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { let m = 1e9, best = null; for (const [sx, sy] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) { const s = [0, 0, 0]; let q = 0, n = 0, l = 0; for (let b = 0; b <= R; b++) for (let a = 0; a <= R; a++) { const z = (cl(y + sy * R + b, 0, h - 1) * w + cl(x + sx * R + a, 0, w - 1)) * 4, e = lumD(d, z); s[0] += d[z]; s[1] += d[z + 1]; s[2] += d[z + 2]; l += e; q += e * e; n++; } const va = q / n - (l / n) ** 2; if (va < m) { m = va; best = s.map((t) => t / n); } } o[i] = best[0]; o[i + 1] = best[1]; o[i + 2] = best[2]; } return v.b ? mascNitidez(o, w, h, v.b / 50, 1) : o; } },
    solarize: { nome: 'Solarizar', fn: (d) => porPx(d, (r, g, b, c) => { c[0] = r > 127 ? 255 - r : r; c[1] = g > 127 ? 255 - g : g; c[2] = b > 127 ? 255 - b : b; }) },
    tiles: { nome: 'Ladrilhos', cores: true, campos: [F('n', 'Número de ladrilhos', 1, 99, 10), F('o', 'Deslocamento máximo', 1, 99, 10, { sufixo: '%' })], fn: (d, w, h, v) => { const t = Math.max(2, Math.round(h / v.n)), r = ruidoFixo(4), f = hex2rgb(v.bg), o = new U8(d.length); for (let i = 0; i < o.length; i += 4) { o[i] = f[0]; o[i + 1] = f[1]; o[i + 2] = f[2]; o[i + 3] = 255; } for (let Y = 0; Y < h; Y += t) for (let X = 0; X < w; X += t) { const a = Math.round((r() - 0.5) * 2 * t * (v.o / 100)), b = Math.round((r() - 0.5) * 2 * t * (v.o / 100)); for (let y = Y; y < Math.min(h, Y + t); y++) for (let x = X; x < Math.min(w, X + t); x++) { const p = x + a, q = y + b; if (p >= 0 && q >= 0 && p < w && q < h) { const i = (y * w + x) * 4, j = (q * w + p) * 4; for (let c = 0; c < 4; c++) o[j + c] = d[i + c]; } } } return o; } },
    traceContour: { nome: 'Traçar contorno', campos: [F('n', 'Nível', 0, 255, 128), L('m', 'Aresta', [['i', 'Inferior'], ['s', 'Superior']], 's')], fn: (d, w, h, v) => porPx(d, (r, g, b, c, i) => { const p = i / 4, x = p % w, y = (p / w) | 0; for (let k = 0; k < 3; k++) { const a = d[i + k] >= v.n; let e = false; for (const [X, Y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (d[(cl(y + Y, 0, h - 1) * w + cl(x + X, 0, w - 1)) * 4 + k] >= v.n !== a) e = true; c[k] = e && (v.m === 's' ? a : !a) ? 0 : 255; } }) },
    wind: { nome: 'Vento', campos: [L('m', 'Método', [[12, 'Vento'], [30, 'Rajada'], [60, 'Vendaval']]), L('d', 'Direção', [['r', 'Da direita'], ['l', 'Da esquerda']])], fn: (d, w, h, v) => { const r = ruidoFixo(6), o = new U8(d), s = v.d === 'r' ? -1 : 1; for (let y = 0; y < h; y++) for (let n = 0; n < w / 4; n++) { const x = (r() * w) | 0, i = (y * w + x) * 4; const l = (r() * v.m) | 0, a = lumD(d, i); for (let k = 1; k < l; k++) { const X = x + s * k; if (X < 0 || X >= w) break; const j = (y * w + X) * 4; if (lumD(d, j) >= a) break; const t = 1 - k / l; for (let c = 0; c < 3; c++) o[j + c] += (d[i + c] - o[j + c]) * t; } } return o; } },
  }),
  ...G('video', {
    deInterlace: { nome: 'Eliminar entrelaçado', campos: [L('m', 'Eliminar', [['i', 'Campos ímpares'], ['p', 'Campos pares']])], fn: (d, w, h, v) => { const o = new U8(d), k = v.m === 'i' ? 1 : 0; for (let y = k; y < h; y += 2) for (let x = 0; x < w * 4; x++) o[y * w * 4 + x] = (d[cl(y - 1, 0, h - 1) * w * 4 + x] + d[cl(y + 1, 0, h - 1) * w * 4 + x]) / 2; return o; } },
    ntscColors: { nome: 'Cores NTSC', fn: (d) => porPx(d, (r, g, b, c) => { const y = 0.299 * r + 0.587 * g + 0.114 * b, i = 0.596 * r - 0.274 * g - 0.322 * b, q = 0.211 * r - 0.523 * g + 0.312 * b, m = y + Math.hypot(i, q), k = m > 280 ? (280 - y) / (m - y || 1) : 1; c[0] = y + (r - y) * k; c[1] = y + (g - y) * k; c[2] = y + (b - y) * k; }) },
  }),
  ...G('other', {
    custom: { nome: 'Personalizado', campos: [{ k: 'k', tipo: 'area', rotulo: 'Matriz 3×3 ou 5×5 (linhas)', padrao: '0 -1 0\n-1 5 -1\n0 -1 0' }, { k: 'e', tipo: 'num', rotulo: 'Escala', min: 1, max: 9999, padrao: 1 }, { k: 'o', tipo: 'num', rotulo: 'Deslocamento', min: -999, max: 999, padrao: 0 }], fn: (d, w, h, v) => { const k = String(v.k).trim().split(/[\s;]+/).map((x) => +x.replace(',', '.') || 0); return k.length === 9 || k.length === 25 ? nucleo(d, w, h, k, v.e, v.o) : d; } },
    hsbHsl: { nome: 'HSB/HSL', campos: [L('m', 'Conversão', [['rb', 'RGB → HSB'], ['rl', 'RGB → HSL'], ['br', 'HSB → RGB'], ['lr', 'HSL → RGB']])], fn: (d, w, h, v) => porPx(d, (r, g, b, c) => { const x = v.m === 'rb' ? rgb2hsb(r, g, b) : v.m === 'rl' ? rgb2hsl(r, g, b) : (v.m === 'br' ? hsb2rgb : hsl2rgb)((r / 255) * 360, g / 2.55, b / 2.55); if (v.m[0] === 'r') { c[0] = (x[0] / 360) * 255; c[1] = x[1] * 2.55; c[2] = x[2] * 2.55; } else { c[0] = x[0]; c[1] = x[1]; c[2] = x[2]; } }) },
    highPass: { nome: 'Passa-altas', campos: [F('r', 'Raio', 0.1, 250, 10, { passo: 0.1, sufixo: 'px' })], fn: (d, w, h, v) => { const b = gauss(d, w, h, v.r), o = new U8(d); for (let i = 0; i < d.length; i++) if (i % 4 < 3) o[i] = d[i] - b[i] + 128; return o; } },
    maximum: { nome: 'Máximo', campos: [F('r', 'Raio', 1, 100, 1, { sufixo: 'px' })], fn: (d, w, h, v) => morf(d, w, h, v.r, true) }, minimum: { nome: 'Mínimo', campos: [F('r', 'Raio', 1, 100, 1, { sufixo: 'px' })], fn: (d, w, h, v) => morf(d, w, h, v.r, false) },
    offset: { nome: 'Deslocamento', campos: [F('x', 'Horizontal', -2000, 2000, 0, { sufixo: 'px' }), F('y', 'Vertical', -2000, 2000, 0, { sufixo: 'px' }), L('f', 'Áreas indefinidas', [['v', 'Dar a volta'], ['r', 'Repetir pixels da borda']])], fn: (d, w, h, v) => mapa(d, w, h, (x, y, p) => { p[0] = x - v.x; p[1] = y - v.y; }, v.f === 'v' ? 'v' : '') },
    colorToAlpha: { nome: 'Cor para alfa', campos: [{ k: 'c', tipo: 'cor', rotulo: 'Cor', padrao: '#ffffff' }], fn: (d, w, h, v) => { const k = hex2rgb(v.c); return porPx(d, (r, g, b, c) => { const s = [r, g, b]; let a = 0; for (let i = 0; i < 3; i++) a = Math.max(a, s[i] > k[i] ? (s[i] - k[i]) / (255 - k[i]) : s[i] < k[i] ? (k[i] - s[i]) / k[i] : 0); for (let i = 0; i < 3; i++) c[i] = a ? (s[i] - k[i]) / a + k[i] : 0; c[3] = c[3] * a; }); } },
  }),
  lensCorrection: { nome: 'Correção de lente', campos: [F('d', 'Remover distorção', -100, 100, 0, { passo: 0.1 }), F('vi', 'Vinheta', -100, 100, 0), F('pv', 'Perspectiva vertical', -100, 100, 0), F('ph', 'Perspectiva horizontal', -100, 100, 0), F('a', 'Ângulo', -45, 45, 0, { passo: 0.1, sufixo: '°' }), F('e', 'Escala', 50, 150, 100, { sufixo: '%' })],
    fn: (d, w, h, v) => { const R = Math.hypot(w, h) / 2, t = (v.a * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t), o = mapa(d, w, h, (x, y, p) => { let a = ((x - w / 2) / R) * (100 / v.e), b = ((y - h / 2) / R) * (100 / v.e); [a, b] = [a * c + b * s, b * c - a * s]; const z = 1 + (a * v.ph + b * v.pv) / 150; a /= z; b /= z; const r2 = a * a + b * b, k = 1 + (v.d / 100) * 0.6 * r2 * -1; p[0] = w / 2 + a * k * R; p[1] = h / 2 + b * k * R; }); if (v.vi) for (let i = 0, p = 0; i < o.length; i += 4, p++) { const r = Math.hypot((p % w) - w / 2, ((p / w) | 0) - h / 2) / R, k = 1 + (v.vi / 100) * r * r; o[i] *= k; o[i + 1] *= k; o[i + 2] *= k; } return o; } },
};
function nucleoF(d, w, h) { const o = new U8(d.length); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { const q = (a, b) => (cl(y + b, 0, h - 1) * w + cl(x + a, 0, w - 1)) * 4, A = q(-1, -1), B = q(0, -1), Cc = q(1, -1), D = q(-1, 0), E = q(1, 0), G2 = q(-1, 1), H = q(0, 1), I = q(1, 1); for (let c = 0; c < 3; c++) o[i + c] = Math.hypot(d[Cc + c] + 2 * d[E + c] + d[I + c] - d[A + c] - 2 * d[D + c] - d[G2 + c], d[G2 + c] + 2 * d[H + c] + d[I + c] - d[A + c] - 2 * d[B + c] - d[Cc + c]); } return o; }
export const padraoFiltro = (id) => Object.fromEntries((FILTROS[id].campos || []).filter((c) => c.k).map((c) => [c.k, c.padrao]));
export { rgb2lab };
