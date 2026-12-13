// Nova › Agente: organiza arquivos por taxonomia, encontra duplicatas e cria lembretes/compromissos a partir de frases.
// Regra de ouro: a Nova PROPÕE; nada é movido, apagado ou agendado sem o usuário conferir e confirmar.
// Movimentos podem ser desfeitos; cópias vão para a Lixeira do Excalibur (restauráveis). Ver src-tauri/src/organizer.rs.
import { invoke } from '../api.js';
import { criarPedido } from './nova-criar.js';
import { el, clear, toast, errMsg, confirmBox, fmtBytes } from '../util.js';
import { parseIntent } from './nova-intent.js';
import * as wm from '../windows/wm.js';

const FREQ_TXT = { daily: 'todos os dias', weekly: 'toda semana', monthly: 'todo mês', yearly: 'todo ano' };
const whenTxt = (at) => {
  if (!at) return 'sem data';
  const [d, t] = at.split('T');
  const [y, m, dd] = d.split('-').map(Number);
  return new Date(y, m - 1, dd).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }) + (t ? `, ${t}` : '');
};

/** Cartão de confirmação de um pedido de lembrete/compromisso. `onDone()` ao criar ou dispensar. */
export function intentCard(parsed, onDone = () => {}) {
  const title = el('input', { value: parsed.title, 'aria-label': 'Título' });
  const kind = el('select', { 'aria-label': 'Tipo' }, el('option', { value: 'reminder', text: 'Lembrete', selected: parsed.kind === 'reminder' }), el('option', { value: 'event', text: 'Compromisso na Agenda', selected: parsed.kind === 'event' }));
  const at = el('input', { type: parsed.at.includes('T') || !parsed.at ? 'datetime-local' : 'date', value: parsed.at, 'aria-label': 'Quando' });
  const create = async () => {
    if (!title.value.trim()) return toast('Dê um título.', true);
    try {
      if (kind.value === 'event') {
        if (!at.value) return toast('Escolha a data do compromisso.', true);
        await criarPedido({ kind: 'event', title: title.value, at: at.value, freq: parsed.freq || '' });
        toast(`Compromisso criado na Agenda${parsed.freq ? ` (${FREQ_TXT[parsed.freq]})` : ''}.`);
      } else {
        await criarPedido({ kind: 'reminder', title: title.value, at: at.value });
        toast('Lembrete criado. Você recebe um aviso na hora.');
      }
      card.remove(); onDone(true);
    } catch (e) { toast(errMsg(e), true); }
  };
  const card = el('div', { class: 'nv-intent', role: 'group', 'aria-label': 'Confirmar pedido' },
    el('div', { class: 'nv-intent-head' }, el('strong', { text: 'A Nova entendeu:' }), el('span', { class: 'muted', text: `${parsed.kind === 'event' ? 'compromisso' : 'lembrete'} · ${whenTxt(parsed.at)}${parsed.freq ? ' · ' + FREQ_TXT[parsed.freq] : ''}` })),
    el('div', { class: 'nv-intent-row' }, title, kind, at),
    el('div', { class: 'row', style: 'justify-content:flex-end' },
      el('button', { class: 'btn', text: 'Dispensar', onclick: () => { card.remove(); onDone(false); } }),
      el('button', { class: 'btn primary', text: 'Criar', onclick: create })));
  return card;
}

