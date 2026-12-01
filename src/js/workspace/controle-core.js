// Funções puras do Controle (sem DOM): dinheiro sempre em centavos inteiros.

/** "1.234,56" | "1234.56" | "R$ 1.234,5" | "850" → centavos; null se inválido ou negativo. Espelha controle::parse_money. */
export function parseMoney(s) {
  const t = String(s ?? '').replace(/[^\d.,-]/g, '');
  if (!t || t.startsWith('-')) return null;
  const last = Math.max(t.lastIndexOf(','), t.lastIndexOf('.'));
  let int = t, frac = '';
  if (last >= 0 && t.length - last - 1 <= 2) { int = t.slice(0, last); frac = t.slice(last + 1); }
  const digits = int.replace(/\D/g, '') || '0';
  if (!/^\d+$/.test(frac || '0')) return null;
  const cents = Number(digits) * 100 + (frac.length === 1 ? Number(frac) * 10 : Number(frac || 0));
  return Number.isSafeInteger(cents) ? cents : null;
}

/** centavos → "R$ 1.234,56" (sinal opcional "+"/"−"). */
export function fmtMoney(cents, sign = '') {
  const v = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Math.abs(cents) / 100);
  return (cents < 0 ? '−' : sign) + v;
}

/** "2026-11" → "novembro de 2026" */
export function monthLabel(ym) {
  return new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(new Date(ym + '-01T12:00:00'));
}

export const thisMonth = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
export const today = (d = new Date()) => `${thisMonth(d)}-${String(d.getDate()).padStart(2, '0')}`;
