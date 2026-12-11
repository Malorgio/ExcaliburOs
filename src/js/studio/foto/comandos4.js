// Comandos da Foto, quarta parte: modos Cores indexadas e Bitmap com a Tabela de cores, tabelas de pesquisa (.cube),
// demarcadores para o Vetor (.svg), escala de medida, registro de medidas e atalhos de Texto › Painéis.
import { pickSave, pickFile } from '../../api.js';
import { el, clear, confirmBox } from '../../util.js';
import { dialogo, janela, btnIcone } from '../ui.js';
import { I } from '../icones.js';
import * as D from './doc.js';
import * as S from './selecao.js';
import * as M from './modos.js';
import { dePixels } from './plano.js';
import { misturar } from './mistura.js';
import { AJUSTES } from './ajustes.js';
import { paraD } from '../caminho.js';
import { gravarBytes, lerBytes } from './foto.js';

const X = {}, doc = (A) => !!A.s, base = (p) => p.split('/').pop().replace(/\.\w+$/, ''), com = (p, e) => (new RegExp(`\\.${e}$`, 'i').test(p) ? p : `${p}.${e}`);
const txt = (s) => new TextEncoder().encode(s), esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// ---------- modos: a conversão achata a imagem (como no original) e guarda a paleta no documento
/** Imagem composta sobre branco, como “Achatar imagem”. */
function achatada(A) { const d = D.compor(A.d), b = new Uint8ClampedArray(d.length).fill(255); misturar(b, d); return b; }
async function trocarImagem(A, px, modo, pal, nome) {
  if ([...D.todas(A.d.camadas)].length > 1 && !(await confirmBox('Achatar as camadas para converter o modo?', { ok: 'Achatar' }))) return false;
  A.d.camadas = [D.camada({ nome: 'Plano de Fundo', fundo: true, px: dePixels(A.d.w, A.d.h, px) })]; A.d.ativas = [A.d.camadas[0].id]; A.alvo = 'px'; A.d.modo = modo; A.d.pal = pal;
  A.mudou(); A.registrar(nome); A.casca.atualizar(); return true;
}
const PALETAS = [['local', 'Local (adaptável)'], ['web', 'Web (216 cores)'], ['uniforme', 'Uniforme']];
const uniforme = (n) => { const k = Math.max(2, Math.floor(Math.cbrt(n))), s = 255 / (k - 1), o = []; for (let r = 0; r < k; r++) for (let g = 0; g < k; g++) for (let b = 0; b < k; b++) o.push([r, g, b].map((x) => Math.round(x * s))); return o; };
X['image.mode.indexedColor'] = { on: doc, ck: (A) => A.d?.modo === 'indexada', nota: 'A pintura depois da conversão não fica presa à paleta; o modo volta a RGB ao reabrir o .psd.', run: async (A) => {
  const v = await dialogo(A.host, { titulo: 'Cores indexadas', ok: 'Converter', campos: [{ k: 'pal', tipo: 'lista', rotulo: 'Paleta', opcoes: PALETAS }, { k: 'n', tipo: 'num', rotulo: 'Cores', padrao: 256, min: 2, max: 256, se: (x) => x.pal !== 'web' }, { k: 'pont', tipo: 'lista', rotulo: 'Pontilhado', opcoes: [['nenhum', 'Nenhum'], ['difusao', 'Difusão']] }] }); if (!v) return;
  const b = achatada(A), pal = v.pal === 'web' ? M.paletaWeb() : v.pal === 'uniforme' ? uniforme(Math.round(v.n)) : M.paleta(b, Math.round(v.n));
  await trocarImagem(A, M.indexar(b, A.d.w, A.d.h, pal, v.pont === 'difusao'), 'indexada', pal, 'Cores indexadas');
} };
X['image.mode.bitmap'] = { on: doc, ck: (A) => A.d?.modo === 'bitmap', nota: 'Fica em preto e branco; a pintura depois da conversão não fica presa às duas cores.', run: async (A) => {
  const v = await dialogo(A.host, { titulo: 'Bitmap', ok: 'Converter', campos: [{ k: 'm', tipo: 'lista', rotulo: 'Método', opcoes: [['difusao', 'Pontilhado de difusão'], ['limiar', 'Limiar de 50%']] }] }); if (!v) return;
  await trocarImagem(A, M.bitmap(achatada(A), A.d.w, A.d.h, v.m), 'bitmap', [[0, 0, 0], [255, 255, 255]], 'Bitmap');
} };
X['image.mode.rgb'] = { on: doc, ck: (A) => !A.d?.modo, run: (A) => { if (!A.d.modo) return; A.d.modo = null; A.d.pal = null; A.registrar('Cor RGB'); A.casca.atualizar(); } };
for (const k of ['image.mode.indexedColor', 'image.mode.bitmap', 'image.mode.rgb']) { const c = X[k]; X[k] = { ...c, ck: (A) => !!A.d && c.ck(A) }; }

