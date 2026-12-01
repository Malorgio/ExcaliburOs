import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkDateTime, matchPeople, parseArgs, agentPrompt, clip } from '../../src/js/ai/nova-core.js';

test('datas que a Nova manda para a Agenda', () => {
  assert.equal(checkDateTime('2026-12-01T10:00'), '2026-12-01T10:00');
  assert.equal(checkDateTime('2026-12-01 09:30'), '2026-12-01T09:30');
  assert.equal(checkDateTime('2026-12-01'), '2026-12-01');
  assert.throws(() => checkDateTime('amanhã'));
  assert.throws(() => checkDateTime('2026-02-30'));
  assert.throws(() => checkDateTime('2026-12-01T25:00'));
});

test('contatos: exato primeiro, sem acento, por final do telefone', () => {
  const ppl = [{ name: 'Ana Souza', phone: '+5531988887777' }, { name: 'Mariana Lima', phone: '' }, { name: 'João Ana', phone: '' }, { name: 'Ana', phone: '+5511900001111', email: 'ana@x.com' }];
  assert.deepEqual(matchPeople(ppl, 'ana').map((p) => p.name), ['Ana', 'Ana Souza', 'João Ana', 'Mariana Lima']);
  assert.equal(matchPeople(ppl, 'joao')[0].name, 'João Ana');
  assert.equal(matchPeople(ppl, '7777')[0].name, 'Ana Souza');
  assert.deepEqual(matchPeople(ppl, ''), []);
});

test('argumentos e prompt', () => {
  assert.deepEqual(parseArgs('{"a":1}'), { a: 1 });
  assert.deepEqual(parseArgs('```json\n{"a":2}\n```'), { a: 2 });
  assert.deepEqual(parseArgs({ b: 3 }), { b: 3 });
  assert.deepEqual(parseArgs(''), {});
  assert.throws(() => parseArgs('{quebrado'));
  const p = agentPrompt({ now: new Date(2026, 10, 30, 14, 5), user: 'Felipe', focused: 'Agenda', windows: ['Agenda', 'Notas'] });
  assert.match(p, /segunda-feira, 2026-11-30 14:05/);
  assert.match(p, /Felipe/);
  assert.match(p, /Agenda/);
  assert.match(p, /amanhã = terça-feira 2026-12-01/);
  assert.match(p, /; segunda-feira 2026-12-07/);
  assert.equal(clip('abcdef', 3), 'abc…');
});
