// Morse: agenda de contatos (nome, telefone, e-mail, npub) que abre a conversa no mensageiro que a pessoa usa
// (WhatsApp, Telegram, Signal, Mensagens, telefone, FaceTime, Courier) e, para quem tem npub, o canal cifrado próprio
// (Nostr NIP-17, não auditado; a chave fica no Cofre). Ver src-tauri/src/morse.rs.
// WhatsApp e Telegram abrem DENTRO do Morse (cliente web oficial num WebView com sessão própria, messengers.rs):
// a barra do topo troca entre Morse, WhatsApp, Telegram e Signal com um clique (⌘1…⌘4). Signal não tem versão
// web: o botão abre o Signal Desktop oficial.
import { invoke, listen } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, overlayHooks, encolhivel } from '../util.js';
import { getAccount } from '../desktop/lock.js';
import * as wm from '../windows/wm.js';

let timer = null, inst = null;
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

const TABS = [['morse', 'Morse'], ['whatsapp', 'WhatsApp'], ['telegram', 'Telegram'], ['signal', 'Signal']];
const TAB_ICON = {
  morse: '<path d="M12 4.5c4.4 0 8 3 8 6.8s-3.6 6.8-8 6.8c-1 0-2-.15-2.9-.45L4.5 19.5l1.2-3.6C4.6 14.7 4 13.1 4 11.3 4 7.5 7.6 4.5 12 4.5z"/>',
  whatsapp: '<path d="M4.5 19.5l1.1-3.6A8 8 0 1 1 8.6 19z"/><path d="M9.2 8.6c.2 2.9 3.3 5.9 6 6.1l1.1-1.4-1.9-.9-.8.8c-1-.4-2.3-1.7-2.7-2.7l.8-.8-.9-1.9z"/>',
  telegram: '<path d="M20.5 4.5l-17 6.6 5.2 1.9 2 6 3-3.6 4.6 3.4z"/><path d="M8.7 13l8.3-5.6"/>',
  signal: '<circle cx="12" cy="12" r="7.5"/><path d="M5.5 18.5l-1 2.5 2.7-.8"/>',
};
const tabSvg = (d) => { const v = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); v.setAttribute('viewBox', '0 0 24 24'); v.setAttribute('aria-hidden', 'true'); v.innerHTML = d; return v; }; // SVG estático

