import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseKbd, matches, createCommands } from '../../src/js/studio/commands.js';

const ev = (code, mods = {}, key = '') => ({ code, key, metaKey: !!mods.meta, shiftKey: !!mods.shift, altKey: !!mods.alt, ctrlKey: !!mods.ctrl, preventDefault() { this.prevented = true; } });

test('atalhos do macOS viram teclas físicas e modificadores', () => {
  assert.deepEqual(parseKbd('⌥⌘G'), { mods: { ctrl: false, alt: true, shift: false, meta: true }, codes: ['KeyG'], any: false });
  assert.deepEqual(parseKbd('⌘[').codes, ['BracketLeft']);
  assert.equal(parseKbd(''), null);
  assert.equal(parseKbd('⌘'), null);
});

test('correspondência exata dos modificadores', () => {
  assert.ok(matches('⌘Z', ev('KeyZ', { meta: true })));
  assert.ok(!matches('⌘Z', ev('KeyZ', { meta: true, shift: true })), '⇧⌘Z é outro comando');
  assert.ok(matches('⇧⌘Z', ev('KeyZ', { meta: true, shift: true })));
  assert.ok(matches('⌥⌘G', ev('KeyG', { meta: true, alt: true }, '©')), '⌥ muda e.key mas não e.code');
  assert.ok(matches('V', ev('KeyV')));
  assert.ok(!matches('V', ev('KeyV', { meta: true })));
  assert.ok(matches('⌘+', ev('Equal', { meta: true, shift: true })) && matches('⌘+', ev('Equal', { meta: true })));
  assert.ok(matches('Delete', ev('Backspace', {}, 'Backspace')));
  assert.ok(matches('⎋', ev('Escape', {}, 'Escape')));
});

test('menu e atalho chamam o mesmo comando e respeitam "habilitado"', () => {
  let n = 0, on = false;
  const c = createCommands({ dup: { label: 'Duplicar', kbd: '⌘D', run: () => n++, enabled: () => on } });
  assert.equal(c.item('dup').disabled, true);
  const e = ev('KeyD', { meta: true });
  assert.equal(c.handle(e), true); assert.equal(n, 0); assert.ok(e.prevented, 'atalho do menu não vaza para o WebView');
  on = true; c.handle(ev('KeyD', { meta: true })); c.item('dup').action();
  assert.equal(n, 2);
  assert.equal(c.handle(ev('KeyD')), false);
  assert.equal(c.handle(ev('KeyD', { meta: true }), { inField: true }), true);
});
