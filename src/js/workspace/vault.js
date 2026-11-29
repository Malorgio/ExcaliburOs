// Password Vault: senha mestra (Argon2id) + AES-256-GCM no backend. A UI nunca recebe senhas, exceto ao editar/gerar.
import { invoke } from '../api.js';
import { el, clear, toast, errMsg, confirmBox } from '../util.js';

let timer = null;

export async function mount(root, ctx) {
  const S = { status: { exists: false, unlocked: false }, entries: [], q: '', cat: '', editing: null };
  const box = el('div', { style: 'height:100%' });
  root.append(box);
  const call = (c, a) => invoke(c, a).catch((e) => { toast(errMsg(e), true); throw e; });

  async function refresh() {
    S.status = await invoke('vault_status');
    S.entries = S.status.unlocked ? await invoke('vault_list').catch(() => { S.status.unlocked = false; return []; }) : [];
    paint();
  }

  function gate() {
    const pw = el('input', { type: 'password', placeholder: S.status.exists ? 'Senha mestra' : 'Crie uma senha mestra (mín. 10 caracteres)', style: 'width:100%', 'aria-label': 'Senha mestra' });
    const pw2 = el('input', { type: 'password', placeholder: 'Repita a senha mestra', style: 'width:100%' });
    const go = async () => {
      if (!S.status.exists && pw.value !== pw2.value) return toast('As senhas não conferem.', true);
      try { await invoke(S.status.exists ? 'vault_unlock' : 'vault_create', { master: pw.value }); pw.value = pw2.value = ''; await refresh(); } catch (e) { toast(errMsg(e), true); }
    };
    pw.addEventListener('keydown', (e) => e.key === 'Enter' && go());
    return el('div', { class: 'page col', style: 'max-width:380px;margin-top:40px' },
      el('h2', { text: S.status.exists ? 'Cofre bloqueado' : 'Criar cofre' }), pw, S.status.exists ? null : pw2,
      el('button', { class: 'btn primary', text: S.status.exists ? 'Desbloquear' : 'Criar cofre', onclick: go }),
      el('div', { class: 'muted', text: S.status.exists ? 'O cofre bloqueia sozinho após 10 minutos sem uso.' : 'Não há recuperação: se você esquecer a senha mestra, os dados não podem ser abertos. Chaves do chat e senhas de e-mail também ficam aqui.' }));
  }

  function form(e) {
    const f = { id: e?.id || '', title: e?.title || '', username: e?.username || '', password: '', url: e?.url || '', notes: '', category: e?.category || '', favorite: !!e?.favorite };
    const inp = (k, ph, type = 'text') => el('input', { type, placeholder: ph, value: f[k], style: 'width:100%', oninput: (ev) => { f[k] = ev.target.value; } });
    const pwIn = inp('password', e ? 'Nova senha (vazio = manter)' : 'Senha', 'password');
    return el('div', { class: 'page col', style: 'max-width:480px' }, el('h2', { text: e ? 'Editar entrada' : 'Nova entrada' }),
      inp('title', 'Título'), inp('username', 'Usuário / e-mail'), el('div', { class: 'row' }, el('div', { class: 'grow' }, pwIn),
        el('button', { class: 'btn', text: 'Gerar', onclick: async () => { const p = await invoke('vault_generate', { length: 20, symbols: true }); f.password = p; pwIn.value = p; pwIn.type = 'text'; } })),
      inp('url', 'Endereço'), inp('category', 'Categoria (ex.: Trabalho)'),
      el('textarea', { placeholder: e ? 'Novas notas (vazio = manter as atuais)' : 'Notas', rows: '3', oninput: (ev) => { f.notes = ev.target.value; } }),
      el('div', { class: 'row', style: 'justify-content:flex-end' },
        el('button', { class: 'btn', text: 'Cancelar', onclick: () => { S.editing = null; paint(); } }),
        el('button', { class: 'btn primary', text: 'Salvar', onclick: async () => {
          if (!f.title.trim()) return toast('Informe um título.', true);
          if (!e && !f.password) return toast('Informe ou gere uma senha.', true);
          try { await invoke('vault_save_entry', { entry: f }); S.editing = null; toast('Entrada salva.'); await refresh(); } catch (er) { toast(errMsg(er), true); }
        } })));
  }

  function list() {
    const cats = [...new Set(S.entries.map((e) => e.category).filter(Boolean))];
    const q = S.q.toLowerCase();
    const rows = S.entries.filter((e) => (!S.cat || e.category === S.cat) && (!q || `${e.title} ${e.username} ${e.url}`.toLowerCase().includes(q)))
      .sort((a, b) => b.favorite - a.favorite || a.title.localeCompare(b.title));
    const search = el('input', { placeholder: 'Buscar…', value: S.q, 'aria-label': 'Buscar', oninput: (ev) => { S.q = ev.target.value; paint(true); } });
    return el('div', { style: 'display:flex;flex-direction:column;height:100%' },
      el('div', { class: 'ed-bar' }, search,
        el('select', { onchange: (ev) => { S.cat = ev.target.value; paint(); } }, el('option', { value: '', text: 'Todas as categorias' }), ...cats.map((c) => el('option', { value: c, text: c, selected: c === S.cat }))),
        el('div', { class: 'grow' }), el('button', { class: 'btn primary', text: '+ Nova', onclick: () => { S.editing = {}; paint(); } }), el('button', { class: 'btn', text: 'Bloquear', onclick: async () => { await invoke('vault_lock'); await refresh(); } })),
      el('div', { style: 'flex:1;overflow:auto;padding:8px' },
        rows.length ? rows.map((e) => el('div', { class: 'list-item row' },
          el('button', { title: 'Favorito', text: e.favorite ? '★' : '☆', style: 'color:var(--accent-2)', onclick: async () => { await call('vault_save_entry', { entry: { id: e.id, title: e.title, username: e.username, password: '', url: e.url, notes: '', category: e.category, favorite: !e.favorite } }); refresh(); } }),
          el('div', { class: 'grow' }, el('div', { text: e.title }), el('div', { class: 'muted', style: 'font-size:11px', text: [e.username, e.category].filter(Boolean).join(' · ') })),
          el('button', { class: 'btn', text: 'Copiar usuário', onclick: () => invoke('copy_sensitive', { text: e.username }).then(() => toast('Usuário copiado (área de transferência limpa em 30s)')).catch((er) => toast(errMsg(er), true)) }),
          el('button', { class: 'btn', text: 'Copiar senha', onclick: () => invoke('vault_copy_password', { id: e.id }).then(() => toast('Senha copiada. Será removida da área de transferência em 30s.')).catch((er) => toast(errMsg(er), true)) }),
          el('button', { class: 'btn', text: 'Editar', onclick: () => { S.editing = e; paint(); } }),
          el('button', { class: 'btn danger', text: '×', title: 'Excluir', onclick: async () => { if (await confirmBox(`Excluir “${e.title}” do cofre?`, { ok: 'Excluir' })) { await call('vault_delete_entry', { id: e.id }); refresh(); } } })))
          : [el('div', { class: 'empty', style: 'text-align:center;padding:30px', text: 'Nenhuma entrada.' })],
        el('div', { class: 'muted', style: 'padding:14px;font-size:11px', text: 'Sem preenchimento automático e sem exportação nesta versão. Senhas nunca são enviadas à Nova.' })));
  }

  function paint(keepFocus = false) {
    clear(box);
    box.append(!S.status.unlocked ? gate() : S.editing ? form(S.editing.id ? S.editing : null) : list());
    if (keepFocus) box.querySelector('input')?.focus();
  }

  await refresh();
  timer = setInterval(async () => { const s = await invoke('vault_status').catch(() => null); if (s && s.unlocked !== S.status.unlocked) refresh(); }, 15000); // reflete o bloqueio automático
}

export function unmount() { clearInterval(timer); timer = null; }
