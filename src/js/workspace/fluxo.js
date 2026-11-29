// Fluxo: quadros kanban (quadros → listas → cartões), 100% local (SQLite; ver src-tauri/src/fluxo.rs).
// Arrastar e soltar cartões entre listas e listas entre si; exportar o quadro em Markdown.
import { invoke } from '../api.js';
import { el, clear, toast, errMsg, ask, confirmBox } from '../util.js';
import * as wm from '../windows/wm.js';
import { dropIndex } from './fluxo-core.js';

const LABELS = [['', 'Sem etiqueta'], ['verde', 'Verde'], ['amarelo', 'Amarelo'], ['laranja', 'Laranja'], ['vermelho', 'Vermelho'], ['roxo', 'Roxo'], ['azul', 'Azul']];
const LAST = 'excalibur.fluxo.board'; // só o id do último quadro aberto (conveniência, sem dados)

export async function mount(root, ctx) {
  const S = { boards: [], board: null, drag: null, composer: null }; // composer = id da lista com a caixa "Adicionar cartão" aberta
  const side = el('nav', { class: 'mail-folders fluxo-side', 'aria-label': 'Quadros' });
  const main = el('div', { class: 'fluxo-main' });
  root.append(el('div', { class: 'fluxo' }, side, main));
  const call = (c, a) => invoke(c, a).catch((e) => { toast(errMsg(e), true); throw e; });

  async function loadBoards(selectId) {
    S.boards = await call('fluxo_boards');
    let id = selectId ?? S.board?.id;
    if (id == null) { try { id = Number(localStorage.getItem(LAST)) || null; } catch { /* sem armazenamento */ } }
    if (!S.boards.some((b) => b.id === id)) id = S.boards[0]?.id ?? null;
    paintSide();
    if (id != null) await openBoard(id); else { S.board = null; paintMain(); }
  }
  async function openBoard(id) {
    S.board = await call('fluxo_board_get', { id });
    try { localStorage.setItem(LAST, String(id)); } catch { /* ok */ }
    ctx.win.setTitle(S.board.title);
    paintSide(); paintMain();
  }
  const reload = () => openBoard(S.board.id);

  function paintSide() {
    clear(side).append(
      el('button', { class: 'btn primary', style: 'margin-bottom:6px', text: '+ Novo quadro', onclick: async () => {
        const t = await ask('Nome do quadro'); if (!t?.trim()) return;
        const id = await call('fluxo_board_create', { title: t }); loadBoards(id);
      } }),
      ...(S.boards.length ? S.boards.map((b) => el('button', { class: 'list-item' + (S.board?.id === b.id ? ' sel' : ''), 'aria-current': S.board?.id === b.id ? 'true' : null,
        style: 'text-align:left', text: b.title, onclick: () => openBoard(b.id) }))
        : [el('div', { class: 'muted', style: 'padding:8px;font-size:12px', text: 'Nenhum quadro ainda.' })]));
  }

  // ---------- cartão (editor)
  async function editCard(card) {
    const title = el('input', { value: card.title, style: 'width:100%', 'aria-label': 'Título do cartão' });
    const notes = el('textarea', { rows: '6', style: 'width:100%', placeholder: 'Notas', 'aria-label': 'Notas' }); notes.value = card.notes;
    const label = el('select', { 'aria-label': 'Etiqueta' }, ...LABELS.map(([v, n]) => el('option', { value: v, text: n, selected: card.label === v })));
    const due = el('input', { type: 'date', value: card.due, 'aria-label': 'Prazo' });
    const done = el('input', { type: 'checkbox', checked: card.done, 'aria-label': 'Feito' });
    const close = () => { overlay.remove(); };
    const overlay = el('div', { class: 'fluxo-modal', role: 'dialog', 'aria-label': 'Editar cartão' },
      el('div', { class: 'card col', style: 'width:440px' },
        title, notes,
        el('div', { class: 'row', style: 'align-items:center;gap:10px;flex-wrap:wrap' }, label, due, el('label', { class: 'switch' }, done, el('span', { text: 'Feito' }))),
        el('div', { class: 'row', style: 'justify-content:flex-end;gap:8px' },
          el('button', { class: 'btn danger', text: 'Excluir', onclick: async () => {
            if (!(await confirmBox(`Excluir o cartão “${card.title}”?`, { ok: 'Excluir' }))) return;
            await call('fluxo_card_delete', { id: card.id }); close(); reload();
          } }),
          el('div', { class: 'grow' }),
          el('button', { class: 'btn', text: 'Cancelar', onclick: close }),
          el('button', { class: 'btn primary', text: 'Salvar', onclick: async () => {
            await call('fluxo_card_update', { id: card.id, patch: { title: title.value, notes: notes.value, label: label.value, due: due.value, done: done.checked } });
            close(); reload();
          } }))));
    root.append(overlay);
    title.focus();
  }

  // ---------- arrastar e soltar
  function cardEl(card) {
    const n = el('div', { class: 'fluxo-card' + (card.done ? ' done' : ''), draggable: 'true', tabindex: '0', role: 'button', 'aria-label': `Cartão ${card.title}`,
      'data-label': card.label || null,
      onclick: () => editCard(card), onkeydown: (e) => { if (e.key === 'Enter') editCard(card); },
      ondragstart: (e) => { S.drag = { kind: 'card', id: card.id }; e.dataTransfer.effectAllowed = 'move'; n.classList.add('dragging'); },
      ondragend: () => { n.classList.remove('dragging'); S.drag = null; } },
    el('div', { class: 'fc-title', text: card.title }),
    (card.due || card.notes) ? el('div', { class: 'fc-meta muted' },
      card.due ? el('span', { text: '⏱ ' + card.due.split('-').reverse().join('/') }) : null,
      card.notes ? el('span', { text: '≡ notas' }) : null) : null);
    n.dataset.id = card.id;
    return n;
  }

  function listEl(list, li) {
    const cards = el('div', { class: 'fluxo-cards' }, ...list.cards.map(cardEl));
    // como no Trello: "+ Adicionar um cartão" abre a caixa; Enter adiciona e mantém a caixa aberta; Esc fecha
    let add;
    if (S.composer === list.id) {
      const text = el('textarea', { class: 'fluxo-compose', rows: '3', placeholder: 'Insira um título para este cartão…', 'aria-label': `Título do novo cartão em ${list.title}` });
      const submit = async () => {
        const t = text.value.trim();
        if (!t) { text.focus(); return; }
        await call('fluxo_card_create', { list: list.id, title: t });
        await reload();
      };
      text.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
        else if (e.key === 'Escape') { S.composer = null; reload(); }
      });
      add = el('div', { class: 'fluxo-composer' }, text,
        el('div', { class: 'row' },
          el('button', { class: 'btn primary', text: 'Adicionar cartão', onclick: submit }),
          el('button', { class: 'ib', text: '×', 'aria-label': 'Cancelar', onclick: () => { S.composer = null; reload(); } })));
      requestAnimationFrame(() => { text.focus(); cards.scrollTop = cards.scrollHeight; });
    } else {
      add = el('button', { class: 'fluxo-addcard', text: '+ Adicionar um cartão', onclick: () => { S.composer = list.id; reload(); } });
    }
    const col = el('section', { class: 'fluxo-list', 'aria-label': `Lista ${list.title}`,
      ondragover: (e) => {
        if (!S.drag) return;
        e.preventDefault();
        col.classList.add('over');
      },
      ondragleave: (e) => { if (!col.contains(e.relatedTarget)) col.classList.remove('over'); },
      ondrop: async (e) => {
        e.preventDefault(); col.classList.remove('over');
        const d = S.drag; S.drag = null;
        if (!d) return;
        if (d.kind === 'card') {
          const mids = [...cards.children].filter((c) => Number(c.dataset.id) !== d.id).map((c) => { const r = c.getBoundingClientRect(); return r.top + r.height / 2; });
          await call('fluxo_card_move', { id: d.id, toList: list.id, index: dropIndex(mids, e.clientY) });
        } else if (d.kind === 'list' && d.id !== list.id) {
          await call('fluxo_list_move', { id: d.id, index: li });
        }
        reload();
      } },
    el('header', { class: 'fluxo-head', draggable: 'true',
      ondragstart: (e) => { S.drag = { kind: 'list', id: list.id }; e.dataTransfer.effectAllowed = 'move'; },
      ondragend: () => { S.drag = null; } },
    el('strong', { class: 'grow', text: list.title, title: 'Clique duas vezes para renomear', ondblclick: async () => {
      const t = await ask('Nome da lista', { value: list.title }); if (t?.trim()) { await call('fluxo_list_rename', { id: list.id, title: t }); reload(); }
    } }),
    el('span', { class: 'muted', text: String(list.cards.length) }),
    el('button', { class: 'ib', text: '×', 'aria-label': `Excluir lista ${list.title}`, onclick: async () => {
      const msg = list.cards.length ? `Excluir a lista “${list.title}” e os ${list.cards.length} cartões dela?` : `Excluir a lista “${list.title}”?`;
      if (await confirmBox(msg, { ok: 'Excluir' })) { await call('fluxo_list_delete', { id: list.id }); reload(); }
    } })),
    cards, add);
    return col;
  }

  function paintMain() {
    clear(main);
    if (!S.board) {
      main.append(el('div', { class: 'page col', style: 'max-width:420px;margin-top:30px' },
        el('h2', { text: 'Fluxo' }),
        el('div', { class: 'muted', text: 'Organize tarefas em quadros com listas e cartões. Tudo fica neste computador.' }),
        el('button', { class: 'btn primary', text: 'Criar o primeiro quadro', onclick: async () => {
          const t = await ask('Nome do quadro', { value: 'Meu quadro' }); if (!t?.trim()) return;
          loadBoards(await call('fluxo_board_create', { title: t }));
        } })));
      return;
    }
    const b = S.board;
    main.append(
      el('div', { class: 'ed-bar' },
        el('strong', { text: b.title }),
        el('div', { class: 'grow' }),
        el('button', { class: 'btn', text: 'Renomear', onclick: async () => { const t = await ask('Nome do quadro', { value: b.title }); if (t?.trim()) { await call('fluxo_board_rename', { id: b.id, title: t }); loadBoards(b.id); } } }),
        el('button', { class: 'btn', text: 'Exportar (Markdown)', onclick: async () => { const p = await call('fluxo_export', { id: b.id }); toast('Exportado para Downloads/Excalibur.'); ctx.openFile?.(p); } }),
        el('button', { class: 'btn danger', text: 'Excluir quadro', onclick: async () => {
          const n = b.lists.reduce((s, l) => s + l.cards.length, 0);
          if (!(await confirmBox(`Excluir o quadro “${b.title}”${n ? ` com ${n} cartões` : ''}? Isso não pode ser desfeito.`, { ok: 'Excluir' }))) return;
          await call('fluxo_board_delete', { id: b.id }); S.board = null; loadBoards(null);
        } })),
      el('div', { class: 'fluxo-board' },
        ...b.lists.map(listEl),
        el('button', { class: 'fluxo-addlist', text: '+ Nova lista', onclick: async () => {
          const t = await ask('Nome da lista'); if (t?.trim()) { await call('fluxo_list_create', { board: b.id, title: t }); reload(); }
        } })));
  }

  reloadFn = () => loadBoards();
  // voltar a esta janela (Dock, clique, ⌘Tab interno) recarrega: os quadros podem ter mudado por outro caminho
  let wasFocused = true;
  const onChange = () => {
    const now = wm.focusedWin()?.ctx === ctx;
    if (now && !wasFocused) loadBoards().catch(() => {});
    wasFocused = now;
  };
  wm.bus.addEventListener('change', onChange);
  offFocus = () => wm.bus.removeEventListener('change', onChange);
  await loadBoards();
}

let reloadFn = null, offFocus = null;
// voltar ao Fluxo pelo Dock/Merlim recarrega os quadros (podem ter mudado por outro caminho)
export function onOpen() { reloadFn?.(); }
export function unmount() { reloadFn = null; offFocus?.(); offFocus = null; }
