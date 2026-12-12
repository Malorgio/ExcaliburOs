// Estúdio: suíte criativa local (motor próprio). Cada editor é carregado só quando aberto. O que ainda não existe
// (ready: false) não aparece na tela inicial.
import { pickFile } from '../api.js';
import { el, clear, toast, errMsg } from '../util.js';
import { criarSuite } from '../suite.js';
import { listaRecentes } from '../files/recentes-ui.js';

const MODULES = [
  { id: 'vetor', name: 'Vetor', ext: '.svg', desc: 'Ilustração vetorial: formas, caneta, texto, camadas.', ready: true,
    icon: '<path d="M11 19.1l-4.7-7.4a2 2 0 0 1-.2-1.8l1.7-4.6A2 2 0 0 1 9.7 4h4.6a2 2 0 0 1 1.9 1.3l1.7 4.6a2 2 0 0 1-.2 1.8L13 19.1a1.2 1.2 0 0 1-2 0z"/><circle cx="12" cy="10.5" r="1.6"/><path d="M12 12.1v7.3"/>' },
  { id: 'foto', name: 'Foto', ext: '.psd · .png · .jpg', desc: 'Edição de imagens com camadas, ajustes e pincéis.', ready: true,
    icon: '<rect x="4" y="5" width="16" height="14" rx="3"/><circle cx="9" cy="10" r="1.5"/><path d="M6.5 18.5l6.2-5.9a1.6 1.6 0 0 1 2.2 0L20 17.2"/>' },
  { id: 'pagina', name: 'Página', ext: '.pagina · .pdf', desc: 'Diagramação de revistas, livros e folhetos.', ready: true,
    icon: '<rect x="5" y="4" width="14" height="16" rx="3"/><rect x="8.5" y="7.5" width="3.5" height="3.5" rx=".8"/><path d="M14.8 9.2h1M8.5 14h7M8.5 16.8h4.5"/>' },
  { id: 'som', name: 'Som', ext: '.wav', desc: 'Gravar, cortar e mixar áudio.', ready: false,
    icon: '<path d="M4 10v4M7.5 7v10M11 4v16M14.5 8v8M18 10.5v3M21 11.5v1"/>' },
  { id: 'filme', name: 'Filme', ext: '.webm', desc: 'Montagem de vídeo em linha do tempo.', ready: false,
    icon: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4"/>' },
  { id: 'efeitos', name: 'Efeitos', ext: '.webm', desc: 'Animação e composição de camadas.', ready: false,
    icon: '<circle cx="9" cy="12" r="5"/><circle cx="15" cy="12" r="5"/><path d="M12 8v8"/>' },
];

const svg = (d) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = d; // SVG estático deste arquivo, nunca texto externo
  return s;
};
const CRIAR = {
  foto: async () => (await import('./foto/foto.js')).criarFoto,
  vetor: async () => (await import('./vetor/vetor.js')).criarVetor,
  pagina: async () => (await import('./pagina/pagina.js')).criarPagina,
};

export async function mount(root, ctx) {
  const box = el('div', { class: 'studio' });
  root.append(box);
  const prontos = MODULES.filter((m) => m.ready);
  // um editor por aplicativo: os documentos dele ficam nas abas do próprio editor (decisão #222)
  const suite = criarSuite(box, {
    app: 'studio', nome: 'Estúdio', ctx, modulos: prontos, inicio: home,
    abrir: async (id, path, area) => { const criar = await CRIAR[id](); clear(area.host); return criar(area.host, { path, novo: !path, titulo: area.titulo }); },
    falhou: (id, e) => toast(`${prontos.find((m) => m.id === id).name} não abriu: ${errMsg(e)}`, true),
  });
  ctx.suite = suite;

  function home(no) {
    no.append(
      el('div', { class: 'office-topo' }, el('h2', { text: 'Estúdio' }), el('button', { class: 'btn', text: 'Abrir…', onclick: async () => {
        const path = await pickFile([{ name: 'Ilustrações, imagens e páginas', extensions: ['svg', 'psd', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'pagina'] }]).catch(() => null);
        if (path) abrirArquivo(path);
      } })),
      el('p', { class: 'muted', text: 'Ferramentas criativas que rodam no seu computador e salvam em formatos abertos.' }),
      el('div', { class: 'office-grid' }, ...prontos.map((m) => el('button', {
        class: 'office-tile', 'aria-label': `Novo ${m.name}`, onclick: () => suite.ir(m.id),
      }, svg(m.icon), el('strong', { text: m.name }), el('span', { class: 'muted', text: m.desc }), el('small', { class: 'tag', text: m.ext })))),
      listaRecentes({ filtro: { app: 'studio' }, abrir: abrirArquivo, openApp: ctx.openApp }));
  }
  const tipo = (p) => (/\.svg$/i.test(p) ? 'vetor' : /\.pagina$/i.test(p) ? 'pagina' : /\.(psd|png|jpe?g|webp|gif|bmp)$/i.test(p) ? 'foto' : null);
  /** Com o aplicativo já aberto, o arquivo entra como mais uma aba dele. */
  async function abrirArquivo(path) {
    const id = tipo(path), x = id && suite.abertos().find((y) => y.modulo === id);
    if (!id) return suite.inicio();
    if (!x?.editor) return suite.novo(id, path);
    suite.ir(id);
    await x.editor.A.abrir(path); // já avisa quando não consegue
  }

  if (ctx.payload?.path) await abrirArquivo(ctx.payload.path); else suite.inicio();
}

/** ⌘W fecha a aba do documento, depois o aplicativo (se houver outro aberto), depois a janela. */
export const closeActiveTab = () => { const b = document.querySelector('.win.focused .studio'); return !!b?.excEditor?.fecharAba?.() || !!b?.excSuite?.fecharAtual(); };
export function onOpen() {}
export function unmount(ctx) { ctx?.suite?.destruir(); }
