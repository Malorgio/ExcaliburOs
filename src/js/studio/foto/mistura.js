// Modos de mesclagem (8 bits, RGB). Fórmulas públicas (W3C Compositing e PDF 1.7); separáveis viram tabela 256×256.
export const MODOS = [
  ['normal', 'Normal'], ['dissolver', 'Dissolver'], 'sep',
  ['escurecer', 'Escurecer'], ['multiplicacao', 'Multiplicação'], ['superexposicaoCor', 'Superexposição de cores'], ['superexposicaoLinear', 'Superexposição linear'], ['corEscura', 'Cor mais escura'], 'sep',
  ['clarear', 'Clarear'], ['divisao', 'Divisão'], ['subexposicaoCor', 'Subexposição de cores'], ['subexposicaoLinear', 'Subexposição linear (Adicionar)'], ['corClara', 'Cor mais clara'], 'sep',
  ['sobrepor', 'Sobrepor'], ['luzIndireta', 'Luz indireta'], ['luzDireta', 'Luz direta'], ['luzBrilhante', 'Luz brilhante'], ['luzLinear', 'Luz linear'], ['luzPontual', 'Luz do pino'], ['misturaSolida', 'Mistura sólida'], 'sep',
  ['diferenca', 'Diferença'], ['exclusao', 'Exclusão'], ['subtrair', 'Subtrair'], ['dividir', 'Dividir'], 'sep',
  ['matiz', 'Matiz'], ['saturacao', 'Saturação'], ['cor', 'Cor'], ['luminosidade', 'Luminosidade']];
export const nomeModo = (m) => MODOS.find((x) => x[0] === m)?.[1] || (m === 'passar' ? 'Passagem' : m);

const hard = (b, s) => (s <= 0.5 ? b * 2 * s : b + (2 * s - 1) - b * (2 * s - 1));
const burn = (b, s) => (b >= 1 ? 1 : s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s));
const dodge = (b, s) => (b <= 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s)));
const SEP = {
  escurecer: Math.min, multiplicacao: (b, s) => b * s, superexposicaoCor: burn, superexposicaoLinear: (b, s) => b + s - 1,
  clarear: Math.max, divisao: (b, s) => b + s - b * s, subexposicaoCor: dodge, subexposicaoLinear: (b, s) => b + s,
  sobrepor: (b, s) => hard(s, b), luzDireta: hard,
  luzIndireta: (b, s) => (s <= 0.5 ? b - (1 - 2 * s) * b * (1 - b) : b + (2 * s - 1) * ((b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b)) - b)),
  luzBrilhante: (b, s) => (s <= 0.5 ? burn(b, 2 * s) : dodge(b, 2 * s - 1)), luzLinear: (b, s) => b + 2 * s - 1,
  luzPontual: (b, s) => (s <= 0.5 ? Math.min(b, 2 * s) : Math.max(b, 2 * s - 1)), misturaSolida: (b, s) => (b + s >= 1 ? 1 : 0),
  diferenca: (b, s) => Math.abs(b - s), exclusao: (b, s) => b + s - 2 * b * s, subtrair: (b, s) => b - s, dividir: (b, s) => (s <= 0 ? (b <= 0 ? 0 : 1) : b / s),
};
const TAB = {};
/** Tabela [fundo * 256 + frente]. */
export function tabela(modo) {
  if (!SEP[modo]) return null;
  if (!TAB[modo]) { const t = (TAB[modo] = new Uint8ClampedArray(65536)), f = SEP[modo]; for (let b = 0; b < 256; b++) for (let s = 0; s < 256; s++) t[b * 256 + s] = f(b / 255, s / 255) * 255; }
  return TAB[modo];
}
const lum = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;
const o = [0, 0, 0];
function clipCor(r, g, b) {
  const l = lum(r, g, b), n = Math.min(r, g, b), x = Math.max(r, g, b);
  if (n < 0) { const k = l / (l - n); r = l + (r - l) * k; g = l + (g - l) * k; b = l + (b - l) * k; }
  if (x > 255) { const k = (255 - l) / (x - l); r = l + (r - l) * k; g = l + (g - l) * k; b = l + (b - l) * k; }
  o[0] = r; o[1] = g; o[2] = b;
}
const setLum = (r, g, b, l) => { const d = l - lum(r, g, b); clipCor(r + d, g + d, b + d); };
function setSat(r, g, b, s) { const n = Math.min(r, g, b), x = Math.max(r, g, b), k = x > n ? s / (x - n) : 0; return [(r - n) * k, (g - n) * k, (b - n) * k]; }
const sat = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b);
const NSEP = {
  matiz: (br, bg, bb, r, g, b) => setLum(...setSat(r, g, b, sat(br, bg, bb)), lum(br, bg, bb)),
  saturacao: (br, bg, bb, r, g, b) => setLum(...setSat(br, bg, bb, sat(r, g, b)), lum(br, bg, bb)),
  cor: (br, bg, bb, r, g, b) => setLum(r, g, b, lum(br, bg, bb)),
  luminosidade: (br, bg, bb, r, g, b) => setLum(br, bg, bb, lum(r, g, b)),
  corEscura: (br, bg, bb, r, g, b) => { const q = lum(r, g, b) < lum(br, bg, bb); o[0] = q ? r : br; o[1] = q ? g : bg; o[2] = q ? b : bb; },
  corClara: (br, bg, bb, r, g, b) => { const q = lum(r, g, b) > lum(br, bg, bb); o[0] = q ? r : br; o[1] = q ? g : bg; o[2] = q ? b : bb; },
};

