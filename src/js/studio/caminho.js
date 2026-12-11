// Caminhos de Bézier usados por Foto, Vetor e Página. Subcaminho = { p: [ponto…], f: fechado }.
// Ponto = { x, y, ix, iy, ox, oy } (alças de entrada e saída em coordenadas absolutas; iguais ao ponto quando retas).
export const pt = (x, y, ix = x, iy = y, ox = x, oy = y) => ({ x, y, ix, iy, ox, oy });
const K = 0.5522847498;
const n = (v) => +v.toFixed(3);
export const reto = (a, b) => a.ox === a.x && a.oy === a.y && b.ix === b.x && b.iy === b.y;
export function segmentos(s) { const o = []; for (let i = 0; i + 1 < s.p.length; i++) o.push([s.p[i], s.p[i + 1]]); if (s.f && s.p.length > 1) o.push([s.p[s.p.length - 1], s.p[0]]); return o; }
export function paraD(subs) { return subs.map((s) => { if (!s.p.length) return ''; let d = `M${n(s.p[0].x)} ${n(s.p[0].y)}`; const g = segmentos(s); g.forEach(([a, b], i) => { if (s.f && i === g.length - 1 && reto(a, b)) return; d += reto(a, b) ? `L${n(b.x)} ${n(b.y)}` : `C${n(a.ox)} ${n(a.oy)} ${n(b.ix)} ${n(b.iy)} ${n(b.x)} ${n(b.y)}`; }); return d + (s.f ? 'Z' : ''); }).join(''); }
export function tracar(ctx, subs) { for (const s of subs) { if (!s.p.length) continue; ctx.moveTo(s.p[0].x, s.p[0].y); for (const [a, b] of segmentos(s)) reto(a, b) ? ctx.lineTo(b.x, b.y) : ctx.bezierCurveTo(a.ox, a.oy, b.ix, b.iy, b.x, b.y); if (s.f) ctx.closePath(); } }
export const copiar = (subs) => subs.map((s) => ({ ...s, p: s.p.map((q) => ({ ...q })) }));
/** m = [a, b, c, d, e, f] (como no canvas). */
export const aplicar = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
export function transformar(subs, m) { return subs.map((s) => ({ ...s, p: s.p.map((q) => { const [x, y] = aplicar(m, q.x, q.y), [ix, iy] = aplicar(m, q.ix, q.iy), [ox, oy] = aplicar(m, q.ox, q.oy); return { ...q, x, y, ix, iy, ox, oy }; }) })); }
export const mult = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
export function inversa(m) { const d = m[0] * m[3] - m[1] * m[2] || 1e-12; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; }
export const mGirar = (g, cx = 0, cy = 0) => { const a = (g * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy]; };
export const mEscala = (sx, sy, cx = 0, cy = 0) => [sx, 0, 0, sy, cx - sx * cx, cy - sy * cy];
export const mInclina = (ax, ay, cx = 0, cy = 0) => { const a = Math.tan((ax * Math.PI) / 180), b = Math.tan((ay * Math.PI) / 180); return [1, b, a, 1, -a * cy, -b * cx]; };

const bz = (a, b, c, d, t) => { const u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d; };
export const ponto = (a, b, t) => (reto(a, b) ? [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t] : [bz(a.x, a.ox, b.ix, b.x, t), bz(a.y, a.oy, b.iy, b.y, t)]);
export function tangente(a, b, t) { const e = 1e-3, p = ponto(a, b, Math.max(0, t - e)), q = ponto(a, b, Math.min(1, t + e)); return Math.atan2(q[1] - p[1], q[0] - p[0]); }
function extremos(a, b, c, d) { const A = -a + 3 * b - 3 * c + d, B = 2 * (a - 2 * b + c), C = b - a, o = []; if (Math.abs(A) < 1e-9) { if (Math.abs(B) > 1e-9) o.push(-C / B); } else { const q = B * B - 4 * A * C; if (q >= 0) o.push((-B + Math.sqrt(q)) / (2 * A), (-B - Math.sqrt(q)) / (2 * A)); } return o.filter((t) => t > 0 && t < 1); }
/** Caixa exata do caminho { x, y, w, h } ou null. */
export function limites(subs) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const add = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
  for (const s of subs) { for (const q of s.p) add(q.x, q.y); for (const [a, b] of segmentos(s)) if (!reto(a, b)) for (const t of [...extremos(a.x, a.ox, b.ix, b.x), ...extremos(a.y, a.oy, b.iy, b.y)]) add(...ponto(a, b, t)); }
  return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
