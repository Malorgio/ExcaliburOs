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

// ---------- conjuntos de dados (Imagem › Variáveis)
/** CSV ou texto separado por tabulação/ponto e vírgula, com aspas; devolve linhas de células. */
export function lerCsv(t) {
  t = String(t).replace(/^﻿/, ''); const l1 = t.split(/\r?\n/, 1)[0], sep = ['\t', ';', ','].map((s) => [s, l1.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const out = []; let lin = [], cel = '', q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { cel += '"'; i++; } else q = false; } else cel += c; } else if (c === '"' && !cel) q = true; else if (c === sep) { lin.push(cel); cel = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; lin.push(cel); cel = ''; if (lin.some((x) => x !== '')) out.push(lin); lin = []; } else cel += c; }
  lin.push(cel); if (lin.some((x) => x !== '')) out.push(lin); return out;
}
/** Linhas do CSV → conjuntos { nome, v: { variável: valor } }; a 1ª linha dá os nomes das variáveis. */
export function conjuntosDe(linhas, nomesVars) {
  const [cab, ...resto] = linhas, idx = cab.map((c) => nomesVars.find((n) => n.toLowerCase() === c.trim().toLowerCase()) || null);
  return resto.map((r, i) => ({ nome: `Conjunto de dados ${i + 1}`, v: Object.fromEntries(idx.map((n, k) => [n, r[k] ?? '']).filter(([n]) => n)) }));
}
/** Valor de variável de visibilidade: verdadeiro/falso, sim/não, 1/0. */
export const visivelDe = (v) => !/^(false|falso|não|nao|no|0|oculto|)$/i.test(String(v).trim());

// ---------- Gerar › Recursos de imagem: "50% logo.png, icone.jpg8"
export function recursosDe(nome) {
  const o = []; for (const p of String(nome).split(',')) { const m = /^\s*(?:(\d{1,4})%\s+)?(.+?)\.(png|jpe?g|webp)(\d{1,3})?\s*$/i.exec(p); if (!m || /[/\\:]/.test(m[2])) continue; const e = m[3].toLowerCase().replace('jpeg', 'jpg'), q = m[4] ? +m[4] : null;
    o.push({ arq: `${m[2].trim()}.${e}`, escala: m[1] ? Math.min(1000, Math.max(1, +m[1])) / 100 : 1, ext: e, qual: e === 'jpg' && q ? (q <= 10 ? q / 10 : Math.min(100, q) / 100) : 0.9 }); }
  return o;
}

// ---------- alinhamento por translação (Alinhar camadas, Panorama, HDR)
export function cinza(rgba, w, h) { const g = new Float32Array(w * h), a = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) { g[i] = rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114; a[i] = rgba[i * 4 + 3] > 127 ? 1 : 0; } return { g, a, w, h }; }
function metade(I) { const w = Math.max(1, I.w >> 1), h = Math.max(1, I.h >> 1), g = new Float32Array(w * h), a = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0; for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const X = Math.min(I.w - 1, x * 2 + dx), Y = Math.min(I.h - 1, y * 2 + dy), j = Y * I.w + X; if (I.a[j]) { s += I.g[j]; n++; } } g[y * w + x] = n ? s / n : 0; a[y * w + x] = n >= 2 ? 1 : 0; } return { g, a, w, h }; }
/** Correlação normalizada de B posto em (dx,dy) sobre A; null se a sobreposição é pequena. */
function ncc(A, B, dx, dy, minN) {
  const x0 = Math.max(0, dx), y0 = Math.max(0, dy), x1 = Math.min(A.w, B.w + dx), y1 = Math.min(A.h, B.h + dy); if (x1 - x0 < 2 || y1 - y0 < 2) return null;
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let y = y0; y < y1; y++) { const ia = y * A.w, ib = (y - dy) * B.w - dx; for (let x = x0; x < x1; x++) { if (!A.a[ia + x] || !B.a[ib + x]) continue; const p = A.g[ia + x], q = B.g[ib + x]; n++; sa += p; sb += q; saa += p * p; sbb += q * q; sab += p * q; } }
  if (n < minN) return null; const va = saa - (sa * sa) / n, vb = sbb - (sb * sb) / n; if (va < 1e-6 || vb < 1e-6) return null; return (sab - (sa * sb) / n) / Math.sqrt(va * vb);
}
/** Deslocamento (dx,dy) que põe B sobre A: A(x,y) ≈ B(x−dx, y−dy). `alcance` é a fração do tamanho procurada no nível mais grosso. */
export function deslocamento(A, B, alcance = 0.9, minSobre = 0.15) {
  const pA = [A], pB = [B]; while (Math.max(pA[pA.length - 1].w, pA[pA.length - 1].h) > 48) { pA.push(metade(pA[pA.length - 1])); pB.push(metade(pB[pB.length - 1])); }
  const T = pA.length - 1, a = pA[T], b = pB[T], minN = minSobre * Math.min(a.w * a.h, b.w * b.h), rx = Math.ceil(Math.max(a.w, b.w) * alcance), ry = Math.ceil(Math.max(a.h, b.h) * alcance);
  let best = [0, 0], bv = -Infinity; for (let dy = -ry; dy <= ry; dy++) for (let dx = -rx; dx <= rx; dx++) { const v = ncc(a, b, dx, dy, minN); if (v != null && v > bv + 1e-9) { bv = v; best = [dx, dy]; } }
  for (let k = T - 1; k >= 0; k--) { const a2 = pA[k], b2 = pB[k], m = minSobre * 0.5 * Math.min(a2.w * a2.h, b2.w * b2.h), c = [best[0] * 2, best[1] * 2]; bv = -Infinity; best = c; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const v = ncc(a2, b2, c[0] + dx, c[1] + dy, m); if (v != null && v > bv + 1e-9) { bv = v; best = [c[0] + dx, c[1] + dy]; } } }
  return { dx: best[0], dy: best[1], ncc: bv };
}

