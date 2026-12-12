// Livreiro: biblioteca de EPUB e PDF estilo Kindle (estante redesenhada no layout do app Kindle, decisão #46:
// barra lateral com busca, Biblioteca e Coleções, cartão "continuar lendo"; grade ou lista de capas). Leitor de EPUB paginado
// (tema, fonte, tamanho, margens), sumário, destaques e notas (exportáveis para as Notas). Os livros ficam onde estão.
// O capítulo chega do Rust já limpo (src-tauri/src/livreiro.rs) e roda num iframe SEM scripts, com CSP sem rede.
import { invoke, arquivoSrc, pdfBlobSrc, pickFile, pickFiles, pickFolder } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, ask, overlayHooks, encolhivel, ladoEncolhido } from '../util.js';
import { popMenu } from '../desktop/menu.js';
import { share } from '../share.js';
import { SECOES, STATUS, ORDENS, filtrar, ordenar, contagens, continuar, tituloSecao, concluido } from './livreiro-core.js';
import { iconBtn } from '../icons.js';

const PREFS = 'excalibur.livreiro.prefs'; // só preferências de leitura (conveniência)
const THEMES = { branco: ['#ffffff', '#1b1b1b', '#6b6b6b'], sepia: ['#f4ecd8', '#5b4636', '#8a7660'], escuro: ['#121212', '#d6d6d6', '#8a8a8a'] };
const FONTS = { serif: 'Iowan Old Style, Georgia, "Times New Roman", serif', sans: '-apple-system, "Helvetica Neue", Arial, sans-serif' };
const HL = { amarelo: '#fde68a', azul: '#bfdbfe', rosa: '#fbcfe8', laranja: '#fed7aa' };
const loadPrefs = () => { try { return { theme: 'branco', font: 'serif', size: 19, margin: 48, line: 1.55, ...JSON.parse(localStorage.getItem(PREFS) || '{}') }; } catch { return { theme: 'branco', font: 'serif', size: 19, margin: 48, line: 1.55 }; } };
const ESTANTE = 'excalibur.livreiro.estante'; // só preferências de exibição (conveniência)
const loadEstante = () => { try { return { view: 'grade', sort: 'recent', status: 'todos', bibAberta: true, colAberta: true, ...JSON.parse(localStorage.getItem(ESTANTE) || '{}') }; } catch { return { view: 'grade', sort: 'recent', status: 'todos', bibAberta: true, colAberta: true }; } };
// ícones da estante (SVG estático, grade 24, traço 1.6)
const SV = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const LI = {
  busca: SV('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>'),
  todos: SV('<path d="M5 4v16M9 4v16"/><path d="M13 5l4-1 3 15.5-4 1z"/>'),
  livro: SV('<path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5z"/><path d="M12 6.5v13"/>'),
  documento: SV('<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M9.5 12h6M9.5 15.5h6"/>'),
  lendo: SV('<path d="M4 6h6a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4zM20 6h-6a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h6z"/>'),
  concluido: SV('<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.2l2.4 2.4 4.6-4.8"/>'),
  colecao: SV('<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>'),
  mais: SV('<path d="M12 5v14M5 12h14"/>'),
  seta: SV('<path d="M7 14l5-5 5 5"/>'),
  recarregar: SV('<path d="M19 12a7 7 0 1 1-2.1-5"/><path d="M19 4.5V8h-3.5"/>'),
  filtro: SV('<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>'),
  ordem: SV('<path d="M8 5v14M5 8l3-3 3 3M16 19V5M13 16l3 3 3-3"/>'),
  grade: SV('<path d="M5 5h3v3H5zM10.5 5h3v3h-3zM16 5h3v3h-3zM5 10.5h3v3H5zM10.5 10.5h3v3h-3zM16 10.5h3v3h-3zM5 16h3v3H5zM10.5 16h3v3h-3zM16 16h3v3h-3z"/>'),
  lista: SV('<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>'),
  ok: SV('<path d="M6 12.5l4 4 8-9"/>'),
};
const svgEl = (html, cls = 'lv-ic') => { const s = el('span', { class: cls, 'aria-hidden': 'true' }); s.innerHTML = html; return s; }; // SVG estático acima

let inst = null;

