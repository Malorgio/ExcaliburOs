// Deformação por malha: Deformar, texto deformado, marionete e Liquefazer. Puro, sem DOM.

/** Amostra bilinear com alfa pré-multiplicado; escreve em o[i..i+3]. (x, y) em pixels, centro em .5 */
export function amostra(d, w, h, x, y, o, i) {
  const fx = x - 0.5, fy = y - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), u = fx - x0, t = fy - y0; let a = 0, R = 0, G = 0, B = 0;
  for (let q = 0; q < 4; q++) { const X = x0 + (q & 1), Y = y0 + (q >> 1); if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = (Y * w + X) * 4, p = (q & 1 ? u : 1 - u) * (q >> 1 ? t : 1 - t) * d[j + 3]; a += p; R += d[j] * p; G += d[j + 1] * p; B += d[j + 2] * p; }
  if (a) { o[i] = R / a; o[i + 1] = G / a; o[i + 2] = B / a; o[i + 3] = a; } else o[i] = o[i + 1] = o[i + 2] = o[i + 3] = 0;
}
/** s = { w, h, d } RGBA; P = (nx+1)×(ny+1) destinos [x, y] da grade regular da origem. Devolve { x, y, w, h, d }. */
export function deformarMalha(s, nx, ny, P) {
  let a = Infinity, b = Infinity, c = -Infinity, e = -Infinity; for (const [x, y] of P) { if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > e) e = y; }
  const X0 = Math.floor(a + 1e-4), Y0 = Math.floor(b + 1e-4), W = Math.max(1, Math.ceil(c - 1e-4) - X0), H = Math.max(1, Math.ceil(e - 1e-4) - Y0); if (!Number.isFinite(W * H) || W * H > 1.2e8) throw new Error('Transformação grande demais.');
  const o = new Uint8ClampedArray(W * H * 4), cw = s.w / nx, ch = s.h / ny;
  const tri = (p, q, r) => { // cada vértice: [x, y, u, v]
    const D = (q[1] - r[1]) * (p[0] - r[0]) + (r[0] - q[0]) * (p[1] - r[1]); if (Math.abs(D) < 1e-9) return;
    const x0 = Math.max(0, Math.floor(Math.min(p[0], q[0], r[0]) - X0)), x1 = Math.min(W - 1, Math.ceil(Math.max(p[0], q[0], r[0]) - X0)), y0 = Math.max(0, Math.floor(Math.min(p[1], q[1], r[1]) - Y0)), y1 = Math.min(H - 1, Math.ceil(Math.max(p[1], q[1], r[1]) - Y0));
    const ia = (q[1] - r[1]) / D, ib = (r[1] - p[1]) / D, ja = (r[0] - q[0]) / D, jb = (p[0] - r[0]) / D;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const X = x + X0 + 0.5 - r[0], Y = y + Y0 + 0.5 - r[1], l = ia * X + ja * Y, m = ib * X + jb * Y, n = 1 - l - m; if (l < -1e-6 || m < -1e-6 || n < -1e-6) continue; amostra(s.d, s.w, s.h, l * p[2] + m * q[2] + n * r[2], l * p[3] + m * q[3] + n * r[3], o, (y * W + x) * 4); }
  };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const v = (k, l) => [...P[l * (nx + 1) + k], k * cw, l * ch], p = v(i, j), q = v(i + 1, j), r = v(i + 1, j + 1), t = v(i, j + 1); tri(p, q, r); tri(p, r, t); }
  return { x: X0, y: Y0, w: W, h: H, d: o };
}
const B3 = (t) => { const u = 1 - t; return [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; };
/** Ponto da superfície de Bézier 4×4 em (u, v). */
export function bezier(C, u, v) { const a = B3(u), b = B3(v); let x = 0, y = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const k = a[i] * b[j], q = C[j * 4 + i]; x += q[0] * k; y += q[1] * k; } return [x, y]; }
/** 16 pontos de controle neutros para os quatro cantos q. */
export const controles = (q) => Array.from({ length: 16 }, (_, k) => { const u = (k % 4) / 3, v = (k >> 2) / 3, f = (i) => q[0][i] * (1 - u) * (1 - v) + q[1][i] * u * (1 - v) + q[2][i] * u * v + q[3][i] * (1 - u) * v; return [f(0), f(1)]; });
/** Pontos de controle que passam pelos 16 valores de f nos terços da superfície. */
export function ajustarBezier(f) {
  const S = Array.from({ length: 16 }, (_, k) => f((k % 4) / 3, (k >> 2) / 3)), R = [(a) => a[0], (a) => (-5 * a[0] + 18 * a[1] - 9 * a[2] + 2 * a[3]) / 6, (a) => (2 * a[0] - 9 * a[1] + 18 * a[2] - 5 * a[3]) / 6, (a) => a[3]], T = S.map((p) => [...p]);
  for (let z = 0; z < 2; z++) { for (let j = 0; j < 4; j++) { const l = [0, 1, 2, 3].map((i) => T[j * 4 + i][z]); R.forEach((q, i) => { T[j * 4 + i][z] = q(l); }); } for (let i = 0; i < 4; i++) { const l = [0, 1, 2, 3].map((j) => T[j * 4 + i][z]); R.forEach((q, j) => { T[j * 4 + i][z] = q(l); }); } } return T;
}
export function grade(nx, ny, f) { const P = []; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) P.push(f(i / nx, j / ny)); return P; }