function caixaBorrar(f, w, h, r) { if (r < 1) return f; const t = new Float32Array(f.length), o = new Float32Array(f.length); for (let y = 0; y < h; y++) { let s = 0; const L = y * w; for (let x = -r; x <= r; x++) s += f[L + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { t[L + x] = s / (2 * r + 1); s += f[L + Math.min(w - 1, x + r + 1)] - f[L + Math.max(0, x - r)]; } } for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { o[y * w + x] = s / (2 * r + 1); s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } } return o; }
const lap = (g, w, h, x, y) => { const i = y * w + x, c = g[i]; return Math.abs(4 * c - g[i - (x > 0 ? 1 : 0)] - g[i + (x < w - 1 ? 1 : 0)] - g[i - (y > 0 ? w : 0)] - g[i + (y < h - 1 ? w : 0)]); };

/** Mesclar para HDR: fusão de exposições (contraste × saturação × boa exposição), pesos suavizados. Imagens do mesmo tamanho. */
export function fundirExposicoes(lista, w, h, raio = Math.max(2, Math.round(Math.min(w, h) / 40))) {
  const n = w * h, P = lista.map((d) => { const g = new Float32Array(n); for (let i = 0; i < n; i++) g[i] = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) / 255; const W = new Float32Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, r = d[i * 4] / 255, gg = d[i * 4 + 1] / 255, b = d[i * 4 + 2] / 255, m = (r + gg + b) / 3, s = Math.sqrt(((r - m) ** 2 + (gg - m) ** 2 + (b - m) ** 2) / 3), e = Math.exp(-((r - 0.5) ** 2 + (gg - 0.5) ** 2 + (b - 0.5) ** 2) / (2 * 0.04)); W[i] = (lap(g, w, h, x, y) + 0.02) * (s + 0.05) * e + 1e-6; }
    return caixaBorrar(caixaBorrar(W, w, h, raio), w, h, raio); });
  const o = new Uint8ClampedArray(n * 4); for (let i = 0; i < n; i++) { let s = 0, r = 0, g = 0, b = 0; for (let k = 0; k < lista.length; k++) { const p = P[k][i], d = lista[k]; s += p; r += p * d[i * 4]; g += p * d[i * 4 + 1]; b += p * d[i * 4 + 2]; } o[i * 4] = r / s; o[i * 4 + 1] = g / s; o[i * 4 + 2] = b / s; o[i * 4 + 3] = 255; }
  return o;
}

