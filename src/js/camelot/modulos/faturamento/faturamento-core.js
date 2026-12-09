// Camelot › Faturamento: partes puras (testadas em tests/js/faturamento-core.test.mjs). Decisão #146.
// Fatura = documento de cobrança SEM valor fiscal; a situação de pagamento vem das parcelas em A receber.
import { fmtMoney } from '../../../workspace/controle-core.js';
import { fmtDoc } from '../gestao/operador-core.js';

export const SITUACAO = { rascunho: 'Rascunho', aberta: 'Em aberto', atrasada: 'Atrasada', paga: 'Paga', cancelada: 'Cancelada' };
/** classe do .op-chip (cores do operador.css) */
export const CHIP = { rascunho: '', aberta: 'aberta', atrasada: 'atrasada', paga: 'paga', cancelada: 'recusada' };
export const AVISO_FISCAL = 'Documento de cobrança sem valor fiscal. Não substitui a nota fiscal (NF-e ou NFS-e).';

export const linhaTotal = (l) => Math.round((Number(l.qty) || 0) * (Number(l.price) || 0));
export const totalFatura = (lines, discount = 0) => Math.max(0, lines.reduce((t, l) => t + linhaTotal(l), 0) - (discount || 0));
export const recebido = (f) => (f.parcelas || []).filter((p) => p.paid).reduce((t, p) => t + p.amount, 0);
export const emAberto = (f) => (f.parcelas || []).filter((p) => !p.paid).reduce((t, p) => t + p.amount, 0);

/** rascunho | aberta | atrasada | paga | cancelada. `hoje` em AAAA-MM-DD. */
export function situacao(f, hoje) {
  if (f.status !== 'emitida') return f.status === 'cancelada' ? 'cancelada' : 'rascunho';
  const abertas = (f.parcelas || []).filter((p) => !p.paid);
  if (!abertas.length) return 'paga';
  return abertas.some((p) => p.due < hoje) ? 'atrasada' : 'aberta';
}

/** Abas: abertas (em aberto e atrasadas), rascunhos, pagas, canceladas, todas. */
export function filtrarFaturas(lista, aba, hoje) {
  const quer = { abertas: ['aberta', 'atrasada'], rascunhos: ['rascunho'], pagas: ['paga'], canceladas: ['cancelada'] }[aba];
  return quer ? lista.filter((f) => quer.includes(situacao(f, hoje))) : lista;
}

/** Números do topo: faturado no mês (emitidas no mês, centavos), a receber e atrasado. `mes` em AAAA-MM. */
export function resumo(lista, hoje, mes) {
  const emitidas = lista.filter((f) => f.status === 'emitida');
  return {
    mes: emitidas.filter((f) => String(f.issued).startsWith(mes)).reduce((t, f) => t + f.total, 0),
    aReceber: emitidas.reduce((t, f) => t + emAberto(f), 0),
    atrasado: emitidas.reduce((t, f) => t + (f.parcelas || []).filter((p) => !p.paid && p.due < hoje).reduce((s, p) => s + p.amount, 0), 0),
  };
}

const md = (s) => String(s ?? '').replace(/([\\`*_[\]#|<>])/g, '\\$1').replace(/\n/g, ' ');
const qtd = (q) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 }).format(q);
const data = (ymd) => (ymd ? ymd.split('-').reverse().join('/') : '—');

/** Fatura em Markdown (sai em .docx/PDF pelo exportador, como a proposta). */
export function faturaMarkdown(f, company = {}, client = null) {
  const out = [`# Fatura ${md(f.number)}`, ''];
  if (company.name) out.push(`**${md(company.name)}**${company.doc ? ` · CNPJ/CPF ${fmtDoc(company.doc)}` : ''}  `, [company.email, company.phone].filter(Boolean).map(md).join(' · ') + (company.address ? `  \n${md(company.address)}` : ''), '');
  out.push(`**Cliente:** ${client ? md(client.name) + (client.doc ? ` (${fmtDoc(client.doc)})` : '') : '—'}  `);
  out.push(`**Emissão:** ${data(f.issued)}`, '');
  out.push('| Item | Qtd. | Un. | Preço unitário | Total |', '|---|---:|---|---:|---:|');
  for (const l of f.lines) out.push(`| ${md(l.description)} | ${qtd(l.qty)} | ${md(l.unit)} | ${fmtMoney(l.price)} | ${fmtMoney(linhaTotal(l))} |`);
  if (f.discount) out.push(`|  |  |  | Subtotal | ${fmtMoney(totalFatura(f.lines, 0))} |`, `|  |  |  | Desconto | − ${fmtMoney(f.discount)} |`);
  out.push(`|  |  |  | **Total** | **${fmtMoney(totalFatura(f.lines, f.discount))}** |`, '');
  if (f.parcelas?.length) {
    out.push('## Vencimentos', '', '| Parcela | Vencimento | Valor |', '|---|---|---:|');
    f.parcelas.forEach((p, i) => out.push(`| ${i + 1}/${f.parcelas.length} | ${data(p.due)} | ${fmtMoney(p.amount)} |`));
    out.push('');
  }
  if (f.notes) out.push('## Observações', '', ...String(f.notes).split('\n').map(md), '');
  out.push('___', '', `*${AVISO_FISCAL}*`);
  return out.join('\n');
}
