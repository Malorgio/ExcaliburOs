// Comandos do Vetor, terceira parte: rastreamento ao vivo, varinha mágica, atributos, vínculos e recortar imagem. Instalados por comandos.js.
import { dialogo } from '../ui.js';
import * as C from '../caminho.js';
import * as D from './doc.js';
import { vetorizar } from './rastreio.js';
import { envelopar } from './envelope.js';
import { invoke, pickFile, pickFolder } from '../../api.js';
import { paraSvg } from './io.js';
import { lerBytes, ext } from '../foto/foto.js';

export const RAS0 = { m: 'c', n: 6, t: 1, r: 8, b: false };
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' };
export const camposRas = (N) => [{ k: 'm', tipo: 'lista', rotulo: 'Modo', opcoes: [['c', 'Cor'], ['g', 'Tons de cinza'], ['p', 'Preto e branco']] }, N('n', 'Cores', 6, { min: 2, max: 32, se: (x) => x.m !== 'p' }), N('t', 'Suavidade', 1, { min: 0.2, max: 10, passo: 0.2 }), N('r', 'Ignorar manchas menores que', 8, { min: 0, max: 1000, sufixo: 'px' }), { k: 'b', tipo: 'caixa', rotulo: 'Ignorar o branco' }];
/** Caminhos do rastreamento de uma imagem, já no lugar dela. */
export async function tracar(A, o, v) {
  const i = await A.imagemDe(o.src), k = Math.min(1, 900 / Math.max(i.width, i.height)), w = Math.max(1, Math.round(i.width * k)), h = Math.max(1, Math.round(i.height * k)), p = await A.pixels(o.src, w, h), m = C.mult(o.m, [o.w / w, 0, 0, o.h / h, 0, 0]);
  return vetorizar(p, w, h, v).map((x) => D.obj({ ...D.AP, tipo: 'cam', fill: x.cor, stroke: null, regra: 'evenodd', subs: C.transformar(x.subs, m) }));
}
const dataUrl = (b, type) => new Promise((ok, erro) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => erro(r.error); r.readAsDataURL(new Blob([b], { type })); });
/** Troca o arquivo de uma imagem mantendo lugar e tamanho. */
export async function substituirImagem(A, o) {
  const p = await pickFile([{ name: 'Imagens', extensions: Object.keys(MIME) }]); if (!p) return false; const u = await dataUrl(await lerBytes(p), MIME[ext(p)] || 'image/png'); await A.imagemDe(u);
  o.src = u; delete o.bmp; o.nome = p.split('/').pop().replace(/\.\w+$/, ''); return true;
}