/** Mesclar camadas › Panorama: cada pixel fica com a imagem de cujo centro ele está mais perto (distância à borda), com transição de `suave` px. */
export function mascarasCostura(caixas, W, H, alfas, suave = 24) {
  const n = caixas.length, M = caixas.map(() => new Uint8ClampedArray(W * H)), d = new Float32Array(n);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; let m1 = -Infinity, m2 = -Infinity, k1 = -1;
    for (let k = 0; k < n; k++) { const c = caixas[k], lx = x - c.x, ly = y - c.y; d[k] = lx < 0 || ly < 0 || lx >= c.w || ly >= c.h || (alfas?.[k] && !alfas[k][ly * c.w + lx]) ? -Infinity : Math.min(lx, ly, c.w - 1 - lx, c.h - 1 - ly); if (d[k] > m1) { m2 = m1; m1 = d[k]; k1 = k; } else if (d[k] > m2) m2 = d[k]; }
    if (k1 < 0) continue; for (let k = 0; k < n; k++) { if (d[k] === -Infinity) continue; const v = k === k1 ? 0.5 + (m1 - m2) / suave : 0.5 - (m1 - d[k]) / suave; M[k][i] = Math.max(0, Math.min(1, v)) * 255; } }
  return M;
}

/** Mesclar camadas › Empilhar imagens: cada pixel vem da camada mais nítida (laplaciano suavizado). */
export function mascarasFoco(lista, w, h, raio = 4) {
  const n = w * h, N = lista.map((d) => { const g = new Float32Array(n); for (let i = 0; i < n; i++) g[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114; const s = new Float32Array(n); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) s[y * w + x] = d[(y * w + x) * 4 + 3] ? lap(g, w, h, x, y) : -1; return caixaBorrar(s, w, h, raio); });
  const B = lista.map(() => new Float32Array(n)); for (let i = 0; i < n; i++) { let k1 = 0; for (let k = 1; k < lista.length; k++) if (N[k][i] > N[k1][i]) k1 = k; B[k1][i] = 1; }
  const S = B.map((b) => caixaBorrar(b, w, h, 1)); return S.map((s) => { const m = new Uint8ClampedArray(n); for (let i = 0; i < n; i++) { let t = 0; for (const q of S) t += q[i]; m[i] = t ? (s[i] / t) * 255 : 0; } return m; });
}

/** Operações do gerenciador, puras: mover, excluir e renomear o item i. */
export function mexer(l, i, op, ren, n) { const r = [...l]; if (op === 'cima' && i > 0) [r[i - 1], r[i]] = [r[i], r[i - 1]]; else if (op === 'baixo' && i < r.length - 1) [r[i + 1], r[i]] = [r[i], r[i + 1]]; else if (op === 'excluir') r.splice(i, 1); else if (op === 'renomear' && ren) r[i] = ren(r[i], n); return r; }
/** Guias de colunas e linhas dentro de um retângulo w × h (mesma conta do Novo layout de guias). */
export function layoutGuias(w, h, { c = 0, l = 0, g = 0, m = 0 }) { const o = [], faz = (n, t, v) => { if (!n) return; const u = (t - 2 * m - (n - 1) * g) / n; for (let i = 0; i < n; i++) { const a = m + i * (u + g); o.push({ v, p: Math.round(a) }, { v, p: Math.round(a + u) }); } }; faz(c, w, true); faz(l, h, false); return o; }

/** Desfoque de demarcador: cada pixel borra ao longo da tangente do trecho de caminho mais perto. `linhas` são polilinhas
 * [[x, y], …] em coordenadas da imagem; `vel` é o comprimento do rastro em px; `af` (0–1) afina o rastro nas pontas. */
