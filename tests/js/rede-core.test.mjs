import { test } from 'node:test';
import assert from 'node:assert/strict';
import { duracao, haQuanto, tipo, nomeDe, taxa, fmtTaxa, filtrar, anomalias } from '../../src/js/navigation/rede-core.js';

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

test('anomalias: rede tranquila não acusa nada', () => {
  const T = 1_000_000;
  const l = [
    { mac: 'r', ip: '192.168.1.1', papel: 'roteador', online: true, primeiro: 0, desde: 0 },
    { mac: 'a', ip: '192.168.1.5', confiavel: true, online: true, primeiro: 0, desde: 0 },
    { mac: 'b', ip: '192.168.1.9', online: false, primeiro: T - 600 }, // novo, mas offline
  ];
  assert.deepEqual(anomalias(l, T, { gateway: '192.168.1.1' }), []);
  assert.deepEqual(anomalias([], T), []);
});

test('anomalias: IP duplicado, roteador falso e trocado', () => {
  const T = 1_000_000;
  const dup = anomalias([
    { mac: 'a', ip: '192.168.1.5', confiavel: true, online: true, primeiro: 0 },
    { mac: 'b', ip: '192.168.1.5', confiavel: true, online: true, primeiro: 0 },
  ], T);
  assert.equal(dup.length, 1);
  assert.equal(dup[0].tipo, 'ip-duplicado');
  assert.deepEqual(dup[0].macs, ['a', 'b']);
  const falso = anomalias([
    { mac: 'r', ip: '192.168.1.1', papel: 'roteador', online: true, primeiro: 0 },
    { mac: 'x', ip: '192.168.1.1', confiavel: true, online: true, primeiro: 0 },
  ], T, { gateway: '192.168.1.1' });
  assert.equal(falso.length, 1, 'não repete como "roteador mudou"');
  assert.equal(falso[0].tipo, 'roteador-duplicado');
  const trocado = anomalias([{ mac: 'n', ip: '192.168.1.1', confiavel: true, online: true, primeiro: 0 }], T, { gateway: '192.168.1.1' });
  assert.equal(trocado[0].tipo, 'roteador-novo');
});

test('anomalias: novos, muitos novos e desconhecido há muito tempo, do mais grave ao mais leve', () => {
  const T = 1_000_000;
  const um = anomalias([
    { mac: 'n', ip: '10.0.0.7', online: true, primeiro: T - 3 * 3600 },
    { mac: 'v', ip: '10.0.0.8', online: true, primeiro: T - 5 * 86400, desde: T - 20 * 3600 },
    { mac: 'c', ip: '10.0.0.9', online: true, primeiro: T - 5 * 86400, desde: T - 20 * 3600, confiavel: true },
    { mac: 'd', ip: '10.0.0.10', online: true, primeiro: 0 },
    { mac: 'd2', ip: '10.0.0.10', online: true, primeiro: 0 },
  ], T);
  assert.deepEqual(um.map((a) => a.tipo), ['ip-duplicado', 'novo', 'desconhecido-longo']);
  assert.match(um[1].detalhe, /há 3 h/);
  const muitos = anomalias(Array.from({ length: 6 }, (_, i) => ({ mac: `m${i}`, ip: `10.0.0.${20 + i}`, online: true, primeiro: T - 60 })), T);
  assert.deepEqual(muitos.map((a) => a.tipo), ['muitos-novos'], 'um aviso só, não seis');
  assert.equal(muitos[0].macs.length, 6);
});
