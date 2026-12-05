// Comandos do Vetor, terceira parte: rastreamento ao vivo, varinha mágica, atributos, vínculos e recortar imagem. Instalados por comandos.js.
import { dialogo } from '../ui.js';
import * as C from '../caminho.js';
import * as D from './doc.js';
import { vetorizar } from './rastreio.js';
import { pickFile } from '../../api.js';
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

export function instalar3(X, { reg, doc, ed, folhas, fim, trocar, marcar }) {
  const N = (k, rotulo, padrao, x = {}) => ({ k, tipo: 'num', rotulo, padrao, min: -16000, max: 16000, ...x }), img = (A) => folhas(A).filter((o) => o.tipo === 'img'), rast = (A) => ed(A).filter((g) => g.rast);
  const criar = (exp) => ({ on: (A) => img(A).length > 0, run: async (A) => { const o = img(A)[0], v = exp ? { ...RAS0 } : await dialogo(A.host, { titulo: 'Rastreamento de imagem', ok: 'Rastrear', campos: camposRas(N), valores: A.rasV }); if (!v) return; try { A.rasV = v; const f = await tracar(A, o, v); if (!f.length) return A.aviso('Nada para rastrear.'); trocar(A, [o], [D.obj({ tipo: 'grupo', nome: 'Rastreamento de imagem', ...(exp ? {} : { rast: { img: JSON.parse(JSON.stringify(o)), v } }), filhos: f })]); fim(A, 'Rastreamento de imagem'); } catch (e) { A.erro(e); } } });
  X['imageTrace.make'] = criar(false); X['imageTrace.makeAndExpand'] = criar(true);
  reg({
    'imageTrace.release': { on: (A) => rast(A).length > 0, run: (A) => { const n = []; for (const g of rast(A)) { const o = { ...g.rast.img, id: D.novoId() }; trocar(A, [g], [o]); n.push(o); } marcar(A, n); fim(A, 'Liberar rastreamento'); } },
    'imageTrace.expand': { on: (A) => rast(A).length > 0, run: (A) => { for (const g of rast(A)) { delete g.rast; g.nome = 'Rastreamento expandido'; } fim(A, 'Expandir rastreamento'); } },
    'ui.cropImage': { on: (A) => img(A).length === 1, run: async (A) => {
      const o = img(A)[0], v = await dialogo(A.host, { titulo: 'Recortar imagem', ok: 'Recortar', campos: [{ tipo: 'nota', rotulo: 'Quanto tirar de cada lado, em pontos. O que sai é descartado da imagem.' }, N('l', 'Esquerda', 0, { min: 0, max: o.w - 1 }), N('t', 'Superior', 0, { min: 0, max: o.h - 1 }), N('r', 'Direita', 0, { min: 0, max: o.w - 1 }), N('b', 'Inferior', 0, { min: 0, max: o.h - 1 })] }); if (!v) return;
      const w = o.w - v.l - v.r, h = o.h - v.t - v.b; if (w < 1 || h < 1) return A.aviso('Sobrou nada da imagem.');
      try { const i = await A.imagemDe(o.src), kx = i.naturalWidth / o.w, ky = i.naturalHeight / o.h, c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * kx)); c.height = Math.max(1, Math.round(h * ky)); c.getContext('2d').drawImage(i, v.l * kx, v.t * ky, w * kx, h * ky, 0, 0, c.width, c.height); o.src = c.toDataURL(/jpe?g/.test(o.src.slice(5, 20)) ? 'image/jpeg' : 'image/png', 0.92); delete o.bmp; o.m = C.mult(o.m, [1, 0, 0, 1, v.l, v.t]); o.w = w; o.h = h; fim(A, 'Recortar imagem'); } catch (e) { A.erro(e); }
    } },
    'x.substituirImagem': { on: (A) => img(A).length === 1, run: async (A) => { try { if (await substituirImagem(A, img(A)[0])) fim(A, 'Substituir vínculo'); } catch (e) { A.erro(e); } } },
  }, doc);
}
