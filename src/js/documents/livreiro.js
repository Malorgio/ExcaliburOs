// Livreiro: biblioteca de EPUB e PDF estilo Kindle. Estante com capas, progresso e coleções; leitor de EPUB paginado
// (tema, fonte, tamanho, margens), sumário, destaques e notas (exportáveis para as Notas). Os livros ficam onde estão.
// O capítulo chega do Rust já limpo (src-tauri/src/livreiro.rs) e roda num iframe SEM scripts, com CSP sem rede.
import { invoke, fileSrc } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, ask, overlayHooks } from '../util.js';
import { popMenu } from '../desktop/menu.js';
import { share } from '../share.js';

const T = window.__TAURI__;
const PREFS = 'excalibur.livreiro.prefs'; // só preferências de leitura (conveniência)
const THEMES = { branco: ['#ffffff', '#1b1b1b', '#6b6b6b'], sepia: ['#f4ecd8', '#5b4636', '#8a7660'], escuro: ['#121212', '#d6d6d6', '#8a8a8a'] };
const FONTS = { serif: 'Iowan Old Style, Georgia, "Times New Roman", serif', sans: '-apple-system, "Helvetica Neue", Arial, sans-serif' };
const HL = { amarelo: '#fde68a', azul: '#bfdbfe', rosa: '#fbcfe8', laranja: '#fed7aa' };
const loadPrefs = () => { try { return { theme: 'branco', font: 'serif', size: 19, margin: 48, line: 1.55, ...JSON.parse(localStorage.getItem(PREFS) || '{}') }; } catch { return { theme: 'branco', font: 'serif', size: 19, margin: 48, line: 1.55 }; } };
const hue = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

let inst = null;

