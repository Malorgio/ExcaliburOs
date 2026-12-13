import test from 'node:test';
import assert from 'node:assert/strict';
import { vizinhanca, contar, listar, espiral, passo, enquadrar, zoom, raio } from '../../src/js/workspace/grafo-core.js';

const no = (tipo, titulo, detalhe = '') => ({ tipo, titulo, detalhe });
const mapa = {
  nos: [no('nota', 'Órion'), no('nota', 'Base'), no('pessoa', 'Ana Lima', 'ana@x.com'), no('cartao', 'Logo', 'Clientes › Fazendo'), no('nota', 'Solta'), no('lembrete', 'Água')],
  ligacoes: [{ de: 0, para: 1, motivo: 'Ligação [[ ]]' }, { de: 0, para: 2, motivo: 'Cita o nome' }, { de: 3, para: 0, motivo: 'Cita o nome' }],
};
const viz = vizinhanca(mapa), nomes = (o) => listar(mapa, viz, o).map((i) => mapa.nos[i].titulo);

test('vizinhança nos dois sentidos, com o motivo, e contagem por tipo', () => {
  assert.deepEqual(viz[0].map((x) => x.i), [1, 2, 3]);
  assert.deepEqual(viz[3], [{ i: 0, motivo: 'Cita o nome' }]);
  assert.deepEqual(contar(mapa).map((t) => [t.nome, t.n]), [['Notas', 3], ['Pessoas', 1], ['Lembretes', 1], ['Fluxo', 1]]);
});
test('ligados do mais ligado ao menos; soltos por nome', () => {
  assert.deepEqual(nomes({}), ['Órion', 'Ana Lima', 'Base', 'Logo']);
  assert.deepEqual(nomes({ soltos: true }), ['Água', 'Solta']);
});
test('busca sem acento no nome e no detalhe; esconder um tipo solta quem só se ligava a ele', () => {
  assert.deepEqual(nomes({ termo: 'orion' }), ['Órion']);
  assert.deepEqual(nomes({ termo: 'clientes faz' }), ['Logo']);
  assert.deepEqual(nomes({ soltos: true, ocultos: new Set(['nota']) }), ['Água', 'Ana Lima', 'Logo']);
});
test('o arranjo aproxima ligados, separa os outros e assenta', () => {
  const P = espiral(60), L = Array.from({ length: 30 }, (_, i) => [i * 2, i * 2 + 1]);
  let calor = 1; for (let i = 0; i < 300; i++) { passo(P, L, calor); calor *= 0.985; }
  const d = (a, b) => Math.hypot(P[a].x - P[b].x, P[a].y - P[b].y);
  assert.ok(P.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
  const media = L.reduce((s, [a, b]) => s + d(a, b), 0) / L.length;
  assert.ok(media > 25 && media < 140, `distância média dos ligados: ${media}`);
  let menor = Infinity; for (let a = 0; a < 60; a++) for (let b = a + 1; b < 60; b++) menor = Math.min(menor, d(a, b));
  assert.ok(menor > 12, `mais próximos: ${menor}`);
  assert.ok(P.every((p) => Math.hypot(p.vx, p.vy) < 1), 'parou de andar');
});
test('mil itens: um passo cabe com folga num quadro', () => {
  const P = espiral(1000), L = Array.from({ length: 1500 }, (_, i) => [i % 1000, (i * 37) % 1000]).filter(([a, b]) => a !== b);
  const t = performance.now(); for (let i = 0; i < 20; i++) passo(P, L, 1);
  assert.ok((performance.now() - t) / 20 < 30, `${(performance.now() - t) / 20} ms por passo`);
});
test('enquadrar cabe na tela e o zoom mantém o ponto sob o cursor', () => {
  const P = [{ x: -500, y: 0 }, { x: 900, y: 300 }], v = enquadrar(P, 800, 600);
  for (const p of P) { const x = p.x * v.k + v.x, y = p.y * v.k + v.y; assert.ok(x >= 47 && x <= 753 && y >= 47 && y <= 553); }
  const z = zoom(v, 2, 100, 200);
  assert.ok(Math.abs((100 - v.x) / v.k - (100 - z.x) / z.k) < 1e-9);
  assert.equal(zoom(v, 1e6, 0, 0).k, 4);
  assert.ok(raio(0) < raio(5) && raio(1000) < 14);
});
