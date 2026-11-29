// Testes do renderizador Markdown (src/js/md.js): é a única saída que vai para innerHTML,
// então tudo que vem do usuário/arquivo precisa sair escapado. Uso: node --test tests/js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown as md } from '../../src/js/md.js';

const noTag = (html, tag) => assert.ok(!new RegExp(`<${tag}[\\s>]`, 'i').test(html), `contém <${tag}>: ${html}`);

test('HTML bruto é escapado em todos os blocos', () => {
  for (const src of ['<script>alert(1)</script>', '# <img src=x onerror=alert(1)>', '- <iframe src=x>', '> <svg onload=alert(1)>', '| <b>a</b> | b |\n|---|---|\n| <script> | x |']) {
    const out = md(src);
    for (const t of ['script', 'img', 'iframe', 'svg', 'b']) noTag(out, t);
    assert.ok(out.includes('&lt;'), out);
  }
});

test('links só aceitam http(s) e não quebram o atributo', () => {
  noTag(md('[x](javascript:alert(1))'), 'a');
  const out = md('[x](https://a.com/"onmouseover="alert(1))');
  assert.ok(!out.includes('" onmouseover'), out);
  assert.ok(!/onmouseover="alert/.test(out), out);
  assert.match(md('[site](https://example.com/p?a=1&b=2)'), /<a href="https:\/\/example\.com\/p\?a=1&amp;b=2" data-ext="1">site<\/a>/);
});

test('alt de imagem e wikilink não escapam do atributo', () => {
  const img = md('![a" onerror="alert(1)](foto.png)', null, { img: (s) => 'asset://' + s });
  assert.ok(!/onerror="alert/.test(img), img);
  const wl = md('[[Nota" onclick="alert(1)]]');
  assert.ok(!/onclick="alert/.test(wl), wl);
});

test('imagem bloqueada sem resolvedor vira texto', () => {
  const out = md('![logo](https://tracker.example/p.gif)');
  noTag(out, 'img');
  assert.ok(out.includes('[imagem: logo]'), out);
});

test('código é escapado e não interpreta Markdown', () => {
  const out = md('```\n<b>**x**</b>\n```');
  assert.ok(out.includes('&lt;b&gt;**x**&lt;/b&gt;'), out);
  assert.ok(md('use `<br>` aqui').includes('<code>&lt;br&gt;</code>'));
});

test('wikilinks marcam notas inexistentes e tags viram span', () => {
  const out = md('Veja [[Existe]] e [[Falta|apelido]] #ideia', new Set(['existe']));
  assert.match(out, /class="wikilink" data-note="Existe">Existe</);
  assert.match(out, /class="wikilink ghost" data-note="Falta">apelido</);
  assert.match(out, /<span class="tag">#ideia<\/span>/);
});

test('estrutura: títulos, listas, tabelas, citação, régua', () => {
  const out = md('## Título\n- um\n- dois\n\n| a | b |\n|---|---|\n| 1 | 2 |\n> citação\n---');
  assert.match(out, /<h2>Título<\/h2>/);
  assert.match(out, /<ul>\n<li>um<\/li>\n<li>dois<\/li>\n<\/ul>/);
  assert.match(out, /<table><thead><tr><th>a<\/th><th>b<\/th><\/tr><\/thead><tbody><tr><td>1<\/td><td>2<\/td><\/tr><\/tbody><\/table>/);
  assert.match(out, /<blockquote>citação<\/blockquote>/);
  assert.match(out, /<hr>/);
  assert.match(md('1. a\n2. b\n- c'), /<ol>\n<li>a<\/li>\n<li>b<\/li>\n<\/ol>\n<ul>\n<li>c<\/li>\n<\/ul>/, 'lista numerada vira <ol>');
});
