// Mosaico: referências visuais (estilo Pinterest). Coleções, pins em alvenaria, busca, notas e tags.
// As miniaturas são locais; abrir a imagem original carrega do site (e o app avisa). Ver src-tauri/src/mosaico.rs.
import { icon } from '../icons.js';
import { invoke, pickFile, listen } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, ask, abrirModal, fecharModal, encolhivel } from '../util.js';
import { popMenu } from '../desktop/menu.js';

const ico = (d) => { const v = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); v.setAttribute('viewBox', '0 0 24 24'); v.setAttribute('aria-hidden', 'true'); v.setAttribute('class', 'ic'); v.innerHTML = d; return v; }; // SVG estático
const TODOS = '<rect x="4" y="4" width="7" height="9" rx="1.5"/><rect x="13" y="4" width="7" height="5" rx="1.5"/><rect x="4" y="15" width="7" height="5" rx="1.5"/><rect x="13" y="11" width="7" height="9" rx="1.5"/>';
const COLECAO = '<path d="M4 7.5a1.5 1.5 0 0 1 1.5-1.5h4l2 2h7A1.5 1.5 0 0 1 20 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/>';

let inst = null;
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

export async function mount(root, ctx) {
  const S = { cols: [], pins: [], col: null, q: '' };
  const box = el('div', { class: 'mz' });
  root.append(box);
  const call = (c, a) => invoke(c, a).catch((e) => { toast(errMsg(e), true); throw e; });

  async function load() {
    [S.cols, S.pins] = await Promise.all([call('mosaic_collections'), call('mosaic_pins', { collection: S.col, query: S.q })]);
    paint();
  }
  const targetCol = () => S.col ?? S.cols[0]?.id;

  async function addMenu(e) {
    const r = e.currentTarget.getBoundingClientRect();
    popMenu(r.left, r.bottom + 4, [
      { label: 'Imagem por link…', action: async () => {
        const u = await ask('Endereço da imagem (https://…)'); if (!u?.trim()) return;
        toast('Buscando a miniatura…');
        try { await invoke('mosaic_add_url', { collection: targetCol(), src: u.trim(), page: null, title: null }); toast('Fixado.'); load(); } catch (er) { toast(errMsg(er), true); }
      } },
      { label: 'Imagem do computador…', action: async () => {
        const p = await pickFile([{ name: 'Imagem', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'] }]).catch(() => null); if (!p) return;
        try { await invoke('mosaic_add_file', { collection: targetCol(), path: p }); toast('Fixado.'); load(); } catch (er) { toast(errMsg(er), true); }
      } },
      'sep',
      { label: 'Fixar de uma página na Avalon…', action: () => { ctx.openApp('browser'); toast('Na Avalon, use o botão ▦ da barra e clique nas imagens.'); } },
    ]);
  }

  function detail(p) {
    const title = el('input', { value: p.title, placeholder: 'Título', 'aria-label': 'Título' });
    const col = el('select', { 'aria-label': 'Coleção' }, ...S.cols.map((c) => el('option', { value: String(c.id), text: c.name, selected: c.id === p.collection })));
    const tags = el('input', { value: p.tags, placeholder: 'tags separadas por vírgula', 'aria-label': 'Tags' });
    const note = el('textarea', { rows: '4', placeholder: 'Por que esta referência?', 'aria-label': 'Nota' }); note.value = p.note;
    const done = () => { fecharModal(overlay); };
    const save = async () => { await call('mosaic_pin_update', { id: p.id, patch: { title: title.value, note: note.value, tags: tags.value, collection: Number(col.value) } }); done(); load(); };
    const remote = p.src && /^https?:/.test(p.src);
    const overlay = el('div', { class: 'share-overlay', onclick: (e) => { if (e.target === overlay) done(); } },
      el('div', { class: 'mz-detail', role: 'dialog', 'aria-modal': 'true', 'aria-label': p.title || 'Pin' },
        el('div', { class: 'mz-dimg' }, p.thumb ? el('img', { src: p.thumb, alt: p.title || '' }) : el('div', { class: 'muted', text: 'Sem miniatura' })),
        el('div', { class: 'mz-dside' },
          el('button', { class: 'ib mz-x', text: '×', 'aria-label': 'Fechar', onclick: done }),
          title, el('label', { class: 'col' }, el('span', { class: 'muted', text: 'Coleção' }), col),
          el('label', { class: 'col' }, el('span', { class: 'muted', text: 'Tags' }), tags), note,
          p.page ? el('button', { class: 'mz-link', text: `Abrir ${host(p.page)} na Avalon`, onclick: () => { ctx.navigate(p.page); done(); } }) : null,
          el('div', { class: 'muted', style: 'font-size:11px', text: `${p.w}×${p.h} px${remote ? ' · miniatura salva aqui; o original continua no site' : ''}` }),
          el('div', { class: 'row', style: 'flex-wrap:wrap' },
            remote ? el('button', { class: 'btn', text: 'Ver original', title: 'Carrega a imagem do site (o site fica sabendo do acesso)', onclick: () => { ctx.navigate(p.src); done(); } }) : null,
            remote ? el('button', { class: 'btn', text: 'Baixar original', onclick: async () => { try { const path = await invoke('mosaic_download', { id: p.id }); toast('Salvo em Downloads/Excalibur.'); ctx.openFile?.(path); } catch (e) { toast(errMsg(e), true); } } }) : null,
            !remote && p.src ? el('button', { class: 'btn', text: 'Abrir arquivo', onclick: () => ctx.openFile?.(p.src) }) : null),
          el('div', { class: 'row', style: 'justify-content:space-between;margin-top:auto' },
            el('button', { class: 'btn danger', text: 'Excluir', onclick: async () => { if (await confirmBox('Excluir este pin? A imagem original não é afetada.', { ok: 'Excluir' })) { await call('mosaic_pin_delete', { id: p.id }); done(); load(); } } }),
            el('button', { class: 'btn primary', text: 'Salvar', onclick: save })))));
    overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(); });
    abrirModal(overlay); title.focus();
  }

  function colMenu(e, c) {
    e.preventDefault();
    popMenu(e.clientX, e.clientY, [
      { label: 'Renomear…', action: async () => { const n = await ask('Nome da coleção', { value: c.name }); if (n?.trim()) { await call('mosaic_collection_save', { id: c.id, name: n }); load(); } } },
      { label: 'Excluir coleção…', action: async () => {
        if (!(await confirmBox(`Excluir a coleção “${c.name}” e os ${c.count} pin(s) dela? As imagens originais não são afetadas.`, { ok: 'Excluir' }))) return;
        await call('mosaic_collection_delete', { id: c.id }); if (S.col === c.id) S.col = null; load();
      } },
    ]);
  }

  function paint() {
    const total = S.cols.reduce((s, c) => s + c.count, 0);
    const search = el('input', { type: 'search', class: 'mz-search', placeholder: 'Pesquisar referências', value: S.q, 'aria-label': 'Pesquisar referências' });
    let t = 0;
    search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(async () => { S.q = search.value; S.pins = await call('mosaic_pins', { collection: S.col, query: S.q }); paintGrid(); }, 200); });
    const grid = el('div', { class: 'mz-grid' });
    const paintGrid = () => {
      clear(grid).append(...(S.pins.length ? S.pins.map((p) => el('button', { class: 'mz-pin', title: p.title, onclick: () => detail(p) },
        p.thumb ? el('img', { src: p.thumb, alt: p.title || '', loading: 'lazy', style: p.w && p.h ? `aspect-ratio:${p.w}/${p.h}` : '' }) : el('div', { class: 'mz-noimg', text: '?' }),
        el('div', { class: 'mz-cap' }, el('span', { text: p.title || host(p.page) || 'Sem título' }), p.page ? el('small', { text: host(p.page) }) : null)))
        : [el('div', { class: 'mz-empty' }, el('h3', { text: S.q ? 'Nada encontrado.' : 'Nenhuma referência aqui ainda.' }),
          el('p', { class: 'muted', text: 'Na Avalon, clique no botão ▦ da barra, escolha a coleção e clique nas imagens da página. Também dá para adicionar por link ou do computador.' }))]));
    };
    paintGrid();
    clear(box).append(
      encolhivel(el('aside', { class: 'mz-side', 'aria-label': 'Coleções' },
        el('button', { class: 'mz-col' + (S.col == null ? ' on' : ''), onclick: () => { S.col = null; load(); } }, ico(TODOS), el('span', { class: 'lado-texto', text: 'Todos os pins' }), el('small', { class: 'lado-texto', text: String(total) })),
        el('div', { class: 'mz-sec', text: 'Coleções' }),
        ...S.cols.map((c) => el('button', { class: 'mz-col' + (S.col === c.id ? ' on' : ''), onclick: () => { S.col = c.id; load(); }, oncontextmenu: (e) => colMenu(e, c) }, ico(COLECAO), el('span', { class: 'lado-texto', text: c.name }), el('small', { class: 'lado-texto', text: String(c.count) }))),
        el('button', { class: 'mz-col add', onclick: async () => { const n = await ask('Nome da coleção'); if (n?.trim()) { S.col = await call('mosaic_collection_save', { id: null, name: n }); load(); } } }, icon('plus'), el('span', { class: 'lado-texto', text: 'Nova coleção' }))),
        'mosaico', 'as coleções', { icones: true }), // decisão #132
      el('main', { class: 'mz-main' },
        el('header', { class: 'mz-head' }, search, el('button', { class: 'btn primary', text: '+ Adicionar', onclick: addMenu })),
        el('div', { class: 'mz-scroll' }, grid)));
  }

  const un = await listen('mosaico-pinned', () => load());
  inst = { reload: load, un };
  await load();
}
export function onOpen() { inst?.reload(); }
export function unmount() { inst?.un?.(); inst = null; }
