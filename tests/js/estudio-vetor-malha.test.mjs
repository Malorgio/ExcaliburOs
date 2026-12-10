import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criar, em, onde, inserir, remover, pintar, mover, transformar, realce, pedacos, corSuave, linhas, colunas } from '../../src/js/studio/vetor/malha.js';

const perto = (a, b, e = 1e-6) => Math.abs(a - b) < e;

test('criar cobre a caixa com a grade pedida', () => {
  const M = criar({ x: 10, y: 20, w: 100, h: 50 }, 2, 4, '#ff0000');
  assert.equal(linhas(M), 2); assert.equal(colunas(M), 4);
  assert.deepEqual([M.p[2][4].x, M.p[2][4].y], [110, 70]); assert.equal(M.p[1][2].c, '#ff0000');
});
test('em e onde são inversos, também num retalho torto', () => {
  let M = criar({ x: 0, y: 0, w: 100, h: 100 }, 1, 1); M = mover(M, 1, 1, 130, 90);
  const q = em(M, 0.3, 0.6), uv = onde(M, q.x, q.y); assert.ok(perto(uv.u, 0.3) && perto(uv.v, 0.6));
  assert.equal(onde(M, -50, -50), null);
});
test('a cor interpola entre os cantos e a suave passa pelos pontos', () => {
  const M = pintar(criar({ x: 0, y: 0, w: 10, h: 10 }, 1, 1, '#000000'), 1, 0, '#ffffff');
  assert.ok(perto(em(M, 0.5, 0).rgb[0], 127.5));
  const N = pintar(criar({ x: 0, y: 0, w: 30, h: 30 }, 3, 3, '#000000'), 1, 1, '#ff8000');
  assert.ok(perto(corSuave(N, 1, 1)[0], 255) && perto(corSuave(N, 1, 1)[1], 128) && perto(corSuave(N, 2, 2)[0], 0));
});
test('inserir põe linha e coluna e pinta o cruzamento; remover tira', () => {
  const M = criar({ x: 0, y: 0, w: 100, h: 100 }, 1, 1, '#000000'), r = inserir(M, 0.25, 0.5, '#00ff00');
  assert.equal(colunas(r.M), 2); assert.equal(linhas(r.M), 2); assert.equal(r.M.p[r.j][r.i].c, '#00ff00');
  assert.ok(perto(r.M.p[r.j][r.i].x, 25) && perto(r.M.p[r.j][r.i].y, 50));
  const N = remover(r.M, r.i, r.j); assert.equal(colunas(N), 1); assert.equal(linhas(N), 1);
  assert.equal(colunas(remover(N, 0, 0)), 1); // borda não sai
});
test('transformar move os pontos; realce clareia o centro; pedaços cobrem tudo', () => {
  const M = transformar(criar({ x: 0, y: 0, w: 10, h: 10 }, 2, 2, '#000000'), [2, 0, 0, 2, 5, 5]);
  assert.deepEqual([M.p[2][2].x, M.p[2][2].y], [25, 25]);
  const R = realce(M, 'centro', 1); assert.equal(R.p[1][1].c, '#ffffff'); assert.equal(R.p[0][0].c, '#000000');
  assert.equal(pedacos(M, 4).length, 2 * 2 * 16);
});