export function desfoqueDemarcador(d, w, h, linhas, vel = 50, af = 0) {
  const segs = []; for (const l of linhas || []) for (let i = 1; i < l.length; i++) { const [x0, y0] = l[i - 1], [x1, y1] = l[i], L = Math.hypot(x1 - x0, y1 - y0); if (L > 1e-6) segs.push([x0, y0, x1, y1, (x1 - x0) / L, (y1 - y0) / L, L]); }
  if (!segs.length || vel < 1) return d.slice();
  const G = 8, gw = Math.ceil(w / G), gh = Math.ceil(h / G), dir = new Float32Array(gw * gh * 2);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) { const px = gx * G + G / 2, py = gy * G + G / 2; let m = Infinity, tx = 1, ty = 0; for (const [x0, y0, , , ux, uy, L] of segs) { const t = Math.max(0, Math.min(L, (px - x0) * ux + (py - y0) * uy)), dx = x0 + ux * t - px, dy = y0 + uy * t - py, q = dx * dx + dy * dy; if (q < m) { m = q; tx = ux; ty = uy; } } dir[(gy * gw + gx) * 2] = tx; dir[(gy * gw + gx) * 2 + 1] = ty; }
  const N = Math.min(32, Math.max(2, Math.ceil(vel / 2))), passo = vel / (2 * N), pesos = []; for (let k = -N; k <= N; k++) pesos.push(Math.max(0.05, 1 - af * (Math.abs(k) / N)));
  const o = new Uint8ClampedArray(d.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = ((y / G | 0) * gw + (x / G | 0)) * 2, tx = dir[c] * passo, ty = dir[c + 1] * passo; let R = 0, Gs = 0, B = 0, Aa = 0, P = 0;
    for (let k = -N; k <= N; k++) { const sx = Math.round(x + tx * k), sy = Math.round(y + ty * k); if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue; const j = (sy * w + sx) * 4, p = pesos[k + N], a = d[j + 3] * p; R += d[j] * a; Gs += d[j + 1] * a; B += d[j + 2] * a; Aa += a; P += p; }
    const i = (y * w + x) * 4; if (Aa > 0) { o[i] = R / Aa; o[i + 1] = Gs / Aa; o[i + 2] = B / Aa; o[i + 3] = Aa / P; }
  }
  return o;
}

/** Reiluminar: uma luz direcional sobre o relevo tirado da luminância (sem estimar profundidade de verdade).
 * ang/alt em graus, int/amb/rel em 0–1+; cor [r, g, b] da luz. Superfície plana com amb + int·sen(alt) ≈ 1 fica igual. */
export function reiluminar(d, w, h, { ang = 135, alt = 45, int = 1, amb = 0.3, rel = 4, cor = [255, 255, 255] } = {}) {
  const Y = new Float32Array(w * h); for (let i = 0; i < w * h; i++) Y[i] = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
  const a = (ang * Math.PI) / 180, e = (alt * Math.PI) / 180, lx = Math.cos(e) * Math.cos(a), ly = -Math.cos(e) * Math.sin(a), lz = Math.sin(e), plano = amb + int * lz || 1, k = [cor[0] / 255, cor[1] / 255, cor[2] / 255], o = new Uint8ClampedArray(d.length);
  const y0 = (x, y) => Y[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = (y0(x + 1, y - 1) + 2 * y0(x + 1, y) + y0(x + 1, y + 1) - y0(x - 1, y - 1) - 2 * y0(x - 1, y) - y0(x - 1, y + 1)) * rel, gy = (y0(x - 1, y + 1) + 2 * y0(x, y + 1) + y0(x + 1, y + 1) - y0(x - 1, y - 1) - 2 * y0(x, y - 1) - y0(x + 1, y - 1)) * rel;
    const n = Math.hypot(gx, gy, 1), s = (amb + int * Math.max(0, (-gx * lx - gy * ly + lz) / n)) / plano, i = (y * w + x) * 4;
    o[i] = d[i] * s * k[0]; o[i + 1] = d[i + 1] * s * k[1]; o[i + 2] = d[i + 2] * s * k[2]; o[i + 3] = d[i + 3];
  }
  return o;
}

/** Chama ao longo das polilinhas: a base é o traço (largura `larg`), o fogo sobe `alt` px com tremor de ruído e
 * é composto em modo Tela por cima da imagem. c1 = cor de fora, c2 = cor do miolo ([r, g, b]); `semente` muda o tremor. */
