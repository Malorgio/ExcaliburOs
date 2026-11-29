// Início: busca central, atalhos, recentes (arquivos, notas, conversas, downloads) e status de segurança.
import { invoke } from '../api.js';
import { el, clear, debounce, fmtDate, fmtBytes } from '../util.js';
import { APPS, iconSvg } from '../windows/registry.js';

let timer = null;
const SHORTCUTS = ['browser', 'ai', 'files', 'notes', 'reader', 'mail', 'chat', 'vault'];

const recent = (key) => { try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; } };

export async function mount(root, ctx) {
  const input = el('input', { type: 'text', placeholder: 'Pesquisar com DuckDuckGo…', spellcheck: 'false', 'aria-label': 'Pesquisar' });
  const box = el('div', { class: 'suggest', hidden: true });
  let items = [], sel = -1;
  const go = (q) => { if (q?.trim()) ctx.navigate(q); };
  const paint = () => {
    clear(box);
    items.forEach((s, i) => box.append(el('div', { class: i === sel ? 'sel' : '', text: s, onmousedown: (e) => { e.preventDefault(); go(s); } })));
    box.hidden = !items.length;
  };
  const fetchSuggest = debounce(async () => {
    const q = input.value.trim();
    try { items = q ? await invoke('suggest', { q }) : []; } catch { items = []; }
    sel = -1; paint();
  }, 150);
  input.addEventListener('input', fetchSuggest);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); input.value = items[sel] ?? input.value; paint(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(-1, sel - 1); paint(); e.preventDefault(); }
    else if (e.key === 'Enter') { e.preventDefault(); go(input.value); input.value = ''; items = []; paint(); }
    else if (e.key === 'Escape') { items = []; paint(); }
  });
  input.addEventListener('blur', () => { items = []; paint(); });

  const card = (title) => el('div', { class: 'card' }, el('h2', { text: title }));
  const filesCol = card('Arquivos recentes'), notesCol = card('Notas recentes'), chatsCol = card('Conversas'), dlCol = card('Downloads P2P');
  const foot = el('div', { class: 'home-foot' });
  const row = (title, sub, fn) => el('div', { class: 'list-item', onclick: fn }, el('div', { text: title }), sub ? el('div', { class: 'muted', text: sub }) : null);
  const none = (c, t) => c.append(el('div', { class: 'empty', text: t }));

  const shortcuts = el('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap;justify-content:center' }, ...SHORTCUTS.map((id) => {
    const b = el('button', { class: 'btn', title: APPS[id].title, style: 'display:flex;gap:6px;align-items:center', onclick: () => ctx.openApp(id) });
    b.innerHTML = iconSvg(id).replace('<svg', '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"');
    b.append(APPS[id].title.split(' ')[0]);
    return b;
  }));

  root.append(el('div', { class: 'home' },
    el('div', { class: 'home-hero' },
      el('div', { class: 'logo' }, 'EXCALI', el('b', { text: 'B' }), 'UR'),
      el('div', { class: 'search' }, input, box), shortcuts),
    el('div', { class: 'home-grid' }, filesCol, notesCol, chatsCol, dlCol), foot));

  const files = recent('exc.recentFiles');
  if (!files.length) none(filesCol, 'Nenhum arquivo aberto ainda.');
  files.slice(0, 5).forEach((p) => filesCol.append(row(p.split('/').pop(), p.split('/').slice(-2, -1)[0], () => ctx.openFile?.(p))));

  invoke('notes_list').then((ns) => {
    if (!ns.length) none(notesCol, 'Nenhuma nota ainda.');
    ns.slice(0, 5).forEach((n) => notesCol.append(row(n.name, fmtDate(n.modified), () => ctx.openApp('notes', { query: 'open=' + encodeURIComponent(n.path) }))));
  }).catch(() => none(notesCol, 'Vault indisponível.'));

  invoke('conv_list').then((cs) => {
    if (!cs.length) none(chatsCol, 'Nenhuma conversa com o AI Star.');
    cs.slice(0, 4).forEach((c) => chatsCol.append(row(c.title, fmtDate(c.ts), () => ctx.openApp('ai', { payload: { conv: c.id } }))));
  }).catch(() => none(chatsCol, 'Sem conversas.'));
  recent('exc.recentChats').slice(0, 2).forEach((c) => chatsCol.append(row(c.label || c.npub.slice(0, 14) + '…', 'Chat', () => ctx.openApp('chat', { query: 'to=' + encodeURIComponent(c.npub) }))));

  invoke('torrent_list').then((rows) => {
    if (!rows.length) none(dlCol, 'Sem downloads ativos.');
    rows.slice(0, 5).forEach((r) => dlCol.append(row(r.name, `${r.progress.toFixed(0)}% · ${fmtBytes(r.total_bytes)}`, () => ctx.openApp('torrents'))));
  }).catch(() => none(dlCol, 'Sem downloads.'));

  const stats = async () => {
    try {
      const s = await invoke('get_stats');
      foot.textContent = `${s.blocked} rastreadores bloqueados · Rede: ${s.tor ? 'Tor' : 'direta'} · Sem telemetria`;
    } catch { /* ignora */ }
  };
  stats();
  timer = setInterval(stats, 8000);
  input.focus();
}

export function unmount() { clearInterval(timer); timer = null; }
