import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../../src/js/notes/formatar.js';
import { renderMarkdown as md } from '../../src/js/md.js';

/** "a[b]c" → texto e seleção; e de volta. */
const ler = (s) => { const a = s.indexOf('['), b = s.indexOf(']') - 1; return [s.replace('[', '').replace(']', ''), a, b]; };
const ver = ({ t, a, b }) => t.slice(0, a) + '[' + t.slice(a, b) + ']' + t.slice(b);
const f = (fn, s, ...r) => ver(fn(...ler(s), ...r));

test('negrito e itálico ligam e desligam, pela seleção ou pela palavra', () => {
  assert.equal(f(F.envolver, 'um [dois] três', '**'), 'um **[dois]** três');
  assert.equal(f(F.envolver, 'um **[dois]** três', '**'), 'um [dois] três');
  assert.equal(f(F.envolver, 'um [**dois**] três', '**'), 'um [dois] três');
  assert.equal(f(F.envolver, 'um do[]is três', '**'), 'um **[dois]** três');
  assert.equal(f(F.envolver, 'um[ dois ]três', '*'), 'um *[dois]* três');
  assert.equal(f(F.envolver, '**[dois]**', '*'), '***[dois]***', 'itálico sobre negrito soma, não tira');
  assert.equal(f(F.envolver, '***[dois]***', '*'), '**[dois]**');
  assert.equal(f(F.envolver, '*[dois]*', '**'), '***[dois]***');
  assert.equal(f(F.envolver, '[]', '**'), '**[]**');
  assert.equal(f(F.envolver, '[x]', '<u>', '</u>'), '<u>[x]</u>');
  assert.equal(f(F.envolver, '<u>[x]</u>', '<u>', '</u>'), '[x]');
});

test('marca-texto troca de cor sem empilhar e repetir a cor tira', () => {
  assert.equal(f(F.marcar, 'a [b] c', ''), 'a ==[b]== c');
  assert.equal(f(F.marcar, 'a ==[b]== c', '🟢'), 'a ==🟢[b]== c');
  assert.equal(f(F.marcar, 'a ==🟢[b]== c', '🟢'), 'a [b] c');
  assert.equal(f(F.marcar, 'a ==🟢[b]== c', null), 'a [b] c');
  assert.equal(f(F.marcar, 'a [b] c', null), 'a [b] c');
});

test('títulos, listas e citações valem para todas as linhas tocadas', () => {
  assert.equal(F.titulo('Oi', 1, 1, 2).t, '## Oi');
  assert.equal(F.titulo('## Oi', 4, 4, 3).t, '### Oi');
  assert.equal(F.titulo('## Oi', 4, 4, 2).t, 'Oi');
  assert.equal(F.titulo('## Oi', 4, 4, 0).t, 'Oi');
  assert.equal(F.lista('a\nb\n\nc', 0, 6, 'numero').t, '1. a\n2. b\n\n3. c');
  assert.equal(F.lista('1. a\n2. b', 0, 9, 'tarefa').t, '- [ ] a\n- [ ] b');
  assert.equal(F.lista('- [ ] a\n- [x] b', 0, 15, 'tarefa').t, 'a\nb');
  assert.equal(F.lista('  - a', 4, 4, 'marcador').t, '  a');
  assert.deepEqual(F.lista('', 0, 0, 'tarefa'), { t: '- [ ] ', a: 6, b: 6 });
  assert.equal(F.citar('a\nb', 0, 3).t, '> a\n> b');
  assert.equal(F.citar('> a\n> b', 0, 7).t, 'a\nb');
});

test('blocos ficam em linhas próprias; ligação pede o que falta', () => {
  assert.ok(F.tabela('texto', 5, 5).t.startsWith('texto\n\n| Coluna 1 |'));
  const tab = F.tabela('', 0, 0); assert.equal(tab.t.slice(tab.a, tab.b), 'Coluna 1');
  assert.equal(F.regua('a\n', 2, 2).t, 'a\n\n---\n\n');
  assert.equal(F.codigo('x = 1', 0, 5).t, '```\nx = 1\n```\n\n');
  assert.equal(f(F.ligar, 'ver [site] já'.replace('[', '[')), 'ver [site]([https://]) já'.replace('[https://]', '[https://]'));
  const u = F.ligar('https://a.com', 0, 13); assert.equal(u.t, '[texto](https://a.com)'); assert.equal(u.t.slice(u.a, u.b), 'texto');
});

