// Camelot › PDV (decisão #147): venda de balcão. Busca (ou leitor de código de barras: código + Enter), carrinho,
// forma de pagamento e troco. Concluir dá baixa no Estoque e lança em A receber já recebido. Cupom NÃO fiscal.
// Dados em pdv.rs. Atalhos: Enter na busca põe o item; F2 ou ⌘/Ctrl+Enter conclui.
// Sessão de caixa (decisão #148), seção "Caixa": só vende com caixa aberto; sangria, suprimento e fechamento com diferença.
import { invoke } from '../../../api.js';
import { el, clear, toast, errMsg, confirmBox, encolhivel, usarCss } from '../../../util.js';
import { exportMarkdown } from '../../../export.js';
import { parseMoney, fmtMoney, today } from '../../../workspace/controle-core.js';
import { pintarNav, cabeca, chip, tabela } from '../comum.js';
import { fmtQtd, parseQtd } from '../estoque/estoque-core.js';
import { MUDOU } from '../estoque/estoque.js';
import { formDialog } from '../gestao/operador.js';
import { FORMAS, nomeForma, AVISO_CUPOM, adicionar, mudarQtd, linhaTotal, total, troco, buscar, escolher, resumoDia, cupomMarkdown, rotuloDiferenca, fechamentoMarkdown } from './pdv-core.js';

