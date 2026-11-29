// Chamada de vídeo (app próprio): cria uma sala vdo.ninja/Jitsi ou entra por link, e a chamada roda
// DENTRO desta janela, num WebView nativo dedicado (src-tauri/src/meet.rs). Não passa pela Avalon.
import { invoke } from '../api.js';
import { el, toast, errMsg, confirmBox } from '../util.js';
import * as wm from '../windows/wm.js';

let inst = null;

export async function mount(root, ctx) {
  const S = { provider: 'vdo', room: null, timer: 0, last: '' };
  const box = el('div', { style: 'height:100%;display:flex;flex-direction:column' });
  const stage = el('div', { class: 'meet-stage' }, el('div', { class: 'muted', style: 'padding:20px;text-align:center', text: 'Conectando à sala…' }));
  root.append(box);

  // ---------- posição do WebView da chamada (mesma lógica das abas da Avalon)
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

  async function join(url) {
    try {
      S.last = '';
      await invoke('meet_open', { url });
      S.room = { url };
      paint();
      sync();
    } catch (e) { toast(errMsg(e), true); }
  }
  async function leave(ask = true) {
    if (ask && !(await confirmBox('Sair da chamada? A câmera e o microfone serão desligados.', { ok: 'Sair', danger: false }))) return;
    await invoke('meet_close').catch(() => {});
    S.room = null; S.last = '';
    paint();
  }

  function setup() {
    const sel = el('select', { 'aria-label': 'Serviço', onchange: (e) => { S.provider = e.target.value; } },
      el('option', { value: 'vdo', text: 'vdo.ninja (P2P WebRTC)', selected: S.provider === 'vdo' }),
      el('option', { value: 'jitsi', text: 'Jitsi Meet (meet.jit.si)', selected: S.provider === 'jitsi' }));
    const link = el('input', { placeholder: 'Cole o link de uma sala vdo.ninja ou meet.jit.si', style: 'flex:1', 'aria-label': 'Link da sala' });
    return el('div', { class: 'page col', style: 'max-width:520px' },
      el('h2', { text: 'Chamada de vídeo' }),
      el('div', { class: 'muted', text: 'Crie uma sala nova ou entre na sala de alguém. A chamada acontece aqui mesmo, nesta janela.' }),
      el('h3', { text: 'Nova sala' }), sel,
      el('button', { class: 'btn primary', text: 'Criar sala e entrar', onclick: async () => {
        try { const r = await invoke('meet_create', { provider: S.provider }); join(r.url); } catch (e) { toast(errMsg(e), true); }
      } }),
      el('h3', { text: 'Entrar com um link' }),
      el('div', { class: 'row' }, link, el('button', { class: 'btn', text: 'Entrar', onclick: () => link.value.trim() && join(link.value.trim()) })),
      el('div', { class: 'muted', style: 'font-size:11px', text: 'Aviso honesto: o vídeo e o áudio passam pelo serviço escolhido (código de terceiros, não auditado por nós). Câmera e microfone só são liberados para vdo.ninja e meet.jit.si, e são desligados ao sair da chamada ou fechar esta janela. Não prometemos anonimato nem criptografia de ponta a ponta além do que o próprio serviço oferece.' }));
  }

  function call() {
    const host = new URL(S.room.url).host;
    return [
      el('div', { class: 'ed-bar' },
        el('strong', { text: host === 'meet.jit.si' ? 'Jitsi Meet' : 'vdo.ninja' }),
        el('span', { class: 'muted', text: 'chamada em andamento' }),
        el('div', { class: 'grow' }),
        el('button', { class: 'btn', text: 'Copiar link', onclick: () => invoke('copy_sensitive', { text: S.room.url }).then(() => toast('Link copiado (limpa em 30s). Envie por um canal seguro, como o Morse.')).catch((e) => toast(errMsg(e), true)) }),
        el('button', { class: 'btn danger', text: 'Sair da chamada', onclick: () => leave() })),
      stage,
    ];
  }

  function paint() {
    box.replaceChildren(...(S.room ? call() : [setup()]));
    ctx.win.setTitle(S.room ? 'em chamada' : '');
  }

  inst = {
    ctx,
    cleanup: async () => {
      wm.bus.removeEventListener('geometry', onGeo); wm.bus.removeEventListener('change', onGeo);
      ro.disconnect(); clearTimeout(S.timer);
      await invoke('meet_close').catch(() => {}); // fechar a janela encerra a chamada
    },
  };
  paint();
}

export async function unmount(ctx) { if (inst && ctx && inst.ctx !== ctx) return; const i = inst; inst = null; await i?.cleanup(); }
