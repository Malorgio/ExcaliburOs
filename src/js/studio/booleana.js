// Operações booleanas e deslocamento de caminhos de Bézier. Cada curva é achatada guardando de onde veio (curva, t);
// os trechos que sobram voltam a ser subcurvas do original, então um círculo cortado continua feito de curvas.
import { achatar, segmentos, reto, pt, dividir, ponto, limites } from './caminho.js';

const Q = 1e4, arr = (v) => Math.round(v * Q) / Q;
/** Trecho [t0, t1] da curva a→b como quatro pontos. */
function trecho(a, b, t0, t1) {
  const inv = t0 > t1; if (inv) [t0, t1] = [t1, t0]; const s = { f: false, p: [{ ...a }, { ...b }] };
  if (t1 < 1) { dividir(s, 0, t1); s.p.length = 2; } if (t0 > 0) { dividir(s, 0, t0 / t1); s.p.shift(); }
  const [p, q] = s.p; return inv ? [[q.x, q.y], [q.ix, q.iy], [p.ox, p.oy], [p.x, p.y]] : [[p.x, p.y], [p.ox, p.oy], [q.ix, q.iy], [q.x, q.y]];
}
function voltas(px, py, E) { let w = 0; for (const e of E) if (e.ay <= py) { if (e.by > py && (e.bx - e.ax) * (py - e.ay) - (px - e.ax) * (e.by - e.ay) > 0) w++; } else if (e.by <= py && (e.bx - e.ax) * (py - e.ay) - (px - e.ax) * (e.by - e.ay) < 0) w--; return w; }

/**
 * Arranjo de várias formas. formas = [{ subs, regra: 'nonzero' | 'evenodd' }].
 * Devolve { extrair(f) }: f(dentro[]) diz se a região entra; dentro[i] = número de voltas (par/ímpar vira 0/1).
 */
