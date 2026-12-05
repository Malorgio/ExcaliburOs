// Objetos inteligentes: a camada guarda o documento original e refaz os pixels a cada transformação ou filtro.
// c.so é imutável: toda mudança cria outro objeto (o histórico compartilha). { id, doc, m, wp, filtros, fm, fmOn, link, pilha, pend }
import { pickFile, pickSave } from '../../api.js';
import { dialogo } from '../ui.js';
import * as D from './doc.js';
import { Plano, dePixels } from './plano.js';
import { MODOS, misturar } from './mistura.js';
import { margem } from './estilos.js';
import { deformar, mul3, ap, EDICAO } from './transformar.js';
import { deformarMalha, bezier, grade } from './malha.js';
import { limites, tracar } from '../caminho.js';
import { gravarPsd, lerPsd, deB64 } from './psd.js';
import { tela, deTela, gravarBytes, lerBytes, imagemDe, ext } from './foto.js';

const novoSo = () => 's' + Date.now().toString(36) + D.novoId();
let cache = { k: null };
const ESTAT = {
  mean: (v) => v.reduce((a, b) => a + b, 0) / v.length, median: (v) => { v.sort((a, b) => a - b); const n = v.length; return n % 2 ? v[n >> 1] : (v[n / 2 - 1] + v[n / 2]) / 2; }, maximum: (v) => Math.max(...v), minimum: (v) => Math.min(...v), range: (v) => Math.max(...v) - Math.min(...v), summation: (v) => v.reduce((a, b) => a + b, 0),
  variance: (v) => mom(v, 2), standardDeviation: (v) => Math.sqrt(mom(v, 2)), skewness: (v) => 128 + 40 * (mom(v, 3) / (mom(v, 2) ** 1.5 || 1)), kurtosis: (v) => 40 * (mom(v, 4) / (mom(v, 2) ** 2 || 1)), entropy: (v) => { const c = {}; for (const x of v) c[x] = (c[x] || 0) + 1; return -32 * Object.values(c).reduce((a, n) => a + (n / v.length) * Math.log2(n / v.length), 0); },
};
const mom = (v, k) => { const m = v.reduce((a, b) => a + b, 0) / v.length; return v.reduce((a, b) => a + (b - m) ** k, 0) / v.length; };
export const PILHA = Object.keys(ESTAT);
/** Pixels do conteúdo original (só o último fica em memória). */
export function fonteObj(so) {
  const d = so.doc; if (cache.k === d && cache.p === so.pilha) return cache.s; let px;
  const l = so.pilha ? d.camadas.filter((c) => c.vis) : []; if (l.length > 1) { const b = l.map((c) => D.comporCamada(d, c)), v = new Array(l.length), f = ESTAT[so.pilha]; px = new Uint8ClampedArray(b[0].length); for (let i = 0; i < px.length; i++) { if (i % 4 === 3) { let a = 0; for (const q of b) a = Math.max(a, q[i]); px[i] = a; continue; } for (let k = 0; k < b.length; k++) v[k] = b[k][i]; px[i] = f(v); } } else px = D.compor(d);
  return (cache = { k: d, p: so.pilha, s: { x: 0, y: 0, w: d.w, h: d.h, d: px } }).s;
}
const baseDe = (so) => { const s = fonteObj(so), o = so.wp ? deformarMalha(s, 16, 16, grade(16, 16, (u, v) => bezier(so.wp, u, v))) : deformar({ ...s }, so.m); return dePixels(o.w, o.h, o.d, 4, o.x, o.y); };
export const ativos = (so) => so.filtros.filter((f) => f.on !== false);
/** Refaz os pixels sem filtros e marca os filtros para rodar depois (registrar → refazer). */
export function desenharObj(c, so = c.so) { c.so = { ...so, pend: ativos(so).length > 0 }; c.px = baseDe(so); return c; }
/** Roda, fora da interface, os filtros inteligentes que ficaram pendentes e entrega o resultado a todos os estados que usam o mesmo objeto. */
export function refazer(A, s = A.s) {
  for (const c of D.todas(s.doc.camadas)) { const so = c.so; if (!so?.pend || so.rodando) continue; so.rodando = true;
    (async () => {
      const { w, h } = s.doc, x = c.x, y = c.y, px = baseDe(so), ini = px.ler(-x, -y, w, h); let b = ini.slice();
      for (const f of ativos(so)) { const o = await A.processar(f.tipo, f.id, b.slice(), w, h, f.v); if ((f.op ?? 100) >= 100 && (f.modo || 'normal') === 'normal') b = o; else misturar(b, o, f.modo || 'normal', (f.op ?? 100) / 100, null, true); }
      if (so.fm && so.fmOn !== false) { const m = so.fm.ler(-x, -y, w, h); for (let i = 0; i < m.length; i++) { const k = m[i] / 255; if (k < 1) for (let z = i * 4; z < i * 4 + 4; z++) b[z] = ini[z] + (b[z] - ini[z]) * k; } }
      px.gravar(-x, -y, w, h, b); so.pend = false; for (const d of [s.doc, ...s.hist.l.map((q) => q.doc)]) for (const q of D.todas(d.camadas)) if (q.so === so) q.px = px.clone();
      if (A.s === s) { A.mudou(); A.casca.atualizar(); } else for (let k = 0; k < Math.ceil(w / 256) * Math.ceil(h / 256); k++) s.sujos.add(k);
    })().catch(A.erro).finally(() => { so.rodando = false; });
  }
}
/** Filtro ou ajuste aplicado a um objeto inteligente: fica na lista, editável. Com seleção, vira máscara do filtro. */
export function anexar(A, c, f) {
  let so = { ...c.so, filtros: [...c.so.filtros, { op: 100, modo: 'normal', on: true, ...f }] }; const { w, h, sel } = A.d;
  if (sel && !so.fm) so = { ...so, fm: new Plano(1, 0).gravar(-c.x, -c.y, w, h, sel.ler(0, 0, w, h)), fmOn: true }; so.pend = !!so.fm; c.so = so; c._fx = true;
}
export function mudarFiltros(A, c, filtros, nome, x = {}) { const so = { ...c.so, filtros, ...x }; if (!filtros.length) delete so.fm; desenharObj(c, so); A.mudou(); A.registrar(nome); }
/** Transforma as camadas escolhidas num objeto inteligente. */
export function converter(A, registra = true) {
  const d = A.d, l = D.selecionadas(d); if (!l.length) return null; const tudo = { x: 0, y: 0, w: d.w, h: d.h }; let r = null;
  for (const c of D.todas(l)) { if (c.filhos) continue; const b = c.px ? D.caixa(c) : c.tipo === 'ajuste' ? null : tudo; if (!b) continue; const g = c.est ? Math.ceil(margem(c.est)) : 0; r = D.uniao(r, { x: b.x - g, y: b.y - g, w: b.w + 2 * g, h: b.h + 2 * g }); } r = r || tudo;
  const so1 = l.length === 1 && !l[0].filhos, c0 = l[l.length - 1], doc = { ...D.novoDoc({ w: 1, h: 1, res: d.res }), w: r.w, h: r.h, nome: c0.nome + '.psd', camadas: l.map((c) => D.duplicar(c, '')) };
  for (const c of D.todas(doc.camadas)) { c.x -= r.x; c.y -= r.y; c.mx -= r.x; c.my -= r.y; c.elo = null; } if (so1) Object.assign(doc.camadas[0], { modo: 'normal', op: 1, clip: false, vis: true }); doc.ativas = [doc.camadas[0].id];
  const n = D.camada({ tipo: 'obj', nome: c0.nome, px: new Plano(4), modo: so1 ? c0.modo : 'normal', op: so1 ? c0.op : 1, clip: so1 && c0.clip, so: { id: novoSo(), doc, m: [1, 0, r.x, 0, 1, r.y, 0, 0, 1], filtros: [] } });
  const t = D.achar(d, c0.id); t.lista.splice(t.i + 1, 0, n); for (const c of l) D.remover(d, c.id); d.ativas = [n.id]; A.alvo = 'px'; desenharObj(n); if (registra) { A.mudou(); A.registrar('Converter em objeto inteligente'); A.casca.pintarOpcoes(); } return n;
}
export function editarConteudo(A) { const c = A.c, pai = A.s, ja = A.docs.findIndex((s) => s.pai?.s === pai && s.pai.id === c.so.id); if (ja >= 0) return A.trocarAba(ja); const d = D.clonar(c.so.doc); d.nome = c.nome + ' (conteúdo)'; const s = A.abrirDoc(d); s.pai = { s: pai, id: c.so.id }; A.aviso('Edite e salve (⌘S) para atualizar o objeto inteligente.'); }
function trocarDoc(c, doc) { const a = c.so.doc, t = [1, 0, (a.w - doc.w) / 2, 0, 1, (a.h - doc.h) / 2, 0, 0, 1]; desenharObj(c, { ...c.so, doc, m: mul3(c.so.m, t) }); }
/** ⌘S na aba do conteúdo: devolve o resultado a todas as cópias do objeto. */
export function devolver(A) {
  const s = A.s, { s: p, id } = s.pai, i = A.docs.indexOf(p); if (i < 0) { A.aviso('O documento de origem foi fechado. Use Salvar como.'); return false; } const doc = D.clonar(s.doc), eu = A.i; let n = 0;
  for (const c of D.todas(p.doc.camadas)) if (c.so?.id === id) { trocarDoc(c, doc); n++; } if (!n) { A.aviso('O objeto inteligente não existe mais no documento de origem.'); return false; }
  A.i = i; A.mudou(); A.registrar('Atualizar objeto inteligente'); A.i = eu; s.salvo = s.hist.l[s.hist.i]; A.casca.pintarAbas(); A.casca.atualizar(); A.palco.pedir(); A.aviso('Objeto inteligente atualizado.'); return true;
}
export async function docDeArquivo(p) { const b = await lerBytes(p); if (ext(p) === 'psd') { const d = restaurar(lerPsd(b)); d.nome = p.split('/').pop(); return d; } const c = await imagemDe(b, ext(p) === 'svg' ? 'image/svg+xml' : 'image/' + ext(p).replace('jpg', 'jpeg')), d = D.novoDoc({ w: 1, h: 1, fundo: 'transparente', nome: p.split('/').pop() }); d.w = c.width; d.h = c.height; d.camadas[0].px = dePixels(c.width, c.height, deTela(c)); return d; }
const IMG = [{ name: 'Imagens', extensions: ['psd', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'] }];
/** Arquivo › Inserir: a imagem entra inteira, cabendo na tela, já em transformação. */
export async function inserir(A, vinculado) {
  const p = await pickFile(IMG); if (!p) return; try {
    const doc = await docDeArquivo(p), d = A.d, k = Math.min(1, d.w / doc.w, d.h / doc.h), n = D.camada({ tipo: 'obj', nome: p.split('/').pop().replace(/\.\w+$/, ''), px: new Plano(4), so: { id: novoSo(), doc, m: [k, 0, (d.w - doc.w * k) / 2, 0, k, (d.h - doc.h * k) / 2, 0, 0, 1], filtros: [], ...(vinculado ? { link: p } : {}) } });
    D.inserir(d, n); desenharObj(n); A.mudou(); A.registrar(vinculado ? 'Inserir vinculado' : 'Inserir incorporado'); A.F.ttr.iniciar('livre');
  } catch (e) { A.erro(e); }
}
const tem = (A) => !!A.c?.so, lig = (A) => !!A.c?.so?.link, fil = (A) => !!A.c?.so?.filtros.length;
const reler = async (A, l) => { let n = 0; for (const c of l) try { trocarDoc(c, await docDeArquivo(c.so.link)); n++; } catch (e) { A.erro(e); } if (n) { A.mudou(); A.registrar('Atualizar conteúdo modificado'); } };
const ligados = (A) => (A.d ? [...D.todas(A.d.camadas)].filter((c) => c.so?.link) : []);
const semLink = (A, l) => { for (const c of l) { const { link, ...so } = c.so; c.so = so; void link; } A.registrar('Incorporar vinculado'); };
export async function opcoesFiltro(A, c, i) { const f0 = c.so.filtros, v = await dialogo(A.host, { titulo: 'Opções de mesclagem do filtro', campos: [{ k: 'modo', tipo: 'lista', rotulo: 'Modo', opcoes: MODOS }, { k: 'op', tipo: 'faixa', rotulo: 'Opacidade', min: 0, max: 100, sufixo: '%' }], valores: { modo: f0[i].modo, op: f0[i].op } }); if (v) mudarFiltros(A, c, f0.map((f, k) => (k === i ? { ...f, ...v } : f)), 'Opções do filtro inteligente'); }
export const COMANDOS_SO = {
  'layer.smartObjects.convertToSmartObject': { run: (A) => converter(A), on: (A) => !!A.c }, 'filter.convertForSmartFilters': { run: (A) => converter(A), on: (A) => !!A.c && !A.c.so },
  'layer.smartObjects.newSmartObjectViaCopy': { run: (A) => { const q = D.duplicar(A.c); q.so = { ...q.so, id: novoSo() }; D.inserir(A.d, q); A.mudou(); A.registrar('Novo objeto inteligente via cópia'); }, on: tem },
  'layer.smartObjects.editContents': { run: editarConteudo, on: tem }, 'layer.smartObjects.updateModifiedContent': { run: (A) => reler(A, [A.c]), on: lig }, 'layer.smartObjects.updateAllModifiedContent': { run: (A) => reler(A, ligados(A)), on: (A) => ligados(A).length > 0 },
  'layer.smartObjects.resetTransform': { run: (A) => { const c = A.c, b = D.caixa(c), { w, h } = c.so.doc, { wp, ...so } = c.so; void wp; desenharObj(c, { ...so, m: [1, 0, Math.round(b.x + b.w / 2 - w / 2) - c.x, 0, 1, Math.round(b.y + b.h / 2 - h / 2) - c.y, 0, 0, 1] }); A.mudou(); A.registrar('Redefinir transformação'); }, on: tem },
  'layer.smartObjects.relinkToFile': { run: async (A) => { const p = await pickFile(IMG); if (!p) return; A.c.so = { ...A.c.so, link: p }; await reler(A, [A.c]); }, on: lig }, 'layer.smartObjects.replaceContents': { run: async (A) => { const p = await pickFile(IMG), c = A.c; if (!p) return; try { trocarDoc(c, await docDeArquivo(p)); A.mudou(); A.registrar('Substituir conteúdo'); } catch (e) { A.erro(e); } }, on: tem },
  'layer.smartObjects.exportContents': { run: async (A) => { const c = A.c, p = await pickSave(c.nome + '.psd', [{ name: 'Documento em camadas', extensions: ['psd'] }]); if (p) try { await gravarBytes(p, gravarPsd(c.so.doc)); A.aviso('Conteúdo exportado.'); } catch (e) { A.erro(e); } }, on: tem },
  'layer.smartObjects.convertToEmbedded': { run: (A) => semLink(A, [A.c]), on: lig }, 'layer.smartObjects.embedAllLinked': { run: (A) => semLink(A, ligados(A)), on: (A) => ligados(A).length > 0 },
  'layer.smartObjects.convertToLinked': { run: async (A) => { const c = A.c, p = await pickSave(c.nome + '.psd', [{ name: 'Documento em camadas', extensions: ['psd'] }]); if (p) try { await gravarBytes(p, gravarPsd(c.so.doc)); c.so = { ...c.so, link: p }; A.registrar('Converter em vinculado'); } catch (e) { A.erro(e); } }, on: (A) => tem(A) && !lig(A) },
  'layer.smartObjects.convertToLayers': { run: (A) => { const c = A.c, g = D.camada({ tipo: 'grupo', nome: c.nome, modo: c.modo === 'normal' ? 'passar' : c.modo, op: c.op, mask: c.mask, mx: c.mx, my: c.my, filhos: c.so.doc.camadas.map((q) => D.duplicar(q, '')) }); const t = [1, 0, c.x, 0, 1, c.y, 0, 0, 1], m = mul3(t, c.so.m); for (const q of D.todas(g.filhos)) EDICAO.deformaCamada(q, m); const r = D.achar(A.d, c.id); r.lista.splice(r.i, 1, g); A.d.ativas = [g.id]; A.mudou(); A.registrar('Converter em camadas'); }, on: (A) => tem(A) && !A.c.so.wp && !fil(A) },
  'layer.smartFilter.disableSmartFilters': { run: (A) => { const v = !A.c.so.filtros.some((f) => f.on !== false); mudarFiltros(A, A.c, A.c.so.filtros.map((f) => ({ ...f, on: v })), v ? 'Ativar filtros inteligentes' : 'Desativar filtros inteligentes'); }, on: fil, rotulo: (A) => (A.c.so.filtros.some((f) => f.on !== false) ? null : 'Ativar filtros inteligentes') },
  'layer.smartFilter.deleteFilterMask': { run: (A) => { const { fm, ...so } = A.c.so; void fm; desenharObj(A.c, so); A.mudou(); A.registrar('Excluir máscara de filtro'); }, on: (A) => !!A.c?.so?.fm }, 'layer.smartFilter.disableFilterMask': { run: (A) => mudarFiltros(A, A.c, A.c.so.filtros, 'Máscara de filtro', { fmOn: A.c.so.fmOn === false }), on: (A) => !!A.c?.so?.fm, rotulo: (A) => (A.c.so.fmOn === false ? 'Ativar máscara de filtro' : null) },
  'layer.smartFilter.blendingOptions': { run: (A) => opcoesFiltro(A, A.c, A.c.so.filtros.length - 1), on: fil }, 'layer.smartFilter.clearSmartFilters': { run: (A) => mudarFiltros(A, A.c, [], 'Limpar filtros inteligentes'), on: fil },
  'layer.smartObjects.stackMode.none': { run: (A) => { const { pilha, ...so } = A.c.so; void pilha; desenharObj(A.c, so); A.mudou(); A.registrar('Modo de pilha'); }, on: (A) => !!A.c?.so?.pilha, ck: (A) => tem(A) && !A.c.so.pilha },
};
for (const k of PILHA) COMANDOS_SO['layer.smartObjects.stackMode.' + k] = { run: (A) => { desenharObj(A.c, { ...A.c.so, pilha: k }); A.mudou(); A.registrar('Modo de pilha'); }, on: (A) => tem(A) && A.c.so.doc.camadas.length > 1, ck: (A) => A.c?.so?.pilha === k };

// ---------- máscara vetorial: c.vm = { subs, on, lig, vazio, x, y, p } em coordenadas da camada
export function rasterVm(c) {
  const v = c.vm, l = v.subs.length ? limites(v.subs) : null; if (!l) { v.p = new Plano(1, v.subs.length ? 0 : v.vazio ?? 255); return c; } const X = Math.floor(l.x) - 1, Y = Math.floor(l.y) - 1, W = Math.ceil(l.w) + 3, H = Math.ceil(l.h) + 3; v.p = new Plano(1, 0); if (W * H > 1.5e8) return c;
  const cv = tela(W, H), g = cv.getContext('2d'); g.translate(-X, -Y); g.beginPath(); tracar(g, v.subs); g.fill('evenodd'); const d = deTela(cv), m = new Uint8ClampedArray(W * H); for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3]; v.p.gravar(X, Y, W, H, m); return c;
}
/** Depois de ler um .psd: remonta objetos inteligentes e máscaras vetoriais. */
export function restaurar(doc) {
  for (const c of D.todas(doc.camadas)) { if (c.so?.psd) try { const { psd, fmB, ...so } = c.so; c.so = { ...so, doc: restaurar(lerPsd(deB64(psd))) }; if (fmB) { const b = deB64(fmB.b); c.so.fm = new Plano(1, fmB.f); if (fmB.w) c.so.fm.gravar(fmB.x, fmB.y, fmB.w, fmB.h, b); } c.so.pend = false; c.tipo = 'obj'; } catch { c.so = null; c.tipo = 'px'; } if (c.vm) rasterVm(c); }
  return doc;
}
export { ap };
