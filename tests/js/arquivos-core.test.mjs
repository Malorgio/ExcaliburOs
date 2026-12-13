import test from 'node:test';
import assert from 'node:assert/strict';
import { curto, semSufixo, trocarCaminhos, trocarNoArmazenamento } from '../../src/js/settings/arquivos-core.js';

const pares = [{ de: '/Users/a/Downloads/Excalibur/x.pdf', para: '/Users/a/Excalibur/A/Entrada/x (2).pdf' }, { de: '/Users/a/Downloads/Excalibur', para: '/Users/a/Excalibur/A/Entrada' }];
test('rótulos', () => {
  assert.equal(curto('/Users/ana/Documents'), '~/Documents'); assert.equal(curto('/home/ana'), '~'); assert.equal(curto(''), '');
  assert.equal(semSufixo('Documentos do Mac'), 'Documentos'); assert.equal(semSufixo('Fotos'), 'Fotos');
});
test('troca o caminho mais específico, sem casar prefixo de nome', () => {
  assert.equal(trocarCaminhos('/Users/a/Downloads/Excalibur/x.pdf', pares), '/Users/a/Excalibur/A/Entrada/x (2).pdf');
  assert.equal(trocarCaminhos('["/Users/a/Downloads/Excalibur/y.pdf","/Users/a/Downloads/Excalibur"]', pares), '["/Users/a/Excalibur/A/Entrada/y.pdf","/Users/a/Excalibur/A/Entrada"]');
  assert.equal(trocarCaminhos('/Users/a/Downloads/Excalibur-Dropbox/y', pares), '/Users/a/Downloads/Excalibur-Dropbox/y');
  assert.equal(trocarCaminhos('nada', []), 'nada');
  const aspas = [{ de: '/a/di"a', para: '/b/di"a' }];
  assert.deepEqual(JSON.parse(trocarCaminhos(JSON.stringify(['/a/di"a/z']), aspas)), ['/b/di"a/z']);
});
test('troca chaves e valores do armazenamento', () => {
  const m = new Map([['exc.ann./Users/a/Downloads/Excalibur/x.pdf', '[1]'], ['rec', '["/Users/a/Downloads/Excalibur/z"]'], ['tema', 'claro']]);
  const st = { get length() { return m.size; }, key: (i) => [...m.keys()][i], getItem: (k) => m.get(k), setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  assert.equal(trocarNoArmazenamento(st, pares), 2);
  assert.deepEqual([...m].sort(), [['exc.ann./Users/a/Excalibur/A/Entrada/x (2).pdf', '[1]'], ['rec', '["/Users/a/Excalibur/A/Entrada/z"]'], ['tema', 'claro']].sort());
});
