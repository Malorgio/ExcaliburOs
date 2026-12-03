import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// registry.js importa módulos de app só por import() dinâmico (não roda aqui); o mapa é lido como texto.
const raiz = fileURLToPath(new URL('../../src/', import.meta.url));
const reg = readFileSync(raiz + 'js/windows/registry.js', 'utf8');
const bloco = reg.slice(reg.indexOf('export const APP_CSS = {'), reg.indexOf('};', reg.indexOf('export const APP_CSS = {')));
const mapa = Object.fromEntries([...bloco.matchAll(/(\w+): \[([^\]]*)\]/g)].map(([, id, l]) => [id, [...l.matchAll(/'([^']+)'/g)].map((m) => m[1])]));

test('CSS por app: todo arquivo existe, todo id é um app do registro e nada disso vem no boot', () => {
  const index = readFileSync(raiz + 'index.html', 'utf8');
  assert.ok(Object.keys(mapa).length >= 15, `mapa curto: ${Object.keys(mapa)}`);
  for (const [id, lista] of Object.entries(mapa)) {
    assert.match(reg, new RegExp(`\\n  ${id}: app\\(`), `${id} não é app do registro`);
    for (const nome of lista) {
      assert.ok(existsSync(`${raiz}styles/${nome}.css`), `falta styles/${nome}.css`);
      assert.ok(!index.includes(`styles/${nome}.css`), `${nome}.css ainda vem no boot`);
    }
  }
});

test('CSS do boot abaixo de 80 KB (meta do Marco 1: 40 KB)', () => {
  const index = readFileSync(raiz + 'index.html', 'utf8');
  const total = [...index.matchAll(/href="(styles\/[\w-]+\.css)"/g)].reduce((s, [, f]) => s + readFileSync(raiz + f).length, 0);
  assert.ok(total < 80 * 1024, `boot com ${(total / 1024).toFixed(1)} KB de CSS`);
});