export function arranjo(formas, tol = 0.02) {
  const curvas = [], E = []; let tam = 1;
  for (const f of formas) { const l = limites(f.subs); if (l) tam = Math.max(tam, l.w, l.h); } const T = Math.max(tol, tam / 4e4);
  formas.forEach((f, fi) => f.subs.forEach((s0) => {
    if (s0.p.length < 2) return; const s = { f: true, p: s0.p.map((q) => ({ ...q })) }; if (!s0.f) { s.p[0].ix = s.p[0].x; s.p[0].iy = s.p[0].y; const u = s.p[s.p.length - 1]; u.ox = u.x; u.oy = u.y; }
    const g = segmentos(s), b = curvas.length; g.forEach((c) => curvas.push(c)); const P = achatar(s, T); let ant = [arr(P[0][0]), arr(P[0][1])], ta = 0, ia = 0;
    for (let i = 1; i < P.length; i++) { const x = arr(P[i][0]), y = arr(P[i][1]), k = P[i][2], t = P[i][3]; if (k !== ia) { ia = k; ta = 0; } if (x !== ant[0] || y !== ant[1]) E.push({ ax: ant[0], ay: ant[1], bx: x, by: y, c: b + k, t0: ta, t1: t, f: fi, x: [] }); ta = t; ant = [x, y]; }
  }));
  // interseções, com as arestas ordenadas por x
  const o = [...E].sort((p, q) => Math.min(p.ax, p.bx) - Math.min(q.ax, q.bx)); let ativ = [];
  for (const e of o) {
    const x0 = Math.min(e.ax, e.bx), y0 = Math.min(e.ay, e.by), y1 = Math.max(e.ay, e.by); ativ = ativ.filter((q) => Math.max(q.ax, q.bx) >= x0);
    for (const q of ativ) {
      if (Math.min(q.ay, q.by) > y1 || Math.max(q.ay, q.by) < y0) continue;
      const ux = e.bx - e.ax, uy = e.by - e.ay, vx = q.bx - q.ax, vy = q.by - q.ay, wx = q.ax - e.ax, wy = q.ay - e.ay, d = ux * vy - uy * vx;
      const na = (g, x, y) => { const L = (g.bx - g.ax) ** 2 + (g.by - g.ay) ** 2, t = ((x - g.ax) * (g.bx - g.ax) + (y - g.ay) * (g.by - g.ay)) / L; if (t > 0 && t < 1) g.x.push([t, x, y]); };
      if (Math.abs(d) < 1e-9 * Math.hypot(ux, uy) * Math.hypot(vx, vy) + 1e-14) { if (Math.abs(wx * uy - wy * ux) / Math.hypot(ux, uy) < 2 / Q) { for (const [x, y] of [[q.ax, q.ay], [q.bx, q.by]]) na(e, x, y); for (const [x, y] of [[e.ax, e.ay], [e.bx, e.by]]) na(q, x, y); } continue; }
      const t = (wx * vy - wy * vx) / d, u = (wx * uy - wy * ux) / d, k = 1e-7; if (t < -k || t > 1 + k || u < -k || u > 1 + k) continue;
      const x = arr(e.ax + ux * t), y = arr(e.ay + uy * t); if (t > k && t < 1 - k) e.x.push([t, x, y]); if (u > k && u < 1 - k) q.x.push([u, x, y]);
    }
    ativ.push(e);
  }
  // arestas elementares, sem repetição
  const mapa = new Map();
  for (const e of E) {
    const l = [[0, e.ax, e.ay], ...e.x.sort((p, q) => p[0] - q[0]), [1, e.bx, e.by]];
    for (let i = 1; i < l.length; i++) { const [t0, ax, ay] = l[i - 1], [t1, bx, by] = l[i]; if (ax === bx && ay === by) continue; const k = ax < bx || (ax === bx && ay < by) ? `${ax},${ay},${bx},${by}` : `${bx},${by},${ax},${ay}`; if (!mapa.has(k)) mapa.set(k, { ax, ay, bx, by, c: e.c, t0: e.t0 + (e.t1 - e.t0) * t0, t1: e.t0 + (e.t1 - e.t0) * t1 }); }
  }
  const el = [...mapa.values()], por = formas.map((_, i) => E.filter((e) => e.f === i)), par = formas.map((f) => f.regra === 'evenodd');
  for (const e of el) { const mx = (e.ax + e.bx) / 2, my = (e.ay + e.by) / 2, L = Math.hypot(e.bx - e.ax, e.by - e.ay), k = Math.min(1e-3, L * 0.05) / L, nx = -(e.by - e.ay) * k, ny = (e.bx - e.ax) * k, v = (x, y) => por.map((q, i) => { const w = voltas(x, y, q); return par[i] ? Math.abs(w) % 2 : w; }); e.esq = v(mx + nx, my + ny); e.dir = v(mx - nx, my - ny); }
  const extrair = (f) => {
    const l = []; for (const e of el) { const a = !!f(e.esq), b = !!f(e.dir); if (a === b) continue; l.push(a ? { ...e } : { ax: e.bx, ay: e.by, bx: e.ax, by: e.ay, c: e.c, t0: e.t1, t1: e.t0 }); }
    const sai = new Map(); for (const e of l) { const k = e.ax + ',' + e.ay; (sai.get(k) || sai.set(k, []).get(k)).push(e); }
    const subs = [];
    for (const e0 of l) {
      if (e0.u) continue; const c = []; let e = e0;
      while (e && !e.u) { e.u = true; c.push(e); const op = (sai.get(e.bx + ',' + e.by) || []).filter((q) => !q.u); if (op.length < 2) { e = op[0]; continue; } const a = Math.atan2(e.ay - e.by, e.ax - e.bx); let m = null, mv = Infinity; for (const q of op) { let d = a - Math.atan2(q.by - q.ay, q.bx - q.ax); while (d <= 1e-9) d += 2 * Math.PI; if (d < mv) { mv = d; m = q; } } e = m; }
      const u = c[c.length - 1]; if (c.length < 2 || u.bx !== e0.ax || u.by !== e0.ay) continue;
      const g = []; for (const q of c) { const p = g[g.length - 1]; if (p && p.c === q.c && Math.abs(p.t1 - q.t0) < 1e-6 && Math.sign(p.t1 - p.t0) === Math.sign(q.t1 - q.t0)) { p.t1 = q.t1; p.bx = q.bx; p.by = q.by; } else g.push({ ...q }); }
      if (g.length > 1) { const p = g[g.length - 1], q = g[0]; if (p.c === q.c && Math.abs(p.t1 - q.t0) < 1e-6 && Math.sign(p.t1 - p.t0) === Math.sign(q.t1 - q.t0)) { q.t0 = p.t0; q.ax = p.ax; q.ay = p.ay; g.pop(); } }
      // retas seguidas na mesma direção viram uma só
      const r = []; for (const q of g) { const [a, b] = curvas[q.c], ln = reto(a, b), p = r[r.length - 1]; if (ln && p?.ln && Math.abs((p.bx - p.ax) * (q.by - q.ay) - (p.by - p.ay) * (q.bx - q.ax)) < 1e-3 * Math.hypot(p.bx - p.ax, p.by - p.ay)) { p.bx = q.bx; p.by = q.by; } else r.push({ ...q, ln }); }
      const p = r.map((q) => pt(q.ax, q.ay)); r.forEach((q, i) => { if (q.ln) return; const k = trecho(...curvas[q.c], q.t0, q.t1), a = p[i], b = p[(i + 1) % p.length]; a.ox = k[1][0]; a.oy = k[1][1]; b.ix = k[2][0]; b.iy = k[2][1]; });
      if (p.length > 2 || r.some((q) => !q.ln)) { const s = { f: true, p }, b = limites([s]); if (b.w > 5e-3 && b.h > 5e-3) subs.push(s); }
    }
    return subs;
  };
  /** Combinações distintas de "dentro" que existem no arranjo. */
  const regioes = () => { const m = new Map(); for (const e of el) for (const v of [e.esq, e.dir]) m.set(v.map((x) => +!!x).join(''), v.map((x) => !!x)); return [...m.values()].filter((v) => v.some(Boolean)); };
  return { extrair, regioes };
}
/** Separa um caminho composto em ilhas: contorno externo com os buracos dele. */
export function ilhas(subs) {
  const l = subs.map((s) => ({ s, b: limites([s]), p: achatar(s).map((q) => [q[0], q[1]]) })), dentro = (p, g) => { let d = false; for (let i = 0, j = g.length - 1; i < g.length; j = i++) if (g[i][1] > p[1] !== g[j][1] > p[1] && p[0] < ((g[j][0] - g[i][0]) * (p[1] - g[i][1])) / (g[j][1] - g[i][1]) + g[i][0]) d = !d; return d; };
  for (const a of l) { const [x, y] = [(a.p[0][0] + a.p[1][0]) / 2, (a.p[0][1] + a.p[1][1]) / 2]; a.pais = l.filter((b) => b !== a && b.b.w * b.b.h >= a.b.w * a.b.h && dentro([x, y], b.p)); a.n = a.pais.length; }
  return l.filter((a) => a.n % 2 === 0).map((a) => [a.s, ...l.filter((b) => b.n === a.n + 1 && b.pais.includes(a)).map((b) => b.s)]);
}