/** Pontos da curva achatada: [[x, y, índice do segmento, t]…]. */
export function achatar(s, tol = 0.25) { const o = [], g = segmentos(s); if (s.p.length) o.push([s.p[0].x, s.p[0].y, 0, 0]); g.forEach(([a, b], i) => { if (reto(a, b)) { o.push([b.x, b.y, i, 1]); return; } const L = Math.hypot(a.ox - a.x, a.oy - a.y) + Math.hypot(b.ix - a.ox, b.iy - a.oy) + Math.hypot(b.x - b.ix, b.y - b.iy), k = Math.min(200, Math.max(4, Math.ceil(Math.sqrt(L / tol) * 0.9))); for (let j = 1; j <= k; j++) o.push([...ponto(a, b, j / k), i, j / k]); }); return o; }
/** Ponto do caminho mais perto de (x, y): { d, s, i, t, x, y }. */
export function proximo(subs, x, y) { let m = { d: Infinity }; subs.forEach((s, k) => segmentos(s).forEach(([a, b], i) => { let bt = 0, bd = Infinity; for (let j = 0; j <= 24; j++) { const p = ponto(a, b, j / 24), d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < bd) { bd = d; bt = j / 24; } } for (let h = 1 / 48; h > 1e-4; h /= 2) for (const t of [bt - h, bt + h]) if (t >= 0 && t <= 1) { const p = ponto(a, b, t), d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < bd) { bd = d; bt = t; } } bd = Math.sqrt(bd); if (bd < m.d) { const p = ponto(a, b, bt); m = { d: bd, s: k, i, t: bt, x: p[0], y: p[1] }; } })); return m; }
/** Divide o segmento i em t sem mudar o desenho; devolve o índice do ponto novo. */
export function dividir(s, i, t) {
  const a = s.p[i], b = s.p[(i + 1) % s.p.length], l = (p, q) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; let novo;
  if (reto(a, b)) novo = pt(...ponto(a, b, t));
  else { const A = [a.x, a.y], B = [a.ox, a.oy], C = [b.ix, b.iy], D = [b.x, b.y], ab = l(A, B), bc = l(B, C), cd = l(C, D), e = l(ab, bc), f = l(bc, cd), g = l(e, f); a.ox = ab[0]; a.oy = ab[1]; b.ix = cd[0]; b.iy = cd[1]; novo = pt(g[0], g[1], e[0], e[1], f[0], f[1]); }
  s.p.splice(i + 1, 0, novo); return i + 1;
}
/** Nó suave com alças na direção dos vizinhos. */
export function suavizarPonto(s, i) { const N = s.p.length, q = s.p[i], a = s.p[i - 1] || (s.f ? s.p[N - 1] : q), b = s.p[i + 1] || (s.f ? s.p[0] : q), dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, da = Math.hypot(q.x - a.x, q.y - a.y) / 3, db = Math.hypot(b.x - q.x, b.y - q.y) / 3; q.ix = q.x - (dx / L) * da; q.iy = q.y - (dy / L) * da; q.ox = q.x + (dx / L) * db; q.oy = q.y + (dy / L) * db; }
export const canto = (q) => { q.ix = q.ox = q.x; q.iy = q.oy = q.y; };
export const inverterSub = (s) => ({ ...s, p: [...s.p].reverse().map((q) => ({ ...q, ix: q.ox, iy: q.oy, ox: q.ix, oy: q.iy })) });
export const area = (l) => { let a = 0; for (let i = 0; i < l.length; i++) { const p = l[i], q = l[(i + 1) % l.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };

// ---------- formas
export function retangulo(x, y, w, h, r = 0) {
  if (w < 0) { x += w; w = -w; } if (h < 0) { y += h; h = -h; } const R = (Array.isArray(r) ? r : [r, r, r, r]).map((v) => Math.min(Math.max(0, v), w / 2, h / 2));
  if (!R.some(Boolean)) return [{ f: true, p: [pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h)] }];
  const [a, b, c, d] = R, q = 1 - K, p = []; const par = (x1, y1, ox, oy, x2, y2, ix, iy) => p.push(pt(x1, y1, x1, y1, ox, oy), pt(x2, y2, ix, iy, x2, y2));
  par(x, y + a, x, y + a * q, x + a, y, x + a * q, y); par(x + w - b, y, x + w - b * q, y, x + w, y + b, x + w, y + b * q); par(x + w, y + h - c, x + w, y + h - c * q, x + w - c, y + h, x + w - c * q, y + h); par(x + d, y + h, x + d * q, y + h, x, y + h - d, x, y + h - d * q);
  return [{ f: true, p }];
}
export function elipse(x, y, w, h) { const a = w / 2, b = h / 2, cx = x + a, cy = y + b, k = K; return [{ f: true, p: [pt(cx, cy - b, cx - a * k, cy - b, cx + a * k, cy - b), pt(cx + a, cy, cx + a, cy - b * k, cx + a, cy + b * k), pt(cx, cy + b, cx + a * k, cy + b, cx - a * k, cy + b), pt(cx - a, cy, cx - a, cy + b * k, cx - a, cy - b * k)] }]; }
export function poligono(cx, cy, r, lados = 6, ang = -90, r2 = 0) { const p = [], N = r2 ? lados * 2 : lados; for (let i = 0; i < N; i++) { const a = ((ang + (360 / N) * i) * Math.PI) / 180, R = r2 && i % 2 ? r2 : r; p.push(pt(cx + Math.cos(a) * R, cy + Math.sin(a) * R)); } return [{ f: true, p }]; }
export const linha = (x1, y1, x2, y2) => [{ f: false, p: [pt(x1, y1), pt(x2, y2)] }];

/** Ajusta curvas a um traço à mão livre (Schneider, versão compacta). pts = [[x, y]…]; tol em unidades do documento. */
export function ajustar(pts, tol = 2, fechar = false) {
  const P = pts.filter((q, i) => !i || Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) > 0.01); if (P.length < 2) return { f: false, p: P.map((q) => pt(q[0], q[1])) };
  const un = (x, y) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; }, out = [];
  const fit = (i, j, t1, t2, prof = 0) => {
    const N = j - i; if (N === 1) { const d = Math.hypot(P[j][0] - P[i][0], P[j][1] - P[i][1]) / 3; out.push([i, j, [P[i][0] + t1[0] * d, P[i][1] + t1[1] * d], [P[j][0] + t2[0] * d, P[j][1] + t2[1] * d]]); return; }
    let u = [0]; for (let k = i + 1; k <= j; k++) u.push(u[u.length - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1])); u = u.map((v) => v / u[u.length - 1]);
    let b1, b2, me, mk;
    for (let it = 0; it < 4; it++) {
      let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0; for (let k = 0; k <= N; k++) { const t = u[k], v = 1 - t, B0 = v ** 3, B1 = 3 * t * v * v, B2 = 3 * t * t * v, B3 = t ** 3, q = P[i + k], a = [t1[0] * B1, t1[1] * B1], b = [t2[0] * B2, t2[1] * B2], d = [q[0] - P[i][0] * (B0 + B1) - P[j][0] * (B2 + B3), q[1] - P[i][1] * (B0 + B1) - P[j][1] * (B2 + B3)]; c00 += a[0] * a[0] + a[1] * a[1]; c01 += a[0] * b[0] + a[1] * b[1]; c11 += b[0] * b[0] + b[1] * b[1]; x0 += a[0] * d[0] + a[1] * d[1]; x1 += b[0] * d[0] + b[1] * d[1]; }
      const det = c00 * c11 - c01 * c01, L = Math.hypot(P[j][0] - P[i][0], P[j][1] - P[i][1]); let a = det ? (x0 * c11 - x1 * c01) / det : 0, b = det ? (c00 * x1 - c01 * x0) / det : 0; if (a < L * 1e-3 || b < L * 1e-3) a = b = L / 3;
      b1 = [P[i][0] + t1[0] * a, P[i][1] + t1[1] * a]; b2 = [P[j][0] + t2[0] * b, P[j][1] + t2[1] * b]; me = 0; mk = i + (N >> 1);
      for (let k = 1; k < N; k++) { const q = P[i + k], x = bz(P[i][0], b1[0], b2[0], P[j][0], u[k]), y = bz(P[i][1], b1[1], b2[1], P[j][1], u[k]), e = (x - q[0]) ** 2 + (y - q[1]) ** 2; if (e > me) { me = e; mk = i + k; }
        const t = u[k], dx = 3 * ((1 - t) ** 2 * (b1[0] - P[i][0]) + 2 * (1 - t) * t * (b2[0] - b1[0]) + t * t * (P[j][0] - b2[0])), dy = 3 * ((1 - t) ** 2 * (b1[1] - P[i][1]) + 2 * (1 - t) * t * (b2[1] - b1[1]) + t * t * (P[j][1] - b2[1])), g = dx * dx + dy * dy; if (g) u[k] = Math.min(1, Math.max(0, t - ((x - q[0]) * dx + (y - q[1]) * dy) / g)); }
      if (me < tol * tol) { out.push([i, j, b1, b2]); return; } if (me > tol * tol * 16) break;
    }
    if (prof > 24) { out.push([i, j, b1, b2]); return; }
    const a = P[mk - 1], b = P[Math.min(P.length - 1, mk + 1)], t = un(a[0] - b[0], a[1] - b[1]); fit(i, mk, t1, t, prof + 1); fit(mk, j, [-t[0], -t[1]], t2, prof + 1);
  };
  const e = Math.min(3, P.length - 1), M = P.length - 1; fit(0, M, un(P[e][0] - P[0][0], P[e][1] - P[0][1]), un(P[M - e][0] - P[M][0], P[M - e][1] - P[M][1]));
  const p = [pt(P[0][0], P[0][1])]; for (const [, j, a, b] of out) { const u = p[p.length - 1]; u.ox = a[0]; u.oy = a[1]; p.push(pt(P[j][0], P[j][1], b[0], b[1])); }
  if (fechar && p.length > 2) { const u = p.pop(); p[0].ix = u.ix; p[0].iy = u.iy; return { f: true, p }; } return { f: false, p };
}

