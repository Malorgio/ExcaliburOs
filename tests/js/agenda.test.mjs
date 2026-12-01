import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ymd, ymdhm, parse, monthGrid, viewRange, onDay, dayBox, layoutColumns, rangeTitle, startOfWeek } from '../../src/js/workspace/agenda-core.js';

test('datas locais', () => {
  const d = parse('2026-12-10T09:05');
  assert.equal(ymdhm(d), '2026-12-10T09:05');
  assert.equal(ymd(parse('2026-02-01')), '2026-02-01');
  assert.equal(parse('10/12/2026'), null);
  assert.equal(startOfWeek(parse('2026-12-10')).getDay(), 0, 'semana começa no domingo');
});

test('grade do mês e intervalos', () => {
  const g = monthGrid(2026, 11); // dezembro de 2026 começa numa terça
  assert.equal(g.length, 42);
  assert.equal(ymd(g[0]), '2026-11-29');
  assert.equal(ymd(g[2]), '2026-12-01');
  const [a, b] = viewRange('week', parse('2026-12-10'));
  assert.equal(ymd(a), '2026-12-06'); assert.equal(ymd(b), '2026-12-13');
  assert.equal(rangeTitle('week', parse('2026-12-10')), '6–12 de dezembro de 2026');
  assert.equal(rangeTitle('month', parse('2026-12-10')), 'Dezembro de 2026');
});

test('eventos no dia, caixas e colunas', () => {
  const occs = [
    { occ_start: '2026-12-10T09:00', occ_end: '2026-12-10T10:00', all_day: false },
    { occ_start: '2026-12-10T09:30', occ_end: '2026-12-10T11:00', all_day: false },
    { occ_start: '2026-12-09T22:00', occ_end: '2026-12-10T02:00', all_day: false },
    { occ_start: '2026-12-10', occ_end: '2026-12-11', all_day: true },
    { occ_start: '2026-12-11T08:00', occ_end: '2026-12-11T09:00', all_day: false },
  ];
  const day = parse('2026-12-10');
  assert.equal(onDay(occs, day).length, 4);
  const b = dayBox(occs[0], day);
  assert.equal(Math.round(b.top * 1440 / 100), 540);
  assert.equal(Math.round(dayBox(occs[2], day).top), 0, 'evento que vem da véspera começa no topo');
  const cols = layoutColumns([dayBox(occs[0], day), dayBox(occs[1], day)].map((x) => ({ ...x })));
  assert.deepEqual(cols.map((c) => [c.col, c.cols]), [[0, 2], [1, 2]]);
});
