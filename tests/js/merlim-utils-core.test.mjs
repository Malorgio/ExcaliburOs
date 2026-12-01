import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clipPreview, fmtUptime, sumSizes, filterPkgs } from '../../src/js/workspace/merlim-utils-core.js';

test('prévia, tempo ligado e somas', () => {
  assert.equal(clipPreview('  olá\n\n  mundo  '), 'olá mundo');
  assert.equal(clipPreview('a'.repeat(10), 5), 'aaaa…');
  assert.equal(fmtUptime(93784), '1 dia, 2 h');
  assert.equal(fmtUptime(3700), '1 h 1 min');
  assert.equal(fmtUptime(120), '2 min');
  assert.equal(sumSizes([{ size: 2 }, { size: 3 }, {}]), 5);
});

test('filtro do Homebrew', () => {
  const p = [{ name: 'git', cask: false, latest: '' }, { name: 'wget', cask: false, latest: '1.26' }, { name: 'firefox', cask: true, latest: '' }];
  assert.deepEqual(filterPkgs(p, '', 'desatualizados').map((x) => x.name), ['wget']);
  assert.deepEqual(filterPkgs(p, '', 'casks').map((x) => x.name), ['firefox']);
  assert.deepEqual(filterPkgs(p, 'G', 'formulas').map((x) => x.name), ['git', 'wget']);
});