/** Tabela de cores: clicar numa amostra troca a cor na imagem; salva e carrega .act. */
X['image.mode.colorTable'] = { on: (A) => doc(A) && A.d.modo === 'indexada' && !!A.d.pal, run: (A) => {
  const nova = A.d.pal.map((c) => [...c]), hex = (c) => '#' + c.map((x) => x.toString(16).padStart(2, '0')).join(''), grade = el('div', { class: 'es-tabela-cores', role: 'grid', 'aria-label': 'Cores da tabela' });
  const pintar = () => { clear(grade); nova.forEach((c, i) => { const inp = el('input', { type: 'color', value: hex(c), 'aria-label': `Cor ${i + 1}: ${hex(c)}`, title: hex(c), oninput: () => { nova[i] = [1, 3, 5].map((k) => parseInt(inp.value.slice(k, k + 2), 16)); inp.title = inp.value; } }); grade.append(inp); }); };
  const aplicar = (pal, nome) => { const c = A.d.camadas[0], b = c.px.ler(-c.x, -c.y, A.d.w, A.d.h); if (pal.length === A.d.pal.length) M.trocarCores(b, A.d.pal, pal); else b.set(M.indexar(b, A.d.w, A.d.h, pal)); c.px = dePixels(A.d.w, A.d.h, b); c.x = c.y = 0; A.d.pal = pal.map((x) => [...x]); A.mudou(); A.registrar(nome); };
  const j = janela(A.host, 'Tabela de cores', el('div', { class: 'col', style: 'gap:8px' }, el('p', { class: 'muted es-nota', text: `${nova.length} cores. Clique numa amostra para trocar a cor em toda a imagem.` }), grade), { larg: 360, botoes: [
    el('button', { class: 'btn', text: 'Carregar…', onclick: async () => { try { const p = await pickFile([{ name: 'Tabela de cores', extensions: ['act'] }]); if (!p) return; j.fechar(); aplicar(M.deAct(await lerBytes(p)), 'Carregar tabela de cores'); } catch (e) { A.erro(e); } } }),
    el('button', { class: 'btn', text: 'Salvar…', onclick: async () => { try { const p = await pickSave(base(A.d.nome) + '.act', [{ name: 'Tabela de cores', extensions: ['act'] }]); if (p) { await gravarBytes(com(p, 'act'), M.paraAct(nova)); A.aviso('Tabela de cores salva.'); } } catch (e) { A.erro(e); } } }),
    el('span', { class: 'grow' }), el('button', { class: 'btn', text: 'Cancelar', onclick: () => j.fechar() }), el('button', { class: 'btn primary', text: 'OK', onclick: () => { j.fechar(); aplicar(nova, 'Tabela de cores'); } })] });
  pintar();
} };

