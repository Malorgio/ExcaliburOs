// Estúdio › Foto: operações puras sobre imagens no formato do canvas ({ width, height, data: Uint8ClampedArray RGBA }).
// Testadas com node --test; a interface (foto.js) só desenha e chama estas funções.

export const img = (width, height, data = new Uint8ClampedArray(width * height * 4)) => ({ width, height, data });
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Ajustes neutros (a foto como veio). Todos de −100 a 100, exceto exposure (−2 a 2 pontos), sharpen/blur/vignette/sepia (0+). */
export const NEUTRAL = Object.freeze({ exposure: 0, brightness: 0, contrast: 0, highlights: 0, shadows: 0, temperature: 0, tint: 0, saturation: 0, sharpen: 0, blur: 0, vignette: 0, sepia: 0, grayscale: false, invert: false });

export const RANGES = {
  exposure: [-2, 2, 0.05, 'Exposição'], brightness: [-100, 100, 1, 'Brilho'], contrast: [-100, 100, 1, 'Contraste'],
  highlights: [-100, 100, 1, 'Realces'], shadows: [-100, 100, 1, 'Sombras'], temperature: [-100, 100, 1, 'Temperatura'], tint: [-100, 100, 1, 'Matiz'],
  saturation: [-100, 100, 1, 'Saturação'], sharpen: [0, 100, 1, 'Nitidez'], blur: [0, 20, 0.5, 'Desfoque'], vignette: [0, 100, 1, 'Vinheta'], sepia: [0, 100, 1, 'Sépia'],
};

export const PRESETS = {
  Original: {},
  Vívido: { contrast: 18, saturation: 30, highlights: -10, shadows: 10, sharpen: 15 },
  Quente: { temperature: 35, saturation: 8, brightness: 4 },
  Frio: { temperature: -35, tint: -5, contrast: 6 },
  'Preto e branco': { grayscale: true, contrast: 22 },
  Sépia: { sepia: 80, contrast: 6, vignette: 25 },
  Retrô: { sepia: 30, contrast: -10, saturation: -20, vignette: 45, temperature: 15 },
  Dramático: { contrast: 45, highlights: -30, shadows: 25, saturation: -15, vignette: 35, sharpen: 25 },
};

/** Ajustes completos, só com chaves conhecidas e valores dentro das faixas. */
export function sanitizeAdj(a = {}) {
  const out = { ...NEUTRAL };
  for (const [k, [lo, hi]] of Object.entries(RANGES)) if (Number.isFinite(+a[k])) out[k] = clamp(+a[k], lo, hi);
  out.grayscale = !!a.grayscale; out.invert = !!a.invert;
  return out;
}
export const isNeutral = (a) => Object.entries(NEUTRAL).every(([k, v]) => (a[k] ?? v) === v);

// ---------------------------------------------------------------- filtros espaciais

/** Desfoque de caixa separável (3 passadas ≈ gaussiano). Raio em pixels (fração vira arredondada). */
export function blur(src, radius) {
  const r = Math.round(radius);
  if (r < 1) return src;
  const { width: w, height: h } = src;
  let a = new Float32Array(src.data), b = new Float32Array(a.length);
  const pass = (from, to, horizontal) => {
    const len = horizontal ? w : h, lines = horizontal ? h : w;
    for (let l = 0; l < lines; l++) {
      for (let c = 0; c < 4; c++) {
        let acc = 0;
        const idx = (i) => (horizontal ? (l * w + clamp(i, 0, len - 1)) : (clamp(i, 0, len - 1) * w + l)) * 4 + c;
        for (let i = -r; i <= r; i++) acc += from[idx(i)];
        for (let i = 0; i < len; i++) {
          to[idx(i)] = acc / (2 * r + 1);
          acc += from[idx(i + r + 1)] - from[idx(i - r)];
        }
      }
    }
  };
  for (let k = 0; k < 3; k++) { pass(a, b, true); pass(b, a, false); }
  return img(w, h, Uint8ClampedArray.from(a, (v) => Math.round(v)));
}

/** Nitidez (máscara de nitidez com desfoque de raio 1). amount 0–100. */
export function sharpen(src, amount) {
  if (amount <= 0) return src;
  const soft = blur(src, 1), k = amount / 50, out = new Uint8ClampedArray(src.data.length);
  for (let i = 0; i < out.length; i++) out[i] = (i & 3) === 3 ? src.data[i] : src.data[i] + k * (src.data[i] - soft.data[i]);
  return img(src.width, src.height, out);
}

// ---------------------------------------------------------------- ajustes de tom e cor

