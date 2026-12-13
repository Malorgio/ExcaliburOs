// Fluxo: quadros como no Trello — listas, cartões com etiquetas, membros, datas, descrição, checklists, comentários,
// anexos, capa e arquivamento; filtro; atalhos de teclado do Trello. 100% local (SQLite; ver src-tauri/src/fluxo.rs).
// Navegação e telas no modelo do trello-clone (decisão #47): tela inicial "Quadros" → quadro com barra própria
// (‹ Quadros, título editável, Alterar fundo); modelos e galeria de fundos em fluxo-quadros.js.
// Compartilhar (decisão #233): o quadro vai para os membros de um servidor do Arauto na mesma rede; o Rust registra cada
// mudança (fluxo_rede.rs) e aqui só se mostra quem está vendo e se refaz a tela quando chega algo.
import { invoke, listen, pickFile } from '../api.js';
import { el, clear, toast, errMsg, ask, confirmBox } from '../util.js';
import { renderMarkdown } from '../md.js';
import { share } from '../share.js';
import * as wm from '../windows/wm.js';
import { dropIndex, dueState, fmtDue, initials, matchCard, filterActive, progress, since, fundo, resumoPessoas, situacao, estadoSinc, chegaram, avisoFim } from './fluxo-core.js';
import { telaQuadros, gavetaFundo, janelaCriar } from './fluxo-quadros.js';

const COLOR_NAME = { verde: 'Verde', amarelo: 'Amarelo', laranja: 'Laranja', vermelho: 'Vermelho', roxo: 'Roxo', azul: 'Azul', celeste: 'Celeste', lima: 'Lima', rosa: 'Rosa', preto: 'Preto' };
const COLORS = Object.keys(COLOR_NAME);
const ICON = {
  desc: '<path d="M4 6h16M4 10h16M4 14h10"/>', comment: '<path d="M4 5h16v11H9l-5 4z"/>', attach: '<path d="M8 12.5l6.5-6.5a3 3 0 0 1 4.2 4.2L10 19a5 5 0 0 1-7-7l8-8"/>',
  check: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12l3 3 5-6"/>', clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  dots: '<circle cx="6" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18" cy="12" r="1.2"/>', filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6"/>', tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.3"/>',
  cover: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/>', move: '<path d="M5 12h14M13 6l6 6-6 6"/>', copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10h14V9M10 13h4"/>', share: '<path d="M4 12v7h16v-7M12 3v12M7 8l5-5 5 5"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
};
const svg = (d, cls = 'fx-ico') => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', cls); s.setAttribute('aria-hidden', 'true'); s.innerHTML = d; return s; }; // SVG estático deste arquivo

