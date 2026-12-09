// Camelot › Faturamento (decisão #146): faturas de cobrança SEM valor fiscal. Rascunho → emitida → (cancelada).
// Emitir lança as parcelas em Financeiro › A receber e, se marcado, dá baixa dos produtos no Estoque. Uma fatura pode
// nascer de uma proposta aceita (as parcelas da proposta em aberto são trocadas pelas da fatura). Dados em faturamento.rs.
import { invoke } from '../../../api.js';
import { el, clear, toast, errMsg, confirmBox, encolhivel, usarCss } from '../../../util.js';
import { exportMarkdown } from '../../../export.js';
import { popMenu } from '../../../desktop/menu.js';
import { parseMoney, fmtMoney, thisMonth, today } from '../../../workspace/controle-core.js';
import { formDialog } from '../gestao/operador.js';
import { papeis } from '../gestao/operador-core.js';
import { pintarNav, cabeca, chip, tabela, dataBr } from '../comum.js';
import { fmtQtd, parseQtd } from '../estoque/estoque-core.js';
import { MUDOU } from '../estoque/estoque.js';
import { SITUACAO, CHIP, AVISO_FISCAL, linhaTotal, totalFatura, emAberto, situacao, filtrarFaturas, resumo, faturaMarkdown } from './faturamento-core.js';

const SECOES = [['faturas', 'Faturas', '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>']];
const ABAS = [['abertas', 'Em aberto'], ['rascunhos', 'Rascunhos'], ['pagas', 'Pagas'], ['canceladas', 'Canceladas'], ['todas', 'Todas']];
const emDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return today(d); };
const reais = (c) => ((c || 0) / 100).toFixed(2).replace('.', ',');

