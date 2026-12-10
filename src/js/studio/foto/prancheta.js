// Pranchetas do Foto (decisão #176), como no Photoshop: um documento com várias telas lado a lado. A prancheta é um grupo
// de topo com pb = { x, y, w, h, fundo } (relativo ao x, y do grupo); o compositor recorta o conteúdo nela (doc.js).
// A tela do documento cresce e encolhe para caber todas; o palco mostra cinza entre elas.
import { pickSave } from '../../api.js';
import { dialogo } from '../ui.js';
import { Pdf } from '../pdf.js';
import * as D from './doc.js';
import { EDICAO } from './transformar.js';
import { paraTela, gravarBytes, bytesDe } from './foto.js';

const ESP = 60; // espaço entre pranchetas criadas com +
const nomeLivre = (d) => { const n = new Set(D.pranchetas(d).map((c) => c.nome)); let i = 1; while (n.has(`Prancheta ${i}`)) i++; return `Prancheta ${i}`; };
/** Prancheta da camada ativa (ela mesma ou a que a contém). */
export function pbAtiva(d) {
  const at = new Set(d.ativas); for (const c of D.pranchetas(d)) for (const q of D.todas([c])) if (at.has(q.id)) return c; return null;
}
/** Primeira prancheta num documento comum: tudo o que existe vai para dentro dela, do tamanho da tela. */
function iniciar(d) {
  if (D.pranchetas(d).length) return; const l = d.camadas.splice(0); for (const c of D.todas(l)) if (c.fundo) c.fundo = false;
  d.camadas.push(D.camada({ tipo: 'grupo', nome: nomeLivre(d), filhos: l, pb: { x: 0, y: 0, w: d.w, h: d.h, fundo: null } }));
}
/** Tela do documento = união das pranchetas (a visão não pula). */
export function ajustarTela(A) {
  const d = A.d, U = D.pranchetas(d).reduce((r, c) => D.uniao(r, D.retPb(c)), null); if (!U || (U.x === 0 && U.y === 0 && U.w === d.w && U.h === d.h)) return;
  EDICAO.recortarTela(A, U, false, null); A.v.x -= U.x; A.v.y -= U.y; A.palco.pedir(); A.palco.cfg.zoomMudou?.(); // rodapé com o tamanho novo
}
/** Nova prancheta no retângulo r (coordenadas do documento). */
export function nova(A, r, { nome, fundo = '#ffffff', filhos = [] } = {}) {
  const d = A.d; iniciar(d); const c = D.camada({ tipo: 'grupo', nome: nome || nomeLivre(d), filhos, pb: { x: Math.round(r.x), y: Math.round(r.y), w: Math.max(1, Math.round(r.w)), h: Math.max(1, Math.round(r.h)), fundo } });
  d.camadas.push(c); d.ativas = [c.id]; ajustarTela(A); A.mudou(); A.casca.atualizar(); return c;
}
const desloca = (c, dx, dy) => { for (const q of D.todas([c])) { q.x += dx; q.y += dy; if (q.maskLig !== false) { q.mx += dx; q.my += dy; } } };
/** Lugar livre ao lado da prancheta c ('dir', 'esq', 'cima', 'baixo'). */
function aoLado(d, c, lado) {
  const b = D.retPb(c), r = { ...b, x: b.x + ({ dir: b.w + ESP, esq: -b.w - ESP }[lado] || 0), y: b.y + ({ baixo: b.h + ESP, cima: -b.h - ESP }[lado] || 0) }, toca = (q) => D.pranchetas(d).some((x) => D.inter(D.retPb(x), q));
  while (toca(r)) { if (lado === 'dir' || lado === 'esq') r.x += (lado === 'dir' ? 1 : -1) * (b.w + ESP); else r.y += (lado === 'baixo' ? 1 : -1) * (b.h + ESP); }
  return r;
}
/** Pixels de uma prancheta (só o conteúdo dela). */
export const pixels = (d, c) => { const b = D.retPb(c); return { w: b.w, h: b.h, d: D.compor(d, b.x, b.y, b.w, b.h, 1, [c]) }; };

