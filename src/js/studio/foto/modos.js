// Foto: modos de imagem e análise, funções puras (sem DOM): paleta por corte mediano, cores indexadas com ou sem
// pontilhado, bitmap, tabela de pesquisa .cube e medidas de uma seleção.

const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

/** Paleta de até `n` cores pelo corte mediano (pixels transparentes não contam). Devolve [[r, g, b], …]. */
export function paleta(rgba, n = 256) {
  const px = []; for (let i = 0; i < rgba.length; i += 4) if (rgba[i + 3] > 0) px.push((rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]);
  if (!px.length) return [[0, 0, 0]];
  const unicas = [...new Set(px)]; if (unicas.length <= n) return unicas.map((c) => [c >> 16, (c >> 8) & 255, c & 255]);
  const faixa = (b) => { const mn = [255, 255, 255], mx = [0, 0, 0]; for (const c of b) { const v = [c >> 16, (c >> 8) & 255, c & 255]; for (let k = 0; k < 3; k++) { if (v[k] < mn[k]) mn[k] = v[k]; if (v[k] > mx[k]) mx[k] = v[k]; } } const d = mx.map((x, k) => x - mn[k]), k = d.indexOf(Math.max(...d)); return { k, d: d[k] }; };
  let caixas = [px];
  while (caixas.length < n) {
    let melhor = -1, mk = 0, md = 0; caixas.forEach((b, i) => { if (b.length < 2) return; const { k, d } = faixa(b); if (d * Math.log2(b.length + 1) > md) { md = d * Math.log2(b.length + 1); melhor = i; mk = k; } });
    if (melhor < 0 || !md) break;
    const b = caixas[melhor], sh = 16 - mk * 8; b.sort((p, q) => ((p >> sh) & 255) - ((q >> sh) & 255)); const m = b.length >> 1;
    caixas.splice(melhor, 1, b.slice(0, m), b.slice(m));
  }
  return caixas.map((b) => { let r = 0, g = 0, bl = 0; for (const c of b) { r += c >> 16; g += (c >> 8) & 255; bl += c & 255; } return [Math.round(r / b.length), Math.round(g / b.length), Math.round(bl / b.length)]; });
}

/** Índice da cor mais próxima (distância euclidiana ponderada pela luminância). */
export function maisProxima(pal, r, g, b) { let m = 0, md = Infinity; for (let i = 0; i < pal.length; i++) { const [pr, pg, pb] = pal[i], d = 0.3 * (pr - r) ** 2 + 0.59 * (pg - g) ** 2 + 0.11 * (pb - b) ** 2; if (d < md) { md = d; m = i; if (!d) break; } } return m; }

/** Troca cada pixel pela cor da paleta; `pontilhar` espalha o erro (Floyd–Steinberg). Alfa vira 0 ou 255. */
export function indexar(rgba, w, h, pal, pontilhar = false) {
  const o = new Uint8ClampedArray(rgba.length), e = pontilhar ? new Float32Array(w * h * 3) : null, cache = new Map();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, p = i * 4; if (rgba[p + 3] < 128) continue;
    let r = rgba[p], g = rgba[p + 1], b = rgba[p + 2]; if (e) { r = Math.min(255, Math.max(0, r + e[i * 3])); g = Math.min(255, Math.max(0, g + e[i * 3 + 1])); b = Math.min(255, Math.max(0, b + e[i * 3 + 2])); }
    const ch = e ? -1 : (r << 16) | (g << 8) | b; let k = ch >= 0 ? cache.get(ch) : undefined; if (k === undefined) { k = maisProxima(pal, r, g, b); if (ch >= 0) cache.set(ch, k); }
    const c = pal[k]; o[p] = c[0]; o[p + 1] = c[1]; o[p + 2] = c[2]; o[p + 3] = 255;
    if (e) { const er = [r - c[0], g - c[1], b - c[2]]; for (const [dx, dy, f] of [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]]) { const X = x + dx, Y = y + dy; if (X < 0 || X >= w || Y >= h) continue; const j = (Y * w + X) * 3; for (let z = 0; z < 3; z++) e[j + z] += er[z] * f; } }
  }
  return o;
}

