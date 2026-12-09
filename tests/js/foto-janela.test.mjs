import { test } from 'node:test';
import assert from 'node:assert/strict';
const { celulas, quais, MODOS } = await import('../../src/js/studio/foto/janela.js');

const soma = (l) => l.reduce((s, c) => s + c.w * c.h, 0);

test('Organizar: áreas cobrem o palco inteiro sem sobrar', () => {
  for (const modo of Object.keys(MODOS)) {
    const n = Math.max(MODOS[modo].min, 5), l = celulas(modo, n);
    assert.ok(l.length > 0, modo);
    assert.ok(Math.abs(soma(l) - (modo === 'tile' ? l.length / (Math.ceil(Math.sqrt(n)) * Math.ceil(n / Math.ceil(Math.sqrt(n)))) : 1)) < 1e-9, `${modo}: ${soma(l)}`);
    for (const c of l) assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.w <= 1 + 1e-9 && c.y + c.h <= 1 + 1e-9, modo);
  }
});

test('Organizar: colunas e linhas como no Photoshop; mínimo de documentos', () => {
  assert.deepEqual(celulas('twoUpVertical', 2).map((c) => [c.x, c.y]), [[0, 0], [0.5, 0]], '2 janelas vertical = lado a lado');
  assert.deepEqual(celulas('twoUpHorizontal', 2).map((c) => [c.x, c.y]), [[0, 0], [0, 0.5]], '2 janelas horizontal = uma sobre a outra');
  assert.equal(celulas('tileAllVertically', 4).length, 4);
  assert.equal(celulas('threeUpStacked', 3)[0].h, 1, 'a primeira ocupa a altura toda');
  assert.deepEqual(celulas('fourUp', 3), [], 'menos documentos que o mínimo');
  assert.deepEqual(celulas('naoexiste', 9), []);
  assert.equal(celulas('tile', 5).length, 5);
});

test('quais documentos entram: o ativo sempre', () => {
  assert.deepEqual(quais(5, 2, 0), [0, 1]);
  assert.deepEqual(quais(5, 2, 4), [0, 4]);
  assert.deepEqual(quais(2, 6, 1), [0, 1]);
});
