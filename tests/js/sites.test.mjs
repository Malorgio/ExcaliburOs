// Logos dos favoritos da Avalon: domínio certo, subdomínio, imitação e SVG estático.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOGOS, siteDe } from '../../src/js/workspace/sites.js';

test('logo pelo domínio e pelo subdomínio mais específico', () => {
  assert.equal(siteDe('google.com').logo, LOGOS.google);
  assert.equal(siteDe('mail.google.com').logo, LOGOS.gmail);
  assert.equal(siteDe('pt.wikipedia.org').logo, LOGOS.wikipedia);
  assert.equal(siteDe('AMAZON.com.br').logo, LOGOS.amazon);
});

test('domínio que imita outro não ganha o logo dele', () => {
  for (const h of ['google.com.golpe.net', 'meugoogle.com', 'netflix.com-login.io', '', undefined]) assert.equal(siteDe(h).logo, '', String(h));
});

test('todo logo é só um traçado estático', () => {
  for (const [k, v] of Object.entries(LOGOS)) assert.match(v, /^<path d="[MLHVCSQTAZ0-9e.,\s-]+"\/>$/i, k);
});
