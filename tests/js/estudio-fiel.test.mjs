// Estúdio mais fiel ao original: modos Cores indexadas e Bitmap, tabela de cores .act, tabela de pesquisa .cube,
// medidas de seleção (Foto) e Ajustar ao ponto (Vetor). Só funções puras.
import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.window ??= { __TAURI__: { core: { invoke: async () => {} }, event: { listen() {} } } };
const M = await import('../../src/js/studio/foto/modos.js'), C = await import('../../src/js/studio/caminho.js'), D = await import('../../src/js/studio/vetor/doc.js');

const img = (w, h, f) => { const o = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o.set([...f(x, y), 255], (y * w + x) * 4); return o; };
const cores = (rgba) => new Set(Array.from({ length: rgba.length / 4 }, (_, i) => `${rgba[i * 4]},${rgba[i * 4 + 1]},${rgba[i * 4 + 2]}`));

test('paleta: corte mediano respeita o limite e guarda as cores quando cabem', () => {
  const deg = img(64, 4, (x) => [x * 4, 255 - x * 4, 128]);
  assert.equal(M.paleta(deg, 8).length, 8);
  assert.equal(M.paleta(img(4, 4, (x) => (x < 2 ? [255, 0, 0] : [0, 0, 255])), 256).length, 2);
  assert.deepEqual(M.paleta(new Uint8ClampedArray(16), 4), [[0, 0, 0]], 'tudo transparente');
});

test('indexar: só cores da paleta; o pontilhado mistura sem sair dela', () => {
  const deg = img(64, 8, (x) => [x * 4, x * 4, x * 4]), pal = [[0, 0, 0], [255, 255, 255]];
  const liso = M.indexar(deg, 64, 8, pal), pont = M.indexar(deg, 64, 8, pal, true);
  for (const o of [liso, pont]) for (const c of cores(o)) assert.ok(['0,0,0', '255,255,255'].includes(c), c);
  // sem pontilhado, a metade escura fica toda preta; com difusão, aparecem pixels brancos nela
  const brancos = (o) => { let n = 0; for (let y = 0; y < 8; y++) for (let x = 16; x < 32; x++) n += o[(y * 64 + x) * 4] === 255; return n; };
  assert.equal(brancos(liso), 0); assert.ok(brancos(pont) > 0);
  assert.equal(M.maisProxima(M.paletaWeb(), 250, 2, 2), M.paletaWeb().findIndex((c) => c.join() === '255,0,0'));
  assert.equal(M.paletaWeb().length, 216);
});

test('bitmap: limiar e difusão dão só preto e branco; transparente vira branco', () => {
  const cinza = img(10, 10, () => [100, 100, 100]);
  assert.deepEqual([...cores(M.bitmap(cinza, 10, 10, 'limiar'))], ['0,0,0']);
  assert.deepEqual([...cores(M.bitmap(cinza, 10, 10, 'difusao'))].sort(), ['0,0,0', '255,255,255']);
  assert.deepEqual([...cores(M.bitmap(new Uint8ClampedArray(16), 2, 2, 'limiar'))], ['255,255,255']);
});

test('tabela de cores: trocar cores exatas e .act de ida e volta', () => {
  const p = img(2, 1, (x) => (x ? [10, 20, 30] : [1, 2, 3]));
  assert.equal(M.trocarCores(p, [[10, 20, 30]], [[200, 100, 0]]), 1); assert.deepEqual([...p.slice(4, 7)], [200, 100, 0]); assert.deepEqual([...p.slice(0, 3)], [1, 2, 3]);
  const pal = [[1, 2, 3], [250, 128, 0], [9, 9, 9]], b = M.paraAct(pal);
  assert.equal(b.length, 772); assert.equal((b[768] << 8) | b[769], 3); assert.deepEqual(M.deAct(b), pal);
  assert.equal(M.deAct(new Uint8Array(768)).length, 256, '.act antigo sem contagem');
  assert.throws(() => M.deAct(new Uint8Array(10)));
});

test('.cube: grade identidade, texto e leitura de volta', () => {
  const g = M.grade(3); assert.equal(g.length, 27 * 4); assert.deepEqual([...g.slice(4, 7)], [128, 0, 0], 'vermelho varia primeiro');
  const t = M.cube(g, 3, 'Teste "x"'); assert.match(t, /^TITLE "Teste 'x'"\nLUT_3D_SIZE 3\n/); assert.equal(t.trim().split('\n').length, 4 + 27);
  const r = M.lerCube(t); assert.equal(r.n, 3); assert.ok(Math.abs(r.dados[3] - 128 / 255) < 1e-6); assert.equal(r.dados[26 * 3 + 2], 1);
  assert.throws(() => M.lerCube('LUT_3D_SIZE 2\n0 0 0\n'));
});

