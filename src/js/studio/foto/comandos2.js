// Comandos da Foto, segunda parte: máscara vetorial, texto em contorno, seleções automáticas, scripts, impressão e prova de cores.
import { pickFolder, pickFiles } from '../../api.js';
import { el } from '../../util.js';
import { dialogo, janela, formulario, btnIcone } from '../ui.js';
import { I } from '../icones.js';
import * as D from './doc.js';
import * as S from './selecao.js';
import * as C from '../caminho.js';
import { Plano, dePixels } from './plano.js';
import { MODOS, misturar } from './mistura.js';
import { luma, hex2rgb, rgb2hex } from '../cor.js';
import { EDICAO } from './transformar.js';
import { linhas, largura, entrelinha, fonteCss, desenharForma, redesenhar } from './texto.js';
import { ESTILOS_TEXTO } from './malha.js';
import { rasterVm, converter, docDeArquivo, desenharObj } from './inteligente.js';
import { pathfinder } from '../booleana.js';
import { contornosMasc, curva } from '../vetor/rastreio.js';
import { abrirFonte } from '../fontes.js';
import { buscarComandos } from '../paleta.js';
import { PERS, guardarForma } from './ferramentas.js';
import { tela, deTela, paraTela, gravarBytes, bytesDe, ext } from './foto.js';
import { FILTROS as FG } from './filtros.js';
import { GALERIA, padraoG } from './galeria.js';

const doc = (A) => !!A.s, px = (A) => A.c?.tipo === 'px', txt = (A) => !!A.c?.txt, vm = (A) => !!A.c?.vm, X = {};
const reg = (on, o) => { for (const [k, v] of Object.entries(o)) X[k] = typeof v === 'function' ? { run: v, on } : { on, ...v }; };
const base = (p) => p.split('/').pop().replace(/\.\w+$/, '');
const tudo = (A, c = A.c) => c.px.ler(-c.x, -c.y, A.d.w, A.d.h);

// ---------- transformações de malha
reg((A) => !!A.c && !A.c.fundo, { 'edit.puppetWarp': (A) => A.F.ttr.iniciar('marionete'), 'edit.transform.warp': (A) => (A.c.txt && !A.F.ttr.ativo() ? deformarTxt(A) : A.F.ttr.iniciar('warp')) });
reg((A) => px(A) && !A.c.fundo, { 'edit.contentAwareScale': {
  nota: 'Por medidas, em janela própria; sem arrastar as alças na tela.',
  run: async (A) => {
    const c = A.c, b = D.caixa(c); if (!b) return; if (b.w * b.h > 12e6) return A.aviso('Camada grande demais para a escala sensível ao conteúdo (limite de 12 megapixels).');
    const v = await dialogo(A.host, { titulo: 'Escala sensível ao conteúdo', campos: [{ k: 'w', tipo: 'num', rotulo: 'Largura', min: 10, max: 200, sufixo: '%' }, { k: 'h', tipo: 'num', rotulo: 'Altura', min: 10, max: 200, sufixo: '%' }, { k: 'p', tipo: 'lista', rotulo: 'Proteger', opcoes: [['', 'Nenhum'], ...(A.d.sel ? [['sel', 'Seleção']] : []), ...A.d.alfas.map((a, i) => ['a' + i, a.nome])] }], valores: { w: 100, h: 100, p: '' } }); if (!v || (v.w === 100 && v.h === 100)) return;
    const W = Math.max(2, Math.round((b.w * v.w) / 100)), H = Math.max(2, Math.round((b.h * v.h) / 100)), pr = v.p === 'sel' ? A.d.sel : v.p && A.d.alfas[+v.p.slice(1)].p; A.aviso('Calculando…');
    try { const o = await A.processar('costura', '', c.px.ler(b.x - c.x, b.y - c.y, b.w, b.h), b.w, b.h, { w: W, h: H, p: pr ? pr.ler(b.x, b.y, b.w, b.h) : null }), x = Math.round(b.x + (b.w - W) / 2), y = Math.round(b.y + (b.h - H) / 2); c.px = dePixels(W, H, o, 4, x - c.x, y - c.y); A.mudou(); A.registrar('Escala sensível ao conteúdo'); } catch (e) { A.erro(e); }
  },
} });
reg((A) => px(A) || !!A.c?.so, { 'filter.liquify': async (A) => {
  if (A.c.so) return A.aviso('Para liquefazer, rasterize o objeto inteligente (Camada › Rasterizar).'); const c = A.c, { liquefazer } = await import('./liquefazer.js'), { w, h } = A.d, d = tudo(A), r = await liquefazer(A.host, d, w, h); if (!r || !r.c.some((v) => Math.abs(v) > 0.01)) return;
  try { const o = await A.processar('campo', '', d, w, h, r), m = A.d.sel && S.lerSel(A.d); if (m) { const a = tudo(A); for (let i = 0; i < m.length; i++) for (let k = i * 4; k < i * 4 + 4; k++) o[k] = a[k] + ((o[k] - a[k]) * m[i]) / 255; } c.px.gravar(-c.x, -c.y, w, h, o); A.mudou(); A.registrar('Liquefazer'); } catch (e) { A.erro(e); }
} });