/** Lê o atributo d do SVG (todos os comandos, arcos viram curvas). */
export function deD(d) {
  const tk = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || [], subs = []; let s = null, i = 0, c = '', x = 0, y = 0, sx = 0, sy = 0, lc = null, lq = null; const num = () => +tk[i++], ult = () => s.p[s.p.length - 1];
  const ini = () => { if (!s || s.f) { s = { f: false, p: [pt(x, y)] }; subs.push(s); } }, L = (a, b) => { ini(); s.p.push(pt(a, b)); x = a; y = b; }, C = (a, b, e, f, g, h) => { ini(); const u = ult(); u.ox = a; u.oy = b; s.p.push(pt(g, h, e, f)); x = g; y = h; };
  const arco = (rx, ry, rot, gr, sw, X, Y) => { rx = Math.abs(rx); ry = Math.abs(ry); if (!rx || !ry) return L(X, Y); const f = (rot * Math.PI) / 180, co = Math.cos(f), si = Math.sin(f), dx = (x - X) / 2, dy = (y - Y) / 2, x1 = co * dx + si * dy, y1 = -si * dx + co * dy, la = (x1 / rx) ** 2 + (y1 / ry) ** 2; if (la > 1) { rx *= Math.sqrt(la); ry *= Math.sqrt(la); } const q = Math.sqrt(Math.max(0, (rx * ry) ** 2 - (rx * y1) ** 2 - (ry * x1) ** 2) / ((rx * y1) ** 2 + (ry * x1) ** 2 || 1)) * (gr === sw ? -1 : 1), cx1 = (q * rx * y1) / ry, cy1 = (-q * ry * x1) / rx, cx = co * cx1 - si * cy1 + (x + X) / 2, cy = si * cx1 + co * cy1 + (y + Y) / 2, a0 = Math.atan2((y1 - cy1) / ry, (x1 - cx1) / rx); let da = Math.atan2((-y1 - cy1) / ry, (-x1 - cx1) / rx) - a0; if (sw && da < 0) da += 2 * Math.PI; if (!sw && da > 0) da -= 2 * Math.PI; const N = Math.max(1, Math.ceil(Math.abs(da) / (Math.PI / 2) - 1e-6)), k = (4 / 3) * Math.tan(da / N / 4), P = (a, b) => [cx + co * a * rx - si * b * ry, cy + si * a * rx + co * b * ry]; for (let j = 0; j < N; j++) { const a = a0 + (da * j) / N, b = a + da / N, A = P(Math.cos(a) - k * Math.sin(a), Math.sin(a) + k * Math.cos(a)), B = P(Math.cos(b) + k * Math.sin(b), Math.sin(b) - k * Math.cos(b)), E = j === N - 1 ? [X, Y] : P(Math.cos(b), Math.sin(b)); C(...A, ...B, ...E); } };
  while (i < tk.length) {
    if (/[a-z]/i.test(tk[i])) c = tk[i++]; else if (c === 'M') c = 'L'; else if (c === 'm') c = 'l'; else if (!c) { i++; continue; }
    const r = c === c.toLowerCase(), X = r ? x : 0, Y = r ? y : 0; let nc = null, nq = null;
    switch (c.toUpperCase()) {
      case 'M': x = X + num(); y = Y + num(); sx = x; sy = y; s = { f: false, p: [pt(x, y)] }; subs.push(s); break; case 'L': L(X + num(), Y + num()); break; case 'H': L(X + num(), y); break; case 'V': L(x, Y + num()); break;
      case 'C': { const a = [X + num(), Y + num(), X + num(), Y + num(), X + num(), Y + num()]; C(...a); nc = [a[2], a[3]]; break; } case 'S': { const a = lc ? [2 * x - lc[0], 2 * y - lc[1]] : [x, y], b = [X + num(), Y + num(), X + num(), Y + num()]; C(...a, ...b); nc = [b[0], b[1]]; break; }
      case 'Q': case 'T': { const q = c.toUpperCase() === 'Q' ? [X + num(), Y + num()] : lq ? [2 * x - lq[0], 2 * y - lq[1]] : [x, y], e = [X + num(), Y + num()], x0 = x, y0 = y; C(x0 + (2 / 3) * (q[0] - x0), y0 + (2 / 3) * (q[1] - y0), e[0] + (2 / 3) * (q[0] - e[0]), e[1] + (2 / 3) * (q[1] - e[1]), ...e); nq = q; break; }
      case 'A': { const a = [num(), num(), num()], f = []; for (let k = 0; k < 2; k++) { const t = tk[i]; if (t && t.length > 1 && /^[01]/.test(t)) { f.push(+t[0]); tk[i] = t.slice(1); } else f.push(num()); } arco(...a, f[0], f[1], X + num(), Y + num()); break; }
      case 'Z': if (s) { const u = ult(), p0 = s.p[0]; if (s.p.length > 1 && Math.hypot(u.x - p0.x, u.y - p0.y) < 1e-4) { p0.ix = u.ix; p0.iy = u.iy; s.p.pop(); } s.f = true; } x = sx; y = sy; break;
      default: i++;
    }
    lc = nc; lq = nq;
  }
  return subs.filter((q) => q.p.length);
}
/** O ponto de `P` ([[x, y], …]) mais perto de (x, y), se estiver a menos de `tol`; senão null. */
export function pontoPerto(P, x, y, tol) { let m = null, md = tol * tol; for (const q of P) { const d = (q[0] - x) ** 2 + (q[1] - y) ** 2; if (d <= md) { md = d; m = q; } } return m && [m[0], m[1]]; }
