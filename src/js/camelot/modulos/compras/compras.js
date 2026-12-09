// Camelot › Compras (decisão #145): pedidos a fornecedores. Rascunho → pedido → recebida (ou cancelada). Receber dá
// entrada dos produtos no Estoque pelo custo do pedido e lança o total em Financeiro › A pagar. Dados em estoque.rs.
import { invoke } from '../../../api.js';
import { el, clear, toast, errMsg, confirmBox, encolhivel, usarCss } from '../../../util.js';
import { parseMoney, fmtMoney, today } from '../../../workspace/controle-core.js';
import { formDialog } from '../gestao/operador.js';
import { papeis } from '../gestao/operador-core.js';
import { pintarNav, cabeca, chip, tabela, dataBr } from '../comum.js';
import { STATUS_COMPRA, CHIP_COMPRA, fmtQtd, parseQtd, linhaTotal, totalCompra, sugerirCompra, filtrarCompras } from '../estoque/estoque-core.js';
import { MUDOU } from '../estoque/estoque.js';

const SECOES = [['pedidos', 'Pedidos', '<path d="M4 5h2l2 11h10l2-8H7"/><circle cx="9" cy="19.5" r="1.3"/><circle cx="17" cy="19.5" r="1.3"/>']];
const ABAS = [['abertos', 'Em aberto'], ['recebidos', 'Recebidos'], ['cancelados', 'Cancelados'], ['todos', 'Todos']];
const emDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return today(d); };
const reais = (c) => (c / 100).toFixed(2).replace('.', ',');

