import test from 'node:test';
import assert from 'node:assert/strict';
import { proximo, emQuanto, semana, linkDe, tipoCopia, anel } from '../../src/js/desktop/notch-core.js';

const ev = (a, b, x = {}) => ({ title: a, occ_start: a, occ_end: b, all_day: false, ...x });

test('próximo compromisso: ignora dia todo e os que já passaram', () => {
  const agora = new Date('2026-12-03T10:00:00');
  const l = [ev('2026-12-03T08:00'), ev('2026-12-03T14:00'), ev('2026-12-03T10:12'), ev('2026-12-03', '', { all_day: true })];
  assert.equal(proximo(l, agora).min, 12);
  assert.equal(proximo([ev('2026-12-03T09:55')], agora).min, -5);
  assert.equal(proximo([], agora), null);
  assert.deepEqual([-5, 0, 12, 60, 90, 1439, 1440, 2880].map(emQuanto), ['Agora', 'Agora', 'Em 12 min', 'Em 1 h', 'Em 1 h 30 min', 'Em 23 h 59 min', 'Em 1 dia', 'Em 2 dias']);
});

test('semana atravessa o mês', () => {
  const s = semana(new Date(2026, 11, 3));
  assert.deepEqual(s.map((d) => d.getDate()), [29, 30, 1, 2, 3, 4, 5]);
});

test('link da reunião e tipo da cópia', () => {
  assert.equal(linkDe({ location: 'Sala 2', notes: 'entrar em https://meet.exemplo.org/abc.' }), 'https://meet.exemplo.org/abc');
  assert.equal(linkDe({ location: 'http://x.org' }), '');
  assert.equal(tipoCopia('#FFAA00').tipo, 'cor');
  assert.equal(tipoCopia('rgb(1, 2, 3)').tipo, 'cor');
  assert.equal(tipoCopia('rgb(1);background:url(x)').tipo, 'texto');
  assert.deepEqual(tipoCopia('https://www.youtube.com/watch?v=1'), { tipo: 'site', host: 'youtube.com' });
  assert.equal(tipoCopia(' Rua\n das  Flores ').inicio, 'Rua das Flores');
});

test('anel: fração vira o traço do círculo', () => {
  assert.match(anel(0.5), /dasharray="50 100"/);
  assert.match(anel(2), /dasharray="100 100"/);
});
