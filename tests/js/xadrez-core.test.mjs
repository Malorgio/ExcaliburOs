import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FEN_INICIAL, nomeCasa, lerCasa, lerFen, material, pares, fmtRelogio, novoRelogio, iniciar, apertar, conferir, restante,
  barraAvaliacao, textoAvaliacao, centro, casaNoPonto, seta, formaPossivel, ehPromocao, conferirProblema,
} from '../../src/js/games/xadrez-core.js';

test('casas e FEN', () => {
  assert.equal(nomeCasa(0), 'a1'); assert.equal(nomeCasa(63), 'h8'); assert.equal(lerCasa('e4'), 28); assert.equal(lerCasa('z9'), -1);
  const f = lerFen(FEN_INICIAL);
  assert.equal(f.casas[4], 'K'); assert.equal(f.casas[60], 'k'); assert.equal(f.casas[27], null); assert.equal(f.vez, 'w');
  assert.equal(lerFen('8/8/8 w - - 0 1'), null);
  assert.equal(lerFen('rnbqkbnr/pppppppp/9/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'), null);
});

test('material e capturas', () => {
  const m = material(lerFen('4k3/8/8/8/8/8/8/R3K3 w - - 0 1').casas);
  assert.equal(m.brancas, 5); assert.equal(m.pretas, 0);
  assert.equal(m.capturadasPorBrancas.length, 15);
  assert.ok(m.capturadasPorPretas.includes('q'));
});

test('pares de lances, inclusive começando com as pretas', () => {
  assert.deepEqual(pares(['e4', 'e5', 'Nf3']).map((p) => [p.n, p.w?.san, p.b?.san]), [[1, 'e4', 'e5'], [2, 'Nf3', undefined]]);
  const p = pares(['Kd7', 'Ra7+'], 30, true);
  assert.equal(p[0].w, null); assert.equal(p[0].b.ply, 1); assert.equal(p[1].n, 31); assert.equal(p[1].w.san, 'Ra7+');
});

test('relógio com incremento e bandeira', () => {
  assert.equal(fmtRelogio(303000), '5:03'); assert.equal(fmtRelogio(9400), '0:09.4'); assert.equal(fmtRelogio(3725000), '1:02:05');
  let r = novoRelogio(1, 2, 0);
  r = iniciar(r, 'w', 1000);
  assert.equal(restante(r, 'w', 11000), 50000);
  r = apertar(r, 'w', 11000); // gastou 10 s, ganha 2 s
  assert.equal(r.w, 52000); assert.equal(r.vez, 'b');
  assert.equal(conferir(r, 11000 + 59000).acabou, null);
  const caiu = conferir(r, 11000 + 61000);
  assert.equal(caiu.acabou, 'b'); assert.equal(caiu.b, 0);
  assert.equal(apertar(iniciar(novoRelogio(1, 0, 0), 'w', 0), 'w', 70000).acabou, 'w');
});

test('barra de avaliação', () => {
  assert.equal(barraAvaliacao(0, null), 50);
  assert.ok(barraAvaliacao(300, null) > 70 && barraAvaliacao(-300, null) < 30);
  assert.equal(barraAvaliacao(null, 3), 100); assert.equal(barraAvaliacao(null, -2), 0);
  assert.equal(textoAvaliacao(-150, null), '−1.5'); assert.equal(textoAvaliacao(null, 4), 'M4'); assert.equal(textoAvaliacao(null, -1), '−M1');
});

test('geometria: centro, casa no ponto e seta, com tabuleiro virado', () => {
  assert.deepEqual(centro(0, 'w'), { x: 0.5, y: 7.5 }); assert.deepEqual(centro(0, 'b'), { x: 7.5, y: 0.5 });
  assert.equal(casaNoPonto(0.01, 0.99, 'w'), 0); assert.equal(casaNoPonto(0.01, 0.99, 'b'), 63); assert.equal(casaNoPonto(1.2, 0.5), -1);
  const s = seta(lerCasa('e2'), lerCasa('e4'));
  assert.ok(Math.abs(s.x1 - 4.5) < 1e-9 && s.y1 < 6.5 && s.y2 > 4.5);
});

test('forma do premove e promoção', () => {
  assert.ok(formaPossivel('N', lerCasa('g1'), lerCasa('f3')));
  assert.ok(!formaPossivel('N', lerCasa('g1'), lerCasa('g3')));
  assert.ok(formaPossivel('P', lerCasa('e2'), lerCasa('e4')) && !formaPossivel('P', lerCasa('e3'), lerCasa('e5')));
  assert.ok(formaPossivel('p', lerCasa('d7'), lerCasa('e6')) && !formaPossivel('p', lerCasa('d7'), lerCasa('d8')));
  assert.ok(formaPossivel('K', lerCasa('e1'), lerCasa('g1')));
  assert.ok(ehPromocao('P', lerCasa('a8')) && ehPromocao('p', lerCasa('h1')) && !ehPromocao('N', lerCasa('a8')));
});

test('problema: confere a solução e aceita outro mate no último lance', () => {
  const sol = ['e2e4', 'e7e5', 'd1h5'];
  assert.deepEqual(conferirProblema(sol, [], 'e2e4'), { ok: true, resposta: 'e7e5', fim: false });
  assert.equal(conferirProblema(sol, [], 'd2d4').ok, false);
  assert.deepEqual(conferirProblema(sol, ['e2e4', 'e7e5'], 'd1h5'), { ok: true, resposta: null, fim: true });
  assert.equal(conferirProblema(sol, ['e2e4', 'e7e5'], 'f1c4', true).ok, true);
});

test('nome do nível cobre de 1 a 20 sem buraco', async () => {
  const { nomeNivel } = await import('../../src/js/games/xadrez-core.js');
  assert.deepEqual([1, 4, 8, 13, 17, 20].map(nomeNivel), ['Iniciante', 'Casual', 'Intermediário', 'Avançado', 'Muito forte', 'Força máxima']);
});
