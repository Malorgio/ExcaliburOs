// Funções puras do Operador (testadas com node --test). Proposta e holerite viram Markdown e saem em .docx/PDF
// pelo mesmo exportador das Notas (export.js → motor do Escritório).
import { fmtMoney } from '../../../workspace/controle-core.js';

export const STATUS = { rascunho: 'Rascunho', enviada: 'Enviada', aceita: 'Aceita', recusada: 'Recusada' };
export const lineTotal = (l) => Math.round(l.qty * l.price);
export const proposalTotal = (lines, discount = 0) => Math.max(0, lines.reduce((s, l) => s + lineTotal(l), 0) - discount);
const md = (s) => String(s ?? '').replace(/([\\`*_[\]#|<>])/g, '\\$1').replace(/\n/g, ' ');
const qty = (q) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 }).format(q);
const date = (secs) => new Date(secs * 1000).toLocaleDateString('pt-BR');
export const fmtDoc = (d) => {
  const s = String(d || '').replace(/\D/g, '');
  if (s.length === 11) return s.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (s.length === 14) return s.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  return s;
};

/** Papéis do parceiro (cadastro único, #149). Sem os campos novos, vale o `kind` antigo. */
export const papeis = (p) => {
  const cli = p.client ?? p.kind === 'cliente', forn = p.supplier ?? p.kind === 'fornecedor';
  return [...(cli ? ['cliente'] : []), ...(forn ? ['fornecedor'] : [])];
};
export const rotuloPapeis = (p) => {
  const r = papeis(p);
  return r.length === 2 ? 'Cliente e fornecedor' : r[0] === 'cliente' ? 'Cliente' : r[0] === 'fornecedor' ? 'Fornecedor' : 'Contato (CRM)';
};

/** Proposta comercial em Markdown (cabeçalho da empresa, cliente, itens, total, validade e condições). */
export function proposalMarkdown(p, company = {}, client = null) {
  const out = [];
  out.push(`# Proposta comercial ${md(p.number)}`, '');
  if (company.name) out.push(`**${md(company.name)}**${company.doc ? ` · CNPJ/CPF ${fmtDoc(company.doc)}` : ''}  `, [company.email, company.phone].filter(Boolean).map(md).join(' · ') + (company.address ? `  \n${md(company.address)}` : ''), '');
  out.push(`**Para:** ${client ? md(client.name) + (client.doc ? ` (${fmtDoc(client.doc)})` : '') : '—'}  `);
  out.push(`**Assunto:** ${md(p.title)}  `);
  out.push(`**Data:** ${date(p.created)} · **Validade:** ${p.valid_days} dias`, '');
  out.push('| Item | Qtd. | Un. | Preço unitário | Total |', '|---|---:|---|---:|---:|');
  for (const l of p.lines) out.push(`| ${md(l.description)} | ${qty(l.qty)} | ${md(l.unit)} | ${fmtMoney(l.price)} | ${fmtMoney(lineTotal(l))} |`);
  const sub = proposalTotal(p.lines, 0);
  if (p.discount) out.push(`|  |  |  | Subtotal | ${fmtMoney(sub)} |`, `|  |  |  | Desconto | − ${fmtMoney(p.discount)} |`);
  out.push(`|  |  |  | **Total** | **${fmtMoney(proposalTotal(p.lines, p.discount))}** |`, '');
  if (p.terms) out.push('## Condições', '', ...String(p.terms).split('\n').map(md), '');
  if (p.notes) out.push('## Observações', '', ...String(p.notes).split('\n').map(md), '');
  out.push('', '___', '', 'De acordo: ______________________________   Data: ____/____/______');
  return out.join('\n');
}

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const monthName = (ym) => { const [y, m] = String(ym).split('-').map(Number); return `${MONTHS[m - 1] || '?'} de ${y}`; };

/** Holerite (demonstrativo de pagamento) em Markdown. */
export function payslipMarkdown(s, month, company = {}) {
  const out = [`# Demonstrativo de pagamento — ${monthName(month)}`, ''];
  if (company.name) out.push(`**${md(company.name)}**${company.doc ? ` · ${fmtDoc(company.doc)}` : ''}`, '');
  out.push(`**Funcionário:** ${md(s.name)}${s.role ? ` · ${md(s.role)}` : ''}`, '');
  out.push('| Descrição | Proventos | Descontos |', '|---|---:|---:|');
  out.push(`| Salário | ${fmtMoney(s.salary)} |  |`);
  for (const [d, v] of s.extras) out.push(`| ${md(d)} | ${fmtMoney(v)} |  |`);
  out.push(`| INSS |  | ${fmtMoney(s.inss)} |`);
  out.push(`| IRRF |  | ${fmtMoney(s.irrf)} |`);
  for (const [d, v] of s.discounts) out.push(`| ${md(d)} |  | ${fmtMoney(v)} |`);
  const disc = s.inss + s.irrf + s.discounts.reduce((a, [, v]) => a + v, 0);
  out.push(`| **Totais** | **${fmtMoney(s.gross)}** | **${fmtMoney(disc)}** |`, '');
  out.push(`**Líquido a receber: ${fmtMoney(s.net)}**`, '');
  out.push(`Base do IRRF: ${fmtMoney(s.irrf_base)} · FGTS do mês (depositado pela empresa): ${fmtMoney(s.fgts)}`);
  return out.join('\n');
}

/** Contas: atrasadas, a vencer e pagas (data de hoje em "AAAA-MM-DD"). */
export function entryState(e, today) {
  if (e.paid) return 'paga';
  return e.due < today ? 'atrasada' : 'aberta';
}

/** Demonstrativo de férias, 13º ou rescisão (op_vacation/op_thirteenth/op_termination) em Markdown. */
export function statementMarkdown(st, company = {}) {
  const out = [`# ${md(st.title)}`, ''];
  if (company.name) out.push(`**${md(company.name)}**${company.doc ? ` · ${fmtDoc(company.doc)}` : ''}`, '');
  out.push(`**Funcionário:** ${md(st.name)}${st.role ? ` · ${md(st.role)}` : ''}`, '');
  out.push('| Descrição | Proventos | Descontos |', '|---|---:|---:|');
  for (const l of st.lines.filter((x) => x.kind !== 'info')) out.push(`| ${md(l.label)} | ${l.kind === 'provento' ? fmtMoney(l.amount) : ''} | ${l.kind === 'desconto' ? fmtMoney(l.amount) : ''} |`);
  out.push(`| **Totais** | **${fmtMoney(st.gross)}** | **${fmtMoney(st.discounts)}** |`, '');
  out.push(`**Líquido a receber: ${fmtMoney(st.net)}**`, '');
  const info = st.lines.filter((x) => x.kind === 'info');
  out.push(`FGTS sobre as verbas (depositado pela empresa): ${fmtMoney(st.fgts)}${info.map((l) => ` · ${md(l.label)}: ${fmtMoney(l.amount)}`).join('')}`, '');
  if (st.notes?.length) out.push('## Observações', '', ...st.notes.map((n) => `- ${md(n)}`), '');
  out.push(`_${md(st.source)}_`, '', '___', '', 'Recebi a importância líquida acima: ______________________________   Data: ____/____/______');
  return out.join('\n');
}
