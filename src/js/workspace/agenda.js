// Agenda: calendário (Dia, Semana, Mês) com eventos repetidos e avisos, e lembretes. Tudo local (SQLite; ver
// src-tauri/src/agenda.rs). Importa/exporta .ics. Os avisos chegam como notificação do sistema mesmo com a Agenda fechada.
import { invoke, pickFile } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, abrirModal, fecharModal, encolhivel } from '../util.js';
import { ymd, ymdhm, parse, addDays, startOfDay, sameDay, monthGrid, viewRange, onDay, dayBox, layoutColumns, rangeTitle, timeOf, pad } from './agenda-core.js';
import { icon, iconBtn } from '../icons.js';

const COLORS = [['', 'Padrão'], ['azul', 'Azul'], ['verde', 'Verde'], ['amarelo', 'Amarelo'], ['laranja', 'Laranja'], ['vermelho', 'Vermelho'], ['roxo', 'Roxo'], ['celeste', 'Celeste'], ['rosa', 'Rosa']];
const FREQ = [['', 'Nunca'], ['daily', 'Todos os dias'], ['weekly', 'Toda semana'], ['monthly', 'Todo mês'], ['yearly', 'Todo ano']];
const REMIND = [[-1, 'Nenhum'], [0, 'Na hora do evento'], [5, '5 minutos antes'], [15, '15 minutos antes'], [30, '30 minutos antes'], [60, '1 hora antes'], [1440, '1 dia antes']];
const DOW = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const DOW_LONG = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

let inst = null;