test('Enter continua a lista e sai no item vazio', () => {
  const e = (s) => F.continuar(s, s.length)?.t;
  assert.equal(e('- a'), '- a\n- ');
  assert.equal(e('- [x] a'), '- [x] a\n- [ ] ');
  assert.equal(e('9. a'), '9. a\n10. ');
  assert.equal(e('> a'), '> a\n> ');
  assert.equal(e('- a\n- '), '- a\n');
  assert.equal(e('texto'), undefined);
});

test('tarefas: a caixinha da visualização muda só a linha dela', () => {
  assert.equal(F.alternarTarefa('a\n- [ ] b\n- [x] c', 1), 'a\n- [x] b\n- [x] c');
  assert.equal(F.alternarTarefa('a\n- [ ] b\n- [x] c', 2), 'a\n- [ ] b\n- [ ] c');
  assert.equal(F.alternarTarefa('a', 9), 'a');
});

test('estatística e sumário', () => {
  assert.deepEqual(F.estatistica(''), { palavras: 0, caracteres: 0, paragrafos: 0, minutos: 0 });
  const e = F.estatistica('# Olá mundo\n\n- [ ] guarda-chuva <u>novo</u>\n');
  assert.equal(e.palavras, 4); assert.equal(e.paragrafos, 2); assert.equal(e.minutos, 1);
  assert.equal(F.estatistica('a '.repeat(1000)).minutos, 5);
  assert.deepEqual(F.sumario('# A\ntexto\n```\n# não\n```\n### **B**'), [{ nivel: 1, texto: 'A', pos: 0 }, { nivel: 3, texto: 'B', pos: 24 }]);
});

test('a camada colorida tem exatamente os caracteres do texto e nada escapa', () => {
  const t = '# T **n**\n- [x] feito ==🟢m==\n1. *i* e ***n i***\n> c ~~r~~ <u>s</u> `<b>**x**</b>`\n```\n<script>x</script>\n```\n[[Nota]] #tag https://a.com/?a=1&b=<img src=x onerror=1>\n2 * 3 * 4';
  const html = F.colorir(t);
  assert.ok(!/<(script|img)/i.test(html), html);
  const texto = html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  assert.equal(texto, t + '\n');
});

test('visualização: tarefas, riscado, sublinhado, marca-texto e títulos até 6', () => {
  const out = md('- [ ] a\n- [x] b\n\n~~r~~ <u>s</u> ==m== ==🔵z==\n###### seis');
  assert.match(out, /<li class="tarefa"><input type="checkbox" disabled[^>]*> a<\/li>/);
  assert.match(out, /<input type="checkbox" checked disabled[^>]*> b/);
  assert.match(out, /<s>r<\/s> <u>s<\/u> <mark class="mk amarelo">m<\/mark> <mark class="mk azul">z<\/mark>/);
  assert.match(out, /<h6>seis<\/h6>/);
  assert.match(md('x\n- [ ] a', null, { tarefas: true }), /<input type="checkbox" data-linha="1"/);
  assert.ok(!/<u /.test(md('<u onclick="x">a</u>')));
});

test('marca-texto não mexe em endereço, imagem nem código', () => {
  assert.match(md('[a](https://x.com/?q==b==c)'), /href="https:\/\/x\.com\/\?q==b==c"/);
  assert.match(md('![a](p==b==.png)', null, { img: (s) => s }), /src="p==b==\.png"/);
  assert.equal(md('`a ==b== ~~c~~`'), '<p><code>a ==b== ~~c~~</code></p>');
  assert.match(md('==**x** e y=='), /<mark class="mk amarelo"><strong>x<\/strong> e y<\/mark>/);
});
