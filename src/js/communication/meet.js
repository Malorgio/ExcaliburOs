// Tavola (estilo Teams): Atividade, Chat (1:1 e em grupo), Equipes com canais e Chamadas — tudo sobre o canal cifrado
// Nostr (NIP-17; a chave fica no Cofre). As chamadas são da própria Tavola: WebRTC ponto a ponto (tavola-rtc.js),
// com convite e sinalização cifrados pelo canal Nostr — sem Jitsi nem outro serviço. Links de Teams, Meet e Zoom abrem o
// cliente web do serviço dentro desta janela, num WebView nativo dedicado (meet.rs).
import { invoke, listen } from '../api.js';
import { TavolaCall } from './tavola-rtc.js';
import { parseCallUrl, iceServers, fmtDuration } from './tavola-core.js';
import { usarCss, el, clear, toast, errMsg, confirmBox, ask, overlayHooks } from '../util.js';
usarCss('sob-demanda/lateral'); // trilha lateral no padrão comum (decisão #181)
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
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  micOff: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M4 4l16 16"/>',
  camOff: '<rect x="3" y="6" width="12" height="12" rx="2"/><path d="M15 10l6-3v10l-6-3zM3 4l17 17"/>',
  screen: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4M12 13V7M9 9.5l3-3 3 3"/>',
  hang: '<path d="M3 14.5c5-4.7 13-4.7 18 0l-2.3 2.3-3.2-1.6V12.6a10.6 10.6 0 0 0-7 0v2.6l-3.2 1.6z"/>',
};
const svg = (d) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = d; return s; }; // SVG estático

