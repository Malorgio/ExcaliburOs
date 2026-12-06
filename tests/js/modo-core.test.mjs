import test from 'node:test';
import assert from 'node:assert/strict';
import { ordemAlternar, inicial, passo, teclaAlternador, soltouModificador, fracaoSegurada } from '../../src/js/desktop/modo-core.js';

test('alternador: foco primeiro, depois as mais recentes, minimizadas no fim', () => {
  const j = [{ id: 'a', z: 3 }, { id: 'b', z: 9, state: 'min' }, { id: 'c', z: 5 }, { id: 'd', z: 1 }];
  assert.deepEqual(ordemAlternar(j, 'd').map((w) => w.id), ['d', 'c', 'a', 'b']);
  assert.deepEqual(ordemAlternar(j).map((w) => w.id), ['c', 'a', 'd', 'b']);
  assert.equal(inicial(3), 1); assert.equal(inicial(1), 0); assert.equal(inicial(0), 0);
  assert.equal(passo(2, 3, 1), 0); assert.equal(passo(0, 3, -1), 2); assert.equal(passo(0, 0, 1), 0);
});

test('alternador: teclas no Mac e fora dele', () => {
  const k = (key, o = {}) => ({ key, altKey: false, metaKey: false, ctrlKey: false, shiftKey: false, ...o });
  assert.equal(teclaAlternador(k('Tab', { metaKey: true })), 'abre');
  assert.equal(teclaAlternador(k('Tab', { metaKey: true }), { mac: false }), null); // ⌘ (Win) não é o modificador fora do Mac
  assert.equal(teclaAlternador(k('Tab', { altKey: true }), { mac: false }), 'abre');
  assert.equal(teclaAlternador(k('Tab', { altKey: true, shiftKey: true }), { mac: false }), 'abre-volta');
  assert.equal(teclaAlternador(k('Tab', { metaKey: true, shiftKey: true }), { aberto: true }), 'volta');
  assert.equal(teclaAlternador(k('Tab')), null);
  assert.equal(teclaAlternador(k('Tab', { altKey: true, ctrlKey: true })), null);
  assert.equal(teclaAlternador(k('Escape'), { aberto: true }), 'cancela');
  assert.equal(teclaAlternador(k('Escape')), null);
  assert.equal(teclaAlternador(k('ArrowLeft'), { aberto: true }), 'volta');
  assert.equal(soltouModificador(k('Meta')), true); assert.equal(soltouModificador(k('Meta'), false), false);
  assert.equal(soltouModificador(k('Alt'), false), true);
});

test('segurar Esc: fração limitada entre 0 e 1', () => {
  assert.equal(fracaoSegurada(null, 500), 0);
  assert.equal(fracaoSegurada(1000, 2000), 0.5);
  assert.equal(fracaoSegurada(1000, 9000), 1);
  assert.equal(fracaoSegurada(1000, 900), 0);
});