/**
 * Aplica os ajustes e devolve uma imagem nova. `scale` reduz raios de desfoque/nitidez na prévia reduzida.
 * Ordem: desfoque → nitidez → exposição/brilho/contraste → sombras/realces → temperatura/matiz → saturação →
 * P&B/sépia → inverter → vinheta.
 */
export function adjust(src, adjIn, scale = 1) {
  const a = sanitizeAdj(adjIn);
  let s = src;
  if (a.blur > 0) s = blur(s, a.blur * scale);
  if (a.sharpen > 0) s = sharpen(s, a.sharpen);
  const { width: w, height: h } = s, d = s.data, out = new Uint8ClampedArray(d.length);
  const ex = 2 ** a.exposure, br = a.brightness * 1.28;
  const cc = a.contrast * 2.55, cf = (259 * (cc + 255)) / (255 * (259 - cc));
  const sat = 1 + a.saturation / 100, sep = a.sepia / 100;
  const cx = (w - 1) / 2, cy = (h - 1) / 2, vig = a.vignette / 100;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      let r = d[i] * ex + br, g = d[i + 1] * ex + br, b = d[i + 2] * ex + br;
      r = cf * (r - 128) + 128; g = cf * (g - 128) + 128; b = cf * (b - 128) + 128;
      if (a.shadows || a.highlights) {
        const L = clamp((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255, 0, 1);
        const dl = (a.shadows / 100) * 90 * (1 - L) ** 2 + (a.highlights / 100) * 90 * L ** 2;
        r += dl; g += dl; b += dl;
      }
      r += a.temperature * 0.35; b -= a.temperature * 0.35; g -= a.tint * 0.3;
      if (sat !== 1 || a.grayscale) {
        const L = 0.2126 * r + 0.7152 * g + 0.0722 * b, k = a.grayscale ? 0 : sat;
        r = L + (r - L) * k; g = L + (g - L) * k; b = L + (b - L) * k;
      }
      if (sep > 0) {
        const sr = 0.393 * r + 0.769 * g + 0.189 * b, sg = 0.349 * r + 0.686 * g + 0.168 * b, sb = 0.272 * r + 0.534 * g + 0.131 * b;
        r += (sr - r) * sep; g += (sg - g) * sep; b += (sb - b) * sep;
      }
      if (a.invert) { r = 255 - r; g = 255 - g; b = 255 - b; }
      if (vig > 0) {
        const dx = cx ? (x - cx) / cx : 0, dy = cy ? (y - cy) / cy : 0;
        const t = clamp((Math.sqrt((dx * dx + dy * dy) / 2) - 0.35) / 0.65, 0, 1), f = 1 - vig * 0.85 * t * t;
        r *= f; g *= f; b *= f;
      }
      out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = d[i + 3];
    }
  }
  return img(w, h, out);
}

// ---------------------------------------------------------------- transformações

export function rotate90(src, dir = 1) {
  const { width: w, height: h, data: d } = src, out = new Uint8ClampedArray(d.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [nx, ny] = dir > 0 ? [h - 1 - y, x] : [y, w - 1 - x];
    out.set(d.subarray((y * w + x) * 4, (y * w + x) * 4 + 4), (ny * h + nx) * 4);
  }
  return img(h, w, out);
}

export function flip(src, horizontal = true) {
  const { width: w, height: h, data: d } = src, out = new Uint8ClampedArray(d.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = horizontal ? w - 1 - x : x, sy = horizontal ? y : h - 1 - y;
    out.set(d.subarray((sy * w + sx) * 4, (sy * w + sx) * 4 + 4), (y * w + x) * 4);
  }
  return img(w, h, out);
}

/** Recorte; o retângulo é ajustado para dentro da imagem e arredondado. */
export function crop(src, r) {
  const x = clamp(Math.round(r.x), 0, src.width - 1), y = clamp(Math.round(r.y), 0, src.height - 1);
  const w = clamp(Math.round(r.w), 1, src.width - x), h = clamp(Math.round(r.h), 1, src.height - y);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let row = 0; row < h; row++) out.set(src.data.subarray(((y + row) * src.width + x) * 4, ((y + row) * src.width + x + w) * 4), row * w * 4);
  return img(w, h, out);
}

/** Redimensiona com interpolação bilinear (reduções grandes passam por metades para não serrilhar). */
export function resize(src, w, h) {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  let s = src;
  while (s.width / 2 >= w && s.height / 2 >= h && s.width > 1 && s.height > 1) s = bilinear(s, Math.floor(s.width / 2), Math.floor(s.height / 2));
  return s.width === w && s.height === h ? s : bilinear(s, w, h);
}

