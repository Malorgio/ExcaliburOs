// Hub (CRM): Início, Funil, Leads, Contas, Contatos, Atividades e Marketing. Dados no SQLite local (hub.rs).
// Modelo inspirado no SuiteCRM, reescrito do zero. Integra com o Operador (cliente, proposta; aceite → ganha),
// a Agenda (atividades com data viram evento ou lembrete) e o Courier (escrever e-mail; o envio vira atividade).
// Desde a decisão #144 não é mais um app: os módulos CRM e Marketing do Camelot montam esta tela com só as suas seções.
// Todo texto vindo do banco entra por textContent (el()); nada de HTML guardado.
import { invoke, pickSave, pickFile } from '../../../api.js';
import { el, clear, toast, errMsg, confirmBox, overlayHooks, encolhivel, usarCss } from '../../../util.js';
import { popMenu } from '../../../desktop/menu.js';
import { parseMoney, fmtMoney, thisMonth } from '../../../workspace/controle-core.js';
import {
  STAGES, STAGE_LABEL, stageProbability, isClosed, neighborStage, ACCOUNT_KINDS, LEAD_STATUS, LEAD_SOURCES, ACTIVITY_KINDS, PARENT_LABEL,
  isOpenLead, forecast, wonIn, byStage, activityState, ACTIVITY_STATE, fmtDue, search, contactsCsv, initials, ymdOf, fmtDoc,
  agendaMirror, emailDraft, parseCsv, guessMapping, buildImportRows, IMPORT_FIELDS,
} from './hub-core.js';

const SECTIONS = [
  ['inicio', 'Início', '<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-5h4v5"/>'],
  ['funil', 'Funil', '<path d="M4 5h16l-6 7.5V19l-4 1.5v-8z"/>'],
  ['leads', 'Leads', '<circle cx="10" cy="8" r="3.2"/><path d="M4 19.5c.6-3.3 3-5.2 6-5.2 1.3 0 2.5.3 3.5 1"/><path d="M17.5 13.5v6M14.5 16.5h6"/>'],
  ['contas', 'Contas', '<path d="M4 21V5l8-2v18M12 9h8v12H4"/><path d="M8 8v.01M8 12v.01M8 16v.01M16 13v.01M16 17v.01"/>'],
  ['contatos', 'Contatos', '<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="10" r="2.6"/><path d="M8 17c.6-2 2.1-3 4-3s3.4 1 4 3"/>'],
  ['atividades', 'Atividades', '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 12l2.5 2.5L16 9"/>'],
  ['marketing', 'Marketing', '<path d="M4 10v4h3l6 4V6l-6 4z"/><path d="M16.5 9.5a3.5 3.5 0 0 1 0 5"/><path d="M7 14l1 5h2.5l-1-4.4"/>'],
];
const svg = (d) => { const v = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); v.setAttribute('viewBox', '0 0 24 24'); v.setAttribute('aria-hidden', 'true'); v.innerHTML = d; return v; }; // SVG estático
const money = (c) => fmtMoney(c || 0);
const opts = (obj) => Object.entries(obj);
const PROPOSAL_STATUS = { rascunho: 'Rascunho', enviada: 'Enviada', aceita: 'Aceita', recusada: 'Recusada' };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const toInput = (cents) => (cents != null ? (cents / 100).toFixed(2).replace('.', ',') : '');

/** Formulário em diálogo. fields: [{ key, label, type?, value?, options?, hint?, money?, required? }] → objeto ou null. */
function formDialog(title, fields, { ok = 'Salvar', width = 480, extra = null } = {}) {
  return new Promise((resolve) => {
    const inputs = {};
    const done = (v) => { overlay.remove(); overlayHooks.pop(); resolve(v); };
    const body = el('div', { class: 'col', style: 'gap:10px' }, ...fields.map((f) => {
      let i;
      if (f.type === 'select') i = el('select', { 'aria-label': f.label }, ...f.options.map(([v, n]) => el('option', { value: String(v), text: n, selected: String(f.value ?? '') === String(v) })));
      else if (f.type === 'textarea') { i = el('textarea', { rows: '4', 'aria-label': f.label }); i.value = f.value ?? ''; }
      else if (f.type === 'checkbox') i = el('input', { type: 'checkbox', class: 'sw', checked: f.value ? true : null, 'aria-label': f.label });
      else i = el('input', { type: f.type || 'text', value: f.money ? toInput(f.value) : String(f.value ?? ''), 'aria-label': f.label, placeholder: f.placeholder || '', inputmode: f.money ? 'decimal' : null, min: f.min ?? null, max: f.max ?? null });
      inputs[f.key] = i;
      if (f.type === 'checkbox') return el('label', { class: 'st-row' }, el('span', { style: 'flex:1', text: f.label }), i);
      return el('label', { class: 'col', style: 'gap:4px' }, el('span', { class: 'muted', style: 'font-size:12px', text: f.label + (f.required ? ' *' : '') }), i, f.hint ? el('span', { class: 'muted', style: 'font-size:11px', text: f.hint }) : null);
    }), extra);
    const submit = () => {
      const out = {};
      for (const f of fields) {
        const i = inputs[f.key];
        if (f.type === 'checkbox') out[f.key] = i.checked;
        else if (f.money) { const v = parseMoney(i.value || '0'); if (v == null) { toast(`${f.label}: valor inválido.`, true); i.focus(); return; } out[f.key] = v; }
        else if (f.type === 'number') out[f.key] = Number(i.value);
        else out[f.key] = i.value;
        if (f.required && !String(out[f.key]).trim()) { toast(`Preencha: ${f.label}.`, true); i.focus(); return; }
      }
      done(out);
    };
    const overlay = el('div', { class: 'share-overlay', onclick: (e) => { if (e.target === overlay) done(null); } },
      el('div', { class: 'card col', style: `width:min(${width}px, calc(100vw - 32px));max-height:86vh;overflow:auto`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        el('h3', { style: 'margin:0', text: title }), body,
        el('div', { class: 'row', style: 'justify-content:flex-end' }, el('button', { class: 'btn', text: 'Cancelar', onclick: () => done(null) }), el('button', { class: 'btn primary', text: ok, onclick: submit }))));
    overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(null); if (e.key === 'Enter' && e.target.tagName === 'INPUT') submit(); });
    overlayHooks.push();
    document.body.append(overlay);
    overlay.querySelector('input, select, textarea')?.focus();
  });
}

