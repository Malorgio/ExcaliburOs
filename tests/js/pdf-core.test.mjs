import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POSICOES, areaDe, areaValida, nomeSaida, pastaDe, mover, paginasDe, planoPaginas, paginasMudaram, girar, tamanhoCm, formato, notaDe, resumoNota } from '../../src/js/office/pdf-core.js';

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
