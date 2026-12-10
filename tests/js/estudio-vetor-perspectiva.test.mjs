import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homografia, aplicar, inversa, padrao, cantos, plano, noPlano, arrastar, alcas, encaixar, colocar, assinatura, PLANOS } from '../../src/js/studio/vetor/perspectiva.js';

const perto = (a, b, e = 1e-6) => Math.abs(a - b) < e;
const A4 = { x: 0, y: 0, w: 600, h: 800 };

test('homografia leva os quatro cantos e a inversa desfaz', () => {
  const de = [[0, 0], [1, 0], [0, 1], [1, 1]], para = [[10, 10], [50, 12], [8, 40], [60, 55]], H = homografia(de, para);
  de.forEach((q, i) => { const z = aplicar(H, ...q); assert.ok(perto(z[0], para[i][0]) && perto(z[1], para[i][1])); });
  const z = aplicar(inversa(H), ...aplicar(H, 0.3, 0.7)); assert.ok(perto(z[0], 0.3) && perto(z[1], 0.7));
});
test('dois pontos: cada plano foge para o seu ponto de fuga', () => {
  const G = padrao(A4, 2);
  for (const pl of PLANOS) { const H = plano(G, pl), c = cantos(G)[pl]; c.de.forEach((q, i) => { const z = aplicar(H, ...q); assert.ok(perto(z[0], c.para[i][0]) && perto(z[1], c.para[i][1])); }); }
  const e = aplicar(plano(G, 'esq'), -1e7, -50), d = aplicar(plano(G, 'dir'), 1e7, -50);
  assert.ok(perto(e[0], G.vl, 0.1) && perto(e[1], G.hz, 0.1)); assert.ok(perto(d[0], G.vr, 0.1) && perto(d[1], G.hz, 0.1));
});
test('um ponto: as paredes fogem para o ponto central', () => {
  const G = padrao(A4, 1), e = aplicar(plano(G, 'esq'), -1e7, -50);
  assert.ok(perto(e[0], G.vc, 0.1) && perto(e[1], G.hz, 0.1));
});
test('noPlano é o inverso do plano e recusa o que fica além do horizonte', () => {
  const G = padrao(A4, 2), q = noPlano(G, 'chao', ...aplicar(plano(G, 'chao'), 30, -20));
  assert.ok(perto(q[0], 30) && perto(q[1], -20)); assert.equal(noPlano(G, 'chao', 300, G.hz - 50), null);
});
test('arrastar a alça de profundidade para onde ela está não muda nada', () => {
  const G = padrao(A4, 2), h = alcas(G).find((a) => a.id === 'dl'); assert.ok(perto(arrastar(G, 'dl', h.x, h.y).dl, G.dl));
  assert.equal(arrastar(G, 'o', 5, 6).o.x, 5);
});
test('encaixar e colocar: a forma vai para o plano e a assinatura acompanha', () => {
  const sq = [{ f: true, p: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }] }], f = encaixar(sq, { x: 0, y: 0, w: 10, h: 10 }, [5, 5], [25, 45]);
  assert.deepEqual(f[0].p.map((q) => [q.x, q.y]), [[5, 5], [25, 5], [25, 45], [5, 45]]);
  const G = padrao(A4, 2), s = colocar(G, { pl: 'dir', f, dx: 0, dy: 0 }), z = aplicar(plano(G, 'dir'), 5, 5);
  assert.ok(perto(s[0].p[0].x, z[0]) && perto(s[0].p[0].y, z[1])); assert.equal(typeof assinatura(s), 'string');
});
