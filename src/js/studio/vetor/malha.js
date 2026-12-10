// Malha de gradiente do Vetor (decisão #174). Puro, sem DOM: testado em tests/js/estudio-vetor-malha.test.mjs.
// Malha = { p: [[{ x, y, c: '#rrggbb' }…]…] } — p[j][i], j = linha (de cima para baixo), i = coluna. Cada célula é um
// retalho bilinear: posição e cor interpoladas entre os quatro cantos (o Illustrator usa retalhos de Bézier; aqui as
// bordas internas são retas e a cor é suave dentro de cada retalho).

const hex = (c) => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); const n = m ? parseInt(m[1], 16) : 0xffffff; return [n >> 16, (n >> 8) & 255, n & 255]; };
const paraHex = (r) => '#' + r.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => a + (b - a) * t;

/** Malha nova cobrindo a caixa b com `linhas` × `colunas` retalhos, toda na cor `cor`. */
export function criar(b, linhas = 4, colunas = 4, cor = '#ffffff') {
  const L = Math.max(1, Math.round(linhas)), K = Math.max(1, Math.round(colunas)), c = /^#[0-9a-f]{6}$/i.test(cor || '') ? cor.toLowerCase() : '#ffffff';
  return { p: Array.from({ length: L + 1 }, (_, j) => Array.from({ length: K + 1 }, (_, i) => ({ x: b.x + (b.w * i) / K, y: b.y + (b.h * j) / L, c }))) };
}
export const linhas = (M) => M.p.length - 1;
export const colunas = (M) => M.p[0].length - 1;
const celula = (M, u, v) => { const i = Math.min(colunas(M) - 1, Math.max(0, Math.floor(u))), j = Math.min(linhas(M) - 1, Math.max(0, Math.floor(v))); return [i, j, u - i, v - j]; };
/** Ponto e cor em (u, v), u ∈ [0, colunas], v ∈ [0, linhas]. */
export function em(M, u, v) {
  const [i, j, s, t] = celula(M, u, v), a = M.p[j][i], b = M.p[j][i + 1], c = M.p[j + 1][i + 1], d = M.p[j + 1][i], A = hex(a.c), B = hex(b.c), Cc = hex(c.c), Dd = hex(d.c);
  const bl = (p, q, r, w) => mix(mix(p, q, s), mix(w, r, s), t);
  return { x: bl(a.x, b.x, c.x, d.x), y: bl(a.y, b.y, c.y, d.y), rgb: [0, 1, 2].map((k) => bl(A[k], B[k], Cc[k], Dd[k])) };
}
/** (u, v) do ponto (x, y), ou null se cair fora da malha. Newton dentro de cada retalho. */
export function onde(M, x, y) {
  for (let j = 0; j < linhas(M); j++) for (let i = 0; i < colunas(M); i++) {
    let s = 0.5, t = 0.5; const a = M.p[j][i], b = M.p[j][i + 1], c = M.p[j + 1][i + 1], d = M.p[j + 1][i];
    for (let k = 0; k < 20; k++) {
      const px = mix(mix(a.x, b.x, s), mix(d.x, c.x, s), t), py = mix(mix(a.y, b.y, s), mix(d.y, c.y, s), t), ex = px - x, ey = py - y;
      const xs = (b.x - a.x) * (1 - t) + (c.x - d.x) * t, ys = (b.y - a.y) * (1 - t) + (c.y - d.y) * t, xt = mix(d.x, c.x, s) - mix(a.x, b.x, s), yt = mix(d.y, c.y, s) - mix(a.y, b.y, s), det = xs * yt - xt * ys;
      if (Math.abs(det) < 1e-12) break; s -= (ex * yt - xt * ey) / det; t -= (xs * ey - ex * ys) / det;
    }
    if (s >= -1e-6 && s <= 1 + 1e-6 && t >= -1e-6 && t <= 1 + 1e-6) return { u: i + Math.min(1, Math.max(0, s)), v: j + Math.min(1, Math.max(0, t)) };
  }
  return null;
}
const copia = (M) => ({ p: M.p.map((l) => l.map((q) => ({ ...q }))) });
/** Põe uma coluna em u e uma linha em v (o que ainda não existir); o ponto do cruzamento recebe `cor`. Devolve { M, i, j }. */
export function inserir(M, u, v, cor) {
  let N = copia(M), i = Math.round(u), j = Math.round(v);
  if (Math.abs(u - Math.round(u)) > 0.02) { const col = N.p.map((_, jj) => { const q = em(M, u, jj); return { x: q.x, y: q.y, c: paraHex(q.rgb) }; }); i = Math.floor(u) + 1; N.p.forEach((l, jj) => l.splice(i, 0, col[jj])); }
  if (Math.abs(v - Math.round(v)) > 0.02) { const B = copia(N), lin = N.p[0].map((_, ii) => { const q = em(B, ii, v); return { x: q.x, y: q.y, c: paraHex(q.rgb) }; }); j = Math.floor(v) + 1; N.p.splice(j, 0, lin); }
  if (cor && /^#[0-9a-f]{6}$/i.test(cor)) N.p[j][i] = { ...N.p[j][i], c: cor.toLowerCase() };
  return { M: N, i, j };
}
/** Tira a linha j e a coluna i (as bordas ficam: a malha nunca perde o contorno). */
export function remover(M, i, j) {
  const N = copia(M);
  if (i > 0 && i < colunas(N)) N.p.forEach((l) => l.splice(i, 1));
  if (j > 0 && j < linhas(N)) N.p.splice(j, 1);
  return N;
}
/** Aparência do Criar malha: 'centro' clareia o meio, 'borda' clareia as bordas; k = realce de 0 a 1. */
export function realce(M, modo, k = 1) {
  const L = linhas(M), K = colunas(M);
  return { p: M.p.map((l, j) => l.map((q, i) => { const d = Math.min(1, Math.max(Math.abs(i / K - 0.5), Math.abs(j / L - 0.5)) * 2), w = (modo === 'centro' ? 1 - d : d) * k; return { ...q, c: paraHex(hex(q.c).map((v) => mix(v, 255, w))) }; })) };
}
export const pintar =(M, i, j, cor) => { const N = copia(M); N.p[j][i] = { ...N.p[j][i], c: cor.toLowerCase() }; return N; };
export const mover = (M, i, j, x, y) => { const N = copia(M); N.p[j][i] = { ...N.p[j][i], x, y }; return N; };
/** Aplica a matriz [a, b, c, d, e, f] a todos os pontos. */
export const transformar = (M, m) => ({ p: M.p.map((l) => l.map((q) => ({ ...q, x: m[0] * q.x + m[2] * q.y + m[4], y: m[1] * q.x + m[3] * q.y + m[5] }))) });
/**
 * Cor suave em (u, v): Catmull-Rom nas duas direções sobre as cores dos pontos. Passa pelas cores dos pontos como a
 * bilinear, mas sem o vinco nas bordas dos retalhos.
 */
export function corSuave(M, u, v, G = M.p.map((l) => l.map((q) => hex(q.c)))) {
  const L = linhas(M), K = colunas(M), i = Math.min(K - 1, Math.max(0, Math.floor(u))), j = Math.min(L - 1, Math.max(0, Math.floor(v))), s = u - i, t = v - j;
  const w = (x) => [(-x + 2 * x * x - x * x * x) / 2, (2 - 5 * x * x + 3 * x * x * x) / 2, (x + 4 * x * x - 3 * x * x * x) / 2, (-x * x + x * x * x) / 2], ws = w(s), wt = w(t), o = [0, 0, 0];
  for (let b = 0; b < 4; b++) { const jj = Math.min(L, Math.max(0, j + b - 1)); for (let a = 0; a < 4; a++) { const ii = Math.min(K, Math.max(0, i + a - 1)), k = ws[a] * wt[b], c = G[jj][ii]; o[0] += c[0] * k; o[1] += c[1] * k; o[2] += c[2] * k; } }
  return o;
}
/** Quadradinhos para desenhar: cada retalho em k × k pedaços de cor chapada (cor suave no centro de cada um). */
export function pedacos(M, k = 12) {
  const L = linhas(M), K = colunas(M); k = Math.max(1, Math.min(k, Math.floor(Math.sqrt(24000 / (L * K))))); // no máximo ~24 mil pedaços
  const G = M.p.map((l) => l.map((q) => hex(q.c))), W = K * k + 1, H = L * k + 1, X = new Float64Array(W * H), Y = new Float64Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { // posição bilinear em cada nó da grade fina
    const u = x / k, v = y / k, i = Math.min(K - 1, Math.floor(u)), j = Math.min(L - 1, Math.floor(v)), s = u - i, t = v - j, a = M.p[j][i], b = M.p[j][i + 1], c = M.p[j + 1][i + 1], d = M.p[j + 1][i];
    X[y * W + x] = mix(mix(a.x, b.x, s), mix(d.x, c.x, s), t); Y[y * W + x] = mix(mix(a.y, b.y, s), mix(d.y, c.y, s), t);
  }
  const o = []; for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) { const n = [y * W + x, y * W + x + 1, (y + 1) * W + x + 1, (y + 1) * W + x]; o.push({ q: n.map((z) => [X[z], Y[z]]), cor: paraHex(corSuave(M, (x + 0.5) / k, (y + 0.5) / k, G)) }); }
  return o;
}