export async function montar(root, ctx, opcoes = {}) {
  await Promise.all([usarCss('operador'), usarCss('hub')]);
  const S = { compras: [], parties: [], items: [], saldos: [], aba: 'abertos', edit: null };
  const nav = el('nav', { class: 'st-nav', 'aria-label': 'Seções de Compras' });
  encolhivel(nav, opcoes.lado || 'camelot', 'as seções', { icones: true });
  const page = el('div', { class: 'page col st-page op-page' });
  root.append(el('div', { class: 'st op' }, nav, el('div', { class: 'st-scroll' }, page)));

  const call = async (cmd, args) => { try { return await invoke(cmd, args); } catch (e) { toast(errMsg(e), true); throw e; } };
  async function load() {
    try { [S.compras, S.parties, S.items, S.saldos] = await Promise.all(['op_purchases', 'op_parties', 'op_items', 'op_stock'].map((c) => invoke(c))); }
    catch (e) { toast(errMsg(e), true); }
  }
  const nomeParte = (id) => S.parties.find((x) => x.id === id)?.name || '—';
  const custoMedio = (item) => S.saldos.find((s) => s.item === item)?.cost || 0;
  const linhaVazia = () => ({ item: null, description: '', qty: 1, unit: 'un', cost: 0 });
  const go = () => { S.edit = null; paint(); };

  function novo(linhas = null) {
    S.edit = { id: 0, number: '', supplier: null, status: 'rascunho', expected: '', notes: '', lines: linhas?.length ? linhas : [linhaVazia()] };
    paint();
  }
  function abrirPedido(id) {
    const c = S.compras.find((x) => x.id === id);
    if (!c) toast('Pedido não encontrado.', true);
    S.edit = c ? structuredClone(c) : null;
    paint();
  }
  function sugerir() {
    const linhas = sugerirCompra(S.saldos);
    if (!linhas.length) { toast('Nenhum produto no estoque mínimo ou abaixo.'); return void paint(); }
    novo(linhas);
    toast(`${linhas.length} ${linhas.length === 1 ? 'produto' : 'produtos'} para repor. Confira quantidades, custos e o fornecedor.`);
  }

  // ---------- lista
  function pageLista() {
    const lista = filtrarCompras(S.compras, S.aba);
    const repor = sugerirCompra(S.saldos).length;
    return [
      cabeca('Compras', repor ? el('button', { class: 'btn', text: `Repor estoque (${repor})`, onclick: sugerir }) : null, el('button', { class: 'btn primary', text: 'Novo pedido', onclick: () => novo() })),
      el('div', { class: 'seg', role: 'tablist' }, ...ABAS.map(([k, n]) => el('button', { role: 'tab', 'aria-selected': S.aba === k ? 'true' : 'false', class: S.aba === k ? 'on' : '', text: n, onclick: () => { S.aba = k; paint(); } }))),
      tabela([{ label: 'Número' }, { label: 'Fornecedor', w: '2fr' }, { label: 'Situação' }, { label: 'Previsão' }, { label: 'Total', num: true }],
        lista.map((c) => ({ cells: [c.number, nomeParte(c.supplier), chip(STATUS_COMPRA[c.status] || c.status, CHIP_COMPRA[c.status]), c.status === 'recebida' ? `recebido ${dataBr(c.received)}` : (dataBr(c.expected) || '—'), fmtMoney(c.total)], onclick: () => abrirPedido(c.id) })),
        S.aba === 'abertos' ? 'Nenhum pedido em aberto.' : 'Nenhum pedido aqui.'),
      el('p', { class: 'muted op-legal', text: 'Receber um pedido dá entrada dos produtos no Estoque pelo custo do pedido e lança o total em Financeiro › A pagar. Linhas sem produto (frete, serviço) só entram no valor.' }),
    ];
  }

  // ---------- pedido
  function pageEditor() {
    const p = S.edit;
    const fechado = p.status === 'recebida';
    const rows = el('div', { class: 'op-lines' });
    const totalEl = el('strong');
    const recalc = () => { totalEl.textContent = fmtMoney(totalCompra(p.lines)); rows.querySelectorAll('.op-ltotal').forEach((x, i) => { x.textContent = fmtMoney(linhaTotal(p.lines[i])); }); };
    const opcoesItem = (sel) => [el('option', { value: '', text: 'Sem produto (não entra no estoque)', selected: sel == null }),
      ...S.items.map((it) => el('option', { value: String(it.id), text: it.kind === 'produto' ? it.name : `${it.name} (serviço)`, selected: sel === it.id }))];
    const paintLines = () => {
      clear(rows).append(el('div', { class: 'op-line cm-compra-line op-lhead' }, ...['Produto', 'Descrição', 'Qtd.', 'Un.', 'Custo unit.', 'Total', ''].map((t) => el('span', { text: t }))),
        ...p.lines.map((l, i) => {
          const desc = el('input', { value: l.description, disabled: fechado, 'aria-label': `Descrição do item ${i + 1}`, oninput: (e) => { l.description = e.target.value; } });
          const un = el('input', { value: l.unit, disabled: fechado, 'aria-label': 'Unidade', oninput: (e) => { l.unit = e.target.value; } });
          const custo = el('input', { value: reais(l.cost), disabled: fechado, inputmode: 'decimal', 'aria-label': 'Custo unitário', oninput: (e) => { const v = parseMoney(e.target.value); if (v != null) { l.cost = v; recalc(); } } });
          const item = el('select', { disabled: fechado, 'aria-label': `Produto do item ${i + 1}`, onchange: (e) => {
            const antes = S.items.find((x) => x.id === l.item);
            l.item = e.target.value ? Number(e.target.value) : null;
            const it = S.items.find((x) => x.id === l.item);
            if (it && (!l.description || l.description === antes?.name)) { l.description = it.name; l.unit = it.unit; desc.value = it.name; un.value = it.unit; }
            if (it && !l.cost) { l.cost = custoMedio(it.id); custo.value = reais(l.cost); recalc(); }
          } }, ...opcoesItem(l.item));
          const qtd = el('input', { value: fmtQtd(l.qty), disabled: fechado, inputmode: 'decimal', 'aria-label': 'Quantidade', oninput: (e) => { const v = parseQtd(e.target.value); if (v > 0) { l.qty = v; recalc(); } } });
          return el('div', { class: 'op-line cm-compra-line' }, item, desc, qtd, un, custo, el('span', { class: 'op-ltotal num' }),
            fechado ? el('span') : el('button', { class: 'ib', text: '×', title: 'Tirar item', 'aria-label': `Tirar item ${i + 1}`, disabled: p.lines.length === 1, onclick: () => { p.lines.splice(i, 1); paintLines(); } }));
        }));
      recalc();
    };
    paintLines();

    const fornecedor = el('select', { disabled: fechado, 'aria-label': 'Fornecedor', onchange: (e) => { p.supplier = e.target.value ? Number(e.target.value) : null; } },
      el('option', { value: '', text: 'Sem fornecedor' }), ...S.parties.filter((x) => papeis(x).includes('fornecedor') || x.id === p.supplier).map((x) => el('option', { value: String(x.id), text: x.name, selected: p.supplier === x.id })));
    const previsao = el('input', { type: 'date', value: p.expected || '', disabled: fechado, 'aria-label': 'Previsão de entrega', oninput: (e) => { p.expected = e.target.value; } });
    const notas = el('textarea', { rows: '2', disabled: fechado, 'aria-label': 'Observações', oninput: (e) => { p.notes = e.target.value; } }); notas.value = p.notes || '';

    const salvar = async (status = p.status) => {
      const linhas = p.lines.filter((l) => l.description.trim() || l.cost || l.item);
      if (!linhas.length) { toast('O pedido precisa de pelo menos um item.', true); return false; }
      try {
        const id = await call('op_purchase_save', { purchase: { ...p, status, lines: linhas } });
        await load(); abrirPedido(id); toast('Pedido salvo.');
        return true;
      } catch { return false; }
    };
    const receber = async () => {
      if (!(await salvar())) return;
      const v = await formDialog(`Receber o pedido ${S.edit.number}`, [
        { key: 'date', label: 'Recebido em', type: 'date', value: today() },
        { key: 'due', label: 'Primeiro vencimento', type: 'date', value: emDias(30) },
        { key: 'n', label: 'Parcelas', type: 'number', value: 1, hint: `Total de ${fmtMoney(S.edit.total)}, lançado em A pagar. Os produtos entram no Estoque pelo custo do pedido.` },
      ], { ok: 'Receber' });
      if (!v) return;
      try {
        await call('op_purchase_receive', { id: S.edit.id, date: v.date, firstDue: v.due, installments: v.n });
        document.dispatchEvent(new CustomEvent(MUDOU));
        await load(); abrirPedido(S.edit.id);
        toast('Pedido recebido: produtos no Estoque e total em A pagar.');
      } catch { /* toast */ }
    };
    const excluir = async () => {
      if (!(await confirmBox(`Excluir o pedido ${p.number}?`, { ok: 'Excluir' }))) return;
      try { await call('op_purchase_delete', { id: p.id }); await load(); go(); toast('Pedido excluído.'); } catch { /* toast */ }
    };

    return [
      cabeca(p.id ? `Pedido ${p.number}` : 'Novo pedido', p.id ? chip(STATUS_COMPRA[p.status], CHIP_COMPRA[p.status]) : null,
        el('button', { class: 'btn', text: '‹ Pedidos', onclick: go }),
        fechado ? null : el('button', { class: 'btn primary', text: 'Salvar', onclick: () => salvar() })),
      fechado ? el('div', { class: 'op-hint' }, el('strong', { text: `Recebido em ${dataBr(p.received)}` }),
        el('span', { class: 'muted', text: 'Os produtos entraram no Estoque e o total foi lançado em A pagar. Pedido recebido não muda; para corrigir o saldo, faça um inventário no Estoque.' }),
        opcoes.fora ? el('button', { class: 'btn', text: 'Ver A pagar', onclick: () => opcoes.fora('ops', 'financeiro') }) : null) : null,
      el('div', { class: 'op-grid2' },
        el('label', { class: 'col' }, el('span', { class: 'muted', text: 'Fornecedor' }), fornecedor),
        el('label', { class: 'col' }, el('span', { class: 'muted', text: 'Previsão de entrega' }), previsao)),
      S.parties.some((x) => papeis(x).includes('fornecedor')) || fechado || !opcoes.fora ? null
        : el('p', { class: 'muted', style: 'margin:0' }, 'Nenhum fornecedor cadastrado. ', el('button', { class: 'btn', text: 'Cadastrar em Vendas', onclick: () => opcoes.fora('ops', 'pessoas') })),
      el('div', { class: 'st-group' }, rows,
        el('div', { class: 'row' },
          fechado ? null : el('button', { class: 'btn', text: '+ Item', onclick: () => { p.lines.push(linhaVazia()); paintLines(); rows.querySelector('.op-line:last-child select')?.focus(); } }),
          el('div', { class: 'grow' }), el('span', { class: 'op-total' }, 'Total ', totalEl))),
      el('label', { class: 'col' }, el('span', { class: 'muted', text: 'Observações' }), notas),
      p.id && !fechado ? el('div', { class: 'row', style: 'flex-wrap:wrap' },
        p.status === 'rascunho' ? el('button', { class: 'btn', text: 'Marcar como pedido', onclick: () => salvar('pedido') }) : null,
        p.status === 'cancelada' ? el('button', { class: 'btn', text: 'Reabrir', onclick: () => salvar('rascunho') }) : el('button', { class: 'btn primary', text: 'Receber…', onclick: receber }),
        p.status !== 'cancelada' ? el('button', { class: 'btn', text: 'Cancelar pedido', onclick: () => salvar('cancelada') }) : null,
        el('div', { class: 'grow' }),
        el('button', { class: 'btn danger', text: 'Excluir', onclick: excluir })) : null,
    ];
  }

  function paint() {
    pintarNav(nav, opcoes, 'Compras', SECOES, 'pedidos', go);
    clear(page).append(...(S.edit ? pageEditor() : pageLista()).filter(Boolean));
  }
  const onChanged = async () => { await load(); if (!S.edit) paint(); };
  document.addEventListener(MUDOU, onChanged);
  await load();
  const p = ctx?.payload || {};
  if (p.pedido) abrirPedido(p.pedido);
  else if (p.sugerir) sugerir();
  else if (p.nova) novo();
  else paint();
  return { go, reload: onChanged, off: () => document.removeEventListener(MUDOU, onChanged) };
}