const SECOES = [
  ['caixa', 'Venda', '<rect x="4" y="4" width="16" height="11" rx="2"/><path d="M8 19h8M12 15v4"/>'],
  ['vendas', 'Vendas de hoje', '<path d="M4 19V5M4 19h16M8 15l3-4 3 2 4-6"/>'],
  ['sessao', 'Caixa', '<rect x="3" y="9" width="18" height="11" rx="2"/><path d="M7 9V5h10v4M3 14h18"/>'],
];
const hora = (ts) => new Date(ts * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const dataHora = (ts) => (ts ? new Date(ts * 1000).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

export async function montar(root, ctx, opcoes = {}) {
  await Promise.all([usarCss('operador'), usarCss('hub')]);
  const p = ctx?.payload || {};
  const S = { sec: SECOES.some(([k]) => k === p.section) ? p.section : 'caixa', items: [], saldos: new Map(), company: {}, vendas: [], cart: [], q: '', desconto: 0, forma: 'dinheiro', recebido: null, ultima: null, ocupado: false,
    caixa: null, caixas: [] };
  const nav = el('nav', { class: 'st-nav', 'aria-label': 'Seções do PDV' });
  encolhivel(nav, opcoes.lado || 'camelot', 'as seções', { icones: true });
  const page = el('div', { class: 'page col st-page op-page' });
  const casca = el('div', { class: 'st op' }, nav, el('div', { class: 'st-scroll' }, page));
  root.append(casca);

  const call = async (cmd, args) => { try { return await invoke(cmd, args); } catch (e) { toast(errMsg(e), true); throw e; } };
  async function load() {
    try {
      const [items, saldos, company, vendas, caixa, caixas] = await Promise.all([invoke('op_items'), invoke('op_stock'), invoke('op_company_get'), invoke('op_sales', { date: today() }),
        invoke('op_cash_current'), invoke('op_cash_sessions')]);
      S.items = items; S.saldos = new Map(saldos.map((s) => [s.item, s.qty])); S.company = company; S.vendas = vendas; S.caixa = caixa; S.caixas = caixas;
    } catch (e) { toast(errMsg(e), true); }
  }
  // Vendas de hoje e Caixa releem o banco ao abrir: o caixa pode ter mudado fora desta tela (outra janela, a Nova)
  const go = async (k) => { if (!SECOES.some(([x]) => x === k)) return; S.sec = k; paint(); if (k !== 'caixa') { await load(); if (S.sec === k) paint(); } };
  const focarBusca = () => page.querySelector('.cm-pdv-busca input')?.focus();
  const por = (item) => { S.cart = adicionar(S.cart, item); paint(); focarBusca(); };
  const imprimir = (v) => exportMarkdown('pdf', { md: cupomMarkdown(v, S.company), title: `Cupom ${v.number}` });

  // ---------- sessão de caixa (decisão #148)
  async function abrirCaixa() {
    const r = await formDialog('Abrir o caixa', [{ key: 'opening', label: 'Fundo de troco (R$)', money: true, value: 0, hint: 'O dinheiro que já está na gaveta ao começar.' }], { ok: 'Abrir caixa' });
    if (!r) return;
    try { await call('op_cash_open', { opening: r.opening }); await load(); paint(); toast('Caixa aberto.'); focarBusca(); } catch { /* toast */ }
  }
  async function movimentar(kind) {
    const nome = kind === 'sangria' ? 'Sangria' : 'Suprimento';
    const r = await formDialog(nome, [
      { key: 'amount', label: 'Valor (R$)', money: true, required: true },
      { key: 'note', label: 'Observação', placeholder: kind === 'sangria' ? 'Ex.: levado ao cofre' : 'Ex.: moedas para troco' }],
    { ok: kind === 'sangria' ? 'Retirar' : 'Reforçar' });
    if (!r) return;
    try { await call('op_cash_move', { kind, amount: r.amount, note: r.note }); await load(); paint(); toast(`${nome} anotado.`); } catch { /* toast */ }
  }
  const relatorio = (c) => exportMarkdown('pdf', { md: fechamentoMarkdown(c, S.company), title: `Fechamento do caixa ${c.id}` });
  async function fecharCaixa() {
    const c = S.caixa;
    const r = await formDialog('Fechar o caixa', [
      { key: 'counted', label: 'Dinheiro contado na gaveta (R$)', money: true, required: true, hint: 'Conte as notas e moedas da gaveta; a diferença para o esperado fica registrada.' },
      { key: 'notes', label: 'Observações', type: 'textarea' }], { ok: 'Fechar caixa' });
    if (!r) return;
    try {
      const f = await call('op_cash_close', { counted: r.counted, notes: r.notes });
      await load(); paint();
      const d = rotuloDiferenca(f.diff);
      toast(`Caixa fechado. Esperado ${fmtMoney(f.expected)}, contado ${fmtMoney(f.counted)}. ${d.texto}.`, f.diff !== 0);
      if (await confirmBox(`Caixa nº ${c.id} fechado: ${d.texto}. Gerar o relatório de fechamento em PDF?`, { ok: 'Gerar PDF', danger: false })) relatorio(f);
    } catch { /* toast */ }
  }

  async function concluir() {
    if (S.ocupado || !S.cart.length) return;
    if (!S.caixa) return void toast('O caixa está fechado. Abra o caixa antes de vender.', true);
    const tot = total(S.cart, S.desconto);
    const recebido = S.forma === 'dinheiro' ? (S.recebido ?? tot) : tot;
    if (troco(tot, recebido) == null) return void toast('O valor recebido é menor que o total.', true);
    S.ocupado = true;
    try {
      const id = await call('op_sale_finish', { sale: { payment: S.forma, discount: S.desconto, received: recebido, lines: S.cart.map(({ item, qty, price }) => ({ item, qty, price })) } });
      const t = troco(tot, recebido);
      S.cart = []; S.desconto = 0; S.recebido = null; S.q = '';
      document.dispatchEvent(new CustomEvent(MUDOU));
      await load();
      S.ultima = S.vendas.find((v) => v.id === id) || null;
      toast(t ? `Venda concluída. Troco: ${fmtMoney(t)}.` : 'Venda concluída.');
    } catch { /* toast */ } finally { S.ocupado = false; paint(); focarBusca(); }
  }

  // ---------- caixa
  function pageCaixa() {
    const lista = buscar(S.items, S.q).slice(0, 60);
    const busca = el('input', { type: 'search', value: S.q, placeholder: 'Buscar produto ou ler o código de barras', 'aria-label': 'Buscar produto ou código' });
    busca.addEventListener('input', () => { S.q = busca.value; const pos = busca.selectionStart; paint(); const n = page.querySelector('.cm-pdv-busca input'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } });
    busca.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      const it = escolher(S.items, S.q);
      if (!it) return void toast(S.q.trim() ? 'Nenhum produto com esse código. Refine a busca ou clique no produto.' : 'Digite o nome ou o código.', true);
      S.q = ''; por(it);
    });
    const saldo = (it) => (it.kind === 'produto' ? S.saldos.get(it.id) ?? 0 : null);
    const grade = lista.length
      ? el('div', { class: 'cm-pdv-grade' }, ...lista.map((it) => {
        const s = saldo(it);
        return el('button', { class: 'cm-pdv-item' + (s != null && s <= 0 ? ' sem' : ''), onclick: () => por(it), 'aria-label': `Adicionar ${it.name}` },
          el('strong', { text: it.name }), el('span', { class: 'num', text: `${fmtMoney(it.price)}/${it.unit}` }),
          el('span', { class: 'muted', text: s == null ? 'serviço' : s > 0 ? `${fmtQtd(s)} em estoque` : 'sem estoque' }));
      }))
      : el('div', { class: 'empty op-empty', text: S.items.length ? 'Nada encontrado.' : 'Nenhum produto no catálogo. Cadastre em Vendas › Produtos e serviços.' });

    const tot = total(S.cart, S.desconto);
    const t = S.forma === 'dinheiro' && S.recebido != null ? troco(tot, S.recebido) : null;
    const linhas = S.cart.map((l, i) => el('div', { class: 'cm-pdv-linha' },
      el('span', { class: 'col', style: 'gap:0;min-width:0' }, el('strong', { text: l.description }), el('span', { class: 'muted', style: 'font-size:11.5px', text: `${fmtMoney(l.price)}/${l.unit}` })),
      el('input', { value: fmtQtd(l.qty), inputmode: 'decimal', 'aria-label': `Quantidade de ${l.description}`, onchange: (e) => { const v = parseQtd(e.target.value); S.cart = mudarQtd(S.cart, i, v ?? l.qty); paint(); } }),
      el('span', { class: 'num', text: fmtMoney(linhaTotal(l)) }),
      el('button', { class: 'ib', text: '×', title: 'Tirar', 'aria-label': `Tirar ${l.description}`, onclick: () => { S.cart = mudarQtd(S.cart, i, 0); paint(); } })));
    const desconto = el('input', { value: S.desconto ? (S.desconto / 100).toFixed(2).replace('.', ',') : '', placeholder: '0,00', inputmode: 'decimal', 'aria-label': 'Desconto em reais',
      onchange: (e) => { const v = parseMoney(e.target.value || '0'); S.desconto = v != null && v >= 0 ? v : 0; paint(); } });
    const recebido = el('input', { value: S.recebido != null ? (S.recebido / 100).toFixed(2).replace('.', ',') : '', placeholder: (tot / 100).toFixed(2).replace('.', ','), inputmode: 'decimal', 'aria-label': 'Valor recebido em dinheiro',
      onchange: (e) => { const v = parseMoney(e.target.value); S.recebido = e.target.value.trim() && v != null ? v : null; paint(); } });

    const carrinho = el('aside', { class: 'cm-pdv-carrinho', 'aria-label': 'Carrinho' },
      el('h3', { text: 'Carrinho' }),
      S.cart.length ? el('div', { class: 'cm-pdv-linhas' }, ...linhas) : el('p', { class: 'muted', text: 'Clique num produto ou leia o código de barras.' }),
      el('label', { class: 'row', style: 'gap:6px' }, el('span', { class: 'muted grow', text: 'Desconto R$' }), desconto),
      el('div', { class: 'cm-pdv-total' }, el('span', { text: 'Total' }), el('strong', { text: fmtMoney(tot) })),
      el('div', { class: 'seg cm-pdv-formas', role: 'radiogroup', 'aria-label': 'Forma de pagamento' }, ...FORMAS.map(([k, n]) => el('button', { role: 'radio', 'aria-checked': S.forma === k ? 'true' : 'false', class: S.forma === k ? 'on' : '', text: n, onclick: () => { S.forma = k; paint(); } }))),
      S.forma === 'dinheiro' ? el('label', { class: 'row', style: 'gap:6px' }, el('span', { class: 'muted grow', text: 'Recebido R$' }), recebido) : null,
      S.forma === 'dinheiro' && S.recebido != null ? el('div', { class: 'row' }, el('span', { class: 'muted grow', text: 'Troco' }), el('strong', { class: t == null ? 'bad' : '', text: t == null ? 'falta dinheiro' : fmtMoney(t) })) : null,
      el('button', { class: 'btn primary cm-pdv-concluir', text: S.ocupado ? 'Concluindo…' : 'Concluir venda (F2)', disabled: !S.cart.length || S.ocupado || !S.caixa, onclick: concluir }),
      S.cart.length ? el('button', { class: 'btn', text: 'Limpar carrinho', onclick: async () => { if (await confirmBox('Limpar o carrinho?', { ok: 'Limpar', danger: false })) { S.cart = []; S.desconto = 0; S.recebido = null; paint(); } } }) : null,
      S.ultima ? el('div', { class: 'op-hint' }, el('span', { class: 'muted', text: `Última venda: ${S.ultima.number} · ${fmtMoney(S.ultima.total)} · ${nomeForma(S.ultima.payment)}` }), el('button', { class: 'btn', text: 'Cupom', onclick: () => imprimir(S.ultima) })) : null);

    const fechado = S.caixa ? null : el('div', { class: 'op-hint', role: 'status' },
      el('span', { class: 'grow', text: 'O caixa está fechado. Abra o caixa com o fundo de troco para começar a vender.' }),
      el('button', { class: 'btn primary', text: 'Abrir caixa…', onclick: abrirCaixa }));
    return [fechado, el('div', { class: 'cm-pdv' },
      el('div', { class: 'col', style: 'gap:12px;min-width:0' }, el('div', { class: 'cm-pdv-busca' }, busca), grade),
      carrinho)];
  }

  // ---------- vendas de hoje
  function pageVendas() {
    const r = resumoDia(S.vendas);
    const kpi = (label, valor, sub) => el('div', { class: 'op-kpi' }, el('span', { class: 'muted', text: label }), el('strong', { text: valor }), sub ? el('span', { class: 'muted', style: 'font-size:11.5px', text: sub }) : null);
    const cancelar = async (v) => {
      if (!(await confirmBox(`Cancelar a venda ${v.number} (${fmtMoney(v.total)})? Os produtos voltam ao Estoque e o valor sai do Financeiro. A devolução do dinheiro ao cliente é com você.`, { ok: 'Cancelar venda' }))) return;
      try { await call('op_sale_cancel', { id: v.id }); document.dispatchEvent(new CustomEvent(MUDOU)); await load(); paint(); toast('Venda cancelada.'); } catch { /* toast */ }
    };
    return [
      cabeca('Vendas de hoje'),
      el('div', { class: 'op-kpis' },
        kpi('Vendas', String(r.vendas), r.canceladas ? `${r.canceladas} cancelada(s)` : ''),
        kpi('Total', fmtMoney(r.total), 'vendas concluídas'),
        ...FORMAS.filter(([k]) => r.porForma[k]).map(([k, n]) => kpi(n, fmtMoney(r.porForma[k]), ''))),
      tabela([{ label: 'Número' }, { label: 'Hora' }, { label: 'Itens', w: '2fr' }, { label: 'Pagamento' }, { label: 'Total', num: true }, { label: 'Situação' }],
        S.vendas.map((v) => ({
          cells: [v.number, hora(v.ts), v.lines.map((l) => `${fmtQtd(l.qty)} ${l.description}`).join(', '), nomeForma(v.payment), fmtMoney(v.total), v.status === 'concluida' ? chip('Concluída', 'ok') : chip('Cancelada', 'recusada')],
          menu: () => [{ label: 'Cupom (PDF)', action: () => imprimir(v) }, ...(v.status === 'concluida' ? [{ label: 'Cancelar venda…', action: () => cancelar(v) }] : [])],
        })),
        'Nenhuma venda hoje.'),
      el('p', { class: 'muted op-legal', text: `${AVISO_CUPOM} Dinheiro, cartão e Pix são só anotados: nada fala com maquininha ou banco. Cada venda entra em Financeiro › A receber já recebida.` }),
    ];
  }

  // ---------- sessão de caixa: abertura, sangria, suprimento, fechamento e histórico
  function pageSessao() {
    const c = S.caixa;
    const kpi = (label, valor, sub) => el('div', { class: 'op-kpi' }, el('span', { class: 'muted', text: label }), el('strong', { text: valor }), sub ? el('span', { class: 'muted', style: 'font-size:11.5px', text: sub }) : null);
    const topo = c
      ? [cabeca(`Caixa nº ${c.id}`, el('div', { class: 'row', style: 'gap:6px' },
        el('button', { class: 'btn', text: 'Sangria…', onclick: () => movimentar('sangria') }),
        el('button', { class: 'btn', text: 'Suprimento…', onclick: () => movimentar('suprimento') }),
        el('button', { class: 'btn primary', text: 'Fechar caixa…', onclick: fecharCaixa }))),
      el('p', { class: 'muted', text: `Aberto em ${dataHora(c.opened_ts)}.` }),
      el('div', { class: 'op-kpis' },
        kpi('Fundo de troco', fmtMoney(c.opening), ''),
        kpi('Vendas', String(c.sales), fmtMoney(c.total)),
        kpi('Em dinheiro', fmtMoney(c.cash_sales), 'vendas concluídas'),
        kpi('Sangrias', fmtMoney(c.withdrawals), c.supplies ? `suprimentos ${fmtMoney(c.supplies)}` : ''),
        kpi('Esperado na gaveta', fmtMoney(c.expected), 'fundo + dinheiro + suprimentos − sangrias')),
      c.moves.length ? tabela([{ label: 'Hora' }, { label: 'Tipo' }, { label: 'Observação', w: '2fr' }, { label: 'Valor', num: true }],
        c.moves.map((m) => ({ cells: [hora(m.ts), m.kind === 'sangria' ? 'Sangria' : 'Suprimento', m.note || '—', `${m.kind === 'sangria' ? '− ' : ''}${fmtMoney(m.amount)}`] })), '') : null]
      : [cabeca('Caixa', el('button', { class: 'btn primary', text: 'Abrir caixa…', onclick: abrirCaixa })),
        el('div', { class: 'empty op-empty', text: 'O caixa está fechado. Abra com o fundo de troco para registrar vendas; no fim do turno, feche contando o dinheiro da gaveta.' })];
    const fechados = S.caixas.filter((x) => x.closed_ts);
    return [...topo,
      el('h3', { style: 'margin:18px 0 6px', text: 'Caixas fechados' }),
      tabela([{ label: 'Nº' }, { label: 'Aberto' }, { label: 'Fechado' }, { label: 'Vendido', num: true }, { label: 'Esperado', num: true }, { label: 'Contado', num: true }, { label: 'Diferença' }],
        fechados.map((x) => {
          const d = rotuloDiferenca(x.diff);
          return { cells: [String(x.id), dataHora(x.opened_ts), dataHora(x.closed_ts), fmtMoney(x.total), fmtMoney(x.expected), fmtMoney(x.counted), chip(d.texto, d.tipo)],
            menu: () => [{ label: 'Relatório de fechamento (PDF)', action: () => relatorio(x) }] };
        }),
        'Nenhum caixa fechado ainda.'),
      el('p', { class: 'muted op-legal', text: 'Sangria e suprimento só mexem no dinheiro da gaveta: não entram no Financeiro. A diferença do fechamento fica registrada aqui; acerte-a no Financeiro se precisar.' }),
    ];
  }

  function paint() {
    pintarNav(nav, opcoes, 'PDV', SECOES, S.sec, go);
    clear(page).append(...(S.sec === 'vendas' ? pageVendas() : S.sec === 'sessao' ? pageSessao() : pageCaixa()).filter(Boolean));
  }
  const teclas = (e) => {
    if (S.sec !== 'caixa') return;
    if (e.key === 'F2' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); concluir(); }
  };
  casca.addEventListener('keydown', teclas);
  const onChanged = async () => { await load(); paint(); };
  document.addEventListener(MUDOU, onChanged);
  await load();
  paint();
  focarBusca();
  return { go, reload: onChanged, off: () => document.removeEventListener(MUDOU, onChanged) };
}
