import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCallUrl, iceServers, forMe, yields, fmtDuration } from '../../src/js/communication/tavola-core.js';

test('endereços de chamada', () => {
  assert.deepEqual(parseCallUrl('tavola:abc123'), { kind: 'tavola', id: 'abc123' });
  assert.equal(parseCallUrl('https://meet.google.com/abc-defg-hij').provider, 'Google Meet');
  assert.equal(parseCallUrl('https://us02web.zoom.us/j/1?pwd=x').provider, 'Zoom');
  assert.equal(parseCallUrl('https://teams.microsoft.com/l/meetup-join/x').provider, 'Microsoft Teams');
  assert.equal(parseCallUrl('https://meet.jit.si/x'), null);
  assert.equal(parseCallUrl('http://meet.google.com/x'), null);
  assert.equal(parseCallUrl('https://zoom.us.evil.com/j/1'), null);
  assert.equal(parseCallUrl('tavola:../x'), null);
});

test('STUN opcional', () => {
  assert.deepEqual(iceServers(''), []);
  assert.deepEqual(iceServers('stun:stun.exemplo.org:3478'), [{ urls: 'stun:stun.exemplo.org:3478' }]);
  assert.deepEqual(iceServers('turn:x'), []);
});

test('sinais e colisão', () => {
  const sig = { call: 'c1', kind: 'offer', to: 'npub1b' };
  assert.ok(forMe('npub1b', 'c1', 'npub1a', sig));
  assert.ok(!forMe('npub1c', 'c1', 'npub1a', sig), 'endereçado a outra pessoa');
  assert.ok(!forMe('npub1b', 'c2', 'npub1a', sig), 'outra chamada');
  assert.ok(!forMe('npub1a', 'c1', 'npub1a', { ...sig, to: '' }), 'o próprio sinal');
  assert.notEqual(yields('npub1a', 'npub1b'), yields('npub1b', 'npub1a'), 'só um lado cede');
  assert.equal(fmtDuration(65), '1:05');
  assert.equal(fmtDuration(3725), '1:02:05');
});
