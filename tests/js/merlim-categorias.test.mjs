import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIAS, agrupar, emOrdem, EXIBICOES } from '../../src/js/workspace/merlim-categorias.js';

const APPS = { apps: { title: 'Merlim' }, browser: { title: 'Avalon' }, office: { title: 'Escritório' }, player: { title: 'Taliesin' }, novo: { title: 'Ábaco' }, files: { title: 'Acervo' } };

test('agrupa na ordem das categorias, sem o próprio Merlim, e app desconhecido vai para Outros', () => {
  const g = agrupar(APPS);
  assert.deepEqual(g.map((x) => x.id), ['produtividade', 'internet', 'entretenimento', 'utilitarios', 'outros']);
  assert.deepEqual(g.at(-1).apps, ['novo']);
  assert.ok(!g.some((x) => x.apps.includes('apps')));
});

test('busca sem acento e categorias vazias somem', () => {
  assert.deepEqual(agrupar(APPS, 'escrit').map((x) => [x.id, x.apps]), [['produtividade', ['office']]]);
  assert.deepEqual(agrupar(APPS, 'zzz'), []);
});

test('ordem alfabética pt-BR; só Categoria e Grade', () => {
  assert.deepEqual(emOrdem(APPS), ['novo', 'files', 'browser', 'office', 'player']);
  assert.deepEqual(EXIBICOES.map(([id]) => id), ['categoria', 'grade']);
});

test('nenhum app em duas categorias', () => {
  const todos = CATEGORIAS.flatMap((c) => c.apps);
  assert.equal(new Set(todos).size, todos.length);
});
