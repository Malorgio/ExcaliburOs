import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POSICOES, areaDe, areaValida, nomeSaida, pastaDe, mover, paginasDe, planoPaginas, paginasMudaram, girar, tamanhoCm, formato, notaDe, resumoNota, escalaDe, emPx, degrau, paginaEm, paginaDigitada, moverPara, areaEm, areaEntre, semGiro, naTela } from '../../src/js/office/pdf-core.js';

test('áreas das 9 posições ficam dentro da página e nas margens', () => {
  for (const [id] of POSICOES) for (const tipo of ['nota', 'texto', 'realce', 'assinatura']) assert.ok(areaValida(areaDe(id, tipo)), `${id} ${tipo}`);
  const br = areaDe('br', 'assinatura');
  assert.equal(Math.round((br.x + br.w) * 100), 94, 'encostada na margem direita');
  assert.equal(Math.round((br.y + br.h) * 100), 94, 'e na de baixo');
  assert.deepEqual(areaDe('tl', 'nota'), { x: 0.06, y: 0.06, w: 0.05, h: 0.035 });
  assert.equal(areaDe('bc', 'texto').x, 0.29, 'centralizada');
  assert.throws(() => areaDe('zz', 'nota'));
  assert.throws(() => areaDe('tl', 'carimbo'));
  assert.ok(!areaValida({ x: 0.8, y: 0, w: 0.4, h: 0.1 }));
  assert.ok(!areaValida({ x: 0, y: 0, w: 0, h: 0.1 }));
});

test('nome e pasta de saída', () => {
  assert.equal(nomeSaida('/Users/a/Contrato.pdf', 'assinado'), 'Contrato (assinado).pdf');
  assert.equal(nomeSaida('/Users/a/Contrato (assinado).pdf', 'assinado'), 'Contrato (assinado).pdf', 'não empilha');
  assert.equal(nomeSaida('/Users/a/X.PDF', 'anotado'), 'X (anotado).pdf');
  assert.equal(nomeSaida(null, 'juntos'), 'Documento (juntos).pdf');
  assert.equal(pastaDe('/Users/a/b/c.pdf'), '/Users/a/b');
});

test('páginas: mover, girar, excluir e o plano para o Rust', () => {
  assert.deepEqual(mover([1, 2, 3], 0, 1), [2, 1, 3]);
  assert.deepEqual(mover([1, 2, 3], 0, -1), [1, 2, 3], 'não sai da lista');
  assert.equal(girar(0, -90), 270);
  assert.equal(girar(270, 90), 0);
  let p = paginasDe({ paginas: [{ largura: 595, altura: 842, rotacao: 0 }, { largura: 595, altura: 842, rotacao: 90 }, { largura: 612, altura: 792, rotacao: 0 }] });
  assert.ok(!paginasMudaram(p));
  p = mover(p, 2, -2);
  p[1].giro = girar(p[1].giro, 90);
  p[2].sai = true;
  assert.ok(paginasMudaram(p));
  assert.deepEqual(planoPaginas(p), { ordem: [3, 1], giros: [{ pagina: 1, graus: 90 }] });
});

test('tamanho e formato', () => {
  assert.equal(tamanhoCm(595.3, 841.9), '21 × 29,7 cm');
  assert.equal(formato(595, 842), 'A4');
  assert.equal(formato(842, 595), 'A4 deitada');
  assert.equal(formato(612, 792), 'Carta');
  assert.equal(formato(500, 500), '');
});

