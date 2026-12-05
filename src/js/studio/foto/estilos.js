// Estilos de camada (sombra, brilho, traçado, chanfro…): calculados do alfa da camada e guardados em cache.
// Cada efeito vira um buffer RGBA com modo e opacidade próprios. `sob` = atrás da camada; `sobre` = por cima.
import { hex2rgb, rampa } from '../cor.js';
import { gauss1 } from './filtros.js';
const op = (p) => ({ k: 'op', tipo: 'faixa', rotulo: 'Opacidade', min: 0, max: 100, padrao: p, sufixo: '%' });
const F = (k, rotulo, min, max, padrao, sufixo = 'px') => ({ k, tipo: 'faixa', rotulo, min, max, padrao, sufixo });
const modo = (p) => ({ k: 'modo', tipo: 'modo', rotulo: 'Modo', padrao: p });
const cor = (p) => ({ k: 'cor', tipo: 'cor', rotulo: 'Cor', padrao: p });
const ang = { k: 'ang', tipo: 'faixa', rotulo: 'Ângulo', min: -180, max: 180, padrao: 90, sufixo: '°' };
export const EFEITOS = {
  bevelEmboss: { nome: 'Chanfro e entalhe', campos: [{ k: 'est', tipo: 'lista', rotulo: 'Estilo', opcoes: [['i', 'Chanfro interno'], ['e', 'Chanfro externo'], ['n', 'Entalhe']], padrao: 'i' }, { k: 'dir', tipo: 'lista', rotulo: 'Direção', opcoes: [[1, 'Para cima'], [-1, 'Para baixo']], padrao: 1 }, F('prof', 'Profundidade', 1, 1000, 100, '%'), F('tam', 'Tamanho', 0, 250, 7), F('sua', 'Suavizar', 0, 16, 0), ang, F('alt', 'Altitude', 0, 90, 30, '°'), { ...cor('#ffffff'), k: 'corR', rotulo: 'Realce' }, { ...op(50), k: 'opR', rotulo: 'Opacidade do realce' }, { ...cor('#000000'), k: 'corS', rotulo: 'Sombra' }, { ...op(50), k: 'opS', rotulo: 'Opacidade da sombra' }] },
  stroke: { nome: 'Traçado', campos: [F('tam', 'Tamanho', 1, 250, 3), { k: 'pos', tipo: 'lista', rotulo: 'Posição', opcoes: [['e', 'Externa'], ['i', 'Interna'], ['c', 'Centro']], padrao: 'e' }, modo('normal'), op(100), cor('#000000')] },
  innerShadow: { nome: 'Sombra interna', campos: [modo('multiplicacao'), cor('#000000'), op(35), ang, F('dist', 'Distância', 0, 500, 3), F('esp', 'Retração', 0, 100, 0, '%'), F('tam', 'Tamanho', 0, 250, 7)] },
  innerGlow: { nome: 'Brilho interno', campos: [modo('divisao'), op(35), cor('#ffffbe'), { k: 'orig', tipo: 'lista', rotulo: 'Origem', opcoes: [['b', 'Borda'], ['c', 'Centro']], padrao: 'b' }, F('esp', 'Retração', 0, 100, 0, '%'), F('tam', 'Tamanho', 0, 250, 7)] },
  satin: { nome: 'Acetinado', campos: [modo('multiplicacao'), cor('#000000'), op(50), { ...ang, padrao: 19 }, F('dist', 'Distância', 1, 250, 11), F('tam', 'Tamanho', 0, 250, 14), { k: 'inv', tipo: 'caixa', rotulo: 'Inverter', padrao: true }] },
  colorOverlay: { nome: 'Sobreposição de cor', campos: [modo('normal'), cor('#808080'), op(100)] },
  gradientOverlay: { nome: 'Sobreposição de degradê', campos: [modo('normal'), op(100), { k: 'g', tipo: 'degrade', rotulo: 'Degradê', padrao: [{ p: 0, c: '#000000' }, { p: 1, c: '#ffffff' }] }, { k: 'tipo', tipo: 'lista', rotulo: 'Estilo', opcoes: [['linear', 'Linear'], ['radial', 'Radial'], ['angulo', 'Ângulo'], ['refletido', 'Refletido'], ['diamante', 'Diamante']], padrao: 'linear' }, ang, F('esc', 'Escala', 10, 150, 100, '%'), { k: 'inv', tipo: 'caixa', rotulo: 'Inverter' }] },
  patternOverlay: { nome: 'Sobreposição de padrão', campos: [modo('normal'), op(100), { k: 'pad', tipo: 'padrao', rotulo: 'Padrão' }, F('esc', 'Escala', 10, 1000, 100, '%')] },
  outerGlow: { nome: 'Brilho externo', campos: [modo('divisao'), op(35), cor('#ffffbe'), F('esp', 'Expansão', 0, 100, 0, '%'), F('tam', 'Tamanho', 0, 250, 7)] },
  dropShadow: { nome: 'Sombra projetada', campos: [modo('multiplicacao'), cor('#000000'), op(35), ang, F('dist', 'Distância', 0, 500, 3), F('esp', 'Expansão', 0, 100, 0, '%'), F('tam', 'Tamanho', 0, 250, 7), { k: 'vaza', tipo: 'caixa', rotulo: 'A camada encobre a sombra', padrao: true }] },
};
export const padraoEfeito = (id) => Object.fromEntries(EFEITOS[id].campos.map((c) => [c.k, c.padrao]));
export const temEstilo = (c) => c.est && c.estVis !== false && Object.values(c.est).some((e) => e?.on);

