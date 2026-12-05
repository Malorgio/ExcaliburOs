// Estúdio: Ações (gravar comandos com as respostas dos diálogos e repetir).
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.window = { __TAURI__: { core: { invoke: async () => {} }, event: {}, dialog: {} } }; globalThis.document = { createElement: () => ({}), getElementById: () => null };
const AC = await import('../../src/js/studio/acoes.js'), { dialogo, gravador } = await import('../../src/js/studio/ui.js'), { executar } = await import('../../src/js/studio/shell-core.js');

test('só grava o que muda a imagem', () => {
  for (const id of ['image.adjustments.invert', 'filter.blur.gaussianBlur', 'layer.new.layer', 'file.place']) assert.ok(AC.gravavel(id), id);
  for (const id of ['window.panel.layers', 'view.zoomIn', 'edit.undo', 'file.save', 'help.about']) assert.ok(!AC.gravavel(id), id);
});
test('grava comandos e respostas e repete na mesma ordem', async () => {
  const feito = [], cmds = { 'image.inv': { run: () => feito.push('inv') }, 'filter.blur': { run: async () => { const v = await dialogo(null, { campos: [{ k: 'r', padrao: 1 }] }); feito.push('blur' + v.r); } }, 'view.zoomIn': { run: () => feito.push('zoom') } };
  const A = { casca: { atualizar() {} } }; AC.ligarAcoes(A, 'teste', (id) => id); A.acoes.gravando = { i: 0, passos: [] };
  gravador.on = null; await executar(A, cmds, { id: 'image.inv' }); executar(A, cmds, { id: 'view.zoomIn' });
  // o diálogo real guarda a resposta no passo; aqui simulamos o OK com raio 7
  A.acoes.gravando.passos.push({ id: 'filter.blur', r: 'blur', d: [{ r: 7 }] });
  const passos = A.acoes.gravando.passos; A.acoes.gravando = null; gravador.on = null;
  assert.deepEqual(passos.map((p) => p.id), ['image.inv', 'filter.blur']);
  feito.length = 0; await AC.tocar(A, cmds, { nome: 'x', passos }); assert.deepEqual(feito, ['inv', 'blur7']); assert.equal(gravador.fila, null);
  feito.length = 0; await AC.tocar(A, cmds, { nome: 'x', passos: passos.map((p, i) => (i ? p : { ...p, off: true })) }); assert.deepEqual(feito, ['blur7']);
  await assert.rejects(AC.tocar(A, { ...cmds, 'filter.blur': { on: () => false, run() {} } }, { nome: 'x', passos }), /parou em “blur”/);
});
