import test from 'node:test';
import assert from 'node:assert/strict';
import { TOPICOS, itensApps, buscar, progresso, DESCRICAO, semAcento } from '../../src/js/help/guia-core.js';

test('guia: tópicos completos, ids únicos e itens com título', () => {
  const ids = TOPICOS.map((t) => t.id);
  assert.deepEqual(ids, ['comecar', 'janelas', 'atalhos', 'privacidade', 'apps', 'limites']);
  for (const tp of TOPICOS) for (const it of tp.itens) assert.ok(it.t && typeof it.texto === 'string', `${tp.id}: item sem título`);
  assert.ok(TOPICOS.find((t) => t.id === 'atalhos').itens.every((i) => i.kbd), 'todo atalho tem tecla');
});

test('guia: apps em ordem alfabética, sem o próprio Guia, com descrição', () => {
  const apps = { notes: { title: 'Notas' }, browser: { title: 'Avalon' }, help: { title: 'Guia' }, novo: { title: 'Ábaco' } };
  const l = itensApps(apps);
  assert.deepEqual(l.map((i) => i.t), ['Ábaco', 'Avalon', 'Notas']);
  assert.equal(l[1].texto, DESCRICAO.browser);
  assert.equal(l[0].texto, ''); assert.deepEqual(l[2].abrir, { app: 'notes' });
});

test('guia: busca sem acento, todas as palavras, só tópicos com resultado', () => {
  assert.equal(semAcento('Mesás É'), 'mesas e');
  assert.equal(buscar(TOPICOS, '  '), TOPICOS);
  const r = buscar(TOPICOS, 'cofre senha');
  assert.ok(r.length >= 1 && r.every((tp) => tp.itens.length));
  assert.ok(r.flatMap((tp) => tp.itens).some((i) => i.id === 'cofre'));
  assert.ok(buscar(TOPICOS, '⇧⇧').flatMap((tp) => tp.itens).some((i) => /Visão geral/.test(i.t)));
  assert.ok(buscar(TOPICOS, 'atalhos').some((tp) => tp.id === 'atalhos' && tp.itens.length === TOPICOS.find((t) => t.id === 'atalhos').itens.length), 'o título do tópico também conta');
  assert.deepEqual(buscar(TOPICOS, 'xyzzy'), []);
});

test('guia: progresso conta só os passos conferíveis', () => {
  const it = TOPICOS[0].itens;
  assert.deepEqual(progresso(it, new Set()), { feitos: 0, total: 2 });
  assert.deepEqual(progresso(it, new Set(['senha', 'tema'])), { feitos: 1, total: 2 });
});
