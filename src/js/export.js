// "Exportar como": converte conteúdo local para formatos abertos, sem rede. Hoje parte de Markdown
// (Notas e respostas da Nova); o .docx usa o mesmo motor do Escritório › Documento (doc-model + documento.rs).
import { invoke, pickSave } from './api.js';
import { toast, errMsg, usarCss } from './util.js';
import { renderMarkdown } from './md.js';
import { readDoc } from './office/doc-model.js';

export const EXPORT_FORMATS = [
  ['docx', 'Word (.docx)'],
  ['pdf', 'PDF (impressão)'],
  ['md', 'Markdown (.md)'],
  ['html', 'Página HTML (.html)'],
];

const safeName = (s) => (String(s || 'Sem título').replace(/[/\\:*?"<>|]+/g, ' ').trim() || 'Sem título').slice(0, 120);

/** Markdown → HTML já escapado (o renderMarkdown escapa o texto antes de montar as tags). */
const toHtml = (md) => renderMarkdown(md, null, { img: () => null }); // imagens externas ficam de fora

/** Markdown → modelo do Documento (mesma conversão DOM → modelo do editor .docx). */
export function markdownToDoc(md) {
  const div = new DOMParser().parseFromString(`<div>${toHtml(md)}</div>`, 'text/html').body.firstElementChild; // DOMParser não executa nada
  return readDoc(div);
}

/** Página HTML completa e autocontida (sem scripts, sem CDN). */
export function markdownToHtmlPage(md, title) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<!doctype html>\n<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<title>${esc(title)}</title><style>body{max-width:720px;margin:40px auto;padding:0 20px;font:16px/1.6 -apple-system,Helvetica,Arial,sans-serif;color:#1b1d22}
pre,code{font-family:Menlo,monospace;background:#f3f4f6;border-radius:4px}pre{padding:12px;overflow:auto}blockquote{border-left:3px solid #c9cdd4;margin:0;padding-left:14px;color:#555}
table{border-collapse:collapse}td,th{border:1px solid #ccd;padding:4px 8px}</style></head>
<body>${toHtml(md)}</body></html>\n`;
}

async function savePath(name, ext, label) {
  let p = await pickSave(`${safeName(name)}.${ext}`, [{ name: label, extensions: [ext] }]).catch(() => null);
  if (!p) return null;
  if (!p.toLowerCase().endsWith('.' + ext)) p += '.' + ext;
  return p;
}

/** Imprime HTML (já escapado) numa folha A4 do Documento; no diálogo do macOS: PDF › Salvar como PDF. */
export async function printHtml(html) {
  await usarCss('folha'); // a folha A4 só carrega quando alguém imprime (decisão #206)
  const paper = document.createElement('div');
  paper.className = 'doc-paper print-target export-print';
  paper.innerHTML = html; // saída do renderMarkdown (escapada) — exceção prevista no CLAUDE.md
  document.body.append(paper);
  document.body.classList.add('printing-doc');
  try { await invoke('doc_print'); } finally { setTimeout(() => { paper.remove(); document.body.classList.remove('printing-doc'); }, 1500); }
}

/** Exporta `md` no formato `kind`. Devolve o caminho gravado (ou null se cancelado). */
export async function exportMarkdown(kind, { md, title }) {
  try {
    if (kind === 'pdf') { await printHtml(toHtml(md)); return null; }
    const fmt = { docx: 'Documento do Word', md: 'Markdown', html: 'Página HTML' }[kind];
    const path = await savePath(title, kind, fmt);
    if (!path) return null;
    if (kind === 'docx') await invoke('doc_save', { path, doc: markdownToDoc(md) });
    else if (kind === 'md') await invoke('fs_write_text', { path, content: md });
    else if (kind === 'html') await invoke('fs_write_text', { path, content: markdownToHtmlPage(md, title) });
    toast(`Exportado: ${path.split('/').pop()}`);
    return path;
  } catch (e) { toast('Não foi possível exportar: ' + errMsg(e), true); return null; }
}

/** Itens de menu "Exportar como ›" prontos para o popMenu. */
export const exportMenuItems = (get) => EXPORT_FORMATS.map(([k, label]) => ({ label, action: () => { const v = get(); if (v) exportMarkdown(k, v); } }));
