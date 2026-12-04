// Seleções: máscara de 1 canal do tamanho do documento (0–255), guardada em ladrilhos.
import { Plano, dePixels } from './plano.js';
import { gauss1, morf } from './filtros.js';
import { distancia } from './estilos.js';

export const lerSel = (doc) => (doc.sel ? doc.sel.ler(0, 0, doc.w, doc.h) : null);
export const gravarSel = (doc, m) => { let a = false; for (let i = 0; i < m.length; i++) if (m[i]) { a = true; break; } doc.sel = a ? dePixels(doc.w, doc.h, m, 1) : null; };
/** modo: novo | somar | subtrair | inter */
export function combinar(doc, m, modo = 'novo') {
  const a = modo === 'novo' ? null : lerSel(doc);
  if (a) for (let i = 0; i < m.length; i++) m[i] = modo === 'somar' ? Math.max(a[i], m[i]) : modo === 'subtrair' ? (a[i] * (255 - m[i])) / 255 : (a[i] * m[i]) / 255;
  else if (modo === 'subtrair' || modo === 'inter') m.fill(0);
  gravarSel(doc, m);
}
export const retangulo = (doc, x, y, w, h) => { const m = new Uint8ClampedArray(doc.w * doc.h), x0 = Math.max(0, Math.round(x)), x1 = Math.min(doc.w, Math.round(x + w)), y1 = Math.min(doc.h, Math.round(y + h)); for (let j = Math.max(0, Math.round(y)); j < y1; j++) m.fill(255, j * doc.w + x0, j * doc.w + Math.max(x0, x1)); return m; };
export const inverter = (doc) => { const m = lerSel(doc); if (!m) return; for (let i = 0; i < m.length; i++) m[i] = 255 - m[i]; gravarSel(doc, m); };
export function modificar(doc, tipo, n) {
  let m = lerSel(doc); if (!m) return; const { w, h } = doc;
  if (tipo === 'difundir') m = gauss1(m, w, h, n / 2);
  else if (tipo === 'suavizar') { m = gauss1(m, w, h, n / 1.5); for (let i = 0; i < m.length; i++) m[i] = (m[i] - 112) * 8; }
  else { const exp = distancia(w, h, (i) => m[i] >= 128), con = distancia(w, h, (i) => m[i] < 128), o = new Uint8ClampedArray(m.length), q = (v) => Math.max(0, Math.min(1, v)) * 255; for (let i = 0; i < m.length; i++) { const e = Math.sqrt(exp[i]), c = Math.sqrt(con[i]); o[i] = tipo === 'expandir' ? q(n + 1 - e) : tipo === 'contrair' ? q(c - n) : q(n / 2 + 1 - (m[i] >= 128 ? c : e)); } m = o; }
  gravarSel(doc, m);
}
/** Varinha/lata: preenche por tolerância a partir de (x, y). `d` RGBA w×h; devolve máscara. */
export function inundar(d, w, h, x, y, tol, contiguo = true, suave = true) {
  const m = new Uint8ClampedArray(w * h), s = (y * w + x) * 4, R = d[s], G = d[s + 1], B = d[s + 2], A = d[s + 3];
  const ok = (p) => { const i = p * 4; return Math.abs(d[i + 3] - A) <= tol && (!A || (Math.abs(d[i] - R) <= tol && Math.abs(d[i + 1] - G) <= tol && Math.abs(d[i + 2] - B) <= tol)); };
  if (!contiguo) { for (let p = 0; p < m.length; p++) if (ok(p)) m[p] = 255; }
  else { const st = [y * w + x]; while (st.length) { let p = st.pop(); if (m[p]) continue; const l = p - (p % w); while (p >= l && !m[p] && ok(p)) p--; p++; let a = false, b = false; while (p < l + w && !m[p] && ok(p)) { m[p] = 255; if (p >= w) { const q = p - w, k = !m[q] && ok(q); if (k && !a) st.push(q); a = k; } if (p + w < m.length) { const q = p + w, k = !m[q] && ok(q); if (k && !b) st.push(q); b = k; } p++; } } }
  if (suave) { const o = m.slice(); for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) { const p = j * w + i; if (m[p]) continue; const n = (m[p - 1] + m[p + 1] + m[p - w] + m[p + w]) / 255; if (n) o[p] = n * 64 > 160 ? 160 : n * 64; } return o; }
  return m;
}
/** Estender (contíguo) e Semelhante (tudo): pela faixa de cores já selecionada, com tolerância. */
export function crescer(doc, d, tol, contiguo) {
  const m = lerSel(doc); if (!m) return; const a = [255, 255, 255], b = [0, 0, 0]; for (let p = 0; p < m.length; p++) if (m[p] > 127) for (let c = 0; c < 3; c++) { const v = d[p * 4 + c]; if (v < a[c]) a[c] = v; if (v > b[c]) b[c] = v; }
  const ok = (p) => [0, 1, 2].every((c) => d[p * 4 + c] >= a[c] - tol && d[p * 4 + c] <= b[c] + tol), { w } = doc;
  if (!contiguo) { for (let p = 0; p < m.length; p++) if (!m[p] && ok(p)) m[p] = 255; }
  else { const st = []; for (let p = 0; p < m.length; p++) if (m[p] > 127) st.push(p); while (st.length) { const p = st.pop(), x = p % w; for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < m.length && m[q] < 128 && ok(q)) { m[q] = 255; st.push(q); } } }
  gravarSel(doc, m);
}
/** Intervalo de cores: seleção suave pela distância à(s) cor(es). */
export function intervalo(d, cor, dif) { const m = new Uint8ClampedArray(d.length / 4), T = Math.max(1, dif * 1.2); for (let p = 0; p < m.length; p++) { const i = p * 4, e = Math.max(Math.abs(d[i] - cor[0]), Math.abs(d[i + 1] - cor[1]), Math.abs(d[i + 2] - cor[2])); m[p] = d[i + 3] ? Math.max(0, 1 - e / T) ** 0.7 * 255 : 0; } return m; }
/** Contorno da máscara como segmentos [x1,y1,x2,y2…] (para as "formigas"). `passo` reduz máscaras grandes. */
export function contorno(m, w, h, passo = 1) {
  const s = [], W = Math.ceil(w / passo), H = Math.ceil(h / passo), on = (x, y) => x >= 0 && y >= 0 && x < W && y < H && m[Math.min(h - 1, y * passo) * w + Math.min(w - 1, x * passo)] > 127, X = (v) => Math.min(w, v * passo), Y = (v) => Math.min(h, v * passo);
  for (let y = 0; y <= H; y++) { let a = -1; for (let x = 0; x <= W; x++) { const e = x < W && on(x, y) !== on(x, y - 1); if (e && a < 0) a = x; else if (!e && a >= 0) { s.push(X(a), Y(y), X(x), Y(y)); a = -1; } } }
  for (let x = 0; x <= W; x++) { let a = -1; for (let y = 0; y <= H; y++) { const e = y < H && on(x, y) !== on(x - 1, y); if (e && a < 0) a = y; else if (!e && a >= 0) { s.push(X(x), Y(a), X(x), Y(y)); a = -1; } } }
  return s;
}
export { Plano, morf };
