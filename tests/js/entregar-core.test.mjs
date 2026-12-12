import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RECEBE, recebe, abrem, usam } from '../../src/js/files/entregar-core.js';

const f = (name, is_dir = false) => ({ name, is_dir, path: '/x/' + name });

test('cada arquivo vai para os apps certos', () => {
  assert.deepEqual(abrem([f('a.docx')]), ['office']);
  assert.deepEqual(abrem([f('a.PDF')]), ['reader', 'library']);
  assert.deepEqual(abrem([f('a.png')]), ['reader', 'studio']);
  assert.deepEqual(abrem([f('Projeto', true)]), ['code', 'git']);
  assert.deepEqual(abrem([f('pasta.mp3', true)]), ['code', 'git']);
  assert.deepEqual(usam([f('agenda.ics')]), ['agenda', 'mail', 'fluxo', 'cloud']);
  assert.ok(usam([f('gastos.csv')]).includes('expenses'));
});

test('vários itens: só serve o app que recebe todos', () => {
  assert.ok(recebe('player', [f('a.mp3'), f('b.mov')]));
  assert.ok(!recebe('player', [f('a.mp3'), f('b.txt')]));
  assert.ok(!recebe('player', []));
  assert.ok(!recebe('vault', [f('senhas.csv')]), 'o Cofre não recebe arquivo solto');
  assert.ok(recebe('trash', [f('a'), f('b', true)]));
});

test('todo app que recebe tem a ação escrita em entregar.js', () => {
  const s = readFileSync(new URL('../../src/js/files/entregar.js', import.meta.url), 'utf8');
  const corpo = s.slice(s.indexOf('const FAZ = {'), s.indexOf('\n};', s.indexOf('const FAZ = {')));
  for (const id of Object.keys(RECEBE)) assert.match(corpo, new RegExp(`(^|[\\s,])(async )?${id}(:|\\()`, 'm'), id);
});
