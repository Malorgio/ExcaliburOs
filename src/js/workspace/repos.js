// Repositórios (estilo GitHub Desktop): repositório atual, branch e sincronizar no topo; Alterações (marcar arquivos,
// ver a diferença, commit) e Histórico à esquerda; diferença à direita. Contas de GitHub, GitLab, Bitbucket e Codeberg
// com token só na Bainha. O git roda no Rust (repos.rs) com hooks desligados.
import { invoke } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, overlayHooks } from '../util.js';
import { getAccount } from '../desktop/lock.js';
import { popMenu } from '../desktop/menu.js';
import { parseDiff, statusLabel, syncLabel } from './repos-core.js';

const T = window.__TAURI__;
let inst = null;
let HOME = '~';
const LAST = 'excalibur.repos.last'; // só o caminho do último repositório aberto (sem segredos)
const home = () => HOME;

const ICON = {
  repo: '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3"/><path d="M9 7h6"/>',
  branch: '<circle cx="6" cy="5.5" r="2"/><circle cx="6" cy="18.5" r="2"/><circle cx="18" cy="8" r="2"/><path d="M6 7.5v9M18 10c0 4-6 3.5-11 7"/>',
  sync: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v3.8h-3.8"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  caret: '<path d="M7 10l5 5 5-5"/>',
};
const svg = (d, cls = '') => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); if (cls) s.setAttribute('class', cls); s.innerHTML = d; return s; }; // SVG estático
const author = () => { const a = getAccount(); return a?.name && a?.email ? { name: a.name, email: a.email } : null; };
const when = (s) => { const d = new Date(s * 1000), diff = Date.now() / 1000 - s; if (diff < 60) return 'agora'; if (diff < 3600) return `há ${Math.floor(diff / 60)} min`; if (diff < 86400) return `há ${Math.floor(diff / 3600)} h`; return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }); };

