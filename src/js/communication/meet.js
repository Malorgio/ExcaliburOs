// Chamada (estilo Teams): Atividade, Chat (1:1 e em grupo), Equipes com canais e Chamadas — tudo sobre o canal cifrado
// do Morse (Nostr NIP-17; a chave fica no Cofre). Chamadas de vídeo e de áudio usam salas Jitsi com senha no fragmento
// do link, e o convite vai cifrado na conversa. A chamada roda DENTRO desta janela, num WebView nativo dedicado (meet.rs).
import { invoke } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, ask, overlayHooks } from '../util.js';
import { getAccount } from '../desktop/lock.js';
import * as wm from '../windows/wm.js';

let inst = null;
const short = (npub) => (npub ? npub.slice(0, 10) + '…' + npub.slice(-4) : '');
const initials = (n) => { const p = String(n || '').trim().split(/\s+/).filter(Boolean); return ((p[0]?.[0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() || '?'; };
const hm = (s) => new Date(s * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const when = (s) => { const d = new Date(s * 1000), t = new Date(); return d.toDateString() === t.toDateString() ? hm(s) : d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }) + ' ' + hm(s); };
const rid = () => Math.random().toString(36).slice(2, 12);
const ICON = {
  activity: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  teams: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.3"/><path d="M3 19c.6-3.4 3.2-5 6-5s5.4 1.6 6 5M15 14.3c2.6-.4 4.6 1 5.3 3.7"/>',
  calls: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1"/>',
  video: '<rect x="3" y="6" width="12" height="12" rx="2"/><path d="M15 10l6-3v10l-6-3z"/>',
};
const svg = (d) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = d; return s; }; // SVG estático

export async function mount(root, ctx) {
  const S = { view: 'chat', me: null, msgs: [], people: [], teams: [], dismissed: [], sel: null, room: null, err: '', loading: true, timer: 0, last: '', poll: 0 };
  const box = el('div', { class: 'tm' });
  const stage = el('div', { class: 'meet-stage' }, el('div', { class: 'muted', style: 'padding:20px;text-align:center', text: 'Conectando à sala…' }));
  root.append(box);
  const nameOf = (npub) => (npub === S.me ? (getAccount()?.name || 'Você') : S.people.find((p) => p.npub === npub)?.name || short(npub));

  // ---------- dados
  async function load() {
    try {
      S.me = S.me || await invoke('chat_identity');
      [S.people, S.teams, S.dismissed, S.msgs] = await Promise.all([invoke('people_list'), invoke('teams_list'), invoke('teams_dismissed'), invoke('chat_fetch')]);
      S.people = S.people.filter((p) => p.npub);
      S.err = '';
    } catch (e) { S.err = errMsg(e); if (S.view === 'chat' && !S.room) S.view = 'calls'; }
    S.loading = false;
    if (!box.querySelector('textarea:focus, input:focus')) paint();
  }

  // conversas derivadas das mensagens
  const convKey = (m) => (m.meta.conv ? m.meta.conv : 'dm:' + m.from);
  function conversations() {
    const map = new Map();
    for (const m of S.msgs) {
      const k = convKey(m);
      if (k.startsWith('team:')) continue;
      const c = map.get(k) || { key: k, msgs: [], members: new Set(), subject: '' };
      c.msgs.push(m);
      (m.members.length ? m.members : [m.from, S.me]).forEach((x) => x && c.members.add(x));
      if (m.meta.subject) c.subject = m.meta.subject;
      map.set(k, c);
    }
    return [...map.values()].sort((a, b) => b.msgs[b.msgs.length - 1].at - a.msgs[a.msgs.length - 1].at);
  }
  const convTitle = (c) => c.subject || [...c.members].filter((x) => x !== S.me).map(nameOf).join(', ') || 'Conversa';
  const invites = () => {
    const seen = new Set(), out = [];
    for (const m of [...S.msgs].reverse()) {
      const t = m.meta.team;
      if (!t || m.mine || seen.has(t.id) || S.teams.some((x) => x.id === t.id) || S.dismissed.includes(t.id)) continue;
      seen.add(t.id); out.push(m);
    }
    return out;
  };

  // ---------- enviar
  async function sendTo(members, text, meta) {
    await invoke('chat_send_group', { members, text, meta: { conv: '', subject: '', call: null, team: null, ...meta } });
    await load();
  }
  async function sendText(sel, text) {
    if (sel.kind === 'dm') { await invoke('chat_send', { to: sel.peer, text }); await load(); return; }
    if (sel.kind === 'group') return sendTo(sel.members, text, { conv: sel.conv, subject: sel.subject || '' });
    const team = S.teams.find((t) => t.id === sel.team);
    const ch = team.channels.find((c) => c.id === sel.chan);
    return sendTo(team.members.map((m) => m.npub), text, { conv: `team:${team.id}:${ch.id}`, subject: `${team.name} › ${ch.name}` });
  }
  async function startCall(sel, mode) {
    try {
      const url = await invoke('call_room', { mode });
      const label = mode === 'audio' ? '📞 Chamada de áudio' : '📹 Chamada de vídeo';
      if (sel) {
        const text = `${label} — toque em Entrar para participar.`;
        if (sel.kind === 'dm') await sendTo([sel.peer], text, { call: { url, mode } });
        else if (sel.kind === 'group') await sendTo(sel.members, text, { conv: sel.conv, subject: sel.subject || '', call: { url, mode } });
        else {
          const team = S.teams.find((t) => t.id === sel.team), ch = team.channels.find((c) => c.id === sel.chan);
          await sendTo(team.members.map((m) => m.npub), `${label} no canal ${ch.name} — Reunião agora.`, { conv: `team:${team.id}:${ch.id}`, subject: `${team.name} › ${ch.name}`, call: { url, mode } });
        }
      }
      join(url, sel ? titleOf(sel) : 'Reunião');
    } catch (e) { toast(errMsg(e), true); }
  }
  function titleOf(sel) {
    if (sel.kind === 'dm') return nameOf(sel.peer);
    if (sel.kind === 'group') return sel.subject || [...sel.members].filter((x) => x !== S.me).map(nameOf).join(', ');
    const t = S.teams.find((x) => x.id === sel.team); return `${t?.name} › ${t?.channels.find((c) => c.id === sel.chan)?.name}`;
  }

  // ---------- chamada dentro da janela (mesma lógica de posicionamento das abas da Avalon)
  function sync() {
    clearTimeout(S.timer);
    S.timer = setTimeout(() => {
      if (!S.room) return;
      const top = wm.topVisible();
      const r = stage.getBoundingClientRect();
      let x1 = Math.max(r.left, 0), y1 = Math.max(r.top, 28), x2 = Math.min(r.right, innerWidth), y2 = Math.min(r.bottom, innerHeight);
      const d = document.getElementById('dock').getBoundingClientRect();
      if (!document.body.classList.contains('dock-auto') && x2 > d.left && x1 < d.right && y2 > d.top - 4) y2 = Math.min(y2, d.top - 4);
      const ok = top?.ctx === ctx && !wm.overlayActive() && stage.isConnected && x2 - x1 > 20 && y2 - y1 > 20;
      const key = [x1, y1, x2 - x1, y2 - y1, ok].join();
      if (key === S.last) return;
      S.last = key;
      invoke('meet_set_rect', { x: x1, y: y1, w: Math.max(0, x2 - x1), h: Math.max(0, y2 - y1), visible: ok }).catch(() => {});
    }, 0);
  }
  const onGeo = () => sync();
  wm.bus.addEventListener('geometry', onGeo);
  wm.bus.addEventListener('change', onGeo);
  const ro = new ResizeObserver(sync); ro.observe(stage);
  async function join(url, title) {
    try { S.last = ''; await invoke('meet_open', { url }); S.room = { url, title }; S.view = 'call'; paint(); sync(); } catch (e) { toast(errMsg(e), true); }
  }
  async function leave(askFirst = true) {
    if (askFirst && !(await confirmBox('Sair da chamada? A câmera e o microfone serão desligados.', { ok: 'Sair', danger: false }))) return;
    await invoke('meet_close').catch(() => {});
    S.room = null; S.last = ''; if (S.view === 'call') S.view = 'chat'; paint();
  }

  // ---------- diálogos
  function pickPeople(title, okLabel, { withName = false } = {}) {
    return new Promise((resolve) => {
      const chosen = new Set();
      const name = el('input', { placeholder: 'Nome (opcional)', 'aria-label': 'Nome' });
      const done = (v) => { overlay.remove(); overlayHooks.pop(); resolve(v); };
      const overlay = el('div', { class: 'share-overlay', onclick: (e) => { if (e.target === overlay) done(null); } },
        el('div', { class: 'card col', style: 'width:min(420px, calc(100vw - 32px));max-height:80vh', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
          el('h3', { text: title }),
          withName ? name : null,
          S.people.length ? el('div', { class: 'col', style: 'gap:2px;overflow:auto' }, ...S.people.map((p) => el('label', { class: 'tm-pick' },
            el('input', { type: 'checkbox', onchange: (e) => (e.target.checked ? chosen.add(p.npub) : chosen.delete(p.npub)) }),
            el('span', { class: 'fx-avatar sm', text: initials(p.name) }), el('span', { text: p.name }))))
            : el('div', { class: 'muted', text: 'Nenhum contato com npub no Morse. Adicione a npub das pessoas no Morse primeiro.' }),
          el('div', { class: 'row', style: 'justify-content:flex-end' },
            el('button', { class: 'btn', text: 'Cancelar', onclick: () => done(null) }),
            el('button', { class: 'btn primary', text: okLabel, onclick: () => { if (!chosen.size) return toast('Escolha ao menos uma pessoa.', true); done({ npubs: [...chosen], name: name.value.trim() }); } }))));
      overlayHooks.push(); document.body.append(overlay);
    });
  }
  async function newChat() {
    const r = await pickPeople('Novo chat', 'Iniciar', { withName: true });
    if (!r) return;
    if (r.npubs.length === 1 && !r.name) S.sel = { kind: 'dm', peer: r.npubs[0] };
    else S.sel = { kind: 'group', conv: 'g:' + rid(), members: [S.me, ...r.npubs], subject: r.name };
    S.view = 'chat'; paint();
  }
  async function newTeam() {
    const t = await ask('Nome da equipe'); if (!t?.trim()) return;
    const r = await pickPeople(`Adicionar membros a “${t.trim()}”`, 'Criar equipe');
    if (!r) return;
    try {
      const members = r.npubs.map((npub) => ({ npub, name: nameOf(npub) }));
      const id = await invoke('team_create', { name: t, me: { npub: S.me, name: getAccount()?.name || 'Você' }, members });
      await sendTeamInvite(id, `${getAccount()?.name || 'Alguém'} adicionou você à equipe ${t.trim()}.`);
      S.sel = { kind: 'chan', team: id, chan: 'geral' }; S.view = 'teams';
      toast('Equipe criada; os membros recebem o convite.');
    } catch (e) { toast(errMsg(e), true); }
  }
  async function sendTeamInvite(id, text) {
    S.teams = await invoke('teams_list');
    const t = S.teams.find((x) => x.id === id);
    await sendTo(t.members.map((m) => m.npub), text, { team: { id: t.id, name: t.name, channels: t.channels.map((c) => [c.id, c.name]) } });
  }
  async function newChannel(team) {
    const n = await ask('Nome do canal'); if (!n?.trim()) return;
    try {
      const cid = await invoke('team_channel_create', { team: team.id, name: n });
      await sendTeamInvite(team.id, `Novo canal ${n.trim()} na equipe ${team.name}.`);
      S.sel = { kind: 'chan', team: team.id, chan: cid }; paint();
    } catch (e) { toast(errMsg(e), true); }
  }

  // ---------- partes da tela
  function rail() {
    const b = (id, label, icon, badge) => el('button', { class: 'tm-rail-btn' + (S.view === id ? ' on' : ''), 'aria-label': label, 'aria-current': S.view === id ? 'page' : null, onclick: () => { S.view = id; paint(); } },
      svg(icon), el('span', { text: label }), badge ? el('i', { class: 'tm-badge', text: String(badge) }) : null);
    return el('nav', { class: 'tm-rail', 'aria-label': 'Seções' },
      b('activity', 'Atividade', ICON.activity, invites().length), b('chat', 'Chat', ICON.chat), b('teams', 'Equipes', ICON.teams), b('calls', 'Chamadas', ICON.calls),
      S.room ? el('button', { class: 'tm-rail-btn live', 'aria-label': 'Voltar à chamada', onclick: () => { S.view = 'call'; paint(); } }, svg(ICON.video), el('span', { text: 'Na chamada' })) : null);
  }

  function messageEl(m) {
    const call = m.meta.call;
    return el('div', { class: 'tm-msg' + (m.mine ? ' mine' : '') },
      m.mine ? null : el('span', { class: 'fx-avatar sm', text: initials(nameOf(m.mine ? S.me : m.from)) }),
      el('div', { class: 'tm-bubble' },
        el('div', { class: 'tm-meta' }, el('strong', { text: m.mine ? 'Você' : nameOf(m.from) }), el('span', { text: when(m.at) })),
        el('div', { class: 'tm-text', text: m.text }),
        call ? el('div', { class: 'tm-call' }, svg(call.mode === 'audio' ? ICON.calls : ICON.video),
          el('span', { text: call.mode === 'audio' ? 'Chamada de áudio' : 'Chamada de vídeo' }),
          el('button', { class: 'btn primary', text: 'Entrar', onclick: () => join(call.url, m.meta.subject || nameOf(m.from)) })) : null));
  }

  function thread(sel, msgs, title, sub) {
    const input = el('textarea', { class: 'tm-compose', rows: '1', placeholder: sel.kind === 'chan' ? 'Iniciar uma postagem' : 'Digite uma mensagem', 'aria-label': 'Mensagem' });
    const send = async () => {
      const t = input.value.trim(); if (!t) return;
      input.disabled = true;
      try { await sendText(sel, t); input.value = ''; } catch (e) { toast(errMsg(e), true); }
      input.disabled = false; input.focus();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
    const list = el('div', { class: 'tm-thread', 'aria-live': 'polite' },
      msgs.length ? msgs.map(messageEl) : el('div', { class: 'empty', style: 'text-align:center;padding:30px', text: sel.kind === 'chan' ? 'Nenhuma postagem neste canal ainda.' : 'Diga olá! As mensagens são cifradas de ponta a ponta.' }));
    setTimeout(() => { list.scrollTop = list.scrollHeight; }, 0);
    return el('section', { class: 'tm-main' },
      el('header', { class: 'tm-head' },
        el('div', { class: 'col', style: 'gap:0;min-width:0' }, el('strong', { text: title }), sub ? el('span', { class: 'muted', text: sub }) : null),
        el('div', { class: 'grow' }),
        sel.kind === 'chan' ? el('button', { class: 'btn primary', text: 'Reunir agora', onclick: () => startCall(sel, 'video') }) : null,
        el('button', { class: 'ib tm-hbtn', title: 'Chamada de vídeo', 'aria-label': 'Chamada de vídeo', onclick: () => startCall(sel, 'video') }, svg(ICON.video)),
        el('button', { class: 'ib tm-hbtn', title: 'Chamada de áudio', 'aria-label': 'Chamada de áudio', onclick: () => startCall(sel, 'audio') }, svg(ICON.calls))),
      list,
      el('div', { class: 'tm-composer' }, input, el('button', { class: 'btn primary', text: 'Enviar', onclick: send })),
      el('div', { class: 'muted tm-foot', text: 'Cifrado de ponta a ponta (Nostr NIP-17, biblioteca não auditada). Chamadas usam o Jitsi (meet.jit.si) com senha só no link.' }));
  }

  function chatView() {
    const convs = conversations();
    const list = el('div', { class: 'tm-list' },
      el('div', { class: 'tm-list-head' }, el('strong', { text: 'Chat' }), el('button', { class: 'btn', text: 'Novo chat', onclick: newChat })),
      convs.length ? null : el('div', { class: 'muted', style: 'padding:10px;font-size:12px', text: 'Nenhuma conversa ainda.' }),
      ...convs.map((c) => {
        const last = c.msgs[c.msgs.length - 1];
        const sel = c.key.startsWith('dm:') ? { kind: 'dm', peer: c.key.slice(3) } : { kind: 'group', conv: c.key, members: [...c.members], subject: c.subject };
        const on = S.sel && ((S.sel.kind === 'dm' && sel.kind === 'dm' && S.sel.peer === sel.peer) || (S.sel.conv && S.sel.conv === sel.conv));
        return el('button', { class: 'tm-row' + (on ? ' sel' : ''), onclick: () => { S.sel = sel; paint(); } },
          el('span', { class: 'fx-avatar', text: initials(convTitle(c)) }),
          el('span', { class: 'col', style: 'gap:1px;min-width:0;flex:1' }, el('span', { class: 'row', style: 'justify-content:space-between' }, el('strong', { text: convTitle(c) }), el('span', { class: 'muted', style: 'font-size:11px', text: when(last.at) })),
            el('span', { class: 'muted', text: (last.mine ? 'Você: ' : '') + last.text })));
      }));
    let main;
    if (S.sel?.kind === 'dm') main = thread(S.sel, S.msgs.filter((m) => !m.meta.conv && m.from === S.sel.peer).sort((a, b) => a.at - b.at), nameOf(S.sel.peer), short(S.sel.peer));
    else if (S.sel?.kind === 'group') main = thread(S.sel, S.msgs.filter((m) => m.meta.conv === S.sel.conv).sort((a, b) => a.at - b.at), titleOf(S.sel), [...S.sel.members].map(nameOf).join(', '));
    else main = el('section', { class: 'tm-main tm-empty' }, el('h2', { text: 'Chat' }), el('p', { class: 'muted', text: 'Converse com uma pessoa ou com um grupo e inicie chamadas de vídeo ou de áudio a partir da conversa.' }),
      el('button', { class: 'btn primary', text: 'Novo chat', onclick: newChat }));
    return [list, main];
  }

  function teamsView() {
    const list = el('div', { class: 'tm-list' },
      el('div', { class: 'tm-list-head' }, el('strong', { text: 'Equipes' }), el('button', { class: 'btn', text: 'Criar equipe', onclick: newTeam })),
      ...invites().map((m) => el('div', { class: 'tm-invite' },
        el('strong', { text: m.meta.team.name }), el('span', { class: 'muted', text: `Convite de ${nameOf(m.from)}` }),
        el('div', { class: 'row' },
          el('button', { class: 'btn primary', text: 'Aceitar', onclick: async () => {
            try { await invoke('team_accept', { invite: m.meta.team, from: m.from, members: m.members.map((n) => ({ npub: n, name: nameOf(n) })) }); await load(); S.sel = { kind: 'chan', team: m.meta.team.id, chan: 'geral' }; paint(); } catch (e) { toast(errMsg(e), true); }
          } }),
          el('button', { class: 'btn', text: 'Recusar', onclick: async () => { await invoke('team_dismiss', { team: m.meta.team.id }); await load(); } })))),
      S.teams.length ? null : el('div', { class: 'muted', style: 'padding:10px;font-size:12px', text: 'Você ainda não está em nenhuma equipe.' }),
      ...S.teams.map((t) => el('div', { class: 'tm-team' },
        el('div', { class: 'tm-team-head' }, el('span', { class: 'tm-team-ico', text: initials(t.name) }), el('strong', { class: 'grow', text: t.name }),
          el('button', { class: 'ib', text: '+', title: 'Adicionar canal', 'aria-label': `Adicionar canal em ${t.name}`, onclick: () => newChannel(t) }),
          el('button', { class: 'ib', text: '⋯', title: 'Sair da equipe', 'aria-label': `Sair da equipe ${t.name}`, onclick: async () => { if (await confirmBox(`Sair da equipe “${t.name}” neste computador? As mensagens continuam com os outros membros.`, { ok: 'Sair' })) { await invoke('team_leave', { team: t.id }); S.sel = null; load(); } } })),
        ...t.channels.map((c) => el('button', { class: 'tm-chan' + (S.sel?.kind === 'chan' && S.sel.team === t.id && S.sel.chan === c.id ? ' sel' : ''), text: c.name, onclick: () => { S.sel = { kind: 'chan', team: t.id, chan: c.id }; paint(); } })))));
    let main;
    const t = S.sel?.kind === 'chan' && S.teams.find((x) => x.id === S.sel.team);
    if (t) {
      const ch = t.channels.find((c) => c.id === S.sel.chan) || t.channels[0];
      main = thread({ kind: 'chan', team: t.id, chan: ch.id }, S.msgs.filter((m) => m.meta.conv === `team:${t.id}:${ch.id}`).sort((a, b) => a.at - b.at), ch.name, `${t.name} · ${t.members.length} membro${t.members.length > 1 ? 's' : ''}`);
    } else main = el('section', { class: 'tm-main tm-empty' }, el('h2', { text: 'Equipes' }), el('p', { class: 'muted', text: 'Equipes reúnem pessoas em canais para conversar e se reunir. Os convites chegam cifrados e só entram quando você aceita.' }),
      el('button', { class: 'btn primary', text: 'Criar equipe', onclick: newTeam }));
    return [list, main];
  }

  function callsView() {
    const calls = S.msgs.filter((m) => m.meta.call).sort((a, b) => b.at - a.at);
    const link = el('input', { placeholder: 'Cole um link de meet.jit.si ou vdo.ninja', 'aria-label': 'Link da chamada', style: 'flex:1' });
    return [el('section', { class: 'tm-main', style: 'grid-column: 2 / -1' },
      el('header', { class: 'tm-head' }, el('strong', { text: 'Chamadas' }), el('div', { class: 'grow' }),
        el('button', { class: 'btn', text: 'Reunir agora', onclick: () => startCall(null, 'video') })),
      el('div', { class: 'tm-calls' },
        el('div', { class: 'row' }, link, el('button', { class: 'btn', text: 'Entrar', onclick: () => link.value.trim() && join(link.value.trim(), 'Chamada') })),
        el('h3', { text: 'Histórico' }),
        calls.length ? el('div', { class: 'col', style: 'gap:2px' }, ...calls.map((m) => el('div', { class: 'tm-row static' },
          svg(m.meta.call.mode === 'audio' ? ICON.calls : ICON.video),
          el('span', { class: 'col', style: 'gap:1px;flex:1;min-width:0' }, el('strong', { text: m.meta.subject || (m.mine ? `Você → ${nameOf(m.from)}` : nameOf(m.from)) }),
            el('span', { class: 'muted', text: `${m.meta.call.mode === 'audio' ? 'Áudio' : 'Vídeo'} · ${when(m.at)}` })),
          Date.now() / 1000 - m.at < 86400 ? el('button', { class: 'btn', text: 'Entrar', onclick: () => join(m.meta.call.url, m.meta.subject || nameOf(m.from)) }) : null)))
          : el('div', { class: 'muted', text: 'Nenhuma chamada ainda. Inicie pelo chat, por um canal (Reunir agora) ou aqui.' })))];
  }

  function activityView() {
    const inv = invites();
    const recent = S.msgs.filter((m) => !m.mine).sort((a, b) => b.at - a.at).slice(0, 30);
    return [el('section', { class: 'tm-main', style: 'grid-column: 2 / -1' },
      el('header', { class: 'tm-head' }, el('strong', { text: 'Atividade' })),
      el('div', { class: 'tm-calls' },
        ...inv.map((m) => el('div', { class: 'tm-invite' }, el('strong', { text: `Convite para a equipe ${m.meta.team.name}` }), el('span', { class: 'muted', text: `de ${nameOf(m.from)} · ${when(m.at)}` }),
          el('button', { class: 'btn primary', text: 'Ver em Equipes', onclick: () => { S.view = 'teams'; paint(); } }))),
        recent.length ? el('div', { class: 'col', style: 'gap:2px' }, ...recent.map((m) => el('button', { class: 'tm-row', onclick: () => {
          if (m.meta.conv.startsWith('team:')) { const [, team, chan] = m.meta.conv.split(':'); S.view = 'teams'; S.sel = { kind: 'chan', team, chan }; }
          else if (m.meta.conv) { S.view = 'chat'; S.sel = { kind: 'group', conv: m.meta.conv, members: m.members, subject: m.meta.subject }; }
          else { S.view = 'chat'; S.sel = { kind: 'dm', peer: m.from }; }
          paint();
        } }, el('span', { class: 'fx-avatar sm', text: initials(nameOf(m.from)) }),
        el('span', { class: 'col', style: 'gap:1px;flex:1;min-width:0' }, el('strong', { text: nameOf(m.from) + (m.meta.subject ? ` em ${m.meta.subject}` : '') }), el('span', { class: 'muted', text: m.text })),
        el('span', { class: 'muted', style: 'font-size:11px', text: when(m.at) }))))
          : (inv.length ? null : el('div', { class: 'muted', text: 'Nada novo por aqui.' }))))];
  }

  function callView() {
    return [el('section', { class: 'tm-main', style: 'grid-column: 2 / -1' },
      el('header', { class: 'tm-head' }, el('strong', { text: S.room.title || 'Chamada' }), el('span', { class: 'muted', text: 'em andamento' }), el('div', { class: 'grow' }),
        el('button', { class: 'btn', text: 'Copiar link', onclick: () => invoke('copy_sensitive', { text: S.room.url }).then(() => toast('Link copiado (limpa em 30s).')).catch((e) => toast(errMsg(e), true)) }),
        el('button', { class: 'btn danger', text: 'Sair', onclick: () => leave() })),
      stage)];
  }

  function paint() {
    if (S.loading) { clear(box).append(el('div', { class: 'muted', style: 'padding:30px;text-align:center', text: 'Carregando conversas…' })); return; }
    // sem o Cofre: Chat, Equipes e Atividade explicam o motivo; Chamadas (Reunir agora, entrar por link) funciona sempre
    const locked = () => [el('section', { class: 'tm-main tm-empty', style: 'grid-column: 2 / -1' }, el('h2', { text: 'Conversas indisponíveis' }), el('div', { class: 'muted', text: S.err }),
      el('div', { class: 'muted', text: 'Chat, equipes e convites usam a identidade do Morse guardada no Cofre. Crie ou desbloqueie o Cofre e tente de novo. Reuniões por link continuam em Chamadas.' }),
      el('div', { class: 'row' }, el('button', { class: 'btn', text: 'Abrir o Cofre', onclick: () => wm.open('vault') }), el('button', { class: 'btn primary', text: 'Tentar de novo', onclick: () => { S.loading = true; paint(); load(); } })))];
    const parts = S.view === 'call' && S.room ? callView() : S.view === 'calls' ? callsView() : S.err ? locked() : S.view === 'teams' ? teamsView() : S.view === 'activity' ? activityView() : chatView();
    clear(box).append(rail(), ...parts);
    ctx.win.setTitle(S.room ? 'em chamada' : '');
    if (S.room) sync();
  }

  inst = {
    ctx,
    cleanup: async () => {
      clearInterval(S.poll);
      wm.bus.removeEventListener('geometry', onGeo); wm.bus.removeEventListener('change', onGeo);
      ro.disconnect(); clearTimeout(S.timer);
      await invoke('meet_close').catch(() => {}); // fechar a janela encerra a chamada
    },
  };
  paint();
  await load();
  S.poll = setInterval(load, 20000);
}

export async function unmount(ctx) { if (inst && ctx && inst.ctx !== ctx) return; const i = inst; inst = null; await i?.cleanup(); }