// ---------- máscara vetorial
const criaVm = (A, subs, vazio = 255) => { const c = A.c; c.vm = { subs: C.transformar(subs, [1, 0, 0, 1, -c.x, -c.y]), on: true, lig: true, vazio, x: 0, y: 0 }; rasterVm(c); A.alvo = 'vm'; A.cam = null; A.mudou(); A.registrar('Adicionar máscara vetorial'); };
const semVm = (A) => !!A.c && !A.c.fundo && !A.c.vm, camT = (A) => semVm(A) && !!A.camAtivo?.()?.subs.length;
reg(semVm, { 'layer.vectorMask.revealAll': (A) => criaVm(A, []), 'layer.vectorMask.hideAll': (A) => criaVm(A, [], 0), 'layer.vectorMask.add': (A) => criaVm(A, A.camAtivo()?.subs || []) });
reg(camT, { 'layer.vectorMask.currentPath': (A) => criaVm(A, A.camAtivo().subs), 'layer.vectorMask.fromPath': (A) => criaVm(A, A.camAtivo().subs) });
reg(vm, {
  'layer.vectorMask.delete': (A) => { A.c.vm = null; A.alvo = 'px'; A.mudou(); A.registrar('Excluir máscara vetorial'); },
  'layer.vectorMask.enabled': { run: (A) => { A.c.vm.on = A.c.vm.on === false; A.mudou(); A.registrar('Máscara vetorial'); }, ck: (A) => A.c.vm.on !== false }, 'layer.vectorMask.linked': { run: (A) => { A.c.vm.lig = A.c.vm.lig === false; A.registrar('Vincular máscara vetorial'); }, ck: (A) => A.c.vm.lig !== false },
  'layer.rasterize.vectorMask': (A) => { const c = A.c, { w, h } = A.d, m = c.vm.p.ler(-c.x - c.vm.x, -c.y - c.vm.y, w, h); if (c.mask) { const k = c.mask.ler(-c.mx, -c.my, w, h); for (let i = 0; i < m.length; i++) m[i] = (m[i] * k[i]) / 255; } c.mask = new Plano(1, 0).gravar(0, 0, w, h, m); c.mx = c.my = 0; c.vm = null; A.alvo = 'px'; A.mudou(); A.registrar('Rasterizar máscara vetorial'); },
});

