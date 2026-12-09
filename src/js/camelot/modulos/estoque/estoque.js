// Camelot › Estoque (decisão #145): saldo por produto, custo médio, estoque mínimo e livro de movimentos.
// Os produtos são os de Vendas › Produtos e serviços (só os do tipo produto). Dados em estoque.rs.
import { invoke } from '../../../api.js';
import { el, clear, toast, errMsg, encolhivel, usarCss } from '../../../util.js';
import { fmtMoney, today } from '../../../workspace/controle-core.js';
import { formDialog } from '../gestao/operador.js';
import { pintarNav, cabeca, chip, tabela, dataBr } from '../comum.js';
import { TIPO_MOV, fmtQtd, parseQtd, situacao, filtrarSaldos, resumo } from './estoque-core.js';

const SECOES = [
  ['saldos', 'Saldos', '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>'],
  ['movimentos', 'Movimentos', '<path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/>'],
];
const ABAS = [['todos', 'Todos'], ['baixo', 'Repor'], ['sem', 'Sem estoque']];
const SIT = { ok: ['Em estoque', 'ok'], baixo: ['Repor', 'warn'], sem: ['Sem estoque', 'atrasada'] };
const TITULO = { entrada: 'Entrada no estoque', saida: 'Saída do estoque', ajuste: 'Inventário (contagem)' };
export const MUDOU = 'exc-estoque-changed';

