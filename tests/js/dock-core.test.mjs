import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placed } from '../../src/js/dock/dock-core.js';

test('placed: reordena, fixa num ponto e no fim', () => {
  const l = ['a', 'b', 'c', 'd'];
  assert.deepEqual(placed(l, 'd', 'b'), ['a', 'd', 'b', 'c'], 'para a esquerda');
  assert.deepEqual(placed(l, 'a', 'c'), ['b', 'a', 'c', 'd'], 'metade esquerda do alvo: antes');
  assert.deepEqual(placed(l, 'a', 'd', true), ['b', 'c', 'd', 'a'], 'metade direita do último: vira o último');
  assert.deepEqual(placed(l, 'x', 'c'), ['a', 'b', 'x', 'c', 'd'], 'novo app num ponto');
  assert.deepEqual(placed(l, 'x', null), ['a', 'b', 'c', 'd', 'x'], 'novo app no fim');
  assert.deepEqual(placed(l, 'b', null), ['a', 'c', 'd', 'b'], 'fixado para o fim');
  assert.deepEqual(l, ['a', 'b', 'c', 'd'], 'não altera a lista original');
});

import { TILE_COLORS, dockLook, contrast, lighten } from '../../src/js/dock/dock-core.js';
import { APPS } from '../../src/js/windows/registry.js';

test('dockLook: padrão é o visual atual e valores estranhos voltam ao padrão', () => {
  const d = dockLook({});
  assert.equal(d.icons, 'plain'); assert.equal(d.bar, 'solid'); assert.equal(d.size, 'medium');
  assert.equal(d.h, 60, 'altura da barra igual à de antes (--dock-h: 60px)');
  assert.equal(d.reserve, 84, 'faixa reservada igual à de antes');
  const x = dockLook({ dock_icons: 'globo', dock_bar: 'vidro', dock_size: 'xxl' });
  assert.deepEqual([x.icons, x.bar, x.size], ['plain', 'solid', 'medium']);
  const t = dockLook({ dock_icons: 'tiles', dock_bar: 'translucent', dock_size: 'large' });
  assert.deepEqual([t.icons, t.bar, t.px], ['tiles', 'translucent', 52]);
  assert.ok(dockLook({ dock_size: 'small' }).reserve < 84 && t.reserve > 84);
});

test('caixas coloridas: todo app tem cor e o glifo branco tem contraste ≥ 3:1 (WCAG 1.4.11)', () => {
  for (const id of Object.keys(APPS)) {
    const c = TILE_COLORS[id];
    assert.match(c || '', /^#[0-9a-f]{6}$/, `sem cor: ${id}`);
    // o topo da caixa é 12% mais claro (gradiente): confere no pior ponto
    assert.ok(contrast('#ffffff', lighten(c, 0.12)) >= 3, `${id} ${c}: ${contrast('#ffffff', lighten(c, 0.12)).toFixed(2)}`);
  }
});
