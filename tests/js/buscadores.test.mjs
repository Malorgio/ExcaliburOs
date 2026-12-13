import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BUSCADORES, nomeBuscador } from '../../src/js/navigation/buscadores.js';

test('os mesmos buscadores, na mesma ordem, na interface e no núcleo', () => {
  const rs = readFileSync(new URL('../../src-tauri/src/busca.rs', import.meta.url), 'utf8');
  const ids = [...rs.matchAll(/^ {4}b\("([a-z]+)"/gm)].map((m) => m[1]);
  assert.deepEqual(BUSCADORES.map(([id]) => id), ids);
});

test('nome do buscador, com o DuckDuckGo de padrão', () => {
  assert.equal(nomeBuscador({ search_engine: 'google' }), 'Google');
  assert.equal(nomeBuscador({ search_engine: 'x' }), 'DuckDuckGo');
  assert.equal(nomeBuscador(undefined), 'DuckDuckGo');
});
