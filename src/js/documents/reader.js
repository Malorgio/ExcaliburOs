// Document Reader: PDF, Markdown, TXT, HTML e imagens. Anotações e marcadores locais (exportáveis para o Vault).
// Para PDF, navegação/zoom/seleção ficam a cargo do visualizador nativo do sistema (WebKit).
import { invoke, arquivoSrc, pdfBlobSrc, pickFile } from '../api.js';
import { el, clear, toast, errMsg, ask } from '../util.js';
import { renderMarkdown } from '../md.js';
import { iconBtn } from '../icons.js';

let inst = null;
const kindOf = (p) => /\.pdf$/i.test(p) ? 'pdf' : /\.(md|markdown)$/i.test(p) ? 'md' : /\.html?$/i.test(p) ? 'html' : /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(p) ? 'img' : 'txt';

export async function mount(root, ctx) {
  const S = { path: null, name: '', kind: null, text: '', pdf: null, dark: true, zoom: 100, notes: [], marks: [] };
  const body = el('div', { style: 'flex:1;min-height:0;position:relative;overflow:auto' });
  const side = el('div', { style: 'width:210px;flex:none;border-left:1px solid var(--border);overflow:auto;padding:8px;display:none' });
  const find = el('input', { placeholder: 'Buscar no texto…', style: 'width:140px', 'aria-label': 'Buscar no documento' });
  const bDark = iconBtn('contrast', 'Páginas escuras', () => { S.dark = !S.dark; render(); });
  const bar = el('div', { class: 'ed-bar' }, iconBtn('folder', 'Abrir documento', pick), el('span', { class: 'grow muted', text: 'Nenhum documento' }),
    find, iconBtn('minus', 'Diminuir', () => zoom(-10)), iconBtn('plus', 'Aumentar', () => zoom(10)), bDark,
    iconBtn('note', 'Anotar a seleção', annotate), iconBtn('sidebar', 'Sumário e anotações', () => { side.style.display = side.style.display === 'none' ? 'block' : 'none'; }),
    iconBtn('nova', 'Perguntar à Nova sobre este documento', toAi));
  root.append(el('div', { class: 'pdfv', style: 'display:flex;flex-direction:column;height:100%' }, bar, el('div', { style: 'flex:1;display:flex;min-height:0' }, body, side)));
  const title = bar.querySelector('.grow');

  async function pick() {
    const p = await pickFile([{ name: 'Documentos', extensions: ['pdf', 'md', 'markdown', 'txt', 'html', 'htm', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'] }]);
    if (p) openPath(p);
  }

  async function openPath(src) {
    const isUrl = /^https?:\/\//.test(src);
    S.path = src; S.name = src.split('/').pop().split('?')[0] || 'documento'; S.kind = kindOf(S.name); S.pdf = null; S.text = '';
    try {
      if (S.kind === 'pdf') {
        const tor = (await invoke('get_stats')).tor;
        S.pdf = await invoke('pdf_prepare', { source: src, tor });
      } else if (S.kind === 'img') { /* exibido via asset */ }
      else if (!isUrl) S.text = await invoke('fs_read_text', { path: src, maxBytes: 5000000 });
      else throw new Error('Para páginas da web use o navegador; o Reader abre PDFs remotos e arquivos locais.');
    } catch (e) { toast(errMsg(e), true); return; }
    try { S.notes = JSON.parse(localStorage.getItem('exc.ann.' + src) || '[]'); } catch { S.notes = []; }
    title.textContent = S.name; title.classList.remove('muted');
    ctx.win.setTitle(S.name);
    render();
  }

  function render() {
    clear(body); clear(side);
    bDark.classList.toggle('on', S.dark);
    if (!S.kind) return body.append(el('div', { class: 'empty', style: 'padding:30px;text-align:center', text: 'Abra um PDF, Markdown, TXT, HTML ou imagem.' }));
    if (S.kind === 'pdf') {
      const e = el('embed', { type: 'application/pdf', style: 'width:100%;height:100%;border:0' });
      // blob: na memória, nunca asset:// (ver pdfBlobSrc); o anterior é solto ao redesenhar
      if (S.pdfUrl && S.pdfUrlDe === S.pdf.path) e.src = S.pdfUrl;
      else pdfBlobSrc(S.pdf.path).then((s) => { if (S.pdfUrl) URL.revokeObjectURL(S.pdfUrl); S.pdfUrl = s; S.pdfUrlDe = S.pdf.path; e.src = s; }).catch((er) => toast(errMsg(er), true));
      if (S.dark) e.style.filter = 'invert(1) hue-rotate(180deg)';
      body.append(e);
    } else if (S.kind === 'img') {
      const img = el('img', { style: `max-width:${S.zoom}%;border-radius:6px` });
      arquivoSrc(S.path).then((s) => { img.src = s; }).catch((er) => toast(errMsg(er), true));
      body.append(el('div', { style: 'padding:16px;text-align:center' }, img));
    } else if (S.kind === 'html') {
      // HTML local em iframe sem scripts e sem acesso à origem do app
      body.append(el('iframe', { sandbox: '', srcdoc: S.text, style: `width:100%;height:100%;border:0;background:#fff;${S.dark ? 'filter:invert(1) hue-rotate(180deg)' : ''}` }));
    } else {
      const v = el('div', { class: 'preview', style: `font-size:${S.zoom * 0.14}px;max-width:760px;margin:0 auto` });
      if (S.kind === 'md') v.innerHTML = renderMarkdown(S.text); else v.append(el('pre', { style: 'white-space:pre-wrap;font-family:var(--mono)', text: S.text }));
      body.append(v);
      toc(v);
    }
    paintAnn();
  }

  function toc(v) {
    side.append(el('div', { class: 'muted', style: 'font-size:11px', text: 'SUMÁRIO' }));
    const hs = [...v.querySelectorAll('h1,h2,h3')];
    if (!hs.length) side.append(el('div', { class: 'empty', text: 'Sem títulos.' }));
    hs.forEach((h) => side.append(el('div', { class: 'list-item', style: `padding-left:${(Number(h.tagName[1]) - 1) * 10 + 6}px`, text: h.textContent, onclick: () => h.scrollIntoView({ behavior: 'smooth' }) })));
  }

  function paintAnn() {
    side.append(el('div', { class: 'muted', style: 'font-size:11px;margin-top:12px', text: `ANOTAÇÕES (${S.notes.length})` }));
    S.notes.forEach((n, i) => side.append(el('div', { class: 'card', style: 'margin:6px 0;padding:8px' }, el('div', { text: n.text, style: 'font-size:12px;-webkit-user-select:text;user-select:text' }), el('div', { class: 'row', style: 'justify-content:space-between' }, el('span', { class: 'muted', style: 'font-size:10px', text: new Date(n.ts).toLocaleString('pt-BR') }), el('button', { class: 'btn', style: 'padding:0 6px', text: '×', onclick: () => { S.notes.splice(i, 1); saveAnn(); render(); } })))));
    if (S.notes.length) side.append(el('button', { class: 'btn', style: 'width:100%', text: 'Exportar para o Vault', onclick: exportAnn }));
  }
  const saveAnn = () => { try { localStorage.setItem('exc.ann.' + S.path, JSON.stringify(S.notes)); } catch { toast('Sem espaço para salvar anotações.', true); } };

  async function annotate() {
    if (!S.path) return;
    const sel = String(getSelection() || '').trim();
    const text = sel || (await ask('Texto da anotação'));
    if (!text) return;
    S.notes.push({ text, ts: Date.now() }); saveAnn(); side.style.display = 'block'; render();
  }

  async function exportAnn() {
    const name = 'Anotações/' + S.name.replace(/\.[^.]+$/, '') + '.md';
    const md = `# Anotações — ${S.name}\n\n#leitura\n\n` + S.notes.map((n) => `- ${n.text}`).join('\n') + '\n';
    try { await invoke('notes_write', { path: name, content: md }); toast('Exportado para o Vault: ' + name); } catch (e) { toast(errMsg(e), true); }
  }

  async function toAi() {
    if (!S.path) return toast('Abra um documento primeiro.', true);
    try {
      const text = S.kind === 'pdf' ? await invoke('pdf_text', { path: S.pdf.path }) : S.text;
      if (!text) return toast('Este tipo de documento não tem texto para enviar.', true);
      ctx.openApp('ai', { payload: { context: { label: 'Documento: ' + S.name, text } } });
    } catch (e) { toast(errMsg(e), true); }
  }

  const zoom = (d) => { S.zoom = Math.max(50, Math.min(250, S.zoom + d)); render(); };
  find.addEventListener('keydown', (e) => { if (e.key === 'Enter' && find.value) { if (S.kind === 'pdf') toast('Para PDF, use a busca do visualizador (⌘F com o PDF em foco).'); else if (!window.find(find.value)) toast('Não encontrado.'); } });
  ctx.getText = async () => (S.kind === 'pdf' && S.pdf ? invoke('pdf_text', { path: S.pdf.path }) : S.text);

  inst = { openPath, soltar: () => { if (S.pdfUrl) URL.revokeObjectURL(S.pdfUrl); S.pdfUrl = null; } };
  render();
  const p = ctx.payload?.path || ctx.payload?.url;
  if (p) await openPath(p);
}

export function onOpen(opts) { const p = opts?.payload?.path || opts?.payload?.url; if (p) inst?.openPath(p); }
export function unmount() { inst?.soltar(); inst = null; }
