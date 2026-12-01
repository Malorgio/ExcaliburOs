// Funções puras do calendário da barra superior (sem DOM): testadas em tests/js/calendario-core.test.mjs.

export const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const DIAS_LONGOS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

const dois = (n) => String(n).padStart(2, '0');

/** "2026-12-01" (data local, sem fuso). */
export const ymd = (d) => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;

/** Texto do centro da barra: "1 dez 2026 | 20:52". */
export const rotuloBarra = (d) => `${d.getDate()} ${MESES_CURTOS[d.getMonth()]} ${d.getFullYear()} | ${dois(d.getHours())}:${dois(d.getMinutes())}`;

/** Nome longo do dia da semana. */
export const diaSemana = (d) => DIAS_LONGOS[d.getDay()];

/**
 * Grade de 6 semanas (42 células, domingo primeiro) do mês `mes` (0–11) de `ano`.
 * Cada célula: { ano, mes, dia, fora } — `fora` = dia do mês anterior/seguinte.
 */
export function gradeMes(ano, mes) {
  const primeiro = new Date(ano, mes, 1);
  const inicio = new Date(ano, mes, 1 - primeiro.getDay());
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + i);
    return { ano: d.getFullYear(), mes: d.getMonth(), dia: d.getDate(), fora: d.getMonth() !== mes };
  });
}

/** Soma `n` meses a {ano, mes}, atravessando anos. */
export function somarMeses({ ano, mes }, n) {
  const t = ano * 12 + mes + n;
  return { ano: Math.floor(t / 12), mes: ((t % 12) + 12) % 12 };
}

/** Os 12 anos da página que contém `ano` (década alinhada, como no seletor de anos). */
export const decada = (ano) => Array.from({ length: 12 }, (_, i) => Math.floor(ano / 10) * 10 - 1 + i);

/** Nível da bateria para o ícone: 0–4 barras. */
export const barrasBateria = (pct) => (pct >= 88 ? 4 : pct >= 63 ? 3 : pct >= 38 ? 2 : pct >= 13 ? 1 : 0);