/** Só preto e branco: limiar de 50% ou difusão (Floyd–Steinberg) sobre a luminância. Fundo transparente vira branco. */
export function bitmap(rgba, w, h, metodo = 'difusao') {
  const L = new Float32Array(w * h), o = new Uint8ClampedArray(rgba.length);
  for (let i = 0, p = 0; i < L.length; i++, p += 4) { const a = rgba[p + 3] / 255; L[i] = luma(rgba[p], rgba[p + 1], rgba[p + 2]) * a + 255 * (1 - a); }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, v = L[i] >= 128 ? 255 : 0, p = i * 4; o[p] = o[p + 1] = o[p + 2] = v; o[p + 3] = 255;
    if (metodo === 'difusao') { const er = L[i] - v; if (x + 1 < w) L[i + 1] += (er * 7) / 16; if (y + 1 < h) { if (x) L[i + w - 1] += (er * 3) / 16; L[i + w] += (er * 5) / 16; if (x + 1 < w) L[i + w + 1] += er / 16; } }
  }
  return o;
}

/** Grade identidade de n³ cores (vermelho varia mais depressa), num RGBA de n² × n pixels. */
export function grade(n = 33) { const o = new Uint8ClampedArray(n * n * n * 4), s = 255 / (n - 1); let p = 0; for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) { o[p++] = Math.round(r * s); o[p++] = Math.round(g * s); o[p++] = Math.round(b * s); o[p++] = 255; } return o; }

/** Texto .cube (Resolve/Adobe) da grade já transformada. */
export function cube(rgba, n = 33, titulo = 'Excalibur') {
  const l = [`TITLE "${titulo.replace(/"/g, "'")}"`, `LUT_3D_SIZE ${n}`, 'DOMAIN_MIN 0.0 0.0 0.0', 'DOMAIN_MAX 1.0 1.0 1.0'];
  for (let p = 0; p < n * n * n * 4; p += 4) l.push(`${(rgba[p] / 255).toFixed(6)} ${(rgba[p + 1] / 255).toFixed(6)} ${(rgba[p + 2] / 255).toFixed(6)}`);
  return l.join('\n') + '\n';
}

/** Lê um .cube 3D: { n, dados: Float32Array (r mais depressa) }. */
export function lerCube(txt) {
  let n = 0; const v = [];
  for (const s of txt.split(/\r?\n/)) { const t = s.trim(); if (!t || t[0] === '#') continue; const m = /^LUT_3D_SIZE\s+(\d+)/.exec(t); if (m) { n = +m[1]; continue; } if (/^[-\d.]/.test(t)) v.push(...t.split(/\s+/).slice(0, 3).map(Number)); }
  if (!n || v.length !== n * n * n * 3) throw new Error('Arquivo .cube inválido.');
  return { n, dados: Float32Array.from(v) };
}

/** Medidas de uma máscara (0–255; conta > 127): área, perímetro (arestas de pixel), caixa e centro. `k` = unidades por pixel. */
export function medir(m, w, h, k = 1) {
  let area = 0, per = 0, sx = 0, sy = 0, x0 = w, y0 = h, x1 = -1, y1 = -1; const den = (x, y) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x] > 127;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (m[y * w + x] <= 127) continue; area++; sx += x + 0.5; sy += y + 0.5; if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
    per += !den(x - 1, y) + !den(x + 1, y) + !den(x, y - 1) + !den(x, y + 1);
  }
  if (!area) return null;
  return { area: area * k * k, perimetro: per * k, largura: (x1 - x0 + 1) * k, altura: (y1 - y0 + 1) * k, cx: (sx / area) * k, cy: (sy / area) * k, pixels: area };
}