export async function mount(root, ctx) {
  const S = { me: null, msgs: [], people: [], sel: null, peer: null, chatErr: '', q: '', tab: 'morse', unread: {}, last: '', t: 0 };
  const bar = el('div', { class: 'morse-switch', role: 'tablist', 'aria-label': 'Mensageiros' });
  const box = el('div', { class: 'morse' });
  const stage = el('div', { class: 'morse-stage' }, el('div', { class: 'muted morse-stage-msg', text: 'Abrindo…' }));
  const frame = el('div', { class: 'morse-frame' }, bar, box);
  root.append(frame);

  // ---------- troca de mensageiro (1 clique)
  function paintBar() {
    clear(bar).append(...TABS.map(([id, name], i) => el('button', {
      class: 'morse-tab' + (S.tab === id ? ' on' : ''), role: 'tab', 'aria-selected': String(S.tab === id), title: `${name} (⌘${i + 1})` + (id === 'signal' ? ' — abre o Signal Desktop' : ''),
      onclick: () => switchTo(id),
    }, tabSvg(TAB_ICON[id]), el('span', { text: name }), S.unread[id] ? el('i', { class: 'morse-badge', text: S.unread[id] > 99 ? '99+' : String(S.unread[id]) }) : null,
      id === 'signal' ? el('span', { class: 'morse-ext', 'aria-hidden': 'true', text: '↗' }) : null)),
    el('div', { class: 'grow' }),
    S.tab === 'whatsapp' || S.tab === 'telegram' ? el('button', { class: 'btn morse-out', text: 'Sair desta conta…', onclick: async () => {
      const n = S.tab === 'whatsapp' ? 'WhatsApp' : 'Telegram';
      if (!(await confirmBox(`Sair do ${n} neste computador? Os dados do ${n} guardados aqui são apagados e o QR code será pedido de novo. Suas conversas continuam no celular.`, { ok: 'Sair' }))) return;
      try { await invoke('messenger_logout', { service: S.tab }); S.unread[S.tab] = 0; switchTo('morse'); toast(`Saiu do ${n} neste computador.`); } catch (e) { toast(errMsg(e), true); }
    } }) : '');
  }
  async function switchTo(id, phone, text) {
    if (id === 'signal') {
      try { await invoke('messenger_native', { service: 'signal' }); }
      catch { toast('O Signal Desktop não está instalado. Abrindo a página oficial para baixar.'); ctx?.navigate?.('https://signal.org/download/'); }
      return;
    }
    S.tab = id; S.last = '';
    paintBar();
    if (id === 'morse') { sync(); paint(); return; }
    clear(box).append(stage);
    sync();
    try { await invoke('messenger_open', { service: id, phone: phone || null, text: text || null }); } catch (e) { toast(errMsg(e), true); }
    sync(); requestAnimationFrame(() => requestAnimationFrame(sync)); // de novo depois do layout (como na Tavola)
  }
  // posiciona o WebView do mensageiro sobre a área do Morse (mesma lógica da Tavola)
  function sync() {
    clearTimeout(S.t);
    S.t = setTimeout(() => {
      const on = S.tab === 'whatsapp' || S.tab === 'telegram';
      const r = stage.getBoundingClientRect();
      let x1 = Math.max(r.left, 0), y1 = Math.max(r.top, 28), x2 = Math.min(r.right, innerWidth), y2 = Math.min(r.bottom, innerHeight);
      const d = document.getElementById('dock').getBoundingClientRect();
      if (!document.body.classList.contains('dock-auto') && x2 > d.left && x1 < d.right && y2 > d.top - 4) y2 = Math.min(y2, d.top - 4);
      const ok = on && wm.topVisible()?.ctx === ctx && !wm.overlayActive() && stage.isConnected && x2 - x1 > 20 && y2 - y1 > 20;
      const key = [x1, y1, x2 - x1, y2 - y1, ok].join();
      if (key === S.last) return;
      S.last = key;
      invoke('messenger_set_rect', { x: x1, y: y1, w: Math.max(0, x2 - x1), h: Math.max(0, y2 - y1), visible: ok }).catch(() => {});
    }, 0);
  }
  const onGeo = () => sync();
  wm.bus.addEventListener('geometry', onGeo);
  wm.bus.addEventListener('change', onGeo);
  const ro = new ResizeObserver(sync); ro.observe(stage);
  paintBar();
  const unUnread = await listen('messenger-unread', (e) => { S.unread[e.payload.service] = e.payload.count; paintBar(); }).catch(() => null);
  const unLink = await listen('messenger-link', (e) => { if (e.payload?.url) ctx?.navigate?.(e.payload.url); }).catch(() => null);
  const keys = (e) => {
    if (!e.metaKey || e.shiftKey || e.altKey || wm.topVisible()?.ctx !== ctx) return;
    const i = ['1', '2', '3', '4'].indexOf(e.key);
    if (i >= 0) { e.preventDefault(); switchTo(TABS[i][0]); }
  };
  addEventListener('keydown', keys, true);
  // pedido de outro app (ex.: Nova): abrir um mensageiro já na conversa, com o texto pronto
  const handle = (p) => { if (p?.messenger) switchTo(p.messenger, p.phone, p.text); };
  inst = { ctx, handle, cleanup: () => { removeEventListener('keydown', keys, true); wm.bus.removeEventListener('geometry', onGeo); wm.bus.removeEventListener('change', onGeo); ro.disconnect(); unUnread?.(); unLink?.(); invoke('messenger_close_all').catch(() => {}); } };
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
    if (svc === 'whatsapp' || svc === 'telegram') return switchTo(svc, p.phone); // dentro do Morse, com a conversa aberta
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
    return encolhivel(el('nav', { class: 'morse-side', 'aria-label': 'Contatos' },
      el('div', { class: 'row' }, search, el('button', { class: 'btn primary', text: '+', title: 'Novo contato', 'aria-label': 'Novo contato', onclick: () => editPerson() })),
      people.length ? el('div', { class: 'col', style: 'gap:2px' }, ...people.map((p) => row(p.id, p.name, fmtPhone(p.phone) || p.email || (p.npub ? 'Morse (npub)' : ''), () => { S.sel = p.id; S.peer = null; paint(); }, S.sel === p.id)))
        : el('div', { class: 'muted', style: 'padding:10px;font-size:12px', text: S.q ? 'Ninguém encontrado.' : 'Nenhum contato ainda. Use + para adicionar.' }),
      others.length ? el('div', { class: 'fx-sub', style: 'padding:10px 6px 2px', text: 'Mensagens de quem não está na agenda' }) : null,
      ...others.map((npub) => row(npub, short(npub), 'npub fora da agenda', () => { S.sel = null; S.peer = npub; paint(); }, S.peer === npub))), 'morse', 'os contatos', { icones: true });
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
          el('span', { class: 'muted', style: 'font-size:12px', text: S.me ? `npub: ${short(S.me)}` : 'npub: disponível com a Cofre desbloqueado' }),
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
      el('p', { class: 'muted', style: 'font-size:11px', text: 'WhatsApp e Telegram abrem aqui dentro, na sua conta (o cliente web oficial; entre uma vez pelo QR code). Signal, Mensagens, FaceTime e telefone abrem o app do Mac. O Excalibur não lê nem guarda essas mensagens.' }),
      p.notes ? el('div', { class: 'card', style: 'white-space:pre-wrap', text: p.notes }) : null,
      el('h3', { text: 'Conversa cifrada pelo Morse' }),
      p.npub ? chat(p.npub, p.name) : el('div', { class: 'muted', text: 'Para conversar cifrado pelo Morse, adicione a npub deste contato (Editar).' }));
  }

  function paint() {
    if (S.tab !== 'morse') return; // a área está com o mensageiro
    clear(box).append(sidebar(), detail());
  }

  paintBar();
  await load();
  handle(ctx?.payload);
  timer = setInterval(async () => { await loadChat(); if (!box.querySelector('input:focus, textarea:focus')) paint(); }, 60000);
}
export function onOpen(opts) { inst?.handle(opts?.payload); }
export function unmount(ctx) { if (inst && ctx && inst.ctx !== ctx) return; clearInterval(timer); timer = null; inst?.cleanup(); inst = null; }