// ---------- ferramenta Prancheta (V)
const LADOS = [['cima', 0.5, 0], ['dir', 1, 0.5], ['baixo', 0.5, 1], ['esq', 0, 0.5]], ALCAS = [[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [0, 0.5]];
export function ferramentaPrancheta(A, T, { tracejado, rotulo, segurar }) {
  let g = null; const d = () => A.d, z = () => A.v.z || 1;
  const mais = (c) => { const b = D.retPb(c), k = 22 / z(); return LADOS.map(([l, u, v]) => ({ l, x: b.x + u * b.w + (u === 0 ? -k : u === 1 ? k : 0), y: b.y + v * b.h + (v === 0 ? -k : v === 1 ? k : 0) })); };
  const alcas = (c) => { const b = D.retPb(c); return ALCAS.map(([u, v], i) => ({ i, u, v, x: b.x + u * b.w, y: b.y + v * b.h })); };
  const naPb = (p) => { const l = D.pranchetas(d()); for (let i = l.length - 1; i >= 0; i--) { const b = D.retPb(l[i]); if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y - 20 / z() && p.y <= b.y + b.h) return l[i]; } return null; };
  T.artboard = {
    down(p) {
      const c = pbAtiva(d()), perto = (q, r) => Math.hypot(q.x - p.x, q.y - p.y) < r / z();
      if (c) { const m = mais(c).find((q) => perto(q, 9)); if (m) { const r = aoLado(d(), c, m.l), n = nova(A, r); A.registrar('Nova prancheta'); void n; g = null; return; } const h = alcas(c).find((q) => perto(q, 6)); if (h) { g = { rs: h, c, b: D.retPb(c) }; segurar(); return; } }
      const a = naPb(p); if (a) { if (!d().ativas.includes(a.id)) { d().ativas = [a.id]; A.casca.atualizar(); } g = { mv: a, a: p, dx: 0, dy: 0 }; segurar(); A.palco.sobrepor(); return; }
      g = { novo: [p.x, p.y] }; segurar();
    },
    move(p) {
      if (!g) return;
      if (g.rs) { const { b } = g, h = g.rs; let x0 = b.x, y0 = b.y, x1 = b.x + b.w, y1 = b.y + b.h; if (h.u === 0) x0 = Math.min(x1 - 1, Math.round(p.x)); if (h.u === 1) x1 = Math.max(x0 + 1, Math.round(p.x)); if (h.v === 0) y0 = Math.min(y1 - 1, Math.round(p.y)); if (h.v === 1) y1 = Math.max(y0 + 1, Math.round(p.y)); g.c.pb = { ...g.c.pb, x: x0 - g.c.x, y: y0 - g.c.y, w: x1 - x0, h: y1 - y0 }; g.foi = true; A.mudou(); A.palco.sobrepor(); return; }
      if (g.mv) { const dx = Math.round(p.x - g.a.x), dy = Math.round(p.y - g.a.y); if (dx === g.dx && dy === g.dy) return; desloca(g.mv, dx - g.dx, dy - g.dy); g.dx = dx; g.dy = dy; g.foi = true; A.mudou(); A.palco.sobrepor(); return; }
      let w = p.x - g.novo[0], h = p.y - g.novo[1]; if (p.e?.shiftKey) { const m = Math.max(Math.abs(w), Math.abs(h)); w = m * (Math.sign(w) || 1); h = m * (Math.sign(h) || 1); }
      g.q = { x: Math.round(Math.min(g.novo[0], g.novo[0] + w)), y: Math.round(Math.min(g.novo[1], g.novo[1] + h)), w: Math.round(Math.abs(w)), h: Math.round(Math.abs(h)) }; A.palco.sobrepor();
    },
    up() {
      const x = g; g = null; if (!x) return;
      if (x.q && x.q.w >= 4 && x.q.h >= 4) { nova(A, x.q); A.registrar('Nova prancheta'); }
      else if (x.foi) { ajustarTela(A); A.mudou(); A.registrar(x.rs ? 'Redimensionar prancheta' : 'Mover prancheta'); }
      A.palco.sobrepor(); A.casca.pintarOpcoes?.();
    },
    sobre(cx, p, m) {
      if (g?.q) { tracejado(cx, (k) => k.rect(g.q.x, g.q.y, g.q.w, g.q.h), m); rotulo(cx, p, `${g.q.w} × ${g.q.h}`); return; }
      const c = pbAtiva(d()); if (!c) return; const T2 = (x, y) => p.paraTela(x, y, m); cx.save(); cx.lineWidth = 1;
      for (const h of alcas(c)) { const [x, y] = T2(h.x, h.y); cx.fillStyle = '#fff'; cx.strokeStyle = '#2f7fd8'; cx.fillRect(x - 3.5, y - 3.5, 7, 7); cx.strokeRect(x - 3.5, y - 3.5, 7, 7); }
      for (const q of mais(c)) { const [x, y] = T2(q.x, q.y); cx.beginPath(); cx.arc(x, y, 8, 0, 7); cx.fillStyle = '#fff'; cx.fill(); cx.strokeStyle = '#2f7fd8'; cx.stroke(); cx.beginPath(); cx.moveTo(x - 4, y); cx.lineTo(x + 4, y); cx.moveTo(x, y - 4); cx.lineTo(x, y + 4); cx.stroke(); }
      if (g?.rs || g?.mv) { const b = D.retPb(g.rs ? g.c : g.mv); rotulo(cx, p, `${b.w} × ${b.h}`); }
      cx.restore();
    },
  };
}

