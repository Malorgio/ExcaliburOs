import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterCatalog, sortCatalog, styleLabel, faceDescriptors, weightsOf, licenseName, cssFamily } from '../../src/js/fonts/fonte-core.js';

const CAT = [
  { family: 'Lora', category: 'Serifada', subsets: ['latin', 'cyrillic'], popularity: 30 },
  { family: 'Open Sans', category: 'Sem serifa', subsets: ['latin'], popularity: 2 },
  { family: 'Noto Sans JP', category: 'Sem serifa', subsets: ['japanese'], popularity: 0 },
];

test('filtrar e ordenar o catálogo', () => {
  assert.deepEqual(filterCatalog(CAT, { q: 'sans' }).map((f) => f.family), ['Open Sans', 'Noto Sans JP']);
  assert.deepEqual(filterCatalog(CAT, { cat: 'Serifada' }).map((f) => f.family), ['Lora']);
  assert.deepEqual(filterCatalog(CAT, { subset: 'cyrillic' }).map((f) => f.family), ['Lora']);
  assert.deepEqual(filterCatalog(CAT, { onlyFav: true, favs: ['Lora'] }).map((f) => f.family), ['Lora']);
  assert.deepEqual(sortCatalog(CAT, 'popular').map((f) => f.family), ['Open Sans', 'Lora', 'Noto Sans JP']);
  assert.deepEqual(sortCatalog(CAT).map((f) => f.family), ['Lora', 'Noto Sans JP', 'Open Sans']);
});

test('estilos, pesos e descritores', () => {
  assert.equal(styleLabel('700i'), 'Negrito itálico');
  assert.equal(styleLabel('400i'), 'Itálico');
  assert.equal(styleLabel('300'), 'Leve');
  const variable = { file: 'Lora[wght].ttf', style: 'normal', weight: 400, wmin: 400, wmax: 700 };
  const bold = { file: 'X-BoldItalic.ttf', style: 'italic', weight: 700, wmin: 700, wmax: 700 };
  assert.deepEqual(faceDescriptors(variable), { weight: '400 700', style: 'normal' });
  assert.deepEqual(faceDescriptors(bold), { weight: '700', style: 'italic' });
  assert.deepEqual(weightsOf([variable, bold]), [400, 500, 600, 700]);
  assert.equal(licenseName('OFL'), 'SIL Open Font License 1.1');
  assert.equal(cssFamily('Bad"Name\\'), '"BadName", system-ui');
});
