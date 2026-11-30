// Barra superior: menus, app em foco, status de rede/segurança, rastreadores bloqueados, data e hora.
import { invoke, listen } from '../api.js';
import { el, confirmBox, toast, errMsg } from '../util.js';
import { APPS } from '../windows/registry.js';
import * as wm from '../windows/wm.js';
import { popMenu } from './menu.js';

const bar = document.getElementById('menubar');
const SHIELD = '<svg viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg>';

export function init({ openSettings, openSearch, lock }) {
  // o menu rouba o foco: guardamos o último campo editável para Editar agir nele
  let lastEdit = null;
  document.addEventListener('focusin', (e) => {
    const t = e.target;
    if (t instanceof HTMLElement && !t.closest('#menubar, .menu') && (t.isContentEditable || t.matches('input, textarea'))) lastEdit = t;
  });
  const edit = (cmd) => async () => {
    const t = lastEdit && lastEdit.isConnected ? lastEdit : null;
    if (!t) return;
    t.focus();
    if (cmd === 'paste') {
      try { const txt = await navigator.clipboard.readText(); document.execCommand('insertText', false, txt); } catch { toast('Use ⌘V para colar.'); }
      return;
    }
    if (cmd === 'selectAll' && t.matches('input, textarea')) { t.select(); return; }
    document.execCommand(cmd);
  };
  const power = async (action, msg, ok) => {
    if (msg && !(await confirmBox(msg, { ok, danger: false }))) return;
    try { await invoke('system_power', { action }); } catch (e) { toast(errMsg(e), true); }
  };
  const settingsAt = (section, check = false) => wm.open('settings', { payload: { section, check } });
  const left = el('div', { style: 'display:flex;align-items:center;gap:2px' });
  const net = el('span', { class: 'net', title: 'Estado da rede' });
  const blocked = el('span', { title: 'Rastreadores bloqueados nesta sessão', text: '0 bloqueados' });
  // relógio: clique mostra os compromissos de hoje (Agenda)
  const clock = el('button', { class: 'mb-btn mb-clock', 'aria-label': 'Hoje na Agenda', onclick: async () => {
    const d = new Date(), ymd = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    let occ = [];
    try { occ = await invoke('agenda_range', { from: ymd(d) + 'T00:00', to: ymd(new Date(d.getTime() + 864e5)) + 'T00:00' }); } catch { /* ignora */ }
    const r = clock.getBoundingClientRect();
    popMenu(r.right - 260, r.bottom + 2, [
      { label: d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }), disabled: true },
      'sep',
      ...(occ.length ? occ.map((o) => ({ label: `${o.all_day ? 'Dia todo' : o.occ_start.slice(11, 16)}  ${o.title}`, action: () => wm.open('agenda') })) : [{ label: 'Nenhum compromisso hoje.', disabled: true }]),
      'sep',
      { label: 'Abrir Agenda', action: () => wm.open('agenda') },
    ]);
  } });
  const status = el('div', { class: 'mb-status' }, blocked, net, clock);
  bar.replaceChildren(left, el('div', { class: 'mb-spacer', 'data-tauri-drag-region': '' }), status);
  bar.setAttribute('data-tauri-drag-region', '');

  const menuBtn = (label, items, cls = '') => {
    const b = el('button', { class: 'mb-btn ' + cls, text: label });
    b.onclick = () => {
      b.classList.add('open');
      const r = b.getBoundingClientRect();
      popMenu(r.left, r.bottom + 2, typeof items === 'function' ? items() : items, { onClose: () => b.classList.remove('open') });
    };
    // como no macOS: com um menu aberto, passar o mouse em outro título abre o outro
    b.onmouseenter = () => { const o = left.querySelector('.mb-btn.open'); if (o && o !== b) { o.classList.remove('open'); b.click(); } };
    return b;
  };

  const setTheme = async (theme) => {
    try { const s = await invoke('settings_set', { patch: { theme } }); document.dispatchEvent(new CustomEvent('exc-apply', { detail: s })); } catch { /* Ajustes mostra o erro */ }
  };
  const currentTheme = () => document.documentElement.dataset.theme || 'auto';

  // Só itens que fazem algo de verdade. Editar fica no menu nativo do macOS (⌘C/⌘V/⌘Z já funcionam).
  const renderLeft = () => {
    const f = wm.focusedWin();
    let appMenus = null;
    try { appMenus = f?.ctx?.menus?.() || null; } catch { appMenus = null; }
    const has = (label) => appMenus?.some((m) => m.label === label);
    left.replaceChildren(...[
      // menu do sistema, como no protótipo: tudo aqui faz algo de verdade
      menuBtn('Excalibur OS', [
        { label: 'Sobre este Excalibur', action: () => settingsAt('sobre') },
        { label: 'Atualização de software…', action: () => settingsAt('sobre', true) },
        'sep',
        { label: 'Configurações do sistema…', kbd: '⌘,', action: openSettings },
        { label: 'Bloquear tela', kbd: '⌃⇧L', action: lock },
        { label: 'Suspender', action: () => power('sleep') },
        'sep',
        { label: 'Reiniciar…', action: () => power('restart', 'Reiniciar o Mac agora? O macOS pede para salvar o que estiver aberto nos outros apps.', 'Reiniciar') },
        { label: 'Desligar…', action: () => power('shutdown', 'Desligar o Mac agora? O macOS pede para salvar o que estiver aberto nos outros apps.', 'Desligar') },
      ], 'strong'),
      // app com menus próprios (módulos do Estúdio): os menus do original substituem Arquivo/Visualizar;
      // Janela e Ajuda do Excalibur só entram se o app não tiver os seus
      ...(appMenus ? appMenus.map((m) => menuBtn(m.label, m.items)) : [
      menuBtn('Arquivo', () => {
        const w = wm.focusedWin();
        return [
          { label: 'Nova janela', disabled: !w || APPS[w.appId].single, action: () => wm.open(w.appId) },
          'sep',
          { label: 'Fechar janela', kbd: '⌘W', disabled: !w, action: () => wm.close(w.id) },
        ];
      }),
      menuBtn('Editar', [
        { label: 'Desfazer', kbd: '⌘Z', action: edit('undo') },
        { label: 'Refazer', kbd: '⇧⌘Z', action: edit('redo') },
        'sep',
        { label: 'Recortar', kbd: '⌘X', action: edit('cut') },
        { label: 'Copiar', kbd: '⌘C', action: edit('copy') },
        { label: 'Colar', kbd: '⌘V', action: edit('paste') },
        { label: 'Selecionar tudo', kbd: '⌘A', action: edit('selectAll') },
      ]),
      menuBtn('Visualizar', () => {
        const t = currentTheme();
        return [['auto', 'Tema automático'], ['light', 'Tema claro'], ['dark', 'Tema escuro']]
          .map(([v, n]) => ({ label: n, checked: t === v, action: () => setTheme(v) }));
      }),
      ]),
      has('Janela') ? null : menuBtn('Janela', () => {
        const w = wm.focusedWin();
        const ws = wm.list();
        return [
          { label: 'Minimizar', disabled: !w, action: () => wm.minimize(w.id) },
          { label: w?.state === 'max' ? 'Restaurar' : 'Maximizar', disabled: !w, action: () => wm.toggleMax(w.id) },
          'sep',
          ...(ws.length ? ws.map((x) => ({ label: (x.state === 'min' ? '(min) ' : '') + x.titleEl.textContent, action: () => { wm.restore(x.id); wm.focus(x.id); } }))
            : [{ label: 'Nenhuma janela aberta', disabled: true }]),
        ];
      }),
      has('Ajuda') ? null : menuBtn('Ajuda', [
        { label: 'Busca universal', kbd: '⌘K', action: openSearch },
      ]),
    ].filter(Boolean));
  };
  wm.bus.addEventListener('change', renderLeft);
  renderLeft();

  let tor = false;
  const paintNet = () => {
    net.className = 'net' + (tor ? ' ok' : '');
    net.innerHTML = SHIELD + `<span>${tor ? 'Tor' : 'Rede direta'}</span>`; // texto fixo, sem dados externos
  };
  paintNet();
  listen('tabs-changed', (e) => { tor = !!e.payload.tor; paintNet(); });

  const pollStats = async () => {
    try { const s = await invoke('get_stats'); blocked.textContent = `${Number(s.blocked) || 0} bloqueados`; tor = !!s.tor; paintNet(); } catch { /* ignora */ }
  };
  pollStats();
  setInterval(pollStats, 6000);

  const tick = () => { clock.textContent = new Date().toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  tick();
  setTimeout(() => { tick(); setInterval(tick, 60000); }, (60 - new Date().getSeconds()) * 1000);
}
