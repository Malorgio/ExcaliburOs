// Widget de canto do Vetor (decisão #199): com a Seleção direta num caminho, cada canto reto mostra um círculo pequeno
// por dentro; arrastar arredonda. Com pontos marcados, só esses cantos; sem pontos marcados, todos. O arredondamento vai
// para o caminho (não fica "vivo": depois de arredondado, o canto deixa de ser reto e o widget some dele).
import * as C from '../caminho.js';

const reto = (a, b) => C.reto(a, b);
/** Cantos retos de um caminho: posição, direções das arestas (unitárias) e meio-ângulo. */
export function cantosRetos(subs) {
  const o = []; subs.forEach((q, s) => { const N = q.p.length; if (N < 3 && !q.f) return; q.p.forEach((c, i) => { if (!q.f && (i === 0 || i === N - 1)) return; const a = q.p[(i - 1 + N) % N], b = q.p[(i + 1) % N]; if (!reto(a, c) || !reto(c, b)) return; const la = Math.hypot(a.x - c.x, a.y - c.y), lb = Math.hypot(b.x - c.x, b.y - c.y); if (la < 1e-6 || lb < 1e-6) return; const u = [(a.x - c.x) / la, (a.y - c.y) / la], v = [(b.x - c.x) / lb, (b.y - c.y) / lb], bx = u[0] + v[0], by = u[1] + v[1], bl = Math.hypot(bx, by); if (bl < 1e-6) return; const cosT = (u[0] * bx + u[1] * by) / bl; o.push({ s, i, x: c.x, y: c.y, u, v, bis: [bx / bl, by / bl], th: Math.acos(Math.max(-1, Math.min(1, cosT))), la, lb }); }); }); return o;
}
/** Distância da tangente (k) para que o meio do arco fique a `t` do canto, pela bissetriz. */
export const kDeT = (t, th) => (t <= 0 ? 0 : (t * Math.cos(th)) / Math.max(1e-6, 1 - Math.sin(th)));
/** Arredonda os cantos escolhidos (Set de "s:i", ou null = todos os retos) com tangente k. */
export function arredondar(subs, k, quais) {
  const alvo = new Set(cantosRetos(subs).filter((z) => !quais || quais.has(`${z.s}:${z.i}`)).map((z) => `${z.s}:${z.i}`));
  return subs.map((q, s) => { const N = q.p.length, p = []; q.p.forEach((c, i) => { if (!alvo.has(`${s}:${i}`) || k <= 0) { p.push({ ...c }); return; } const a = q.p[(i - 1 + N) % N], b = q.p[(i + 1) % N], la = Math.hypot(a.x - c.x, a.y - c.y), lb = Math.hypot(b.x - c.x, b.y - c.y), r = Math.min(k, la / 2, lb / 2), u = [(a.x - c.x) / la, (a.y - c.y) / la], v = [(b.x - c.x) / lb, (b.y - c.y) / lb], h = r * 0.4477; p.push(C.pt(c.x + u[0] * r, c.y + u[1] * r, c.x + u[0] * r, c.y + u[1] * r, c.x + u[0] * h, c.y + u[1] * h), C.pt(c.x + v[0] * r, c.y + v[1] * r, c.x + v[0] * h, c.y + v[1] * h, c.x + v[0] * r, c.y + v[1] * r)); }); return { ...q, p }; });
}

/** Liga o widget à Seleção direta. `camSel()` dá os caminhos selecionados; `chv(o, s, i)` a chave do ponto em A.pts. */
export function instalarCanto(A, T, { camSel, chv }) {
  const ds = T.directSelection; if (!ds) return; let w = null; const OFF = 14;
  const alvo = () => { if (A.ver.cantoWidget === false) return null; const l = camSel(); if (l.length !== 1 || l[0].tipo !== 'cam' || l[0].trava) return null; return l[0]; };
  const marcados = (o) => { if (!A.pts?.size) return null; const s = new Set(); o.subs.forEach((q, j) => q.p.forEach((_, i) => { if (A.pts.has(chv(o, j, i))) s.add(`${j}:${i}`); })); return s.size ? s : null; };
  const widgets = (o) => { const q = marcados(o), d = OFF / A.v.z; return cantosRetos(o.subs).filter((z) => !q || q.has(`${z.s}:${z.i}`)).map((z) => ({ ...z, wx: z.x + z.bis[0] * d, wy: z.y + z.bis[1] * d })); };
  T.directSelection = {
    ...ds,
    down(p) { const o = alvo(); if (o) { const t = 6 / A.v.z, z = widgets(o).find((q) => Math.hypot(q.wx - p.x, q.wy - p.y) < t); if (z) { w = { o, z, orig: o.subs, q: marcados(o) }; return; } } w = null; ds.down(p); },
    move(p) { if (!w) return ds.move(p); const { z } = w, t = (p.x - z.x) * z.bis[0] + (p.y - z.y) * z.bis[1]; w.k = kDeT(t, z.th); w.o.subs = arredondar(w.orig, w.k, w.q); A.dica = `Raio do canto: ${Math.round(w.k * Math.tan(z.th) * 10) / 10} pt`; A.mudou(); },
    up(p) { if (!w) return ds.up(p); const f = w.k > 0; w = null; A.dica = null; if (f) { A.pts = null; A.registrar('Arredondar cantos'); A.mudouSel(); } A.palco.sobrepor(); },
    sobre(c, p, m) { ds.sobre?.(c, p, m); const o = !w && alvo(); if (!o) return; c.save(); c.strokeStyle = '#4f80ff'; c.fillStyle = '#fff'; c.lineWidth = 1; for (const z of widgets(o).slice(0, 400)) { const [x, y] = p.paraTela(z.wx, z.wy, m); c.beginPath(); c.arc(x, y, 3.5, 0, Math.PI * 2); c.fill(); c.stroke(); c.beginPath(); c.arc(x, y, 1.2, 0, Math.PI * 2); c.fillStyle = '#4f80ff'; c.fill(); c.fillStyle = '#fff'; } c.restore(); },
  };
}
