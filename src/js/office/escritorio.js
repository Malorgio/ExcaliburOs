// Escritório: suíte de escritório local (motor próprio, formatos abertos do Office).
// Hoje: Documento (.docx), Planilha (.xlsx; abre também .xls/.ods), Apresentação (.pptx, com o motor) e PDF (ler,
// reorganizar páginas, anotar, assinar visualmente e juntar; decisão #171, sem depender do motor).
import { invoke, pickFile } from '../api.js';
import { el, clear, confirmBox, toast, errMsg } from '../util.js';
import { createDocumento } from './documento.js';
import { createPlanilha, SHEET_EXT } from './planilha.js';

const SHEET_RE = new RegExp(`\\.(${SHEET_EXT.join('|')})$`, 'i');
const DOC_EXT = ['docx', 'docm', 'dotx', 'doc', 'odt', 'rtf'];
const DOC_RE = new RegExp(`\\.(${DOC_EXT.join('|')})$`, 'i');
const SLIDE_EXT = ['pptx', 'potx', 'ppt'];
const SLIDE_RE = /\.(pptx|potx|ppt)$/i;
const PDF_RE = /\.pdf$/i;

const MODULES = [
  { id: 'doc', name: 'Documento', ext: '.docx', desc: 'Textos com layout de página, compatível com Word.', ready: true,
    icon: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 11h7M9 14.5h7M9 18h4"/>' },
  { id: 'sheet', name: 'Planilha', ext: '.xlsx', desc: 'Tabelas e fórmulas, compatível com Excel.', ready: true,
    icon: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 9.5h16M4 15h16M10 4v16"/>' },
  { id: 'slides', name: 'Apresentação', ext: '.pptx', desc: 'Slides, compatível com PowerPoint.', ready: true, motor: true,
    icon: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M12 16v4M8 20h8"/>' },
  { id: 'pdf', name: 'PDF', ext: '.pdf', desc: 'Ler, anotar, juntar e assinar PDFs.', ready: true,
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
  let editor = null, fechada = false;
  const motor = await invoke('office_engine').catch(() => false);
  ctx.fecharMotor = () => { fechada = true; editor?.fechar?.(); };
  const sair = async () => { if (editor?.isDirty() && !(await confirmBox('Fechar sem salvar as alterações?', { ok: 'Fechar sem salvar', danger: true }))) return; editor?.fechar?.(); home(); };

  ctx.beforeClose = async () => !editor?.isDirty() || confirmBox('Fechar sem salvar as alterações?', { ok: 'Fechar sem salvar', danger: true });
  ctx.getText = () => (editor ? editor.getText() : '');

  async function openDoc(path) {
    if (motor) {
      try {
        const { criarDocumento } = await import('./documento/tela.js');
        const novo = await criarDocumento(box, { path, onTitle: (t) => ctx.win.setTitle(t), navigate: ctx.navigate, sair: () => sair() });
        if (fechada) return void novo.fechar();
        editor = novo; editor.focus(); return;
      } catch (e) { toast(`O motor do Documento não abriu: ${errMsg(e)}`, true); }
    }
    clear(box);
    editor = createDocumento(box, { path, onTitle: (t) => ctx.win.setTitle(t), navigate: ctx.navigate });
    editor.getText = () => editor.paper.innerText;
    editor.paper.focus();
  }
  async function openSheet(path) {
    if (motor) {
      try {
        const { criarPlanilha } = await import('./planilha/tela.js');
        const novo = await criarPlanilha(box, { path, onTitle: (t) => ctx.win.setTitle(t), navigate: ctx.navigate, sair: () => sair() });
        if (fechada) return void novo.fechar();
        editor = novo; editor.focus(); return;
      } catch (e) { toast(`O motor da Planilha não abriu: ${errMsg(e)}`, true); }
    }
    clear(box);
    editor = createPlanilha(box, { path, onTitle: (t) => ctx.win.setTitle(t) });
    editor.focus();
  }
  async function openSlides(path) {
    try {
      const { criarApresentacao } = await import('./apresentacao/tela.js');
      const novo = await criarApresentacao(box, { path, onTitle: (t) => ctx.win.setTitle(t), navigate: ctx.navigate, sair: () => sair() });
      if (fechada) return void novo.fechar();
      editor = novo; editor.focus();
    } catch (e) { toast(`O motor da Apresentação não abriu: ${errMsg(e)}`, true); home(); }
  }
  async function openPdf(path) {
    try {
      const { criarPdf } = await import('./pdf.js');
      const novo = await criarPdf(box, { path, onTitle: (t) => ctx.win.setTitle(t), sair: () => sair() });
      if (fechada) return void novo.fechar();
      editor = novo; editor.focus();
    } catch (e) { toast(`O PDF não abriu: ${errMsg(e)}`, true); home(); }
  }
  const openAny = (path) => (PDF_RE.test(path) ? openPdf(path) : SLIDE_RE.test(path) ? openSlides(path) : SHEET_RE.test(path) ? openSheet(path) : openDoc(path));

  function home() {
    editor = null;
    ctx.win.setTitle('');
    clear(box).append(el('div', { class: 'office-home' },
      el('h2', { text: 'Escritório' }),
      el('p', { class: 'muted', text: 'Tudo fica no seu computador, em formatos que o Word, o Excel e o PowerPoint abrem.' }),
      // o que precisa do motor aparece mesmo sem ele, desabilitado e com o motivo: sumir sem explicar parecia defeito (decisão #170)
      el('div', { class: 'office-grid' }, ...MODULES.filter((m) => m.ready).map((m) => { const sem = m.motor && !motor; return el('button', {
        class: 'office-tile' + (sem ? ' soon' : ''), disabled: sem,
        'aria-label': sem ? `${m.name}: precisa do motor do Escritório` : m.id === 'pdf' ? 'Abrir um PDF' : `${m.id === 'doc' ? 'Novo' : 'Nova'} ${m.name}`,
        title: sem ? 'Precisa do motor do Escritório, que roda no macOS' : null,
        onclick: () => (m.id === 'doc' ? openDoc(null) : m.id === 'sheet' ? openSheet(null) : m.id === 'slides' ? openSlides(null) : m.id === 'pdf' ? openPdf(null) : null),
      }, svg(m.icon), el('strong', { text: m.name }), el('span', { class: 'muted', text: m.desc }),
      el('small', { class: 'tag', text: sem ? 'precisa do motor' : m.ext })); })),
      motor ? null : el('p', { class: 'muted office-sem-motor', text: 'Sem o motor do Escritório nesta máquina: Documento e Planilha abrem na versão básica, sem a faixa de opções, e a Apresentação fica indisponível. O motor roda no macOS e vem junto no app empacotado.' }),
      el('div', { class: 'row', style: 'gap:8px;margin-top:18px' },
        el('button', { class: 'btn', text: 'Abrir…', onclick: async () => {
          const path = await pickFile([{ name: 'Documentos, planilhas, apresentações e PDFs', extensions: [...(motor ? [...DOC_EXT, ...SLIDE_EXT] : ['docx']), ...SHEET_EXT, 'pdf'] }]).catch(() => null);
          if (path) openAny(path);
        } }))));
  }

  const p = ctx.payload?.path;
  if (p && ((motor ? DOC_RE : /\.docx$/i).test(p) || SHEET_RE.test(p) || PDF_RE.test(p) || (motor && SLIDE_RE.test(p)))) openAny(p); else home();
}

export function onOpen() {}
export function unmount(ctx) { ctx?.fecharMotor?.(); }