/** Distância euclidiana ao quadrado até o pixel mais próximo com `dentro(i)` (Felzenszwalb, exata). */
export function distancia(w, h, dentro) {
  const INF = 1e12, f = new Float64Array(w * h), n = Math.max(w, h), v = new Int32Array(n), z = new Float64Array(n + 1), q = new Float64Array(n);
  for (let i = 0; i < f.length; i++) f[i] = dentro(i) ? 0 : INF;
  const passo = (o, st, m) => { for (let i = 0; i < m; i++) q[i] = f[o + i * st]; let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF; for (let i = 1; i < m; i++) { let s; do { const r = v[k]; s = (q[i] + i * i - q[r] - r * r) / (2 * i - 2 * r); } while (s <= z[k] && --k > -1); k++; v[k] = i; z[k] = s; z[k + 1] = INF; } k = 0; for (let i = 0; i < m; i++) { while (z[k + 1] < i) k++; f[o + i * st] = (i - v[k]) ** 2 + q[v[k]]; } };
  for (let x = 0; x < w; x++) passo(x, w, h); for (let y = 0; y < h; y++) passo(y * w, 1, w);
  return f;
}
/** Cor do degradê por pixel dentro de um retângulo. */
export function pintarDegrade(w, h, v, fora) {
  const t = rampa(v.g), o = new Uint8ClampedArray(w * h * 4), a = ((v.ang ?? 90) * Math.PI) / 180, c = Math.cos(a), s = -Math.sin(a), k = (Math.abs(w * c) + Math.abs(h * s)) * ((v.esc || 100) / 100) || 1, R = (Math.max(w, h) / 2) * ((v.esc || 100) / 100);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const dx = x + 0.5 - w / 2, dy = y + 0.5 - h / 2; let p;
    if (v.tipo === 'radial') p = Math.hypot(dx, dy) / R; else if (v.tipo === 'angulo') p = ((Math.atan2(-dy, dx) - a) / (2 * Math.PI) + 2) % 1; else if (v.tipo === 'refletido') p = Math.abs((dx * c + dy * s) / k) * 2; else if (v.tipo === 'diamante') p = (Math.abs(dx * c + dy * s) + Math.abs(dy * c - dx * s)) / R; else p = (dx * c + dy * s) / k + 0.5;
    if (v.inv) p = 1 - p; const q = (Math.min(255, Math.max(0, p * 255)) | 0) * 4; o[i] = t[q]; o[i + 1] = t[q + 1]; o[i + 2] = t[q + 2]; o[i + 3] = t[q + 3];
  }
  return o;
}

