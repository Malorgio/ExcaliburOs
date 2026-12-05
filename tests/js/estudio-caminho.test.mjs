import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../src/js/studio/caminho.js';
const perto = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
test('limites, d de ida e volta e divisão sem mudar o desenho', () => {
  const e = C.elipse(10, 20, 100, 60), l = C.limites(e); perto(l.x, 10); perto(l.w, 100); perto(l.h, 60);
  const v = C.deD(C.paraD(e)); assert.equal(v[0].p.length, 4); assert.ok(v[0].f); perto(C.limites(v).w, 100);
  const a = C.ponto(e[0].p[0], e[0].p[1], 0.3), i = C.dividir(e[0], 0, 0.3); perto(e[0].p[i].x, a[0]); perto(C.limites(e).h, 60); assert.equal(e[0].p.length, 5);
});
test('SVG: arco, curvas relativas e marcas coladas', () => {
  const r = C.limites(C.deD('M10 80a45 45 0 1 0 90 0a45 45 0 10-90 0z')); perto(r.w, 90, 0.1); perto(r.h, 90, 0.1);
  assert.equal(C.paraD(C.deD('m1 2h3v4l-1-1z')), 'M1 2L4 2L4 6L3 5Z');
});
test('ajuste à mão livre fica perto do traço e proximo acha o ponto', () => {
  const p = [...Array(120)].map((_, i) => [i * 2, 50 * Math.sin(i / 12)]), s = C.ajustar(p, 1); assert.ok(s.p.length < 20);
  for (const q of p) assert.ok(C.proximo([s], ...q).d < 2);
  const m = C.mult(C.mGirar(30, 5, 5), C.mEscala(2, 3)); const [x, y] = C.aplicar(C.inversa(m), ...C.aplicar(m, 7, 8)); perto(x, 7); perto(y, 8);
});
