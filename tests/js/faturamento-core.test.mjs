import { test } from 'node:test';
import assert from 'node:assert/strict';
import { situacao, filtrarFaturas, resumo, totalFatura, recebido, emAberto, faturaMarkdown, AVISO_FISCAL } from '../../src/js/camelot/modulos/faturamento/faturamento-core.js';

const HOJE = '2026-12-08';
const F = [
  { id: 1, status: 'rascunho', issued: '', total: 1000, parcelas: [] },
  { id: 2, status: 'emitida', issued: '2026-12-02', total: 3000, parcelas: [{ amount: 1000, due: '2026-12-01', paid: '2026-12-01' }, { amount: 2000, due: '2027-01-01', paid: '' }] },
  { id: 3, status: 'emitida', issued: '2026-11-10', total: 500, parcelas: [{ amount: 500, due: '2026-12-05', paid: '' }] },
  { id: 4, status: 'emitida', issued: '2026-12-03', total: 800, parcelas: [{ amount: 800, due: '2026-12-03', paid: '2026-12-03' }] },
  { id: 5, status: 'cancelada', issued: '2026-12-04', total: 900, parcelas: [] },
];

test('situação vem das parcelas', () => {
  assert.deepEqual(F.map((f) => situacao(f, HOJE)), ['rascunho', 'aberta', 'atrasada', 'paga', 'cancelada']);
  assert.equal(recebido(F[1]), 1000);
  assert.equal(emAberto(F[1]), 2000);
});

test('abas e números do topo', () => {
  assert.deepEqual(filtrarFaturas(F, 'abertas', HOJE).map((f) => f.id), [2, 3]);
  assert.deepEqual(filtrarFaturas(F, 'pagas', HOJE).map((f) => f.id), [4]);
  assert.deepEqual(filtrarFaturas(F, 'todas', HOJE).length, 5);
  assert.deepEqual(resumo(F, HOJE, '2026-12'), { mes: 3800, aReceber: 2500, atrasado: 500 }, 'cancelada e rascunho não contam');
});

test('total e Markdown da fatura (com aviso de que não é nota fiscal)', () => {
  const lines = [{ description: 'Lâmpada | LED', qty: 4, unit: 'un', price: 1500 }, { description: 'Instalação', qty: 1.5, unit: 'h', price: 9000 }];
  assert.equal(totalFatura(lines, 1000), 6000 + 13500 - 1000);
  assert.equal(totalFatura(lines, 99999), 0);
  const md = faturaMarkdown({ number: 'F2026-001', issued: '2026-12-08', discount: 1000, notes: 'Pix: chave no rodapé', lines, parcelas: [{ amount: 9250, due: '2027-01-08' }, { amount: 9250, due: '2027-02-08' }] },
    { name: 'Oficina Teste', doc: '11222333000181' }, { name: 'Távola Ltda', doc: '52998224725' });
  assert.match(md, /^# Fatura F2026-001/);
  assert.match(md, /CNPJ\/CPF 11\.222\.333\/0001-81/);
  assert.match(md, /Távola Ltda \(529\.982\.247-25\)/);
  assert.match(md, /Lâmpada \\\| LED/, 'barra vertical escapada na tabela');
  assert.match(md, /\| 2\/2 \| 08\/02\/2027 \|/);
  assert.ok(md.includes(AVISO_FISCAL));
});
