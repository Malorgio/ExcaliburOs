import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropIndex } from '../../src/js/workspace/fluxo-core.js';

test('soltar entre cartões calcula a posição pela altura', () => {
  const mids = [100, 160, 220]; // centros verticais dos cartões
  assert.equal(dropIndex(mids, 50), 0, 'acima do primeiro');
  assert.equal(dropIndex(mids, 130), 1, 'entre o 1º e o 2º');
  assert.equal(dropIndex(mids, 300), 3, 'abaixo do último = fim');
  assert.equal(dropIndex([], 10), 0, 'lista vazia');
});
