import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeColor, safeD, bbox, moveItem, fitItem, boxFrom, simplify, pathD, toSvg, modelFromSvgText, sanitizeDoc, newDoc } from '../../src/js/studio/vetor-core.js';

test('cores e traçados só passam se forem seguros', () => {
  assert.equal(safeColor('#ABC'), '#abc');
  assert.equal(safeColor('#11223344'), '#11223344');
  assert.equal(safeColor('red', '#000000'), '#000000');
  assert.equal(safeColor('url(javascript:x)'), 'none');
  assert.equal(safeD('M0 0 L10 10 Z'), 'M0 0 L10 10 Z');
  assert.equal(safeD('M0 0 url(#x)'), '');
});

test('caixa, mover e encaixar em outra caixa', () => {
  const line = { type: 'line', x1: 10, y1: 50, x2: 30, y2: 20 };
  assert.deepEqual(bbox(line), { x: 10, y: 20, w: 20, h: 30 });
  const path = { type: 'path', pts: [[0, 0], [10, 0], [10, 20]] };
  assert.deepEqual(bbox(moveItem(path, 5, 5)), { x: 5, y: 5, w: 10, h: 20 });
  assert.deepEqual(fitItem(path, { x: 100, y: 100, w: 20, h: 10 }).pts, [[100, 100], [120, 100], [120, 110]]);
  const shape = { type: 'shape', x: 0, y: 0, w: 10, h: 10, ox: 0, oy: 0, ow: 10, oh: 10 };
  assert.deepEqual(bbox(fitItem(shape, { x: 5, y: 6, w: 40, h: 20 })), { x: 5, y: 6, w: 40, h: 20 });
  assert.deepEqual(boxFrom([30, 40], [10, 5]), { x: 10, y: 5, w: 20, h: 35 });
});

test('traço à mão livre fica com poucos pontos e vira curva', () => {
  const pts = Array.from({ length: 50 }, (_, i) => [i, i * 2 + (i % 2 ? 0.2 : -0.2)]);
  const s = simplify(pts, 1);
  assert.ok(s.length <= 3, `pontos: ${s.length}`);
  assert.equal(pathD([[0, 0], [10, 0]]), 'M0 0 L10 0');
  assert.match(pathD([[0, 0], [10, 10], [20, 0]], false, true), /^M0 0 C.* 10 10 C.* 20 0$/);
  assert.match(pathD([[0, 0], [10, 0], [10, 10]], true), / Z$/);
});

test('SVG gravado escapa o texto e reabre com o modelo', () => {
  const doc = newDoc(200, 100);
  doc.items.push({ id: 'a', type: 'text', x: 10, y: 10, w: 50, h: 20, text: '<script>alert(1)</script> & "aspas"', size: 20, fill: '#123456', font: 'Inter' });
  doc.items.push({ id: 'b', type: 'rect', x: 0, y: 0, w: 50, h: 50, fill: 'javascript:alert(1)', stroke: '#000', sw: 2, rx: 4 });
  doc.items.push({ id: 'c', type: 'image', x: 0, y: 0, w: 5, h: 5, href: 'https://rastreador.example/x.png' });
  const svg = toSvg(doc);
  assert.ok(!svg.includes('<script>'), svg);
  assert.ok(svg.includes('&lt;script&gt;'));
  assert.ok(!/fill="javascript/.test(svg));
  assert.ok(!svg.includes('rastreador.example/x.png"'), 'imagem remota não pode entrar no SVG');
  const back = modelFromSvgText(svg);
  assert.equal(back.w, 200);
  assert.equal(back.items[0].text, '<script>alert(1)</script> & "aspas"');
  assert.equal(back.items[1].fill, 'none');
  assert.equal(back.items[2].href, '');
  assert.equal(modelFromSvgText('<svg></svg>'), null);
});

test('modelo de arquivo: tipos desconhecidos e campos estranhos somem', () => {
  const d = sanitizeDoc({ w: 1e9, h: -5, bg: 'red', items: [{ type: 'script', x: 1 }, { type: 'rect', x: '7', y: 1, w: 2, h: 3, onclick: 'x' }] });
  assert.equal(d.w, 20000); assert.equal(d.h, 1); assert.equal(d.bg, '#ffffff');
  assert.equal(d.items.length, 1);
  assert.equal(d.items[0].x, 7);
  assert.equal(d.items[0].onclick, undefined);
});

test('fontes do Fonte no seletor e embutidas no SVG da exportação', async () => {
  const { fontList, usedFonts } = await import('../../src/js/studio/vetor-core.js');
  const l = fontList(['Lora', 'Helvetica', 'x"<script>']);
  assert.ok(l.includes('Lora') && l.filter((f) => f === 'Helvetica').length === 1 && !l.some((f) => f.includes('<')));
  const doc = { ...newDoc(), items: [{ id: 'a', type: 'text', x: 1, y: 1, w: 10, h: 10, text: 'oi', size: 20, font: 'Lora', weight: 'normal', fill: '#000000', stroke: 'none', sw: 0, opacity: 1 }] };
  assert.deepEqual(usedFonts(doc), ['Lora']);
  const css = '@font-face{font-family:"Lora";src:url(data:font/ttf;base64,AAAA) format("truetype")}';
  assert.ok(toSvg(doc, { meta: false, fontCss: css }).includes(`<defs><style>${css}</style></defs>`));
  assert.ok(!toSvg(doc, { meta: false, fontCss: '</style><script>x</script>' }).includes('<script>'), 'CSS com < é recusado');
});