/**
 * A: alfa (1 canal) de w×h já com margem. Devolve { sob:[{d,modo,op}], sobre:[…] }.
 * `padroes(id)` → { w, h, d } RGBA.
 */
export function calcular(A, w, h, est, lim, padroes) {
  const sob = [], sobre = [], N = A.length, E = (k) => { ult = k; return est[k]?.on ? { ...padraoEfeito(k), ...est[k] } : null; }; let ult = '';
  const pinta = (hex, m) => { const c = hex2rgb(hex), o = new Uint8ClampedArray(N * 4); for (let i = 0, p = 0; p < N; i += 4, p++) { o[i] = c[0]; o[i + 1] = c[1]; o[i + 2] = c[2]; o[i + 3] = m[p]; } return o; };
  const desloca = (dx, dy, inv) => { const o = new Uint8ClampedArray(N); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = x - dx, Y = y - dy, a = X >= 0 && Y >= 0 && X < w && Y < h ? A[Y * w + X] : 0; o[y * w + x] = inv ? 255 - a : a; } return o; };
  const expande = (m, e) => { const g = new Uint8ClampedArray(N), k = 1 / Math.max(0.01, 1 - e / 100); for (let i = 0; i < N; i++) g[i] = m[i] * k; return g; };
  const des = (v) => { const a = (v.ang * Math.PI) / 180; return [Math.round(-Math.cos(a) * v.dist), Math.round(Math.sin(a) * v.dist)]; };
  let v;
  if ((v = E('dropShadow'))) { const m = expande(gauss1(desloca(...des(v)), w, h, v.tam / 2), v.esp); if (v.vaza) for (let i = 0; i < N; i++) m[i] = (m[i] * (255 - A[i])) / 255; sob.push({ n: ult, d: pinta(v.cor, m), modo: v.modo, op: v.op / 100 }); }
  if ((v = E('outerGlow'))) { const m = expande(gauss1(A, w, h, v.tam / 2), v.esp); for (let i = 0; i < N; i++) m[i] = (Math.min(255, m[i] * 1.6) * (255 - A[i])) / 255; sob.push({ n: ult, d: pinta(v.cor, m), modo: v.modo, op: v.op / 100 }); }
  const dentro = (m) => { for (let i = 0; i < N; i++) m[i] = (m[i] * A[i]) / 255; return m; };
  if ((v = E('patternOverlay')) && padroes) { const P = padroes(v.pad); if (P) { const o = new Uint8ClampedArray(N * 4), e = 100 / v.esc; for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { const q = ((((y * e) | 0) % P.h) * P.w + (((x * e) | 0) % P.w)) * 4; o[i] = P.d[q]; o[i + 1] = P.d[q + 1]; o[i + 2] = P.d[q + 2]; o[i + 3] = (P.d[q + 3] * A[i / 4]) / 255; } sobre.push({ n: ult, d: o, modo: v.modo, op: v.op / 100 }); } }
  if ((v = E('gradientOverlay'))) { const g = pintarDegrade(lim.w, lim.h, v), o = new Uint8ClampedArray(N * 4); for (let y = 0; y < lim.h; y++) for (let x = 0; x < lim.w; x++) { const i = ((y + lim.y) * w + x + lim.x) * 4, q = (y * lim.w + x) * 4; o[i] = g[q]; o[i + 1] = g[q + 1]; o[i + 2] = g[q + 2]; o[i + 3] = (g[q + 3] * A[i / 4]) / 255; } sobre.push({ n: ult, d: o, modo: v.modo, op: v.op / 100 }); }
  if ((v = E('colorOverlay'))) sobre.push({ n: ult, d: pinta(v.cor, A), modo: v.modo, op: v.op / 100 });
  if ((v = E('satin'))) { const [dx, dy] = des(v), a = gauss1(desloca(dx, dy), w, h, v.tam / 2), b = gauss1(desloca(-dx, -dy), w, h, v.tam / 2), m = new Uint8ClampedArray(N); for (let i = 0; i < N; i++) { const t = Math.abs(a[i] - b[i]); m[i] = v.inv ? 255 - t : t; } sobre.push({ n: ult, d: pinta(v.cor, dentro(m)), modo: v.modo, op: v.op / 100 }); }
  if ((v = E('innerGlow'))) { const m = gauss1(v.orig === 'b' ? desloca(0, 0, true) : A, w, h, v.tam / 2); sobre.push({ n: ult, d: pinta(v.cor, dentro(expande(m, v.esp))), modo: v.modo, op: v.op / 100 }); }
  if ((v = E('innerShadow'))) sobre.push({ n: ult, d: pinta(v.cor, dentro(expande(gauss1(desloca(...des(v), true), w, h, v.tam / 2), v.esp))), modo: v.modo, op: v.op / 100 });
  if ((v = E('bevelEmboss'))) {
    const T = Math.max(1, v.tam), di = distancia(w, h, (i) => A[i] < 128), de = v.est === 'i' ? null : distancia(w, h, (i) => A[i] >= 128), H = new Float32Array(N);
    for (let i = 0; i < N; i++) { const a = Math.sqrt(di[i]), b = de ? Math.sqrt(de[i]) : 0; H[i] = v.est === 'i' ? Math.min(a, T) : v.est === 'e' ? T - Math.min(b, T) : Math.min(T, Math.max(0, T / 2 + (a || -b))); }
    let S = H; if (v.sua) { const q = new Uint8ClampedArray(N), k = 255 / T; for (let i = 0; i < N; i++) q[i] = H[i] * k; const g = gauss1(q, w, h, v.sua / 2); S = Float32Array.from(g, (x) => x / k); }
    const a = (v.ang * Math.PI) / 180, e = (v.alt * Math.PI) / 180, lx = Math.cos(a) * Math.cos(e), ly = -Math.sin(a) * Math.cos(e), lz = Math.sin(e), k = (v.prof / 100) * v.dir, R = new Uint8ClampedArray(N), Z = new Uint8ClampedArray(N);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, dx = ((S[i + 1] - S[i - 1]) / 2) * k, dy = ((S[i + w] - S[i - w]) / 2) * k; if (!dx && !dy) continue; const s = (-dx * lx - dy * ly + lz) / Math.sqrt(dx * dx + dy * dy + 1) - lz, f = v.est === 'i' ? A[i] / 255 : v.est === 'e' ? 1 - A[i] / 255 : 1; if (s > 0) R[i] = (s / (1 - lz || 1)) * 255 * f; else Z[i] = (-s / (lz + 0.5)) * 255 * f; }
    (v.est === 'e' ? sob : sobre).push({ d: pinta(v.corR, R), modo: 'divisao', op: v.opR / 100 }, { d: pinta(v.corS, Z), modo: 'multiplicacao', op: v.opS / 100 });
  }
  if ((v = E('stroke'))) {
    const m = new Uint8ClampedArray(N), T = v.pos === 'c' ? v.tam / 2 : v.tam;
    if (v.pos !== 'i') { const d = distancia(w, h, (i) => A[i] >= 128); for (let i = 0; i < N; i++) if (A[i] < 255) m[i] = Math.max(0, Math.min(1, T + 1 - Math.sqrt(d[i]))) * 255; }
    if (v.pos !== 'e') { const d = distancia(w, h, (i) => A[i] < 128); for (let i = 0; i < N; i++) if (A[i] >= 128) m[i] = Math.max(m[i], Math.max(0, Math.min(1, T + 1 - Math.sqrt(d[i]))) * A[i]); }
    sobre.push({ n: ult, d: pinta(v.cor, m), modo: v.modo, op: v.op / 100 });
  }
  return { sob, sobre };
}
export const margem = (est) => { let m = 0; for (const [k, e] of Object.entries(est)) if (e?.on) { const v = { ...padraoEfeito(k), ...e }; m = Math.max(m, (v.dist || 0) + (v.tam || 0) * 1.6 + 3); } return Math.ceil(m); };
