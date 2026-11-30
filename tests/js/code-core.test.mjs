import { test } from 'node:test';
import assert from 'node:assert/strict';
import { languageOf, languageName, fuzzyScore, quickOpen, filterCommands, relPath, validName, groupHits } from '../../src/js/code/code-core.js';

test('idioma pelo nome', () => {
  assert.equal(languageOf('/a/src/main.rs'), 'rust');
  assert.equal(languageOf('x/App.TSX'), 'typescript');
  assert.equal(languageOf('Dockerfile'), 'dockerfile');
  assert.equal(languageOf('LEIAME'), 'plaintext');
  assert.equal(languageName('cpp'), 'C++');
});

test('ir para arquivo e paleta', () => {
  const files = ['src/js/app.js', 'src/js/windows/wm.js', 'docs/ROADMAP.md', 'src-tauri/src/lib.rs'];
  assert.equal(quickOpen('wm', files)[0], 'src/js/windows/wm.js');
  assert.equal(quickOpen('lib', files)[0], 'src-tauri/src/lib.rs');
  assert.equal(fuzzyScore('zzz', 'abc'), null);
  assert.equal(quickOpen('', files).length, 4);
  const cmds = [{ label: 'Arquivo: Salvar' }, { label: 'Ver: Alternar Barra Lateral' }];
  assert.equal(filterCommands('lateral', cmds)[0].label, 'Ver: Alternar Barra Lateral');
});

test('caminhos, nomes e agrupamento', () => {
  assert.equal(relPath('/u/p/', '/u/p/src/a.js'), 'src/a.js');
  assert.equal(relPath('/u/p', '/u/p'), '');
  assert.ok(validName('novo.js') && validName('pasta/sub.txt'));
  assert.ok(!validName('..') && !validName('a/../b') && !validName('') && !validName('/abs'));
  const g = groupHits([{ file: 'a', line: 1 }, { file: 'b', line: 2 }, { file: 'a', line: 3 }]);
  assert.deepEqual(g.map((x) => [x.file, x.items.length]), [['a', 2], ['b', 1]]);
});