// ---------- texto
/** Contornos do texto em coordenadas da camada, com as mesmas larguras da tela. */
export async function contornosTxt(t) {
  const G = await abrirFonte(t.fonte, +t.peso, t.it); if (!G) throw new Error('Não encontrei o arquivo desta fonte.'); const g = tela(2, 2).getContext('2d'); g.font = fonteCss(t); const k = t.tam / G.upm, o = [], L = linhas(t), larg = t.larg || 0, e = entrelinha(t), m = t.m || [1, 0, 0, 1, 0, 0];
  L.forEach((l, i) => {
    const w = largura(g, l.s, t), x0 = t.larg ? (t.al === 'center' ? (larg - w) / 2 : t.al === 'right' ? larg - w : 0) : t.al === 'center' ? -w / 2 : t.al === 'right' ? -w : 0, nb = (l.s.match(/\s/g) || []).length, ex = t.larg && nb && (t.al === 'justifyAll' || (t.al === 'justify' && !l.fim)) ? (larg - w) / nb : 0; let p = '', q = 0;
    [...l.s].forEach((ch, j) => {
      const s = G.glifo(G.gid(ch.codePointAt(0))), x = t.vert ? -i * e - (g.measureText(ch).width * t.eh) / 200 : x0 + (g.measureText(p).width * t.eh) / 100 + (j * t.trk * t.tam) / 1000 + q, y = t.vert ? j * passoV(t) + t.tam * 0.85 : i * e - t.base;
      if (s.length) o.push(...C.transformar(s, C.mult([m[0], m[1], m[2], m[3], m[4] + t.x, m[5] + t.y], [(k * t.eh) / 100, 0, 0, (-k * t.ev) / 100, x, y]))); p += ch; if (/\s/.test(ch)) q += ex;
    });
  }); return o;
}
const passoV = (t) => t.tam * (t.ev / 100) + (t.trk * t.tam) / 1000;
async function deformarTxt(A) {
  const c = A.c, antes = c.txt.warp || null, w0 = antes || { estilo: 'nenhum', dobra: 50, hor: 0, vert: 0 }, P = (k, r) => ({ k, tipo: 'faixa', rotulo: r, min: -100, max: 100, sufixo: '%' }), usa = (v) => { c.txt.warp = v && v.estilo !== 'nenhum' ? { ...v } : null; redesenhar(c); A.mudou(); };
  const v = await dialogo(A.host, { titulo: 'Deformar texto', campos: [{ k: 'estilo', tipo: 'lista', rotulo: 'Estilo', opcoes: [['nenhum', 'Nenhum'], ...ESTILOS_TEXTO] }, P('dobra', 'Dobra'), P('hor', 'Distorção horizontal'), P('vert', 'Distorção vertical')], valores: { ...w0 }, vivo: (x) => usa(x || antes) }); usa(v || antes); if (v) A.registrar('Deformar texto');
}
reg(txt, {
  'type.warpText': deformarTxt,
  'type.createWorkPath': async (A) => { try { const c = A.c, subs = C.transformar(await contornosTxt(c.txt), [1, 0, 0, 1, c.x, c.y]); novoCam(A, subs); A.registrar('Criar demarcador de trabalho'); } catch (e) { A.erro(e); } },
  'type.convertToShape': async (A) => { try { const c = A.c, subs = await contornosTxt(c.txt); c.forma = { subs, regra: 'nonzero', fill: c.txt.cor, stroke: null, sw: 1, join: 'miter' }; c.tipo = 'forma'; c.txt = null; desenharForma(c); A.mudou(); A.registrar('Converter em forma'); A.casca.pintarOpcoes(); } catch (e) { A.erro(e); } },
  'type.orientation.vertical': { run: (A) => A.mudarTexto({ vert: true }), ck: (A) => !!A.c.txt.vert }, 'type.orientation.horizontal': { run: (A) => A.mudarTexto({ vert: false }), ck: (A) => !A.c.txt.vert },
});
for (const k of ['none', 'sharp', 'crisp', 'strong', 'smooth']) X['type.antiAlias.' + k] = { on: txt, run: (A) => A.mudarTexto({ aa: k }), ck: (A) => (A.c.txt.aa || 'smooth') === k };
const TXP = 'studio-foto-texto';
X['type.saveDefaultTypeStyles'] = { on: () => true, run: (A) => { const { t, x, y, m, larg, warp, ...o } = A.c?.txt || A.op.type; void t; void x; void y; void m; void larg; void warp; localStorage.setItem(TXP, JSON.stringify(o)); A.aviso('Estilo de texto padrão salvo.'); } };
X['type.loadDefaultTypeStyles'] = { on: () => !!localStorage.getItem(TXP), run: (A) => { Object.assign(A.op.type, JSON.parse(localStorage.getItem(TXP))); A.casca.pintarOpcoes(); A.casca.atualizar(); } };
X['edit.findAndReplaceText'] = { on: (A) => doc(A) && [...D.todas(A.d.camadas)].some((c) => c.txt), run: async (A) => {
  const v = await dialogo(A.host, { titulo: 'Localizar e substituir texto', ok: 'Alterar tudo', campos: [{ k: 'a', tipo: 'texto', rotulo: 'Localizar' }, { k: 'b', tipo: 'texto', rotulo: 'Alterar para' }, { k: 'm', tipo: 'caixa', rotulo: 'Maiúsculas e minúsculas' }, { k: 'p', tipo: 'caixa', rotulo: 'Somente palavras inteiras' }] }); if (!v?.a) return;
  const e = v.a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), r = new RegExp(v.p ? `(?<![\\p{L}\\p{N}])${e}(?![\\p{L}\\p{N}])` : e, v.m ? 'gu' : 'giu'); let n = 0; for (const c of D.todas(A.d.camadas)) if (c.txt) { const t = c.txt.t.replace(r, () => { n++; return v.b || ''; }); if (t !== c.txt.t) { c.txt.t = t; redesenhar(c); } } A.mudou(); if (n) A.registrar('Substituir texto'); A.aviso(`${n} ${n === 1 ? 'ocorrência alterada' : 'ocorrências alteradas'}.`);
} };
X['edit.search'] = { on: () => true, run: async (A) => buscarComandos(A, (await import('./menus.js')).MENUS, (await import('./comandos.js')).COMANDOS) };

// ---------- formas e demarcadores
function novoCam(A, subs) { const k = { id: D.novoId() + '' + Date.now(), nome: 'Demarcador de trabalho', subs }; A.d.caminhos = A.d.caminhos.filter((q) => q.nome !== k.nome); A.d.caminhos.push(k); A.cam = k.id; A.casca.mostrarPainel('paths'); A.palco.sobrepor(); }
const formas = (A) => (A.d ? D.selecionadas(A.d).filter((c) => c.forma) : []);
for (const [id, op, n] of [['unite', 'unite', 'Unir formas'], ['subtractFrontShape', 'minusFront', 'Subtrair forma frontal'], ['intersectShapeAreas', 'intersect', 'Unir formas na sobreposição'], ['excludeOverlappingShapes', 'exclude', 'Subtrair formas na sobreposição']]) X['layer.combineShapes.' + id] = { on: (A) => formas(A).length > 1, run: (A) => {
  const l = formas(A), r = pathfinder(op, l.map((c) => ({ subs: C.transformar(c.forma.subs, [1, 0, 0, 1, c.x, c.y]), regra: c.forma.regra || 'evenodd' }))).flatMap((x) => x.subs); if (!r.length) return A.aviso('O resultado ficaria vazio.'); const c = op === 'minusFront' ? l[0] : l[l.length - 1];
  c.forma = { ...c.forma, regra: 'evenodd', subs: C.transformar(r, [1, 0, 0, 1, -c.x, -c.y]) }; desenharForma(c); for (const q of l) if (q !== c) D.remover(A.d, q.id); A.d.ativas = [c.id]; A.mudou(); A.registrar(n);
} };
X['layer.combineShapes.mergeShapeComponents'] = { on: (A) => formas(A).length === 1 && A.c.forma.subs.length > 1, run: (A) => { const f = A.c.forma, r = pathfinder('unite', f.regra === 'nonzero' ? [{ subs: f.subs, regra: 'nonzero' }] : f.subs.map((s) => ({ subs: [s], regra: 'evenodd' }))).flatMap((x) => x.subs); A.c.forma = { ...f, regra: 'evenodd', subs: r }; desenharForma(A.c); A.mudou(); A.registrar('Mesclar componentes de formas'); } };
/** Seleção → curvas. */
export function selCaminho(A) { const { w, h } = A.d, m = S.lerSel(A.d), b = new Uint8Array(w * h); for (let i = 0; i < b.length; i++) b[i] = m[i] > 127; return contornosMasc(b, w, h).map((c) => curva(c, 0.8)).filter(Boolean); }
X['select.convertToShape'] = { on: (A) => !!A.d?.sel, run: (A) => { const q = A.op.forma, c = D.camada({ tipo: 'forma', nome: 'Forma', forma: { subs: selCaminho(A), fill: q.fill || A.fg, stroke: null, sw: 1, join: 'miter' } }); desenharForma(c); D.inserir(A.d, c); A.d.sel = null; A.mudou(); A.registrar('Converter em forma'); } };
X['edit.defineCustomShape'] = { on: (A) => !!(A.c?.forma || A.camAtivo?.()), run: async (A) => { const s = A.c?.forma?.subs || A.camAtivo().subs, l = C.limites(s); if (!l) return; const v = await dialogo(A.host, { titulo: 'Nome da forma', campos: [{ k: 'n', tipo: 'texto', rotulo: 'Nome' }], valores: { n: 'Forma ' + (Object.keys(PERS).length + 1) } }); if (v) { A.op.forma.pers = guardarForma(v.n, C.paraD(C.transformar(s, [100 / l.w, 0, 0, 100 / l.h, (-l.x * 100) / l.w, (-l.y * 100) / l.h]))); A.aviso('Forma adicionada à ferramenta Forma personalizada.'); } } };

