import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escolher, simples, ferramentas, bilhoes } from '../../src/js/ai/nova-modelos.js';

const L = ['qwen3:4b', 'qwen2.5:0.5b', 'qwen2.5:7b', 'qwen3.5:4b'];

test('conversa curta vai para o menor; o resto, para o que age nos apps', () => {
  for (const t of ['Oi, tudo bem?', 'Obrigado!', 'Quem é você?', 'Bom dia, Nova']) { assert.ok(simples(t), t); assert.equal(escolher(L, t), 'qwen2.5:0.5b', t); }
  for (const t of ['Oi, marca dentista amanhã', 'Me lembra de ligar', 'Qual é a capital da França?', 'ok, pode apagar', '']) { assert.ok(!simples(t), t); assert.equal(escolher(L, t), 'qwen3.5:4b', t); }
  assert.equal(escolher(L, 'oi', { contexto: true }), 'qwen3.5:4b');
  assert.equal(escolher(['qwen2.5:0.5b'], 'marca dentista'), 'qwen2.5:0.5b');
  assert.equal(escolher([], 'oi'), '');
  assert.equal(bilhoes('qwen2.5:0.5b'), 0.5);
});

test('só vão as ferramentas do assunto, contando o que veio antes', () => {
  assert.ok(ferramentas('Marque dentista amanhã às 10h').has('create_event'));
  assert.ok(ferramentas('Gastei 45 reais no almoço').has('add_transaction'));
  assert.ok(!ferramentas('Gastei 45 reais no almoço').has('write_file'));
  assert.ok(ferramentas('muda para as 11', ['marca reunião sexta']).has('update_event'));
  assert.ok(ferramentas('Como foi a campanha de Natal?').has('mk_metrics'));
  assert.ok(ferramentas('crie um segmento de leads de eventos').has('mk_segment_create'));
  assert.ok(ferramentas('capital da França').size < 12);
});
