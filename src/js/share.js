// "Enviar para…": um painel único de compartilhamento entre apps do Excalibur (ECOSSISTEMA.md §2).
// Nada sai do computador sem o usuário escolher o destino e confirmar; destinos externos dizem para onde vai.
// item: { title, text?, path?, url? }
import { invoke } from './api.js';
import { el, clear, toast, errMsg, overlayHooks, usarCss } from './util.js';
import * as wm from './windows/wm.js';

const nomeArquivo = (s) => (String(s || 'Sem título').replace(/[/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').replace(/^\.+/, '').trim() || 'Sem título').slice(0, 100);
const short = (s, n = 140) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

/** Destinos. `accepts(item)` decide se aparece; `run(item, ui)` executa (pode abrir um passo extra no painel). */
const TARGETS = [
  {
    id: 'arauto', label: 'Arauto', hint: 'Publica num canal ou conversa da sua equipe (fica neste computador)', accepts: (i) => !!(i.text || i.url),
    async run(item, ui) {
      const destinos = [];
      try {
        const v = await invoke('ar_state');
        for (const s of v.servers) {
          const vs = await invoke('ar_server', { id: s.id });
          const nome = (c) => (c.kind === 'dm' ? (c.members.filter((id) => id !== v.me).map((id) => vs.members.find((m) => m.id === id)?.name || 'alguém').join(', ') || 'Você (anotações)') : `#${c.name}`);
          for (const c of vs.channels.filter((x) => !x.archived)) destinos.push({ s, c, nome: nome(c) });
        }
      } catch (e) { toast(errMsg(e), true); return; }
      if (!destinos.length) { toast('Nenhum servidor no Arauto ainda. Crie um primeiro.', true); wm.open('chat'); ui.close(); return; }
      const msg = [item.title ? `**${item.title}**` : '', item.text, item.url].filter(Boolean).join('\n\n');
      ui.step('Publicar no Arauto em…', destinos.map(({ s, c, nome }) => ({
        label: nome, sub: s.name,
        run: async () => {
          try {
            await invoke('ar_send', { channel: c.id, text: msg.slice(0, 40000), parent: null });
            toast(`Publicado em ${nome} (${s.name}).`); ui.close();
            wm.open('chat', { payload: { server: s.id, channel: c.id } });
          } catch (e) { toast(errMsg(e), true); }
        },
      })));
    },
  },
  {
    id: 'tavola', label: 'Távola', hint: 'Mensagem cifrada (Nostr) para um contato com npub', accepts: (i) => !!(i.text || i.url),
    async run(item, ui) {
      let contacts = [];
      try { contacts = await invoke('contacts_list'); } catch (e) { toast(errMsg(e), true); return; }
      if (!contacts.length) { toast('Nenhum contato com npub ainda. Adicione a npub na agenda do Arauto.', true); wm.open('chat'); ui.close(); return; }
      const msg = [item.title, item.text, item.url].filter(Boolean).join('\n\n');
      ui.step('Enviar pela Távola para…', contacts.map((c) => ({
        label: c.name, sub: c.npub.slice(0, 16) + '…',
        run: async () => {
          try { await invoke('chat_send', { to: c.npub, text: msg.slice(0, 20000) }); toast(`Enviado para ${c.name} pela Távola.`); ui.close(); } catch (e) { toast(errMsg(e), true); }
        },
      })));
    },
  },
  {
    id: 'mail', label: 'Courier', hint: 'Abre uma mensagem nova (você revisa antes de enviar)', accepts: () => true,
    run(item, ui) {
      wm.open('mail', { payload: { compose: { subject: item.title || '', body: [item.text, item.url].filter(Boolean).join('\n\n'), files: item.path ? [item.path] : [] } } });
      ui.close();
    },
  },
  {
    id: 'ai', label: 'Nova', hint: 'Usa como contexto da conversa (fica no seu computador)', accepts: (i) => !!i.text,
    run(item, ui) { wm.open('ai', { payload: { context: { label: item.title || 'Conteúdo', text: item.text } } }); ui.close(); },
  },
  {
    id: 'mesa', label: 'Mesa', hint: 'Guarda um arquivo na sua pasta Mesa', accepts: (i) => !!(i.text || i.url || i.path) && i.from !== 'mesa',
    async run(item, ui) {
      try {
        const A = await import('./files/arquivos.js'), { nomeLivre } = await import('./desktop/mesa-core.js');
        const mesa = (await invoke('fs_places')).find((p) => p.id === 'mesa');
        if (!mesa) throw new Error('A pasta Mesa não foi encontrada.');
        if (mesa.exists === false) await invoke('fs_mkdir', { parent: A.pai(mesa.path), name: A.nomeDe(mesa.path) });
        let nome = '';
        if (item.path) nome = A.nomeDe((await A.copiar([{ path: item.path, name: A.nomeDe(item.path) }], mesa.path))[0] || '');
        else {
          const tem = (await invoke('fs_list', { path: mesa.path, showHidden: true })).map((e) => e.name);
          nome = nomeLivre(tem, nomeArquivo(item.title), '.md');
          await A.criarTexto(mesa.path, nome, [item.text, item.url].filter(Boolean).join('\n\n') + '\n');
        }
        if (nome && nome !== '/') { toast(`“${nome}” está na Mesa.`); ui.close(); }
      } catch (e) { toast(errMsg(e), true); }
    },
  },
  {
    id: 'notes', label: 'Notas', hint: 'Cria uma nota com este conteúdo', accepts: (i) => !!(i.text || i.url) && i.from !== 'notes',
    async run(item, ui) {
      try {
        const path = await invoke('notes_create', { name: (item.title || 'Nota').slice(0, 80), folder: null });
        await invoke('notes_write', { path, content: [item.text, item.url].filter(Boolean).join('\n\n') });
        wm.open('notes', { query: 'open=' + encodeURIComponent(path) });
        toast('Nota criada.'); ui.close();
      } catch (e) { toast(errMsg(e), true); }
    },
  },
  {
    id: 'fluxo', label: 'Fluxo', hint: 'Vira um cartão num quadro', accepts: () => true,
    async run(item, ui) {
      let boards = [];
      try { boards = await invoke('fluxo_boards'); } catch (e) { toast(errMsg(e), true); return; }
      if (!boards.length) { toast('Crie um quadro no Fluxo primeiro.', true); wm.open('fluxo'); ui.close(); return; }
      ui.step('Escolha o quadro', boards.map((b) => ({
        label: b.title,
        run: async () => {
          const board = await invoke('fluxo_board_get', { id: b.id });
          ui.step(`Lista em “${b.title}”`, board.lists.map((l) => ({
            label: l.title, sub: `${l.cards.length} cartões`,
            run: async () => {
              try {
                const id = await invoke('fluxo_card_create', { list: l.id, title: (item.title || 'Sem título').slice(0, 200) });
                for (const p of item.paths || (item.path ? [item.path] : [])) await invoke('fluxo_attach_add', { card: id, target: p });
                const notes = [item.text, item.url].filter(Boolean).join('\n\n');
                if (notes) await invoke('fluxo_card_update', { id, patch: { notes: notes.slice(0, 20000) } });
                toast(`Cartão criado em ${b.title} › ${l.title}.`); ui.close();
              } catch (e) { toast(errMsg(e), true); }
            },
          })));
        },
      })));
    },
  },
  {
    id: 'copy', label: 'Copiar', hint: 'Para a área de transferência', accepts: (i) => !!(i.text || i.url || i.path),
    async run(item, ui) {
      try { await navigator.clipboard.writeText(item.text || item.url || item.path); toast('Copiado.'); } catch { toast('Não foi possível copiar.', true); }
      ui.close();
    },
  },
];

/** Abre o painel já no passo de um destino (ex.: arquivo solto no Fluxo: escolher quadro e lista). */
export const enviarPara = (id, item) => share(item, id);
export const targetsFor = (item) => TARGETS.filter((t) => t.id !== item.from && t.accepts(item));

/** Abre o painel "Enviar para…". */
export async function share(item, direto = '') {
  await usarCss('apps/share'); // estilo do cartão só no primeiro uso
  const list = el('div', { class: 'share-list', role: 'list' });
  const head = el('div', { class: 'share-head' });
  const done = () => { overlay.remove(); overlayHooks.pop(); removeEventListener('keydown', esc, true); };
  const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(); } };
  const ui = {
    close: done,
    step(title, rows) {
      clear(head).append(el('button', { class: 'ib', text: '←', 'aria-label': 'Voltar', onclick: root }), el('strong', { text: title }));
      clear(list).append(...rows.map((r) => el('button', { class: 'share-row', role: 'listitem', onclick: r.run }, el('span', { text: r.label }), r.sub ? el('span', { class: 'muted', text: r.sub }) : null)));
      list.querySelector('button')?.focus();
    },
  };
  function root() {
    clear(head).append(el('strong', { text: 'Enviar para…' }));
    clear(list).append(...targetsFor(item).map((t) => el('button', { class: 'share-row', role: 'listitem', onclick: () => t.run(item, ui) },
      el('span', { text: t.label }), el('span', { class: 'muted', text: t.hint }))));
    list.querySelector('button')?.focus();
  }
  const preview = el('div', { class: 'share-preview' }, el('strong', { text: item.title || 'Sem título' }),
    item.text ? el('div', { class: 'muted', text: short(item.text) }) : null,
    item.path ? el('div', { class: 'muted', text: '📎 ' + item.path.split('/').pop() }) : null);
  const overlay = el('div', { class: 'share-overlay', onclick: (e) => { if (e.target === overlay) done(); } },
    el('div', { class: 'share-card card', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Enviar para' }, head, preview, list,
      el('div', { class: 'row', style: 'justify-content:flex-end' }, el('button', { class: 'btn', text: 'Cancelar', onclick: done }))));
  addEventListener('keydown', esc, true);
  overlayHooks.push();
  document.body.append(overlay);
  root();
  if (direto) await TARGETS.find((t) => t.id === direto)?.run(item, ui);
}
