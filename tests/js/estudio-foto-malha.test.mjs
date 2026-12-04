import test from 'node:test';
import assert from 'node:assert/strict';
import { deformarMalha, bezier, controles, grade, deformaTexto, marionete, aplicarCampo, ESTILOS_TEXTO } from '../../src/js/studio/foto/malha.js';
import { segmentar } from '../../src/js/studio/foto/segmentar.js';
const img = (w, h, f) => { const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) d.set(f(i % w, Math.floor(i / w)), i * 4); return d; };

test('malha neutra devolve a mesma imagem, sem costuras', () => {
  const d = img(40, 30, (x, y) => [x * 6, y * 8, (x * y) % 255, 255]), q = [[5, 7], [45, 7], [45, 37], [5, 37]], c = controles(q), r = deformarMalha({ w: 40, h: 30, d }, 8, 8, grade(8, 8, (u, v) => bezier(c, u, v)));
  assert.deepEqual([r.x, r.y, r.w, r.h], [5, 7, 40, 30]); for (let i = 0; i < d.length; i++) assert.ok(Math.abs(r.d[i] - d[i]) <= 2, `byte ${i}`);
});
test('texto deformado: dobra 0 é neutra em todos os estilos e o arco sobe no meio', () => {
  for (const [e] of ESTILOS_TEXTO) { const f = deformaTexto({ estilo: e, dobra: 0 }, 100, 20), p = f(0.3, 0.7); assert.ok(Math.hypot(p[0] - 30, p[1] - 14) < 1e-9, e); }
  const f = deformaTexto({ estilo: 'arco', dobra: 50 }, 100, 20); assert.ok(f(0.5, 0.5)[1] < f(0, 0.5)[1] - 10);
});
test('marionete: cada pino vai para o destino; translação igual move tudo', () => {
  const f = marionete([[[0, 0], [5, 5]], [[10, 0], [15, 5]]]); assert.deepEqual(f(0, 0), [5, 5]); const p = f(4, 8); assert.ok(Math.hypot(p[0] - 9, p[1] - 13) < 1e-6);
});
test('campo de deslocamento: zero copia e constante desloca', () => {
  const d = img(16, 16, (x) => [x * 10, 0, 0, 255]), z = new Float32Array(8 * 8 * 2); assert.deepEqual(aplicarCampo(d, 16, 16, z, 8, 8), d); for (let i = 0; i < z.length; i += 2) z[i] = 2; assert.equal(aplicarCampo(d, 16, 16, z, 8, 8)[(5 * 16 + 5) * 4], 70);
});
const iou = (m, f, w) => { let a = 0, b = 0; m.forEach((v, i) => { const p = v > 127, q = f(i % w, Math.floor(i / w)); if (p && q) a++; if (p || q) b++; }); return a / b; };
test('seleção de objeto acha o círculo dentro do retângulo; assunto acha o disco central; céu acha o topo', () => {
  const R = (x, y) => ((x * 7919 + y * 104729) % 17) - 8, w = 300, h = 200, disco = (x, y) => Math.hypot(x - 150, y - 100) < 50, d = img(w, h, (x, y) => (disco(x, y) ? [200 + R(x, y), 60, 40, 255] : [60 + R(x, y), 120 + R(y, x), 90, 255]));
  assert.ok(iou(segmentar(d, w, h, { modo: 'objeto', r: { x: 85, y: 35, w: 130, h: 130 } }), disco, w) > 0.93); assert.ok(iou(segmentar(d, w, h, { modo: 'assunto' }), disco, w) > 0.9);
  const ceu = (x, y) => y < 90 + 10 * Math.sin(x / 20), c = img(w, h, (x, y) => (ceu(x, y) ? [120, 170, 225 - y / 4, 255] : [70 + 3 * R(x, y), 80 + 3 * R(y, x), 40, 255])); assert.ok(iou(segmentar(c, w, h, { modo: 'ceu' }), ceu, w) > 0.93);
});
