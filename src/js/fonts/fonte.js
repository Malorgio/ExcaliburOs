// Fonte: gerenciador de tipografia com a cara do Google Fonts. Uma grade de famílias de todas as origens — Google
// Fonts (catálogo baixado só sob clique), fontes do sistema, pastas que você adiciona e as baixadas — com busca,
// biblioteca na barra lateral e filtros sobre os resultados (decisão #219), amostra editável e tamanho. A página de cada família tem Amostra, Testar (eixos variáveis e
// recursos OpenType), Glifos e Sobre e licença. "Seleção" (sacola) junta famílias para baixar, ativar, comparar,
// exportar @font-face ou pôr numa coleção. Nada remoto é desenhado: só fontes locais, por bytes (fonts-load.js).
// Backend: src-tauri/src/fonte.rs (Google Fonts, biblioteca, coleções) e fonte_local.rs (índice, glifos, ativar).
import { invoke } from '../api.js';
import { usarCss, el, clear, toast, errMsg, confirmBox, ask, encolhivel } from '../util.js';
import { popMenu } from '../desktop/menu.js';
import { icon, iconBtn } from '../icons.js';
import { CATEGORIES, SAMPLES, licenseName, styleLabel, SOURCES, buildFamilies, filterFamilies, sortFamilies, regularFace, BLOCKS, hexCode, featureCss, variationCss, FEATURE_NAMES } from './fonte-core.js';
import { faceFamily, libraryFonts } from './fonts-load.js';

const T = window.__TAURI__;
const SUBSETS = [['', 'Todos os alfabetos', '∗'], ['latin', 'Latino', 'A'], ['latin-ext', 'Latino estendido', 'Ā'], ['cyrillic', 'Cirílico', 'Я'], ['greek', 'Grego', 'Ω'], ['arabic', 'Árabe', 'ع'], ['hebrew', 'Hebraico', 'א'], ['devanagari', 'Devanágari', 'अ'], ['japanese', 'Japonês', 'あ'], ['korean', 'Coreano', '한'], ['chinese-simplified', 'Chinês simplificado', '文'], ['vietnamese', 'Vietnamita', 'ạ']];
const SOURCE_ICON = { google: 'cloud', biblioteca: 'download', sistema: 'computer', pasta: 'folder' };
const PAGE = 60;
const TABS = [['amostra', 'Amostra', 'type'], ['testar', 'Testar', 'sliders'], ['glifos', 'Glifos', 'glyphs'], ['sobre', 'Sobre e licença', 'license']];
const NO_FILTERS = () => ({ cats: [], variable: false, subset: '' });
// A barra lateral diz ONDE olhar (um lugar por vez); estilo, alfabeto e variáveis são filtros, sobre os resultados.
const LUGARES = [['todas', 'Todas as fontes', 'type'], ['favoritas', 'Favoritas', 'star'], ['ativas', 'Ativas no Mac', 'power']];

let current = null;

