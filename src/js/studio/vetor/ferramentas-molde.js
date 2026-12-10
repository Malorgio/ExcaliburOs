// Moldador e Distorção de marionete do Vetor (decisão #172). As contas ficam em moldador.js (puro, com teste).
import * as D from './doc.js';
import * as C from '../caminho.js';
import * as MA from './malha.js';
import { reconhecer, rabisco, deformar } from './moldador.js';

export function ferramentasMolde(A, T, { alvo, tol, camSel, sel, inserir, novo, usavel }) {
  let g = null; const d = () => A.d;
  const traco = (c, p, m, l) => { c.strokeStyle = '#4f80ff'; c.lineWidth = 1.5; c.beginPath(); l.forEach((q, i) => { const z = p.paraTela(...q, m); i ? c.lineTo(...z) : c.moveTo(...z); }); c.stroke(); };

  // ---------- Moldador: desenha à mão e vira forma limpa; rabiscar por cima de um objeto o apaga
  T.shaper = {
    down(p) { g = { l: [[p.x, p.y]] }; },
    move(p) { if (!g) return; g.l.push([p.x, p.y]); A.palco.sobrepor(); },
    up() {
      const l = g?.l; g = null; A.palco.sobrepor(); if (!l || l.length < 3) return;
      if (rabisco(l)) {
        const cv = document.createElement('canvas').getContext('2d'), fora = [];
        for (const o of D.todos(d().camadas)) if (o.tipo === 'cam' && usavel(o)) { const ca = D.caminho(o.subs); if (l.filter(([x, y]) => cv.isPointInPath(ca, x, y)).length >= l.length * 0.5) fora.push(o.id); }
        if (!fora.length) return A.aviso('Rabisque por cima de um objeto para apagá-lo.');
        D.remover(d(), fora); sel([]); A.mudou(); A.registrar('Moldador: apagar'); return;
      }
      const r = reconhecer(l); if (!r) return A.aviso('O Moldador não reconheceu a forma. Desenhe um traço, círculo, retângulo, triângulo ou polígono.');
      inserir(novo(r.subs, r.tipo === 'linha' ? { fill: null, stroke: A.ap.stroke || '#000000' } : {}), 'Moldador');
    },
    sobre(c, p, m) { if (g) traco(c, p, m, g.l); },
  };

  // ---------- Distorção de marionete: clique põe alfinetes no objeto selecionado, arrastar um alfinete deforma o
  // resto em volta, ⌥-clique tira o alfinete. Os alfinetes valem enquanto a seleção for a mesma.
  let pv = null; const R = () => 8 / A.v.z;
  const preparar = (p) => {
    let o = camSel(); if (!o.length) { const a = alvo(p.x, p.y, true); if (a?.subs && usavel(a)) { sel([a]); o = [a]; } } if (!o.length) return null;
    const chave = o.map((x) => x.id).join(',');
    // seleção nova, ou desfazer/outra ferramenta mudou o objeto: os alfinetes antigos não valem mais
    if (!pv || pv.chave !== chave || mexeu()) pv = { chave, o, P: [], Q: [], base: new Map(o.map((x) => [x.id, x.subs])), ult: new Map(o.map((x) => [x.id, x.subs])) };
    return pv;
  };
  const mexeu = () => pv.o.some((x) => x.subs !== pv.ult.get(x.id));
  const aplicar = () => { for (const o of pv.o) { o.subs = pv.P.length ? deformar(pv.base.get(o.id), pv.P, pv.Q) : pv.base.get(o.id); pv.ult.set(o.id, o.subs); } A.mudou(); };
  T.puppetWarp = {
    down(p) {
      const v = preparar(p); if (!v) { g = null; return A.aviso('Selecione um objeto e clique nele para pôr alfinetes.'); }
      const i = v.Q.findIndex((q) => Math.hypot(q[0] - p.x, q[1] - p.y) < R());
      if (p.e?.altKey) { if (i >= 0) { v.P.splice(i, 1); v.Q.splice(i, 1); v.base = new Map(v.o.map((x) => [x.id, x.subs])); v.P = v.Q.map((q) => q.slice()); aplicar(); A.registrar('Remover alfinete'); } g = null; A.palco.sobrepor(); return; }
      if (i >= 0) { g = { i }; v.ativo = i; A.palco.sobrepor(); return; }
      // alfinete novo: congela a deformação atual como base (o original do alfinete é onde ele foi posto)
      v.base = new Map(v.o.map((x) => [x.id, x.subs])); v.P = v.Q.map((q) => q.slice()); v.P.push([p.x, p.y]); v.Q.push([p.x, p.y]); v.ativo = v.Q.length - 1; g = { i: v.ativo, novo: true }; A.palco.sobrepor();
    },
    move(p) { if (!g || !pv) return; pv.Q[g.i] = [p.x, p.y]; g.foi = true; aplicar(); A.palco.sobrepor(); },
    up() { const f = g?.foi; g = null; if (f) A.registrar('Distorção de marionete'); A.palco.sobrepor(); },
    tecla(e) { if (!pv || pv.ativo == null || mexeu() || !['Delete', 'Backspace'].includes(e.key)) return false; pv.P.splice(pv.ativo, 1); pv.Q.splice(pv.ativo, 1); pv.ativo = null; pv.base = new Map(pv.o.map((x) => [x.id, x.subs])); pv.P = pv.Q.map((q) => q.slice()); aplicar(); A.palco.sobrepor(); return true; },
    sobre(c, p, m) {
      if (!pv || pv.chave !== camSel().map((x) => x.id).join(',') || mexeu()) return;
      pv.Q.forEach((q, i) => { const z = p.paraTela(...q, m); c.lineWidth = 1.5; c.strokeStyle = '#4f80ff'; c.fillStyle = i === pv.ativo ? '#4f80ff' : '#fff'; c.beginPath(); c.arc(...z, 5, 0, 7); c.fill(); c.stroke(); c.fillStyle = i === pv.ativo ? '#fff' : '#4f80ff'; c.beginPath(); c.arc(...z, 1.6, 0, 7); c.fill(); });
    },
  };
  // ---------- Malha (#174), como no Illustrator: clicar dentro de um caminho fechado cria a malha (ou põe uma linha e uma
  // coluna novas no ponto), e o ponto novo ganha a cor de preenchimento atual. Arrastar um ponto o move; ⇧-clique pinta o
  // ponto com o preenchimento atual; ⌥-clique tira a linha e a coluna do ponto.
  let ms = null; const corAtual = () => (typeof A.ap.fill === 'string' && /^#[0-9a-f]{6}$/i.test(A.ap.fill) ? A.ap.fill : null);
  const pontoMalha = (p) => { for (const o of camSel()) if (o.malha) for (let j = 0; j < o.malha.p.length; j++) for (let i = 0; i < o.malha.p[j].length; i++) { const q = o.malha.p[j][i]; if (Math.hypot(q.x - p.x, q.y - p.y) < tol() * 1.4) return { o, i, j }; } return null; };
  T.mesh = {
    down(p) {
      const k = pontoMalha(p);
      if (k) {
        ms = { id: k.o.id, i: k.i, j: k.j };
        if (p.e?.altKey) { k.o.malha = MA.remover(k.o.malha, k.i, k.j); ms = null; A.mudou(); A.registrar('Excluir linha da malha'); g = null; return; }
        if (p.e?.shiftKey) { const c = corAtual(); if (!c) return A.aviso('Escolha uma cor chapada no preenchimento para pintar o ponto.'); k.o.malha = MA.pintar(k.o.malha, k.i, k.j, c); A.mudou(); A.registrar('Cor do ponto da malha'); g = null; return; }
        g = { o: k.o, i: k.i, j: k.j }; A.palco.sobrepor(); return;
      }
      const a = alvo(p.x, p.y, true);
      if (!a || a.tipo !== 'cam' || !usavel(a) || !a.subs.some((s) => s.f)) { g = null; ms = null; A.palco.sobrepor(); return A.aviso('Clique dentro de um caminho fechado para criar a malha.'); }
      if (!a.malha) a.malha = MA.criar(C.limites(a.subs), 1, 1, typeof a.fill === 'string' ? a.fill : '#ffffff');
      const uv = MA.onde(a.malha, p.x, p.y); if (!uv) { g = null; A.palco.sobrepor(); return; }
      const r = MA.inserir(a.malha, uv.u, uv.v, corAtual()); a.malha = r.M; sel([a]); ms = { id: a.id, i: r.i, j: r.j }; g = { o: a, i: r.i, j: r.j, novo: true }; A.mudou(); A.palco.sobrepor();
    },
    move(p) { if (!g) return; g.o.malha = MA.mover(g.o.malha, g.i, g.j, p.x, p.y); g.foi = true; A.mudou(); A.palco.sobrepor(); },
    up() { const f = g?.foi || g?.novo; g = null; if (f) A.registrar('Malha'); A.palco.sobrepor(); },
    sobre(c, p, m) {
      const t = (q) => p.paraTela(q.x, q.y, m); c.save(); c.lineWidth = 1; c.strokeStyle = '#4f80ff';
      for (const o of camSel()) if (o.malha) {
        const P = o.malha.p; c.beginPath(); P.forEach((l) => l.forEach((q, i) => (i ? c.lineTo(...t(q)) : c.moveTo(...t(q))))); for (let i = 0; i < P[0].length; i++) P.forEach((l, j) => (j ? c.lineTo(...t(l[i])) : c.moveTo(...t(l[i])))); c.stroke();
        P.forEach((l, j) => l.forEach((q, i) => { const z = t(q), at = ms && ms.id === o.id && ms.i === i && ms.j === j; c.fillStyle = at ? '#4f80ff' : '#fff'; c.fillRect(z[0] - 3, z[1] - 3, 6, 6); c.strokeRect(z[0] - 3, z[1] - 3, 6, 6); }));
      }
      c.restore();
    },
  };

  // ---------- Texto de toque (#173): clique num caractere de um texto; arrastar o miolo move, a bolinha de cima gira e
  // o canto superior direito escala. Delete restaura o caractere. O texto continua editável (o.toque guarda os ajustes).
  let tq = null; const G = (o, q) => C.mult(o.m, q.m), achaGlifo = (o, i) => D.glifos(o).find((q) => q.i === i);
  const caixaG = (q, o) => ({ x0: -q.w / 2, x1: q.w / 2, y0: q.alt - o.tam * 0.78, y1: q.alt + o.tam * 0.12 });
  const pontosG = (o, q) => { const b = caixaG(q, o), M = G(o, q), at = (x, y) => C.aplicar(M, x, y), k = 14 / A.v.z / Math.max(0.05, Math.hypot(M[2], M[3])); return { cantos: [at(b.x0, b.y0), at(b.x1, b.y0), at(b.x1, b.y1), at(b.x0, b.y1)], giro: at(0, b.y0 - k), escala: at(b.x1, b.y0), centro: at(0, q.alt - o.tam * 0.33), M, b }; };
  const glifoEm = (o, x, y) => { for (const q of D.glifos(o)) { const b = caixaG(q, o), [u, v] = C.aplicar(C.inversa(G(o, q)), x, y); if (u >= b.x0 - 1 && u <= b.x1 + 1 && v >= b.y0 && v <= b.y1) return q; } return null; };
  const renovar = () => { const r = tq && D.achar(d(), tq.o.id); if (!r || r.o.tipo !== 'texto') tq = null; else tq.o = r.o; return tq; }; // desfazer troca o objeto por uma cópia
  const ajustar = (o, i, f) => { const at = o.toque?.[i] || {}; o.toque = { ...(o.toque || {}), [i]: { ...at, ...f } }; delete o._l; A.mudou(); };
  T.touchType = {
    down(p) {
      if (renovar()) { const o = tq.o, q = achaGlifo(o, tq.i); if (q) { const P = pontosG(o, q), t = o.toque?.[tq.i] || {}, perto = (z) => Math.hypot(z[0] - p.x, z[1] - p.y) < tol() * 1.6;
        if (perto(P.giro)) { g = { modo: 'girar', a0: Math.atan2(p.y - P.centro[1], p.x - P.centro[0]), r0: t.r || 0, c: P.centro }; return; }
        if (perto(P.escala)) { g = { modo: 'escala', d0: Math.hypot(p.x - P.centro[0], p.y - P.centro[1]) || 1, s0: t.s ?? 1, c: P.centro }; return; } } }
      const a = alvo(p.x, p.y, true), o = a?.tipo === 'texto' && !a.cam && !a.vert && usavel(a) ? a : tq?.o, q = o && glifoEm(o, p.x, p.y);
      if (!q) { tq = null; g = null; A.palco.sobrepor(); if (!a) return; return A.aviso('Clique num caractere de um texto (não vale texto em caminho nem vertical).'); }
      if (!d().sel.includes(o.id)) sel([o]); tq = { o, i: q.i }; const t = o.toque?.[q.i] || {}, inv = C.inversa([...o.m.slice(0, 4), 0, 0]);
      g = { modo: 'mover', inv, p0: C.aplicar(inv, p.x, p.y), dx: t.dx || 0, dy: t.dy || 0 }; A.palco.sobrepor();
    },
    move(p) {
      if (!g || !tq) return; const { o, i } = tq;
      if (g.modo === 'mover') { const [u, v] = C.aplicar(g.inv, p.x, p.y); ajustar(o, i, { dx: g.dx + u - g.p0[0], dy: g.dy + v - g.p0[1] }); }
      else if (g.modo === 'girar') { let r = g.r0 + ((Math.atan2(p.y - g.c[1], p.x - g.c[0]) - g.a0) * 180) / Math.PI; if (p.e?.shiftKey) r = Math.round(r / 15) * 15; ajustar(o, i, { r: +r.toFixed(2) }); A.dica = `${Math.round(r)}°`; }
      else { const s = Math.min(20, Math.max(0.05, (g.s0 * Math.hypot(p.x - g.c[0], p.y - g.c[1])) / g.d0)); ajustar(o, i, { s: +s.toFixed(3) }); A.dica = `${Math.round(s * 100)}%`; }
      g.foi = true; A.palco.sobrepor();
    },
    up() { const f = g?.foi; g = null; A.dica = null; if (f) A.registrar('Texto de toque'); A.palco.sobrepor(); },
    tecla(e) {
      if (!renovar()) return false; if (e.key === 'Escape') { tq = null; A.palco.sobrepor(); return true; }
      if (e.key === 'Delete' || e.key === 'Backspace') { const { o, i } = tq; if (o.toque?.[i]) { const r = { ...o.toque }; delete r[i]; o.toque = r; delete o._l; A.mudou(); A.registrar('Restaurar caractere'); } A.palco.sobrepor(); return true; }
      return false;
    },
    sobre(c, p, m) {
      if (!renovar()) return; const q = achaGlifo(tq.o, tq.i); if (!q) return; const P = pontosG(tq.o, q), t = (z) => p.paraTela(...z, m);
      c.save(); c.strokeStyle = '#4f80ff'; c.lineWidth = 1; c.beginPath(); P.cantos.forEach((z, i) => (i ? c.lineTo(...t(z)) : c.moveTo(...t(z)))); c.closePath(); const topo = t(C.aplicar(P.M, 0, P.b.y0)); c.moveTo(...topo); c.lineTo(...t(P.giro)); c.stroke();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(...t(P.giro), 4, 0, 7); c.fill(); c.stroke(); const e = t(P.escala); c.fillRect(e[0] - 3.5, e[1] - 3.5, 7, 7); c.strokeRect(e[0] - 3.5, e[1] - 3.5, 7, 7); c.restore();
    },
  };
}
