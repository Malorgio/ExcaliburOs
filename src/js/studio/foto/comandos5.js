// Comandos da Foto, quinta parte: variáveis e conjuntos de dados, alinhar e mesclar camadas, panorama e HDR
// (por translação), Árvore, Teclas modificadoras, Recursos de imagem, registro do histórico e mostrar malha/alfinetes.
import { pickFile, pickFiles, pickFolder, pickSave, invoke } from '../../api.js';
import { el } from '../../util.js';
import { dialogo, janela } from '../ui.js';
import * as D from './doc.js';
import * as M from './modos.js';
import { Plano, dePixels } from './plano.js';
import { gravarBytes, lerBytes, tela, bytesDe, imagemDe, ext } from './foto.js';
import { redesenhar } from './texto.js';
import { docDeArquivo } from './inteligente.js';

const X = {}, doc = (A) => !!A.s, base = (p) => p.split('/').pop().replace(/\.\w+$/, ''), dir = (p) => p.replace(/\/[^/]*$/, '');
const IMGS = [{ name: 'Imagens', extensions: ['psd', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }];

// ---------- Imagem › Variáveis: cada camada guarda as suas em c.vars = { vis, txt, px: { nome, met, r } }
const comVars = (d) => [...D.todas(d.camadas)].filter((c) => c.vars && (c.vars.vis || c.vars.txt || c.vars.px));
export function nomesVars(d) { const s = []; for (const c of comVars(d)) for (const k of ['vis', 'txt', 'px']) { const n = k === 'px' ? c.vars.px?.nome : c.vars[k]; if (n && !s.includes(n)) s.push(n); } return s; }
const valido = (n) => /^[\p{L}_][\p{L}\p{N}_.-]*$/u.test(n);

X['image.variables.define'] = { on: (A) => doc(A) && !!A.c && !A.c.fundo, run: async (A) => {
  const c = A.c, vv = c.vars || {}, px = c.tipo === 'px' && !!c.px, tx = !!c.txt, outras = new Set(nomesVars({ camadas: [...D.todas(A.d.camadas)].filter((x) => x !== c) }));
  const v = await dialogo(A.host, { titulo: `Variáveis — ${c.nome}`, campos: [
    { k: 'vis', tipo: 'caixa', rotulo: 'Visibilidade', padrao: !!vv.vis }, { k: 'nVis', tipo: 'texto', rotulo: 'Nome', padrao: vv.vis || `visivel_${c.nome}`.replace(/\s+/g, '_'), se: (x) => x.vis },
    ...(tx ? [{ k: 'txt', tipo: 'caixa', rotulo: 'Substituição de texto', padrao: !!vv.txt }, { k: 'nTxt', tipo: 'texto', rotulo: 'Nome', padrao: vv.txt || c.nome.replace(/\s+/g, '_').slice(0, 40), se: (x) => x.txt }] : []),
    ...(px ? [{ k: 'px', tipo: 'caixa', rotulo: 'Substituição de pixels', padrao: !!vv.px }, { k: 'nPx', tipo: 'texto', rotulo: 'Nome', padrao: vv.px?.nome || `imagem_${c.nome}`.replace(/\s+/g, '_'), se: (x) => x.px }, { k: 'met', tipo: 'lista', rotulo: 'Método', opcoes: [['ajustar', 'Ajustar'], ['preencher', 'Preencher'], ['conforme', 'Como está'], ['proporcao', 'Conforme']], padrao: vv.px?.met || 'ajustar', se: (x) => x.px }] : []),
    { tipo: 'nota', rotulo: 'Os valores vêm dos conjuntos de dados (Imagem › Variáveis › Conjuntos de dados) ou de um .csv importado.' }] });
  if (!v) return; const nomes = [v.vis && v.nVis, v.txt && v.nTxt, v.px && v.nPx].filter(Boolean);
  const ruim = nomes.find((n) => !valido(n) || outras.has(n)) || (new Set(nomes).size < nomes.length ? nomes[0] : null); if (ruim) return A.aviso(`O nome “${ruim}” não serve: use letras, números e _, sem repetir.`);
  c.vars = { ...(v.vis ? { vis: v.nVis } : {}), ...(v.txt ? { txt: v.nTxt } : {}), ...(v.px ? { px: { nome: v.nPx, met: v.met, r: vv.px?.r || D.caixa(c) || { x: 0, y: 0, w: A.d.w, h: A.d.h } } } : {}) }; if (!Object.keys(c.vars).length) delete c.vars;
  A.mudou(); A.registrar('Definir variáveis');
} };

/** Estado atual das variáveis, como um conjunto. */
function atual(d) { const v = {}; for (const c of comVars(d)) { if (c.vars.vis) v[c.vars.vis] = c.vis ? 'true' : 'false'; if (c.vars.txt) v[c.vars.txt] = c.txt?.t ?? ''; if (c.vars.px) v[c.vars.px.nome] = c.vars.px.arq || ''; } return v; }

async function pixels(c, p) {
  const r = c.vars.px.r, i = await imagemDe(await lerBytes(p), 'image/' + ext(p).replace('jpg', 'jpeg')), q = tela(r.w, r.h), g = q.getContext('2d'), met = c.vars.px.met; g.imageSmoothingQuality = 'high';
  if (met === 'conforme') g.drawImage(i, 0, 0); else if (met === 'proporcao') g.drawImage(i, 0, 0, r.w, r.h); else { const k = (met === 'preencher' ? Math.max : Math.min)(r.w / i.width, r.h / i.height), w = i.width * k, h = i.height * k; g.drawImage(i, (r.w - w) / 2, (r.h - h) / 2, w, h); }
  const px = new Plano(4); px.gravar(r.x - c.x, r.y - c.y, r.w, r.h, g.getImageData(0, 0, r.w, r.h).data); return px;
}
/** Aplica um conjunto às camadas; devolve o que é preciso para voltar atrás. */
export async function aplicar(A, v) {
  const volta = [], ruins = [];
  for (const c of comVars(A.d)) {
    volta.push({ c, vis: c.vis, t: c.txt?.t, px: c.px, arq: c.vars.px?.arq });
    if (c.vars.vis && v[c.vars.vis] != null) c.vis = M.visivelDe(v[c.vars.vis]);
    if (c.vars.txt && v[c.vars.txt] != null && c.txt) { c.txt.t = String(v[c.vars.txt]); redesenhar(c); }
    const p = c.vars.px && v[c.vars.px.nome]; if (p && p !== c.vars.px.arq) try { c.px = await pixels(c, p); c.vars.px.arq = p; } catch { ruins.push(p.split('/').pop()); }
  }
  if (ruins.length) A.aviso(`Não deu para abrir: ${ruins.join(', ')}.`); return () => { for (const x of volta) { x.c.vis = x.vis; if (x.c.txt && x.t != null) { x.c.txt.t = x.t; redesenhar(x.c); } x.c.px = x.px; if (x.c.vars.px) x.c.vars.px.arq = x.arq; } };
}
const semVars = (A) => (nomesVars(A.d).length ? false : (A.aviso('Defina variáveis primeiro (Imagem › Variáveis › Definir).'), true));

X['image.variables.dataSets'] = { on: doc, run: (A) => {
  if (semVars(A)) return; const d = A.d; d.conjuntos ||= []; const nomes = nomesVars(d); let i = d.conjuntos.length ? 0 : -1;
  const sel = el('select', { 'aria-label': 'Conjunto de dados' }), campos = el('div', { class: 'es-form' }), lin = {};
  const pinta = () => { sel.replaceChildren(...d.conjuntos.map((c, k) => el('option', { value: String(k), text: c.nome, selected: k === i }))); sel.disabled = !d.conjuntos.length; const v = i >= 0 ? d.conjuntos[i].v : atual(d); for (const n of nomes) lin[n].value = v[n] ?? ''; nome.value = i >= 0 ? d.conjuntos[i].nome : ''; nome.disabled = i < 0; };
  const nome = el('input', { type: 'text', 'aria-label': 'Nome do conjunto', oninput: () => { if (i >= 0) { d.conjuntos[i].nome = nome.value.slice(0, 80) || d.conjuntos[i].nome; sel.options[i].text = d.conjuntos[i].nome; A.mudou(); } } });
  for (const n of nomes) { lin[n] = el('input', { type: 'text', 'aria-label': n, oninput: () => { if (i >= 0) { d.conjuntos[i].v[n] = lin[n].value; A.mudou(); } } }); campos.append(el('label', { class: 'es-campo' }, el('span', { class: 'es-lb', text: n }), lin[n])); }
  sel.addEventListener('change', () => { i = +sel.value; pinta(); });
  const b = (t, f) => el('button', { class: 'btn', text: t, onclick: f });
  const j = janela(A.host, 'Conjuntos de dados', el('div', { class: 'es-conjuntos' }, el('div', { class: 'row', style: 'gap:6px' }, sel, b('Anterior', () => { if (i > 0) { i--; pinta(); } }), b('Próximo', () => { if (i < d.conjuntos.length - 1) { i++; pinta(); } })), el('div', { class: 'es-form' }, el('label', { class: 'es-campo' }, el('span', { class: 'es-lb', text: 'Nome' }), nome)), el('p', { class: 'muted es-nota', text: 'Visibilidade: verdadeiro ou falso. Pixels: caminho do arquivo de imagem.' }), campos), { larg: 420, botoes: [
    b('Novo', () => { d.conjuntos.push({ nome: `Conjunto de dados ${d.conjuntos.length + 1}`, v: atual(d) }); i = d.conjuntos.length - 1; pinta(); A.mudou(); }),
    b('Excluir', () => { if (i < 0) return; d.conjuntos.splice(i, 1); i = Math.min(i, d.conjuntos.length - 1); pinta(); A.mudou(); }),
    b('Importar…', async () => { await X['file.import.variableDataSets'].run(A); i = d.conjuntos.length ? 0 : -1; pinta(); }),
    el('span', { class: 'grow' }), b('Aplicar', async () => { if (i < 0) return; await aplicar(A, d.conjuntos[i].v); A.mudou(); A.registrar('Aplicar conjunto de dados'); }), el('button', { class: 'btn primary', text: 'OK', onclick: () => j.fechar() })] });
  pinta();
} };

X['image.applyDataSet'] = { on: (A) => doc(A) && !!A.d.conjuntos?.length, run: async (A) => {
  const v = await dialogo(A.host, { titulo: 'Aplicar conjunto de dados', ok: 'Aplicar', campos: [{ k: 'i', tipo: 'lista', rotulo: 'Conjunto', opcoes: A.d.conjuntos.map((c, k) => [String(k), c.nome]) }] }); if (!v) return;
  await aplicar(A, A.d.conjuntos[+v.i].v); A.mudou(); A.registrar('Aplicar conjunto de dados');
} };

X['file.import.variableDataSets'] = { on: doc, run: async (A, a = {}) => {
  if (semVars(A)) return; const p = a.path || (await pickFile([{ name: 'Texto delimitado (.csv, .txt)', extensions: ['csv', 'txt', 'tsv'] }])); if (!p) return;
  let l; try { l = M.lerCsv(new TextDecoder().decode(await lerBytes(p))); } catch (e) { return A.erro(e); } if (l.length < 2) return A.aviso('O arquivo precisa de uma linha com os nomes das variáveis e uma ou mais linhas de valores.');
  const v = a.path ? { col1: false, subst: true } : await dialogo(A.host, { titulo: 'Importar conjuntos de dados', campos: [{ k: 'col1', tipo: 'caixa', rotulo: 'Usar a primeira coluna para os nomes dos conjuntos', padrao: false }, { k: 'subst', tipo: 'caixa', rotulo: 'Substituir os conjuntos existentes', padrao: true }, { tipo: 'nota', rotulo: `${l.length - 1} linhas; colunas: ${l[0].join(', ').slice(0, 160)}.` }] }); if (!v) return;
  const nomes = nomesVars(A.d), cs = M.conjuntosDe(l, nomes), pasta = dir(p); if (!cs.some((c) => Object.keys(c.v).length)) return A.aviso('Nenhuma coluna tem o nome de uma variável definida.');
  cs.forEach((c, k) => { if (v.col1 && l[k + 1][0]) c.nome = l[k + 1][0].slice(0, 80); for (const c2 of comVars(A.d)) { const n = c2.vars.px?.nome; if (n && c.v[n] && !c.v[n].startsWith('/')) c.v[n] = `${pasta}/${c.v[n]}`; } });
  A.d.conjuntos = v.subst ? cs : [...(A.d.conjuntos || []), ...cs]; A.mudou(); A.aviso(`${cs.length} ${cs.length === 1 ? 'conjunto importado' : 'conjuntos importados'}.`);
} };

X['file.export.dataSetsAsFiles'] = { on: (A) => doc(A) && !!A.d.conjuntos?.length, run: async (A, a = {}) => {
  const v = a.pasta ? { f: a.f || 'png', b: base(A.d.nome) } : await dialogo(A.host, { titulo: 'Exportar conjuntos de dados como arquivos', ok: 'Escolher pasta…', campos: [{ k: 'b', tipo: 'texto', rotulo: 'Nome do arquivo', padrao: base(A.d.nome) }, { k: 'f', tipo: 'lista', rotulo: 'Formato', opcoes: [['psd', 'Documento em camadas (.psd)'], ['png', 'PNG'], ['jpg', 'JPEG'], ['webp', 'WebP']], padrao: 'psd' }, { tipo: 'nota', rotulo: `Um arquivo por conjunto (${A.d.conjuntos.length}), com o nome do conjunto depois do nome do arquivo.` }] }); if (!v) return;
  const pasta = a.pasta || (await pickFolder()); if (!pasta) return; let n = 0;
  for (const c of A.d.conjuntos) { const volta = await aplicar(A, c.v); try { await A.gravarEm(`${pasta}/${(v.b || 'imagem').replace(/[/\\:]/g, '-')}_${c.nome.replace(/[/\\:]/g, '-')}.${v.f}`); n++; } catch (e) { A.erro(e); } finally { volta(); } }
  A.mudou(); A.aviso(`${n} ${n === 1 ? 'arquivo exportado' : 'arquivos exportados'}.`);
} };

// ---------- Editar › Alinhar / Mesclar camadas automaticamente, Panorama e HDR (só translação)
const px2 = (A) => D.selecionadas(A.d).filter((c) => c.tipo !== 'ajuste' && c.vis && !c.filhos);
const NOTA_T = 'Por translação: não corrige perspectiva, rotação nem distorção da lente.';
X['edit.autoAlignLayers'] = { on: (A) => doc(A) && px2(A).length > 1, nota: NOTA_T, run: async (A) => {
  const v = await dialogo(A.host, { titulo: 'Alinhar camadas automaticamente', campos: [{ k: 'p', tipo: 'lista', rotulo: 'Projeção', opcoes: [['repos', 'Somente reposicionar']] }, { tipo: 'nota', rotulo: 'A camada de baixo fica parada; as outras se movem para encaixar nela. ' + NOTA_T }] }); if (!v) return;
  const l = px2(A), [ref, ...resto] = l, R = M.cinza(D.comporCamada(A.d, ref), A.d.w, A.d.h); let fracos = 0;
  for (const c of resto) { const r = M.deslocamento(R, M.cinza(D.comporCamada(A.d, c), A.d.w, A.d.h), 0.5); if (r.ncc < 0.3) { fracos++; continue; } c.x += r.dx; c.y += r.dy; if (c.mask) { c.mx += r.dx; c.my += r.dy; } }
  A.mudou(); A.registrar('Alinhar camadas automaticamente'); if (fracos) A.aviso(`${fracos} ${fracos === 1 ? 'camada não tem' : 'camadas não têm'} sobreposição clara e ficaram onde estavam.`);
} };
function mascarar(c, m, W, H) { const k = new Plano(1, 0); k.gravar(0, 0, W, H, m); c.mask = k; c.mx = c.my = 0; c.maskOn = true; if (c.fundo) { c.fundo = false; c.nome = c.nome === 'Plano de Fundo' ? 'Camada 0' : c.nome; } }
export function costurar(d, l, suave) {
  const W = d.w, H = d.h, cx = l.map((c) => D.caixa(c) || { x: 0, y: 0, w: 1, h: 1 }), al = l.map((c, k) => { const b = D.comporCamada(d, c), r = cx[k], a = new Uint8Array(r.w * r.h); for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) { const X0 = x + r.x, Y0 = y + r.y; a[y * r.w + x] = X0 >= 0 && Y0 >= 0 && X0 < W && Y0 < H && b[(Y0 * W + X0) * 4 + 3] > 127 ? 1 : 0; } return a; });
  M.mascarasCostura(cx, W, H, al, suave).forEach((m, k) => mascarar(l[k], m, W, H));
}
X['edit.autoBlendLayers'] = { on: (A) => doc(A) && px2(A).length > 1, run: async (A) => {
  const v = await dialogo(A.host, { titulo: 'Mesclar camadas automaticamente', campos: [{ k: 'm', tipo: 'lista', rotulo: 'Método de mesclagem', opcoes: [['pano', 'Panorama'], ['pilha', 'Empilhar imagens']] }, { k: 's', tipo: 'num', rotulo: 'Transição', padrao: 24, min: 1, max: 400, sufixo: 'px', se: (x) => x.m === 'pano' }, { tipo: 'nota', rotulo: 'Panorama: costura no meio das sobreposições. Empilhar: cada parte vem da camada mais nítida (foco). O resultado vai para as máscaras de camada.' }] }); if (!v) return;
  const l = px2(A); if (v.m === 'pano') costurar(A.d, l, v.s); else M.mascarasFoco(l.map((c) => D.comporCamada(A.d, c)), A.d.w, A.d.h, Math.max(2, Math.round(Math.min(A.d.w, A.d.h) / 200))).forEach((m, k) => mascarar(l[k], m, A.d.w, A.d.h));
  A.mudou(); A.registrar('Mesclar camadas automaticamente');
} };