export async function mount(root, ctx) {
  if (!document.getElementById('fonte-css')) document.head.append(el('link', { id: 'fonte-css', rel: 'stylesheet', href: 'styles/fonte.css' }));
  const S = {
    faces: [], catalog: { families: [], source: '', ts: 0 }, lib: [], favs: [], cols: [], folders: [],
    q: '', sample: '', size: 40, view: 'grade', sort: 'popular', lugar: 'todas', bag: false, selection: [],
    f: NO_FILTERS(), shown: PAGE, fam: null, tab: 'amostra', busy: new Set(), loading: true, refreshing: false, comparing: false, compareKeys: [],
    tester: { faceId: null, axes: {}, feats: {}, lh: 1.3, align: 'left', dark: false, text: '' }, glyphBlock: 0,
  };
  const call = async (cmd, args) => { try { return await invoke(cmd, args); } catch (e) { toast(errMsg(e), true); throw e; } };
  let families = [];
  const rebuild = () => { families = buildFamilies(S.faces, S.catalog.families); };
  const famBy = (key) => families.find((f) => f.key === key);
  const isFav = (name) => S.favs.includes(name);
  const libOf = (name) => S.lib.find((l) => l.family.toLowerCase() === name.toLowerCase());

  const top = el('header', { class: 'gf-top' });
  const drawer = el('aside', { class: 'gf-drawer', 'aria-label': 'Biblioteca de fontes' });
  encolhivel(drawer, 'typeface', 'a biblioteca', { icones: true });
  const main = el('main', { class: 'gf-main' });
  const bag = el('aside', { class: 'gf-bag', 'aria-label': 'Seleção' });
  root.append(el('div', { class: 'gf' }, top, el('div', { class: 'gf-body' }, drawer, main, bag)));

  async function load(refreshFaces = false) {
    try {
      const [faces, catalog, lib, favs, cols, folders] = await Promise.all([invoke('font_faces', { refresh: refreshFaces }), invoke('font_catalog'), invoke('font_library'), invoke('font_favs'), invoke('font_collections'), invoke('font_folders')]);
      Object.assign(S, { faces, catalog, lib, favs, cols, folders });
    } catch (e) { toast(errMsg(e), true); }
    S.loading = false; rebuild();
    S.selection = S.selection.filter(famBy);
  }

  // ---------- amostras (só fontes locais)
  const sampleText = (fam) => S.sample || fam?.faces.find((f) => f.sample)?.sample || SAMPLES[0];
  function previewEl(face, { text, size = S.size, weight, italic, cls = 'gf-prev' } = {}) {
    const n = el('div', { class: cls + ' loading', text: text ?? sampleText(), style: `font-size:${size}px` });
    faceFamily(face).then((fam) => {
      n.style.fontFamily = fam + ', system-ui';
      if (face.source === 'sistema') { n.style.fontWeight = String(face.weight); n.style.fontStyle = face.italic ? 'italic' : 'normal'; }
      if (weight) n.style.fontWeight = String(weight);
      if (italic) n.style.fontStyle = 'italic';
      n.classList.remove('loading');
    }).catch((e) => { n.classList.remove('loading'); n.classList.add('err'); n.title = 'Não foi possível desenhar: ' + errMsg(e); });
    return n;
  }

  // ---------- ações
  async function download(fam) {
    if (S.busy.has(fam.key)) return;
    S.busy.add(fam.key); paint();
    try {
      await call('font_add', { family: fam.family, category: fam.category });
      await load(true); libraryFonts(true);
      toast(`${fam.family} baixada: funciona sem internet.`);
    } catch { /* toast */ } finally { S.busy.delete(fam.key); paint(); }
  }
  async function setActive(fams, on) {
    const ids = fams.flatMap((f) => f.faces.filter((x) => x.source !== 'sistema').map((x) => x.id));
    if (!ids.length) return toast('Fontes do sistema já estão sempre ativas.');
    if (on && !(await confirmBox(`Ativar ${fams.length === 1 ? fams[0].family : fams.length + ' famílias'} no Mac? Os arquivos vão para ~/Library/Fonts e passam a aparecer em todos os apps. Nada que já exista lá é substituído.`, { ok: 'Ativar', danger: false }))) return;
    try {
      if (on) { const r = await call('font_activate', { ids }); toast(`${r.activated} arquivo(s) ativado(s)${r.skipped.length ? `; ${r.skipped.length} já existia(m) no sistema e foi(ram) mantido(s)` : ''}.`); }
      else { const n = await call('font_deactivate', { ids }); toast(`${n} arquivo(s) desativado(s) (na Lixeira).`); }
      await load(); paint();
    } catch { /* toast */ }
  }
  async function toggleFav(name) { await call('font_fav', { family: name, on: !isFav(name) }).catch(() => {}); S.favs = await invoke('font_favs'); paint(); }
  function toggleSel(key) { S.selection = S.selection.includes(key) ? S.selection.filter((k) => k !== key) : [...S.selection, key]; if (S.selection.length && !S.bag) S.bag = true; paint(); }
  async function exportCss(fams) {
    const names = fams.map((f) => libOf(f.family)?.family).filter(Boolean);
    if (!names.length) return toast('Exportar @font-face vale para famílias baixadas do Google Fonts.', true);
    let dest = null;
    try { dest = await T.dialog.open({ directory: true, multiple: false, title: 'Pasta onde criar “fontes-web”' }); } catch (e) { toast(errMsg(e), true); }
    if (!dest) return;
    try { toast(`Exportado: ${await call('font_export_css', { families: names, dest })}`); } catch { /* toast */ }
  }
  async function removeFromLibrary(fam) {
    const lib = libOf(fam.family);
    if (!lib || !(await confirmBox(`Tirar ${fam.family} das baixadas? Os arquivos vão para a Lixeira (e saem do sistema, se estiverem ativos).`, { ok: 'Remover' }))) return;
    try { await call('font_remove', { family: lib.family }); await load(true); libraryFonts(true); if (S.fam === fam.key && !famBy(fam.key)?.faces.length) S.fam = null; paint(); } catch { /* toast */ }
  }
  function collectionMenu(fams, x, y) {
    const names = fams.map((f) => f.family);
    popMenu(x, y, [
      ...S.cols.map((c) => ({ label: c.name, checked: names.every((n) => c.families.includes(n)), action: async () => {
        const all = names.every((n) => c.families.includes(n));
        const families = all ? c.families.filter((n) => !names.includes(n)) : [...new Set([...c.families, ...names])];
        await call('font_collection_save', { collection: { ...c, families } }).catch(() => {}); S.cols = await invoke('font_collections'); paint();
      } })),
      ...(S.cols.length ? ['sep'] : []),
      { label: 'Nova coleção…', action: async () => { const name = await ask('Nome da coleção', { ok: 'Criar' }); if (name) { await call('font_collection_save', { collection: { id: 0, name, families: names } }).catch(() => {}); S.cols = await invoke('font_collections'); paint(); } } },
    ]);
  }
  function familyMenu(fam, x, y) {
    popMenu(x, y, [
      { label: 'Abrir', action: () => openFamily(fam.key) },
      { label: 'Coleções…', action: () => collectionMenu([fam], x, y) },
      { label: 'Exportar @font-face…', disabled: !libOf(fam.family), action: () => exportCss([fam]) },
      ...(libOf(fam.family) ? ['sep', { label: 'Tirar das baixadas', action: () => removeFromLibrary(fam) }] : []),
    ]);
  }

  // ---------- barra superior
  function paintTop() {
    clear(top);
    const search = el('label', { class: 'gf-search' }, icon('search', { size: 18 }),
      el('input', { type: 'search', placeholder: 'Buscar fontes', value: S.q, 'aria-label': 'Buscar fontes', oninput: (e) => { S.q = e.target.value; S.shown = PAGE; S.fam = null; S.comparing = false; paintMainSoon(); } }));
    const sample = el('input', { class: 'gf-sample', type: 'text', placeholder: 'Digite algo para ver na amostra', value: S.sample, 'aria-label': 'Texto de amostra',
      oninput: (e) => { S.sample = e.target.value; main.querySelectorAll('.gf-prev:not(.fixed)').forEach((n) => { n.textContent = S.sample || SAMPLES[0]; }); } });
    const sizeVal = el('span', { class: 'gf-size-v', text: S.size + ' px' });
    const size = el('input', { type: 'range', min: '8', max: '160', value: String(S.size), 'aria-label': 'Tamanho da amostra',
      oninput: (e) => { S.size = +e.target.value; sizeVal.textContent = S.size + ' px'; main.querySelectorAll('.gf-prev:not(.fixed)').forEach((n) => { n.style.fontSize = S.size + 'px'; }); } });
    top.append(
      search, sample, el('div', { class: 'gf-size' }, icon('textSize', { size: 18 }), size, sizeVal),
      el('div', { class: 'gf-seg', role: 'group', 'aria-label': 'Visualização' },
        iconBtn('grid', 'Grade', () => { S.view = 'grade'; paint(); }, { on: S.view === 'grade', cls: 'sm' }),
        iconBtn('list', 'Lista', () => { S.view = 'lista'; paint(); }, { on: S.view === 'lista', cls: 'sm' })),
      iconBtn('bag', S.bag ? 'Esconder seleção' : 'Seleção de famílias', () => { S.bag = !S.bag; paint(); }, { on: S.bag, badge: S.selection.length }));
  }
  async function refreshCatalog() {
    S.refreshing = true; paintMain();
    try { S.catalog = await call('font_catalog_refresh'); rebuild(); toast(`${S.catalog.families.length} famílias no catálogo do Google Fonts.`); } catch { /* toast */ } finally { S.refreshing = false; paint(); }
  }

  // ---------- barra lateral: biblioteca, origens, pastas e coleções (um lugar por vez)
  function chip(label, on, onclick, extra = {}) { return el('button', { class: 'gf-chip' + (on ? ' on' : ''), 'aria-pressed': String(!!on), onclick, ...extra }, on ? icon('check', { size: 14 }) : null, el('span', { text: label })); }
  const toggleIn = (arr, v) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const refreshCols = async () => { S.cols = await invoke('font_collections'); paint(); };
  const colAtual = () => S.cols.find((c) => S.lugar === `col:${c.id}`);
  const pastaAtual = () => S.folders.find((p) => S.lugar === `pasta:${p}`);
  const nomePasta = (p) => p.split('/').filter(Boolean).pop() || p;
  const irPara = (lugar) => { S.lugar = lugar; S.shown = PAGE; S.fam = null; S.comparing = false; paint(); main.scrollTop = 0; };
  /** O lugar escolhido, no formato de filterFamilies. */
  function ondeDe(lugar) {
    if (lugar === 'favoritas') return { onlyFav: true, favs: S.favs };
    if (lugar === 'ativas') return { onlyActive: true };
    if (lugar.startsWith('src:')) return { sources: [lugar.slice(4)] };
    if (lugar.startsWith('pasta:')) return { folder: lugar.slice(6) };
    if (lugar.startsWith('col:')) return { collection: S.cols.find((c) => lugar === `col:${c.id}`)?.families || [] };
    return {};
  }
  function nomeLugar() {
    const col = colAtual(), pasta = pastaAtual();
    return col ? col.name : pasta ? nomePasta(pasta) : S.lugar.startsWith('src:') ? SOURCES[S.lugar.slice(4)] : LUGARES.find((l) => l[0] === S.lugar)[1];
  }
  function lugarBtn(id, nome, ic, extra = {}) {
    const on = S.lugar === id, n = S.loading ? '' : filterFamilies(families, ondeDe(id)).length, { class: cls = '', ...resto } = extra;
    return el('button', { class: `gf-lugar ${cls}${on ? ' on' : ''}`, type: 'button', 'aria-current': on ? 'page' : null, onclick: () => irPara(id), ...resto },
      icon(ic, { size: 20 }), el('span', { class: 't lado-texto', text: nome }), el('span', { class: 'n lado-texto', text: n === '' ? '' : n.toLocaleString('pt-BR') }));
  }
  function grupo(nome, acao, fn) {
    return el('div', { class: 'gf-grupo lado-some' }, el('span', { text: nome }), ...(acao ? [iconBtn('plus', acao, fn, { cls: 'sm' })] : []));
  }
  async function novaColecao() {
    const name = await ask('Nome da coleção', { ok: 'Criar' }); if (!name?.trim()) return;
    const id = await call('font_collection_save', { collection: { id: 0, name: name.trim(), families: [] } }).catch(() => null);
    S.cols = await invoke('font_collections'); if (id) irPara(`col:${id}`); else paint();
  }
  function paintDrawer() {
    const rolagem = drawer.scrollTop;
    if ((S.lugar.startsWith('col:') && !colAtual()) || (S.lugar.startsWith('pasta:') && !pastaAtual())) S.lugar = 'todas'; // saiu da lista
    clear(drawer).append(drawer.botaoEncolher,
      ...LUGARES.map(([id, n, ic]) => lugarBtn(id, n, ic)),
      grupo('Origem'), ...['sistema', 'biblioteca', 'google'].map((k) => lugarBtn(`src:${k}`, SOURCES[k], SOURCE_ICON[k], { 'data-src': k })),
      grupo('Pastas', 'Adicionar pasta de fontes', addFolder), ...S.folders.map((p) => lugarBtn(`pasta:${p}`, nomePasta(p), 'folder', { title: p, oncontextmenu: (e) => { e.preventDefault(); pastaMenu(p, e.clientX, e.clientY); } })),
      grupo('Coleções', 'Nova coleção', novaColecao), ...S.cols.map(colBtn));
    drawer.scrollTop = rolagem;
  }
  /** Coleção na barra lateral. Aceita cartões arrastados. */
  function colBtn(c) {
    return lugarBtn(`col:${c.id}`, c.name, 'bookmark', {
      class: 'gf-col', 'data-col': String(c.id),
      oncontextmenu: (e) => { e.preventDefault(); colMenu(c, e.clientX, e.clientY); },
      ondragover: (e) => { if ([...e.dataTransfer.types].includes('application/x-excalibur-font')) { e.preventDefault(); e.currentTarget.classList.add('drop'); } },
      ondragleave: (e) => e.currentTarget.classList.remove('drop'),
      ondrop: async (e) => { e.preventDefault(); e.currentTarget.classList.remove('drop'); const fam = famBy(e.dataTransfer.getData('application/x-excalibur-font')); if (fam && !c.families.includes(fam.family)) { await call('font_collection_save', { collection: { ...c, families: [...c.families, fam.family] } }).catch(() => {}); toast(`${fam.family} em “${c.name}”.`); refreshCols(); } },
    });
  }
  const pastaMenu = (p, x, y) => popMenu(x, y, [
    { label: p, disabled: true },
    { label: 'Tirar do Typo…', action: async () => { if (await confirmBox(`Tirar “${nomePasta(p)}” do Typo? Os arquivos continuam na pasta.`, { ok: 'Tirar' })) { await call('font_folder_remove', { path: p }).catch(() => {}); await load(); paint(); } } },
  ]);
  const colMenu = (c, x, y) => popMenu(x, y, [
    { label: 'Renomear…', action: async () => { const name = await ask('Novo nome', { value: c.name, ok: 'Salvar' }); if (name) { await call('font_collection_save', { collection: { ...c, name } }).catch(() => {}); refreshCols(); } } },
    { label: 'Exportar @font-face…', action: () => exportCss(c.families.map((n) => famBy(n.toLowerCase())).filter(Boolean)) },
    { label: 'Excluir coleção', action: async () => { if (await confirmBox(`Excluir a coleção “${c.name}”? As fontes continuam onde estão.`, { ok: 'Excluir' })) { await call('font_collection_delete', { id: c.id }).catch(() => {}); refreshCols(); } } },
  ]);
  async function addFolder() {
    let dir = null;
    try { dir = await T.dialog.open({ directory: true, multiple: false, title: 'Pasta com fontes (.ttf, .otf, .ttc)' }); } catch (e) { toast(errMsg(e), true); }
    if (!dir) return;
    S.loading = true; paint();
    try { await call('font_folder_add', { path: dir }); await load(); S.lugar = S.folders.includes(dir) ? `pasta:${dir}` : 'todas'; toast('Pasta adicionada.'); } catch { /* toast */ } finally { S.loading = false; paint(); }
  }

  // ---------- resultados
  function visible() { return sortFamilies(filterFamilies(families, { ...S.f, ...ondeDe(S.lugar), q: S.q }), S.sort); }
  // Filtros em botões com menu, sobre os resultados: valem dentro do lugar escolhido na barra lateral
  const filtrando = () => !!S.q || S.f.cats.length > 0 || S.f.variable || !!S.f.subset;
  function filtros() {
    const muda = (fn) => () => { fn(); S.shown = PAGE; paint(); };
    const menu = (nome, valor, itens) => el('button', { class: 'gf-chip' + (valor ? ' on' : ''), type: 'button', 'aria-haspopup': 'menu', 'data-filtro': nome,
      onclick: (e) => { const b = e.currentTarget.getBoundingClientRect(); popMenu(b.left, b.bottom + 4, itens()); } }, el('span', { text: valor ? `${nome}: ${valor}` : nome }), icon('chevronDown', { size: 14 }));
    const { cats, subset } = S.f;
    return el('div', { class: 'gf-filtros', role: 'group', 'aria-label': 'Filtros' },
      menu('Estilo', cats.length > 1 ? `${cats.length} escolhidos` : cats[0] || '', () => CATEGORIES.map((c) => ({ label: c, checked: cats.includes(c), action: muda(() => { S.f.cats = toggleIn(cats, c); }) }))),
      menu('Alfabeto', subset ? SUBSETS.find((x) => x[0] === subset)[1] : '', () => SUBSETS.map(([v, n, l]) => ({ label: n, kbd: v ? l : '', checked: subset === v, action: muda(() => { S.f.subset = v; }) }))),
      chip('Variáveis', S.f.variable, muda(() => { S.f.variable = !S.f.variable; }), { title: 'Só fontes com eixos variáveis' }),
      ...(filtrando() ? [el('button', { class: 'gf-limpar', type: 'button', text: 'Limpar filtros', onclick: () => { S.f = NO_FILTERS(); S.q = ''; S.shown = PAGE; paint(); } })] : []));
  }
  function familyActions(fam) {
    const busy = S.busy.has(fam.key);
    return el('div', { class: 'gf-acts' },
      iconBtn('star', isFav(fam.family) ? 'Tirar das favoritas' : 'Favoritar', (e) => { e.stopPropagation(); toggleFav(fam.family); }, { on: isFav(fam.family), cls: 'sm' }),
      fam.remote ? iconBtn('download', busy ? 'Baixando…' : `Baixar ${fam.family}`, (e) => { e.stopPropagation(); download(fam); }, { disabled: busy, cls: 'sm' + (busy ? ' spin' : '') })
        : fam.activatable ? iconBtn('power', fam.active ? 'Desativar no Mac' : 'Ativar no Mac', (e) => { e.stopPropagation(); setActive([fam], !fam.active); }, { on: fam.active, cls: 'sm' }) : null,
      iconBtn('bag', S.selection.includes(fam.key) ? 'Tirar da seleção' : 'Pôr na seleção', (e) => { e.stopPropagation(); toggleSel(fam.key); }, { on: S.selection.includes(fam.key), cls: 'sm' }));
  }
  function card(fam) {
    const face = regularFace(fam.faces);
    const meta = [fam.designer, fam.variable ? 'Variável' : `${fam.styles} ${fam.styles === 1 ? 'estilo' : 'estilos'}`, fam.sources.map((s) => (s === 'pasta' ? 'Pasta' : SOURCES[s])).join(' · '), fam.active && fam.activatable ? 'Ativa no Mac' : ''].filter(Boolean).join(' · ');
    const n = el('article', { class: 'gf-card', tabindex: '0', draggable: 'true', 'aria-label': fam.family, 'data-family': fam.key,
      onclick: () => openFamily(fam.key), onkeydown: (e) => { if (e.key === 'Enter' && e.target === n) openFamily(fam.key); },
      ondragstart: (e) => { e.dataTransfer.setData('application/x-excalibur-font', fam.key); e.dataTransfer.setData('text/plain', fam.family); e.dataTransfer.effectAllowed = 'copy'; },
      oncontextmenu: (e) => { e.preventDefault(); familyMenu(fam, e.clientX, e.clientY); } },
      el('div', { class: 'gf-card-head' }, el('div', { class: 'gf-card-t' }, el('strong', { text: fam.family }), el('span', { class: 'muted', text: meta })), familyActions(fam)),
      face ? previewEl(face) : el('div', { class: 'gf-remote' }, icon('cloud', { size: 18 }), el('span', { text: 'No Google Fonts. Baixe para ver a amostra (nada é carregado da internet só para olhar).' })));
    return n;
  }
  function paintResults() {
    const list = visible(), col = colAtual(), pasta = pastaAtual();
    const sort = el('label', { class: 'gf-sort' }, icon('sort', { size: 16 }),
      el('select', { 'aria-label': 'Ordenar', onchange: (e) => { S.sort = e.target.value; paint(); } }, ...[['popular', 'Mais usadas'], ['nome', 'Nome'], ['estilos', 'Mais estilos']].map(([v, n]) => el('option', { value: v, text: n, selected: S.sort === v }))));
    const abaixo = (fn) => (e) => { const b = e.currentTarget.getBoundingClientRect(); fn(b.left, b.bottom + 4); };
    // a ação de cada lugar fica ao lado do nome dele
    const acao = col ? iconBtn('more', `Opções da coleção ${col.name}`, abaixo((x, y) => colMenu(col, x, y)), { cls: 'sm' })
      : pasta ? iconBtn('more', `Opções da pasta ${nomePasta(pasta)}`, abaixo((x, y) => pastaMenu(pasta, x, y)), { cls: 'sm' })
        : S.lugar === 'src:google' ? iconBtn('refresh', S.refreshing ? 'Atualizando o catálogo…' : 'Atualizar catálogo do Google Fonts', refreshCatalog, { disabled: S.refreshing, cls: 'sm' + (S.refreshing ? ' spin' : '') })
          : S.lugar === 'src:sistema' || S.lugar === 'todas' ? iconBtn('refresh', 'Reler as fontes do computador', async () => { S.loading = true; paint(); await load(true); paint(); }, { disabled: S.loading, cls: 'sm' + (S.loading ? ' spin' : '') }) : null;
    const n = list.length.toLocaleString('pt-BR');
    main.append(el('div', { class: 'gf-res-head' }, el('h2', { text: nomeLugar() }), acao,
      el('span', { class: 'muted gf-count', text: S.loading ? 'Lendo as fontes do computador…' : `${n} ${list.length === 1 ? 'família' : 'famílias'}` }), el('div', { class: 'grow' }), sort), filtros());
    if (!S.catalog.ts && !S.loading && ['todas', 'src:google'].includes(S.lugar)) main.append(el('div', { class: 'gf-banner' }, icon('cloud', { size: 18 }),
      el('span', { text: 'O catálogo do Google Fonts ainda não foi baixado. Ele só é buscado quando você pede.' }),
      el('button', { class: 'btn primary', text: 'Baixar catálogo', onclick: refreshCatalog })));
    main.append(el('div', { class: 'gf-results ' + S.view, role: 'list' }, ...list.slice(0, S.shown).map(card)));
    if (!list.length && !S.loading) main.append(el('div', { class: 'empty', text: filtrando() ? 'Nenhuma família com esses filtros.' : col ? 'Coleção vazia. Arraste fontes da lista para o nome dela, na barra lateral.' : { favoritas: 'Clique na estrela de uma fonte para guardá-la aqui.', 'src:biblioteca': 'As fontes que você baixar do Google Fonts aparecem aqui.' }[S.lugar] || 'Nenhuma fonte aqui.' }));
    if (list.length > S.shown) main.append(el('button', { class: 'btn gf-more', text: `Mostrar mais (${list.length - S.shown})`, onclick: () => { S.shown += PAGE; paint(); } }));
  }

  // ---------- página da família
  function openFamily(key) { S.fam = key; S.comparing = false; S.tab = 'amostra'; S.tester = { faceId: null, axes: {}, feats: {}, lh: 1.3, align: 'left', dark: false, text: '' }; paint(); main.scrollTop = 0; }
  function paintFamily() {
    const fam = famBy(S.fam);
    if (!fam) { S.fam = null; return paintResults(); }
    const busy = S.busy.has(fam.key);
    if (fam.remote) S.tab = 'sobre';
    main.append(el('div', { class: 'gf-fam-head' },
      iconBtn('back', 'Voltar para a lista', () => { S.fam = null; paint(); }),
      el('div', { class: 'gf-fam-t' }, el('h1', { text: fam.family }),
        el('span', { class: 'muted', text: [fam.designer && `Criada por ${fam.designer}`, fam.category, fam.sources.map((s) => SOURCES[s]).join(' · ')].filter(Boolean).join(' · ') })),
      el('div', { class: 'grow' }),
      iconBtn('star', isFav(fam.family) ? 'Tirar das favoritas' : 'Favoritar', () => toggleFav(fam.family), { on: isFav(fam.family) }),
      iconBtn('bookmark', 'Coleções', (e) => { const r = e.currentTarget.getBoundingClientRect(); collectionMenu([fam], r.left, r.bottom + 4); }),
      fam.activatable ? iconBtn('power', fam.active ? 'Desativar no Mac' : 'Ativar no Mac', () => setActive([fam], !fam.active), { on: fam.active }) : null,
      libOf(fam.family) ? iconBtn('code', 'Exportar @font-face', () => exportCss([fam])) : null,
      libOf(fam.family) ? iconBtn('trash', 'Tirar das baixadas', () => removeFromLibrary(fam)) : null,
      fam.remote ? el('button', { class: 'btn primary gf-get', disabled: busy, onclick: () => download(fam) }, icon('download', { size: 18 }), el('span', { text: busy ? 'Baixando…' : 'Baixar família' }))
        : el('button', { class: 'btn primary gf-get', onclick: () => toggleSel(fam.key) }, icon('bag', { size: 18 }), el('span', { text: S.selection.includes(fam.key) ? 'Na seleção' : 'Selecionar' }))));
    main.append(el('div', { class: 'gf-tabs', role: 'tablist' }, ...TABS.map(([k, n, ic]) => el('button', { role: 'tab', class: 'gf-tab' + (S.tab === k ? ' on' : ''), 'aria-selected': String(S.tab === k), 'data-tab': k,
      disabled: fam.remote && k !== 'sobre' ? true : null, onclick: () => { S.tab = k; paint(); } }, icon(ic, { size: 18 }), el('span', { text: n })))));
    ({ amostra: tabAmostra, testar: tabTestar, glifos: tabGlifos, sobre: tabSobre })[S.tab](fam);
  }
  function tabAmostra(fam) {
    main.append(el('div', { class: 'gf-styles' }, ...fam.faces.map((f) => el('div', { class: 'gf-style' },
      el('div', { class: 'gf-style-h' }, el('span', { text: `${f.style || styleLabel(String(f.weight) + (f.italic ? 'i' : ''))} · ${f.weight}${f.axes.length ? ' · variável' : ''}` }), el('span', { class: 'muted', text: f.source === 'sistema' ? 'Sistema' : f.file }),
        iconBtn('sliders', 'Testar este estilo', () => { S.tab = 'testar'; S.tester.faceId = f.id; paint(); }, { cls: 'sm' })),
      previewEl(f, { text: sampleText(fam) })))));
  }
  function tabTestar(fam) {
    const t = S.tester;
    const face = fam.faces.find((f) => f.id === t.faceId) || regularFace(fam.faces);
    t.faceId = face.id;
    const box = el('div', { class: 'gf-tester' + (t.dark ? ' dark' : '') });
    const area = previewEl(face, { text: t.text || sampleText(fam), cls: 'gf-prev gf-area fixed', size: S.size });
    area.contentEditable = 'true'; area.spellcheck = false; area.setAttribute('aria-label', 'Texto de teste (editável)');
    area.addEventListener('input', () => { t.text = area.textContent; });
    const apply = () => { area.style.lineHeight = String(t.lh); area.style.textAlign = t.align; area.style.fontVariationSettings = variationCss(t.axes); area.style.fontFeatureSettings = featureCss(t.feats); };
    apply();
    const faceSel = el('select', { 'aria-label': 'Estilo', onchange: (e) => { t.faceId = e.target.value; t.axes = {}; paint(); } }, ...fam.faces.map((f) => el('option', { value: f.id, text: `${f.style || f.weight}${f.italic ? ' (itálico)' : ''}`, selected: f.id === face.id })));
    const lh = el('input', { type: 'range', min: '0.8', max: '2.4', step: '0.05', value: String(t.lh), 'aria-label': 'Entrelinha', oninput: (e) => { t.lh = +e.target.value; apply(); } });
    const axes = face.axes.map((a) => {
      const v = el('span', { class: 'gf-axis-v', text: String(t.axes[a.tag] ?? a.def) });
      return el('label', { class: 'gf-axis' }, el('span', { text: `${a.name} (${a.tag})` }),
        el('input', { type: 'range', min: String(a.min), max: String(a.max), step: a.max - a.min > 20 ? '1' : '0.1', value: String(t.axes[a.tag] ?? a.def), 'aria-label': a.name, 'data-axis': a.tag,
          oninput: (e) => { t.axes[a.tag] = +e.target.value; v.textContent = e.target.value; apply(); } }), v);
    });
    const feats = el('div', { class: 'gf-chips gf-feats' }, el('span', { class: 'muted', text: 'Lendo recursos…' }));
    invoke('font_face_detail', { id: face.id }).then((d) => {
      clear(feats);
      if (!d.features.length) return feats.append(el('span', { class: 'muted', text: 'Sem recursos OpenType.' }));
      feats.append(...d.features.map((tag) => chip(`${FEATURE_NAMES[tag] || tag} · ${tag}`, !!t.feats[tag], () => { if (t.feats[tag]) delete t.feats[tag]; else t.feats[tag] = true; paint(); }, { title: tag, 'data-feat': tag })));
    }).catch((e) => { clear(feats); feats.append(el('span', { class: 'muted', text: errMsg(e) })); });
    box.append(el('div', { class: 'gf-tester-ctl' },
      faceSel,
      el('label', { class: 'gf-ctl', title: 'Entrelinha' }, icon('lineHeight', { size: 18 }), lh),
      el('div', { class: 'gf-seg', role: 'group', 'aria-label': 'Alinhamento' }, ...[['left', 'alignLeft', 'À esquerda'], ['center', 'alignCenter', 'Centralizado'], ['right', 'alignRight', 'À direita']].map(([a, ic, n]) => iconBtn(ic, n, () => { t.align = a; paint(); }, { on: t.align === a, cls: 'sm' }))),
      iconBtn('contrast', t.dark ? 'Fundo claro' : 'Fundo escuro', () => { t.dark = !t.dark; paint(); }, { on: t.dark, cls: 'sm' })), area);
    if (axes.length) box.append(el('h4', { text: 'Eixos variáveis' }), el('div', { class: 'gf-axes' }, ...axes));
    box.append(el('h4', { text: 'Recursos OpenType' }), feats);
    main.append(box);
  }
  function tabGlifos(fam) {
    const face = regularFace(fam.faces);
    const grid = el('div', { class: 'gf-glyphs', role: 'list' }, el('span', { class: 'muted', text: 'Lendo glifos…' }));
    const big = el('div', { class: 'gf-glyph-big', hidden: true });
    const count = el('span', { class: 'muted gf-glyph-count' });
    const blockSel = el('select', { 'aria-label': 'Bloco Unicode', onchange: (e) => { S.glyphBlock = +e.target.value; paint(); } }, ...BLOCKS.map(([n], i) => el('option', { value: String(i), text: n, selected: S.glyphBlock === i })));
    main.append(el('div', { class: 'gf-glyph-bar' }, blockSel, count), el('div', { class: 'gf-glyph-wrap' }, grid, big));
    faceFamily(face).then((css) => invoke('font_face_detail', { id: face.id }).then((d) => {
      const [, lo, hi] = BLOCKS[S.glyphBlock];
      const chars = d.chars.filter((c) => c >= lo && c <= hi);
      count.textContent = `${chars.length} de ${d.chars.length} caracteres · ${face.glyphs} glifos na fonte`;
      clear(grid); grid.style.fontFamily = css + ', system-ui';
      if (face.source === 'sistema') grid.style.fontWeight = String(face.weight);
      const show = (c) => {
        big.hidden = false; clear(big); big.style.fontFamily = grid.style.fontFamily; big.style.fontWeight = grid.style.fontWeight;
        big.append(el('div', { class: 'gf-glyph-char', text: String.fromCodePoint(c) }), el('strong', { text: hexCode(c) }),
          iconBtn('copy', 'Copiar caractere', async () => { try { await navigator.clipboard.writeText(String.fromCodePoint(c)); toast('Copiado.'); } catch { toast('Não foi possível copiar.', true); } }, { cls: 'sm' }));
      };
      grid.append(...chars.slice(0, 3000).map((c) => el('button', { class: 'gf-glyph', role: 'listitem', title: hexCode(c), 'aria-label': `${String.fromCodePoint(c)} ${hexCode(c)}`, text: String.fromCodePoint(c), onclick: () => show(c) })));
      if (chars.length > 3000) grid.append(el('p', { class: 'muted', text: `Mostrando 3000 de ${chars.length}. Escolha um bloco para ver o resto.` }));
    })).catch((e) => { clear(grid); grid.append(el('span', { class: 'muted', text: errMsg(e) })); });
  }
  function tabSobre(fam) {
    const f = regularFace(fam.faces) || {};
    const row = (k, v, url) => (v ? el('div', { class: 'gf-about-r' }, el('span', { class: 'muted', text: k }), el('span', { text: url ? `${v} (${url})` : v })) : null);
    const lib = libOf(fam.family);
    const lic = el('pre', { class: 'gf-license', text: f.license || (fam.remote ? '' : 'Sem texto de licença dentro do arquivo.') });
    if (lib) invoke('font_license', { family: lib.family }).then((txt) => { if (txt) lic.textContent = txt; }).catch(() => {});
    main.append(el('div', { class: 'gf-about' },
      f.description ? el('p', { text: f.description }) : null,
      row('Designer', f.designer || fam.designer, f.designer_url), row('Fabricante', f.manufacturer, f.vendor_url), row('Categoria', fam.category),
      row('Estilos', fam.remote ? (fam.catalogStyles || []).map(styleLabel).join(', ') : `${fam.faces.length}${fam.variable ? ' (variável)' : ''}`),
      row('Alfabetos', (fam.subsets || []).join(', ')), row('Versão', f.version), row('Glifos', f.glyphs ? String(f.glyphs) : ''),
      row('Arquivos', [...new Set(fam.faces.map((x) => x.file))].join(', ')),
      row('Origem', fam.sources.map((s) => SOURCES[s]).join(', ')), row('Copyright', f.copyright),
      el('h4', { text: `Licença${lib ? ': ' + licenseName(lib.license) : ''}` }), f.license_url ? el('p', { class: 'muted', text: f.license_url }) : null,
      fam.remote ? el('p', { class: 'muted', text: 'Fontes do Google Fonts são livres para uso pessoal e comercial (SIL OFL ou Apache). Baixe para ler a licença que vem com a família.' }) : lic));
  }

  // ---------- seleção (sacola) e comparar
  function paintBag() {
    clear(bag); bag.hidden = !S.bag;
    if (!S.bag) return;
    const fams = S.selection.map(famBy).filter(Boolean);
    const act = (ic, label, fn, disabled = false) => el('button', { class: 'gf-bag-act', disabled: disabled || !fams.length || null, onclick: fn }, icon(ic, { size: 18 }), el('span', { text: label }));
    bag.append(el('div', { class: 'gf-bag-h' }, el('h3', { text: `Seleção (${fams.length})` }), iconBtn('close', 'Fechar seleção', () => { S.bag = false; paint(); }, { cls: 'sm' })),
      fams.length ? el('ul', { class: 'gf-bag-list' }, ...fams.map((f) => el('li', {}, el('span', { text: f.family }), iconBtn('minus', `Tirar ${f.family} da seleção`, () => toggleSel(f.key), { cls: 'sm' }))))
        : el('p', { class: 'muted', text: 'Use a sacola nos cartões para juntar famílias aqui.' }),
      el('div', { class: 'gf-bag-acts' },
        act('download', 'Baixar as do Google', async () => { for (const f of fams.filter((x) => x.remote)) await download(f); }, !fams.some((f) => f.remote)),
        act('power', 'Ativar no Mac', () => setActive(fams.filter((f) => f.activatable), true), !fams.some((f) => f.activatable && !f.active)),
        act('compare', 'Comparar', () => { S.compareKeys = fams.filter((f) => !f.remote).slice(0, 4).map((f) => f.key); S.fam = null; S.comparing = true; paint(); }, fams.filter((f) => !f.remote).length < 2),
        act('code', 'Exportar @font-face', () => exportCss(fams), !fams.some((f) => libOf(f.family))),
        act('bookmark', 'Pôr numa coleção', (e) => { const r = e.currentTarget.getBoundingClientRect(); collectionMenu(fams, r.left, r.bottom + 4); }),
        act('trash', 'Limpar seleção', () => { S.selection = []; paint(); })));
  }
  function paintCompare() {
    const fams = S.compareKeys.map(famBy).filter((f) => f && f.faces.length);
    main.append(el('div', { class: 'gf-fam-head' }, iconBtn('back', 'Voltar para a lista', () => { S.comparing = false; paint(); }), el('div', { class: 'gf-fam-t' }, el('h1', { text: 'Comparar' }), el('span', { class: 'muted', text: 'Mesmo texto e tamanho, lado a lado.' }))),
      el('div', { class: 'gf-compare', style: `grid-template-columns:repeat(${Math.max(1, fams.length)},minmax(0,1fr))` }, ...fams.map((f) => {
        const r = regularFace(f.faces), bold = [...f.faces].reverse().find((x) => !x.italic && x.weight >= 600);
        return el('div', { class: 'gf-cmp' }, el('strong', { text: f.family }), el('span', { class: 'muted', text: f.sources.map((s) => SOURCES[s]).join(' · ') }),
          previewEl(r), bold ? previewEl(bold, { text: 'Negrito 0123456789', size: Math.round(S.size * 0.6) }) : null, previewEl(r, { text: SAMPLES[2], size: Math.round(S.size * 0.45) }));
      })));
  }

  // ---------- pintura
  let soon = null;
  const paintMainSoon = () => { clearTimeout(soon); soon = setTimeout(() => { paintMain(); }, 140); };
  function paintMain() {
    clear(main);
    if (S.comparing) paintCompare(); else if (S.fam) paintFamily(); else paintResults();
  }
  function paint() { paintTop(); paintDrawer(); paintMain(); paintBag(); }

  paint();
  await load();
  if (ctx?.payload?.family) S.fam = ctx.payload.family.toLowerCase();
  paint();
  current = { open: (fam) => openFamily(fam.toLowerCase()), reload: async () => { await load(true); paint(); }, state: S, families: () => families };
}

export function onOpen(opts) { if (opts?.payload?.family) current?.open(opts.payload.family); }
export function unmount() { current = null; }
/** Estado interno (usado pelo autoteste). */
export const _debug = () => current;
