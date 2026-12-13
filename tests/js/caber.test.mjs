import test from 'node:test';
import assert from 'node:assert/strict';
import { caber } from '../../src/js/windows/caber.js';

const grande = { w: 1440, h: 800 }, pequena = { w: 760, h: 560 };
const cabe = (r, t) => r.l >= 0 && r.t >= 0 && r.l + r.w <= t.w && r.t + r.h <= t.h;

test('não mexe no que cabe nem no que já passava da borda', () => {
  assert.equal(caber({ l: 10, t: 10, w: 500, h: 400 }, grande, pequena), null);
  assert.equal(caber({ l: 1300, t: 10, w: 500, h: 400 }, grande, pequena), null);
});
test('anda para dentro antes de encolher', () => {
  const r = caber({ l: 800, t: 300, w: 500, h: 400 }, grande, pequena);
  assert.deepEqual([r.w, r.h], [500, 400]);
  assert.ok(cabe(r, pequena));
});
test('encolhe quando é maior que a tela, e nunca passa dela', () => {
  const r = caber({ l: 20, t: 14, w: 982, h: 596 }, grande, pequena);
  assert.ok(r.w === 740 && r.h === 550 && cabe(r, pequena));
  const c = caber({ l: 20, t: 14, w: 982, h: 596 }, grande, { w: 340, h: 200 });
  assert.ok(cabe(c, { w: 340, h: 200 }));
});
