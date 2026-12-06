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

test('Nova executiva: prompt honesto, frase de ativação e relatório com o estado real (decisão #137)', async () => {
  const { agentPrompt, ativacao, relatorioModoTotal } = await import('../../src/js/ai/nova-core.js');
  const p = agentPrompt({ now: new Date(2026, 11, 6, 9, 0), modoTotal: true });
  assert.match(p, /agente executiva/); assert.match(p, /nunca lê o Cofre/); assert.match(p, /Nunca diga que uma mensagem/);
  assert.match(p, /Missão executada/); assert.match(p, /Modo total de acesso ligado/);
  assert.doesNotMatch(agentPrompt({}), /Modo total/);
  assert.equal(ativacao('Ativar modo total de acesso para a Nova no Excalibur.'), 'ligar');
  assert.equal(ativacao('nova, ativa o modo total'), 'ligar');
  assert.equal(ativacao('Desativar modo total'), 'desligar');
  assert.equal(ativacao('como ativar o modo total?'), null);
  assert.equal(ativacao('ativar modo total de acesso e apagar tudo'), null);
  const sem = relatorioModoTotal({ ligar: true, ferramentas: 50, apps: 34, elo: { ligado: false, pareado: null } });
  assert.match(sem, /50 ferramentas/); assert.match(sem, /nenhum celular pareado/); assert.doesNotMatch(sem, /sincronizad/);
  assert.match(sem, /Cofre fica fora/); assert.match(sem, /primeira missão\?$/);
  const com = relatorioModoTotal({ ligar: true, ferramentas: 50, apps: 34, modelo: 'qwen3.5:4b', elo: { ligado: true, pareado: { nome: 'iPhone' } } });
  assert.match(com, /pareado com iPhone, ponte ligada/); assert.match(com, /qwen3\.5:4b/); assert.match(com, /fotos, ligações e SMS do celular ainda não/);
  assert.match(relatorioModoTotal({ ligar: true, elo: null }), /indisponível/);
  assert.match(relatorioModoTotal({ ligar: false }), /desligado/);
});
