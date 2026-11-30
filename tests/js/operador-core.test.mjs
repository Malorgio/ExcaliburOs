import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proposalTotal, proposalMarkdown, payslipMarkdown, entryState, fmtDoc, monthName } from '../../src/js/operador/operador-core.js';

test('proposta: total e markdown sem injeção de tabela', () => {
  const p = { number: '2026-001', title: 'Site | novo', created: 1_767_225_600, valid_days: 15, discount: 1000, terms: 'Pagamento em 30 dias', notes: '',
    lines: [{ description: 'Design', qty: 2, unit: 'h', price: 15000 }, { description: 'Hospedagem', qty: 1, unit: 'mês', price: 4990 }] };
  assert.equal(proposalTotal(p.lines, p.discount), 30000 + 4990 - 1000);
  const md = proposalMarkdown(p, { name: 'Empresa X', doc: '11222333000181' }, { name: 'Cliente Y', doc: '52998224725' });
  assert.match(md, /# Proposta comercial 2026-001/);
  assert.match(md, /11\.222\.333\/0001-81/);
  assert.match(md, /Site \\\| novo/, 'barra vertical escapada');
  assert.match(md, /\*\*Total\*\*/);
});

test('holerite, contas e formatação', () => {
  const s = { name: 'Ana', role: 'Analista', salary: 450000, extras: [['Hora extra', 30000]], discounts: [['Vale', 27000]], gross: 480000, inss: 40000, irrf: 0, irrf_base: 440000, net: 413000, fgts: 38400 };
  const md = payslipMarkdown(s, '2026-05', { name: 'Empresa X' });
  assert.match(md, /maio de 2026/);
  assert.match(md, /Líquido a receber/);
  assert.equal(entryState({ paid: '', due: '2026-01-01' }, '2026-02-01'), 'atrasada');
  assert.equal(entryState({ paid: '2026-01-02', due: '2026-01-01' }, '2026-02-01'), 'paga');
  assert.equal(entryState({ paid: '', due: '2026-03-01' }, '2026-02-01'), 'aberta');
  assert.equal(fmtDoc('52998224725'), '529.982.247-25');
  assert.equal(monthName('2026-12'), 'dezembro de 2026');
});
