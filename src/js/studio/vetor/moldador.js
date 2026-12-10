// Núcleo puro do Moldador e da Distorção de marionete do Vetor (decisão #172). Sem DOM: testado em tests/js/moldador.test.mjs.
import * as C from '../caminho.js';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const comprimento = (l) => { let s = 0; for (let i = 1; i < l.length; i++) s += dist(l[i - 1], l[i]); return s; };
/** Reamostra a lista de pontos em n pontos igualmente espaçados. */
export function reamostrar(l, n = 64) {
  const L = comprimento(l); if (!L || l.length < 2) return l.slice(); const passo = L / (n - 1), o = [l[0]]; let acum = 0;
  for (let i = 1; i < l.length && o.length < n; i++) { let a = l[i - 1]; const b = l[i]; let d = dist(a, b); while (acum + d >= passo && o.length < n) { const t = (passo - acum) / d, q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; o.push(q); a = q; d = dist(a, b); acum = 0; } acum += d; }
  while (o.length < n) o.push(l[l.length - 1]); return o;
}
/** Douglas–Peucker. */
function simplificar(l, eps) {
  if (l.length < 3) return l.slice(); const a = l[0], b = l[l.length - 1], L = dist(a, b) || 1e-9; let m = 0, k = 0;
  for (let i = 1; i < l.length - 1; i++) { const p = l[i], d = Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / L; if (d > m) { m = d; k = i; } }
  return m > eps ? [...simplificar(l.slice(0, k + 1), eps).slice(0, -1), ...simplificar(l.slice(k), eps)] : [a, b];
}
/** Vértices de um traço fechado: começa no ponto mais longe do centro para o canto não cair no meio de um lado. */
function vertices(l, eps) {
  const cx = l.reduce((s, p) => s + p[0], 0) / l.length, cy = l.reduce((s, p) => s + p[1], 0) / l.length; let k = 0, m = -1;
  l.forEach((p, i) => { const d = (p[0] - cx) ** 2 + (p[1] - cy) ** 2; if (d > m) { m = d; k = i; } });
  // anel começa e acaba no mesmo ponto: divide no ponto mais longe do início, senão a reta de referência tem comprimento zero
  const r = [...l.slice(k), ...l.slice(0, k), l[k]]; let j = 0, mj = -1; r.forEach((p, i) => { const d = dist(p, r[0]); if (d > mj) { mj = d; j = i; } });
  const v = [...simplificar(r.slice(0, j + 1), eps).slice(0, -1), ...simplificar(r.slice(j), eps).slice(0, -1)];
  // junta vértices muito próximos (cantos arredondados viram dois)
  const o = []; for (const p of v) if (!o.length || dist(o[o.length - 1], p) > eps * 1.5) o.push(p); if (o.length > 2 && dist(o[0], o[o.length - 1]) <= eps * 1.5) o.pop(); return o;
}

/**
 * Reconhece um gesto à mão livre como o Moldador do Illustrator: linha, elipse/círculo, retângulo/quadrado, triângulo
 * ou polígono. Devolve { tipo, subs } ou null. pts = [[x, y]…] em unidades do documento.
 */
