// Efeitos de pixels do Vetor: o objeto é pintado à parte, passa pelos filtros da Foto num Worker e volta como imagem.
// Enquanto o resultado não chega, o objeto aparece sem o efeito (ou com o último resultado). Carregado só quando há um efeito destes.
import * as D from './doc.js';
import { EF, PX } from './efeitos.js';
import { px, chave, viva, visual } from './visual.js';
import { FILTROS } from '../foto/filtros.js';
import '../foto/galeria.js';
import { AJUSTES } from '../foto/ajustes.js';
const def = (id) => (id[1] === ':' ? AJUSTES[id.slice(2)] : FILTROS[id]), MAX = 3e6;
for (const [en, id] of Object.entries(PX)) { const f = def(id); EF['px:' + id] = { nome: f.nome, en, px: true, fn: (s) => s, campos: (f.campos || []).filter((c) => c.k && c.k !== 'faixa' && c.tipo !== 'custom') }; }
/** Valores dentro dos limites de cada controle (o arquivo pode trazer qualquer coisa). */
const limpo = (id, v) => Object.fromEntries(EF['px:' + id].campos.map((c) => { const x = v?.[c.k]; return [c.k, c.tipo === 'cor' ? (/^#[0-9a-f]{6}$/i.test(x) ? x : c.padrao) : c.tipo === 'lista' ? (c.opcoes.some((q) => (Array.isArray(q) ? q[0] : q) === x) ? x : c.padrao ?? c.opcoes[0][0]) : c.tipo === 'caixa' ? !!x : Number.isFinite(x) ? Math.min(c.max, Math.max(c.min, x)) : c.padrao ?? 0]; }));

px.base = null; // quem exporta define como pintar o que está dentro dos quadros da Página
let W = null, seq = 0; const espera = new Map();
const processar = (tipo, id, d, w, h, v) => new Promise((ok, no) => {
  if (W === null) try { W = new Worker(new URL('../foto/trabalho.js', import.meta.url), { type: 'module' }); W.onmessage = ({ data }) => { const p = espera.get(data.n); espera.delete(data.n); data.erro ? p?.no(new Error(data.erro)) : p?.ok(data.d); }; W.onerror = () => { W = false; for (const p of espera.values()) p.local(); espera.clear(); }; } catch { W = false; }
  const n = ++seq, local = async () => { try { ok((await import('../foto/tarefas.js')).tarefa({ tipo, id, d, w, h, v })); } catch (e) { no(e); } }; if (!W) return local(); espera.set(n, { ok, no, local }); W.postMessage({ n, tipo, id, d, w, h, v });
});
px.encerra = () => { if (W) W.terminate(); W = null; for (const p of espera.values()) p.no(new Error('Fechado')); espera.clear(); itens.clear(); };

const itens = new Map(), caixaDe = (o) => (viva(o) ? D.caixas(visual(o), true) : D.caixa(o, true));
async function calcula(base, P, res, op) {
  const b0 = caixaDe(base); if (!b0) return null; for (const x of D.todos([base])) if (x.tipo === 'img' && x.src) { const i = D.imagem(x.src); if (!i.complete) await i.decode(); } else if (x.im?.src) { const i = D.imagem(x.im.src); if (!i.complete) await i.decode(); }
  const so = [...D.todos([base])].flatMap((x) => x.ef || []).reduce((m, e) => Math.max(m, e.on !== false && e.v?.desf ? e.v.desf * 2 + Math.max(Math.abs(e.v.x || 0), Math.abs(e.v.y || 0)) : 0), 0); let k = res / 72; const M = Math.min(300, so + 2 + Math.max(...P.map((e) => (/blur|glow/i.test(e.id) ? ((+e.v.r || +e.v.q || 0) * 3) / k : 8 / k)))), b = { x: b0.x - M, y: b0.y - M, w: b0.w + 2 * M, h: b0.h + 2 * M }; k = Math.min(k, Math.sqrt(MAX / (b.w * b.h)));
  const w = Math.max(1, Math.ceil(b.w * k)), h = Math.max(1, Math.ceil(b.h * k)), c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.setTransform(k, 0, 0, k, -b.x * k, -b.y * k); D.desenhar(g, [base], { ...op, vis: null, contorno: null, z: k, pronto: null }); let d = g.getImageData(0, 0, w, h).data;
  for (const e of P) { const id = e.id.slice(3); if (!EF[e.id]) continue; const v = limpo(id, e.v); d = await (id[1] === ':' ? processar('ajuste', id.slice(2), d, w, h, { ...v, faixa: 'mestre' }) : processar('filtro', id, d, w, h, { ...v, semente: 7, esc: k, bg: v.bg || '#ffffff', fg: v.fg || '#000000' })); }
  g.setTransform(1, 0, 0, 1, 0, 0); g.putImageData(new ImageData(new Uint8ClampedArray(d.buffer, d.byteOffset, w * h * 4), w, h), 0, 0); return { c, x: b.x, y: b.y, w: w / k, h: h / k };
}
function pega(o, base, P, op) {
  op = { ...px.base, ...op }; const id = o.id + (op.pag ?? '');
  const res = px.res || 150, k = [res, JSON.stringify(P), ...chave(base), ...(op.versao ? [...D.todos([base])].filter((q) => q.q).map(op.versao) : [])], i = itens.get(id) || {}; if (i.k && i.k.length === k.length && i.k.every((x, j) => x === k[j])) { itens.delete(id); itens.set(id, i); return i; } if (i.roda) return i;
  itens.delete(id); itens.set(id, i); while (itens.size > 60) itens.delete(itens.keys().next().value); i.roda = calcula(base, P, res, op).then((r) => { i.r = r; i.k = k; }, () => { if (itens.has(id)) { i.k = k; i.r = null; } }).then(() => { i.roda = null; op.pronto?.(); }); return i;
}
px.f = (o, base, P, op) => pega(o, base, P, op).r || null;
/** Espera todos os efeitos de pixels da lista (antes de exportar). */
px.prontos = async (l, op = {}) => { for (const o of D.todos(l)) { const P = o.ef?.filter((e) => e.on !== false && e.id.startsWith('px:')); if (!P?.length) continue; const base = { ...o, op: 1, modo: 'normal', ef: o.ef.filter((e) => !e.id.startsWith('px:')) }; for (let n = 0; n < 4; n++) { const i = pega(o, base, P, op); if (!i.roda) break; await i.roda; } } };
