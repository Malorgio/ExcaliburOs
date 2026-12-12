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

test('conjuntos de dados: CSV com aspas e ponto e vírgula vira conjuntos pelas variáveis definidas', () => {
  const l = M.lerCsv('nome;Visível;foto\n"Ana; a ""chefe""";sim;/tmp/a.png\r\nBeto;não;\n');
  assert.deepEqual(l, [['nome', 'Visível', 'foto'], ['Ana; a "chefe"', 'sim', '/tmp/a.png'], ['Beto', 'não', '']]);
  const c = M.conjuntosDe(l, ['nome', 'visivel', 'foto']); assert.deepEqual(c[0].v, { nome: 'Ana; a "chefe"', foto: '/tmp/a.png' });
  assert.equal(M.visivelDe('não'), false); assert.equal(M.visivelDe('true'), true); assert.equal(M.visivelDe('0'), false);
});

test('recursos de imagem: nomes de camada com escala, formato e qualidade', () => {
  assert.deepEqual(M.recursosDe('50% logo.png, icone.jpg8, sem extensão, ../x.png'), [{ arq: 'logo.png', escala: 0.5, ext: 'png', qual: 0.9 }, { arq: 'icone.jpg', escala: 1, ext: 'jpg', qual: 0.8 }]);
});

const suave = (w, h, s = 7) => { let r = s; const rn = () => ((r = (r * 1103515245 + 12345) >>> 0) >>> 24); const gw = Math.ceil(w / 12) + 2, gh = Math.ceil(h / 12) + 2, G = Array.from({ length: gw * gh }, rn), d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = x / 12, v = y / 12, i0 = Math.floor(u), j0 = Math.floor(v), fu = u - i0, fv = v - j0, g = (i, j) => G[j * gw + i], b = g(i0, j0) * (1 - fu) * (1 - fv) + g(i0 + 1, j0) * fu * (1 - fv) + g(i0, j0 + 1) * (1 - fu) * fv + g(i0 + 1, j0 + 1) * fu * fv, q = b * 0.8 + (rn() % 50); d.set([q, 255 - q, (q * 2) & 255, 255], (y * w + x) * 4); } return d; };
const ruido = (w, h, s = 7) => { const d = new Uint8ClampedArray(w * h * 4); let r = s; for (let i = 0; i < w * h; i++) { r = (r * 1103515245 + 12345) >>> 0; const v = r >>> 24; d.set([v, (v * 3) & 255, 255 - v, 255], i * 4); } return d; };
const recorte = (d, W, x, y, w, h) => { const o = new Uint8ClampedArray(w * h * 4); for (let j = 0; j < h; j++) o.set(d.subarray(((y + j) * W + x) * 4, ((y + j) * W + x + w) * 4), j * w * 4); return o; };

test('alinhamento: acha a translação entre dois recortes da mesma imagem (pequena e de panorama)', () => {
  const W = 300, H = 200;
  const src = suave(W, H), A = M.cinza(recorte(src, W, 20, 30, 200, 120), 200, 120), B = M.cinza(recorte(src, W, 27, 25, 200, 120), 200, 120);
  const r = M.deslocamento(A, B); assert.deepEqual([r.dx, r.dy], [7, -5]);
  const P = M.cinza(recorte(src, W, 0, 10, 160, 150), 160, 150), Q = M.cinza(recorte(src, W, 110, 12, 160, 150), 160, 150);
  const s = M.deslocamento(P, Q); assert.deepEqual([s.dx, s.dy], [110, 2]);
});

test('HDR: a fusão fica com o detalhe da exposição boa em cada região', () => {
  const w = 40, h = 20, esc = new Uint8ClampedArray(w * h * 4), cla = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, t = (x + y) % 2 ? 30 : 0; if (x < 20) { esc.set([128 + t, 120 + t, 110 + t, 255], i); cla.set([255, 255, 255, 255], i); } else { esc.set([0, 0, 0, 255], i); cla.set([140 + t, 130 + t, 120 + t, 255], i); } }
  const o = M.fundirExposicoes([esc, cla], w, h, 2), px = (x, y) => [...o.slice((y * w + x) * 4, (y * w + x) * 4 + 3)];
  assert.ok(px(5, 10)[0] < 200 && px(5, 10)[0] > 100, `esquerda ${px(5, 10)}`); assert.ok(px(35, 10)[0] > 100, `direita ${px(35, 10)}`);
});

