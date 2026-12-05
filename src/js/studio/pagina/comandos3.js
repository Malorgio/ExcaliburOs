// Comandos da Página, terceira parte: estilos de sumário, guias de régua e objetos não imprimíveis. Instalados por comandos.js.
import { dialogo } from '../ui.js';
import * as C from '../caminho.js';
import * as V from '../vetor/doc.js';
import { contornosMasc, curva } from '../vetor/rastreio.js';
import { guardarPrefs } from '../comum.js';


const SEP = [['pontos', 'Tabulação com pontos'], ['tab', 'Tabulação'], ['espaco', 'Espaço']], NUM = [['depois', 'Depois da entrada'], ['antes', 'Antes da entrada'], ['nenhum', 'Sem número']];
/** Campos de um estilo de sumário (também usados pelo diálogo Sumário). */
export const camposToc = (A, o = {}, { TX, CX, LI }) => [TX('t', 'Título', o.t ?? 'Sumário'), ...A.d.ep.filter((e) => e.id !== 'basico').map((e) => CX('e_' + e.id, `Incluir: ${e.nome}`, o.es ? o.es.includes(e.id) : /título/i.test(e.nome))), LI('num', 'Número da página', NUM, o.num || 'depois'), LI('sep', 'Entre a entrada e o número', SEP, o.sep || 'pontos')];
export const deCampos = (A, v) => ({ t: v.t, es: A.d.ep.filter((e) => v['e_' + e.id]).map((e) => e.id), num: v.num, sep: v.sep });
/** Uma linha do sumário conforme o estilo. */
export const linhaToc = (o, t, n) => (o.num === 'nenhum' ? t : o.num === 'antes' ? `${n}${o.sep === 'espaco' ? ' ' : '\t'}${t}` : `${t}${o.sep === 'espaco' ? ' ' : '\t'}${n}`);

