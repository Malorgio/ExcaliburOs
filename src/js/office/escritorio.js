// Escritório: suíte de escritório local (motor próprio, formatos abertos do Office).
// Hoje: Documento (.docx). Planilha (.xlsx), Apresentação (.pptx) e PDF ainda não existem e
// aparecem como "em breve", sem fingir que funcionam.
import { pickFile } from '../api.js';
import { el, clear, confirmBox } from '../util.js';
import { createDocumento } from './documento.js';

const MODULES = [
  { id: 'doc', name: 'Documento', ext: '.docx', desc: 'Textos com layout de página, compatível com Word.', ready: true,
    icon: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 11h7M9 14.5h7M9 18h4"/>' },
  { id: 'sheet', name: 'Planilha', ext: '.xlsx', desc: 'Tabelas e fórmulas, compatível com Excel.', ready: false,
    icon: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 9.5h16M4 15h16M10 4v16"/>' },
  { id: 'slides', name: 'Apresentação', ext: '.pptx', desc: 'Slides, compatível com PowerPoint.', ready: false,
    icon: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M12 16v4M8 20h8"/>' },
  { id: 'pdf', name: 'PDF', ext: '.pdf', desc: 'Ler, anotar, juntar e assinar PDFs.', ready: false,
    icon: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M9 16v-4h1.5a1.25 1.25 0 0 1 0 2.5H9"/>' },
];

const svg = (d) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = d; // SVG estático deste arquivo, nunca texto externo
  return s;
};

export async function mount(root, ctx) {
  const box = el('div', { class: 'office' });
  root.append(box);
  let editor = null;

  ctx.beforeClose = async () => !editor?.isDirty() || confirmBox('Fechar sem salvar as alterações do documento?', { ok: 'Fechar sem salvar', danger: true });
  ctx.getText = () => (editor ? editor.paper.innerText : '');

  function openDoc(path) {
    clear(box);
    editor = createDocumento(box, { path, onTitle: (t) => ctx.win.setTitle(t), navigate: ctx.navigate });
    editor.paper.focus();
  }

  function home() {
    editor = null;
    ctx.win.setTitle('');
    clear(box).append(el('div', { class: 'office-home' },
      el('h2', { text: 'Escritório' }),
      el('p', { class: 'muted', text: 'Tudo fica no seu computador, em formatos que o Word, o Excel e o PowerPoint abrem.' }),
      el('div', { class: 'office-grid' }, ...MODULES.map((m) => el('button', {
        class: 'office-tile' + (m.ready ? '' : ' soon'), disabled: !m.ready,
        'aria-label': m.ready ? `Novo ${m.name}` : `${m.name}: em breve`,
        onclick: () => m.id === 'doc' && openDoc(null),
      }, svg(m.icon), el('strong', { text: m.name }), el('span', { class: 'muted', text: m.desc }),
      el('small', { class: 'tag', text: m.ready ? m.ext : 'em breve' })))),
      el('div', { class: 'row', style: 'gap:8px;margin-top:18px' },
        el('button', { class: 'btn primary', text: 'Novo documento', onclick: () => openDoc(null) }),
        el('button', { class: 'btn', text: 'Abrir .docx…', onclick: async () => {
          const path = await pickFile([{ name: 'Documento do Word', extensions: ['docx'] }]).catch(() => null);
          if (path) openDoc(path);
        } }))));
  }

  const p = ctx.payload?.path;
  if (p && /\.docx$/i.test(p)) openDoc(p); else home();
}

export function onOpen() {}
export function unmount() {}