export async function mount(root, ctx) {
  const S = { books: [], filter: 'todos', q: '', sort: 'recent', book: null };
  const box = el('div', { class: 'lv' });
  root.append(box);
  const call = (c, a) => invoke(c, a).catch((e) => { toast(errMsg(e), true); throw e; });

  async function loadBooks() { S.books = await call('lv_list'); if (!S.book) paintShelf(); }
  async function addPaths(paths) {
    if (!paths?.length) return;
    toast(`Adicionando ${paths.length} arquivo(s)…`);
    const [n, errs] = await call('lv_add', { paths });
    toast(`${n} livro(s) na biblioteca${errs.length ? ` · ${errs.length} não entraram: ${errs.slice(0, 2).join('; ')}` : ''}.`, errs.length > 0 && n === 0);
    loadBooks();
  }

  // ---------- estante
  function bookCard(b) {
    const cover = b.cover ? el('img', { src: b.cover, alt: '' })
      : el('div', { class: 'lv-gen', style: `--h:${hue(b.title)}` }, el('strong', { text: b.title }), el('span', { text: b.author || (b.format === 'pdf' ? 'PDF' : '') }));
    return el('button', { class: 'lv-book' + (b.missing ? ' missing' : ''), title: b.missing ? `Arquivo não encontrado: ${b.path}` : `${b.title}${b.author ? ' — ' + b.author : ''}`,
      onclick: () => (b.missing ? toast('O arquivo deste livro não está mais no lugar. Remova da biblioteca ou devolva o arquivo.', true) : openBook(b)),
      oncontextmenu: (e) => { e.preventDefault(); bookMenu(e, b); } },
    el('div', { class: 'lv-cover' }, cover, b.format === 'pdf' ? el('i', { class: 'lv-fmt', text: 'PDF' }) : null, !b.opened ? el('i', { class: 'lv-new', text: 'NOVO' }) : null),
    el('div', { class: 'lv-meta' }, el('strong', { text: b.title }), el('span', { class: 'muted', text: b.author || ' ' })),
    el('div', { class: 'lv-prog', 'aria-label': `${Math.round(b.progress * 100)}% lido` }, el('i', { style: `width:${Math.round(b.progress * 100)}%` })),
    el('span', { class: 'muted lv-pct', text: b.progress >= 0.99 ? 'Concluído' : b.progress > 0 ? `${Math.round(b.progress * 100)}%` : '' }));
  }
  function bookMenu(e, b) {
    popMenu(e.clientX, e.clientY, [
      { label: 'Abrir', disabled: b.missing, action: () => openBook(b) },
      { label: 'Coleção…', action: async () => { const c = await ask('Coleção (vazio para nenhuma)', { value: b.collection }); if (c != null) { await call('lv_update', { id: b.id, patch: { collection: c } }); loadBooks(); } } },
      { label: 'Editar título e autor…', action: async () => {
        const t = await ask('Título', { value: b.title }); if (t == null) return;
        const a = await ask('Autor', { value: b.author }); if (a == null) return;
        await call('lv_update', { id: b.id, patch: { title: t, author: a } }); loadBooks();
      } },
      { label: b.progress >= 0.99 ? 'Marcar como não lido' : 'Marcar como concluído', action: async () => { await call('lv_update', { id: b.id, patch: { progress: b.progress >= 0.99 ? 0 : 1 } }); loadBooks(); } },
      { label: 'Mostrar no Acervo', action: () => ctx.openApp('files', { payload: { path: b.path.replace(/\/[^/]+$/, '') } }) },
      'sep',
      { label: 'Remover da biblioteca…', action: async () => { if (await confirmBox(`Remover “${b.title}” da biblioteca? O arquivo continua no computador; os destaques deste livro são apagados.`, { ok: 'Remover' })) { await call('lv_remove', { id: b.id }); loadBooks(); } } },
    ]);
  }
  function paintShelf() {
    ctx.win.setTitle('');
    const cols = [...new Set(S.books.map((b) => b.collection).filter(Boolean))].sort();
    const q = S.q.trim().toLowerCase();
    let list = S.books.filter((b) => !q || `${b.title} ${b.author}`.toLowerCase().includes(q));
    if (S.filter === 'lendo') list = list.filter((b) => b.progress > 0 && b.progress < 0.99);
    else if (S.filter === 'novos') list = list.filter((b) => b.progress === 0);
    else if (S.filter === 'concluidos') list = list.filter((b) => b.progress >= 0.99);
    else if (S.filter.startsWith('c:')) list = list.filter((b) => b.collection === S.filter.slice(2));
    if (S.sort === 'title') list.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
    else if (S.sort === 'author') list.sort((a, b) => (a.author || '~').localeCompare(b.author || '~', 'pt-BR'));
    const chip = (id, t) => el('button', { class: 'lv-chip' + (S.filter === id ? ' on' : ''), text: t, onclick: () => { S.filter = id; paintShelf(); } });
    const search = el('input', { type: 'search', placeholder: 'Buscar título ou autor', value: S.q, 'aria-label': 'Buscar livros' });
    search.addEventListener('input', () => { S.q = search.value; const p = search.selectionStart; paintShelf(); const s = box.querySelector('.lv-head input'); s.focus(); s.setSelectionRange(p, p); });
    const lendo = S.books.filter((b) => b.progress > 0 && b.progress < 0.99).sort((a, b) => b.opened - a.opened)[0];
    clear(box).append(
      el('header', { class: 'lv-head' }, el('h2', { text: 'Livreiro' }), search,
        el('select', { 'aria-label': 'Ordenar', onchange: (e) => { S.sort = e.target.value; paintShelf(); } },
          ...[['recent', 'Recentes'], ['title', 'Título'], ['author', 'Autor']].map(([v, t]) => el('option', { value: v, text: t, selected: S.sort === v }))),
        el('button', { class: 'btn primary', text: '+ Adicionar', onclick: (e) => {
          const r = e.currentTarget.getBoundingClientRect();
          popMenu(r.left, r.bottom + 4, [
            { label: 'Livros (EPUB, PDF)…', action: async () => { const p = await T.dialog.open({ multiple: true, filters: [{ name: 'Livros', extensions: ['epub', 'pdf'] }] }).catch(() => null); addPaths(Array.isArray(p) ? p : p ? [p] : []); } },
            { label: 'Todos de uma pasta…', action: async () => { const d = await T.dialog.open({ directory: true }).catch(() => null); if (d) addPaths(await call('lv_scan', { dir: d })); } },
          ]);
        } })),
      el('div', { class: 'lv-chips' }, chip('todos', 'Todos'), chip('lendo', 'Lendo'), chip('novos', 'Não iniciados'), chip('concluidos', 'Concluídos'), ...cols.map((c) => chip('c:' + c, c))),
      lendo && S.filter === 'todos' && !q ? el('button', { class: 'lv-continue', onclick: () => openBook(lendo) },
        lendo.cover ? el('img', { src: lendo.cover, alt: '' }) : el('span', { class: 'lv-gen sm', style: `--h:${hue(lendo.title)}` }),
        el('div', { class: 'col', style: 'gap:2px;min-width:0' }, el('span', { class: 'muted', text: 'Continuar lendo' }), el('strong', { text: lendo.title }),
          el('div', { class: 'lv-prog' }, el('i', { style: `width:${Math.round(lendo.progress * 100)}%` })), el('span', { class: 'muted', text: `${Math.round(lendo.progress * 100)}% lido` }))) : null,
      list.length ? el('div', { class: 'lv-grid' }, ...list.map(bookCard))
        : el('div', { class: 'lv-empty' }, el('h3', { text: S.books.length ? 'Nenhum livro aqui.' : 'Sua estante está vazia.' }),
          el('p', { class: 'muted', text: 'Adicione arquivos EPUB e PDF (ou uma pasta inteira). Eles continuam onde estão; o Livreiro guarda só a capa, o progresso e os seus destaques.' })));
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
    const frame = el('iframe', { class: 'lv-frame', sandbox: 'allow-same-origin', title: 'Página do livro' }); // sem allow-scripts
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
      frame.srcdoc = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>${css()}</style></head><body>${html}</body></html>`; // capítulo limpo no Rust; sem scripts (sandbox) e sem rede (CSP)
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
        el('button', { class: 'btn', text: 'Nota', onclick: async () => { const n = await ask('Nota sobre o trecho'); if (n != null) addHl('amarelo', n); } }),
        el('button', { class: 'btn', text: 'Copiar', onclick: () => { navigator.clipboard.writeText(text); bar.hidden = true; toast('Copiado.'); } }),
        el('button', { class: 'btn', text: 'Nova', onclick: () => { ctx.openApp('ai', { payload: { context: { label: `${b.title} — trecho`, text } } }); bar.hidden = true; } }));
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
        el('button', { class: 'btn', text: '‹ Biblioteca', onclick: back }), el('div', { class: 'col', style: 'gap:0;min-width:0;flex:1;text-align:center' }, el('strong', { class: 'lv-rtitle', text: b.title }), chTitle),
        el('button', { class: 'btn', text: 'Aa', title: 'Aparência', onclick: settings }),
        el('button', { class: 'btn', text: 'Sumário e destaques', onclick: () => { side.hidden = !side.hidden; paintSide(); } })),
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

  async function openPdf(b) {
    let prepared;
    try { prepared = await invoke('pdf_prepare', { source: b.path, tor: false }); } catch (e) { toast(errMsg(e), true); S.book = null; return paintShelf(); }
    const page = Number((b.position || '').split(':')[1]) || 1;
    const pageIn = el('input', { type: 'number', min: '1', value: String(page), style: 'width:70px', 'aria-label': 'Página' });
    const embed = el('embed', { src: fileSrc(prepared.path) + `#page=${page}`, type: 'application/pdf', class: 'lv-pdf' });
    clear(box).append(el('div', { class: 'lv-reader' },
      el('header', { class: 'lv-rhead' }, el('button', { class: 'btn', text: '‹ Biblioteca', onclick: () => { S.book = null; loadBooks(); } }),
        el('strong', { class: 'lv-rtitle', style: 'flex:1;text-align:center', text: b.title }),
        el('label', { class: 'row muted', style: 'gap:6px' }, el('span', { text: 'Parei na página' }), pageIn),
        el('button', { class: 'btn', text: 'Marcar', title: 'Guarda a página onde você parou (o visualizador de PDF do sistema não informa a página sozinho)', onclick: async () => {
          await call('lv_update', { id: b.id, patch: { position: `pdf:${Number(pageIn.value) || 1}`, progress: b.progress || 0.01 } }); toast('Página marcada.');
        } }),
        el('button', { class: 'btn', text: 'Concluído', onclick: async () => { await call('lv_update', { id: b.id, patch: { progress: 1 } }); toast('Livro marcado como concluído.'); } })),
      embed));
    call('lv_update', { id: b.id, patch: { position: `pdf:${page}` } }).catch(() => {});
  }

  inst = { reload: loadBooks, openBook: (id) => { const b = S.books.find((x) => x.id === id); if (b) openBook(b); }, addPaths };
  await loadBooks();
  const p = ctx.payload?.path;
  if (p && /\.(epub|pdf)$/i.test(p)) await addPaths([p]);
}
export function onOpen(opts) { if (opts?.payload?.path) inst?.addPaths([opts.payload.path]); else inst?.reload(); }
export function unmount() { inst = null; }
