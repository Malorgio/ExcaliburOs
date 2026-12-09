import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtQtd, parseQtd, situacao, filtrarSaldos, resumo, linhaTotal, totalCompra, sugerirCompra, filtrarCompras } from '../../src/js/camelot/modulos/estoque/estoque-core.js';

const SALDOS = [
  { item: 1, code: 'PAR-01', name: 'Parafuso', unit: 'un', qty: 3, min: 10, cost: 35, value: 105 },
  { item: 2, code: '', name: 'Cabo elétrico', unit: 'm', qty: 0, min: 0, cost: 0, value: 0 },
  { item: 3, code: 'CX', name: 'Caixa', unit: 'un', qty: 40, min: 5, cost: 200, value: 8000 },
  { item: 4, code: '', name: 'Lâmpada', unit: 'un', qty: -1, min: 2, cost: 900, value: 0 },
];

test('quantidades em pt-BR, com vírgula e até 3 casas', () => {
  assert.equal(fmtQtd(2.5), '2,5');
  assert.equal(fmtQtd(1234.5678), '1.234,568');
  assert.equal(parseQtd('2,5'), 2.5);
  assert.equal(parseQtd('2.5'), 2.5);
  assert.equal(parseQtd('1.000,25'), 1000.25);
  assert.equal(parseQtd(' 7 '), 7);
  assert.equal(parseQtd(''), null);
  assert.equal(parseQtd('abc'), null);
  assert.equal(parseQtd('1,2,3'), null);
});

test('situação, filtros e resumo', () => {
  assert.deepEqual(SALDOS.map(situacao), ['baixo', 'sem', 'ok', 'sem']);
  assert.deepEqual(filtrarSaldos(SALDOS, '', 'baixo').map((s) => s.item), [1, 4], 'zerado sem mínimo não pede reposição');
  assert.deepEqual(filtrarSaldos(SALDOS, '', 'sem').map((s) => s.item), [2, 4]);
  assert.deepEqual(filtrarSaldos(SALDOS, 'lampada').map((s) => s.item), [4], 'busca sem acento');
  assert.deepEqual(filtrarSaldos(SALDOS, 'par-').map((s) => s.item), [1], 'busca no código');
  assert.deepEqual(resumo(SALDOS), { produtos: 4, valor: 8105, repor: 2 });
});

test('compras: totais, sugestão de reposição e abas', () => {
  assert.equal(linhaTotal({ qty: 2.5, cost: 199 }), 498);
  assert.equal(totalCompra([{ qty: 100, cost: 35 }, { qty: 1, cost: 1500 }]), 5000);
  assert.deepEqual(sugerirCompra(SALDOS), [
    { item: 1, description: 'Parafuso', unit: 'un', cost: 35, qty: 17 },
    { item: 4, description: 'Lâmpada', unit: 'un', cost: 900, qty: 4 },
  ]);
  assert.deepEqual(sugerirCompra([SALDOS[2]]), []);
  const ps = [{ id: 1, status: 'rascunho' }, { id: 2, status: 'pedido' }, { id: 3, status: 'recebida' }, { id: 4, status: 'cancelada' }];
  assert.deepEqual(filtrarCompras(ps, 'abertos').map((p) => p.id), [1, 2]);
  assert.deepEqual(filtrarCompras(ps, 'recebidos').map((p) => p.id), [3]);
  assert.deepEqual(filtrarCompras(ps, 'todos').map((p) => p.id), [1, 2, 3, 4]);
});
