// Escritório: suíte de escritório local (motor próprio, formatos abertos do Office).
// Hoje: Documento (.docx), Planilha (.xlsx; abre também .xls/.ods), Apresentação (.pptx, com o motor) e PDF (ler,
// reorganizar páginas, anotar, assinar visualmente e juntar; decisão #171, sem depender do motor).
import { invoke, pickFile } from '../api.js';
import { el, clear, toast, errMsg } from '../util.js';
import { criarSuite } from '../suite.js';
import { listaRecentes } from '../files/recentes-ui.js';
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
    icon: '<path d="M9 4h4.7a2 2 0 0 1 1.4.6l2.8 2.8a2 2 0 0 1 .6 1.4V17a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z"/><path d="M9.5 10h3M9.5 13h5.5M9.5 16h5.5"/>' },
  { id: 'sheet', name: 'Planilha', ext: '.xlsx', desc: 'Tabelas e fórmulas, compatível com Excel.', ready: true,
    icon: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 9.5h16M4 15h16M10 4v16"/>' },
  { id: 'slides', name: 'Apresentação', ext: '.pptx', desc: 'Slides, compatível com PowerPoint.', ready: true, motor: true,
    icon: '<rect x="4" y="5" width="16" height="11" rx="2.5"/><path d="M12 16v3.5M9 19.5h6"/>' },
  { id: 'pdf', name: 'PDF', ext: '.pdf', desc: 'Ler, anotar, juntar e assinar PDFs.', ready: true,
    icon: '<path d="M9 4h4.7a2 2 0 0 1 1.4.6l2.8 2.8a2 2 0 0 1 .6 1.4V17a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z"/><path d="M10.3 16.3v-4.6h1.7a1.5 1.5 0 0 1 0 3h-1.7"/>' },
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
  const motor = await invoke('office_engine').catch(() => false);
  const nomes = { doc: 'Documento', sheet: 'Planilha', slides: 'Apresentação', pdf: 'PDF' };
  const semMotor = (m) => m.motor && !motor;

  // cada documento aberto tem o próprio editor e continua como estava ao passar para outro (decisão #222)
  const suite = criarSuite(box, {
    app: 'office', nome: 'Escritório', ctx, varios: true, inicio: home, abrir,
    modulos: MODULES.filter((m) => m.ready).map((m) => ({ id: m.id, name: m.name, icon: m.icon, novo: m.id === 'pdf' ? 'Abrir um PDF…' : `${m.id === 'doc' ? 'Novo' : 'Nova'} ${m.name}`,
      desligado: semMotor(m) ? 'Precisa do motor do Escritório, que roda no macOS' : null })),
    falhou: (id, e) => toast(`${nomes[id]} não abriu: ${errMsg(e)}`, true),
  });
  ctx.suite = suite;
  ctx.getText = () => suite.atual()?.editor?.getText?.() || '';

  async function abrir(id, path, area) {
    const no = area.host, opc = { path, onTitle: area.titulo, navigate: ctx.navigate, sair: area.sair };
    if (id === 'pdf') return (await import('./pdf.js')).criarPdf(no, opc);
    if (id === 'slides') return (await import('./apresentacao/tela.js')).criarApresentacao(no, opc);
    if (motor) {
      try { return id === 'doc' ? await (await import('./documento/tela.js')).criarDocumento(no, opc) : await (await import('./planilha/tela.js')).criarPlanilha(no, opc); }
      catch (e) { toast(`O motor ${id === 'doc' ? 'do Documento' : 'da Planilha'} não abriu: ${errMsg(e)}`, true); }
    }
    if (!area.viva()) return null;
    clear(no);
    if (id === 'sheet') return createPlanilha(no, opc);
    const ed = createDocumento(no, opc);
    ed.getText = () => ed.paper.innerText; ed.focus = () => ed.paper.focus();
    return ed;
  }
  const tipo = (p) => (PDF_RE.test(p) ? 'pdf' : SLIDE_RE.test(p) ? (motor ? 'slides' : null) : SHEET_RE.test(p) ? 'sheet' : (motor ? DOC_RE : /\.docx$/i).test(p) ? 'doc' : null);

  const abrirArquivo = (path) => { const t = tipo(path); if (t) suite.novo(t, path); else toast(motor ? 'O Escritório não abre este formato.' : 'Este formato precisa do motor do Escritório, que roda no macOS.', true); };

  function home(no) {
    no.append(
      el('div', { class: 'office-topo' }, el('h2', { text: 'Escritório' }), el('button', { class: 'btn', text: 'Abrir…', onclick: async () => {
        const path = await pickFile([{ name: 'Documentos, planilhas, apresentações e PDFs', extensions: [...(motor ? [...DOC_EXT, ...SLIDE_EXT] : ['docx']), ...SHEET_EXT, 'pdf'] }]).catch(() => null);
        if (path) abrirArquivo(path);
      } })),
      // o que precisa do motor aparece mesmo sem ele, desabilitado e com o motivo na etiqueta e na dica: sumir sem explicar parecia
      // defeito (decisão #170); os dois parágrafos de explicação saíram a pedido de Felipe (#177)
      el('div', { class: 'office-grid' }, ...MODULES.filter((m) => m.ready).map((m) => { const sem = semMotor(m); return el('button', {
        class: 'office-tile' + (sem ? ' soon' : ''), disabled: sem,
        'aria-label': sem ? `${m.name}: precisa do motor do Escritório` : m.id === 'pdf' ? 'Abrir um PDF' : `${m.id === 'doc' ? 'Novo' : 'Nova'} ${m.name}`,
        title: sem ? 'Precisa do motor do Escritório, que roda no macOS' : null,
        onclick: () => suite.novo(m.id),
      }, svg(m.icon), el('strong', { text: m.name }), el('span', { class: 'muted', text: m.desc }),
      el('small', { class: 'tag', text: sem ? 'precisa do motor' : m.ext })); })),
      listaRecentes({ filtro: { app: 'office' }, abrir: abrirArquivo, openApp: ctx.openApp }));
  }

  const p = ctx.payload?.path;
  if (p && tipo(p)) suite.novo(tipo(p), p); else suite.inicio();
}

/** ⌘W fecha o documento da frente quando há outros abertos; com um só, fecha a janela. */
export const closeActiveTab = () => !!document.querySelector('.win.focused .office')?.excSuite?.fecharAtual();
export function onOpen() {}
export function unmount(ctx) { ctx?.suite?.destruir(); }
