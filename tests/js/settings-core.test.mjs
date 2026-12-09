import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizar, filtrarSecoes } from '../../src/js/settings/settings-core.js';

const SEC = [['geral', 'Geral'], ['aparencia', 'Aparência'], ['notificacoes', 'Notificações'], ['conta', 'Conta']];
const PAL = { aparencia: 'tema claro escuro cor de destaque', conta: 'senha bloqueio' };

test('normalizar: sem acento, minúsculas, sem espaço nas pontas', () => {
  assert.equal(normalizar('  Notificações '), 'notificacoes');
  assert.equal(normalizar(null), '');
});

test('filtrarSecoes: vazio devolve todas, na ordem', () => {
  assert.deepEqual(filtrarSecoes('', SEC, PAL), SEC);
  assert.deepEqual(filtrarSecoes('   ', SEC, PAL), SEC);
});

test('filtrarSecoes: casa pelo nome, com ou sem acento', () => {
  assert.deepEqual(filtrarSecoes('notificacoes', SEC, PAL).map(([k]) => k), ['notificacoes']);
  assert.deepEqual(filtrarSecoes('APARÊN', SEC, PAL).map(([k]) => k), ['aparencia']);
});

test('filtrarSecoes: casa pelas palavras da seção', () => {
  assert.deepEqual(filtrarSecoes('senha', SEC, PAL).map(([k]) => k), ['conta']);
  assert.deepEqual(filtrarSecoes('destaque', SEC, PAL).map(([k]) => k), ['aparencia']);
});

test('filtrarSecoes: nada casa → lista vazia', () => {
  assert.deepEqual(filtrarSecoes('xyz', SEC, PAL), []);
});
