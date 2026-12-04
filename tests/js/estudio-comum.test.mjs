// Estúdio: atalhos editáveis e ortografia (partes puras).
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.window = { __TAURI__: { core: { invoke: async () => {} }, event: {}, dialog: {} } }; globalThis.document = { createElement: () => ({}), getElementById: () => null };
const { kbdDe, matches } = await import('../../src/js/studio/commands.js'), { tabelaAtalhos, acharAtalho } = await import('../../src/js/studio/shell-core.js'), { porAtalhos } = await import('../../src/js/studio/comum.js'), O = await import('../../src/js/studio/ortografia.js');
const ev = (code, key, x = {}) => ({ code, key, metaKey: false, altKey: false, shiftKey: false, ctrlKey: false, ...x });

test('tecla pressionada vira notação e casa com ela mesma', () => {
  for (const [e, k] of [[ev('KeyK', 'k', { metaKey: true, altKey: true }), '⌥⌘K'], [ev('F5', 'F5', { shiftKey: true }), '⇧F5'], [ev('Digit1', '1', { metaKey: true }), '⌘1'], [ev('Comma', ',', { metaKey: true }), '⌘,']]) { assert.equal(kbdDe(e), k); assert.ok(matches(k, e)); } assert.equal(kbdDe(ev('ShiftLeft', 'Shift', { shiftKey: true })), null);
});
test('atalho do usuário vence o original e pode ser desfeito', () => {
  const m = [{ label: 'M', items: [{ label: 'A', id: 'a', kbd: '⌘A' }, { label: 'B', id: 'b', kbd: '⌘B' }] }], g = [[{ id: 't', tecla: 'T' }]], c = { a: {}, b: {}, x: {} }, e = ev('KeyX', 'x', { metaKey: true }); porAtalhos(m, g, { b: '⌘X', 't:t': 'U' }); assert.equal(acharAtalho(tabelaAtalhos(m, [['⌘X', 'x']]), e, c).id, 'b'); assert.equal(g[0][0].tecla, 'U'); porAtalhos(m, g, {}); assert.equal(acharAtalho(tabelaAtalhos(m, [['⌘X', 'x']]), e, c).id, 'x'); assert.equal(m[0].items[1].kbd, '⌘B'); assert.equal(g[0][0].tecla, 'T');
});
test('ortografia: filtros, aspas e autocorreção', () => {
  const t = 'ABNT caza x9 Malô'; assert.deepEqual(O.filtrar([[0, 4], [5, 4], [10, 2], [13, 4]], t, { ignMai: true, ignNum: true, lista: ['malô'] }).map((x) => x.p), ['caza']);
  assert.equal(O.aspas('"', ''), '“'); assert.equal(O.aspas('"', 'a'), '”'); assert.equal(O.aspas("'", '('), '‘'); assert.equal(O.autocorrigir('Nao', 'nao = não\nqeu = que'), 'Não'); assert.equal(O.autocorrigir('sim', 'nao = não'), null);
});
