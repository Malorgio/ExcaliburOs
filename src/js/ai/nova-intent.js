// Nova como agente: entende pedidos de lembrete/compromisso em português ("me lembra de pagar o aluguel dia 5 às 9h",
// "reunião com a Ana sexta à tarde", "daqui a 20 minutos ligar pro João"). Determinístico (sem rede, sem modelo):
// o resultado sempre vira um cartão para o usuário confirmar. Funções puras, testadas com node --test.

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ymdhm = (d) => `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const DIAS = [['domingo'], ['segunda', 'segunda-feira'], ['terça', 'terca', 'terça-feira', 'terca-feira'], ['quarta', 'quarta-feira'], ['quinta', 'quinta-feira'], ['sexta', 'sexta-feira'], ['sábado', 'sabado']];
const NUM = { um: 1, uma: 1, dois: 2, duas: 2, três: 3, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, quinze: 15, vinte: 20, trinta: 30, meia: 0.5 };
const toNum = (s) => (/^\d+$/.test(s) ? Number(s) : NUM[s] ?? NaN);

const TRIGGER = /^(?:nova[,:]?\s+)?(?:por favor[,]?\s+)?(?:lembrete(?:\s*:)?|cri(?:a|e|ar)\s+(?:um\s+)?lembrete(?:\s+(?:de|para|pra))?|(?:me\s+)?lembr(?:ar|a|e)(?:-me)?(?:\s+de|\s+que)?|agend(?:a|e|ar)|marc(?:a|ar|e)|anot(?:a|e|ar)\s+na\s+agenda)\s*/i;
const EVENT_WORDS = /\b(reuni[ãa]o|consulta|almo[çc]o|jantar|caf[ée]|call|entrevista|aula|anivers[áa]rio|evento|encontro|viagem|voo|dentista|m[ée]dico|apresenta[çc][ãa]o)\b/i;

/** Parece um pedido de lembrete/compromisso? */
export const isIntent = (text) => TRIGGER.test(text.trim()) || (EVENT_WORDS.test(text) && /\b(hoje|amanh[ãa]|dia \d|segunda|ter[çc]a|quarta|quinta|sexta|s[áa]bado|domingo|\d{1,2}h|às \d)/i.test(text));

/**
 * Lê data/hora e título. Devolve { kind: 'reminder'|'event', title, at ('AAAA-MM-DD' ou 'AAAA-MM-DDTHH:MM' ou ''), freq, matched }.
 * `now` é injetável para testes.
 */
export function parseIntent(input, now = new Date()) {
  let text = ` ${input.trim().replace(/\s+/g, ' ')} `;
  let date = null, time = null, freq = '';
  const cut = (re, fn) => { text = text.replace(re, (...m) => { fn(...m); return ' '; }); };
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  // relativo: "daqui a 20 minutos", "em 2 horas", "daqui a 3 dias"
  cut(/\s(?:daqui\s+a|em|dentro\s+de)\s+(\d+|um|uma|dois|duas|três|tres|cinco|dez|quinze|vinte|trinta|meia)\s+(minutos?|min|horas?|h|dias?|semanas?)\b/i, (_, n, u) => {
    const v = toNum(n.toLowerCase()); if (Number.isNaN(v)) return;
    const d = new Date(now);
    if (/^min/i.test(u)) d.setMinutes(d.getMinutes() + v);
    else if (/^h/i.test(u)) d.setMinutes(d.getMinutes() + Math.round(v * 60));
    else if (/^d/i.test(u)) d.setDate(d.getDate() + v);
    else d.setDate(d.getDate() + 7 * v);
    date = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    if (/^(min|h)/i.test(u)) time = [d.getHours(), d.getMinutes()];
  });
  // repetição: "todo dia", "toda segunda", "todo mês", "todo ano"
  cut(/\s(?:tod[oa]s?\s+(?:os\s+|as\s+)?)(dias?|semanas?|m[eê]s(?:es)?|anos?|domingos?|segundas?|ter[çc]as?|quartas?|quintas?|sextas?|s[áa]bados?)(?:-feiras?)?(?=[\s,.!?;]|$)/i, (_, w) => {
    const k = w.toLowerCase();
    if (k.startsWith('dia')) freq = 'daily';
    else if (k.startsWith('semana')) freq = 'weekly';
    else if (k.startsWith('m')) freq = 'monthly';
    else if (k.startsWith('ano')) freq = 'yearly';
    else {
      freq = 'weekly';
      const i = DIAS.findIndex((alts) => alts.some((a) => k.startsWith(a.slice(0, 3))));
      if (i >= 0) { const d = new Date(base); d.setDate(d.getDate() + ((i - d.getDay() + 7) % 7)); date = d; }
    }
  });
  // hoje / amanhã / depois de amanhã
  cut(/\s(?:depois\s+de\s+amanh[ãa])(?=[\s,.!?;]|$)/i, () => { date = new Date(base); date.setDate(date.getDate() + 2); });
  cut(/\s(?:amanh[ãa])(?=[\s,.!?;]|$)/i, () => { date = new Date(base); date.setDate(date.getDate() + 1); });
  cut(/\s(?:hoje)(?=[\s,.!?;]|$)/i, () => { date = new Date(base); });
  // dia da semana: "sexta", "na segunda-feira", "próxima terça"
  cut(/\s(?:n[oa]\s+|(?:próxim[oa]|proxim[oa]|nest[ea])\s+)?(domingo|segunda|ter[çc]a|quarta|quinta|sexta|s[áa]bado)(?:-feira)?\b/i, (_, w) => {
    const k = w.toLowerCase().replace('ç', 'c').replace('á', 'a');
    const i = DIAS.findIndex((alts) => alts.some((a) => a.replace('ç', 'c').replace('á', 'a') === k));
    const d = new Date(base); let diff = (i - d.getDay() + 7) % 7; if (diff === 0) diff = 7; d.setDate(d.getDate() + diff); date = d;
  });
  // "5 de dezembro", "dia 5 de dezembro"
  cut(new RegExp(`\\s(?:dia\\s+)?(\\d{1,2})\\s+de\\s+(${MESES.join('|')}|marco)(?:\\s+de\\s+(\\d{4}))?\\b`, 'i'), (_, d, m, y) => {
    const mi = MESES.indexOf(m.toLowerCase().replace('marco', 'março'));
    let dt = new Date(y ? +y : base.getFullYear(), mi, +d);
    if (!y && dt < base) dt = new Date(base.getFullYear() + 1, mi, +d);
    date = dt;
  });
  // "5/12", "05/12/2026"
  cut(/\s(?:dia\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/, (_, d, m, y) => {
    const yy = y ? (y.length === 2 ? 2000 + +y : +y) : base.getFullYear();
    let dt = new Date(yy, +m - 1, +d);
    if (!y && dt < base) dt = new Date(yy + 1, +m - 1, +d);
    date = dt;
  });
  // "dia 5" (este mês, ou o próximo se já passou)
  cut(/\s(?:n?o\s+)?dia\s+(\d{1,2})\b/i, (_, d) => {
    let dt = new Date(base.getFullYear(), base.getMonth(), +d);
    if (dt < base) dt = new Date(base.getFullYear(), base.getMonth() + 1, +d);
    date = dt;
  });
  // hora: "às 9h", "9h30", "às 14:15", "às 9", "ao meio-dia", "à meia-noite"
  cut(/\s(?:a[oà]s?\s+)?meio[- ]dia\b/i, () => { time = [12, 0]; });
  cut(/\s(?:[àa]\s+)?meia[- ]noite\b/i, () => { time = [0, 0]; });
  cut(/\s(?:[àa]s?\s+)?(\d{1,2})(?:h|:)(\d{2})?(?:min)?\b/i, (_, h, m) => { time = [+h, +(m || 0)]; });
  cut(/\s[àa]s\s+(\d{1,2})\b(?!\s*(?:de|\/))/i, (_, h) => { time = [+h, 0]; });
  // período do dia
  cut(/\s(?:de|pela|[àa]|da)\s+(manh[ãa]|tarde|noite)(?=[\s,.!?;]|$)/i, (_, p) => {
    const k = p.toLowerCase();
    if (time) { if ((k === 'tarde' || k === 'noite') && time[0] < 12) time[0] += 12; }
    else time = k.startsWith('manh') ? [9, 0] : k === 'tarde' ? [15, 0] : [20, 0];
  });
  if (time && (time[0] > 23 || time[1] > 59)) time = null;
  if (time && !date) { date = new Date(base); if (date.getTime() + (time[0] * 60 + time[1]) * 60000 <= now.getTime()) date.setDate(date.getDate() + 1); }

  const kind = EVENT_WORDS.test(input) || /^(?:\s*)(?:agend|marc|anot)/i.test(input.trim()) ? 'event' : 'reminder';
  let title = text.replace(TRIGGER, ' ').trim().replace(TRIGGER, '').trim()
    .replace(/^(?:de|que|para|pra|a|o)\s+/i, '').replace(/\s+(?:de|para|pra|no|na|às|as)$/i, '').replace(/\s{2,}/g, ' ').replace(/[.!?]+$/, '').trim();
  if (title) title = title[0].toUpperCase() + title.slice(1);
  let at = '';
  if (date) { const d = new Date(date); if (time) { d.setHours(time[0], time[1]); at = ymdhm(d); } else at = ymd(d); }
  return { kind, title, at, freq, timed: !!time };
}
