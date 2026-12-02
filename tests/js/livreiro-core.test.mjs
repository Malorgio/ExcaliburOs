import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filtrar, ordenar, contagens, continuar, tituloSecao, naSecao } from '../../src/js/documents/livreiro-core.js';

const L = [
  { id: 1, title: 'O Mito da Caverna', author: 'Platão', format: 'epub', progress: 0.4, opened: 300, added: 10, collection: 'Filosofia' },
  { id: 2, title: 'Sobre a Ira', author: 'Sêneca', format: 'epub', progress: 1, opened: 200, added: 20, collection: 'Filosofia' },
  { id: 3, title: 'Relatório anual', author: '', format: 'pdf', progress: 0, opened: 0, added: 30, collection: '' },
  { id: 4, title: 'Dhammapada', author: 'Buda', format: 'pdf', progress: 0.1, opened: 400, added: 5, collection: 'Psicologia' },
];

test('seções: livros = EPUB, documentos = PDF, lendo, concluídos e coleção', () => {
  assert.deepEqual(filtrar(L, { secao: 'livros' }).map((b) => b.id), [1, 2]);
  assert.deepEqual(filtrar(L, { secao: 'documentos' }).map((b) => b.id), [3, 4]);
  assert.deepEqual(filtrar(L, { secao: 'lendo' }).map((b) => b.id), [1, 4]);
  assert.deepEqual(filtrar(L, { secao: 'concluidos' }).map((b) => b.id), [2]);
  assert.deepEqual(filtrar(L, { secao: 'c:Filosofia' }).map((b) => b.id), [1, 2]);
  assert.ok(naSecao(L[0], 'todos'));
});

test('busca ignora acentos e combina com status', () => {
  assert.deepEqual(filtrar(L, { q: 'seneca' }).map((b) => b.id), [2]);
  assert.deepEqual(filtrar(L, { q: 'PLATAO' }).map((b) => b.id), [1]);
  assert.deepEqual(filtrar(L, { status: 'novos' }).map((b) => b.id), [3]);
  assert.deepEqual(filtrar(L, { secao: 'documentos', status: 'lendo' }).map((b) => b.id), [4]);
});

test('ordens', () => {
  assert.deepEqual(ordenar(L, 'recent').map((b) => b.id), [4, 1, 2, 3]);
  assert.deepEqual(ordenar(L, 'added').map((b) => b.id), [3, 2, 1, 4]);
  assert.deepEqual(ordenar(L, 'title').map((b) => b.id), [4, 1, 3, 2]);
  assert.deepEqual(ordenar(L, 'author').map((b) => b.id), [4, 1, 2, 3]); // sem autor por último
  assert.deepEqual(ordenar(L, 'progress').map((b) => b.id), [2, 1, 4, 3]);
  assert.equal(L[0].id, 1, 'não altera a lista original');
});

test('contagens incluem coleções vazias; continuar lendo e títulos', () => {
  const c = contagens(L, ['Filosofia', 'Terror']);
  assert.deepEqual(c.secoes, { todos: 4, livros: 2, documentos: 2, lendo: 2, concluidos: 1 });
  assert.deepEqual(c.colecoes, { Filosofia: 2, Terror: 0, Psicologia: 1 });
  assert.equal(continuar(L).id, 4);
  assert.equal(continuar([L[1], L[2]]), null);
  assert.equal(tituloSecao('todos'), 'Biblioteca');
  assert.equal(tituloSecao('documentos'), 'Documentos');
  assert.equal(tituloSecao('c:Terror'), 'Terror');
});
