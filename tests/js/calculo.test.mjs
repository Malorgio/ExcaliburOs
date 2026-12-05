import test from 'node:test';
import assert from 'node:assert/strict';
import { calcular, formatar, ehConta } from '../../src/js/desktop/calculo.js';

test('contas: precedência, sinais e formato brasileiro', () => {
  const casos = { '2+3*4': 14, '(2+3)×4': 20, '10÷4': 2.5, '1.234,50+0,5': 1235, '1.5*2': 3, '1.500*2': 3000, '-3+5': 2, '2^3^2': 512, '-2^2': -4, '√16+1': 5, '0,1+0,2': 0.3, '2*-3': -6 };
  for (const [c, r] of Object.entries(casos)) assert.equal(calcular(c), r, c);
});

test('porcentagem como numa calculadora comum', () => {
  assert.equal(calcular('200+10%'), 220);
  assert.equal(calcular('200-10%'), 180);
  assert.equal(calcular('200*10%'), 20);
  assert.equal(calcular('50%'), 0.5);
});

test('o que não é conta devolve null', () => {
  for (const t of ['', '2+', '(2', '2)', '1/0', 'abc', '2 maçãs', 'alert(1)', '1..2', '√-1']) assert.equal(calcular(t), null, t);
  assert.equal(ehConta('12*3'), true);
  for (const t of ['2026', '04/12/2026', '2026-12-04', 'wifi', '1.2.3']) assert.equal(ehConta(t), false, t);
  assert.equal(formatar(1234.5), '1.234,5');
  assert.equal(formatar(1234.5, false), '1234,5');
});