const lerVarios = async (A, ps) => { const o = []; for (const p of ps) try { const d = await docDeArquivo(p); o.push({ p, d, rgba: D.compor(d) }); } catch (e) { A.erro(e); } return o; };
X['file.automate.photomerge'] = { on: () => true, nota: NOTA_T, run: async (A, a = {}) => {
  const v = a.paths ? { b: true } : await dialogo(A.host, { titulo: 'Panorama', ok: 'Escolher arquivos…', campos: [{ k: 'l', tipo: 'lista', rotulo: 'Layout', opcoes: [['repos', 'Reposicionar']] }, { k: 'b', tipo: 'caixa', rotulo: 'Mesclar imagens', padrao: true }, { tipo: 'nota', rotulo: 'Escolha as fotos em ordem, com uns 30% de sobreposição entre vizinhas. ' + NOTA_T }] }); if (!v) return;
  const ps = a.paths || (await pickFiles(IMGS)); if (!ps || ps.length < 2) return ps && A.aviso('Escolha duas ou mais imagens.'); const l = await lerVarios(A, [...ps].sort((x, y) => x.localeCompare(y, 'pt-BR', { numeric: true }))); if (l.length < 2) return;
  const G = l.map((x) => M.cinza(x.rgba, x.d.w, x.d.h)), pos = [[0, 0]];
  for (let i = 1; i < l.length; i++) { const r = M.deslocamento(G[i - 1], G[i], 0.95, 0.08); if (r.ncc < 0.25) return A.aviso(`“${base(l[i].p)}” não sobrepõe “${base(l[i - 1].p)}” o bastante para encaixar.`); pos.push([pos[i - 1][0] + r.dx, pos[i - 1][1] + r.dy]); }
  const x0 = Math.min(...pos.map((p) => p[0])), y0 = Math.min(...pos.map((p) => p[1])), W = Math.max(...l.map((x, i) => pos[i][0] + x.d.w)) - x0, H = Math.max(...l.map((x, i) => pos[i][1] + x.d.h)) - y0;
  if (W * H > 20000 * 20000) return A.aviso('O panorama ficaria grande demais.');
  const n = D.novoDoc({ w: W, h: H, fundo: 'transparente', nome: 'Sem título — Panorama' }); n.camadas = l.map((x, i) => { const c = D.camada({ nome: base(x.p), px: new Plano(4) }); c.px.gravar(pos[i][0] - x0, pos[i][1] - y0, x.d.w, x.d.h, x.rgba); return c; }); n.ativas = n.camadas.map((c) => c.id);
  if (v.b) costurar(n, n.camadas, Math.max(8, Math.round(Math.min(...l.map((x) => x.d.w)) / 12))); A.abrirDoc(n);
} };