export async function mount(root, ctx) {
  const S = { view: 'month', cursor: startOfDay(new Date()), occs: [], reminders: [], mini: startOfDay(new Date()) };
  const box = el('div', { class: 'ag', tabindex: '-1' });
  root.append(box);
  const call = (c, a) => invoke(c, a).catch((e) => { toast(errMsg(e), true); throw e; });

  async function load() {
    const [a, b] = viewRange(S.view, S.cursor);
    [S.occs, S.reminders] = await Promise.all([call('agenda_range', { from: ymdhm(a), to: ymdhm(b) }), call('reminders_list')]);
    paint();
  }
  const go = (delta) => {
    const c = new Date(S.cursor);
    if (S.view === 'month') c.setMonth(c.getMonth() + delta, 1); else c.setDate(c.getDate() + (S.view === 'week' ? 7 : 1) * delta);
    S.cursor = c; S.mini = new Date(c); load();
  };
  const setView = (v) => { S.view = v; load(); };
  const today = () => { S.cursor = startOfDay(new Date()); S.mini = new Date(S.cursor); load(); };

  // ---------- evento (criar/editar)
  function editEvent(ev = {}, at = null) {
    const base = at || (() => { const d = new Date(S.cursor); const n = new Date(); d.setHours(n.getHours() + 1, 0, 0, 0); return d; })();
    const st = ev.start ? parse(ev.start) : base;
    const en = ev.end ? parse(ev.end) : new Date(st.getTime() + 3600e3);
    const f = {};
    const title = f.title = el('input', { value: ev.title || '', placeholder: 'Novo evento', 'aria-label': 'Título' });
    const allDay = f.all = el('input', { type: 'checkbox', checked: !!ev.all_day });
    const sd = el('input', { type: 'date', value: ymd(st), 'aria-label': 'Data de início' }), stt = el('input', { type: 'time', value: `${pad(st.getHours())}:${pad(st.getMinutes())}`, 'aria-label': 'Hora de início' });
    const ed = el('input', { type: 'date', value: ymd(en), 'aria-label': 'Data de término' }), ett = el('input', { type: 'time', value: `${pad(en.getHours())}:${pad(en.getMinutes())}`, 'aria-label': 'Hora de término' });
    const syncTimes = () => { stt.hidden = ett.hidden = allDay.checked; };
    allDay.onchange = syncTimes; syncTimes();
    sd.onchange = () => { if (ed.value < sd.value) ed.value = sd.value; };
    const loc = el('input', { value: ev.location || '', placeholder: 'Local ou link da reunião', 'aria-label': 'Local' });
    const color = el('select', { 'aria-label': 'Cor' }, ...COLORS.map(([v, n]) => el('option', { value: v, text: n, selected: (ev.color || '') === v })));
    const freq = el('select', { 'aria-label': 'Repetir' }, ...FREQ.map(([v, n]) => el('option', { value: v, text: n, selected: (ev.freq || '') === v })));
    const until = el('input', { type: 'date', value: ev.until || '', 'aria-label': 'Repetir até', title: 'Até (opcional)' });
    const remind = el('select', { 'aria-label': 'Aviso' }, ...REMIND.map(([v, n]) => el('option', { value: String(v), text: n, selected: (ev.remind ?? (ev.id ? -1 : 15)) === v })));
    const notes = el('textarea', { rows: '3', placeholder: 'Observações', 'aria-label': 'Observações' }); notes.value = ev.notes || '';
    const done = () => { fecharModal(overlay); box.focus(); };
    const save = async () => {
      const event = { id: ev.id || 0, title: title.value, all_day: allDay.checked, start: allDay.checked ? sd.value : `${sd.value}T${stt.value || '09:00'}`,
        end: allDay.checked ? ed.value : `${ed.value}T${ett.value || '10:00'}`, location: loc.value, notes: notes.value, color: color.value, remind: Number(remind.value), freq: freq.value, until: freq.value ? until.value : '' };
      try { await invoke('agenda_event_save', { event }); done(); toast(ev.id ? 'Evento atualizado.' : 'Evento criado.'); S.cursor = startOfDay(parse(event.start)); load(); }
      catch (e) { toast(errMsg(e), true); }
    };
    const del = async () => {
      if (!(await confirmBox(ev.freq ? `Excluir “${ev.title}” e todas as repetições?` : `Excluir “${ev.title}”?`, { ok: 'Excluir' }))) return;
      await call('agenda_event_delete', { id: ev.id }); done(); load();
    };
    const row = (label, ...kids) => el('label', { class: 'ag-frow' }, el('span', { text: label }), el('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap' }, ...kids));
    const overlay = el('div', { class: 'share-overlay', onclick: (e) => { if (e.target === overlay) done(); } },
      el('div', { class: 'card col ag-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': ev.id ? 'Editar evento' : 'Novo evento' },
        title,
        el('label', { class: 'row' }, allDay, el('span', { text: 'Dia inteiro' })),
        row('Início', sd, stt), row('Término', ed, ett), row('Repetir', freq, until), row('Aviso', remind), row('Cor', color), row('Local', loc), notes,
        el('div', { class: 'row', style: 'justify-content:space-between' },
          ev.id ? el('button', { class: 'btn danger', text: 'Excluir', onclick: del }) : el('span'),
          el('div', { class: 'row' }, el('button', { class: 'btn', text: 'Cancelar', onclick: done }), el('button', { class: 'btn primary', text: 'Salvar', onclick: save })))));
    overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(); if (e.key === 'Enter' && (e.metaKey || e.target === title)) save(); });
    abrirModal(overlay); title.focus();
  }

  // ---------- partes
  const chip = (o, compact = true) => el('button', { class: 'ag-chip' + (o.all_day ? ' all' : '') + (o.color ? ' ag-c-' + o.color : ''), title: `${o.title}${o.location ? ' · ' + o.location : ''}`,
    onclick: (e) => { e.stopPropagation(); editEvent(o); } },
  !o.all_day && compact ? el('span', { class: 'ag-time', text: timeOf(o.occ_start) }) : null, el('span', { class: 'ag-ctitle', text: o.title }), o.freq ? el('span', { class: 'ag-rep', text: '↻', 'aria-label': 'repete' }) : null);

  function monthView() {
    const now = new Date(), m = S.cursor.getMonth();
    return el('div', { class: 'ag-month' },
      ...DOW_LONG.map((d) => el('div', { class: 'ag-dow', text: d })),
      ...monthGrid(S.cursor.getFullYear(), m).map((d) => {
        const list = onDay(S.occs, d);
        return el('div', { class: 'ag-cell' + (d.getMonth() !== m ? ' out' : '') + (sameDay(d, now) ? ' today' : ''), role: 'gridcell',
          ondblclick: () => { const t = new Date(d); t.setHours(9); editEvent({}, t); } },
        el('button', { class: 'ag-dnum', text: String(d.getDate()), 'aria-label': d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' }), onclick: () => { S.cursor = d; setView('day'); } }),
        ...list.slice(0, 3).map((o) => chip(o)),
        list.length > 3 ? el('button', { class: 'ag-more', text: `+${list.length - 3}`, onclick: () => { S.cursor = d; setView('day'); } }) : null);
      }));
  }

  function timeGrid(days) {
    const now = new Date();
    const allDayRow = el('div', { class: 'ag-allday', style: `grid-template-columns: 56px repeat(${days.length}, 1fr)` }, el('div', { class: 'ag-gutter muted', text: 'dia inteiro' }),
      ...days.map((d) => el('div', { class: 'ag-adcell' }, ...onDay(S.occs, d).filter((o) => o.all_day).map((o) => chip(o, false)))));
    const cols = days.map((d) => {
      const items = layoutColumns(onDay(S.occs, d).filter((o) => !o.all_day).map((o) => ({ ...dayBox(o, d), o })));
      const col = el('div', { class: 'ag-col' + (sameDay(d, now) ? ' today' : ''),
        onclick: (e) => { if (e.target !== col) return; const r = col.getBoundingClientRect(); const mins = Math.floor(((e.clientY - r.top) / r.height) * 1440 / 30) * 30; const t = new Date(d); t.setHours(0, mins, 0, 0); editEvent({}, t); } },
      ...items.map((it) => el('button', { class: 'ag-block' + (it.o.color ? ' ag-c-' + it.o.color : ''), style: `top:${it.top}%;height:${it.height}%;left:${(it.col / it.cols) * 100}%;width:${100 / it.cols}%`,
        title: it.o.title, onclick: () => editEvent(it.o) }, el('strong', { text: it.o.title }), el('span', { text: `${timeOf(it.o.occ_start)}–${timeOf(it.o.occ_end)}${it.o.location ? ' · ' + it.o.location : ''}` }))),
      sameDay(d, now) ? el('div', { class: 'ag-now', style: `top:${((now - startOfDay(now)) / 864e5) * 100}%` }) : null);
      return col;
    });
    const grid = el('div', { class: 'ag-tgrid', style: `grid-template-columns: 56px repeat(${days.length}, 1fr)` },
      el('div', { class: 'ag-hours' }, ...Array.from({ length: 24 }, (_, h) => el('div', { class: 'ag-hour muted', text: h ? `${pad(h)}:00` : '' }))), ...cols);
    const scroller = el('div', { class: 'ag-scroll' }, grid);
    requestAnimationFrame(() => { scroller.scrollTop = (scroller.scrollHeight / 24) * 7; });
    return el('div', { class: 'ag-week' },
      el('div', { class: 'ag-whead', style: `grid-template-columns: 56px repeat(${days.length}, 1fr)` }, el('div'),
        ...days.map((d) => el('button', { class: 'ag-wday' + (sameDay(d, now) ? ' today' : ''), onclick: () => { S.cursor = d; setView('day'); } }, el('span', { text: DOW_LONG[d.getDay()] }), el('strong', { text: String(d.getDate()) })))),
      allDayRow, scroller);
  }

  function miniMonth() {
    const m = S.mini.getMonth(), now = new Date();
    return el('div', { class: 'ag-mini' },
      el('div', { class: 'row', style: 'justify-content:space-between' },
        el('button', { class: 'ib', text: '‹', 'aria-label': 'Mês anterior', onclick: () => { S.mini = new Date(S.mini.getFullYear(), m - 1, 1); paint(); } }),
        el('strong', { text: S.mini.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }) }),
        el('button', { class: 'ib', text: '›', 'aria-label': 'Próximo mês', onclick: () => { S.mini = new Date(S.mini.getFullYear(), m + 1, 1); paint(); } })),
      el('div', { class: 'ag-mgrid' }, ...DOW.map((d) => el('span', { class: 'muted', text: d })),
        ...monthGrid(S.mini.getFullYear(), m).map((d) => el('button', { class: 'ag-md' + (d.getMonth() !== m ? ' out' : '') + (sameDay(d, now) ? ' today' : '') + (sameDay(d, S.cursor) ? ' sel' : ''),
          text: String(d.getDate()), onclick: () => { S.cursor = d; load(); } }))));
  }

  function remindersPanel() {
    const input = el('input', { placeholder: 'Novo lembrete', 'aria-label': 'Novo lembrete' });
    const at = el('input', { type: 'datetime-local', 'aria-label': 'Quando' });
    const add = async () => { if (!input.value.trim()) return; await call('reminder_save', { reminder: { id: 0, title: input.value, at: at.value, done: false, notes: '' } }); load(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
    const now = ymdhm(new Date());
    return el('section', { class: 'ag-rem' }, el('h4', { text: 'Lembretes' }),
      ...S.reminders.map((r) => el('div', { class: 'ag-ritem' + (r.done ? ' done' : '') + (!r.done && r.at && r.at < now ? ' late' : '') },
        el('input', { type: 'checkbox', checked: r.done, 'aria-label': r.title, onchange: async (e) => { await call('reminder_save', { reminder: { ...r, done: e.target.checked } }); load(); } }),
        el('span', { class: 'col', style: 'gap:0;flex:1;min-width:0' }, el('span', { class: 'ag-rt', text: r.title }),
          r.at ? el('span', { class: 'muted', text: parse(r.at).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: r.at.includes('T') ? '2-digit' : undefined, minute: r.at.includes('T') ? '2-digit' : undefined }) }) : null),
        el('button', { class: 'ib', text: '×', 'aria-label': `Excluir lembrete ${r.title}`, onclick: async () => { await call('reminder_delete', { id: r.id }); load(); } }))),
      el('div', { class: 'col', style: 'gap:4px' }, input, el('div', { class: 'row' }, at, el('button', { class: 'btn', text: 'Adicionar', onclick: add }))));
  }

  function paint() {
    const seg = (v, t, k) => el('button', { class: S.view === v ? 'on' : '', text: t, title: `${t} (${k})`, onclick: () => setView(v) });
    const days = S.view === 'week' ? Array.from({ length: 7 }, (_, i) => addDays(viewRange('week', S.cursor)[0], i)) : [S.cursor];
    clear(box).append(
      encolhivel(el('aside', { class: 'ag-side' }, el('button', { class: 'btn primary', 'aria-label': 'Novo evento', onclick: () => editEvent() }, icon('plus'), el('span', { class: 'lado-texto', 'aria-hidden': 'true', text: 'Novo evento' })),
        el('div', { class: 'lado-so-aberta ag-side-mais' }, miniMonth(), remindersPanel()),
        el('div', { class: 'row lado-so-aberta', style: 'margin-top:auto;flex-wrap:wrap' },
          iconBtn('upload', 'Importar calendário (.ics)', async () => { const p = await pickFile([{ name: 'Calendário', extensions: ['ics'] }]).catch(() => null); if (p) { const n = await call('agenda_import', { path: p }); toast(`${n} evento(s) importado(s).`); load(); } }),
          iconBtn('download', 'Exportar calendário (.ics)', async () => { const p = await call('agenda_export'); toast('Exportado para Downloads/Excalibur.'); ctx.openFile?.(p); }))), 'agenda', 'a coluna do calendário', { icones: true }),
      el('main', { class: 'ag-main' },
        el('header', { class: 'ag-head' },
          el('button', { class: 'btn', text: 'Hoje', title: 'Hoje (T)', onclick: today }),
          el('button', { class: 'ib', text: '‹', 'aria-label': 'Anterior (←)', onclick: () => go(-1) }), el('button', { class: 'ib', text: '›', 'aria-label': 'Próximo (→)', onclick: () => go(1) }),
          el('h2', { text: rangeTitle(S.view, S.cursor) }), el('div', { class: 'grow' }),
          el('div', { class: 'seg' }, seg('day', 'Dia', '⌘1'), seg('week', 'Semana', '⌘2'), seg('month', 'Mês', '⌘3'))),
        S.view === 'month' ? monthView() : timeGrid(days)));
    ctx.win.setTitle(rangeTitle(S.view, S.cursor));
  }

  box.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select')) return;
    const k = e.key;
    if ((e.metaKey || e.ctrlKey) && ['1', '2', '3'].includes(k)) { e.preventDefault(); setView({ 1: 'day', 2: 'week', 3: 'month' }[k]); }
    else if ((e.metaKey || e.ctrlKey) && k.toLowerCase() === 'n') { e.preventDefault(); editEvent(); }
    else if (k === 't' || k === 'T') today();
    else if (k === 'ArrowLeft') go(-1);
    else if (k === 'ArrowRight') go(1);
  });

  /** Vindo do grafo das Notas: vai ao dia e, se houver `evento`, abre esse compromisso. */
  async function irPara({ evento, quando }) {
    if (quando) { const d = startOfDay(parse(quando)); if (!Number.isNaN(+d)) { S.cursor = d; S.mini = new Date(d); } }
    await load();
    const o = evento && (S.occs.find((x) => x.id === evento && x.occ_start === quando) || S.occs.find((x) => x.id === evento));
    if (o) editEvent(o);
  }
  inst = { reload: load, irPara };
  box.focus();
  const p = ctx.payload;
  await (p?.evento || p?.quando ? irPara(p) : load());
}
export function onOpen(opts) { const p = opts?.payload; if (p?.evento || p?.quando) inst?.irPara(p); else inst?.reload(); }
export function unmount() { inst = null; }
