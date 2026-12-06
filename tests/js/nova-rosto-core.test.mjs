import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reacao, rostoPara, tempoFala, EXPRESSOES, PISCA, olharPara, cocegas, FIM_COCEGAS } from '../../src/js/ai/nova-rosto-core.js';
import { ARTE } from '../../src/js/ai/nova-rosto-arte.js';

test('reação ao texto do pedido ou da busca', () => {
  assert.equal(reacao('Meu cachorro morreu hoje'), 'chorando');
  assert.equal(reacao('obrigado, Nova!'), 'apaixonada');
  assert.equal(reacao('kkkkk essa foi boa'), 'rindo');
  assert.equal(reacao('que droga, travou de novo'), 'marota');
  assert.equal(reacao('Uau, sério?!'), 'surpresa');
  assert.equal(reacao('vamos jogar xadrez'), 'lingua');
  assert.equal(reacao('Bom dia'), 'feliz');
  assert.equal(reacao('abra a agenda de amanhã'), null);
  assert.equal(reacao(''), null);
  assert.equal(reacao('noite'), null, 'palavra inteira: "oi" dentro de "noite" não conta');
  assert.equal(reacao('PARABÉNS pelo aniversário'), 'apaixonada', 'sem acento e sem caixa');
});

test('fases da conversa', () => {
  assert.deepEqual(rostoPara('pensando'), { expressao: 'neutra', anim: 'pensando' });
  assert.deepEqual(rostoPara('digitando', { pedido: 'oi' }), { expressao: 'feliz', anim: '' });
  assert.deepEqual(rostoPara('digitando', { pedido: 'liste meus arquivos' }), { expressao: 'neutra', anim: '' });
  assert.equal(rostoPara('falando', { pedido: 'que pena' }).expressao, 'chorando');
  assert.equal(rostoPara('falando', { pedido: 'ok' }).anim, 'falando');
  assert.equal(rostoPara('pronta', { pedido: 'liste', resposta: 'Pronto, deu certo!' }).expressao, 'feliz');
  assert.equal(rostoPara('pronta', {}).expressao, 'sorriso');
  assert.equal(rostoPara('erro').expressao, 'surpresa');
  assert.equal(tempoFala(''), 800);
  assert.equal(tempoFala('x'.repeat(1000)), 6000);
});

test('arte: toda expressão tem os dois olhos e a boca', () => {
  for (const k of Object.keys(EXPRESSOES)) {
    const f = ARTE.faces[k];
    assert.ok(f && f.e.length && f.d.length && f.b.length, k);
    for (const [d, tipo] of [...f.e, ...f.d, ...f.b]) { assert.match(d, /^M[-\d. MLCZ]+$/); assert.ok(tipo === 'f' || tipo === 's'); }
  }
  for (const k of PISCA) assert.ok(EXPRESSOES[k]);
  assert.ok(ARTE.base.length >= 6 && ARTE.base.every(([, cor]) => /^#[0-9a-f]{6}$/.test(cor)));
});

test('olhar segue o ponteiro com comprimento até 1', () => {
  assert.deepEqual(olharPara(0, 0), { gx: 0, gy: 0 });
  assert.deepEqual(olharPara(180, 0), { gx: 0.5, gy: 0 }); // perto: proporcional
  assert.deepEqual(olharPara(-3600, 0), { gx: -1, gy: 0 }); // longe: no máximo
  const { gx, gy } = olharPara(3000, 4000);
  assert.ok(Math.abs(Math.hypot(gx, gy) - 1) < 0.01 && gx > 0 && gy > 0);
});

test('cócegas: ri, brinca e pede trégua; expressões existem na arte', () => {
  assert.equal(cocegas(1).expressao, 'rindo');
  assert.equal(cocegas(4).expressao, 'lingua');
  assert.equal(cocegas(9).expressao, 'marota');
  assert.ok(cocegas(2).forca > cocegas(1).forca && cocegas(9).forca <= 1);
  for (const n of [1, 4, 9]) assert.ok(ARTE.faces[cocegas(n).expressao]);
  assert.ok(FIM_COCEGAS >= 800 && FIM_COCEGAS <= 3000);
});
