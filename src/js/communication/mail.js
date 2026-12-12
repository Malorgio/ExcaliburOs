// Courier: IMAP/SMTP reais (provedores predefinidos). Senha de app guardada no Cofre; HTML sanitizado, imagens remotas bloqueadas.
// Pastas vêm do servidor (papéis especiais identificados); rascunhos ficam na pasta de Rascunhos do provedor.
import { invoke as chamar, pickFile } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, fmtBytes, encolhivel } from '../util.js';
import { getAccount } from '../desktop/lock.js';
import { iconBtn } from '../icons.js';
import { comCofre, destravarCofre, bloqueado } from '../cofre-ui.js';
import { provedorDe, emailValido } from './mail-core.js';

const KEY = 'excalibur.mail.account'; // só e-mail + provedor, nunca senha
// todo comando do Courier usa a senha de app do Cofre: com ele fechado, pede a senha mestra ali mesmo e continua
const invoke = (cmd, args) => (cmd.startsWith('mail_') ? comCofre('O Courier usa a senha de app que está guardada nele.', cmd, args) : chamar(cmd, args));

export async function mount(root, ctx) {
  const S = { acc: null, presets: [], folders: [], folder: 'INBOX', list: [], sel: null, body: null, busy: false, compose: null, erro: null };
  try { S.acc = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* sem armazenamento */ }
  const box = el('div', { style: 'height:100%' });
  root.append(box);
  const fail = (e) => { S.busy = false; toast(errMsg(e), true); paint(); };
  const who = () => ({ email: S.acc.email, preset: S.acc.preset });
  const current = () => S.folders.find((f) => f.name === S.folder);
  const inDrafts = () => current()?.role === 'drafts';

  async function loadFolders() {
    S.folders = await invoke('mail_folders', { ...who() });
    if (!S.folders.some((f) => f.name === S.folder)) S.folder = S.folders[0]?.name || 'INBOX';
  }
  async function loadList() {
    S.busy = true; S.sel = null; S.body = null; paint();
    try { S.list = await invoke('mail_list', { ...who(), folder: S.folder, limit: 30 }); } catch (e) { return fail(e); }
    S.busy = false; paint();
  }
  async function refresh() {
    S.busy = true; S.erro = null; paint();
    try { await loadFolders(); } catch (e) { S.busy = false; S.erro = e; return paint(); }
    await loadList();
  }

  async function open(h) {
    if (inDrafts()) {
      try {
        const d = await invoke('mail_draft_open', { ...who(), folder: S.folder, uid: h.uid });
        S.compose = { ...d, draftUid: h.uid, original: JSON.stringify(d) }; paint();
      } catch (e) { toast(errMsg(e), true); }
      return;
    }
    S.sel = h; S.body = null; paint();
    try { S.body = await invoke('mail_read', { ...who(), folder: S.folder, uid: h.uid }); } catch (e) { return fail(e); }
    paint();
  }

  // Conectar: a pessoa digita o e-mail, o Courier reconhece o provedor, leva à página certa da senha de app e só guarda
  // a conta depois que o provedor aceitou o login.
  function setup(inicial = {}) {
    const email = el('input', { type: 'email', placeholder: 'voce@email.com', autocomplete: 'email', value: inicial.email || getAccount()?.email || '' }); // vem da Conta
    const pw = el('input', { type: 'password', placeholder: 'Cole aqui a senha de app', autocomplete: 'off' });
    const sel = el('select', null, ...S.presets.map((p) => el('option', { value: p.id, text: p.name })));
    if (inicial.preset) sel.value = inicial.preset;
    const campo = (rotulo, c) => el('label', { class: 'ml-campo' }, el('span', { text: rotulo }), c);
    const cProv = campo('Provedor', sel), cSenha = campo('Senha de app', pw);
    const ajuda = el('p', { class: 'ml-ajuda' });
    const criar = el('button', { class: 'btn', type: 'button', onclick: () => chamar('mail_abrir_senha_de_app', { preset: sel.value }).catch((e) => toast(errMsg(e), true)) });
    const ok = el('button', { class: 'btn primary lg', type: 'submit', text: 'Conectar' });
    const msg = el('p', { class: 'ml-erro', role: 'alert' });
    const atualizar = () => {
      const p = provedorDe(email.value);
      if (p && p !== 'microsoft') sel.value = p;
      const ms = p === 'microsoft', nome = S.presets.find((x) => x.id === sel.value)?.name || '';
      cProv.hidden = !!p || !emailValido(email.value); // só pergunta quando o endereço não diz
      cSenha.hidden = criar.hidden = ok.hidden = ms;
      criar.textContent = `Criar senha de app no ${nome}`;
      ajuda.textContent = ms ? 'A Microsoft não aceita mais senha em apps de e-mail, só a entrada pelo site dela, que o Courier ainda não tem. Por enquanto, use o Outlook pela Avalon.'
        : `O ${nome} pede uma senha só para o Courier, diferente da sua senha de sempre.${sel.value === 'gmail' ? ' A conta precisa ter a verificação em duas etapas ligada.' : ''}`;
    };
    email.addEventListener('input', () => { msg.textContent = ''; atualizar(); });
    sel.addEventListener('change', atualizar);
    const enviar = async (e) => {
      e.preventDefault();
      if (ok.disabled || ok.hidden) return;
      msg.textContent = '';
      if (!emailValido(email.value)) { msg.textContent = 'Confira o endereço de e-mail.'; return email.focus(); }
      if (!pw.value.trim()) { msg.textContent = 'Cole a senha de app.'; return pw.focus(); }
      ok.disabled = true; ok.textContent = 'Conectando…';
      const acc = { email: email.value.trim(), preset: sel.value };
      try {
        await invoke('mail_conectar', { ...acc, password: pw.value });
        pw.value = ''; S.acc = acc; S.folder = 'INBOX';
        try { localStorage.setItem(KEY, JSON.stringify(acc)); } catch { /* ok */ }
        refresh();
      } catch (err) {
        ok.disabled = false; ok.textContent = 'Conectar';
        msg.textContent = bloqueado(err) ? 'O Cofre precisa estar aberto para guardar a senha de app.' : errMsg(err);
      }
    };
    atualizar();
    return el('form', { class: 'ml-conectar', novalidate: '', onsubmit: enviar },
      el('h2', { text: 'Conectar seu e-mail' }), campo('E-mail', email), cProv, ajuda, criar, cSenha, msg, ok,
      el('p', { class: 'ml-ajuda', text: 'A senha de app fica no Cofre, e a conexão vai direto ao seu provedor.' }));
  }

  // A conta existe, mas não abriu: diz por quê e oferece a saída certa, em vez de uma caixa de entrada vazia.
  function falhou() {
    const fechado = bloqueado(S.erro);
    return el('div', { class: 'ml-conectar' }, el('h2', { text: fechado ? 'Cofre bloqueado' : 'Não foi possível abrir seu e-mail' }),
      el('p', { class: 'ml-ajuda', text: fechado ? 'A senha de app desta conta está guardada nele.' : errMsg(S.erro) }),
      el('button', { class: 'btn primary lg', text: fechado ? 'Desbloquear' : 'Tentar de novo', onclick: refresh }),
      fechado ? null : el('button', { class: 'btn', text: 'Trocar a senha de app', onclick: () => { S.erro = null; S.trocar = S.acc; S.acc = null; paint(); } }));
  }

  async function sair() {
    const { email } = S.acc;
    if (!(await confirmBox(`Sair de ${email}?`, { ok: 'Sair', danger: false, texto: 'A senha de app desta conta sai do Cofre. Seus e-mails continuam no provedor.' }))) return;
    if (!(await destravarCofre('Para apagar dele a senha de app desta conta.'))) return;
    try { await invoke('mail_esquecer', { email }); } catch (e) { return toast(errMsg(e), true); }
    S.acc = null; S.list = []; S.folders = []; S.erro = null; S.trocar = null;
    try { localStorage.removeItem(KEY); } catch { /* ok */ }
    paint();
  }

  // ---------- compositor (nova mensagem ou rascunho reaberto)
  function composer() {
    const c = S.compose;
    const to = el('input', { placeholder: 'Para', style: 'width:100%', 'aria-label': 'Para', value: c.to || '' });
    const sub = el('input', { placeholder: 'Assunto', style: 'width:100%', 'aria-label': 'Assunto', value: c.subject || '' });
    const txt = el('textarea', { rows: '12', placeholder: 'Mensagem (texto simples)', style: 'width:100%', 'aria-label': 'Mensagem' });
    txt.value = c.body || '';
    c.files = c.files || [];
    const filesBox = el('div', { class: 'att-list' });
    const paintFiles = () => {
      clear(filesBox);
      c.files.forEach((p, i) => {
        const name = p.split('/').pop();
        filesBox.append(el('span', { class: 'chip' }, el('span', { text: '📎 ' + name }),
          el('button', { class: 'x', text: '×', 'aria-label': 'Remover anexo ' + name, onclick: () => { c.files.splice(i, 1); paintFiles(); } })));
      });
    };
    paintFiles();
    const attach = async () => {
      try { const p = await pickFile([]); if (p && !c.files.includes(p)) { c.files.push(p); paintFiles(); } } catch (e) { toast(errMsg(e), true); }
    };
    const data = () => ({ to: to.value.trim(), subject: sub.value, body: txt.value });
    const changed = () => JSON.stringify(data()) !== (c.original || JSON.stringify({ to: '', subject: '', body: '' }));
    const close = async (reload) => { S.compose = null; paint(); if (reload && inDrafts()) loadList(); };

    const saveDraft = async () => {
      if (c.files.length) toast('Anexos não são guardados no rascunho: anexe de novo antes de enviar.');
      try {
        await invoke('mail_draft_save', { ...who(), ...data(), replaceUid: c.draftUid ?? null });
        toast(c.draftUid ? 'Rascunho atualizado na pasta Rascunhos.' : 'Rascunho salvo na pasta Rascunhos.');
        close(true);
      } catch (e) { toast(errMsg(e), true); }
    };
    const send = async () => {
      if (!to.value.trim()) return toast('Informe o destinatário.', true);
      try {
        await invoke('mail_send', { ...who(), ...data(), draftUid: c.draftUid ?? null, attachments: c.files, fromName: getAccount()?.name || null });
        toast('Mensagem enviada.');
        // aberto pelo Hub: o envio vira atividade "E-mail" no registro de origem
        if (c.hub?.kind && c.hub?.id) {
          invoke('hub_log_email', { parentKind: c.hub.kind, parentId: c.hub.id, to: data().to, subject: data().subject })
            .then(() => document.dispatchEvent(new CustomEvent('exc-hub-changed')))
            .catch((e) => toast('Enviado, mas não foi registrado no CRM do Camelot: ' + errMsg(e), true));
        }
        close(true);
      } catch (e) { toast(errMsg(e), true); }
    };
    const cancel = async () => {
      if (changed() && (data().to || data().subject || data().body)) {
        if (await confirmBox('Salvar esta mensagem como rascunho antes de fechar?', { ok: 'Salvar rascunho', danger: false })) return saveDraft();
      }
      close(false);
    };
    const discard = async () => {
      if (!(await confirmBox('Descartar este rascunho? Ele será apagado da pasta Rascunhos do provedor.', { ok: 'Descartar' }))) return;
      try { await invoke('mail_draft_discard', { ...who(), uid: c.draftUid }); toast('Rascunho descartado.'); close(true); } catch (e) { toast(errMsg(e), true); }
    };

    return el('div', { class: 'page col' }, el('h2', { text: c.draftUid ? 'Rascunho' : 'Nova mensagem' }), to, sub, txt, filesBox,
      el('div', { class: 'row', style: 'justify-content:flex-end;gap:8px' },
        c.draftUid ? el('button', { class: 'btn danger', text: 'Descartar rascunho', onclick: discard }) : null,
        el('div', { class: 'grow' }),
        iconBtn('clip', 'Anexar arquivo', attach),
        el('button', { class: 'btn', text: 'Cancelar', onclick: cancel }),
        el('button', { class: 'btn', text: 'Salvar rascunho', onclick: saveDraft }),
        el('button', { class: 'btn primary', text: 'Enviar', onclick: send })));
  }

  async function saveAttachment(a) {
    try {
      const path = await invoke('mail_attachment_save', { ...who(), folder: S.folder, uid: S.sel.uid, index: a.index });
      toast('Anexo salvo em Downloads/Excalibur.');
      ctx?.openFile?.(path);
    } catch (e) { toast(errMsg(e), true); }
  }

  function viewer() {
    if (!S.sel) return el('div', { class: 'empty', style: 'padding:30px;text-align:center', text: inDrafts() ? 'Abra um rascunho para continuar editando.' : 'Selecione uma mensagem.' });
    if (!S.body) return el('div', { class: 'empty', style: 'padding:30px', text: 'Carregando…' });
    // HTML já sanitizado no Rust e com CSP própria; ainda assim isolado em iframe sem scripts.
    const f = el('iframe', { sandbox: '', title: 'Mensagem', style: 'width:100%;flex:1;border:0;background:#fff' });
    f.srcdoc = S.body.html;
    return el('div', { style: 'display:flex;flex-direction:column;height:100%' },
      el('div', { style: 'padding:10px' }, el('strong', { text: S.sel.subject || '(sem assunto)' }), el('div', { class: 'muted', text: S.sel.from })),
      S.body.blocked_remote ? el('div', { class: 'muted', style: 'padding:0 10px 6px', text: `${S.body.blocked_remote} imagem(ns) remota(s) bloqueada(s) para proteger sua privacidade.` }) : null,
      S.body.attachments?.length ? el('div', { class: 'att-list', style: 'padding:0 10px 8px' }, ...S.body.attachments.map((a) =>
        el('button', { class: 'chip', title: 'Salvar em Downloads/Excalibur e abrir', onclick: () => saveAttachment(a) }, `📎 ${a.name} · ${fmtBytes(a.size)}`))) : null,
      f);
  }

  // ícone de cada pasta (decisão #132): encolhida, a coluna fica só com eles
  const PASTA_ICO = {
    entrada: '<path d="M3.5 13.5h4.5l1.5 2.5h5l1.5-2.5h4.5"/><path d="M5.5 5.5h13l2 8v5h-17v-5z"/>',
    enviados: '<path d="M20.5 3.5 10 14M20.5 3.5l-6.5 17-4-6.5-6.5-4z"/>',
    rascunhos: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    lixeira: '<path d="M4.5 6.5h15M9.5 6.5V4.5h5v2M6.5 6.5l1 13h9l1-13"/>',
    spam: '<path d="M12 3.5 21 19.5H3z"/><path d="M12 10v4.5M12 17.2v.1"/>',
    arquivo: '<rect x="3.5" y="4.5" width="17" height="4" rx="1"/><path d="M5 8.5v11h14v-11M10 12.5h4"/>',
    pasta: '<path d="M3.5 6.5a1 1 0 0 1 1-1h5l2 2h8a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z"/>',
  };
  const tipoPasta = (f) => {
    const t = `${f.name} ${f.label}`.toLowerCase();
    return /inbox|entrada/.test(t) ? 'entrada' : /sent|enviad/.test(t) ? 'enviados' : /draft|rascunho/.test(t) ? 'rascunhos'
      : /trash|lixeira|excluíd|deleted/.test(t) ? 'lixeira' : /spam|junk|lixo eletr/.test(t) ? 'spam' : /archive|arquiv|all mail|todos/.test(t) ? 'arquivo' : 'pasta';
  };
  const icoPasta = (f) => { const s = el('span', { class: 'mail-pasta-ico', 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 24 24">${PASTA_ICO[tipoPasta(f)]}</svg>`; return s; }; // SVG estático

  function sidebar() {
    return encolhivel(el('nav', { class: 'mail-folders', 'aria-label': 'Pastas' }, ...S.folders.map((f) =>
      el('button', { class: 'list-item' + (f.name === S.folder ? ' sel' : ''), 'aria-current': f.name === S.folder ? 'true' : null,
        onclick: () => { if (f.name !== S.folder) { S.folder = f.name; loadList(); } } }, icoPasta(f), el('span', { text: f.label })))), 'courier', 'as pastas', { icones: true });
  }

  function list() {
    if (S.busy) return el('div', { class: 'empty', style: 'padding:20px', text: 'Carregando…' });
    if (!S.list.length) return el('div', { class: 'empty', style: 'padding:20px', text: inDrafts() ? 'Nenhum rascunho.' : 'Pasta vazia.' });
    return S.list.map((h) => el('button', { class: 'list-item' + (S.sel?.uid === h.uid ? ' sel' : ''), style: 'display:block;width:100%;text-align:left', onclick: () => open(h) },
      el('div', { text: h.subject || '(sem assunto)', style: 'font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }),
      el('div', { class: 'muted', style: 'font-size:11px', text: h.from + ' · ' + h.date })));
  }

  function paint() {
    clear(box);
    if (!S.acc) return box.append(setup(S.trocar || {}));
    if (S.erro) return box.append(falhou());
    if (S.compose) return box.append(composer());
    const barra = el('div', { class: 'ed-bar' }, el('span', { class: 'muted', text: S.acc.email }), el('div', { class: 'grow' }),
      iconBtn('refresh', 'Atualizar', refresh),
      iconBtn('edit', 'Escrever e-mail', () => { S.compose = { to: '', subject: '', body: '' }; paint(); }),
      iconBtn('logout', 'Sair da conta', sair));
    box.append(el('div', { style: 'display:flex;flex-direction:column;height:100%' }, barra,
      el('div', { class: 'mail-cols', style: 'flex:1;display:grid;min-height:0' },
        sidebar(),
        el('div', { style: 'overflow:auto;border-right:1px solid var(--bd)' }, list()),
        viewer())));
  }

  // "Enviar para… › Courier": abre o compositor já preenchido (o usuário revisa e envia)
  const takePayload = (p) => { if (p?.compose) { S.compose = { to: '', subject: '', body: '', ...p.compose, files: [...(p.compose.files || [])] }; paint(); } };
  inst = { takePayload };
  try { S.presets = await invoke('mail_presets'); } catch (e) { toast(errMsg(e), true); }
  paint();
  if (S.acc) refresh();
  takePayload(ctx.payload);
}
let inst = null;
export function onOpen(opts) { inst?.takePayload(opts?.payload); }
export function unmount() { inst = null; }
