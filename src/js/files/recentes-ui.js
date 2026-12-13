// Lista "Abertos recentemente" das telas iniciais do Estúdio e do Escritório (decisão #226).
import { invoke } from '../api.js';
import { el, clear, confirmBox, usarCss } from '../util.js';
import { popMenu } from '../desktop/menu.js';
import { fileIconSvg } from './icons.js';
import { recentes, esquecer, quando } from './recentes.js';

const NOMES = { '~': 'Início', '~/Documents': 'Documentos', '~/Desktop': 'Mesa', '~/Pictures': 'Imagens', '~/Music': 'Músicas', '~/Movies': 'Vídeos' }; // como o sistema mostra
const pastaDe = (p) => { const d = p.replace(/^\/Users\/[^/]+|^\/home\/[^/]+/, '~').replace(/\/[^/]*$/, ''); return NOMES[d] || d.split('/').pop() || '/'; };

/** cfg: { filtro: { app, exts }, abrir(path), openApp(id, opts) }. Devolve o nó, que se redesenha quando o histórico muda. */
export function listaRecentes({ filtro, abrir, openApp }) {
  usarCss('sob-demanda/recentes');
  const no = el('section', { class: 'rc', 'aria-label': 'Abertos recentemente' });
  let vez = 0;
  async function pintar() {
    const minha = ++vez, l = recentes({ ...filtro, n: 40 });
    const info = l.length ? await invoke('fs_itens', { paths: l.map((x) => x.p) }).catch(() => l.map(() => ({}))) : [];
    if (minha !== vez) return;
    clear(no).append(el('header', { class: 'rc-cab' }, el('h3', { text: 'Abertos recentemente' }),
      ...(l.length ? [el('button', { type: 'button', class: 'btn ghost', text: 'Limpar histórico', onclick: async () => {
        if (await confirmBox('Limpar o histórico desta tela? Os arquivos continuam onde estão.', { ok: 'Limpar', danger: false })) esquecer(...recentes(filtro).map((x) => x.p));
      } })] : [])));
    if (!l.length) return no.append(el('p', { class: 'rc-vazio', text: 'Os arquivos que você abrir ou salvar aparecem aqui.' }));
    no.append(el('ul', { class: 'rc-lista', 'data-olhar-grupo': '' }, ...l.map((x, i) => linha(x, info[i]))));
  }
  function linha(x, item) {
    const nome = x.p.split('/').pop(), pasta = pastaDe(x.p), sumiu = !item;
    const ico = el('span', { class: 'rc-ico', 'aria-hidden': 'true' }); ico.innerHTML = fileIconSvg({ name: nome }); // SVG estático
    const menu = (cx, cy) => popMenu(cx, cy, [
      { label: 'Abrir', disabled: sumiu, action: () => abrir(x.p) },
      { label: 'Visualização rápida', kbd: 'Espaço', disabled: sumiu, action: async () => (await import('./rapida.js')).olhar(no.querySelector(`[data-olhar="${CSS.escape(x.p)}"]`), abrir) },
      { label: 'Mostrar no Acervo', disabled: sumiu, action: () => openApp('files', { payload: { path: x.p.replace(/\/[^/]*$/, '') } }) },
      'sep',
      { label: 'Remover do histórico', action: () => esquecer(x.p) },
    ]);
    return el('li', { class: 'rc-item' + (sumiu ? ' sumiu' : ''), oncontextmenu: (e) => { e.preventDefault(); e.stopPropagation(); menu(e.clientX, e.clientY); } },
      el('button', { type: 'button', class: 'rc-abrir', title: x.p, 'data-path': x.p, 'data-olhar': x.p, disabled: sumiu, onclick: () => abrir(x.p) },
        ico, el('span', { class: 'rc-nome', text: nome }),
        el('span', { class: 'rc-pasta', text: sumiu ? 'Não está mais nesta pasta' : pasta }),
        el('span', { class: 'rc-data', text: x.t ? quando(x.t) : '' })),
      el('button', { type: 'button', class: 'rc-mais', 'aria-label': `Mais opções de ${nome}`, title: 'Mais opções', 'aria-haspopup': 'menu',
        onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); menu(r.left, r.bottom + 4); } }, '⋯'));
  }
  const mudou = () => { if (no.isConnected) pintar(); else document.removeEventListener('exc-recentes', mudou); }; // saiu da tela: para de ouvir
  document.addEventListener('exc-recentes', mudou);
  pintar();
  return no;
}
