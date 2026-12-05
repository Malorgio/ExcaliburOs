// Estúdio: galeria de filtros, pincéis, padrões, efeitos que trocam o objeto e gráficos (núcleo puro).
import test from 'node:test';
import assert from 'node:assert/strict';
const R = new URL('../../src/js/studio/', import.meta.url), im = (p) => import(new URL(p, R));
const [{ GALERIA, padraoG }, { FILTROS }, B, V, { EF, PX, pxOk }, C] = await Promise.all(['foto/galeria.js', 'foto/filtros.js', 'vetor/biblios.js', 'vetor/visual.js', 'vetor/efeitos.js', 'caminho.js'].map(im)); await im('vetor/efeitos3d.js');
const { AJUSTES } = await im('foto/ajustes.js');
const base = (x) => ({ id: 'x', tipo: 'cam', vis: true, op: 1, modo: 'normal', ef: [], fill: null, stroke: '#123456', sw: 1, cap: 'butt', join: 'miter', mit: 4, dash: [], al: 'c', regra: 'nonzero', subs: C.elipse(0, 0, 200, 120), ...x });
const folhas = (l) => l.flatMap((o) => (o.filhos ? folhas(o.filhos) : [o])), finito = (l) => folhas(l).every((o) => o.subs.every((s) => s.p.every((p) => [p.x, p.y, p.ix, p.iy, p.ox, p.oy].every(Number.isFinite))));

test('galeria: os filtros mantêm o tamanho, a transparência e a entrada', () => {
  const w = 40, h = 30, d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < d.length; i += 4) { d[i] = i % 251; d[i + 1] = (i * 3) % 253; d[i + 2] = 90; d[i + 3] = i % 8 ? 255 : 0; }
  const ids = Object.keys(GALERIA).filter((k) => k.startsWith('g.')); assert.equal(ids.length, 47); const antes = d.slice();
  for (const id of ids) { const o = GALERIA[id].fn(d, w, h, padraoG(id)); assert.equal(o.length, d.length, id); for (let i = 3; i < d.length; i += 4) assert.equal(o[i], antes[i], id); assert.deepEqual(d, antes, id + ' mudou a entrada'); }
});
test('todo efeito de pixels do menu do Vetor existe na Foto', () => { for (const [n, id] of Object.entries(PX)) { assert.ok(id.startsWith('a:') ? AJUSTES[id.slice(2)] : FILTROS[id], n); assert.ok(pxOk('px:' + id), id); } assert.ok(!pxOk('px:../x') && !pxOk('sombra')); });
test('bibliotecas: pincéis, padrões e estilos geram formas válidas', () => {
  for (const f of Object.values(B.PINCEIS)) for (const p of f()) { const r = V.visual(base({ pincel: p })); assert.ok(folhas(r).length && finito(r), p.nome); }
  for (const f of Object.values(B.AMOSTRAS)) for (const p of f()) if (p.t === 'padrao') { const r = V.visual(base({ fill: p, stroke: null })); assert.ok(r[0].recorte && finito(r), p.nome); }
  for (const f of Object.values(B.ESTILOS)) for (const s of f()) for (const e of s.ap.ef) assert.ok(EF[e.id] || pxOk(e.id), s.nome);
});
test('largura variável cobre o traçado e perfil interpola', () => { assert.ok(Math.abs(V.largEm([[0, 0], [1, 1]], 0.5) - 0.5) < 1e-9); const r = V.visual(base({ subs: C.linha(0, 0, 100, 0), sw: 10, perfil: [[0, 0], [0.5, 1], [1, 0]] })), b = C.limites(folhas(r)[0].subs); assert.ok(Math.abs(b.h - 10) < 0.2 && Math.abs(b.w - 100) < 0.2); });
test('Pathfinder ao vivo: subtrair em grupo', () => { const q = (x, fill) => base({ subs: C.retangulo(x, 0, 10, 10), fill, stroke: null }), r = V.visual({ id: 'g', tipo: 'grupo', vis: true, op: 1, modo: 'normal', ef: [{ id: 'pf:Subtract', on: true, v: {} }], filhos: [q(0, '#ff0000'), q(5, '#00ff00')] }), f = folhas(r); assert.equal(f.length, 1); assert.equal(f[0].fill, '#ff0000'); assert.equal(C.limites(f[0].subs).w, 5); });
test('assar não deixa nada que dependa do Vetor', () => { const r = V.assar(base({ fill: B.AMOSTRAS['Geometric Patterns']()[0], pincel: B.PINCEIS0[0] })); const an = (l) => l.every((o) => !V.viva(o) && (!o.filhos || an(o.filhos))); assert.ok(an(r)); });
test('gráfico: tabela com vírgula decimal, rótulos e linhas vazias', async () => { const { tabela } = await im('vetor/graficos.js'); assert.deepEqual(tabela(';A;B\nJan;1,5;8\n\nFev;1.200,5;x'), { series: ['A', 'B'], cats: ['Jan', 'Fev'], vals: [[1.5, 8], [1200.5, 0]] }); assert.deepEqual(tabela('3\n4').vals, [[3], [4]]); });
