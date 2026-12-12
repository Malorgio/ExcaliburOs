// Página: diagramação. O motor de objetos é o do Vetor; aqui entram páginas, mestres, matérias, arquivos e o desenho da mesa.
import { pickFile, pickSave } from '../../api.js';
import { confirmBox } from '../../util.js';
import { I } from '../icones.js';
import * as C from '../caminho.js';
import * as V from '../vetor/doc.js';
import { criarVetor } from '../vetor/vetor.js';
import { gravarBytes, tela, bytesDe, ext } from '../foto/foto.js';
import * as T from './texto.js';
import * as D from './doc.js';
import { criarEdicao } from './edicao.js';
import { COMANDOS, ATALHOS, DINAMICOS, FAIXA, ajustar, dispPadrao } from './comandos.js';
import { MENUS } from './menus.js';
import { GRUPOS, ligarFerramentas, opcoes } from './ferramentas.js';
import { sobreTexto } from './comandos2.js';
import { criarPaineis, LAYOUT } from './paineis.js';
import { paraJson, revive, paraPdf, CHO } from './io.js';
import { efeitosProntos } from '../vetor/io.js';
import { lembrar } from '../../files/recentes.js';

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }, TXT = ['txt', 'md'], base = (p) => p.split('/').pop(), FIL = [{ name: 'Página', extensions: ['pagina'] }];
/** Texto com marcação simples (# título, - item) vira parágrafos com estilo. */
export function deMd(d, t) { const id = (n) => d.ep.find((e) => e.nome === n)?.id || 'basico'; return t.replace(/\r\n?/g, '\n').split(/\n{2,}|\n(?=#|[-*] )/).filter((l) => l.trim()).map((l) => { const h = /^(#{1,6})\s+(.*)/s.exec(l), i = /^[-*]\s+(.*)/s.exec(l), x = (h ? h[2] : i ? i[1] : l).replace(/\n/g, ' ').trim(), r = []; for (const m of x.matchAll(/\*\*(.+?)\*\*|\*(.+?)\*|([^*]+|\*)/g)) r.push(T.RUN(m[1] || m[2] || m[3], m[1] ? { peso: '700' } : m[2] ? { it: true } : {})); return { e: h ? id(h[1].length === 1 ? 'Título' : 'Subtítulo') : id('Corpo'), a: i ? { lista: 'bul' } : {}, r: r.length ? r : [T.RUN()] }; }); }

/** Quadros com ajuste automático: o conteúdo acompanha o tamanho do quadro. */
function autoAjuste(d) { for (const o of V.todos(d.camadas)) { if (!o.im || !o.aj?.auto) continue; const b = V.caixa(o), k = `${b.w.toFixed(2)},${b.h.toFixed(2)}`; if (o.aj.k && o.aj.k !== k) ajustar(o, o.aj.how, o.aj.corte); if (o.aj.k !== k) o.aj = { ...o.aj, k }; } }
function preparar(A, palcoCfg, { ler, url64, status, titulo }) {
  const erro = A.erro, d = () => A.d; A.ver = { ...A.ver, quadros: true, guias: true, smart: true }; A.status = status; A.faixaP = FAIXA; const E = (A.E = criarEdicao(A)); A.aoCancelar = () => E.fechar(); const mu0 = A.mudou; A.mudou = () => { mu0(); if (A.s && !A.d.ed && D.ancorar(A.d, A.ger)) mu0(); }; A.antesRegistrar = () => { D.arrumar(A.d); autoAjuste(A.d); };
  A.inserirObj = A.inserir; A.inserir = (o, nome) => { if (o.tipo === 'img') { const k = V.obj({ ...V.AP, tipo: 'cam', q: 'img', fill: null, stroke: null, subs: C.retangulo(o.m[4], o.m[5], o.w * o.m[0], o.h * o.m[3]), im: { src: o.src, w: o.w, h: o.h, nome: o.nome, m: o.m } }); o = k; } return A.inserirObj(o, nome); };
  A.colarTexto = (t) => { const v = A.palco.visivel(), o = D.quadroDe(d(), { x: v.x + v.w / 2 - 120, y: v.y + v.h / 2 - 80, w: 240, h: 160 }); d().mat[o.mt].ps = T.deTexto(t); A.inserirObj(o, 'Colar'); }; A.inserirChar = (g) => { if (A.te) { E.inserir(g); } else A.aviso('Clique num texto primeiro.'); };
  ligarFerramentas(A); const c0 = A.F.cursor; A.F.cursor = () => (A.carga() ? 'copy' : c0());

  // ---------- aparência: com texto em edição, o preenchimento é a cor do texto
  const ap0 = A.aparencia, pi0 = A.pintar; A.aparencia = () => { if (!A.te) return ap0(); const c = E.atual()?.c; return { ...V.AP, stroke: null, sw: 0, fill: c?.cor || '#000000' }; };
  A.pintar = (x, nome, vivo) => { if (!A.te) return pi0(x, nome, vivo); const c = x.fill?.ps ? x.fill.ps[0].c : x.fill; if (!c) return A.aviso('No texto em edição, só a cor de preenchimento pode mudar.'); if (!vivo) return E.carac({ cor: c }, nome || 'Cor do texto'); const [a, b] = E.ord(); if (a === b) A.te.pend = { ...A.te.pend, a: { ...A.te.pend?.a, cor: c } }; else E.por(T.formatar(E.ps(), a, b, (r) => ({ ...r, a: { ...r.a, cor: c } }))); A.casca.atualizar(); };
  A.aplicarEstilo = (k, id) => { if (k === 'p') return E.parag((p) => ({ ...p, e: id, a: {} }), 'Estilo de parágrafo'); if (k === 'c') return E.carac({}, 'Estilo de caractere', id || null); const e = d().eo.find((x) => x.id === id), l = V.selecionados(d()); if (!e || !l.length) return A.aviso('Selecione um objeto.'); for (const o of l) { const a = structuredClone(e.a); if (o.q !== 'texto') for (const q of ['col', 'med', 'ins', 'vj']) delete a[q]; Object.assign(o, a); } A.mudou(); A.registrar('Estilo de objeto'); A.mudouSel(); };
  A.estiloDeObj = () => { const o = V.selecionados(d())[0], a = {}; for (const k of CHO) if (o[k] !== undefined) a[k] = structuredClone(o[k]); return a; };

  // ---------- arquivos
  const rec = (p) => { const r = JSON.parse(localStorage.getItem('studio-pagina-recentes') || '[]').filter((x) => x !== p); r.unshift(p); localStorage.setItem('studio-pagina-recentes', JSON.stringify(r.slice(0, A.pref.recentes))); }, le = async (p) => { const x = revive(JSON.parse(new TextDecoder().decode(await ler(p)))); x.nome = base(p); return x; };
  A.abrir = async (p) => { try { p = p || (await pickFile(FIL)); if (!p) return; const ja = A.docs.findIndex((s) => s.path === p); if (ja >= 0) return A.trocarAba(ja); A.abrirDoc(await le(p), p); lembrar(p, 'studio'); rec(p); } catch (e) { erro(e instanceof SyntaxError ? new Error('Este arquivo não é um documento da Página.') : e); } };
  A.reverter = async () => { const p = A.s.path; if (!(await confirmBox('Voltar à última versão salva?', { ok: 'Reverter', danger: true }))) return; try { const x = await le(p); A.F.cancelar(); A.s.doc = x; A.mudou(); A.registrar('Reverter'); A.s.salvo = A.s.hist.l[A.s.hist.i]; A.casca.pintarAbas(); A.mudouSel(); } catch (e) { erro(e); } };
  A.salvar = async (como, copia) => { try { E.gravar(); const s = A.s; let p = s.path; if (como || !p) { p = await pickSave((p ? p.replace(/[^/]*$/, '') : '') + d().nome.replace(/\.\w+$/, '') + (copia ? ' cópia' : '') + '.pagina', [...FIL, { name: 'PDF', extensions: ['pdf'] }]); if (!p) return false; if (!ext(p)) p += '.pagina'; } if (ext(p) === 'pdf') { const b = await paraPdf(d()); await gravarBytes(p, b); A.aviso(b.semFonte.length ? `PDF gravado sem o texto em ${b.semFonte.join(', ')}: arquivo da fonte não encontrado.` : 'PDF gravado.'); return true; } d().modif = Date.now(); await gravarBytes(p, new TextEncoder().encode(paraJson(d()))); if (!copia) { s.path = p; lembrar(p, 'studio'); d().nome = base(p); s.salvo = s.hist.l[s.hist.i]; rec(p); A.casca.pintarAbas(); titulo?.(d().nome); } A.aviso('Salvo.'); return true; } catch (e) { erro(e); return false; } };
  /** Página em pixels: 'url', ou bytes em png/jpg. */
  A.rasterPag = async (i, k, f) => { const x = D.clonar(d()); D.sairMestre(x); const p = x.pr[i], w = Math.max(1, Math.round(p.w * k)), h = Math.max(1, Math.round(p.h * k)); if (w * h > 120e6) throw new Error('Limite de 120 megapixels.'); for (const l of [x.camadas, ...x.mestres.map((m) => m.camadas)]) for (const o of V.todos(l)) { const s = o.im?.src || (o.tipo === 'img' && o.src); if (s) { V.imagem(s); await A.imagemDe(s); } } const c = tela(w, h), g = c.getContext('2d'), sr = Symbol('r'), me = D.daMestre(x, p, i); await efeitosProntos(x.camadas, op(g, x, sr, null, 1)); if (me) await efeitosProntos(me.camadas, op(g, x, sr, i, 1)); pintarPagina(g, x, i, w / p.w, {}, sr); return f === 'url' ? c.toDataURL() : bytesDe(c, MIME[f], 0.92); };

  A.inserirArquivo = async () => {
    try {
      const p = await pickFile([{ name: 'Imagens e texto', extensions: [...Object.keys(MIME), ...TXT] }]); if (!p) return; const b = await ler(p), e = ext(p);
      if (TXT.includes(e)) { const t = new TextDecoder().decode(b), ps = e === 'md' ? deMd(d(), t) : T.deTexto(t); if (A.te) return E.trocar(ps); const q = V.selecionados(d()).find((o) => o.q === 'texto'); if (q) { const M = d().mat[q.mt]; d().mat = { ...d().mat, [q.mt]: { ...M, ps: T.tam(M.ps) ? [...M.ps, ...ps] : ps } }; A.mudou(); return A.registrar('Inserir texto'); } return A.carregar({ tx: ps }); }
      if (!MIME[e]) throw new Error('Formato não aceito aqui.'); const src = await url64(b, MIME[e]), i = await A.imagemDe(src), im = { src, w: i.naturalWidth, h: i.naturalHeight, nome: base(p) }, o = V.selecionados(d())[0]; if (o?.tipo === 'cam' && o.q !== 'texto' && !A.te) { Object.assign(o, { q: 'img', im: { ...im, m: [1, 0, 0, 1, 0, 0] } }); ajustar(o, 'preencher'); A.mudou(); A.registrar('Inserir'); return A.mudouSel(); } E.fechar(); if (!['selection', 'type'].includes(A.F.atual())) A.casca.usar('selection'); A.carregar({ img: im });
    } catch (x) { erro(x); }
  };

  // ---------- desenho
  const op = (g, x, ger, pag, z, pronto) => ({ z, pronto, pag, versao: (o) => o.im || D.compor(x, o.mt, ger, pag), quadro: (c, o, p) => D.pintarQuadro(c, x, o, p, { ger, pag, pronto, disp: typeof ger === 'symbol' ? 'alta' : A.ver.disp || dispPadrao() }) });
  function mestre(g, x, i, z, vis, ger, pronto) { const p = x.pr[i], m = D.daMestre(x, p, i); if (!m) return; g.save(); g.translate(m.dx, m.dy); V.desenhar(g, m.camadas, { ...op(g, x, ger, i, z, pronto), vis: vis && { ...vis, x: vis.x - m.dx, y: vis.y - m.dy } }); g.restore(); }
  function pintarPagina(g, x, i, k, { vis, pronto } = {}, ger = A.ger) { const p = x.pr[i]; g.save(); g.scale(k, k); g.translate(-p.x, -p.y); g.beginPath(); g.rect(p.x, p.y, p.w, p.h); g.clip(); g.fillStyle = '#fff'; g.fillRect(p.x, p.y, p.w, p.h); mestre(g, x, i, k, null, ger, pronto); V.desenhar(g, x.camadas, { ...op(g, x, ger, null, k, pronto), saida: true, vis: vis || { x: p.x, y: p.y, w: p.w, h: p.h } }); g.restore(); } A.pintarPagina = pintarPagina;
  const rs = (m, p, r) => [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]].map((q) => p.paraTela(...q, m)), trac = (g, q) => { g.beginPath(); q.forEach((z, i) => (i ? g.lineTo(...z) : g.moveTo(...z))); g.closePath(); g.stroke(); };
  palcoCfg.pintar = (g, p) => {
    const x = d(), z = A.v.z, M = A.ver.modo || 'normal'; if (!A.v.pronta) p.ajustar(x.esp && x.pr[x.pa + 1] && x.pa % 2 ? V.uniao({ ...x.pr[x.pa] }, { ...x.pr[x.pa + 1] }) : x.pr[x.pa], 40, 4); const m = p.m(), k = p.dpr, vis = p.visivel(), pronto = () => p.pedir(), s = M === 'sangria' ? x.sang : M === 'espacador' ? (x.sang || 0) + (x.slug || 0) : 0, perto = (q) => q.x < vis.x + vis.w && q.x + q.w > vis.x && q.y < vis.y + vis.h && q.y + q.h > vis.y;
    g.save(); g.setTransform(k * m[0], k * m[1], k * m[2], k * m[3], k * m[4], k * m[5]); for (const q of x.pr) if (perto(q)) { g.fillStyle = '#fff'; g.fillRect(q.x - s, q.y - s, q.w + 2 * s, q.h + 2 * s); }
    if (M !== 'normal') { g.beginPath(); for (const q of x.pr) g.rect(q.x - s, q.y - s, q.w + 2 * s, q.h + 2 * s); g.clip(); }
    x.pr.forEach((q, i) => { if (!perto(q) || !q.mestre) return; g.save(); g.beginPath(); const b = x.sang || 0, e = x.esp && x.pr.some((o) => o !== q && o.y === q.y), l = e && q.x >= 0 ? 0 : b, r = e && q.x < 0 ? 0 : b; g.rect(q.x - l, q.y - b, q.w + l + r, q.h + 2 * b); g.clip(); mestre(g, x, i, z, vis, A.ger, pronto); g.restore(); });
    V.desenhar(g, x.camadas, { ...op(g, x, A.ger, null, z, pronto), saida: M !== 'normal', vis }); g.restore();
    g.lineWidth = 1; g.strokeStyle = M === 'normal' ? 'rgba(0,0,0,.6)' : 'rgba(0,0,0,.2)'; for (const q of x.pr) if (perto(q)) trac(g, rs(m, p, q));
  };
  const sobre0 = palcoCfg.sobre, LS = { p: '¶', l: '¬', t: '»', e: '·' };
  palcoCfg.sobre = (g, p) => {
    const x = d(), m = p.m(), z = A.v.z, vis = p.visivel(), normal = (A.ver.modo || 'normal') === 'normal', perto = (q) => q.x < vis.x + vis.w && q.x + q.w > vis.x && q.y < vis.y + vis.h && q.y + q.h > vis.y; g.lineWidth = 1; const lin = (a, b) => { g.moveTo(...p.paraTela(...a, m)); g.lineTo(...p.paraTela(...b, m)); };
    if (normal) {
      x.pr.forEach((q, i) => {
        if (!perto(q)) return; const a = D.area(x, q, i), K = q.cols || x.cols; if (x.sang) { g.strokeStyle = 'rgba(225,60,60,.8)'; trac(g, rs(m, p, { x: q.x - x.sang, y: q.y - x.sang, w: q.w + 2 * x.sang, h: q.h + 2 * x.sang })); } if (x.slug) { const e = (x.sang || 0) + x.slug; g.strokeStyle = 'rgba(40,110,220,.8)'; trac(g, rs(m, p, { x: q.x - e, y: q.y - e, w: q.w + 2 * e, h: q.h + 2 * e })); } if (!A.ver.guias) return;
        if (A.ver.linhaBase && x.grade.inc * z > 5) { g.strokeStyle = 'rgba(80,150,220,.4)'; g.beginPath(); for (let y = x.grade.ini; y < q.h; y += x.grade.inc) lin([q.x, q.y + y], [q.x + q.w, q.y + y]); g.stroke(); }
        g.strokeStyle = 'rgba(200,70,200,.75)'; trac(g, rs(m, p, a)); if (K.n > 1) { const w = (a.w - (K.n - 1) * K.g) / K.n; g.strokeStyle = 'rgba(130,90,230,.6)'; g.beginPath(); for (let c = 1; c < K.n; c++) for (const X of [a.x + c * w + (c - 1) * K.g, a.x + c * (w + K.g)]) lin([X, a.y], [X, a.y + a.h]); g.stroke(); }
      });
      if (A.ver.quadros && z > 0.05) for (const c of x.camadas) if (c.vis) for (const o of V.todos(c.filhos)) { if (!o.q || !o.vis) continue; const b = V.caixa(o); if (!b || !perto(b) || b.w * z < 3) continue; g.strokeStyle = c.cor; g.globalAlpha = 0.55; const P = new Path2D(); P.addPath(V.caminho(o.subs), new DOMMatrix(m)); if (o.q === 'img' && !o.im) { const q = rs(m, p, b); g.save(); g.clip(P); g.beginPath(); g.moveTo(...q[0]); g.lineTo(...q[2]); g.moveTo(...q[1]); g.lineTo(...q[3]); g.stroke(); g.restore(); } g.stroke(P); g.globalAlpha = 1; }
      if (A.ver.ocultos && z > 0.4) { g.save(); g.fillStyle = 'rgba(60,120,230,.85)'; for (const k of Object.keys(x.mat)) { const r = D.compor(x, k, A.ger), ix = D.indice(x, A.ger); r?.areas.forEach((f, i) => { const o = ix.get(r.ar[i].q); if (!o || !x.camadas.some((c) => V.achar(x, o.id, c.filhos))) return; const t = [...(o.t || [1, 0, 0, 1]), 0, 0], poe = (s, X, Y, tam) => { const q = p.paraTela(...C.aplicar(t, X, Y), m); if (q[0] < 0 || q[0] > p.w || q[1] < 0 || q[1] > p.h) return; g.font = `${Math.max(7, tam * z * 0.8)}px sans-serif`; g.fillText(s, ...q); }; for (const L of f.l) { const u = L.pc[L.pc.length - 1], tam = u?.st.c.tam || 12; for (const q of L.pc) if (LS[q.tipo] && q.tipo !== 'p') poe(LS[q.tipo], q.x + q.w / 2 - 1, L.y, tam); const M = x.mat[k].ps[L.pi]; if (M && !M.tab && L.b >= T.inicio(x.mat[k].ps, L.pi) + T.tamP(M)) poe(L.pi === x.mat[k].ps.length - 1 ? '#' : LS.p, (u ? u.x + u.w : L.x) + 1, L.y, tam); } }); } g.restore(); } sobreTexto(A, g, p, m);
    }
    const g0 = A.ver.guias; A.ver.guias = g0 && normal; sobre0(g, p); A.ver.guias = g0;
    // portas de texto e encadeamentos
    if (normal && !A.te && ['selection', 'freeTransform', 'type'].includes(A.F.atual())) for (const o of V.selecionados(x)) {
      if (o.q !== 'texto') continue; const M = x.mat[o.mt]; if (!M) continue; const i = M.qs.indexOf(o.id), ult = i === M.qs.length - 1, r = D.compor(x, o.mt, A.ger), P = A.portas(o), cor = V.camadaDe(x, o.id)?.cor || '#4f80ff';
      for (const [q, cheia, ver] of [[P.e, i > 0], [P.s, !ult, ult && r?.sobra]]) { const [a, b] = p.paraTela(...q, m), X = Math.round(a) - 4.5, Y = Math.round(b) - 4.5; g.fillStyle = '#fff'; g.strokeStyle = ver ? '#e5262a' : cor; g.fillRect(X, Y, 9, 9); g.strokeRect(X, Y, 9, 9); g.beginPath(); if (ver) { g.moveTo(X + 2, Y + 4.5); g.lineTo(X + 7, Y + 4.5); g.moveTo(X + 4.5, Y + 2); g.lineTo(X + 4.5, Y + 7); } else if (cheia) { g.moveTo(X + 3, Y + 2); g.lineTo(X + 7, Y + 4.5); g.lineTo(X + 3, Y + 7); } g.stroke(); }
      if (A.ver.corrente) { const ix = D.indice(x, A.ger); g.strokeStyle = cor; g.beginPath(); for (let k = 0; k + 1 < M.qs.length; k++) { const a = ix.get(M.qs[k]), b = ix.get(M.qs[k + 1]); if (a && b) lin(A.portas(a).s, A.portas(b).e); } g.stroke(); }
    }
    const t = A.retTx(); if (t?.b) { g.strokeStyle = '#4f80ff'; trac(g, rs(m, p, { x: t.a[0], y: t.a[1], w: t.b[0] - t.a[0], h: t.b[1] - t.a[1] })); } const rg = { gap: A.T.gap, page: A.T.page }[A.F.atual()]?.retangulo(); if (rg) { g.strokeStyle = '#4f80ff'; g.fillStyle = 'rgba(79,128,255,.16)'; const q = rs(m, p, rg); trac(g, q); g.fill(); } const gl = A.T.featherGradient.linha(); if (gl) { g.strokeStyle = '#4f80ff'; g.beginPath(); lin(gl.a, gl.b); g.stroke(); } E.sobre(g, p, m);
  };
}

const CTX = { txt: [['Recortar', 'edit.cut'], ['Copiar', 'edit.copy'], ['Colar', 'edit.paste'], ['Colar sem formatação', 'edit.pastePlain'], 'sep', ['Localizar/Alterar…', 'edit.findChange'], ['Editar no Editor de matérias', 'edit.storyEditor'], ['Inserir tabela…', 'table.insert']], obj: [['Desfazer', 'edit.undo'], ['Refazer', 'edit.redo'], 'sep', ['Recortar', 'edit.cut'], ['Copiar', 'edit.copy'], ['Colar', 'edit.paste'], ['Colar em', 'edit.pasteInto'], ['Duplicar', 'edit.duplicate'], 'sep', ['Preencher quadro proporcionalmente', 'object.fit', { how: 'preencher' }], ['Ajustar conteúdo proporcionalmente', 'object.fit', { how: 'caber' }], ['Opções do quadro de texto…', 'object.textFrameOptions'], 'sep', ['Agrupar', 'object.group'], ['Desagrupar', 'object.ungroup'], ['Bloquear', 'object.lock'], 'sep', 'sep', { menu: ['Objeto', 'Transformar'] }, { menu: ['Objeto', 'Organizar'] }, { menu: ['Objeto', 'Selecionar'] }, { menu: ['Objeto', 'Ajustar'] }, { menu: ['Objeto', 'Conteúdo'] }, { menu: ['Objeto', 'Efeitos'] }] };

export const criarPagina = (root, o) => criarVetor(root, o, {
  id: 'pagina', menus: MENUS, comandos: COMANDOS, dinamicos: DINAMICOS, atalhos: ATALHOS, grupos: GRUPOS, paineis: criarPaineis, layout: LAYOUT, clonar: D.clonar, preparar, opcoes,
  duplo: (A, id) => { const c = { zoom: () => A.palco.zoom(1), hand: () => A.rodar('view.fitSpread'), selection: () => A.rodar('object.transform.move'), rotate: () => A.rodar('object.transform.rotate'), scale: () => A.rodar('object.transform.scale'), shear: () => A.rodar('object.transform.shear') }[id]; if (c && A.s) c(); return true; },
  teclas: (A, e) => { if (A.carga() && e.key === 'Escape') { A.carregar(null); return true; } return A.E.tecla(e); },
  status: (A) => (A.d.ed ? D.nomeMestre(A.d.mestres.find((m) => m.id === A.d.ed)) : `Página ${D.rotuloPag(A.d, A.d.pa)} de ${A.d.pr.length}`), contexto: (A) => (A.te ? CTX.txt : CTX.obj),
  novoDoc: () => D.novoDoc(), vazio: 'Nenhum documento aberto', nova: 'Novo documento', cmdNovo: 'file.new.document', icone: I.paginas,
});