test('anotação a partir do formulário', () => {
  const n = notaDe({ tipo: 'texto', pagina: '2', pos: 'tc', texto: '  Aprovado  ', cor: '#1A8283' }, 3);
  assert.deepEqual(n, { pagina: 2, tipo: 'texto', area: areaDe('tc', 'texto'), texto: 'Aprovado', cor: '#1A8283' });
  assert.equal(notaDe({ tipo: 'realce', pagina: 1, pos: 'mc', cor: 'vermelho' }, 1).cor, null, 'cor inválida vira a padrão');
  assert.throws(() => notaDe({ tipo: 'nota', pagina: 1, pos: 'tl', texto: ' ' }, 1), /texto da nota/);
  assert.throws(() => notaDe({ tipo: 'nota', pagina: 4, pos: 'tl', texto: 'x' }, 3), /1 a 3/);
  assert.throws(() => notaDe({ tipo: 'assinatura', pagina: 1, pos: 'tl' }, 1));
  assert.equal(resumoNota(n), 'Texto na página 2, em cima, no centro · “Aprovado”');
});

// ---------- navegação, zoom e áreas marcadas na página (decisão #229)
const A4 = { n: 1, largura: 595, altura: 842, rotacao: 0, giro: 0 }, perto = (a, b) => Object.keys(b).forEach((k) => assert.ok(Math.abs(a[k] - b[k]) < 1e-3, `${k}: ${a[k]} ≠ ${b[k]}`));

test('a escala cabe na largura, na página inteira e em duas colunas, e a folha deitada troca os lados', () => {
  const e = escalaDe('largura', A4, { w: 832, h: 600 });
  assert.ok(Math.abs(emPx(A4, e).w - 800) <= 1);
  assert.ok(emPx(A4, escalaDe('pagina', A4, { w: 832, h: 600 })).h <= 568);
  assert.ok(emPx(A4, escalaDe('largura', A4, { w: 832, h: 600 }, 2)).w * 2 + 48 <= 833);
  const d = emPx({ ...A4, rotacao: 90 }, 1); assert.ok(d.w > d.h);
  assert.equal(escalaDe(99, A4, { w: 1, h: 1 }), 4, 'zoom tem teto');
});

test('degraus de zoom, página no ponto da rolagem e página digitada', () => {
  assert.equal(degrau(1.13, 1), 1.25); assert.equal(degrau(1.13, -1), 1); assert.equal(degrau(4, 1), 4); assert.equal(degrau(0.25, -1), 0.25);
  assert.equal(paginaEm([0, 100, 200], 0), 0); assert.equal(paginaEm([0, 100, 200], 150), 1); assert.equal(paginaEm([0, 100, 200], 999), 2);
  assert.equal(paginaDigitada(' 12 ', 30), 12); assert.equal(paginaDigitada('99', 30), 30); assert.equal(paginaDigitada('0', 30), 1); assert.equal(paginaDigitada('abc', 30), null);
});

test('mover várias páginas mantém a ordem entre elas', () => {
  const l = [1, 2, 3, 4, 5].map((n) => ({ n })), o = (ns, k) => moverPara(l, ns, k).map((p) => p.n).join('');
  assert.equal(o([2, 4], 0), '24135'); assert.equal(o([2, 4], 5), '13524'); assert.equal(o([1], 3), '23145'); assert.equal(o([3], 3), '12345', 'soltar no mesmo lugar não muda nada');
});

test('áreas: a marca fica inteira na página, o arraste vale em qualquer direção e o giro vai e volta', () => {
  assert.ok(areaValida(areaEm(0.99, 0.99, 'assinatura'))); assert.ok(areaValida(areaEm(0, 0, 'texto')));
  assert.equal(areaEntre({ x: 0.5, y: 0.5 }, { x: 0.501, y: 0.501 }), null, 'tremor do ponteiro');
  perto(areaEntre({ x: 0.5, y: 0.5 }, { x: 0.2, y: 0.4 }), { x: 0.2, y: 0.4, w: 0.3, h: 0.1 });
  const a = { x: 0.1, y: 0.2, w: 0.3, h: 0.05 };
  for (const g of [0, 90, 180, 270, 450, -90]) perto(naTela(semGiro(a, g), g), a);
  // numa página girada 90° no sentido do relógio, o canto de cima à esquerda da tela é o de baixo à esquerda do papel
  perto(semGiro({ x: 0, y: 0, w: 0.1, h: 0.2 }, 90), { x: 0, y: 0.9, w: 0.2, h: 0.1 });
});
