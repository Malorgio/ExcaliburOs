// Fonte: gerenciador de tipografia com o acervo do Google Fonts. Catálogo (atualizado só sob clique), biblioteca
// local com amostras na própria fonte, favoritos, coleções, comparar até 3 famílias, licença visível, instalar no
// sistema (com confirmação, sem sobrescrever) e exportar @font-face. Nenhuma fonte remota é carregada na tela:
// só as baixadas, pelos bytes que o Rust entrega (fonts-load.js). Backend: src-tauri/src/fonte.rs.
import { invoke } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, ask } from '../util.js';
import { popMenu } from '../desktop/menu.js';
import { CATEGORIES, SAMPLES, filterCatalog, sortCatalog, styleLabel, weightsOf, licenseName, cssFamily } from './fonte-core.js';
import { ensureFamily, forgetFamily, libraryFonts } from './fonts-load.js';

const T = window.__TAURI__;
const SECTIONS = [['catalogo', 'Catálogo'], ['biblioteca', 'Biblioteca'], ['favoritos', 'Favoritos'], ['colecoes', 'Coleções'], ['comparar', 'Comparar']];
const SUBSETS = [['', 'Todos os alfabetos'], ['latin', 'Latino'], ['latin-ext', 'Latino estendido'], ['cyrillic', 'Cirílico'], ['greek', 'Grego'], ['arabic', 'Árabe'], ['hebrew', 'Hebraico'], ['devanagari', 'Devanágari'], ['japanese', 'Japonês'], ['korean', 'Coreano'], ['chinese-simplified', 'Chinês simplificado'], ['vietnamese', 'Vietnamita']];
const PAGE = 120;

let current = null;