/** Traçado de recorte da imagem (em pixels da imagem): pelo canal alfa ou pelas bordas contra um fundo claro. */
export function tracadoRecorte(px, w, h, v, kx = 1, ky = kx) {
  const m = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) { const a = px[i * 4 + 3], l = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2], d = v.t === 'alfa' ? a > v.lim : a > 127 && l < 255 - v.lim; m[i] = d !== !!v.inv ? 1 : 0; }
  return contornosMasc(m, w, h).filter((c) => Math.abs(C.area(c)) >= 6).map((c) => curva(c, 1)).filter(Boolean).map((s) => ({ ...s, p: s.p.map((q) => C.pt(q.x * kx, q.y * ky, q.ix * kx, q.iy * ky, q.ox * kx, q.oy * ky)) }));
}
/** Preferências › Notas e › Controlar alterações: valem para o app inteiro, como no original. */
export const MARCAS0 = { notaCor: '#f2a900', altIns: true, altCor: '#28a05a', altBarra: true, altBarCor: '#1fa3c4', altBarLado: 'esq' };
export const marcasPref = (p) => Object.fromEntries(Object.keys(MARCAS0).map((k) => [k, p?.[k] ?? MARCAS0[k]]));
/** Linhas com alteração (inserida ou excluída) numa área composta: os índices das linhas que recebem barra. */
export const linhasAlteradas = (a) => a.l.flatMap((L, i) => (L.pc.some((z) => z.st?.alt) ? [i] : []));
export async function prefsMarcas(A, pg) {
  const p = marcasPref(A.pref), cor = (k, rotulo) => ({ k, tipo: 'cor', rotulo, padrao: p[k] }), cx = (k, rotulo) => ({ k, tipo: 'caixa', rotulo, padrao: p[k] });
  const campos = pg === 'notas' ? [cor('notaCor', 'Cor da nota'), { tipo: 'nota', rotulo: 'Marca a posição de cada nota no texto quando Exibir › Mostrar notas está ligado.' }]
    : [cx('altIns', 'Mostrar texto adicionado'), cor('altCor', 'Fundo do texto adicionado'), { tipo: 'sep' }, cx('altBarra', 'Barras de alteração'), cor('altBarCor', 'Cor da barra'), { k: 'altBarLado', tipo: 'lista', rotulo: 'Posição da barra', opcoes: [['esq', 'Margem esquerda'], ['dir', 'Margem direita']], padrao: p.altBarLado }, { tipo: 'nota', rotulo: 'Texto excluído não aparece no layout; a barra marca a linha onde ele estava.' }];
  const v = await dialogo(A.host, { titulo: pg === 'notas' ? 'Preferências: notas' : 'Preferências: controlar alterações', campos }); if (!v) return;
  A.pref = { ...A.pref, ...v }; guardarPrefs('pagina', A.pref); A.palco.sobrepor();
}
/** Preferências › Texto avançado: tamanho e posição de sobrescrito e subscrito e o tamanho do versalete, valem para o documento. */
export async function textoAvancado(A) {
  if (!A.s) return A.aviso('Abra um documento: estas opções são do documento.'); const t = { supT: 58.3, supP: 33.3, subT: 58.3, subP: 33.3, vers: 70, ...A.d.tav }, P = (k, r, min, max) => ({ k, tipo: 'num', rotulo: r, padrao: t[k], min, max, passo: 0.1, sufixo: '%' });
  const v = await dialogo(A.host, { titulo: 'Preferências: texto avançado', campos: [{ tipo: 'nota', rotulo: 'Sobrescrito' }, P('supT', 'Tamanho', 1, 200), P('supP', 'Posição', -500, 500), { tipo: 'nota', rotulo: 'Subscrito' }, P('subT', 'Tamanho', 1, 200), P('subP', 'Posição', -500, 500), { tipo: 'nota', rotulo: 'Versalete' }, P('vers', 'Tamanho', 1, 200)] }); if (!v) return;
  A.d.tav = v; A.mudou(); A.registrar('Texto avançado');
}
export function instalar3(X, { reg, doc, fim, TX, CX, LI, N }) {
  const img = (A) => (A.s ? V.selecionados(A.d) : []).filter((o) => o.im);
  const H = { TX, CX, LI };
  reg({
    'layout.tocStyles': async (A) => {
      const l = A.d.tocEst || [], v0 = await dialogo(A.host, { titulo: 'Estilos de sumário', ok: 'Continuar', campos: [LI('i', 'Estilo', [['novo', 'Novo estilo…'], ...l.map((e, i) => [String(i), e.nome])], 'novo'), LI('a', 'Ação', [['editar', 'Criar ou editar'], ['excluir', 'Excluir']], 'editar', { se: (x) => x.i !== 'novo' })] }); if (!v0) return;
      const i = v0.i === 'novo' ? -1 : +v0.i; if (i >= 0 && v0.a === 'excluir') { A.d.tocEst = l.filter((_, j) => j !== i); return fim(A, 'Excluir estilo de sumário'); }
      const e = l[i] || {}, v = await dialogo(A.host, { titulo: i < 0 ? 'Novo estilo de sumário' : 'Editar estilo de sumário', campos: [TX('nome', 'Nome', e.nome || `Estilo de sumário ${l.length + 1}`), ...camposToc(A, e, H)] }); if (!v) return;
      const n = { nome: v.nome || 'Sem nome', ...deCampos(A, v) }; if (!n.es.length) return A.aviso('Escolha pelo menos um estilo de parágrafo.'); A.d.tocEst = i < 0 ? [...l, n] : l.map((x, j) => (j === i ? n : x)); fim(A, 'Estilo de sumário');
    },
    'object.clipping.options': { on: (A) => img(A).length === 1, run: async (A) => {
      const o = img(A)[0], r = o.im.recO || {}, v = await dialogo(A.host, { titulo: 'Traçado de recorte', campos: [LI('t', 'Tipo', [['nenhum', 'Nenhum'], ['arestas', 'Detectar arestas'], ['alfa', 'Canal alfa']], o.im.rec ? r.t || 'arestas' : 'nenhum'), N('lim', 'Limite', r.lim ?? 25, { min: 0, max: 254, se: (x) => x.t !== 'nenhum' }), CX('inv', 'Inverter', !!r.inv, { se: (x) => x.t !== 'nenhum' }), { tipo: 'nota', rotulo: 'Detectar arestas tira o fundo claro (quanto maior o limite, mais tons claros saem). Canal alfa usa a transparência da imagem.' }] }); if (!v) return;
      if (v.t === 'nenhum') { const { rec, recO, ...im } = o.im; void rec; void recO; o.im = im; return fim(A, 'Traçado de recorte'); }
      try { const i = await A.imagemDe(o.im.src), k = Math.min(1, 600 / Math.max(i.naturalWidth, i.naturalHeight)), w = Math.max(1, Math.round(i.naturalWidth * k)), h = Math.max(1, Math.round(i.naturalHeight * k)), c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.drawImage(i, 0, 0, w, h); const s = tracadoRecorte(g.getImageData(0, 0, w, h).data, w, h, v, o.im.w / w, o.im.h / h); if (!s.length) return A.aviso('Nada sobrou com esse limite.'); o.im = { ...o.im, rec: s, recO: { t: v.t, lim: v.lim, inv: !!v.inv } }; fim(A, 'Traçado de recorte'); } catch (e) { A.erro(e); }
    } },
    'object.clipping.toFrame': { on: (A) => img(A).some((o) => o.im.rec?.length), run: (A) => { for (const o of img(A).filter((x) => x.im.rec?.length)) { o.subs = C.transformar(o.im.rec, o.im.m); o.regra = 'evenodd'; const { rec, recO, ...im } = o.im; void rec; void recO; o.im = im; } fim(A, 'Converter traçado de recorte em quadro'); } },
    'layout.rulerGuides': async (A) => { const v = await dialogo(A.host, { titulo: 'Guias de régua', campos: [N('lim', 'Limite de exibição', A.d.guiaLim || 5, { min: 5, max: 4000, sufixo: '%' }), { k: 'cor', tipo: 'cor', rotulo: 'Cor', padrao: A.d.guiaCor || '#15c7ff' }, { tipo: 'nota', rotulo: 'Abaixo do limite de zoom as guias de régua somem da tela.' }] }); if (!v) return; A.d.guiaLim = v.lim; A.d.guiaCor = v.cor; fim(A, 'Guias de régua'); },
  }, doc);
}
