import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toHex, toPt, firstFont, mergeRuns } from '../../src/js/office/doc-model.js';

test('cores do editor viram hex do Word; preto e inválidas somem', () => {
  assert.equal(toHex('rgb(192, 0, 0)'), 'C00000');
  assert.equal(toHex('#c00000'), 'C00000');
  assert.equal(toHex('#c00'), 'CC0000');
  assert.equal(toHex('rgb(0, 0, 0)'), null);
  assert.equal(toHex('#000'), null);
  assert.equal(toHex('red'), null);
  assert.equal(toHex(''), null);
});

test('tamanhos em pt/px/palavra-chave viram pontos', () => {
  assert.equal(toPt('14pt'), 14);
  assert.equal(toPt('16px'), 12);
  assert.equal(toPt('18.6667px'), 14);
  assert.equal(toPt('x-large'), 18);
  assert.equal(toPt('2em'), null);
  assert.equal(toPt(''), null);
});

test('primeira família da lista CSS, sem aspas', () => {
  assert.equal(firstFont('"Times New Roman", serif'), 'Times New Roman');
  assert.equal(firstFont("'Calibri'"), 'Calibri');
  assert.equal(firstFont(''), null);
});

test('runs vizinhos iguais se juntam e vazios somem', () => {
  const r = mergeRuns([{ text: 'a', b: true }, { text: '' }, { text: 'b', b: true }, { text: 'c' }, { text: 'd', link: null }]);
  assert.deepEqual(r, [{ text: 'ab', b: true }, { text: 'cd' }]);
});
