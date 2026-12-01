import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDiff, statusLabel, syncLabel } from '../../src/js/workspace/repos-core.js';

test('diferença unificada com números de linha', () => {
  const d = 'diff --git a/a.txt b/a.txt\nindex 1..2 100644\n--- a/a.txt\n+++ b/a.txt\n@@ -1,3 +1,3 @@\n um\n-dois\n+DOIS\n três\n';
  const r = parseDiff(d);
  assert.deepEqual(r.map((x) => x.kind), ['file', 'hunk', 'ctx', 'del', 'add', 'ctx']);
  assert.equal(r[0].text, 'a.txt');
  assert.deepEqual([r[3].old, r[4].new, r[5].old, r[5].new], [2, 2, 3, 3]);
  assert.equal(r[4].text, 'DOIS');
  assert.deepEqual(parseDiff(''), []);
});

test('selos e botão de sincronizar', () => {
  assert.equal(statusLabel({ index: '.', worktree: '?' }).cls, 'add');
  assert.equal(statusLabel({ index: 'R', worktree: '.', orig: 'a' }).cls, 'ren');
  assert.equal(statusLabel({ index: 'U', worktree: 'U' }).cls, 'conf');
  assert.equal(statusLabel({ index: '.', worktree: 'M' }).cls, 'mod');
  assert.equal(syncLabel({ remote: '' }).label, 'Publicar repositório');
  assert.equal(syncLabel({ remote: 'x', upstream: 'origin/main', behind: 2, ahead: 1 }).label, 'Receber 2');
  assert.equal(syncLabel({ remote: 'x', upstream: '', behind: 0, ahead: 0 }).label, 'Publicar branch');
  assert.equal(syncLabel({ remote: 'x', upstream: 'o', behind: 0, ahead: 3 }).label, 'Enviar 3');
  assert.equal(syncLabel({ remote: 'x', upstream: 'o', behind: 0, ahead: 0 }).icon, 'sync');
});
