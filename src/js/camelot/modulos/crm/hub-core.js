// Funções puras do Hub (CRM), testadas com node --test. As chaves batem com as listas fixas de hub.rs.

export const STAGES = [
  ['prospeccao', 'Prospecção', 10],
  ['qualificacao', 'Qualificação', 20],
  ['proposta', 'Proposta', 65],
  ['negociacao', 'Negociação', 80],
  ['ganha', 'Ganha', 100],
  ['perdida', 'Perdida', 0],
];
export const STAGE_LABEL = Object.fromEntries(STAGES.map(([k, n]) => [k, n]));
export const stageProbability = (k) => STAGES.find((s) => s[0] === k)?.[2] ?? null;
export const isClosed = (k) => k === 'ganha' || k === 'perdida';
/** Etapa vizinha (dir = −1 ou +1) para mover pelo teclado; null nas pontas. */
export const neighborStage = (k, dir) => STAGES[STAGES.findIndex((s) => s[0] === k) + dir]?.[0] ?? null;

export const ACCOUNT_KINDS = { cliente: 'Cliente', prospect: 'Prospect', parceiro: 'Parceiro', fornecedor: 'Fornecedor', outro: 'Outro' };
export const LEAD_STATUS = { novo: 'Novo', contato: 'Em contato', qualificado: 'Qualificado', descartado: 'Descartado', convertido: 'Convertido' };
export const LEAD_SOURCES = { site: 'Site', indicacao: 'Indicação', evento: 'Evento', telefone: 'Telefone', email: 'E-mail', redes: 'Redes sociais', outro: 'Outro' };
export const ACTIVITY_KINDS = { tarefa: 'Tarefa', ligacao: 'Ligação', reuniao: 'Reunião', nota: 'Nota', email: 'E-mail' };

/** O que a atividade vira na Agenda (igual a mirror_kind de hub.rs): 'evento', 'lembrete' ou null. */
export function agendaMirror(a) {
  if (a.in_agenda === false || !a.due || a.kind === 'email' || a.kind === 'nota') return null;
  return (a.kind === 'reuniao' || a.kind === 'ligacao') && a.due.includes('T') ? 'evento' : 'lembrete';
}
export const PARENT_LABEL = { conta: 'Conta', contato: 'Contato', lead: 'Lead', oportunidade: 'Oportunidade' };

export const isOpenLead = (l) => l.status === 'novo' || l.status === 'contato' || l.status === 'qualificado';

/** Oportunidades em aberto: quantidade, soma e previsão ponderada (mesmo arredondamento de hub.rs). */
export function forecast(opps) {
  const open = opps.filter((o) => !isClosed(o.stage));
  return {
    count: open.length,
    total: open.reduce((s, o) => s + o.amount, 0),
    weighted: open.reduce((s, o) => s + Math.floor((o.amount * o.probability + 50) / 100), 0),
  };
}

