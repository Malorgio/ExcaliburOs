import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropIndex, parseDue, dueState, fmtDue, initials, matchCard, filterActive, progress, since } from '../../src/js/workspace/fluxo-core.js';

test('soltar entre cartões calcula a posição pela altura', () => {
  const mids = [100, 160, 220]; // centros verticais dos cartões
  assert.equal(dropIndex(mids, 50), 0, 'acima do primeiro');
  assert.equal(dropIndex(mids, 130), 1, 'entre o 1º e o 2º');
  assert.equal(dropIndex(mids, 300), 3, 'abaixo do último = fim');
  assert.equal(dropIndex([], 10), 0, 'lista vazia');
});

test('datas de entrega: estado e texto como no Trello', () => {
  const now = new Date(2026, 11, 10, 12, 0);
  assert.equal(parseDue('2026-12-10').getHours(), 23, 'só data = fim do dia');
  assert.equal(parseDue('31/12/2026'), null);
  assert.equal(dueState('2026-12-09', false, now), 'overdue');
  assert.equal(dueState('2026-12-10T18:00', false, now), 'soon');
  assert.equal(dueState('2026-12-20', false, now), '');
  assert.equal(dueState('2026-12-09', true, now), 'complete');
  assert.equal(dueState('', false, now), '');
  assert.equal(fmtDue('2026-12-31T18:00', now), '31 de dez, 18:00');
  assert.equal(fmtDue('2027-01-05', now), '5 de jan de 2027');
});

test('filtro de cartões: texto, etiquetas (OU), membros, sem etiqueta e prazos', () => {
  const now = new Date(2026, 11, 10, 12, 0);
  const a = { title: 'Lançar site', notes: 'deploy', labels: [1], members: [7], due: '2026-12-09', done: false };
  const b = { title: 'Ícones', notes: '', labels: [], members: [], due: '', done: false };
  assert.ok(matchCard(a, { text: 'DEPLOY' }, now));
  assert.ok(!matchCard(b, { text: 'deploy' }, now));
  assert.ok(matchCard(a, { labels: [2, 1] }, now) && !matchCard(b, { labels: [1] }, now));
  assert.ok(matchCard(b, { noLabels: true }, now) && !matchCard(a, { noLabels: true }, now));
  assert.ok(matchCard(a, { members: new Set([7]) }, now));
  assert.ok(matchCard(a, { due: 'overdue' }, now) && matchCard(b, { due: 'none' }, now) && !matchCard(a, { due: 'none' }, now));
  assert.ok(!matchCard(a, { text: 'site', labels: [9] }, now), 'critérios diferentes se somam');
  assert.ok(!filterActive({ text: '  ', labels: [] }) && filterActive({ due: 'soon' }));
});

test('avatares, progresso e tempo relativo', () => {
  assert.equal(initials('Ana Maria Souza'), 'AS');
  assert.equal(initials('felipe'), 'F');
  assert.equal(progress([]), 0);
  assert.equal(progress([{ done: true }, { done: false }, { done: false }]), 33);
  const now = new Date(2026, 11, 10, 12, 0).getTime();
  assert.equal(since(now / 1000 - 10, now), 'agora mesmo');
  assert.equal(since(now / 1000 - 300, now), 'há 5 minutos');
  assert.match(since(new Date(2026, 11, 9, 14, 2).getTime() / 1000, now), /^ontem às 14:02$/);
});

import { fundo } from '../../src/js/workspace/fluxo-core.js';
test('fundo do quadro: cor, imagem da galeria e nada de caminho arbitrário', () => {
  assert.deepEqual(fundo(''), { cls: '', url: '' });
  assert.deepEqual(fundo('azul'), { cls: 'fx-c-azul', url: '' });
  assert.deepEqual(fundo('img:floresta'), { cls: 'fx-img', url: 'assets/wallpapers/floresta.svg' });
  assert.deepEqual(fundo('img:../x'), { cls: '', url: '' });
  assert.equal(fundo('img:a.svg').url, '');
  assert.equal(fundo('img:x)"').url, '');
});

import { resumoPessoas, situacao, estadoSinc, chegaram, avisoFim } from '../../src/js/workspace/fluxo-core.js';
const eu = { name: 'Ana', me: true, online: true, viewing: true };
const p = (name, online, viewing) => ({ name, me: false, online, viewing });
test('quadro compartilhado: quem está vendo, em uma frase', () => {
  assert.equal(resumoPessoas([eu]), 'Só você está no servidor por enquanto.');
  assert.equal(resumoPessoas(undefined), 'Só você está no servidor por enquanto.');
  assert.equal(resumoPessoas([eu, p('Bruno', true, true)]), 'Bruno está vendo agora.');
  assert.equal(resumoPessoas([eu, p('Bruno', true, true), p('Caio', true, true), p('Duda', true, true)]), 'Bruno, Caio e Duda estão vendo agora.');
  assert.equal(resumoPessoas([eu, ...['A', 'B', 'C', 'D'].map((n) => p(n, true, true))]), '4 pessoas estão vendo agora.');
  assert.equal(resumoPessoas([eu, p('Bruno', true, false)]), '1 pessoa online, ninguém mais vendo este quadro.');
  assert.equal(resumoPessoas([eu, p('Bruno', false, false)]), 'Ninguém mais online agora.');
  assert.deepEqual([eu, p('B', true, true), p('C', true, false), p('D', false, false)].map(situacao), ['você', 'vendo agora', 'online', '']);
});

test('quadro compartilhado: estado da rede sem prometer o que não há', () => {
  assert.equal(estadoSinc({ active: true, erro: '' }).tipo, 'ligada');
  assert.equal(estadoSinc({ active: false, erro: 'Para conversar pela rede local, desbloqueie o Cofre: as chaves do Arauto ficam lá.' }).tipo, 'cofre');
  assert.equal(estadoSinc({ active: false, erro: '' }).tipo, 'parada');
  assert.equal(estadoSinc(null).tipo, 'parada');
});

test('quadro compartilhado: só avisa dos quadros de outras pessoas que acabaram de chegar', () => {
  const q = (id, share) => ({ id, share });
  const antes = [q(1, null), q(2, { id: 'a', mine: false })];
  const depois = [...antes, q(3, { id: 'b', mine: false }), q(4, { id: 'c', mine: true }), q(5, null)];
  assert.deepEqual(chegaram(antes, depois).map((b) => b.id), [3]);
  assert.deepEqual(chegaram(null, antes).map((b) => b.id), [2]);
  assert.deepEqual(chegaram(depois, antes), []);
});

test('quadro compartilhado: a confirmação diz o que acontece com a cópia dos outros', () => {
  const meu = { mine: true, server_name: 'Equipe', owner_name: 'Ana' }, dele = { ...meu, mine: false };
  assert.equal(avisoFim(null, true), '');
  assert.match(avisoFim(meu), /Quem já recebeu fica com uma cópia/);
  assert.match(avisoFim(meu, true), /Quem já recebeu fica com uma cópia/);
  assert.match(avisoFim(dele), /cópia fica neste computador/);
  assert.match(avisoFim(dele, true), /sai do quadro de Ana.*outras pessoas ele continua/);
});
