// Vetor › Distorção de envelope › Criar com malha (decisão #211): o efeito `envM` guarda uma grade de (nx+1)×(ny+1) pontos em
// coordenadas da caixa do caminho (0–1); cada ponto do caminho vai para a superfície que passa por esses pontos (Catmull-Rom nas
// duas direções). Os pontos da malha se arrastam com a Seleção direta. Puro, menos `instalarMalhaEnv`.
import * as C from '../caminho.js';

/** Grade regular nx×ny células (pontos em u,v de 0 a 1, linha por linha). */
export const gradeRegular = (nx, ny) => { const p = []; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) p.push([i / nx, j / ny]); return p; };
const cr = (a, b, c, d, t) => { const t2 = t * t, t3 = t2 * t; return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3); };
/** Ponto da superfície em (u, v) de 0 a 1: passa exatamente pelos pontos da grade. */
export function avaliar(P, nx, ny, u, v) {
  const fu = Math.min(nx - 1e-9, Math.max(0, u * nx)), fv = Math.min(ny - 1e-9, Math.max(0, v * ny)), i = Math.floor(fu), j = Math.floor(fv), tu = fu - i, tv = fv - j;
  // fora da grade, pontos fantasmas por extrapolação (2·ponta − vizinho): a grade regular continua sendo a identidade
  const g0 = (a, b) => P[b * (nx + 1) + a], gx = (a, b) => (a < 0 ? g0(0, b).map((q, k) => 2 * q - g0(1, b)[k]) : a > nx ? g0(nx, b).map((q, k) => 2 * q - g0(nx - 1, b)[k]) : g0(a, b));
  const g = (a, b) => (b < 0 ? gx(a, 0).map((q, k) => 2 * q - gx(a, 1)[k]) : b > ny ? gx(a, ny).map((q, k) => 2 * q - gx(a, ny - 1)[k]) : gx(a, b)), linha = (b, k) => cr(g(i - 1, b)[k], g(i, b)[k], g(i + 1, b)[k], g(i + 2, b)[k], tu);
  return [0, 1].map((k) => cr(linha(j - 1, k), linha(j, k), linha(j + 1, k), linha(j + 2, k), tv));
}
const malhaOk = (v) => { const nx = Math.max(1, Math.min(20, v?.nx | 0 || 4)), ny = Math.max(1, Math.min(20, v?.ny | 0 || 4)); return { nx, ny, p: Array.isArray(v?.p) && v.p.length === (nx + 1) * (ny + 1) ? v.p : gradeRegular(nx, ny) }; };
/** Leva o caminho (dividido para seguir a curva) para dentro da malha, na caixa b. */
export function aplicarMalha(s, v, b, divide) {
  const { nx, ny, p } = malhaOk(v), W = b.w || 1, H = b.h || 1, f = (x, y) => { const [u, w] = avaliar(p, nx, ny, (x - b.x) / W, (y - b.y) / H); return [b.x + u * W, b.y + w * H]; };
  return divide(s, Math.max(1, Math.min(8, v?.fid ?? 3))).map((q) => ({ ...q, p: q.p.map((pt) => { const [x, y] = f(pt.x, pt.y), [ix, iy] = f(pt.ix, pt.iy), [ox, oy] = f(pt.ox, pt.oy); return { x, y, ix, iy, ox, oy }; }) }));
}
export { malhaOk };

/** Seleção direta: com um caminho de envelope com malha selecionado, mostra a malha e arrasta os pontos dela. */
export function instalarMalhaEnv(A, T, { camSel }) {
  const ds = T.directSelection; if (!ds) return; let arr = null;
  const alvo = () => { const l = camSel(); if (l.length !== 1 || l[0].trava) return null; const o = l[0], e = o.ef?.find((x) => x.id === 'envM' && x.on !== false); return e ? { o, e, b: C.limites(o.subs) } : null; };
  const pts = (z) => { const { nx, ny, p } = malhaOk(z.e.v); return { nx, ny, p, doc: p.map(([u, v]) => [z.b.x + u * z.b.w, z.b.y + v * z.b.h]) }; };
  T.directSelection = {
    ...ds,
    down(p) { const z = alvo(); if (z) { const t = 6 / A.v.z, m = pts(z), k = m.doc.findIndex((q) => Math.hypot(q[0] - p.x, q[1] - p.y) < t); if (k >= 0) { arr = { z, k, m }; return; } } arr = null; ds.down(p); },
    move(p) { if (!arr) return ds.move(p); const { z, k, m } = arr, nv = m.p.map((q, i) => (i === k ? [(p.x - z.b.x) / (z.b.w || 1), (p.y - z.b.y) / (z.b.h || 1)] : q)); arr.mudou = true; z.o.ef = z.o.ef.map((e) => (e === z.e ? (z.e = { ...e, v: { ...e.v, nx: m.nx, ny: m.ny, p: nv } }) : e)); arr.m = { ...m, p: nv }; A.mudou(); },
    up(p) { if (!arr) return ds.up(p); const f = arr.mudou; arr = null; if (f) A.registrar('Mover ponto da malha'); A.palco.sobrepor(); },
    sobre(c, p, m) {
      ds.sobre?.(c, p, m); const z = alvo(); if (!z) return; const { nx, ny, doc } = pts(z), T2 = (q) => p.paraTela(q[0], q[1], m);
      const P = pts(z).p, sup = (u, v) => { const [x, y] = avaliar(P, nx, ny, u, v); return T2([z.b.x + x * z.b.w, z.b.y + y * z.b.h]); };
      c.save(); c.strokeStyle = '#4f80ff'; c.lineWidth = 1; c.beginPath();
      for (let j = 0; j <= ny; j++) for (let k = 0; k <= nx * 8; k++) c[k ? 'lineTo' : 'moveTo'](...sup(k / (nx * 8), j / ny));
      for (let i = 0; i <= nx; i++) for (let k = 0; k <= ny * 8; k++) c[k ? 'lineTo' : 'moveTo'](...sup(i / nx, k / (ny * 8)));
      c.stroke(); c.fillStyle = '#fff'; for (const q of doc) { const [x, y] = T2(q); c.fillRect(x - 3, y - 3, 6, 6); c.strokeRect(x - 3, y - 3, 6, 6); } c.restore();
    },
  };
}