/**
 * Monta o CRM em `root`. Todo o estado fica neste fechamento (várias janelas do Camelot ao mesmo tempo).
 * opcoes: { secoes?: ids visíveis, titulo?, lado?: chave do encolher, voltar?: () => void (botão "Camelot"),
 *           fora?: (base, secao, payload) => void (seção que mora em outro módulo) }.
 * Devolve o controle { go, reload, off }; `off` solta o evento e o Marketing.
 */
export async function montar(root, ctx, opcoes = {}) {
  await Promise.all([usarCss('operador'), usarCss('hub')]);
  const visiveis = SECTIONS.filter(([k]) => !opcoes.secoes || opcoes.secoes.includes(k));
  const pedida = ctx?.payload?.section;
  let mk = null; // módulo do Marketing, quando aberto
  const S = { sec: visiveis.some(([k]) => k === pedida) ? pedida : visiveis[0][0], d: { accounts: [], contacts: [], leads: [], opps: [], activities: [] }, detail: null, q: '', leadFilter: 'abertos', actFilter: 'pendentes' };
  // ficha pedida por outro módulo (ex.: Contatos do Camelot): { kind: 'conta'|'contato'|'lead'|'oportunidade', id }
  const fichaPedida = ctx?.payload?.detail;
  if (fichaPedida?.kind && fichaPedida.id) S.detail = { kind: fichaPedida.kind, id: fichaPedida.id };
  const nav = el('nav', { class: 'st-nav', 'aria-label': `Seções de ${opcoes.titulo || 'Hub'}` });
  encolhivel(nav, opcoes.lado || 'hub', 'as seções', { icones: true }); // decisão #132
  const page = el('div', { class: 'page col st-page op-page hub-page' });
  root.append(el('div', { class: 'st op hub' }, nav, el('div', { class: 'st-scroll' }, page)));

  const call = async (cmd, args) => { try { return await invoke(cmd, args); } catch (e) { toast(errMsg(e), true); throw e; } };
  async function load() { try { S.d = await invoke('hub_all'); } catch (e) { toast(errMsg(e), true); } }
  const reload = async () => { await load(); paint(); };

  const byId = (list, id) => (id ? S.d[list].find((x) => x.id === id) : null);
  const accountName = (id) => byId('accounts', id)?.name || '';
  const contactName = (id) => byId('contacts', id)?.name || '';
  const parentName = (a) => {
    if (!a.parent_kind) return '';
    const x = { conta: byId('accounts', a.parent_id), contato: byId('contacts', a.parent_id), lead: byId('leads', a.parent_id), oportunidade: byId('opps', a.parent_id) }[a.parent_kind];
    return x ? `${PARENT_LABEL[a.parent_kind]}: ${x.name || x.title}` : '';
  };
  const head = (title, ...actions) => el('div', { class: 'op-head' }, el('h2', { text: title }), el('div', { class: 'grow' }), ...actions);
  const chip = (text, cls) => el('span', { class: 'op-chip ' + (cls || ''), text });
  const table = (cols, rows, empty) => rows.length
    ? el('div', { class: 'op-table', role: 'table', style: `--grid:${cols.map((c, i) => c.w || (i === 0 && !c.num ? '2fr' : '1fr')).join(' ')}` }, el('div', { class: 'op-tr op-th', role: 'row' }, ...cols.map((c) => el('span', { role: 'columnheader', class: c.num ? 'num' : '', text: c.label }))),
      ...rows.map((r) => el('div', { class: 'op-tr' + (r.onclick ? ' click' : ''), role: 'row', tabindex: r.onclick ? '0' : null, onclick: r.onclick, onkeydown: (e) => { if (e.key === 'Enter' && r.onclick) r.onclick(); }, oncontextmenu: r.menu ? (e) => { e.preventDefault(); popMenu(e.clientX, e.clientY, r.menu); } : null },
        ...r.cells.map((c, i) => (c instanceof Node ? el('span', { class: cols[i].num ? 'num' : '' }, c) : el('span', { class: cols[i].num ? 'num' : '', text: String(c ?? '') }))))))
    : el('div', { class: 'empty op-empty', text: empty });
  const searchBox = (placeholder) => {
    const i = el('input', { type: 'search', class: 'hub-search', placeholder, value: S.q, 'aria-label': placeholder });
    i.addEventListener('input', () => { S.q = i.value; const pos = i.selectionStart; paint(); const n = page.querySelector('.hub-search'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } });
    return i;
  };
  const tabs = (value, list, onpick) => el('div', { class: 'seg', role: 'tablist' }, ...list.map(([k, n]) => el('button', { role: 'tab', 'aria-selected': value === k ? 'true' : 'false', class: value === k ? 'on' : '', text: n, onclick: () => onpick(k) })));
  const show = (kind, id) => { S.detail = { kind, id }; paint(); page.parentElement.scrollTop = 0; };
  const back = (label) => el('button', { class: 'btn', text: `‹ ${label}`, onclick: () => { S.detail = null; paint(); } });
  const field = (label, value) => (value ? el('div', { class: 'hub-field' }, el('span', { class: 'muted', text: label }), el('span', { text: value })) : null);
  const accountOptions = () => [['', 'Sem conta'], ...S.d.accounts.map((a) => [a.id, a.name])];
  const contactOptions = (account) => [['', 'Sem contato'], ...S.d.contacts.filter((c) => !account || c.account === account).map((c) => [c.id, c.name])];
  const numOrNull = (v) => (v ? Number(v) : null);

  // ---------- edição
  async function editAccount(a = { id: 0, kind: 'cliente' }) {
    const v = await formDialog(a.id ? 'Editar conta' : 'Nova conta', [
      { key: 'name', label: 'Nome da empresa ou pessoa', value: a.name, required: true },
      { key: 'kind', label: 'Tipo', type: 'select', value: a.kind, options: opts(ACCOUNT_KINDS) },
      { key: 'industry', label: 'Ramo de atividade', value: a.industry },
      { key: 'doc', label: 'CNPJ ou CPF', value: fmtDoc(a.doc), hint: 'Opcional; os dígitos verificadores são conferidos.' },
      { key: 'email', label: 'E-mail', type: 'email', value: a.email },
      { key: 'phone', label: 'Telefone', type: 'tel', value: a.phone },
      { key: 'website', label: 'Site', value: a.website, placeholder: 'empresa.com.br' },
      { key: 'city', label: 'Cidade', value: a.city },
      { key: 'notes', label: 'Observações', type: 'textarea', value: a.notes },
    ]);
    if (!v) return null;
    try { const id = await call('hub_account_save', { account: { ...a, ...v } }); await reload(); return id; } catch { return null; }
  }
  async function editContact(c = { id: 0 }) {
    const v = await formDialog(c.id ? 'Editar contato' : 'Novo contato', [
      { key: 'name', label: 'Nome', value: c.name, required: true },
      { key: 'account', label: 'Conta', type: 'select', value: c.account ?? '', options: accountOptions() },
      { key: 'role', label: 'Cargo', value: c.role },
      { key: 'email', label: 'E-mail', type: 'email', value: c.email },
      { key: 'phone', label: 'Telefone', type: 'tel', value: c.phone },
      { key: 'notes', label: 'Observações', type: 'textarea', value: c.notes },
    ]);
    if (!v) return;
    try { await call('hub_contact_save', { contact: { ...c, ...v, account: numOrNull(v.account) } }); await reload(); } catch { /* toast */ }
  }
  async function editLead(l = { id: 0, status: 'novo', source: 'site' }) {
    const statusOpts = opts(LEAD_STATUS).filter(([k]) => k !== 'convertido' || l.status === 'convertido');
    const v = await formDialog(l.id ? 'Editar lead' : 'Novo lead', [
      { key: 'name', label: 'Nome', value: l.name, required: true },
      { key: 'company', label: 'Empresa', value: l.company, hint: 'Na conversão vira (ou encontra) a conta com este nome.' },
      { key: 'email', label: 'E-mail', type: 'email', value: l.email },
      { key: 'phone', label: 'Telefone', type: 'tel', value: l.phone },
      { key: 'source', label: 'Origem', type: 'select', value: l.source, options: opts(LEAD_SOURCES) },
      { key: 'status', label: 'Situação', type: 'select', value: l.status, options: statusOpts },
      { key: 'notes', label: 'Observações', type: 'textarea', value: l.notes },
    ]);
    if (!v) return;
    try { await call('hub_lead_save', { lead: { ...l, ...v } }); await reload(); } catch { /* toast */ }
  }
  async function editOpp(o = { id: 0, stage: 'prospeccao', probability: 10, amount: 0 }) {
    const v = await formDialog(o.id ? 'Editar oportunidade' : 'Nova oportunidade', [
      { key: 'title', label: 'Título', value: o.title, required: true, placeholder: 'Ex.: Site institucional' },
      { key: 'account', label: 'Conta', type: 'select', value: o.account ?? '', options: accountOptions() },
      { key: 'contact', label: 'Contato', type: 'select', value: o.contact ?? '', options: contactOptions(o.account) },
      { key: 'amount', label: 'Valor (R$)', money: true, value: o.amount },
      { key: 'stage', label: 'Etapa', type: 'select', value: o.stage, options: STAGES.map(([k, n]) => [k, n]) },
      { key: 'probability', label: 'Probabilidade (%)', type: 'number', min: '0', max: '100', value: o.probability, hint: 'Ao mudar de etapa pelo quadro, volta ao padrão da etapa. Ganha = 100%, perdida = 0%.' },
      { key: 'close_date', label: 'Fechamento previsto', type: 'date', value: o.close_date },
      { key: 'notes', label: 'Observações', type: 'textarea', value: o.notes },
    ]);
    if (!v) return;
    // etapa trocada no formulário e probabilidade intocada → usa a padrão da nova etapa
    const probability = v.stage !== o.stage && v.probability === o.probability ? stageProbability(v.stage) : v.probability;
    try { await call('hub_opp_save', { opp: { ...o, ...v, probability, account: numOrNull(v.account), contact: numOrNull(v.contact) } }); await reload(); } catch { /* toast */ }
  }
  async function editActivity(a = { id: 0, kind: 'tarefa', parent_kind: '', parent_id: null, done: false, in_agenda: true }) {
    const [date, time] = (a.due || '').split('T');
    const kinds = opts(ACTIVITY_KINDS).filter(([k]) => k !== 'email' || a.kind === 'email'); // e-mail nasce do Courier
    const v = await formDialog(a.id ? 'Editar atividade' : 'Nova atividade', [
      { key: 'kind', label: 'Tipo', type: 'select', value: a.kind, options: kinds },
      { key: 'subject', label: 'Assunto', value: a.subject, required: true },
      { key: 'date', label: 'Data', type: 'date', value: date || '' },
      { key: 'time', label: 'Horário (opcional)', type: 'time', value: time || '' },
      { key: 'done', label: 'Concluída', type: 'checkbox', value: a.done },
      { key: 'in_agenda', label: 'Mostrar na Agenda', type: 'checkbox', value: a.in_agenda !== false, hint: 'Reunião ou ligação com horário vira evento (aviso 15 min antes); o resto com data vira lembrete.' },
      { key: 'notes', label: 'Detalhes', type: 'textarea', value: a.notes },
    ], { width: 440 });
    if (!v) return;
    if (v.time && !v.date) return toast('Informe a data do horário.', true);
    const due = v.date ? (v.time ? `${v.date}T${v.time}` : v.date) : '';
    try {
      await call('hub_activity_save', { activity: { ...a, kind: v.kind, subject: v.subject, due, done: v.done, notes: v.notes, in_agenda: v.in_agenda } });
      await reload();
      const m = agendaMirror({ kind: v.kind, due, in_agenda: v.in_agenda });
      if (m && !v.done) toast(m === 'evento' ? 'Salva. Está na Agenda como evento.' : 'Salva. Está na Agenda como lembrete.');
    } catch { /* toast */ }
  }
  async function remove(kind, id, what) {
    if (!(await confirmBox(`Excluir ${what}? As atividades ligadas também saem. Isso não pode ser desfeito.`, { ok: 'Excluir' }))) return;
    try { await call('hub_delete', { kind, id }); S.detail = null; await reload(); toast('Excluído.'); } catch { /* toast */ }
  }
  async function convertLead(l) {
    const v = await formDialog(`Converter ${l.name}`, [
      { key: 'opp', label: 'Criar também uma oportunidade', type: 'checkbox', value: true },
      { key: 'title', label: 'Título da oportunidade', value: l.company || l.name },
      { key: 'amount', label: 'Valor estimado (R$)', money: true, value: 0 },
    ], { ok: 'Converter' });
    if (!v) return;
    try {
      const r = await call('hub_lead_convert', { id: l.id, createOpp: v.opp, oppTitle: v.title, amount: v.amount });
      await load();
      toast(r.account ? 'Lead convertido em conta, contato' + (r.opp ? ' e oportunidade.' : '.') : 'Lead convertido em contato' + (r.opp ? ' e oportunidade.' : '.'));
      show('contato', r.contact);
    } catch { /* toast */ }
  }
  async function toOperador(a) {
    try { await call('hub_account_to_operador', { id: a.id }); await reload(); toast('Cliente cadastrado em Vendas.'); } catch { /* toast */ }
  }
  async function toProposal(o) {
    if (o.op_proposal) return openProposal(o);
    try {
      const proposal = await call('hub_opp_to_proposal', { id: o.id });
      await reload();
      openProposal({ op_proposal: proposal });
      toast('Rascunho de proposta criado em Vendas. Quando o cliente aceitar lá, a oportunidade vira ganha aqui.');
    } catch { /* toast */ }
  }
  async function exportContacts() {
    const csv = contactsCsv(S.d.contacts, S.d.accounts);
    let path = await pickSave('contatos-hub.csv', [{ name: 'CSV', extensions: ['csv'] }]).catch(() => null);
    if (!path) return;
    if (!path.toLowerCase().endsWith('.csv')) path += '.csv';
    try { await call('fs_write_text', { path, content: csv }); toast(`Exportado: ${path.split('/').pop()}`); } catch { /* toast */ }
  }
  function writeEmail({ to, name, kind, id, subject = '' }) {
    if (!to) return toast('Sem e-mail cadastrado. Edite o registro e informe um.', true);
    ctx.openApp?.('mail', { payload: { compose: emailDraft({ to, name, kind, id, subject }) } });
  }
  const emailBtn = (args) => el('button', { class: 'btn', text: 'Escrever e-mail', disabled: !args.to, title: args.to ? 'Abre no Courier; ao enviar, fica registrado aqui' : 'Sem e-mail cadastrado', onclick: () => writeEmail(args) });
  const openProposal = (o) => ctx.openApp?.('ops', { payload: { section: 'propostas', proposal: o.op_proposal } });

  async function importCsv(target) {
    const path = await pickFile([{ name: 'CSV', extensions: ['csv', 'txt'] }]).catch(() => null);
    if (!path) return;
    let text;
    try { text = await call('fs_read_text', { path, maxBytes: 10 * 1024 * 1024 }); } catch { return; }
    const parsed = parseCsv(text);
    if (parsed.rows.length < 2) return toast('O arquivo não tem linhas além do cabeçalho.', true);
    const headers = parsed.rows[0];
    const guess = guessMapping(headers, target);
    const cols = [['-1', '— não importar'], ...headers.map((h, i) => [String(i), h.trim() || `Coluna ${i + 1}`])];
    const sample = parsed.rows.slice(1, 4);
    const preview = el('div', { class: 'col', style: 'gap:4px' }, el('span', { class: 'muted', style: 'font-size:12px', text: `Prévia (${parsed.rows.length - 1} linha(s) no arquivo):` }),
      el('div', { class: 'hub-preview' }, ...[headers, ...sample].map((r, k) => el('div', { class: 'hub-prow' + (k ? '' : ' th') }, ...r.slice(0, 6).map((c) => el('span', { text: c }))))));
    const v = await formDialog(target === 'leads' ? 'Importar leads (.csv)' : 'Importar contatos (.csv)',
      IMPORT_FIELDS[target].map(([f, label]) => ({ key: f, label: `${label} ← coluna`, type: 'select', value: String(guess[f]), options: cols })),
      { ok: 'Importar', width: 560, extra: preview });
    if (!v) return;
    const mapping = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Number(x)]));
    if (mapping.name < 0) return toast('Escolha a coluna do nome.', true);
    try {
      const r = await call('hub_import', { target, rows: buildImportRows(parsed, mapping, target) });
      await reload();
      toast(`${r.imported} importado(s)${r.accounts ? `, ${r.accounts} conta(s) nova(s)` : ''}${r.skipped.length ? `, ${r.skipped.length} pulado(s)` : ''}.`);
      if (r.skipped.length) {
        await formDialog('Linhas que não entraram', [], { ok: 'OK', extra: el('div', { class: 'col', style: 'gap:2px;font-size:13px' },
          ...r.skipped.slice(0, 30).map(([line, why]) => el('span', { text: `Linha ${line}: ${why}` })),
          r.skipped.length > 30 ? el('span', { class: 'muted', text: `… e mais ${r.skipped.length - 30}.` }) : null) });
      }
    } catch { /* toast */ }
  }
  const moveStage = async (o, stage) => { if (!stage || stage === o.stage) return; try { await call('hub_opp_stage', { id: o.id, stage }); await reload(); } catch { /* toast */ } };
  const stageMenu = (o) => STAGES.map(([k, n]) => ({ label: (k === o.stage ? '✓ ' : '') + n, disabled: k === o.stage, action: () => moveStage(o, k) }));

  // ---------- blocos reaproveitados nos detalhes
  function activityList(list, parent) {
    const now = new Date();
    return el('div', { class: 'col', style: 'gap:6px' },
      el('div', { class: 'row' }, el('h3', { style: 'margin:0', text: 'Atividades' }), el('div', { class: 'grow' }),
        parent ? el('button', { class: 'btn', text: '+ Atividade', onclick: () => editActivity({ id: 0, kind: 'tarefa', done: false, ...parent }) }) : null),
      list.length ? el('div', { class: 'hub-acts' }, ...list.map((a) => activityRow(a, now, !parent))) : el('div', { class: 'empty op-empty', text: 'Nenhuma atividade.' }));
  }
  function activityRow(a, now, withParent) {
    const st = activityState(a, now);
    const box = el('input', { type: 'checkbox', checked: a.done ? true : null, 'aria-label': `Concluir “${a.subject}”`, onclick: (e) => e.stopPropagation(),
      onchange: async (e) => { try { await call('hub_activity_done', { id: a.id, done: e.target.checked }); await reload(); } catch { /* toast */ } } });
    return el('div', { class: 'hub-act' + (a.done ? ' done' : ''), tabindex: '0', role: 'button', 'aria-label': `${ACTIVITY_KINDS[a.kind]}: ${a.subject}`,
      onclick: () => editActivity(a), onkeydown: (e) => { if (e.key === 'Enter') editActivity(a); },
      oncontextmenu: (e) => { e.preventDefault(); popMenu(e.clientX, e.clientY, [{ label: 'Editar…', action: () => editActivity(a) }, 'sep', { label: 'Excluir', action: () => remove('atividade', a.id, `a atividade “${a.subject}”`) }]); } },
    box, el('span', { class: 'hub-act-kind', text: ACTIVITY_KINDS[a.kind] }),
    el('span', { class: 'hub-act-sub' }, el('span', { text: a.subject }), withParent && a.parent_kind ? el('span', { class: 'muted', text: parentName(a) }) : null),
    a.agenda_event || a.agenda_reminder ? el('span', { class: 'hub-ag', title: a.agenda_event ? 'Evento na Agenda' : 'Lembrete na Agenda', 'aria-label': 'Na Agenda', text: 'Agenda' }) : null,
    a.due ? chip(fmtDue(a.due), st) : null);
  }
  const actsOf = (kind, id) => S.d.activities.filter((a) => a.parent_kind === kind && a.parent_id === id);
  function oppMini(list) {
    return table([{ label: 'Oportunidade' }, { label: 'Etapa' }, { label: 'Fechamento' }, { label: 'Valor', num: true }],
      list.map((o) => ({ cells: [o.title, chip(STAGE_LABEL[o.stage], 'st-' + o.stage), fmtDue(o.close_date), money(o.amount)], onclick: () => show('oportunidade', o.id) })), 'Nenhuma oportunidade.');
  }

  // ---------- Início
  function pageInicio() {
    const f = forecast(S.d.opps), won = wonIn(S.d.opps, thisMonth());
    const now = new Date();
    const pend = S.d.activities.filter((a) => !a.done);
    const late = pend.filter((a) => activityState(a, now) === 'atrasada');
    const todayN = pend.filter((a) => activityState(a, now) === 'hoje');
    const openLeads = S.d.leads.filter(isOpenLead);
    const card = (label, value, sub, sec, bad) => el('button', { class: 'op-kpi', onclick: () => go(sec) }, el('span', { class: 'muted', text: label }), el('strong', { class: bad ? 'bad' : '', text: value }), sub ? el('span', { class: 'muted', style: 'font-size:11.5px', text: sub }) : null);
    const limit = ymdOf(new Date(Date.now() + 30 * 864e5));
    const closing = S.d.opps.filter((o) => !isClosed(o.stage) && o.close_date && o.close_date <= limit);
    const empty = !S.d.accounts.length && !S.d.leads.length && !S.d.opps.length;
    return [head('Início',
      el('button', { class: 'btn', text: 'Novo lead', onclick: () => editLead() }),
      el('button', { class: 'btn primary', text: 'Nova oportunidade', onclick: () => editOpp() })),
    empty ? el('div', { class: 'op-hint' }, el('strong', { text: 'Comece por um lead ou uma conta' }), el('span', { class: 'muted', text: 'Leads são interessados ainda não qualificados; ao converter, viram conta, contato e oportunidade.' }), el('button', { class: 'btn', text: 'Nova conta', onclick: () => editAccount() })) : null,
    el('div', { class: 'op-kpis' },
      card('Leads em aberto', String(openLeads.length), plural(S.d.leads.filter((l) => l.status === 'novo').length, 'novo', 'novos'), 'leads'),
      card('Oportunidades abertas', String(f.count), money(f.total), 'funil'),
      card('Previsão ponderada', money(f.weighted), 'valor × probabilidade', 'funil'),
      card('Ganhas no mês', money(won.total), plural(won.count, 'oportunidade', 'oportunidades'), 'funil'),
      card('Atividades atrasadas', String(late.length), `${todayN.length} para hoje`, 'atividades', late.length > 0)),
    el('h3', { text: 'Próximas atividades' }),
    pend.length ? el('div', { class: 'hub-acts' }, ...pend.slice(0, 8).map((a) => activityRow(a, now, true))) : el('div', { class: 'empty op-empty', text: 'Nenhuma atividade pendente.' }),
    el('h3', { text: 'Fechamentos nos próximos 30 dias' }),
    oppMini(closing)];
  }

  // ---------- Funil (quadro)
  function pageFunil() {
    const cols = byStage(S.d.opps);
    const f = forecast(S.d.opps);
    const board = el('div', { class: 'hub-board', role: 'list', 'aria-label': 'Funil de vendas' }, ...STAGES.map(([k, n]) => {
      const col = cols[k];
      const list = el('div', { class: 'hub-col-list' }, ...col.items.map((o) => el('div', {
        class: 'hub-card', role: 'listitem', tabindex: '0', draggable: 'true', 'aria-label': `${o.title}, ${money(o.amount)}, etapa ${n}. Setas esquerda e direita mudam a etapa.`,
        ondragstart: (e) => { e.dataTransfer.setData('text/x-hub-opp', String(o.id)); e.dataTransfer.effectAllowed = 'move'; },
        onclick: () => show('oportunidade', o.id),
        onkeydown: (e) => { if (e.key === 'Enter') show('oportunidade', o.id); if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); moveStage(o, neighborStage(o.stage, e.key === 'ArrowLeft' ? -1 : 1)); } },
        oncontextmenu: (e) => { e.preventDefault(); popMenu(e.clientX, e.clientY, [{ label: 'Abrir', action: () => show('oportunidade', o.id) }, 'sep', ...stageMenu(o)]); },
      }, el('strong', { text: o.title }), o.account ? el('span', { class: 'muted', text: accountName(o.account) }) : null,
      el('div', { class: 'row hub-card-foot' }, el('span', { class: 'num', text: money(o.amount) }), el('div', { class: 'grow' }), o.close_date ? el('span', { class: 'muted', text: fmtDue(o.close_date) }) : null))));
      return el('section', {
        class: 'hub-col st-' + k, 'aria-label': n,
        ondragover: (e) => { if (e.dataTransfer.types.includes('text/x-hub-opp')) { e.preventDefault(); e.currentTarget.classList.add('over'); } },
        ondragleave: (e) => e.currentTarget.classList.remove('over'),
        ondrop: (e) => { e.preventDefault(); e.currentTarget.classList.remove('over'); const o = byId('opps', Number(e.dataTransfer.getData('text/x-hub-opp'))); if (o) moveStage(o, k); },
      }, el('header', {}, el('span', { class: 'hub-col-t', text: n }), el('span', { class: 'muted', text: `${col.items.length} · ${money(col.total)}` })), list);
    }));
    return [head('Funil', el('span', { class: 'muted', text: `Previsão ponderada ${money(f.weighted)}` }), el('button', { class: 'btn primary', text: 'Nova oportunidade', onclick: () => editOpp() })),
      board, el('p', { class: 'muted op-legal', text: 'Arraste os cartões entre as etapas, ou selecione um cartão e use ← →. Botão direito: mover para qualquer etapa.' })];
  }

  // ---------- Leads
  function pageLeads() {
    const filters = { abertos: isOpenLead, convertidos: (l) => l.status === 'convertido', descartados: (l) => l.status === 'descartado', todos: () => true };
    const list = search(S.d.leads.filter(filters[S.leadFilter]), S.q, ['name', 'company', 'email', 'phone']);
    return [head('Leads', searchBox('Buscar leads'), el('button', { class: 'btn', text: 'Importar .csv', onclick: () => importCsv('leads') }), el('button', { class: 'btn primary', text: 'Novo lead', onclick: () => editLead() })),
      tabs(S.leadFilter, [['abertos', 'Em aberto'], ['convertidos', 'Convertidos'], ['descartados', 'Descartados'], ['todos', 'Todos']], (k) => { S.leadFilter = k; paint(); }),
      table([{ label: 'Nome' }, { label: 'Empresa' }, { label: 'Origem' }, { label: 'Situação' }, { label: 'E-mail' }],
        list.map((l) => ({ cells: [l.name, l.company, LEAD_SOURCES[l.source] || '', chip(LEAD_STATUS[l.status], 'ld-' + l.status), l.email], onclick: () => show('lead', l.id),
          menu: [{ label: 'Abrir', action: () => show('lead', l.id) }, { label: 'Converter…', disabled: l.status === 'convertido', action: () => convertLead(l) }, 'sep', { label: 'Excluir', action: () => remove('lead', l.id, `o lead ${l.name}`) }] })),
        S.q ? 'Nada encontrado.' : 'Nenhum lead aqui. Cadastre interessados com Novo lead.')];
  }

  // ---------- Contas
  function pageContas() {
    const list = search(S.d.accounts, S.q, ['name', 'industry', 'city', 'email', 'doc']);
    return [head('Contas', searchBox('Buscar contas'), el('button', { class: 'btn primary', text: 'Nova conta', onclick: () => editAccount() })),
      table([{ label: 'Nome' }, { label: 'Tipo' }, { label: 'Cidade' }, { label: 'Contatos', num: true }, { label: 'Em aberto', num: true }],
        list.map((a) => {
          const open = S.d.opps.filter((o) => o.account === a.id && !isClosed(o.stage));
          return { cells: [a.name, ACCOUNT_KINDS[a.kind] || '', a.city, String(S.d.contacts.filter((c) => c.account === a.id).length), money(open.reduce((s, o) => s + o.amount, 0))], onclick: () => show('conta', a.id),
            menu: [{ label: 'Abrir', action: () => show('conta', a.id) }, { label: 'Editar…', action: () => editAccount(a) }, 'sep', { label: 'Excluir', action: () => remove('conta', a.id, `a conta ${a.name}`) }] };
        }), S.q ? 'Nada encontrado.' : 'Nenhuma conta ainda. Contas são as empresas (ou pessoas) com quem você negocia.')];
  }

  // ---------- Contatos
  function pageContatos() {
    const list = search(S.d.contacts, S.q, ['name', 'role', 'email', 'phone', (c) => accountName(c.account)]);
    return [head('Contatos', searchBox('Buscar contatos'), el('button', { class: 'btn', text: 'Importar .csv', onclick: () => importCsv('contatos') }), el('button', { class: 'btn', text: 'Exportar .csv', disabled: !S.d.contacts.length, onclick: exportContacts }), el('button', { class: 'btn primary', text: 'Novo contato', onclick: () => editContact() })),
      table([{ label: 'Nome' }, { label: 'Cargo' }, { label: 'Conta' }, { label: 'E-mail' }, { label: 'Telefone' }],
        list.map((c) => ({ cells: [c.name, c.role, accountName(c.account), c.email, c.phone], onclick: () => show('contato', c.id),
          menu: [{ label: 'Abrir', action: () => show('contato', c.id) }, { label: 'Editar…', action: () => editContact(c) }, 'sep', { label: 'Excluir', action: () => remove('contato', c.id, `o contato ${c.name}`) }] })),
        S.q ? 'Nada encontrado.' : 'Nenhum contato ainda.')];
  }

  // ---------- Atividades
  function pageAtividades() {
    const now = new Date();
    const f = { pendentes: (a) => !a.done, atrasadas: (a) => activityState(a, now) === 'atrasada', feitas: (a) => a.done, todas: () => true }[S.actFilter];
    const list = search(S.d.activities.filter(f), S.q, ['subject', 'notes', (a) => parentName(a)]);
    return [head('Atividades', searchBox('Buscar atividades'), el('button', { class: 'btn primary', text: 'Nova atividade', onclick: () => editActivity() })),
      tabs(S.actFilter, [['pendentes', 'Pendentes'], ['atrasadas', 'Atrasadas'], ['feitas', 'Feitas'], ['todas', 'Todas']], (k) => { S.actFilter = k; paint(); }),
      list.length ? el('div', { class: 'hub-acts' }, ...list.map((a) => activityRow(a, now, true))) : el('div', { class: 'empty op-empty', text: S.q ? 'Nada encontrado.' : 'Nenhuma atividade aqui.' }),
      el('p', { class: 'muted op-legal', text: `Situações: ${Object.values(ACTIVITY_STATE).join(', ')}. Atividades ligadas a uma conta, contato, lead ou oportunidade são criadas na ficha deles.` })];
  }

  // ---------- fichas (detalhes)
  function detailView() {
    const { kind, id } = S.detail;
    if (kind === 'conta') {
      const a = byId('accounts', id); if (!a) { S.detail = null; return pages[S.sec](); }
      const contacts = S.d.contacts.filter((c) => c.account === id);
      return [head(a.name, chip(ACCOUNT_KINDS[a.kind] || a.kind), back('Contas'),
        el('button', { class: 'btn', text: 'Editar', onclick: () => editAccount(a) }),
        emailBtn({ to: a.email || contacts.find((c) => c.email)?.email, name: a.email ? '' : contacts.find((c) => c.email)?.name, kind: 'conta', id }),
        el('button', { class: 'btn', text: a.op_party ? 'Abrir em Vendas' : 'Cadastrar em Vendas', title: 'Cria (uma vez) o cliente em Vendas para propostas e contas a receber', onclick: () => (a.op_party ? ctx.openApp?.('ops', { payload: { section: 'pessoas' } }) : toOperador(a)) })),
      el('div', { class: 'st-group hub-fields' }, field('Ramo', a.industry), field('CNPJ/CPF', fmtDoc(a.doc)), field('E-mail', a.email), field('Telefone', a.phone),
        a.website ? el('div', { class: 'hub-field' }, el('span', { class: 'muted', text: 'Site' }), el('a', { href: '#', text: a.website, onclick: (e) => { e.preventDefault(); ctx.navigate?.(a.website); } })) : null,
        field('Cidade', a.city), field('Observações', a.notes)),
      el('div', { class: 'row' }, el('h3', { style: 'margin:0', text: 'Contatos' }), el('div', { class: 'grow' }), el('button', { class: 'btn', text: '+ Contato', onclick: () => editContact({ id: 0, account: id }) })),
      table([{ label: 'Nome' }, { label: 'Cargo' }, { label: 'E-mail' }, { label: 'Telefone' }], contacts.map((c) => ({ cells: [c.name, c.role, c.email, c.phone], onclick: () => show('contato', c.id) })), 'Nenhum contato nesta conta.'),
      el('div', { class: 'row' }, el('h3', { style: 'margin:0', text: 'Oportunidades' }), el('div', { class: 'grow' }), el('button', { class: 'btn', text: '+ Oportunidade', onclick: () => editOpp({ id: 0, account: id, stage: 'prospeccao', probability: 10, amount: 0 }) })),
      oppMini(S.d.opps.filter((o) => o.account === id)),
      activityList(actsOf('conta', id), { parent_kind: 'conta', parent_id: id }),
      el('div', { class: 'row' }, el('div', { class: 'grow' }), el('button', { class: 'btn danger', text: 'Excluir conta', onclick: () => remove('conta', id, `a conta ${a.name} (contatos e oportunidades ficam, sem conta)`) }))];
    }
    if (kind === 'contato') {
      const c = byId('contacts', id); if (!c) { S.detail = null; return pages[S.sec](); }
      return [head(c.name, back(S.sec === 'contatos' ? 'Contatos' : 'Voltar'), el('button', { class: 'btn', text: 'Editar', onclick: () => editContact(c) }), emailBtn({ to: c.email, name: c.name, kind: 'contato', id })),
        el('div', { class: 'st-group hub-fields' }, el('div', { class: 'hub-avatar', 'aria-hidden': 'true', text: initials(c.name) }),
          field('Cargo', c.role),
          c.account ? el('div', { class: 'hub-field' }, el('span', { class: 'muted', text: 'Conta' }), el('a', { href: '#', text: accountName(c.account), onclick: (e) => { e.preventDefault(); show('conta', c.account); } })) : null,
          c.email ? el('div', { class: 'hub-field' }, el('span', { class: 'muted', text: 'E-mail' }), el('span', { text: c.email }), el('button', { class: 'btn', text: 'Copiar', onclick: async () => { try { await navigator.clipboard.writeText(c.email); toast('E-mail copiado.'); } catch { toast('Não foi possível copiar.', true); } } })) : null,
          field('Telefone', c.phone), field('Observações', c.notes)),
        el('h3', { text: 'Oportunidades' }), oppMini(S.d.opps.filter((o) => o.contact === id)),
        activityList(actsOf('contato', id), { parent_kind: 'contato', parent_id: id }),
        el('div', { class: 'row' }, el('div', { class: 'grow' }), el('button', { class: 'btn danger', text: 'Excluir contato', onclick: () => remove('contato', id, `o contato ${c.name}`) }))];
    }
    if (kind === 'lead') {
      const l = byId('leads', id); if (!l) { S.detail = null; return pages[S.sec](); }
      const conv = l.status === 'convertido';
      return [head(l.name, chip(LEAD_STATUS[l.status], 'ld-' + l.status), back('Leads'), el('button', { class: 'btn', text: 'Editar', onclick: () => editLead(l) }),
        conv ? null : emailBtn({ to: l.email, name: l.name, kind: 'lead', id }),
        conv ? null : el('button', { class: 'btn primary', text: 'Converter…', onclick: () => convertLead(l) })),
      conv ? el('div', { class: 'op-hint' }, el('strong', { text: 'Lead convertido' }), el('span', { class: 'muted', text: 'Os dados e as atividades passaram para o contato.' }),
        l.contact ? el('button', { class: 'btn', text: 'Abrir contato', onclick: () => show('contato', l.contact) }) : null,
        l.opp ? el('button', { class: 'btn', text: 'Abrir oportunidade', onclick: () => show('oportunidade', l.opp) }) : null) : null,
      el('div', { class: 'st-group hub-fields' }, field('Empresa', l.company), field('E-mail', l.email), field('Telefone', l.phone), field('Origem', LEAD_SOURCES[l.source]), field('Observações', l.notes)),
      conv ? null : activityList(actsOf('lead', id), { parent_kind: 'lead', parent_id: id }),
      el('div', { class: 'row' }, el('div', { class: 'grow' }), el('button', { class: 'btn danger', text: 'Excluir lead', onclick: () => remove('lead', id, `o lead ${l.name}`) }))];
    }
    if (kind === 'oportunidade') {
      const o = byId('opps', id); if (!o) { S.detail = null; return pages[S.sec](); }
      return [head(o.title, chip(STAGE_LABEL[o.stage], 'st-' + o.stage), back(S.sec === 'funil' ? 'Funil' : 'Voltar'), el('button', { class: 'btn', text: 'Editar', onclick: () => editOpp(o) }),
        el('button', { class: 'btn', text: 'Etapa ▾', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); popMenu(r.left, r.bottom + 4, stageMenu(o)); } }),
        emailBtn({ to: byId('contacts', o.contact)?.email || byId('accounts', o.account)?.email, name: byId('contacts', o.contact)?.name, kind: 'oportunidade', id, subject: o.title }),
        el('button', { class: 'btn primary', text: o.op_proposal ? 'Abrir proposta' : 'Gerar proposta', title: 'Rascunho de proposta em Vendas com o valor da oportunidade', onclick: () => toProposal(o) })),
      o.op_proposal && o.proposal_number ? el('div', { class: 'op-hint' }, el('strong', { text: `Proposta ${o.proposal_number}` }), chip(PROPOSAL_STATUS[o.proposal_status] || o.proposal_status, o.proposal_status),
        el('span', { class: 'muted', text: 'Aceita em Vendas → oportunidade ganha com o valor da proposta; recusada → perdida.' })) : null,
      el('div', { class: 'op-kpis small' },
        el('div', { class: 'op-kpi' }, el('span', { class: 'muted', text: 'Valor' }), el('strong', { text: money(o.amount) })),
        el('div', { class: 'op-kpi' }, el('span', { class: 'muted', text: 'Probabilidade' }), el('strong', { text: `${o.probability}%` })),
        el('div', { class: 'op-kpi' }, el('span', { class: 'muted', text: 'Ponderado' }), el('strong', { text: money(Math.floor((o.amount * o.probability + 50) / 100)) })),
        el('div', { class: 'op-kpi' }, el('span', { class: 'muted', text: 'Fechamento previsto' }), el('strong', { text: fmtDue(o.close_date) || '—' }))),
      el('div', { class: 'st-group hub-fields' },
        o.account ? el('div', { class: 'hub-field' }, el('span', { class: 'muted', text: 'Conta' }), el('a', { href: '#', text: accountName(o.account), onclick: (e) => { e.preventDefault(); show('conta', o.account); } })) : null,
        o.contact ? el('div', { class: 'hub-field' }, el('span', { class: 'muted', text: 'Contato' }), el('a', { href: '#', text: contactName(o.contact), onclick: (e) => { e.preventDefault(); show('contato', o.contact); } })) : null,
        field('Observações', o.notes)),
      activityList(actsOf('oportunidade', id), { parent_kind: 'oportunidade', parent_id: id }),
      el('div', { class: 'row' }, el('div', { class: 'grow' }), el('button', { class: 'btn danger', text: 'Excluir oportunidade', onclick: () => remove('oportunidade', id, `a oportunidade ${o.title}`) }))];
    }
    S.detail = null;
    return pages[S.sec]();
  }

  // Marketing: módulo próprio, carregado só quando a seção abre (marketing.js)
  function pageMarketing() {
    const host = el('div', { class: 'mk' });
    Promise.all([usarCss('marketing'), import('./marketing.js')])
      .then(([, m]) => { mk = m; return m.render(host, { formDialog, head, table, chip, tabs }); }).catch((e) => toast(errMsg(e), true));
    return [host];
  }

  // ---------- navegação
  const pages = { inicio: pageInicio, funil: pageFunil, leads: pageLeads, contas: pageContas, contatos: pageContatos, atividades: pageAtividades, marketing: pageMarketing };
  function go(sec) {
    if (!pages[sec]) return;
    if (!visiveis.some(([k]) => k === sec)) return void opcoes.fora?.('hub', sec); // mora em outro módulo do Camelot
    S.sec = sec; S.detail = null; S.q = ''; paint(); page.parentElement.scrollTop = 0;
  }
  // Courier (e-mail enviado) e Vendas (proposta aceita/recusada) avisam; o CRM recarrega se estiver aberto
  const onChanged = () => { reload(); };
  document.addEventListener('exc-hub-changed', onChanged);
  const voltar = opcoes.voltar ? el('button', { class: 'st-nav-btn cm-voltar', title: 'Voltar aos módulos do Camelot', onclick: opcoes.voltar },
    svg('<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>'), el('span', { text: 'Camelot' })) : null;
  function paint() {
    clear(nav).append(nav.botaoEncolher, ...(voltar ? [voltar] : []), el('div', { class: 'st-nav-title', text: opcoes.titulo || 'Hub' }),
      ...visiveis.map(([k, n, d]) => el('button', { class: 'st-nav-btn' + (S.sec === k ? ' on' : ''), 'aria-current': S.sec === k ? 'page' : null, onclick: () => go(k) }, svg(d), el('span', { text: n }))));
    // a ficha aberta (de qualquer seção) ocupa a página até "‹ Voltar"
    clear(page).append(...(S.detail ? detailView() : pages[S.sec]()).filter(Boolean));
  }
  await load();
  paint();
  return { go, reload, off: () => { document.removeEventListener('exc-hub-changed', onChanged); mk?.desligar(); mk = null; } };
}