/** Nomes e contornos das pranchetas no palco (sempre que houver alguma). */
export function desenharPranchetas(g, p, m, d) {
  const l = D.pranchetas(d); if (!l.length) return; const at = pbAtiva(d); g.save(); g.font = '12px system-ui, sans-serif'; g.textBaseline = 'bottom';
  for (const c of l) { if (!c.vis) continue; const b = D.retPb(c), [x, y] = p.paraTela(b.x, b.y, m), [x2, y2] = p.paraTela(b.x + b.w, b.y + b.h, m); g.strokeStyle = c === at ? '#2f7fd8' : 'rgba(0,0,0,.25)'; g.lineWidth = 1; g.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(x2 - x), Math.round(y2 - y)); g.fillStyle = c === at ? '#2f7fd8' : '#666'; g.fillText(c.nome, x, y - 4); }
  g.restore();
}

// ---------- comandos
const doc = (A) => !!A.s, ok = (A) => doc(A) && D.pranchetas(A.d).length > 0, base = (n) => n.replace(/\.\w+$/, '').replace(/[^\p{L}\p{N} _-]/gu, '');
export const COMANDOS_PB = {
  'layer.new.artboard': { on: doc, run: async (A) => {
    const d = A.d, c = pbAtiva(d), b = c ? D.retPb(c) : { w: d.w, h: d.h }, v = await dialogo(A.host, { titulo: 'Nova prancheta', campos: [{ k: 'nome', tipo: 'texto', rotulo: 'Nome', padrao: D.pranchetas(d).length ? nomeLivre(d) : 'Prancheta 2' }, { k: 'w', tipo: 'num', rotulo: 'Largura', padrao: b.w, min: 1, max: 30000, sufixo: 'px' }, { k: 'h', tipo: 'num', rotulo: 'Altura', padrao: b.h, min: 1, max: 30000, sufixo: 'px' }, { k: 'fundo', tipo: 'lista', rotulo: 'Fundo', opcoes: [['#ffffff', 'Branco'], ['#000000', 'Preto'], ['', 'Transparente']], padrao: '#ffffff' }] });
    if (!v) return; iniciar(d); const ult = D.pranchetas(d).reduce((r, x) => (!r || D.retPb(x).x + D.retPb(x).w > D.retPb(r).x + D.retPb(r).w ? x : r), null), u = D.retPb(ult);
    nova(A, { x: u.x + u.w + ESP, y: u.y, w: v.w, h: v.h }, { nome: v.nome, fundo: v.fundo || null }); A.registrar('Nova prancheta');
  } },
  'layer.new.artboardFromGroup': { on: (A) => doc(A) && A.c?.tipo === 'grupo' && !A.c.pb && A.d.camadas.includes(A.c), run: (A) => {
    const c = A.c, b = D.caixa(c) || { x: 0, y: 0, w: A.d.w, h: A.d.h }; if (!D.pranchetas(A.d).length) { const i = A.d.camadas.indexOf(c); A.d.camadas.splice(i, 1); iniciar(A.d); A.d.camadas.push(c); }
    c.pb = { x: Math.round(b.x) - c.x, y: Math.round(b.y) - c.y, w: Math.round(b.w), h: Math.round(b.h), fundo: null }; c.modo = 'normal'; A.d.ativas = [c.id]; ajustarTela(A); A.mudou(); A.casca.atualizar(); A.registrar('Prancheta a partir de grupo');
  } },
  'layer.new.artboardFromLayers': { on: (A) => doc(A) && D.selecionadas(A.d).some((c) => !c.pb), run: async (A) => {
    const d = A.d, l = D.selecionadas(d).filter((c) => !c.pb), b = l.reduce((r, c) => D.uniao(r, D.caixa(c)), null) || { x: 0, y: 0, w: d.w, h: d.h }, v = await dialogo(A.host, { titulo: 'Prancheta a partir de camadas', campos: [{ k: 'nome', tipo: 'texto', rotulo: 'Nome', padrao: nomeLivre(d) }] });
    if (!v) return; for (const c of l) D.remover(d, c.id); for (const c of l) if (c.fundo) c.fundo = false; nova(A, b, { nome: v.nome, filhos: l }); A.registrar('Prancheta a partir de camadas');
  } },
  'view.fitArtboardOnScreen': { on: (A) => ok(A), run: (A) => { const c = pbAtiva(A.d) || D.pranchetas(A.d)[0]; A.palco.ajustar(D.retPb(c), 30, 64); } },
  'file.export.artboardsToFiles': { on: ok, run: async (A) => {
    const v = await dialogo(A.host, { titulo: 'Pranchetas em arquivos', campos: [{ k: 'f', tipo: 'lista', rotulo: 'Formato', opcoes: [['png', 'PNG'], ['jpg', 'JPEG'], ['webp', 'WebP']], padrao: 'png' }, { k: 'q', tipo: 'num', rotulo: 'Qualidade', padrao: 92, min: 1, max: 100, sufixo: '%' }] }); if (!v) return;
    const d = A.d, l = D.pranchetas(d).filter((c) => c.vis), p0 = await pickSave(`${base(d.nome)}-${base(l[0].nome)}.${v.f}`, [{ name: v.f.toUpperCase(), extensions: [v.f] }]); if (!p0) return;
    const pasta = p0.replace(/[^/\\]*$/, ''), pre = base(d.nome); let n = 0;
    try { for (const c of l) { const { w, h, d: px } = pixels(d, c), t = paraTela(px, w, h); if (v.f === 'jpg') { const g2 = t.getContext('2d'); g2.globalCompositeOperation = 'destination-over'; g2.fillStyle = '#fff'; g2.fillRect(0, 0, w, h); } await gravarBytes(n ? `${pasta}${pre}-${base(c.nome)}.${v.f}` : p0, await bytesDe(t, { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[v.f], v.q / 100)); n++; } A.aviso(`${n} ${n === 1 ? 'prancheta exportada' : 'pranchetas exportadas'}.`); } catch (e) { A.erro(e); }
  } },
  'file.export.artboardsToPdf': { on: ok, run: async (A) => {
    const d = A.d, l = D.pranchetas(d).filter((c) => c.vis), p0 = await pickSave(`${base(d.nome)}.pdf`, [{ name: 'PDF', extensions: ['pdf'] }]); if (!p0) return;
    try { const P = new Pdf({ titulo: base(d.nome) }), k = 72 / (d.res || 72); for (const c of l) { const { w, h, d: px } = pixels(d, c); P.pagina(w * k, h * k); P.imagem(Symbol(c.nome), { w, h, rgba: px }, 0, 0, w * k, h * k); } await gravarBytes(p0, await P.bytes()); A.aviso(`PDF com ${l.length} ${l.length === 1 ? 'página' : 'páginas'}.`); } catch (e) { A.erro(e); }
  } },
};