/** Exporta os ativos coletados para uma pasta, nos formatos e escalas pedidos. */
export async function exportarAtivos(A, v) {
  const dir = await pickFolder(); if (!dir) return; const por = new Map([...D.todos(A.d.camadas)].map((o) => [o.id, o])); let n = 0;
  try { for (const a of A.d.ativos || []) { const l = a.ids.map((i) => por.get(i)).filter(Boolean), b = D.caixas(l, true); if (!b) continue; const nome = a.nome.replace(/[/\\:]/g, '-'); for (const e of v.f === 'svg' ? [1] : [1, 2, 3].filter((x) => v['e' + x])) { await A.gravar(`${dir}/${nome}${e > 1 ? `@${e}x` : ''}.${v.f}`, v.f === 'svg' ? paraSvg(A.d, { area: b, itens: l, nativo: false }) : await A.raster(b, e, v.f, v.f === 'jpg' ? '#ffffff' : null, l)); n++; } } A.aviso(`${n} ${n === 1 ? 'arquivo exportado' : 'arquivos exportados'}.`); } catch (e) { A.erro(e); }
}
export function instalar3(X, { reg, doc, ed, folhas, fim, trocar, marcar }) {
  const N = (k, rotulo, padrao, x = {}) => ({ k, tipo: 'num', rotulo, padrao, min: -16000, max: 16000, ...x }), img = (A) => folhas(A).filter((o) => o.tipo === 'img'), rast = (A) => ed(A).filter((g) => g.rast);
  const criar = (exp) => ({ on: (A) => img(A).length > 0, run: async (A) => { const o = img(A)[0], v = exp ? { ...RAS0 } : await dialogo(A.host, { titulo: 'Rastreamento de imagem', ok: 'Rastrear', campos: camposRas(N), valores: A.rasV }); if (!v) return; try { A.rasV = v; const f = await tracar(A, o, v); if (!f.length) return A.aviso('Nada para rastrear.'); trocar(A, [o], [D.obj({ tipo: 'grupo', nome: 'Rastreamento de imagem', ...(exp ? {} : { rast: { img: JSON.parse(JSON.stringify(o)), v } }), filhos: f })]); fim(A, 'Rastreamento de imagem'); } catch (e) { A.erro(e); } } });
  const tc = (A) => folhas(A).filter((o) => o.tipo === 'texto' && o.cam), vp = X['type.pathOptions'], EC = [['rainbow', 'Arco-íris'], ['skew', 'Inclinar'], ['3dRibbon', 'Fita 3D'], ['stairStep', 'Degrau'], ['gravity', 'Gravidade']];
  X['type.pathOptions'] = { ...vp, aceita: (a) => !a || vp.aceita(a), ck: (A, a) => !!a && vp.ck(A, a), run: async (A, a) => {
    if (a) return vp.run(A, a); const o = tc(A)[0], v = await dialogo(A.host, { titulo: 'Opções de texto em um caminho', campos: [{ k: 'ec', tipo: 'lista', rotulo: 'Efeito', opcoes: EC, padrao: o.ec || 'rainbow' }, { k: 'al', tipo: 'lista', rotulo: 'Alinhar ao caminho', opcoes: [['base', 'Linha de base'], ['asc', 'Ascendente'], ['desc', 'Descendente'], ['centro', 'Centro']], padrao: o.alC || 'base' }, N('trk', 'Espaçamento', o.trk || 0, { min: -1000, max: 10000 }), { k: 'inv', tipo: 'caixa', rotulo: 'Inverter', padrao: false }] }); if (!v) return;
    for (const t of tc(A)) { t.ec = v.ec; t.alC = v.al; t.trk = v.trk; t.base = { base: 0, asc: -t.tam * 0.75, desc: t.tam * 0.22, centro: -t.tam * 0.27 }[v.al]; if (v.inv) t.cam = t.cam.map(C.inverterSub).reverse(); } fim(A, 'Opções de texto em um caminho');
  } };
  const envs = (A) => ed(A).filter((g) => g.envO), rel0 = X['object.envelope.release'], exp0 = X['object.envelope.expand'];
  X['object.envelope.release'] = { ...rel0, on: (A) => envs(A).length > 0 || rel0.on(A), run: (A) => { if (!envs(A).length) return rel0.run(A); const n = []; for (const g of envs(A)) { const l = [...g.envO.resto, g.envO.topo].map((o) => JSON.parse(JSON.stringify(o))); for (const o of l) for (const x of D.todos([o])) x.id = D.novoId(); trocar(A, [g], l); n.push(...l); } marcar(A, n); fim(A, 'Liberar envelope'); } };
  X['object.envelope.expand'] = { ...exp0, on: (A) => envs(A).length > 0 || exp0.on(A), run: (A) => { if (!envs(A).length) return exp0.run(A); for (const g of envs(A)) { delete g.envO; g.nome = 'Envelope expandido'; } fim(A, 'Expandir envelope'); } };
  X['imageTrace.make'] = criar(false); X['imageTrace.makeAndExpand'] = criar(true);
  reg({
    'imageTrace.release': { on: (A) => rast(A).length > 0, run: (A) => { const n = []; for (const g of rast(A)) { const o = { ...g.rast.img, id: D.novoId() }; trocar(A, [g], [o]); n.push(o); } marcar(A, n); fim(A, 'Liberar rastreamento'); } },
    'imageTrace.expand': { on: (A) => rast(A).length > 0, run: (A) => { for (const g of rast(A)) { delete g.rast; g.nome = 'Rastreamento expandido'; } fim(A, 'Expandir rastreamento'); } },
    'ui.cropImage': { on: (A) => img(A).length === 1, run: async (A) => {
      const o = img(A)[0], v = await dialogo(A.host, { titulo: 'Recortar imagem', ok: 'Recortar', campos: [{ tipo: 'nota', rotulo: 'Quanto tirar de cada lado, em pontos. O que sai é descartado da imagem.' }, N('l', 'Esquerda', 0, { min: 0, max: o.w - 1 }), N('t', 'Superior', 0, { min: 0, max: o.h - 1 }), N('r', 'Direita', 0, { min: 0, max: o.w - 1 }), N('b', 'Inferior', 0, { min: 0, max: o.h - 1 })] }); if (!v) return;
      const w = o.w - v.l - v.r, h = o.h - v.t - v.b; if (w < 1 || h < 1) return A.aviso('Sobrou nada da imagem.');
      try { const i = await A.imagemDe(o.src), kx = i.naturalWidth / o.w, ky = i.naturalHeight / o.h, c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * kx)); c.height = Math.max(1, Math.round(h * ky)); c.getContext('2d').drawImage(i, v.l * kx, v.t * ky, w * kx, h * ky, 0, 0, c.width, c.height); o.src = c.toDataURL(/jpe?g/.test(o.src.slice(5, 20)) ? 'image/jpeg' : 'image/png', 0.92); delete o.bmp; o.m = C.mult(o.m, [1, 0, 0, 1, v.l, v.t]); o.w = w; o.h = h; fim(A, 'Recortar imagem'); } catch (e) { A.erro(e); }
    } },
    // texto encadeado: os quadros seguem a ordem de empilhamento; o texto mora no primeiro
    'text.thread.create': { on: (A) => ed(A).length > 1 && ed(A).some((o) => o.tipo === 'texto' && o.larg && !o.vert), run: (A) => {
      const ord = [...D.todos(A.d.camadas)], l = ed(A).filter((o) => (o.tipo === 'texto' && o.larg && !o.vert && !o.cam) || o.tipo === 'cam').sort((a, b) => ord.indexOf(a) - ord.indexOf(b)), h = l.find((o) => o.tipo === 'texto'); if (!h) return;
      let ult = h; while (ult.prox) ult = ord.find((o) => o.id === ult.prox) || ult; const novos = [];
      for (const o of l) { if (o === h || o.ant || o.prox) continue; let q = o; if (o.tipo === 'cam') { const b = D.caixa(o); q = D.obj({ ...h, id: D.novoId(), t: '', m: [1, 0, 0, 1, b.x, b.y], larg: b.w, alt: b.h }); delete q.prox; delete q.ant; trocar(A, [o], [q]); } else if (q.t.trim()) { h.t += (h.t.endsWith('\n') ? '' : '\n') + q.t; q.t = ''; } ult.prox = q.id; q.ant = ult.id; ult = q; novos.push(q); }
      if (!novos.length) return A.aviso('Escolha um texto de área e outros quadros ou caminhos.'); marcar(A, [h, ...novos]); fim(A, 'Encadear texto');
    } },
    'text.thread.releaseSelection': { on: (A) => ed(A).some((o) => o.ant || o.prox), run: (A) => { const por = new Map([...D.todos(A.d.camadas)].map((o) => [o.id, o])); for (const o of ed(A).filter((x) => x.ant || x.prox)) { const a = por.get(o.ant), p = por.get(o.prox); if (a) { if (p) { a.prox = p.id; p.ant = a.id; } else delete a.prox; } else if (p) { p.t = o.t; delete p.ant; } o.t = ''; delete o.ant; delete o.prox; } fim(A, 'Liberar seleção do encadeamento'); } },
    'text.thread.remove': { on: (A) => ed(A).some((o) => o.ant || o.prox), run: (A) => { D.fluir(A.d); const por = new Map([...D.todos(A.d.camadas)].map((o) => [o.id, o])), cad = new Set(); for (let o of ed(A).filter((x) => x.ant || x.prox)) { while (o.ant && por.get(o.ant)) o = por.get(o.ant); while (o && !cad.has(o)) { cad.add(o); o = por.get(o.prox); } } for (const o of cad) { const t = o._t ?? o.t, r = o._resto || ''; o.t = r ? t.slice(0, t.length - r.length).replace(/\s+$/, '') : t; if (!o.prox) o.t = t; delete o.ant; delete o.prox; } fim(A, 'Remover encadeamento'); } },
    // quebra de texto: o objeto empurra os textos de área que estão abaixo dele
    'object.textWrap.make': { nota: 'o texto contorna a caixa do objeto, não o contorno exato', on: (A) => ed(A).length > 0, run: (A) => { for (const o of ed(A)) o.quebra = { d: o.quebra?.d ?? 6, inv: false }; fim(A, 'Criar quebra de texto'); }, ck: (A) => A.s && ed(A).some((o) => o.quebra) },
    'object.textWrap.release': { on: (A) => ed(A).some((o) => o.quebra), run: (A) => { for (const o of ed(A)) delete o.quebra; fim(A, 'Liberar quebra de texto'); } },
    'object.textWrap.options': { on: (A) => ed(A).length > 0, run: async (A) => { const q = ed(A).find((o) => o.quebra)?.quebra || { d: 6 }, v = await dialogo(A.host, { titulo: 'Opções de quebra de texto', campos: [N('d', 'Deslocamento', q.d, { min: -500, max: 500, sufixo: 'pt' }), { k: 'inv', tipo: 'caixa', rotulo: 'Inverter quebra', padrao: !!q.inv }, { tipo: 'nota', rotulo: 'O texto contorna a caixa do objeto. Inverter faz o objeto parar de empurrar sem perder a configuração.' }] }); if (!v) return; for (const o of ed(A)) o.quebra = { d: v.d, inv: v.inv }; fim(A, 'Opções de quebra de texto'); } },
    'view.textThreads': { on: (A) => !!A.s, ck: (A) => !!A.ver?.semFios, run: (A) => { A.ver.semFios = !A.ver.semFios; A.palco.sobrepor(); } },
    'assets.add': { on: (A) => ed(A).length > 0, aceita: (a) => typeof a?.multiple === 'boolean', run: (A, a) => { const l = ed(A), n = (A.d.ativos || []).length, nome = (o, i) => o.nome || `Ativo ${n + i + 1}`; A.d.ativos = [...(A.d.ativos || []), ...(a.multiple ? l.map((o, i) => ({ id: D.novoId(), nome: nome(o, i), ids: [o.id] })) : [{ id: D.novoId(), nome: nome(l.length === 1 ? l[0] : {}, 0), ids: l.map((o) => o.id) }])]; A.casca.mostrarPainel('assetExport', false); fim(A, 'Coletar para exportação'); } },
    'object.envelope.makeWithTopObject': { on: (A) => ed(A).length > 1, run: (A) => {
      const ord = [...D.todos(A.d.camadas)], l = [...ed(A)].sort((a, b) => ord.indexOf(a) - ord.indexOf(b)), topo = l[l.length - 1], resto = l.slice(0, -1), cs = resto.flatMap((o) => [...D.todos([o])]).filter((o) => o.tipo === 'cam');
      if (topo.tipo !== 'cam' || !topo.subs.some((x) => x.f)) return A.aviso('O objeto de cima precisa ser um caminho fechado.'); if (!cs.length) return A.aviso('Só caminhos entram no envelope. Crie contornos dos textos antes.');
      const n = envelopar(topo.subs, cs); if (!n) return A.aviso('A forma de cima não tem área.'); const g = D.obj({ tipo: 'grupo', nome: 'Envelope', envO: JSON.parse(JSON.stringify({ topo, resto })), filhos: n }); trocar(A, l, [g]); fim(A, 'Envelope com objeto superior');
    } },
    'file.reveal': { on: (A) => !!A.s?.path, run: async (A) => { try { await invoke('studio_revelar', { path: A.s.path }); } catch (e) { A.erro(e); } } },
    'x.substituirImagem': { on: (A) => img(A).length === 1, run: async (A) => { try { if (await substituirImagem(A, img(A)[0])) fim(A, 'Substituir vínculo'); } catch (e) { A.erro(e); } } },
  }, doc);
}
