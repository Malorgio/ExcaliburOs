// Explorer de Arquivos: pastas locais (restritas à pasta pessoal) e Dropbox como localização integrada.
import { invoke, listen, arquivoSrc, fileSrc } from '../api.js';
import { el, clear, debounce, toast, errMsg, ask, fmtBytes, fmtDate, usarCss, encolhivel } from '../util.js';
import { popMenu } from '../desktop/menu.js';
import * as wm from '../windows/wm.js';

let inst = null;
import { fileIconSvg, fileTypeLabel, iconeGrande } from './icons.js';
import { iconBtn } from '../icons.js';
import * as A from './arquivos.js';
import * as E from './entregar.js';
import { andar } from './escolher-core.js';
import { LUGAR } from './lugares.js';
import { semSufixo } from '../settings/arquivos-core.js';

// ícone SVG estático do registro de formatos (src/js/files/icons.js)
const icon = (e, cls) => { const s = el('span', { class: cls }); s.innerHTML = fileIconSvg(e); return s; };
const lugarIco = (id) => { const s = el('span', { class: 'ac-lico', 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 24 24">${LUGAR[id] || LUGAR.documentos}</svg>`; return s; };

export async function mount(root, ctx) {
  usarCss('sob-demanda/icones-grandes'); // ícones grandes da grade, os mesmos da Albion
  usarCss('sob-demanda/mesa'); // marca de quem recebe um arraste
  E.instalar();
  const S = { loc: null, path: null, entries: [], sel: null, view: 'list', sort: ['name', 1], hidden: false, hist: [], fwd: [], places: [], dbx: false, clouds: [], query: '', results: null };
  const isDbx = () => S.loc === 'dropbox';

  const side = el('nav', { class: 'ac-lado', 'aria-label': 'Lugares' });
  encolhivel(side, 'acervo', 'os lugares', { icones: true });
  // barra de caminho embaixo, como no Finder: ícone e nome de cada pasta; exibir/ocultar fica lembrado
  const CHAVE = 'excalibur.acervo.caminho';
  let comCaminho = true;
  try { comCaminho = localStorage.getItem(CHAVE) !== '0'; } catch { /* sem armazenamento */ }
  const caminho = el('nav', { class: 'ac-caminho', 'aria-label': 'Caminho da pasta' });
  const search = el('input', { placeholder: 'Buscar…', style: 'width:150px', 'aria-label': 'Buscar arquivos' });
  const listBox = el('div', { style: 'flex:1;overflow:auto;min-height:0', 'data-solta': 'acervo' });
  const preview = el('div', { style: 'width:230px;flex:none;border-left:1px solid var(--border);padding:12px;overflow:auto;display:none' });
  const status = el('span', { class: 'ac-status-t' });
  const bCaminho = el('button', { class: 'ac-status-b', type: 'button', title: 'Exibir ou ocultar o caminho (⌥⌘P)', onclick: () => alternarCaminho() });
  const rodape = el('div', { class: 'ac-status' }, status, bCaminho);
  // ícones no lugar dos glifos ‹ › ↑ (texto de um caractere não centraliza no botão em pílula)
  const bBack = iconBtn('chevronLeft', 'Voltar', () => step(-1)), bFwd = iconBtn('chevronRight', 'Avançar', () => step(1)), bUp = iconBtn('arrowUp', 'Pasta acima', up);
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

  const barra = el('div', { class: 'ed-bar' }, bBack, bFwd, bUp, el('div', { class: 'grow' }), search,
    iconBtn('folderPlus', 'Nova pasta', newFolder), bView, bSort, bHid);
  root.append(el('div', { style: 'display:flex;height:100%' }, side,
    el('div', { style: 'flex:1;display:flex;flex-direction:column;min-width:0' }, barra, listBox, caminho, rodape), preview));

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
      // encolhida, a coluna mostra só o ícone: o nome fica no aria-label e na dica
      return el('button', { type: 'button', class: 'ac-lugar' + (on ? ' on' : '') + (falta ? ' falta' : ''), title: title && title !== nome ? `${nome}\n${title}` : nome, 'aria-label': nome, 'aria-current': on ? 'location' : null, onclick },
        lugarIco(id), el('span', { class: 'lado-texto', text: nome }));
    };
    const grupo = (nome, ...itens) => el('div', { class: 'ac-grupo', role: 'group', 'aria-label': nome }, el('div', { class: 'ac-titulo lado-texto', 'aria-hidden': 'true', text: nome }), ...itens);
    // com a árvore em uso (#241), a coluna separa o que é do Excalibur do que é do Mac; sem ela, Favoritos como sempre
    const naArvore = S.places.some((p) => p.id === 'modelos'), mac = S.places.filter((p) => p.id === 'mac');
    const padrao = S.places.filter((p) => p.id !== 'mac' && (naArvore || p.id !== 'notas')), notas = !naArvore && S.places.find((p) => p.id === 'notas');
    const lixeira = item('lixeira', 'Lixeira', false, () => ctx.openApp('trash'));
    // pasta padrão que não existe (HOME novo, Linux sem XDG): aparece apagada e é criada no primeiro clique
    const abrir = (p) => async () => {
      if (p.exists === false) {
        const pai = p.path.replace(/\/[^/]+$/, ''), nome = p.path.split('/').pop();
        try { await invoke('fs_mkdir', { parent: pai, name: nome }); p.exists = true; toast(`Pasta ${p.name} criada.`); } catch (e) { return toast(errMsg(e), true); }
      }
      go('local', p.path);
    };
    const clouds = S.clouds.filter((c) => c.mode !== 'ausente');
    clear(side).append(side.botaoEncolher,
      grupo(naArvore ? 'Excalibur' : 'Favoritos', ...padrao.map((p) => item(p.id, p.name, p.path === marcada, abrir(p), { title: p.exists === false ? `${p.name} ainda não existe: clique para criar` : p.path, falta: p.exists === false })), ...(naArvore ? [lixeira] : [])),
      naArvore && S.acesso?.ajustavel ? grupo('Do Mac', ...mac.map((p) => item('mac', semSufixo(p.name) + (p.leitura ? ' (só leitura)' : ''), p.path === marcada, () => go('local', p.path), { title: p.path, falta: p.exists === false })),
        S.acesso.modo === 'escolhidas' ? item('mais', 'Compartilhar uma pasta', false, compartilhar)
          : S.acesso.modo === 'excalibur' ? item('mais', 'Escolher o que aparece', false, () => ctx.openApp('settings', { payload: { section: 'arquivos' } })) : '') : '',
      naArvore ? '' : grupo('Excalibur', ...(notas ? [item('notas', notas.name, notas.path === marcada, abrir(notas), { title: notas.path })] : []), lixeira),
      grupo('Nuvem', ...clouds.map((c) => item('nuvem', c.name, c.mode === 'api' ? isDbx() : dentro(c.path), () => (c.mode === 'api' ? openDropbox() : go('local', c.path)),
        { title: [c.account, c.mode === 'api' ? 'conectado por API' : 'sincronizado pelo app oficial'].filter(Boolean).join(' · ') })),
      item('mais', clouds.length ? 'Gerenciar nuvens' : 'Conectar uma nuvem', false, () => ctx.openApp('cloud'))));
  }

  // O painel do sistema é aberto pelo Rust; a pasta nova entra só para leitura (muda em Ajustes › Arquivos).
  async function compartilhar() {
    try { const p = await invoke('acesso_compartilhar', { gravar: false }); if (p) { await lerLugares(); await go('local', p); toast('Pasta compartilhada só para leitura.'); } } catch (e) { toast(errMsg(e), true); }
  }
  async function lerLugares() {
    [S.places, S.acesso] = await Promise.all([invoke('fs_places').catch(() => []), invoke('acesso_estado').catch(() => null)]);
  }
  /** A regra de acesso mudou: relê os lugares e sai de uma pasta que deixou de ser alcançável. */
  async function acessoMudou() {
    await lerLugares();
    if (!isDbx() && S.path != null && !(await invoke('fs_list', { path: S.path }).then(() => true, () => false))) await go('local', S.places[0]?.path || '/', false); else renderSide();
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
    status.textContent = `${rows.length} itens${S.results ? ' (resultado da busca)' : ''}${A.naArea() ? ` · área de transferência: ${A.naArea().op} ${A.contar(A.naArea().itens)}` : ''}`;
    if (!rows.length) return listBox.append(el('div', { class: 'empty', style: 'padding:20px', text: S.results ? 'Nada encontrado.' : 'Pasta vazia.' }));
    const bind = (n, e) => {
      n.onclick = () => { S.sel = e; paint(); showPreview(); };
      n.ondblclick = () => open(e);
      if (!e.cloud) {
        n.draggable = true; n.dataset.path = e.path;
        n.ondragstart = (ev) => { S.sel = e; A.iniciarArraste(ev, [e], 'acervo'); };
      }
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
    const s = iconeGrande(e, el, 'ico');
    if (s.dataset.cat === 'imagem' && !e.cloud) s.dataset.mini = e.path;
    return s;
  }
  // miniaturas das imagens da pasta: libera a pasta uma vez no protocolo asset (files::scoped) e troca o ícone pela imagem
  // quando ela carrega (sem `loading: lazy`: a imagem só entra na página depois de carregada)
  let liberada = '';
  async function miniaturas() {
    const alvos = [...listBox.querySelectorAll('.ig-folha[data-mini]')].slice(0, 200);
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
      try { toast('Baixando do Dropbox…'); const local = await invoke('dropbox_download', { path: e.path }); toast('Baixado.'); ctx.openFile(local); } catch (er) { toast(errMsg(er), true); }
      return;
    }
    ctx.openFile(e.path);
  }

  function menu(e) {
    const local = !e.cloud;
    return [
      { label: 'Abrir', action: () => open(e) },
      ...(local ? E.menusDeApps([e]) : []),
      { label: 'Visualização rápida', kbd: 'Espaço', disabled: !local, action: () => A.rapida([e], 0, { abrir: open }) },
      { label: 'Enviar para…', disabled: !local, action: () => enviar(e) },
      'sep',
      { label: 'Copiar', disabled: !local, action: () => A.porNaArea('copiar', [e]) },
      { label: 'Mover (recortar)', disabled: !local, action: () => A.porNaArea('mover', [e]) },
      { label: 'Colar aqui', disabled: !A.naArea() || isDbx(), action: paste },
      { label: 'Renomear…', disabled: !local, action: () => rename(e) },
      { label: 'Duplicar', disabled: !local, action: () => A.copiar([e], A.pai(e.path)) },
      /\.zip$/i.test(e.name) && !e.is_dir ? { label: 'Extrair', disabled: !local, action: () => A.extrair(e) } : { label: 'Compactar', disabled: !local, action: () => A.compactar([e]) },
      { label: 'Obter informações', disabled: !local, action: () => A.informacoes(e) },
      { label: A.desfazivel() ? `Desfazer ${A.desfazivel()}` : 'Desfazer', disabled: !A.desfazivel(), action: A.desfazer },
      'sep',
      { label: 'Enviar ao Dropbox', disabled: !local || e.is_dir || !S.dbx, action: () => upload(e) },
      { label: 'Mover para a Lixeira…', disabled: !local, action: () => trash(e) },
    ];
  }

  async function paste() { if (A.naArea()) await A.colar(S.path); }
  async function rename(e) {
    const n = await ask('Novo nome', { value: e.name }); if (!n || n === e.name) return;
    try { await A.renomear(e, n); toast('Renomeado.'); } catch (er) { toast(errMsg(er), true); }
  }
  async function trash(e) { if (await A.paraLixeira([e])) { S.sel = null; toast('Movido para a Lixeira.'); } }
  async function enviar(e) {
    const { share } = await import('../share.js');
    share({ from: 'acervo', title: e.name, path: e.path, text: e.is_dir ? null : await A.textoDe(e).catch(() => null) });
  }
  async function newFolder() {
    if (isDbx()) return toast('Criar pastas no Dropbox ainda não é suportado.', true);
    const n = await ask('Nome da nova pasta'); if (!n) return;
    try { await A.criarPasta(S.path, n); } catch (e) { toast(errMsg(e), true); }
  }
  async function upload(e) {
    try { toast('Enviando ao Dropbox…'); await invoke('dropbox_upload', { local: e.path, remoteDir: '/' }); toast('Enviado ao Dropbox (pasta raiz).'); } catch (er) { toast(errMsg(er), true); }
  }
  // ---------- soltar: sobre uma pasta da lista ou na pasta aberta; do Finder, o arquivo entra como cópia
  let alvo = null;
  const marcar = (n) => { if (alvo === n) return; alvo?.classList.remove('ac-solta'); alvo = n; n?.classList.add('ac-solta'); };
  const destino = (ev) => {
    if (isDbx() || S.results) return null;
    const n = ev.target.closest('[data-path]'), e = n && S.entries.find((x) => x.path === n.dataset.path), a = A.arrastando();
    if (e?.is_dir && !a?.itens.some((i) => i.path === e.path)) return { n, dir: e.path };
    return a && a.itens.every((i) => A.pai(i.path) === S.path) ? null : { n: listBox, dir: S.path };
  };
  listBox.addEventListener('dragover', (ev) => {
    if (!A.arrastando()?.itens.length && !A.deFora(ev)) return;
    const d = destino(ev); marcar(d?.n || null);
    if (!d) return;
    ev.preventDefault(); ev.dataTransfer.dropEffect = A.arrastando() && !ev.altKey ? 'move' : 'copy';
  });
  listBox.addEventListener('dragleave', (ev) => { if (!listBox.contains(ev.relatedTarget)) marcar(null); });
  listBox.addEventListener('dragend', () => marcar(null));
  listBox.addEventListener('drop', async (ev) => {
    const a = A.arrastando(), fora = A.deFora(ev), d = destino(ev); marcar(null);
    if (!d || (!a?.itens.length && !fora)) return;
    ev.preventDefault(); ev.stopPropagation(); A.fimArraste();
    if (fora) await A.receber([...ev.dataTransfer.files], d.dir, d.dir === S.path ? S.entries : []);
    else await (ev.altKey ? A.copiar : A.mover)(a.itens, d.dir);
  });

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

  // setas escolhem, Espaço mostra sem abrir (as setas continuam valendo lá dentro) e Enter abre
  const escolherItem = (e) => { S.sel = e; paint(); showPreview(); listBox.querySelector('.row-sel')?.scrollIntoView({ block: 'nearest' }); };
  function navegar(e) {
    const l = sorted(), i = S.sel ? l.findIndex((x) => x.path === S.sel.path) : -1;
    if (e.key === ' ') {
      if (i < 0 || S.sel.cloud) return;
      e.preventDefault(); if (!e.repeat) A.rapida(l.filter((x) => !x.cloud), l.filter((x) => !x.cloud).indexOf(l[i]), { abrir: open, aoPassar: escolherItem });
    } else if (e.key === 'Enter' && i >= 0) { e.preventDefault(); open(l[i]); } else if (/^(Arrow|Home$|End$)/.test(e.key)) {
      const its = [...listBox.querySelectorAll('.gi')], linha = its.findIndex((n) => n.offsetTop !== its[0].offsetTop), k = andar(i, l.length, e.key, its.length ? (linha < 0 ? its.length : linha) : 1);
      if (k >= 0 && l[k]) { e.preventDefault(); escolherItem(l[k]); }
    }
  }
  const teclas = (e) => {
    if (wm.focusedWin()?.id !== ctx.win.id) return;
    if (e.metaKey && e.altKey && e.code === 'KeyP') { e.preventDefault(); alternarCaminho(); } else if (!e.metaKey && !e.ctrlKey && !e.altKey && !document.querySelector('.veu, .menu') && !e.target.closest?.('input, textarea, select, button, [contenteditable]')) navegar(e);
  };
  // mudou algo na Mesa, na Lixeira ou aqui: relê a pasta (a seleção some se o item sumiu)
  const mudou = () => { if (S.path == null || isDbx()) return; load().then(() => { if (S.sel && !S.entries.some((x) => x.path === S.sel.path)) { S.sel = null; paint(); showPreview(); } }); };
  const areaMudou = () => { if (S.path != null) paint(); };
  document.addEventListener('exc-arquivos', mudou); document.addEventListener('exc-area', areaMudou);
  addEventListener('keydown', teclas);
  ctx.menus = () => [{ label: 'Visualizar', somar: true, items: () => [
    { label: comCaminho ? 'Ocultar caminho' : 'Exibir caminho', kbd: '⌥⌘P', action: alternarCaminho },
  ] }];

  const parar = listen('acesso-mudou', acessoMudou);
  inst = { go, fim: () => { parar.then((f) => f()).catch(() => {}); removeEventListener('keydown', teclas); document.removeEventListener('exc-arquivos', mudou); document.removeEventListener('exc-area', areaMudou); } };
  await lerLugares();
  S.dbx = await invoke('dropbox_connected').catch(() => false);
  S.clouds = await invoke('cloud_providers').catch(() => []);
  await go('local', ctx.payload?.path || S.places[0]?.path || '/', false);
}

export function onOpen(opts) { if (opts?.payload?.path) inst?.go('local', opts.payload.path); }
export function unmount() { inst?.fim(); inst = null; }
