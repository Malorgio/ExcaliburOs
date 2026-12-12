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

// Meta do Marco 1 era 40 KB; a camada de componentes do padrão visual (#154) é compartilhada e precisa estar no boot.
// O que era de um app só saiu na decisão #206; esta trava impede o boot de voltar a crescer.
test('CSS do boot abaixo de 48 KB (decisão #206)', () => {
  const index = readFileSync(raiz + 'index.html', 'utf8');
  const total = [...index.matchAll(/href="(styles\/[\w-]+\.css)"/g)].reduce((s, [, f]) => s + readFileSync(raiz + f).length, 0);
  assert.ok(total < 48 * 1024, `boot com ${(total / 1024).toFixed(1)} KB de CSS`);
});

test('todo usarCss() do código aponta para um arquivo que existe', async () => {
  const { readdirSync, statSync } = await import('node:fs');
  const arquivos = [];
  (function andar(d) { for (const n of readdirSync(d)) { const p = d + n; if (statSync(p).isDirectory()) andar(p + '/'); else if (p.endsWith('.js')) arquivos.push(p); } })(raiz + 'js/');
  let n = 0;
  for (const f of arquivos) {
    for (const [, nome] of readFileSync(f, 'utf8').matchAll(/usarCss\('([^']+)'\)/g)) {
      n++;
      assert.ok(existsSync(`${raiz}styles/${nome}.css`), `${f.slice(raiz.length)}: styles/${nome}.css não existe`);
    }
  }
  assert.ok(n >= 7, `poucos usarCss encontrados: ${n}`);
});
