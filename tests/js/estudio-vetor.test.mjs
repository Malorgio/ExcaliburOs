import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.window ??= { __TAURI__: { core: { invoke: async () => {} }, event: { listen() {} } } };
const D = await import('../../src/js/studio/vetor/doc.js'), C = await import('../../src/js/studio/caminho.js'), { revive, paraSvg } = await import('../../src/js/studio/vetor/io.js'), { EF, padraoEf } = await import('../../src/js/studio/vetor/efeitos.js'), { vetorizar, contornosMasc } = await import('../../src/js/studio/vetor/rastreio.js');
const cam = (subs, x = {}) => D.obj({ ...D.AP, tipo: 'cam', subs, ...x });

test('documento: achar, duplicar, remover e caixa', () => {
  const d = D.novoDoc(), a = cam(C.retangulo(10, 20, 30, 40)), g = D.obj({ tipo: 'grupo', filhos: [a] }); d.camadas[0].filhos.push(g);
  assert.equal(D.achar(d, a.id).pai, g); assert.deepEqual(D.caixa(g), { x: 10, y: 20, w: 30, h: 40 }); assert.deepEqual(D.caixa(a, true), { x: 9.5, y: 19.5, w: 31, h: 41 });
  const q = D.duplicar(g); assert.notEqual(q.id, g.id); assert.notEqual(q.filhos[0].id, a.id); D.remover(d, [a.id]); assert.equal(d.camadas[0].filhos.length, 0, 'grupo vazio sai junto');
});
test('histórico por cópia: transformar não mexe no que foi guardado', () => {
  const d = D.novoDoc(), a = cam(C.retangulo(0, 0, 10, 10)); d.camadas[0].filhos.push(a); const s = D.clonar(d); D.transformar(a, [2, 0, 0, 2, 5, 5]);
  assert.deepEqual(D.caixa(s.camadas[0].filhos[0]), { x: 0, y: 0, w: 10, h: 10 }); assert.deepEqual(D.caixa(a), { x: 5, y: 5, w: 20, h: 20 }); assert.equal(a.sw, 2);
});
test('arquivo de fora: só campos conhecidos, sem marcação injetada', () => {
  const ruim = '"/><script>alert(1)</script>', d = D.novoDoc(); d.camadas[0].filhos = [cam(C.retangulo(0, 0, 5, 5), { fill: ruim, cap: ruim, dash: [ruim], modo: ruim, onclick: 'x', ef: [{ id: 'sombra', v: { cor: ruim, x: ruim } }, { id: '__proto__', v: {} }] }), D.obj({ tipo: 'img', src: 'https://rastreador.example/x.png', w: 1, h: 1, m: [1, 0, 0, 1, 0, 0] }), D.obj({ tipo: 'script' })];
  const r = revive(JSON.parse(JSON.stringify(d))), f = r.camadas[0].filhos; assert.equal(f.length, 1); assert.equal(f[0].fill, null); assert.equal(f[0].onclick, undefined); assert.equal(f[0].ef.length, 1); const s = paraSvg(r, { nativo: false }); assert.ok(!/script|rastreador/.test(s), s);
});
test('efeitos: todos devolvem geometria finita', () => {
  for (const id of Object.keys(EF)) { const o = cam(C.elipse(0, 0, 100, 60), { ef: [{ id, v: padraoEf(id), on: true }] }), g = D.geo(o); assert.ok(g.length && g.every((s) => s.p.every((q) => Number.isFinite(q.x + q.y + q.ix + q.iy + q.ox + q.oy))), id); }
});
test('rastreamento: quadrado com furo vira dois contornos; cores saem certas', () => {
  const w = 40, h = 40, m = new Uint8Array(w * h), p = new Uint8ClampedArray(w * h * 4).fill(255); for (let y = 5; y < 35; y++) for (let x = 5; x < 35; x++) if (x < 15 || x >= 25 || y < 15 || y >= 25) { m[y * w + x] = 1; p.set([200, 0, 0, 255], (y * w + x) * 4); }
  assert.equal(contornosMasc(m, w, h).length, 2); const r = vetorizar(p, w, h, { n: 2, t: 1, r: 4, b: true }); assert.equal(r.length, 1); assert.equal(r[0].cor, '#c80000'); const b = C.limites(r[0].subs); assert.ok(Math.abs(b.x - 5) < 1 && Math.abs(b.w - 30) < 1.5, JSON.stringify(b)); assert.equal(r[0].subs.length, 2);
});

test('varinha mágica: cor com tolerância e atributos ligados', () => {
  const a = cam(C.retangulo(0, 0, 10, 10), { fill: '#ff0000', sw: 1 }), b = cam(C.retangulo(0, 0, 10, 10), { fill: '#f00a0a', sw: 4 }), c = cam(C.retangulo(0, 0, 10, 10), { fill: '#0000ff' });
  assert.ok(D.parecido(a, b)); assert.ok(!D.parecido(a, c)); assert.ok(!D.parecido(a, b, { ...D.VARINHA, fill: [true, 5] }));
  assert.ok(!D.parecido(a, b, { ...D.VARINHA, sw: [true, 2] })); assert.ok(!D.parecido(a, a, { fill: [false], stroke: [false], sw: [false], op: [false], modo: [false] }));
});
test('rastreamento ao vivo: a imagem guardada acompanha o grupo', () => {
  const g = D.obj({ tipo: 'grupo', rast: { img: { tipo: 'img', m: [1, 0, 0, 1, 10, 20], w: 5, h: 5 }, v: {} }, filhos: [cam(C.retangulo(10, 20, 5, 5))] });
  D.transformar(g, C.mEscala(2, 2)); assert.deepEqual(g.rast.img.m, [2, 0, 0, 2, 20, 40]); assert.equal(C.limites(g.filhos[0].subs).x, 20);
});
test('texto encadeado passa o que não coube para o quadro seguinte', () => {
  globalThis.document ??= { createElement: () => ({ getContext: () => ({ font: '', measureText: (s) => ({ width: s.length * 5 }) }) }) };
  const a = D.obj({ ...D.AP, ...D.TXT, tipo: 'texto', t: Array(60).fill('palavra').join(' '), m: [1, 0, 0, 1, 0, 0], larg: 100, alt: 40, tam: 10 }), b = D.obj({ ...a, id: D.novoId(), t: '', m: [1, 0, 0, 1, 200, 0], alt: 1000 });
  a.prox = b.id; b.ant = a.id; const d = D.novoDoc(); d.camadas[0].filhos.push(a, b); D.fluir(d);
  const ya = D.linhas(a).map((l) => l.y), tudo = [...D.linhas(a), ...D.linhas(b)].map((l) => l.t.trim()).join(' ');
  assert.ok(Math.max(...ya) <= 40); assert.ok(b._t.length > 0); assert.equal(tudo.split(/\s+/).length, 60);
});
test('envelope com objeto superior: o conteúdo ocupa a forma', async () => {
  const { envelopar } = await import('../../src/js/studio/vetor/envelope.js'), q = cam(C.retangulo(0, 0, 100, 50)), f = C.elipse(200, 0, 100, 100), [n] = envelopar(f, [q]), b = C.limites(n.subs);
  assert.ok(Math.abs(b.x - 200) < 1 && Math.abs(b.w - 100) < 1 && Math.abs(b.y) < 2 && Math.abs(b.h - 100) < 2, JSON.stringify(b));
  const meio = n.subs[0].p.filter((p) => Math.abs(p.x - 250) < 3); assert.ok(meio.some((p) => p.y < 3));
});