export function reconhecer(pts) {
  if (!pts || pts.length < 3) return null;
  const b = C.limites([{ f: false, p: pts.map(([x, y]) => C.pt(x, y)) }]); if (!b) return null; const diag = Math.hypot(b.w, b.h); if (diag < 4) return null;
  const l = reamostrar(pts, 96), ini = l[0], fim = l[l.length - 1], L = comprimento(l), fechado = dist(ini, fim) < Math.max(diag * 0.2, 6);
  // linha: o traço quase não sai da reta entre as pontas
  if (!fechado) {
    const reta = dist(ini, fim); if (reta < diag * 0.6) return null; let m = 0; for (const p of l) { const d = Math.abs((fim[0] - ini[0]) * (ini[1] - p[1]) - (ini[0] - p[0]) * (fim[1] - ini[1])) / reta; if (d > m) m = d; }
    if (m > reta * 0.08) return null; let [x1, y1] = ini, [x2, y2] = fim; const ang = Math.atan2(y2 - y1, x2 - x1), q = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
    if (Math.abs(ang - q) < 0.09) { const r = reta; x2 = x1 + r * Math.cos(q); y2 = y1 + r * Math.sin(q); } return { tipo: 'linha', subs: C.linha(x1, y1, x2, y2) };
  }
  if (L > diag * 6) return null; // rabisco, não forma
  // média móvel circular: o tremor da mão não vira canto
  const cru = l.slice(0, -1), n = cru.length, anel = cru.map((_, i) => { let x = 0, y = 0; for (let k = -3; k <= 3; k++) { const p = cru[(i + k + n) % n]; x += p[0]; y += p[1]; } return [x / 7, y / 7]; });
  const eps = diag * 0.08, v = vertices(anel, eps), cx = b.x + b.w / 2, cy = b.y + b.h / 2, ax = b.w / 2 || 1, by = b.h / 2 || 1;
  let errE = 0; for (const p of anel) errE += Math.abs(Math.sqrt(((p[0] - cx) / ax) ** 2 + ((p[1] - cy) / by) ** 2) - 1); errE /= anel.length;
  // elipse × polígono: o que passar mais perto do traço (erro do polígono na mesma escala do raio)
  const seg = (p, a, c) => { const dx = c[0] - a[0], dy = c[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]); };
  let errP = 0; if (v.length >= 3) { for (const p of anel) errP += Math.min(...v.map((a, i) => seg(p, a, v[(i + 1) % v.length]))); errP /= anel.length * Math.min(ax, by); } else errP = Infinity;
  if (errE < 0.1 && (errE < errP * 0.9 || v.length >= 7)) {
    let w = b.w, h = b.h, x = b.x, y = b.y; if (Math.abs(w - h) < Math.max(w, h) * 0.12) { const s = (w + h) / 2; x = cx - s / 2; y = cy - s / 2; w = h = s; }
    return { tipo: w === h ? 'circulo' : 'elipse', subs: C.elipse(x, y, w, h) };
  }
  if (v.length === 4) {
    // retângulo alinhado aos eixos quando os lados estão perto de 0°/90°; senão, quadrilátero com os vértices achados
    const al = v.every((p, i) => { const q = v[(i + 1) % 4], a = Math.abs(Math.atan2(q[1] - p[1], q[0] - p[0])) % (Math.PI / 2); return Math.min(a, Math.PI / 2 - a) < 0.2; });
    if (al) { let { x, y, w, h } = b; if (Math.abs(w - h) < Math.max(w, h) * 0.1) { const s = (w + h) / 2; x = cx - s / 2; y = cy - s / 2; w = h = s; } return { tipo: w === h ? 'quadrado' : 'retangulo', subs: C.retangulo(x, y, w, h) }; }
  }
  if (v.length >= 3 && v.length <= 8) {
    const lados = v.map((p, i) => dist(p, v[(i + 1) % v.length])), med = lados.reduce((s, x) => s + x, 0) / lados.length, cv = Math.sqrt(lados.reduce((s, x) => s + (x - med) ** 2, 0) / lados.length) / med;
    if (cv < 0.18 && v.length >= 3) { // regular: centro, raio médio e ângulo do primeiro vértice
      const gx = v.reduce((s, p) => s + p[0], 0) / v.length, gy = v.reduce((s, p) => s + p[1], 0) / v.length, r = v.reduce((s, p) => s + dist(p, [gx, gy]), 0) / v.length, a0 = (Math.atan2(v[0][1] - gy, v[0][0] - gx) * 180) / Math.PI, passo = 360 / v.length, a = Math.round((a0 + 90) / passo) * passo - 90;
      return { tipo: v.length === 3 ? 'triangulo' : 'poligono', subs: C.poligono(gx, gy, r, v.length, Math.abs(a - a0) < 8 ? a : a0) };
    }
    return { tipo: v.length === 3 ? 'triangulo' : 'poligono', subs: [{ f: true, p: v.map(([x, y]) => C.pt(x, y)) }] };
  }
  return null;
}

/** Rabisco do Moldador: traço longo e cheio de voltas sobre os objetos (apaga o que ele cobre). */
export const rabisco = (pts) => { if (!pts || pts.length < 8) return false; const b = C.limites([{ f: false, p: pts.map(([x, y]) => C.pt(x, y)) }]); if (!b) return false; let viradas = 0; for (let i = 2; i < pts.length; i++) { const a = [pts[i - 1][0] - pts[i - 2][0], pts[i - 1][1] - pts[i - 2][1]], c = [pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]; if (a[0] * c[0] + a[1] * c[1] < 0) viradas++; } return comprimento(pts) > Math.hypot(b.w, b.h) * 2.5 && viradas >= 3; };

/**
 * Distorção de marionete: mínimos quadrados móveis rígidos (Schaefer, McPhail e Warren, 2006) com números complexos.
 * P = alfinetes na posição original, Q = posição atual. Devolve o ponto (x, y) deformado.
 */
export function mover(P, Q, x, y) {
  if (!P.length) return [x, y]; let sw = 0, px = 0, py = 0, qx = 0, qy = 0;
  const w = P.map((p, i) => { const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; return d < 1e-9 ? -i - 1 : 1 / d; }); const exato = w.find((k) => k < 0); if (exato !== undefined) return Q[-exato - 1].slice();
  P.forEach((p, i) => { sw += w[i]; px += w[i] * p[0]; py += w[i] * p[1]; qx += w[i] * Q[i][0]; qy += w[i] * Q[i][1]; }); px /= sw; py /= sw; qx /= sw; qy /= sw;
  let re = 0, im = 0; P.forEach((p, i) => { const a = [p[0] - px, p[1] - py], b = [Q[i][0] - qx, Q[i][1] - qy]; re += w[i] * (a[0] * b[0] + a[1] * b[1]); im += w[i] * (a[0] * b[1] - a[1] * b[0]); });
  const m = Math.hypot(re, im), c = m > 1e-12 ? [re / m, im / m] : [1, 0], dx = x - px, dy = y - py; return [c[0] * dx - c[1] * dy + qx, c[1] * dx + c[0] * dy + qy];
}
/** Aplica a marionete a todos os pontos e alças de uma lista de subcaminhos (sem mudar a original). */
export const deformar = (subs, P, Q) => subs.map((s) => ({ ...s, p: s.p.map((q) => { const [x, y] = mover(P, Q, q.x, q.y), [ix, iy] = mover(P, Q, q.ix, q.iy), [ox, oy] = mover(P, Q, q.ox, q.oy); return { ...q, x, y, ix, iy, ox, oy }; }) }));