/** Pathfinder. formas de baixo para cima; devolve [{ subs, de }] (`de` = índice da forma que dá a aparência). */
export function pathfinder(op, formas) {
  const N = formas.length, A = arranjo(formas), um = (f, de = N - 1) => { const subs = A.extrair(f); return subs.length ? [{ subs, de }] : []; };
  const topo = (d) => { for (let i = N - 1; i >= 0; i--) if (d[i]) return i; return -1; };
  switch (op) {
    case 'unite': return um((d) => d.some(Boolean)); case 'minusFront': return um((d) => d[0] && !d.slice(1).some(Boolean), 0); case 'minusBack': return um((d) => d[N - 1] && !d.slice(0, -1).some(Boolean)); case 'intersect': return um((d) => d.every(Boolean)); case 'exclude': return um((d) => d.filter(Boolean).length % 2 === 1);
    case 'divide': return A.regioes().flatMap((v) => ilhas(A.extrair((d) => d.every((x, i) => !!x === v[i]))).map((subs) => ({ subs, de: topo(v) })));
    case 'trim': case 'merge': return formas.flatMap((_, i) => um((d) => topo(d) === i, i)); case 'crop': return formas.slice(0, -1).flatMap((_, i) => um((d) => d[N - 1] && topo(d.slice(0, -1)) === i, i));
    default: return [];
  }
}

