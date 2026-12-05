// Explorer de Arquivos: pastas locais (restritas à pasta pessoal) e Dropbox como localização integrada.
import { invoke, arquivoSrc, fileSrc } from '../api.js';
import { el, clear, debounce, toast, errMsg, ask, confirmBox, fmtBytes, fmtDate } from '../util.js';
import { popMenu } from '../desktop/menu.js';
import * as wm from '../windows/wm.js';

let inst = null;
import { fileIconSvg, fileTypeLabel, fileCategory, fileExt } from './icons.js';
import { iconBtn } from '../icons.js';

// ícone SVG estático do registro de formatos (src/js/files/icons.js)
const icon = (e, cls) => { const s = el('span', { class: cls }); s.innerHTML = fileIconSvg(e); return s; };
// ícones da coluna de lugares (SVG estático, grade 24, mesmo traço do Dock)
const LUGAR = {
  inicio: '<path d="M4 11l8-6.5 8 6.5M6 9.5V19h12V9.5"/><path d="M10 19v-5h4v5"/>',
  mesa: '<rect x="3.5" y="4.5" width="17" height="11.5" rx="2"/><path d="M9 20h6M12 16v4"/>',
  documentos: '<path d="M7 3.5h6.5L18 8v10.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2zM13 3.5V8.5h5M8.5 13h7M8.5 16.5h5"/>',
  downloads: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v8M8.5 12.5L12 16l3.5-3.5"/>',
  imagens: '<rect x="4" y="5" width="16" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.5"/><path d="M5 17.5l4.5-4 3 2.5 3.5-3.5 4 3.5"/>',
  musicas: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  videos: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M7.5 5v14M16.5 5v14M3.5 9.5h4M3.5 14.5h4M16.5 9.5h4M16.5 14.5h4"/>',
  notas: '<path d="M6 4.5h12a1.5 1.5 0 0 1 1.5 1.5v12.5a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5V6A1.5 1.5 0 0 1 6 4.5zM8.5 9h7M8.5 12.5h7M8.5 16h4"/>',
  lixeira: '<path d="M4.5 7h15M9.5 7V5h5v2M6.5 7l1 12.5h9l1-12.5M10 11v5M14 11v5"/>',
  nuvem: '<path d="M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9.5a4.5 4.5 0 0 1-.5 9z"/>',
  mais: '<path d="M12 6v12M6 12h12"/>',
};
// Ícones grandes da grade, como os do Finder: pasta preenchida, folha com o selo da extensão na cor do tipo e miniatura
// nas imagens. Desenhados no tamanho em que aparecem (sem ampliar a grade 24), então o traço é o mesmo em todos.
const PASTA_G = '<svg viewBox="0 0 48 40" aria-hidden="true"><path d="M3.5 8.5a4 4 0 0 1 4-4h9.8a3 3 0 0 1 2.1.9l2.7 2.7a3 3 0 0 0 2.1.9h16.3a4 4 0 0 1 4 4v19.5a4 4 0 0 1-4 4h-33a4 4 0 0 1-4-4z"/><path class="tampa" d="M3.5 14.5h41"/></svg>';
const FOLHA_G = '<svg viewBox="0 0 40 48" aria-hidden="true"><path d="M9 3.5h16.5l9.5 9.5v29.5a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-37a2 2 0 0 1 2-2z"/><path class="dobra" d="M25.5 3.5V11a2 2 0 0 0 2 2H35"/></svg>';
const lugarIco = (id) => { const s = el('span', { class: 'ac-lico', 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 24 24">${LUGAR[id] || LUGAR.documentos}</svg>`; return s; };

export async function mount(root, ctx) {
  const S = { loc: null, path: null, entries: [], sel: null, view: 'list', sort: ['name', 1], hidden: false, hist: [], fwd: [], clip: null, places: [], dbx: false, clouds: [], query: '', results: null };
  const isDbx = () => S.loc === 'dropbox';

  const side = el('nav', { class: 'ac-lado', 'aria-label': 'Lugares' });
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
  const bHid = iconBtn('eyeOff', 'Mostrar arquivos ocultos', () => { S.hidden = !S.hidden; bHid.classList.toggle('on', S.hidden); load(); }, { on: false });

  root.append(el('div', { style: 'display:flex;height:100%' }, side,
    el('div', { style: 'flex:1;display:flex;flex-direction:column;min-width:0' },
      el('div', { class: 'ed-bar' }, bBack, bFwd, bUp, el('div', { class: 'grow' }), search,
        iconBtn('folderPlus', 'Nova pasta', newFolder), bView, bSort, bHid),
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
    ctx.win.setTitle(isDbx() ? S.path.split('/').filter(Boolean).pop() || 'Dropbox' : pastas().at(-1).nome);
  }

  // Pastas do caminho atual. Começa no Início: o Acervo não abre nada acima da pasta pessoal.
  function pastas() {
    if (isDbx()) return [{ nome: 'Dropbox', path: '/' }, ...S.path.split('/').filter(Boolean).map((nome, i, l) => ({ nome, path: '/' + l.slice(0, i + 1).join('/') }))];
    const casa = S.places[0]?.path || '';
    const raiz = [casa, '/private' + casa].find((h) => casa && (S.path === h || S.path.startsWith(h + '/')));
    if (!raiz) return [{ nome: S.path.split('/').filter(Boolean).pop() || '/', path: S.path }];
    // pastas padrão com o nome que o sistema mostra (Documents aparece como Documentos, como no Finder)
    const nomeDe = (path, nome) => S.places.find((p) => p.path === path || '/private' + p.path === path)?.name || nome;
    return [{ nome: 'Início', path: raiz }, ...S.path.slice(raiz.length).split('/').filter(Boolean).map((nome, i, l) => { const path = raiz + '/' + l.slice(0, i + 1).join('/'); return { nome: nomeDe(path, nome), path }; })];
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

  // Coluna da esquerda, como a do Finder e a do Explorador de Arquivos: pastas padrão do sistema, as do Excalibur e as nuvens.
  // A pasta mais funda que contém a atual fica marcada (dentro de Downloads/Excalibur, Downloads continua marcada).
  function renderSide() {
    const dentro = (p) => !isDbx() && S.path != null && (S.path === p || S.path.startsWith(p + '/'));
    const marcada = S.places.filter((p) => p.exists !== false && dentro(p.path)).sort((a, b) => b.path.length - a.path.length)[0]?.path;
    const item = (id, nome, on, onclick, { title = null, falta = false } = {}) => {
      return el('button', { type: 'button', class: 'ac-lugar' + (on ? ' on' : '') + (falta ? ' falta' : ''), title, 'aria-current': on ? 'location' : null, onclick },
        lugarIco(id), el('span', { text: nome }));
    };
    const grupo = (nome, ...itens) => el('div', { class: 'ac-grupo', role: 'group', 'aria-label': nome }, el('div', { class: 'ac-titulo', 'aria-hidden': 'true', text: nome }), ...itens);
    const padrao = S.places.filter((p) => p.id !== 'notas'), notas = S.places.find((p) => p.id === 'notas');
    // pasta padrão que não existe (HOME novo, Linux sem XDG): aparece apagada e é criada no primeiro clique
    const abrir = (p) => async () => {
      if (p.exists === false) {
        const pai = p.path.replace(/\/[^/]+$/, ''), nome = p.path.split('/').pop();
        try { await invoke('fs_mkdir', { parent: pai, name: nome }); p.exists = true; toast(`Pasta ${p.name} criada.`); } catch (e) { return toast(errMsg(e), true); }
      }
      go('local', p.path);
    };
    const clouds = S.clouds.filter((c) => c.mode !== 'ausente');
    clear(side).append(
      grupo('Favoritos', ...padrao.map((p) => item(p.id, p.name, p.path === marcada, abrir(p), { title: p.exists === false ? `${p.name} ainda não existe: clique para criar` : p.path, falta: p.exists === false }))),
      grupo('Excalibur', ...(notas ? [item('notas', notas.name, notas.path === marcada, abrir(notas), { title: notas.path })] : []), item('lixeira', 'Lixeira', false, () => ctx.openApp('trash'))),
      grupo('Nuvem', ...clouds.map((c) => item('nuvem', c.name, c.mode === 'api' ? isDbx() : dentro(c.path), () => (c.mode === 'api' ? openDropbox() : go('local', c.path)),
        { title: [c.account, c.mode === 'api' ? 'conectado por API' : 'sincronizado pelo app oficial'].filter(Boolean).join(' · ') })),
      item('mais', clouds.length ? 'Gerenciar nuvens' : 'Conectar uma nuvem', false, () => ctx.openApp('cloud'))));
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
      listBox.append(el('div', { class: 'grid-view' }, ...rows.map((e) => bind(el('div', { class: 'gi' + (S.sel?.path === e.path ? ' row-sel' : '') }, gradeIco(e), el('div', { class: 'nm', text: e.name })), e))));
      miniaturas();
      return;
    }
    const th = (label, key) => el('th', { text: label + (S.sort[0] === key ? (S.sort[1] > 0 ? ' ▲' : ' ▼') : ''), onclick: () => { S.sort = [key, S.sort[0] === key ? -S.sort[1] : 1]; bSort.firstChild.textContent = sortLabel(); paint(); } });
    listBox.append(el('table', { class: 'tbl' },
      el('thead', {}, el('tr', {}, th('Nome', 'name'), th('Tipo', 'kind'), th('Tamanho', 'size'), th('Modificado', 'modified'), el('th', { text: 'Local' }))),
      el('tbody', {}, ...rows.map((e) => bind(el('tr', { class: S.sel?.path === e.path ? 'row-sel' : '' },
        el('td', { class: 'name-cell' }, icon(e, 'fi'), el('span', { text: e.name })), el('td', { class: 'muted', text: fileTypeLabel(e) }), el('td', { class: 'muted', text: e.is_dir ? '' : fmtBytes(e.size) }), el('td', { class: 'muted', text: fmtDate(e.modified) }), el('td', { class: 'muted', text: e.cloud ? 'Nuvem' : 'Este computador' })), e)))));
  }

  function gradeIco(e) {
    const cat = fileCategory(e), s = el('span', { class: 'ico ' + (cat === 'pasta' ? 'g-pasta' : 'g-folha'), 'data-cat': cat });
    s.innerHTML = cat === 'pasta' ? PASTA_G : FOLHA_G; // SVG estático deste arquivo
    const ext = fileExt(e);
    if (ext) s.append(el('span', { class: 'ext', text: ext }));
    if (cat === 'imagem' && !e.cloud) s.dataset.mini = e.path;
    return s;
  }
  // miniaturas das imagens da pasta: libera a pasta uma vez no protocolo asset (files::scoped) e troca o ícone pela imagem
  // quando ela carrega (sem `loading: lazy`: a imagem só entra na página depois de carregada)
  let liberada = '';
  async function miniaturas() {
    const alvos = [...listBox.querySelectorAll('.g-folha[data-mini]')].slice(0, 200);
    if (!alvos.length || isDbx()) return;
    const pasta = S.path;
    if (liberada !== pasta) { try { await arquivoSrc(pasta, { pasta: true }); liberada = pasta; } catch { return; } }
    if (S.path !== pasta) return;
    for (const a of alvos) {
      const i = el('img', { alt: '', decoding: 'async', src: fileSrc(a.dataset.mini), onload: () => { a.classList.add('com-mini'); a.replaceChildren(i); } });
    }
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