test('máscaras de costura e de foco', () => {
  const M2 = M.mascarasCostura([{ x: 0, y: 0, w: 60, h: 20 }, { x: 40, y: 0, w: 60, h: 20 }], 100, 20, null, 4);
  assert.equal(M2[0][10 * 100 + 10], 255); assert.equal(M2[1][10 * 100 + 10], 0); assert.equal(M2[1][10 * 100 + 90], 255); assert.ok(Math.abs(M2[0][10 * 100 + 50] - 127) < 40);
  const w = 30, h = 10, nit = ruido(w, h), liso = new Uint8ClampedArray(w * h * 4).fill(128), a = nit.slice(), b = liso.slice(); for (let y = 0; y < h; y++) for (let x = 15; x < 30; x++) { const i = (y * w + x) * 4; a.set(liso.subarray(i, i + 4), i); b.set(nit.subarray(i, i + 4), i); }
  const F = M.mascarasFoco([a, b], w, h, 1); assert.ok(F[0][5 * w + 3] > 200 && F[1][5 * w + 26] > 200, 'cada metade vem da camada nítida');
});

test('Vetor: distribuir ao longo do caminho, meio-tom, mesma forma, mistura de tintas e réguas da perspectiva', async () => {
  const AC = await import('../../src/js/studio/vetor/aocaminho.js'), C = await import('../../src/js/studio/caminho.js'), cor = await import('../../src/js/studio/cor.js'), PE = await import('../../src/js/studio/vetor/perspectiva.js');
  const d = AC.distribuir({ f: false, p: [C.pt(0, 0), C.pt(100, 0)] }, 3).map((p) => [Math.round(p.x), Math.round(p.y)]); assert.deepEqual(d, [[0, 0], [50, 0], [100, 0]]);
  const q = AC.distribuir(C.retangulo(0, 0, 10, 10)[0], 4); assert.equal(q.length, 4);
  const w = 40, h = 20, px = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set(x < 20 ? [0, 0, 0, 255] : [255, 255, 255, 255], (y * w + x) * 4);
  const mt = AC.meioTom(px, w, h, 4, 0); assert.ok(mt.length > 10 && mt.every(([x]) => x < 22), 'pontos só na metade escura');
  const r1 = C.retangulo(0, 0, 30, 20), r2 = C.retangulo(50, 70, 30, 20), r3 = C.retangulo(0, 0, 31, 20); assert.ok(AC.mesmaForma(r1, r2)); assert.ok(!AC.mesmaForma(r1, r3));
  assert.deepEqual(AC.misturarTintas([[0, 255, 255], [255, 0, 255]], 'solida', 1, cor.rgb2cmyk, cor.cmyk2rgb), [0, 0, 255]);
  const s = AC.misturarTintas([[0, 255, 255], [255, 0, 255]], 'suave', 0, cor.rgb2cmyk, cor.cmyk2rgb); assert.deepEqual(s, [255, 0, 255]);
  assert.equal(PE.reguas(PE.padrao({ x: 0, y: 0, w: 600, h: 400 })).length, 33);
});

