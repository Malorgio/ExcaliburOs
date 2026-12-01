import { test } from 'node:test';
import assert from 'node:assert/strict';
import { img, adjust, NEUTRAL, sanitizeAdj, isNeutral, rotate90, flip, crop, resize, fitSize, cropRect, dab, strokePoints, histogram, pick, blur, exportType, PRESETS } from '../../src/js/studio/foto-core.js';

const solid = (w, h, rgba) => { const m = img(w, h); for (let i = 0; i < m.data.length; i += 4) m.data.set(rgba, i); return m; };
const px = (m, x, y) => [...m.data.subarray((y * m.width + x) * 4, (y * m.width + x) * 4 + 4)];
/** 3×2 com pixels numerados (R = índice) */
const grid = () => { const m = img(3, 2); for (let i = 0; i < 6; i++) m.data.set([i, 0, 0, 255], i * 4); return m; };

test('ajustes neutros não mudam a imagem; faixas são respeitadas', () => {
  const m = solid(4, 3, [10, 120, 240, 255]);
  assert.deepEqual([...adjust(m, NEUTRAL).data], [...m.data]);
  assert.ok(isNeutral(NEUTRAL) && !isNeutral({ ...NEUTRAL, contrast: 5 }));
  const s = sanitizeAdj({ contrast: 900, exposure: -9, foo: 1, grayscale: 1 });
  assert.equal(s.contrast, 100); assert.equal(s.exposure, -2); assert.equal(s.foo, undefined); assert.equal(s.grayscale, true);
  for (const p of Object.values(PRESETS)) assert.ok(Object.keys(p).every((k) => k in NEUTRAL));
});

test('tom e cor', () => {
  const m = solid(2, 2, [100, 150, 200, 255]);
  assert.ok(px(adjust(m, { exposure: 1 }), 0, 0)[0] === 200, 'um ponto dobra a luz');
  const g = px(adjust(m, { grayscale: true }), 0, 0);
  assert.ok(g[0] === g[1] && g[1] === g[2], 'P&B: canais iguais');
  const warm = px(adjust(m, { temperature: 50 }), 0, 0);
  assert.ok(warm[0] > 100 && warm[2] < 200, 'quente: mais vermelho, menos azul');
  assert.deepEqual(px(adjust(m, { invert: true }), 1, 1), [155, 105, 55, 255]);
  const v = adjust(solid(21, 21, [200, 200, 200, 255]), { vignette: 100 });
  assert.ok(px(v, 0, 0)[0] < 60 && px(v, 10, 10)[0] === 200, 'vinheta escurece cantos e preserva o centro');
  assert.equal(px(adjust(m, { contrast: 50 }), 0, 0)[3], 255, 'alfa preservado');
});

test('desfoque espalha e preserva média de área uniforme', () => {
  const m = solid(9, 9, [0, 0, 0, 255]); m.data.set([255, 255, 255, 255], (4 * 9 + 4) * 4);
  const b = blur(m, 2);
  assert.ok(px(b, 4, 4)[0] < 255 && px(b, 5, 4)[0] > 0);
  assert.deepEqual(px(blur(solid(5, 5, [80, 80, 80, 255]), 3), 2, 2), [80, 80, 80, 255]);
});

test('girar, espelhar, recortar e redimensionar', () => {
  const r = rotate90(grid(), 1);
  assert.equal(r.width, 2); assert.equal(r.height, 3);
  assert.equal(px(r, 1, 0)[0], 0, 'canto superior esquerdo vai para o superior direito');
  assert.deepEqual([...rotate90(rotate90(grid(), 1), -1).data], [...grid().data]);
  assert.equal(px(flip(grid(), true), 0, 0)[0], 2);
  assert.equal(px(flip(grid(), false), 0, 0)[0], 3);
  const c = crop(grid(), { x: 1, y: 0, w: 2, h: 5 });
  assert.deepEqual([c.width, c.height, px(c, 0, 1)[0]], [2, 2, 4]);
  const z = resize(solid(100, 50, [9, 9, 9, 255]), 10, 5);
  assert.deepEqual([z.width, z.height, ...px(z, 3, 3)], [10, 5, 9, 9, 9, 255]);
  assert.deepEqual(fitSize(4000, 3000, 1600), [1600, 1200]);
  assert.deepEqual(fitSize(800, 600, 1600), [800, 600]);
});

test('recorte com proporção fica dentro da imagem', () => {
  assert.deepEqual(cropRect([10, 10], [110, 30], 0, 200, 100), { x: 10, y: 10, w: 100, h: 20 });
  const q = cropRect([10, 10], [110, 90], 1, 200, 100);
  assert.equal(q.w, q.h);
  const r = cropRect([150, 50], [400, 400], 16 / 9, 200, 100);
  assert.ok(r.x + r.w <= 200 + 1e-9 && r.y + r.h <= 100 + 1e-9 && Math.abs(r.w / r.h - 16 / 9) < 1e-9);
});

test('pincel, conta-gotas, histograma e tipo de exportação', () => {
  const m = solid(11, 11, [255, 255, 255, 255]);
  dab(m, 5, 5, 3, '#ff0000', 1, 1);
  assert.deepEqual(px(m, 5, 5), [255, 0, 0, 255]);
  assert.deepEqual(px(m, 0, 0), [255, 255, 255, 255]);
  assert.equal(pick(m, 5, 5), '#ff0000');
  assert.equal(strokePoints([0, 0], [10, 0], 2).length, 5);
  const h = histogram(solid(2, 2, [0, 0, 0, 255]));
  assert.equal(h.l[0], 4);
  assert.equal(exportType('/a/b.JPG'), 'image/jpeg');
  assert.equal(exportType('/a/b.webp'), 'image/webp');
  assert.equal(exportType('/a/b.png'), 'image/png');
});
