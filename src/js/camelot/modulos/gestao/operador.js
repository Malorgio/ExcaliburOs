// Operador (ERP leve): Início, Propostas, Clientes e fornecedores, Produtos e serviços, Financeiro, Folha de
// pagamento e Empresa. Dados no SQLite local (operador.rs); propostas e holerites saem em Word/PDF pelo exportador.
// Desde a decisão #144 não é mais um app: os módulos Vendas, Financeiro, RH e Configurações do Camelot montam esta
// tela com só as suas seções.
import { invoke } from '../../../api.js';
import { el, clear, toast, errMsg, confirmBox, overlayHooks, encolhivel, usarCss } from '../../../util.js';
import { exportMarkdown } from '../../../export.js';
import { popMenu } from '../../../desktop/menu.js';
import { parseMoney, fmtMoney, thisMonth, today } from '../../../workspace/controle-core.js';
import { STATUS, lineTotal, proposalTotal, proposalMarkdown, payslipMarkdown, monthName, entryState, fmtDoc, statementMarkdown, rotuloPapeis, papeis } from './operador-core.js';

const SECTIONS = [
  ['inicio', 'Início', '<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-5h4v5"/>'],
  ['propostas', 'Propostas', '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h7M9 8h3"/>'],
  ['pessoas', 'Clientes e fornecedores', '<circle cx="9" cy="8" r="3"/><path d="M3.5 19c.6-3.2 2.9-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9" r="2.3"/><path d="M15.5 14.3c2.4-.3 4.3 1 5 3.7"/>'],
  ['itens', 'Produtos e serviços', '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>'],
  ['financeiro', 'Financeiro', '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h3"/>'],
  ['folha', 'Folha de pagamento', '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>'],
  ['empresa', 'Empresa', '<path d="M4 21V5l8-2v18M12 9h8v12H4"/><path d="M8 8v.01M8 12v.01M8 16v.01M16 13v.01M16 17v.01"/>'],
];
const svg = (d) => { const v = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); v.setAttribute('viewBox', '0 0 24 24'); v.setAttribute('aria-hidden', 'true'); v.innerHTML = d; return v; }; // SVG estático
const money = (c) => fmtMoney(c || 0);
const brDate = (ymd) => (ymd ? ymd.split('-').reverse().join('/') : '');
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return today(d); };

/** Formulário em diálogo. fields: [{ key, label, type?, value?, options?, hint?, money? }] → objeto ou null.
 *  Exportado: Estoque e Compras do Camelot usam o mesmo diálogo. */
/** Ficha do parceiro do cadastro único (#149), usada em Vendas e em Contatos. Devolve o id salvo ou null. */
export async function editarParceiro(p = { id: 0, kind: 'cliente', client: true, supplier: false, name: '', doc: '', email: '', phone: '', address: '', notes: '' }) {
  const v = await formDialog(p.id ? 'Editar cadastro' : 'Novo cadastro', [
    { key: 'name', label: 'Nome ou razão social', value: p.name },
    { key: 'client', label: 'Cliente', type: 'checkbox', value: p.client },
    { key: 'supplier', label: 'Fornecedor', type: 'checkbox', value: p.supplier },
    { key: 'doc', label: 'CPF ou CNPJ', value: fmtDoc(p.doc), hint: 'Opcional; os dígitos verificadores são conferidos. Cada CPF/CNPJ é de um cadastro só.' },
    { key: 'email', label: 'E-mail', type: 'email', value: p.email },
    { key: 'phone', label: 'Telefone', type: 'tel', value: p.phone },
    { key: 'address', label: 'Endereço', value: p.address },
    { key: 'notes', label: 'Observações', type: 'textarea', value: p.notes },
  ]);
  if (!v) return null;
  try {
    const id = await invoke('op_party_save', { party: { ...p, ...v, kind: v.client ? 'cliente' : v.supplier ? 'fornecedor' : 'contato' } });
    toast('Cadastro salvo.');
    return id;
  } catch (e) { toast(errMsg(e), true); return null; }
}

