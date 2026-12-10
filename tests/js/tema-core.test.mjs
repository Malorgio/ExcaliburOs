import { test } from 'node:test';
import assert from 'node:assert/strict';
import { temaEfetivo, TEMAS, chaveLado } from '../../src/js/desktop/tema-core.js';

test('híbrido é o claro com barras e colunas escuras', () => {
  assert.deepEqual(temaEfetivo({ theme: 'hybrid' }), { tema: 'light', barras: true, laterais: true });
  assert.deepEqual(temaEfetivo({ theme: 'light', bars_dark: true }), { tema: 'light', barras: true, laterais: false });
  assert.deepEqual(temaEfetivo({ theme: 'dark' }), { tema: 'dark', barras: false, laterais: false });
  assert.deepEqual(temaEfetivo({ theme: 'auto' }), { tema: 'light', barras: false, laterais: false }, 'o auto antigo fica no Claro');
  assert.deepEqual(temaEfetivo({}), { tema: 'light', barras: false, laterais: false });
  assert.deepEqual(temaEfetivo({ theme: '<x>' }), { tema: 'light', barras: false, laterais: false });
});

test('lista de temas e chave do lado', () => {
  assert.deepEqual(TEMAS.map(([v]) => v), ['light', 'hybrid', 'dark']);
  assert.equal(chaveLado('acervo'), 'excalibur.lado.acervo');
  assert.equal(chaveLado('a/b c'), 'excalibur.lado.abc');
});