// ---------- seleções automáticas
const auto = (modo, nome) => async (A) => { const { w, h } = A.d; try { const m = await A.processar('segmentar', '', D.compor(A.d), w, h, { modo }); if (!m.some((v) => v > 127)) return A.aviso('Não encontrei nada para selecionar.'); S.gravarSel(A.d, m); A.palco.sobrepor(); A.registrar(nome); } catch (e) { A.erro(e); } };
const SEM = 'Por cor, contraste e posição, sem rede neural.';
X['select.subject'] = { on: doc, run: auto('assunto', 'Selecionar assunto'), nota: SEM }; X['select.sky'] = { on: doc, run: auto('ceu', 'Selecionar céu'), nota: SEM };
X['select.isolateLayers'] = { on: (A) => !!A.isolar || !!A.c, ck: (A) => !!A.isolar, run: (A) => { A.isolar = A.isolar ? null : new Set(D.selecionadas(A.d).map((c) => c.id)); A.casca.atualizar(); } };
X['select.focusArea'] = { on: doc, run: async (A) => { const v = await dialogo(A.host, { titulo: 'Área de foco', campos: [{ k: 't', tipo: 'faixa', rotulo: 'Intervalo em foco', min: 1, max: 100, padrao: 50 }] }); if (!v) return; const { w, h } = A.d, d = D.compor(A.d), e = new Uint8ClampedArray(w * h); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = (y * w + x) * 4; e[y * w + x] = Math.min(255, Math.abs(4 * d[i + 1] - d[i - 3] - d[i + 5] - d[i - w * 4 + 1] - d[i + w * 4 + 1]) * 3); } const { gauss1 } = await import('./filtros.js'), g = gauss1(e, w, h, Math.max(2, Math.max(w, h) / 120)); let mx = 1; for (const q of g) if (q > mx) mx = q; const l = mx * (1 - v.t / 100) * 0.6; for (let i = 0; i < g.length; i++) g[i] = Math.max(0, Math.min(1, (g[i] - l) / (mx * 0.08) + 0.5)) * 255; S.gravarSel(A.d, g); A.palco.sobrepor(); A.registrar('Área de foco'); } };

