// Grade de perspectiva do Vetor (decisão #175): ferramenta (⇧P), desenho da grade e formas desenhadas no plano ativo.
// As contas ficam em perspectiva.js (puro, com teste).
import * as D from './doc.js';
import * as C from '../caminho.js';
import * as PE from './perspectiva.js';

const COR = { esq: '#2f7fd8', chao: '#2e9e5b', dir: '#e07b28' }, NOME = { esq: 'Plano esquerdo', chao: 'Plano do chão', dir: 'Plano direito' };
const BOT = [['esq', 'Esq.'], ['chao', 'Chão'], ['dir', 'Dir.'], [null, 'Nenhum']];
const botoes = () => BOT.map(([k, t], i) => ({ k, t, x: 12 + i * 58, y: 12, w: 54, h: 22 }));

/** Desenha a grade (chamado pela camada de sobreposição do palco quando Exibir › Grade de perspectiva está ligada). */
export function desenharGrade(c, p, m, G, vis) {
  if (!G) return; const T = (x, y) => p.paraTela(x, y, m); c.save(); c.lineWidth = 1;
  for (const pl of PE.PLANOS) {
    c.strokeStyle = COR[pl]; c.globalAlpha = G.ativo === pl ? 0.75 : 0.35; c.beginPath();
    for (const [a, b, x, y] of PE.linhas(G, pl)) { c.moveTo(...T(a, b)); c.lineTo(...T(x, y)); } c.stroke();
  }
  if (G.reg) { c.globalAlpha = 0.9; c.strokeStyle = '#555'; c.fillStyle = '#333'; c.font = '10px system-ui, sans-serif'; c.beginPath(); for (const [a, b, x, y, t] of PE.reguas(G)) { const p1 = T(a, b), p2 = T(x, y); c.moveTo(...p1); c.lineTo(...p2); if (t) c.fillText(t, p2[0] + 3, p2[1] + 3); } c.stroke(); }
  c.globalAlpha = 0.6; c.strokeStyle = '#888'; c.setLineDash([6, 4]); c.beginPath(); c.moveTo(...T(vis.x - vis.w, G.hz)); c.lineTo(...T(vis.x + vis.w * 2, G.hz)); c.stroke(); c.setLineDash([]); // horizonte
  c.restore();
}

