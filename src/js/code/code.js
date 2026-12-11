// Código: editor estilo Visual Studio Code. O motor é o Monaco (o editor do próprio VS Code, MIT), servido localmente de
// src/vendor/monaco — nada de CDN. Barra de atividades, Explorador, Pesquisar, abas com "não salvo", editor dividido,
// Paleta de Comandos (⇧⌘P), Ir para arquivo (⌘P), barra de status e os menus do VS Code em pt-BR.
// Disco: code.rs (ler, criar, listar, buscar) + files.rs (salvar atômico, renomear, Lixeira), tudo por files::scoped().
import { invoke } from '../api.js';
import { usarCss, el, clear, toast, errMsg, confirmBox, overlayHooks, abrirModal, fecharModal, ask } from '../util.js';
usarCss('sob-demanda/lateral'); // trilha lateral no padrão comum (decisão #192)
import { popMenu } from '../desktop/menu.js';
import * as wm from '../windows/wm.js';
import { languageOf, languageName, quickOpen, filterCommands, relPath, validName, groupHits } from './code-core.js';

const T = window.__TAURI__;
const RECENT = 'excalibur.code.recent'; // só caminhos de pastas recentes (sem segredos)
const HIDE = new Set(['.git', '.DS_Store']);
let monacoP = null;
let inst = null;

/** Carrega o Monaco uma vez (loader AMD local; os workers vêm do mesmo endereço). */
export function loadMonaco() {
  if (monacoP) return monacoP;
  // O Monaco cancela trabalho pendente (destaques, sugestões) ao trocar ou fechar arquivos; esses "Canceled" são
  // esperados e não são erro do app.
  addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    if (r && (r.name === 'Canceled' || r.message === 'Canceled')) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  monacoP = new Promise((resolve, reject) => {
    const go = () => {
      // No app (tauri://) o WebKit não entrega os scripts de dentro do worker; pedir o worker só gera erro antes de o
      // Monaco cair para a thread principal. Então vamos direto para ela (arquivos grandes de TypeScript ficam mais lentos).
      if (location.protocol === 'tauri:') window.MonacoEnvironment = { getWorker: () => { throw new Error('workers desligados no app'); } };
      window.require.config({ paths: { vs: 'vendor/monaco/vs' } });
      window.require(['vs/editor/editor.main'], () => resolve(window.monaco), (e) => reject(e));
    };
    if (window.require?.config) return go();
    const s = document.createElement('script');
    s.src = 'vendor/monaco/vs/loader.js';
    s.onload = go;
    s.onerror = () => { monacoP = null; reject(new Error('O editor (Monaco) não carregou.')); };
    document.head.append(s);
  });
  return monacoP;
}

const ICON = {
  files: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  git: '<circle cx="6.5" cy="5.5" r="2"/><circle cx="6.5" cy="18.5" r="2"/><circle cx="17.5" cy="7.5" r="2"/><path d="M6.5 7.5v9"/><path d="M17.5 9.5c0 4.5-5 4-9.6 7.6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
  newFile: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 11v6M9 14h6"/>',
  newDir: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10v6M9 13h6"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v3.8h-3.8"/>',
  collapse: '<path d="M8 10l4-4 4 4M8 18l4-4 4 4"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  close: '<path d="M7 7l10 10M17 7L7 17"/>',
  split: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M12 4.5v15"/>',
};
const svg = (d, cls = '') => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); if (cls) s.setAttribute('class', cls); s.innerHTML = d; return s; }; // SVG estático
const base = (p) => String(p).split('/').pop();
const dirOf = (p) => String(p).replace(/\/[^/]*$/, '');
const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT) || '[]').filter((x) => typeof x === 'string').slice(0, 8); } catch { return []; } };
const remember = (p) => { try { localStorage.setItem(RECENT, JSON.stringify([p, ...recent().filter((x) => x !== p)].slice(0, 8))); } catch { /* sem armazenamento */ } };

function choice(message, buttons) {
  return new Promise((resolve) => {
    const done = (v) => { fecharModal(overlay); resolve(v); };
    const overlay = el('div', { class: 'share-overlay' },
      el('div', { class: 'card col', style: 'width:min(420px, calc(100vw - 32px))', role: 'alertdialog', 'aria-modal': 'true' },
        el('div', { class: 'alerta-titulo', text: message }),
        el('div', { class: 'row', style: 'justify-content:flex-end' }, ...buttons.map(([v, label, cls]) => el('button', { class: 'btn ' + (cls || ''), text: label, onclick: () => done(v) })))));
    abrirModal(overlay, { aoEsc: buttons.some(([v]) => v === 'cancel') ? () => done('cancel') : null });
  });
}

function loadCss() {
  if (document.getElementById('cd-css')) return;
  document.head.append(el('link', { id: 'cd-css', rel: 'stylesheet', href: 'styles/code.css' }));
}

