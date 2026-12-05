// Página: notas de rodapé, variáveis, objetos ancorados, texto condicional, alterações e traçados de tabela.
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.document = { createElement: () => ({ getContext: () => ({ measureText: (t) => ({ width: t.length * 6, fontBoundingBoxAscent: 10, fontBoundingBoxDescent: 3 }) }) }) };
globalThis.window = { __TAURI__: { core: { invoke: async () => {} }, event: {}, dialog: {} } }; globalThis.localStorage = { getItem: () => null, setItem() {} };
const D = await import('../../src/js/studio/pagina/doc.js'), T = await import('../../src/js/studio/pagina/texto.js'), V = await import('../../src/js/studio/vetor/doc.js'), io = await import('../../src/js/studio/pagina/io.js'), { TAB, tracosTab } = await import('../../src/js/studio/pagina/compor.js');
const R = (t, x = {}) => ({ t, e: null, a: {}, ...x }), com = (r, n = 1) => { const d = D.novoDoc({ n }), q = D.quadroDe(d, { x: 40, y: 40, w: 200, h: 120 }); d.camadas[0].filhos.push(q); d.mat[q.mt].ps = [{ ...T.P(''), r }]; return { d, q }; }, dito = (a) => a.l.map((l) => l.pc.map((z) => z.t).join('')).join(' ').replace(/\s+/g, ' ').trim();

test('nota de rodapé: numerada, no pé da coluna e sem o texto passar por cima', () => {
  const { d, q } = com([R('palavra '.repeat(10)), R(T.X.nota, { x: 'n1' }), R(' fim '), R(T.X.nota, { x: 'n2' }), R(' texto'.repeat(60))]); d.notas = { n1: [T.P('primeira')], n2: [T.P('segunda')] };
  const a = D.compor(d, q.mt).areas[0], fim = Math.max(...a.n.map((n) => n.y + n.h)); assert.equal(a.n.length, 2); assert.deepEqual(a.l.flatMap((l) => l.pc).filter((z) => z.nota).map((z) => z.t), ['1', '2']); assert.ok(fim <= 160.01 && fim > 150); assert.ok(Math.max(...a.l.map((l) => l.y)) < a.n[0].y);
});
test('variável: última página e cabeçalho contínuo', () => {
  const { d, q } = com([R(T.X.variavel, { x: 'v1' })], 3); d.vars = [{ id: 'v1', nome: 'U', t: 'ultima' }]; assert.equal(dito(D.compor(d, q.mt).areas[0]), '3');
  const t = d.ep.find((e) => e.nome === 'Título').id, c = D.quadroDe(d, { x: 40, y: 200, w: 200, h: 60 }); d.camadas[0].filhos.push(c); d.mat[c.mt].ps = [T.P('Capítulo um', t)]; d.vars = [{ id: 'v1', nome: 'C', t: 'cabecalho', e: t, q: 'pri' }]; d.ger = 2; assert.equal(dito(D.compor(d, q.mt, Symbol('g'), 0).areas[0]), 'Capítulo um');
});
test('texto condicional oculto e texto excluído não ocupam lugar', () => {
  const { d, q } = com([R('um '), R('dois ', { cond: 'c' }), R('três')]); d.cond = [{ id: 'c', nome: 'C', cor: '#ff0000', vis: true }]; assert.equal(dito(D.compor(d, q.mt).areas[0]), 'um dois três'); d.cond = [{ ...d.cond[0], vis: false }]; assert.equal(dito(D.compor(d, q.mt, Symbol('g')).areas[0]), 'um três');
});
test('alterações: aceitar e rejeitar inserção e exclusão', () => {
  const ps = [{ ...T.P(''), r: [R('a'), R('NOVO', { alt: 'i', quem: 'x' }), R('b'), R('velho', { alt: 'd', quem: 'x' }), R('c')] }], l = T.alteracoes(ps), tudo = (sim) => T.texto(T.resolver(ps, 0, T.tam(ps), sim)); assert.deepEqual(l.map((x) => x.alt), ['i', 'd']); assert.equal(tudo(true), 'aNOVObc'); assert.equal(tudo(false), 'abvelhoc');
});
test('objeto ancorado acompanha o texto', () => {
  const { d, q } = com([R('abc '), R(T.X.ancora, { x: 'k' }), R(' fim')]), o = D.quadroDe(d, { x: 0, y: 0, w: 30, h: 20 }); o.anc = { id: 'k', m: 'linha', y: 0 }; d.camadas[0].filhos.push(o); D.ancorar(d, Symbol('a')); const a = V.caixa(o); d.mat[q.mt].ps = [{ ...T.P(''), r: [R('abcdef '), R(T.X.ancora, { x: 'k' })] }]; D.ancorar(d, Symbol('b')); assert.ok(Math.abs(V.caixa(o).x - a.x - 18) < 0.01); assert.ok(V.caixa(o).y >= 40);
});
test('.pagina guarda notas, variáveis, condições, alterações e âncoras', () => {
  const { d, q } = com([R('a'), R(T.X.nota, { x: 'n1' }), R(T.X.variavel, { x: 'v1' }), R('z', { cond: 'c' }), R('w', { alt: 'i', quem: 'eu' }), R(T.X.ancora, { x: 'k' })], 2); d.notas = { n1: [T.P('nota')] }; d.vars = [{ id: 'v1', nome: 'U', t: 'ultima' }]; d.cond = [{ id: 'c', nome: 'C', cor: '#ff0000', vis: true }]; const o = D.quadroDe(d, { x: 0, y: 0, w: 30, h: 20 }); o.anc = { id: 'k', m: 'linha', y: 0 }; d.camadas[0].filhos.push(o);
  const x = io.revive(JSON.parse(io.paraJson(d))), m = Object.values(x.mat).find((M) => T.texto(M.ps).includes(T.X.nota)), r = m.ps[0].r, de = (c) => r.find((z) => z.t === c); assert.equal(T.texto(x.notas[de(T.X.nota).x]), 'nota'); assert.ok(x.vars.some((v) => v.id === de(T.X.variavel).x && v.t === 'ultima')); assert.ok(x.cond.some((c) => c.id === de('z').cond)); assert.equal(de('w').alt, 'i'); assert.equal(x.camadas[0].filhos.find((f) => f.anc).anc.id, de(T.X.ancora).x);
});
test('traçado de tabela: por lado da célula e diagonal', () => {
  const T0 = { cel: [{ x: 0, y: 0, w: 10, h: 10, b: [null, { w: 3, c: '#ff0000' }, { w: 0 }, null], dg: { t: '\\', w: 1, c: '#00ff00' } }] }, l = tracosTab(T0, TAB(1, 1, 10)); assert.equal(l.length, 4); assert.deepEqual(l.map((x) => x.w), [1, 3, 1, 1]); assert.equal(l[1].c, '#ff0000'); assert.deepEqual([l[3].a, l[3].b], [[0, 0], [10, 10]]);
});

