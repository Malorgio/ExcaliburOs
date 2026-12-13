// A página do Arauto no navegador (src-tauri/src/arauto_web) usa arauto-core.js e md.js do app, servidos pelo Rust:
// um nome que suma de lá, ou um import novo neles, quebraria a página sem nenhum erro na compilação.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as core from '../../src/js/communication/arauto-core.js';
import * as md from '../../src/js/md.js';

const ler = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const pagina = ler('src-tauri/src/arauto_web/app.js');

test('tudo o que a página importa existe nos arquivos do app', () => {
  for (const [rota, mod] of [['/app/core.js', core], ['/app/md.js', md]]) {
    const nomes = new RegExp(`import \\{([^}]+)\\} from '${rota}'`).exec(pagina)[1].split(',').map((s) => s.trim());
    for (const n of nomes) assert.ok(n in mod, `${rota} não exporta ${n}`);
  }
});

test('os arquivos servidos não importam nada (o navegador não acharia)', () => {
  for (const p of ['src/js/communication/arauto-core.js', 'src/js/md.js']) assert.doesNotMatch(ler(p), /^\s*import\s/m, p);
});

test('texto de fora não vira HTML: innerHTML só no ícone e na mensagem escapada', () => {
  assert.equal(pagina.match(/innerHTML/g).length, 2);
  const x = core.mencoesHtml(md.renderMarkdown('<img src=x onerror=alert(1)> <@00000000000000000000000000000001>'), [{ id: '0'.repeat(31) + '1', name: '<b>x</b>' }]);
  assert.doesNotMatch(x, /<img|<b>/);
});
