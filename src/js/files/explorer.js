// Explorer de Arquivos: pastas locais (restritas à pasta pessoal) e Dropbox como localização integrada.
import { invoke, arquivoSrc } from '../api.js';
import { el, clear, debounce, toast, errMsg, ask, confirmBox, fmtBytes, fmtDate } from '../util.js';
import { popMenu } from '../desktop/menu.js';
import * as wm from '../windows/wm.js';

let inst = null;
import { fileIconSvg, fileTypeLabel } from './icons.js';

// ícone SVG estático do registro de formatos (src/js/files/icons.js)
const icon = (e, cls) => { const s = el('span', { class: cls }); s.innerHTML = fileIconSvg(e); return s; };

export async function mount(root, ctx) {
  const S = { loc: null, path: null, entries: [], sel: null, view: 'list', sort: ['name', 1], hidden: false, hist: [], fwd: [], clip: null, places: [], dbx: false, clouds: [], query: '', results: null };
  const isDbx = () => S.loc === 'dropbox';

  const side = el('div', { style: 'width:170px;flex:none;background:var(--panel);border-right:1px solid var(--border);padding:8px;overflow:auto' });
  // barra de caminho embaixo, como no Finder: ícone e nome de cada pasta; exibir/ocultar fica lembrado
  const CHAVE = 'excalibur.acervo.caminho';
  let comCaminho = true;
  try { comCaminho = localStorage.getItem(CHAVE) !== '0'; } catch { /* sem armazenamento */ }
  const caminho = el('nav', { class: 'ac-caminho', 'aria-label': 'Caminho da pasta' });
  const search = el('input', { placeholder: 'Buscar…', style: 'width:150px', 'aria-label': 'Buscar arquivos' });
  const listBox = el('div', { style: 'flex:1;overflow:auto;min-height:0' });
  const preview = el('div', { style: 'width:230px;flex:none;border-left:1px solid var(--border);padding:12px;overflow:auto;display:none' });
  const status = el('span', { class: 'ac-status-t' });
  const bCaminho = el('button', { class: 'ac-status-b', type: 'button', title: 'Exibir ou ocultar o caminho (⌥⌘P)', onclick: () => alternarCaminho() });
  const rodape = el('div', { class: 'ac-status' }, status, bCaminho);
  const btn = (t, title, fn) => el('button', { class: 'btn', title, text: t, onclick: fn, style: 'padding:3px 9px' });
  const bBack = btn('‹', 'Voltar', () => step(-1)), bFwd = btn('›', 'Avançar', () => step(1)), bUp = btn('↑', 'Pasta acima', up);
  // visualização (grade/lista) em botões segmentados e ordenação em menu com marca, como no protótipo
  const ico = (d) => { const v = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); v.setAttribute('viewBox', '0 0 24 24'); v.setAttribute('aria-hidden', 'true'); v.innerHTML = d; return v; }; // SVG estático
  const segBtn = (mode, label, d) => el('button', { class: 'seg-btn', type: 'button', title: label, 'aria-label': label, 'aria-pressed': String(S.view === mode), onclick: () => { S.view = mode; paintSeg(); paint(); } }, ico(d));
  const bGrid = segBtn('grid', 'Ver em grade', '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>');
  const bList = segBtn('list', 'Ver em lista', '<path d="M8.5 6.5h11M8.5 12h11M8.5 17.5h11"/><path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>');
  const paintSeg = () => { bGrid.setAttribute('aria-pressed', String(S.view === 'grid')); bList.setAttribute('aria-pressed', String(S.view === 'list')); };
  const bView = el('div', { class: 'seg', role: 'group', 'aria-label': 'Visualização' }, bGrid, bList);
  const SORTS = [['name', 'Nome'], ['kind', 'Tipo'], ['modified', 'Data'], ['size', 'Tamanho']];
  const sortLabel = () => 'Ordenar: ' + (SORTS.find(([k]) => k === S.sort[0])?.[1] || 'Nome');
  const bSort = el('button', { class: 'btn sort-btn', type: 'button', 'aria-haspopup': 'menu', title: 'Ordenar', onclick: (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    popMenu(r.left, r.bottom + 4, [
      ...SORTS.map(([k, n]) => ({ label: n, checked: S.sort[0] === k, action: () => { S.sort = [k, S.sort[1]]; bSort.firstChild.textContent = sortLabel(); paint(); } })),
      'sep',
      { label: 'Crescente', checked: S.sort[1] > 0, action: () => { S.sort = [S.sort[0], 1]; paint(); } },
      { label: 'Decrescente', checked: S.sort[1] < 0, action: () => { S.sort = [S.sort[0], -1]; paint(); } },
    ]);
  } }, el('span', { text: sortLabel() }), el('span', { class: 'caret', 'aria-hidden': 'true', text: '▾' }));
  const bHid = btn('Ocultos', 'Mostrar arquivos ocultos', () => { S.hidden = !S.hidden; bHid.style.borderColor = S.hidden ? 'var(--accent)' : ''; load(); });

  root.append(el('div', { style: 'display:flex;height:100%' }, side,
    el('div', { style: 'flex:1;display:flex;flex-direction:column;min-width:0' },
      el('div', { class: 'ed-bar' }, bBack, bFwd, bUp, el('div', { class: 'grow' }), search,
        el('button', { class: 'btn', title: 'Nova pasta', text: '+ Pasta', onclick: newFolder, style: 'padding:3px 10px' }), bView, bSort, bHid),
      listBox, caminho, rodape), preview));

  // ---------- navegação
  async function go(loc, path, push = true) {
    if (push && S.path != null) { S.hist.push([S.loc, S.path]); S.fwd = []; }
    S.loc = loc; S.path = path; S.sel = null; S.results = null; search.value = '';
    await load();
  }
  function step(dir) {
    const from = dir < 0 ? S.hist : S.fwd, to = dir < 0 ? S.fwd : S.hist;
    const t = from.pop(); if (!t) return;
    to.push([S.loc, S.path]); go(t[0], t[1], false);
  }
  function up() {
    if (isDbx()) return go('dropbox', S.path.split('/').slice(0, -1).join('/') || '/');
    const p = S.path.replace(/\/[^/]+\/?$/, '') || '/';
    go('local', p).catch(() => {});
  }

  async function load() {
    try {
      S.entries = isDbx()
        ? (await invoke('dropbox_list', { path: S.path })).map((e) => ({ name: e.name, path: e.path, is_dir: e.is_dir, size: e.size, modified: e.modified ? Math.floor(Date.parse(e.modified) / 1000) : 0, kind: e.is_dir ? 'pasta' : 'arquivo', cloud: true }))
        : await invoke('fs_list', { path: S.path, showHidden: S.hidden });
    } catch (e) { S.entries = []; toast(errMsg(e), true); }
    renderSide(); paint(); showPreview();
    ctx.win.setTitle(S.path.split('/').filter(Boolean).pop() || (isDbx() ? 'Dropbox' : 'Início'));
  }

  // Pastas do caminho atual. Começa no Início: o Acervo não abre nada acima da pasta pessoal.
  function pastas() {
    if (isDbx()) return [{ nome: 'Dropbox', path: '/' }, ...S.path.split('/').filter(Boolean).map((nome, i, l) => ({ nome, path: '/' + l.slice(0, i + 1).join('/') }))];
    const casa = S.places[0]?.path || '';
    const raiz = [casa, '/private' + casa].find((h) => casa && (S.path === h || S.path.startsWith(h + '/')));
    if (!raiz) return [{ nome: S.path.split('/').filter(Boolean).pop() || '/', path: S.path }];
    return [{ nome: 'Início', path: raiz }, ...S.path.slice(raiz.length).split('/').filter(Boolean).map((nome, i, l) => ({ nome, path: raiz + '/' + l.slice(0, i + 1).join('/') }))];
  }

  function renderCaminho() {
    caminho.hidden = !comCaminho;
    bCaminho.textContent = comCaminho ? 'Ocultar caminho' : 'Exibir caminho';
    bCaminho.setAttribute('aria-pressed', String(comCaminho));
    if (S.path == null) return;
    const ps = pastas();
    bUp.disabled = ps.length < 2;
    clear(caminho);
    ps.forEach((p, i) => {
      const atual = i === ps.length - 1;
      if (i) caminho.append(el('span', { class: 'ac-sep', 'aria-hidden': 'true', text: '›' }));
      caminho.append(el('button', { type: 'button', class: 'ac-pasta', title: p.nome, 'aria-current': atual && !S.sel ? 'location' : null, onclick: () => { if (!atual) go(S.loc, p.path); } },
        icon({ name: p.nome, is_dir: true, kind: 'pasta' }, 'ac-ico'), el('span', { text: p.nome })));
    });
    // como no Finder, o item selecionado fecha o caminho
    if (S.sel && !S.results) caminho.append(el('span', { class: 'ac-sep', 'aria-hidden': 'true', text: '›' }), el('span', { class: 'ac-pasta', title: S.sel.name }, icon(S.sel, 'ac-ico'), el('span', { text: S.sel.name })));
  }

  function alternarCaminho() {
    comCaminho = !comCaminho;
    try { localStorage.setItem(CHAVE, comCaminho ? '1' : '0'); } catch { /* sem armazenamento */ }
    renderCaminho();
  }

  function renderSide() {
    clear(side);
    side.append(el('div', { class: 'muted', style: 'font-size:11px;margin:4px 0', text: 'FAVORITOS' }));
    S.places.forEach((p) => side.append(el('div', { class: 'list-item' + (!isDbx() && S.path === p.path ? ' active' : ''), text: p.name, onclick: () => go('local', p.path) })));
    // Nuvem: uma pasta por serviço encontrado (apps oficiais) + Dropbox por API; o app Nuvem gerencia
    const clouds = S.clouds.filter((c) => c.mode !== 'ausente');
    side.append(el('div', { class: 'muted', style: 'font-size:11px;margin:12px 0 4px', text: 'NUVEM' }),
      ...clouds.map((c) => el('div', { class: 'list-item' + ((c.mode === 'api' ? isDbx() : !isDbx() && S.path?.startsWith(c.path)) ? ' active' : ''), title: c.path,
        onclick: () => (c.mode === 'api' ? openDropbox() : go('local', c.path)) },
      el('div', { text: c.name }), el('div', { class: 'muted', style: 'font-size:11px', text: c.account || (c.mode === 'api' ? 'conectado por API' : 'sincronizado pelo app oficial') }))),
      ...(clouds.length ? [] : [el('div', { class: 'muted', style: 'font-size:11px;padding:2px 10px', text: 'Nenhum serviço encontrado.' })]),
      el('div', { class: 'list-item', onclick: () => ctx.openApp('cloud') }, el('div', { text: 'Gerenciar nuvens…', class: 'muted' })),
      el('div', { class: 'muted', style: 'font-size:11px;margin:12px 0 4px', text: 'SISTEMA' }),
      el('div', { class: 'list-item', text: 'Lixeira', onclick: () => ctx.openApp('trash') }),
      el('div', { class: 'list-item', text: 'Torrents', onclick: () => ctx.openApp('torrents') }));
  }

  async function openDropbox() {
    S.dbx = await invoke('dropbox_connected').catch(() => false);
    if (!S.dbx) { toast('Dropbox não conectado: conecte no app Nuvem (Cofre desbloqueado).', true); ctx.openApp('cloud'); return renderSide(); }
    go('dropbox', '/');
  }

  // ---------- lista
  const sorted = () => {
    const [k, d] = S.sort;
    const src = S.results ?? S.entries;
    return [...src].sort((a, b) => (b.is_dir - a.is_dir) || d * (k === 'size' ? a.size - b.size : k === 'modified' ? a.modified - b.modified : k === 'kind' ? a.kind.localeCompare(b.kind) : a.name.toLowerCase().localeCompare(b.name.toLowerCase())));
  };

  function paint() {
    clear(listBox);
    const rows = sorted();
    status.textContent = `${rows.length} itens${S.results ? ' (resultado da busca)' : ''}${S.clip ? ` · área de transferência: ${S.clip.op === 'copy' ? 'copiar' : 'mover'} “${S.clip.path.split('/').pop()}”` : ''}`;
    if (!rows.length) return listBox.append(el('div', { class: 'empty', style: 'padding:20px', text: S.results ? 'Nada encontrado.' : 'Pasta vazia.' }));
    const bind = (n, e) => {
      n.onclick = () => { S.sel = e; paint(); showPreview(); };
      n.ondblclick = () => open(e);
      n.oncontextmenu = (ev) => { ev.preventDefault(); S.sel = e; paint(); showPreview(); popMenu(ev.clientX, ev.clientY, menu(e)); };
      return n;
    };
    if (S.view === 'grid') {
      listBox.append(el('div', { class: 'grid-view' }, ...rows.map((e) => bind(el('div', { class: 'gi' + (S.sel?.path === e.path ? ' row-sel' : '') }, icon(e, 'ico'), el('div', { class: 'nm', text: e.name })), e))));
      return;
    }
    const th = (label, key) => el('th', { text: label + (S.sort[0] === key ? (S.sort[1] > 0 ? ' ▲' : ' ▼') : ''), onclick: () => { S.sort = [key, S.sort[0] === key ? -S.sort[1] : 1]; bSort.firstChild.textContent = sortLabel(); paint(); } });
    listBox.append(el('table', { class: 'tbl' },
      el('thead', {}, el('tr', {}, th('Nome', 'name'), th('Tipo', 'kind'), th('Tamanho', 'size'), th('Modificado', 'modified'), el('th', { text: 'Local' }))),
      el('tbody', {}, ...rows.map((e) => bind(el('tr', { class: S.sel?.path === e.path ? 'row-sel' : '' },
        el('td', { class: 'name-cell' }, icon(e, 'fi'), el('span', { text: e.name })), el('td', { class: 'muted', text: fileTypeLabel(e) }), el('td', { class: 'muted', text: e.is_dir ? '' : fmtBytes(e.size) }), el('td', { class: 'muted', text: fmtDate(e.modified) }), el('td', { class: 'muted', text: e.cloud ? 'Nuvem' : 'Este computador' })), e)))));
  }

  async function open(e) {
    if (e.is_dir) return go(S.loc, e.path);
    if (e.cloud) {
      try { toast('Baixando do Dropbox…'); const local = await invoke('dropbox_download', { path: e.path }); toast('Baixado em Downloads/Excalibur-Dropbox'); ctx.openFile(local); } catch (er) { toast(errMsg(er), true); }
      return;
    }
    ctx.openFile(e.path);
  }

  function menu(e) {
    const local = !e.cloud;
    return [
      { label: 'Abrir', action: () => open(e) },
      { label: 'Enviar à Nova', disabled: e.is_dir, action: () => toAi(e) },
      'sep',
      { label: 'Copiar', disabled: !local, action: () => { S.clip = { op: 'copy', path: e.path }; paint(); } },
      { label: 'Mover (recortar)', disabled: !local, action: () => { S.clip = { op: 'move', path: e.path }; paint(); } },
      { label: 'Colar aqui', disabled: !S.clip || isDbx(), action: paste },
      { label: 'Renomear…', disabled: !local, action: () => rename(e) },
      'sep',
      { label: 'Enviar ao Dropbox', disabled: !local || e.is_dir || !S.dbx, action: () => upload(e) },
      { label: 'Mover para a Lixeira…', disabled: !local, action: () => trash(e) },
    ];
  }

  async function paste() {
    if (!S.clip) return;
    try { await invoke(S.clip.op === 'copy' ? 'fs_copy' : 'fs_move', { path: S.clip.path, toDir: S.path }); toast(S.clip.op === 'copy' ? 'Copiado.' : 'Movido.'); if (S.clip.op === 'move') S.clip = null; await load(); } catch (e) { toast(errMsg(e), true); }
  }
  async function rename(e) {
    const n = await ask('Novo nome', { value: e.name }); if (!n || n === e.name) return;
    try { await invoke('fs_rename', { path: e.path, newName: n }); await load(); toast('Renomeado.'); } catch (er) { toast(errMsg(er), true); }
  }
  async function trash(e) {
    if (!(await confirmBox(`Mover “${e.name}” para a Lixeira do Excalibur? Você poderá restaurar depois.`, { ok: 'Mover para a Lixeira' }))) return;
    try { await invoke('fs_trash', { path: e.path }); S.sel = null; await load(); toast('Movido para a Lixeira.'); } catch (er) { toast(errMsg(er), true); }
  }
  async function newFolder() {
    if (isDbx()) return toast('Criar pastas no Dropbox ainda não é suportado.', true);
    const n = await ask('Nome da nova pasta'); if (!n) return;
    try { await invoke('fs_mkdir', { parent: S.path, name: n }); await load(); } catch (e) { toast(errMsg(e), true); }
  }
  async function upload(e) {
    try { toast('Enviando ao Dropbox…'); await invoke('dropbox_upload', { local: e.path, remoteDir: '/' }); toast('Enviado ao Dropbox (pasta raiz).'); } catch (er) { toast(errMsg(er), true); }
  }
  async function toAi(e) {
    try {
      const text = e.kind === 'pdf' ? await invoke('pdf_text', { path: (await invoke('pdf_prepare', { source: e.path, tor: false })).path }) : await invoke('fs_read_text', { path: e.path, maxBytes: 400000 });
      ctx.openApp('ai', { payload: { context: { label: 'Arquivo: ' + e.name, text } } });
    } catch (er) { toast(errMsg(er), true); }
  }

  // ---------- preview
  async function showPreview() {
    renderCaminho();
    const e = S.sel;
    preview.style.display = e ? 'block' : 'none';
    if (!e) return;
    clear(preview).append(el('div', { style: 'font-weight:600;word-break:break-all', text: e.name }), el('div', { class: 'muted', style: 'margin:4px 0 10px', text: `${e.kind}${e.is_dir ? '' : ' · ' + fmtBytes(e.size)} · ${fmtDate(e.modified)}` }));
    if (e.cloud || e.is_dir) return;
    try {
      if (e.kind === 'imagem') preview.append(el('img', { src: await arquivoSrc(e.path), style: 'max-width:100%;border-radius:6px' }));
      else if (['markdown', 'texto', 'html'].includes(e.kind)) preview.append(el('pre', { style: 'white-space:pre-wrap;font:11px var(--mono);-webkit-user-select:text;user-select:text', text: await invoke('fs_read_text', { path: e.path, maxBytes: 3000 }) }));
    } catch { /* sem preview */ }
  }

  const doSearch = debounce(async () => {
    const q = search.value.trim();
    if (!q) { S.results = null; return paint(); }
    try {
      S.results = isDbx() ? (await invoke('dropbox_search', { query: q })).map((x) => ({ name: x.name, path: x.path, is_dir: x.is_dir, size: x.size, modified: 0, kind: x.is_dir ? 'pasta' : 'arquivo', cloud: true })) : await invoke('fs_search', { root: S.path, query: q });
    } catch (e) { toast(errMsg(e), true); S.results = []; }
    paint();
  }, 200);
  search.addEventListener('input', doSearch);

  ctx.getText = async () => (S.sel && !S.sel.is_dir && !S.sel.cloud && ['markdown', 'texto', 'html'].includes(S.sel.kind) ? invoke('fs_read_text', { path: S.sel.path, maxBytes: 400000 }) : S.entries.map((e) => e.name).join('\n'));

  const teclas = (e) => {
    if (!(e.metaKey && e.altKey && e.code === 'KeyP') || wm.focusedWin()?.id !== ctx.win.id) return;
    e.preventDefault(); alternarCaminho();
  };
  addEventListener('keydown', teclas);
  ctx.menus = () => [{ label: 'Visualizar', somar: true, items: () => [
    { label: comCaminho ? 'Ocultar caminho' : 'Exibir caminho', kbd: '⌥⌘P', action: alternarCaminho },
  ] }];

  inst = { go, fim: () => removeEventListener('keydown', teclas) };
  S.places = await invoke('fs_places').catch(() => []);
  S.dbx = await invoke('dropbox_connected').catch(() => false);
  S.clouds = await invoke('cloud_providers').catch(() => []);
  await go('local', ctx.payload?.path || S.places[0]?.path || '/', false);
}

export function onOpen(opts) { if (opts?.payload?.path) inst?.go('local', opts.payload.path); }
export function unmount() { inst?.fim(); inst = null; }
