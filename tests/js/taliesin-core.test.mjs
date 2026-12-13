import * as core from '../../src/js/media/taliesin-core.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tipoMidia, fmtTempo, lerTempo, paraVtt, legendasPara, proximo, embaralhar, limitarVelocidade, filtroVideo, nomeArquivo } from '../../src/js/media/taliesin-core.js';

test('tipos: só o que o WebKit toca é marcado como toca', () => {
  assert.deepEqual(tipoMidia('/a/Filme.MP4'), { kind: 'video', toca: true });
  assert.deepEqual(tipoMidia('x.flac'), { kind: 'audio', toca: true });
  assert.deepEqual(tipoMidia('x.mkv'), { kind: 'video', toca: false });
  assert.deepEqual(tipoMidia('x.opus'), { kind: 'audio', toca: false });
  assert.deepEqual(tipoMidia('x.txt'), { kind: null, toca: false });
  assert.equal(nomeArquivo('/a/b/c.mp3'), 'c.mp3');
});

test('tempo', () => {
  assert.equal(fmtTempo(5), '0:05');
  assert.equal(fmtTempo(125.9), '2:05');
  assert.equal(fmtTempo(3725), '1:02:05');
  assert.equal(fmtTempo(NaN), '0:00');
  assert.equal(lerTempo('00:01:02,345'), 62.345);
  assert.equal(lerTempo('0:00:01.5'), 1.5);
  assert.equal(lerTempo('lixo'), null);
});

test('SRT → VTT com atraso, sem tags perigosas e sem --> no texto', () => {
  const srt = '﻿1\r\n00:00:01,000 --> 00:00:02,500\r\n<font color="red">Olá</font> <i>mundo</i>\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nseta --> aqui\r\n';
  const v = paraVtt(srt, 'srt', 0.5);
  assert.match(v, /^WEBVTT\n\n1\n00:00:01\.500 --> 00:00:03\.000\nOlá <i>mundo<\/i>/);
  assert.ok(!v.includes('<font'));
  assert.match(v, /seta → aqui/);
  assert.match(paraVtt(srt, 'srt', -5), /^WEBVTT\n\n\n?$/, 'legendas que viram negativas somem');
});

test('ASS → VTT só com o texto', () => {
  const ass = '[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,{\\b1}Oi,{\\i1} tudo bem?\\Nlinha 2\n';
  assert.match(paraVtt(ass, 'ass'), /00:00:01\.000 --> 00:00:02\.000\nOi, tudo bem\?\nlinha 2/);
});

test('legendas da mesma pasta combinam com o vídeo, português primeiro', () => {
  const c = ['/v/Filme.en.srt', '/v/Filme.pt-BR.srt', '/v/Filme.srt', '/v/Outro.srt', '/v/Filme.txt'];
  assert.deepEqual(legendasPara('/v/Filme.mkv', c), ['/v/Filme.srt', '/v/Filme.pt-BR.srt', '/v/Filme.en.srt']);
});

test('fila: repetir, aleatório e anterior', () => {
  assert.equal(proximo(0, 3), 1);
  assert.equal(proximo(2, 3), null);
  assert.equal(proximo(2, 3, { repetir: 'todos' }), 0);
  assert.equal(proximo(1, 3, { repetir: 'um' }), 1);
  assert.equal(proximo(1, 3, { repetir: 'um', passo: -1 }), 0, 'anterior ignora repetir um');
  assert.equal(proximo(0, 3, { passo: -1 }), null);
  const ordem = embaralhar(5, 2, () => 0.3);
  assert.equal(ordem[0], 2);
  assert.deepEqual([...ordem].sort(), [0, 1, 2, 3, 4]);
  assert.equal(proximo(ordem[0], 5, { ordem }), ordem[1]);
});

test('velocidade e filtro de imagem com limites', () => {
  assert.equal(limitarVelocidade(8), 4);
  assert.equal(limitarVelocidade(0.1), 0.25);
  assert.equal(filtroVideo({ brilho: 120, contraste: 999, saturacao: -5, matiz: 30 }), 'brightness(120%) contrast(200%) saturate(0%) hue-rotate(30deg)');
});

import { janela, grade, duracaoFila, fmtLonga, mover, inserir, comum, alterados, itemFila, caminhoDeToque } from '../../src/js/media/taliesin-core.js';

