// Aparência que depende de mais de um desenho: pincéis, largura variável, padrões e efeitos que trocam o objeto.
// visual(o) devolve os objetos simples que aparecem no lugar de `o`; a tela, o SVG, o PDF e "Expandir aparência" usam o mesmo resultado.
import * as C from '../caminho.js';
import * as D from './doc.js';
import { EF } from './efeitos.js';
import { contornar } from '../booleana.js';
const lig = (e) => e.on !== false, ehPx = (e) => e.id.startsWith('px:'), S0 = { tipo: 'cam', vis: true, op: 1, modo: 'normal', ef: [], fill: null, stroke: null, sw: 0, cap: 'butt', join: 'round', mit: 4, dash: [], al: 'c', regra: 'nonzero' };
export const forma = (subs, fill, x) => ({ ...S0, subs, fill, ...x }), grupo = (filhos, x) => ({ tipo: 'grupo', vis: true, op: 1, modo: 'normal', ef: [], filhos, ...x });
export const viva = (o) => !!(o.pincel || o.perfil || o.fill?.t === 'padrao' || o.stroke?.t === 'padrao' || o.ef?.some((e) => lig(e) && (ehPx(e) || EF[e.id]?.vis)));
export const simples = (p) => (p?.t === 'padrao' ? p.ps[0].c : p);

// ---------- amostras ao longo do caminho
/** Pontos a cada ~`passo`, com a normal e a distância. `canto` marca quinas. */
export function trilha(s, passo = 2) {
  const P = C.achatar(s, 0.1), o = []; if (P.length < 2) return { p: [], L: 0, f: s.f }; let L = 0; for (let i = 1; i < P.length; i++) L += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); if (!L) return { p: [], L: 0, f: s.f }; let d = 0; const st = Math.max(passo, L / 3000);
  for (let i = 1; i < P.length; i++) { const [a, b] = [P[i - 1], P[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1e-6) continue; const n = Math.max(1, Math.ceil(l / st)), t = Math.atan2(b[1] - a[1], b[0] - a[0]), u = o[o.length - 1], v = u ? Math.abs(Math.atan2(Math.sin(t - u.t), Math.cos(t - u.t))) : 0; if (u && v > 0.5) o.push({ ...u, t, quina: true }); for (let k = u ? 1 : 0; k <= n; k++) o.push({ x: a[0] + ((b[0] - a[0]) * k) / n, y: a[1] + ((b[1] - a[1]) * k) / n, t, d: d + (l * k) / n }); d += l; }
  return { p: o, L, f: s.f };
}
export function em(T, d) { const p = T.p; if (T.f) d = ((d % T.L) + T.L) % T.L; let a = 0, b = p.length - 1; while (b - a > 1) { const m = (a + b) >> 1; p[m].d <= d ? (a = m) : (b = m); } const A = p[a], B = p[b], k = Math.max(0, Math.min(1, (d - A.d) / (B.d - A.d || 1))), t = A.t + Math.atan2(Math.sin(B.t - A.t), Math.cos(B.t - A.t)) * k, e = d < 0 ? d : d > T.L ? d - T.L : 0; return { x: A.x + (B.x - A.x) * k + Math.cos(t) * e, y: A.y + (B.y - A.y) * k + Math.sin(t) * e, t }; }
const pol = (l) => ({ f: true, p: l.map((q) => C.pt(q[0], q[1])) }), gira = (l) => (C.area(l) < 0 ? [...l].reverse() : l);
/** Faixa de largura variável: meia(d, t) → [x, y] do centro até a borda esquerda. */
function fita(T, meia, ponta) {
  const o = []; let A = [], B = []; const fecha = () => { if (A.length > 1) o.push(pol(gira([...A, ...B.reverse()]))); A = []; B = []; }; T.p.forEach((q) => { if (q.quina) { fecha(); if (ponta) o.push(ponta(q)); } const [x, y] = meia(q); A.push([q.x + x, q.y + y]); B.push([q.x - x, q.y - y]); }); fecha(); if (ponta && !T.f && T.p.length) o.push(ponta(T.p[0]), ponta(T.p[T.p.length - 1])); return o;
}
const bola = (q, a, b, ang) => { const c = Math.cos(ang), s = Math.sin(ang), l = []; for (let i = 0; i < 20; i++) { const t = (i * Math.PI) / 10, x = a * Math.cos(t), y = b * Math.sin(t); l.push([q.x + x * c - y * s, q.y + x * s + y * c]); } return pol(gira(l)); };
/** Perfil: [[posição 0–1, largura 0–1], …] em linha suave. */
export const largEm = (pf, t) => { let i = 0; while (i < pf.length - 2 && t > pf[i + 1][0]) i++; const [a, x] = pf[i], [b, y] = pf[i + 1] || pf[i], k = Math.max(0, Math.min(1, (t - a) / (b - a || 1))), s = (1 - Math.cos(k * Math.PI)) / 2; return x + (y - x) * s; };
export const PERFIS = { uniforme: null, p1: [[0, 0], [0.5, 1], [1, 0]], p2: [[0, 1], [0.5, 0.25], [1, 1]], p3: [[0, 0.15], [0.25, 1], [0.75, 0.25], [1, 1]], p4: [[0, 1], [1, 0]], p5: [[0, 0], [0.2, 1], [1, 0]], p6: [[0, 0], [0.25, 0.9], [0.5, 0.35], [0.75, 0.9], [1, 0]] };