export async function mount(root, ctx) {
  loadCss();
  const S = {
    root: null, children: new Map(), open: new Set(), files: null,
    docs: new Map(), // caminho → { model, saved, eol, binary }
    groups: [], active: 0, side: 'explorer', sideOn: true, sel: null,
    search: { q: '', regex: false, case: false, word: false, include: '', res: null, busy: false },
    branch: '', theme: '', monaco: null,
  };
  const box = el('div', { class: 'cd' });
  root.append(box);
  const activity = el('nav', { class: 'cd-act', 'aria-label': 'Barra de atividades' });
  const side = el('aside', { class: 'cd-side' });
  const main = el('div', { class: 'cd-main' });
  const status = el('footer', { class: 'cd-status', role: 'status' });
  box.append(el('div', { class: 'cd-body' }, activity, side, main), status);
  clear(main).append(el('div', { class: 'cd-loading muted', text: 'Carregando o editor…' }));

  let monaco;
  try { monaco = S.monaco = await loadMonaco(); }
  catch (e) { clear(main).append(el('div', { class: 'cd-loading', text: errMsg(e) })); return; }
  applyTheme();

  // ---------- tema: segue o claro/escuro do Excalibur
  function applyTheme() {
    const dark = document.documentElement.dataset.theme === 'dark' || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
    const cs = getComputedStyle(document.documentElement);
    const bg = cs.getPropertyValue('--bg').trim() || (dark ? '#0f1115' : '#ffffff');
    const ac = cs.getPropertyValue('--ac').trim() || '#30bebf';
    const name = dark ? 'excalibur-escuro' : 'excalibur-claro';
    monaco.editor.defineTheme(name, { base: dark ? 'vs-dark' : 'vs', inherit: true, rules: [], colors: { 'editor.background': bg, 'editorCursor.foreground': ac, 'focusBorder': ac } });
    monaco.editor.setTheme(name);
    S.theme = name;
  }
  const onSettings = () => applyTheme();
  document.addEventListener('exc-settings', onSettings);

  // ---------- documentos
  async function openFile(path, { line, col, group = S.active, preview = false } = {}) {
    let d = S.docs.get(path);
    if (!d) {
      let doc;
      try { doc = await invoke('code_read', { path }); } catch (e) { return toast(errMsg(e), true); }
      if (doc.binary) return toast(`“${base(path)}” é binário; o Código só abre texto.`, true);
      const model = monaco.editor.createModel(doc.text, languageOf(path), monaco.Uri.file(path));
      if (doc.eol === 'CRLF') model.setEOL(monaco.editor.EndOfLineSequence.CRLF);
      d = { model, saved: model.getAlternativeVersionId(), eol: doc.eol };
      model.onDidChangeContent(() => { paintTabs(); paintStatus(); });
      S.docs.set(path, d);
    }
    const g = ensureGroup(group);
    if (!g.tabs.includes(path)) g.tabs.push(path);
    g.cur = path; S.active = S.groups.indexOf(g);
    g.editor.setModel(d.model);
    if (line) { g.editor.revealLineInCenter(line); g.editor.setPosition({ lineNumber: line, column: col || 1 }); }
    g.editor.focus();
    S.sel = path;
    paintTabs(); paintStatus(); paintTree();
    void preview;
  }
  const dirty = (path) => { const d = S.docs.get(path); return !!d && d.model.getAlternativeVersionId() !== d.saved; };
  async function save(path = cur()) {
    if (!path) return false;
    const d = S.docs.get(path);
    if (!d) return false;
    try {
      await invoke('fs_write_text', { path, content: d.model.getValue() });
      d.saved = d.model.getAlternativeVersionId();
      paintTabs(); paintStatus();
      return true;
    } catch (e) { toast(errMsg(e), true); return false; }
  }
  async function saveAs() {
    const path = cur(); if (!path) return;
    let dest;
    try { dest = await T.dialog.save({ defaultPath: path }); } catch { dest = null; }
    if (!dest) return;
    try {
      await invoke('fs_write_text', { path: dest, content: S.docs.get(path).model.getValue() });
      await openFile(dest);
      if (S.root && dest.startsWith(S.root + '/')) { S.children.delete(dirOf(dest)); S.files = null; paintTree(); }
    } catch (e) { toast(errMsg(e), true); }
  }
  async function saveAll() { for (const p of [...S.docs.keys()].filter(dirty)) await save(p); }
  async function closeTab(path = cur(), gi = S.active) {
    const g = S.groups[gi]; if (!g || !path) return false;
    const elsewhere = S.groups.some((x, i) => i !== gi && x.tabs.includes(path));
    if (dirty(path) && !elsewhere) {
      const r = await choice(`Deseja salvar as alterações feitas em ${base(path)}? Elas serão perdidas se você não salvar.`, [['cancel', 'Cancelar'], ['discard', 'Não Salvar'], ['save', 'Salvar', 'primary']]);
      if (r === 'cancel' || r == null) return false;
      if (r === 'save' && !(await save(path))) return false;
    }
    const i = g.tabs.indexOf(path);
    g.tabs.splice(i, 1);
    if (!elsewhere) { S.docs.get(path)?.model.dispose(); S.docs.delete(path); }
    if (g.cur === path) {
      g.cur = g.tabs[Math.min(i, g.tabs.length - 1)] || null;
      g.editor.setModel(g.cur ? S.docs.get(g.cur).model : null);
    }
    if (!g.tabs.length && S.groups.length > 1) { g.editor.dispose(); S.groups.splice(gi, 1); S.active = 0; layoutGroups(); }
    paintTabs(); paintStatus();
    return true;
  }
  const cur = () => S.groups[S.active]?.cur || null;
  const curEditor = () => S.groups[S.active]?.editor || null;

  // ---------- grupos de editor (⌘\ divide)
  function ensureGroup(i) {
    if (S.groups[i]) return S.groups[i];
    const tabs = el('div', { class: 'cd-tabs', role: 'tablist' });
    const crumbs = el('div', { class: 'cd-crumbs' });
    const host = el('div', { class: 'cd-editor' });
    const wrap = el('section', { class: 'cd-group' }, tabs, crumbs, host);
    const editor = monaco.editor.create(host, {
      model: null, automaticLayout: true, theme: S.theme, fontSize: 13, fontFamily: 'SF Mono, Menlo, Monaco, monospace',
      minimap: { enabled: true }, renderWhitespace: 'selection', bracketPairColorization: { enabled: true }, smoothScrolling: true,
      cursorBlinking: 'smooth', scrollBeyondLastLine: true, tabSize: 2, fixedOverflowWidgets: true,
    });
    const g = { tabs: [], cur: null, editor, wrap, tabsEl: tabs, crumbs };
    editor.onDidFocusEditorText(() => { S.active = S.groups.indexOf(g); paintTabs(); paintStatus(); });
    editor.onDidChangeCursorPosition(() => paintStatus());
    S.groups[i] = g;
    layoutGroups();
    return g;
  }
  function layoutGroups() {
    clear(main);
    if (!S.groups.length) { main.append(welcome()); return; }
    main.style.gridTemplateColumns = S.groups.map(() => '1fr').join(' ');
    main.append(...S.groups.map((g) => g.wrap));
  }
  async function split() {
    const path = cur();
    if (!path) return;
    const gi = S.groups.length < 2 ? 1 : (S.active === 0 ? 1 : 0);
    await openFile(path, { group: gi });
  }

  // ---------- pasta aberta
  async function openFolder(path) {
    if (!path) {
      try { path = await T.dialog.open({ directory: true, title: 'Abrir Pasta' }); } catch { path = null; }
      if (!path) return;
    }
    S.root = path.replace(/\/+$/, ''); S.children.clear(); S.open = new Set([S.root]); S.files = null; S.search.res = null;
    remember(S.root);
    ctx.win.setTitle(base(S.root));
    try { S.branch = (await invoke('repo_status', { path: S.root })).branch || ''; } catch { S.branch = ''; }
    S.side = 'explorer'; S.sideOn = true;
    paintActivity(); await loadDir(S.root); paintSide(); paintStatus();
    if (!S.groups.length) layoutGroups();
  }
  async function loadDir(dir) {
    try { S.children.set(dir, (await invoke('fs_list', { path: dir, showHidden: true })).filter((e) => !HIDE.has(e.name))); }
    catch (e) { S.children.set(dir, []); toast(errMsg(e), true); }
  }
  async function toggleDir(dir) {
    if (S.open.has(dir)) S.open.delete(dir);
    else { S.open.add(dir); if (!S.children.has(dir)) await loadDir(dir); }
    paintTree();
  }
  async function refreshTree() {
    const dirs = [...S.children.keys()];
    S.children.clear(); S.files = null;
    for (const d of dirs) if (d === S.root || S.open.has(d)) await loadDir(d);
    paintTree();
  }
  async function newEntry(dir, isDir) {
    const at = dir || (S.sel && S.children.has(S.sel) ? S.sel : S.sel ? dirOf(S.sel) : S.root);
    if (!at) return toast('Abra uma pasta primeiro (⌘O).');
    const name = await ask(isDir ? 'Nome da nova pasta' : 'Nome do novo arquivo', { ok: 'Criar' });
    if (name == null) return;
    if (!validName(name)) return toast('Nome inválido.', true);
    try {
      const p = await invoke('code_create', { path: `${at}/${name.trim()}`, dir: isDir });
      S.open.add(at); await loadDir(at); for (let d = dirOf(p); d.startsWith(S.root) && d !== at; d = dirOf(d)) { S.open.add(d); await loadDir(d); }
      S.files = null; paintTree();
      if (!isDir) openFile(p);
    } catch (e) { toast(errMsg(e), true); }
  }
  async function renameEntry(path) {
    const n = await ask('Novo nome', { value: base(path), ok: 'Renomear' });
    if (n == null || n.trim() === base(path)) return;
    if (!validName(n) || n.includes('/')) return toast('Nome inválido.', true);
    try {
      const to = await invoke('fs_rename', { path, newName: n.trim() });
      // abas abertas acompanham o novo caminho
      for (const [p, d] of [...S.docs]) {
        if (p === path || p.startsWith(path + '/')) {
          const np = to + p.slice(path.length);
          const nm = monaco.editor.createModel(d.model.getValue(), languageOf(np), monaco.Uri.file(np));
          const wasDirty = dirty(p);
          S.groups.forEach((g) => { g.tabs = g.tabs.map((t) => (t === p ? np : t)); if (g.cur === p) { g.cur = np; g.editor.setModel(nm); } });
          d.model.dispose(); S.docs.delete(p);
          S.docs.set(np, { model: nm, saved: wasDirty ? -1 : nm.getAlternativeVersionId(), eol: d.eol });
          nm.onDidChangeContent(() => { paintTabs(); paintStatus(); });
        }
      }
      await loadDir(dirOf(path)); S.files = null; paintTree(); paintTabs();
    } catch (e) { toast(errMsg(e), true); }
  }
  async function deleteEntry(path) {
    if (!(await confirmBox(`Mover “${base(path)}” para a Lixeira? Dá para restaurar pela Lixeira do Excalibur.`, { ok: 'Mover para a Lixeira' }))) return;
    try {
      await invoke('fs_trash', { path });
      for (const p of [...S.docs.keys()]) if (p === path || p.startsWith(path + '/')) S.groups.forEach((g, i) => { if (g.tabs.includes(p)) { S.docs.get(p) && (S.docs.get(p).saved = S.docs.get(p).model.getAlternativeVersionId()); closeTab(p, i); } });
      await loadDir(dirOf(path)); S.files = null; paintTree();
    } catch (e) { toast(errMsg(e), true); }
  }

  // ---------- pintura: barra de atividades, lateral, abas, status
  function paintActivity() {
    const b = (id, label, icon, kbd) => el('button', { class: 'cd-act-btn' + (S.sideOn && S.side === id ? ' on' : ''), title: `${label} (${kbd})`, 'aria-label': label, 'aria-pressed': String(S.sideOn && S.side === id),
      onclick: () => { if (S.sideOn && S.side === id) S.sideOn = false; else { S.side = id; S.sideOn = true; } paintActivity(); paintSide(); } }, svg(icon));
    clear(activity).append(b('explorer', 'Explorador', ICON.files, '⇧⌘E'), b('search', 'Pesquisar', ICON.search, '⇧⌘F'),
      el('button', { class: 'cd-act-btn', title: 'Controle do Código-Fonte (abre Repositórios)', 'aria-label': 'Controle do Código-Fonte', onclick: () => ctx.openApp('git', S.root ? { payload: { path: S.root } } : {}) }, svg(ICON.git)),
      el('div', { class: 'grow' }),
      el('button', { class: 'cd-act-btn', title: 'Gerenciar', 'aria-label': 'Gerenciar', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); popMenu(r.right + 4, r.bottom - 120, [
        { label: 'Paleta de Comandos…', kbd: '⇧⌘P', action: () => palette('>') },
        { label: 'Configurações', kbd: '⌘,', action: () => ctx.openApp('settings', { payload: { section: 'aparencia' } }) },
        { label: 'Atalhos de Teclado', action: showKeys },
      ]); } }, svg(ICON.gear)));
  }
  function paintSide() {
    side.hidden = !S.sideOn;
    if (!S.sideOn) return;
    clear(side);
    if (S.side === 'search') return paintSearch();
    side.append(el('div', { class: 'cd-side-title' }, el('span', { text: 'EXPLORADOR' })));
    if (!S.root) {
      side.append(el('div', { class: 'cd-side-empty' }, el('p', { class: 'muted', text: 'Você não abriu uma pasta ainda.' }),
        el('button', { class: 'btn primary', text: 'Abrir Pasta', onclick: () => openFolder() })));
      return;
    }
    const tb = (icon, label, fn) => el('button', { class: 'cd-ib', title: label, 'aria-label': label, onclick: fn }, svg(icon));
    side.append(el('div', { class: 'cd-folder' }, svg(ICON.chevron, 'cd-chev open'), el('strong', { text: base(S.root).toUpperCase() }), el('div', { class: 'grow' }),
      tb(ICON.newFile, 'Novo Arquivo…', () => newEntry(null, false)), tb(ICON.newDir, 'Nova Pasta…', () => newEntry(null, true)),
      tb(ICON.refresh, 'Atualizar o Explorador', refreshTree), tb(ICON.collapse, 'Recolher Pastas no Explorador', () => { S.open = new Set([S.root]); paintTree(); })),
    el('div', { class: 'cd-tree', role: 'tree', 'aria-label': 'Arquivos' }));
    paintTree();
  }
  function paintTree() {
    const tree = side.querySelector('.cd-tree');
    if (!tree || !S.root) return;
    clear(tree);
    const rows = [];
    const walk = (dir, depth) => {
      for (const e of S.children.get(dir) || []) {
        const isOpen = S.open.has(e.path);
        const row = el('div', { class: 'cd-row' + (S.sel === e.path ? ' sel' : '') + (dirty(e.path) ? ' mod' : ''), role: 'treeitem', tabindex: '0', 'aria-expanded': e.is_dir ? String(isOpen) : null, style: `padding-left:${8 + depth * 12}px`, title: relPath(S.root, e.path),
          onclick: () => { S.sel = e.path; if (e.is_dir) toggleDir(e.path); else openFile(e.path); paintTree(); },
          onkeydown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); if (e.is_dir) toggleDir(e.path); else openFile(e.path); } else if (ev.key === 'Backspace' && ev.metaKey) deleteEntry(e.path); } },
        e.is_dir ? svg(ICON.chevron, 'cd-chev' + (isOpen ? ' open' : '')) : el('span', { class: 'cd-ext', text: (e.name.split('.').pop() || '').slice(0, 4) }),
        el('span', { class: 'cd-name', text: e.name }));
        row.addEventListener('contextmenu', (ev) => {
          ev.preventDefault(); S.sel = e.path;
          const at = e.is_dir ? e.path : dirOf(e.path);
          popMenu(ev.clientX, ev.clientY, [
            { label: 'Novo Arquivo…', action: () => newEntry(at, false) }, { label: 'Nova Pasta…', action: () => newEntry(at, true) },
            'sep',
            ...(e.is_dir ? [] : [{ label: 'Abrir ao Lado', kbd: '⌘↩', action: () => openFile(e.path, { group: 1 }) }]),
            { label: 'Revelar no Acervo', action: () => ctx.openApp('files', { payload: { path: at } }) },
            'sep',
            { label: 'Copiar Caminho', kbd: '⌥⌘C', action: () => navigator.clipboard?.writeText(e.path).then(() => toast('Caminho copiado.')) },
            { label: 'Copiar Caminho Relativo', kbd: '⌥⇧⌘C', action: () => navigator.clipboard?.writeText(relPath(S.root, e.path)).then(() => toast('Caminho copiado.')) },
            'sep',
            { label: 'Renomear…', kbd: '↩', action: () => renameEntry(e.path) },
            { label: 'Excluir', kbd: '⌘⌫', action: () => deleteEntry(e.path) },
          ]);
        });
        rows.push(row);
        if (e.is_dir && isOpen) walk(e.path, depth + 1);
      }
    };
    walk(S.root, 0);
    tree.append(...(rows.length ? rows : [el('div', { class: 'muted', style: 'padding:8px 14px;font-size:12px', text: 'Pasta vazia.' })]));
  }
  function paintSearch() {
    const q = S.search;
    const input = el('input', { value: q.q, placeholder: 'Pesquisar', 'aria-label': 'Pesquisar nos arquivos', spellcheck: 'false' });
    const inc = el('input', { value: q.include, placeholder: 'arquivos a incluir (ex.: *.js, src/)', 'aria-label': 'Arquivos a incluir', spellcheck: 'false' });
    const tog = (key, label, text) => el('button', { class: 'cd-tog' + (q[key] ? ' on' : ''), title: label, 'aria-label': label, 'aria-pressed': String(q[key]), text, onclick: () => { q[key] = !q[key]; run(); } });
    const out = el('div', { class: 'cd-results' });
    const run = async () => {
      q.q = input.value; q.include = inc.value;
      if (!S.root) { clear(out).append(el('p', { class: 'muted', text: 'Abra uma pasta para pesquisar.' })); return; }
      if (!q.q) { q.res = null; paintResults(out); return; }
      q.busy = true; paintResults(out);
      try { q.res = await invoke('code_search', { root: S.root, query: q.q, regex: q.regex, case: q.case, word: q.word, include: q.include || null }); }
      catch (e) { q.res = { hits: [], files: 0, truncated: false, err: errMsg(e) }; }
      q.busy = false;
      if (side.contains(out)) paintSide();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
    inc.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
    side.append(el('div', { class: 'cd-side-title' }, el('span', { text: 'PESQUISAR' })),
      el('div', { class: 'cd-search' },
        el('div', { class: 'cd-sbox' }, input, tog('case', 'Diferenciar Maiúsculas de Minúsculas (⌥⌘C)', 'Aa'), tog('word', 'Coincidir Palavra Inteira (⌥⌘W)', 'ab'), tog('regex', 'Usar Expressão Regular (⌥⌘R)', '.*')),
        inc), out);
    paintResults(out);
    setTimeout(() => input.focus(), 0);
  }
  function paintResults(out) {
    const q = S.search;
    clear(out);
    if (q.busy) return out.append(el('p', { class: 'muted', text: 'Pesquisando…' }));
    if (!q.res) return;
    if (q.res.err) return out.append(el('p', { class: 'cd-err', text: q.res.err }));
    out.append(el('p', { class: 'muted cd-count', text: q.res.hits.length ? `${q.res.hits.length}${q.res.truncated ? '+' : ''} resultados em ${q.res.files} arquivos` : 'Nenhum resultado encontrado.' }));
    for (const g of groupHits(q.res.hits)) {
      out.append(el('div', { class: 'cd-rfile', title: g.file }, el('strong', { text: base(g.file) }), el('span', { class: 'muted', text: dirOf(g.file) === g.file ? '' : dirOf(g.file) }), el('span', { class: 'cd-badge', text: String(g.items.length) })),
        ...g.items.map((h) => {
          const chars = [...h.text], start = Math.max(0, h.col - 1 - 30);
          const pre = chars.slice(start, h.col - 1).join('').trimStart(), mid = chars.slice(h.col - 1, h.col - 1 + h.len).join(''), post = chars.slice(h.col - 1 + h.len, h.col - 1 + h.len + 80).join('');
          return el('button', { class: 'cd-hit', type: 'button', title: `${g.file}:${h.line}`, onclick: () => openFile(`${S.root}/${g.file}`, { line: h.line, col: h.col }) },
            el('span', { text: (start > 0 ? '…' : '') + pre }), el('mark', { text: mid }), el('span', { text: post }));
        }));
    }
  }
  function paintTabs() {
    S.groups.forEach((g, gi) => {
      clear(g.tabsEl).append(...g.tabs.map((p) => {
        const on = g.cur === p, mod = dirty(p);
        const t = el('div', { class: 'cd-tab' + (on ? ' on' : '') + (on && gi === S.active ? ' focus' : '') + (mod ? ' mod' : ''), role: 'tab', 'aria-selected': String(on), title: p,
          onclick: () => { S.active = gi; g.cur = p; g.editor.setModel(S.docs.get(p).model); g.editor.focus(); paintTabs(); paintStatus(); },
          onauxclick: (e) => { if (e.button === 1) closeTab(p, gi); } },
          el('span', { class: 'cd-ext', text: (base(p).split('.').pop() || '').slice(0, 4) }), el('span', { text: base(p) }),
          el('button', { class: 'cd-tab-x', 'aria-label': `Fechar ${base(p)}`, title: 'Fechar (⌘W)', onclick: (e) => { e.stopPropagation(); closeTab(p, gi); } }, el('span', { class: 'dot', 'aria-hidden': 'true' }), svg(ICON.close)));
        t.addEventListener('contextmenu', (e) => { e.preventDefault(); popMenu(e.clientX, e.clientY, [
          { label: 'Fechar', kbd: '⌘W', action: () => closeTab(p, gi) },
          { label: 'Fechar Outros', action: async () => { for (const x of g.tabs.filter((y) => y !== p)) if (!(await closeTab(x, gi))) break; } },
          { label: 'Fechar Todos', action: async () => { for (const x of [...g.tabs]) if (!(await closeTab(x, gi))) break; } },
          'sep', { label: 'Dividir à Direita', kbd: '⌘\\', action: () => openFile(p, { group: gi === 0 ? 1 : 0 }) },
          { label: 'Revelar no Explorador', action: () => revealInTree(p) },
          { label: 'Copiar Caminho', action: () => navigator.clipboard?.writeText(p) },
        ]); });
        return t;
      }), el('div', { class: 'grow' }),
      ...(gi === S.groups.length - 1 && g.cur ? [el('button', { class: 'cd-ib', title: 'Dividir Editor à Direita (⌘\\)', 'aria-label': 'Dividir Editor à Direita', onclick: split }, svg(ICON.split))] : []));
      // breadcrumbs
      clear(g.crumbs);
      if (g.cur) {
        const parts = (S.root && g.cur.startsWith(S.root + '/') ? relPath(S.root, g.cur) : g.cur).split('/').filter(Boolean);
        parts.forEach((p, i) => g.crumbs.append(...[el('span', { class: i === parts.length - 1 ? 'last' : '', text: p }), i < parts.length - 1 ? svg(ICON.chevron, 'cd-sep') : null].filter(Boolean)));
      }
    });
    if (S.groups.length && S.groups.every((g) => !g.tabs.length) && S.groups.length === 1) {
      const g = S.groups[0];
      if (!g.wrap.querySelector('.cd-welcome')) g.wrap.append(welcome(true));
    } else S.groups.forEach((g) => g.wrap.querySelector('.cd-welcome')?.remove());
    paintTree();
  }
  async function revealInTree(p) {
    if (!S.root || !p.startsWith(S.root + '/')) return;
    for (let d = dirOf(p); d.length > S.root.length; d = dirOf(d)) { S.open.add(d); if (!S.children.has(d)) await loadDir(d); }
    S.sel = p; S.side = 'explorer'; S.sideOn = true; paintActivity(); paintSide();
    side.querySelector('.cd-row.sel')?.scrollIntoView({ block: 'center' });
  }
  function paintStatus() {
    const g = S.groups[S.active], path = g?.cur, d = path && S.docs.get(path);
    const pos = g?.editor.getPosition();
    const selLen = g?.editor.getSelection() && d ? d.model.getValueInRange(g.editor.getSelection()).length : 0;
    const opt = d?.model.getOptions();
    const item = (text, title, fn) => el(fn ? 'button' : 'span', { class: 'cd-st', title, text, onclick: fn || null });
    clear(status).append(...[
      S.branch ? item(`⑂ ${S.branch}`, 'Branch atual (abre Repositórios)', () => ctx.openApp('git', { payload: { path: S.root } })) : null,
      item(`${[...S.docs.keys()].filter(dirty).length ? '● ' : ''}${S.docs.size} aberto${S.docs.size === 1 ? '' : 's'}`, 'Editores abertos'),
      el('div', { class: 'grow' }),
      d ? item(`Ln ${pos?.lineNumber || 1}, Col ${pos?.column || 1}${selLen ? ` (${selLen} selecionados)` : ''}`, 'Ir para Linha/Coluna (⌃G)', () => { g.editor.focus(); g.editor.getAction('editor.action.gotoLine')?.run(); }) : null,
      d ? item(opt.insertSpaces ? `Espaços: ${opt.tabSize}` : `Tamanho da Tabulação: ${opt.tabSize}`, 'Selecionar Indentação', () => {
        const r = status.getBoundingClientRect();
        popMenu(r.right - 220, r.top - 170, [2, 4, 8].map((n) => ({ label: `Espaços: ${n}`, checked: opt.insertSpaces && opt.tabSize === n, action: () => { d.model.updateOptions({ tabSize: n, insertSpaces: true }); paintStatus(); } }))
          .concat(['sep', { label: 'Usar Tabulações', checked: !opt.insertSpaces, action: () => { d.model.updateOptions({ insertSpaces: false }); paintStatus(); } }]));
      }) : null,
      d ? item('UTF-8', 'Codificação') : null,
      d ? item(d.model.getEOL() === '\r\n' ? 'CRLF' : 'LF', 'Selecionar Sequência de Fim de Linha', () => { d.model.pushEOL(d.model.getEOL() === '\r\n' ? monaco.editor.EndOfLineSequence.LF : monaco.editor.EndOfLineSequence.CRLF); paintStatus(); paintTabs(); }) : null,
      d ? item(languageName(d.model.getLanguageId()), 'Selecionar o Modo de Linguagem', () => pickLanguage(d)) : null].filter(Boolean));
  }
  function pickLanguage(d) {
    const langs = monaco.languages.getLanguages().map((l) => ({ label: languageName(l.id) + (l.id !== languageName(l.id) ? ` (${l.id})` : ''), run: () => { monaco.editor.setModelLanguage(d.model, l.id); paintStatus(); } }));
    paletteList('Selecionar o Modo de Linguagem', langs);
  }
  function welcome(inGroup = false) {
    const link = (label, kbd, fn) => el('button', { class: 'cd-wlink', onclick: fn }, el('span', { text: label }), el('kbd', { text: kbd }));
    const rec = recent().filter((p) => p !== S.root);
    return el('div', { class: 'cd-welcome' + (inGroup ? ' in' : '') },
      el('h1', { text: 'Código' }), el('p', { class: 'muted', text: 'Editor do Excalibur, com o motor do Visual Studio Code.' }),
      el('div', { class: 'cd-wcols' },
        el('div', { class: 'col' }, el('h3', { text: 'Iniciar' }),
          link('Novo Arquivo…', '⌘N', () => newUntitled()), link('Abrir Pasta…', '⌘O', () => openFolder()), link('Ir para Arquivo…', '⌘P', () => palette(''))),
        el('div', { class: 'col' }, el('h3', { text: 'Recentes' }),
          ...(rec.length ? rec.map((p) => el('button', { class: 'cd-wlink', title: p, onclick: () => openFolder(p) }, el('span', { text: base(p) }), el('span', { class: 'muted', text: dirOf(p).replace(/^\/Users\/[^/]+/, '~') }))) : [el('span', { class: 'muted', text: 'Nenhuma pasta recente.' })]))));
  }
  async function newUntitled() {
    if (S.root) return newEntry(null, false);
    let dest;
    try { dest = await T.dialog.save({ title: 'Novo Arquivo' }); } catch { dest = null; }
    if (!dest) return;
    try { await invoke('fs_write_text', { path: dest, content: '' }); openFile(dest); } catch (e) { toast(errMsg(e), true); }
  }

  // ---------- Paleta de Comandos (⇧⌘P) e Ir para Arquivo (⌘P)
  const ed = (id) => () => { const e = curEditor(); if (!e) return; e.focus(); e.getAction(id)?.run() ?? e.trigger('menu', id, null); };
  const COMMANDS = [
    ['Arquivo: Novo Arquivo', '⌘N', () => newUntitled()], ['Arquivo: Abrir Pasta…', '⌘O', () => openFolder()],
    ['Arquivo: Salvar', '⌘S', () => save()], ['Arquivo: Salvar Como…', '⇧⌘S', saveAs], ['Arquivo: Salvar Tudo', '⌥⌘S', saveAll],
    ['Exibir: Fechar Editor', '⌘W', () => closeTab()], ['Arquivo: Fechar Pasta', '', () => closeFolder()],
    ['Arquivo: Revelar Arquivo Ativo no Explorador', '', () => cur() && revealInTree(cur())],
    ['Exibir: Alternar Visibilidade da Barra Lateral Primária', '⌘B', () => toggleSide()],
    ['Exibir: Mostrar Explorador', '⇧⌘E', () => showSide('explorer')], ['Exibir: Mostrar Pesquisa', '⇧⌘F', () => showSide('search')],
    ['Exibir: Dividir Editor', '⌘\\', split], ['Exibir: Alternar Minimapa', '', () => S.groups.forEach((g) => g.editor.updateOptions({ minimap: { enabled: !g.editor.getOption(monaco.editor.EditorOption.minimap).enabled } }))],
    ['Exibir: Alternar Quebra de Linha', '⌥Z', () => S.groups.forEach((g) => g.editor.updateOptions({ wordWrap: g.editor.getOption(monaco.editor.EditorOption.wordWrap) === 'on' ? 'off' : 'on' }))],
    ['Exibir: Ampliar', '⌘=', () => zoom(1)], ['Exibir: Reduzir', '⌘-', () => zoom(-1)], ['Exibir: Redefinir Zoom', '⌘0', () => zoom(0)],
    ['Ir: Ir para Arquivo…', '⌘P', () => palette('')], ['Ir: Ir para Linha/Coluna…', '⌃G', ed('editor.action.gotoLine')],
    ['Ir: Ir para Símbolo no Editor…', '⇧⌘O', ed('editor.action.quickOutline')], ['Ir: Ir para Definição', 'F12', ed('editor.action.revealDefinition')],
    ['Editar: Localizar', '⌘F', ed('actions.find')], ['Editar: Substituir', '⌥⌘F', ed('editor.action.startFindReplaceAction')],
    ['Editar: Alternar Comentário de Linha', '⌘/', ed('editor.action.commentLine')], ['Editar: Alternar Comentário de Bloco', '⇧⌥A', ed('editor.action.blockComment')],
    ['Formatar Documento', '⇧⌥F', ed('editor.action.formatDocument')], ['Seleção: Selecionar Tudo', '⌘A', ed('editor.action.selectAll')],
    ['Seleção: Expandir Seleção', '⌃⇧⌘→', ed('editor.action.smartSelect.expand')], ['Seleção: Adicionar Próxima Ocorrência', '⌘D', ed('editor.action.addSelectionToNextFindMatch')],
    ['Seleção: Selecionar Todas as Ocorrências', '⇧⌘L', ed('editor.action.selectHighlights')], ['Seleção: Adicionar Cursor Acima', '⌥⌘↑', ed('editor.action.insertCursorAbove')],
    ['Seleção: Adicionar Cursor Abaixo', '⌥⌘↓', ed('editor.action.insertCursorBelow')], ['Seleção: Copiar Linha Acima', '⇧⌥↑', ed('editor.action.copyLinesUpAction')],
    ['Seleção: Copiar Linha Abaixo', '⇧⌥↓', ed('editor.action.copyLinesDownAction')], ['Seleção: Mover Linha Acima', '⌥↑', ed('editor.action.moveLinesUpAction')],
    ['Seleção: Mover Linha Abaixo', '⌥↓', ed('editor.action.moveLinesDownAction')], ['Dobrar Tudo', '⌘K ⌘0', ed('editor.foldAll')], ['Desdobrar Tudo', '⌘K ⌘J', ed('editor.unfoldAll')],
    ['Preferências: Abrir Configurações', '⌘,', () => ctx.openApp('settings', { payload: { section: 'aparencia' } })],
    ['Preferências: Atalhos de Teclado', '', showKeys],
    ['Controle do Código-Fonte: Abrir Repositórios', '⌃⇧G', () => ctx.openApp('git', S.root ? { payload: { path: S.root } } : {})],
    ['Alterar o Modo de Linguagem', '', () => { const d = cur() && S.docs.get(cur()); if (d) pickLanguage(d); }],
  ].map(([label, kbd, run]) => ({ label, kbd, run }));
  let pal = null;
  function closePalette() { if (!pal) return; pal.remove(); pal = null; overlayHooks.pop(); }
  function paletteList(title, items, initial = '') {
    palette(initial, { title, items });
  }
  async function palette(initial = '', custom = null) {
    closePalette();
    const input = el('input', { value: initial, 'aria-label': custom?.title || 'Paleta de Comandos', spellcheck: 'false', placeholder: custom?.title || 'Pesquise arquivos pelo nome (acrescente > para comandos)' });
    const list = el('div', { class: 'cd-pal-list', role: 'listbox' });
    let rows = [], sel = 0;
    pal = el('div', { class: 'cd-pal', role: 'dialog', 'aria-modal': 'true', onmousedown: (e) => { if (e.target === pal) closePalette(); } }, el('div', { class: 'cd-pal-box' }, input, list));
    overlayHooks.push();
    box.append(pal);
    if (!custom && !initial.startsWith('>') && S.root && !S.files) { try { S.files = await invoke('code_files', { root: S.root }); } catch { S.files = []; } }
    const paintRows = () => {
      clear(list).append(...rows.map((r, i) => el('div', { class: 'cd-pal-row' + (i === sel ? ' on' : ''), role: 'option', 'aria-selected': String(i === sel), onmousedown: (e) => { e.preventDefault(); pick(i); } },
        el('span', { class: 'cd-pal-l', text: r.label }), r.detail ? el('span', { class: 'muted', text: r.detail }) : null, el('div', { class: 'grow' }), r.kbd ? el('kbd', { text: r.kbd }) : null)));
      list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    };
    const update = () => {
      const v = input.value;
      sel = 0;
      if (custom) rows = filterCommands(v, custom.items);
      else if (v.startsWith('>')) {
        const monacoActions = (curEditor()?.getSupportedActions() || []).filter((a) => a.label && !COMMANDS.some((c) => c.label.endsWith(a.label))).map((a) => ({ label: a.label, run: () => { curEditor().focus(); a.run(); } }));
        rows = filterCommands(v.slice(1), [...COMMANDS, ...monacoActions]).slice(0, 60);
      } else if (v.startsWith(':')) {
        const n = parseInt(v.slice(1), 10);
        rows = [{ label: Number.isFinite(n) ? `Ir para a linha ${n}` : 'Digite o número da linha', run: () => { const e = curEditor(); if (e && Number.isFinite(n)) { e.revealLineInCenter(n); e.setPosition({ lineNumber: n, column: 1 }); e.focus(); } } }];
      } else {
        const files = S.files || [];
        rows = (files.length ? quickOpen(v, files) : []).map((f) => ({ label: base(f), detail: dirOf(f) === f ? '' : dirOf(f), run: () => openFile(`${S.root}/${f}`) }));
        if (!S.root) rows = [{ label: 'Abra uma pasta para ir aos arquivos (⌘O)', run: () => openFolder() }];
      }
      paintRows();
    };
    const pick = (i) => { const r = rows[i]; closePalette(); if (r) setTimeout(() => r.run(), 0); };
    input.addEventListener('input', update);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(rows.length - 1, sel + 1); paintRows(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); paintRows(); }
      else if (e.key === 'Enter') { e.preventDefault(); pick(sel); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePalette(); curEditor()?.focus(); }
    });
    update();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  function showKeys() {
    paletteList('Atalhos de Teclado', COMMANDS.filter((c) => c.kbd).map((c) => ({ ...c, label: c.label })));
  }

  // ---------- ver
  function toggleSide() { S.sideOn = !S.sideOn; paintActivity(); paintSide(); }
  function showSide(id) { S.side = id; S.sideOn = true; paintActivity(); paintSide(); }
  let fontSize = 13;
  function zoom(d) { fontSize = d === 0 ? 13 : Math.max(8, Math.min(32, fontSize + d)); S.groups.forEach((g) => g.editor.updateOptions({ fontSize })); }
  async function closeFolder() {
    for (const p of S.groups.flatMap((g) => g.tabs)) if (dirty(p) && !(await closeTab(p, S.groups.findIndex((g) => g.tabs.includes(p))))) return;
    S.root = null; S.children.clear(); S.files = null; S.branch = '';
    ctx.win.setTitle(''); paintSide(); paintStatus(); paintTabs();
  }

  // ---------- menus do app (barra superior), como no VS Code
  ctx.menus = () => [
    { label: 'Arquivo', items: [
      { label: 'Novo Arquivo…', kbd: '⌘N', action: () => newUntitled() },
      { label: 'Abrir Pasta…', kbd: '⌘O', action: () => openFolder() },
      { label: 'Abrir Recente', items: () => (recent().length ? recent().map((p) => ({ label: p.replace(/^\/Users\/[^/]+/, '~'), action: () => openFolder(p) })) : [{ label: 'Nenhuma pasta recente', disabled: true }]) },
      'sep',
      { label: 'Salvar', kbd: '⌘S', disabled: !cur(), action: () => save() },
      { label: 'Salvar Como…', kbd: '⇧⌘S', disabled: !cur(), action: saveAs },
      { label: 'Salvar Tudo', kbd: '⌥⌘S', action: saveAll },
      'sep',
      { label: 'Fechar Editor', kbd: '⌘W', disabled: !cur(), action: () => closeTab() },
      { label: 'Fechar Pasta', disabled: !S.root, action: closeFolder },
      { label: 'Fechar Janela', kbd: '⇧⌘W', action: () => ctx.win.close() },
    ] },
    { label: 'Editar', items: [
      { label: 'Desfazer', kbd: '⌘Z', action: ed('undo') }, { label: 'Refazer', kbd: '⇧⌘Z', action: ed('redo') },
      'sep',
      { label: 'Recortar', kbd: '⌘X', action: ed('editor.action.clipboardCutAction') }, { label: 'Copiar', kbd: '⌘C', action: ed('editor.action.clipboardCopyAction') },
      { label: 'Colar', kbd: '⌘V', action: async () => { const e = curEditor(); if (!e) return; try { const t = await navigator.clipboard.readText(); e.focus(); e.trigger('menu', 'type', { text: t }); } catch { toast('Use ⌘V para colar.'); } } },
      'sep',
      { label: 'Localizar', kbd: '⌘F', action: ed('actions.find') }, { label: 'Substituir', kbd: '⌥⌘F', action: ed('editor.action.startFindReplaceAction') },
      'sep',
      { label: 'Localizar nos Arquivos', kbd: '⇧⌘F', action: () => showSide('search') },
      'sep',
      { label: 'Alternar Comentário de Linha', kbd: '⌘/', action: ed('editor.action.commentLine') },
      { label: 'Alternar Comentário de Bloco', kbd: '⇧⌥A', action: ed('editor.action.blockComment') },
    ] },
    { label: 'Seleção', items: [
      { label: 'Selecionar Tudo', kbd: '⌘A', action: ed('editor.action.selectAll') },
      { label: 'Expandir Seleção', kbd: '⌃⇧⌘→', action: ed('editor.action.smartSelect.expand') },
      { label: 'Reduzir Seleção', kbd: '⌃⇧⌘←', action: ed('editor.action.smartSelect.shrink') },
      'sep',
      { label: 'Copiar Linha Acima', kbd: '⇧⌥↑', action: ed('editor.action.copyLinesUpAction') }, { label: 'Copiar Linha Abaixo', kbd: '⇧⌥↓', action: ed('editor.action.copyLinesDownAction') },
      { label: 'Mover Linha Acima', kbd: '⌥↑', action: ed('editor.action.moveLinesUpAction') }, { label: 'Mover Linha Abaixo', kbd: '⌥↓', action: ed('editor.action.moveLinesDownAction') },
      'sep',
      { label: 'Adicionar Cursor Acima', kbd: '⌥⌘↑', action: ed('editor.action.insertCursorAbove') }, { label: 'Adicionar Cursor Abaixo', kbd: '⌥⌘↓', action: ed('editor.action.insertCursorBelow') },
      { label: 'Adicionar Próxima Ocorrência', kbd: '⌘D', action: ed('editor.action.addSelectionToNextFindMatch') },
      { label: 'Selecionar Todas as Ocorrências', kbd: '⇧⌘L', action: ed('editor.action.selectHighlights') },
    ] },
    { label: 'Ver', items: [
      { label: 'Paleta de Comandos…', kbd: '⇧⌘P', action: () => palette('>') },
      'sep',
      { label: 'Explorador', kbd: '⇧⌘E', checked: S.sideOn && S.side === 'explorer', action: () => showSide('explorer') },
      { label: 'Pesquisar', kbd: '⇧⌘F', checked: S.sideOn && S.side === 'search', action: () => showSide('search') },
      { label: 'Controle do Código-Fonte', kbd: '⌃⇧G', action: () => ctx.openApp('git', S.root ? { payload: { path: S.root } } : {}) },
      'sep',
      { label: 'Barra Lateral Primária', kbd: '⌘B', checked: S.sideOn, action: toggleSide },
      { label: 'Minimapa', checked: !!S.groups[0]?.editor.getOption(monaco.editor.EditorOption.minimap).enabled, action: () => COMMANDS.find((c) => c.label.includes('Minimapa')).run() },
      { label: 'Quebra de Linha', kbd: '⌥Z', checked: S.groups[0]?.editor.getOption(monaco.editor.EditorOption.wordWrap) === 'on', action: () => COMMANDS.find((c) => c.label.includes('Quebra')).run() },
      'sep',
      { label: 'Ampliar', kbd: '⌘=', action: () => zoom(1) }, { label: 'Reduzir', kbd: '⌘-', action: () => zoom(-1) }, { label: 'Redefinir Zoom', kbd: '⌘0', action: () => zoom(0) },
      'sep',
      { label: 'Dividir Editor', kbd: '⌘\\', disabled: !cur(), action: split },
    ] },
    { label: 'Ir', items: [
      { label: 'Ir para Arquivo…', kbd: '⌘P', action: () => palette('') },
      { label: 'Ir para Símbolo no Editor…', kbd: '⇧⌘O', action: ed('editor.action.quickOutline') },
      { label: 'Ir para Linha/Coluna…', kbd: '⌃G', action: ed('editor.action.gotoLine') },
      'sep',
      { label: 'Ir para Definição', kbd: 'F12', action: ed('editor.action.revealDefinition') },
      { label: 'Ir para Referências', kbd: '⇧F12', action: ed('editor.action.goToReferences') },
      'sep',
      { label: 'Próximo Problema', kbd: 'F8', action: ed('editor.action.marker.nextInFiles') },
      { label: 'Problema Anterior', kbd: '⇧F8', action: ed('editor.action.marker.prevInFiles') },
    ] },
    { label: 'Executar', items: [{ label: 'Depuração não incluída no Código do Excalibur', disabled: true }] },
    { label: 'Terminal', items: [{ label: 'Terminal integrado não incluído (use o Terminal do macOS)', disabled: true }] },
    { label: 'Ajuda', items: [
      { label: 'Mostrar Todos os Comandos', kbd: '⇧⌘P', action: () => palette('>') },
      { label: 'Atalhos de Teclado', action: showKeys },
    ] },
  ];

  // ---------- atalhos do VS Code (fase de captura: antes do Monaco)
  const keys = (e) => {
    if (!box.isConnected || document.querySelector('.win.focused') !== box.closest('.win') || document.querySelector('.share-overlay')) return;
    const k = e.key.toLowerCase(), m = e.metaKey, sh = e.shiftKey, alt = e.altKey;
    const hit = (fn) => { e.preventDefault(); e.stopPropagation(); fn(); };
    if (m && sh && k === 'p') hit(() => palette('>'));
    else if (m && !sh && !alt && k === 'p') hit(() => palette(''));
    else if (m && !sh && alt && (k === 's' || e.code === 'KeyS')) hit(saveAll);
    else if (m && sh && k === 's') hit(saveAs);
    else if (m && !sh && !alt && k === 's') hit(() => save());
    else if (m && !sh && k === 'b') hit(toggleSide);
    else if (m && !sh && e.code === 'Backslash') hit(split);
    else if (m && sh && k === 'e') hit(() => showSide('explorer'));
    else if (m && sh && k === 'f') hit(() => showSide('search'));
    else if (e.ctrlKey && sh && k === 'g') hit(() => ctx.openApp('git', S.root ? { payload: { path: S.root } } : {}));
    else if (m && !sh && !alt && k === 'o') hit(() => openFolder());
    else if (m && !sh && !alt && k === 'n') hit(() => newUntitled());
    else if (m && !sh && (k === '=' || k === '+')) hit(() => zoom(1));
    else if (m && !sh && k === '-') hit(() => zoom(-1));
    else if (m && !sh && k === '0') hit(() => zoom(0));
    else if (alt && !m && e.code === 'KeyZ') hit(() => COMMANDS.find((c) => c.label.includes('Quebra')).run());
    else if (e.ctrlKey && !m && k === 'g') hit(ed('editor.action.gotoLine'));
    else if (m && e.code >= 'Digit1' && e.code <= 'Digit2' && !sh && !alt) { const gi = +e.code.slice(5) - 1; if (S.groups[gi]) hit(() => { S.active = gi; S.groups[gi].editor.focus(); paintTabs(); }); }
  };
  addEventListener('keydown', keys, true);

  // ⌘W do menu nativo fecha a aba do editor; sem abas, a janela
  ctx.beforeClose = async () => {
    const pend = [...S.docs.keys()].filter(dirty);
    if (!pend.length) return true;
    const r = await choice(`Deseja salvar as alterações em ${pend.length} arquivo${pend.length > 1 ? 's' : ''}?`, [['cancel', 'Cancelar'], ['discard', 'Não Salvar'], ['save', 'Salvar Tudo', 'primary']]);
    if (r === 'save') { await saveAll(); return ![...S.docs.keys()].some(dirty); }
    return r === 'discard';
  };
  inst = {
    ctx,
    closeActiveTab: async () => { if (cur()) { await closeTab(); return true; } return false; },
    open: (p) => p && (p.folder ? openFolder(p.folder) : p.path ? openFile(p.path, { line: p.line }) : null),
    state: () => S,
    cleanup: () => {
      removeEventListener('keydown', keys, true);
      document.removeEventListener('exc-settings', onSettings);
      closePalette();
      S.groups.forEach((g) => g.editor.dispose());
      S.docs.forEach((d) => d.model.dispose());
    },
  };

  paintActivity(); paintSide(); paintStatus(); layoutGroups();
  wm.bus.dispatchEvent(new Event('change')); // a barra superior passa a mostrar os menus do Código
  const p = ctx.payload;
  if (p?.folder) await openFolder(p.folder);
  else if (p?.path) { await openFolder(dirOf(p.path)); await openFile(p.path); }
}

export function onOpen(opts) { inst?.open(opts?.payload); }
export async function closeActiveTab() { return inst ? inst.closeActiveTab() : false; }
export function unmount(ctx) { if (inst && ctx && inst.ctx !== ctx) return; inst?.cleanup(); inst = null; }