function dialog(title, body, actions, { width = 460 } = {}) {
  return new Promise((resolve) => {
    const done = (v) => { overlay.remove(); overlayHooks.pop(); removeEventListener('keydown', esc, true); resolve(v); };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    const overlay = el('div', { class: 'share-overlay', onclick: (e) => { if (e.target === overlay) done(null); } },
      el('div', { class: 'card col rp-dlg', style: `width:min(${width}px, calc(100vw - 32px))`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        el('h3', { text: title }), body,
        el('div', { class: 'row', style: 'justify-content:flex-end' }, el('button', { class: 'btn', text: 'Cancelar', onclick: () => done(null) }),
          ...actions.map((a) => el('button', { class: 'btn ' + (a.primary ? 'primary' : ''), text: a.label, onclick: async () => { const v = await a.run(); if (v !== undefined) done(v); } })))));
    overlayHooks.push();
    addEventListener('keydown', esc, true);
    document.body.append(overlay);
    overlay.querySelector('input, textarea, select')?.focus();
  });
}
const labeled = (label, input, hint) => el('label', { class: 'col', style: 'gap:4px' }, el('span', { text: label }), input, hint ? el('span', { class: 'muted', style: 'font-size:11px', text: hint }) : null);
async function pickDir(title) { try { return await T.dialog.open({ directory: true, title }); } catch { return null; } }

export async function mount(root, ctx) {
  const S = { repos: [], cur: null, st: null, tab: 'changes', sel: null, selCommit: null, log: [], branches: [], busy: '', diff: '', checked: new Set(), accounts: [], git: '' };
  const box = el('div', { class: 'rp' });
  root.append(box);

  // ---------- dados
  async function loadRepos() {
    try { S.repos = await invoke('repo_list'); } catch (e) { toast(errMsg(e), true); S.repos = []; }
  }
  async function openRepo(path) {
    S.cur = S.repos.find((r) => r.path === path) || null;
    S.sel = null; S.selCommit = null; S.diff = ''; S.log = [];
    try { localStorage.setItem(LAST, path || ''); } catch { /* sem armazenamento */ }
    await refresh();
  }
  async function refresh() {
    if (!S.cur) { paint(); return; }
    try {
      S.st = await invoke('repo_status', { path: S.cur.path });
      // marca por padrão tudo o que mudou (como o GitHub Desktop); o que já está marcado no índice também
      const paths = new Set(S.st.files.map((f) => f.path));
      for (const p of [...S.checked]) if (!paths.has(p)) S.checked.delete(p);
      for (const f of S.st.files) if (!S.known?.has(f.path)) S.checked.add(f.path);
      S.known = paths;
      if (S.tab === 'history') S.log = await invoke('repo_log', { path: S.cur.path, limit: 300 });
    } catch (e) { S.st = null; toast(errMsg(e), true); }
    paint();
    if (S.sel) showDiff(S.sel);
  }

  // ---------- ações
  const run = async (label, fn) => {
    S.busy = label; paintTop();
    try { return await fn(); } catch (e) { toast(errMsg(e), true); return undefined; } finally { S.busy = ''; paintTop(); }
  };
  async function showDiff(file) {
    S.sel = file; S.selCommit = null;
    const f = S.st?.files.find((x) => x.path === file);
    if (!f) { S.diff = ''; paintDiff(); return; }
    try {
      const untracked = f.worktree === '?';
      const staged = !untracked && f.worktree === '.';
      S.diff = await invoke('repo_diff', { path: S.cur.path, file, staged, untracked });
    } catch (e) { S.diff = ''; toast(errMsg(e), true); }
    paintDiff(); paintList();
  }
  async function showCommit(c) {
    S.selCommit = c; S.sel = null;
    try { S.diff = await invoke('repo_show', { path: S.cur.path, hash: c.hash }); } catch (e) { S.diff = ''; toast(errMsg(e), true); }
    paintDiff(); paintList();
  }
  async function commit(summary, desc) {
    const files = S.st.files.map((f) => f.path);
    const want = files.filter((p) => S.checked.has(p)), skip = files.filter((p) => !S.checked.has(p));
    if (!want.length) return toast('Marque ao menos um arquivo.', true);
    const ok = await run('Fazendo commit…', async () => {
      if (skip.length) await invoke('repo_stage', { path: S.cur.path, files: skip, stage: false });
      await invoke('repo_stage', { path: S.cur.path, files: want, stage: true });
      return invoke('repo_commit', { path: S.cur.path, summary, description: desc, author: author() });
    });
    if (ok) { toast(`Commit ${ok} em ${S.st.branch}.`); S.lastCommit = ok; S.sel = null; S.diff = ''; await refresh(); return true; }
    return false;
  }
  async function sync(op) {
    const msg = await run(op === 'push' ? 'Enviando…' : op === 'pull' ? 'Recebendo…' : 'Buscando…', () => invoke('repo_sync', { path: S.cur.path, op }));
    if (msg) toast(msg);
    await refresh();
  }
  async function primarySync() {
    if (!S.st) return;
    if (!S.st.remote) return publish();
    if (S.st.behind > 0) return sync('pull');
    if (S.st.ahead > 0 || !S.st.upstream) return sync('push');
    return sync('fetch');
  }
  async function discard(paths) {
    if (!(await confirmBox(`Descartar as alterações em ${paths.length === 1 ? `“${paths[0]}”` : `${paths.length} arquivos`}? Arquivos novos vão para a Lixeira; os outros voltam ao último commit.`, { ok: 'Descartar' }))) return;
    await run('Descartando…', () => invoke('repo_discard', { path: S.cur.path, files: paths }));
    await refresh();
  }
  async function undoCommit() {
    if (!(await confirmBox('Desfazer o último commit? As alterações dele voltam para a lista de Alterações.', { ok: 'Desfazer', danger: false }))) return;
    if ((await run('Desfazendo…', () => invoke('repo_undo_commit', { path: S.cur.path }))) !== undefined) { S.lastCommit = null; toast('Commit desfeito.'); }
    await refresh();
  }

  // ---------- diálogos
  async function addExisting() {
    const d = await pickDir('Escolha a pasta do repositório');
    if (!d) return;
    const p = await run('Adicionando…', () => invoke('repo_add', { path: d }));
    if (p) { await loadRepos(); await openRepo(p); }
  }
  async function createRepo() {
    const name = el('input', { placeholder: 'meu-projeto', 'aria-label': 'Nome' });
    const desc = el('input', { placeholder: 'Opcional', 'aria-label': 'Descrição' });
    let parent = `${home()}/Repositórios`;
    const where = el('div', { class: 'row' }, el('code', { class: 'rp-path', text: parent }), el('button', { class: 'btn', text: 'Escolher…', onclick: async () => { const d = await pickDir('Onde criar'); if (d) { parent = d; where.firstChild.textContent = d; } } }));
    const readme = el('input', { type: 'checkbox', class: 'sw', checked: true, 'aria-label': 'Criar README' });
    const gi = el('select', { 'aria-label': '.gitignore' }, ...[['', 'Nenhum'], ['macos', 'macOS'], ['node', 'Node'], ['python', 'Python'], ['rust', 'Rust']].map(([v, n]) => el('option', { value: v, text: n })));
    const lic = el('select', { 'aria-label': 'Licença' }, el('option', { value: '', text: 'Nenhuma' }), el('option', { value: 'mit', text: 'MIT' }));
    const body = el('div', { class: 'col', style: 'gap:10px' }, labeled('Nome', name), labeled('Descrição', desc), labeled('Local', where),
      el('label', { class: 'st-row' }, el('span', { style: 'flex:1', text: 'Iniciar com um README' }), readme),
      el('div', { class: 'row' }, labeled('.gitignore', gi), labeled('Licença', lic)));
    const p = await dialog('Criar um repositório', body, [{ label: 'Criar repositório', primary: true, run: () => run('Criando…', () => invoke('repo_create', { repo: { parent, name: name.value.trim(), description: desc.value.trim(), readme: readme.checked, gitignore: gi.value, license: lic.value, author: author() } })).then((v) => v ?? undefined) }]);
    if (p) { await loadRepos(); await openRepo(p); toast('Repositório criado.'); }
  }
  async function cloneRepo() {
    let accounts = [];
    try { accounts = (await invoke('git_accounts')).filter((a) => a.connected); } catch { /* Bainha bloqueada */ }
    const url = el('input', { placeholder: 'https://github.com/usuario/projeto.git', 'aria-label': 'Endereço do repositório', style: 'width:100%' });
    let parent = `${home()}/Repositórios`;
    const where = el('div', { class: 'row' }, el('code', { class: 'rp-path', text: parent }), el('button', { class: 'btn', text: 'Escolher…', onclick: async () => { const d = await pickDir('Clonar em'); if (d) { parent = d; where.firstChild.textContent = d; } } }));
    const list = el('div', { class: 'rp-remote-list' });
    const tabs = el('div', { class: 'hm-tabs' });
    const showTab = async (id) => {
      [...tabs.children].forEach((b) => b.classList.toggle('on', b.dataset.id === id));
      clear(list);
      if (id === 'url') { list.append(url); url.focus(); return; }
      list.append(el('div', { class: 'muted', text: 'Carregando seus repositórios…' }));
      try {
        const rs = await invoke('git_remote_repos', { provider: id });
        clear(list).append(...(rs.length ? rs.map((r) => el('button', { class: 'rp-remote', type: 'button', onclick: (ev) => { url.value = r.clone_url; [...list.children].forEach((x) => x.classList.remove('on')); ev.currentTarget.classList.add('on'); } },
          el('strong', { text: r.full_name }), r.private ? el('span', { class: 'rp-tag', text: 'privado' }) : null, r.description ? el('span', { class: 'muted', text: r.description }) : null)) : [el('div', { class: 'muted', text: 'Nenhum repositório nesta conta.' })]));
      } catch (e) { clear(list).append(el('div', { class: 'muted', text: errMsg(e) })); }
    };
    tabs.append(...accounts.map((a) => el('button', { class: 'chip', type: 'button', 'data-id': a.provider, text: a.name, onclick: () => showTab(a.provider) })),
      el('button', { class: 'chip', type: 'button', 'data-id': 'url', text: 'Endereço', onclick: () => showTab('url') }));
    const body = el('div', { class: 'col', style: 'gap:10px' }, tabs, list, labeled('Local', where),
      accounts.length ? null : el('span', { class: 'muted', style: 'font-size:11px', text: 'Para ver seus repositórios privados, conecte a conta em Contas.' }));
    showTab(accounts[0]?.provider || 'url');
    const p = await dialog('Clonar um repositório', body, [{ label: 'Clonar', primary: true, run: () => (url.value.trim() ? run('Clonando… (pode demorar)', () => invoke('repo_clone', { url: url.value.trim(), parent })).then((v) => v ?? undefined) : (toast('Escolha um repositório ou cole o endereço.', true), undefined)) }], { width: 560 });
    if (p) { await loadRepos(); await openRepo(p); toast('Repositório clonado.'); }
  }
  async function accountsDialog() {
    const body = el('div', { class: 'col', style: 'gap:10px' });
    const paintAcc = async () => {
      try { S.accounts = await invoke('git_accounts'); } catch (e) { clear(body).append(el('div', { class: 'muted', text: errMsg(e) })); return; }
      clear(body).append(el('p', { class: 'muted', style: 'margin:0;font-size:12px', text: 'O token fica só na Bainha (precisa estar desbloqueada) e vai para o git como cabeçalho, nunca no endereço do remoto. Bitbucket e Codeberg usam usuário:senha-de-app.' }),
        ...S.accounts.map((a) => {
          const input = el('input', { type: 'password', placeholder: a.provider === 'bitbucket' || a.provider === 'codeberg' ? 'usuário:senha-de-app' : 'token pessoal', 'aria-label': `Token do ${a.name}`, autocomplete: 'off', style: 'flex:1;min-width:0' });
          return el('div', { class: 'rp-acc' },
            el('div', { class: 'row', style: 'justify-content:space-between' }, el('strong', { text: a.name }),
              a.connected ? el('span', { class: 'rp-ok', text: `conectado como ${a.user}` }) : el('button', { class: 'btn link', text: 'Criar token…', onclick: () => ctx.navigate?.(a.token_url) })),
            a.connected ? el('div', {}, el('button', { class: 'btn', text: 'Desconectar', onclick: async () => { await invoke('git_account_disconnect', { provider: a.provider }).catch((e) => toast(errMsg(e), true)); paintAcc(); } }))
              : el('div', { class: 'row' }, input, el('button', { class: 'btn primary', text: 'Conectar', onclick: async () => {
                try { const u = await invoke('git_account_connect', { provider: a.provider, secret: input.value }); input.value = ''; toast(`Conectado como ${u}.`); paintAcc(); } catch (e) { toast(errMsg(e), true); }
              } })));
        }));
    };
    paintAcc();
    await dialog('Contas', body, [], { width: 520 });
  }
  async function publish() {
    let accounts = [];
    try { accounts = (await invoke('git_accounts')).filter((a) => a.connected); } catch { /* Bainha bloqueada */ }
    if (!accounts.length) { toast('Conecte uma conta (GitHub, GitLab, Bitbucket ou Codeberg) para publicar.'); return accountsDialog(); }
    const prov = el('select', { 'aria-label': 'Serviço' }, ...accounts.map((a) => el('option', { value: a.provider, text: `${a.name} (${a.user})` })));
    const name = el('input', { value: S.cur.name.replace(/[^A-Za-z0-9._-]/g, '-'), 'aria-label': 'Nome' });
    const desc = el('input', { placeholder: 'Opcional', 'aria-label': 'Descrição' });
    const priv = el('input', { type: 'checkbox', class: 'sw', checked: true, 'aria-label': 'Privado' });
    const body = el('div', { class: 'col', style: 'gap:10px' }, labeled('Serviço', prov), labeled('Nome', name), labeled('Descrição', desc),
      el('label', { class: 'st-row' }, el('span', { style: 'flex:1', text: 'Manter este repositório privado' }), priv));
    const web = await dialog('Publicar repositório', body, [{ label: 'Publicar', primary: true, run: () => run('Publicando…', () => invoke('repo_publish', { path: S.cur.path, provider: prov.value, name: name.value.trim(), description: desc.value.trim(), private: priv.checked })).then((v) => v ?? undefined) }]);
    if (web) { toast('Publicado.'); await refresh(); }
  }
  async function newBranch() {
    const name = el('input', { placeholder: 'minha-funcionalidade', 'aria-label': 'Nome da branch' });
    const ok = await dialog('Criar uma branch', el('div', { class: 'col', style: 'gap:10px' }, labeled('Nome', name, `A partir de ${S.st?.branch || 'HEAD'}. As alterações não salvas vêm junto.`)),
      [{ label: 'Criar branch', primary: true, run: () => run('Criando branch…', () => invoke('repo_branch', { path: S.cur.path, action: 'create', name: name.value.trim() })).then((v) => (v === undefined ? undefined : true)) }]);
    if (ok) await refresh();
  }

  // ---------- menus do topo
  function repoMenu(e) {
    const r = e.currentTarget.getBoundingClientRect();
    popMenu(r.left, r.bottom + 4, [
      ...(S.repos.length ? S.repos.map((x) => ({ label: x.name + (x.exists ? '' : ' (pasta não encontrada)'), checked: S.cur?.path === x.path, disabled: !x.exists, action: () => openRepo(x.path) })) : [{ label: 'Nenhum repositório ainda', disabled: true }]),
      'sep',
      { label: 'Criar repositório…', kbd: '⌘N', action: createRepo },
      { label: 'Adicionar repositório existente…', kbd: '⌘O', action: addExisting },
      { label: 'Clonar repositório…', kbd: '⇧⌘O', action: cloneRepo },
      'sep',
      { label: 'Contas…', action: accountsDialog },
      ...(S.cur ? ['sep', { label: 'Mostrar no Acervo', action: () => ctx.openApp('files', { payload: { path: S.cur.path } }) },
        { label: 'Tirar da lista', action: async () => { await invoke('repo_forget', { path: S.cur.path }); await loadRepos(); S.cur = null; S.st = null; paint(); } }] : []),
    ]);
  }
  async function branchMenu(e) {
    if (!S.cur) return;
    const r = e.currentTarget.getBoundingClientRect();
    try { S.branches = await invoke('repo_branches', { path: S.cur.path }); } catch (er) { return toast(errMsg(er), true); }
    const local = S.branches.filter((b) => !b.remote), remote = S.branches.filter((b) => b.remote && !local.some((l) => `origin/${l.name}` === b.name));
    const act = (action, name, msg) => async () => { if ((await run(msg, () => invoke('repo_branch', { path: S.cur.path, action, name }))) !== undefined) toast('Pronto.'); await refresh(); };
    popMenu(r.left, r.bottom + 4, [
      { label: 'Nova branch…', kbd: '⇧⌘N', action: newBranch },
      'sep',
      ...local.map((b) => ({ label: b.name, checked: b.current, action: b.current ? () => {} : act('switch', b.name, 'Trocando de branch…') })),
      ...(remote.length ? ['sep', ...remote.map((b) => ({ label: b.name, action: act('switch', b.name, 'Trocando de branch…') }))] : []),
      ...(local.length > 1 ? ['sep', { label: `Mesclar em ${S.st?.branch}`, items: local.filter((b) => !b.current).map((b) => ({ label: b.name, action: act('merge', b.name, 'Mesclando…') })) },
        { label: 'Apagar branch', items: local.filter((b) => !b.current).map((b) => ({ label: b.name, action: async () => { if (await confirmBox(`Apagar a branch “${b.name}” deste computador?`, { ok: 'Apagar' })) act('delete', b.name, 'Apagando…')(); } })) }] : []),
      ...(S.st?.conflicts ? ['sep', { label: 'Abortar a mesclagem', action: async () => { await run('Abortando…', () => invoke('repo_merge_abort', { path: S.cur.path })); await refresh(); } }] : []),
    ]);
  }

  // ---------- pintura
  const top = el('div', { class: 'rp-top' });
  const left = el('div', { class: 'rp-left' });
  const diffBox = el('div', { class: 'rp-diff', tabindex: '0', 'aria-label': 'Diferença' });
  const topBtn = (icon, label, value, onclick, extra = '') => el('button', { class: 'rp-tbtn ' + extra, type: 'button', onclick, 'aria-haspopup': extra.includes('drop') ? 'menu' : null },
    svg(icon, 'rp-ti'), el('span', { class: 'col', style: 'gap:0;min-width:0;align-items:flex-start' }, el('span', { class: 'rp-tlabel', text: label }), el('strong', { class: 'rp-tval', text: value })),
    extra.includes('drop') ? svg(ICON.caret, 'rp-caret') : null);
  function paintTop() {
    const st = S.st;
    const s = st ? syncLabel(st) : null;
    clear(top).append(
      topBtn(ICON.repo, 'Repositório atual', S.cur?.name || 'Escolher…', repoMenu, 'drop'),
      topBtn(ICON.branch, 'Branch atual', st?.branch || '—', branchMenu, 'drop'),
      S.cur && st ? topBtn(s.icon === 'up' ? ICON.up : s.icon === 'down' ? ICON.down : ICON.sync, s.title, S.busy || s.label, primarySync, 'sync' + (S.busy ? ' busy' : '')) : null,
      el('div', { class: 'grow' }),
      el('button', { class: 'btn', text: 'Contas', onclick: accountsDialog }));
  }
  function paintList() {
    clear(left);
    if (!S.cur || !S.st) return;
    const tabs = el('div', { class: 'rp-tabs', role: 'tablist' },
      el('button', { role: 'tab', 'aria-selected': String(S.tab === 'changes'), class: S.tab === 'changes' ? 'on' : '', onclick: async () => { S.tab = 'changes'; S.selCommit = null; S.diff = ''; paint(); } }, 'Alterações', S.st.files.length ? el('span', { class: 'hm-n', text: String(S.st.files.length) }) : null),
      el('button', { role: 'tab', 'aria-selected': String(S.tab === 'history'), class: S.tab === 'history' ? 'on' : '', onclick: async () => { S.tab = 'history'; S.sel = null; S.diff = ''; S.log = await invoke('repo_log', { path: S.cur.path, limit: 300 }).catch(() => []); paint(); } }, 'Histórico'));
    left.append(tabs);
    if (S.tab === 'changes') {
      const files = S.st.files;
      const all = el('input', { type: 'checkbox', 'aria-label': 'Marcar todos', checked: files.length && files.every((f) => S.checked.has(f.path)) ? true : null, onchange: (e) => { files.forEach((f) => (e.target.checked ? S.checked.add(f.path) : S.checked.delete(f.path))); paintList(); } });
      left.append(el('div', { class: 'rp-fhead' }, all, el('span', { text: `${files.length} arquivo${files.length === 1 ? '' : 's'} alterado${files.length === 1 ? '' : 's'}` })),
        el('div', { class: 'rp-files', role: 'listbox', 'aria-label': 'Arquivos alterados' },
          ...(files.length ? files.map((f) => {
            const lab = statusLabel(f);
            const row = el('div', { class: 'rp-file' + (S.sel === f.path ? ' on' : ''), role: 'option', 'aria-selected': String(S.sel === f.path), tabindex: '0', onclick: () => showDiff(f.path), onkeydown: (e) => { if (e.key === 'Enter') showDiff(f.path); } },
              el('input', { type: 'checkbox', 'aria-label': `Incluir ${f.path} no commit`, checked: S.checked.has(f.path) ? true : null, onclick: (e) => e.stopPropagation(), onchange: (e) => { e.target.checked ? S.checked.add(f.path) : S.checked.delete(f.path); paintCommitBtn(); } }),
              el('span', { class: 'rp-fname', title: f.orig ? `${f.orig} → ${f.path}` : f.path }, el('span', { class: 'rp-dir', text: f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/') + 1) : '' }), f.path.split('/').pop()),
              el('span', { class: 'rp-badge ' + lab.cls, title: lab.title, text: lab.short }));
            row.addEventListener('contextmenu', (e) => {
              e.preventDefault();
              popMenu(e.clientX, e.clientY, [
                { label: 'Descartar alterações…', action: () => discard([f.path]) },
                { label: 'Copiar caminho', action: () => navigator.clipboard?.writeText(`${S.cur.path}/${f.path}`).then(() => toast('Caminho copiado.')) },
                { label: 'Mostrar no Acervo', action: () => ctx.openApp('files', { payload: { path: `${S.cur.path}/${f.path}`.replace(/\/[^/]*$/, '') } }) },
              ]);
            });
            return row;
          }) : [el('div', { class: 'empty rp-clean' }, el('strong', { text: 'Nenhuma alteração' }), el('span', { class: 'muted', text: S.st.ahead ? `${S.st.ahead} commit(s) esperando para enviar.` : 'Tudo salvo no último commit.' }))])),
        commitForm());
    } else {
      left.append(el('div', { class: 'rp-files', role: 'listbox', 'aria-label': 'Commits' },
        ...(S.log.length ? S.log.map((c, i) => el('div', { class: 'rp-commit' + (S.selCommit?.hash === c.hash ? ' on' : ''), role: 'option', tabindex: '0', onclick: () => showCommit(c), onkeydown: (e) => { if (e.key === 'Enter') showCommit(c); } },
          el('strong', { text: c.subject }), el('span', { class: 'muted', text: `${c.author} · ${when(c.at)} · ${c.short}` }),
          i === 0 && S.st.ahead > 0 ? el('button', { class: 'btn rp-undo', text: 'Desfazer', title: 'Desfazer este commit (ainda não enviado)', onclick: (e) => { e.stopPropagation(); undoCommit(); } }) : null))
          : [el('div', { class: 'empty', style: 'padding:16px', text: 'Nenhum commit ainda.' })])));
    }
  }
  let commitBtn = null;
  const paintCommitBtn = () => { if (commitBtn) commitBtn.disabled = !S.st?.files.some((f) => S.checked.has(f.path)); };
  function commitForm() {
    const sum = el('input', { placeholder: 'Resumo (obrigatório)', 'aria-label': 'Resumo do commit', maxlength: '200' });
    const desc = el('textarea', { placeholder: 'Descrição', 'aria-label': 'Descrição do commit', rows: '3' });
    const go = async () => { if (!sum.value.trim()) { sum.focus(); return toast('Escreva um resumo.', true); } if (await commit(sum.value.trim(), desc.value)) { sum.value = ''; desc.value = ''; } };
    for (const i of [sum, desc]) i.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.metaKey) { e.preventDefault(); go(); } });
    commitBtn = el('button', { class: 'btn primary rp-commit-btn', onclick: go }, 'Commit em ', el('strong', { text: S.st.branch || 'main' }));
    paintCommitBtn();
    const a = author();
    return el('div', { class: 'rp-form' }, sum, desc, commitBtn,
      a ? null : el('span', { class: 'muted', style: 'font-size:11px', text: 'Defina nome e e-mail em Ajustes › Conta para assinar os commits (ou use o git configurado no Mac).' }));
  }
  function paintDiff() {
    clear(diffBox);
    if (!S.sel && !S.selCommit) {
      diffBox.append(el('div', { class: 'rp-diff-empty' }, el('strong', { text: S.st?.files.length ? 'Escolha um arquivo para ver a diferença' : 'Nenhuma alteração local' }),
        S.st && !S.st.files.length ? el('span', { class: 'muted', text: S.st.remote ? 'Use o botão de sincronizar no topo para buscar ou enviar commits.' : 'Publique este repositório no GitHub, GitLab, Bitbucket ou Codeberg.' }) : null,
        S.st && !S.st.remote ? el('button', { class: 'btn primary', text: 'Publicar repositório', onclick: publish }) : null));
      return;
    }
    const head = S.selCommit ? el('div', { class: 'rp-diff-head' }, el('strong', { text: S.selCommit.subject }), el('span', { class: 'muted', text: `${S.selCommit.author} <${S.selCommit.email}> · ${S.selCommit.short}` }), S.selCommit.body ? el('pre', { class: 'rp-body', text: S.selCommit.body }) : null)
      : el('div', { class: 'rp-diff-head' }, el('strong', { text: S.sel }));
    diffBox.append(head);
    const rows = parseDiff(S.diff).filter((r) => S.selCommit || r.kind !== 'file');
    if (!rows.length) { diffBox.append(el('div', { class: 'muted', style: 'padding:16px', text: 'Sem diferença de texto (arquivo binário, vazio ou só mudança de permissão).' })); return; }
    const table = el('div', { class: 'rp-lines', role: 'table' });
    for (const r of rows) {
      table.append(el('div', { class: 'rp-ln ' + r.kind, role: 'row' },
        el('span', { class: 'n', text: r.old ?? '' }), el('span', { class: 'n', text: r.new ?? '' }), el('span', { class: 't', text: r.text })));
    }
    diffBox.append(table);
  }
  function paintEmpty() {
    const card = (title, sub, fn, kbd) => el('button', { class: 'rp-start', onclick: fn }, el('strong', { text: title }), el('span', { class: 'muted', text: sub }), kbd ? el('kbd', { text: kbd }) : null);
    return el('div', { class: 'rp-empty' },
      el('h2', { text: 'Vamos começar' }),
      el('p', { class: 'muted', text: S.git ? `Git ${S.git} no Mac. Seus repositórios ficam no seu disco; conecte GitHub, GitLab, Bitbucket ou Codeberg para clonar e publicar.` : 'Git não encontrado. Instale as Ferramentas de Linha de Comando do Xcode (no Terminal: xcode-select --install).' }),
      el('div', { class: 'rp-starts' },
        card('Criar um repositório', 'Nova pasta com git, README, .gitignore e licença', createRepo, '⌘N'),
        card('Adicionar um repositório existente', 'Uma pasta que já usa git', addExisting, '⌘O'),
        card('Clonar um repositório', 'Do GitHub, GitLab, Bitbucket, Codeberg ou por endereço', cloneRepo, '⇧⌘O')),
      el('button', { class: 'btn', text: 'Conectar contas…', onclick: accountsDialog }));
  }
  function paint() {
    paintTop();
    if (!S.cur || !S.st) { clear(box).append(top, paintEmpty()); ctx.win.setTitle(''); return; }
    clear(box).append(top, el('div', { class: 'rp-main' }, left, diffBox));
    ctx.win.setTitle(S.cur.name);
    paintList(); paintDiff();
  }

  // atalhos do GitHub Desktop
  const keys = (e) => {
    if (!e.metaKey || !box.isConnected || ctx.win && document.querySelector('.win.focused') !== box.closest('.win')) return;
    const k = e.key.toLowerCase();
    const hit = (fn) => { e.preventDefault(); e.stopPropagation(); fn(); };
    if (k === 'n' && !e.shiftKey) hit(createRepo);
    else if (k === 'o' && e.shiftKey) hit(cloneRepo);
    else if (k === 'o') hit(addExisting);
    else if (!S.cur) return;
    else if (k === 'p' && e.shiftKey) hit(() => sync('pull'));
    else if (k === 'p') hit(() => sync('push'));
    else if (k === 't' && e.shiftKey) hit(() => sync('fetch'));
    else if (k === 'n' && e.shiftKey) hit(newBranch);
    else if (k === '1') hit(() => { S.tab = 'changes'; paint(); });
    else if (k === '2') hit(async () => { S.tab = 'history'; S.log = await invoke('repo_log', { path: S.cur.path, limit: 300 }).catch(() => []); paint(); });
  };
  addEventListener('keydown', keys, true);
  const onFocus = () => { if (S.cur && !S.busy) refresh(); };
  const winEl = () => box.closest('.win');
  const fo = new MutationObserver(() => { if (winEl()?.classList.contains('focused')) onFocus(); });
  setTimeout(() => { const w = winEl(); if (w) fo.observe(w, { attributes: true, attributeFilter: ['class'] }); }, 0);
  // reaberto (Dock, Merlim ou Acervo): relê a lista; com um caminho, adiciona e abre esse repositório
  const reopen = async (path) => {
    if (path) { const p = await run('Adicionando…', () => invoke('repo_add', { path })); await loadRepos(); if (p) return openRepo(p); }
    await loadRepos();
    if (!S.cur) { const r = S.repos.find((x) => x.exists); if (r) return openRepo(r.path); }
    return refresh();
  };
  inst = { ctx, reopen, cleanup: () => { removeEventListener('keydown', keys, true); fo.disconnect(); } };

  try { S.git = await invoke('git_version'); } catch { S.git = ''; }
  try { HOME = (await invoke('fs_places'))[0]?.path || '~'; } catch { /* ~ */ }
  await loadRepos();
  let last = ''; try { last = localStorage.getItem(LAST) || ''; } catch { /* ignora */ }
  const first = S.repos.find((r) => r.path === last && r.exists) || S.repos.find((r) => r.exists);
  if (first) await openRepo(first.path); else paint();
}

export function onOpen(opts) { inst?.reopen(opts?.payload?.path); }
export function unmount(ctx) { if (inst && ctx && inst.ctx !== ctx) return; inst?.cleanup(); inst = null; }
