// Funções puras do Vetor para distribuir ao longo de um caminho (Objetos no caminho, coluna da mistura),
// meio-tom vetorial e comparação de formas (Iniciar edição global). Sem DOM.
import * as C from '../caminho.js';
import { hex2rgb, rgb2hex, rgb2hsl, hsl2rgb } from '../cor.js';

/** Polilinha do subcaminho com as distâncias acumuladas. */
export function trilho(s) {
  const P = C.achatar(s, 0.1).map((q) => [q[0], q[1]]); if (s.f && P.length > 1) P.push(P[0]); const d = [0];
  for (let i = 1; i < P.length; i++) d.push(d[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  return { P, d, L: d[d.length - 1] || 0, f: !!s.f };
}
/** Ponto e ângulo (graus) a uma distância do início. */
export function naDistancia(T, s) {
  const { P, d, L } = T; if (P.length < 2) return P.length ? { x: P[0][0], y: P[0][1], ang: 0 } : null; s = T.f ? ((s % L) + L) % L : Math.max(0, Math.min(L, s));
  let a = 0, b = d.length - 1; while (b - a > 1) { const m = (a + b) >> 1; d[m] <= s ? (a = m) : (b = m); }
  const k = (s - d[a]) / (d[b] - d[a] || 1), p = P[a], q = P[b]; return { x: p[0] + (q[0] - p[0]) * k, y: p[1] + (q[1] - p[1]) * k, ang: (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI };
}
/** n posições em distâncias iguais: caminho aberto vai de ponta a ponta; fechado dá a volta. */
export function distribuir(s, n) {
  const T = trilho(s); if (!T.L || n < 1) return []; if (n === 1) return [naDistancia(T, T.f ? 0 : T.L / 2)];
  const passo = T.f ? T.L / n : T.L / (n - 1); return Array.from({ length: n }, (_, i) => naDistancia(T, i * passo));
}

/** Meio-tom: círculos [cx, cy, r] (em pixels) numa grade girada; o raio cresce com o escuro da célula. */
export function meioTom(rgba, w, h, cel, ang = 45, k = 1) {
  const o = [], a = (ang * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), cx = w / 2, cy = h / 2, R = Math.hypot(w, h) / 2 + cel, m = Math.max(1, Math.round(cel / 2));
  for (let v = -R; v <= R; v += cel) for (let u = -R; u <= R; u += cel) {
    const x = cx + u * ca - v * sa, y = cy + u * sa + v * ca; if (x < 0 || y < 0 || x >= w || y >= h) continue;
    let s = 0, n = 0; const x0 = Math.max(0, Math.floor(x - m)), x1 = Math.min(w - 1, Math.ceil(x + m)), y0 = Math.max(0, Math.floor(y - m)), y1 = Math.min(h - 1, Math.ceil(y + m)), st = Math.max(1, Math.floor(m / 3));
    for (let yy = y0; yy <= y1; yy += st) for (let xx = x0; xx <= x1; xx += st) { const i = (yy * w + xx) * 4, al = rgba[i + 3] / 255; s += (1 - (rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114) / 255) * al; n++; }
    const r = cel * 0.7071 * Math.sqrt(n ? s / n : 0) * k; if (r >= cel * 0.04) o.push([x, y, r]);
  }
  return o;
}

/** Mesma forma, a menos de posição: mesmos subcaminhos e pontos, com tolerância relativa ao tamanho. */
export function mesmaForma(a, b, tol = 0.005) {
  if (!a || !b || a.length !== b.length) return false; const la = C.limites(a), lb = C.limites(b); if (!la || !lb) return false;
  const e = Math.max(la.w, la.h, 1) * tol; if (Math.abs(la.w - lb.w) > e || Math.abs(la.h - lb.h) > e) return false;
  for (let i = 0; i < a.length; i++) { const p = a[i].p, q = b[i].p; if (p.length !== q.length || !!a[i].f !== !!b[i].f) return false; for (let j = 0; j < p.length; j++) for (const k of ['x', 'ix', 'ox']) if (Math.abs(p[j][k] - la.x - (q[j][k] - lb.x)) > e) return false; else { const y = k.replace('x', 'y'); if (Math.abs(p[j][y] - la.y - (q[j][y] - lb.y)) > e) return false; } }
  return true;
}

/** Mistura sólida/suave do Pathfinder em CMYK: sólida fica com o maior valor de cada tinta; suave vai da cor de cima até a sólida pela taxa k (0–1). Cores [r,g,b] de baixo para cima. */
export function misturarTintas(cores, modo = 'solida', k = 1, rgb2cmyk, cmyk2rgb) {
  let c = rgb2cmyk(...cores[0]); for (const x of cores.slice(1)) { const t = rgb2cmyk(...x), h = t.map((v, i) => Math.max(v, c[i])); c = modo === 'solida' ? h : t.map((v, i) => v + (h[i] - v) * k); }
  return cmyk2rgb(...c).map((v) => Math.round(v));
}

/** Pranchetas de um intervalo como "1-3, 5" (1 = primeira); vazio ou inválido = todas. */
export function faixaPranchetas(t, n) { const s = new Set(); for (const q of String(t || '').split(',')) { const m = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(q); if (!m) continue; const a = +m[1], b = m[2] ? +m[2] : a; for (let i = Math.min(a, b); i <= Math.max(a, b); i++) if (i >= 1 && i <= n) s.add(i - 1); } return s.size ? [...s].sort((a, b) => a - b) : [...Array(n).keys()]; }
/** Muda o texto no lugar; devolve false se não havia escala (ou é texto vertical). */
export function assarEscala(o) {
  if (o.tipo !== 'texto' || o.vert || !o.m) return false; const [a, b, c, d, e, f] = o.m, sx = Math.hypot(a, b), sy = Math.hypot(c, d);
  if (!(sx > 1e-6 && sy > 1e-6) || (Math.abs(sx - 1) < 1e-4 && Math.abs(sy - 1) < 1e-4)) return false;
  o.tam *= sy; if (o.ent != null) o.ent *= sy; if (o.base) o.base *= sy; o.eh = ((o.eh ?? 100) * sx) / sy; if (o.larg) o.larg *= sx; if (o.alt) o.alt *= sy; o.m = [a / sx, b / sx, c / sy, d / sy, e, f]; return true;
}


/** Texto dinâmico: caminho (coordenadas locais do texto, linha de base em y = 0, começo em x = 0) para um texto de
 * largura w. 'circle' fecha um círculo com o texto centrado no alto; 'arch' é a abóbada (convexa para cima);
 * 'bow' é o arco côncavo. k (0–1) é a curvatura: a fração de meia volta que o texto ocupa nos arcos. */
export function curvaDinamica(preset, w, k = 0.5) {
  const L = Math.max(1, w) * 1.04, N = 48, pts = [];
  if (preset === 'circle') { const r = L / (2 * Math.PI) / 0.94, a0 = -Math.PI / 2 - (L / 2) / r; for (let i = 0; i <= N; i++) { const a = a0 + (2 * Math.PI * i) / N; pts.push([w / 2 + r * Math.cos(a), r + r * Math.sin(a)]); } return [{ f: true, p: pts.slice(0, -1).map(([x, y]) => C.pt(x, y)) }]; }
  const th = Math.max(0.05, Math.min(1, k)) * Math.PI, r = L / th, up = preset !== 'bow';
  for (let i = 0; i <= N; i++) { const t = -th / 2 + (th * i) / N, a = up ? -Math.PI / 2 + t : Math.PI / 2 - t; pts.push([w / 2 + r * Math.cos(a), (up ? r : -r) + r * Math.sin(a)]); }
  return [{ f: false, p: pts.map(([x, y]) => C.pt(x, y)) }];
}

/** Ajustar ao glifo: linhas horizontais (documento) de um texto sem giro — linha de base, altura x, altura das
 * maiúsculas, ascendente e descendente de cada linha — e o começo de cada linha. met = { x, H, asc, desc } em fração do corpo. */
export function guiasGlifo(o, ls, met) {
  const m = o.m || [1, 0, 0, 1, 0, 0]; if (o.cam || o.vert || Math.abs(m[1]) > 1e-6 || Math.abs(m[2]) > 1e-6) return { X: [], Y: [] };
  const X = [], Y = [], t = o.tam;
  for (const q of ls) { const b = q.y; for (const d of [0, -met.x * t, -met.H * t, -met.asc * t, met.desc * t]) Y.push(m[3] * (b + d) + m[5]); X.push(m[0] * q.x + m[4]); }
  return { X, Y };
}

/** Temas de cores a partir de uma cor: 5 cores por regra de harmonia (giros de matiz e degraus de luminosidade, em HSL). */
export const REGRAS_TEMA = { analoga: 'Análoga', monocromatica: 'Monocromática', triade: 'Tríade', complementar: 'Complementar', composta: 'Composta', sombras: 'Sombras' };
export function temaCor(hex, regra) {
  const [h, s, l] = rgb2hsl(...hex2rgb(hex)), c = (dh, ds = 0, dl = 0) => rgb2hex(...hsl2rgb((h + dh + 360) % 360, Math.max(0, Math.min(100, s + ds)), Math.max(0, Math.min(100, l + dl))));
  switch (regra) {
    case 'analoga': return [c(-30), c(-15), c(0), c(15), c(30)];
    case 'monocromatica': return [c(0, 0, -30), c(0, -20, -15), c(0), c(0, -20, 15), c(0, 0, 30)];
    case 'triade': return [c(0), c(120), c(240), c(120, -20, 15), c(240, -20, -15)];
    case 'complementar': return [c(0, 0, -15), c(0), c(180), c(180, 0, -15), c(180, -30, 20)];
    case 'composta': return [c(0), c(30), c(150), c(180), c(210)];
    default: return [c(0, 0, -40), c(0, 0, -20), c(0), c(0, 0, 20), c(0, 0, 40)];
  }
}

/** Interatividade SVG: atributos de evento do objeto para o .svg (só os eventos conhecidos; o texto é escapado). */
export const EVENTOS_SVG = ['onclick', 'onmouseover', 'onmouseout', 'onmousedown', 'onmouseup', 'onmousemove', 'onfocusin', 'onfocusout', 'onload'];
export const atributosEventos = (ev) => Object.entries(ev || {}).filter(([k, v]) => EVENTOS_SVG.includes(k) && typeof v === 'string' && v.trim()).map(([k, v]) => ` ${k}="${v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}"`).join('');

/** Variáveis: valores atuais dos objetos ligados (texto ou visibilidade), para guardar num conjunto de dados. */
export function capturarVariaveis(vars, achar) { const v = {}; for (const x of vars || []) { const o = achar(x.obj); if (o) v[x.id] = x.tipo === 'texto' ? o.t : !!o.vis; } return v; }
/** Aplica um conjunto de dados aos objetos ligados; devolve quantos mudaram. */
export function aplicarVariaveis(vars, val, achar) { let n = 0; for (const x of vars || []) { const o = achar(x.obj); if (!o || !(x.id in (val || {}))) continue; if (x.tipo === 'texto' && typeof val[x.id] === 'string' && o.t !== val[x.id]) { o.t = val[x.id]; n++; } else if (x.tipo === 'vis' && o.vis !== !!val[x.id]) { o.vis = !!val[x.id]; n++; } } return n; }