X['file.automate.mergeToHdrPro'] = { on: () => true, nota: 'Fusão de exposições em 8 bits por canal; não gera imagem de 32 bits.', run: async (A, a = {}) => {
  const v = a.paths ? { al: true } : await dialogo(A.host, { titulo: 'Mesclar para HDR', ok: 'Escolher arquivos…', campos: [{ k: 'al', tipo: 'caixa', rotulo: 'Tentar alinhar automaticamente as imagens de origem', padrao: true }, { tipo: 'nota', rotulo: 'Escolha 2 a 7 fotos da mesma cena com exposições diferentes. O resultado junta o detalhe das partes bem expostas de cada uma.' }] }); if (!v) return;
  const ps = a.paths || (await pickFiles(IMGS)); if (!ps || ps.length < 2) return ps && A.aviso('Escolha duas ou mais imagens.'); const l = await lerVarios(A, ps.slice(0, 7)); if (l.length < 2) return;
  const { w, h } = l[0].d; if (l.some((x) => x.d.w !== w || x.d.h !== h)) return A.aviso('As imagens precisam ter o mesmo tamanho.');
  if (v.al) { const meio = l[l.length >> 1], R = M.cinza(meio.rgba, w, h); for (const x of l) if (x !== meio) { const r = M.deslocamento(R, M.cinza(x.rgba, w, h), 0.08); if (!r.dx && !r.dy) continue; const o = meio.rgba.slice(); for (let y = 0; y < h; y++) for (let x0 = 0; x0 < w; x0++) { const sx = x0 - r.dx, sy = y - r.dy; if (sx >= 0 && sy >= 0 && sx < w && sy < h) o.set(x.rgba.subarray((sy * w + sx) * 4, (sy * w + sx) * 4 + 4), (y * w + x0) * 4); } x.rgba = o; } }
  const n = D.novoDoc({ w, h, nome: 'Sem título — HDR' }); n.camadas = [D.camada({ nome: 'Plano de Fundo', fundo: true, px: dePixels(w, h, M.fundirExposicoes(l.map((x) => x.rgba), w, h)) })]; n.ativas = [n.camadas[0].id]; A.abrirDoc(n);
} };

