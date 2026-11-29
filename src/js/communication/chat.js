// Morse: mensagens privadas via Nostr (NIP-17). Não auditado; a chave fica no Cofre.
import { invoke } from '../api.js';
import { el, clear, toast, errMsg } from '../util.js';

let timer = null;

export async function mount(root) {
  const S = { me: null, msgs: [], peer: '', err: '' };
  const box = el('div', { style: 'height:100%;display:flex;flex-direction:column' });
  root.append(box);

  async function load() {
    try {
      S.me = S.me || await invoke('chat_identity');
      S.msgs = await invoke('chat_fetch');
      S.err = '';
    } catch (e) { S.err = errMsg(e); }
    paint();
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
    const peers = [...new Set(S.msgs.filter((m) => !m.mine).map((m) => m.from))];
    const list = S.msgs.filter((m) => !S.peer || m.from === S.peer || m.mine);
    const input = el('input', { placeholder: 'Mensagem', style: 'flex:1', 'aria-label': 'Mensagem' });
    const to = el('input', { placeholder: 'npub do destinatário', value: S.peer, style: 'width:100%', 'aria-label': 'Destinatário' });
    const send = async () => {
      if (!to.value.trim() || !input.value.trim()) return toast('Informe destinatário e mensagem.', true);
      try { await invoke('chat_send', { to: to.value.trim(), text: input.value }); S.peer = to.value.trim(); input.value = ''; toast('Enviada.'); load(); }
      catch (e) { toast(errMsg(e), true); }
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && send());
    box.append(
      el('div', { class: 'ed-bar' }, el('span', { class: 'muted', text: 'Sua identidade:' }),
        el('code', { text: S.me || '…', style: 'overflow:hidden;text-overflow:ellipsis;max-width:55%' }),
        el('div', { class: 'grow' }),
        el('button', { class: 'btn', text: 'Copiar npub', onclick: () => S.me && navigator.clipboard.writeText(S.me).then(() => toast('npub copiada (é pública).')) }),
        el('button', { class: 'btn', text: 'Atualizar', onclick: load })),
      peers.length ? el('div', { class: 'ed-bar' }, el('span', { class: 'muted', text: 'Conversas:' }),
        el('button', { class: 'btn', text: 'Todas', onclick: () => { S.peer = ''; paint(); } }),
        ...peers.map((p) => el('button', { class: 'btn', text: p.slice(0, 14) + '…', onclick: () => { S.peer = p; paint(); } }))) : null,
      el('div', { style: 'flex:1;overflow:auto;padding:10px', 'aria-live': 'polite' },
        list.length ? list.sort((a, b) => a.at - b.at).map((m) => el('div', { class: 'list-item', style: 'text-align:' + (m.mine ? 'right' : 'left') },
          el('div', { text: m.text }), el('div', { class: 'muted', style: 'font-size:11px', text: (m.mine ? 'você' : m.from.slice(0, 14) + '…') + ' · ' + new Date(m.at * 1000).toLocaleString('pt-BR') })))
          : el('div', { class: 'empty', style: 'text-align:center;padding:30px', text: 'Nenhuma mensagem.' })),
      el('div', { style: 'padding:10px;display:flex;flex-direction:column;gap:8px;border-top:1px solid var(--bd)' }, to, el('div', { class: 'row' }, input, el('button', { class: 'btn primary', text: 'Enviar', onclick: send }))),
      el('div', { class: 'muted', style: 'font-size:11px;padding:0 10px 8px', text: 'Mensagens cifradas com NIP-17 (gift wrap) via relays Nostr. Implementação baseada em biblioteca não auditada; metadados (relay, horário) podem ser observáveis. Não é anônimo.' }));
  }

  await load();
  timer = setInterval(load, 60000);
}
export function unmount() { clearInterval(timer); timer = null; }
