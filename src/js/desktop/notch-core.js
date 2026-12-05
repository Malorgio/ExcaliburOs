// Funções puras da notch (sem DOM): testadas em tests/js/notch-core.test.mjs.

/** Próximo compromisso com hora (ou o que começou há menos de 10 min): { ev, min } ou null. */
export function proximo(ocorrencias, agora) {
  let melhor = null;
  for (const ev of ocorrencias || []) {
    if (ev.all_day || !String(ev.occ_start).includes('T')) continue;
    const min = Math.ceil((new Date(ev.occ_start) - agora) / 60000);
    if (min > -10 && (!melhor || min < melhor.min)) melhor = { ev, min };
  }
  return melhor;
}

/** Quanto falta, por extenso curto: "Agora", "Em 18 min", "Em 2 h", "Em 1 h 30 min", "Em 2 dias". */
export function emQuanto(min) {
  if (min <= 0) return 'Agora';
  if (min < 60) return `Em ${min} min`;
  if (min < 1440) { const h = Math.floor(min / 60), m = min % 60; return m ? `Em ${h} h ${m} min` : `Em ${h} h`; }
  const d = Math.round(min / 1440);
  return d === 1 ? 'Em 1 dia' : `Em ${d} dias`;
}

/** Os 7 dias (domingo primeiro) da semana de `d`. */
export const semana = (d) => Array.from({ length: 7 }, (_, i) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay() + i));

/** Primeiro link https do local ou das notas de um compromisso (a reunião, em geral). */
export const linkDe = (ev) => (`${ev?.location || ''} ${ev?.notes || ''}`.match(/https:\/\/[^\s<>"')]+/) || [''])[0].replace(/[.,;]$/, '');

/** O que é um texto copiado: { tipo: 'cor'|'site'|'texto', … }. */
export function tipoCopia(texto) {
  const t = String(texto || '').trim();
  if (/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(t) || /^(rgb|hsl)a?\([\d\s.,%/]+(deg)?[\d\s.,%/]*\)$/i.test(t)) return { tipo: 'cor', cor: t };
  if (/^https?:\/\/\S+$/i.test(t)) { try { return { tipo: 'site', host: new URL(t).hostname.replace(/^www\./, '') }; } catch { /* texto comum */ } }
  return { tipo: 'texto', inicio: t.replace(/\s+/g, ' ').slice(0, 60) };
}

/** Anel de progresso em SVG (0 a 1). `gira` = sem porcentagem conhecida. */
export function anel(parte, { gira = false } = {}) {
  const p = Math.round(Math.min(1, Math.max(0, parte)) * 100);
  return `<svg class="anel${gira ? ' gira' : ''}" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="16"/><circle class="p" cx="18" cy="18" r="16" pathLength="100" stroke-dasharray="${p} 100"/></svg>`;
}
