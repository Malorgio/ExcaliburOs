import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupDownloads } from '../../src/js/workspace/home-core.js';

test('downloads e torrents vão para as abas certas', () => {
  const web = [
    { id: 1, name: 'a.zip', path: '/d/a.zip', status: 'baixando', started: 10, finished: 0 },
    { id: 2, name: 'b.pdf', path: '/d/b.pdf', status: 'concluído', started: 5, finished: 20 },
    { id: 3, name: 'c.iso', path: '/d/c.iso', status: 'interrompido', started: 1, finished: 0 },
  ];
  const tors = [
    { id: 0, name: 'linux', progress: 40, finished: false, paused: false, total_bytes: 9 },
    { id: 1, name: 'filme', progress: 70, finished: false, paused: true, total_bytes: 9 },
    { id: 2, name: 'pronto', progress: 100, finished: true, paused: false, total_bytes: 9 },
    { id: 3, name: 'erro', progress: 5, finished: false, paused: false, total_bytes: 9, error: 'sem pares' },
  ];
  const g = groupDownloads(web, tors);
  assert.deepEqual(g.run.map((x) => x.name), ['a.zip', 'linux']);
  assert.deepEqual(g.paused.map((x) => x.name), ['filme', 'erro']);
  assert.equal(g.paused[1].status, 'falhou');
  assert.deepEqual(g.done.map((x) => x.name), ['b.pdf', 'c.iso', 'pronto']);
});