export async function mount(root, ctx) {
  const S = { view: 'chat', me: null, msgs: [], people: [], teams: [], dismissed: [], sel: null, room: null, call: null, ring: null, stun: '', err: '', loading: true, timer: 0, last: '', poll: 0, tick: 0, unlive: null };
  const box = el('div', { class: 'tm' });
  const stage = el('div', { class: 'meet-stage' }, el('div', { class: 'muted', style: 'padding:20px;text-align:center', text: 'Conectando à sala…' }));
  root.append(box);
  const nameOf = (npub) => (npub === S.me ? (getAccount()?.name || 'Você') : S.people.find((p) => p.npub === npub)?.name || short(npub));

  // ---------- dados
  async function load() {
    try {
      S.me = S.me || await invoke('chat_identity');
      if (!S.unlive) startLive();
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
    await invoke('chat_send_group', { members, text, meta: { conv: '', subject: '', call: null, team: null, sig: null, ...meta } });
    await load();
  }
  async function sendText(sel, text) {
    if (sel.kind === 'dm') { await invoke('chat_send', { to: sel.peer, text }); await load(); return; }
    if (sel.kind === 'group') return sendTo(sel.members, text, { conv: sel.conv, subject: sel.subject || '' });
    const team = S.teams.find((t) => t.id === sel.team);
    const ch = team.channels.find((c) => c.id === sel.chan);
    return sendTo(team.members.map((m) => m.npub), text, { conv: `team:${team.id}:${ch.id}`, subject: `${team.name} › ${ch.name}` });
  }
  function membersOf(sel) {
    if (!sel) return [];
    if (sel.kind === 'dm') return [sel.peer];
    if (sel.kind === 'group') return [...sel.members];
    return S.teams.find((t) => t.id === sel.team)?.members.map((m) => m.npub) || [];
  }
  async function startCall(sel, mode) {
    if (!sel) return toast('Escolha uma conversa ou um canal para chamar; para reuniões de fora, cole o link em Chamadas.');
    if (S.call?.active) return toast('Você já está numa chamada.');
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
      await joinTavola(parseCallUrl(url).id, mode, membersOf(sel), titleOf(sel));
    } catch (e) { toast(errMsg(e), true); }
  }

  // ---------- chamadas da Tavola (WebRTC; sinais pelo canal Nostr cifrado, ao vivo)
  async function startLive() {
    S.unlive = () => {};
    try {
      const un = await listen('chat-live', (e) => onLive(e.payload));
      S.unlive = un;
      await invoke('chat_live');
    } catch { /* sem relays agora: o fetch periódico continua */ }
  }
  function onLive(m) {
    if (!m) return;
    if (m.meta.sig) { if (S.call) S.call.onSignal(m.sender, m.meta.sig, m.text); return; }
    if (S.msgs.some((x) => x.at === m.at && x.text === m.text && x.from === m.from)) return;
    S.msgs.push(m);
    const call = m.meta.call, pc = call && parseCallUrl(call.url);
    if (pc?.kind === 'tavola' && !m.mine && !S.call?.active && Date.now() / 1000 - m.at < 120) {
      S.ring = { msg: m, id: pc.id, mode: call.mode };
      toast(`${nameOf(m.from)} está chamando (${call.mode === 'audio' ? 'áudio' : 'vídeo'}).`);
    }
    if (!box.querySelector('textarea:focus, input:focus')) paint();
  }
  function membersFromMsg(m) {
    const all = m.members.length ? m.members : [m.from, S.me];
    return all.filter((x) => x && x !== S.me);
  }
  async function joinTavola(id, mode, members, title) {
    if (S.call?.active) return toast('Você já está numa chamada.');
    if (S.room) await leave(false);
    const others = members.filter((x) => x && x !== S.me);
    const send = (kind, to, text) => invoke('chat_send_group', {
      members: to ? [to] : others, text: text || kind,
      meta: { conv: '', subject: '', call: null, team: null, sig: { call: id, kind, to } },
    });
    const call = new TavolaCall({ id, mode, me: S.me, send, iceServers: iceServers(S.stun) });
    call.title = title; call.members = others;
    call.addEventListener('update', () => { if (S.view === 'call') paintCall(); });
    call.addEventListener('left', (e) => toast(`${nameOf(e.detail.npub)} ${e.detail.declined ? 'recusou a chamada' : 'saiu da chamada'}.`));
    call.addEventListener('error', (e) => toast(errMsg(e.detail), true));
    S.call = call; S.ring = null; S.view = 'call';
    paint();
    try { await call.start(); }
    catch (e) { S.call = null; S.view = 'chat'; paint(); toast(errMsg(e), true); return; }
    clearInterval(S.tick);
    S.tick = setInterval(() => { const t = box.querySelector('.tv-time'); if (t && S.call?.active) t.textContent = fmtDuration((Date.now() - S.call.started) / 1000); }, 1000);
    paint();
  }
  async function hangup(askFirst = false) {
    if (!S.call) return;
    if (askFirst && !(await confirmBox('Sair da chamada? A câmera e o microfone serão desligados.', { ok: 'Sair', danger: false }))) return;
    await S.call.hangup();
    S.call = null; clearInterval(S.tick); vids.clear();
    if (S.view === 'call') S.view = 'chat';
    paint();
  }
  async function decline(r) {
    S.ring = null; paint();
    invoke('chat_send_group', { members: [r.msg.from], text: 'decline', meta: { conv: '', subject: '', call: null, team: null, sig: { call: r.id, kind: 'decline', to: r.msg.from } } }).catch(() => {});
  }
  function openCall(call, m) {
    const p = parseCallUrl(call.url);
    if (!p) return toast('Link de chamada inválido.', true);
    if (p.kind === 'tavola') return joinTavola(p.id, call.mode, membersFromMsg(m), m.meta.subject || nameOf(m.from));
    return join(call.url, `${p.provider}`);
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
    try { S.last = ''; await invoke('meet_open', { url }); S.room = { url, title }; S.view = 'call'; paint(); sync(); requestAnimationFrame(() => requestAnimationFrame(sync)); } catch (e) { toast(errMsg(e), true); } // de novo depois do layout: o palco só tem tamanho no quadro seguinte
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
            : el('div', { class: 'muted', text: 'Nenhum contato com npub na agenda. Adicione a npub das pessoas na agenda do Arauto primeiro.' }),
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
      S.room || S.call ? el('button', { class: 'tm-rail-btn live', 'aria-label': 'Voltar à chamada', onclick: () => { S.view = 'call'; paint(); } }, svg(ICON.video), el('span', { text: 'Na chamada' })) : null);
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
          el('button', { class: 'btn primary', text: 'Entrar', onclick: () => openCall(call, m) })) : null));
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
      el('div', { class: 'muted tm-foot', text: 'Mensagens cifradas de ponta a ponta (Nostr NIP-17, biblioteca não auditada). Chamadas ponto a ponto pelo WebRTC (DTLS-SRTP), sem servidor de mídia.' }));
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
    const link = el('input', { placeholder: 'Cole um link do Teams, Google Meet ou Zoom', 'aria-label': 'Link da reunião', style: 'flex:1' });
    const enter = () => { const v = link.value.trim(); if (!v) return; const p = parseCallUrl(v); if (!p || p.kind !== 'external') return toast('Esse link não é do Teams, do Google Meet nem do Zoom.', true); join(v, p.provider); };
    link.addEventListener('keydown', (e) => { if (e.key === 'Enter') enter(); });
    const stun = el('input', { value: S.stun, placeholder: 'stun:servidor:3478 (opcional)', 'aria-label': 'Servidor STUN', style: 'flex:1' });
    const saveStun = async () => {
      try { const s = await invoke('settings_set', { patch: { call_stun: stun.value.trim() } }); S.stun = s.call_stun; toast(S.stun ? 'Servidor STUN salvo.' : 'Sem servidor STUN: só conexões diretas.'); }
      catch (e) { toast(errMsg(e), true); }
    };
    return [el('section', { class: 'tm-main', style: 'grid-column: 2 / -1' },
      el('header', { class: 'tm-head' }, el('strong', { text: 'Chamadas' })),
      el('div', { class: 'tm-calls' },
        el('h3', { text: 'Entrar numa reunião de fora' }),
        el('div', { class: 'row' }, link, el('button', { class: 'btn primary', text: 'Entrar', onclick: enter })),
        el('p', { class: 'muted', style: 'margin:0;font-size:12px', text: 'A reunião roda no site do serviço, dentro desta janela, sem guardar cookies. Chamadas entre pessoas do Excalibur começam pelo Chat ou por um canal e não passam por nenhum serviço.' }),
        el('h3', { text: 'Conexão das chamadas da Tavola' }),
        el('div', { class: 'row' }, stun, el('button', { class: 'btn', text: 'Salvar', onclick: saveStun })),
        el('p', { class: 'muted', style: 'margin:0;font-size:12px', text: 'Sem servidor STUN, a Tavola conecta direto quando as duas pessoas estão na mesma rede (ou com IPv6). Para chamar alguém em outra rede, informe um STUN de sua confiança: ele só vê os endereços IP, nunca o áudio ou o vídeo.' }),
        el('h3', { text: 'Histórico' }),
        calls.length ? el('div', { class: 'col', style: 'gap:2px' }, ...calls.map((m) => el('div', { class: 'tm-row static' },
          svg(m.meta.call.mode === 'audio' ? ICON.calls : ICON.video),
          el('span', { class: 'col', style: 'gap:1px;flex:1;min-width:0' }, el('strong', { text: m.meta.subject || (m.mine ? `Você → ${nameOf(m.from)}` : nameOf(m.from)) }),
            el('span', { class: 'muted', text: `${m.meta.call.mode === 'audio' ? 'Áudio' : 'Vídeo'} · ${when(m.at)}` })),
          Date.now() / 1000 - m.at < 86400 ? el('button', { class: 'btn', text: 'Entrar', onclick: () => openCall(m.meta.call, m) }) : null)))
          : el('div', { class: 'muted', text: 'Nenhuma chamada ainda. Inicie pelo Chat ou por um canal (Reunir agora).' })))];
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

  // ---------- tela da chamada da Tavola
  const tvStage = el('div', { class: 'tv-stage' });
  const vids = new Map();
  const tile = (npub, stream, { self = false, state = '' } = {}) => {
    const hasVideo = stream?.getVideoTracks().some((t) => t.enabled && t.readyState === 'live');
    // reaproveita o <video> de cada pessoa: recriar a cada atualização piscaria a imagem
    let v = vids.get(npub + (self ? ':eu' : ''));
    if (!v) { v = el('video', { autoplay: true, playsinline: true }); vids.set(npub + (self ? ':eu' : ''), v); }
    v.className = self && !S.call?.screen ? 'mirror' : '';
    v.muted = self; // nunca ouvir o próprio microfone
    if (stream && v.srcObject !== stream) v.srcObject = stream;
    return el('div', { class: 'tv-tile' + (hasVideo ? '' : ' novideo') },
      hasVideo ? v : el('div', {}, el('span', { class: 'tv-avatar', text: initials(nameOf(npub)) }), stream && !self ? v : null),
      el('div', { class: 'tv-name' }, el('span', { text: self ? 'Você' : nameOf(npub) }), state ? el('em', { text: state }) : null,
        self && !S.call?.mic ? svg(ICON.micOff) : null));
  };
  function paintCall() {
    const c = S.call; if (!c) return;
    const peers = [...c.peers.values()];
    clear(tvStage);
    tvStage.dataset.n = String(Math.min(peers.length + 1, 6));
    tvStage.append(...peers.map((p) => tile(p.npub, p.stream, { state: p.state === 'conectado' ? '' : p.state })), tile(S.me, c.local, { self: true }));
    if (!peers.length) tvStage.append(el('div', { class: 'tv-wait' }, el('strong', { text: 'Aguardando os outros entrarem…' }),
      el('span', { text: c.members.length ? `Convite enviado para ${c.members.map(nameOf).join(', ')}.` : '' }),
      S.stun ? null : el('span', { class: 'muted', text: 'Sem servidor STUN, só conecta com quem está na mesma rede.' })));
    const bar = box.querySelector('.tv-bar'); if (bar) bar.replaceWith(callBar());
  }
  const roundBtn = (label, icon, on, fn, cls = '') => el('button', { class: 'tv-btn ' + cls + (on ? '' : ' off'), title: label, 'aria-label': label, 'aria-pressed': String(!on), onclick: fn }, svg(icon));
  function callBar() {
    const c = S.call;
    return el('div', { class: 'tv-bar' },
      roundBtn(c.mic ? 'Desligar o microfone (⌘⇧M)' : 'Ligar o microfone (⌘⇧M)', c.mic ? ICON.mic : ICON.micOff, c.mic, () => c.setMic(!c.mic)),
      c.mode === 'video' ? roundBtn(c.cam ? 'Desligar a câmera (⌘⇧O)' : 'Ligar a câmera (⌘⇧O)', c.cam ? ICON.video : ICON.camOff, c.cam, () => c.setCam(!c.cam)) : null,
      c.canShare ? roundBtn(c.screen ? 'Parar de compartilhar' : 'Compartilhar a tela', ICON.screen, !c.screen, () => c.shareScreen().catch((e) => toast(errMsg(e), true)), c.screen ? 'sharing' : '') : null,
      roundBtn('Sair da chamada (⌘⇧H)', ICON.hang, true, () => hangup(), 'hang'));
  }
  function tavolaView() {
    const c = S.call;
    const v = [el('section', { class: 'tm-main tv', style: 'grid-column: 2 / -1' },
      el('header', { class: 'tm-head' }, el('strong', { text: c.title || 'Chamada' }),
        el('span', { class: 'muted tv-time', text: c.active ? fmtDuration((Date.now() - c.started) / 1000) : 'abrindo câmera e microfone…' }),
        el('div', { class: 'grow' }), el('span', { class: 'tv-e2e', text: 'Ponto a ponto · cifrada' })),
      tvStage, callBar())];
    setTimeout(paintCall, 0);
    return v;
  }
  function ringBanner() {
    const r = S.ring; if (!r) return null;
    return el('div', { class: 'tv-ring', role: 'alert' },
      el('span', { class: 'fx-avatar', text: initials(nameOf(r.msg.from)) }),
      el('div', { class: 'col', style: 'gap:0;flex:1;min-width:0' }, el('strong', { text: `${nameOf(r.msg.from)} está chamando` }), el('span', { class: 'muted', text: r.mode === 'audio' ? 'Chamada de áudio' : 'Chamada de vídeo' })),
      el('button', { class: 'btn', text: 'Recusar', onclick: () => decline(r) }),
      el('button', { class: 'btn primary', text: 'Atender', onclick: () => joinTavola(r.id, r.mode, membersFromMsg(r.msg), r.msg.meta.subject || nameOf(r.msg.from)) }));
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
      el('div', { class: 'muted', text: 'Chat, equipes e convites usam a identidade Nostr da Távola guardada no Cofre. Crie ou desbloqueie o Cofre e tente de novo. Reuniões por link continuam em Chamadas.' }),
      el('div', { class: 'row' }, el('button', { class: 'btn', text: 'Abrir o Cofre', onclick: () => wm.open('vault') }), el('button', { class: 'btn primary', text: 'Tentar de novo', onclick: () => { S.loading = true; paint(); load(); } })))];
    const parts = S.view === 'call' && S.call ? tavolaView() : S.view === 'call' && S.room ? callView() : S.view === 'calls' ? callsView() : S.err ? locked() : S.view === 'teams' ? teamsView() : S.view === 'activity' ? activityView() : chatView();
    clear(box).append(rail(), ...parts);
    const rb = ringBanner(); if (rb) box.append(rb);
    ctx.win.setTitle(S.room || S.call ? 'em chamada' : '');
    if (S.room) sync();
  }

  inst = {
    ctx,
    cleanup: async () => {
      clearInterval(S.poll); clearInterval(S.tick);
      if (S.call) await S.call.hangup();
      S.unkeys?.(); // fechar a janela encerra a chamada e apaga a câmera
      if (typeof S.unlive === 'function') S.unlive();
      wm.bus.removeEventListener('geometry', onGeo); wm.bus.removeEventListener('change', onGeo);
      ro.disconnect(); clearTimeout(S.timer);
      await invoke('meet_close').catch(() => {}); // fechar a janela encerra a chamada
    },
  };
  invoke('settings_get').then((s) => { S.stun = s.call_stun || ''; }).catch(() => {});
  // atalhos da chamada (como no Teams: ⌘⇧M microfone, ⌘⇧O câmera, ⌘⇧H sair)
  const keys = (e) => {
    if (!S.call?.active || !e.metaKey || !e.shiftKey || wm.topVisible()?.ctx !== ctx) return;
    const k = e.code;
    if (k === 'KeyM') { e.preventDefault(); S.call.setMic(!S.call.mic); }
    else if (k === 'KeyO') { e.preventDefault(); S.call.setCam(!S.call.cam); }
    else if (k === 'KeyH') { e.preventDefault(); hangup(); }
  };
  addEventListener('keydown', keys, true);
  S.unkeys = () => removeEventListener('keydown', keys, true);
  paint();
  await load();
  S.poll = setInterval(load, 20000);
}

export async function unmount(ctx) { if (inst && ctx && inst.ctx !== ctx) return; const i = inst; inst = null; await i?.cleanup(); }
