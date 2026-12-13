import test from 'node:test';
import assert from 'node:assert/strict';
import { agrupar, dividir, curva, detalhe } from '../../src/js/notes/grafo-core.js';

const i = (tipo, n = 1) => Array.from({ length: n }, (_, k) => ({ tipo, titulo: tipo + k }));

test('agrupa na ordem dos tipos, sem vazios, com a contagem do que ficou de fora', () => {
  const g = agrupar([...i('arquivo'), ...i('nota', 2), ...i('evento')], { nota: 3 });
  assert.deepEqual(g.map((x) => [x.tipo, x.itens.length, x.mais]), [['nota', 2, 3], ['evento', 1, 0], ['arquivo', 1, 0]]);
  assert.deepEqual(agrupar([]), []);
});
test('divide os lados com alturas parecidas e sem perder grupo', () => {
  const [a, b] = dividir(agrupar([...i('nota', 6), ...i('evento', 2), ...i('cartao', 2), ...i('arquivo')]));
  assert.deepEqual(a.map((g) => g.tipo), ['nota']); assert.deepEqual(b.map((g) => g.tipo), ['evento', 'cartao', 'arquivo']);
  assert.deepEqual(dividir([]), [[], []]);
});
test('curva e datas', () => {
  assert.equal(curva(0, 0, 100, 40), 'M0 0C50 0 50 40 100 40');
  const hoje = new Date('2026-12-13T12:00');
  assert.match(detalhe({ tipo: 'evento', detalhe: '2026-12-20T10:30' }, hoje), /^20 de dez\.?, 10:30$/);
  assert.match(detalhe({ tipo: 'evento', detalhe: '2027-01-05' }, hoje), /5 de jan\.? de 2027$/);
  assert.equal(detalhe({ tipo: 'cartao', detalhe: 'A › B' }), 'A › B');
  assert.equal(detalhe({ tipo: 'lembrete', detalhe: '' }), ''); assert.equal(detalhe({ tipo: 'evento', detalhe: 'x' }), '');
});