test('medidas: área, perímetro, caixa e centro com escala; CSV em pt-BR', () => {
  const w = 20, h = 10, m = new Uint8ClampedArray(w * h); for (let y = 2; y < 6; y++) for (let x = 5; x < 15; x++) m[y * w + x] = 255;
  assert.deepEqual(M.medir(m, w, h), { area: 40, perimetro: 28, largura: 10, altura: 4, cx: 10, cy: 4, pixels: 40 });
  const e = M.medir(m, w, h, 0.5); assert.equal(e.area, 10); assert.equal(e.perimetro, 14); assert.equal(e.largura, 5);
  assert.equal(M.medir(new Uint8ClampedArray(4), 2, 2), null);
  const csv = M.csvMedidas([{ rotulo: 'Medida 1', doc: 'a;b', unid: 'cm', ...e }]).split('\n');
  assert.match(csv[0], /^Rótulo;Documento;Área/); assert.equal(csv[1], 'Medida 1;"a;b";10;14;5;2;5;2;cm');
});

test('ajustar ao ponto: âncoras visíveis, fora da seleção, e o mais perto dentro da tolerância', () => {
  const d = D.novoDoc(), a = D.obj({ ...D.AP, tipo: 'cam', subs: C.retangulo(10, 10, 20, 20) }), b = D.obj({ ...D.AP, tipo: 'cam', subs: C.retangulo(100, 100, 5, 5) }), oculto = D.obj({ ...D.AP, tipo: 'cam', vis: false, subs: C.retangulo(50, 50, 1, 1) });
  d.camadas[0].filhos.push(a, b, oculto);
  const P = D.ancoras(d.camadas, [b]); assert.equal(P.length, 4); assert.ok(P.some(([x, y]) => x === 30 && y === 30));
  assert.deepEqual(C.pontoPerto(P, 31, 28, 5), [30, 30]); assert.equal(C.pontoPerto(P, 40, 40, 5), null);
  assert.deepEqual(C.pontoPerto([[0, 0], [3, 0]], 2, 0, 5), [3, 0], 'o mais perto');
});

test('descontaminar: a borda semitransparente puxa a cor do interior opaco; o resto não muda', () => {
  const w = 5, h = 1, p = new Uint8ClampedArray(w * 4); p.set([200, 0, 0, 255, 200, 0, 0, 255, 0, 255, 0, 128, 9, 9, 9, 0, 9, 9, 9, 0]);
  const o = M.descontaminar(p, w, h, 1); assert.deepEqual([...o.slice(8, 12)], [200, 0, 0, 128]); assert.deepEqual([...o.slice(0, 4)], [200, 0, 0, 255]); assert.deepEqual([...o.slice(12, 16)], [9, 9, 9, 0]);
  const meio = M.descontaminar(p, w, h, 0.5); assert.deepEqual([...meio.slice(8, 11)], [100, 128, 0]);
});

test('pontos de dados: o CSV só leva as colunas escolhidas', () => {
  const l = [{ rotulo: 'M1', doc: 'x', unid: 'px', area: 4, perimetro: 8, largura: 2, altura: 2, cx: 1, cy: 1 }];
  assert.equal(M.csvMedidas(l, ['area', 'cy']), 'Rótulo;Documento;Área;Centro Y;Unidade\nM1;x;4;1;px\n');
  assert.deepEqual(M.PONTOS.map((p) => p[0]), ['area', 'perimetro', 'largura', 'altura', 'cx', 'cy']);
});

test('grade de perspectiva: com o ponto de estação bloqueado, os dois pontos de fuga andam juntos', async () => {
  const PE = await import('../../src/js/studio/vetor/perspectiva.js'), G = PE.padrao({ x: 0, y: 0, w: 600, h: 400 });
  const solto = PE.arrastar(G, 'vl', G.vl + 50, G.hz); assert.equal(solto.vr, G.vr);
  const preso = PE.arrastar({ ...G, est: true }, 'vl', G.vl + 50, G.hz); assert.equal(preso.vr, G.vr + 50); assert.equal(preso.vl, G.vl + 50);
});
