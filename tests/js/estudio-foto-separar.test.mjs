// Foto: escala sensível ao conteúdo e separação de objeto.
import test from 'node:test';
import assert from 'node:assert/strict';
const { escalar } = await import('../../src/js/studio/foto/costura.js'), { segmentar } = await import('../../src/js/studio/foto/segmentar.js');
const img = (w, h, f) => { const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) d.set([...f(i % w, Math.floor(i / w)), 255], i * 4); return d; };
const conta = (d, f) => { let n = 0; for (let i = 0; i < d.length; i += 4) if (f(d[i], d[i + 1], d[i + 2])) n++; return n; };

test('escalar tira o fundo e preserva o objeto', () => {
  const dentro = (x, y) => x >= 25 && x < 35 && y >= 10 && y < 30, d = img(60, 40, (x, y) => (dentro(x, y) ? ((x + y) % 2 ? [255, 0, 0] : [120, 0, 0]) : [200, 200, 200])), verm = (r, g) => g === 0 && r > 0; const r = escalar(d, 60, 40, 40, 40); assert.deepEqual([r.w, r.h, r.d.length], [40, 40, 6400]); assert.equal(conta(r.d, verm), 200); const m = escalar(d, 60, 40, 70, 44); assert.deepEqual([m.w, m.h, m.d.length], [70, 44, 70 * 44 * 4]);
});
test('seleção de objeto acha a forma dentro do retângulo', () => {
  const c = (x, y) => (x - 60) ** 2 + (y - 50) ** 2 < 25 ** 2, m = segmentar(img(120, 100, (x, y) => (c(x, y) ? [220, 60, 40] : [60, 90 + (y >> 2), 200])), 120, 100, { modo: 'objeto', r: { x: 28, y: 18, w: 64, h: 64 } }); let i = 0, u = 0; for (let k = 0; k < m.length; k++) { const a = m[k] > 127, b = c(k % 120, Math.floor(k / 120)); if (a && b) i++; if (a || b) u++; } assert.ok(i / u > 0.93, `acerto ${i / u}`);
});
