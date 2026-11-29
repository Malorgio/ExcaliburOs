// Chamada de vídeo: gera uma sala com nome/senha aleatórios em serviço de terceiros (vdo.ninja ou Jitsi).
import { invoke } from '../api.js';
import { el, toast, errMsg } from '../util.js';

export async function mount(root, ctx) {
  let provider = 'vdo';
  let room = null;
  const out = el('div', { class: 'col' });
  const sel = el('select', { 'aria-label': 'Serviço', onchange: (e) => { provider = e.target.value; } },
    el('option', { value: 'vdo', text: 'vdo.ninja (P2P WebRTC)' }), el('option', { value: 'jitsi', text: 'Jitsi Meet (meet.jit.si)' }));

  const paint = () => {
    out.replaceChildren();
    if (!room) return;
    out.append(
      el('input', { readonly: true, value: room.url, style: 'width:100%', 'aria-label': 'Link da sala', onfocus: (e) => e.target.select() }),
      el('div', { class: 'row' },
        el('button', { class: 'btn primary', text: 'Entrar (abre no navegador)', onclick: () => ctx.navigate(room.url) }),
        el('button', { class: 'btn', text: 'Copiar link', onclick: () => invoke('copy_sensitive', { text: room.url }).then(() => toast('Link copiado (limpa em 30s).')).catch((e) => toast(errMsg(e), true)) })),
      el('div', { class: 'muted', text: 'Quem tiver o link entra na sala. Envie-o por um canal seguro (ex.: Morse).' }));
  };

  root.append(el('div', { class: 'page col', style: 'max-width:520px' },
    el('h2', { text: 'Chamada de vídeo' }), sel,
    el('button', { class: 'btn primary', text: 'Criar sala', onclick: async () => { try { room = await invoke('meet_create', { provider }); paint(); } catch (e) { toast(errMsg(e), true); } } }),
    out,
    el('div', { class: 'muted', style: 'font-size:11px', text: 'Aviso honesto: o Excalibur apenas gera o link. O vídeo e o áudio passam pelo serviço escolhido (código de terceiros, não auditado por nós). Não prometemos anonimato nem criptografia de ponta a ponta além do que o próprio serviço oferece.' })));
}
export function unmount() {}
