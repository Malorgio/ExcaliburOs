// Versão do sistema (decisão #208): funções puras de tools/versao-sistema.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daTag, proxima, cargoToml, cargoLock, lerTauri, tauriConf, versoesMd, notaDe } from '../../tools/versao-sistema.mjs';

test('daTag aceita vX.Y.Z e X.Y.Z', () => {
  assert.equal(daTag('v0.1.2'), '0.1.2');
  assert.equal(daTag('1.0.0'), '1.0.0');
  assert.equal(daTag('v1.0'), null);
  assert.equal(daTag(''), null);
});

test('proxima por nível ou número maior', () => {
  assert.equal(proxima('0.1.0', 'patch'), '0.1.1');
  assert.equal(proxima('0.1.0', 'minor'), '0.2.0');
  assert.equal(proxima('0.1.0', '0.3.0'), '0.3.0');
  assert.throws(() => proxima('0.2.0', '0.1.9'));
  assert.throws(() => proxima('0.2.0', '0.2.0'));
});

test('cargoToml troca só a versão do [package]', () => {
  const t = '[package]\nname = "excalibur"\nversion = "0.1.0"\n\n[dependencies]\nserde = { version = "1.0" }\n';
  const r = cargoToml(t, '0.2.0');
  assert.match(r, /^version = "0\.2\.0"$/m);
  assert.match(r, /serde = \{ version = "1\.0" \}/);
});

test('cargoLock troca só os pacotes pedidos', () => {
  const t = '[[package]]\nname = "excalibur"\nversion = "0.1.0"\n\n[[package]]\nname = "serde"\nversion = "1.0.0"\n';
  const r = cargoLock(t, ['excalibur'], '0.1.1');
  assert.match(r, /name = "excalibur"\nversion = "0\.1\.1"/);
  assert.match(r, /name = "serde"\nversion = "1\.0\.0"/);
});

test('tauriConf preserva a formatação', () => {
  const t = '{\n  "productName": "Excalibur",\n  "version": "0.1.0",\n  "x": 1\n}\n';
  const r = tauriConf(t, '0.1.1');
  assert.equal(lerTauri(r), '0.1.1');
  assert.equal(r, t.replace('0.1.0', '0.1.1'));
});

test('versoesMd põe a entrada nova no topo e notaDe lê de volta', () => {
  const base = '# Versões\n\nTexto.\n\n## 0.1.0 · 2026-12-11\n\n- Primeira.\n';
  const r = versoesMd(base, '0.1.1', '2026-12-12', 'Correções.');
  assert.ok(r.indexOf('## 0.1.1') < r.indexOf('## 0.1.0'));
  assert.equal(notaDe(r, '0.1.1'), '- Correções.');
  assert.equal(notaDe(r, '0.1.0'), '- Primeira.');
  assert.equal(notaDe(r, '9.9.9'), null);
  assert.match(versoesMd('', '0.1.0', '2026-12-11', 'x'), /^# Versões do Excalibur OS/);
});
