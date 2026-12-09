// Texto e formas da Foto: dados editáveis guardados na camada e redesenhados em pixels quando mudam.
import { dePixels, Plano } from './plano.js';
import { tracar, limites, transformar } from '../caminho.js';
import { tela, deTela } from './foto.js';
import { deformarMalha, deformaTexto, grade } from './malha.js';
import { familiaCss } from './opentype.js';
export const TXT = { t: '', fonte: 'Helvetica Neue', peso: '400', it: false, tam: 48, ent: null, trk: 0, eh: 100, ev: 100, base: 0, cor: '#000000', al: 'left', larg: null, sub: false, tach: false, caixaAlta: false, x: 0, y: 0, m: null };
const ID = [1, 0, 0, 1, 0, 0];
/** Fonte do canvas; com recursos OpenType fora do padrão, a variante registrada (opentype.js) quando pronta. */
export const fonteCss = (t) => `${t.it ? 'italic ' : ''}${t.peso} ${t.tam}px "${familiaCss(t)}", "${t.fonte}", sans-serif`;
let med; const g0 = () => (med = med || tela(4, 4).getContext('2d'));
export const largura = (g, s, t) => g.measureText(s).width * (t.eh / 100) + ([...s].length * t.trk * t.tam) / 1000;
/** Linhas com quebra automática quando há caixa. */
export function linhas(t) {
  const g = g0(); g.font = fonteCss(t); const txt = t.caixaAlta ? t.t.toUpperCase() : t.t, out = [];
  for (const par of txt.split('\n')) { if (!t.larg) { out.push({ s: par, fim: true }); continue; } let l = ''; for (const w of par.split(/(?<=\s)/)) { if (l && largura(g, (l + w).trimEnd(), t) > t.larg) { out.push({ s: l.trimEnd() }); l = w; } else l += w; } out.push({ s: l, fim: true }); }
  return out;
}
export const entrelinha = (t) => t.ent || t.tam * 1.2;
/** Suavização: curva aplicada à transparência das bordas. */
const AA = { none: (a) => (a > 127 ? 255 : 0), sharp: (a) => (a - 127) * 1.6 + 127, crisp: (a) => (a - 127) * 1.25 + 127, strong: (a) => 255 * (a / 255) ** 0.7 };
const pronto = (c, W, H, cv, X, Y) => { const d = deTela(cv), f = AA[c.txt.aa]; if (f) for (let i = 3; i < d.length; i += 4) if (d[i] && d[i] < 255) d[i] = f(d[i]); c.px = dePixels(W, H, d, 4, X, Y); return c; };
/** Texto vertical: uma coluna por linha, da direita para a esquerda, letras em pé. */
function vertical(c) {
  const t = c.txt, L = (t.caixaAlta ? t.t.toUpperCase() : t.t).split('\n').map((l) => [...l]), e = entrelinha(t), p = t.tam * (t.ev / 100) + (t.trk * t.tam) / 1000, m = t.m || ID, alt = Math.max(1, ...L.map((l) => l.length)) * p, x0 = -(L.length - 1) * e - t.tam * 0.8, x1 = t.tam * 0.8, ct = [[x0, -t.tam * 0.4], [x1, -t.tam * 0.4], [x0, alt + t.tam * 0.4], [x1, alt + t.tam * 0.4]].map(([x, y]) => [m[0] * x + m[2] * y + m[4] + t.x, m[1] * x + m[3] * y + m[5] + t.y]), X = Math.floor(Math.min(...ct.map((q) => q[0]))), Y = Math.floor(Math.min(...ct.map((q) => q[1]))), W = Math.ceil(Math.max(...ct.map((q) => q[0]))) - X, H = Math.ceil(Math.max(...ct.map((q) => q[1]))) - Y;
  if (!t.t.trim() || W * H > 1.5e8) { c.px = new Plano(4); return c; } const cv = tela(W, H), k = cv.getContext('2d'); k.setTransform(m[0], m[1], m[2], m[3], m[4] + t.x - X, m[5] + t.y - Y); k.font = fonteCss(t); k.fillStyle = t.cor; k.textAlign = 'center';
  L.forEach((l, i) => l.forEach((ch, j) => { k.save(); k.translate(-i * e, j * p + t.tam * 0.85); k.scale(t.eh / 100, t.ev / 100); k.fillText(ch, 0, 0); k.restore(); })); return pronto(c, W, H, cv, X, Y);
}
/** Texto deformado: desenha reto, sem transformação, e passa pela malha. */
function deformado(c) {
  const t = c.txt, q = { txt: { ...t, warp: null, m: null, x: 0, y: 0 } }; desenharTexto(q); const l = q.px.limites(); if (!l) { c.px = q.px; return c; } const m = t.m || ID, f = deformaTexto(t.warp, l.w, l.h), P = grade(32, 32, (u, v) => { const [a, b] = f(u, v), x = a + l.x, y = b + l.y; return [m[0] * x + m[2] * y + m[4] + t.x, m[1] * x + m[3] * y + m[5] + t.y]; }), o = deformarMalha({ w: l.w, h: l.h, d: q.px.ler(l.x, l.y, l.w, l.h) }, 32, 32, P); c.px = dePixels(o.w, o.h, o.d, 4, o.x, o.y); return c;
}
export function desenharTexto(c) {
  if (c.txt.warp) return deformado(c); if (c.txt.vert) return vertical(c);
  const t = c.txt, L = linhas(t), g = g0(); g.font = fonteCss(t); const e = entrelinha(t), larg = t.larg || Math.max(1, ...L.map((l) => largura(g, l.s, t))), m = t.m || ID, x0 = t.larg ? 0 : t.al === 'center' ? -larg / 2 : t.al === 'right' ? -larg : 0, f = t.tam * 0.5 + 2;
  const cantos = [[x0 - f, -t.tam * 1.3], [x0 + larg + f, -t.tam * 1.3], [x0 - f, (L.length - 1) * e + t.tam * 0.6], [x0 + larg + f, (L.length - 1) * e + t.tam * 0.6]].map(([x, y]) => [m[0] * x + m[2] * y + m[4] + t.x, m[1] * x + m[3] * y + m[5] + t.y]), X = Math.floor(Math.min(...cantos.map((q) => q[0]))), Y = Math.floor(Math.min(...cantos.map((q) => q[1]))), W = Math.ceil(Math.max(...cantos.map((q) => q[0]))) - X, H = Math.ceil(Math.max(...cantos.map((q) => q[1]))) - Y;
  if (!t.t.trim() || W * H > 1.5e8) { c.px = new Plano(4); return c; }
  const cv = tela(W, H), k = cv.getContext('2d'); k.setTransform(m[0], m[1], m[2], m[3], m[4] + t.x - X, m[5] + t.y - Y); k.font = fonteCss(t); k.fillStyle = t.cor; k.textBaseline = 'alphabetic';
  L.forEach((l, i) => {
    const y = i * e - t.base, w = largura(g, l.s, t); let x = t.larg ? (t.al === 'center' ? (larg - w) / 2 : t.al === 'right' ? larg - w : 0) : t.al === 'center' ? -w / 2 : t.al === 'right' ? -w : 0; const just = t.larg && (t.al === 'justifyAll' || (t.al === 'justify' && !l.fim)), nb = (l.s.match(/\s/g) || []).length, ex = just && nb ? (larg - w) / nb : 0, xi = x;
    k.save(); k.translate(x, y); k.scale(t.eh / 100, t.ev / 100); if (!t.trk && !ex) k.fillText(l.s, 0, 0); else { let q = 0; for (const ch of l.s) { k.fillText(ch, q, 0); q += k.measureText(ch).width + ((t.trk * t.tam) / 1000 + (/\s/.test(ch) ? ex : 0)) / (t.eh / 100); } } k.restore();
    const fim = just ? larg : w; if (t.sub) k.fillRect(xi, y + t.tam * 0.1, fim, Math.max(1, t.tam / 18)); if (t.tach) k.fillRect(xi, y - t.tam * 0.28, fim, Math.max(1, t.tam / 18));
  });
  return pronto(c, W, H, cv, X, Y);
}
/** forma = { subs, fill, stroke, sw, dash, cap, join } em coordenadas da camada. */
export function desenharForma(c) {
  const f = c.forma, l = limites(f.subs); if (!l) { c.px = new Plano(4); return c; } const m = (f.stroke ? f.sw * (f.join === 'miter' ? 2 : 1) : 0) + 2, X = Math.floor(l.x - m), Y = Math.floor(l.y - m), W = Math.ceil(l.x + l.w + m) - X, H = Math.ceil(l.y + l.h + m) - Y; if (W * H > 1.5e8) return c;
  const cv = tela(W, H), g = cv.getContext('2d'); g.translate(-X, -Y); g.beginPath(); tracar(g, f.subs); if (f.fill) { g.fillStyle = f.fill; g.fill(f.regra || 'evenodd'); } if (f.stroke && f.sw) { g.strokeStyle = f.stroke; g.lineWidth = f.sw; g.lineCap = f.cap || 'butt'; g.lineJoin = f.join || 'miter'; if (f.dash) g.setLineDash(f.dash); g.stroke(); }
  c.px = dePixels(W, H, deTela(cv), 4, X, Y); return c;
}
export const redesenhar = (c) => (c.txt ? desenharTexto(c) : c.forma ? desenharForma(c) : c);
/** Máscara (1 canal) do documento a partir de um desenho no canvas. */
export function mascaraDe(d, caixa, desenha, suave = true) {
  const m = new Uint8ClampedArray(d.w * d.h), x0 = Math.max(0, Math.floor(caixa.x) - 1), y0 = Math.max(0, Math.floor(caixa.y) - 1), x1 = Math.min(d.w, Math.ceil(caixa.x + caixa.w) + 1), y1 = Math.min(d.h, Math.ceil(caixa.y + caixa.h) + 1); if (x1 <= x0 || y1 <= y0) return m;
  const cv = tela(x1 - x0, y1 - y0), g = cv.getContext('2d'); g.translate(-x0, -y0); g.beginPath(); desenha(g); const p = deTela(cv); for (let y = y0, i = 3; y < y1; y++) for (let x = x0; x < x1; x++, i += 4) m[y * d.w + x] = suave ? p[i] : p[i] > 127 ? 255 : 0; return m;
}
export const mascaraCaminho = (d, subs, suave = true, regra = 'evenodd') => { const l = limites(subs); return l ? mascaraDe(d, l, (g) => { tracar(g, subs); g.fill(regra); }, suave) : new Uint8ClampedArray(d.w * d.h); };
export { transformar };