export function ferramentasPersp(A, T, { alvo, sel, usavel }) {
  let g = null; const d = () => A.d;
  const grade = () => { if (!d().persp) d().persp = PE.padrao(d().pr[d().pa] || { x: 0, y: 0, w: 612, h: 792 }); return d().persp; };
  const preso = (o) => o.pp && o.tipo === 'cam' && PE.assinatura(o.subs) === o.pp.u; // ainda segue a grade?
  /** Recalcula os objetos em perspectiva depois que a grade muda; quem foi editado por fora deixa de seguir a grade. */
  const refazer = (A.perspRefazer = () => {
    const G = d().persp; if (!G) return;
    for (const o of D.todos(d().camadas)) if (o.pp) { if (!preso(o)) { delete o.pp; continue; } const s = PE.colocar(G, o.pp); if (s) { o.subs = s; o.pp = { ...o.pp, u: PE.assinatura(s) }; } }
  });
  /** Formas desenhadas por arraste (retângulo, elipse…) com a grade visível e um plano ativo vão para o plano. */
  A.naGrade = (o, a, b) => {
    const G = d().persp; if (!A.ver.persp || !G?.ativo || !o.subs.length) return;
    const P = PE.noPlano(G, G.ativo, ...a), Q = PE.noPlano(G, G.ativo, ...b); if (!P || !Q) return;
    const bb = C.limites(o.subs); if (!bb) return; const f = PE.encaixar(o.subs, bb, P, Q), pp = { pl: G.ativo, f, dx: 0, dy: 0 }, s = PE.colocar(G, pp); if (!s) return;
    o.subs = s; o.pp = { ...pp, u: PE.assinatura(s) };
  };
  const enc = (G, v) => (G.enc ? Math.round(v / (G.k / 2)) * (G.k / 2) : v);

  T.perspectiveGrid = {
    down(p) {
      if (!A.ver.persp) { A.ver.persp = true; A.casca.atualizar(); } const G = grade();
      const b = botoes().find((q) => p.sx >= q.x && p.sx <= q.x + q.w && p.sy >= q.y && p.sy <= q.y + q.h);
      if (b) { G.ativo = b.k; g = null; A.mudou(); A.registrar('Plano ativo'); A.palco.sobrepor(); return; }
      if (!G.trava) { const h = PE.alcas(G).find((q) => Math.hypot(q.x - p.x, q.y - p.y) < 8 / (A.v.z || 1)); if (h) { g = { alca: h.id }; return; } }
      const o = alvo(p.x, p.y);
      if (o && o.tipo === 'cam' && usavel(o)) {
        let pp = preso(o) ? o.pp : null; const pl = pp?.pl || G.ativo;
        if (!pl) { g = null; return A.aviso('Escolha um plano (1 esquerdo, 2 chão, 3 direito) para pôr o objeto em perspectiva.'); }
        const P = PE.noPlano(G, pl, p.x, p.y); if (!P) { g = null; return A.aviso('Esse ponto fica além do horizonte deste plano.'); }
        if (!pp) { const bb = C.limites(o.subs); pp = { pl, f: PE.mover(o.subs, -(bb.x + bb.w / 2), -(bb.y + bb.h / 2)), dx: P[0], dy: P[1] }; } // objeto chapado: entra no plano com o centro sob o ponteiro
        sel([o]); g = { o, pp, P, dx: pp.dx, dy: pp.dy, novo: !preso(o) }; if (g.novo) this.move(p); return;
      }
      g = null;
    },
    move(p) {
      if (!g) return; const G = d().persp;
      if (g.alca) { d().persp = PE.arrastar(G, g.alca, p.x, p.y); refazer(); g.foi = true; A.mudou(); A.palco.sobrepor(); return; }
      const Q = PE.noPlano(G, g.pp.pl, p.x, p.y); if (!Q) return;
      const pp = { ...g.pp, dx: enc(G, g.dx + Q[0] - g.P[0]), dy: enc(G, g.dy + Q[1] - g.P[1]) }, s = PE.colocar(G, pp); if (!s) return;
      g.o.subs = s; g.o.pp = { ...pp, u: PE.assinatura(s) }; g.foi = true; A.mudou(); A.palco.sobrepor();
    },
    up() { const f = g?.foi; const n = g?.alca ? 'Editar grade de perspectiva' : 'Mover em perspectiva'; g = null; if (f) { A.registrar(n); A.mudouSel(); } A.palco.sobrepor(); },
    tecla(e) {
      if (e.metaKey || e.ctrlKey || e.altKey || !['1', '2', '3', '4'].includes(e.key)) return false;
      const G = grade(); G.ativo = { 1: 'esq', 2: 'chao', 3: 'dir', 4: null }[e.key]; if (!A.ver.persp) A.ver.persp = true; A.mudou(); A.palco.sobrepor(); A.casca.atualizar(); return true;
    },
    sobre(c, p, m) {
      const G = d().persp; if (!G || !A.ver.persp) return; c.save(); c.font = '11px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      for (const q of botoes()) { const on = G.ativo === q.k; c.fillStyle = on ? (q.k ? COR[q.k] : '#666') : 'rgba(255,255,255,0.92)'; c.strokeStyle = q.k ? COR[q.k] : '#888'; c.beginPath(); c.roundRect(q.x + 0.5, q.y + 0.5, q.w, q.h, 5); c.fill(); c.stroke(); c.fillStyle = on ? '#fff' : '#222'; c.fillText(q.t, q.x + q.w / 2, q.y + q.h / 2 + 0.5); }
      if (!G.trava) for (const h of PE.alcas(G)) { const [x, y] = p.paraTela(h.x, h.y, m); c.fillStyle = '#fff'; c.strokeStyle = h.id[0] === 'v' ? '#c0392b' : '#333'; c.lineWidth = 1.5; c.beginPath(); if (h.id[0] === 'v') c.arc(x, y, 5, 0, 7); else c.rect(x - 4, y - 4, 8, 8); c.fill(); c.stroke(); }
      c.restore();
    },
  };
  A.nomePlano = (k) => NOME[k] || 'Nenhum plano';
}
