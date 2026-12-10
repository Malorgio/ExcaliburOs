import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../../src/js/studio/foto/doc.js';
import { gravarPsd, lerPsd } from '../../src/js/studio/foto/psd.js';

// Documento 20 × 10 com duas pranchetas: a 1 (0..10) com uma camada vermelha que vaza para fora, a 2 (12..20) vazia com fundo azul.
const doc = () => {
  const d = D.novoDoc({ w: 20, h: 10, fundo: '#ff0000' }), f = d.camadas[0]; f.fundo = false;
  d.camadas = [D.camada({ tipo: 'grupo', nome: 'P1', filhos: [f], pb: { x: 0, y: 0, w: 10, h: 10, fundo: null } }), D.camada({ tipo: 'grupo', nome: 'P2', filhos: [], pb: { x: 12, y: 0, w: 8, h: 10, fundo: '#0000ff' } })];
  return d;
};
const px = (b, w, x, y) => Array.from(b.slice((y * w + x) * 4, (y * w + x) * 4 + 4));

test('prancheta recorta o conteúdo e pinta o próprio fundo', () => {
  const d = doc(), b = D.compor(d);
  assert.deepEqual(px(b, 20, 5, 5), [255, 0, 0, 255]); // dentro da 1
  assert.deepEqual(px(b, 20, 11, 5), [0, 0, 0, 0]); // vão entre as duas
  assert.deepEqual(px(b, 20, 15, 5), [0, 0, 255, 255]); // fundo da 2 (o vermelho da 1 não vaza)
});
test('caixa e retângulo da prancheta acompanham o x, y do grupo', () => {
  const d = doc(), c = d.camadas[1]; c.x = 3; c.y = 1;
  assert.deepEqual(D.caixa(c), { x: 15, y: 1, w: 8, h: 10 }); assert.equal(D.pranchetas(d).length, 2);
});
test('pranchetas voltam do .psd', () => {
  const d = doc(); d.camadas[1].x = 2; const e = lerPsd(gravarPsd(d)), l = D.pranchetas(e);
  assert.deepEqual(l.map((c) => [c.nome, D.retPb(c)]), [['P1', { x: 0, y: 0, w: 10, h: 10 }], ['P2', { x: 14, y: 0, w: 8, h: 10 }]]);
  assert.equal(l[1].pb.fundo, '#0000ff');
});