test('quarta leva: gerenciador de predefinições, layout de guias na prancheta, intervalo de pranchetas, escala do texto e widget de canto', async () => {
  const AC = await import('../../src/js/studio/vetor/aocaminho.js'), K = await import('../../src/js/studio/vetor/canto.js');
  const l = ['a', 'b', 'c'];
  assert.deepEqual(M.mexer(l, 0, 'baixo'), ['b', 'a', 'c']); assert.deepEqual(M.mexer(l, 0, 'cima'), l); assert.deepEqual(M.mexer(l, 1, 'excluir'), ['a', 'c']); assert.deepEqual(M.mexer(l, 2, 'renomear', (x, n) => n, 'z'), ['a', 'b', 'z']); assert.deepEqual(l, ['a', 'b', 'c'], 'não muda a lista original');
  const g = M.layoutGuias(400, 300, { c: 2, l: 0, g: 20, m: 10 }); assert.deepEqual(g.map((q) => q.p), [10, 190, 210, 390]); assert.ok(g.every((q) => q.v));
  assert.deepEqual(AC.faixaPranchetas('1-2, 4', 5), [0, 1, 3]); assert.deepEqual(AC.faixaPranchetas('', 3), [0, 1, 2]); assert.deepEqual(AC.faixaPranchetas('9', 3), [0, 1, 2]);
  const t = { tipo: 'texto', tam: 10, ent: 12, base: 2, eh: 100, m: [3, 0, 0, 2, 5, 6] }; assert.ok(AC.assarEscala(t)); assert.equal(t.tam, 20); assert.equal(t.ent, 24); assert.equal(t.base, 4); assert.equal(t.eh, 150); assert.deepEqual(t.m, [1, 0, 0, 1, 5, 6]); assert.ok(!AC.assarEscala(t), 'sem escala: nada a fazer');
  const r = C.retangulo(0, 0, 100, 60); assert.equal(K.cantosRetos(r).length, 4);
  const um = K.arredondar(r, 10, new Set(['0:0'])); assert.equal(um[0].p.length, 5); assert.equal(K.cantosRetos(um).length, 3, 'só o canto escolhido');
  const todos = K.arredondar(r, 10, null); assert.equal(todos[0].p.length, 8); assert.equal(K.cantosRetos(todos).length, 0);
  assert.ok(Math.abs(K.kDeT(0, Math.PI / 4)) < 1e-9); assert.ok(K.kDeT(5, Math.PI / 4) > 5, 'num canto reto o meio do arco fica mais perto que a tangente');
});

