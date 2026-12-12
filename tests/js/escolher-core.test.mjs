import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../src/js/files/escolher-core.js';
import * as R from '../../src/js/files/recentes.js';

const it = (name, extra = {}) => ({ name, path: '/Users/a/' + name, is_dir: false, size: 1, modified: 1, ...extra });

test('filtros: extensões juntas, sem filtro vale tudo, pasta só quando se pede pasta', () => {
  assert.equal(C.extensoes([]), null); assert.equal(C.extensoes(undefined), null); assert.equal(C.extensoes([{ extensions: ['*'] }]), null);
  const exts = C.extensoes([{ name: 'a', extensions: ['PNG'] }, { name: 'b', extensions: ['svg'] }]);
  assert.ok(C.serve(it('X.Png'), { exts })); assert.ok(!C.serve(it('x.pdf'), { exts })); assert.ok(!C.serve(it('.png'), { exts }));
  assert.ok(!C.serve(it('p', { is_dir: true }), { exts })); assert.ok(C.serve(it('p', { is_dir: true }), { pasta: true })); assert.ok(!C.serve(it('x.png'), { pasta: true }));
});
test('ordem: pastas antes, números na ordem natural', () => {
  assert.deepEqual(C.ordenar([it('cap 10'), it('cap 2'), it('zeta', { is_dir: true }), it('Ágata')]).map((x) => x.name), ['zeta', 'Ágata', 'cap 2', 'cap 10']);
});
test('teclado: setas na lista e na grade, digitar o nome', () => {
  assert.equal(C.andar(-1, 5, 'ArrowDown'), 0); assert.equal(C.andar(-1, 5, 'ArrowUp'), 4); assert.equal(C.andar(4, 5, 'ArrowDown'), 4);
  assert.equal(C.andar(1, 9, 'ArrowDown', 3), 4); assert.equal(C.andar(1, 9, 'ArrowRight', 3), 2); assert.equal(C.andar(1, 9, 'ArrowRight'), 1); assert.equal(C.andar(3, 9, 'End'), 8); assert.equal(C.andar(0, 0, 'End'), -1);
  const l = [it('Ágata'), it('bola'), it('agenda')];
  assert.equal(C.acharPorLetra(l, 'a'), 0); assert.equal(C.acharPorLetra(l, 'a', 1), 2); assert.equal(C.acharPorLetra(l, 'x'), -1);
});
test('caminho: começa no Início, também com /private na frente', () => {
  assert.deepEqual(C.trilha('/Users/a/Docs/x', '/Users/a'), [{ nome: 'Início', path: '/Users/a' }, { nome: 'Docs', path: '/Users/a/Docs' }, { nome: 'x', path: '/Users/a/Docs/x' }]);
  assert.equal(C.trilha('/private/Users/a/b', '/Users/a')[1].path, '/private/Users/a/b'); assert.equal(C.trilha('/Users/ab', '/Users/a').length, 1);
});
test('histórico: sem repetir, com limite, guarda o app, filtra por app e tipo', () => {
  let l = []; for (let i = 0; i < R.MAXIMO + 5; i++) l = R.juntar(l, `/u/${i}.svg`, 'studio', i);
  assert.equal(l.length, R.MAXIMO); assert.equal(l[0].p, `/u/${R.MAXIMO + 4}.svg`);
  l = R.juntar(l, '/u/20.svg', null, 999); assert.equal(l[0].a, 'studio'); assert.equal(l.filter((x) => x.p === '/u/20.svg').length, 1);
  l = R.juntar(l, '/u/a.PDF', 'office', 1000);
  assert.equal(R.escolher(l, { app: 'office' }).length, 1); assert.equal(R.escolher(l, { exts: ['pdf'] })[0].p, '/u/a.PDF'); assert.equal(R.escolher(l, { n: 3 }).length, 3);
  const h = new Date(2026, 11, 12, 15).getTime();
  assert.match(R.quando(new Date(2026, 11, 12, 9, 5).getTime(), h), /^Hoje, 09:05/); assert.match(R.quando(new Date(2026, 11, 11, 23).getTime(), h), /^Ontem/); assert.match(R.quando(new Date(2025, 0, 2).getTime(), h), /2025/);
});