function bilinear(s, w, h) {
  const out = new Uint8ClampedArray(w * h * 4), sx = s.width / w, sy = s.height / h, d = s.data, W = s.width;
  for (let y = 0; y < h; y++) {
    const fy = clamp((y + 0.5) * sy - 0.5, 0, s.height - 1), y0 = Math.floor(fy), y1 = Math.min(y0 + 1, s.height - 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = clamp((x + 0.5) * sx - 0.5, 0, s.width - 1), x0 = Math.floor(fx), x1 = Math.min(x0 + 1, s.width - 1), tx = fx - x0;
      for (let c = 0; c < 4; c++) {
        const top = d[(y0 * W + x0) * 4 + c] * (1 - tx) + d[(y0 * W + x1) * 4 + c] * tx;
        const bot = d[(y1 * W + x0) * 4 + c] * (1 - tx) + d[(y1 * W + x1) * 4 + c] * tx;
        out[(y * w + x) * 4 + c] = top * (1 - ty) + bot * ty;
      }
    }
  }
  return img(w, h, out);
}

/** Tamanho que cabe em `max` no lado maior, mantendo a proporção. */
export const fitSize = (w, h, max) => { const k = Math.min(1, max / Math.max(w, h)); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; };

/** Retângulo de recorte a partir de dois pontos, com proporção opcional (ex.: 16/9) e preso à imagem. */
export function cropRect(p0, p1, ratio, W, H) {
  let x0 = clamp(p0[0], 0, W), y0 = clamp(p0[1], 0, H), x1 = clamp(p1[0], 0, W), y1 = clamp(p1[1], 0, H);
  let w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
  if (ratio > 0 && w && h) {
    if (w / h > ratio) w = h * ratio; else h = w / ratio;
    const maxW = x1 >= x0 ? W - x0 : x0, maxH = y1 >= y0 ? H - y0 : y0;
    if (w > maxW) { w = maxW; h = w / ratio; }
    if (h > maxH) { h = maxH; w = h * ratio; }
  }
  return { x: x1 >= x0 ? x0 : x0 - w, y: y1 >= y0 ? y0 : y0 - h, w, h };
}

// ---------------------------------------------------------------- pincel e análise

/** Carimba um disco de cor (hex "#rrggbb") com bordas suaves; altera `dst` no lugar. */
export function dab(dst, cx, cy, radius, hex, opacity = 1, hardness = 0.7) {
  const [cr, cg, cb] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const { width: w, height: h, data: d } = dst, r = Math.max(0.5, radius);
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(h - 1, Math.ceil(cy + r)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(w - 1, Math.ceil(cx + r)); x++) {
      const dist = Math.hypot(x - cx, y - cy) / r;
      if (dist > 1) continue;
      const a = opacity * (dist <= hardness ? 1 : 1 - (dist - hardness) / (1 - hardness || 1));
      const i = (y * w + x) * 4;
      d[i] += (cr - d[i]) * a; d[i + 1] += (cg - d[i + 1]) * a; d[i + 2] += (cb - d[i + 2]) * a; d[i + 3] += (255 - d[i + 3]) * a;
    }
  }
}

/** Pontos entre dois toques do pincel, a cada `step` pixels (traço contínuo). */
export function strokePoints(a, b, step) {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / Math.max(0.5, step)));
  return Array.from({ length: n }, (_, i) => [a[0] + ((b[0] - a[0]) * (i + 1)) / n, a[1] + ((b[1] - a[1]) * (i + 1)) / n]);
}

/** Histograma de luminância (256 posições) e por canal. */
export function histogram(src) {
  const l = new Uint32Array(256), r = new Uint32Array(256), g = new Uint32Array(256), b = new Uint32Array(256), d = src.data;
  for (let i = 0; i < d.length; i += 4) { r[d[i]]++; g[d[i + 1]]++; b[d[i + 2]]++; l[Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])]++; }
  return { l, r, g, b };
}

/** Cor do pixel em "#rrggbb". */
export function pick(src, x, y) {
  const i = (clamp(Math.floor(y), 0, src.height - 1) * src.width + clamp(Math.floor(x), 0, src.width - 1)) * 4;
  return '#' + [0, 1, 2].map((k) => src.data[i + k].toString(16).padStart(2, '0')).join('');
}

/** Formato de exportação pela extensão. */
export function exportType(path) {
  const e = String(path).toLowerCase().split('.').pop();
  return e === 'jpg' || e === 'jpeg' ? 'image/jpeg' : e === 'webp' ? 'image/webp' : 'image/png';
}
