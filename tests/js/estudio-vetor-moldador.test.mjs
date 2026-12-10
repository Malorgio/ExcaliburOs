import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconhecer, rabisco, mover, deformar } from '../../src/js/studio/vetor/moldador.js';

// traço sintético com tremor determinístico (sem Math.random, para o teste não oscilar)
const tremor = (l, k = 3) => l.map(([x, y], i) => [x + Math.sin(i * 1.7) * k, y + Math.cos(i * 2.3) * k]);
const poli = (v, n = 30) => { const o = []; for (let i = 0; i < v.length; i++) { const a = v[i], b = v[(i + 1) % v.length]; for (let j = 0; j < n; j++) o.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]); } o.push(v[0]); return o; };
const circ = (cx, cy, a, b) => Array.from({ length: 121 }, (_, i) => [cx + a * Math.cos((i / 120) * 2 * Math.PI), cy + b * Math.sin((i / 120) * 2 * Math.PI)]);
const reg = (n, r = 100) => Array.from({ length: n }, (_, i) => [200 + r * Math.cos(-Math.PI / 2 + (i * 2 * Math.PI) / n), 200 + r * Math.sin(-Math.PI / 2 + (i * 2 * Math.PI) / n)]);

test('moldador reconhece as formas básicas', () => {
  assert.equal(reconhecer(tremor(circ(100, 100, 80, 80))).tipo, 'circulo');
  assert.equal(reconhecer(tremor(circ(100, 100, 120, 60))).tipo, 'elipse');
  assert.equal(reconhecer(tremor(poli([[0, 0], [100, 0], [100, 100], [0, 100]]))).tipo, 'quadrado');
  assert.equal(reconhecer(tremor(poli([[0, 0], [200, 0], [200, 90], [0, 90]]))).tipo, 'retangulo');
  assert.equal(reconhecer(tremor(poli(reg(3)))).tipo, 'triangulo');
  const l = reconhecer(Array.from({ length: 50 }, (_, i) => [i * 4, i * 1.5]));
  assert.equal(l.tipo, 'linha'); assert.equal(l.subs[0].p.length, 2);
});
test('moldador: linha quase a 45° encaixa no ângulo', () => {
  const s = reconhecer(Array.from({ length: 40 }, (_, i) => [i * 5, i * 5.2])).subs[0].p;
  assert.ok(Math.abs(Math.atan2(s[1].y - s[0].y, s[1].x - s[0].x) - Math.PI / 4) < 1e-9);
});
test('moldador ignora pontos demais juntos e reconhece rabisco', () => {
  assert.equal(reconhecer([[0, 0], [1, 1], [2, 0]]), null);
  const z = Array.from({ length: 40 }, (_, i) => [i * 5, i % 2 ? 0 : 60]);
  assert.equal(rabisco(z), true); assert.equal(rabisco(Array.from({ length: 40 }, (_, i) => [i * 5, 0])), false);
});
test('marionete: alfinete fixo fica, um alfinete só translada, dois giram', () => {
  const t = mover([[0, 0]], [[10, 5]], 3, 3); assert.ok(Math.abs(t[0] - 13) < 1e-9 && Math.abs(t[1] - 8) < 1e-9);
  const P = [[0, 0], [100, 0]], Q = [[0, 0], [0, 100]], r = mover(P, Q, 50, 0);
  assert.ok(Math.abs(r[0]) < 1e-9 && Math.abs(r[1] - 50) < 1e-9);
  assert.deepEqual(mover(P, Q, 100, 0), [0, 100]);
  const d = deformar([{ f: false, p: [{ x: 50, y: 0, ix: 50, iy: 0, ox: 50, oy: 0 }] }], P, Q)[0].p[0];
  assert.ok(Math.abs(d.y - 50) < 1e-9 && Math.abs(d.oy - 50) < 1e-9);
});
