import { test } from 'node:test';
import assert from 'node:assert/strict';
import { duracao, haQuanto, tipo, nomeDe, taxa, fmtTaxa, filtrar } from '../../src/js/navigation/rede-core.js';

test('duração e há quanto tempo', () => {
  assert.equal(duracao(30), 'menos de 1 min');
  assert.equal(duracao(45 * 60), '45 min');
  assert.equal(duracao(2 * 3600 + 15 * 60), '2 h 15 min');
  assert.equal(duracao(3600), '1 h');
  assert.equal(duracao(86400 * 2 + 3600 * 3), '2 d 3 h');
  assert.equal(haQuanto(1000, 1030), 'agora');
  assert.equal(haQuanto(0, 600), 'há 10 min');
  assert.equal(haQuanto(0, 86400 * 3), 'há 3 dias');
});

test('tipo e nome do aparelho', () => {
  assert.equal(tipo({ papel: 'roteador' }), 'roteador');
  assert.equal(tipo({ nome: 'iPhone-de-Ana' }), 'celular');
  assert.equal(tipo({ apelido: 'TV da sala' }), 'tv');
  assert.equal(tipo({ fabricante: 'Espressif' }), 'casa');
  assert.equal(tipo({ privado: true }), 'celular');
  assert.equal(tipo({}), 'desconhecido');
  assert.equal(nomeDe({ apelido: 'Sala', nome: 'x' }), 'Sala');
  assert.equal(nomeDe({ fabricante: 'Apple' }), 'Aparelho Apple');
  assert.equal(nomeDe({ privado: true }), 'Aparelho com endereço privado');
  assert.equal(nomeDe({ papel: 'este-mac' }), 'Este Mac');
});

test('taxa com volta do contador de 32 bits', () => {
  assert.deepEqual(taxa({ iface: 'en0', rx: 1000, tx: 0, ms: 0 }, { iface: 'en0', rx: 3000, tx: 500, ms: 2000 }), { rx: 1000, tx: 250 });
  assert.deepEqual(taxa({ iface: 'en0', rx: 2 ** 32 - 100, tx: 0, ms: 0 }, { iface: 'en0', rx: 100, tx: 0, ms: 1000 }), { rx: 200, tx: 0 });
  assert.equal(taxa({ iface: 'en0', rx: 0, tx: 0, ms: 0 }, { iface: 'en1', rx: 9, tx: 9, ms: 1000 }), null, 'trocou de interface');
  assert.equal(fmtTaxa(125000), '1 Mb/s');
  assert.equal(fmtTaxa(10), '80 b/s');
  assert.equal(fmtTaxa(1.5e6), '12 Mb/s');
});

test('filtro por texto e só online', () => {
  const l = [{ mac: 'aa', ip: '192.168.1.5', apelido: 'Notebook', online: true }, { mac: 'bb', ip: '192.168.1.9', fabricante: 'Apple', online: false }];
  assert.equal(filtrar(l, { q: 'apple' }).length, 1);
  assert.equal(filtrar(l, { q: '1.9' })[0].mac, 'bb');
  assert.equal(filtrar(l, { online: true }).length, 1);
  assert.equal(filtrar(l).length, 2);
});
