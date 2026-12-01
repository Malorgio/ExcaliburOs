// Funções puras da Agenda (datas locais, sem DOM), testadas com node --test.

export const pad = (n) => String(n).padStart(2, '0');
/** Date → "AAAA-MM-DD" (local). */
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Date → "AAAA-MM-DDTHH:MM" (local). */
export const ymdhm = (d) => `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
/** "AAAA-MM-DD" ou "AAAA-MM-DDTHH:MM" → Date local. */
export function parse(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(s || '');
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) : null;
}
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
/** Semana começando no domingo (padrão do Brasil). */
export const startOfWeek = (d) => addDays(startOfDay(d), -d.getDay());
export const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** Os 42 dias (6 semanas) que a grade do mês mostra. */
export function monthGrid(year, month) {
  const first = new Date(year, month, 1);
  const start = startOfWeek(first);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** Intervalo [de, até) carregado para cada visão. */
export function viewRange(view, cursor) {
  if (view === 'day') { const s = startOfDay(cursor); return [s, addDays(s, 1)]; }
  if (view === 'week') { const s = startOfWeek(cursor); return [s, addDays(s, 7)]; }
  const g = monthGrid(cursor.getFullYear(), cursor.getMonth());
  return [g[0], addDays(g[41], 1)];
}

/** Ocorrências que tocam o dia (eventos de vários dias aparecem em todos). */
export function onDay(occs, day) {
  const s = startOfDay(day), e = addDays(s, 1);
  return occs.filter((o) => { const a = parse(o.occ_start), b = parse(o.occ_end); return a < e && (b > s || (o.all_day && sameDay(a, day))); });
}

/** Posição no dia em % (para as visões Dia/Semana): top e altura, mínimo de 15 min. */
export function dayBox(o, day) {
  const s = startOfDay(day), e = addDays(s, 1);
  const a = Math.max(parse(o.occ_start), s), b = Math.min(Math.max(parse(o.occ_end), parse(o.occ_start)), e);
  const top = ((a - s) / 864e5) * 100;
  return { top, height: Math.max(((b - a) / 864e5) * 100, (15 / 1440) * 100) };
}

/** Colunas para eventos sobrepostos no mesmo dia (como os calendários fazem). */
export function layoutColumns(items) {
  const sorted = [...items].sort((x, y) => x.top - y.top || y.height - x.height);
  const cols = [];
  for (const it of sorted) {
    let c = cols.findIndex((end) => end <= it.top + 0.001);
    if (c < 0) { c = cols.length; cols.push(0); }
    cols[c] = it.top + it.height;
    it.col = c;
  }
  for (const it of sorted) it.cols = cols.length;
  return sorted;
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const monthTitle = (d) => `${MESES[d.getMonth()][0].toUpperCase()}${MESES[d.getMonth()].slice(1)} de ${d.getFullYear()}`;
export function rangeTitle(view, cursor) {
  if (view === 'month') return monthTitle(cursor);
  if (view === 'day') return cursor.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const s = startOfWeek(cursor), e = addDays(s, 6);
  return s.getMonth() === e.getMonth() ? `${s.getDate()}–${e.getDate()} de ${MESES[s.getMonth()]} de ${s.getFullYear()}` : `${s.getDate()} de ${MESES[s.getMonth()].slice(0, 3)} – ${e.getDate()} de ${MESES[e.getMonth()].slice(0, 3)} de ${e.getFullYear()}`;
}
export const timeOf = (s) => (s && s.includes('T') ? s.slice(11, 16) : '');
