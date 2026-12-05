// Estúdio: suíte criativa local (motor próprio). Cada editor é carregado só quando aberto. O que ainda não existe
// (ready: false) não aparece na tela inicial.
import { pickFile } from '../api.js';
import { el, clear, confirmBox } from '../util.js';

const MODULES = [
  { id: 'vetor', name: 'Vetor', ext: '.svg', desc: 'Ilustração vetorial: formas, caneta, texto, camadas.', ready: true,
    icon: '<path d="M12 20l-5.5-9.5L9 4h6l2.5 6.5z"/><circle cx="12" cy="11" r="1.4"/><path d="M12 12.5V20"/>' },
  { id: 'foto', name: 'Foto', ext: '.psd · .png · .jpg', desc: 'Edição de imagens com camadas, ajustes e pincéis.', ready: true,
    icon: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-9 8"/>' },
  { id: 'pagina', name: 'Página', ext: '.pagina · .pdf', desc: 'Diagramação de revistas, livros e folhetos.', ready: true,
    icon: '<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M7.5 7h4v4h-4zM14 7.5h2.5M14 10.5h2.5M7.5 14.5h9M7.5 17.5h6"/>' },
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

export async function mount(root, ctx) {
  const box = el('div', { class: 'studio' });
  root.append(box);
  let editor = null;
  ctx.destruirEditor = () => editor?.destruir?.();

  ctx.beforeClose = async () => !editor?.isDirty() || confirmBox('Fechar sem salvar as alterações?', { ok: 'Fechar sem salvar', danger: true });

  const espera = () => { clear(box).append(el('p', { class: 'muted', style: 'margin:auto', text: 'Abrindo…' })); };
  async function openFoto(path) {
    espera(); const { criarFoto } = await import('./foto/foto.js'); clear(box);
    editor?.destruir?.(); editor = criarFoto(box, { path, titulo: (t) => ctx.win.setTitle(t) });
    box.excEditor = editor;
  }
  async function openVetor(path) {
    espera(); const { criarVetor } = await import('./vetor/vetor.js'); clear(box);
    editor?.destruir?.(); editor = criarVetor(box, { path, novo: !path, titulo: (t) => ctx.win.setTitle(t) });
    box.excEditor = editor; // usado pelo autoteste
  }
  async function openPagina(path) {
    espera(); const { criarPagina } = await import('./pagina/pagina.js'); clear(box);
    editor?.destruir?.(); editor = criarPagina(box, { path, novo: !path, titulo: (t) => ctx.win.setTitle(t) });
    box.excEditor = editor;
  }

  function home() {
    editor = null;
    ctx.win.setTitle('');
    clear(box).append(el('div', { class: 'office-home' },
      el('h2', { text: 'Estúdio' }),
      el('p', { class: 'muted', text: 'Ferramentas criativas que rodam no seu computador e salvam em formatos abertos.' }),
      el('div', { class: 'office-grid' }, ...MODULES.filter((m) => m.ready).map((m) => el('button', {
        class: 'office-tile' + (m.ready ? '' : ' soon'), disabled: !m.ready,
        'aria-label': m.ready ? `Novo ${m.name}` : `${m.name}: em breve`,
        onclick: () => ({ vetor: openVetor, foto: openFoto, pagina: openPagina })[m.id]?.(null),
      }, svg(m.icon), el('strong', { text: m.name }), el('span', { class: 'muted', text: m.desc }),
      el('small', { class: 'tag', text: m.ready ? m.ext : 'em breve' })))),
      el('div', { class: 'row', style: 'gap:8px;margin-top:18px' },
        el('button', { class: 'btn primary', text: 'Nova ilustração', onclick: () => openVetor(null) }),
        el('button', { class: 'btn', text: 'Abrir .svg…', onclick: async () => {
          const path = await pickFile([{ name: 'SVG', extensions: ['svg'] }]).catch(() => null);
          if (path) openVetor(path);
        } }))));
  }

  const p = ctx.payload?.path;
  if (p && /\.svg$/i.test(p)) await openVetor(p); else if (p && /\.pagina$/i.test(p)) await openPagina(p); else if (p && /\.(psd|png|jpe?g|webp|gif|bmp)$/i.test(p)) await openFoto(p); else home();
}

/** ⌘W fecha a aba do documento antes da janela. */
export const closeActiveTab = () => !!document.querySelector('.win.focused .studio')?.excEditor?.fecharAba?.();
export function onOpen() {}
export function unmount(ctx) { ctx?.destruirEditor?.(); }
