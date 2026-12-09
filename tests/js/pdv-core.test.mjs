import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adicionar, mudarQtd, subtotal, total, troco, buscar, escolher, resumoDia, cupomMarkdown, AVISO_CUPOM, rotuloDiferenca, fechamentoMarkdown } from '../../src/js/camelot/modulos/pdv/pdv-core.js';

const ITENS = [
  { id: 1, code: '7891000100103', name: 'Café 500 g', unit: 'un', price: 1890 },
  { id: 2, code: '', name: 'Moagem', unit: 'un', price: 300 },
  { id: 3, code: 'PAO', name: 'Pão de queijo', unit: 'kg', price: 4500 },
];

test('carrinho: soma o mesmo item, muda e tira linhas, totais e troco', () => {
  let c = adicionar([], ITENS[0]);
  c = adicionar(c, ITENS[0]);
  c = adicionar(c, ITENS[2], 0.35);
  assert.deepEqual(c.map((l) => [l.item, l.qty]), [[1, 2], [3, 0.35]]);
  assert.equal(subtotal(c), 3780 + 1575);
  assert.equal(total(c, 155), 5200);
  assert.equal(total(c, 999999), 0);
  c = mudarQtd(c, 0, 1);
  assert.equal(c[0].qty, 1);
  c = mudarQtd(c, 1, 0);
  assert.deepEqual(c.map((l) => l.item), [1]);
  assert.equal(troco(4000, 5000), 1000);
  assert.equal(troco(4000, 4000), 0);
  assert.equal(troco(4000, 3999), null);
});

test('busca e leitor de código de barras', () => {
  assert.deepEqual(buscar(ITENS, 'cafe').map((i) => i.id), [1]);
  assert.deepEqual(buscar(ITENS, 'pao').map((i) => i.id), [3], 'código exato primeiro, nome sem acento');
  assert.equal(buscar(ITENS, '').length, 3);
  assert.equal(escolher(ITENS, '7891000100103').id, 1);
  assert.equal(escolher(ITENS, 'moagem').id, 2);
  assert.equal(escolher(ITENS, 'queijo').id, 3, 'único resultado');
  assert.equal(escolher(ITENS, 'a'), null, 'vários resultados: não escolhe');
  assert.equal(escolher(ITENS, '   '), null);
});

test('resumo do dia e cupom não fiscal', () => {
  const vendas = [
    { status: 'concluida', payment: 'dinheiro', total: 4000 },
    { status: 'concluida', payment: 'pix', total: 2110 },
    { status: 'concluida', payment: 'dinheiro', total: 1000 },
    { status: 'cancelada', payment: 'pix', total: 900 },
  ];
  assert.deepEqual(resumoDia(vendas), { vendas: 3, total: 7110, porForma: { dinheiro: 5000, pix: 2110 }, canceladas: 1 });
  const md = cupomMarkdown({ number: 'V2026-0001', date: '2026-12-08', payment: 'dinheiro', discount: 80, received: 5000, total: 4000,
    lines: [{ description: 'Café 500 g', qty: 2, unit: 'un', price: 1890 }, { description: 'Moagem', qty: 1, unit: 'un', price: 300 }] }, { name: 'Empório Teste' });
  assert.match(md, /## Venda V2026-0001/);
  assert.match(md, /08\/12\/2026/);
  assert.match(md, /Troco: R\$\s?10,00/);
  assert.ok(md.includes(AVISO_CUPOM));
});

test('sessão de caixa: diferença e relatório de fechamento', () => {
  assert.deepEqual(rotuloDiferenca(null), { texto: 'Aberto', tipo: 'aberta' });
  assert.deepEqual(rotuloDiferenca(0), { texto: 'Confere', tipo: 'ok' });
  assert.match(rotuloDiferenca(250).texto, /^Sobra R\$\s?2,50$/);
  assert.equal(rotuloDiferenca(-100).tipo, 'atrasada');
  assert.match(rotuloDiferenca(-100).texto, /^Falta R\$\s?1,00$/);
  const md = fechamentoMarkdown({ id: 3, opened_ts: 1796700000, closed_ts: 1796730000, opening: 10000, sales: 2, total: 6110, by_payment: [['dinheiro', 4000], ['pix', 2110]],
    cash_sales: 4000, supplies: 2000, withdrawals: 5000, expected: 11000, counted: 10900, diff: -100, moves: [{ ts: 1796710000, kind: 'sangria', amount: 5000, note: 'cofre | banco' }], notes: '' }, { name: 'Empório Teste' });
  assert.match(md, /## Fechamento do caixa nº 3/);
  assert.match(md, /\*\*Esperado\*\* \| \*\*R\$\s?110,00\*\*/);
  assert.match(md, /Diferença \| Falta R\$\s?1,00/);
  assert.match(md, /\| Pix \| R\$\s?21,10 \|/);
  assert.ok(md.includes('cofre \\| banco'), 'observação escapada');
});
