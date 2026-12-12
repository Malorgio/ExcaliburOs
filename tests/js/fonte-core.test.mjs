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

test('famílias de todas as origens, filtros e CSS de recursos', async () => {
  const { buildFamilies, filterFamilies, sortFamilies, regularFace, weightRange, featureCss, variationCss, hexCode } = await import('../../src/js/fonts/fonte-core.js');
  const face = (family, source, weight, extra = {}) => ({ id: family + weight + source, family, source, weight, italic: false, width: 5, axes: [], active: false, monospace: false, designer: '', ...extra });
  const faces = [face('Lora', 'biblioteca', 400, { axes: [{ tag: 'wght', min: 400, max: 700 }], designer: 'Cyreal' }), face('Lora', 'biblioteca', 400, { italic: true }), face('Helvetica', 'sistema', 400), face('Helvetica', 'sistema', 700), face('Minha', 'pasta', 400, { active: true, folder: '/Users/a/Fontes' })];
  const cat = [{ family: 'Lora', category: 'Serifada', styles: ['400', '400i'], subsets: ['latin'], popularity: 30 }, { family: 'Roboto', category: 'Sem serifa', styles: ['400'], subsets: ['latin'], popularity: 1 }];
  const fams = buildFamilies(faces, cat);
  const by = (n) => fams.find((f) => f.family === n);
  assert.deepEqual(by('Lora').sources.sort(), ['biblioteca', 'google']);
  assert.ok(by('Lora').variable && by('Lora').designer === 'Cyreal' && by('Lora').category === 'Serifada' && !by('Lora').active);
  assert.ok(by('Roboto').remote && by('Roboto').styles === 1);
  assert.ok(by('Helvetica').active && !by('Helvetica').activatable, 'sistema sempre ativa');
  assert.ok(by('Minha').active && by('Minha').activatable);
  assert.deepEqual(filterFamilies(fams, { sources: ['sistema'] }).map((f) => f.family), ['Helvetica']);
  assert.deepEqual(filterFamilies(fams, { cats: ['Serifada'] }).map((f) => f.family), ['Lora']);
  assert.deepEqual(filterFamilies(fams, { variable: true }).map((f) => f.family), ['Lora']);
  assert.deepEqual(filterFamilies(fams, { onlyActive: true }).map((f) => f.family).sort(), ['Helvetica', 'Minha']);
  assert.deepEqual(filterFamilies(fams, { collection: ['lora', 'Roboto'] }).map((f) => f.family).sort(), ['Lora', 'Roboto']);
  assert.deepEqual(filterFamilies(fams, { folder: '/Users/a/Fontes' }).map((f) => f.family), ['Minha']);
  assert.deepEqual(filterFamilies(fams, { folder: '/Users/a' }), [], 'só a pasta escolhida');
  assert.equal(sortFamilies(fams)[0].family, 'Roboto');
  assert.equal(regularFace(by('Helvetica').faces).weight, 400);
  assert.deepEqual(weightRange(by('Lora').faces[0]), [400, 700]);
  assert.equal(featureCss({ liga: false, smcp: true, 'x"y': true }), '"liga" 0, "smcp" 1, "xy" 1');
  assert.equal(variationCss({ wght: 650 }), '"wght" 650');
  assert.equal(hexCode(0xe9), 'U+00E9');
});