export function chama(d, w, h, linhas, { larg = 12, alt = 80, tremor = 2, c1 = [255, 90, 0], c2 = [255, 242, 168], semente = 1 } = {}) {
  const B = new Float32Array(w * h), r = Math.max(1, larg / 2);
  for (const l of linhas || []) for (let i = 1; i < l.length; i++) { const [x0, y0] = l[i - 1], [x1, y1] = l[i], L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(L / Math.max(1, r / 2))); for (let k = 0; k <= n; k++) { const cx = x0 + ((x1 - x0) * k) / n, cy = y0 + ((y1 - y0) * k) / n; for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(h - 1, Math.ceil(cy + r)); y++) for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(w - 1, Math.ceil(cx + r)); x++) { const q = 1 - Math.hypot(x - cx, y - cy) / r; if (q > B[y * w + x]) B[y * w + x] = q; } } }
  const hs = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7 + semente * 74.7) * 43758.5453; return s - Math.floor(s); }, ru = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, a = hs(xi, yi), b = hs(xi + 1, yi), c = hs(xi, yi + 1), e = hs(xi + 1, yi + 1); return a + (b - a) * fx + (c - a) * fy + (a - b - c + e) * fx * fy; };
  const F = new Float32Array(w * h), dec = Math.exp(Math.log(0.1) / Math.max(1, alt)); // ~10% da força na altura pedida
  for (let y = h - 1; y >= 0; y--) for (let x = 0; x < w; x++) { let v = B[y * w + x]; if (y < h - 1) { const off = Math.round((ru(x * 0.06, y * 0.04) - 0.5) * 2 * tremor), xs = Math.min(w - 1, Math.max(0, x + off)), up = F[(y + 1) * w + xs] * dec * (0.85 + 0.3 * ru(x * 0.15, y * 0.1)); if (up > v) v = up; } F[y * w + x] = Math.min(1, v); }
  const o = new Uint8ClampedArray(d);
  for (let i = 0; i < w * h; i++) { const t = F[i]; if (t < 0.02) continue; const a = Math.min(1, t * 1.6), m = Math.min(1, Math.max(0, (t - 0.45) / 0.55)); for (let k = 0; k < 3; k++) { const c = (c1[k] + (c2[k] - c1[k]) * m) * a; o[i * 4 + k] = 255 - ((255 - d[i * 4 + k]) * (255 - c)) / 255; } o[i * 4 + 3] = Math.max(d[i * 4 + 3], a * 255); }
  return o;
}

/** Endireitar: arestas esquerda/direita na vertical ('v') ou de cima/de baixo na horizontal ('h'), pela média. */
export function endireitar(q, eixo) { const r = q.map((p) => [...p]); if (eixo === 'v') for (const [a, b] of [[0, 3], [1, 2]]) { const x = (r[a][0] + r[b][0]) / 2; r[a][0] = r[b][0] = x; } else for (const [a, b] of [[0, 1], [3, 2]]) { const y = (r[a][1] + r[b][1]) / 2; r[a][1] = r[b][1] = y; } return r; }

/** Grande angular adaptável, sem linhas de restrição: refaz a imagem como lente retilínea a partir de uma lente
 * olho de peixe 'equidistante' (r = f·θ), 'equisolido' (r = 2f·sen θ/2) ou 'estereografica' (r = 2f·tan θ/2), com
 * distância focal `foco` em mm equivalentes ao 35 mm (largura 36 mm) e `escala` (1 = mesma ampliação no centro). */
export function grandeAngular(d, w, h, { tipo = 'equidistante', foco = 15, escala = 1 } = {}) {
  const f = (Math.max(1, foco) / 36) * w, cx = w / 2, cy = h / 2, o = new Uint8ClampedArray(d.length), s = Math.max(0.05, escala);
  const fonte = tipo === 'equisolido' ? (t) => 2 * f * Math.sin(t / 2) : tipo === 'estereografica' ? (t) => 2 * f * Math.tan(t / 2) : (t) => f * t;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (x + 0.5 - cx) / s, dy = (y + 0.5 - cy) / s, r = Math.hypot(dx, dy), th = Math.atan(r / f), rs = r > 1e-9 ? fonte(th) / r : 1, sx = cx + dx * rs - 0.5, sy = cy + dy * rs - 0.5, i = (y * w + x) * 4;
    if (sx < -0.5 || sy < -0.5 || sx > w - 0.5 || sy > h - 0.5) continue;
    const x0 = Math.max(0, Math.min(w - 1, Math.floor(sx))), y0 = Math.max(0, Math.min(h - 1, Math.floor(sy))), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), fx = Math.max(0, Math.min(1, sx - x0)), fy = Math.max(0, Math.min(1, sy - y0));
    for (let k = 0; k < 4; k++) { const a = d[(y0 * w + x0) * 4 + k], b = d[(y0 * w + x1) * 4 + k], c = d[(y1 * w + x0) * 4 + k], e = d[(y1 * w + x1) * 4 + k]; o[i + k] = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy; }
  }
  return o;
}
