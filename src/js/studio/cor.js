// Cores do Estúdio: conversões puras entre RGB (0–255), HSB (0–360/100/100), HSL, CMYK (0–100) e Lab (D50).
const cl = (v, a, b) => (v < a ? a : v > b ? b : v);
export const hex2rgb = (h) => { let s = String(h).replace('#', ''); if (s.length === 3) s = [...s].map((c) => c + c).join(''); const n = parseInt(s.slice(0, 6), 16) || 0; return [n >> 16, (n >> 8) & 255, n & 255]; };
export const rgb2hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(cl(v, 0, 255)).toString(16).padStart(2, '0')).join('');

export function rgb2hsb(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, mx ? (d / mx) * 100 : 0, (mx / 255) * 100];
}
export function hsb2rgb(h, s, v) {
  h = (((h % 360) + 360) % 360) / 60; s /= 100; v = (v / 100) * 255;
  const f = (n) => { const k = (n + h) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)];
}
export function rgb2hsl(r, g, b) {
  const mx = Math.max(r, g, b) / 255, mn = Math.min(r, g, b) / 255, l = (mx + mn) / 2, d = mx - mn;
  return [rgb2hsb(r, g, b)[0], d ? (d / (1 - Math.abs(2 * l - 1))) * 100 : 0, l * 100];
}
export function hsl2rgb(h, s, l) {
  h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
  const a = s * Math.min(l, 1 - l), f = (n) => { const k = (n + h / 30) % 12; return (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255; };
  return [f(0), f(8), f(4)];
}
/** CMYK sem perfil ICC (conversão direta com preto máximo). */
export function rgb2cmyk(r, g, b) {
  const k = 1 - Math.max(r, g, b) / 255;
  if (k >= 1) return [0, 0, 0, 100];
  return [r, g, b].map((v) => ((1 - v / 255 - k) / (1 - k)) * 100).concat(k * 100);
}
export const cmyk2rgb = (c, m, y, k) => [c, m, y].map((v) => 255 * (1 - v / 100) * (1 - k / 100));

const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const gam = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const W = [0.96422, 1, 0.82521], E = 216 / 24389, K = 24389 / 27;
export function rgb2lab(r, g, b) {
  const R = lin(r), G = lin(g), B = lin(b);
  const f = [0.4360747 * R + 0.3850649 * G + 0.1430804 * B, 0.2225045 * R + 0.7168786 * G + 0.0606169 * B, 0.0139322 * R + 0.0971045 * G + 0.7141733 * B]
    .map((v, i) => { const t = v / W[i]; return t > E ? Math.cbrt(t) : (K * t + 16) / 116; });
  return [116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])];
}
export function lab2rgb(L, a, b) {
  const y = (L + 16) / 116, f = [y + a / 500, y, y - b / 200];
  const [X, Y, Z] = f.map((t, i) => W[i] * (t ** 3 > E ? t ** 3 : (116 * t - 16) / K));
  return [3.1338561 * X - 1.6168667 * Y - 0.4906146 * Z, -0.9787684 * X + 1.9161415 * Y + 0.033454 * Z, 0.0719453 * X - 0.2289914 * Y + 1.4052427 * Z].map((v) => cl(gam(Math.max(0, v)), 0, 255));
}
export const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

/** Cor interpolada num degradê: paradas [{ p: 0–1, c: '#rrggbb', a?: 0–1 }]. */
export function corEm(paradas, t) {
  const s = paradas.length ? paradas : [{ p: 0, c: '#000000' }];
  if (t <= s[0].p) return [...hex2rgb(s[0].c), s[0].a ?? 1];
  for (let i = 1; i < s.length; i++) if (t <= s[i].p) {
    const k = (t - s[i - 1].p) / (s[i].p - s[i - 1].p || 1), a = hex2rgb(s[i - 1].c), b = hex2rgb(s[i].c);
    return [0, 1, 2].map((j) => a[j] + (b[j] - a[j]) * k).concat((s[i - 1].a ?? 1) + ((s[i].a ?? 1) - (s[i - 1].a ?? 1)) * k);
  }
  const u = s[s.length - 1];
  return [...hex2rgb(u.c), u.a ?? 1];
}
/** Tabela de 256 cores RGBA do degradê. */
export function rampa(paradas, n = 256) {
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) { const c = corEm(paradas, i / (n - 1)); out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; out[i * 4 + 3] = c[3] * 255; }
  return out;
}
export const cssDegrade = (paradas, ang = 90) => `linear-gradient(${ang}deg, ${paradas.map((s) => { const [r, g, b] = hex2rgb(s.c); return `rgba(${r},${g},${b},${s.a ?? 1}) ${s.p * 100}%`; }).join(', ')})`;
