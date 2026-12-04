// Partes puras do agente da Nova (testadas com node --test).

export const clip = (s, n) => { const t = String(s ?? ''); return t.length > n ? t.slice(0, n) + '…' : t; };

/** "2026-12-01T10:00", "2026-12-01 10:00", "2026-12-01" → forma aceita pela Agenda; lança erro se inválido. */
export function checkDateTime(s) {
  const t = String(s || '').trim().replace(' ', 'T');
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(t);
  if (!m) throw new Error(`Data inválida: “${s}”. Use AAAA-MM-DD ou AAAA-MM-DDTHH:MM.`);
  const [, y, mo, d, h, mi] = m;
  const dt = new Date(+y, +mo - 1, +d, +(h || 0), +(mi || 0));
  if (dt.getFullYear() !== +y || dt.getMonth() !== +mo - 1 || dt.getDate() !== +d || (h && (+h > 23 || +mi > 59))) throw new Error(`Data inválida: “${s}”.`);
  return h ? `${y}-${mo}-${d}T${h}:${mi}` : `${y}-${mo}-${d}`;
}

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Contatos que combinam com o nome/telefone/e-mail, os mais exatos primeiro. */
export function matchPeople(people, q) {
  const f = fold(q), digits = String(q || '').replace(/\D/g, '');
  if (!f) return [];
  const score = (p) => {
    const n = fold(p.name);
    if (n === f) return 0;
    if (n.split(/\s+/).includes(f)) return 1;
    if (n.startsWith(f)) return 2;
    if (n.includes(f)) return 3;
    if (digits.length >= 4 && String(p.phone || '').replace(/\D/g, '').endsWith(digits)) return 2;
    if (p.email && fold(p.email).includes(f)) return 4;
    return 99;
  };
  return people.map((p) => [score(p), p]).filter(([s]) => s < 99).sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).map(([, p]) => p);
}

/** Argumentos da ferramenta (texto JSON do modelo) → objeto; tolera cercas de código. */
export function parseArgs(raw) {
  if (raw && typeof raw === 'object') return raw;
  const t = String(raw || '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  if (!t) return {};
  try { const v = JSON.parse(t); return v && typeof v === 'object' ? v : {}; } catch { throw new Error('Argumentos inválidos para a ferramenta.'); }
}

/** Frase de abertura da Nova: varia com a hora e com o dia, e usa o primeiro nome se houver. */
export function saudacao(d = new Date(), nome = '') {
  const h = d.getHours(), n = String(nome || '').trim().split(/\s+/)[0];
  const oi = h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  const fim = ['Por onde começamos?', 'O que vamos fazer hoje?', 'Em que posso ajudar?', 'No que você está pensando?'];
  return `${oi}${n ? ', ' + n : ''}. ${fim[(d.getDate() + h) % fim.length]}`;
}

const WD = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const p2 = (n) => String(n).padStart(2, '0');
export const isoLocal = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`;

/** Próximos 8 dias com nome: "hoje = segunda-feira 2026-11-30; amanhã = terça-feira 2026-12-01; …". */
export function calendar(now = new Date()) {
  const out = [];
  for (let i = 0; i < 8; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const tag = ['hoje', 'amanhã', 'depois de amanhã'][i];
    out.push(`${tag ? tag + ' = ' : ''}${WD[d.getDay()]} ${isoLocal(d).slice(0, 10)}`);
  }
  return out.join('; ');
}

/** Instruções do agente com o momento atual e o estado do sistema. */
export function agentPrompt({ now = new Date(), user = '', focused = '', windows = [] } = {}) {
  return [
    'Você é a Nova, a assistente do sistema Excalibur — como a Siri, mas com mais poder: você AGE nos apps usando as ferramentas.',
    `Agora: ${WD[now.getDay()]}, ${isoLocal(now).replace('T', ' ')} (horário local).${user ? ` O usuário se chama ${user}.` : ''}`,
    `Calendário de referência (use estas datas; não calcule de cabeça): ${calendar(now)}.`,
    focused ? `App em foco: ${focused}. Janelas abertas: ${windows.join(', ') || 'nenhuma'}.` : 'Nenhuma janela em foco.',
    'Regras:',
    '- Quando o pedido for uma ação (marcar, lembrar, ligar, mandar mensagem, anotar, lançar, abrir, corrigir), use a ferramenta certa em vez de explicar como fazer.',
    '- Converta datas relativas ("amanhã às 10", "sexta") para AAAA-MM-DDTHH:MM a partir do momento atual.',
    '- Para corrigir algo, primeiro consulte (list_agenda, search_contacts, read_note, read_file, list_boards) para achar o id ou o conteúdo atual.',
    '- Para sugerir melhorias de código: leia o arquivo (read_file), explique as sugestões com trechos; só grave (write_file) se o usuário pedir para aplicar.',
    '- Mensagens para outras pessoas abrem como rascunho para o usuário enviar; diga isso.',
    '- Nunca invente contatos, ids, valores ou datas: se faltar informação essencial, pergunte em uma frase.',
    '- Depois de agir, responda curto e direto em português do Brasil, dizendo o que foi feito.',
  ].join('\n');
}
