// Grade de perspectiva do Vetor (decisão #175). Puro, sem DOM: testado em tests/js/estudio-vetor-perspectiva.test.mjs.
// Grade G = { tipo: 1 | 2, hz (y do horizonte), vl, vr (x dos pontos de fuga, 2P), vc (x do ponto de fuga, 1P),
//   o: { x, y } (2P: canto onde os planos se encontram no chão; 1P: canto esquerdo da frente), k (pt por célula na
//   frente), n (células), dl, dr (profundidade em células até a metade do caminho ao ponto de fuga), ativo, trava, enc }.
// Cada plano (esq, dir, chao) é uma homografia das coordenadas planas (pt, origem no canto, y negativo para cima ou para
// o fundo) para o documento: retas continuam retas e as paralelas do plano fogem para o ponto de fuga certo.

const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
/** Homografia 3×3 (lista de 9) que leva os quatro pontos `de` nos quatro pontos `para` ([[x, y]…]). */
export function homografia(de, para) {
  const M = [], v = [];
  for (let i = 0; i < 4; i++) { const [x, y] = de[i], [u, w] = para[i]; M.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); v.push(u); M.push([0, 0, 0, x, y, 1, -w * x, -w * y]); v.push(w); }
  for (let c = 0; c < 8; c++) { // Gauss com pivô parcial
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null; [M[c], M[p]] = [M[p], M[c]]; [v[c], v[p]] = [v[p], v[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 8; k++) M[r][k] -= f * M[c][k]; v[r] -= f * v[c]; }
  }
  return [...v.map((x, i) => x / M[i][i]), 1];
}
export const aplicar = (H, x, y) => { const w = H[6] * x + H[7] * y + H[8]; return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]; };
export function inversa(H) {
  const [a, b, c, d, e, f, g, h, i] = H, A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-15) return null;
  return [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map((x) => x / det);
}
const cruza = (p1, p2, p3, p4) => { const d = (p1.x - p2.x) * (p3.y - p4.y) - (p1.y - p2.y) * (p3.x - p4.x); if (Math.abs(d) < 1e-9) return lerp(p2, p4, 0.5); const t = ((p1.x - p3.x) * (p3.y - p4.y) - (p1.y - p3.y) * (p3.x - p4.x)) / d; return lerp(p1, p2, t); };