// ---------- imagem
X['image.mode.grayscale'] = { on: doc, nota: 'Tira a cor de todas as camadas; o documento continua em RGB.', run: (A) => { const cz = (h) => { if (!h) return h; const v = Math.round(luma(...hex2rgb(h))); return rgb2hex(v, v, v); }; for (const c of D.todas(A.d.camadas)) { if (c.txt) { c.txt.cor = cz(c.txt.cor); redesenhar(c); } else if (c.forma) { c.forma = { ...c.forma, fill: cz(c.forma.fill), stroke: cz(c.forma.stroke) }; desenharForma(c); } else if (c.cheia?.tipo === 'cor') c.cheia = { ...c.cheia, cor: cz(c.cheia.cor) }; else if (c.so) { if (!c.so.filtros.some((f) => f.id === 'blackWhite')) { c.tipo = 'px'; c.so = null; cinza(A, c); } } else if (c.px) cinza(A, c); } A.mudou(); A.registrar('Tons de cinza'); } };
function cinza(A, c) { const b = c.px.limites(); if (!b) return; const d = c.px.ler(b.x, b.y, b.w, b.h); for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = luma(d[i], d[i + 1], d[i + 2]); c.px.gravar(b.x, b.y, b.w, b.h, d); }
X['image.calculations'] = { on: doc, run: async (A) => {
  const d = A.d, l = [...D.todas(d.camadas)].filter((c) => c.px), F = (n) => [{ k: 'c' + n, tipo: 'lista', rotulo: `Origem ${n}: camada`, opcoes: [['', 'Mesclada'], ...l.map((c) => [String(c.id), c.nome])] }, { k: 'k' + n, tipo: 'lista', rotulo: 'Canal', opcoes: [['g', 'Cinza'], ['0', 'Vermelho'], ['1', 'Verde'], ['2', 'Azul'], ['3', 'Transparência'], ...(d.sel ? [['s', 'Seleção']] : []), ...d.alfas.map((a, i) => ['a' + i, a.nome])] }, { k: 'i' + n, tipo: 'caixa', rotulo: 'Inverter' }];
  const v = await dialogo(A.host, { titulo: 'Cálculos', larg: 340, campos: [...F(1), ...F(2), { k: 'm', tipo: 'lista', rotulo: 'Mesclagem', opcoes: MODOS }, { k: 'op', tipo: 'faixa', rotulo: 'Opacidade', min: 0, max: 100, sufixo: '%' }, { k: 'r', tipo: 'lista', rotulo: 'Resultado', opcoes: [['canal', 'Novo canal'], ['sel', 'Seleção'], ['doc', 'Novo documento']] }], valores: { c1: '', k1: 'g', c2: '', k2: 'g', m: 'multiplicar', op: 100, r: 'canal' } }); if (!v) return;
  const cv = (n) => { const k = v['k' + n], o = new Uint8ClampedArray(d.w * d.h * 4); let m; if (k === 's' || k[0] === 'a') m = (k === 's' ? d.sel : d.alfas[+k.slice(1)].p).ler(0, 0, d.w, d.h); const c = l.find((q) => String(q.id) === v['c' + n]), p = m ? null : c ? tudo(A, c) : D.compor(d); for (let i = 0; i < d.w * d.h; i++) { let q = m ? m[i] : k === 'g' ? luma(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]) : p[i * 4 + +k]; if (v['i' + n]) q = 255 - q; o[i * 4] = o[i * 4 + 1] = o[i * 4 + 2] = q; o[i * 4 + 3] = 255; } return o; };
  const a = cv(2); misturar(a, cv(1), v.m, v.op / 100); if (v.r === 'doc') { const n = D.novoDoc({ w: d.w, h: d.h, res: d.res, nome: 'Cálculos' }); n.camadas[0].px = dePixels(d.w, d.h, a); return A.abrirDoc(n); } const m = new Uint8ClampedArray(d.w * d.h); for (let i = 0; i < m.length; i++) m[i] = a[i * 4]; if (v.r === 'sel') S.gravarSel(d, m); else d.alfas.push({ nome: `Alfa ${d.alfas.length + 1}`, p: dePixels(d.w, d.h, m, 1) }); A.palco.sobrepor(); A.registrar('Cálculos');
} };

