// Atualização por app (decisão #202): funções puras de tools/apps-catalogo.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerRegistro, lerCssApps, dependencias, fecho, repartir, subir, conflitos, ultimaNota } from '../../tools/apps-catalogo.mjs';

test('lerRegistro pega id, nome, ícone e módulo', () => {
  const r = lerRegistro("  notes: app('Notas', 'notes', () => import('../notes/notes.js'), [1000, 640]),\n");
  assert.deepEqual(r, [{ id: 'notes', nome: 'Notas', icone: 'notes', modulo: 'js/notes/notes.js' }]);
});

test('lerCssApps lê o APP_CSS', () => {
  const css = lerCssApps("export const APP_CSS = {\n  notes: ['apps/notes'], vault: ['bainha'],\n};");
  assert.deepEqual(css, { notes: ['styles/apps/notes.css'], vault: ['styles/bainha.css'] });
});

test('dependencias separa estático de dinâmico', () => {
  const t = "import { a } from './a.js';\nexport { b } from '../b.js';\nconst x = () => import('./c.js');\nusarCss('apps/d');";
  assert.deepEqual(dependencias(t, 'js/x/m.js', 'estatico').sort(), ['js/b.js', 'js/x/a.js']);
  assert.deepEqual(dependencias(t, 'js/x/m.js', 'dinamico').sort(), ['js/x/c.js', 'styles/apps/d.css']);
  assert.equal(dependencias(t, 'js/x/m.js').length, 4);
});

test('fecho para nos arquivos de outro dono', () => {
  const grafo = { 'a.js': ['b.js', 'shell.js'], 'b.js': ['c.css'], 'shell.js': ['z.js'] };
  const s = fecho(['a.js'], (f) => grafo[f] || [], new Set(['shell.js']));
  assert.deepEqual([...s].sort(), ['a.js', 'b.js', 'c.css']);
});

test('repartir: exclusivo fica no app, repetido vira compartilhado, shell nunca vai para app', () => {
  const r = repartir(new Set(['util.js']), { x: new Set(['x.js', 'util.js', 'md.js']), y: new Set(['y.js', 'md.js']) });
  assert.deepEqual(r.apps, { x: ['x.js'], y: ['y.js'] });
  assert.deepEqual(r.compartilhado, ['md.js']);
});

test('subir versão', () => {
  assert.equal(subir('0.1.9', 'patch'), '0.1.10');
  assert.equal(subir('0.1.9', 'minor'), '0.2.0');
  assert.equal(subir('0.1.9', 'major'), '1.0.0');
  assert.throws(() => subir('0.1.0', 'grande'));
});

test('conflitos acusa arquivo com dois donos', () => {
  assert.deepEqual(conflitos([{ id: 'shell', arquivos: ['a'] }, { id: 'notes', arquivos: ['a', 'b'] }]), [{ arquivo: 'a', donos: ['shell', 'notes'] }]);
  assert.deepEqual(conflitos([{ id: 'x', arquivos: ['a'] }, { id: 'y', arquivos: ['b'] }]), []);
});

test('ultimaNota lê a entrada do topo', () => {
  const md = '# Notas\n\n## 0.1.1 · 2026-12-12\n\n- Busca mais rápida.\n\n## 0.1.0 · 2026-12-11\n\n- Primeira versão.\n';
  assert.deepEqual(ultimaNota(md), { versao: '0.1.1', data: '2026-12-12', texto: 'Busca mais rápida.' });
  assert.equal(ultimaNota(''), null);
});
