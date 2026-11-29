// Barra superior: menus, app em foco, status de rede/segurança, rastreadores bloqueados, data e hora.
import { invoke, listen } from '../api.js';
import { el } from '../util.js';
import { APPS } from '../windows/registry.js';
import * as wm from '../windows/wm.js';
import { popMenu } from './menu.js';

const bar = document.getElementById('menubar');
const SHIELD = '<svg viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg>';

export function init({ openSettings, openSearch, about }) {
  const left = el('div', { style: 'display:flex;align-items:center;gap:2px' });
  const net = el('span', { class: 'net', title: 'Estado da rede' });
  const blocked = el('span', { title: 'Rastreadores bloqueados nesta sessão', text: '0 bloqueados' });
  const clock = el('span');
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
    return b;
  };

  const renderLeft = () => {
    const f = wm.focusedWin();
    const appName = f ? APPS[f.appId].title : 'Desktop';
    left.replaceChildren(
      menuBtn('EXCALIBUR', [
        { label: 'Sobre o Excalibur', action: about },
        'sep',
        { label: 'Configurações…', action: openSettings },
        { label: 'Busca universal', kbd: '⌘K', action: openSearch },
      ], 'mb-logo strong'),
      menuBtn(appName, () => {
        const w = wm.focusedWin();
        return [
          { label: 'Nova janela', disabled: !w || APPS[w.appId].single, action: () => wm.open(w.appId) },
          { label: 'Minimizar', disabled: !w, action: () => wm.minimize(w.id) },
          { label: w?.state === 'max' ? 'Restaurar' : 'Maximizar', disabled: !w, action: () => wm.toggleMax(w.id) },
          'sep',
          { label: 'Fechar janela', kbd: '⌘W', disabled: !w, action: () => wm.close(w.id) },
        ];
      }, 'strong'),
      menuBtn('Janelas', () => {
        const ws = wm.list();
        if (!ws.length) return [{ label: 'Nenhuma janela aberta', disabled: true }];
        return ws.map((w) => ({ label: (w.state === 'min' ? '(min) ' : '') + w.titleEl.textContent, action: () => { wm.restore(w.id); wm.focus(w.id); } }));
      }),
    );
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