// ---------- pincéis
const rnd = (s) => { let a = (s * 2654435761) | 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const /** Nós novos onde o trecho é comprido no sentido do caminho, para a arte acompanhar a curva. */ divide = (s, esc) => s.map((q) => { const o = { ...q, p: q.p.map((p) => ({ ...p })) }, g = C.segmentos(o).map(([a, b]) => Math.min(60, Math.floor((Math.abs(b.x - a.x) * esc) / 8))); for (let i = g.length - 1; i >= 0; i--) for (let k = g[i]; k > 0; k--) C.dividir(o, i, k / (k + 1)); return o; }), porPonto = (s, f) => s.map((q) => ({ ...q, p: q.p.map((p) => C.pt(...f(p.x, p.y), ...f(p.ix, p.iy), ...f(p.ox, p.oy))) }));
/** Arte do pincel: caixa e formas em coordenadas próprias. Cor nula usa a cor do traçado. */
const arteCx = (f) => f.reduce((r, x) => D.uniao(r, C.limites(x.subs)), null);
function entorta(T, f, b, d0, comp, esc, vira) { return porPonto(divide(f.subs, comp / (b.w || 1)), (x, y) => { const q = em(T, d0 + ((x - b.x) / (b.w || 1)) * comp), k = (y - b.y - b.h / 2) * esc * (vira ? -1 : 1); return [q.x - Math.sin(q.t) * k, q.y + Math.cos(q.t) * k]; }); }
function pincelada(o, subs, B, cor) {
  const out = [], k = o.sw, junta = new Map(), por = (f, s) => { const c = f.c || cor, i = JSON.stringify([c, f.a || 1]); if (!junta.has(i)) { const x = forma([], c, { op: f.a || 1 }); junta.set(i, x); out.push(x); } junta.get(i).subs.push(...s); };
  for (const s of subs) {
    const T = trilha(s, Math.max(0.75, (B.tam || 4) * k * 0.2)); if (!T.p.length) continue;
    if (B.t === 'cali') { const a = (B.tam * k) / 2, b = Math.max(0.02, B.red / 100) * a, g = (-B.ang * Math.PI) / 180, c = Math.cos(g), e = Math.sin(g); por({}, fita(T, (q) => { const nx = -Math.sin(q.t), ny = Math.cos(q.t), u = nx * c + ny * e, v = -nx * e + ny * c, n = Math.hypot(a * u, b * v) || 1, X = (a * a * u) / n, Y = (b * b * v) / n; return [X * c - Y * e, X * e + Y * c]; }, (q) => bola(q, a, b, g))); }
    else if (B.t === 'cerdas') { const r = rnd(B.n || 12), R = (B.tam * k) / 2; for (let i = 0; i < B.n; i++) { const z = (r() * 2 - 1) * R, w = (R / B.n) * (1 + r() * 2), f = r() * 6, i0 = r() * 0.12, i1 = 1 - r() * 0.2; por({ a: B.op / 100 }, fita({ ...T, f: false, p: T.p.filter((q) => q.d >= i0 * T.L && q.d <= i1 * T.L).map((q) => ({ ...q, x: q.x - Math.sin(q.t) * (z + Math.sin(q.d / 30 + f)), y: q.y + Math.cos(q.t) * (z + Math.sin(q.d / 30 + f)) })) }, (q) => { const m = (w * Math.min(1, (q.d / T.L - i0) * 12, (i1 - q.d / T.L) * 6)) / 2; return [-Math.sin(q.t) * m, Math.cos(q.t) * m]; })); } }
    else {
      const b = arteCx(B.f); if (!b) continue; const e = ((B.esc || 100) / 100) * k;
      if (B.t === 'arte') { for (const f of B.f) por(f, entorta(T, f, b, 0, T.L, e, B.vira)); }
      else if (B.t === 'padrao') { const n = Math.min(800, Math.max(1, Math.round(T.L / (b.w * e * (1 + (B.esp || 0) / 100)))) ), c = T.L / n; for (let i = 0; i < n; i++) for (const f of B.f) por(f, entorta(T, f, b, i * c, c / (1 + (B.esp || 0) / 100), e, B.vira)); }
      else { const r = rnd(5), pa = Math.max(0.5, (Math.max(b.w, b.h) * e * (B.esp || 100)) / 100), n = Math.min(1500, Math.floor(T.L / pa)); for (let i = 0; i <= n - (T.f ? 1 : 0); i++) { const q = em(T, i * pa), z = e * (1 + (((r() * 2 - 1) * (B.vt || 0)) / 100)), ds = ((r() * 2 - 1) * (B.disp || 0) * b.h * e) / 100, g = (((B.gir || 0) + (r() * 2 - 1) * (B.vg || 0)) * Math.PI) / 180 + (B.pag ? 0 : q.t), c = Math.cos(g) * z, s2 = Math.sin(g) * z, X = b.x + b.w / 2, Y = b.y + b.h / 2, px = q.x - Math.sin(q.t) * ds, py = q.y + Math.cos(q.t) * ds; for (const f of B.f) por(f, C.transformar(f.subs, [c, s2, -s2, c, px - X * c + Y * s2, py - X * s2 - Y * c])); } }
    }
  } return out;
}
function comPerfil(o, subs, pf, cor) { const R = o.sw / 2, l = []; for (const s of subs) { const T = trilha(s, Math.max(0.75, Math.min(6, R * 0.4))); if (!T.p.length) continue; const m = (q) => R * largEm(pf, q.d / T.L); l.push(...fita(T, (q) => [-Math.sin(q.t) * m(q), Math.cos(q.t) * m(q)], (q) => { const r = q.quina || o.cap === 'round' ? m(q) : 0.001; return bola(q, r, r, 0); })); } return [forma(l, cor)]; }

// ---------- padrões
/** Ladrilhos de um padrão cobrindo `subs`: cada forma do padrão vira um objeto só, repetido. */
export function ladrilhar(P, subs, regra) {
  const b = C.limites(subs); if (!b) return null; const K = P.esc || 1, m = C.mult([1, 0, 0, 1, b.x + (P.dx || 0), b.y + (P.dy || 0)], C.mult(C.mGirar(P.ang || 0), C.mEscala(K, K))), inv = C.inversa(m), q = [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]].map((x) => C.aplicar(inv, ...x)), X = q.map((x) => x[0] / P.w), Y = q.map((x) => x[1] / P.h), i0 = Math.floor(Math.min(...X)) - 1, i1 = Math.ceil(Math.max(...X)) + 1, j0 = Math.floor(Math.min(...Y)) - 1, j1 = Math.ceil(Math.max(...Y)) + 1; if ((i1 - i0) * (j1 - j0) > 6000) return null;
  const fs = P.f.map((f) => { const l = []; for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) { const x = (i + (P.tipo === 'linha' && j & 1 ? 0.5 : 0)) * P.w, y = (j + (P.tipo === 'coluna' && i & 1 ? 0.5 : 0)) * P.h; l.push(...C.transformar(f.subs, C.mult(m, [1, 0, 0, 1, x, y]))); } return forma(l, f.c, f.s ? { stroke: f.s, sw: (f.sw || 1) * K } : {}); }); return grupo([...fs, forma(subs, null, { regra })], { recorte: true });
}