// ---------- exportar: tabela de pesquisa de cores e demarcadores
/** Camadas de ajuste visíveis, de baixo para cima (dentro de grupos visíveis). */
const ajustesVisiveis = (l, o = []) => { for (const c of l) { if (!c.vis) continue; if (c.tipo === 'ajuste') o.push(c); else if (c.filhos) ajustesVisiveis(c.filhos, o); } return o; };
/** Aplica as camadas de ajuste numa grade de cores (máscaras não entram: a tabela vale para a imagem toda). */
export function lutDe(d, n = 33) { const g = M.grade(n); for (const c of ajustesVisiveis(d.camadas)) { const t = g.slice(); AJUSTES[c.aj.id].fn(c.aj.v)(t); for (let i = 3; i < t.length; i += 4) t[i] = 255; misturar(g, t, c.modo === 'passar' ? 'normal' : c.modo, c.op * c.fill, null, true, n * n, 0, 0); } return g; }
X['file.export.colorLookupTables'] = { on: (A) => doc(A) && ajustesVisiveis(A.d.camadas).length > 0, nota: 'Formato .cube; as máscaras das camadas de ajuste não entram.', run: async (A, a = {}) => {
  const v = a.path ? { desc: base(A.d.nome), q: '33' } : await dialogo(A.host, { titulo: 'Exportar tabelas de pesquisa de cores', ok: 'Exportar', campos: [{ k: 'desc', tipo: 'texto', rotulo: 'Descrição', padrao: base(A.d.nome) }, { k: 'q', tipo: 'lista', rotulo: 'Qualidade (pontos da grade)', opcoes: [['17', 'Baixa (17)'], ['33', 'Média (33)'], ['65', 'Alta (65)']], padrao: '33' }, { tipo: 'nota', rotulo: 'Usa as camadas de ajuste visíveis. O arquivo .cube abre em editores de vídeo e de foto.' }] }); if (!v) return;
  const p = a.path || (await pickSave(base(A.d.nome) + '.cube', [{ name: 'Tabela de pesquisa (.cube)', extensions: ['cube'] }])); if (!p) return;
  const n = +v.q; try { await gravarBytes(com(p, 'cube'), txt(M.cube(lutDe(A.d, n), n, v.desc || base(A.d.nome)))); A.aviso('Tabela de pesquisa exportada.'); } catch (e) { A.erro(e); }
} };
/** SVG com os demarcadores, no tamanho do documento: abre no Vetor como caminhos de traço fino. */
export function svgDemarcadores(d, l = d.caminhos) {
  const ps = l.filter((k) => k.subs?.some((s) => s.p.length)).map((k) => `<path id="${esc(k.nome)}" d="${paraD(k.subs)}" fill="none" stroke="#000000" stroke-width="1"/>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${d.w}px" height="${d.h}px" viewBox="0 0 ${d.w} ${d.h}">\n${ps.join('\n')}\n</svg>\n`;
}
X['file.export.pathsToVector'] = { on: (A) => doc(A) && A.d.caminhos.some((k) => k.subs?.some((s) => s.p.length)), run: async (A, a = {}) => {
  const l = A.d.caminhos.filter((k) => k.subs?.some((s) => s.p.length)), v = a.path ? { k: 'todos' } : await dialogo(A.host, { titulo: 'Demarcadores em arquivo vetorial', ok: 'Exportar', campos: [{ k: 'k', tipo: 'lista', rotulo: 'Demarcadores', opcoes: [['todos', 'Todos os demarcadores'], ...l.map((k, i) => [String(i), k.nome])] }, { tipo: 'nota', rotulo: 'Grava um .svg no tamanho da imagem; abra no Vetor para continuar o desenho.' }] }); if (!v) return;
  const p = a.path || (await pickSave(base(A.d.nome) + '.svg', [{ name: 'SVG', extensions: ['svg'] }])); if (!p) return;
  try { await gravarBytes(com(p, 'svg'), txt(svgDemarcadores(A.d, v.k === 'todos' ? l : [l[+v.k]]))); A.aviso('Demarcadores exportados.'); } catch (e) { A.erro(e); }
} };

// ---------- análise: escala de medida e registro de medidas
export const escala = (d) => d?.escala || { px: 1, log: 1, unid: 'pixels' };
X['image.analysis.setMeasurementScale'] = { on: doc, run: async (A) => {
  const e = escala(A.d), v = await dialogo(A.host, { titulo: 'Escala de medida', campos: [{ k: 'px', tipo: 'num', rotulo: 'Comprimento em pixels', padrao: e.px, min: 0.001, max: 100000 }, { k: 'log', tipo: 'num', rotulo: 'Comprimento lógico', padrao: e.log, min: 0.001, max: 1e9 }, { k: 'unid', tipo: 'texto', rotulo: 'Unidades lógicas', padrao: e.unid }, { tipo: 'nota', rotulo: 'Ex.: uma régua de 1 cm que ocupa 118 pixels → 118 pixels = 1 cm.' }] }); if (!v) return;
  A.d.escala = v.px === 1 && v.log === 1 && /^pixels?$/i.test(v.unid.trim()) ? null : { px: v.px, log: v.log, unid: v.unid.trim() || 'pixels' }; A.registrar('Escala de medida'); A.casca.atualizar();
} };
X['image.analysis.recordMeasurements'] = { on: doc, run: (A) => {
  const e = escala(A.d), m = S.lerSel(A.d) || new Uint8ClampedArray(A.d.w * A.d.h).fill(255), r = M.medir(m, A.d.w, A.d.h, e.log / e.px); if (!r) return A.aviso('A seleção está vazia.');
  A.medidas = A.medidas || []; A.medidas.push({ rotulo: `Medida ${A.medidas.length + 1}`, doc: A.d.nome, unid: e.unid, ...r }); A.casca.mostrarPainel('measurementLog', false); A.casca.atualizar();
} };
X['window.panel.measurementLog'] = { run: (A) => A.casca.mostrarPainel('measurementLog'), ck: (A) => !!A.casca?.painelVisivel('measurementLog') };
/** Painel Registro de medidas: uma linha por medida, exportar .csv e limpar. */
export function painelMedidas(no, A) {
  const corpo = el('div', { class: 'es-medidas' }), n = (v) => String(+v.toFixed(2)).replace('.', ',');
  const exportar = async () => { try { const p = await pickSave('medidas.csv', [{ name: 'CSV', extensions: ['csv'] }]); if (p) { await gravarBytes(com(p, 'csv'), txt(M.csvMedidas(A.medidas))); A.aviso('Medidas exportadas.'); } } catch (e) { A.erro(e); } };
  no.append(corpo, el('div', { class: 'es-pe' }, btnIcone(I.regua, 'Registrar medidas', () => A.rodar('image.analysis.recordMeasurements')), el('span', { class: 'grow' }), btnIcone(I.setaB, 'Exportar medidas (.csv)', () => A.medidas?.length && exportar()), btnIcone(I.lixo, 'Limpar o registro', () => { A.medidas = []; A.casca.atualizar(); })));
  return { atualizar() {
    clear(corpo); const l = A.medidas || []; if (!l.length) { corpo.append(el('p', { class: 'muted es-nota', text: 'Sem medidas. Faça uma seleção e use Imagem › Análise › Registrar medidas.' })); return; }
    const cab = ['Rótulo', 'Área', 'Perímetro', 'Largura', 'Altura'], t = el('table', { class: 'es-tab-medidas' }, el('thead', {}, el('tr', {}, ...cab.map((c) => el('th', { scope: 'col', text: c })))), el('tbody', {}, ...l.map((r) => el('tr', { title: `${r.doc} · centro ${n(r.cx)}, ${n(r.cy)} ${r.unid}` }, el('th', { scope: 'row', text: r.rotulo }), ...['area', 'perimetro', 'largura', 'altura'].map((k) => el('td', { text: `${n(r[k])}` }))))));
    corpo.append(t, el('p', { class: 'muted es-nota', text: `Unidade: ${l[l.length - 1].unid} (área em ${l[l.length - 1].unid}²)` }));
  } };
}

// ---------- Texto › Painéis abre os painéis que já existem
for (const [k, p] of [['glyphs', 'glyphs'], ['characterStyles', 'characterStyles'], ['paragraphStyles', 'paragraphStyles']]) X['type.panels.' + k] = { run: (A) => A.casca.mostrarPainel(p), ck: (A) => !!A.casca?.painelVisivel(p) };

export const COMANDOS4 = X;
