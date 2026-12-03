import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quando, duracao, iniciais, contagem, conversas } from '../../src/js/communication/elo-core.js';

test('formatos', () => {
  const agora = new Date(2026, 11, 2, 15, 0).getTime();
  assert.equal(quando(agora - 30_000, agora), 'agora');
  assert.equal(quando(agora - 5 * 60_000, agora), '5 min');
  assert.match(quando(agora - 3 * 3600_000, agora), /^12:00$/);
  assert.match(quando(agora - 24 * 3600_000, agora), /^ontem, /);
  assert.equal(duracao(0), ''); assert.equal(duracao(45), '45 s'); assert.equal(duracao(125), '2 min 5 s'); assert.equal(duracao(120), '2 min');
  assert.equal(iniciais('Ana Maria Souza'), 'AM'); assert.equal(iniciais(''), '?');
  assert.equal(contagem(agora + 119_500, agora), '2:00'); assert.equal(contagem(agora - 1, agora), '0:00');
});

test('conversas agrupadas, mais recente primeiro', () => {
  const c = conversas([
    { conversa: 'a', nome: 'Ana', de: '1', texto: 'oi', ts: 1 },
    { conversa: 'b', nome: '', de: '+55 2', texto: 'x', ts: 5 },
    { conversa: 'a', nome: '', de: '1', texto: 'tudo?', ts: 3, saida: true },
  ]);
  assert.deepEqual(c.map((x) => [x.conversa, x.nome, x.msgs.length, x.ultima.ts]), [['b', '+55 2', 1, 5], ['a', 'Ana', 2, 3]]);
  assert.equal(c[1].msgs[0].texto, 'oi');
});
