// Morse: mensagens privadas via Nostr (NIP-17). Não auditado; a chave fica no Cofre.
// Agenda de contatos (nome ↔ npub) no SQLite local; mensagens enviadas também ficam guardadas localmente.
import { invoke } from '../api.js';
import { el, clear, toast, errMsg, ask, confirmBox } from '../util.js';
import { getAccount } from '../desktop/lock.js';

let timer = null;
const short = (npub) => (npub ? npub.slice(0, 12) + '…' + npub.slice(-6) : '');

export async function mount(root) {
  const S = { me: null, msgs: [], contacts: [], peer: '', err: '' };
  const box = el('div', { style: 'height:100%;display:flex;flex-direction:column' });
  root.append(box);
  const nameOf = (npub) => S.contacts.find((c) => c.npub === npub)?.name;

  async function load() {
    try {
      S.me = S.me || await invoke('chat_identity');
      S.contacts = await invoke('contacts_list');
      S.msgs = await invoke('chat_fetch');
      S.err = '';
    } catch (e) { S.err = errMsg(e); }
    paint();
  }

  async function editContact(npub, current) {
    const key = npub || (await ask('Chave pública (npub1…) do contato'))?.trim();
    if (!key) return;
    const name = (await ask('Nome do contato', { value: current || '' }))?.trim();
    if (!name) return;
    try { await invoke('contact_save', { npub: key, name }); toast('Contato salvo.'); S.peer = key; S.contacts = await invoke('contacts_list'); paint(); }
    catch (e) { toast(errMsg(e), true); }
  }

  async function removeContact(c) {
    if (!(await confirmBox(`Excluir “${c.name}” da agenda? As mensagens continuam visíveis pelo npub.`, { ok: 'Excluir' }))) return;
    try { await invoke('contact_delete', { npub: c.npub }); S.contacts = await invoke('contacts_list'); paint(); } catch (e) { toast(errMsg(e), true); }
  }

  function sidebar() {
    const known = new Set(S.contacts.map((c) => c.npub));
    const others = [...new Set(S.msgs.map((m) => m.from))].filter((p) => p && !known.has(p));
    const item = (npub, title, sub) => el('button', { class: 'list-item' + (S.peer === npub ? ' sel' : ''), style: 'display:block;width:100%;text-align:left',
      'aria-current': S.peer === npub ? 'true' : null, onclick: () => { S.peer = npub; paint(); } },
    el('div', { text: title, style: 'font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }),
    sub ? el('div', { class: 'muted', style: 'font-size:11px', text: sub }) : null);
    return el('nav', { class: 'mail-folders', 'aria-label': 'Contatos', style: 'width:230px' },
      el('button', { class: 'btn primary', style: 'margin-bottom:6px', text: '+ Novo contato', onclick: () => editContact() }),
      S.contacts.length ? S.contacts.map((c) => item(c.npub, c.name, short(c.npub))) : el('div', { class: 'muted', style: 'padding:8px;font-size:12px', text: 'Nenhum contato ainda.' }),
      others.length ? el('div', { class: 'muted', style: 'padding:10px 8px 4px;font-size:11px', text: 'OUTRAS CONVERSAS' }) : null,
      ...others.map((p) => item(p, short(p), 'sem nome na agenda')));
  }

  function conversation() {
    if (!S.peer) {
      const key = el('input', { placeholder: 'npub1… para começar uma conversa', style: 'width:100%', 'aria-label': 'npub do destinatário' });
      return el('div', { class: 'page col', style: 'max-width:460px;margin-top:30px' },
        el('h2', { text: 'Morse' }),
        el('div', { class: 'muted', text: 'Escolha um contato à esquerda ou cole a chave pública (npub) de alguém.' }),
        key, el('button', { class: 'btn primary', text: 'Abrir conversa', onclick: () => { if (key.value.trim()) { S.peer = key.value.trim(); paint(); } } }));
    }
    const contact = S.contacts.find((c) => c.npub === S.peer);
    const list = S.msgs.filter((m) => m.from === S.peer).sort((a, b) => a.at - b.at);
    const input = el('input', { placeholder: 'Mensagem', style: 'flex:1', 'aria-label': 'Mensagem' });
    const send = async () => {
      if (!input.value.trim()) return;
      try { await invoke('chat_send', { to: S.peer, text: input.value }); input.value = ''; await load(); }
      catch (e) { toast(errMsg(e), true); }
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && send());
    const view = el('div', { style: 'flex:1;overflow:auto;padding:10px', 'aria-live': 'polite' },
      list.length ? list.map((m) => el('div', { class: 'chat-msg' + (m.mine ? ' mine' : '') },
        el('div', { text: m.text }),
        el('div', { class: 'muted', style: 'font-size:11px', text: (m.mine ? 'você' : (contact?.name || short(m.from))) + ' · ' + new Date(m.at * 1000).toLocaleString('pt-BR') })))
        : el('div', { class: 'empty', style: 'text-align:center;padding:30px', text: 'Nenhuma mensagem com este contato ainda.' }));
    setTimeout(() => { view.scrollTop = view.scrollHeight; }, 0);
    return el('div', { style: 'flex:1;display:flex;flex-direction:column;min-width:0' },
      el('div', { class: 'ed-bar' },
        el('strong', { text: contact?.name || 'Sem nome' }), el('code', { class: 'muted', text: short(S.peer), title: S.peer }),
        el('div', { class: 'grow' }),
        el('button', { class: 'btn', text: contact ? 'Renomear' : 'Salvar contato', onclick: () => editContact(S.peer, contact?.name) }),
        contact ? el('button', { class: 'btn', text: 'Excluir contato', onclick: () => removeContact(contact) }) : null),
      view,
      el('div', { class: 'row', style: 'padding:10px;border-top:1px solid var(--bd)' }, input, el('button', { class: 'btn primary', text: 'Enviar', onclick: send })));
  }

  function paint() {
    clear(box);
    if (S.err) {
      box.append(el('div', { class: 'page col', style: 'max-width:440px;margin-top:30px' }, el('h2', { text: 'Morse' }),
        el('div', { class: 'muted', text: S.err }),
        el('div', { class: 'muted', text: 'O chat usa a chave guardada no Cofre. Crie/desbloqueie o Cofre e tente de novo.' }),
        el('button', { class: 'btn primary', text: 'Tentar de novo', onclick: load })));
      return;
    }
    box.append(
      el('div', { class: 'ed-bar' }, el('span', { class: 'muted', text: 'Sua identidade:' }),
        getAccount()?.name ? el('strong', { text: getAccount().name }) : null,
        getAccount()?.phone ? el('span', { class: 'muted', text: getAccount().phone, title: 'Seu número (Ajustes › Conta)' }) : null,
        el('code', { text: short(S.me) || '…', title: S.me || '' }),
        el('div', { class: 'grow' }),
        el('button', { class: 'btn', text: 'Copiar meu npub', onclick: () => S.me && navigator.clipboard.writeText(S.me).then(() => toast('npub copiada (é pública).')) }),
        el('button', { class: 'btn', text: 'Atualizar', onclick: load })),
      el('div', { style: 'flex:1;display:flex;min-height:0' }, sidebar(), conversation()),
      el('div', { class: 'muted', style: 'font-size:11px;padding:0 10px 8px', text: 'Mensagens cifradas com NIP-17 (gift wrap) via relays Nostr. Implementação baseada em biblioteca não auditada; metadados (relay, horário) podem ser observáveis. Não é anônimo. A agenda e a cópia das mensagens enviadas ficam só neste computador.' }));
  }

  await load();
  timer = setInterval(load, 60000);
}
export function unmount() { clearInterval(timer); timer = null; }
