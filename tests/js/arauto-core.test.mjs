import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  esc, iniciais, nomeCanal, nomeDm, paraEnvio, paraEdicao, mencoesHtml, sugestoes, rotuloDia, agrupar, resumoFio, separarCanais,
} from '../../src/js/communication/arauto-core.js';

const ANA = 'a'.repeat(32), ANA_LIMA = 'b'.repeat(32), EU = 'c'.repeat(32);
const MEMBROS = [{ id: ANA, name: 'Ana' }, { id: ANA_LIMA, name: 'Ana Lima' }, { id: EU, name: 'Felipe', me: true }];

test('nome do canal igual ao do Rust: minúsculas, hífens, sem # e sem pontuação', () => {
  assert.equal(nomeCanal('  #Projeto Alfa!! '), 'projeto-alfa');
  assert.equal(nomeCanal('Diretoria   Geral'), 'diretoria-geral');
  assert.equal(nomeCanal('ação--rápida-'), 'ação-rápida');
  assert.equal(nomeCanal('!!!'), '');
  assert.equal(nomeCanal('x'.repeat(100)).length, 80);
});

test('iniciais e nome da DM', () => {
  assert.equal(iniciais('ana maria lima'), 'AL');
  assert.equal(iniciais(''), '?');
  assert.equal(nomeDm({ members: [ANA, EU] }, MEMBROS, EU), 'Ana');
  assert.equal(nomeDm({ members: [ANA, ANA_LIMA, EU] }, MEMBROS, EU), 'Ana, Ana Lima');
  assert.equal(nomeDm({ members: [EU] }, MEMBROS, EU), 'Você (anotações)');
});

test('menções: @Nome vira <@id> (nome mais longo primeiro) e volta para editar', () => {
  const t = paraEnvio('oi @Ana Lima e @ana, falem com @Felipe.', MEMBROS);
  assert.equal(t, `oi <@${ANA_LIMA}> e <@${ANA}>, falem com <@${EU}>.`);
  assert.equal(paraEnvio('email@Ana.com', MEMBROS), 'email@Ana.com', 'no meio da palavra não é menção');
  assert.equal(paraEnvio('@Anabela', MEMBROS), '@Anabela', 'só nome inteiro');
  assert.equal(paraEdicao(t, MEMBROS), 'oi @Ana Lima e @Ana, falem com @Felipe.');
});

test('menção no HTML já escapado: nome escapado e destaque quando sou eu', () => {
  const html = esc(`<@${EU}> e <@${'d'.repeat(32)}> <script>`);
  const out = mencoesHtml(html, [...MEMBROS, { id: 'd'.repeat(32), name: '<b>x</b>' }], EU);
  assert.ok(out.includes('<span class="ar-mencao eu">@Felipe</span>'));
  assert.ok(out.includes('@&lt;b&gt;x&lt;/b&gt;') && out.includes('&lt;script&gt;') && !out.includes('<script>'));
});

test('sugestões de @ enquanto digita', () => {
  const s = sugestoes('fala @an', 8, MEMBROS);
  assert.equal(s.inicio, 5);
  assert.deepEqual(s.lista.map((p) => p.name), ['Ana', 'Ana Lima']);
  assert.deepEqual(sugestoes('@li', 3, MEMBROS).lista.map((p) => p.name), ['Ana Lima'], 'acha pelo sobrenome');
  assert.equal(sugestoes('sem arroba', 10, MEMBROS), null);
  assert.equal(sugestoes('@zz', 3, MEMBROS), null);
  assert.equal(sugestoes('@Felipe ', 8, MEMBROS), null, 'nome completo e espaço: fecha');
});

test('dias e agrupamento como no Slack', () => {
  const agora = new Date(2026, 11, 8, 15, 0).getTime();
  assert.equal(rotuloDia(new Date(2026, 11, 8, 9).getTime(), agora), 'Hoje');
  assert.equal(rotuloDia(new Date(2026, 11, 7, 23).getTime(), agora), 'Ontem');
  assert.match(rotuloDia(new Date(2025, 0, 2).getTime(), agora), /2025/);
  const m = (id, author, h, min, extra = {}) => ({ id, author, ts: new Date(2026, 11, 8, h, min).getTime(), deleted: false, replies: 0, ...extra });
  const l = agrupar([m('1', 'a', 9, 0), m('2', 'a', 9, 3), m('3', 'a', 9, 9), m('4', 'b', 9, 10, { replies: 2 }), m('5', 'b', 9, 11)], agora);
  assert.deepEqual(l.map((x) => (x.tipo === 'dia' ? x.rotulo : `${x.m.id}${x.compacta ? 'c' : ''}`)), ['Hoje', '1', '2c', '3', '4', '5'], 'fio quebra o grupo');
  assert.equal(resumoFio({ replies: 1, last_reply: new Date(2026, 11, 8, 9, 30).getTime() }, agora), '1 resposta · última hoje às 09:30');
  assert.equal(resumoFio({ replies: 0 }), '');
});

test('canais da coluna: abertos em ordem, DMs à parte, arquivados à parte', () => {
  const c = separarCanais([
    { name: 'zeta', kind: 'public', archived: false }, { name: 'alfa', kind: 'private', archived: false },
    { name: '', kind: 'dm', archived: false }, { name: 'velho', kind: 'public', archived: true },
  ]);
  assert.deepEqual(c.canais.map((x) => x.name), ['alfa', 'zeta']);
  assert.equal(c.dms.length, 1);
  assert.deepEqual(c.arquivados.map((x) => x.name), ['velho']);
});
