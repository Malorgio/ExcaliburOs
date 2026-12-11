import { test } from 'node:test';
import assert from 'node:assert/strict';
import { grade, vizinha, destinoAoRemover, atalho, shiftDuplo, teclaDupla, teclaNaVisao } from '../../src/js/desktop/missao-core.js';

const sobrepoe = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('grade: cabe na área, não sobrepõe, mantém proporção e nunca amplia', () => {
  for (const n of [1, 2, 3, 5, 8, 13]) {
    const js = Array.from({ length: n }, (_, i) => ({ w: 800 + (i % 3) * 200, h: 500 + (i % 2) * 200 }));
    const g = grade(js, 1400, 800);
    assert.equal(g.length, n);
    const rets = g.map((p, i) => ({ x: p.x, y: p.y, w: js[i].w * p.escala, h: js[i].h * p.escala }));
    for (const r of rets) assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 1400 + 1e-6 && r.y + r.h <= 800 + 1e-6, `fora da área com ${n}`);
    for (let i = 0; i < n; i++) for (let k = i + 1; k < n; k++) assert.ok(!sobrepoe(rets[i], rets[k]), `sobrepõe com ${n}`);
    for (const p of g) assert.ok(p.escala > 0 && p.escala <= 1);
  }
  const um = grade([{ w: 400, h: 300 }], 1400, 800)[0];
  assert.equal(um.escala, 1); assert.equal(um.x, 500); assert.equal(um.y, 250);
  assert.deepEqual(grade([], 100, 100), []);
});

test('mesas vizinhas e remoção', () => {
  assert.equal(vizinha([1, 2, 3], 2, 1), 3); assert.equal(vizinha([1, 2, 3], 3, 1), 3); assert.equal(vizinha([1, 2, 3], 1, -1), 1);
  assert.equal(destinoAoRemover([1, 4, 7], 4), 1); assert.equal(destinoAoRemover([1, 4, 7], 1), 4); assert.equal(destinoAoRemover([1], 1), null);
});

test('atalhos ⌃⌥', () => {
  const k = (key, extra = {}) => ({ ctrlKey: true, altKey: true, metaKey: false, shiftKey: false, key, code: '', ...extra });
  assert.deepEqual(atalho(k('ArrowUp')), { acao: 'visao' });
  assert.deepEqual(atalho(k('ArrowLeft')), { acao: 'ir', passo: -1 });
  assert.deepEqual(atalho(k('ArrowRight', { shiftKey: true })), { acao: 'mover', passo: 1 });
  assert.deepEqual(atalho(k('¡', { code: 'Digit1' })), { acao: 'numero', n: 1 });
  assert.equal(atalho({ ...k('ArrowUp'), altKey: false }), null);
  assert.equal(atalho({ ...k('ArrowUp'), metaKey: true }), null);
});

test('Shift duas vezes: só toques curtos, sem tecla no meio', () => {
  const tocar = (f, t, dur = 80) => { f('down', 'Shift', t); return f('up', 'Shift', t + dur); };
  let f = shiftDuplo();
  assert.equal(tocar(f, 0), false); assert.equal(tocar(f, 200), true); // dois toques rápidos
  assert.equal(tocar(f, 400), false); // o terceiro começa de novo
  f = shiftDuplo();
  tocar(f, 0); assert.equal(tocar(f, 700), false); // devagar demais
  f = shiftDuplo();
  tocar(f, 0); f('down', 'a', 120); assert.equal(tocar(f, 200), false); // digitou no meio
  f = shiftDuplo();
  f('down', 'Shift', 0); f('down', 'A', 50); f('up', 'Shift', 90); assert.equal(tocar(f, 200), false); // maiúscula não conta
  f = shiftDuplo();
  tocar(f, 0); assert.equal(tocar(f, 150, 500), false); // segurou o Shift
  f = shiftDuplo();
  f('down', 'Shift', 0); f('down', 'Shift', 30, true); f('up', 'Shift', 60); assert.equal(tocar(f, 200), true); // repetição do SO
});

test('⌃⌥ só no Mac; dentro da visão geral as teclas não pedem modificador', () => {
  const k = (key, extra = {}) => ({ key, code: '', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, ...extra });
  assert.deepEqual(atalho(k('ArrowUp', { ctrlKey: true, altKey: true }), true), { acao: 'visao' });
  assert.equal(atalho(k('ArrowUp', { ctrlKey: true, altKey: true }), false), null);
  assert.equal(atalho(k('1', { code: 'Digit1', ctrlKey: true, altKey: true }), false), null); // AltGr+1 = ¹ no Windows
  assert.deepEqual(teclaNaVisao(k('ArrowLeft')), { acao: 'ir', passo: -1 });
  assert.deepEqual(teclaNaVisao(k('ArrowRight', { shiftKey: true })), { acao: 'mover', passo: 1 });
  assert.deepEqual(teclaNaVisao(k('3', { code: 'Digit3' })), { acao: 'numero', n: 3 });
  assert.equal(teclaNaVisao(k('ArrowLeft', { ctrlKey: true })), null);
  assert.equal(teclaNaVisao(k('a')), null);
});

test('Ctrl ou ⌘ duas vezes (decisão #195): a mesma tecla, sozinha, rápida', () => {
  const tocar = (f, k, t, dur = 80) => { f('down', k, t); return f('up', k, t + dur); };
  let f = teclaDupla(['Control', 'Meta']);
  tocar(f, 'Control', 0); assert.equal(tocar(f, 'Control', 200), true);
  f = teclaDupla(['Control', 'Meta']);
  tocar(f, 'Meta', 0); assert.equal(tocar(f, 'Meta', 200), true);
  f = teclaDupla(['Control', 'Meta']);
  tocar(f, 'Control', 0); assert.equal(tocar(f, 'Meta', 200), false); // misturadas não valem
  f = teclaDupla(['Control', 'Meta']);
  f('down', 'Meta', 0); f('down', 'c', 40); f('up', 'Meta', 90); assert.equal(tocar(f, 'Meta', 200), false); // ⌘C não conta
  f = teclaDupla(['Control', 'Meta']);
  tocar(f, 'Control', 0); assert.equal(tocar(f, 'Shift', 150), false); assert.equal(tocar(f, 'Control', 250), false); // outra tecla no meio
});
