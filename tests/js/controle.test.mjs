import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMoney, fmtMoney, monthLabel, thisMonth, today } from '../../src/js/workspace/controle-core.js';

test('valores digitados viram centavos (mesmas regras do Rust)', () => {
  assert.equal(parseMoney('186,45'), 18645);
  assert.equal(parseMoney('186.45'), 18645);
  assert.equal(parseMoney('1.234,56'), 123456);
  assert.equal(parseMoney('R$ 1.234,5'), 123450);
  assert.equal(parseMoney('1,234.56'), 123456);
  assert.equal(parseMoney('850'), 85000);
  assert.equal(parseMoney('1.250'), 125000);
  assert.equal(parseMoney('-10'), null);
  assert.equal(parseMoney(''), null);
});

test('formatação em reais', () => {
  assert.match(fmtMoney(123456), /^R\$\s1\.234,56$/);
  assert.match(fmtMoney(-500), /^−R\$\s5,00$/);
  assert.match(fmtMoney(85000, '+'), /^\+R\$\s850,00$/);
  assert.equal(monthLabel('2026-11'), 'novembro de 2026');
  assert.equal(thisMonth(new Date(2026, 0, 9)), '2026-01');
  assert.equal(today(new Date(2026, 0, 9)), '2026-01-09');
});