// ---------- o que aparece no lugar do objeto
export const px = { f: null, pede: null }; const cache = new WeakMap(), chave = (o) => (o.filhos ? [o.ef, o.op, o.modo, o.vis, o.recorte, ...o.filhos.flatMap(chave)] : [o.subs, o.fill, o.stroke, o.sw, o.cap, o.join, o.mit, o.dash, o.al, o.regra, o.ef, o.pincel, o.perfil, o.vis, o.op, o.modo, o.m?.join(), o.t, o.fonte, o.tam, o.peso, o.src]); export { chave };
const igual = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
export function visual(o, op = {}) {
  const P = o.ef?.filter((e) => lig(e) && ehPx(e)); if (P?.length) { const base = { ...o, op: 1, modo: 'normal', ef: o.ef.filter((e) => !ehPx(e)) }, r = px.f ? px.f(o, base, P, op) : (px.pede?.(op.pronto), null); return r ? [{ tipo: 'img', vis: true, bmp: r.c, w: r.w, h: r.h, m: [1, 0, 0, 1, r.x, r.y], op: o.op, modo: o.modo, ef: [] }] : [{ ...base, op: o.op, modo: o.modo }]; }
  const k = chave(o), z = o.subs || o.filhos || o, c = cache.get(z); if (c && igual(c.k, k)) return c.r; const r = monta(o); cache.set(z, { k, r }); return r;
}
function monta(o) {
  const b = { ...o, op: 1, modo: 'normal' }, fim = (l) => (l.length === 1 && l[0].op === 1 ? [{ ...l[0], op: o.op, modo: o.modo }] : [grupo(l, { op: o.op, modo: o.modo })]), i = (o.ef || []).findIndex((e) => lig(e) && EF[e.id]?.vis); if (i >= 0) { const e = o.ef[i], q = { ...b, ef: o.ef.filter((_, j) => j !== i) }, r = EF[e.id].vis(q, e.v); return fim(r || [q]); }
  if (o.tipo !== 'cam') return [{ ...o, fill: simples(o.fill), stroke: simples(o.stroke), pincel: null, perfil: null }]; const g = D.geo(o), l = [], cor = simples(o.stroke);
  if (o.fill?.t === 'padrao') l.push(ladrilhar(o.fill, g, o.regra) || { ...b, fill: simples(o.fill), stroke: null, pincel: null, perfil: null }); else if (o.fill) l.push({ ...b, stroke: null, pincel: null, perfil: null });
  if (o.stroke && o.sw > 0) { if (o.stroke.t === 'padrao') { const s = contornar(g, o.sw, o); l.push(ladrilhar(o.stroke, s, 'nonzero') || forma(s, cor)); } else if (o.pincel) l.push(...pincelada(o, g, o.pincel, cor)); else if (o.perfil) l.push(...comPerfil(o, g, o.perfil, cor)); else l.push({ ...b, fill: null }); }
  return fim(l);
}
/** Objetos prontos para outros programas: nada do que sobra depende do Vetor. */
export function assar(o) { if (viva(o)) return visual(o).flatMap((x) => (x === o ? [] : assar(x))); return [o.filhos ? { ...o, filhos: o.filhos.flatMap(assar) } : o]; }
/** Amostra do padrão para CSS (imagem SVG embutida). */
export const cssPadrao = (p) => `center/${Math.min(32, p.w)}px auto url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${p.w}" height="${p.h}" viewBox="0 0 ${p.w} ${p.h}"><path fill="#fff" d="M0 0H${p.w}V${p.h}H0Z"/>${p.f.map((f) => `<path d="${C.paraD(f.subs)}" fill="${f.c || 'none'}"${f.s ? ` stroke="${f.s}" stroke-width="${f.sw || 1}"` : ''}/>`).join('')}</svg>`)}")`;