/** Grade padrão na prancheta a: tipo 1 ou 2; vista 'normal' | 'baixa' | 'alta' (altura do horizonte). */
export function padrao(a, tipo = 2, vista = 'normal') {
  const k = Math.max(4, a.w / 24), n = 10, o = tipo === 1 ? { x: a.x + a.w / 2 - (k * n) / 2, y: a.y + a.h * 0.8 } : { x: a.x + a.w / 2, y: a.y + a.h * 0.72 };
  const hz = o.y - k * ({ baixa: 1.2, alta: 14 }[vista] ?? 5);
  return { tipo, hz, vl: a.x + a.w / 2 - a.w * 0.85, vr: a.x + a.w / 2 + a.w * 0.85, vc: a.x + a.w / 2, o, k, n, dl: n, dr: n, ativo: 'esq', trava: false, enc: true };
}
/** Os quatro cantos (planos e no documento) de cada plano, na ordem (0,0), (±K,0), (0,−K), (±K,−K). */
export function cantos(G) {
  const K = G.k * G.n, O = G.o, U = { x: O.x, y: O.y - K }, t = (d) => G.n / (G.n + Math.max(0.05, d)), P = (q) => [q.x, q.y];
  if (G.tipo === 1) {
    const C = { x: G.vc, y: G.hz }, B = { x: O.x + K, y: O.y }, UB = { x: B.x, y: U.y }, tl = t(G.dl);
    return {
      chao: { de: [[0, 0], [K, 0], [0, -K], [K, -K]], para: [O, B, lerp(O, C, tl), lerp(B, C, tl)].map(P) },
      esq: { de: [[0, 0], [-K, 0], [0, -K], [-K, -K]], para: [O, lerp(O, C, tl), U, lerp(U, C, tl)].map(P) },
      dir: { de: [[0, 0], [K, 0], [0, -K], [K, -K]], para: [B, lerp(B, C, tl), UB, lerp(UB, C, tl)].map(P) },
    };
  }
  const L = { x: G.vl, y: G.hz }, R = { x: G.vr, y: G.hz }, gl = lerp(O, L, t(G.dl)), gr = lerp(O, R, t(G.dr));
  return {
    esq: { de: [[0, 0], [-K, 0], [0, -K], [-K, -K]], para: [O, gl, U, lerp(U, L, t(G.dl))].map(P) },
    dir: { de: [[0, 0], [K, 0], [0, -K], [K, -K]], para: [O, gr, U, lerp(U, R, t(G.dr))].map(P) },
    chao: { de: [[0, 0], [K, 0], [0, -K], [K, -K]], para: [O, gr, gl, cruza(L, gr, R, gl)].map(P) },
  };
}
export const PLANOS = ['esq', 'chao', 'dir'];
/** Homografia plano → documento. */
export const plano = (G, nome) => { const c = cantos(G)[nome]; return c && homografia(c.de, c.para); };
/** Linhas da grade de um plano, já no documento: [[x1, y1, x2, y2]…]. */
export function linhas(G, nome) {
  const H = plano(G, nome); if (!H) return []; const c = cantos(G)[nome].de, sx = Math.sign(c[1][0]), K = G.k * G.n, o = [];
  for (let i = 0; i <= G.n; i++) { const a = sx * i * G.k, b = -i * G.k; o.push([...aplicar(H, a, 0), ...aplicar(H, a, -K)], [...aplicar(H, 0, b), ...aplicar(H, sx * K, b)]); }
  return o;
}
/** Ponto do documento → coordenadas planas, ou null se cair além do horizonte do plano. */
export const noPlano = (G, nome, x, y) => { const H = plano(G, nome), I = H && inversa(H); if (!I) return null; const q = aplicar(I, x, y); return H[6] * q[0] + H[7] * q[1] + H[8] > 1e-9 && q.every(Number.isFinite) ? q : null; };
/** Projeta caminhos planos (pontos, alças) com a homografia. */
export const projetar = (H, subs) => subs.map((s) => ({ ...s, p: s.p.map((q) => { const [x, y] = aplicar(H, q.x, q.y), [ix, iy] = aplicar(H, q.ix ?? q.x, q.iy ?? q.y), [ox, oy] = aplicar(H, q.ox ?? q.x, q.oy ?? q.y); return { ...q, x, y, ix, iy, ox, oy }; }) }));
export const mover = (subs, dx, dy) => subs.map((s) => ({ ...s, p: s.p.map((q) => ({ ...q, x: q.x + dx, y: q.y + dy, ix: (q.ix ?? q.x) + dx, iy: (q.iy ?? q.y) + dy, ox: (q.ox ?? q.x) + dx, oy: (q.oy ?? q.y) + dy })) }));
/** Põe os caminhos `subs` (desenhados na caixa b do documento) no retângulo plano [a, c]. */
export function encaixar(subs, b, a, c) {
  const x0 = Math.min(a[0], c[0]), y0 = Math.min(a[1], c[1]), sx = Math.abs(c[0] - a[0]) / (b.w || 1), sy = Math.abs(c[1] - a[1]) / (b.h || 1), f = (x, y) => [x0 + (x - b.x) * sx, y0 + (y - b.y) * sy];
  return subs.map((s) => ({ ...s, p: s.p.map((q) => { const [x, y] = f(q.x, q.y), [ix, iy] = f(q.ix ?? q.x, q.iy ?? q.y), [ox, oy] = f(q.ox ?? q.x, q.oy ?? q.y); return { ...q, x, y, ix, iy, ox, oy }; }) }));
}
/** Assinatura dos caminhos: se mudou, o objeto foi editado por fora e deixa de seguir a grade. */
export const assinatura = (subs) => subs.map((s) => s.p.map((q) => `${q.x.toFixed(2)},${q.y.toFixed(2)}`).join(' ')).join('|');
/** Objeto em perspectiva: o.pp = { pl, f (caminhos planos), dx, dy, u (assinatura) }. Devolve os caminhos no documento. */
export function colocar(G, pp) { const H = plano(G, pp.pl); return H ? projetar(H, mover(pp.f, pp.dx, pp.dy)) : null; }
/** Alças da grade no documento: [{ id, x, y }]. */
export function alcas(G) {
  const c = cantos(G), K = G.k * G.n, l = [{ id: 'o', x: G.o.x, y: G.o.y }, { id: 'k', x: G.o.x, y: G.o.y - K }];
  if (G.tipo === 1) l.push({ id: 'vc', x: G.vc, y: G.hz }, { id: 'dl', x: c.chao.para[2][0], y: c.chao.para[2][1] });
  else l.push({ id: 'vl', x: G.vl, y: G.hz }, { id: 'vr', x: G.vr, y: G.hz }, { id: 'dl', x: c.esq.para[1][0], y: c.esq.para[1][1] }, { id: 'dr', x: c.dir.para[1][0], y: c.dir.para[1][1] });
  return l;
}
/** Arrasta a alça `id` para (x, y); devolve a grade nova. */
export function arrastar(G, id, x, y) {
  const N = { ...G, o: { ...G.o } };
  if (id === 'o') N.o = { x, y }; else if (id === 'k') N.k = Math.max(1, (G.o.y - y) / G.n);
  else if (id === 'vl' || id === 'vr' || id === 'vc') { N[id] = x; N.hz = Math.min(y, G.o.y - 1); if (G.est && id !== 'vc') { const o = id === 'vl' ? 'vr' : 'vl'; N[o] = G[o] + (x - G[id]); } } // ponto de estação bloqueado: os dois pontos de fuga andam juntos
  else if (id === 'dl' || id === 'dr') { // profundidade: posição t ao longo do caminho até o ponto de fuga
    const V = { x: id === 'dl' ? (G.tipo === 1 ? G.vc : G.vl) : G.vr, y: G.hz }, A = G.o, dx = V.x - A.x, dy = V.y - A.y, t = Math.min(0.97, Math.max(0.03, ((x - A.x) * dx + (y - A.y) * dy) / (dx * dx + dy * dy || 1)));
    N[id] = (G.n * (1 - t)) / t;
  }
  return N;
}

/** Réguas da grade: marcas a cada célula na vertical do ponto de origem e na base dos planos esquerdo e direito; [x1, y1, x2, y2, rótulo]. */
export function reguas(G) {
  const o = [], t = G.k * 0.25;
  for (const nome of ['esq', 'dir']) { const H = plano(G, nome); if (!H) continue; const sx = Math.sign(cantos(G)[nome].de[1][0]); for (let i = 0; i <= G.n; i++) { const a = sx * i * G.k; o.push([...aplicar(H, a, 0), ...aplicar(H, a, t * (i % 5 ? 1 : 2)), i % 5 ? '' : String(Math.round(i * G.k))]); if (nome === 'esq') o.push([...aplicar(H, 0, -i * G.k), ...aplicar(H, -t * (i % 5 ? 1 : 2), -i * G.k), i % 5 ? '' : String(Math.round(i * G.k))]); } }
  return o;
}