test('sumário: número antes, depois ou sem número', async () => {
  const { linhaToc } = await import('../../src/js/studio/pagina/comandos3.js');
  assert.equal(linhaToc({ num: 'depois', sep: 'pontos' }, 'Cap', '7'), 'Cap\t7'); assert.equal(linhaToc({ num: 'antes', sep: 'espaco' }, 'Cap', '7'), '7 Cap'); assert.equal(linhaToc({ num: 'nenhum' }, 'Cap', '7'), 'Cap');
});
test('traçado de recorte: bordas contra fundo claro e canal alfa', async () => {
  const { tracadoRecorte } = await import('../../src/js/studio/pagina/comandos3.js'), w = 20, h = 20, px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, dentro = x >= 5 && x < 15 && y >= 5 && y < 15; px.set(dentro ? [20, 20, 20, 255] : [255, 255, 255, 255], i); }
  const s = tracadoRecorte(px, w, h, { t: 'arestas', lim: 25 }, 2); assert.equal(s.length, 1); const xs = s[0].p.map((q) => q.x); assert.ok(Math.min(...xs) >= 9 && Math.max(...xs) <= 31);
  for (let i = 0; i < w * h; i++) px[i * 4 + 3] = 0; assert.equal(tracadoRecorte(px, w, h, { t: 'alfa', lim: 10 }).length, 0);
});
test('ler o arquivo guarda encadeamento, quebra, ativos e não imprimível', async () => {
  const io = await import('../../src/js/studio/vetor/io.js'), V = await import('../../src/js/studio/vetor/doc.js'), C = await import('../../src/js/studio/caminho.js');
  const d = V.novoDoc(), a = V.obj({ ...V.AP, ...V.TXT, tipo: 'texto', t: 'x', m: [1, 0, 0, 1, 0, 0], larg: 50, alt: 20 }), b = V.obj({ ...a, id: V.novoId(), t: '' }), r = V.obj({ ...V.AP, tipo: 'cam', subs: C.retangulo(0, 0, 5, 5), quebra: { d: 4, inv: false }, naoImp: true, nota: 'oi' });
  a.prox = b.id; b.ant = a.id; d.camadas[0].filhos.push(a, b, r); d.ativos = [{ id: 'x', nome: 'Logo', ids: [r.id] }];
  const n = io.revive(JSON.parse(JSON.stringify(d))), [a2, b2, r2] = n.camadas[0].filhos;
  assert.equal(a2.prox, b2.id); assert.equal(b2.ant, a2.id); assert.deepEqual(r2.quebra, { d: 4, inv: false }); assert.ok(r2.naoImp); assert.equal(r2.nota, 'oi'); assert.deepEqual(n.ativos[0].ids, [r2.id]);
});
test('texto avançado muda o tamanho do sobrescrito', async () => {
  const D = await import('../../src/js/studio/pagina/doc.js'), T = await import('../../src/js/studio/pagina/texto.js'), d = D.novoDoc({ w: 400, h: 400 }), q = D.quadroDe(d, { x: 20, y: 20, w: 300, h: 200 });
  d.mat[q.mt].ps = [{ ...T.P('x'), r: [T.RUN('x'), { ...T.RUN('2'), a: { pos: 'sup' } }] }]; d.camadas[0].filhos.push(q);
  const k = (g) => D.compor(d, q.mt, g).areas[0].l[0].pc.find((z) => z.t === '2').st.k; const a = k(1); d.tav = { supT: 80 }; assert.ok(Math.abs(a - 0.583) < 1e-6 && Math.abs(k(2) - 0.8) < 1e-6);
});

test('preferências de notas e alterações: padrões e linhas com barra', async () => {
  const { marcasPref, linhasAlteradas, MARCAS0 } = await import('../../src/js/studio/pagina/comandos3.js');
  assert.deepEqual(marcasPref({}), MARCAS0);
  assert.equal(marcasPref({ altBarLado: 'dir', outra: 1 }).altBarLado, 'dir');
  const a = { l: [{ pc: [{ st: {} }] }, { pc: [{ st: { alt: 'i' } }] }, { pc: [{ st: {} }, { st: { alt: 'd' } }] }] };
  assert.deepEqual(linhasAlteradas(a), [1, 2]);
});