export function formDialog(title, fields, { ok = 'Salvar', width = 460, extra = null } = {}) {
  return new Promise((resolve) => {
    const inputs = {};
    const done = (v) => { overlay.remove(); overlayHooks.pop(); resolve(v); };
    const body = el('div', { class: 'col', style: 'gap:10px' }, ...fields.map((f) => {
      let i;
      if (f.type === 'select') i = el('select', { 'aria-label': f.label }, ...f.options.map(([v, n]) => el('option', { value: String(v), text: n, selected: String(f.value ?? '') === String(v) })));
      else if (f.type === 'textarea') { i = el('textarea', { rows: '3', 'aria-label': f.label }); i.value = f.value ?? ''; }
      else if (f.type === 'checkbox') i = el('input', { type: 'checkbox', class: 'sw', checked: f.value ? true : null, 'aria-label': f.label });
      else i = el('input', { type: f.type || 'text', value: f.money ? (f.value != null ? (f.value / 100).toFixed(2).replace('.', ',') : '') : String(f.value ?? ''), 'aria-label': f.label, placeholder: f.placeholder || '', inputmode: f.money ? 'decimal' : null });
      inputs[f.key] = i;
      if (f.type === 'checkbox') return el('label', { class: 'st-row' }, el('span', { style: 'flex:1', text: f.label }), i);
      return el('label', { class: 'col', style: 'gap:4px' }, el('span', { class: 'muted', style: 'font-size:12px', text: f.label }), i, f.hint ? el('span', { class: 'muted', style: 'font-size:11px', text: f.hint }) : null);
    }), extra);
    const submit = () => {
      const out = {};
      for (const f of fields) {
        const i = inputs[f.key];
        if (f.type === 'checkbox') out[f.key] = i.checked;
        else if (f.money) { const v = parseMoney(i.value); if (v == null && (f.required || i.value.trim())) { toast(`${f.label}: valor inválido.`, true); i.focus(); return; } out[f.key] = v ?? 0; }
        else if (f.type === 'number') out[f.key] = Number(i.value);
        else out[f.key] = i.value;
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
 * Monta a gestão em `root`. Todo o estado fica neste fechamento (várias janelas do Camelot ao mesmo tempo).
 * opcoes: { secoes?: ids visíveis, titulo?, rotulos?: { id: nome }, lado?: chave do encolher,
 *           voltar?: () => void (botão "Camelot"), fora?: (base, secao, payload) => void (seção de outro módulo) }.
 * Devolve o controle { go, openProposal, load }.
 */
export async function montar(root, ctx, opcoes = {}) {
  await usarCss('operador');
  const visiveis = SECTIONS.filter(([k]) => !opcoes.secoes || opcoes.secoes.includes(k)).map(([k, n, d]) => [k, opcoes.rotulos?.[k] || n, d]);
  const visivel = (k) => visiveis.some(([x]) => x === k);
  const pedida = ctx?.payload?.section;
  const S = { sec: visivel(pedida) ? pedida : visiveis[0][0], company: {}, parties: [], items: [], proposals: [], entries: [], employees: [], edit: null, finTab: 'receber', month: thisMonth(), pfilter: 'todos', payroll: null };
  const nav = el('nav', { class: 'st-nav', 'aria-label': `Seções de ${opcoes.titulo || 'Operador'}` });
  encolhivel(nav, opcoes.lado || 'operador', 'as seções', { icones: true }); // decisão #132
  const page = el('div', { class: 'page col st-page op-page' });
  root.append(el('div', { class: 'st op' }, nav, el('div', { class: 'st-scroll' }, page)));

  const call = async (cmd, args) => { try { return await invoke(cmd, args); } catch (e) { toast(errMsg(e), true); throw e; } };
  async function load() {
    try {
      [S.company, S.parties, S.items, S.proposals, S.entries, S.employees] = await Promise.all(
        ['op_company_get', 'op_parties', 'op_items', 'op_proposals', 'op_entries', 'op_employees'].map((c) => invoke(c)));
    } catch (e) { toast(errMsg(e), true); }
  }
  const partyName = (id) => S.parties.find((p) => p.id === id)?.name || '—';
  const head = (title, ...actions) => el('div', { class: 'op-head' }, el('h2', { text: title }), el('div', { class: 'grow' }), ...actions);
  const table = (cols, rows, empty) => rows.length
    ? el('div', { class: 'op-table', role: 'table', style: `--grid:${cols.map((c, i) => c.w || (i === 1 && !c.num ? '2fr' : '1fr')).join(' ')}` }, el('div', { class: 'op-tr op-th', role: 'row' }, ...cols.map((c) => el('span', { role: 'columnheader', class: c.num ? 'num' : '', text: c.label }))),
      ...rows.map((r) => el('div', { class: 'op-tr' + (r.onclick ? ' click' : ''), role: 'row', tabindex: r.onclick ? '0' : null, onclick: r.onclick, onkeydown: (e) => { if (e.key === 'Enter' && r.onclick) r.onclick(); }, oncontextmenu: r.menu ? (e) => { e.preventDefault(); popMenu(e.clientX, e.clientY, r.menu); } : null },
        ...r.cells.map((c, i) => (c instanceof Node ? el('span', { class: cols[i].num ? 'num' : '' }, c) : el('span', { class: cols[i].num ? 'num' : '', text: String(c ?? '') }))))))
    : el('div', { class: 'empty op-empty', text: empty });
  const chip = (text, cls) => el('span', { class: 'op-chip ' + (cls || ''), text });

  // ---------- Início
  function pageInicio() {
    const t = today(), m = thisMonth();
    const open = S.proposals.filter((p) => p.status === 'rascunho' || p.status === 'enviada');
    const rec = S.entries.filter((e) => e.kind === 'receber' && !e.paid), pag = S.entries.filter((e) => e.kind === 'pagar' && !e.paid);
    const sum = (l) => l.reduce((s, e) => s + e.amount, 0);
    const late = S.entries.filter((e) => entryState(e, t) === 'atrasada');
    const card = (label, value, sub, sec) => el('button', { class: 'op-kpi', onclick: () => go(sec) }, el('span', { class: 'muted', text: label }), el('strong', { text: value }), sub ? el('span', { class: 'muted', style: 'font-size:11.5px', text: sub }) : null);
    const empty = !S.company.name;
    // antes ficava em Início e o editor não aparecia; agora vai para Propostas (ou para Vendas, se Propostas mora lá)
    const nova = () => { if (!visivel('propostas')) return void opcoes.fora?.('ops', 'propostas', { nova: true }); S.sec = 'propostas'; newProposal(); };
    return [head(opcoes.rotulos?.inicio || 'Início', el('button', { class: 'btn primary', text: 'Nova proposta', onclick: nova })),
      empty ? el('div', { class: 'op-hint' }, el('strong', { text: 'Comece pelos dados da empresa' }), el('span', { class: 'muted', text: 'Eles aparecem no cabeçalho das propostas e dos holerites.' }), el('button', { class: 'btn', text: 'Preencher', onclick: () => go('empresa') })) : null,
      el('div', { class: 'op-kpis' },
        card('Propostas em aberto', String(open.length), money(open.reduce((s, p) => s + p.total, 0)), 'propostas'),
        card('A receber', money(sum(rec)), `${money(sum(rec.filter((e) => e.due.startsWith(m))))} neste mês`, 'financeiro'),
        card('A pagar', money(sum(pag)), `${money(sum(pag.filter((e) => e.due.startsWith(m))))} neste mês`, 'financeiro'),
        card('Atrasadas', String(late.length), late.length ? money(sum(late)) : 'nada atrasado', 'financeiro'),
        card('Funcionários ativos', String(S.employees.filter((e) => e.active).length), 'ver a folha do mês', 'folha')),
      el('h3', { text: 'Próximos vencimentos' }),
      table([{ label: 'Vencimento' }, { label: 'Descrição' }, { label: 'Tipo' }, { label: 'Valor', num: true }],
        S.entries.filter((e) => !e.paid).slice(0, 8).map((e) => ({ cells: [brDate(e.due), e.description, chip(e.kind === 'receber' ? 'receber' : 'pagar', e.kind === 'receber' ? 'ok' : 'warn'), money(e.amount)], onclick: () => { S.finTab = e.kind; go('financeiro'); } })),
        'Nenhum vencimento em aberto.')];
  }

  // ---------- Propostas
  function newProposal() {
    S.edit = { id: 0, number: '', client: null, title: '', status: 'rascunho', created: Math.floor(Date.now() / 1000), valid_days: 15, discount: 0, terms: 'Pagamento: 30 dias após o aceite.\nPrazo de entrega: a combinar.', notes: '', lines: [{ description: '', qty: 1, unit: 'un', price: 0 }] };
    paint();
  }
  function proposalEditor() {
    const p = S.edit;
    const rows = el('div', { class: 'op-lines' });
    const totalEl = el('strong');
    const recalc = () => { totalEl.textContent = money(proposalTotal(p.lines, p.discount)); rows.querySelectorAll('.op-ltotal').forEach((x, i) => { x.textContent = money(lineTotal(p.lines[i])); }); };
    const paintLines = () => {
      clear(rows).append(el('div', { class: 'op-line op-lhead' }, ...['Descrição', 'Qtd.', 'Un.', 'Preço', 'Total', ''].map((t) => el('span', { text: t }))),
        ...p.lines.map((l, i) => {
          const d = el('input', { value: l.description, 'aria-label': `Descrição do item ${i + 1}`, oninput: (e) => { l.description = e.target.value; } });
          const q = el('input', { value: String(l.qty).replace('.', ','), inputmode: 'decimal', 'aria-label': 'Quantidade', oninput: (e) => { const v = Number(e.target.value.replace(',', '.')); if (v > 0) { l.qty = v; recalc(); } } });
          const u = el('input', { value: l.unit, 'aria-label': 'Unidade', oninput: (e) => { l.unit = e.target.value; } });
          const pr = el('input', { value: (l.price / 100).toFixed(2).replace('.', ','), inputmode: 'decimal', 'aria-label': 'Preço unitário', oninput: (e) => { const v = parseMoney(e.target.value); if (v != null) { l.price = v; recalc(); } } });
          return el('div', { class: 'op-line' }, d, q, u, pr, el('span', { class: 'op-ltotal num' }),
            el('button', { class: 'ib', text: '×', title: 'Tirar item', 'aria-label': `Tirar item ${i + 1}`, disabled: p.lines.length === 1, onclick: () => { p.lines.splice(i, 1); paintLines(); } }));
        }));
      recalc();
    };
    paintLines();
    const addFromCatalog = (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      popMenu(r.left, r.bottom + 4, S.items.length ? S.items.map((it) => ({ label: `${it.name} — ${money(it.price)}/${it.unit}`, action: () => {
        const blank = p.lines.length === 1 && !p.lines[0].description && !p.lines[0].price;
        if (blank) p.lines.length = 0;
        p.lines.push({ description: it.name, qty: 1, unit: it.unit, price: it.price }); paintLines();
      } })) : [{ label: 'Nenhum produto ou serviço cadastrado', disabled: true }]);
    };
    const client = el('select', { 'aria-label': 'Cliente', onchange: (e) => { p.client = e.target.value ? Number(e.target.value) : null; } },
      el('option', { value: '', text: 'Sem cliente' }), ...S.parties.filter((x) => papeis(x).includes('cliente') || x.id === p.client).map((c) => el('option', { value: String(c.id), text: c.name, selected: p.client === c.id })));
    const title = el('input', { value: p.title, placeholder: 'Ex.: Desenvolvimento do site institucional', 'aria-label': 'Assunto', oninput: (e) => { p.title = e.target.value; } });
    const disc = el('input', { value: p.discount ? (p.discount / 100).toFixed(2).replace('.', ',') : '', placeholder: '0,00', inputmode: 'decimal', 'aria-label': 'Desconto', oninput: (e) => { const v = parseMoney(e.target.value || '0'); if (v != null) { p.discount = v; recalc(); } } });
    const valid = el('input', { type: 'number', min: '1', max: '365', value: String(p.valid_days), 'aria-label': 'Validade em dias', oninput: (e) => { p.valid_days = Number(e.target.value); } });
    const terms = el('textarea', { rows: '3', 'aria-label': 'Condições', oninput: (e) => { p.terms = e.target.value; } }); terms.value = p.terms;
    const notes = el('textarea', { rows: '2', 'aria-label': 'Observações', oninput: (e) => { p.notes = e.target.value; } }); notes.value = p.notes;
    const save = async () => {
      p.lines = p.lines.filter((l) => l.description.trim() || l.price);
      if (!p.lines.length) p.lines.push({ description: '', qty: 1, unit: 'un', price: 0 });
      try { const id = await call('op_proposal_save', { proposal: p }); await load(); S.edit = S.proposals.find((x) => x.id === id) || null; toast('Proposta salva.'); paint(); return true; } catch { return false; }
    };
    const exportAs = async (kind) => {
      if (!(await save())) return;
      const q = S.edit;
      exportMarkdown(kind, { md: proposalMarkdown(q, S.company, S.parties.find((c) => c.id === q.client)), title: `Proposta ${q.number} — ${q.title}` });
    };
    // o Hub acompanha: recusada → oportunidade perdida (aceita é tratada no aceite, com o total)
    const hubChanged = () => document.dispatchEvent(new CustomEvent('exc-hub-changed'));
    const setStatus = async (status) => { p.status = status; if (await save()) hubChanged(); };
    const accept = async () => {
      if (!(await save())) return;
      const v = await formDialog('Proposta aceita', [
        { key: 'due', label: 'Primeiro vencimento', type: 'date', value: addDays(30) },
        { key: 'n', label: 'Parcelas', type: 'number', value: 1, hint: `Total de ${money(S.edit.total)}, lançado em A receber.` },
      ], { ok: 'Lançar e marcar como aceita' });
      if (!v) return;
      try { await call('op_proposal_accept', { id: S.edit.id, firstDue: v.due, installments: v.n }); await load(); S.edit = S.proposals.find((x) => x.id === p.id); toast('Proposta aceita e lançada em A receber.'); hubChanged(); paint(); } catch { /* toast */ }
    };
    return [
      head(p.id ? `Proposta ${p.number}` : 'Nova proposta',
        p.id ? chip(STATUS[p.status], p.status) : null,
        el('button', { class: 'btn', text: '‹ Propostas', onclick: () => { S.edit = null; paint(); } }),
        el('button', { class: 'btn', text: 'Exportar…', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); popMenu(r.left, r.bottom + 4, [{ label: 'Word (.docx)', action: () => exportAs('docx') }, { label: 'PDF (impressão)', action: () => exportAs('pdf') }]); } }),
        el('button', { class: 'btn primary', text: 'Salvar', onclick: save })),
      el('div', { class: 'op-grid2' }, el('label', { class: 'col' }, el('span', { class: 'muted', text: 'Cliente' }), client), el('label', { class: 'col' }, el('span', { class: 'muted', text: 'Assunto' }), title)),
      el('div', { class: 'st-group' }, rows,
        el('div', { class: 'row' }, el('button', { class: 'btn', text: '+ Item', onclick: () => { p.lines.push({ description: '', qty: 1, unit: 'un', price: 0 }); paintLines(); rows.querySelector('.op-line:last-child input')?.focus(); } }),
          el('button', { class: 'btn', text: 'Do catálogo ▾', onclick: addFromCatalog }), el('div', { class: 'grow' }),
          el('label', { class: 'row', style: 'gap:6px' }, el('span', { class: 'muted', text: 'Desconto R$' }), disc), el('span', { class: 'op-total' }, 'Total ', totalEl))),
      el('div', { class: 'op-grid2' }, el('label', { class: 'col' }, el('span', { class: 'muted', text: 'Validade (dias)' }), valid), el('div')),
      el('label', { class: 'col' }, el('span', { class: 'muted', text: 'Condições' }), terms),
      el('label', { class: 'col' }, el('span', { class: 'muted', text: 'Observações' }), notes),
      p.id ? el('div', { class: 'row', style: 'flex-wrap:wrap' },
        p.status === 'rascunho' ? el('button', { class: 'btn', text: 'Marcar como enviada', onclick: () => setStatus('enviada') }) : null,
        p.status !== 'aceita' ? el('button', { class: 'btn primary', text: 'Cliente aceitou…', onclick: accept }) : null,
        p.status !== 'recusada' && p.status !== 'aceita' ? el('button', { class: 'btn', text: 'Cliente recusou', onclick: () => setStatus('recusada') }) : null,
        // Camelot › Faturamento (decisão #146): fatura de cobrança a partir da proposta aceita
        p.status === 'aceita' && opcoes.fora ? el('button', { class: 'btn', text: 'Faturar…', onclick: () => opcoes.fora('faturamento', 'faturas', { proposta: p.id }) }) : null,
        el('div', { class: 'grow' }),
        el('button', { class: 'btn danger', text: 'Excluir', onclick: async () => { if (await confirmBox(`Excluir a proposta ${p.number}? Lançamentos já pagos continuam no Financeiro.`, { ok: 'Excluir' })) { await call('op_proposal_delete', { id: p.id }); S.edit = null; await load(); paint(); } } })) : null,
    ];
  }
  function pagePropostas() {
    if (S.edit) return proposalEditor();
    return [head('Propostas', el('button', { class: 'btn primary', text: 'Nova proposta', onclick: newProposal })),
      table([{ label: 'Número' }, { label: 'Assunto' }, { label: 'Cliente' }, { label: 'Situação' }, { label: 'Total', num: true }],
        S.proposals.map((p) => ({ cells: [p.number, p.title, partyName(p.client), chip(STATUS[p.status], p.status), money(p.total)], onclick: () => { S.edit = JSON.parse(JSON.stringify(p)); paint(); } })),
        'Nenhuma proposta ainda. Crie a primeira com itens do seu catálogo ou digitados na hora.')];
  }

  // ---------- Pessoas e itens
  async function editParty(p) {
    if (await editarParceiro(p)) { await load(); paint(); document.dispatchEvent(new CustomEvent('exc-hub-changed')); }
  }
  function pagePessoas() {
    const list = S.parties.filter((p) => S.pfilter === 'todos' || papeis(p).includes(S.pfilter));
    return [head('Clientes e fornecedores', el('button', { class: 'btn primary', text: '+ Cadastro', onclick: () => editParty() })),
      el('p', { class: 'muted', style: 'margin:0', text: 'O mesmo cadastro das contas do CRM: mudar nome, CPF/CNPJ, e-mail ou telefone aqui muda lá também.' }),
      el('div', { class: 'hm-tabs' }, ...[['todos', 'Todos'], ['cliente', 'Clientes'], ['fornecedor', 'Fornecedores']].map(([k, n]) => el('button', { class: 'chip' + (S.pfilter === k ? ' on' : ''), text: n, onclick: () => { S.pfilter = k; paint(); } }))),
      table([{ label: 'Nome' }, { label: 'Papel' }, { label: 'CPF/CNPJ' }, { label: 'Contato' }],
        list.map((p) => ({ cells: [p.name, rotuloPapeis(p), fmtDoc(p.doc), [p.email, p.phone].filter(Boolean).join(' · ')], onclick: () => editParty(p),
          menu: [{ label: 'Editar', action: () => editParty(p) }, { label: 'Excluir', action: async () => {
            if (!(await confirmBox(`Excluir “${p.name}”? Propostas, lançamentos, compras e faturas dele ficam, sem o nome.`, { ok: 'Excluir' }))) return;
            try { await call('op_party_delete', { id: p.id }); await load(); paint(); } catch { /* toast */ }
          } }] })),
        'Nenhum cadastro ainda.')];
  }
  async function editItem(it = { id: 0, kind: 'servico', code: '', name: '', unit: 'un', price: 0 }) {
    const v = await formDialog(it.id ? 'Editar item' : 'Novo produto ou serviço', [
      { key: 'kind', label: 'Tipo', type: 'select', value: it.kind, options: [['servico', 'Serviço'], ['produto', 'Produto']] },
      { key: 'name', label: 'Nome', value: it.name },
      { key: 'code', label: 'Código (opcional)', value: it.code },
      { key: 'unit', label: 'Unidade', value: it.unit, placeholder: 'un, h, m², mês…' },
      { key: 'price', label: 'Preço (R$)', value: it.price, money: true, required: true },
    ]);
    if (!v) return;
    try { await call('op_item_save', { item: { ...it, ...v } }); await load(); paint(); toast('Item salvo.'); } catch { /* toast */ }
  }
  function pageItens() {
    return [head('Produtos e serviços', el('button', { class: 'btn primary', text: '+ Item', onclick: () => editItem() })),
      table([{ label: 'Nome' }, { label: 'Tipo' }, { label: 'Código' }, { label: 'Unidade' }, { label: 'Preço', num: true }],
        S.items.map((it) => ({ cells: [it.name, it.kind === 'servico' ? 'Serviço' : 'Produto', it.code, it.unit, money(it.price)], onclick: () => editItem(it),
          menu: [{ label: 'Editar', action: () => editItem(it) }, { label: 'Excluir', action: async () => { if (await confirmBox(`Excluir “${it.name}” do catálogo?`, { ok: 'Excluir' })) { await call('op_item_delete', { id: it.id }); await load(); paint(); } } }] })),
        'Catálogo vazio. Os itens daqui entram nas propostas com um clique.')];
  }

  // ---------- Financeiro
  async function editEntry(e = { id: 0, kind: S.finTab, party: null, description: '', amount: 0, due: today(), paid: '', proposal: null }) {
    const v = await formDialog(e.id ? 'Editar lançamento' : 'Novo lançamento', [
      { key: 'kind', label: 'Tipo', type: 'select', value: e.kind, options: [['receber', 'A receber'], ['pagar', 'A pagar']] },
      { key: 'description', label: 'Descrição', value: e.description },
      { key: 'party', label: 'Cliente ou fornecedor', type: 'select', value: e.party ?? '', options: [['', '—'], ...S.parties.map((p) => [p.id, p.name])] },
      { key: 'amount', label: 'Valor (R$)', value: e.amount || null, money: true, required: true },
      { key: 'due', label: 'Vencimento', type: 'date', value: e.due },
      { key: 'paid', label: 'Pago em (vazio = em aberto)', type: 'date', value: e.paid },
    ]);
    if (!v) return;
    try { await call('op_entry_save', { entry: { ...e, ...v, party: v.party ? Number(v.party) : null } }); await load(); paint(); } catch { /* toast */ }
  }
  function pageFinanceiro() {
    const t = today();
    const list = S.entries.filter((e) => e.kind === S.finTab);
    const open = list.filter((e) => !e.paid), late = open.filter((e) => e.due < t);
    const sum = (l) => l.reduce((s, e) => s + e.amount, 0);
    return [head('Financeiro', el('button', { class: 'btn primary', text: '+ Lançamento', onclick: () => editEntry() })),
      el('div', { class: 'hm-tabs' }, ...[['receber', 'A receber'], ['pagar', 'A pagar']].map(([k, n]) => el('button', { class: 'chip' + (S.finTab === k ? ' on' : ''), text: n, onclick: () => { S.finTab = k; paint(); } }))),
      el('div', { class: 'op-kpis small' }, el('div', { class: 'op-kpi' }, el('span', { class: 'muted', text: 'Em aberto' }), el('strong', { text: money(sum(open)) })),
        el('div', { class: 'op-kpi' }, el('span', { class: 'muted', text: 'Atrasado' }), el('strong', { class: late.length ? 'bad' : '', text: money(sum(late)) })),
        el('div', { class: 'op-kpi' }, el('span', { class: 'muted', text: 'Pago' }), el('strong', { text: money(sum(list.filter((e) => e.paid))) }))),
      table([{ label: 'Vencimento' }, { label: 'Descrição' }, { label: 'Cliente/fornecedor' }, { label: 'Situação' }, { label: 'Valor', num: true }],
        list.map((e) => {
          const st = entryState(e, t);
          return { cells: [brDate(e.due), e.description, e.party ? partyName(e.party) : '—', chip(st === 'paga' ? `pago ${brDate(e.paid)}` : st, st), money(e.amount)], onclick: () => editEntry(e),
            menu: [
              e.paid ? { label: 'Marcar como em aberto', action: async () => { await call('op_entry_save', { entry: { ...e, paid: '' } }); await load(); paint(); } }
                : { label: S.finTab === 'receber' ? 'Marcar como recebido hoje' : 'Marcar como pago hoje', action: async () => { await call('op_entry_save', { entry: { ...e, paid: t } }); await load(); paint(); } },
              { label: 'Editar', action: () => editEntry(e) },
              { label: 'Excluir', action: async () => { if (await confirmBox('Excluir este lançamento?', { ok: 'Excluir' })) { await call('op_entry_delete', { id: e.id }); await load(); paint(); } } },
            ] };
        }),
        S.finTab === 'receber' ? 'Nada a receber. Propostas aceitas entram aqui sozinhas.' : 'Nada a pagar.'),
      el('p', { class: 'muted', style: 'font-size:11.5px', text: 'Clique com o botão direito num lançamento para marcar como pago.' })];
  }

  // ---------- Folha
  async function editEmployee(e = { id: 0, name: '', cpf: '', role: '', salary: 0, dependents: 0, admitted: '', active: true }) {
    const v = await formDialog(e.id ? 'Editar funcionário' : 'Novo funcionário', [
      { key: 'name', label: 'Nome', value: e.name },
      { key: 'cpf', label: 'CPF', value: fmtDoc(e.cpf) },
      { key: 'role', label: 'Cargo', value: e.role },
      { key: 'salary', label: 'Salário bruto (R$)', value: e.salary || null, money: true, required: true },
      { key: 'dependents', label: 'Dependentes para o IR', type: 'number', value: e.dependents },
      { key: 'admitted', label: 'Admissão', type: 'date', value: e.admitted },
      { key: 'active', label: 'Ativo (entra na folha)', type: 'checkbox', value: e.active },
    ]);
    if (!v) return;
    try { await call('op_employee_save', { employee: { ...e, ...v } }); await load(); await loadPayroll(); paint(); } catch { /* toast */ }
  }
  async function loadPayroll() { try { S.payroll = await invoke('op_payroll', { month: S.month }); } catch (e) { S.payroll = null; toast(errMsg(e), true); } }
  async function addAdjust(slip) {
    const v = await formDialog(`Provento ou desconto — ${slip.name}`, [
      { key: 'kind', label: 'Tipo', type: 'select', value: 'provento', options: [['provento', 'Provento (hora extra, comissão…)'], ['desconto', 'Desconto (vale-transporte, adiantamento…)']] },
      { key: 'description', label: 'Descrição' },
      { key: 'amount', label: 'Valor (R$)', money: true, required: true },
      { key: 'taxable', label: 'Entra no cálculo de INSS/IRRF (provento)', type: 'checkbox', value: true },
    ], { ok: 'Lançar' });
    if (!v) return;
    try { await call('op_adjust_save', { adjust: { id: 0, employee: slip.employee, month: S.month, description: v.description, amount: v.kind === 'desconto' ? -v.amount : v.amount, taxable: v.kind === 'provento' && v.taxable } }); await loadPayroll(); paint(); } catch { /* toast */ }
  }
  // Férias, 13º e rescisão: calcula no Rust (operador_verbas.rs) e mostra o demonstrativo.
  function showStatement(st, { termination = false } = {}) {
    const close = () => { overlay.remove(); overlayHooks.pop(); };
    const title = `${st.title} — ${st.name}`;
    const row = (l) => el('tr', { class: l.kind }, el('td', { text: l.label }), el('td', { class: 'num', text: l.kind === 'provento' ? money(l.amount) : '' }), el('td', { class: 'num', text: l.kind === 'desconto' ? money(l.amount) : '' }));
    const info = st.lines.filter((l) => l.kind === 'info');
    const launch = async (btn) => {
      const v = await formDialog('Lançar a pagar', [{ key: 'due', label: 'Vencimento', type: 'date', value: addDays(termination ? 10 : 0) }], { ok: 'Lançar' });
      if (!v) return;
      try { await call('op_entry_save', { entry: { id: 0, kind: 'pagar', party: null, description: title, amount: st.net, due: v.due, paid: '', proposal: null } }); btn.disabled = true; btn.textContent = 'Lançado'; toast('Lançado em Financeiro › A pagar.'); await load(); } catch { /* toast */ }
    };
    const deactivate = async (btn) => {
      const emp = S.employees.find((x) => x.id === st.employee);
      if (!emp || !(await confirmBox(`Marcar ${emp.name} como inativo? Sai da folha mensal; o cadastro continua em Funcionários inativos.`, { ok: 'Marcar inativo' }))) return;
      try { await call('op_employee_save', { employee: { ...emp, active: false } }); btn.disabled = true; btn.textContent = 'Inativo'; await load(); await loadPayroll(); paint(); } catch { /* toast */ }
    };
    const overlay = el('div', { class: 'share-overlay', onclick: (e) => { if (e.target === overlay) close(); } },
      el('div', { class: 'card col op-stmt', style: 'width:min(620px, calc(100vw - 32px));max-height:86vh;overflow:auto', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        el('h3', { style: 'margin:0', text: st.title }), el('div', { class: 'muted', text: `${st.name}${st.role ? ' · ' + st.role : ''}` }),
        el('table', { class: 'op-stmt-t' }, el('thead', {}, el('tr', {}, el('th', { text: 'Descrição' }), el('th', { class: 'num', text: 'Proventos' }), el('th', { class: 'num', text: 'Descontos' }))),
          el('tbody', {}, ...st.lines.filter((l) => l.kind !== 'info').map(row),
            el('tr', {}, el('td', {}, el('strong', { text: 'Totais' })), el('td', { class: 'num' }, el('strong', { text: money(st.gross) })), el('td', { class: 'num' }, el('strong', { text: money(st.discounts) }))))),
        el('div', { class: 'op-kpis small' },
          el('div', { class: 'op-kpi' }, el('span', { class: 'muted', text: 'Líquido a receber' }), el('strong', { class: st.net < 0 ? 'bad' : '', text: money(st.net) })),
          el('div', { class: 'op-kpi' }, el('span', { class: 'muted', text: 'FGTS (empresa)' }), el('strong', { text: money(st.fgts) })),
          ...info.map((l) => el('div', { class: 'op-kpi' }, el('span', { class: 'muted', text: l.label }), el('strong', { text: money(l.amount) })))),
        el('ul', { class: 'muted', style: 'font-size:12px;margin:0;padding-left:18px' }, ...st.notes.map((n) => el('li', { text: n }))),
        el('p', { class: 'muted op-legal', text: `${st.source} Apoio de cálculo: confira com seu contador antes de pagar.` }),
        el('div', { class: 'row', style: 'justify-content:flex-end;flex-wrap:wrap' },
          el('button', { class: 'btn', text: 'PDF', onclick: () => exportMarkdown('pdf', { md: statementMarkdown(st, S.company), title }) }),
          el('button', { class: 'btn', text: 'Word', onclick: () => exportMarkdown('docx', { md: statementMarkdown(st, S.company), title }) }),
          st.net > 0 ? el('button', { class: 'btn', text: 'Lançar a pagar', onclick: (e) => launch(e.currentTarget) }) : null,
          termination ? el('button', { class: 'btn', text: 'Marcar como inativo', onclick: (e) => deactivate(e.currentTarget) }) : null,
          el('button', { class: 'btn primary', text: 'Fechar', onclick: close }))));
    overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    overlayHooks.push();
    document.body.append(overlay);
    overlay.querySelector('.btn.primary').focus();
  }
  const avgField = { key: 'average', label: 'Média mensal de variáveis (R$, opcional)', money: true, hint: 'Horas extras, comissões e adicionais habituais dos últimos meses.' };
  async function calcVacation(slip) {
    const v = await formDialog(`Férias — ${slip.name}`, [
      { key: 'start', label: 'Início das férias', type: 'date', value: addDays(30) },
      { key: 'absences', label: 'Faltas injustificadas no período aquisitivo', type: 'number', value: 0, hint: 'Até 5: 30 dias; 6–14: 24; 15–23: 18; 24–32: 12 (art. 130 CLT).' },
      { key: 'sell', label: 'Vender 1/3 (abono pecuniário)', type: 'checkbox', value: false },
      { key: 'days', label: 'Dias de gozo (vazio ou 0 = todos)', type: 'number', value: '' },
      avgField,
    ], { ok: 'Calcular' });
    if (!v) return;
    try { showStatement(await invoke('op_vacation', { employee: slip.employee, start: v.start, absences: v.absences || 0, days: v.days || 0, sell: v.sell, average: v.average || 0 })); } catch (e) { toast(errMsg(e), true); }
  }
  async function calcThirteenth(slip) {
    const v = await formDialog(`13º salário — ${slip.name}`, [
      { key: 'year', label: 'Ano', type: 'number', value: Number(S.month.slice(0, 4)) },
      { key: 'firstPaid', label: '1ª parcela já paga (R$; vazio = metade)', money: true },
      avgField,
    ], { ok: 'Calcular' });
    if (!v) return;
    try { showStatement(await invoke('op_thirteenth', { employee: slip.employee, year: v.year, average: v.average || 0, firstPaid: v.firstPaid || null })); } catch (e) { toast(errMsg(e), true); }
  }
  async function calcTermination(slip) {
    const v = await formDialog(`Rescisão — ${slip.name}`, [
      { key: 'reason', label: 'Motivo', type: 'select', value: 'sem_justa_causa', options: [['sem_justa_causa', 'Dispensa sem justa causa'], ['pedido', 'Pedido de demissão'], ['acordo', 'Acordo (art. 484-A)'], ['justa_causa', 'Dispensa por justa causa']] },
      { key: 'end', label: 'Último dia trabalhado', type: 'date', value: today() },
      { key: 'notice', label: 'Aviso prévio', type: 'select', value: 'indenizado', options: [['indenizado', 'Indenizado (sem justa causa ou acordo)'], ['trabalhado', 'Trabalhado (ou dispensado)'], ['nao_cumprido', 'Não cumprido pelo empregado (pedido de demissão)']] },
      { key: 'vested', label: 'Períodos de férias vencidas não gozadas (0 a 2)', type: 'number', value: 0 },
      { key: 'fgtsBalance', label: 'Saldo do FGTS para a multa (R$)', money: true, hint: 'Do extrato do FGTS; deixe vazio se não houver multa.' },
      { key: 'thirteenthPaid', label: '13º já adiantado no ano (R$)', money: true },
      avgField,
    ], { ok: 'Calcular', width: 500 });
    if (!v) return;
    try {
      const st = await invoke('op_termination', { employee: slip.employee, input: { reason: v.reason, end: v.end, notice: v.notice, vested: v.vested || 0, fgts_balance: v.fgtsBalance || 0, thirteenth_paid: v.thirteenthPaid || 0, average: v.average || 0 } });
      showStatement(st, { termination: true });
    } catch (e) { toast(errMsg(e), true); }
  }
  function pageFolha() {
    const pr = S.payroll;
    const month = el('input', { type: 'month', value: S.month, 'aria-label': 'Mês', onchange: async (e) => { if (e.target.value) { S.month = e.target.value; await loadPayroll(); paint(); } } });
    const exportAll = async () => {
      if (!pr?.slips.length) return;
      const md = pr.slips.map((s) => payslipMarkdown(s, S.month, S.company)).join('\n\n___\n\n');
      exportMarkdown('pdf', { md, title: `Holerites ${S.month}` });
    };
    return [head(`Folha de ${monthName(S.month)}`, month, el('button', { class: 'btn', text: '+ Funcionário', onclick: () => editEmployee() }), el('button', { class: 'btn', text: 'Holerites (PDF)', disabled: !pr?.slips.length, onclick: exportAll })),
      pr ? table([{ label: 'Funcionário' }, { label: 'Bruto', num: true }, { label: 'INSS', num: true }, { label: 'IRRF', num: true }, { label: 'Outros desc.', num: true }, { label: 'Líquido', num: true }, { label: 'FGTS', num: true }],
        pr.slips.map((s) => {
          const emp = S.employees.find((x) => x.id === s.employee);
          return { cells: [el('span', { class: 'col', style: 'gap:0' }, el('strong', { text: s.name }), el('span', { class: 'muted', style: 'font-size:11px', text: s.role })), money(s.gross), money(s.inss), money(s.irrf), money(s.discounts.reduce((a, [, v]) => a + v, 0)), el('strong', { text: money(s.net) }), money(s.fgts)],
            onclick: () => addAdjust(s),
            menu: [
              { label: 'Lançar provento ou desconto…', action: () => addAdjust(s) },
              { label: 'Holerite em PDF', action: () => exportMarkdown('pdf', { md: payslipMarkdown(s, S.month, S.company), title: `Holerite ${s.name} ${S.month}` }) },
              { label: 'Holerite em Word', action: () => exportMarkdown('docx', { md: payslipMarkdown(s, S.month, S.company), title: `Holerite ${s.name} ${S.month}` }) },
              'sep',
              { label: 'Férias…', action: () => calcVacation(s) },
              { label: '13º salário…', action: () => calcThirteenth(s) },
              { label: 'Rescisão…', action: () => calcTermination(s) },
              'sep',
              ...pr.adjust.filter((a) => a.employee === s.employee).map((a) => ({ label: `Remover “${a.description}” (${money(Math.abs(a.amount))})`, action: async () => { await call('op_adjust_delete', { id: a.id }); await loadPayroll(); paint(); } })),
              'sep',
              { label: 'Editar funcionário', action: () => emp && editEmployee(emp) },
            ] };
        }), 'Nenhum funcionário ativo. Cadastre com + Funcionário.') : el('div', { class: 'empty', text: 'Calculando…' }),
      pr && pr.slips.length ? el('div', { class: 'op-kpis small' },
        ...[['Bruto', pr.total_gross], ['INSS', pr.total_inss], ['IRRF', pr.total_irrf], ['Líquido', pr.total_net], ['FGTS (empresa)', pr.total_fgts]].map(([n, v]) => el('div', { class: 'op-kpi' }, el('span', { class: 'muted', text: n }), el('strong', { text: money(v) })))) : null,
      S.employees.some((e) => !e.active) ? el('details', {}, el('summary', { text: 'Funcionários inativos' }),
        ...S.employees.filter((e) => !e.active).map((e) => el('div', { class: 'row', style: 'padding:4px 0' }, el('span', { style: 'flex:1', text: e.name }), el('button', { class: 'btn', text: 'Editar', onclick: () => editEmployee(e) })))) : null,
      el('p', { class: 'muted op-legal', text: `Tabela ${pr?.year || ''}: ${pr?.source || ''} Clique num funcionário para lançar provento ou desconto; botão direito para holerite. A folha é apoio de cálculo: eSocial e DCTFWeb não são enviados pelo Excalibur. Botão direito também calcula férias, 13º e rescisão.` })];
  }

  // ---------- Empresa e tabelas
  async function pageEmpresaAsync() { S.tables = await invoke('op_tables_get', { year: Number(S.month.slice(0, 4)) }).catch(() => null); paint(); }
  function pageEmpresa() {
    const c = S.company;
    const f = (key, label, attrs = {}) => { const i = el('input', { value: key === 'doc' ? fmtDoc(c[key]) : c[key] || '', 'aria-label': label, ...attrs }); i.dataset.key = key; return el('label', { class: 'col' }, el('span', { class: 'muted', text: label }), i); };
    const form = el('div', { class: 'st-group' }, f('name', 'Razão social ou nome'), f('doc', 'CNPJ ou CPF'), f('email', 'E-mail', { type: 'email' }), f('phone', 'Telefone', { type: 'tel' }), f('address', 'Endereço'),
      el('div', {}, el('button', { class: 'btn primary', text: 'Salvar', onclick: async () => {
        const company = Object.fromEntries([...form.querySelectorAll('input')].map((i) => [i.dataset.key, i.value]));
        try { S.company = await call('op_company_set', { company }); toast('Dados da empresa salvos.'); paint(); } catch { /* toast */ }
      } })));
    const t = S.tables;
    const fmtB = (b, ir) => `${b.upto > 9e15 ? 'acima' : 'até ' + money(b.upto)}: ${(b.rate / 100).toLocaleString('pt-BR')}%${ir ? ` − ${money(b.deduct)}` : ''}`;
    const tablesBox = t ? el('div', { class: 'st-group' },
      el('h3', { text: `Tabelas da folha (${t.year})` }),
      el('div', { class: 'op-grid2' },
        el('div', { class: 'col', style: 'gap:2px' }, el('strong', { text: 'INSS (progressivo)' }), ...t.inss.map((b) => el('span', { text: fmtB(b, false) }))),
        el('div', { class: 'col', style: 'gap:2px' }, el('strong', { text: 'IRRF (mensal)' }), ...t.irrf.map((b) => el('span', { text: fmtB(b, true) })),
          el('span', { class: 'muted', text: `Dependente ${money(t.dependent)} · simplificado ${money(t.simplified)}` }),
          el('span', { class: 'muted', text: `Redução: zera até ${money(t.red_full)}; decrescente até ${money(t.red_end)}` }))),
      el('span', { class: 'muted', style: 'font-size:11.5px', text: t.source }),
      el('div', {}, el('button', { class: 'btn', text: 'Editar tabela…', onclick: editTables }))) : null;
    return [head('Empresa'), form, tablesBox];
  }
  async function editTables() {
    const t = S.tables;
    const toText = (l, ir) => l.map((b) => [b.upto > 9e15 ? 'acima' : (b.upto / 100).toFixed(2).replace('.', ','), (b.rate / 100).toString().replace('.', ','), ir ? (b.deduct / 100).toFixed(2).replace('.', ',') : ''].filter((x, i) => ir || i < 2).join(' ; ')).join('\n');
    const v = await formDialog('Editar tabela da folha', [
      { key: 'year', label: 'Ano de vigência', type: 'number', value: t.year },
      { key: 'inss', label: 'INSS: uma faixa por linha — limite ; alíquota %', type: 'textarea', value: toText(t.inss, false) },
      { key: 'irrf', label: 'IRRF: limite (ou "acima") ; alíquota % ; parcela a deduzir', type: 'textarea', value: toText(t.irrf, true) },
      { key: 'dependent', label: 'Dedução por dependente (R$)', money: true, value: t.dependent },
      { key: 'simplified', label: 'Desconto simplificado (R$)', money: true, value: t.simplified },
      { key: 'source', label: 'Fonte (lei, portaria)', value: t.source },
    ], { width: 560 });
    if (!v) return;
    const parse = (txt, ir) => txt.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const [a, r, d] = l.split(';').map((x) => x.trim());
      return { upto: /acima/i.test(a) ? Number.MAX_SAFE_INTEGER : parseMoney(a), rate: Math.round(Number(String(r).replace(',', '.')) * 100), deduct: ir ? parseMoney(d || '0') : 0 };
    });
    const tables = { ...t, year: v.year, inss: parse(v.inss, false), irrf: parse(v.irrf, true), dependent: v.dependent, simplified: v.simplified, source: v.source };
    if ([...tables.inss, ...tables.irrf].some((b) => b.upto == null || Number.isNaN(b.rate) || b.deduct == null)) return toast('Confira as faixas: use números como 1.621,00 ; 7,5', true);
    try { await call('op_tables_set', { tables }); toast('Tabela salva.'); await pageEmpresaAsync(); await loadPayroll(); } catch { /* toast */ }
  }

  // ---------- navegação
  function go(sec) {
    if (!visivel(sec)) return void opcoes.fora?.('ops', sec); // mora em outro módulo do Camelot
    S.sec = sec; S.edit = null; if (sec === 'folha') loadPayroll().then(paint); if (sec === 'empresa') pageEmpresaAsync(); paint(); page.parentElement.scrollTop = 0;
  }
  // abrir uma proposta específica (o CRM pede pelo id)
  const openProposal = (id) => {
    if (!visivel('propostas')) return void opcoes.fora?.('ops', 'propostas', { proposal: id });
    const p = S.proposals.find((x) => x.id === id); if (!p) return; S.sec = 'propostas'; S.edit = JSON.parse(JSON.stringify(p)); paint();
  };
  const voltar = opcoes.voltar ? el('button', { class: 'st-nav-btn cm-voltar', title: 'Voltar aos módulos do Camelot', onclick: opcoes.voltar },
    svg('<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>'), el('span', { text: 'Camelot' })) : null;
  function paint() {
    clear(nav).append(nav.botaoEncolher, ...(voltar ? [voltar] : []), el('div', { class: 'st-nav-title', text: opcoes.titulo || 'Operador' }),
      ...visiveis.map(([k, n, d]) => el('button', { class: 'st-nav-btn' + (S.sec === k ? ' on' : ''), 'aria-current': S.sec === k ? 'page' : null, onclick: () => go(k) }, svg(d), el('span', { text: n }))));
    const pages = { inicio: pageInicio, propostas: pagePropostas, pessoas: pagePessoas, itens: pageItens, financeiro: pageFinanceiro, folha: pageFolha, empresa: pageEmpresa };
    clear(page).append(...pages[S.sec]().filter(Boolean));
  }
  // cadastro único (#149): Contatos e o CRM mudam os mesmos parceiros; só a lista é trocada (sem repintar um editor aberto)
  const parceirosMudaram = async () => {
    try { S.parties = await invoke('op_parties'); } catch { return; }
    if (S.sec === 'pessoas') paint();
  };
  document.addEventListener('exc-hub-changed', parceirosMudaram);
  const ctrl = { go, openProposal, load, off: () => document.removeEventListener('exc-hub-changed', parceirosMudaram) };
  await load();
  if (ctx?.payload?.proposal && visivel('propostas')) { const p = S.proposals.find((x) => x.id === ctx.payload.proposal); if (p) { S.sec = 'propostas'; S.edit = JSON.parse(JSON.stringify(p)); } }
  if (ctx?.payload?.nova && visivel('propostas')) { S.sec = 'propostas'; return (newProposal(), ctrl); } // newProposal pinta
  if (S.sec === 'folha') await loadPayroll();
  if (S.sec === 'empresa') await pageEmpresaAsync();
  paint();
  return ctrl;
}
