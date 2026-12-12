// Escritório › Documento: editor em layout de página (A4) que abre e salva .docx.
// A folha é contentEditable; o conteúdo vira modelo (doc-model.js) e o Rust grava o .docx (documento.rs).
import { invoke, pickFile, pickSave } from '../api.js';
import { el, toast, errMsg, confirmBox, ask } from '../util.js';
import { renderDoc, readDoc } from './doc-model.js';
import { libraryFonts } from '../fonts/fonts-load.js';
import { lembrar } from '../files/recentes.js';

const FONTS = ['Calibri', 'Arial', 'Helvetica', 'Georgia', 'Times New Roman', 'Garamond', 'Verdana', 'Courier New'];
const SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72];
const STYLES = [['p', 'Normal'], ['h1', 'Título 1'], ['h2', 'Título 2'], ['h3', 'Título 3'], ['blockquote', 'Citação']];

/** Monta o editor dentro de `root`. `opts.path` abre um .docx; `opts.onTitle(t)` atualiza o título da janela. */
export function createDocumento(root, opts = {}) {
  const S = { path: null, dirty: false };
  const paper = el('div', { class: 'doc-paper', contenteditable: 'true', spellcheck: 'true', lang: 'pt-BR', 'aria-label': 'Documento', role: 'textbox', 'aria-multiline': 'true' });
  const status = el('div', { class: 'doc-status muted' });
  const exec = (cmd, val = null) => { paper.focus(); document.execCommand(cmd, false, val); markDirty(); };

  const name = () => (S.path ? S.path.split('/').pop() : 'Sem título.docx');
  const title = () => opts.onTitle?.((S.dirty ? '• ' : '') + name());
  function markDirty() { if (!S.dirty) { S.dirty = true; title(); } count(); }
  function count() {
    const words = (paper.innerText.match(/\S+/g) || []).length;
    // estimativa: altura da folha em páginas A4 (a folha tem no mínimo uma) + quebras manuais
    const pages = Math.max(1, Math.ceil(paper.scrollHeight / (297 * 96 / 25.4) - 0.02)) + paper.querySelectorAll('hr.page-break').length;
    status.textContent = `${words} palavra${words === 1 ? '' : 's'} · ~${pages} página${pages === 1 ? '' : 's'} · ${S.path ? 'salvo como .docx' : 'ainda não salvo'}${S.dirty ? ' · alterações não salvas' : ''}`;
  }

  // tamanho e fonte: execCommand só conhece tamanhos 1-7; marca com 7 e troca pelo valor em pt
  function applySpanStyle(prop, value) {
    paper.focus();
    document.execCommand('styleWithCSS', false, false);
    document.execCommand('fontSize', false, '7');
    paper.querySelectorAll('font[size="7"]').forEach((f) => {
      const s = document.createElement('span');
      s.style[prop] = value;
      while (f.firstChild) s.append(f.firstChild);
      f.replaceWith(s);
    });
    markDirty();
  }

  async function confirmDiscard() {
    return !S.dirty || confirmBox(`Descartar as alterações em “${name()}”?`, { ok: 'Descartar', danger: true });
  }
  async function newDoc() {
    if (!(await confirmDiscard())) return;
    S.path = null; S.dirty = false;
    renderDoc(paper, { blocks: [] });
    title(); count(); paper.focus();
  }
  async function open(path) {
    if (!path) {
      if (!(await confirmDiscard())) return;
      path = await pickFile([{ name: 'Documento do Word', extensions: ['docx'] }]).catch(() => null);
      if (!path) return;
    }
    try {
      const doc = await invoke('doc_open', { path });
      renderDoc(paper, doc);
      S.path = path; S.dirty = false; lembrar(path, 'office'); title(); count();
    } catch (e) { toast(errMsg(e), true); }
  }
  async function save(as = false) {
    let path = S.path;
    if (!path || as) {
      path = await pickSave(name(), [{ name: 'Documento do Word', extensions: ['docx'] }]).catch(() => null);
      if (!path) return false;
      if (!/\.docx$/i.test(path)) path += '.docx';
    }
    try {
      await invoke('doc_save', { path, doc: readDoc(paper) });
      S.path = path; S.dirty = false; lembrar(path, 'office'); title(); count();
      toast(`Salvo: ${name()}`);
      return true;
    } catch (e) { toast(errMsg(e), true); return false; }
  }
  async function exportPdf() {
    // o CSS de impressão mostra só esta folha; no diálogo do macOS: PDF › Salvar como PDF
    document.body.classList.add('printing-doc');
    paper.classList.add('print-target');
    try { await invoke('doc_print'); } catch (e) { toast(errMsg(e), true); }
    setTimeout(() => { document.body.classList.remove('printing-doc'); paper.classList.remove('print-target'); }, 1500);
  }
  async function insertImage() {
    const p = await pickFile([{ name: 'Imagem', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }]).catch(() => null);
    if (!p) return;
    try {
      const img = await invoke('doc_image', { path: p });
      const tag = new Image();
      tag.src = `data:${img.mime};base64,${img.data}`;
      await tag.decode().catch(() => {});
      const maxW = 600; // cabe na largura útil de uma A4
      const k = Math.min(1, maxW / (tag.naturalWidth || maxW));
      tag.width = Math.round((tag.naturalWidth || 300) * k); tag.height = Math.round((tag.naturalHeight || 200) * k); tag.alt = '';
      const wrap = el('p', { class: 'doc-img' }, tag);
      insertBlock(wrap);
    } catch (e) { toast(errMsg(e), true); }
  }
  async function insertTable() {
    const spec = await ask('Linhas × colunas (ex.: 3x4)', { value: '3x3' });
    const m = /^\s*(\d+)\s*[x×*]\s*(\d+)\s*$/i.exec(spec || '');
    if (!m) return;
    const rows = Math.min(+m[1], 50), cols = Math.min(+m[2], 12);
    const table = el('table', {}, el('tbody', {}, ...Array.from({ length: rows }, () => el('tr', {}, ...Array.from({ length: cols }, () => el('td', {}, el('p', {}, el('br'))))))));
    insertBlock(table);
  }
  function insertBlock(node) {
    paper.focus();
    const sel = getSelection();
    let block = sel.rangeCount ? sel.getRangeAt(0).startContainer : null;
    while (block && block.parentNode !== paper) block = block.parentNode;
    if (block) block.after(node); else paper.append(node);
    if (!node.nextSibling) node.after(el('p', {}, el('br')));
    markDirty();
  }
  function insertPageBreak() {
    const hr = el('hr', { class: 'page-break', contenteditable: 'false', title: 'Quebra de página' });
    insertBlock(hr);
  }
  async function link() {
    const url = await ask('Endereço do link (https://…)', { value: 'https://' });
    if (url && /^(https?:\/\/|mailto:)/.test(url)) exec('createLink', url);
    else if (url) toast('Use um endereço https:// ou mailto:', true);
  }

  // ---------- barra
  const sel = (label, options, onChange) => el('select', { 'aria-label': label, onchange: (e) => { onChange(e.target.value); e.target.selectedIndex = 0; } },
    el('option', { value: '', text: label }), ...options.map(([v, n]) => el('option', { value: v, text: n })));
  const fontSel = sel('Fonte', FONTS.map((f) => [f, f]), (v) => v && applySpanStyle('fontFamily', `"${v.replace(/["\\]/g, '')}"`));
  // famílias baixadas no Fonte entram no fim da lista (e ficam registradas para aparecer na folha)
  libraryFonts().then((lib) => {
    const extra = lib.map((f) => f.family).filter((f) => !FONTS.includes(f));
    if (extra.length) fontSel.append(el('optgroup', { label: 'Baixadas no Typo' }, ...extra.map((f) => el('option', { value: f, text: f }))));
  });
  const b = (text, label, fn, cls = '') => el('button', { class: 'ib ' + cls, text, title: label, 'aria-label': label, onmousedown: (e) => e.preventDefault(), onclick: fn });
  const color = el('input', { type: 'color', value: '#c00000', title: 'Cor do texto', 'aria-label': 'Cor do texto', oninput: (e) => exec('foreColor', e.target.value) });

  const bar = el('div', { class: 'doc-toolbar', role: 'toolbar', 'aria-label': 'Formatação' },
    el('div', { class: 'grp' },
      b('Novo', 'Novo documento', newDoc, 'txt'), b('Abrir', 'Abrir .docx', () => open(), 'txt'), b('Salvar', 'Salvar (⌘S)', () => save(), 'txt'),
      b('Salvar como', 'Salvar como…', () => save(true), 'txt'), b('PDF', 'Exportar PDF (impressão do sistema)', exportPdf, 'txt')),
    el('div', { class: 'grp' }, b('↶', 'Desfazer (⌘Z)', () => exec('undo')), b('↷', 'Refazer (⇧⌘Z)', () => exec('redo'))),
    el('div', { class: 'grp' },
      sel('Estilo', STYLES, (v) => v && exec('formatBlock', v)),
      fontSel,
      sel('Tamanho', SIZES.map((s) => [String(s), `${String(s).replace('.', ',')} pt`]), (v) => v && applySpanStyle('fontSize', `${v}pt`))),
    el('div', { class: 'grp' },
      b('N', 'Negrito (⌘B)', () => exec('bold'), 'fb'), b('I', 'Itálico (⌘I)', () => exec('italic'), 'fi'), b('S', 'Sublinhado (⌘U)', () => exec('underline'), 'fu'),
      b('T', 'Riscado', () => exec('strikeThrough'), 'fs'), color),
    el('div', { class: 'grp' },
      b('⟸', 'Alinhar à esquerda', () => exec('justifyLeft')), b('⟺', 'Centralizar', () => exec('justifyCenter')),
      b('⟹', 'Alinhar à direita', () => exec('justifyRight')), b('☰', 'Justificar', () => exec('justifyFull'))),
    el('div', { class: 'grp' },
      b('•', 'Lista com marcadores', () => exec('insertUnorderedList')), b('1.', 'Lista numerada', () => exec('insertOrderedList')),
      b('⇤', 'Diminuir recuo', () => exec('outdent')), b('⇥', 'Aumentar recuo', () => exec('indent'))),
    el('div', { class: 'grp' },
      b('Tabela', 'Inserir tabela', insertTable, 'txt'), b('Imagem', 'Inserir imagem', insertImage, 'txt'),
      b('Link', 'Inserir link', link, 'txt'), b('Quebra', 'Quebra de página', insertPageBreak, 'txt')));

  paper.addEventListener('input', markDirty);
  paper.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(e.shiftKey); }
  });
  // colar: só texto e estrutura simples (sem estilos externos nem scripts de outras páginas)
  paper.addEventListener('paste', (e) => {
    const text = e.clipboardData?.getData('text/plain');
    if (text == null) return;
    e.preventDefault();
    document.execCommand('insertText', false, text);
  });
  // links abrem na Avalon, não dentro da folha
  paper.addEventListener('click', (e) => { const a = e.target.closest('a[href]'); if (a && (e.metaKey || e.ctrlKey)) { e.preventDefault(); opts.navigate?.(a.href); } });

  root.append(el('div', { class: 'doc-editor' }, bar, el('div', { class: 'doc-desk' }, paper), status));
  renderDoc(paper, { blocks: [] });
  title(); count();
  if (opts.path) open(opts.path);

  return { open, save, isDirty: () => S.dirty, getDoc: () => readDoc(paper), setDoc: (d) => { renderDoc(paper, d); markDirty(); }, paper };
}