export async function mount(root, ctx) {
  const S = { books: [], colecoes: [], secao: 'todos', q: '', book: null, ...loadEstante() };
  const box = el('div', { class: 'lv' });
  root.append(box);
  const call = (c, a) => invoke(c, a).catch((e) => { toast(errMsg(e), true); throw e; });
  const salvarEstante = () => { try { localStorage.setItem(ESTANTE, JSON.stringify({ view: S.view, sort: S.sort, status: S.status, bibAberta: S.bibAberta, colAberta: S.colAberta })); } catch { /* ignora */ } };

  async function loadBooks() {
    [S.books, S.colecoes] = await Promise.all([call('lv_list'), call('lv_collections').catch(() => [])]);
    if (S.secao.startsWith('c:') && !S.colecoes.includes(S.secao.slice(2))) S.secao = 'todos';
    if (!S.book) paintShelf();
  }
  /** Livros que entraram sem capa (PDF, ou EPUB que não a declara): procura uma vez cada um e mostra quando achar. */
  const buscarCapas = () => invoke('lv_capas').then((n) => { if (n && box.isConnected) loadBooks(); }).catch(() => {});
  async function addPaths(paths) {
    if (!paths?.length) return;
    toast(`Adicionando ${paths.length} arquivo(s)…`);
    const [n, errs] = await call('lv_add', { paths });
    toast(`${n} livro(s) na biblioteca${errs.length ? ` · ${errs.length} não entraram: ${errs.slice(0, 2).join('; ')}` : ''}.`, errs.length > 0 && n === 0);
    loadBooks();
  }
  const importar = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    popMenu(r.left, r.bottom + 4, [
      { label: 'Livros e documentos (EPUB, PDF)…', action: async () => { const p = await pickFiles([{ name: 'Livros', extensions: ['epub', 'pdf'] }]).catch(() => null); addPaths(Array.isArray(p) ? p : p ? [p] : []); } },
      { label: 'Todos de uma pasta…', action: async () => { const d = await pickFolder().catch(() => null); if (d) addPaths(await call('lv_scan', { dir: d })); } },
    ]);
  };
  const setColecao = async (b, nome) => { await call('lv_update', { id: b.id, patch: { collection: nome } }); loadBooks(); };
  const novaColecao = async (paraLivro = null) => {
    const n = await ask('Nome da nova coleção'); if (!n?.trim()) return;
    const nome = await call('lv_collection_create', { name: n }).catch(() => null); if (!nome) return;
    if (paraLivro) await setColecao(paraLivro, nome); else { S.secao = 'c:' + nome; loadBooks(); }
  };

  // ---------- estante
  const capa = (b, mini = false) => (b.cover ? el('img', { src: b.cover, alt: '', loading: 'lazy' })
    : mini ? el('div', { class: 'lv-gen mini' }, svgEl(LI.livro)) : el('div', { class: 'lv-gen' }, el('strong', { text: b.title }), el('span', { text: b.author || '' })));
  const abrir = (b) => (b.missing ? toast('O arquivo deste livro não está mais no lugar. Remova da biblioteca ou devolva o arquivo.', true) : openBook(b));
  const estado = (b) => (concluido(b) ? el('span', { class: 'lv-st ok', title: 'Concluído' }, svgEl(LI.ok), el('span', { text: 'Concluído' }))
    : b.progress > 0 ? el('span', { class: 'lv-st', title: `${Math.round(b.progress * 100)}% lido` }, el('span', { class: 'lv-prog' }, el('i', { style: `width:${Math.round(b.progress * 100)}%` })), el('span', { text: `${Math.round(b.progress * 100)}%` }))
      : el('span', { class: 'lv-st novo', text: b.opened ? 'Não iniciado' : 'Novo' }));
  function bookCard(b) {
    return el('button', { class: 'lv-book' + (b.missing ? ' missing' : ''), draggable: 'true', title: b.missing ? `Arquivo não encontrado: ${b.path}` : `${b.title}${b.author ? ' — ' + b.author : ''}`,
      onclick: () => abrir(b), oncontextmenu: (e) => { e.preventDefault(); bookMenu(e, b); },
      ondragstart: (e) => { e.dataTransfer.setData('text/x-lv-book', String(b.id)); e.dataTransfer.effectAllowed = 'move'; } },
    el('div', { class: 'lv-cover' }, capa(b), b.format === 'pdf' ? el('i', { class: 'lv-fmt', text: 'PDF' }) : null),
    estado(b));
  }
  function bookRow(b) {
    return el('button', { class: 'lv-row' + (b.missing ? ' missing' : ''), role: 'row', draggable: 'true', onclick: () => abrir(b), oncontextmenu: (e) => { e.preventDefault(); bookMenu(e, b); },
      ondragstart: (e) => { e.dataTransfer.setData('text/x-lv-book', String(b.id)); e.dataTransfer.effectAllowed = 'move'; } },
    el('span', { class: 'lv-row-capa' }, capa(b, true)),
    el('span', { class: 'lv-row-tit' }, el('strong', { text: b.title }), el('span', { class: 'muted', text: b.author || '—' })),
    el('span', { class: 'muted lv-row-col', text: b.collection || '' }),
    el('span', { class: 'muted lv-row-fmt', text: b.format.toUpperCase() }),
    estado(b));
  }
  function bookMenu(e, b) {
    popMenu(e.clientX, e.clientY, [
      { label: 'Abrir', disabled: b.missing, action: () => openBook(b) },
      { label: 'Adicionar à coleção', items: [
        ...S.colecoes.map((c) => ({ label: c, checked: b.collection === c, action: () => setColecao(b, c) })),
        ...(S.colecoes.length ? ['sep'] : []),
        { label: 'Nova coleção…', action: () => novaColecao(b) },
        { label: 'Nenhuma', disabled: !b.collection, action: () => setColecao(b, '') },
      ] },
      { label: 'Editar título e autor…', action: async () => {
        const t = await ask('Título', { value: b.title }); if (t == null) return;
        const a = await ask('Autor', { value: b.author }); if (a == null) return;
        await call('lv_update', { id: b.id, patch: { title: t, author: a } }); loadBooks();
      } },
      { label: 'Capa', items: [
        { label: 'Escolher imagem…', action: async () => { const p = await pickFile([{ name: 'Imagens', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'] }]).catch(() => null); if (p) { await call('lv_capa', { id: b.id, path: p }); loadBooks(); } } },
        { label: 'Usar a do arquivo', disabled: b.missing, action: async () => { await call('lv_capa', { id: b.id, path: null }); loadBooks(); } },
      ] },
      { label: concluido(b) ? 'Marcar como não lido' : 'Marcar como concluído', action: async () => { await call('lv_update', { id: b.id, patch: { progress: concluido(b) ? 0 : 1 } }); loadBooks(); } },
      { label: 'Mostrar no Acervo', action: () => ctx.openApp('files', { payload: { path: b.path.replace(/\/[^/]+$/, '') } }) },
      'sep',
      { label: 'Remover da biblioteca…', action: async () => { if (await confirmBox(`Remover “${b.title}” da biblioteca? O arquivo continua no computador; os destaques deste livro são apagados.`, { ok: 'Remover' })) { await call('lv_remove', { id: b.id }); loadBooks(); } } },
    ]);
  }
  function colecaoMenu(e, nome) {
    popMenu(e.clientX, e.clientY, [
      { label: 'Renomear…', action: async () => { const n = await ask('Novo nome da coleção', { value: nome }); if (!n?.trim() || n === nome) return; const r = await call('lv_collection_rename', { from: nome, to: n }).catch(() => null); if (r) { if (S.secao === 'c:' + nome) S.secao = 'c:' + r; loadBooks(); } } },
      { label: 'Excluir coleção…', action: async () => { if (await confirmBox(`Excluir a coleção “${nome}”? Os livros continuam na biblioteca, só saem da coleção.`, { ok: 'Excluir' })) { await call('lv_collection_delete', { name: nome }); loadBooks(); } } },
    ]);
  }

  function paintShelf() {
    ctx.win.setTitle('');
    const cont = contagens(S.books, S.colecoes);
    const lista = ordenar(filtrar(S.books, { secao: S.secao, status: S.status, q: S.q }), S.sort);
    const ir = (secao) => { S.secao = secao; paintShelf(); };
    const nav = (secao, icone, nome, n, extra = {}) => el('button', { class: 'lv-nav' + (S.secao === secao ? ' on' : ''), 'aria-current': S.secao === secao ? 'page' : null, onclick: () => ir(secao), ...extra },
      svgEl(icone), el('span', { class: 't', text: nome }), el('span', { class: 'n', text: String(n) }));
    const grupo = (rotulo, aberto, alternar, ...itens) => el('div', { class: 'lv-grupo' },
      el('button', { class: 'lv-grupo-cab', 'aria-expanded': String(aberto), onclick: alternar }, el('span', { text: rotulo }), svgEl(LI.seta, 'lv-ic seta' + (aberto ? '' : ' fechada'))),
      aberto || ladoEncolhido('livreiro') ? el('div', { class: 'lv-grupo-itens' }, ...itens) : null); // encolhida: só os ícones, sempre à vista

    const busca = el('input', { type: 'search', class: 'campo-nu', placeholder: 'Pesquisar', value: S.q, 'aria-label': 'Pesquisar título ou autor' });
    busca.addEventListener('input', () => { S.q = busca.value; const p = busca.selectionStart; paintShelf(); const i = box.querySelector('.lv-busca input'); i.focus(); i.setSelectionRange(p, p); });
    const dropColecao = (nome) => ({
      ondragover: (e) => { if (e.dataTransfer.types.includes('text/x-lv-book')) { e.preventDefault(); e.currentTarget.classList.add('alvo'); } },
      ondragleave: (e) => e.currentTarget.classList.remove('alvo'),
      ondrop: (e) => { e.preventDefault(); e.currentTarget.classList.remove('alvo'); const b = S.books.find((x) => String(x.id) === e.dataTransfer.getData('text/x-lv-book')); if (b && b.collection !== nome) setColecao(b, nome); },
      oncontextmenu: (e) => { e.preventDefault(); colecaoMenu(e, nome); },
    });
    const ultimo = continuar(S.books);
    const lateral = encolhivel(el('aside', { class: 'lv-lado', 'aria-label': 'Biblioteca e coleções' },
      el('label', { class: 'lv-busca' }, svgEl(LI.busca), busca),
      el('nav', { class: 'lv-lado-nav' },
        grupo('Biblioteca', S.bibAberta, () => { S.bibAberta = !S.bibAberta; salvarEstante(); paintShelf(); },
          ...SECOES.map((s) => nav(s.id, LI[s.icone], s.nome, cont.secoes[s.id]))),
        el('div', { class: 'lv-sep' }),
        grupo('Coleções', S.colAberta, () => { S.colAberta = !S.colAberta; salvarEstante(); paintShelf(); },
          el('button', { class: 'lv-nav nova', onclick: () => novaColecao() }, svgEl(LI.mais), el('span', { class: 't', text: 'Nova coleção' })),
          ...Object.keys(cont.colecoes).sort((a, b) => a.localeCompare(b, 'pt-BR')).map((c) => nav('c:' + c, LI.colecao, c, cont.colecoes[c], dropColecao(c))))),
      ultimo ? el('button', { class: 'lv-ultimo', title: 'Continuar lendo', onclick: () => abrir(ultimo) },
        el('span', { class: 'lv-ultimo-capa' }, capa(ultimo, true)),
        el('span', { class: 'lv-ultimo-txt' }, el('strong', { text: ultimo.title }), el('span', { class: 'muted', text: ultimo.author || `${Math.round(ultimo.progress * 100)}% lido` }))) : null),
      'livreiro', 'a biblioteca', { icones: true, aoMudar: () => paintShelf() }); // decisão #132

    const iconeBtn = (icone, rotulo, onclick, ativo = false) => el('button', { class: 'lv-tb' + (ativo ? ' on' : ''), 'aria-label': rotulo, title: rotulo, onclick }, svgEl(icone));
    const menuDe = (opcoes, atual, aplicar) => (e) => { const r = e.currentTarget.getBoundingClientRect(); popMenu(r.right - 220, r.bottom + 4, opcoes.map(([v, t]) => ({ label: t, checked: atual === v, action: () => { aplicar(v); salvarEstante(); paintShelf(); } }))); };
    const vazio = el('div', { class: 'lv-empty' },
      el('h3', { text: S.books.length ? 'Nada por aqui.' : 'Sua biblioteca está vazia.' }),
      el('p', { class: 'muted', text: S.books.length ? (S.secao.startsWith('c:') ? 'Arraste livros para esta coleção na barra lateral, ou use o botão direito num livro › Adicionar à coleção.' : 'Mude a busca ou o filtro.') : 'Importe arquivos EPUB e PDF (ou uma pasta inteira). Eles continuam onde estão; o Livreiro guarda só a capa, o progresso, as coleções e os seus destaques.' }),
      S.books.length ? null : el('button', { class: 'lv-importar', text: 'Importar', onclick: importar }));
    const conteudo = !lista.length ? vazio
      : S.view === 'lista' ? el('div', { class: 'lv-lista', role: 'table', 'aria-label': 'Livros' }, ...lista.map(bookRow))
        : el('div', { class: 'lv-grid' }, ...lista.map(bookCard));
    const principal = el('section', { class: 'lv-main' },
      el('header', { class: 'lv-topo' },
        el('h2', { text: tituloSecao(S.secao) }),
        iconeBtn(LI.recarregar, 'Atualizar a biblioteca', () => loadBooks().then(() => toast('Biblioteca atualizada.'))),
        el('span', { style: 'flex:1' }),
        S.status !== 'todos' ? el('button', { class: 'lv-chip on', title: 'Tirar o filtro', text: `${STATUS.find(([v]) => v === S.status)[1]} ×`, onclick: () => { S.status = 'todos'; salvarEstante(); paintShelf(); } }) : null,
        el('button', { class: 'lv-importar', text: 'Importar', onclick: importar }),
        iconeBtn(LI.filtro, 'Filtrar por situação', menuDe(STATUS, S.status, (v) => { S.status = v; }), S.status !== 'todos'),
        iconeBtn(LI.ordem, 'Ordenar', menuDe(ORDENS, S.sort, (v) => { S.sort = v; })),
        iconeBtn(S.view === 'grade' ? LI.lista : LI.grade, S.view === 'grade' ? 'Ver em lista' : 'Ver em grade', () => { S.view = S.view === 'grade' ? 'lista' : 'grade'; salvarEstante(); paintShelf(); })),
      el('div', { class: 'lv-rolagem' }, conteudo));
    clear(box).append(el('div', { class: 'lv-estante' }, lateral, principal));
  }

  // ---------- leitor
  async function openBook(b) {
    S.book = b;
    ctx.win.setTitle(b.title);
    if (b.format === 'pdf') return openPdf(b);
    let info;
    try { info = await invoke('lv_epub_info', { id: b.id }); } catch (e) { toast(errMsg(e), true); S.book = null; return paintShelf(); }
    const [ch0, fr0] = (b.position || '0:0').split(':').map(Number);
    const R = { info, ch: Math.min(ch0 || 0, info.chapters.length - 1), page: 0, pages: 1, frac: fr0 || 0, prefs: loadPrefs(), hl: [] };
    try { R.hl = await invoke('lv_highlights', { book: b.id }); } catch { /* ignora */ }
    // allow-scripts é necessário para os ouvintes da INTERFACE (seleção → destaque, links internos, teclado): no WebKit, um
    // iframe sem allow-scripts não executa nenhum ouvinte JS no documento dele. O livro em si continua sem rodar nada:
    // o Rust remove <script>/on*=/iframes e a CSP do documento é default-src 'none' (decisão #63).
    const frame = el('iframe', { class: 'lv-frame', sandbox: 'allow-same-origin allow-scripts', title: 'Página do livro' });
    const status = el('span', { class: 'muted' });
    const chTitle = el('span', { class: 'muted lv-chtitle' });
    const side = el('aside', { class: 'lv-side', hidden: true });
    const bar = el('div', { class: 'lv-selbar', hidden: true });
    const W = () => frame.clientWidth, doc = () => frame.contentDocument;

    const css = () => {
      const p = R.prefs, [bg, fg, mu] = THEMES[p.theme];
      return `html{height:100%;overflow:hidden;background:${bg}}body{margin:0;height:100%;box-sizing:border-box;padding:40px ${p.margin}px;column-width:calc(100vw - ${2 * p.margin}px);column-gap:${2 * p.margin}px;column-fill:auto;
        color:${fg};font:${p.size}px/${p.line} ${FONTS[p.font]};text-align:justify;hyphens:auto;-webkit-hyphens:auto;overflow-wrap:break-word}
        img,svg{max-width:100%;max-height:calc(100vh - 100px);object-fit:contain;break-inside:avoid;display:block;margin:0 auto}
        h1,h2,h3{text-align:left;line-height:1.25;break-after:avoid}a{color:inherit}p{margin:0 0 .8em}::selection{background:#9cc3ff80}
        mark.lvhl{border-radius:2px;color:inherit}figcaption,small{color:${mu}}`;
    };
    function pageTo(p) {
      R.page = Math.max(0, Math.min(R.pages - 1, p));
      doc().documentElement.scrollLeft = R.page * W();
      paintStatus(); save();
    }
    function measure(keepFrac) {
      const d = doc(); if (!d) return;
      R.pages = Math.max(1, Math.round(d.documentElement.scrollWidth / W()));
      pageTo(keepFrac == null ? R.page : Math.round(keepFrac * (R.pages - 1)));
    }
    const total = () => (R.ch + (R.pages > 1 ? R.page / (R.pages - 1) : 1)) / info.chapters.length;
    function paintStatus() {
      status.textContent = `${Math.round(total() * 100)}% · página ${R.page + 1} de ${R.pages} no capítulo`;
      chTitle.textContent = info.chapters[R.ch]?.title || '';
    }
    let saveT = 0;
    const save = () => { clearTimeout(saveT); saveT = setTimeout(() => invoke('lv_update', { id: b.id, patch: { position: `${R.ch}:${R.pages > 1 ? (R.page / (R.pages - 1)).toFixed(4) : 0}`, progress: Number(total().toFixed(4)) } }).catch(() => {}), 400); };

    async function loadChapter(i, frac = 0) {
      if (i < 0 || i >= info.chapters.length) return;
      R.ch = i;
      let html;
      try { html = await invoke('lv_epub_chapter', { id: b.id, index: i }); } catch (e) { toast(errMsg(e), true); return; }
      frame.onload = () => {
        const d = doc();
        applyHighlights(d);
        d.addEventListener('click', (e) => {
          const a = e.target.closest('a');
          if (!a) return;
          e.preventDefault();
          if (a.dataset.ext) { ctx.navigate(a.getAttribute('href')); return; }
          const target = (a.getAttribute('href') || '').split('#')[0];
          const idx = info.chapters.findIndex((c) => c.href === target);
          if (idx >= 0) loadChapter(idx);
        });
        d.addEventListener('mouseup', () => setTimeout(showSelBar, 10));
        d.addEventListener('keydown', onKey);
        measure(frac);
      };
      frame.srcdoc = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>${css()}</style></head><body>${html}</body></html>`; // capítulo limpo no Rust; sem scripts (sandbox) e sem rede (CSP)
      paintStatus();
    }
    function next() { if (R.page < R.pages - 1) pageTo(R.page + 1); else if (R.ch < info.chapters.length - 1) loadChapter(R.ch + 1, 0); }
    function prev() { if (R.page > 0) pageTo(R.page - 1); else if (R.ch > 0) loadChapter(R.ch - 1, 1); }
    function restyle() { try { localStorage.setItem(PREFS, JSON.stringify(R.prefs)); } catch { /* ok */ } const d = doc(); if (!d) return; const keep = R.pages > 1 ? R.page / (R.pages - 1) : 0; d.querySelector('style').textContent = css(); setTimeout(() => measure(keep), 30); }

    // destaques: marca a primeira ocorrência do trecho dentro de um mesmo nó de texto
    function applyHighlights(d) {
      for (const h of R.hl.filter((x) => x.chapter === R.ch)) {
        const w = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          const i = n.nodeValue.indexOf(h.text);
          if (i < 0) continue;
          const r = d.createRange(); r.setStart(n, i); r.setEnd(n, i + h.text.length);
          const m = d.createElement('mark'); m.className = 'lvhl'; m.style.background = HL[h.color] || HL.amarelo; m.title = h.note || '';
          r.surroundContents(m);
          break;
        }
      }
    }
    function showSelBar() {
      const sel = doc().getSelection(), text = sel?.toString().trim();
      if (!text || text.length < 2) { bar.hidden = true; return; }
      const rr = sel.getRangeAt(0).getBoundingClientRect(), fr = frame.getBoundingClientRect(), br = box.getBoundingClientRect();
      const addHl = async (color, note = '') => {
        try { await invoke('lv_highlight_save', { book: b.id, h: { id: 0, chapter: R.ch, text, note, color } }); R.hl = await invoke('lv_highlights', { book: b.id }); const keep = R.page; loadChapter(R.ch, R.pages > 1 ? keep / (R.pages - 1) : 0); paintSide(); toast('Destacado.'); }
        catch (e) { toast(errMsg(e), true); }
        bar.hidden = true;
      };
      clear(bar).append(...Object.keys(HL).map((c) => el('button', { class: 'lv-dot', style: `background:${HL[c]}`, 'aria-label': `Destacar em ${c}`, onclick: () => addHl(c) })),
        iconBtn('note', 'Anotar', async () => { const n = await ask('Nota sobre o trecho'); if (n != null) addHl('amarelo', n); }),
        iconBtn('copy', 'Copiar', () => { navigator.clipboard.writeText(text); bar.hidden = true; toast('Copiado.'); }),
        iconBtn('nova', 'Perguntar à Nova sobre este trecho', () => { ctx.openApp('ai', { payload: { context: { label: `${b.title} — trecho`, text } } }); bar.hidden = true; }));
      bar.hidden = false;
      bar.style.left = Math.max(8, rr.left + fr.left - br.left) + 'px';
      bar.style.top = Math.max(8, rr.top + fr.top - br.top - 46) + 'px';
    }
    async function exportNotes() {
      if (!R.hl.length) return toast('Ainda não há destaques.');
      const md = `# ${b.title}\n${b.author ? `_${b.author}_\n` : ''}\n` + R.hl.map((h) => `> ${h.text}\n${h.note ? `\n${h.note}\n` : ''}\n— ${info.chapters[h.chapter]?.title || ''}\n`).join('\n');
      try {
        const path = await invoke('notes_create', { name: `Destaques — ${b.title}`.slice(0, 80), folder: null });
        await invoke('notes_write', { path, content: md });
        ctx.openApp('notes', { query: 'open=' + encodeURIComponent(path) }); toast('Destaques exportados para as Notas.');
      } catch (e) { toast(errMsg(e), true); }
    }
    function paintSide(tab = side.dataset.tab || 'toc') {
      side.dataset.tab = tab;
      const tabs = el('div', { class: 'seg' }, el('button', { class: tab === 'toc' ? 'on' : '', text: 'Sumário', onclick: () => paintSide('toc') }), el('button', { class: tab === 'hl' ? 'on' : '', text: `Destaques (${R.hl.length})`, onclick: () => paintSide('hl') }));
      clear(side).append(tabs, ...(tab === 'toc'
        ? info.chapters.map((c, i) => el('button', { class: 'lv-toc' + (i === R.ch ? ' on' : ''), text: c.title, onclick: () => loadChapter(i) }))
        : [...R.hl.map((h) => el('div', { class: 'lv-hl', style: `border-left-color:${HL[h.color] || HL.amarelo}` },
          el('button', { class: 'lv-hl-text', text: h.text, onclick: () => loadChapter(h.chapter) }), h.note ? el('div', { class: 'muted', text: h.note }) : null,
          el('div', { class: 'row', style: 'justify-content:space-between' }, el('span', { class: 'muted', style: 'font-size:11px', text: info.chapters[h.chapter]?.title || '' }),
            el('button', { class: 'ib', text: '×', 'aria-label': 'Apagar destaque', onclick: async () => { await invoke('lv_highlight_delete', { id: h.id }); R.hl = await invoke('lv_highlights', { book: b.id }); paintSide('hl'); loadChapter(R.ch, R.pages > 1 ? R.page / (R.pages - 1) : 0); } })))),
        el('div', { class: 'row' }, el('button', { class: 'btn', text: 'Exportar para Notas', onclick: exportNotes }),
          el('button', { class: 'btn', text: 'Enviar…', onclick: () => share({ from: 'livreiro', title: `Destaques — ${b.title}`, text: R.hl.map((h) => `> ${h.text}${h.note ? '\n' + h.note : ''}`).join('\n\n') }) }))]));
    }
    function settings(e) {
      const p = R.prefs, r = e.currentTarget.getBoundingClientRect();
      popMenu(r.left - 180, r.bottom + 4, [
        ...Object.keys(THEMES).map((t) => ({ label: { branco: 'Tema branco', sepia: 'Tema sépia', escuro: 'Tema escuro' }[t], checked: p.theme === t, action: () => { p.theme = t; restyle(); paintChrome(); } })),
        'sep',
        { label: 'Fonte serifada', checked: p.font === 'serif', action: () => { p.font = 'serif'; restyle(); } },
        { label: 'Fonte sem serifa', checked: p.font === 'sans', action: () => { p.font = 'sans'; restyle(); } },
        'sep',
        { label: 'Aumentar letra', kbd: '⌘+', action: () => { p.size = Math.min(34, p.size + 1); restyle(); } },
        { label: 'Diminuir letra', kbd: '⌘−', action: () => { p.size = Math.max(13, p.size - 1); restyle(); } },
        { label: 'Margens', items: [[24, 'Estreitas'], [48, 'Normais'], [96, 'Largas']].map(([m, t]) => ({ label: t, checked: p.margin === m, action: () => { p.margin = m; restyle(); } })) },
        { label: 'Espaçamento', items: [[1.35, 'Compacto'], [1.55, 'Normal'], [1.8, 'Amplo']].map(([l, t]) => ({ label: t, checked: p.line === l, action: () => { p.line = l; restyle(); } })) },
      ]);
    }
    function onKey(e) {
      if (e.target.closest?.('input,textarea')) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) { e.preventDefault(); next(); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) { e.preventDefault(); prev(); }
      else if ((e.metaKey || e.ctrlKey) && (e.key === '=' || e.key === '+')) { e.preventDefault(); R.prefs.size = Math.min(34, R.prefs.size + 1); restyle(); }
      else if ((e.metaKey || e.ctrlKey) && e.key === '-') { e.preventDefault(); R.prefs.size = Math.max(13, R.prefs.size - 1); restyle(); }
      else if (e.key === 'Escape') { if (!bar.hidden) bar.hidden = true; else if (!side.hidden) side.hidden = true; else back(); }
    }
    function back() { S.book = null; window.removeEventListener('resize', onResize); loadBooks(); }
    const onResize = () => { const keep = R.pages > 1 ? R.page / (R.pages - 1) : 0; setTimeout(() => measure(keep), 60); };
    function paintChrome() { box.dataset.theme = R.prefs.theme; }

    const reader = el('div', { class: 'lv-reader', tabindex: '0' },
      el('header', { class: 'lv-rhead' },
        iconBtn('back', 'Biblioteca', back), el('div', { class: 'col', style: 'gap:0;min-width:0;flex:1;text-align:center' }, el('strong', { class: 'lv-rtitle', text: b.title }), chTitle),
        iconBtn('textSize', 'Aparência', settings),
        iconBtn('sidebar', 'Sumário e destaques', () => { side.hidden = !side.hidden; paintSide(); })),
      el('div', { class: 'lv-stage' },
        el('button', { class: 'lv-turn l', 'aria-label': 'Página anterior', onclick: prev }), frame, el('button', { class: 'lv-turn r', 'aria-label': 'Próxima página', onclick: next }), side, bar),
      el('footer', { class: 'lv-foot' }, status));
    reader.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    new ResizeObserver(onResize).observe(frame);
    clear(box).append(reader);
    paintChrome();
    await loadChapter(R.ch, R.frac);
    reader.focus();
    inst.reader = { next, prev, R, frame };
  }

  // o PDF aberto fica num blob: na memória (ver pdfBlobSrc); solta ao voltar à estante ou abrir outro
  let pdfUrl = null;
  const soltarPdf = () => { if (pdfUrl) { URL.revokeObjectURL(pdfUrl); pdfUrl = null; } };

  async function openPdf(b) {
    let prepared;
    try { prepared = await invoke('pdf_prepare', { source: b.path, tor: false }); } catch (e) { toast(errMsg(e), true); S.book = null; return paintShelf(); }
    const page = Number((b.position || '').split(':')[1]) || 1;
    const pageIn = el('input', { type: 'number', min: '1', value: String(page), style: 'width:70px', 'aria-label': 'Página' });
    let src;
    try { src = await pdfBlobSrc(prepared.path); } catch (e) { toast(errMsg(e), true); S.book = null; return paintShelf(); }
    soltarPdf(); pdfUrl = src;
    const embed = el('embed', { src: `${src}#page=${page}`, type: 'application/pdf', class: 'lv-pdf' });
    clear(box).append(el('div', { class: 'lv-reader' },
      el('header', { class: 'lv-rhead' }, iconBtn('back', 'Biblioteca', () => { soltarPdf(); S.book = null; loadBooks(); }),
        el('strong', { class: 'lv-rtitle', style: 'flex:1;text-align:center', text: b.title }),
        el('label', { class: 'row muted', style: 'gap:6px' }, el('span', { text: 'Parei na página' }), pageIn),
        el('button', { class: 'btn', text: 'Marcar', title: 'Guarda a página onde você parou (o visualizador de PDF do sistema não informa a página sozinho)', onclick: async () => {
          await call('lv_update', { id: b.id, patch: { position: `pdf:${Number(pageIn.value) || 1}`, progress: b.progress || 0.01 } }); toast('Página marcada.');
        } }),
        el('button', { class: 'btn', text: 'Concluído', onclick: async () => { await call('lv_update', { id: b.id, patch: { progress: 1 } }); toast('Livro marcado como concluído.'); } })),
      embed));
    call('lv_update', { id: b.id, patch: { position: `pdf:${page}` } }).catch(() => {});
  }

  inst = { reload: loadBooks, openBook: (id) => { const b = S.books.find((x) => x.id === id); if (b) openBook(b); }, addPaths, soltarPdf };
  await loadBooks();
  buscarCapas();
  const p = ctx.payload?.path;
  if (p && /\.(epub|pdf)$/i.test(p)) await addPaths([p]);
}
export function onOpen(opts) { if (opts?.payload?.path) inst?.addPaths([opts.payload.path]); else inst?.reload(); }
export function unmount() { inst?.soltarPdf(); inst = null; }