// ---------- arquivo: scripts, automatizar e imprimir
/** Roda vários comandos como um passo só do histórico. */
async function lote(A, nome, f) { const r = A.registrar, at = [...A.d.ativas]; A.registrar = () => {}; try { await f(); } finally { A.registrar = r; } A.d.ativas = at.filter((i) => D.achar(A.d, i)); A.mudou(); A.registrar(nome); }
const cada = (nome, id, f) => ({ on: (A) => doc(A) && [...D.todas(A.d.camadas)].some(f), run: (A) => lote(A, nome, async () => { const { COMANDOS: K } = await import('./comandos.js'); for (const c of [...D.todas(A.d.camadas)]) if (f(c)) { A.d.ativas = [c.id]; K[id].run(A); } }) });
X['file.scripts.flattenAllLayerEffects'] = cada('Achatar todos os efeitos', 'layer.rasterize.layerStyle', (c) => !!c.est && !!c.px); X['file.scripts.flattenAllMasks'] = cada('Achatar todas as máscaras', 'layer.layerMask.apply', (c) => !!c.mask && c.tipo === 'px');
const IMG = [{ name: 'Imagens', extensions: ['psd', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'] }], varios = async (A) => { const l = await pickFiles(IMG), o = []; for (const p of l || []) try { o.push({ p, d: await docDeArquivo(p) }); } catch (e) { A.erro(e); } return o; };
const pilha = (l) => { const w = Math.max(...l.map((x) => x.d.w)), h = Math.max(...l.map((x) => x.d.h)), n = D.novoDoc({ w: 1, h: 1, fundo: 'transparente', nome: 'Pilha' }); n.w = w; n.h = h; n.camadas = l.map((x) => D.camada({ nome: base(x.p), px: dePixels(x.d.w, x.d.h, D.compor(x.d)) })); n.ativas = [n.camadas[n.camadas.length - 1].id]; return n; };
X['file.scripts.loadFilesIntoStack'] = { on: () => true, run: async (A) => { const l = await varios(A); if (l.length) A.abrirDoc(pilha(l)); } };
X['file.scripts.statistics'] = { on: () => true, run: async (A) => { const { PILHA } = await import('./inteligente.js'), N = { mean: 'Média', median: 'Mediana', maximum: 'Máximo', minimum: 'Mínimo', range: 'Intervalo', summation: 'Somatório', variance: 'Variância', standardDeviation: 'Desvio padrão', skewness: 'Assimetria', kurtosis: 'Curtose', entropy: 'Entropia' }, v = await dialogo(A.host, { titulo: 'Estatísticas da imagem', ok: 'Escolher arquivos…', campos: [{ k: 'm', tipo: 'lista', rotulo: 'Modo de pilha', opcoes: PILHA.map((k) => [k, N[k] || k]) }], valores: { m: 'mean' } }); if (!v) return; const l = await varios(A); if (l.length < 2) return l.length && A.aviso('Escolha pelo menos dois arquivos.'); A.abrirDoc(pilha(l)); A.d.ativas = A.d.camadas.map((c) => c.id); const n = converter(A, false); desenharObj(n, { ...n.so, pilha: v.m }); A.mudou(); A.registrar('Estatísticas'); } };
X['file.scripts.imageProcessor'] = { on: () => true, run: async (A) => {
  const v = await dialogo(A.host, { titulo: 'Processador de imagens', ok: 'Escolher imagens…', campos: [{ k: 'f', tipo: 'lista', rotulo: 'Formato', opcoes: [['jpg', 'JPEG'], ['png', 'PNG'], ['webp', 'WebP']] }, { k: 'q', tipo: 'faixa', rotulo: 'Qualidade', min: 1, max: 100, se: (x) => x.f !== 'png' }, { k: 'r', tipo: 'caixa', rotulo: 'Redimensionar para caber' }, { k: 'w', tipo: 'num', rotulo: 'Largura', min: 1, max: 30000, sufixo: 'px', se: (x) => x.r }, { k: 'h', tipo: 'num', rotulo: 'Altura', min: 1, max: 30000, sufixo: 'px', se: (x) => x.r }], valores: { f: 'jpg', q: 85, r: false, w: 1920, h: 1920 } }); if (!v) return;
  const l = await pickFiles(IMG); if (!l?.length) return; const pasta = await pickFolder(); if (!pasta) return; let n = 0;
  for (const p of l) try { const d = await docDeArquivo(p), k = v.r ? Math.min(1, v.w / d.w, v.h / d.h) : 1, c = tela(Math.round(d.w * k), Math.round(d.h * k)), g = c.getContext('2d'); if (v.f === 'jpg') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); } g.imageSmoothingQuality = 'high'; g.drawImage(paraTela(D.compor(d), d.w, d.h), 0, 0, c.width, c.height); const alvo = `${pasta}/${base(p)}.${v.f}`; await gravarBytes(l.includes(alvo) ? `${pasta}/${base(p)} copiar.${v.f}` : alvo, await bytesDe(c, { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[v.f], v.q / 100)); n++; } catch (e) { A.erro(e); } A.aviso(`${n} ${n === 1 ? 'imagem gravada' : 'imagens gravadas'}.`);
} };
X['file.automate.contactSheetII'] = { on: () => true, run: async (A) => {
  const N = (k, r, a, b, x = {}) => ({ k, tipo: 'num', rotulo: r, min: a, max: b, ...x }), v = await dialogo(A.host, { titulo: 'Folha de contato II', ok: 'Escolher imagens…', campos: [N('w', 'Largura', 100, 20000, { sufixo: 'px' }), N('h', 'Altura', 100, 20000, { sufixo: 'px' }), N('c', 'Colunas', 1, 50), N('l', 'Linhas', 1, 50), { k: 'n', tipo: 'caixa', rotulo: 'Nome do arquivo como legenda' }], valores: { w: 2480, h: 3508, c: 5, l: 6, n: true } }); if (!v) return; const l = await varios(A); if (!l.length) return; const pp = v.c * v.l;
  for (let i = 0; i < l.length; i += pp) { const n = D.novoDoc({ w: v.w, h: v.h, res: 300, nome: `Folha de contato ${i / pp + 1}` }), m = Math.round(v.w * 0.02), W = (v.w - m * (v.c + 1)) / v.c, H = (v.h - m * (v.l + 1)) / v.l, f = v.n ? Math.max(12, Math.round(Math.min(W, H) * 0.07)) : 0; l.slice(i, i + pp).forEach((x, j) => { const X0 = m + (j % v.c) * (W + m), Y0 = m + Math.floor(j / v.c) * (H + m), k = Math.min(W / x.d.w, (H - f * 1.6) / x.d.h), w = Math.max(1, Math.round(x.d.w * k)), h = Math.max(1, Math.round(x.d.h * k)), c = tela(w, h), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(paraTela(D.compor(x.d), x.d.w, x.d.h), 0, 0, w, h); n.camadas.push(D.camada({ nome: base(x.p), px: dePixels(w, h, deTela(c), 4, Math.round(X0 + (W - w) / 2), Math.round(Y0 + (H - f * 1.6 - h) / 2)) })); if (f) { const t = D.camada({ tipo: 'texto', nome: base(x.p), px: new Plano(4), txt: { ...A.op.type, t: base(x.p), tam: f, cor: '#000000', al: 'center', larg: null, m: null, warp: null, x: Math.round(X0 + W / 2), y: Math.round(Y0 + H - f * 0.3) } }); redesenhar(t); n.camadas.push(t); } }); A.abrirDoc(n); }
} };
async function imprime(A, op) { try { const { imprimir } = await import('../imprimir.js'), d = A.d, u = URL.createObjectURL(new Blob([await bytesDe(A.imagemFinal('#ffffff'), 'image/png')], { type: 'image/png' })); await imprimir([{ src: u, w: (d.w / d.res) * 25.4, h: (d.h / d.res) * 25.4 }], op); } catch (e) { A.erro(e); } }
X['file.print'] = { on: doc, run: async (A) => { const v = await dialogo(A.host, { titulo: 'Imprimir', ok: 'Imprimir…', campos: [{ k: 'm', tipo: 'lista', rotulo: 'Tamanho', opcoes: [['caber', 'Ajustar à página'], ['real', `Tamanho real (${((A.d.w / A.d.res) * 2.54).toFixed(1).replace('.', ',')} × ${((A.d.h / A.d.res) * 2.54).toFixed(1).replace('.', ',')} cm)`]] }], valores: { m: 'caber' } }); if (v) imprime(A, { caber: v.m === 'caber' }); } };
X['file.printOneCopy'] = { on: doc, run: (A) => imprime(A, {}) };
X['file.automate.cropAndStraightenPhotos'] = { on: doc, nota: 'Separa as fotos e corta cada uma; não gira.', run: async (A) => {
  const { w, h } = A.d, d = D.compor(A.d), k = Math.max(1, Math.round(Math.max(w, h) / 600)), W = Math.floor(w / k), H = Math.floor(h / k), at = (x, y) => (y * k * w + x * k) * 4, f = [0, 1, 2].map((c) => [at(0, 0), at(W - 1, 0), at(0, H - 1), at(W - 1, H - 1)].map((i) => d[i + c]).sort((a, b) => a - b)[1]), v = new Uint8Array(W * H), o = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = at(x, y); v[y * W + x] = Math.abs(d[i] - f[0]) + Math.abs(d[i + 1] - f[1]) + Math.abs(d[i + 2] - f[2]) > 45 ? 1 : 0; }
  for (let i = 0; i < v.length; i++) if (v[i] === 1) { let a = W, b = H, e = 0, g = 0, n = 0; const s = [i]; v[i] = 2; while (s.length) { const q = s.pop(), x = q % W, y = (q / W) | 0; n++; a = Math.min(a, x); e = Math.max(e, x); b = Math.min(b, y); g = Math.max(g, y); for (const [X1, Y1] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) if (X1 >= 0 && Y1 >= 0 && X1 < W && Y1 < H && v[Y1 * W + X1] === 1) { v[Y1 * W + X1] = 2; s.push(Y1 * W + X1); } } if (n > W * H * 0.01) o.push([a * k, b * k, (e - a + 1) * k, (g - b + 1) * k]); }
  if (!o.length) return A.aviso('Não encontrei fotos separadas do fundo.'); const orig = A.d; o.forEach(([x, y, q, z], i) => { const n = D.novoDoc({ w: q, h: z, res: orig.res, nome: `${orig.nome.replace(/\.\w+$/, '')} ${i + 1}` }); n.camadas[0].px = dePixels(q, z, D.compor(orig, x, y, q, z)); A.abrirDoc(n); });
} };

// ---------- exibir e janela
const enc = (k) => ({ on: doc, run: (A) => { A.enc[k] = !A.enc[k]; A.encaixar = true; }, ck: (A) => A.encaixar && !!A.enc[k] });
for (const k of ['guides', 'grid', 'layers', 'documentBounds']) X['view.snapTo.' + k] = enc(k);
X['view.snapTo.all'] = { on: doc, run: (A) => { for (const k of Object.keys(A.enc)) A.enc[k] = true; A.encaixar = true; } };
for (const [k, v] of [['layerEdges', 'bordas'], ['count', 'contagem'], ['notes', 'notas'], ['smartGuides', 'smart'], ['targetPath', 'demarc']]) X['view.show.' + k] = { on: doc, run: (A) => { A.ver[v] = !A.ver[v]; A.palco.pedir(); }, ck: (A) => !!A.ver[v] };
X['view.show.all'] = { on: doc, run: (A) => { for (const k of Object.keys(A.ver)) A.ver[k] = true; A.extras = true; A.palco.pedir(); } };
X['view.clearCanvasGuides'] = { on: (A) => !!A.d?.guias.length, run: (A) => { A.d.guias = []; A.palco.pedir(); A.registrar('Limpar guias'); } };
/** Prova de cores: filtro SVG só na tela; o arquivo não muda. Matrizes de Machado, Oliveira e Fernandes (2009), grau 1. */
const PROVA = { colorBlindnessProtanopia: ['matrix', '0.152 1.053 -0.205 0 0 0.115 0.786 0.099 0 0 -0.004 -0.048 1.052 0 0 0 0 0 1 0'], colorBlindnessDeuteranopia: ['matrix', '0.367 0.861 -0.228 0 0 0.280 0.673 0.047 0 0 -0.012 0.043 0.969 0 0 0 0 0 1 0'], legacyMacintoshRgb: ['gama', 1.8 / 2.2] };
function provar(A, k, on) {
  A.prova = k; A.provaOn = on; const p = A.casca.palco; p.querySelector('.es-prova')?.remove(); const cv = p.querySelector('canvas'); if (!cv) return; if (!on || !k) { cv.style.filter = ''; return; }
  const [t, v] = PROVA[k], s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', 'es-prova'); s.setAttribute('width', 0); s.setAttribute('height', 0); s.style.position = 'absolute'; const f = document.createElementNS(s.namespaceURI, 'filter'); f.id = 'es-prova-' + k; f.setAttribute('color-interpolation-filters', t === 'matrix' ? 'linearRGB' : 'sRGB');
  if (t === 'matrix') { const m = document.createElementNS(s.namespaceURI, 'feColorMatrix'); m.setAttribute('values', v); f.append(m); } else { const c = document.createElementNS(s.namespaceURI, 'feComponentTransfer'); for (const x of 'RGB') { const q = document.createElementNS(s.namespaceURI, 'feFunc' + x); q.setAttribute('type', 'gamma'); q.setAttribute('exponent', v); c.append(q); } f.append(c); } s.append(f); p.append(s); cv.style.filter = `url(#${f.id})`;
}
for (const k of Object.keys(PROVA)) X['view.proofSetup.' + k] = { on: doc, run: (A) => provar(A, k, true), ck: (A) => A.prova === k };
X['view.proofColors'] = { on: (A) => doc(A) && !!A.prova, run: (A) => provar(A, A.prova, !A.provaOn), ck: (A) => !!A.provaOn };
for (const [k, l] of [['matchZoom', ['z']], ['matchLocation', ['x', 'y']], ['matchRotation', ['rot']], ['matchAll', ['z', 'x', 'y', 'rot']]]) X['window.arrange.' + k] = { on: (A) => A.docs.length > 1, run: (A) => { for (const s of A.docs) if (s !== A.s) { s.vista.pronta = true; for (const q of l) s.vista[q] = A.v[q]; } } };
const texto = (A, t, l) => { const j = janela(A.host, t, el('div', { class: 'es-info', style: 'grid-template-columns:auto 1fr;gap:4px 14px' }, ...l.flatMap(([a, b]) => [el('span', { class: 'muted', text: a }), el('span', { text: String(b) })])), { larg: 380, botoes: [el('span', { class: 'grow' }), el('button', { class: 'btn primary', text: 'OK', onclick: () => j.fechar() })] }); };
X['help.about'] = { on: () => true, run: (A) => texto(A, 'Sobre', [['App', 'Foto · Estúdio do Excalibur OS'], ['Formatos', 'PSD, PNG, JPEG, WebP, GIF, BMP, SVG'], ['Cor', 'RGB, 8 bits por canal']]) };
X['help.systemInfo'] = { on: () => true, run: (A) => texto(A, 'Informações do sistema', [['Sistema', navigator.platform], ['Processadores', navigator.hardwareConcurrency || '—'], ['Tela', `${screen.width} × ${screen.height} @${devicePixelRatio}x`], ['Documentos abertos', A.docs.length], ['Limite de tamanho', '120 megapixels']]) };
export const COMANDOS2 = X;
export { EDICAO, ext };

// ---------- Galeria de filtros: lista por grupo, controles do efeito escolhido e pilha de efeitos
FG.filterGallery.larg = 420;
FG.filterGallery.campos[0].montar = ({ valor, por, host }) => {
  let l = valor.map((e) => ({ ...e, v: { ...e.v } })), s = l.length - 1; const no = el('div', { class: 'es-galeria' }), grupos = new Map(); for (const [id, f] of Object.entries(GALERIA)) if (f.grupo) grupos.set(f.grupo, [...(grupos.get(f.grupo) || []), [id, f.nome]]);
  const avisa = () => por(l.map((e) => ({ ...e, v: { ...e.v } }))), muda = (n) => { l = n; s = Math.max(0, Math.min(s, l.length - 1)); pinta(); avisa(); };
  function pinta() {
    const e = l[s], sel = el('select', { class: 'es-lista-f', size: 12, 'aria-label': 'Efeito', onchange: () => muda(l.map((x, i) => (i === s ? { ...x, id: sel.value, v: padraoG(sel.value) } : x))) }, ...[...grupos].map(([g, f]) => el('optgroup', { label: g }, ...f.map(([id, n]) => el('option', { value: id, text: n, selected: id === e.id })))));
    const pilha = el('div', { class: 'es-lista' }, ...l.map((x, i) => el('div', { class: 'es-li' + (i === s ? ' on' : '') }, btnIcone(x.on === false ? I.olhoF : I.olho, 'Mostrar ou ocultar o efeito', () => muda(l.map((y, k) => (k === i ? { ...y, on: y.on === false } : y)))), el('button', { type: 'button', class: 'nm es-link', text: GALERIA[x.id].nome, onclick: () => { s = i; pinta(); } }))).reverse());
    no.replaceChildren(sel, el('div', { class: 'es-gal-c' }, formulario(host, GALERIA[e.id].campos.filter((c) => c.k !== 'fg' && c.k !== 'bg'), e.v, () => avisa()).no || '', pilha, el('div', { class: 'es-pe' }, btnIcone(I.mais, 'Nova camada de efeito', () => { l = [...l, { ...l[s], v: { ...l[s].v } }]; s = l.length - 1; pinta(); avisa(); }), btnIcone(I.lixo, 'Excluir camada de efeito', () => l.length > 1 && muda(l.filter((_, i) => i !== s))))));
  }
  pinta(); return no;
};