const pad = (n) => String(n).padStart(2, '0');
export const ymdOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ymdhmOf = (d) => `${ymdOf(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Ganhas no mês `ym` (AAAA-MM, hora local), pela data em que foram marcadas como ganhas. */
export function wonIn(opps, ym) {
  const won = opps.filter((o) => o.stage === 'ganha' && o.closed && ymdOf(new Date(o.closed * 1000)).startsWith(ym));
  return { count: won.length, total: won.reduce((s, o) => s + o.amount, 0) };
}

/** Quadro do funil: { etapa: { items, total } } na ordem das etapas. */
export function byStage(opps) {
  const out = Object.fromEntries(STAGES.map(([k]) => [k, { items: [], total: 0 }]));
  for (const o of opps) { const col = out[o.stage] || out.prospeccao; col.items.push(o); col.total += o.amount; }
  return out;
}

/** Situação da atividade em relação a `now`: feita, atrasada, hoje, proxima ou sem-prazo. */
export function activityState(a, now = new Date()) {
  if (a.done) return 'feita';
  if (!a.due) return 'sem-prazo';
  const today = ymdOf(now);
  const late = a.due.includes('T') ? a.due < ymdhmOf(now) : a.due < today;
  if (late) return 'atrasada';
  return a.due.slice(0, 10) === today ? 'hoje' : 'proxima';
}
export const ACTIVITY_STATE = { feita: 'Feita', atrasada: 'Atrasada', hoje: 'Hoje', proxima: 'Próxima', 'sem-prazo': 'Sem prazo' };

/** "2026-12-01" → "01/12/2026"; "2026-12-01T09:30" → "01/12/2026 09:30". */
export function fmtDue(due) {
  if (!due) return '';
  const [d, t] = due.split('T');
  return d.split('-').reverse().join('/') + (t ? ' ' + t : '');
}

/** Texto sem acento e em minúsculas, para busca. */
export const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Filtra `list` pelos campos dados; todos os termos da busca precisam aparecer em algum campo. */
export function search(list, q, fields) {
  const terms = fold(q).split(/\s+/).filter(Boolean);
  if (!terms.length) return list;
  return list.filter((x) => { const hay = fields.map((f) => fold(typeof f === 'function' ? f(x) : x[f])).join(' '); return terms.every((t) => hay.includes(t)); });
}

/**
 * CSV (RFC 4180, separador ";" como o Excel em pt-BR). Células que começam com = + − @ ou tab/CR ganham um apóstrofo
 * na frente: sem isso uma planilha executaria a fórmula ao abrir (injeção de CSV).
 */
export function toCsv(rows) {
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
}

export function contactsCsv(contacts, accounts) {
  const acc = new Map(accounts.map((a) => [a.id, a.name]));
  return toCsv([['Nome', 'Cargo', 'Conta', 'E-mail', 'Telefone', 'Observações'],
    ...contacts.map((c) => [c.name, c.role, acc.get(c.account) || '', c.email, c.phone, c.notes])]);
}

/** CPF/CNPJ só com dígitos → com máscara (mesma regra do Operador). */
export function fmtDoc(d) {
  const s = String(d || '').replace(/\D/g, '');
  if (s.length === 11) return s.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (s.length === 14) return s.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  return s;
}

/** Iniciais para o avatar ("Ana Beatriz Souza" → "AS"). */
export function initials(name) {
  const p = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!p.length) return '?';
  return ((p[0][0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
}

// ---------- e-mail pelo Courier

/** Rascunho para o Courier: destinatário, saudação com o primeiro nome e o vínculo para registrar o envio no Hub. */
export function emailDraft({ to, name = '', subject = '', kind, id }) {
  const first = String(name).trim().split(/\s+/)[0] || '';
  return { to: String(to || '').trim(), subject, body: first ? `Olá, ${first},\n\n` : '', hub: { kind, id } };
}

// ---------- importar CSV

/**
 * CSV → { sep, rows, lines } (RFC 4180: aspas, "" dentro de aspas, quebra de linha dentro de aspas).
 * O separador é o que mais aparece fora de aspas na 1ª linha, entre ; , e tab. `lines[i]` = linha física onde o registro começa.
 */
export function parseCsv(text) {
  const t = String(text ?? '').replace(/^﻿/, '');
  const count = { ';': 0, ',': 0, '\t': 0 };
  for (let i = 0, q = false; i < t.length && (q || (t[i] !== '\n' && t[i] !== '\r')); i++) {
    if (t[i] === '"') q = !q; else if (!q && t[i] in count) count[t[i]]++;
  }
  const sep = Object.entries(count).sort((a, b) => b[1] - a[1])[0][1] ? Object.entries(count).sort((a, b) => b[1] - a[1])[0][0] : ';';
  const rows = [], lines = [];
  let row = [], cell = '', q = false, line = 1, start = 1;
  const endRow = () => { row.push(cell); cell = ''; if (row.some((c) => c.trim())) { rows.push(row); lines.push(start); } row = []; };
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else { if (ch === '\n') line++; cell += ch; }
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\r' || ch === '\n') { if (ch === '\r' && t[i + 1] === '\n') i++; endRow(); line++; start = line; }
    else cell += ch;
  }
  if (cell !== '' || row.length) endRow();
  return { sep, rows, lines };
}

export const IMPORT_FIELDS = {
  contatos: [['name', 'Nome'], ['company', 'Conta (empresa)'], ['role', 'Cargo'], ['email', 'E-mail'], ['phone', 'Telefone'], ['notes', 'Observações']],
  leads: [['name', 'Nome'], ['company', 'Empresa'], ['email', 'E-mail'], ['phone', 'Telefone'], ['source', 'Origem'], ['notes', 'Observações']],
};
const ALIASES = {
  name: ['nome', 'name', 'nome completo', 'full name', 'contato', 'pessoa'],
  company: ['empresa', 'conta', 'company', 'organizacao', 'organization', 'razao social', 'account', 'account name'],
  role: ['cargo', 'role', 'title', 'funcao', 'job title'],
  email: ['e-mail', 'email', 'mail', 'e mail', 'email address', 'endereco de e-mail'],
  phone: ['telefone', 'phone', 'celular', 'fone', 'whatsapp', 'mobile', 'tel', 'phone number'],
  notes: ['observacoes', 'observacao', 'notas', 'notes', 'obs', 'descricao', 'description'],
  source: ['origem', 'source', 'fonte', 'canal', 'lead source'],
};

/** Coluna de cada campo pelo nome do cabeçalho (sem acento/maiúsculas); -1 = não importar. Uma coluna serve a um campo só. */
export function guessMapping(headers, target = 'contatos') {
  const h = headers.map((x) => fold(x).trim());
  const used = new Set(), out = {};
  for (const [f] of IMPORT_FIELDS[target]) {
    let i = h.findIndex((x, k) => !used.has(k) && ALIASES[f].includes(x));
    if (i < 0) i = h.findIndex((x, k) => !used.has(k) && x && ALIASES[f].some((a) => a.length > 3 && x.includes(a)));
    out[f] = i;
    if (i >= 0) used.add(i);
  }
  return out;
}

/** Texto da origem ("Indicação", "evento"…) → chave do Hub; o resto vira "outro". */
export function sourceKey(v) {
  const x = fold(v).trim();
  if (!x) return 'outro';
  for (const [k, n] of Object.entries(LEAD_SOURCES)) if (x === k || x === fold(n)) return k;
  if (/indica/.test(x)) return 'indicacao';
  if (/site|web|formul/.test(x)) return 'site';
  if (/instagram|facebook|linkedin|rede|social/.test(x)) return 'redes';
  return 'outro';
}

/** Desfaz a proteção contra fórmula que o próprio Hub põe ao exportar ('=… → =…). */
export const unguard = (s) => (/^'[=+\-@\t\r]/.test(s) ? s.slice(1) : s);

/** Linhas para hub_import: pula o cabeçalho, aplica o mapeamento e guarda a linha física (para a mensagem de erro). */
export function buildImportRows(parsed, mapping, target = 'contatos') {
  const out = [];
  for (let r = 1; r < parsed.rows.length; r++) {
    const row = parsed.rows[r];
    const get = (f) => (mapping[f] >= 0 ? unguard(String(row[mapping[f]] ?? '').trim()) : '');
    const item = { line: parsed.lines[r], name: get('name'), company: get('company'), role: get('role'), email: get('email'), phone: get('phone'), notes: get('notes'), source: '' };
    if (target === 'leads') item.source = sourceKey(get('source'));
    out.push(item);
  }
  return out;
}
