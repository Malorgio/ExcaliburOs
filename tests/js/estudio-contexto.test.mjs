import { test } from 'node:test';
import assert from 'node:assert/strict';
const { menuContexto } = await import('../../src/js/studio/shell-core.js');

const MENUS = [
  { label: 'Editar', items: [{ label: 'Desfazer', id: 'edit.undo', kbd: '⌘Z' }, { label: 'Colar', id: 'edit.paste', kbd: '⌘V' }] },
  { label: 'Objeto', items: [{ label: 'Transformar', items: [{ label: 'Mover…', id: 'obj.move' }, { label: 'Girar…', id: 'obj.rotate' }] }, { label: 'Agrupar', id: 'obj.group', kbd: '⌘G' }] },
];
const CMDS = { 'edit.undo': { run() {}, on: () => false }, 'edit.paste': { run() {} }, 'obj.move': { run() {} }, 'obj.group': { run() {} } };

test('menu de contexto usa rótulo, atalho e habilitação da barra; omite o que não existe; submenus da barra e próprios', () => {
  const m = menuContexto(['edit.undo', 'sep', 'edit.paste', 'obj.naoexiste', 'sep', 'sep', { menu: ['Objeto', 'Transformar'] }, { label: 'Mais', items: ['obj.group', 'obj.x'] }, { label: 'Ação própria', action() {} }, 'sep'], MENUS, CMDS, {});
  assert.equal(m[0].label, 'Desfazer'); assert.equal(m[0].kbd, '⌘Z'); assert.equal(m[0].disabled, true, 'sem poder rodar: desabilitado');
  assert.equal(m[1], 'sep');
  assert.equal(m[2].label, 'Colar'); assert.equal(m[2].disabled, false);
  assert.equal(m[3], 'sep', 'separadores repetidos viram um');
  assert.equal(m[4].label, 'Transformar');
  const sub = m[4].items();
  assert.deepEqual(sub.map((i) => [i.label, i.disabled]), [['Mover…', false], ['Girar…', true]], 'submenu da barra inteiro; Girar sem comando fica desabilitado');
  assert.deepEqual(m[5].items.map((i) => i.label), ['Agrupar'], 'submenu próprio sem o id inexistente');
  assert.equal(m[6].label, 'Ação própria');
  assert.equal(m.length, 7, 'sem separador no fim');
});