test('quinta leva: desfoque de demarcador, reiluminar, chama, endireitar, gráficos com projeto e listas definidas', async () => {
  // desfoque de demarcador: linha horizontal borra só na horizontal
  const lis = img(40, 20, (x) => (x % 8 < 4 ? [255, 255, 255] : [0, 0, 0])), hz = M.desfoqueDemarcador(lis, 40, 20, [[[0, 10], [40, 10]]], 16, 0);
  assert.ok(Math.abs(hz[(10 * 40 + 20) * 4] - 128) < 40, 'listras verticais viram cinza ao longo da linha');
  const lisH = img(40, 20, (_x, y) => (y % 8 < 4 ? [255, 255, 255] : [0, 0, 0])), hz2 = M.desfoqueDemarcador(lisH, 40, 20, [[[0, 10], [40, 10]]], 16, 0);
  assert.equal(hz2[(9 * 40 + 20) * 4], lisH[(9 * 40 + 20) * 4], 'listras na direção da linha ficam iguais');
  assert.deepEqual([...M.desfoqueDemarcador(lis, 40, 20, [], 16)], [...lis], 'sem demarcador nada muda');
  // reiluminar: plano com luz padrão fica igual; luz colorida tinge
  const cinza = img(8, 8, () => [100, 100, 100]); assert.equal(M.reiluminar(cinza, 8, 8)[0], 100);
  assert.ok(M.reiluminar(cinza, 8, 8, { cor: [255, 0, 0] })[1] < 5, 'luz vermelha apaga o verde');
  const rampa = img(16, 4, (x) => [x * 16, x * 16, x * 16]), dir = M.reiluminar(rampa, 16, 4, { ang: 0, alt: 30, rel: 8 }), esq = M.reiluminar(rampa, 16, 4, { ang: 180, alt: 30, rel: 8 });
  assert.ok(dir[(1 * 16 + 8) * 4] < esq[(1 * 16 + 8) * 4], 'a encosta que sobe para a direita fica de costas para a luz da direita');
  // chama: sobe a partir da linha, não desce
  const preto = img(30, 60, () => [0, 0, 0]), ch = M.chama(preto, 30, 60, [[[5, 50], [25, 50]]], { larg: 6, alt: 30, tremor: 0 });
  assert.ok(ch[(30 * 30 + 15) * 4] > 50, 'fogo acima da base'); assert.equal(ch[(58 * 30 + 15) * 4], 0, 'nada abaixo da base');
  // endireitar
  assert.deepEqual(M.endireitar([[0, 0], [10, 2], [12, 10], [2, 8]], 'v'), [[1, 0], [11, 2], [11, 10], [1, 8]]);
  assert.deepEqual(M.endireitar([[0, 0], [10, 2], [12, 10], [2, 8]], 'h'), [[0, 1], [10, 1], [12, 9], [2, 9]]);
  // gráficos: projeto repetido (uma cópia por unidade, a última cortada) e marcador
  const G = await import('../../src/js/studio/vetor/graficos.js'), q = D.obj({ ...D.AP, tipo: 'cam', subs: C.retangulo(0, 0, 10, 10), fill: '#cc3300', stroke: null });
  const rep = G.encaixar(q, { x: 0, y: 0, w: 20, h: 25 }, { modo: 'repetir', und: 10, valor: 25 }); assert.equal(rep.length, 3);
  const cx = rep.map((o) => D.caixa(o)); assert.equal(Math.round(cx[0].y + cx[0].h), 25); assert.equal(Math.round(cx[2].h), 5);
  const un = G.encaixar(q, { x: 0, y: 0, w: 40, h: 20 }, { modo: 'uniforme' }), bu = D.caixa(un[0]); assert.deepEqual([bu.x, bu.w, bu.h].map(Math.round), [10, 20, 20]);
  assert.deepEqual(Object.values(D.caixa(G.marcador(q, 50, 50, 8)[0])).map(Math.round), [46, 46, 8, 8]);
  const g = G.desenharGrafico({ t: 'coluna', dados: 'a;10\nb;30', b: { x: 0, y: 0, w: 100, h: 100 }, pc: { o: q, modo: 'repetir', und: 10 } });
  assert.equal(g.filhos.filter((o) => o.fill === '#cc3300').length, 4); assert.equal(g.graf.pc.modo, 'repetir');
  // Página: listas definidas
  const T = await import('../../src/js/studio/pagina/texto.js'), { fluxo } = await import('../../src/js/studio/pagina/compor.js');
  assert.deepEqual([1, 4, 9, 14, 27, 1999].map((n) => T.numeroLista(n, 'I')), ['I', 'IV', 'IX', 'XIV', 'XXVII', 'MCMXCIX']);
  assert.deepEqual([1, 26, 27, 28].map((n) => T.numeroLista(n, 'a')), ['a', 'z', 'aa', 'ab']); assert.equal(T.numeroLista(7, '01'), '07');
  assert.equal(T.rotuloLista({ fmt: 'A', pre: 'Passo ', sep: ')' }, 3), 'Passo C)');
  const tam = (css) => +/([\d.]+)px/.exec(css)[1], env = { medir: (css, t) => t.length * tam(css) * 0.5, asc: (_c, t) => t * 0.8, desc: (_c, t) => t * 0.2 };
  const dd = { ep: T.ESTILOS(), ec: [], grade: { ini: 0, inc: 14 }, listas: [{ id: 'L', nome: 'Passos', fmt: 'i', pre: '', sep: ')', ini: 3 }] };
  const li = (t, a = {}) => ({ ...T.P(t), a: { lista: 'num', lid: 'L', ...a } }), ps = [li('a'), li('b'), { ...T.P('c'), a: { lista: 'num' } }, li('d'), li('e', { ini: true })];
  const marcas = fluxo(dd, ps, [{ q: 'a', c: 0, x: 0, y: 0, w: 200, h: 400, pag: 1 }], env).areas[0].l.map((l) => l.pc.find((p) => p.tipo === 'm')?.t);
  assert.deepEqual(marcas, ['iii)', 'iv)', '1.', 'v)', 'iii)']);
});

