import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gradeMes, somarMeses, rotuloBarra, ymd, diaSemana, decada, barrasBateria } from '../../src/js/desktop/calendario-core.js';

test('grade de dezembro de 2026 começa no domingo 29 de novembro', () => {
  const g = gradeMes(2026, 11);
  assert.equal(g.length, 42);
  assert.deepEqual(g[0], { ano: 2026, mes: 10, dia: 29, fora: true });
  assert.deepEqual(g[2], { ano: 2026, mes: 11, dia: 1, fora: false });
  assert.equal(g.filter((c) => !c.fora).length, 31);
  assert.deepEqual(g[41], { ano: 2027, mes: 0, dia: 9, fora: true });
});

test('fevereiro bissexto e mês que começa no domingo', () => {
  assert.equal(gradeMes(2028, 1).filter((c) => !c.fora).length, 29);
  assert.deepEqual(gradeMes(2026, 1)[0], { ano: 2026, mes: 1, dia: 1, fora: false }); // 1/2/2026 é domingo
});

test('somar meses atravessa o ano nos dois sentidos', () => {
  assert.deepEqual(somarMeses({ ano: 2026, mes: 11 }, 1), { ano: 2027, mes: 0 });
  assert.deepEqual(somarMeses({ ano: 2026, mes: 0 }, -1), { ano: 2025, mes: 11 });
  assert.deepEqual(somarMeses({ ano: 2026, mes: 5 }, -18), { ano: 2024, mes: 11 });
});

test('rótulos', () => {
  const d = new Date(2026, 11, 1, 9, 5);
  assert.equal(rotuloBarra(d), '1 dez 2026 | 09:05');
  assert.equal(ymd(d), '2026-12-01');
  assert.equal(diaSemana(d), 'terça-feira');
  assert.deepEqual(decada(2026).slice(0, 3), [2019, 2020, 2021]);
  assert.equal(decada(2026).length, 12);
});

test('barras da bateria', () => {
  assert.deepEqual([0, 12, 13, 37, 38, 62, 63, 87, 88, 100].map(barrasBateria), [0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
});