export const ESTILOS_TEXTO = [['arco', 'Arco'], ['arcoInf', 'Arco inferior'], ['arcoSup', 'Arco superior'], ['abobada', 'Abóbada'], ['bojo', 'Protuberância'], ['conchaInf', 'Concha inferior'], ['conchaSup', 'Concha superior'], ['bandeira', 'Bandeira'], ['onda', 'Onda'], ['peixe', 'Peixe'], ['subida', 'Ascensão'], ['olho', 'Olho de peixe'], ['inflar', 'Inflar'], ['apertar', 'Comprimir'], ['torcer', 'Torcer']];
/** Posição deformada de (u, v) numa caixa w×h. dobra, hor e vert de −100 a 100. */
export function deformaTexto({ estilo, dobra = 0, hor = 0, vert = 0 }, w, h) {
  const b = dobra / 100, P = Math.PI;
  return (u, v) => {
    let x = u * w, y = v * h; const X = 2 * u - 1, Y = 2 * v - 1, sob = 1 - X * X;
    if (estilo === 'arco') { if (Math.abs(b) > 1e-4) { const R = w / (b * P), a = (X * b * P) / 2, r = R + h * (0.5 - v); x = w / 2 + Math.sin(a) * r; y = h / 2 + R - Math.cos(a) * r; } }
    else if (estilo === 'arcoInf') y += b * h * sob * v; else if (estilo === 'arcoSup') y -= b * h * sob * (1 - v); else if (estilo === 'abobada') y -= b * h * sob; else if (estilo === 'bojo') y += b * h * 0.5 * sob * Y;
    else if (estilo === 'conchaInf') { y += b * h * 0.5 * v * sob; x += b * w * 0.25 * X * v; } else if (estilo === 'conchaSup') { y -= b * h * 0.5 * (1 - v) * sob; x += b * w * 0.25 * X * (1 - v); }
    else if (estilo === 'bandeira') y -= b * h * 0.5 * Math.sin(P * X); else if (estilo === 'onda') y -= b * h * 0.5 * Math.sin(P * X + (P / 2) * Y); else if (estilo === 'peixe') y += b * h * 0.5 * Y * Math.cos(P * X); else if (estilo === 'subida') y -= b * h * (u * u * (3 - 2 * u) - 0.5);
    else if (estilo === 'olho' || estilo === 'inflar') { const r = Math.hypot(X, Y), k = r < 1 ? 1 + b * (estilo === 'olho' ? (1 - r) * 0.8 : Math.cos((r * P) / 2) * 0.5) : 1; x = w / 2 + (X * w * k) / 2; y = h / 2 + (Y * h * k) / 2; }
    else if (estilo === 'apertar') { x += b * w * 0.25 * -X * (1 - Y * Y); y += b * h * 0.25 * Y * sob; } else if (estilo === 'torcer') { const a = b * P * 0.5 * Math.max(0, 1 - Math.hypot(X, Y) / 1.42), c = Math.cos(a), s = Math.sin(a), q = x - w / 2, z = y - h / 2; x = w / 2 + q * c - z * s; y = h / 2 + q * s + z * c; }
    if (hor) y = h / 2 + (y - h / 2) * (1 + (hor / 100) * X); if (vert) x = w / 2 + (x - w / 2) * (1 + (vert / 100) * Y); return [x, y];
  };
}
/** Marionete: pinos [[de, para]] movem a malha com deformação rígida por mínimos quadrados móveis. */
export function marionete(pinos) {
  if (!pinos.length) return (x, y) => [x, y]; if (pinos.length === 1) { const [[a, b], [c, d]] = pinos[0]; return (x, y) => [x + c - a, y + d - b]; }
  return (x, y) => {
    let W = 0, px = 0, py = 0, qx = 0, qy = 0; const ws = []; for (const [p, q] of pinos) { const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < 1e-6) return [...q]; const w = 1 / (d * d); ws.push(w); W += w; px += p[0] * w; py += p[1] * w; qx += q[0] * w; qy += q[1] * w; }
    px /= W; py /= W; qx /= W; qy /= W; let a = 0, b = 0; pinos.forEach(([p, q], i) => { const u = p[0] - px, v = p[1] - py, s = q[0] - qx, t = q[1] - qy; a += ws[i] * (u * s + v * t); b += ws[i] * (u * t - v * s); });
    const L = Math.hypot(a, b) || 1, c = a / L, s = b / L, u = x - px, v = y - py; return L === 1 && !a && !b ? [x + qx - px, y + qy - py] : [qx + u * c - v * s, qy + u * s + v * c];
  };
}
/** Campo de deslocamento (cw×ch, 2 valores por célula, em pixels do documento) aplicado à imagem toda. */
export function aplicarCampo(d, w, h, campo, cw, ch) {
  const o = new Uint8ClampedArray(d.length), sx = cw / w, sy = ch / h;
  for (let y = 0, i = 0; y < h; y++) { const fy = Math.min(ch - 1.001, Math.max(0, (y + 0.5) * sy - 0.5)), j = Math.floor(fy), t = fy - j; for (let x = 0; x < w; x++, i += 4) {
    const fx = Math.min(cw - 1.001, Math.max(0, (x + 0.5) * sx - 0.5)), k = Math.floor(fx), u = fx - k, a = (j * cw + k) * 2, b = a + cw * 2, L = (c) => (campo[a + c] * (1 - u) + campo[a + 2 + c] * u) * (1 - t) + (campo[b + c] * (1 - u) + campo[b + 2 + c] * u) * t, dx = L(0), dy = L(1);
    if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3) { o[i] = d[i]; o[i + 1] = d[i + 1]; o[i + 2] = d[i + 2]; o[i + 3] = d[i + 3]; } else amostra(d, w, h, Math.min(w - 0.5, Math.max(0.5, x + 0.5 + dx)), Math.min(h - 0.5, Math.max(0.5, y + 0.5 + dy)), o, i); } }
  return o;
}