// ---------- Filtro › Renderizar › Árvore
export function arvore(g, W, H, o, rnd) {
  const alt = (H * o.alt) / 100, x0 = W * o.x / 100, y0 = H - 2, f = o.folhas / 100, cor = (h, dl) => { const [r, gg, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), k = 1 + dl; return `rgb(${[r, gg, b].map((v) => Math.max(0, Math.min(255, Math.round(v * k)))).join(',')})`; };
  g.lineCap = 'round'; g.lineJoin = 'round'; const folhas = [];
  if (o.tipo === 'conifera') {
    g.strokeStyle = o.tronco; g.lineWidth = alt * 0.035; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0, y0 - alt); g.stroke(); const n = 6 + o.ramos * 2;
    for (let i = 0; i < n; i++) { const t = 0.2 + (0.78 * i) / n, y = y0 - alt * t, larg = alt * 0.42 * (1 - t) + alt * 0.03; for (const s of [-1, 1]) { g.lineWidth = Math.max(1, alt * 0.012 * (1 - t)); g.beginPath(); g.moveTo(x0, y); const xe = x0 + s * larg * (0.85 + rnd() * 0.3), ye = y + larg * 0.25; g.quadraticCurveTo(x0 + s * larg * 0.5, y + larg * 0.05, xe, ye); g.stroke(); if (f) for (let k = 0; k < 14 * f * (1 - t * 0.5); k++) { const u = rnd(); folhas.push([x0 + s * larg * u, y + larg * 0.25 * u * u + (rnd() - 0.5) * alt * 0.04, alt * 0.03 * (0.6 + rnd() * 0.6), rnd() * Math.PI]); } } }
  } else {
    const ramo = (x, y, a, len, wd, k) => { const xe = x + Math.cos(a) * len, ye = y + Math.sin(a) * len, mx = (x + xe) / 2 + (rnd() - 0.5) * len * 0.15, my = (y + ye) / 2 + (rnd() - 0.5) * len * 0.15; g.strokeStyle = o.tronco; g.lineWidth = wd; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(mx, my, xe, ye); g.stroke();
      if (k <= 0) { if (f && o.tipo !== 'seca') for (let i = 0; i < 10 * f; i++) folhas.push([xe + (rnd() - 0.5) * len * 1.4, ye + (rnd() - 0.5) * len * 1.2, alt * 0.025 * (0.6 + rnd() * 0.8), rnd() * Math.PI]); return; }
      const n = 2 + (rnd() < 0.35 ? 1 : 0); for (let i = 0; i < n; i++) ramo(xe, ye, a + (i - (n - 1) / 2) * (0.5 + rnd() * 0.25) + (rnd() - 0.5) * 0.25, len * (0.68 + rnd() * 0.12), wd * 0.66, k - 1); };
    ramo(x0, y0, -Math.PI / 2 + (rnd() - 0.5) * 0.08, alt * 0.3, alt * 0.05, o.ramos);
  }
  for (const [x, y, r, a] of folhas) { g.fillStyle = cor(o.folha, (rnd() - 0.5) * 0.5); g.beginPath(); g.ellipse(x, y, r, r * 0.55, a, 0, Math.PI * 2); g.fill(); }
  return folhas.length;
}
X['filter.render.tree'] = { on: doc, run: async (A, a) => {
  const v = a?.v || await dialogo(A.host, { titulo: 'Árvore', campos: [{ k: 'tipo', tipo: 'lista', rotulo: 'Árvore de base', opcoes: [['folhosa', 'Folhosa'], ['conifera', 'Conífera'], ['seca', 'Sem folhas']] }, { k: 'alt', tipo: 'faixa', rotulo: 'Altura', padrao: 80, min: 10, max: 100, sufixo: '%' }, { k: 'x', tipo: 'faixa', rotulo: 'Posição', padrao: 50, min: 0, max: 100, sufixo: '%' }, { k: 'ramos', tipo: 'faixa', rotulo: 'Ramificação', padrao: 6, min: 2, max: 9 }, { k: 'folhas', tipo: 'faixa', rotulo: 'Quantidade de folhas', padrao: 70, min: 0, max: 100, sufixo: '%', se: (x) => x.tipo !== 'seca' }, { k: 'folha', tipo: 'cor', rotulo: 'Cor das folhas', padrao: '#3f7d2c' }, { k: 'tronco', tipo: 'cor', rotulo: 'Cor do tronco', padrao: '#5a3d26' }, { k: 'semente', tipo: 'num', rotulo: 'Variação aleatória', padrao: 1, min: 1, max: 9999 }] }); if (!v) return;
  const W = A.d.w, H = A.d.h, c = tela(W, H); let s = v.semente >>> 0 || 1; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); arvore(c.getContext('2d'), W, H, v, rnd);
  const n = D.camada({ nome: 'Árvore', px: dePixels(W, H, c.getContext('2d').getImageData(0, 0, W, H).data) }); D.inserir(A.d, n); A.d.ativas = [n.id]; A.alvo = 'px'; A.mudou(); A.registrar('Árvore');
} };