export async function mount(root, ctx) {
  const S = { boards: [], board: null, pessoas: [], rede: { active: false, erro: '' }, espera: false, galeria: null, aba: 'quadros', drag: null, composer: null, filter: { text: '', labels: [], members: [], due: '' }, hover: null, open: null, undo: [], redo: [], last: null, labelsExpanded: false };
  const main = el('div', { class: 'fluxo-main' });
  const shell = el('div', { class: 'fluxo', tabindex: '-1' }, main);
  root.append(shell);
  const call = (c, a) => invoke(c, a).catch((e) => { toast(errMsg(e), true); throw e; });
  const me = () => S.board?.members.find((m) => m.me);
  const cardById = (id) => { for (const l of S.board?.lists || []) for (const c of l.cards) if (c.id === id) return { card: c, list: l }; return null; };
  const labelById = (id) => S.board.labels.find((l) => l.id === id);
  const memberById = (id) => S.board.members.find((m) => m.id === id);

  // ---------- dados
  /** Recarrega a lista de quadros. `selectId`: abrir esse quadro; null: ir para a tela Quadros; omitido: fica onde está. */
  async function loadBoards(selectId) {
    S.boards = await call('fluxo_boards');
    if (!S.galeria) S.galeria = await call('fluxo_galeria');
    const id = selectId === undefined ? S.board?.id : selectId;
    if (id != null && S.boards.some((b) => b.id === id)) await openBoard(id);
    else { S.board = null; S.open = null; closePop(); ctx.win.setTitle(''); paintMain(); dizerQuadro(null); }
  }
  const irParaQuadros = () => { shell.querySelector('.fx-back-wrap')?.remove(); shell.querySelector('.fxq-gaveta')?.remove(); loadBoards(null); };
  const alterarFundo = () => gavetaFundo(shell, S.galeria, S.board.bg, async (bg) => { await call('fluxo_board_set', { id: S.board.id, patch: { bg } }); await reload(); });
  async function openBoard(id) {
    const changed = S.board?.id !== id;
    S.espera = false;
    S.board = await call('fluxo_board_get', { id });
    if (changed) S.pessoas = [];
    if (changed) { S.filter = { text: '', labels: [], members: [], due: '' }; S.undo = []; S.redo = []; }
    ctx.win.setTitle(S.board.title);
    paintMain();
    if (S.open) await paintCardBack();
    dizerQuadro(id);
    if (changed && S.board?.share) lerPessoas();
  }
  const reload = () => openBoard(S.board.id);

  // ---------- equipe na rede local (decisão #233)
  const dizerQuadro = (board) => { invoke('fluxo_share_view', { board }).catch(() => {}); };
  async function ligarRede() {
    try {
      const { servers } = await invoke('ar_state');
      // sem convite em nenhum servidor não há com quem falar: a rede nem liga
      S.rede = servers.some((s) => s.shared) ? { ...(await invoke('ar_net_start', { owner: 'fluxo' })), erro: '' } : { active: false, erro: '' };
    } catch (e) { S.rede = { active: false, erro: errMsg(e) }; }
  }
  async function lerPessoas() {
    const id = S.board?.share ? S.board.id : null;
    if (id == null) return;
    try { const l = await invoke('fluxo_share_people', { board: id }); if (S.board?.id !== id) return; S.pessoas = l; } catch { S.pessoas = []; }
    pintarPessoas();
    S.pintarEquipe?.();
  }
  /** Refazer a tela agora atrapalharia: alguém digitando, arrastando ou com um menu aberto. */
  const ocupado = () => !!(S.drag || pop || shell.querySelector('.fxq-veu, .fxq-gaveta') || (shell.contains(document.activeElement) && document.activeElement.matches('textarea, select, input:not([type=checkbox])') && document.activeElement.value));
  async function chegouDaRede() {
    if (ocupado()) { S.espera = true; return; }
    S.espera = false;
    const tinha = S.board?.share, aberto = S.open, antes = S.boards;
    try { S.boards = await invoke('fluxo_boards'); } catch { return; }
    for (const b of chegaram(antes, S.boards)) toast(`${b.share.owner_name} compartilhou “${b.title}” com ${b.share.server_name}.`);
    if (!S.board) { paintMain(); return; }
    if (!tinha) return;
    await openBoard(S.board.id);
    if (aberto && !S.open) toast('Este cartão foi excluído por outra pessoa.');
    if (!S.board.share) toast(`${tinha.owner_name} parou de compartilhar este quadro. A cópia daqui continua só neste computador.`);
    await lerPessoas();
  }
  const aguardando = () => { if (S.espera) agendar(); };

  // desfazer/refazer (z / ⇧z): mover, arquivar, título, etiquetas e membros
  async function act(doIt, undoIt) { await doIt(); S.undo.push({ doIt, undoIt }); if (S.undo.length > 50) S.undo.shift(); S.redo = []; await reload(); }
  async function undo() { const a = S.undo.pop(); if (!a) return toast('Nada para desfazer.'); await a.undoIt(); S.redo.push(a); await reload(); toast('Desfeito.'); }
  async function redo() { const a = S.redo.pop(); if (!a) return toast('Nada para refazer.'); await a.doIt(); S.undo.push(a); await reload(); toast('Refeito.'); }

  const toggleLabel = (cardId, labelId) => act(() => call('fluxo_card_toggle_label', { card: cardId, label: labelId }), () => call('fluxo_card_toggle_label', { card: cardId, label: labelId }))
    .then(() => { S.last = { kind: 'label', id: labelId }; });
  const toggleMember = (cardId, memberId) => act(() => call('fluxo_card_toggle_member', { card: cardId, member: memberId }), () => call('fluxo_card_toggle_member', { card: cardId, member: memberId }))
    .then(() => { S.last = { kind: 'member', id: memberId }; });
  async function moveCard(cardId, toList, index) {
    const at = cardById(cardId);
    const from = at.list.id, fromIdx = at.list.cards.findIndex((c) => c.id === cardId);
    await act(() => call('fluxo_card_move', { id: cardId, toList, index }), () => call('fluxo_card_move', { id: cardId, toList: from, index: fromIdx }));
    S.last = { kind: 'move', list: toList };
  }
  const archiveCard = (cardId) => act(() => call('fluxo_card_archive', { id: cardId, archived: true }), () => call('fluxo_card_archive', { id: cardId, archived: false }))
    .then(() => toast('Cartão arquivado. Pressione z para desfazer.'));
  async function renameCard(cardId, title) {
    const old = cardById(cardId)?.card.title;
    if (!title.trim() || title === old) return;
    await act(() => call('fluxo_card_update', { id: cardId, patch: { title } }), () => call('fluxo_card_update', { id: cardId, patch: { title: old } }));
  }

  // ---------- popovers (como os do Trello: título, ×, conteúdo)
  let pop = null;
  function closePop() { pop?.remove(); pop = null; S.pintarEquipe = null; aguardando(); }
  function popover(anchor, title, body) {
    closePop();
    const box = el('div', { class: 'fx-pop', role: 'dialog', 'aria-label': title },
      el('div', { class: 'fx-pop-head' }, el('span', { text: title }), el('button', { class: 'ib', text: '×', 'aria-label': 'Fechar', onclick: closePop })), body);
    shell.append(box);
    const r = anchor.getBoundingClientRect(), sr = shell.getBoundingClientRect();
    const w = 304;
    box.style.left = Math.max(8, Math.min(r.left - sr.left, sr.width - w - 8)) + 'px';
    box.style.top = Math.max(8, Math.min(r.bottom - sr.top + 6, sr.height - box.offsetHeight - 8)) + 'px';
    pop = box;
    box.querySelector('input, textarea, button:not(.ib)')?.focus();
    return box;
  }
  shell.addEventListener('pointerdown', (e) => { if (pop && !pop.contains(e.target) && !e.target.closest('[data-pop-anchor]')) closePop(); }, true);

  function labelsPop(anchor, cardId) {
    const draw = () => {
      const card = cardById(cardId)?.card || S.openCard;
      const q = search.value.trim().toLowerCase();
      clear(list).append(...S.board.labels.filter((l) => !q || l.name.toLowerCase().includes(q) || COLOR_NAME[l.color].toLowerCase().includes(q)).map((l) => el('div', { class: 'fx-lrow' },
        el('input', { type: 'checkbox', checked: card.labels.includes(l.id), 'aria-label': l.name || COLOR_NAME[l.color], onchange: async () => { await toggleLabel(cardId, l.id); draw(); } }),
        el('button', { class: 'fx-label fx-c-' + l.color + ' wide', text: l.name, title: l.name || COLOR_NAME[l.color], onclick: async () => { await toggleLabel(cardId, l.id); draw(); } }),
        el('button', { class: 'ib', text: '✎', 'aria-label': 'Editar etiqueta', onclick: () => labelEditPop(anchor, l, () => labelsPop(anchor, cardId)) }))));
    };
    const search = el('input', { placeholder: 'Pesquisar etiquetas…', 'aria-label': 'Pesquisar etiquetas', oninput: () => draw() });
    const list = el('div', { class: 'fx-col' });
    popover(anchor, 'Etiquetas', el('div', { class: 'fx-col' }, search, el('div', { class: 'fx-sub', text: 'Etiquetas' }), list,
      el('button', { class: 'btn wide', text: 'Criar uma nova etiqueta', onclick: () => labelEditPop(anchor, null, () => labelsPop(anchor, cardId)) })));
    draw();
  }
  function labelEditPop(anchor, label, back) {
    let color = label?.color || 'verde';
    const name = el('input', { value: label?.name || '', 'aria-label': 'Título' });
    const preview = el('div', { class: 'fx-label fx-c-' + color + ' wide', text: label?.name || '' });
    name.oninput = () => { preview.textContent = name.value; };
    const grid = el('div', { class: 'fx-colors' }, ...COLORS.map((c) => el('button', { class: 'fx-swatch fx-c-' + c + (c === color ? ' on' : ''), 'aria-label': COLOR_NAME[c], title: COLOR_NAME[c],
      onclick: (e) => { color = c; preview.className = 'fx-label wide fx-c-' + c; grid.querySelectorAll('.fx-swatch').forEach((x) => x.classList.toggle('on', x === e.currentTarget)); } })));
    popover(anchor, label ? 'Editar etiqueta' : 'Criar etiqueta', el('div', { class: 'fx-col' }, el('div', { class: 'fx-preview' }, preview), el('div', { class: 'fx-sub', text: 'Título' }), name,
      el('div', { class: 'fx-sub', text: 'Selecionar uma cor' }), grid,
      el('div', { class: 'row', style: 'justify-content:space-between' },
        el('button', { class: 'btn primary', text: label ? 'Salvar' : 'Criar', onclick: async () => { await call('fluxo_label_save', { board: S.board.id, id: label?.id ?? null, color, name: name.value }); await reload(); back(); } }),
        label ? el('button', { class: 'btn danger', text: 'Excluir', onclick: async () => {
          if (!(await confirmBox(`Excluir a etiqueta? Ela sai de todos os cartões. Não há como desfazer.`, { ok: 'Excluir' }))) return;
          await call('fluxo_label_delete', { id: label.id }); await reload(); back();
        } }) : null)));
  }
  function membersPop(anchor, cardId) {
    const draw = () => {
      const card = cardById(cardId)?.card || S.openCard;
      clear(list).append(...S.board.members.map((m) => el('button', { class: 'fx-mrow' + (card.members.includes(m.id) ? ' on' : ''), onclick: async () => { await toggleMember(cardId, m.id); draw(); } },
        el('span', { class: 'fx-avatar', text: initials(m.name) }), el('span', { class: 'grow', text: m.name }), card.members.includes(m.id) ? el('span', { text: '✓' }) : null)));
    };
    const list = el('div', { class: 'fx-col' });
    popover(anchor, 'Membros', el('div', { class: 'fx-col' }, el('div', { class: 'fx-sub', text: 'Membros do quadro' }), list));
    draw();
  }
  function datesPop(anchor, cardId) {
    const card = cardById(cardId)?.card || S.openCard;
    const [dd, dt] = (card.due || '').split('T');
    const hasStart = el('input', { type: 'checkbox', checked: !!card.start, 'aria-label': 'Data de início' });
    const start = el('input', { type: 'date', value: card.start || '', 'aria-label': 'Data de início' });
    const hasDue = el('input', { type: 'checkbox', checked: !!card.due || !card.start, 'aria-label': 'Data de entrega' });
    const dueD = el('input', { type: 'date', value: dd || new Date(Date.now() + 86400000).toISOString().slice(0, 10), 'aria-label': 'Data de entrega' });
    const dueT = el('input', { type: 'time', value: dt || '12:00', 'aria-label': 'Hora de entrega' });
    popover(anchor, 'Datas', el('div', { class: 'fx-col' },
      el('div', { class: 'fx-sub', text: 'Data de início' }), el('div', { class: 'row' }, hasStart, start),
      el('div', { class: 'fx-sub', text: 'Data de entrega' }), el('div', { class: 'row' }, hasDue, dueD, dueT),
      el('button', { class: 'btn primary wide', text: 'Salvar', onclick: async () => {
        await call('fluxo_card_update', { id: cardId, patch: { start: hasStart.checked ? start.value : '', due: hasDue.checked && dueD.value ? `${dueD.value}T${dueT.value || '12:00'}` : '' } });
        closePop(); reload();
      } }),
      el('button', { class: 'btn wide', text: 'Remover', onclick: async () => { await call('fluxo_card_update', { id: cardId, patch: { start: '', due: '', done: false } }); closePop(); reload(); } })));
  }
  function coverPop(anchor, cardId) {
    const card = S.openCard;
    popover(anchor, 'Capa', el('div', { class: 'fx-col' }, el('div', { class: 'fx-sub', text: 'Cores' }),
      el('div', { class: 'fx-colors' }, ...COLORS.map((c) => el('button', { class: 'fx-swatch fx-c-' + c + (card.cover === c ? ' on' : ''), 'aria-label': COLOR_NAME[c], title: COLOR_NAME[c],
        onclick: async () => { await call('fluxo_card_update', { id: cardId, patch: { cover: c } }); closePop(); reload(); } }))),
      card.cover ? el('button', { class: 'btn wide', text: 'Remover capa', onclick: async () => { await call('fluxo_card_update', { id: cardId, patch: { cover: '' } }); closePop(); reload(); } }) : null));
  }
  function moveCopyPop(anchor, cardId, copy) {
    const at = cardById(cardId) || { list: S.board.lists.find((l) => l.id === S.openCard.list) };
    const listSel = el('select', { 'aria-label': 'Lista' }, ...S.board.lists.map((l) => el('option', { value: String(l.id), text: l.title, selected: l.id === at.list?.id })));
    const posSel = el('select', { 'aria-label': 'Posição' });
    const fillPos = () => {
      const l = S.board.lists.find((x) => x.id === Number(listSel.value));
      const n = l.cards.filter((c) => c.id !== cardId || copy).length + 1;
      const cur = l.id === at.list?.id && !copy ? l.cards.findIndex((c) => c.id === cardId) : n - 1;
      clear(posSel).append(...Array.from({ length: n }, (_, i) => el('option', { value: String(i), text: String(i + 1) + (i === cur ? ' (atual)' : ''), selected: i === cur })));
    };
    listSel.onchange = fillPos; fillPos();
    const title = el('textarea', { rows: '2', 'aria-label': 'Título' }); title.value = (cardById(cardId)?.card.title || S.openCard?.title || '');
    const keep = el('input', { type: 'checkbox', checked: true });
    popover(anchor, copy ? 'Copiar cartão' : 'Mover cartão', el('div', { class: 'fx-col' },
      copy ? el('div', { class: 'fx-sub', text: 'Título' }) : null, copy ? title : null,
      copy ? el('label', { class: 'row' }, keep, el('span', { text: 'Manter checklists, etiquetas, membros e datas' })) : null,
      el('div', { class: 'fx-sub', text: copy ? 'Copiar para…' : 'Selecionar destino' }),
      el('div', { class: 'row' }, el('label', { class: 'fx-field' }, el('span', { text: 'Lista' }), listSel), el('label', { class: 'fx-field' }, el('span', { text: 'Posição' }), posSel)),
      el('button', { class: 'btn primary wide', text: copy ? 'Criar cartão' : 'Mover', onclick: async () => {
        if (copy) { await call('fluxo_card_copy', { id: cardId, toList: Number(listSel.value), index: Number(posSel.value), title: title.value, keep: keep.checked }); toast('Cartão copiado.'); reload(); }
        else await moveCard(cardId, Number(listSel.value), Number(posSel.value));
        closePop();
      } })));
  }
  function checklistPop(anchor, cardId) {
    const t = el('input', { value: 'Checklist', 'aria-label': 'Título' });
    popover(anchor, 'Adicionar checklist', el('div', { class: 'fx-col' }, el('div', { class: 'fx-sub', text: 'Título' }), t,
      el('button', { class: 'btn primary', text: 'Adicionar', onclick: async () => { await call('fluxo_checklist_add', { card: cardId, title: t.value }); closePop(); reload(); } })));
    t.select();
  }
  function attachPop(anchor, cardId) {
    const link = el('input', { placeholder: 'Cole qualquer link aqui…', 'aria-label': 'Link' });
    popover(anchor, 'Anexar', el('div', { class: 'fx-col' },
      el('div', { class: 'fx-sub', text: 'Anexar um arquivo do seu computador' }),
      el('button', { class: 'btn wide', text: 'Escolher um arquivo', onclick: async () => {
        const p = await pickFile([]).catch(() => null); if (!p) return;
        await call('fluxo_attach_add', { card: cardId, target: p }); closePop(); reload();
      } }),
      el('div', { class: 'fx-sub', text: 'Pesquise ou cole um link' }), link,
      el('button', { class: 'btn primary', text: 'Inserir', onclick: async () => { if (!link.value.trim()) return; await call('fluxo_attach_add', { card: cardId, target: link.value.trim() }); closePop(); reload(); } })));
  }

  // ---------- frente do cartão
  function badge(icon, text, cls = '', title = '') {
    return el('span', { class: 'fx-badge ' + cls, title }, svg(icon), text != null ? el('span', { text }) : null);
  }
  function cardEl(card, list) {
    const st = dueState(card.due, card.done);
    const labelRow = card.labels.length ? el('div', { class: 'fx-labels' }, ...card.labels.map((id) => {
      const l = labelById(id); if (!l) return null;
      return el('button', { class: 'fx-label fx-c-' + l.color + (S.labelsExpanded ? ' wide' : ''), text: S.labelsExpanded ? l.name : '', title: l.name || COLOR_NAME[l.color], 'aria-label': `Etiqueta ${l.name || COLOR_NAME[l.color]}`,
        onclick: (e) => { e.stopPropagation(); S.labelsExpanded = !S.labelsExpanded; paintMain(); } });
    })) : null;
    const badges = [];
    if (card.due || card.start) badges.push(el('button', { class: 'fx-badge fx-due ' + st, title: st === 'complete' ? 'Este cartão está concluído.' : st === 'overdue' ? 'Este cartão está atrasado.' : st === 'soon' ? 'Este cartão vence em breve.' : 'Data de entrega',
      onclick: async (e) => { e.stopPropagation(); if (!card.due) return; await call('fluxo_card_update', { id: card.id, patch: { done: !card.done } }); reload(); } },
    svg(card.done ? ICON.check : ICON.clock), el('span', { text: card.start && card.due ? `${fmtDue(card.start)} - ${fmtDue(card.due)}` : fmtDue(card.due || card.start) })));
    if (card.notes) badges.push(badge(ICON.desc, null, '', 'Este cartão tem uma descrição.'));
    if (card.comments) badges.push(badge(ICON.comment, String(card.comments), '', 'Comentários'));
    if (card.attachments) badges.push(badge(ICON.attach, String(card.attachments), '', 'Anexos'));
    if (card.check_total) badges.push(badge(ICON.check, `${card.check_done}/${card.check_total}`, card.check_done === card.check_total ? 'complete' : '', 'Itens da checklist'));
    const n = el('div', { class: 'fluxo-card' + (S.hover === card.id ? ' kb' : ''), draggable: 'true', tabindex: '0', role: 'button', 'aria-label': `Cartão ${card.title}`,
      onclick: () => openCard(card.id), onmouseenter: () => { S.hover = card.id; }, onfocus: () => { S.hover = card.id; },
      ondragstart: (e) => { S.drag = { kind: 'card', id: card.id }; e.dataTransfer.effectAllowed = 'move'; n.classList.add('dragging'); },
      ondragend: () => { n.classList.remove('dragging'); S.drag = null; aguardando(); } },
    card.cover ? el('div', { class: 'fx-cover fx-c-' + card.cover }) : null,
    el('div', { class: 'fx-cbody' }, labelRow, el('div', { class: 'fc-title', text: card.title }),
      badges.length || card.members.length ? el('div', { class: 'fx-badges' }, ...badges, el('div', { class: 'grow' }),
        ...card.members.map((id) => memberById(id)).filter(Boolean).map((m) => el('span', { class: 'fx-avatar sm', text: initials(m.name), title: m.name }))) : null));
    n.dataset.id = card.id;
    n.dataset.list = list.id;
    return n;
  }

  // ---------- listas
  function listMenu(anchor, list) {
    const items = [
      ['Adicionar cartão', () => { S.composer = list.id; closePop(); paintMain(); }],
      ['Copiar lista', async () => { const t = await ask('Nome', { value: list.title }); if (t?.trim()) { await call('fluxo_list_copy', { id: list.id, title: t }); reload(); } }],
      ['Mover lista', () => {
        const sel = el('select', { 'aria-label': 'Posição' }, ...S.board.lists.map((l, i) => el('option', { value: String(i), text: String(i + 1) + (l.id === list.id ? ' (atual)' : ''), selected: l.id === list.id })));
        popover(anchor, 'Mover lista', el('div', { class: 'fx-col' }, el('label', { class: 'fx-field' }, el('span', { text: 'Posição' }), sel),
          el('button', { class: 'btn primary', text: 'Mover', onclick: async () => { await call('fluxo_list_move', { id: list.id, index: Number(sel.value) }); closePop(); reload(); } })));
      }],
      'sep',
      ['Ordenar por…', () => popover(anchor, 'Ordenar lista', el('div', { class: 'fx-col' }, ...[['created_new', 'Data de criação (mais recente primeiro)'], ['created_old', 'Data de criação (mais antiga primeiro)'], ['name', 'Nome do cartão (alfabética)'], ['due', 'Data de entrega']]
        .map(([by, t]) => el('button', { class: 'fx-menu-item', text: t, onclick: async () => { await call('fluxo_list_sort', { id: list.id, by }); closePop(); reload(); } }))))],
      'sep',
      ['Arquivar todos os cartões nesta lista…', async () => {
        if (!list.cards.length) return toast('A lista não tem cartões.');
        if (!(await confirmBox(`Arquivar os ${list.cards.length} cartões desta lista? Eles ficam em Itens arquivados.`, { ok: 'Arquivar tudo', danger: false }))) return;
        await call('fluxo_list_archive_cards', { id: list.id }); closePop(); reload();
      }],
      ['Arquivar esta lista', async () => { await call('fluxo_list_archive', { id: list.id, archived: true }); closePop(); toast('Lista arquivada (Menu › Itens arquivados).'); reload(); }],
    ];
    popover(anchor, 'Ações da lista', el('div', { class: 'fx-col tight' }, ...items.map((it) => it === 'sep' ? el('hr', { class: 'fx-sep' }) : el('button', { class: 'fx-menu-item', text: it[0], onclick: it[1] }))));
  }

  function listEl(list, li) {
    const visible = list.cards.filter((c) => matchCard(c, S.filter));
    const cards = el('div', { class: 'fluxo-cards' }, ...visible.map((c) => cardEl(c, list)));
    let add;
    if (S.composer === list.id) {
      const text = el('textarea', { class: 'fluxo-compose', rows: '3', placeholder: 'Insira um título para este cartão…', 'aria-label': `Título do novo cartão em ${list.title}` });
      const submit = async () => {
        const t = text.value.trim();
        if (!t) { text.focus(); return; }
        const id = await call('fluxo_card_create', { list: list.id, title: t });
        if (S.composerAt != null) { await call('fluxo_card_move', { id, toList: list.id, index: S.composerAt + 1 }); S.composerAt++; } // n: entra abaixo do cartão selecionado
        await reload();
      };
      text.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
        else if (e.key === 'Escape') { e.stopPropagation(); S.composer = null; S.composerAt = null; reload(); }
      });
      add = el('div', { class: 'fluxo-composer' }, text,
        el('div', { class: 'row' },
          el('button', { class: 'btn primary', text: 'Adicionar cartão', onclick: submit }),
          el('button', { class: 'ib', text: '×', 'aria-label': 'Cancelar', onclick: () => { S.composer = null; S.composerAt = null; reload(); } })));
      requestAnimationFrame(() => { text.focus(); if (S.composerAt == null) cards.scrollTop = cards.scrollHeight; });
    } else {
      add = el('button', { class: 'fluxo-addcard', text: '+ Adicionar um cartão', onclick: () => { S.composer = list.id; S.composerAt = null; paintMain(); } });
    }
    const titleBtn = el('h3', { class: 'fx-ltitle', tabindex: '0', text: list.title, title: 'Clique para renomear',
      onclick: () => {
        const i = el('input', { value: list.title, 'aria-label': 'Nome da lista' });
        const done = async (save) => { if (save && i.value.trim() && i.value !== list.title) { await call('fluxo_list_rename', { id: list.id, title: i.value }); reload(); } else paintMain(); };
        i.onkeydown = (e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
        i.onblur = () => done(true);
        titleBtn.replaceWith(i); i.select();
      } });
    const menuBtn = el('button', { class: 'ib', 'aria-label': `Ações da lista ${list.title}`, 'data-pop-anchor': '1', onclick: (e) => listMenu(e.currentTarget, list) }, svg(ICON.dots));
    const col = el('section', { class: 'fluxo-list', 'aria-label': `Lista ${list.title}`,
      ondragover: (e) => { if (!S.drag) return; e.preventDefault(); col.classList.add('over'); },
      ondragleave: (e) => { if (!col.contains(e.relatedTarget)) col.classList.remove('over'); },
      ondrop: async (e) => {
        e.preventDefault(); col.classList.remove('over');
        const d = S.drag; S.drag = null;
        if (!d) return;
        if (d.kind === 'card') {
          const mids = [...cards.children].filter((c) => Number(c.dataset.id) !== d.id).map((c) => { const r = c.getBoundingClientRect(); return r.top + r.height / 2; });
          await moveCard(d.id, list.id, dropIndex(mids, e.clientY));
        } else if (d.kind === 'list' && d.id !== list.id) {
          await call('fluxo_list_move', { id: d.id, index: li }); reload();
        }
      } },
    el('header', { class: 'fluxo-head', draggable: 'true',
      ondragstart: (e) => { if (e.target.closest('input')) { e.preventDefault(); return; } S.drag = { kind: 'list', id: list.id }; e.dataTransfer.effectAllowed = 'move'; },
      ondragend: () => { S.drag = null; aguardando(); } },
    titleBtn, menuBtn),
    cards, add);
    return col;
  }

  // ---------- verso do cartão (modal)
  async function openCard(id) { S.open = id; closePop(); await paintCardBack(); }
  function closeCard() { S.open = null; S.openCard = null; shell.querySelector('.fx-back-wrap')?.remove(); shell.focus(); reload(); }
  async function paintCardBack() {
    let c;
    try { c = await invoke('fluxo_card_get', { id: S.open }); } catch { S.open = null; shell.querySelector('.fx-back-wrap')?.remove(); return; }
    S.openCard = c;
    const old = shell.querySelector('.fx-back-wrap');
    const scroll = old?.querySelector('.fx-back')?.scrollTop || 0;
    const st = dueState(c.due, c.done);
    const title = el('textarea', { class: 'fx-btitle', rows: '1', 'aria-label': 'Título do cartão' }); title.value = c.title;
    title.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); title.blur(); } };
    title.onblur = () => renameCard(c.id, title.value.trim());
    const section = (icon, head, ...kids) => el('section', { class: 'fx-sec' }, el('div', { class: 'fx-sec-head' }, svg(icon), el('h4', { text: head })), ...kids);
    const sideBtn = (icon, text, fn) => el('button', { class: 'fx-side-btn', 'data-pop-anchor': '1', onclick: (e) => fn(e.currentTarget) }, svg(icon), el('span', { text }));

    // detalhes no topo: membros, etiquetas, datas
    const details = el('div', { class: 'fx-details' },
      c.members.length ? el('div', { class: 'fx-detail' }, el('div', { class: 'fx-sub', text: 'Membros' }), el('div', { class: 'row', style: 'gap:4px' },
        ...c.members.map((id) => memberById(id)).filter(Boolean).map((m) => el('span', { class: 'fx-avatar', text: initials(m.name), title: m.name })),
        el('button', { class: 'fx-add', text: '+', 'aria-label': 'Membros', 'data-pop-anchor': '1', onclick: (e) => membersPop(e.currentTarget, c.id) }))) : null,
      c.labels.length ? el('div', { class: 'fx-detail' }, el('div', { class: 'fx-sub', text: 'Etiquetas' }), el('div', { class: 'row', style: 'gap:4px;flex-wrap:wrap' },
        ...c.labels.map(labelById).filter(Boolean).map((l) => el('button', { class: 'fx-label wide fx-c-' + l.color, text: l.name, title: l.name || COLOR_NAME[l.color], 'data-pop-anchor': '1', onclick: (e) => labelsPop(e.currentTarget, c.id) })),
        el('button', { class: 'fx-add', text: '+', 'aria-label': 'Etiquetas', 'data-pop-anchor': '1', onclick: (e) => labelsPop(e.currentTarget, c.id) }))) : null,
      c.due || c.start ? el('div', { class: 'fx-detail' }, el('div', { class: 'fx-sub', text: c.start && !c.due ? 'Data de início' : 'Datas' }), el('div', { class: 'row', style: 'gap:6px' },
        c.due ? el('input', { type: 'checkbox', checked: c.done, 'aria-label': 'Concluída', onchange: async (e) => { await call('fluxo_card_update', { id: c.id, patch: { done: e.target.checked } }); reload(); } }) : null,
        el('button', { class: 'fx-datebtn', 'data-pop-anchor': '1', onclick: (e) => datesPop(e.currentTarget, c.id) },
          el('span', { text: c.start && c.due ? `${fmtDue(c.start)} - ${fmtDue(c.due)}` : fmtDue(c.due || c.start) }),
          st ? el('span', { class: 'fx-pill ' + st, text: { complete: 'Concluído', overdue: 'Em atraso', soon: 'Entrega em breve' }[st] }) : null))) : null);

    // descrição (Markdown, editar/salvar)
    const descBox = el('div');
    const showDesc = () => {
      clear(descBox);
      if (c.notes) {
        const v = el('div', { class: 'preview fx-desc', title: 'Clique para editar' });
        v.innerHTML = renderMarkdown(c.notes, null, { img: () => null }); // saída escapada; imagens externas bloqueadas
        v.onclick = (e) => { if (!e.target.closest('a')) editDesc(); };
        descBox.append(v);
      } else descBox.append(el('button', { class: 'fx-desc-empty', text: 'Adicione uma descrição mais detalhada…', onclick: editDesc }));
    };
    const editDesc = () => {
      const ta = el('textarea', { rows: '8', class: 'fx-desc-edit', 'aria-label': 'Descrição' }); ta.value = c.notes;
      const save = async () => { await call('fluxo_card_update', { id: c.id, patch: { notes: ta.value } }); c.notes = ta.value; reload(); };
      ta.onkeydown = (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(); if (e.key === 'Escape') { e.stopPropagation(); showDesc(); } };
      clear(descBox).append(ta, el('div', { class: 'row' }, el('button', { class: 'btn primary', text: 'Salvar', onclick: save }), el('button', { class: 'btn', text: 'Cancelar', onclick: showDesc })));
      ta.focus();
    };
    showDesc();

    // checklists
    const checklists = c.checklists.map((cl) => {
      const pct = progress(cl.items);
      const itemComposer = el('div');
      const openItem = () => {
        const ta = el('textarea', { rows: '2', placeholder: 'Adicionar um item', 'aria-label': 'Novo item' });
        const add = async () => { if (!ta.value.trim()) return; await call('fluxo_item_add', { checklist: cl.id, text: ta.value }); S.reopenItem = cl.id; reload(); };
        ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); add(); } if (e.key === 'Escape') { e.stopPropagation(); S.reopenItem = null; clear(itemComposer).append(addBtn); } };
        clear(itemComposer).append(ta, el('div', { class: 'row' }, el('button', { class: 'btn primary', text: 'Adicionar', onclick: add }), el('button', { class: 'btn', text: 'Cancelar', onclick: () => { S.reopenItem = null; clear(itemComposer).append(addBtn); } })));
        ta.focus();
      };
      const addBtn = el('button', { class: 'btn', text: 'Adicionar um item', onclick: openItem });
      itemComposer.append(addBtn);
      if (S.reopenItem === cl.id) requestAnimationFrame(openItem);
      return el('section', { class: 'fx-sec' },
        el('div', { class: 'fx-sec-head' }, svg(ICON.check), el('h4', { class: 'grow', text: cl.title }),
          el('button', { class: 'btn', text: 'Excluir', onclick: async () => { if (await confirmBox(`Excluir a checklist “${cl.title}”? Não há como desfazer.`, { ok: 'Excluir checklist' })) { await call('fluxo_checklist_delete', { id: cl.id }); reload(); } } })),
        el('div', { class: 'fx-progress' }, el('span', { text: pct + '%' }), el('div', { class: 'fx-prog' + (pct === 100 ? ' full' : '') }, el('i', { style: `width:${pct}%` }))),
        ...cl.items.map((it) => el('div', { class: 'fx-item' + (it.done ? ' done' : '') },
          el('input', { type: 'checkbox', checked: it.done, 'aria-label': it.text, onchange: async (e) => { await call('fluxo_item_update', { id: it.id, text: null, done: e.target.checked }); reload(); } }),
          el('span', { class: 'grow', text: it.text, ondblclick: async () => { const t = await ask('Item', { value: it.text }); if (t?.trim()) { await call('fluxo_item_update', { id: it.id, text: t, done: null }); reload(); } } }),
          el('button', { class: 'ib', text: '×', 'aria-label': `Excluir item ${it.text}`, onclick: async () => { await call('fluxo_item_delete', { id: it.id }); reload(); } }))),
        itemComposer);
    });

    // anexos
    const attachments = c.attachments_list.length ? section(ICON.attach, 'Anexos', ...c.attachments_list.map((a) => el('div', { class: 'fx-attach' },
      el('div', { class: 'fx-attach-thumb', text: /^https?:/.test(a.target) ? 'LINK' : (a.name.split('.').pop() || '').slice(0, 4).toUpperCase() }),
      el('div', { class: 'grow col', style: 'gap:2px;min-width:0' },
        a.target ? el('button', { class: 'fx-link', text: a.name, title: a.target, 'data-olhar': /^https?:/.test(a.target) ? null : a.target, onclick: () => (/^https?:/.test(a.target) ? ctx.navigate(a.target) : ctx.openFile(a.target)) })
          : el('span', { text: a.name }), // de outra pessoa: o arquivo não viaja, só o nome
        a.target ? null : el('span', { class: 'muted', style: 'font-size:12px', text: 'O arquivo está no computador de quem anexou.' }),
        el('span', { class: 'muted', style: 'font-size:11px', text: 'Adicionado ' + since(a.ts) })),
      el('button', { class: 'ib', text: '×', 'aria-label': `Remover anexo ${a.name}`, onclick: async () => { if (await confirmBox(`Remover o anexo “${a.name}” do cartão? O arquivo no disco não é apagado.`, { ok: 'Remover' })) { await call('fluxo_attach_delete', { id: a.id }); reload(); } } }))),
    el('button', { class: 'btn', text: 'Adicionar', 'data-pop-anchor': '1', onclick: (e) => attachPop(e.currentTarget, c.id) })) : null;

    // atividade: comentários + histórico
    const comment = el('textarea', { class: 'fx-comment', rows: '1', placeholder: 'Escreva um comentário…', 'aria-label': 'Comentário' });
    const saveC = el('button', { class: 'btn primary', text: 'Salvar', hidden: true, onclick: async () => { if (!comment.value.trim()) return; await call('fluxo_comment_add', { card: c.id, text: comment.value }); reload(); } });
    comment.onfocus = () => { comment.rows = 3; saveC.hidden = false; };
    comment.onkeydown = (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) saveC.click(); };
    const feed = [...c.comments_list.map((x) => ({ ...x, kind: 'comment' })), ...(S.showDetails ? c.activity.map((x) => ({ ...x, kind: 'act' })) : [])].sort((a, b) => b.ts - a.ts);
    const activity = section(ICON.comment, 'Atividade',
      el('button', { class: 'btn fx-details-toggle', text: S.showDetails ? 'Ocultar detalhes' : 'Mostrar detalhes', onclick: () => { S.showDetails = !S.showDetails; paintCardBack(); } }),
      el('div', { class: 'fx-crow' }, el('span', { class: 'fx-avatar', text: initials(me()?.name) }), el('div', { class: 'grow col' }, comment, el('div', { class: 'row' }, saveC))),
      ...feed.map((x) => x.kind === 'comment'
        ? el('div', { class: 'fx-crow' }, el('span', { class: 'fx-avatar', text: initials(x.author) }), el('div', { class: 'grow col', style: 'gap:2px' },
          el('div', {}, el('strong', { text: x.author }), el('span', { class: 'muted', style: 'font-size:11px;margin-left:6px', text: since(x.ts) })),
          el('div', { class: 'fx-ctext', text: x.text }),
          el('button', { class: 'fx-link sm', text: 'Excluir', onclick: async () => { if (await confirmBox('Excluir o comentário? Não há como desfazer.', { ok: 'Excluir comentário' })) { await call('fluxo_comment_delete', { id: x.id }); reload(); } } })))
        : el('div', { class: 'fx-crow act' }, el('span', { class: 'fx-avatar sm', text: initials(x.author) }), el('div', {}, el('strong', { text: x.author + ' ' }), el('span', { text: x.text }), el('div', { class: 'muted', style: 'font-size:11px', text: since(x.ts) })))));

    const back = el('div', { class: 'fx-back', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Cartão ${c.title}` },
      c.cover ? el('div', { class: 'fx-bcover fx-c-' + c.cover }) : null,
      el('button', { class: 'ib fx-close', text: '×', 'aria-label': 'Fechar', onclick: closeCard }),
      c.archived ? el('div', { class: 'fx-archived-bar', text: 'Este cartão está arquivado.' }) : null,
      el('div', { class: 'fx-bhead' }, svg(ICON.cover), el('div', { class: 'grow' }, title,
        el('div', { class: 'muted', style: 'font-size:12px' }, el('span', { text: 'na lista ' }), el('button', { class: 'fx-link', text: c.list_title, 'data-pop-anchor': '1', onclick: (e) => moveCopyPop(e.currentTarget, c.id, false) })))),
      el('div', { class: 'fx-bgrid' },
        el('div', { class: 'fx-bmain' }, details, section(ICON.desc, 'Descrição', descBox), attachments, ...checklists, activity),
        el('aside', { class: 'fx-bside' },
          el('div', { class: 'fx-sub', text: 'Adicionar ao cartão' }),
          sideBtn(ICON.user, 'Membros', (a) => membersPop(a, c.id)),
          sideBtn(ICON.tag, 'Etiquetas', (a) => labelsPop(a, c.id)),
          sideBtn(ICON.check, 'Checklist', (a) => checklistPop(a, c.id)),
          sideBtn(ICON.clock, 'Datas', (a) => datesPop(a, c.id)),
          sideBtn(ICON.attach, 'Anexo', (a) => attachPop(a, c.id)),
          sideBtn(ICON.cover, 'Capa', (a) => coverPop(a, c.id)),
          el('div', { class: 'fx-sub', text: 'Ações' }),
          sideBtn(ICON.move, 'Mover', (a) => moveCopyPop(a, c.id, false)),
          sideBtn(ICON.copy, 'Copiar', (a) => moveCopyPop(a, c.id, true)),
          c.archived
            ? el('div', { class: 'fx-col' }, sideBtn(ICON.archive, 'Enviar para o quadro', async () => { await call('fluxo_card_archive', { id: c.id, archived: false }); reload(); }),
              sideBtn(ICON.trash, 'Excluir', async () => { if (await confirmBox('Excluir o cartão? Todas as ações serão removidas do feed de atividades e não há como desfazer.', { ok: 'Excluir' })) { await call('fluxo_card_delete', { id: c.id }); closeCard(); } }))
            : sideBtn(ICON.archive, 'Arquivar', async () => { await archiveCard(c.id); }),
          sideBtn(ICON.share, 'Enviar para…', () => share({ from: 'fluxo', title: c.title, text: c.notes || c.title })))));
    const wrap = el('div', { class: 'fx-back-wrap', onpointerdown: (e) => { if (e.target === wrap) closeCard(); } }, back);
    if (old) old.replaceWith(wrap); else shell.append(wrap);
    back.scrollTop = scroll;
    requestAnimationFrame(() => { title.style.height = 'auto'; title.style.height = title.scrollHeight + 'px'; });
  }

  // ---------- quadro
  function filterPop(anchor) {
    const f = S.filter;
    const text = el('input', { value: f.text, placeholder: 'Insira uma palavra-chave…', 'aria-label': 'Palavra-chave', oninput: () => { f.text = text.value; paintMain(); } });
    const chk = (on, label, toggle, extra = null) => el('label', { class: 'fx-frow' }, el('input', { type: 'checkbox', checked: on, onchange: () => { toggle(); paintMain(); filterPop(anchor); } }), extra, el('span', { text: label }));
    const tog = (arr, v) => { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); };
    popover(anchor, 'Filtro', el('div', { class: 'fx-col' },
      el('div', { class: 'fx-sub', text: 'Palavra-chave' }), text, el('span', { class: 'muted', style: 'font-size:11px', text: 'Pesquise cartões, membros, etiquetas e muito mais.' }),
      el('div', { class: 'fx-sub', text: 'Membros' }),
      chk(f.noMembers, 'Nenhum membro', () => { f.noMembers = !f.noMembers; }, el('span', { class: 'fx-avatar sm', text: '–' })),
      ...S.board.members.map((m) => chk(f.members.includes(m.id), m.name, () => tog(f.members, m.id), el('span', { class: 'fx-avatar sm', text: initials(m.name) }))),
      el('div', { class: 'fx-sub', text: 'Data de entrega' }),
      ...[['none', 'Sem datas'], ['overdue', 'Em atraso'], ['soon', 'Entrega no próximo dia'], ['week', 'Entrega na próxima semana'], ['complete', 'Marcado como concluído']]
        .map(([v, t]) => chk(f.due === v, t, () => { f.due = f.due === v ? '' : v; })),
      el('div', { class: 'fx-sub', text: 'Etiquetas' }),
      chk(f.noLabels, 'Sem etiquetas', () => { f.noLabels = !f.noLabels; }),
      ...S.board.labels.map((l) => chk(f.labels.includes(l.id), l.name || COLOR_NAME[l.color], () => tog(f.labels, l.id), el('span', { class: 'fx-label fx-c-' + l.color }))),
      filterActive(f) ? el('button', { class: 'btn wide', text: 'Limpar filtros (x)', onclick: () => { clearFilter(); closePop(); } }) : null));
    text.focus();
  }
  const clearFilter = () => { S.filter = { text: '', labels: [], members: [], due: '' }; paintMain(); };

  function membersBoardPop(anchor) {
    const name = el('input', { placeholder: 'Nome', 'aria-label': 'Nome do membro' });
    const npub = el('input', { placeholder: 'npub1… (opcional)', 'aria-label': 'Chave pública Nostr' });
    popover(anchor, 'Membros do quadro', el('div', { class: 'fx-col' },
      ...S.board.members.map((m) => el('div', { class: 'fx-mrow' }, el('span', { class: 'fx-avatar', text: initials(m.name) }), el('span', { class: 'grow', text: m.name + (m.me ? ' (você)' : '') }),
        !m.me && !m.team ? el('button', { class: 'ib', text: '×', 'aria-label': `Remover ${m.name}`, onclick: async () => { if (await confirmBox(`Remover ${m.name} do quadro e dos cartões?`, { ok: 'Remover' })) { await call('fluxo_member_remove', { id: m.id }); await reload(); membersBoardPop(anchor); } } }) : null)),
      el('div', { class: 'fx-sub', text: 'Adicionar membro' }), name, npub,
      el('button', { class: 'btn primary', text: 'Adicionar', onclick: async () => { if (!name.value.trim()) return; await call('fluxo_member_add', { board: S.board.id, name: name.value, npub: npub.value || null }); await reload(); membersBoardPop(anchor); } }),
      el('p', { class: 'muted', style: 'font-size:11px', text: S.board.share ? `Quem está em ${S.board.share.server_name} já é membro do quadro. Os nomes adicionados aqui servem só para atribuir cartões.` : 'Estes nomes servem para atribuir cartões. Para a equipe ver e editar o quadro, use Compartilhar.' })));
  }

  // ---------- compartilhar o quadro
  const enviarCopia = async () => { closePop(); const { text } = await boardMarkdown(); share({ from: 'fluxo', title: S.board.title, text }); };
  const linhaCopia = () => el('button', { class: 'fx-menu-item', text: 'Enviar uma cópia em texto…', title: 'Para Arauto, Courier, Nova, Notas…', onclick: enviarCopia });
  const compartilharPop = (anchor) => (S.board.share ? equipePop(anchor) : escolherServidorPop(anchor));

  async function escolherServidorPop(anchor) {
    let servidores = [];
    try {
      const v = await invoke('ar_state');
      servidores = await Promise.all(v.servers.map(async (s) => ({ ...s, outros: (await invoke('ar_server', { id: s.id })).members.filter((m) => !m.me).length })));
    } catch (e) { return toast(errMsg(e), true); }
    if (!servidores.length) {
      popover(anchor, 'Compartilhar quadro', el('div', { class: 'fx-col' },
        el('p', { class: 'fx-nota', text: 'Para compartilhar, crie um servidor no Arauto e convide sua equipe. Vocês precisam estar na mesma rede local.' }),
        el('button', { class: 'btn primary wide', text: 'Abrir o Arauto', onclick: () => { closePop(); ctx.openApp('chat'); } }),
        el('hr', { class: 'fx-sep' }), linhaCopia()));
      return;
    }
    let escolha = servidores.length === 1 ? servidores[0].id : null;
    const ok = el('button', { class: 'btn primary wide', text: 'Compartilhar', disabled: !escolha, onclick: async () => {
      ok.disabled = true;
      try { await call('fluxo_share', { board: S.board.id, server: escolha }); } catch { ok.disabled = false; return; }
      closePop();
      await ligarRede(); await loadBoards(); await lerPessoas();
      equipePop(shell.querySelector('.fx-compartilhar') || shell);
    } });
    popover(anchor, 'Compartilhar quadro', el('div', { class: 'fx-col' },
      el('p', { class: 'fx-nota', text: 'Todos os membros do servidor poderão ver e editar este quadro pela rede local.' }),
      el('div', { class: 'fx-col tight', role: 'radiogroup', 'aria-label': 'Servidor do Arauto' }, ...servidores.map((s) => el('label', { class: 'fx-mrow fx-servidor' },
        el('input', { type: 'radio', name: 'fx-servidor', value: s.id, checked: s.id === escolha, onchange: () => { escolha = s.id; ok.disabled = false; } }),
        el('span', { class: 'grow' }, el('span', { class: 'fx-servidor-n', text: s.name }),
          el('span', { class: 'fx-nota', text: s.outros ? `Você e mais ${s.outros} ${s.outros > 1 ? 'pessoas' : 'pessoa'}` : 'Só você por enquanto: convide a equipe no Arauto' }))))),
      ok, el('hr', { class: 'fx-sep' }), linhaCopia()));
  }

  function equipePop(anchor) {
    const s = S.board.share;
    const corpo = el('div', { class: 'fx-col' });
    const pintar = () => {
      const r = estadoSinc(S.rede);
      clear(corpo).append(...[
        el('p', { class: 'fx-nota', text: `Com ${s.server_name}, ${s.mine ? 'compartilhado por você' : `compartilhado por ${s.owner_name}`}. ${resumoPessoas(S.pessoas)}` }),
        el('div', { class: 'fx-col tight', role: 'list', 'aria-label': 'Pessoas com este quadro' }, ...S.pessoas.map((p) => el('div', { class: 'fx-mrow', role: 'listitem' },
          el('span', { class: 'fx-avatar' + (p.viewing ? ' vendo' : ''), text: initials(p.name) }), el('span', { class: 'grow', text: p.name }), el('span', { class: 'fx-nota', text: situacao(p) })))),
        el('p', { class: 'fx-nota', role: 'status', text: r.texto }),
        r.tipo === 'cofre' ? el('button', { class: 'btn wide', text: 'Abrir o Cofre', onclick: () => { closePop(); ctx.openApp('vault'); } }) : null,
        el('button', { class: 'btn wide', text: 'Convidar pessoas no Arauto', onclick: () => { closePop(); ctx.openApp('chat', { payload: { server: s.server } }); } }),
        el('hr', { class: 'fx-sep' }), linhaCopia(),
        el('button', { class: 'fx-menu-item danger', text: s.mine ? 'Parar de compartilhar…' : 'Sair do quadro…', onclick: async () => {
          if (!(await confirmBox(s.mine ? `Parar de compartilhar “${S.board.title}”?` : `Sair do quadro “${S.board.title}”?`, { ok: s.mine ? 'Parar de compartilhar' : 'Sair do quadro', texto: avisoFim(s) }))) return;
          await call('fluxo_unshare', { board: S.board.id });
          closePop(); await loadBoards();
          toast(s.mine ? 'O quadro não é mais compartilhado.' : 'Você saiu. A cópia daqui continua só neste computador.');
        } }),
      ].filter(Boolean));
    };
    pintar();
    popover(anchor, 'Quadro compartilhado', corpo);
    S.pintarEquipe = pintar;
    if (!S.rede.active) ligarRede().then(() => S.pintarEquipe?.()); // o Cofre pode ter sido desbloqueado depois
    lerPessoas();
  }

  /** Iniciais na barra: compartilhado, quem está com o quadro aberto vem primeiro e com o ponto verde. */
  function pintarPessoas() {
    const box = main.querySelector('.fx-avatars');
    if (!box || !S.board) return;
    const l = S.board.share && S.pessoas.length ? S.pessoas.map((p) => ({ name: p.name, vendo: p.viewing, dica: [p.name, situacao(p)].filter(Boolean).join(', ') })) : S.board.members.map((m) => ({ name: m.name, dica: m.name }));
    clear(box).append(...l.slice(0, 5).map((p) => el('span', { class: 'fx-avatar sm' + (p.vendo ? ' vendo' : ''), text: initials(p.name), title: p.dica, role: 'img', 'aria-label': p.dica })));
  }

  function boardMenu(anchor) {
    const b = S.board;
    const view = (title, body) => popover(anchor, title, el('div', { class: 'fx-col' }, el('button', { class: 'fx-menu-item', text: '← Menu', onclick: () => boardMenu(anchor) }), body));
    popover(anchor, 'Menu', el('div', { class: 'fx-col tight' },
      el('button', { class: 'fx-menu-item', text: b.share ? 'Quadro compartilhado…' : 'Compartilhar…', onclick: () => compartilharPop(anchor) }),
      el('button', { class: 'fx-menu-item', text: 'Alterar fundo', onclick: () => { closePop(); alterarFundo(); } }),
      el('button', { class: 'fx-menu-item', text: 'Etiquetas', onclick: () => view('Etiquetas', el('div', { class: 'fx-col' }, ...b.labels.map((l) => el('button', { class: 'fx-label wide fx-c-' + l.color, text: l.name, title: 'Editar', onclick: () => labelEditPop(anchor, l, () => boardMenu(anchor)) })),
        el('button', { class: 'btn', text: 'Criar uma nova etiqueta', onclick: () => labelEditPop(anchor, null, () => boardMenu(anchor)) }))) }),
      el('button', { class: 'fx-menu-item', text: 'Itens arquivados', onclick: async () => {
        const a = await call('fluxo_archived', { board: b.id });
        view('Itens arquivados', el('div', { class: 'fx-col' },
          el('div', { class: 'fx-sub', text: 'Cartões' }), ...(a.cards.length ? a.cards.map(([id, t, lt]) => el('div', { class: 'fx-mrow' }, el('span', { class: 'grow', text: `${t} — ${lt}` }),
            el('button', { class: 'btn', text: 'Restaurar', onclick: async () => { await call('fluxo_card_archive', { id, archived: false }); reload(); closePop(); } }),
            el('button', { class: 'btn danger', text: 'Excluir', onclick: async () => { if (await confirmBox(`Excluir o cartão “${t}”? Não há como desfazer.`, { ok: 'Excluir' })) { await call('fluxo_card_delete', { id }); reload(); closePop(); } } }))) : [el('span', { class: 'muted', text: 'Nenhum cartão arquivado.' })]),
          el('div', { class: 'fx-sub', text: 'Listas' }), ...(a.lists.length ? a.lists.map(([id, t]) => el('div', { class: 'fx-mrow' }, el('span', { class: 'grow', text: t }),
            el('button', { class: 'btn', text: 'Enviar para o quadro', onclick: async () => { await call('fluxo_list_archive', { id, archived: false }); reload(); closePop(); } }))) : [el('span', { class: 'muted', text: 'Nenhuma lista arquivada.' })])));
      } }),
      el('hr', { class: 'fx-sep' }),
      el('button', { class: 'fx-menu-item', text: 'Exportar em Markdown', onclick: async () => { const p = await call('fluxo_export', { id: b.id }); toast('Exportado.'); ctx.openFile?.(p); closePop(); } }),
      el('button', { class: 'fx-menu-item', text: 'Renomear quadro', onclick: async () => { const t = await ask('Nome do quadro', { value: b.title }); if (t?.trim()) { await call('fluxo_board_set', { id: b.id, patch: { title: t } }); loadBoards(b.id); } } }),
      el('button', { class: 'fx-menu-item danger', text: 'Excluir quadro…', onclick: async () => {
        const n = b.lists.reduce((s, l) => s + l.cards.length, 0);
        if (!(await confirmBox(`Excluir o quadro “${b.title}”${n ? ` com ${n} cartões` : ''}? Isso não pode ser desfeito.`, { ok: 'Excluir', texto: avisoFim(b.share, true) }))) return;
        closePop(); await call('fluxo_board_delete', { id: b.id }); S.board = null; loadBoards(null);
      } })));
  }

  async function boardMarkdown() {
    const p = await call('fluxo_export', { id: S.board.id });
    return invoke('fs_read_text', { path: p }).then((text) => ({ text, path: p }));
  }

  function paintMain() {
    const keepScroll = main.querySelector('.fluxo-board')?.scrollLeft || 0;
    clear(main);
    if (!S.board) {
      telaQuadros(main, {
        boards: S.boards, galeria: S.galeria, aba: S.aba,
        abrir: (id) => openBoard(id),
        criar: async ({ title, modelo, bg }) => loadBoards(await call('fluxo_board_from_template', { title, modelo, bg })),
        trocarAba: (a) => { S.aba = a; paintMain(); },
      });
      return;
    }
    const b = S.board;
    const total = b.lists.reduce((s, l) => s + l.cards.length, 0), shown = b.lists.reduce((s, l) => s + l.cards.filter((c) => matchCard(c, S.filter)).length, 0);
    const fOn = filterActive(S.filter);
    main.append(
      el('div', { class: 'fx-bar' },
        el('button', { class: 'fx-tbtn fx-voltar', text: '‹ Quadros', title: 'Voltar para os quadros (b)', onclick: irParaQuadros }),
        el('button', { class: 'fx-btitle-btn', text: b.title, title: 'Renomear', onclick: (e) => {
          // como no trello-clone: o título vira um campo ali mesmo
          const i = el('input', { class: 'fx-btitle-in', value: b.title, 'aria-label': 'Nome do quadro', maxlength: '120' });
          const fim = async (salvar) => { if (salvar && i.value.trim() && i.value !== b.title) { await call('fluxo_board_set', { id: b.id, patch: { title: i.value } }); loadBoards(b.id); } else paintMain(); };
          i.onkeydown = (ev) => { if (ev.key === 'Enter') i.blur(); if (ev.key === 'Escape') { ev.stopPropagation(); i.onblur = null; fim(false); } };
          i.onblur = () => fim(true);
          e.currentTarget.replaceWith(i); i.select();
        } }),
        el('button', { class: 'fx-tbtn', title: 'Alterar fundo', onclick: alterarFundo }, svg(ICON.cover), el('span', { text: 'Fundo' })),
        el('div', { class: 'grow' }),
        el('button', { class: 'fx-tbtn' + (fOn ? ' on' : ''), 'data-pop-anchor': '1', 'aria-label': 'Filtro (f)', title: 'Filtro (f)', onclick: (e) => filterPop(e.currentTarget) }, svg(ICON.filter), el('span', { text: fOn ? `${shown}/${total} cartões` : 'Filtro' })),
        fOn ? el('button', { class: 'fx-tbtn', text: 'Limpar tudo', title: 'Limpar filtros (x)', onclick: clearFilter }) : null,
        el('div', { class: 'fx-avatars' }),
        el('button', { class: 'fx-tbtn', 'data-pop-anchor': '1', onclick: (e) => membersBoardPop(e.currentTarget) }, svg(ICON.user), el('span', { text: 'Membros' })),
        el('button', { class: 'fx-tbtn fx-compartilhar' + (b.share ? ' on' : ''), 'data-pop-anchor': '1', title: b.share ? `Compartilhado com ${b.share.server_name}` : 'Ver e editar com a equipe, pelo Arauto', onclick: (e) => compartilharPop(e.currentTarget) }, svg(ICON.share), el('span', { text: b.share ? 'Compartilhado' : 'Compartilhar' })),
        el('button', { class: 'ib fx-menu-btn', 'data-pop-anchor': '1', 'aria-label': 'Menu do quadro (w)', title: 'Menu (w)', onclick: (e) => boardMenu(e.currentTarget) }, svg(ICON.dots))),
      el('div', { class: 'fluxo-board' + (fundo(b.bg).cls.startsWith('fx-c-') ? ' fx-bg ' + fundo(b.bg).cls : fundo(b.bg).url ? ' fx-img' : ''), style: fundo(b.bg).url ? `background-image:url("${fundo(b.bg).url}")` : null },
        ...b.lists.map(listEl),
        S.addingList ? (() => {
          const i = el('input', { placeholder: 'Insira o nome da lista…', 'aria-label': 'Nome da lista' });
          const add = async () => { if (!i.value.trim()) return i.focus(); await call('fluxo_list_create', { board: b.id, title: i.value }); await reload(); };
          i.onkeydown = (e) => { if (e.key === 'Enter') add(); if (e.key === 'Escape') { e.stopPropagation(); S.addingList = false; paintMain(); } };
          requestAnimationFrame(() => i.focus());
          return el('div', { class: 'fluxo-list fx-newlist' }, i, el('div', { class: 'row' }, el('button', { class: 'btn primary', text: 'Adicionar lista', onclick: add }), el('button', { class: 'ib', text: '×', 'aria-label': 'Cancelar', onclick: () => { S.addingList = false; paintMain(); } })));
        })() : el('button', { class: 'fluxo-addlist', text: '+ Adicionar outra lista', onclick: () => { S.addingList = true; paintMain(); } })));
    const board = main.querySelector('.fluxo-board');
    board.scrollLeft = keepScroll;
    pintarPessoas();
  }

  // ---------- atalhos (Trello). Verificados na página oficial: b f x t j/k ↑/↓ n c r z ⇧z; ⇧+roda rola na horizontal.
  // Do painel do Trello (não verificados na página): Enter, Esc, d, l, 1–9, Espaço, q, w, < >, ?
  function hoveredCard() { return S.hover && cardById(S.hover) ? S.hover : null; }
  function stepCard(delta) {
    const all = [...shell.querySelectorAll('.fluxo-card')];
    if (!all.length) return;
    let i = all.findIndex((n) => Number(n.dataset.id) === S.hover);
    i = i < 0 ? 0 : Math.max(0, Math.min(all.length - 1, i + delta));
    S.hover = Number(all[i].dataset.id);
    all.forEach((n) => n.classList.toggle('kb', n === all[i]));
    all[i].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function anchorFor(id) { return shell.querySelector(`.fluxo-card[data-id="${id}"]`) || shell; }
  const HELP = [['b', 'Voltar para os quadros'], ['f', 'Filtro'], ['x', 'Limpar filtros'], ['q', 'Somente meus cartões'], ['j / ↓', 'Próximo cartão'], ['k / ↑', 'Cartão anterior'], ['Enter', 'Abrir cartão'], ['Esc', 'Fechar'],
    ['n', 'Novo cartão abaixo do cartão selecionado'], ['t', 'Editar título'], ['c', 'Arquivar cartão'], ['d', 'Datas'], ['l', 'Etiquetas'], ['1–9', 'Ligar/desligar etiqueta'], ['Espaço', 'Atribuir-me / remover-me'],
    ['< / >', 'Mover para a lista ao lado'], ['r', 'Repetir a última ação'], ['z', 'Desfazer'], ['⇧z', 'Refazer'], ['w', 'Menu do quadro'], ['⇧ + roda', 'Rolar na horizontal'], ['?', 'Atalhos']];
  shell.addEventListener('keydown', async (e) => {
    if (e.target.closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!S.board) return;
    const k = e.key;
    if (k === 'Escape') { if (pop) closePop(); else if (S.open) closeCard(); else if (filterActive(S.filter)) clearFilter(); return; }
    const id = S.open || hoveredCard();
    const a = id ? (S.open ? shell.querySelector('.fx-bside') || shell : anchorFor(id)) : shell.querySelector('.fx-bar');
    const handled = () => e.preventDefault();
    if (k === '?') { handled(); popover(shell.querySelector('.fx-bar'), 'Atalhos de teclado', el('div', { class: 'fx-col tight' }, ...HELP.map(([kk, t]) => el('div', { class: 'fx-mrow' }, el('kbd', { text: kk }), el('span', { text: t }))))); }
    else if (k === 'f') { handled(); filterPop(shell.querySelector('.fx-tbtn')); }
    else if (k === 'x') { handled(); clearFilter(); }
    else if (k === 'q') { handled(); const m = me(); if (m) { S.filter.members = S.filter.members.includes(m.id) ? [] : [m.id]; paintMain(); } }
    else if (k === 'w') { handled(); boardMenu(shell.querySelector('.fx-menu-btn')); }
    else if (k === 'b') { handled(); irParaQuadros(); }
    else if (k === 'z') { handled(); await (e.shiftKey ? redo() : undo()); }
    else if (k === 'Z') { handled(); await redo(); }
    else if (S.open) {
      if (k === 't') { handled(); shell.querySelector('.fx-btitle')?.focus(); }
      else if (k === 'd') { handled(); datesPop(a, id); }
      else if (k === 'l') { handled(); labelsPop(a, id); }
      else if (k === 'c' && !S.openCard?.archived) { handled(); await archiveCard(id); }
      else if (k === ' ') { handled(); if (me()) await toggleMember(id, me().id); }
      else if (/^[1-9]$/.test(k)) { handled(); const l = S.board.labels[Number(k) - 1]; if (l) await toggleLabel(id, l.id); }
      return;
    }
    if (k === 'j' || k === 'ArrowDown') { handled(); stepCard(1); }
    else if (k === 'k' || k === 'ArrowUp') { handled(); stepCard(-1); }
    else if (!id) return;
    else if (k === 'Enter') { handled(); openCard(id); }
    else if (k === 'n') { handled(); const at = cardById(id); S.composer = at.list.id; S.composerAt = at.list.cards.findIndex((c) => c.id === id); paintMain(); }
    else if (k === 't') {
      handled(); const n = anchorFor(id); const t = n.querySelector('.fc-title');
      const i = el('textarea', { class: 'fluxo-compose', rows: '2', 'aria-label': 'Título do cartão' }); i.value = cardById(id).card.title;
      i.onkeydown = async (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); await renameCard(id, i.value.trim()); } if (ev.key === 'Escape') { ev.stopPropagation(); paintMain(); } };
      i.onblur = () => paintMain();
      t.replaceWith(i); i.focus(); i.select();
    }
    else if (k === 'c') { handled(); await archiveCard(id); }
    else if (k === 'd') { handled(); S.openCard = (await invoke('fluxo_card_get', { id })); datesPop(anchorFor(id), id); }
    else if (k === 'l') { handled(); labelsPop(anchorFor(id), id); }
    else if (/^[1-9]$/.test(k)) { handled(); const l = S.board.labels[Number(k) - 1]; if (l) await toggleLabel(id, l.id); }
    else if (k === ' ') { handled(); if (me()) await toggleMember(id, me().id); }
    else if (k === '<' || k === '>' || k === ',' || k === '.') {
      handled(); const at = cardById(id); const li = S.board.lists.findIndex((l) => l.id === at.list.id); const to = S.board.lists[li + (k === '<' || k === ',' ? -1 : 1)];
      if (to) await moveCard(id, to.id, 0);
    }
    else if (k === 'r' && S.last) {
      handled();
      if (S.last.kind === 'label') await toggleLabel(id, S.last.id);
      else if (S.last.kind === 'member') await toggleMember(id, S.last.id);
      else if (S.last.kind === 'move') await moveCard(id, S.last.list, 0);
    }
  });
  // ⇧ + roda do mouse rola o quadro na horizontal (oficial); a roda sozinha também, quando o ponteiro está fora das listas
  main.addEventListener('wheel', (e) => {
    const board = main.querySelector('.fluxo-board');
    if (!board || !(e.shiftKey || !e.target.closest('.fluxo-cards'))) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { board.scrollLeft += e.deltaY; e.preventDefault(); }
  }, { passive: false });

  // menus da barra superior
  const criarQuadro = () => janelaCriar(main, { galeria: S.galeria, criar: async ({ title, modelo, bg }) => loadBoards(await call('fluxo_board_from_template', { title, modelo, bg })) });
  ctx.menus = () => [
    { label: 'Arquivo', items: [
      { label: 'Novo quadro…', disabled: !S.galeria, action: criarQuadro },
      'sep',
      { label: 'Exportar quadro em Markdown', disabled: !S.board, action: async () => { const p = await call('fluxo_export', { id: S.board.id }); toast('Exportado.'); ctx.openFile?.(p); } },
    ] },
    { label: 'Quadro', items: [
      { label: S.board?.share ? 'Quadro compartilhado…' : 'Compartilhar…', disabled: !S.board, action: () => compartilharPop(shell.querySelector('.fx-compartilhar') || shell) },
      { label: 'Filtro', kbd: 'F', disabled: !S.board, action: () => filterPop(shell.querySelector('.fx-tbtn') || shell) },
      { label: 'Alterar fundo', disabled: !S.board, action: alterarFundo },
      { label: 'Menu do quadro', kbd: 'W', disabled: !S.board, action: () => boardMenu(shell.querySelector('.fx-menu-btn') || shell) },
      'sep',
      { label: 'Desfazer', kbd: 'Z', disabled: !S.board, action: () => undo() },
      { label: 'Refazer', kbd: '⇧Z', disabled: !S.board, action: () => redo() },
      'sep',
      { label: 'Voltar para os quadros', kbd: 'B', disabled: !S.board, action: irParaQuadros },
      { label: 'Modelos', action: () => { S.aba = 'modelos'; irParaQuadros(); } },
    ] },
  ];

  reloadFn = async (p) => { if (!p?.quadro) return loadBoards(); await loadBoards(p.quadro); if (p.cartao && S.board?.id === p.quadro) await openCard(p.cartao).catch((e) => { S.open = null; toast(errMsg(e), true); }); return undefined; };
  let wasFocused = true;
  const onChange = () => {
    const now = wm.focusedWin()?.ctx === ctx;
    if (now && !wasFocused && !S.open) loadBoards().catch(() => {});
    if (now && !wasFocused && !S.rede.active) ligarRede(); // voltou do Arauto (entrou num servidor) ou do Cofre (desbloqueou)
    wasFocused = now;
  };
  wm.bus.addEventListener('change', onChange);
  // avisos do Rust: agrupados em 300 ms, um redesenho por leva
  let vivo = true, tRede = 0, unl = null;
  function agendar() { clearTimeout(tRede); tRede = setTimeout(() => { if (vivo) chegouDaRede().catch(() => {}); }, 300); }
  shell.addEventListener('focusout', () => setTimeout(aguardando, 0));
  const aoAviso = (e) => {
    const p = e?.payload || {};
    if (p.tipo === 'mudou' || p.tipo === 'entrada') agendar();
    else if (p.tipo === 'presenca') lerPessoas();
    else if (p.tipo === 'rede') invoke('ar_net_status').then((r) => { if (vivo) { S.rede = { ...r, erro: r.active ? '' : S.rede.erro }; S.pintarEquipe?.(); } }).catch(() => {});
  };
  parar = () => {
    vivo = false; clearTimeout(tRede); unl?.();
    wm.bus.removeEventListener('change', onChange);
    dizerQuadro(null);
    invoke('ar_net_stop', { owner: 'fluxo' }).catch(() => {}); // a rede continua se o Arauto estiver aberto
  };
  dono = ctx;
  try { unl = await listen('arauto', aoAviso); } catch { /* sem eventos (prévia) */ }
  await reloadFn(ctx.payload);
  await ligarRede();
  if (!vivo) invoke('ar_net_stop', { owner: 'fluxo' }).catch(() => {}); // fechou enquanto ligava
}

let reloadFn = null, parar = null, dono = null;
// voltar ao Fluxo pelo Dock/Merlim recarrega os quadros (podem ter mudado por outro caminho)
export function onOpen(opts) { reloadFn?.(opts?.payload)?.catch?.(() => {}); }
// `ctx` evita que o unmount atrasado de uma janela já fechada desmonte uma nova
export function unmount(ctx) { if (dono && ctx && dono !== ctx) return; reloadFn = null; parar?.(); parar = null; dono = null; }
