import test from 'node:test';
import assert from 'node:assert/strict';
import { Plano, dePixels } from '../../src/js/studio/foto/plano.js';
import { misturar } from '../../src/js/studio/foto/mistura.js';
import * as D from '../../src/js/studio/foto/doc.js';
import * as S from '../../src/js/studio/foto/selecao.js';
import { Traco, aplicar, corFonte, curar, preencherConteudo } from '../../src/js/studio/foto/pintura.js';
const px = (b, w, x, y) => [...b.slice((y * w + x) * 4, (y * w + x) * 4 + 4)];

test('plano: lê, grava, amostra e copia só o que muda', () => {
  const d = new Uint8ClampedArray(600 * 300 * 4).map((_, i) => (i % 4 === 3 ? 255 : (i >> 2) % 251)), p = dePixels(600, 300, d, 4, -50, 20);
  assert.deepEqual(p.ler(-50, 20, 600, 300), d);
  assert.deepEqual(p.limites(), { x: -50, y: 20, w: 600, h: 300 });
  const a = p.ler(-50, 20, 150, 75, 4); assert.deepEqual(px(a, 150, 7, 9), px(d, 600, 28, 36));
  const q = p.clone(); q.gravar(0, 100, 1, 1, new Uint8ClampedArray([9, 9, 9, 9]));
  assert.deepEqual(q.px(0, 100), [9, 9, 9, 9]); assert.notDeepEqual(p.px(0, 100), [9, 9, 9, 9]);
  let dif = 0; for (const [k, t] of p.t) if (q.t.get(k) !== t) dif++; assert.equal(dif, 1);
  p.gravar(0, 100, 1, 1, new Uint8ClampedArray([7, 7, 7, 7])); assert.deepEqual(q.px(0, 100), [9, 9, 9, 9]);
});
test('mistura: normal com alfa, multiplicação e luminosidade', () => {
  const m = (b, f, modo, op = 1) => [...misturar(new Uint8ClampedArray(b), new Uint8ClampedArray(f), modo, op)];
  assert.deepEqual(m([255, 255, 255, 255], [0, 0, 0, 255], 'normal', 0.5), [128, 128, 128, 255]);
  assert.deepEqual(m([0, 0, 0, 0], [200, 10, 20, 128], 'multiplicacao'), [200, 10, 20, 128]);
  assert.deepEqual(m([128, 255, 0, 255], [128, 128, 128, 255], 'multiplicacao'), [64, 128, 0, 255]);
  const l = m([255, 0, 0, 255], [128, 128, 128, 255], 'luminosidade'); assert.ok(Math.abs(0.3 * l[0] + 0.59 * l[1] + 0.11 * l[2] - 128) < 2);
});
test('documento: grupo, máscara, corte, ajuste e histórico', () => {
  const d = D.novoDoc({ w: 20, h: 10 }); const v = D.inserir(d, D.camada({ nome: 'v', px: D.cheio(10, 10, '#ff0000') }));
  assert.deepEqual(px(D.compor(d), 20, 5, 5), [255, 0, 0, 255]); assert.deepEqual(px(D.compor(d), 20, 15, 5), [255, 255, 255, 255]);
  const h = new D.Historico(d);
  const azul = D.inserir(d, D.camada({ px: D.cheio(20, 10, '#0000ff'), clip: true }));
  assert.deepEqual(px(D.compor(d), 20, 5, 5), [0, 0, 255, 255]); assert.deepEqual(px(D.compor(d), 20, 15, 5), [255, 255, 255, 255]);
  azul.mask = new Plano(1, 0); assert.deepEqual(px(D.compor(d), 20, 5, 5), [255, 0, 0, 255]);
  D.inserir(d, D.camada({ tipo: 'ajuste', aj: { id: 'invert', v: {} } }), azul.id);
  assert.deepEqual(px(D.compor(d), 20, 5, 5), [0, 255, 255, 255]); assert.deepEqual(px(D.compor(d), 20, 15, 5), [0, 0, 0, 255]);
  h.registrar(d, 'x'); const a = h.ir(0); assert.equal(a.camadas.length, 2); assert.deepEqual(px(D.compor(a), 20, 5, 5), [255, 0, 0, 255]);
  v.est = { stroke: { on: true, tam: 2, cor: '#00ff00', pos: 'e' } }; D.achar(d, azul.id).c.vis = false; d.camadas.pop(); assert.deepEqual(px(D.compor(d), 20, 11, 5), [0, 255, 0, 255]);
});
test('seleção: combinar, varinha, expandir e contorno', () => {
  const d = D.novoDoc({ w: 40, h: 40 }); S.combinar(d, S.retangulo(d, 10, 10, 10, 10)); S.combinar(d, S.retangulo(d, 15, 10, 10, 10), 'somar');
  assert.deepEqual(d.sel.limites(), { x: 10, y: 10, w: 15, h: 10 }); assert.equal(S.contorno(S.lerSel(d), 40, 40).length, 16);
  S.modificar(d, 'expandir', 3); assert.equal(d.sel.limites().x, 7); S.modificar(d, 'contrair', 3); assert.equal(d.sel.limites().x, 10);
  const b = D.compor(d); b.fill(0, 20 * 160, 21 * 160); const m = S.inundar(b, 40, 40, 1, 1, 10, true, false); assert.equal(m[19 * 40], 255); assert.equal(m[25 * 40], 0);
});
test('pincel: opacidade não acumula no mesmo traço; recuperação e conteúdo', () => {
  const p = new Plano(4), t = new Traco({ r: 8, dur: 1 }); t.ate(20, 20); t.ate(40, 20); t.ate(20, 20);
  aplicar(p, new Plano(4), 0, 0, { x: 0, y: 0, w: 64, h: 64 }, t, { fonte: corFonte('#102030'), op: 0.5 });
  assert.deepEqual(p.px(30, 20).slice(0, 3), [16, 32, 48]); assert.ok(Math.abs(p.px(30, 20)[3] - 128) < 2);
  const w = 48, d = new Uint8ClampedArray(w * w * 4), m = new Uint8ClampedArray(w * w); for (let i = 0; i < w * w; i++) { const l = ((i % w) >> 2) & 1 ? 200 : 60; d.set([l, l, l, 255], i * 4); } for (let y = 18; y < 28; y++) for (let x = 18; x < 28; x++) { m[y * w + x] = 255; d.set([255, 0, 0, 255], (y * w + x) * 4); }
  let s = 1; const r = preencherConteudo(d, m, w, w, () => (s = (s * 16807) % 2147483647) / 2147483647); let e = 0; for (let y = 18; y < 28; y++) for (let x = 18; x < 28; x++) e += Math.abs(r[(y * w + x) * 4] - (((x >> 2) & 1) ? 200 : 60)) / 100; assert.ok(e < 45, 'erro médio ' + e);
  const c = curar(new Uint8ClampedArray(w * w * 4).fill(100), new Uint8ClampedArray(w * w * 4).fill(50), m, w, w); assert.ok(Math.abs(c[(20 * w + 20) * 4] - 100) < 3);
});
import { gravarPsd, lerPsd, empacotar, desempacotar } from '../../src/js/studio/foto/psd.js';
test('psd: PackBits e ida e volta com grupo, máscara, corte e estilo', () => {
  for (const l of [[1, 1, 1, 1, 2, 3, 3, 4, 4, 4], [...Array(400)].map((_, i) => (i * 7) % 5), Array(300).fill(9)]) { const q = Uint8Array.from(empacotar(l)), o = new Uint8Array(l.length); desempacotar(q, 0, q.length, o, 0, o.length); assert.deepEqual([...o], l); }
  const d = D.novoDoc({ w: 64, h: 48, res: 300 }), g = D.inserir(d, D.camada({ tipo: 'grupo', nome: 'Grupo é', filhos: [] }));
  const a = D.camada({ nome: 'Vermelho', px: D.cheio(20, 20, '#ff0000'), x: 5, y: 6, op: 0.5, modo: 'multiplicacao', est: { dropShadow: { on: true, dist: 4 } } }); a.mask = new Plano(1, 255).gravar(0, 0, 10, 48, new Uint8ClampedArray(480)); g.filhos.push(a, D.camada({ nome: 'Ajuste', tipo: 'ajuste', aj: { id: 'posterize', v: { n: 3 } }, clip: true }));
  const r = lerPsd(gravarPsd(d)); assert.equal(r.w, 64); assert.equal(r.res, 300); assert.equal(r.camadas[1].nome, 'Grupo é'); assert.equal(r.camadas[1].filhos[0].modo, 'multiplicacao'); assert.equal(r.camadas[1].filhos[1].aj.v.n, 3);
  const x = D.compor(d), y = D.compor(r); let m = 0; for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i] - y[i])); assert.ok(m <= 1, 'diferença ' + m);
});