export async function mountAgent(box) {
  const S = { places: [], raiz: '', plan: null, sel: new Set(), dups: null, keep: new Map(), lastBatch: null, busy: '' };
  try { S.places = await invoke('fs_places'); } catch { S.places = []; }
  try { const a = await invoke('acesso_estado'); S.raiz = a.arvore || a.modo !== 'todo' ? a.inicio : ''; } catch { /* sem árvore */ }
  S.places = S.places.filter((p) => S.raiz && (p.path === S.raiz || p.path.startsWith(S.raiz + '/'))); // o organizador só atua na árvore (#242)
  // pelo id: na árvore do Excalibur (#238) a pasta do que chega se chama Entrada, não Downloads
  const ID = { 'Início': 'inicio', Mesa: 'mesa', Documentos: 'documentos', Downloads: 'downloads', Imagens: 'imagens', Músicas: 'musicas', Filmes: 'videos', Vídeos: 'videos' };
  const lugar = (n) => S.places.find((p) => p.id === ID[n] && p.exists !== false), place = (n) => lugar(n)?.path;
  const fsel = (names, on) => el('div', { class: 'row nv-folders', style: 'flex-wrap:wrap' }, ...names.filter(place).map((n) => el('label', { class: 'row', style: 'gap:4px' }, el('input', { type: 'checkbox', checked: on.includes(n), value: place(n) }), el('span', { text: lugar(n).name }))));
  const chosen = (node) => [...node.querySelectorAll('input:checked')].map((i) => i.value);
  const short = (p) => { const h = place('Início') || ''; return p.startsWith(h) ? '~' + p.slice(h.length) : p; };

  // ---------- organizar
  const orgFolders = fsel(['Mesa', 'Downloads'], ['Mesa', 'Downloads']);
  const orgOut = el('div');
  async function analyze() {
    S.busy = 'org'; paintOrg();
    try { S.plan = await invoke('org_plan', { dirs: chosen(orgFolders), root: S.raiz }); S.sel = new Set(S.plan.map((m) => m.from)); }
    catch (e) { toast(errMsg(e), true); S.plan = null; }
    S.busy = ''; paintOrg();
  }
  async function apply() {
    const moves = S.plan.filter((m) => S.sel.has(m.from));
    if (!moves.length) return;
    if (!(await confirmBox(`Mover ${moves.length} arquivo(s) para as pastas propostas? Dá para desfazer depois.`, { ok: 'Mover', danger: false }))) return;
    try { const [batch, n] = await invoke('org_apply', { moves, root: S.raiz }); S.lastBatch = batch; S.plan = null; toast(`${n} arquivo(s) organizado(s).`); }
    catch (e) { toast(errMsg(e), true); }
    paintOrg();
  }
  function paintOrg() {
    clear(orgOut);
    if (S.busy === 'org') return orgOut.append(el('div', { class: 'muted', text: 'Analisando…' }));
    if (S.lastBatch) orgOut.append(el('div', { class: 'nv-done' }, el('span', { text: 'Arquivos organizados.' }),
      el('button', { class: 'btn', text: 'Desfazer', onclick: async () => { const n = await invoke('org_undo', { batch: S.lastBatch }); S.lastBatch = null; toast(`${n} arquivo(s) voltaram para o lugar.`); paintOrg(); } }),
      el('button', { class: 'btn', text: 'Abrir no Acervo', onclick: () => wm.open('files') })));
    if (!S.plan) return;
    if (!S.plan.length) return orgOut.append(el('div', { class: 'muted', text: 'Nada para organizar: as pastas escolhidas já estão em ordem.' }));
    const groups = {};
    S.plan.forEach((m) => (groups[m.category] ||= []).push(m));
    orgOut.append(
      el('div', { class: 'muted', style: 'font-size:12px', text: `${S.plan.length} arquivo(s) soltos. Desmarque o que deve ficar onde está.` }),
      ...Object.entries(groups).map(([cat, ms]) => el('details', { class: 'nv-group', open: ms.length <= 8 },
        el('summary', {}, el('strong', { text: cat }), el('span', { class: 'muted', text: ` · ${ms.length} · ${fmtBytes(ms.reduce((s, m) => s + m.size, 0))}` })),
        ...ms.map((m) => el('label', { class: 'nv-file' }, el('input', { type: 'checkbox', checked: S.sel.has(m.from), onchange: (e) => { if (e.target.checked) S.sel.add(m.from); else S.sel.delete(m.from); } }),
          el('span', { class: 'nv-name', text: m.from.split('/').pop(), title: `${short(m.from)} → ${short(m.to)}` }), el('span', { class: 'muted', text: fmtBytes(m.size) }))))),
      el('div', { class: 'row', style: 'justify-content:flex-end' }, el('button', { class: 'btn', text: 'Cancelar', onclick: () => { S.plan = null; paintOrg(); } }), el('button', { class: 'btn primary', text: 'Mover os marcados', onclick: apply })));
  }

  // ---------- duplicatas
  const dupFolders = fsel(['Downloads', 'Mesa', 'Documentos', 'Imagens'], ['Downloads', 'Mesa', 'Documentos']);
  const dupOut = el('div');
  async function scan() {
    S.busy = 'dup'; paintDup();
    try { S.dups = await invoke('dup_scan', { dirs: chosen(dupFolders) }); S.keep = new Map(S.dups.map((g, i) => [i, g[0].path])); }
    catch (e) { toast(errMsg(e), true); S.dups = null; }
    S.busy = ''; paintDup();
  }
  async function trash() {
    const choices = S.dups.map((g, i) => ({ keep: S.keep.get(i), remove: g.map((f) => f.path).filter((p) => p !== S.keep.get(i)) }));
    const n = choices.reduce((s, c) => s + c.remove.length, 0);
    if (!(await confirmBox(`Mover ${n} cópia(s) para a Lixeira do Excalibur? Uma cópia de cada arquivo fica onde está, e a Lixeira permite restaurar.`, { ok: 'Mover para a Lixeira', danger: false }))) return;
    try { const [k, bytes] = await invoke('dup_trash', { choices }); toast(`${k} cópia(s) na Lixeira · ${fmtBytes(bytes)} liberados ao esvaziar.`); S.dups = null; }
    catch (e) { toast(errMsg(e), true); }
    paintDup();
  }
  function paintDup() {
    clear(dupOut);
    if (S.busy === 'dup') return dupOut.append(el('div', { class: 'muted', text: 'Comparando conteúdos… (pode levar alguns segundos)' }));
    if (!S.dups) return;
    if (!S.dups.length) return dupOut.append(el('div', { class: 'muted', text: 'Nenhuma duplicata encontrada.' }));
    const waste = S.dups.reduce((s, g) => s + g[0].size * (g.length - 1), 0);
    dupOut.append(el('div', { class: 'muted', style: 'font-size:12px', text: `${S.dups.length} grupo(s) de arquivos idênticos · ${fmtBytes(waste)} em cópias. Escolha qual manter em cada grupo.` }),
      ...S.dups.slice(0, 200).map((g, i) => el('div', { class: 'nv-group' },
        el('strong', { text: g[0].path.split('/').pop() }), el('span', { class: 'muted', text: ` · ${fmtBytes(g[0].size)} × ${g.length}` }),
        ...g.map((f) => el('label', { class: 'nv-file' }, el('input', { type: 'radio', name: 'dup' + i, checked: S.keep.get(i) === f.path, onchange: () => S.keep.set(i, f.path) }),
          el('span', { class: 'nv-name', text: short(f.path) }), el('span', { class: 'muted', text: S.keep.get(i) === f.path ? 'manter' : '' }))))),
      el('div', { class: 'row', style: 'justify-content:flex-end' }, el('button', { class: 'btn', text: 'Cancelar', onclick: () => { S.dups = null; paintDup(); } }), el('button', { class: 'btn primary', text: 'Mover cópias para a Lixeira', onclick: trash })));
  }

  // ---------- lembretes por frase + hoje
  const ask = el('input', { placeholder: 'Ex.: me lembra de pagar o aluguel dia 5 às 9h', 'aria-label': 'Pedido de lembrete ou compromisso' });
  const askOut = el('div');
  const today = el('div', { class: 'col', style: 'gap:2px' });
  async function paintToday() {
    const d = new Date(), p = (n) => String(n).padStart(2, '0'), day = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, t = new Date(d.getTime() + 864e5), next = `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
    let occ = [], rems = [];
    try { [occ, rems] = await Promise.all([invoke('agenda_range', { from: day + 'T00:00', to: next + 'T00:00' }), invoke('reminders_list')]); } catch { /* ignora */ }
    rems = rems.filter((r) => !r.done && (!r.at || r.at.slice(0, 10) <= day));
    clear(today).append(...(occ.length || rems.length ? [
      ...occ.map((o) => el('div', { class: 'nv-file' }, el('span', { class: 'muted', text: o.all_day ? 'dia todo' : o.occ_start.slice(11, 16) }), el('span', { class: 'nv-name', text: o.title }))),
      ...rems.map((r) => el('label', { class: 'nv-file' }, el('input', { type: 'checkbox', onchange: async () => { await invoke('reminder_save', { reminder: { ...r, done: true } }); paintToday(); } }), el('span', { class: 'nv-name', text: r.title }), el('span', { class: 'muted', text: r.at ? r.at.slice(11, 16) || 'hoje' : '' }))),
    ] : [el('span', { class: 'muted', text: 'Nada para hoje.' })]));
  }
  const submitAsk = () => {
    if (!ask.value.trim()) return;
    clear(askOut).append(intentCard(parseIntent(ask.value), (ok) => { if (ok) { ask.value = ''; paintToday(); } }));
  };
  ask.addEventListener('keydown', (e) => { if (e.key === 'Enter') submitAsk(); });

  const card = (title, desc, ...kids) => el('section', { class: 'nv-card' }, el('h3', { text: title }), el('p', { class: 'muted', text: desc }), ...kids);
  clear(box).append(el('div', { class: 'nv-agent' },
    card('Hoje', 'Seus compromissos e lembretes de hoje.', today, el('button', { class: 'btn', text: 'Abrir a Agenda', onclick: () => wm.open('agenda') })),
    card('Lembretes e compromissos', 'Escreva como falaria. A Nova monta o lembrete e você confere antes de criar.', el('div', { class: 'row' }, ask, el('button', { class: 'btn primary', text: 'Entender', onclick: submitAsk })), askOut),
    ...(!S.raiz ? [card('Organizar arquivos', 'O organizador e a busca de duplicatas só mexem nas pastas do Excalibur, e você ainda usa as do Mac.',
      el('div', { class: 'row' }, el('button', { class: 'btn', text: 'Criar as pastas em Ajustes', onclick: () => wm.open('settings', { payload: { section: 'arquivos' } }) })))] : [
    card('Organizar arquivos', 'Arquivos soltos da Mesa e da Entrada vão para as pastas do Excalibur: Documentos/PDFs, Imagens/Fotos, Livros, Músicas… Pastas e arquivos recém-baixados ficam onde estão.',
      orgFolders, el('div', { class: 'row' }, el('button', { class: 'btn primary', text: 'Analisar', onclick: analyze })), orgOut),
    card('Arquivos duplicados', 'Compara o conteúdo (não só o nome). Uma cópia de cada fica; as outras vão para a Lixeira do Excalibur.',
      dupFolders, el('div', { class: 'row' }, el('button', { class: 'btn primary', text: 'Procurar duplicatas', onclick: scan })), dupOut)])));
  paintToday();
}