/** Pontos de dados que o registro de medidas mostra (Selecionar pontos de dados › Personalizado). */
export const PONTOS = [['area', 'Área'], ['perimetro', 'Perímetro'], ['largura', 'Largura'], ['altura', 'Altura'], ['cx', 'Centro X'], ['cy', 'Centro Y']];
/** Registro de medidas em CSV (separador ;, vírgula decimal, como a planilha em pt-BR abre); `cols` = chaves de PONTOS. */
export function csvMedidas(l, cols = PONTOS.map((p) => p[0])) {
  const n = (v) => String(+v.toFixed(3)).replace('.', ','), P = PONTOS.filter(([k]) => cols.includes(k));
  return [['Rótulo', 'Documento', ...P.map((p) => p[1]), 'Unidade'].join(';'), ...l.map((r) => [r.rotulo, r.doc, ...P.map(([k]) => n(r[k])), r.unid].map((c) => (/[;"\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(';'))].join('\n') + '\n';
}

/** As 216 cores “seguras para a web” (6 níveis por canal). */
export const paletaWeb = () => { const o = []; for (let r = 0; r < 6; r++) for (let g = 0; g < 6; g++) for (let b = 0; b < 6; b++) o.push([r * 51, g * 51, b * 51]); return o; };

/** Troca as cores exatas `de[i]` por `para[i]` (pixels opacos), como a Tabela de cores faz. */
export function trocarCores(rgba, de, para) {
  const m = new Map(); de.forEach((c, i) => { if (c.join() !== para[i].join()) m.set((c[0] << 16) | (c[1] << 8) | c[2], para[i]); }); if (!m.size) return 0;
  let n = 0; for (let p = 0; p < rgba.length; p += 4) { if (!rgba[p + 3]) continue; const q = m.get((rgba[p] << 16) | (rgba[p + 1] << 8) | rgba[p + 2]); if (q) { rgba[p] = q[0]; rgba[p + 1] = q[1]; rgba[p + 2] = q[2]; n++; } }
  return n;
}

/** Tabela de cores .act: 256 trios RGB e, no fim, o número de cores (2 bytes) e o índice transparente (0xFFFF = nenhum). */
export function paraAct(pal) { const b = new Uint8Array(772); pal.slice(0, 256).forEach((c, i) => b.set(c, i * 3)); const n = Math.min(256, pal.length); b[768] = n >> 8; b[769] = n & 255; b[770] = b[771] = 255; return b; }
export function deAct(b) { if (b.length < 768) throw new Error('Tabela .act inválida.'); const n = b.length >= 770 ? (b[768] << 8) | b[769] || 256 : 256, o = []; for (let i = 0; i < Math.min(256, n); i++) o.push([b[i * 3], b[i * 3 + 1], b[i * 3 + 2]]); return o; }

/** Descontaminar cores: nas bordas semitransparentes, puxa a cor para a do pixel opaco mais próximo (até `raio` px). */
export function descontaminar(rgba, w, h, k = 1, raio = 8) {
  const n = w * h, cor = new Float32Array(n * 3), sabe = new Uint8Array(n), o = rgba.slice();
  for (let i = 0; i < n; i++) if (rgba[i * 4 + 3] === 255) { sabe[i] = 1; for (let z = 0; z < 3; z++) cor[i * 3 + z] = rgba[i * 4 + z]; }
  for (let r = 0; r < raio; r++) {
    const novo = []; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (sabe[i]) continue; let s0 = 0, s1 = 0, s2 = 0, c = 0; for (const [X, Y] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) { if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = Y * w + X; if (sabe[j] !== 1) continue; s0 += cor[j * 3]; s1 += cor[j * 3 + 1]; s2 += cor[j * 3 + 2]; c++; } if (c) novo.push([i, s0 / c, s1 / c, s2 / c]); }
    if (!novo.length) break; for (const [i, a, b, c] of novo) { cor[i * 3] = a; cor[i * 3 + 1] = b; cor[i * 3 + 2] = c; sabe[i] = 2; } for (const [i] of novo) sabe[i] = 1;
  }
  for (let i = 0; i < n; i++) { const a = rgba[i * 4 + 3]; if (!a || a === 255 || !sabe[i]) continue; for (let z = 0; z < 3; z++) o[i * 4 + z] = rgba[i * 4 + z] + (cor[i * 3 + z] - rgba[i * 4 + z]) * k; }
  return o;
}