export async function montar(root, ctx, opcoes = {}) {
  await Promise.all([usarCss('operador'), usarCss('hub')]);
  const S = { faturas: [], parties: [], items: [], proposals: [], company: {}, aba: 'abertas', edit: null };
  const nav = el('nav', { class: 'st-nav', 'aria-label': 'Seções do Faturamento' });
  encolhivel(nav, opcoes.lado || 'camelot', 'as seções', { icones: true });
  const page = el('div', { class: 'page col st-page op-page' });
  root.append(el('div', { class: 'st op' }, nav, el('div', { class: 'st-scroll' }, page)));

  const call = async (cmd, args) => { try { return await invoke(cmd, args); } catch (e) { toast(errMsg(e), true); throw e; } };
  async function load() {
    try {
      [S.faturas, S.parties, S.items, S.proposals, S.company] = await Promise.all(['op_invoices', 'op_parties', 'op_items', 'op_proposals', 'op_company_get'].map((c) => invoke(c)));
    } catch (e) { toast(errMsg(e), true); }
  }
  const nomeParte = (id) => S.parties.find((x) => x.id === id)?.name || '—';
  const linhaVazia = () => ({ item: null, description: '', qty: 1, unit: 'un', price: 0 });
  const go = () => { S.edit = null; paint(); };
  // propostas aceitas que ainda não têm fatura (cancelada não conta)
  const aFaturar = () => S.proposals.filter((p) => p.status === 'aceita' && !S.faturas.some((f) => f.proposal === p.id && f.status !== 'cancelada'));

  function nova() { S.edit = { id: 0, number: '', client: null, proposal: null, status: 'rascunho', discount: 0, notes: '', lines: [linhaVazia()], parcelas: [] }; paint(); }
  function abrir(id) {
    const f = S.faturas.find((x) => x.id === id);
    if (!f) toast('Fatura não encontrada.', true);
    S.edit = f ? structuredClone(f) : null;
    paint();
  }
  async function deProposta(id) {
    try { const fid = await call('op_invoice_from_proposal', { proposal: id }); await load(); abrir(fid); toast('Rascunho criado com os itens da proposta. Confira e emita.'); }
    catch { paint(); }
  }

  // ---------- lista
  function pageLista() {
    const hoje = today();
    const r = resumo(S.faturas, hoje, thisMonth());
    const lista = filtrarFaturas(S.faturas, S.aba, hoje);
    const pendentes = aFaturar();
    const kpi = (label, valor, sub, bad) => el('div', { class: 'op-kpi' }, el('span', { class: 'muted', text: label }), el('strong', { class: bad ? 'bad' : '', text: valor }), el('span', { class: 'muted', style: 'font-size:11.5px', text: sub }));
    return [
      cabeca('Faturamento',
        el('button', { class: 'btn', text: `Faturar proposta aceita${pendentes.length ? ` (${pendentes.length})` : ''} ▾`, onclick: (e) => {
          const b = e.currentTarget.getBoundingClientRect();
          popMenu(b.left, b.bottom + 4, pendentes.length ? pendentes.map((p) => ({ label: `${p.number} — ${p.title} (${fmtMoney(p.total)})`, action: () => deProposta(p.id) }))
            : [{ label: 'Nenhuma proposta aceita sem fatura', disabled: true }]);
        } }),
        el('button', { class: 'btn primary', text: 'Nova fatura', onclick: nova })),
      el('div', { class: 'op-kpis' },
        kpi('Faturado no mês', fmtMoney(r.mes), 'faturas emitidas neste mês'),
        kpi('A receber', fmtMoney(r.aReceber), 'parcelas em aberto'),
        kpi('Atrasado', fmtMoney(r.atrasado), r.atrasado ? 'vencido e não recebido' : 'nada atrasado', r.atrasado > 0)),
      el('div', { class: 'seg', role: 'tablist' }, ...ABAS.map(([k, n]) => el('button', { role: 'tab', 'aria-selected': S.aba === k ? 'true' : 'false', class: S.aba === k ? 'on' : '', text: n, onclick: () => { S.aba = k; paint(); } }))),
      tabela([{ label: 'Número' }, { label: 'Cliente', w: '2fr' }, { label: 'Emissão' }, { label: 'Situação' }, { label: 'Total', num: true }, { label: 'Em aberto', num: true }],
        lista.map((f) => { const s = situacao(f, hoje); return { cells: [f.number, nomeParte(f.client), dataBr(f.issued) || '—', chip(SITUACAO[s], CHIP[s]), fmtMoney(f.total), f.status === 'emitida' ? fmtMoney(emAberto(f)) : '—'], onclick: () => abrir(f.id) }; }),
        S.aba === 'abertas' ? 'Nenhuma fatura em aberto.' : 'Nenhuma fatura aqui.'),
      el('p', { class: 'muted op-legal', text: `${AVISO_FISCAL} A situação (em aberto, atrasada, paga) acompanha as parcelas em Financeiro › A receber.` }),
    ];
  }

  // ---------- fatura
  function pageEditor() {
    const f = S.edit;
    const fechada = f.status !== 'rascunho';
    const hoje = today();
    const rows = el('div', { class: 'op-lines' });
    const totalEl = el('strong');
    const recalc = () => { totalEl.textContent = fmtMoney(totalFatura(f.lines, f.discount)); rows.querySelectorAll('.op-ltotal').forEach((x, i) => { x.textContent = fmtMoney(linhaTotal(f.lines[i])); }); };
    const opcoesItem = (sel) => [el('option', { value: '', text: 'Sem produto do catálogo', selected: sel == null }),
      ...S.items.map((it) => el('option', { value: String(it.id), text: it.kind === 'produto' ? it.name : `${it.name} (serviço)`, selected: sel === it.id }))];
    const paintLines = () => {
      clear(rows).append(el('div', { class: 'op-line cm-compra-line op-lhead' }, ...['Produto', 'Descrição', 'Qtd.', 'Un.', 'Preço', 'Total', ''].map((t) => el('span', { text: t }))),
        ...f.lines.map((l, i) => {
          const desc = el('input', { value: l.description, disabled: fechada, 'aria-label': `Descrição do item ${i + 1}`, oninput: (e) => { l.description = e.target.value; } });
          const un = el('input', { value: l.unit, disabled: fechada, 'aria-label': 'Unidade', oninput: (e) => { l.unit = e.target.value; } });
          const preco = el('input', { value: reais(l.price), disabled: fechada, inputmode: 'decimal', 'aria-label': 'Preço unitário', oninput: (e) => { const v = parseMoney(e.target.value); if (v != null) { l.price = v; recalc(); } } });
          const item = el('select', { disabled: fechada, 'aria-label': `Produto do item ${i + 1}`, onchange: (e) => {
            const antes = S.items.find((x) => x.id === l.item);
            l.item = e.target.value ? Number(e.target.value) : null;
            const it = S.items.find((x) => x.id === l.item);
            if (it && (!l.description || l.description === antes?.name)) { l.description = it.name; l.unit = it.unit; desc.value = it.name; un.value = it.unit; }
            if (it && !l.price) { l.price = it.price; preco.value = reais(l.price); recalc(); }
          } }, ...opcoesItem(l.item));
          const qtd = el('input', { value: fmtQtd(l.qty), disabled: fechada, inputmode: 'decimal', 'aria-label': 'Quantidade', oninput: (e) => { const v = parseQtd(e.target.value); if (v > 0) { l.qty = v; recalc(); } } });
          return el('div', { class: 'op-line cm-compra-line' }, item, desc, qtd, un, preco, el('span', { class: 'op-ltotal num' }),
            fechada ? el('span') : el('button', { class: 'ib', text: '×', title: 'Tirar item', 'aria-label': `Tirar item ${i + 1}`, disabled: f.lines.length === 1, onclick: () => { f.lines.splice(i, 1); paintLines(); } }));
        }));
      recalc();
    };
    paintLines();

    const cliente = el('select', { disabled: fechada, 'aria-label': 'Cliente', onchange: (e) => { f.client = e.target.value ? Number(e.target.value) : null; } },
      el('option', { value: '', text: 'Sem cliente' }), ...S.parties.filter((x) => papeis(x).includes('cliente') || x.id === f.client).map((x) => el('option', { value: String(x.id), text: x.name, selected: f.client === x.id })));
    const desconto = el('input', { value: f.discount ? reais(f.discount) : '', placeholder: '0,00', disabled: fechada, inputmode: 'decimal', 'aria-label': 'Desconto', oninput: (e) => { const v = parseMoney(e.target.value || '0'); if (v != null) { f.discount = v; recalc(); } } });
    const notas = el('textarea', { rows: '2', disabled: fechada, 'aria-label': 'Observações', oninput: (e) => { f.notes = e.target.value; } }); notas.value = f.notes || '';
    const origem = f.proposal ? S.proposals.find((p) => p.id === f.proposal) : null;

    const salvar = async () => {
      const linhas = f.lines.filter((l) => l.description.trim() || l.price || l.item);
      if (!linhas.length) { toast('A fatura precisa de pelo menos um item.', true); return false; }
      try { const id = await call('op_invoice_save', { invoice: { ...f, lines: linhas } }); await load(); abrir(id); toast('Fatura salva.'); return true; }
      catch { return false; }
    };
    const emitir = async () => {
      if (!(await salvar())) return;
      const g = S.edit;
      const temProduto = g.lines.some((l) => S.items.find((x) => x.id === l.item)?.kind === 'produto');
      const v = await formDialog(`Emitir a fatura ${g.number}`, [
        { key: 'issued', label: 'Emissão', type: 'date', value: today() },
        { key: 'due', label: 'Primeiro vencimento', type: 'date', value: emDias(30) },
        { key: 'n', label: 'Parcelas', type: 'number', value: 1, hint: `Total de ${fmtMoney(g.total)}, lançado em A receber.${g.proposal ? ' As parcelas da proposta ainda em aberto saem do Financeiro e ficam as da fatura.' : ''}` },
        ...(temProduto ? [{ key: 'stock', label: 'Dar baixa dos produtos no Estoque', type: 'checkbox', value: true }] : []),
      ], { ok: 'Emitir' });
      if (!v) return;
      try {
        await call('op_invoice_issue', { id: g.id, issued: v.issued, firstDue: v.due, installments: v.n, stock: !!v.stock });
        if (v.stock) document.dispatchEvent(new CustomEvent(MUDOU));
        await load(); abrir(g.id);
        toast(v.stock ? 'Fatura emitida: parcelas em A receber e baixa no Estoque.' : 'Fatura emitida: parcelas em A receber.');
      } catch { /* toast */ }
    };
    const cancelar = async () => {
      if (!(await confirmBox(`Cancelar a fatura ${f.number}? As parcelas saem de A receber${f.stock ? ' e os produtos voltam ao Estoque' : ''}. A fatura fica no histórico como cancelada.`, { ok: 'Cancelar fatura' }))) return;
      try { await call('op_invoice_cancel', { id: f.id, date: today() }); if (f.stock) document.dispatchEvent(new CustomEvent(MUDOU)); await load(); abrir(f.id); toast('Fatura cancelada.'); } catch { /* toast */ }
    };
    const excluir = async () => {
      if (!(await confirmBox(`Excluir o rascunho ${f.number}?`, { ok: 'Excluir' }))) return;
      try { await call('op_invoice_delete', { id: f.id }); await load(); go(); toast('Rascunho excluído.'); } catch { /* toast */ }
    };
    const exportar = (e) => {
      const b = e.currentTarget.getBoundingClientRect();
      const sair = (kind) => exportMarkdown(kind, { md: faturaMarkdown(f, S.company, S.parties.find((x) => x.id === f.client)), title: `Fatura ${f.number}` });
      popMenu(b.left, b.bottom + 4, [{ label: 'Word (.docx)', action: () => sair('docx') }, { label: 'PDF (impressão)', action: () => sair('pdf') }]);
    };
    const s = situacao(f, hoje);

    return [
      cabeca(f.id ? `Fatura ${f.number}` : 'Nova fatura', f.id ? chip(SITUACAO[s], CHIP[s]) : null,
        el('button', { class: 'btn', text: '‹ Faturas', onclick: go }),
        f.status === 'emitida' ? el('button', { class: 'btn', text: 'Exportar…', onclick: exportar }) : null,
        fechada ? null : el('button', { class: 'btn primary', text: 'Salvar', onclick: () => salvar() })),
      f.status === 'emitida' ? el('div', { class: 'op-hint' }, el('strong', { text: `Emitida em ${dataBr(f.issued)}` }),
        el('span', { class: 'muted', text: `${f.stock ? 'Baixa feita no Estoque. ' : ''}Fatura emitida não muda; para corrigir, cancele e emita outra. Marque os recebimentos em Financeiro › A receber.` }),
        opcoes.fora ? el('button', { class: 'btn', text: 'Ver A receber', onclick: () => opcoes.fora('ops', 'financeiro') }) : null) : null,
      el('div', { class: 'op-grid2' },
        el('label', { class: 'col' }, el('span', { class: 'muted', text: 'Cliente' }), cliente),
        el('div', { class: 'col' }, el('span', { class: 'muted', text: 'Origem' }), el('span', { text: origem ? `Proposta ${origem.number} — ${origem.title}` : 'Fatura avulsa' }))),
      el('div', { class: 'st-group' }, rows,
        el('div', { class: 'row' },
          fechada ? null : el('button', { class: 'btn', text: '+ Item', onclick: () => { f.lines.push(linhaVazia()); paintLines(); rows.querySelector('.op-line:last-child select')?.focus(); } }),
          el('div', { class: 'grow' }),
          el('label', { class: 'row', style: 'gap:6px' }, el('span', { class: 'muted', text: 'Desconto R$' }), desconto),
          el('span', { class: 'op-total' }, 'Total ', totalEl))),
      f.parcelas?.length ? el('h3', { text: 'Parcelas em A receber' }) : null,
      f.parcelas?.length ? tabela([{ label: 'Parcela' }, { label: 'Vencimento' }, { label: 'Valor', num: true }, { label: 'Situação' }],
        f.parcelas.map((p, i) => ({ cells: [`${i + 1}/${f.parcelas.length}`, dataBr(p.due), fmtMoney(p.amount), p.paid ? chip(`recebida ${dataBr(p.paid)}`, 'paga') : chip(p.due < hoje ? 'atrasada' : 'em aberto', p.due < hoje ? 'atrasada' : 'aberta')] })), '') : null,
      el('label', { class: 'col' }, el('span', { class: 'muted', text: 'Observações (saem na fatura)' }), notas),
      f.id ? el('div', { class: 'row', style: 'flex-wrap:wrap' },
        f.status === 'rascunho' ? el('button', { class: 'btn primary', text: 'Emitir…', onclick: emitir }) : null,
        f.status === 'emitida' ? el('button', { class: 'btn danger', text: 'Cancelar fatura', onclick: cancelar }) : null,
        el('div', { class: 'grow' }),
        f.status === 'rascunho' ? el('button', { class: 'btn danger', text: 'Excluir', onclick: excluir }) : null) : null,
      el('p', { class: 'muted op-legal', text: AVISO_FISCAL }),
    ];
  }

  function paint() {
    pintarNav(nav, opcoes, 'Faturamento', SECOES, 'faturas', go);
    clear(page).append(...(S.edit ? pageEditor() : pageLista()).filter(Boolean));
  }
  await load();
  const p = ctx?.payload || {};
  if (p.fatura) abrir(p.fatura);
  else if (p.proposta) await deProposta(p.proposta);
  else if (p.nova) nova();
  else paint();
  return { go, reload: async () => { await load(); if (!S.edit) paint(); }, off: () => {} };
}