// ---------- Camada › Objetos inteligentes › Mostrar no Finder
X['layer.smartObjects.revealInFinder'] = { on: (A) => !!A.c?.so?.link, run: async (A) => { try { await invoke('studio_revelar', { path: A.c.so.link }); } catch (e) { A.erro(e); } } };

// ---------- Texto › Opções de idioma › Recursos padrão (o único compositor que há)
X['type.languageOptions.defaultFeatures'] = { run() {}, ck: () => true };

// ---------- Exibir › Mostrar › Malha e Editar alfinetes (marionete)
X['view.show.mesh'] = { on: doc, run: (A) => { A.ver.malha = A.ver.malha === false; A.palco.sobrepor?.(); A.palco.pedir(); }, ck: (A) => A.ver?.malha !== false };
X['view.show.editPins'] = { on: doc, run: (A) => { A.ver.alfinetes = A.ver.alfinetes === false; A.palco.sobrepor?.(); A.palco.pedir(); }, ck: (A) => A.ver?.alfinetes !== false };

// ---------- Arquivo › Gerar › Recursos de imagem: camadas chamadas “logo.png”, “50% icone.jpg8”…
export async function gerarRecursos(A) {
  const p = A.s?.path; if (!p) return 0; const pasta = `${dir(p)}/${base(p)}-recursos`, d = A.d; let n = 0, criada = false;
  for (const c of D.todas(d.camadas)) { const rs = M.recursosDe(c.nome); if (!rs.length) continue; const r = D.caixa(c), b = r && D.comporCamada(d, c, r.x, r.y, r.w, r.h); if (!r || !b) continue;
    if (!criada) { await invoke('fs_mkdir', { parent: dir(p), name: `${base(p)}-recursos` }).catch(() => {}); criada = true; }
    const t = tela(r.w, r.h); t.getContext('2d').putImageData(new ImageData(b, r.w, r.h), 0, 0);
    for (const q of rs) { let k = t; if (q.escala !== 1) { k = tela(Math.max(1, Math.round(r.w * q.escala)), Math.max(1, Math.round(r.h * q.escala))); const g = k.getContext('2d'); g.imageSmoothingQuality = 'high'; if (q.ext === 'jpg') { g.fillStyle = '#fff'; g.fillRect(0, 0, k.width, k.height); } g.drawImage(t, 0, 0, k.width, k.height); } else if (q.ext === 'jpg') { k = tela(r.w, r.h); const g = k.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, r.w, r.h); g.drawImage(t, 0, 0); }
      await gravarBytes(`${pasta}/${q.arq}`, await bytesDe(k, { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[q.ext], q.qual)); n++; } }
  return n;
}
X['file.generate.imageAssets'] = { on: doc, ck: (A) => !!A.d?.recursos, run: async (A) => {
  A.d.recursos = !A.d.recursos; A.mudou(); if (!A.d.recursos) return; if (!A.s.path) return A.aviso('Os recursos saem quando o documento for salvo, numa pasta ao lado dele.');
  try { const n = await gerarRecursos(A); A.aviso(n ? `${n} ${n === 1 ? 'recurso gerado' : 'recursos gerados'} em “${base(A.s.path)}-recursos”.` : 'Nenhuma camada tem nome de arquivo (ex.: “logo.png” ou “50% icone.jpg”).'); } catch (e) { A.erro(e); }
} };

