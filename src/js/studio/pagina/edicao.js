// Edição de texto da Página: cursor, seleção, digitação e formatação dentro dos quadros encadeados e das tabelas.
import { el } from '../../util.js';
import * as C from '../caminho.js';
import * as T from './texto.js';
import * as D from './doc.js';
const LIMPO = /[\u0000-\u0008\u000B-\u001F-]/g;

export function criarEdicao(A) {
  let ta = null, cur = null, tempo = 0, marca = null; A.te = null; const E = {};
  const ps = (E.ps = (t = A.te) => { const M = A.d.mat[t.mt]; if (!M) return null; return t.cel ? M.ps[t.cel[0]]?.tab?.lin[t.cel[1]]?.cel[t.cel[2]]?.ps : M.ps; });
  E.por = (n, t = A.te) => { const M = A.d.mat[t.mt]; let x = n; if (t.cel) { const [p, i, j] = t.cel; x = M.ps.map((q, k) => (k !== p ? q : { ...q, tab: { ...q.tab, lin: q.tab.lin.map((l, a) => (a !== i ? l : { ...l, cel: l.cel.map((c, b) => (b !== j ? c : { ...c, ps: n })) })) } })); } A.d.mat = { ...A.d.mat, [t.mt]: { ...M, ps: x } }; A.mudou(); };
  const ord = () => [Math.min(A.te.a, A.te.b), Math.max(A.te.a, A.te.b)]; E.ord = ord;
  E.abrir = (o, x, y, est) => {
    const p = x == null ? { mt: o.mt, cel: null, pos: 0 } : D.posEm(A.d, o, x, y, A.ger); if (A.te && est && A.te.mt === p.mt && String(A.te.cel) === String(p.cel)) { A.te = { ...A.te, b: p.pos, pend: null }; return pintar(); } E.gravar(); A.te = { mt: p.mt, cel: p.cel, a: p.pos, b: p.pos, pend: null }; if (!A.d.sel.includes(o.id)) { A.d.sel = [o.id]; } marca = marca || A.s.hist.l[A.s.hist.i];
    if (!ta) { ta = el('textarea', { class: 'es-foco-txt', 'data-editando': '1', 'aria-label': 'Texto da matéria', spellcheck: 'false', autocomplete: 'off', style: 'width:2px;height:18px' }); ta.addEventListener('input', (e) => { if (e.isComposing) return; const v = ta.value; ta.value = ''; if (v) E.digitar(v); }); ta.addEventListener('compositionend', () => { const v = ta.value; ta.value = ''; if (v) E.digitar(v); }); ta.addEventListener('paste', (e) => { e.preventDefault(); e.stopPropagation(); E.colar(e.clipboardData?.getData('text/plain') || ''); }); cur = el('div', { class: 'es-cursor-txt' }); A.casca.palco.append(ta, cur); }
    ta.focus({ preventScroll: true }); requestAnimationFrame(() => ta?.focus({ preventScroll: true })); pintar();
  };
  E.fechar = () => { if (!A.te) return; E.gravar(); A.te = null; ta?.remove(); cur?.remove(); ta = cur = marca = null; A.palco?.sobrepor(); A.casca.atualizar(); A.casca.pintarOpcoes(); A.casca.focar(); };
  /** Digitação vira um passo do histórico só depois de uma pausa. */
  E.gravar = () => { clearTimeout(tempo); if (E.pendente) { E.pendente = false; A.registrar('Digitar'); } }; const depois = () => { E.pendente = true; clearTimeout(tempo); const s = A.s; tempo = setTimeout(() => A.s === s && E.gravar(), 700); }; E.limpar = () => clearTimeout(tempo);
  const pintar = () => { A.palco.sobrepor(); A.casca.atualizar(); A.casca.pintarOpcoes(); }; E.pintar = pintar;
  E.ir = (a, b = a) => { const n = T.tam(ps()); A.te = { ...A.te, a: Math.max(0, Math.min(n, a)), b: Math.max(0, Math.min(n, b)), pend: null, x: null }; pintar(); ver(); };
  const prox = (e) => A.d.ep.find((x) => x.id === e)?.prox || e;
  E.digitar = (t) => { t = t.replace(LIMPO, ''); if (!t) return; E.inserir(t); };
  E.inserir = (t) => { const [a, b] = ord(), n = T.digitar(ps(), a, b, t, A.te.pend?.a, prox), p = a + t.length; E.por(A.te.pend?.e !== undefined ? T.formatar(n, a, p, (r) => ({ ...r, e: A.te.pend.e })) : n); A.te = { ...A.te, a: p, b: p, pend: null, x: null }; depois(); pintar(); ver(); };
  E.trocar = (novo) => { const [a, b] = ord(), n = T.tam(ps()), x = T.substituir(ps(), a, b, novo); E.por(x); const p = Math.max(0, b + T.tam(x) - n); A.te = { ...A.te, a: p, b: p, pend: null }; depois(); pintar(); ver(); };
  E.apagar = (a, b) => { if (a === b) return; E.por(T.substituir(ps(), a, b)); A.te = { ...A.te, a, b: a, pend: null, x: null }; depois(); pintar(); ver(); };
  E.colar = (t) => { if (A.txArea && A.txArea.t === t.replace(/\r\n?/g, '\n')) E.trocar(A.txArea.ps); else E.digitar(t.replace(/\r\n?/g, '\n')); }; E.copiar = () => { const [a, b] = ord(); if (a === b) return; A.txArea = { ps: T.trecho(ps(), a, b), t: T.texto(ps(), a, b) }; navigator.clipboard?.writeText(A.txArea.t).catch(() => {}); };
  const ver = () => { const c = caixaCursor(); if (!c) return; const [x, y] = A.palco.paraTela(...c.p); if (x < 20 || x > A.palco.w - 20 || y < 20 || y > A.palco.h - 20) A.palco.rolar(x < 20 ? x - 80 : x > A.palco.w - 20 ? x - A.palco.w + 80 : 0, y < 20 ? y - 80 : y > A.palco.h - 20 ? y - A.palco.h + 80 : 0); };
  const ls = () => D.linhasDe(A.d, A.te.mt, A.te.cel, A.ger);
  function caixaCursor() { const l = ls(), k = D.linhaDe(l, A.te.b), q = l[k]; if (!q || A.te.b > q.L.b) return null; const x = D.xDe(q.L, A.te.b) + q.dx, y = q.L.y + q.dy, t = [...(q.o.t || [1, 0, 0, 1]), 0, 0]; return { l, k, q, t, x, y, p: C.aplicar(t, x, y) }; }

  // ---------- teclado
  const txt = () => T.texto(ps()); const pal = (d) => { const s = txt(); let p = A.te.b; if (d < 0) { while (p && !/[\p{L}\p{N}]/u.test(s[p - 1])) p--; while (p && /[\p{L}\p{N}]/u.test(s[p - 1])) p--; } else { while (p < s.length && !/[\p{L}\p{N}]/u.test(s[p])) p++; while (p < s.length && /[\p{L}\p{N}]/u.test(s[p])) p++; } return p; };
  const vert = (d, sel) => { const c = caixaCursor(); if (!c) return; let k = c.k + d; while (c.l[k] && c.l[k].L.y === c.q.L.y && c.l[k].o === c.q.o && d > 0) k++; const x = A.te.x ?? c.x - c.q.dx; if (!c.l[k]) return E.ir(sel ? A.te.a : d < 0 ? 0 : 1e9, d < 0 ? 0 : 1e9); const p = D.posX(c.l[k].L, x - (c.l[k].o !== c.q.o ? 0 : 0)), n = Math.min(p, c.l[k].L.b); A.te = { ...A.te, a: sel ? A.te.a : n, b: n, x, pend: null }; pintar(); ver(); };
  const celula = (d) => { const [pi, i, j] = A.te.cel, t = A.d.mat[A.te.mt].ps[pi].tab, l = t.lin.flatMap((r, a) => r.cel.map((c, b) => [c, a, b])).filter((x) => !x[0].ocu), k = l.findIndex((x) => x[1] === i && x[2] === j) + d; if (k >= l.length) A.rodar('table.linhaFim'); const l2 = k >= l.length ? [null, t.lin.length, 0] : l[Math.max(0, k)]; A.te = { ...A.te, cel: [pi, l2[1], l2[2]], a: 0, b: 1e9, pend: null }; E.ir(0, 1e9); };
  E.tecla = (e) => {
    if (!A.te || e.target !== ta || e.isComposing) return false; const sel = e.shiftKey, [a, b] = ord(), c = e.metaKey || e.ctrlKey;
    if (e.key === 'Escape') { const i = D.indice(A.d, A.ger).get(A.d.sel[0])?.id; E.fechar(); if (i) A.d.sel = [i]; A.casca.usar('selection'); A.mudouSel(); return true; }
    if (c && !e.altKey && { KeyZ: 1, KeyA: 1, KeyC: 1, KeyX: 1 }[e.code]) { if (e.code === 'KeyZ') A.rodar(sel ? 'edit.redo' : 'edit.undo'); else if (e.code === 'KeyA') { if (!sel) E.ir(0, 1e9); else E.ir(A.te.b); } else { E.copiar(); if (e.code === 'KeyX') E.apagar(a, b); } return true; }
    if (/^Arrow(Left|Right)$/.test(e.key)) { const d = e.key === 'ArrowLeft' ? -1 : 1; if (e.altKey) { const k = (c ? 100 : 20) * d, f = (r) => ({ ...r, a: { ...r.a, trk: Math.round((E.atual().c.trk || 0) + k) } }); if (a === b) { if (a) { E.por(T.formatar(ps(), a - 1, a, f)); depois(); pintar(); } } else E.carac({ trk: E.atual().c.trk + k }, 'Espacejamento'); return true; } const p = c ? pal(d) : a !== b && !sel ? (d < 0 ? a : b) : A.te.b + d; E.ir(sel ? A.te.a : p, p); return true; }
    if (/^Arrow(Up|Down)$/.test(e.key)) { const d = e.key === 'ArrowUp' ? -1 : 1; if (e.altKey) { const q = E.atual().c; if (sel) E.carac({ base: q.base - 2 * d }, 'Linha de base'); else E.carac({ ent: Math.max(1, (q.ent || q.tam * 1.2) + 2 * d) }, 'Entrelinha'); return true; } if (c) { const z = T.achar(ps(), A.te.b), s = T.inicio(ps(), z.i), p = d < 0 ? (z.o ? s : T.inicio(ps(), Math.max(0, z.i - 1))) : s + T.tamP(ps()[z.i]) + 1; E.ir(sel ? A.te.a : p, p); } else vert(d, sel); return true; }
    if (e.key === 'Home' || e.key === 'End') { const q = caixaCursor(), p = c ? (e.key === 'Home' ? 0 : 1e9) : q ? (e.key === 'Home' ? q.q.L.a : q.q.L.b) : A.te.b; E.ir(sel ? A.te.a : p, p); return true; }
    if (c && e.key !== 'Backspace') return false; if (A.te.cel && c) return false; if (e.key === 'Backspace' || e.key === 'Delete') { if (a !== b) E.apagar(a, b); else if (e.key === 'Backspace') { const x = c ? pal(-1) : a - 1; if (x >= 0) E.apagar(x, a); } else if (a < T.tam(ps())) E.apagar(a, c ? pal(1) : a + 1); return true; }
    if (e.key === 'Enter') { if (sel) { const [x, y] = ord(), r = T.estiloEm(ps(), x).r; E.por(T.substituir(ps(), x, y, [{ ...T.P(), r: [{ ...r, t: '\n' }] }])); A.te = { ...A.te, a: x + 1, b: x + 1, pend: null }; depois(); pintar(); } else E.inserir('\n'); return true; }
    if (e.key === 'Tab') { if (A.te.cel) celula(sel ? -1 : 1); else if (!sel) E.inserir('\t'); else E.inserir(T.X.tabD); return true; } return false;
  };

  // ---------- formatação. Sem texto em edição, vale para os quadros selecionados; sem nada, para o próximo texto.
  const alvos = () => { if (A.te) return null; const s = new Set(); for (const o of D.indice(A.d, A.ger).values()) if (o.q === 'texto' && A.d.sel.includes(o.id)) s.add(o.mt); return [...s]; }; E.alvos = alvos;
  const cada = (ps0, f) => ps0.map((p) => (p.tab ? { ...f(p), tab: { ...p.tab, lin: p.tab.lin.map((l) => ({ ...l, cel: l.cel.map((c) => ({ ...c, ps: cada(c.ps, f) })) })) } } : f(p))); E.cada = cada;
  E.carac = (x, nome = 'Caractere', e) => { if (!A.s) return; const f = (r) => ({ ...r, a: { ...(e !== undefined && e ? {} : r.a), ...x }, ...(e !== undefined ? { e } : {}) }); if (A.te) { const [a, b] = ord(); if (a === b && T.tam(ps())) { A.te.pend = { ...A.te.pend, a: { ...A.te.pend?.a, ...x }, ...(e !== undefined ? { e } : {}) }; return pintar(); } E.gravar(); E.por(a === b ? ps().map((p) => ({ ...p, r: p.r.map(f) })) : T.formatar(ps(), a, b, f)); } else { const l = alvos(); if (!l.length) { A.tx = { ...A.tx, ...x }; return A.casca.atualizar(); } for (const k of l) A.d.mat = { ...A.d.mat, [k]: { ...A.d.mat[k], ps: cada(A.d.mat[k].ps, (p) => ({ ...p, r: p.r.map(f) })) } }; A.mudou(); } A.registrar(nome); pintar(); };
  E.parag = (x, nome = 'Parágrafo') => { const f = typeof x === 'function' ? x : (p) => ({ ...p, a: { ...p.a, ...x } }); if (!A.s) return; if (A.te) { E.gravar(); const [a, b] = ord(); E.por(T.formatarPar(ps(), a, b, f)); } else { const l = alvos(); if (!l.length) return; for (const k of l) A.d.mat = { ...A.d.mat, [k]: { ...A.d.mat[k], ps: cada(A.d.mat[k].ps, f) } }; A.mudou(); } A.registrar(nome); pintar(); };
  /** Atributos no cursor (ou no primeiro quadro selecionado). */
  E.atual = () => { if (!A.s) return null; let q, pos = 0; if (A.te) { q = ps(); const [a, b] = ord(); pos = a === b ? a : a + 1; } else { const k = alvos()[0]; if (!k) return null; q = A.d.mat[k].ps; pos = Math.min(1, T.tam(q)); } if (!q) return null; const { p, r } = T.estiloEm(q, pos), z = A.te?.pend ? { ...r, e: A.te.pend.e !== undefined ? A.te.pend.e : r.e, a: { ...r.a, ...A.te.pend.a } } : r; return { p: T.atrP(A.d, p), c: T.atrC(A.d, p, z), ep: p.e, ec: z.e || '', subP: Object.keys(p.a).length > 0, subC: Object.keys(z.a).length > 0 }; };

  // ---------- ponteiro
  let arr = null, uc = 0, n = 0; E.quadro = (x, y) => { const o = A.fer.alvo(x, y, true); return o?.q === 'texto' ? o : null; };
  E.down = (p) => { const o = E.quadro(p.x, p.y); if (!o) return false; const t = performance.now(); n = t - uc < 350 ? n + 1 : 1; uc = t; E.abrir(o, p.x, p.y, p.e.shiftKey); if (n === 2) { const [a, b] = T.palavra(ps(), A.te.b); E.ir(a, b); } else if (n === 3) { const c = caixaCursor(); if (c) E.ir(c.q.L.a, c.q.L.b); } else if (n >= 4) { const { i } = T.achar(ps(), A.te.b), s = T.inicio(ps(), i); E.ir(s, s + T.tamP(ps()[i])); } arr = { o }; return true; };
  E.move = (p) => { if (!arr || n > 1) return !!arr; const o = E.quadro(p.x, p.y) || arr.o; if (o.mt !== A.te.mt) return true; const q = D.posEm(A.d, o, p.x, p.y, A.ger); if (String(q.cel) === String(A.te.cel) && q.pos !== A.te.b) { A.te = { ...A.te, b: q.pos, pend: null, x: null }; A.palco.sobrepor(); } return true; };
  E.up = () => { const a = !!arr; arr = null; if (a) pintar(); return a; };

  // ---------- desenho por cima
  E.sobre = (g, p, m) => {
    if (!A.te || !cur) return; const q = ps(); if (!q) return E.fechar(); const N = T.tam(q); if (A.te.a > N || A.te.b > N) A.te = { ...A.te, a: Math.min(N, A.te.a), b: Math.min(N, A.te.b) }; const [a, b] = ord(), l = ls();
    if (a !== b) { g.save(); g.fillStyle = 'rgba(79,128,255,.32)'; for (const { L, o, dx, dy } of l) { if (L.b < a || L.a > b || (L.b === a && L.a !== L.b)) continue; const x0 = L.a >= a ? L.pc[0] ? Math.min(...L.pc.filter((z) => z.tipo !== 'm').map((z) => z.x)) : L.x : D.xDe(L, a), x1 = L.b <= b ? (L.pc[L.pc.length - 1] ? L.pc[L.pc.length - 1].x + L.pc[L.pc.length - 1].w : L.x) : D.xDe(L, b), t = C.mult(m, [...(o.t || [1, 0, 0, 1]), 0, 0]); g.save(); g.transform(...t); g.fillRect(x0 + dx, L.y - L.asc + dy, Math.max(x1 - x0, 3), L.asc + L.desc); g.restore(); } g.restore(); }
    const k = D.linhaDe(l, A.te.b), z = l[k]; cur.hidden = a !== b || !z || A.te.b > z.L.b; if (!z) return; const x = D.xDe(z.L, A.te.b) + z.dx, t = C.mult(m, C.mult([...(z.o.t || [1, 0, 0, 1]), 0, 0], [1, 0, 0, 1, x, z.L.y - z.L.asc + z.dy])); cur.style.height = z.L.asc + z.L.desc + 'px'; cur.style.width = 1.2 / A.v.z + 'px'; cur.style.transform = `matrix(${t.join(',')})`; ta.style.left = t[4] + 'px'; ta.style.top = t[5] + 'px';
  };
  return E;
}
