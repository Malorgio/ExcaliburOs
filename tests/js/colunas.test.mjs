import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { largura, lerLarguras } from '../../src/js/windows/colunas.js';

test('largura respeita mínimo, metade do espaço e o lado da borda', () => {
  const d = { min: 150, borda: 'direita', total: 1000 };
  assert.equal(largura(200, 40, d), 240);
  assert.equal(largura(200, -400, d), 150);
  assert.equal(largura(200, 900, d), 500);
  assert.equal(largura(200, 900, { ...d, total: 3000 }), 560);
  assert.equal(largura(260, 40, { ...d, borda: 'esquerda' }), 220);
  assert.equal(largura(200, 10, { ...d, total: 100 }), 150, 'espaço menor que o mínimo');
});

test('larguras guardadas: só números razoáveis e chaves conhecidas', () => {
  assert.deepEqual(lerLarguras('{"files":{"lado":240,"x":300,"lista":9999},"a":null,"b":{"lado":"1px;color:red"}}'), { files: { lado: 240 } });
  for (const ruim of [null, '', 'x', '[]', 'null', '3']) assert.deepEqual(lerLarguras(ruim), {});
});

test('toda chave da tabela é usada por alguma folha de estilo', () => {
  const css = ['sob-demanda/encolher', 'apps/notes', 'apps/mail', 'apps/office', 'apps/escritorio', 'studio'].map((f) => readFileSync(new URL(`../../src/styles/${f}.css`, import.meta.url), 'utf8')).join('');
  for (const k of ['lado', 'lista', 'paginas', 'navegacao', 'painel']) assert.ok(css.includes(`--col-${k}`), k);
});
