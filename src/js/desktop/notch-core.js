// Funções puras da notch (sem DOM): testadas em tests/js/notch-core.test.mjs.

const minutos = (hm) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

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

/** Tempo que falta, curto: "agora", "12", "3h", "2d". Até 59, o número são minutos. */
export const falta = (min) => (min <= 0 ? 'agora' : min < 60 ? String(min) : min < 1440 ? `${Math.round(min / 60)}h` : `${Math.round(min / 1440)}d`);

/** Blocos da linha do tempo de um dia: { ev, x, l } em % entre as horas `de` e `ate`. */
export function blocos(ocorrencias, dia, de = 8, ate = 20) {
  const ini = de * 60, total = (ate - de) * 60, lim = (v) => Math.min(total, Math.max(0, v - ini));
  return (ocorrencias || []).filter((o) => !o.all_day && String(o.occ_start).includes('T')).map((ev) => {
    const s = String(ev.occ_start), f = String(ev.occ_end || '');
    const a = s.slice(0, 10) < dia ? 0 : minutos(s.slice(11, 16));
    const b = !f.includes('T') ? a + 60 : f.slice(0, 10) > dia ? 1440 : minutos(f.slice(11, 16));
    if (b <= ini || a >= ini + total) return null; // fora das horas mostradas: fica só na lista
    const x = lim(a), l = Math.max(lim(b) - x, 12);
    return { ev, x: (Math.min(x, total - l) / total) * 100, l: (l / total) * 100 };
  }).filter(Boolean);
}

/** Posição (em %) de uma hora na linha do tempo, ou null fora dela. */
export function posicao(d, de = 8, ate = 20) {
  const p = ((d.getHours() * 60 + d.getMinutes() - de * 60) / ((ate - de) * 60)) * 100;
  return p >= 0 && p <= 100 ? p : null;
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

const ACOES = [
  [/^desfazer/i, 'undo'], [/^refazer/i, 'redo'], [/^copiar/i, 'copy'], [/^(tocar|reproduzir)\b/i, 'play'], [/^pausar/i, 'pause'],
  [/^(nov[oa]|criar|adicionar)\b/i, 'plus'], [/^(abrir|importar)/i, 'folder'], [/^salvar/i, 'save'], [/^imprimir/i, 'print'],
  [/^(exportar|baixar)/i, 'download'], [/^(buscar|procurar|localizar)/i, 'search'], [/^(atualizar|recarregar|sincronizar)/i, 'refresh'],
  [/^compartilhar/i, 'share'], [/^(renomear|editar)/i, 'edit'], [/^minimizar/i, 'minus'], [/^fechar/i, 'close'],
];
/** Até `n` ações diretas dos menus que têm um ícone conhecido, sem repetir ícone: { label, icone, kbd, action }. */
export function acoes(menus, n = 6) {
  const fora = [], vistos = new Set();
  for (const m of menus) {
    for (const it of typeof m.items === 'function' ? m.items() : m.items) {
      if (it === 'sep' || it.disabled || it.items || !it.action) continue;
      const icone = ACOES.find(([r]) => r.test(it.label))?.[1];
      if (!icone || vistos.has(icone)) continue;
      vistos.add(icone); fora.push({ ...it, icone });
      if (fora.length === n) return fora;
    }
  }
  return fora;
}

/** Anel de progresso em SVG (0 a 1). `gira` = sem porcentagem conhecida. */
export function anel(parte, { gira = false } = {}) {
  const p = Math.round(Math.min(1, Math.max(0, parte)) * 100);
  return `<svg class="anel${gira ? ' gira' : ''}" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="16"/><circle class="p" cx="18" cy="18" r="16" pathLength="100" stroke-dasharray="${p} 100"/></svg>`;
}
