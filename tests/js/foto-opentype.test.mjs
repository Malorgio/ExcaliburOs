import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.window = globalThis.window || { __TAURI__: { core: { invoke: async () => ({}) }, event: { listen() {} } } };
const OT = await import('../../src/js/studio/foto/opentype.js');

test('OpenType: alternar guarda só o que difere do padrão', () => {
  assert.deepEqual(OT.alternar({}, 'liga'), { liga: 0 }, 'ligaduras padrão começam ligadas');
  assert.deepEqual(OT.alternar({ liga: 0 }, 'liga'), {}, 'voltar ao padrão não guarda nada');
  assert.deepEqual(OT.alternar({}, 'smcp'), { smcp: 1 });
  assert.deepEqual(OT.alternar({ smcp: 1 }, 'smcp'), {});
});

test('OpenType: numerais são escolha única', () => {
  const o = OT.numerais({ liga: 0, onum: 1 }, 'tabularLining');
  assert.deepEqual(o, { liga: 0, tnum: 1, lnum: 1 });
  assert.equal(OT.modoNumerais(o), 'tabularLining');
  assert.equal(OT.modoNumerais({}), 'default');
  assert.deepEqual(OT.numerais(o, 'default'), { liga: 0 });
});

test('OpenType: texto CSS estável, apelido só com recursos', () => {
  assert.equal(OT.textoRecursos({ ss02: 1, frac: 1, liga: 0, 'x"y': 1 }), '"frac" 1, "liga" 0, "ss02" 1');
  assert.equal(OT.apelido({ fonte: 'Lora', peso: '400', it: false, ot: {} }), null);
  const a = OT.apelido({ fonte: 'Lora', peso: '400', it: false, ot: { frac: 1 } });
  assert.match(a, /^excot-[0-9a-z]+$/);
  assert.equal(a, OT.apelido({ fonte: 'Lora', peso: '400', it: false, ot: { frac: 1 } }));
  assert.notEqual(a, OT.apelido({ fonte: 'Lora', peso: '700', it: false, ot: { frac: 1 } }));
  assert.equal(Object.keys(OT.COMANDOS_OT).length, 39, '10 simples + 9 numerais + 20 conjuntos');
});
