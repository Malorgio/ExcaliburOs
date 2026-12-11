// Trava de tokens (decisão #186): regras de contagem e catraca de tools/check-tokens.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { medir, comparar } from '../../tools/check-tokens.mjs';

test('cor: hex e rgb/hsl à mão contam; var() e comentário não', () => {
  assert.equal(medir('a{color:#fff;background:rgba(0,0,0,.5);border-color:hsl(0 0% 50%)}').cor, 3);
  assert.equal(medir('/* #182 decisão */ a{color:var(--fg)}').cor, 0);
});

test('sombra: só elevação literal conta', () => {
  const css = `a{box-shadow:0 8px 24px rgba(0,0,0,.2)}
    b{box-shadow:var(--shadow-menu)} c{box-shadow:none} d{box-shadow:inset 0 -1px 0 var(--bd)}
    e{box-shadow:0 0 0 1px var(--bd)} f{box-shadow:var(--shadow-raise) !important} g{box-shadow:var(--x, 0 2px 4px #000)}`;
  assert.equal(medir(css).sombra, 2); // a e g (reserva literal)
});

test('fonte: fora da escala conta', () => {
  assert.equal(medir('a{font-size:11.5px} b{font-size:13px} c{font-size:var(--fs-sm)} d{font-size:15px !important} e{font-size:inherit}').fonte, 2);
});

test('tempo: duração literal em transition/animation conta; token não', () => {
  const css = 'a{transition:background .12s ease, color 120ms} b{transition:opacity var(--dur) var(--ease)} c{animation:x .2s 1s} d{transition-duration:80ms}';
  assert.equal(medir(css).tempo, 5);
});

test('catraca: piorar falha, arquivo novo começa em zero, melhorar não falha', () => {
  const base = { 'a.css': { cor: 2, sombra: 0, fonte: 1, tempo: 0 } };
  assert.deepEqual(comparar({ 'a.css': { cor: 2, sombra: 0, fonte: 1, tempo: 0 } }, base), { piorou: [], melhorou: 0 });
  assert.equal(comparar({ 'a.css': { cor: 3, sombra: 0, fonte: 1, tempo: 0 } }, base).piorou.length, 1);
  assert.equal(comparar({ 'b.css': { cor: 1, sombra: 0, fonte: 0, tempo: 0 } }, base).piorou.length, 1);
  assert.deepEqual(comparar({ 'a.css': { cor: 1, sombra: 0, fonte: 0, tempo: 0 } }, base), { piorou: [], melhorou: 2 });
});
