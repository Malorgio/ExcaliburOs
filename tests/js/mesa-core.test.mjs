import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../../src/js/desktop/mesa-core.js';

test('preferências: o que vier torto vira padrão', () => {
  assert.deepEqual(M.lerPrefs(null), M.PADRAO);
  assert.deepEqual(M.lerPrefs('{{'), M.PADRAO);
  const p = M.lerPrefs(JSON.stringify({ mostrar: false, tamanho: 'enorme', ordem: 'nome', pos: { a: { c: 1, l: 2 }, b: { c: 'x' }, d: { c: -1, l: 0 } }, apps: ['notes', 'notes', 3] }));
  assert.deepEqual(p, { mostrar: false, grade: true, tamanho: 'medio', ordem: 'nome', pos: { a: { c: 1, l: 2 } }, apps: ['notes'] });
});

test('dispor: respeita as salvas, põe as novas na primeira livre e guarda a sobra', () => {
  const { pos, sobra } = M.dispor(['a', 'b', 'x', 'y'], { a: { c: 0, l: 0 }, b: { c: 1, l: 1 } }, 2, 2);
  assert.deepEqual([...pos], [['a', { c: 0, l: 0 }], ['b', { c: 1, l: 1 }], ['x', { c: 0, l: 1 }], ['y', { c: 1, l: 0 }]]);
  assert.deepEqual(sobra, []);
  // janela menor: a que não cabe muda só na tela; duas salvas na mesma célula não se cobrem
  const m = M.dispor(['a', 'b', 'c'], { a: { c: 5, l: 0 }, b: { c: 0, l: 0 }, c: { c: 0, l: 0 } }, 1, 2);
  assert.deepEqual(m.pos.get('b'), { c: 0, l: 0 });
  assert.deepEqual(m.pos.get('a'), { c: 0, l: 1 });
  assert.deepEqual(m.sobra, ['c']);
});

test('ordenar: apps, pastas e arquivos; número dentro do nome conta como número', () => {
  const i = [{ nome: 'foto 10.png', size: 1, modified: 5 }, { nome: 'foto 2.png', size: 9, modified: 1 }, { nome: 'Zeta', is_dir: true }, { nome: 'Notas', app: 'notes' }];
  assert.deepEqual(M.ordenar(i, 'nome').map((x) => x.nome), ['Notas', 'Zeta', 'foto 2.png', 'foto 10.png']);
  assert.deepEqual(M.ordenar(i, 'data').map((x) => x.nome).slice(2), ['foto 10.png', 'foto 2.png']);
  assert.deepEqual(M.ordenar(i, 'tamanho').map((x) => x.nome).slice(2), ['foto 2.png', 'foto 10.png']);
});

test('mover: o bloco para na borda junto e não cobre ninguém', () => {
  const pos = new Map([['a', { c: 0, l: 0 }], ['b', { c: 1, l: 0 }], ['z', { c: 3, l: 2 }]]);
  assert.deepEqual(M.mover(pos, ['a', 'b'], 9, 1, 4, 4), { a: { c: 2, l: 1 }, b: { c: 3, l: 1 } });
  const r = M.mover(pos, ['a'], 3, 2, 4, 4);
  assert.notDeepEqual(r.a, { c: 3, l: 2 });
  assert.deepEqual(M.mover(pos, ['a'], 0.4, 1.3, 4, 4, false), { a: { c: 0.4, l: 1.3 } });
  assert.deepEqual(M.mover(pos, ['nada'], 1, 1, 4, 4), {});
});

test('arrumar: cada um na célula mais próxima, sem repetir', () => {
  const r = M.arrumar(new Map([['a', { c: 0.4, l: 0.2 }], ['b', { c: 0.3, l: 0.1 }]]), 3, 3);
  assert.deepEqual(r.a, { c: 0, l: 0 });
  assert.notDeepEqual(r.b, r.a);
});

test('setas: esquerda aumenta a coluna, porque ela conta da direita', () => {
  const pos = new Map([['a', { c: 0, l: 0 }], ['b', { c: 1, l: 0 }], ['c', { c: 0, l: 1 }]]);
  assert.equal(M.vizinho(pos, 'a', 'ArrowLeft'), 'b');
  assert.equal(M.vizinho(pos, 'b', 'ArrowRight'), 'a');
  assert.equal(M.vizinho(pos, 'a', 'ArrowDown'), 'c');
  assert.equal(M.vizinho(pos, 'a', 'ArrowUp'), null);
  assert.equal(M.vizinho(pos, null, 'ArrowUp'), 'a');
});

test('seleção: clique, ⌘ e ⇧', () => {
  const o = ['a', 'b', 'c', 'd'];
  assert.deepEqual([...M.selecionar(new Set(['a', 'b']), 'c', o, 'a')], ['c']);
  assert.deepEqual([...M.selecionar(new Set(['a', 'b']), 'b', o, 'a', { somar: true })], ['a']);
  assert.deepEqual([...M.selecionar(new Set(['c']), 'a', o, 'c', { estender: true })], ['a', 'b', 'c']);
});

test('nomes', () => {
  assert.equal(M.nomeLivre([], 'Nova pasta'), 'Nova pasta');
  assert.equal(M.nomeLivre(['nova PASTA', 'Nova pasta 2'], 'Nova pasta'), 'Nova pasta 3');
  assert.equal(M.nomeLivre(['Texto.md'], 'Texto', '.md'), 'Texto 2.md');
  assert.equal(M.fimDoNome('foto.final.png'), 10);
  assert.equal(M.fimDoNome('v1.2', true), 4);
  assert.ok(M.nomeRuim('a/b') && M.nomeRuim('  ') && M.nomeRuim('.oculto'));
  assert.equal(M.nomeRuim('Férias 2026'), '');
});
