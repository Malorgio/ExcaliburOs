import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../src/js/studio/pagina/texto.js';
import { fluxo, TAB, CEL, posEmLinha, xEmLinha } from '../../src/js/studio/pagina/compor.js';
const tamDe = (css) => +/([\d.]+)px/.exec(css)[1];
const env = { medir: (css, t) => t.length * tamDe(css) * 0.5, asc: (c, t) => t * 0.8, desc: (c, t) => t * 0.2 };
const d = { ep: [...T.ESTILOS(), { id: 'tit', nome: 'Título', base: 'basico', prox: 'basico', p: { ed: 6 }, c: { tam: 24 } }], ec: [{ id: 'f', nome: 'Forte', base: null, c: { peso: '700' } }], grade: { ini: 0, inc: 14 } };
const area = (w, h, x = {}) => ({ q: 'a', c: 0, x: 0, y: 0, w, h, pag: 1, ...x });
const linhas = (r) => r.areas.flatMap((a) => a.l.map((l) => l.pc.map((p) => p.t).join('').trimEnd()));

test('texto: substituir, formatar e ler de volta', () => {
  let ps = T.deTexto('um dois\ntrês'); assert.equal(T.tam(ps), 12);
  ps = T.substituir(ps, 3, 9, [T.P('X')]); assert.equal(T.texto(ps), 'um Xrês');
  ps = T.formatar(ps, 0, 2, (r) => ({ ...r, a: { ...r.a, peso: '700' } })); assert.equal(ps[0].r.length, 2); assert.equal(ps[0].r[0].t, 'um');
  ps = T.digitar(ps, 2, 2, '!\nfim'); assert.equal(T.texto(ps), 'um!\nfim Xrês'); assert.equal(ps[1].r[0].a.peso, '700');
  ps = T.substituir(ps, 3, 4); assert.equal(T.texto(ps), 'um!fim Xrês'); assert.deepEqual(T.palavra(ps, 4), [3, 6]);
});
test('estilos: herança, estilo de caractere e substituição', () => {
  const p = { e: 'tit', a: { al: 'center' }, r: [{ t: 'a', e: 'f', a: { it: true } }] };
  assert.equal(T.atrP(d, p).ed, 6); assert.equal(T.atrP(d, p).al, 'center'); const c = T.atrC(d, p, p.r[0]); assert.deepEqual([c.tam, c.peso, c.it], [24, '700', true]);
});
test('sílabas em português', () => {
  const sep = (w) => { let o = '', a = 0; for (const i of T.silabas(w)) { o += w.slice(a, i) + '-'; a = i; } return o + w.slice(a); };
  assert.equal(sep('computador'), 'com-pu-ta-dor'); assert.equal(sep('trabalho'), 'tra-ba-lho'); assert.equal(sep('carroça'), 'car-roça'); assert.equal(sep('problema'), 'pro-blema'); assert.equal(sep('aquela'), 'aquela');
});
test('quebra de linha e matéria encadeada, com sobra', () => {
  const ps = T.deTexto('aaa bbb ccc ddd eee fff'), r = fluxo(d, ps, [area(45, 30), area(45, 16, { q: 'b' })], env); // 6 por letra: 7 letras por linha
  assert.deepEqual(linhas(r), ['aaa bbb', 'ccc ddd', 'eee fff']); assert.equal(r.areas[0].l.length, 2); assert.equal(r.sobra, false);
  const s = fluxo(d, ps, [area(45, 16)], env); assert.equal(s.sobra, true); assert.equal(s.pos, 8);
});
test('justificação, recuos e grade de linha de base', () => {
  const ps = [{ ...T.P('aa bb cc dd'), a: { al: 'justify', r1: 6, grade: true } }], r = fluxo(d, ps, [area(45, 100)], env), [a, b] = r.areas[0].l; const u = a.pc.filter((p) => p.tipo === 'p').pop();
  assert.ok(Math.abs(u.x + u.w - 45) < 0.01); assert.equal(a.pc[0].x, 6); assert.equal(a.y % 14, 0); assert.equal(b.y - a.y, 28); // entrelinha 14,4 não cabe em 14: vai para a próxima
});
test('hifenização, quebra de coluna e marcador de página', () => {
  const ps = [{ ...T.P('o computador'), a: { hif: true } }], r = fluxo(d, ps, [area(50, 100)], env); assert.deepEqual(linhas(r), ['o compu-', 'tador']); assert.equal(r.areas[0].l[1].a, 7);
  const q = fluxo(d, T.deTexto(`a${T.X.coluna}b ${T.X.pagina}`), [area(50, 100), area(50, 100, { c: 1 })], env, { marca: () => '12' }); assert.deepEqual(linhas(q), ['a', 'b 12']); assert.equal(q.areas[1].l.length, 1);
});
test('texto em contorno: duas vagas na mesma linha', () => {
  const r = fluxo(d, T.deTexto('aaaa bbbb cccc'), [area(100, 100, { vagas: (a) => (a < 10 ? [[0, 30], [70, 100]] : [[0, 100]]) })], env), l = r.areas[0].l; assert.equal(l[0].y, l[1].y); assert.equal(l[1].pc[0].x, 70); assert.equal(l.length, 3);
});
test('listas, tabulação à direita e capitular', () => {
  const n = fluxo(d, ['a', 'b'].map((t) => ({ ...T.P(t), a: { lista: 'num', re: 18, r1: -18 } })), [area(100, 100)], env); assert.deepEqual(linhas(n), ['1.a', '2.b']); assert.equal(n.areas[0].l[0].pc[1].x, 18); assert.equal(n.areas[0].l[0].pc[0].x, 0);
  const t = fluxo(d, [{ ...T.P('a\tbb'), a: { tabs: [{ p: 90, t: 'right', l: '.' }] } }], [area(100, 100)], env), z = t.areas[0].l[0].pc; assert.equal(z[2].x, 78); assert.equal(z[1].guia, '.');
  const c = fluxo(d, [{ ...T.P('Era uma vez um rei que mandava'), a: { cap: 2 } }], [area(80, 200)], env), L = c.areas[0].l; assert.equal(L[0].pc[0].t, 'E'); assert.ok(L[1].pc[0].x > 5 && L[2].pc[0].x === 0);
});
test('manter com o próximo e linhas juntas', () => {
  const ps = [T.P('a'), { ...T.P('tit'), a: { cp: true } }, T.P('b')], r = fluxo(d, ps, [area(60, 30), area(60, 60, { c: 1 })], env); assert.deepEqual(r.areas.map((a) => a.l.length), [1, 2]);
  const q = fluxo(d, [T.P('a'), { ...T.P('aaa bbb ccc'), a: { manter: true } }], [area(45, 30), area(45, 60, { c: 1 })], env); assert.deepEqual(q.areas.map((a) => a.l.length), [1, 2]);
});
test('tabela: altura das linhas, cabeçalho repetido na outra coluna e texto que continua', () => {
  const t = TAB(5, 2, 100); t.lin[0].t = 'cabecalho'; t.lin[0].cel[0] = CEL({ ps: [T.P('cab')] }); const ps = [{ ...T.P(''), tab: t }, T.P('fim')], r = fluxo(d, ps, [area(100, 70), area(100, 200, { c: 1 })], env);
  assert.equal(r.areas[0].t.length, 1); assert.equal(r.areas[1].t.length, 1); assert.ok(r.areas[1].t[0].cel.some((c) => c.rep && c.l[0].pc[0].t === 'cab')); assert.deepEqual(linhas(r), ['fim']);
});
test('posição e ponto são inversos', () => {
  const r = fluxo(d, T.deTexto('abc def ghi'), [area(45, 100)], env); for (const L of r.areas[0].l) for (let p = L.a; p < L.b; p++) assert.equal(posEmLinha(env, L, xEmLinha(env, L, p)), p);
});
test('linha que não cabe nunca prende a composição', () => { for (const w of [1, 3, 5, 8]) { const r = fluxo(d, T.deTexto('palavra enorme\n\nfim'), [area(w, 4000)], env); assert.ok(r.areas[0].l.length > 0); } });