// ---------- deslocamento e contorno do traçado
function paralela(a, b, d, prof = 0) {
  if (reto(a, b)) { const L = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = (-(b.y - a.y) / L) * d, ny = ((b.x - a.x) / L) * d; return [[[a.x + nx, a.y + ny], null, null, [b.x + nx, b.y + ny]]]; }
  const P = [[a.x, a.y], [a.ox, a.oy], [b.ix, b.iy], [b.x, b.y]], dir = (i, j) => { const x = P[j][0] - P[i][0], y = P[j][1] - P[i][1], L = Math.hypot(x, y); return L > 1e-9 ? [x / L, y / L] : null; }, t0 = dir(0, 1) || dir(0, 2) || dir(0, 3), t1 = dir(2, 3) || dir(1, 3) || dir(0, 3); if (!t0 || !t1) return [];
  const ang = Math.acos(Math.max(-1, Math.min(1, t0[0] * t1[0] + t0[1] * t1[1]))), m = dir(1, 2), vira = m ? Math.acos(Math.max(-1, Math.min(1, t0[0] * m[0] + t0[1] * m[1]))) + Math.acos(Math.max(-1, Math.min(1, m[0] * t1[0] + m[1] * t1[1]))) : ang;
  if (vira > 0.55 && prof < 6) { const s = { f: false, p: [{ ...a }, { ...b }] }; dividir(s, 0, 0.5); return [...paralela(s.p[0], s.p[1], d, prof + 1), ...paralela(s.p[1], s.p[2], d, prof + 1)]; }
  const p0 = [a.x - t0[1] * d, a.y + t0[0] * d], p3 = [b.x - t1[1] * d, b.y + t1[0] * d], c0 = Math.hypot(b.x - a.x, b.y - a.y) || 1, k = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]) / c0, la = Math.hypot(a.ox - a.x, a.oy - a.y) * k, lb = Math.hypot(b.ix - b.x, b.iy - b.y) * k;
  return [[p0, [p0[0] + t0[0] * la, p0[1] + t0[1] * la], [p3[0] - t1[0] * lb, p3[1] - t1[1] * lb], p3]];
}
const arco = (cx, cy, a, b, horario) => { let a0 = Math.atan2(a[1] - cy, a[0] - cx), a1 = Math.atan2(b[1] - cy, b[0] - cx); if (horario) { while (a1 < a0) a1 += 2 * Math.PI; } else while (a1 > a0) a1 -= 2 * Math.PI; const r = Math.hypot(a[0] - cx, a[1] - cy), n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 2))), st = (a1 - a0) / n, k = (4 / 3) * Math.tan(st / 4) * r, o = []; for (let i = 0; i < n; i++) { const p = a0 + st * i, q = p + st, A = [cx + r * Math.cos(p), cy + r * Math.sin(p)], B = [cx + r * Math.cos(q), cy + r * Math.sin(q)]; o.push([A, [A[0] - k * Math.sin(p), A[1] + k * Math.cos(p)], [B[0] + k * Math.sin(q), B[1] - k * Math.cos(q)], B]); } return o; };
function lado(s, d, juncao, mitra) {
  const g = segmentos(s).filter(([a, b]) => a.x !== b.x || a.y !== b.y || !reto(a, b)), o = [], liga = (u, v, c) => { const A = u[3], B = v[0]; if (Math.hypot(A[0] - B[0], A[1] - B[1]) < 1e-6) return []; const r = (p, q) => { const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / L, (q[1] - p[1]) / L]; }, t = r(u[2] || u[0], A), w = r(B, v[1] || v[3]), cz = t[0] * w[1] - t[1] * w[0];
    if (cz * d > 0) return [[A, null, null, [c.x, c.y]], [[c.x, c.y], null, null, B]]; // lado de dentro: passa pelo nó e a união limpa
    if (juncao === 'round') return arco(c.x, c.y, A, B, d < 0); if (juncao === 'miter') { const k = ((B[0] - A[0]) * w[1] - (B[1] - A[1]) * w[0]) / (cz || 1e-12), M = [A[0] + t[0] * k, A[1] + t[1] * k]; if (k > 0 && Math.hypot(M[0] - c.x, M[1] - c.y) <= Math.abs(d) * mitra) return [[A, null, null, M], [M, null, null, B]]; } return [[A, null, null, B]]; };
  g.forEach(([a, b], i) => { const p = paralela(a, b, d); if (!p.length) return; if (o.length) o.push(...liga(o[o.length - 1], p[0], a)); o.push(...p); if (i === g.length - 1 && s.f) o.push(...liga(p[p.length - 1], o[0], b)); }); return o;
}
const deCurvas = (l) => { const p = l.map((c) => pt(c[0][0], c[0][1])); l.forEach((c, i) => { if (!c[1]) return; const b = p[(i + 1) % p.length]; p[i].ox = c[1][0]; p[i].oy = c[1][1]; b.ix = c[2][0]; b.iy = c[2][1]; }); return { f: true, p }; };
/** Contorno do traçado: caminho fechado que cobre a espessura `w`. */
export function contornar(subs, w, { cap = 'butt', join = 'miter', mit = 4 } = {}) {
  const r = w / 2, F = [];
  for (const s of subs) {
    if (s.p.length < 2) { if (cap !== 'butt' && s.p[0]) { const { x, y } = s.p[0]; F.push({ subs: [deCurvas(arco(x, y, [x + r, y], [x + r - 1e-9, y - 1e-9], true))], regra: 'nonzero' }); } continue; }
    const A = lado(s, r, join, mit), B = lado(s, -r, join, mit).reverse().map((c) => [c[3], c[2], c[1], c[0]]); if (!A.length || !B.length) continue;
    if (s.f) { F.push({ subs: [deCurvas(A), deCurvas(B)], regra: 'nonzero' }); continue; }
    const tampa = (a, b, c) => { if (cap === 'round') return arco(c.x, c.y, a, b, false); if (cap === 'square') { const dx = -(b[1] - a[1]) / 2, dy = (b[0] - a[0]) / 2, p = [a[0] + dx, a[1] + dy], q = [b[0] + dx, b[1] + dy]; return [[a, null, null, p], [p, null, null, q], [q, null, null, b]]; } return [[a, null, null, b]]; };
    F.push({ subs: [deCurvas([...A, ...tampa(A[A.length - 1][3], B[0][0], s.p[s.p.length - 1]), ...B, ...tampa(B[B.length - 1][3], A[0][0], s.p[0])])], regra: 'nonzero' });
  }
  return F.length ? arranjo(F).extrair((d) => d.some(Boolean)) : [];
}
/** Deslocar caminho: positivo expande, negativo encolhe. */
export function deslocar(subs, d, join = 'miter', mit = 4) {
  const fe = subs.map((s) => ({ ...s, f: true })), c = contornar(fe, Math.abs(d) * 2, { join, mit }); if (!c.length) return fe;
  return arranjo([{ subs: fe, regra: 'evenodd' }, { subs: c, regra: 'nonzero' }]).extrair(d > 0 ? (q) => q[0] || q[1] : (q) => q[0] && !q[1]);
}
export { ponto };