test('sexta leva: texto dinâmico, ajustar ao glifo, régua de profundidade e objetos para mascarar', async () => {
  const AC = await import('../../src/js/studio/vetor/aocaminho.js');
  // abóbada: começa e termina na linha de base, sobe no meio; arco: desce no meio; círculo: fechado, centrado no alto
  const ab = AC.curvaDinamica('arch', 100, 0.5)[0].p, ar = AC.curvaDinamica('bow', 100, 0.5)[0].p, ci = AC.curvaDinamica('circle', 100)[0];
  assert.ok(Math.abs(ab[0].y - ab.at(-1).y) < 1e-6 && ab[24].y < ab[0].y, 'abóbada sobe'); assert.ok(ar[24].y > ar[0].y, 'arco desce');
  assert.ok(Math.abs(ab[24].x - 50) < 1e-6 && Math.abs(ab[24].y) < 1e-6, 'meio da abóbada na linha de base, no centro do texto');
  assert.equal(ci.f, true); const ys = ci.p.map((q) => q.y); assert.ok(Math.min(...ys) > -1e-6 && Math.abs(Math.min(...ys)) < 0.5, 'topo do círculo na linha de base');
  // glifo: base, altura x, maiúsculas, ascendente e descendente, e nada para texto girado ou em caminho
  const g = AC.guiasGlifo({ tam: 100, m: [1, 0, 0, 1, 10, 200] }, [{ x: 0, y: 0 }], { x: 0.5, H: 0.7, asc: 0.75, desc: 0.2 });
  assert.deepEqual(g.Y.map(Math.round), [200, 150, 130, 125, 220]); assert.deepEqual(g.X, [10]);
  assert.equal(AC.guiasGlifo({ tam: 10, m: [0, 1, -1, 0, 0, 0] }, [{ x: 0, y: 0 }], { x: 0.5, H: 0.7, asc: 0.75, desc: 0.2 }).Y.length, 0);
  // régua de profundidade: as áreas somam umas depois das outras
  const { profundidades } = await import('../../src/js/studio/pagina/compor.js');
  const P = profundidades([{ l: [{ pi: 0, y: 110, asc: 10, desc: 3 }, { pi: 0, y: 124, asc: 10, desc: 3 }, { pi: 1, y: 138, asc: 10, desc: 3 }] }, { l: [{ pi: 1, y: 510, asc: 10, desc: 3 }, { pi: 2, y: 524, asc: 10, desc: 3 }] }]);
  assert.deepEqual([...P.entries()], [[0, 0], [1, 28], [2, 41 + 14]]);
  // objetos: duas formas sobre fundo claro viram duas caixas, a maior primeiro
  const { caixasObjetos } = await import('../../src/js/studio/foto/segmentar.js');
  const W = 200, H = 120, im = img(W, H, (x, y) => (x > 20 && x < 70 && y > 30 && y < 80 ? [200, 30, 30] : x > 110 && x < 190 && y > 20 && y < 100 ? [30, 60, 200] : [240, 240, 235]));
  const cx = caixasObjetos(im, W, H); assert.equal(cx.length, 2); assert.ok(Math.abs(cx[0].x - 111) < 4 && Math.abs(cx[0].w - 79) < 5, `maior primeiro: ${JSON.stringify(cx[0])}`);
});

test('sétima leva: grande angular, temas de cores, eventos SVG, variáveis e PDF interativo', async () => {
  // grande angular: o centro fica no lugar e os cantos continuam preenchidos (a correção puxa para dentro)
  const g = img(80, 60, (x, y) => (x % 10 < 1 || y % 10 < 1 ? [0, 0, 0] : [250, 250, 250])), o = M.grandeAngular(g, 80, 60, { foco: 12 });
  assert.equal(o[(30 * 80 + 40) * 4], g[(30 * 80 + 40) * 4]); assert.equal(o[3], 255); assert.notDeepEqual([...o], [...g]);
  const A = await import('../../src/js/studio/vetor/aocaminho.js');
  // temas: 5 cores; a tríade gira 120° e a análoga mantém a cor de base no meio
  const tri = A.temaCor('#cc3333', 'triade'), an = A.temaCor('#cc3333', 'analoga');
  assert.equal(tri.length, 5); assert.deepEqual(tri.slice(0, 3), ['#cc3333', '#33cc33', '#3333cc']); assert.equal(an[2], '#cc3333');
  // eventos SVG: só os conhecidos, com aspas escapadas
  assert.equal(A.atributosEventos({ onclick: 'a("x")', onhack: 'b()', onload: ' ' }), ' onclick="a(&quot;x&quot;)"');
  // variáveis: capturar e aplicar
  const t = { id: 't', t: 'Olá', vis: true }, r = { id: 'r', vis: true }, achar = (id) => ({ t, r })[id], vars = [{ id: 'v1', tipo: 'texto', obj: 't' }, { id: 'v2', tipo: 'vis', obj: 'r' }];
  const c1 = A.capturarVariaveis(vars, achar); t.t = 'Tchau'; r.vis = false;
  assert.equal(A.aplicarVariaveis(vars, c1, achar), 2); assert.equal(t.t, 'Olá'); assert.equal(r.vis, true);
  // PDF: transição e ação nomeada
  const P = await import('../../src/js/studio/pdf.js');
  assert.equal(P.textoTrans({ s: 'Push', d: 2, di: 90 }), '/Trans<</Type/Trans/S/Push/D 2/Di 90>>'); assert.equal(P.textoTrans({ s: 'Xyz' }), '');
  assert.equal(P.textoTrans({ s: 'Split', d: 1, dm: 'V' }), '/Trans<</Type/Trans/S/Split/D 1/Dm/V>>');
  assert.equal(P.acaoLink({ n: 'PrevPage' }, [5]), '/A<</S/Named/N/PrevPage>>'); assert.equal(P.acaoLink(0, [7]), '/Dest[7 0 R/Fit]');
});