test('lista virtual e grade', () => {
  assert.deepEqual(janela(0, 300, 30, 1000, 2), { ini: 0, fim: 12 });
  assert.deepEqual(janela(3000, 300, 30, 1000, 2), { ini: 98, fim: 112 });
  assert.deepEqual(janela(0, 300, 30, 0), { ini: 0, fim: 0 });
  assert.deepEqual(janela(29_000, 600, 30, 1000, 2), { ini: 964, fim: 989 });
  assert.deepEqual(janela(29_970, 600, 30, 1000, 2).fim, 1000);
  assert.deepEqual(grade(800, 150, 14), { cols: 4, larg: 189 });
  assert.equal(grade(100, 150).cols, 1);
});

test('duração da fila', () => {
  assert.deepEqual(duracaoFila([{ dur: 60 }, { dur: 0 }, { dur: 125.5 }]), { secs: 185.5, faltam: 1 });
  assert.equal(fmtLonga(7500), '2 h 05 min');
  assert.equal(fmtLonga(2880), '48 min');
  assert.equal(fmtLonga(35), '35 s');
  assert.equal(fmtLonga(0), '0 min');
});

test('mover na fila acompanha a faixa tocando', () => {
  const l = ['a', 'b', 'c', 'd'];
  assert.deepEqual(mover(l, 0, 3, 0), { lista: ['b', 'c', 'a', 'd'], atual: 2 }); // a vai para antes de d
  assert.deepEqual(mover(l, 3, 0, 1), { lista: ['d', 'a', 'b', 'c'], atual: 2 });
  assert.deepEqual(mover(l, 2, 0, 1), { lista: ['c', 'a', 'b', 'd'], atual: 2 });
  assert.deepEqual(mover(l, 0, 4, 2), { lista: ['b', 'c', 'd', 'a'], atual: 1 });
  assert.deepEqual(mover(l, 1, 1, 1), { lista: l, atual: 1 });
  assert.deepEqual(inserir(['a', 'b'], ['x', 'y'], 1, 1), { lista: ['a', 'x', 'y', 'b'], atual: 3 });
  assert.deepEqual(inserir(['a', 'b'], ['x'], 9, 0), { lista: ['a', 'b', 'x'], atual: 0 });
});

test('editor em lote: comum e alterados', () => {
  const itens = [{ album: 'Elis & Tom', year: 1974 }, { album: 'Elis & Tom', year: 1975 }];
  assert.equal(comum(itens, 'album'), 'Elis & Tom');
  assert.equal(comum(itens, 'year'), undefined);
  assert.deepEqual(alterados({ title: 'A', year: 1974, genre: '' }, { title: 'A ', year: '1975', genre: '' }), { year: '1975' });
});

test('itens de fila e caminho de toque', () => {
  assert.deepEqual(itemFila('/m/03 Faixa.mp3'), { path: '/m/03 Faixa.mp3', title: '03 Faixa', sub: '', dur: 0, kind: 'audio', cover: '' });
  const f = itemFila({ id: 7, path: '/f/x.mkv', kind: 'video', title: 'X', year: 2010, dur: 5400, cover: '', thumb: '/c/7.jpg', playable: 2 });
  assert.equal(f.sub, '2010'); assert.equal(f.cover, '/c/7.jpg');
  assert.equal(caminhoDeToque('/f/x.mkv', 2), 'remux');
  assert.equal(caminhoDeToque('/f/x.mkv', 0), 'nao');
  assert.equal(caminhoDeToque('/f/x.AVI', 0), 'avi');
  assert.equal(caminhoDeToque('/f/x.mp4', 1), 'toca');
  assert.equal(caminhoDeToque('/f/x.opus', 0), 'nao');
});

test('miniplayer: abre ao minimizar tocando e só se fecha sozinho quando abriu sozinho (#256)', () => {
  const b = { escondido: true, antes: false, tocando: true, aberto: false, sozinho: false, auto: true };
  assert.equal(core.decidirMini(b), 'abrir');
  assert.equal(core.decidirMini({ ...b, tocando: false }), '', 'pausado não abre');
  assert.equal(core.decidirMini({ ...b, auto: false }), '', 'desligado no menu');
  assert.equal(core.decidirMini({ ...b, antes: true }), '', 'fechado pela pessoa não volta');
  assert.equal(core.decidirMini({ ...b, escondido: false, antes: true, aberto: true, sozinho: true }), 'fechar');
  assert.equal(core.decidirMini({ ...b, escondido: false, antes: true, aberto: true, sozinho: false }), '', 'aberto pelo botão fica');
});
