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
