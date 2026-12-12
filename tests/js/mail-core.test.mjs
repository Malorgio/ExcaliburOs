import test from 'node:test';
import assert from 'node:assert/strict';
import { provedorDe, emailValido } from '../../src/js/communication/mail-core.js';

test('provedor pelo endereço', () => {
  assert.equal(provedorDe(' Ana@Gmail.com '), 'gmail');
  assert.equal(provedorDe('ana@me.com'), 'icloud');
  assert.equal(provedorDe('ana@yahoo.com.br'), 'yahoo');
  assert.equal(provedorDe('ana@hotmail.com'), 'microsoft');
  assert.equal(provedorDe('ana@gmail.com.evil.com'), null);
  assert.equal(provedorDe('ana@empresa.com.br'), null);
  assert.equal(provedorDe('ana'), null);
});
test('endereço válido', () => {
  assert.ok(emailValido('ana.b+c@empresa.com.br'));
  for (const e of ['', 'ana', 'ana@', 'ana@x', 'a b@x.com', 'a"b@x.com']) assert.ok(!emailValido(e), e);
});
