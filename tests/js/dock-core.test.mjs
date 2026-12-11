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

import { TILE_COLORS, CATEGORIAS, APP_CATEGORIA, dockLook, contrast } from '../../src/js/dock/dock-core.js';
import { APPS } from '../../src/js/windows/registry.js';

test('dockLook: padrão é o visual atual e valores estranhos voltam ao padrão', () => {
  const d = dockLook({});
  assert.equal(d.icons, 'plain'); assert.equal(d.bar, 'solid'); assert.equal(d.size, 'medium');
  assert.equal(d.h, 60, 'altura da barra igual à de antes (--dock-h: 60px)');
  assert.equal(d.reserve, 76, 'barra 60 + margem de baixo 10 + vão de 6 px até a janela maximizada (#181)');
  const x = dockLook({ dock_icons: 'globo', dock_bar: 'vidro', dock_size: 'xxl' });
  assert.deepEqual([x.icons, x.bar, x.size], ['plain', 'solid', 'medium']);
  const t = dockLook({ dock_icons: 'tiles', dock_bar: 'translucent', dock_size: 'large' });
  assert.deepEqual([t.icons, t.bar, t.px], ['tiles', 'translucent', 52]);
  assert.ok(dockLook({ dock_size: 'small' }).reserve < 76 && t.reserve > 76);
});

test('caixas coloridas por categoria: todo app tem categoria e o glifo tem contraste ≥ 3:1 nos dois temas (WCAG 1.4.11)', () => {
  // mesmas misturas do excalibur-refinamentos.css (color-mix em sRGB)
  const mix = (a, b, p) => '#' + [0, 2, 4].map((i) => Math.round(parseInt(a.slice(1 + i, 3 + i), 16) * p + parseInt(b.slice(1 + i, 3 + i), 16) * (1 - p)).toString(16).padStart(2, '0')).join('');
  for (const id of Object.keys(APPS)) {
    assert.ok(APP_CATEGORIA[id] && CATEGORIAS[APP_CATEGORIA[id]], `sem categoria: ${id}`);
    const c = TILE_COLORS[id].toLowerCase();
    assert.match(c, /^#[0-9a-f]{6}$/, `sem cor: ${id}`);
    const escuro = contrast(c, mix(c, '#171A1F', 0.16));
    const claroGlifo = mix(c, '#000000', 0.72), claro = contrast(claroGlifo, mix(c, '#ffffff', 0.13));
    assert.ok(escuro >= 3, `${id} escuro ${escuro.toFixed(2)}`);
    assert.ok(claro >= 3, `${id} claro ${claro.toFixed(2)}`);
  }
});
