import test from 'node:test';
import assert from 'node:assert/strict';
import { trecho, tintaDe } from '../../src/js/desktop/tinta.js';

// 4 × 2: metade esquerda branca, direita azul-marinho
const px = [255, 255, 10, 10, 255, 255, 10, 10].flatMap((v) => [v, v, v === 10 ? 40 : 255, 255]);
test('tinta pelo trecho atrás do nome', () => {
  assert.equal(tintaDe(px, 4, trecho({ x: 0, y: 0, w: 100, h: 40 }, 400, 200, 4, 2)), 'escura');
  assert.equal(tintaDe(px, 4, trecho({ x: 300, y: 100, w: 100, h: 40 }, 400, 200, 4, 2)), 'clara');
});
test('cover: numa tela quadrada só aparece o meio da imagem larga', () => {
  assert.deepEqual(trecho({ x: 0, y: 0, w: 200, h: 200 }, 200, 200, 4, 2), { x0: 1, y0: 0, x1: 3, y1: 2 });
  const t = trecho({ x: -500, y: 9000, w: 10, h: 10 }, 200, 200, 4, 2);
  assert.ok(t.x1 > t.x0 && t.y1 > t.y0 && t.x1 <= 4 && t.y1 <= 2, 'fora da tela não quebra');
});
