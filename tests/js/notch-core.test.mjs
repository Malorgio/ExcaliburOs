import test from 'node:test';
import assert from 'node:assert/strict';
import { proximo, falta, blocos, posicao, semana, linkDe, tipoCopia, acoes, anel } from '../../src/js/desktop/notch-core.js';
import { ICONS } from '../../src/js/icons.js';

const ev = (a, b, x = {}) => ({ title: a, occ_start: a, occ_end: b, all_day: false, ...x });

test('próximo compromisso: ignora dia todo e os que já passaram', () => {
  const agora = new Date('2026-12-03T10:00:00');
  const l = [ev('2026-12-03T08:00'), ev('2026-12-03T14:00'), ev('2026-12-03T10:12'), ev('2026-12-03', '', { all_day: true })];
  assert.equal(proximo(l, agora).min, 12);
  assert.equal(proximo([ev('2026-12-03T09:55')], agora).min, -5);
  assert.equal(proximo([], agora), null);
  assert.deepEqual([0, 12, 59, 60, 1439, 2880].map(falta), ['agora', '12', '59', '1h', '24h', '2d']);
});

test('linha do tempo: blocos e marca de agora dentro de 0–100%', () => {
  const d = '2026-12-03';
  const l = blocos([ev(d + 'T08:00', d + 'T14:00'), ev(d + 'T06:00', d + 'T07:00'), ev('2026-12-02T23:00', d + 'T20:00'), ev(d + 'T22:00', '2026-12-04T01:00')], d);
  const [a, c] = l;
  assert.equal(l.length, 2); // às 6h e às 22h ficam fora da faixa de 8 a 20h
  assert.deepEqual([a.x, a.l], [0, 50]);
  assert.deepEqual([c.x, c.l], [0, 100]);
  assert.equal(posicao(new Date('2026-12-03T14:00')), 50);
  assert.equal(posicao(new Date('2026-12-03T22:00')), null);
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

test('ações: só itens diretos e ligados, ícones que existem e sem repetir', () => {
  const action = () => {};
  const l = acoes([{ items: () => [{ label: 'Nova nota', action }, 'sep', { label: 'Novo caderno', action }, { label: 'Salvar', action, disabled: true }, { label: 'Abrir recente', items: [] }] }, { items: [{ label: 'Desfazer', action }, { label: 'Xyz', action }] }]);
  assert.deepEqual(l.map((x) => x.label), ['Nova nota', 'Desfazer']);
  assert.ok(l.every((x) => ICONS.includes(x.icone)));
  assert.match(anel(0.5), /dasharray="50 100"/);
});
