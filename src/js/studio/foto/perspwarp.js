// Editar › Distorção de perspectiva (decisão #201), com um plano: em "Layout" você encaixa os quatro cantos num plano
// da foto (uma fachada, o tampo de uma mesa); em "Deformar" arrasta os mesmos cantos e a camada inteira segue a
// homografia de um quadrilátero para o outro. "Endireitar" põe na vertical ou na horizontal as arestas do plano.
import { el } from '../../util.js';
import { homografia, inv3, mul3, deformar } from './transformar.js';
import { dePixels } from './plano.js';
import * as D from './doc.js';
import { endireitar } from './modos.js';

const U = { x: 0, y: 0, w: 1, h: 1 };
/** Homografia 3×3 que leva o quadrilátero q0 a q1 (cantos: sup. esq., sup. dir., inf. dir., inf. esq.). */
export const quadParaQuad = (q0, q1) => mul3(homografia(U, q1), inv3(homografia(U, q0)));

export function distorcaoPerspectiva(A) {
  const c = A.c, F = A.F; if (!c?.px || c.filhos || c.txt) return A.aviso('Escolha uma camada de pixels.'); if (F.T.perspWarp) return;
  const b = D.caixa(c) || { x: 0, y: 0, w: A.d.w, h: A.d.h }, i = Math.min(b.w, b.h) * 0.15, px0 = c.px.clone(), ant = F.atual();
  const lay = [[b.x + i, b.y + i], [b.x + b.w - i, b.y + i], [b.x + b.w - i, b.y + b.h - i], [b.x + i, b.y + b.h - i]];
  let alvo = lay.map((p) => [...p]), fase = 'layout', arr = -1, raf = 0;
  const local = (q) => q.map(([x, y]) => [x - c.x, y - c.y]);
  const previa = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { const l = px0.limites(); if (!l) return; const o = deformar({ ...l, d: px0.ler(l.x, l.y, l.w, l.h) }, quadParaQuad(local(lay), local(alvo))); c.px = dePixels(o.w, o.h, o.d, 4, o.x, o.y); A.mudou(); }); };
  const q = () => (fase === 'layout' ? lay : alvo), perto = (p) => { const t = 9 / A.v.z; return q().findIndex(([x, y]) => Math.hypot(x - p.x, y - p.y) < t); };
  const solta = () => { arr = -1; removeEventListener('pointerup', solta, true); };
  F.T.perspWarp = {
    multi: true,
    down(p) { arr = perto(p); if (arr >= 0) addEventListener('pointerup', solta, true); },
    move(p) { if (arr < 0) return; q()[arr] = [p.x, p.y]; if (fase === 'deformar') previa(); A.palco.sobrepor(); },
    sobre(g, _p, m) { const t = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]], Q = q().map(([x, y]) => t(x, y)); g.save(); g.strokeStyle = fase === 'layout' ? '#1a85ff' : '#ff9f1a'; g.fillStyle = 'rgba(26,133,255,.10)'; g.lineWidth = 1.5; g.beginPath(); Q.forEach((z, k) => (k ? g.lineTo(...z) : g.moveTo(...z))); g.closePath(); if (fase === 'layout') g.fill(); g.stroke(); g.setLineDash([3, 3]); g.lineWidth = 1; for (let k = 1; k < 3; k++) { const f = k / 3, a = [Q[0][0] + (Q[1][0] - Q[0][0]) * f, Q[0][1] + (Q[1][1] - Q[0][1]) * f], z = [Q[3][0] + (Q[2][0] - Q[3][0]) * f, Q[3][1] + (Q[2][1] - Q[3][1]) * f], a2 = [Q[0][0] + (Q[3][0] - Q[0][0]) * f, Q[0][1] + (Q[3][1] - Q[0][1]) * f], z2 = [Q[1][0] + (Q[2][0] - Q[1][0]) * f, Q[1][1] + (Q[2][1] - Q[1][1]) * f]; g.beginPath(); g.moveTo(...a); g.lineTo(...z); g.moveTo(...a2); g.lineTo(...z2); g.stroke(); } g.setLineDash([]); g.fillStyle = '#fff'; for (const z of Q) { g.beginPath(); g.rect(z[0] - 4, z[1] - 4, 8, 8); g.fill(); g.stroke(); } g.restore(); },
  };
  const B = (text, f, x = {}) => el('button', { type: 'button', class: 'btn', text, onclick: f, ...x });
  const bL = B('Layout', () => trocaFase('layout'), { 'aria-pressed': 'true' }), bD = B('Deformar', () => trocaFase('deformar'), { 'aria-pressed': 'false' }), extras = el('span', { class: 'es-pw-extra', hidden: true }, B('Endireitar verticais', () => { alvo = endireitar(alvo, 'v'); previa(); A.palco.sobrepor(); }), B('Endireitar horizontais', () => { alvo = endireitar(alvo, 'h'); previa(); A.palco.sobrepor(); }));
  const barra = el('div', { class: 'es-pw', role: 'toolbar', 'aria-label': 'Distorção de perspectiva' }, el('strong', { text: 'Distorção de perspectiva' }), bL, bD, extras, el('span', { class: 'grow' }), B('Cancelar', () => fim(false)), B('Aplicar', () => fim(true), { class: 'btn primary' }));
  const trocaFase = (f) => { fase = f; bL.setAttribute('aria-pressed', String(f === 'layout')); bD.setAttribute('aria-pressed', String(f === 'deformar')); extras.hidden = f !== 'deformar'; if (f === 'deformar') previa(); A.palco.sobrepor(); };
  const tecla = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fim(false); } else if (e.key === 'Enter' && !e.target.closest?.('input,textarea')) { e.preventDefault(); e.stopPropagation(); fim(true); } };
  function fim(ok) { cancelAnimationFrame(raf); removeEventListener('keydown', tecla, true); solta(); barra.remove(); delete F.T.perspWarp; F.trocar(ant, 'perspWarp'); if (ok && fase === 'deformar') { const l = px0.limites(); if (l) { const o = deformar({ ...l, d: px0.ler(l.x, l.y, l.w, l.h) }, quadParaQuad(local(lay), local(alvo))); c.px = dePixels(o.w, o.h, o.d, 4, o.x, o.y); } A.mudou(); A.registrar('Distorção de perspectiva'); } else { c.px = px0; A.mudou(); } A.palco.sobrepor(); A.distorcao = null; }
  A.host.append(barra); addEventListener('keydown', tecla, true); F.trocar('perspWarp', ant); A.palco.sobrepor();
  A.distorcao = { lay, get alvo() { return alvo; }, set alvo(v) { alvo = v; }, fase: (f) => trocaFase(f), fim, previa };
  return A.distorcao;
}
