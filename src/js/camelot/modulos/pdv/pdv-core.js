// Camelot › PDV: partes puras (testadas em tests/js/pdv-core.test.mjs). Decisão #147.
// Carrinho, troco, busca por código (leitor de código de barras digita o código e Enter), resumo do dia e cupom.
import { fmtMoney } from '../../../workspace/controle-core.js';
import { fmtDoc } from '../gestao/operador-core.js';

export const FORMAS = [['dinheiro', 'Dinheiro'], ['debito', 'Débito'], ['credito', 'Crédito'], ['pix', 'Pix'], ['outro', 'Outro']];
export const nomeForma = (k) => FORMAS.find(([x]) => x === k)?.[1] || k;
export const AVISO_CUPOM = 'Cupom sem valor fiscal. Não substitui a NFC-e.';

const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const arred = (q) => Math.round(q * 1000) / 1000;

/** Põe `qty` do item no carrinho (soma se já estiver). Devolve um carrinho novo. */
export function adicionar(cart, item, qty = 1) {
  const i = cart.findIndex((l) => l.item === item.id);
  if (i >= 0) return cart.map((l, k) => (k === i ? { ...l, qty: arred(l.qty + qty) } : l));
  return [...cart, { item: item.id, description: item.name, unit: item.unit || 'un', price: item.price || 0, qty: arred(qty) }];
}

/** Nova quantidade da linha `i`; zero ou menos tira a linha. */
export function mudarQtd(cart, i, qty) {
  if (!(qty > 0)) return cart.filter((_, k) => k !== i);
  return cart.map((l, k) => (k === i ? { ...l, qty: arred(qty) } : l));
}

export const linhaTotal = (l) => Math.round(l.qty * l.price);
export const subtotal = (cart) => cart.reduce((t, l) => t + linhaTotal(l), 0);
export const total = (cart, desconto = 0) => Math.max(0, subtotal(cart) - (desconto || 0));
/** Troco em centavos; null se o recebido não cobre o total. */
export const troco = (tot, recebido) => (recebido >= tot ? recebido - tot : null);

/** Busca por nome ou código, sem acento; o código exato vem primeiro. */
export function buscar(items, termo) {
  const t = semAcento(String(termo).trim());
  if (!t) return items;
  const achados = items.filter((i) => semAcento(i.name).includes(t) || semAcento(i.code).includes(t));
  return achados.sort((a, b) => (semAcento(b.code) === t) - (semAcento(a.code) === t));
}

/** Enter na busca: o item de código exato, senão o de nome exato, senão o único resultado. */
export function escolher(items, termo) {
  const t = semAcento(String(termo).trim());
  if (!t) return null;
  const exato = items.find((i) => i.code && semAcento(i.code) === t) || items.find((i) => semAcento(i.name) === t);
  if (exato) return exato;
  const r = buscar(items, termo);
  return r.length === 1 ? r[0] : null;
}

/** Resumo das vendas concluídas: quantidade, total e total por forma de pagamento. */
export function resumoDia(vendas) {
  const ok = vendas.filter((v) => v.status === 'concluida');
  const porForma = {};
  for (const v of ok) porForma[v.payment] = (porForma[v.payment] || 0) + v.total;
  return { vendas: ok.length, total: ok.reduce((t, v) => t + v.total, 0), porForma, canceladas: vendas.length - ok.length };
}

// ---------- sessão de caixa (decisão #148)

/** Diferença do fechamento (contado − esperado, em centavos) → { texto, tipo } para o chip. */
export function rotuloDiferenca(diff) {
  if (diff == null) return { texto: 'Aberto', tipo: 'aberta' };
  if (diff === 0) return { texto: 'Confere', tipo: 'ok' };
  return diff > 0 ? { texto: `Sobra ${fmtMoney(diff)}`, tipo: 'warn' } : { texto: `Falta ${fmtMoney(-diff)}`, tipo: 'atrasada' };
}

const dataHora = (ts) => (ts ? new Date(ts * 1000).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

/** Relatório de fechamento do caixa em Markdown (sai em PDF pelo exportador). `c` é o resumo de op_cash_close. */
export function fechamentoMarkdown(c, company = {}) {
  const out = [];
  if (company.name) out.push(`**${md(company.name)}**`, '');
  out.push(`## Fechamento do caixa nº ${c.id}`, '', `Aberto em ${dataHora(c.opened_ts)} · fechado em ${dataHora(c.closed_ts)}`, '');
  out.push('| Dinheiro na gaveta | Valor |', '|---|---:|');
  out.push(`| Fundo de troco | ${fmtMoney(c.opening)} |`, `| Vendas em dinheiro | ${fmtMoney(c.cash_sales)} |`);
  if (c.supplies) out.push(`| Suprimentos | ${fmtMoney(c.supplies)} |`);
  if (c.withdrawals) out.push(`| Sangrias | − ${fmtMoney(c.withdrawals)} |`);
  out.push(`| **Esperado** | **${fmtMoney(c.expected)}** |`);
  if (c.counted != null) out.push(`| Contado | ${fmtMoney(c.counted)} |`, `| Diferença | ${rotuloDiferenca(c.diff).texto} |`);
  out.push('', `### Vendas: ${c.sales} · ${fmtMoney(c.total)}`, '');
  if (c.by_payment.length) {
    out.push('| Forma | Total |', '|---|---:|');
    for (const [k, v] of c.by_payment) out.push(`| ${nomeForma(k)} | ${fmtMoney(v)} |`);
    out.push('');
  }
  if (c.moves.length) {
    out.push('### Sangrias e suprimentos', '', '| Hora | Tipo | Valor | Observação |', '|---|---|---:|---|');
    for (const m of c.moves) out.push(`| ${dataHora(m.ts)} | ${m.kind === 'sangria' ? 'Sangria' : 'Suprimento'} | ${fmtMoney(m.amount)} | ${md(m.note)} |`);
    out.push('');
  }
  if (c.notes) out.push(`Observações: ${md(c.notes)}`, '');
  out.push('___', '', '*Relatório interno, sem valor fiscal.*');
  return out.join('\n');
}

const md = (s) => String(s ?? '').replace(/([\\`*_[\]#|<>])/g, '\\$1').replace(/\n/g, ' ');
const qtd = (q) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 }).format(q);

/** Cupom não fiscal em Markdown (sai em PDF pelo exportador). */
export function cupomMarkdown(v, company = {}) {
  const out = [];
  if (company.name) out.push(`**${md(company.name)}**${company.doc ? `  \nCNPJ/CPF ${fmtDoc(company.doc)}` : ''}`, '');
  out.push(`## Venda ${md(v.number)}`, '', `${v.date.split('-').reverse().join('/')}`, '');
  out.push('| Item | Qtd. | Total |', '|---|---:|---:|');
  for (const l of v.lines) out.push(`| ${md(l.description)} | ${qtd(l.qty)} ${md(l.unit)} × ${fmtMoney(l.price)} | ${fmtMoney(linhaTotal(l))} |`);
  if (v.discount) out.push(`| Desconto |  | − ${fmtMoney(v.discount)} |`);
  out.push(`| **Total** |  | **${fmtMoney(v.total)}** |`, '');
  out.push(`Pagamento: ${nomeForma(v.payment)}`);
  if (v.payment === 'dinheiro' && v.received > v.total) out.push(`  \nRecebido: ${fmtMoney(v.received)} · Troco: ${fmtMoney(v.received - v.total)}`);
  out.push('', '___', '', `*${AVISO_CUPOM}*`);
  return out.join('\n');
}