export async function montar(root, ctx, opcoes = {}) {
  await Promise.all([usarCss('operador'), usarCss('hub')]); // .hub-search vem do hub.css
  const p = ctx?.payload || {};
  const S = { sec: SECOES.some(([k]) => k === p.section) ? p.section : 'saldos', saldos: [], movs: [], q: '', aba: 'todos', filtro: p.item || null };
  const nav = el('nav', { class: 'st-nav', 'aria-label': 'Seções do Estoque' });
  encolhivel(nav, opcoes.lado || 'camelot', 'as seções', { icones: true });
  const page = el('div', { class: 'page col st-page op-page' });
  root.append(el('div', { class: 'st op' }, nav, el('div', { class: 'st-scroll' }, page)));

  const call = async (cmd, args) => { try { return await invoke(cmd, args); } catch (e) { toast(errMsg(e), true); throw e; } };
  async function load() {
    try { [S.saldos, S.movs] = await Promise.all([invoke('op_stock'), invoke('op_stock_moves', { item: S.filtro })]); }
    catch (e) { toast(errMsg(e), true); }
  }
  const avisar = () => document.dispatchEvent(new CustomEvent(MUDOU));
  const go = (k) => { if (!SECOES.some(([x]) => x === k)) return; S.sec = k; paint(); page.parentElement?.scrollTo?.(0, 0); };

  async function movimentar(kind, s = null) {
    if (!S.saldos.length) return void toast('Cadastre um produto em Vendas › Produtos e serviços primeiro.', true);
    const campos = [
      { key: 'item', label: 'Produto', type: 'select', value: s?.item ?? S.saldos[0].item, options: S.saldos.map((x) => [x.item, `${x.name} — saldo ${fmtQtd(x.qty)} ${x.unit}`]) },
      { key: 'qty', label: kind === 'ajuste' ? 'Quantidade contada' : 'Quantidade', placeholder: '0', hint: kind === 'ajuste' ? 'O saldo passa a ser o que você contou; a diferença fica registrada.' : '' },
      ...(kind === 'entrada' ? [{ key: 'cost', label: 'Custo unitário (R$)', money: true, value: s?.cost || null, hint: 'Opcional. Entra no custo médio do produto.' }] : []),
      { key: 'date', label: 'Data', type: 'date', value: today() },
      { key: 'note', label: 'Observação', placeholder: kind === 'saida' ? 'Ex.: venda no balcão, consumo, perda' : '' },
    ];
    const v = await formDialog(TITULO[kind], campos, { ok: 'Registrar' });
    if (!v) return;
    const qty = parseQtd(v.qty);
    if (qty == null || qty < 0) return void toast('Quantidade inválida.', true);
    try {
      await call('op_stock_move', { movement: { item: Number(v.item), kind, qty, cost: kind === 'entrada' && v.cost ? v.cost : null, date: v.date, note: v.note || '' } });
      toast(kind === 'ajuste' ? 'Inventário registrado.' : 'Movimento registrado.');
      avisar();
    } catch { /* toast */ }
  }

  async function minimo(s) {
    const v = await formDialog(`Estoque mínimo — ${s.name}`, [{ key: 'min', label: `Mínimo (${s.unit})`, value: String(s.min).replace('.', ','), hint: 'No mínimo ou abaixo, o produto aparece em "Repor" e entra na sugestão de compra. Zero desliga.' }]);
    if (!v) return;
    const m = parseQtd(v.min || '0');
    if (m == null || m < 0) return void toast('Quantidade inválida.', true);
    try { await call('op_stock_min_set', { item: s.item, min: m }); avisar(); } catch { /* toast */ }
  }

  const verMovs = async (s) => { S.filtro = s?.item ?? null; await load(); go('movimentos'); };

  function pageSaldos() {
    const r = resumo(S.saldos);
    const lista = filtrarSaldos(S.saldos, S.q, S.aba);
    const busca = el('input', { type: 'search', class: 'hub-search', placeholder: 'Buscar produto ou código', value: S.q, 'aria-label': 'Buscar produto' });
    busca.addEventListener('input', () => { S.q = busca.value; const pos = busca.selectionStart; paint(); const n = page.querySelector('.hub-search'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } });
    const kpi = (label, valor, sub, onclick) => el(onclick ? 'button' : 'div', { class: 'op-kpi', onclick }, el('span', { class: 'muted', text: label }), el('strong', { text: valor }), sub ? el('span', { class: 'muted', style: 'font-size:11.5px', text: sub }) : null);
    return [
      cabeca('Estoque',
        el('button', { class: 'btn', text: 'Saída', onclick: () => movimentar('saida') }),
        el('button', { class: 'btn', text: 'Inventário', onclick: () => movimentar('ajuste') }),
        el('button', { class: 'btn primary', text: 'Entrada', onclick: () => movimentar('entrada') })),
      S.saldos.length ? null : el('div', { class: 'op-hint' }, el('strong', { text: 'Nenhum produto ainda' }),
        el('span', { class: 'muted', text: 'O estoque usa os produtos cadastrados em Vendas. Serviços não têm estoque.' }),
        opcoes.fora ? el('button', { class: 'btn', text: 'Cadastrar produtos', onclick: () => opcoes.fora('ops', 'itens') }) : null),
      el('div', { class: 'op-kpis' },
        kpi('Produtos', String(r.produtos), 'com controle de estoque'),
        kpi('Valor em estoque', fmtMoney(r.valor), 'pelo custo médio'),
        kpi('Para repor', String(r.repor), r.repor ? 'no mínimo ou abaixo' : 'nada abaixo do mínimo', () => { S.aba = 'baixo'; paint(); })),
      r.repor && opcoes.fora ? el('div', { class: 'op-hint' }, el('strong', { text: `${r.repor} ${r.repor === 1 ? 'produto precisa' : 'produtos precisam'} de reposição` }),
        el('span', { class: 'muted', text: 'Monte um pedido com eles em Compras; você confere as quantidades e o fornecedor antes de salvar.' }),
        el('button', { class: 'btn', text: 'Pedir em Compras', onclick: () => opcoes.fora('compras', 'pedidos', { sugerir: true }) })) : null,
      el('div', { class: 'row', style: 'flex-wrap:wrap' },
        el('div', { class: 'seg', role: 'tablist' }, ...ABAS.map(([k, n]) => el('button', { role: 'tab', 'aria-selected': S.aba === k ? 'true' : 'false', class: S.aba === k ? 'on' : '', text: n, onclick: () => { S.aba = k; paint(); } }))),
        el('div', { class: 'grow' }), busca),
      tabela([{ label: 'Produto', w: '2fr' }, { label: 'Saldo', num: true }, { label: 'Mínimo', num: true }, { label: 'Custo médio', num: true }, { label: 'Valor', num: true }, { label: 'Último mov.' }, { label: 'Situação' }],
        lista.map((s) => {
          const [rot, cls] = SIT[situacao(s)];
          return {
            cells: [el('span', { class: 'col', style: 'gap:0' }, el('strong', { text: s.name }), s.code ? el('span', { class: 'muted', style: 'font-size:11px', text: s.code }) : null),
              `${fmtQtd(s.qty)} ${s.unit}`, s.min ? fmtQtd(s.min) : '—', s.cost ? fmtMoney(s.cost) : '—', fmtMoney(s.value), dataBr(s.last) || '—', chip(rot, cls)],
            menu: () => [
              { label: 'Entrada…', action: () => movimentar('entrada', s) },
              { label: 'Saída…', action: () => movimentar('saida', s) },
              { label: 'Inventário…', action: () => movimentar('ajuste', s) },
              { label: 'Estoque mínimo…', action: () => minimo(s) },
              { label: 'Ver movimentos', action: () => verMovs(s) },
            ],
          };
        }),
        S.q || S.aba !== 'todos' ? 'Nada encontrado.' : 'Nenhum produto com estoque para mostrar.'),
      el('p', { class: 'muted op-legal', text: 'Custo médio móvel: cada entrada com custo recalcula a média; saídas e inventário não mudam o custo. Movimentos não se apagam: para corrigir um saldo, faça um inventário.' }),
    ];
  }

  function pageMovimentos() {
    const filtro = el('select', { 'aria-label': 'Filtrar por produto', onchange: async (e) => { S.filtro = e.target.value ? Number(e.target.value) : null; await load(); paint(); } },
      el('option', { value: '', text: 'Todos os produtos' }), ...S.saldos.map((s) => el('option', { value: String(s.item), text: s.name, selected: S.filtro === s.item })));
    const unid = new Map(S.saldos.map((s) => [s.item, s.unit]));
    return [
      cabeca('Movimentos', filtro),
      tabela([{ label: 'Data' }, { label: 'Produto', w: '2fr' }, { label: 'Tipo' }, { label: 'Quantidade', num: true }, { label: 'Custo unit.', num: true }, { label: 'Observação', w: '2fr' }],
        S.movs.map((m) => ({
          cells: [dataBr(m.date), m.name, chip(TIPO_MOV[m.kind] || m.kind, m.qty < 0 ? 'warn' : 'ok'), `${m.qty > 0 ? '+' : ''}${fmtQtd(m.qty)} ${unid.get(m.item) || ''}`.trim(), m.cost != null ? fmtMoney(m.cost) : '—', m.note || ''],
          onclick: !opcoes.fora ? null : m.purchase ? () => opcoes.fora('compras', 'pedidos', { pedido: m.purchase }) : m.invoice ? () => opcoes.fora('faturamento', 'faturas', { fatura: m.invoice }) : m.sale ? () => opcoes.fora('pdv', 'vendas') : null,
        })),
        'Nenhum movimento ainda. Registre uma entrada, ou receba um pedido em Compras.'),
      el('p', { class: 'muted op-legal', text: 'Mostra os 300 movimentos mais recentes. Movimentos de compra e de fatura abrem o documento de origem.' }),
    ];
  }

  function paint() {
    pintarNav(nav, opcoes, 'Estoque', SECOES, S.sec, go);
    clear(page).append(...(S.sec === 'movimentos' ? pageMovimentos() : pageSaldos()).filter(Boolean));
  }
  const onChanged = async () => { await load(); paint(); };
  document.addEventListener(MUDOU, onChanged);
  await load();
  paint();
  return { go, reload: onChanged, off: () => document.removeEventListener(MUDOU, onChanged) };
}