test('oitava leva: entrelaçar, inflar 3D e margem óptica', async () => {
  const E = await import('../../src/js/studio/vetor/entrelacar.js'), F3 = await import('../../src/js/studio/vetor/efeitos3d.js');
  // dois anéis (traçado grosso) se cruzam em duas zonas, de cima para baixo; a zona marcada ganha um recorte com o de trás
  const anel = (x) => D.obj({ ...D.AP, tipo: 'cam', subs: C.elipse(x, 100, 80, 80), fill: null, stroke: '#000000', sw: 10 }), a = anel(100), b = anel(150);
  const zs = E.zonasCruzamento(a, b); assert.equal(zs.length, 2); assert.ok(C.limites(zs[0]).y < C.limites(zs[1]).y);
  const m = E.montar(a, b, [true, false]); assert.equal(m.n, 2); assert.equal(m.filhos.length, 3); assert.ok(m.filhos[2].recorte && m.filhos[2].entreZ);
  assert.equal(E.zonasCruzamento(anel(0), anel(400)).length, 0);
  // inflar: cascas cada vez menores e mais altas, com a luz crescendo para o centro
  const L = F3.cascasInflar(C.retangulo(0, 0, 100, 60), 6, 40); assert.ok(L.length >= 4);
  for (let i = 1; i < L.length; i++) { assert.ok(C.limites(L[i].subs).w < C.limites(L[i - 1].subs).w); assert.ok(L[i].z > L[i - 1].z && L[i].luz > L[i - 1].luz); }
  assert.equal(L[0].z, 0);
  // margem óptica: só a pontuação do começo e do fim pendura
  assert.ok(D.PEND.test('“') && D.PEND.test(',') && !D.PEND.test('A'));
});

test('nona leva: envelope com malha e paradas de tabulação', async () => {
  const M = await import('../../src/js/studio/vetor/envmalha.js');
  // a superfície passa pelos pontos da grade; a grade regular é a identidade
  const g = M.gradeRegular(3, 2); assert.equal(g.length, 12);
  for (const [u, v] of [[0, 0], [0.4, 0.7], [1, 1], [0.5, 0.5]]) { const [x, y] = M.avaliar(g, 3, 2, u, v); assert.ok(Math.abs(x - u) < 1e-9 && Math.abs(y - v) < 1e-9); }
  const p = g.map((q) => [...q]); p[1] = [1 / 3, -0.5]; const [, y] = M.avaliar(p, 3, 2, 1 / 3, 0); assert.ok(Math.abs(y + 0.5) < 1e-9);
  const div = (s) => s, r = M.aplicarMalha([{ f: false, p: [C.pt(30, 0, 30, 0, 30, 0), C.pt(60, 60, 60, 60, 60, 60)] }], { nx: 3, ny: 2, p }, { x: 0, y: 0, w: 90, h: 60 }, div); assert.ok(Math.abs(C.limites(r).y + 30) < 1e-6, `topo puxado: ${C.limites(r).y}`);
  assert.equal(M.malhaOk({ nx: 2, ny: 2, p: [[0, 0]] }).p.length, 9);
  // tabulações: depois das paradas, de 36 em 36 pt
  assert.deepEqual(D.proximaTab([], 0), { x: 36, al: 'left' }); assert.deepEqual(D.proximaTab([], 40), { x: 72, al: 'left' });
  assert.deepEqual(D.proximaTab([{ x: 100, al: 'right' }], 10), { x: 100, al: 'right' }); assert.equal(D.proximaTab([{ x: 100, al: 'right' }], 120).x, 136);
});
