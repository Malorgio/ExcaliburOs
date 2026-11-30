import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isIntent, parseIntent } from '../../src/js/ai/nova-intent.js';

const NOW = new Date(2026, 11, 10, 14, 0); // quinta-feira, 10/12/2026 14:00

test('reconhece pedidos e ignora conversa comum', () => {
  assert.ok(isIntent('me lembra de pagar o aluguel dia 5 às 9h'));
  assert.ok(isIntent('Lembrete: comprar pão'));
  assert.ok(isIntent('reunião com a Ana sexta à tarde'));
  assert.ok(!isIntent('qual a capital da França?'));
  assert.ok(!isIntent('resuma este texto sobre reuniões'));
});

test('datas e horas em português', () => {
  let r = parseIntent('me lembra de pagar o aluguel dia 5 às 9h', NOW);
  assert.deepEqual([r.kind, r.title, r.at], ['reminder', 'Pagar o aluguel', '2027-01-05T09:00'], 'dia 5 já passou: próximo mês');
  r = parseIntent('reunião com a Ana sexta à tarde', NOW);
  assert.deepEqual([r.kind, r.title, r.at], ['event', 'Reunião com a Ana', '2026-12-11T15:00']);
  r = parseIntent('lembrete: ligar pro João amanhã às 14:30', NOW);
  assert.deepEqual([r.title, r.at], ['Ligar pro João', '2026-12-11T14:30']);
  r = parseIntent('daqui a 20 minutos tirar o bolo do forno', NOW);
  assert.deepEqual([r.title, r.at], ['Tirar o bolo do forno', '2026-12-10T14:20']);
  r = parseIntent('consulta no dentista 25 de dezembro às 10h', NOW);
  assert.deepEqual([r.kind, r.at], ['event', '2026-12-25T10:00']);
  r = parseIntent('me lembre de regar as plantas todo dia às 8h', NOW);
  assert.deepEqual([r.title, r.freq, r.at], ['Regar as plantas', 'daily', '2026-12-11T08:00'], '8h de hoje já passou');
  r = parseIntent('lembrar de mandar o relatório 15/01', NOW);
  assert.deepEqual([r.title, r.at, r.timed], ['Mandar o relatório', '2027-01-15', false]);
  r = parseIntent('jantar às 8 da noite', NOW);
  assert.equal(r.at, '2026-12-10T20:00');
  r = parseIntent('aula toda segunda às 19h', NOW);
  assert.deepEqual([r.kind, r.freq, r.at], ['event', 'weekly', '2026-12-14T19:00']);
});