// ---------- Editar › Preferências › Registro do histórico
const RK = 'studio-foto-registro', reg = () => { try { return { on: false, onde: 'meta', nivel: 'conciso', arq: '', ...JSON.parse(localStorage.getItem(RK) || '{}') }; } catch { return { on: false, onde: 'meta', nivel: 'conciso', arq: '' }; } };
X['edit.preferences.historyLog'] = { run: async (A) => {
  const r = reg(), v = await dialogo(A.host, { titulo: 'Registro do histórico', valores: r, campos: [{ k: 'on', tipo: 'caixa', rotulo: 'Salvar os itens do registro do histórico' }, { k: 'onde', tipo: 'lista', rotulo: 'Salvar em', opcoes: [['meta', 'Metadados (dentro do .psd)'], ['texto', 'Arquivo de texto'], ['ambos', 'Ambos']], se: (x) => x.on }, { k: 'nivel', tipo: 'lista', rotulo: 'Editar itens do registro', opcoes: [['sessoes', 'Somente sessões'], ['conciso', 'Conciso'], ['detalhado', 'Detalhado']], se: (x) => x.on }, { tipo: 'nota', rotulo: r.arq ? `Arquivo de texto: ${r.arq}` : 'O arquivo de texto é escolhido ao confirmar.' }] }); if (!v) return;
  if (v.on && v.onde !== 'meta' && !r.arq) { const p = await pickSave('Registro do histórico.txt', [{ name: 'Texto', extensions: ['txt'] }]); if (!p) return; v.arq = p; } else v.arq = r.arq;
  localStorage.setItem(RK, JSON.stringify({ on: !!v.on, onde: v.onde, nivel: v.nivel, arq: v.arq }));
} };
let fila = [], tempo = 0;
const despejar = async () => { const r = reg(), l = fila; fila = []; if (!l.length || !r.arq) return; let t = ''; try { t = new TextDecoder().decode(await lerBytes(r.arq)); } catch { /* arquivo novo */ } try { await gravarBytes(r.arq, new TextEncoder().encode(t + l.join('\n') + '\n')); } catch (e) { console.warn('registro do histórico:', e); } };
function anotar(A, msg, sessao) {
  const r = reg(); if (!r.on || (r.nivel === 'sessoes' && !sessao) || !A.d) return; const linha = `${new Date().toLocaleString('pt-BR')}\t${A.d.nome}\t${msg}${r.nivel === 'detalhado' && !sessao && A.c ? ` — camada “${A.c.nome}”` : ''}`;
  if (r.onde !== 'texto') { (A.d.registroHist ||= []).push(linha); if (A.d.registroHist.length > 5000) A.d.registroHist.splice(0, A.d.registroHist.length - 5000); }
  if (r.onde !== 'meta') { fila.push(linha); clearTimeout(tempo); tempo = setTimeout(despejar, 800); }
}

