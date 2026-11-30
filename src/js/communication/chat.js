// Morse: agenda de contatos (nome, telefone, e-mail, npub) que abre a conversa no mensageiro que a pessoa usa
// (WhatsApp, Telegram, Signal, Mensagens, telefone, FaceTime, Courier) e, para quem tem npub, o canal cifrado próprio
// (Nostr NIP-17, não auditado; a chave fica no Cofre). Ver src-tauri/src/morse.rs.
import { invoke } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, overlayHooks } from '../util.js';
import { getAccount } from '../desktop/lock.js';
import * as wm from '../windows/wm.js';

let timer = null;
const short = (npub) => (npub ? npub.slice(0, 12) + '…' + npub.slice(-6) : '');
const initials = (n) => { const p = String(n || '').trim().split(/\s+/).filter(Boolean); return ((p[0]?.[0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() || '?'; };
/** +5511987654321 → +55 11 98765-4321 (Brasil); outros países ficam como vieram. */
export const fmtPhone = (p) => {
  const m = /^\+55(\d{2})(\d{4,5})(\d{4})$/.exec(p || '');
  return m ? `+55 ${m[1]} ${m[2]}-${m[3]}` : p || '';
};
const SERVICES = [
  ['whatsapp', 'WhatsApp', 'phone'], ['telegram', 'Telegram', 'phone'], ['signal', 'Signal', 'phone'],
  ['sms', 'Mensagens', 'phone'], ['tel', 'Ligar', 'phone'], ['facetime', 'FaceTime', 'phone'], ['mail', 'E-mail', 'email'],
];

export async function mount(root) {
  const S = { me: null, msgs: [], people: [], sel: null, peer: null, chatErr: '', q: '' };
  const box = el('div', { class: 'morse' });
  root.append(box);
  const nameOf = (npub) => S.people.find((c) => c.npub === npub)?.name;

  async function loadPeople() { try { S.people = await invoke('people_list'); } catch (e) { toast(errMsg(e), true); } }
  async function loadChat() {
    try {
      S.me = S.me || await invoke('chat_identity');
      S.msgs = await invoke('chat_fetch');
      S.chatErr = '';
    } catch (e) { S.chatErr = errMsg(e); }
  }
  async function load() { await Promise.all([loadPeople(), loadChat()]); paint(); }

  // ---------- ficha do contato (criar/editar)
  function editPerson(p = {}) {
    const f = (label, key, attrs = {}) => {
      const i = el(key === 'notes' ? 'textarea' : 'input', { 'aria-label': label, ...attrs });
      i.value = p[key] || '';
      inputs[key] = i;
      return el('label', { class: 'col' }, el('span', { class: 'muted', style: 'font-size:12px', text: label }), i);
    };
    const inputs = {};
    const done = () => { overlay.remove(); overlayHooks.pop(); };
    const save = async () => {
      const person = { id: p.id || 0, ...Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value])) };
      try { const id = await invoke('person_save', { person }); done(); await loadPeople(); S.sel = id; paint(); toast('Contato salvo.'); }
      catch (e) { toast(errMsg(e), true); }
    };
    const overlay = el('div', { class: 'share-overlay', onclick: (e) => { if (e.target === overlay) done(); } },
      el('div', { class: 'card col', style: 'width:min(420px, calc(100vw - 32px))', role: 'dialog', 'aria-modal': 'true', 'aria-label': p.id ? 'Editar contato' : 'Novo contato' },
        el('h3', { text: p.id ? 'Editar contato' : 'Novo contato' }),
        f('Nome', 'name', { maxlength: '80', autocomplete: 'off' }),
        f('Telefone (com DDD)', 'phone', { type: 'tel', placeholder: '+55 11 98765-4321' }),
        f('E-mail', 'email', { type: 'email' }),
        f('Chave pública Nostr (npub1…, opcional)', 'npub', { placeholder: 'para conversar cifrado pelo Morse', spellcheck: 'false' }),
        f('Observações', 'notes', { rows: '2' }),
        el('div', { class: 'muted', style: 'font-size:11px', text: 'Fica só neste computador. Informe ao menos telefone, e-mail ou npub.' }),
        el('div', { class: 'row', style: 'justify-content:flex-end' }, el('button', { class: 'btn', text: 'Cancelar', onclick: done }), el('button', { class: 'btn primary', text: 'Salvar', onclick: save }))));
    overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(); if (e.key === 'Enter' && e.target.tagName === 'INPUT') save(); });
    overlayHooks.push();
    document.body.append(overlay);
    inputs.name.focus();
  }

  async function removePerson(p) {
    if (!(await confirmBox(`Excluir “${p.name}” da agenda? Mensagens cifradas já trocadas continuam visíveis pela npub.`, { ok: 'Excluir' }))) return;
    try { await invoke('person_delete', { id: p.id }); S.sel = null; await loadPeople(); paint(); } catch (e) { toast(errMsg(e), true); }
  }

  async function openService(svc, p) {
    if (svc === 'mail') { wm.open('mail', { payload: { compose: { to: p.email, subject: '', body: '' } } }); return; }
    try {
      const how = await invoke('morse_open', { service: svc, phone: p.phone });
      if (how === 'web') toast('O app não está instalado: abri o site oficial do serviço com o número.');
    } catch (e) { toast(errMsg(e), true); }
  }

  // ---------- lista
  function sidebar() {
    const q = S.q.trim().toLowerCase();
    const people = S.people.filter((p) => !q || `${p.name} ${p.phone} ${p.email}`.toLowerCase().includes(q) || p.phone.replace(/\D/g, '').includes(q.replace(/\D/g, '') || '#'));
    const known = new Set(S.people.map((c) => c.npub).filter(Boolean));
    const others = [...new Set(S.msgs.map((m) => m.from))].filter((x) => x && !known.has(x));
    const search = el('input', { type: 'search', placeholder: 'Buscar contato', value: S.q, 'aria-label': 'Buscar contato',
      oninput: (e) => { S.q = e.target.value; paint(); const i = box.querySelector('.morse-side input'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); } });
    const row = (key, title, sub, onclick, sel) => el('button', { class: 'morse-row' + (sel ? ' sel' : ''), 'aria-current': sel ? 'true' : null, onclick },
      el('span', { class: 'fx-avatar', text: initials(title) }),
      el('span', { class: 'col', style: 'gap:1px;min-width:0' }, el('strong', { text: title }), sub ? el('span', { class: 'muted', text: sub }) : null));
    return el('nav', { class: 'morse-side', 'aria-label': 'Contatos' },
      el('div', { class: 'row' }, search, el('button', { class: 'btn primary', text: '+', title: 'Novo contato', 'aria-label': 'Novo contato', onclick: () => editPerson() })),
      people.length ? el('div', { class: 'col', style: 'gap:2px' }, ...people.map((p) => row(p.id, p.name, fmtPhone(p.phone) || p.email || (p.npub ? 'Morse (npub)' : ''), () => { S.sel = p.id; S.peer = null; paint(); }, S.sel === p.id)))
        : el('div', { class: 'muted', style: 'padding:10px;font-size:12px', text: S.q ? 'Ninguém encontrado.' : 'Nenhum contato ainda. Use + para adicionar.' }),
      others.length ? el('div', { class: 'fx-sub', style: 'padding:10px 6px 2px', text: 'Mensagens de quem não está na agenda' }) : null,
      ...others.map((npub) => row(npub, short(npub), 'npub fora da agenda', () => { S.sel = null; S.peer = npub; paint(); }, S.peer === npub)));
  }

  // ---------- conversa cifrada (Nostr)
  function chat(npub, name) {
    if (S.chatErr) return el('div', { class: 'card col' }, el('strong', { text: 'Conversa cifrada indisponível' }), el('div', { class: 'muted', text: S.chatErr }),
      el('div', { class: 'muted', style: 'font-size:12px', text: 'O Morse usa a chave guardada no Cofre. Crie ou desbloqueie o Cofre e tente de novo.' }),
      el('div', { class: 'row' }, el('button', { class: 'btn', text: 'Abrir o Cofre', onclick: () => wm.open('vault') }), el('button', { class: 'btn primary', text: 'Tentar de novo', onclick: load })));
    const list = S.msgs.filter((m) => m.from === npub).sort((a, b) => a.at - b.at);
    const input = el('input', { placeholder: 'Mensagem cifrada', style: 'flex:1', 'aria-label': 'Mensagem' });
    const send = async () => {
      if (!input.value.trim()) return;
      try { await invoke('chat_send', { to: npub, text: input.value }); input.value = ''; await loadChat(); paint(); }
      catch (e) { toast(errMsg(e), true); }
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && send());
    const view = el('div', { class: 'morse-msgs', 'aria-live': 'polite' },
      list.length ? list.map((m) => el('div', { class: 'chat-msg' + (m.mine ? ' mine' : '') },
        el('div', { text: m.text }),
        el('div', { class: 'muted', style: 'font-size:11px', text: (m.mine ? 'você' : (name || short(m.from))) + ' · ' + new Date(m.at * 1000).toLocaleString('pt-BR') })))
        : el('div', { class: 'empty', style: 'text-align:center;padding:20px', text: 'Nenhuma mensagem cifrada com este contato ainda.' }));
    setTimeout(() => { view.scrollTop = view.scrollHeight; }, 0);
    return el('div', { class: 'morse-chat' }, view, el('div', { class: 'row', style: 'padding:8px 0 0' }, input, el('button', { class: 'btn primary', text: 'Enviar', onclick: send })),
      el('div', { class: 'muted', style: 'font-size:11px', text: 'Cifrado de ponta a ponta com NIP-17 (gift wrap) via relays Nostr. Biblioteca não auditada; horários e relays podem ser observáveis. Não é anônimo.' }));
  }

  // ---------- ficha
  function detail() {
    const p = S.people.find((x) => x.id === S.sel);
    if (S.peer && !p) {
      return el('div', { class: 'morse-detail' },
        el('div', { class: 'morse-hero' }, el('span', { class: 'fx-avatar lg', text: '?' }), el('div', { class: 'col' }, el('h2', { text: short(S.peer) }),
          el('button', { class: 'btn', text: 'Salvar na agenda', onclick: () => editPerson({ npub: S.peer }) }))),
        chat(S.peer, ''));
    }
    if (!p) {
      const a = getAccount();
      return el('div', { class: 'morse-detail empty-state' },
        el('h2', { text: 'Morse' }),
        el('p', { class: 'muted', text: 'Seus contatos em um lugar só. Cada contato abre a conversa no app que a pessoa usa — WhatsApp, Telegram, Signal, Mensagens, telefone ou e-mail — ou no canal cifrado do Morse, se tiver npub.' }),
        el('div', { class: 'card col', style: 'gap:4px' }, el('strong', { text: 'Você' }),
          el('span', { text: [a?.name, fmtPhone(a?.phone)].filter(Boolean).join(' · ') || 'Preencha nome e telefone em Ajustes › Conta.' }),
          el('span', { class: 'muted', style: 'font-size:12px', text: S.me ? `npub: ${short(S.me)}` : 'npub: disponível com o Cofre desbloqueado' }),
          el('div', { class: 'row' },
            S.me ? el('button', { class: 'btn', text: 'Copiar minha npub', onclick: () => navigator.clipboard.writeText(S.me).then(() => toast('npub copiada (é pública).')) }) : null,
            el('button', { class: 'btn', text: 'Editar Conta', onclick: () => wm.open('settings') }))),
        el('button', { class: 'btn primary', text: 'Novo contato', onclick: () => editPerson() }));
    }
    const avail = (need) => (need === 'phone' ? !!p.phone : !!p.email);
    return el('div', { class: 'morse-detail' },
      el('div', { class: 'morse-hero' },
        el('span', { class: 'fx-avatar lg', text: initials(p.name) }),
        el('div', { class: 'col', style: 'gap:2px;min-width:0' }, el('h2', { text: p.name }),
          p.phone ? el('span', { text: fmtPhone(p.phone) }) : null, p.email ? el('span', { class: 'muted', text: p.email }) : null,
          p.npub ? el('code', { class: 'muted', text: short(p.npub), title: p.npub }) : null),
        el('div', { class: 'grow' }),
        el('button', { class: 'btn', text: 'Editar', onclick: () => editPerson(p) }),
        el('button', { class: 'btn', text: 'Excluir', onclick: () => removePerson(p) })),
      el('div', { class: 'morse-apps', role: 'group', 'aria-label': 'Abrir conversa em' },
        ...SERVICES.map(([id, label, need]) => el('button', { class: 'morse-app', 'data-svc': id, disabled: !avail(need), title: avail(need) ? `Abrir ${label}` : (need === 'phone' ? 'Contato sem telefone' : 'Contato sem e-mail'),
          onclick: () => openService(id, p) }, el('span', { class: 'morse-app-ico', text: label[0] }), el('span', { text: label })))),
      el('p', { class: 'muted', style: 'font-size:11px', text: 'Os botões abrem o app oficial de cada serviço (ou o site dele, se o app não estiver instalado). A conversa acontece nesses apps: o Excalibur não lê nem guarda essas mensagens.' }),
      p.notes ? el('div', { class: 'card', style: 'white-space:pre-wrap', text: p.notes }) : null,
      el('h3', { text: 'Conversa cifrada pelo Morse' }),
      p.npub ? chat(p.npub, p.name) : el('div', { class: 'muted', text: 'Para conversar cifrado pelo Morse, adicione a npub deste contato (Editar).' }));
  }

  function paint() {
    clear(box).append(sidebar(), detail());
  }

  await load();
  timer = setInterval(async () => { await loadChat(); if (!box.querySelector('input:focus, textarea:focus')) paint(); }, 60000);
}
export function unmount() { clearInterval(timer); timer = null; }
