import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placed } from '../../src/js/dock/dock-core.js';

test('placed: reordena, fixa num ponto e no fim', () => {
  const l = ['a', 'b', 'c', 'd'];
  assert.deepEqual(placed(l, 'd', 'b'), ['a', 'd', 'b', 'c'], 'para a esquerda');
  assert.deepEqual(placed(l, 'a', 'c'), ['b', 'a', 'c', 'd'], 'metade esquerda do alvo: antes');
  assert.deepEqual(placed(l, 'a', 'd', true), ['b', 'c', 'd', 'a'], 'metade direita do último: vira o último');
  assert.deepEqual(placed(l, 'x', 'c'), ['a', 'b', 'x', 'c', 'd'], 'novo app num ponto');
  assert.deepEqual(placed(l, 'x', null), ['a', 'b', 'c', 'd', 'x'], 'novo app no fim');
  assert.deepEqual(placed(l, 'b', null), ['a', 'c', 'd', 'b'], 'fixado para o fim');
  assert.deepEqual(l, ['a', 'b', 'c', 'd'], 'não altera a lista original');
});
