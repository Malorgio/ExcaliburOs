// Courier: IMAP/SMTP reais (provedores predefinidos). Senha de app guardada no Cofre; HTML sanitizado, imagens remotas bloqueadas.
import { invoke } from '../api.js';
import { el, clear, toast, errMsg } from '../util.js';

const KEY = 'excalibur.mail.account'; // só e-mail + provedor, nunca senha

export async function mount(root) {
  const S = { acc: null, presets: [], list: [], sel: null, body: null, busy: false, compose: false };
  try { S.acc = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* sem armazenamento */ }
  const box = el('div', { style: 'height:100%' });
  root.append(box);
  const fail = (e) => { S.busy = false; toast(errMsg(e), true); paint(); };

  async function inbox() {
    S.busy = true; paint();
    try { S.list = await invoke('mail_inbox', { email: S.acc.email, preset: S.acc.preset, limit: 30 }); } catch (e) { return fail(e); }
    S.busy = false; paint();
  }
  async function open(h) {
    S.sel = h; S.body = null; paint();
    try { S.body = await invoke('mail_read', { email: S.acc.email, preset: S.acc.preset, uid: h.uid }); } catch (e) { return fail(e); }
    paint();
  }

  function setup() {
    const email = el('input', { type: 'email', placeholder: 'seu@email.com', style: 'width:100%', 'aria-label': 'E-mail' });
    const pw = el('input', { type: 'password', placeholder: 'Senha de app (não a senha normal)', style: 'width:100%', 'aria-label': 'Senha de app' });
    const sel = el('select', { 'aria-label': 'Provedor' }, ...S.presets.map((p) => el('option', { value: p.id, text: p.name })));
    return el('div', { class: 'page col', style: 'max-width:420px;margin-top:30px' }, el('h2', { text: 'Courier' }), email, sel, pw,
      el('button', { class: 'btn primary', text: 'Conectar', onclick: async () => {
        try {
          await invoke('mail_save_credentials', { email: email.value.trim(), password: pw.value });
          S.acc = { email: email.value.trim(), preset: sel.value }; pw.value = '';
          try { localStorage.setItem(KEY, JSON.stringify(S.acc)); } catch { /* ok */ }
          inbox();
        } catch (e) { toast(errMsg(e), true); }
      } }),
      el('div', { class: 'muted', text: 'A senha é guardada somente no Cofre (precisa estar desbloqueado). Use uma senha de aplicativo do provedor. A conexão IMAP/SMTP vai direto ao provedor, sem servidor intermediário.' }));
  }

  function composer() {
    const to = el('input', { placeholder: 'Para', style: 'width:100%', 'aria-label': 'Para' });
    const sub = el('input', { placeholder: 'Assunto', style: 'width:100%', 'aria-label': 'Assunto' });
    const txt = el('textarea', { rows: '10', placeholder: 'Mensagem (texto simples)', style: 'width:100%', 'aria-label': 'Mensagem' });
    return el('div', { class: 'page col' }, el('h2', { text: 'Nova mensagem' }), to, sub, txt,
      el('div', { class: 'row', style: 'justify-content:flex-end' },
        el('button', { class: 'btn', text: 'Cancelar', onclick: () => { S.compose = false; paint(); } }),
        el('button', { class: 'btn primary', text: 'Enviar', onclick: async () => {
          if (!to.value.trim()) return toast('Informe o destinatário.', true);
          try { await invoke('mail_send', { email: S.acc.email, preset: S.acc.preset, to: to.value.trim(), subject: sub.value, body: txt.value }); toast('Mensagem enviada.'); S.compose = false; paint(); }
          catch (e) { toast(errMsg(e), true); }
        } })));
  }

  function viewer() {
    if (!S.sel) return el('div', { class: 'empty', style: 'padding:30px;text-align:center', text: 'Selecione uma mensagem.' });
    if (!S.body) return el('div', { class: 'empty', style: 'padding:30px', text: 'Carregando…' });
    // HTML já sanitizado no Rust; ainda assim isolado em iframe sem scripts.
    const f = el('iframe', { sandbox: '', title: 'Mensagem', style: 'width:100%;flex:1;border:0;background:#fff' });
    f.srcdoc = S.body.html;
    return el('div', { style: 'display:flex;flex-direction:column;height:100%' },
      el('div', { style: 'padding:10px' }, el('strong', { text: S.sel.subject || '(sem assunto)' }), el('div', { class: 'muted', text: S.sel.from })),
      S.body.blocked_remote ? el('div', { class: 'muted', style: 'padding:0 10px 6px', text: `${S.body.blocked_remote} imagem(ns) remota(s) bloqueada(s) para proteger sua privacidade.` }) : null, f);
  }

  function paint() {
    clear(box);
    if (!S.acc) return box.append(setup());
    if (S.compose) return box.append(composer());
    box.append(el('div', { style: 'display:flex;flex-direction:column;height:100%' },
      el('div', { class: 'ed-bar' }, el('span', { class: 'muted', text: S.acc.email }), el('div', { class: 'grow' }),
        el('button', { class: 'btn', text: 'Atualizar', onclick: inbox }),
        el('button', { class: 'btn primary', text: 'Escrever', onclick: () => { S.compose = true; paint(); } }),
        el('button', { class: 'btn', text: 'Sair da conta', onclick: () => { S.acc = null; S.list = []; try { localStorage.removeItem(KEY); } catch { /* ok */ } paint(); } })),
      el('div', { style: 'flex:1;display:grid;grid-template-columns:minmax(220px,36%) 1fr;min-height:0' },
        el('div', { style: 'overflow:auto;border-right:1px solid var(--bd)' },
          S.busy ? el('div', { class: 'empty', style: 'padding:20px', text: 'Carregando…' })
            : S.list.length ? S.list.map((h) => el('button', { class: 'list-item', style: 'display:block;width:100%;text-align:left', onclick: () => open(h) },
              el('div', { text: h.subject || '(sem assunto)', style: 'font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }),
              el('div', { class: 'muted', style: 'font-size:11px', text: h.from + ' · ' + h.date })))
              : el('div', { class: 'empty', style: 'padding:20px', text: 'Caixa de entrada vazia.' })),
        viewer())));
  }

  try { S.presets = await invoke('mail_presets'); } catch (e) { toast(errMsg(e), true); }
  paint();
  if (S.acc) inbox();
}
export function unmount() {}