export async function mount(root, ctx) {
  if (!document.getElementById('fonte-css')) document.head.append(el('link', { id: 'fonte-css', rel: 'stylesheet', href: 'styles/fonte.css' }));
  const S = { sec: ctx?.payload?.section || 'biblioteca', catalog: { families: [], source: '', ts: 0 }, lib: [], favs: [], cols: [], compare: [], q: '', cat: '', subset: '', sort: 'popular', sample: SAMPLES[0], size: 36, shown: PAGE, detail: null, busy: new Set(), refreshing: false };
  const call = async (cmd, args) => { try { return await invoke(cmd, args); } catch (e) { toast(errMsg(e), true); throw e; } };
  const libOf = (name) => S.lib.find((f) => f.family === name);
  const isFav = (name) => S.favs.includes(name);

  const nav = el('nav', { class: 'st-nav', 'aria-label': 'Seções do Fonte' });
  const page = el('div', { class: 'page col st-page ft-page' });
  root.append(el('div', { class: 'st ft' }, nav, el('div', { class: 'st-scroll' }, page)));

  async function load() {
    try { [S.catalog, S.lib, S.favs, S.cols] = await Promise.all(['font_catalog', 'font_library', 'font_favs', 'font_collections'].map((c) => invoke(c))); } catch (e) { toast(errMsg(e), true); }
    S.compare = S.compare.filter(libOf);
  }

  // ---------- peças
  const toolbar = (withSample = true) => {
    const q = el('input', { type: 'search', placeholder: 'Buscar família…', value: S.q, 'aria-label': 'Buscar família', oninput: (e) => { S.q = e.target.value; S.shown = PAGE; paintSoon(); } });
    const cat = el('select', { 'aria-label': 'Categoria', onchange: (e) => { S.cat = e.target.value; S.shown = PAGE; paint(); } }, el('option', { value: '', text: 'Todas as categorias' }), ...CATEGORIES.map((c) => el('option', { value: c, text: c, selected: S.cat === c })));
    const sub = el('select', { 'aria-label': 'Alfabeto', onchange: (e) => { S.subset = e.target.value; S.shown = PAGE; paint(); } }, ...SUBSETS.map(([v, n]) => el('option', { value: v, text: n, selected: S.subset === v })));
    const sort = el('select', { 'aria-label': 'Ordenar', onchange: (e) => { S.sort = e.target.value; paint(); } }, el('option', { value: 'popular', text: 'Mais usadas', selected: S.sort === 'popular' }), el('option', { value: 'nome', text: 'Nome', selected: S.sort === 'nome' }));
    const row = el('div', { class: 'ft-tools' }, q, cat, sub, sort);
    if (withSample) {
      const sample = el('input', { type: 'text', value: S.sample, 'aria-label': 'Texto de amostra', placeholder: 'Digite o texto de amostra', oninput: (e) => { S.sample = e.target.value || SAMPLES[0]; page.querySelectorAll('.ft-sample').forEach((n) => { n.textContent = S.sample; }); } });
      const size = el('input', { type: 'range', min: '12', max: '120', value: String(S.size), 'aria-label': 'Tamanho da amostra', oninput: (e) => { S.size = +e.target.value; sizeLbl.textContent = S.size + ' px'; page.style.setProperty('--ft-size', S.size + 'px'); } });
      const sizeLbl = el('span', { class: 'muted ft-size', text: S.size + ' px' });
      const presets = el('button', { class: 'btn', text: 'Textos', title: 'Textos de amostra', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); popMenu(r.left, r.bottom + 4, SAMPLES.map((t) => ({ label: t.length > 48 ? t.slice(0, 48) + '…' : t, action: () => { S.sample = t; paint(); } }))); } });
      row.append(el('div', { class: 'ft-sample-row' }, sample, presets, size, sizeLbl));
    }
    return row;
  };
  const head = (title, ...actions) => el('div', { class: 'ft-head' }, el('h2', { text: title }), el('div', { class: 'grow' }), ...actions);
  const star = (name) => el('button', { class: 'ib ft-star' + (isFav(name) ? ' on' : ''), 'aria-pressed': String(isFav(name)), title: isFav(name) ? 'Tirar dos favoritos' : 'Favoritar', 'aria-label': (isFav(name) ? 'Tirar dos favoritos: ' : 'Favoritar: ') + name, text: isFav(name) ? '★' : '☆',
    onclick: async (e) => { e.stopPropagation(); await call('font_fav', { family: name, on: !isFav(name) }); S.favs = await invoke('font_favs'); paint(); } });

  async function download(fam) {
    if (S.busy.has(fam.family)) return;
    S.busy.add(fam.family); paint();
    try {
      const lib = await call('font_add', { family: fam.family, category: fam.category });
      S.lib = await invoke('font_library'); libraryFonts(true); // os outros apps passam a ver a família
      toast(`${lib.family} baixada: ${lib.files.length} arquivo(s), licença ${licenseName(lib.license)}.`);
    } catch { /* toast */ } finally { S.busy.delete(fam.family); paint(); }
  }

  /** Amostra na própria fonte (registra a família na primeira vez). */
  function sampleEl(lib, { weight = 400, italic = false, text = S.sample } = {}) {
    const n = el('div', { class: 'ft-sample loading', text, style: `font-family:${cssFamily(lib.family)};font-weight:${weight};font-style:${italic ? 'italic' : 'normal'}` });
    ensureFamily(lib).then(() => n.classList.remove('loading')).catch((e) => { n.classList.remove('loading'); n.classList.add('err'); n.title = errMsg(e); });
    return n;
  }

  function libMenu(lib, x, y) {
    const installed = lib.installed.length > 0;
    popMenu(x, y, [
      { label: 'Ver detalhes e licença', action: () => openDetail(lib.family) },
      { label: S.compare.includes(lib.family) ? 'Tirar da comparação' : 'Comparar', disabled: !S.compare.includes(lib.family) && S.compare.length >= 3, action: () => toggleCompare(lib.family) },
      { label: 'Adicionar à coleção', items: () => [...S.cols.map((c) => ({ label: c.name, checked: c.families.includes(lib.family), action: () => toggleInCollection(c, lib.family) })), ...(S.cols.length ? ['sep'] : []), { label: 'Nova coleção…', action: () => newCollection([lib.family]) }] },
      'sep',
      installed ? { label: 'Remover do sistema', action: () => uninstall(lib) } : { label: 'Instalar no sistema…', action: () => install(lib) },
      { label: 'Exportar @font-face…', action: () => exportCss([lib.family]) },
      'sep',
      { label: 'Remover da biblioteca', action: () => removeLib(lib) },
    ]);
  }

  async function install(lib) {
    const ok = await confirmBox(`Instalar ${lib.family} no sistema? ${lib.files.length} arquivo(s) vão para ~/Library/Fonts e ficam disponíveis em todos os apps do Mac. Arquivos com o mesmo nome que já existam lá não são substituídos.`, { ok: 'Instalar', danger: false });
    if (!ok) return;
    try {
      const r = await call('font_install', { family: lib.family });
      toast(`${r.installed.length} arquivo(s) instalado(s)${r.skipped.length ? `; ${r.skipped.length} já existia(m) e foi(ram) mantido(s)` : ''}.`);
      S.lib = await invoke('font_library'); paint();
    } catch { /* toast */ }
  }
  async function uninstall(lib) {
    if (!(await confirmBox(`Remover ${lib.family} do sistema? Só os ${lib.installed.length} arquivo(s) que o Excalibur instalou vão para a Lixeira.`, { ok: 'Remover' }))) return;
    try { const n = await call('font_uninstall', { family: lib.family }); toast(`${n} arquivo(s) removido(s) do sistema (estão na Lixeira).`); S.lib = await invoke('font_library'); paint(); } catch { /* toast */ }
  }
  async function removeLib(lib) {
    if (!(await confirmBox(`Tirar ${lib.family} da biblioteca? Os arquivos vão para a Lixeira.`, { ok: 'Remover' }))) return;
    try { await call('font_remove', { family: lib.family }); forgetFamily(lib.family); S.compare = S.compare.filter((f) => f !== lib.family); if (S.detail === lib.family) S.detail = null; S.lib = await invoke('font_library'); libraryFonts(true); paint(); } catch { /* toast */ }
  }
  async function exportCss(families) {
    let dest = null;
    try { dest = await T.dialog.open({ directory: true, multiple: false, title: 'Pasta onde criar “fontes-web”' }); } catch (e) { toast(errMsg(e), true); }
    if (!dest) return;
    try { const out = await call('font_export_css', { families, dest }); toast(`Exportado: ${out} (fontes.css + arquivos e licenças).`); } catch { /* toast */ }
  }
  function toggleCompare(name) {
    if (S.compare.includes(name)) S.compare = S.compare.filter((f) => f !== name);
    else if (S.compare.length < 3) S.compare = [...S.compare, name];
    else return toast('Compare até 3 famílias.', true);
    paint();
  }
  async function newCollection(families = []) {
    const name = await ask('Nome da coleção', { ok: 'Criar' });
    if (!name) return;
    try { await call('font_collection_save', { collection: { id: 0, name, families } }); S.cols = await invoke('font_collections'); paint(); } catch { /* toast */ }
  }
  async function toggleInCollection(c, name) {
    const families = c.families.includes(name) ? c.families.filter((f) => f !== name) : [...c.families, name];
    try { await call('font_collection_save', { collection: { ...c, families } }); S.cols = await invoke('font_collections'); paint(); } catch { /* toast */ }
  }

  // ---------- páginas
  function catalogRows(list, empty) {
    const rows = list.slice(0, S.shown).map((f) => {
      const lib = libOf(f.family), busy = S.busy.has(f.family);
      return el('div', { class: 'ft-row', role: 'listitem' },
        star(f.family),
        el('div', { class: 'ft-row-main' }, el('strong', { text: f.family }), el('span', { class: 'muted', text: `${f.category} · ${f.styles.length} estilo(s)${f.styles.length ? ' · ' + f.styles.slice(0, 4).map(styleLabel).join(', ') + (f.styles.length > 4 ? '…' : '') : ''}` })),
        lib ? el('button', { class: 'btn', text: 'Ver amostra', onclick: () => openDetail(f.family) })
          : el('button', { class: 'btn primary', disabled: busy, text: busy ? 'Baixando…' : 'Baixar', 'aria-label': `Baixar ${f.family}`, onclick: () => download(f) }));
    });
    return [el('div', { class: 'ft-list', role: 'list' }, ...rows),
      !list.length ? el('div', { class: 'empty', text: empty }) : null,
      list.length > S.shown ? el('button', { class: 'btn ft-more', text: `Mostrar mais (${list.length - S.shown} restantes)`, onclick: () => { S.shown += PAGE; paint(); } }) : null];
  }
  function pageCatalogo() {
    const c = S.catalog;
    const refresh = el('button', { class: 'btn primary', disabled: S.refreshing, text: S.refreshing ? 'Atualizando…' : 'Atualizar catálogo', onclick: async () => {
      S.refreshing = true; paint();
      try { S.catalog = await call('font_catalog_refresh'); toast(`${S.catalog.families.length} famílias no catálogo.`); } catch { /* toast */ } finally { S.refreshing = false; paint(); }
    } });
    const list = sortCatalog(filterCatalog(c.families, { q: S.q, cat: S.cat, subset: S.subset }), S.sort);
    return [head('Catálogo do Google Fonts', refresh), toolbar(false),
      el('p', { class: 'muted ft-note', text: c.ts ? `${c.families.length} famílias · ${c.source} · atualizado em ${new Date(c.ts * 1000).toLocaleString('pt-BR')}. As famílias não baixadas aparecem só pelo nome: nada é carregado da internet até você clicar em Baixar.` : 'O catálogo ainda não foi baixado. “Atualizar catálogo” busca a lista do Google Fonts uma vez (com a chave “google_fonts_key” no Cofre, usa a API oficial). Nada é baixado sozinho.' }),
      ...catalogRows(list, c.ts ? 'Nenhuma família com esses filtros.' : 'Clique em Atualizar catálogo para ver as famílias.')];
  }
  function libCard(lib) {
    const comparing = S.compare.includes(lib.family);
    return el('div', { class: 'ft-card', role: 'listitem', oncontextmenu: (e) => { e.preventDefault(); libMenu(lib, e.clientX, e.clientY); } },
      el('div', { class: 'ft-card-head' }, star(lib.family),
        el('button', { class: 'ft-name', text: lib.family, title: 'Detalhes', onclick: () => openDetail(lib.family) }),
        el('span', { class: 'muted', text: `${lib.category} · ${weightsOf(lib.files).length} peso(s) · ${licenseName(lib.license)}${lib.installed.length ? ' · instalada no sistema' : ''}` }),
        el('div', { class: 'grow' }),
        el('button', { class: 'btn' + (comparing ? ' on' : ''), text: comparing ? 'Comparando' : 'Comparar', 'aria-pressed': String(comparing), onclick: () => toggleCompare(lib.family) }),
        el('button', { class: 'ib', text: '⋯', title: 'Mais', 'aria-label': `Mais ações para ${lib.family}`, onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); libMenu(lib, r.right - 200, r.bottom + 4); } })),
      sampleEl(lib));
  }
  function pageBiblioteca() {
    const names = filterCatalog(S.lib, { q: S.q, cat: S.cat }).map((f) => f.family);
    const list = S.lib.filter((f) => names.includes(f.family));
    return [head('Biblioteca', el('button', { class: 'btn', text: 'Exportar todas (@font-face)…', disabled: !S.lib.length, onclick: () => exportCss(S.lib.map((f) => f.family)) }), el('button', { class: 'btn primary', text: 'Baixar do catálogo', onclick: () => go('catalogo') })),
      toolbar(), el('div', { class: 'ft-cards', role: 'list' }, ...list.map(libCard)),
      !S.lib.length ? el('div', { class: 'empty', text: 'Nenhuma família baixada. Abra o Catálogo e clique em Baixar: a fonte fica neste Mac e funciona sem internet.' }) : !list.length ? el('div', { class: 'empty', text: 'Nenhuma família com esses filtros.' }) : null,
      el('p', { class: 'muted ft-note', text: 'Clique com o botão direito numa família para instalar no sistema, exportar @font-face ou pôr numa coleção. As famílias baixadas ficam disponíveis por nome para os outros apps do Excalibur.' })];
  }
  function pageFavoritos() {
    const fromCat = new Map(S.catalog.families.map((f) => [f.family, f]));
    const list = S.favs.map((n) => fromCat.get(n) || { family: n, category: libOf(n)?.category || '—', styles: [], subsets: [] });
    return [head('Favoritos'), ...catalogRows(filterCatalog(list, { q: S.q }), 'Nenhum favorito. Use ☆ no catálogo ou na biblioteca.')];
  }
  function pageColecoes() {
    return [head('Coleções', el('button', { class: 'btn primary', text: '+ Coleção', onclick: () => newCollection() })),
      ...S.cols.map((c) => el('section', { class: 'ft-col' },
        el('div', { class: 'ft-card-head' }, el('h3', { text: c.name }), el('span', { class: 'muted', text: `${c.families.length} família(s)` }), el('div', { class: 'grow' }),
          el('button', { class: 'btn', text: 'Exportar @font-face…', disabled: !c.families.some(libOf), onclick: () => exportCss(c.families.filter(libOf)) }),
          el('button', { class: 'btn', text: 'Renomear', onclick: async () => { const name = await ask('Novo nome', { value: c.name, ok: 'Salvar' }); if (name) { await call('font_collection_save', { collection: { ...c, name } }).catch(() => {}); S.cols = await invoke('font_collections'); paint(); } } }),
          el('button', { class: 'btn', text: 'Excluir', onclick: async () => { if (await confirmBox(`Excluir a coleção “${c.name}”? As fontes continuam na biblioteca.`, { ok: 'Excluir' })) { await call('font_collection_delete', { id: c.id }).catch(() => {}); S.cols = await invoke('font_collections'); paint(); } } })),
        c.families.length ? el('div', { class: 'ft-cards' }, ...c.families.map((n) => libOf(n) ? libCard(libOf(n)) : el('div', { class: 'ft-row' }, el('strong', { text: n }), el('span', { class: 'muted', text: ' — não baixada' }), el('div', { class: 'grow' }), el('button', { class: 'btn', text: 'Tirar', onclick: () => toggleInCollection(c, n) }))))
          : el('div', { class: 'empty', text: 'Vazia. Use “Adicionar à coleção” no menu de uma família.' }))),
      !S.cols.length ? el('div', { class: 'empty', text: 'Nenhuma coleção. Agrupe famílias por projeto ou cliente.' }) : null];
  }
  function pageComparar() {
    const libs = S.compare.map(libOf).filter(Boolean);
    return [head('Comparar', el('button', { class: 'btn', text: 'Limpar', disabled: !libs.length, onclick: () => { S.compare = []; paint(); } })), toolbar(),
      libs.length ? el('div', { class: 'ft-compare', style: `grid-template-columns:repeat(${libs.length},1fr)` }, ...libs.map((lib) => el('div', { class: 'ft-cmp' },
        el('div', { class: 'ft-card-head' }, el('strong', { text: lib.family }), el('div', { class: 'grow' }), el('button', { class: 'ib', text: '×', 'aria-label': `Tirar ${lib.family} da comparação`, onclick: () => toggleCompare(lib.family) })),
        el('span', { class: 'muted', text: `${lib.category} · ${licenseName(lib.license)}` }),
        sampleEl(lib), sampleEl(lib, { weight: 700, text: 'Negrito 0123456789' }), sampleEl(lib, { text: SAMPLES[2] }))))
        : el('div', { class: 'empty', text: 'Escolha até 3 famílias com o botão Comparar na Biblioteca.' })];
  }
  async function openDetail(name) { S.detail = name; paint(); }
  function pageDetail() {
    const lib = libOf(S.detail);
    if (!lib) { S.detail = null; return pageBiblioteca(); }
    const lic = el('pre', { class: 'ft-license', text: 'Carregando licença…' });
    invoke('font_license', { family: lib.family }).then((t) => { lic.textContent = t || 'Arquivo de licença não veio com a família.'; }).catch((e) => { lic.textContent = errMsg(e); });
    const ws = weightsOf(lib.files), italic = lib.files.some((f) => f.style === 'italic');
    return [head(lib.family, el('button', { class: 'btn', text: '← Voltar', onclick: () => { S.detail = null; paint(); } }), star(lib.family),
      el('button', { class: 'btn', text: 'Mais…', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); libMenu(lib, r.left, r.bottom + 4); } })),
      el('p', { class: 'muted', text: `${lib.category} · ${lib.files.length} arquivo(s): ${lib.files.map((f) => f.file).join(', ')}` }),
      toolbar(),
      ...ws.map((w) => el('div', { class: 'ft-weight' }, el('span', { class: 'muted', text: `${styleLabel(String(w))} ${w}` }), sampleEl(lib, { weight: w }))),
      ...(italic ? ws.map((w) => el('div', { class: 'ft-weight' }, el('span', { class: 'muted', text: `${styleLabel(w + 'i')} ${w}` }), sampleEl(lib, { weight: w, italic: true }))) : []),
      el('h3', { text: `Licença: ${licenseName(lib.license)}` }),
      el('p', { class: 'muted', text: 'Fontes do Google Fonts são livres para uso pessoal e comercial; leia os termos abaixo antes de redistribuir ou modificar.' }), lic];
  }

  // ---------- pintura
  let soon = null;
  const paintSoon = () => { clearTimeout(soon); soon = setTimeout(() => { const a = document.activeElement, pos = a?.selectionStart; paint(); const q = page.querySelector('input[type=search]'); if (q && a?.type === 'search') { q.focus(); q.setSelectionRange(pos, pos); } }, 120); };
  function go(sec) { S.sec = sec; S.detail = null; S.shown = PAGE; paint(); page.parentElement.scrollTop = 0; }
  function paint() {
    clear(nav);
    nav.append(el('div', { class: 'st-nav-title', text: 'Fonte' }), ...SECTIONS.map(([k, n]) => el('button', { class: 'st-nav-btn' + (S.sec === k && !S.detail ? ' on' : ''), 'aria-current': S.sec === k ? 'page' : null, 'aria-label': n, onclick: () => go(k) },
      el('span', { class: 'ft-nav-ic', 'aria-hidden': 'true', text: n[0] }), el('span', { text: n + (k === 'comparar' && S.compare.length ? ` (${S.compare.length})` : k === 'biblioteca' && S.lib.length ? ` (${S.lib.length})` : '') }))));
    clear(page);
    page.style.setProperty('--ft-size', S.size + 'px');
    const pages = { catalogo: pageCatalogo, biblioteca: pageBiblioteca, favoritos: pageFavoritos, colecoes: pageColecoes, comparar: pageComparar };
    page.append(...(S.detail ? pageDetail() : pages[S.sec]()).filter(Boolean));
  }

  await load();
  if (!ctx?.payload?.section && !S.lib.length) S.sec = 'catalogo';
  paint();
  current = { go, reload: async () => { await load(); paint(); } };
}

export function onOpen(opts) { if (opts?.payload?.section) current?.go(opts.payload.section); }
export function unmount() { current = null; }