// ---------- Janela › Teclas modificadoras: Shift, Option e Command presos para quem usa caneta ou toque
export function painelTeclas(no, A) {
  A.modsFixos ||= {}; const T = [['shift', '⇧ Shift'], ['alt', '⌥ Option'], ['meta', '⌘ Command']];
  const bs = T.map(([k, r]) => el('button', { type: 'button', class: 'btn es-tecla-mod', text: r, 'aria-pressed': String(!!A.modsFixos[k]), onclick: (e) => { A.modsFixos[k] = !A.modsFixos[k]; e.currentTarget.setAttribute('aria-pressed', String(A.modsFixos[k])); } }));
  no.append(el('div', { class: 'es-teclas-mod' }, ...bs), el('p', { class: 'muted es-nota', text: 'Uma tecla ligada vale para cada clique e arrasto na tela, até ser desligada.' }));
  return { atualizar() { T.forEach(([k], i) => bs[i].setAttribute('aria-pressed', String(!!A.modsFixos[k]))); } };
}
X['window.panel.modifierKeys'] = { run: (A) => A.casca.mostrarPainel('modifierKeys', true), ck: (A) => !!A.casca?.painelVisivel('modifierKeys') };

/** Ganchos do editor: registro do histórico, recursos ao salvar e teclas modificadoras presas. */
export function instalar5(A) {
  const r0 = A.registrar, s0 = A.salvar, a0 = A.abrirDoc; let arrasta = false;
  A.registrar = (nome) => { r0(nome); anotar(A, nome); };
  A.salvar = async (como) => { const ok = await s0(como); if (ok) { anotar(A, 'Salvo', true); if (A.d?.recursos) gerarRecursos(A).catch((e) => A.erro(e)); } return ok; };
  A.abrirDoc = (...x) => { const r = a0(...x); anotar(A, 'Aberto', true); return r; };
  const mods = (e) => { const m = A.modsFixos; if (!m || !(m.shift || m.alt || m.meta)) return; if (e.type === 'pointerdown') arrasta = !!A.casca?.palco?.contains(e.target); if (!arrasta) return; if (e.type === 'pointerup') setTimeout(() => (arrasta = false)); for (const [k, p] of [['shift', 'shiftKey'], ['alt', 'altKey'], ['meta', 'metaKey']]) if (m[k]) Object.defineProperty(e, p, { value: true }); };
  const tipos = ['pointerdown', 'pointermove', 'pointerup', 'click', 'dblclick', 'wheel']; for (const t of tipos) window.addEventListener(t, mods, true);
  const d0 = A.casca.destruir; A.casca.destruir = (...x) => { for (const t of tipos) window.removeEventListener(t, mods, true); return d0.apply(A.casca, x); };
}

export const COMANDOS5 = X;