/**
 * Mistura `src` sobre `dst` (RGBA reto, mesmo tamanho). `op` 0–1; `mask` opcional (1 canal);
 * `recorte` = a frente só aparece onde o fundo já existe (máscara de corte / travar transparência).
 * `x0, w` servem ao Dissolver (padrão fixo por posição).
 */
export function misturar(dst, src, modo = 'normal', op = 1, mask = null, recorte = false, w = 0, x0 = 0, y0 = 0) {
  const t = tabela(modo), ns = NSEP[modo], dis = modo === 'dissolver', N = dst.length;
  for (let i = 0, p = 0; i < N; i += 4, p++) {
    let a = src[i + 3]; if (!a) continue;
    a = (a / 255) * op; if (mask) { const m = mask[p]; if (!m) continue; a *= m / 255; }
    if (dis) { const X = x0 + (w ? p % w : p), Y = y0 + (w ? (p / w) | 0 : 0); let q = (X * 374761393 + Y * 668265263) | 0; q = Math.imul(q ^ (q >>> 13), 1274126177); if (((q ^ (q >>> 16)) >>> 0) / 4294967296 >= a) continue; a = 1; }
    const ab = dst[i + 3] / 255;
    if (recorte && !ab) continue;
    let r = src[i], g = src[i + 1], b = src[i + 2];
    if (ab && (t || ns)) {
      const R = dst[i], G = dst[i + 1], B = dst[i + 2];
      if (t) { const r2 = t[R * 256 + r], g2 = t[G * 256 + g], b2 = t[B * 256 + b]; if (ab === 1) { r = r2; g = g2; b = b2; } else { r += (r2 - r) * ab; g += (g2 - g) * ab; b += (b2 - b) * ab; } }
      else { ns(R, G, B, r, g, b); if (ab === 1) { r = o[0]; g = o[1]; b = o[2]; } else { r += (o[0] - r) * ab; g += (o[1] - g) * ab; b += (o[2] - b) * ab; } }
    }
    if (recorte || ab === 1) { dst[i] += (r - dst[i]) * a; dst[i + 1] += (g - dst[i + 1]) * a; dst[i + 2] += (b - dst[i + 2]) * a; continue; }
    const ao = a + ab * (1 - a), k = a / ao;
    dst[i] += (r - dst[i]) * k; dst[i + 1] += (g - dst[i + 1]) * k; dst[i + 2] += (b - dst[i + 2]) * k; dst[i + 3] = ao * 255;
  }
  return dst;
}
