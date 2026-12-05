// Ícones de arquivo do Acervo: categoria pela extensão, casos de borda e SVG estático.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileCategory, fileIconSvg, fileTypeLabel, fileExt, CATEGORIES } from '../../src/js/files/icons.js';

const f = (name) => ({ name, is_dir: false });

test('categorias por extensão (maiúsculas, várias extensões)', () => {
  assert.equal(fileCategory({ name: 'Fotos', is_dir: true }), 'pasta');
  assert.equal(fileCategory(f('férias.JPG')), 'imagem');
  assert.equal(fileCategory(f('backup.tar.gz')), 'compactado');
  assert.equal(fileCategory(f('Relatório anual.pdf')), 'pdf');
  assert.equal(fileCategory(f('notas.md')), 'markdown');
  assert.equal(fileCategory(f('main.rs')), 'codigo');
  assert.equal(fileCategory(f('dados.csv')), 'planilha');
  assert.equal(fileCategory(f('aula.key')), 'apresentacao');
  assert.equal(fileCategory(f('Excalibur.dmg')), 'pacote');
  assert.equal(fileCategory(f('ubuntu.torrent')), 'torrent');
});

test('sem extensão, oculto ou desconhecido vira arquivo genérico', () => {
  assert.equal(fileCategory(f('Makefile')), 'arquivo');
  assert.equal(fileCategory(f('.zshrc')), 'arquivo');
  assert.equal(fileCategory(f('coisa.xyz123')), 'arquivo');
  assert.equal(fileCategory(f('')), 'arquivo');
});

test('todo ícone é SVG estático, só traço, e tem nome em pt-BR', () => {
  const sample = { pasta: { is_dir: true }, texto: f('a.txt'), markdown: f('a.md'), codigo: f('a.js'), html: f('a.html'), pdf: f('a.pdf'),
    documento: f('a.docx'), planilha: f('a.xlsx'), apresentacao: f('a.pptx'), compactado: f('a.zip'), imagem: f('a.png'), video: f('a.mp4'),
    audio: f('a.mp3'), fonte: f('a.ttf'), pacote: f('a.dmg'), torrent: f('a.torrent'), arquivo: f('a.zzz') };
  const seen = new Set();
  for (const cat of CATEGORIES) {
    assert.equal(fileCategory(sample[cat]), cat, `amostra de ${cat}`);
    const svg = fileIconSvg(sample[cat]);
    seen.add(svg);
    assert.match(svg, /^<svg viewBox="0 0 24 24" aria-hidden="true">.*<\/svg>$/);
    assert.ok(!/fill="(?!none)|<script|on\w+=/.test(svg), `${cat}: ${svg}`);
  }
  assert.equal(fileTypeLabel(f('a.mp3')), 'Áudio');
  assert.equal(fileTypeLabel({ name: 'Docs', is_dir: true }), 'Pasta');
});

test('selo da extensão na grade: curto, em maiúsculas, vazio para pasta e arquivo sem extensão', () => {
  assert.equal(fileExt({ name: 'relatorio.pdf' }), 'PDF');
  assert.equal(fileExt({ name: 'planilha.xlsx' }), 'XLSX');
  assert.equal(fileExt({ name: 'pagina.markdown' }), 'MARK');
  assert.equal(fileExt({ name: 'Fotos.2024', is_dir: true }), '');
  assert.equal(fileExt({ name: '.zshrc' }), '');
  assert.equal(fileExt({ name: 'LEIAME' }), '');
});
