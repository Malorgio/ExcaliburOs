// Foto: desfoque de forma, desfoque de campo e deslocar (funções puras dos filtros).
import test from 'node:test';
import assert from 'node:assert/strict';
const F = await import('../../src/js/studio/foto/filtros.js');
const w = 40, h = 40, img = () => { const p = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p.set(x < 20 ? [0, 0, 0, 255] : [255, 255, 255, 255], (y * w + x) * 4); return p; };
const G = (p, x, y) => p[(y * w + x) * 4 + 1];

test('desfoque de forma mistura só dentro do núcleo', () => {
  const p = img(); for (const f of Object.keys(F.FORMAS)) { const o = F.porForma(p, w, h, 4, F.FORMAS[f]); assert.equal(G(o, 5, 20), 0, f); assert.equal(G(o, 35, 20), 255, f); assert.ok(G(o, 20, 20) > 0 && G(o, 20, 20) < 255, f); }
  assert.ok(F.FORMAS.anel(0.9, 0) && !F.FORMAS.anel(0, 0)); assert.ok(F.FORMAS.estrela(0, -0.9) && !F.FORMAS.estrela(0.9, -0.9));
});
test('desfoque de campo: nítido junto do alfinete sem desfoque', () => {
  const p = img(), o = F.campo(p, w, h, [[0.5, 0.5, 0], [0, 0, 12]]); assert.ok(G(o, 19, 20) < 10 && G(o, 20, 20) > 245); assert.ok(G(o, 19, 1) > 0);
});
test('deslocar: 128 não move; vermelho alto puxa da direita', () => {
  const p = img(), m = new Uint8ClampedArray(w * h * 4).fill(128); assert.deepEqual(F.deslocar(p, w, h, m, { h: 10, v: 10 }), new Uint8ClampedArray(p));
  for (let i = 0; i < m.length; i += 4) m[i] = 228; assert.equal(G(F.deslocar(p, w, h, m, { h: 10, v: 10 }), 15, 5), 255);
});
