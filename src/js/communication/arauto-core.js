// Arauto: partes puras da tela (testadas em tests/js/arauto-core.test.mjs). Decisão #152.
// O motor fica em src-tauri/src/arauto.rs; aqui só formatação, menções e agrupamento das mensagens.

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Reações rápidas (o seletor mostra estas; qualquer emoji colado também vale). */
export const EMOJIS = ['👍', '❤️', '😂', '🎉', '👀', '🙏', '✅', '🔥', '😮', '😢', '👏', '💡'];

export const iniciais = (n) => {
  const p = String(n || '').trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() || '?';
};

/** Mesmo nome de canal que o Rust gera (prévia enquanto digita): minúsculas, hífen no lugar de espaço. */
export function nomeCanal(s) {
  let out = '';
  for (const ch of String(s || '').trim().replace(/^#+/, '').toLowerCase()) {
    if (/[\p{L}\p{N}_]/u.test(ch)) out += ch;
    else if ((ch === '-' || /\s/.test(ch)) && out && !out.endsWith('-')) out += '-';
  }
  return out.replace(/-+$/, '').slice(0, 80);
}

/** Nome da mensagem direta: os outros participantes; só eu = anotações. */
export function nomeDm(canal, membros = [], meId = '') {
  const outros = (canal.members || []).filter((id) => id !== meId).map((id) => membros.find((m) => m.id === id)?.name || 'Alguém');
  return outros.length ? outros.join(', ') : 'Você (anotações)';
}

/**
 * Texto do campo → texto para enviar: `@Nome Completo` de um membro vira `<@id>` (nomes mais longos primeiro, para
 * "@Ana Lima" não virar "@Ana" + " Lima"). Só troca quando o nome termina numa fronteira (espaço, pontuação, fim).
 */
export function paraEnvio(texto, membros = []) {
  let t = String(texto || '');
  const lista = [...membros].filter((m) => m.name).sort((a, b) => b.name.length - a.name.length);
  for (const m of lista) {
    const nome = m.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`(^|[\\s(])@${nome}(?=$|[\\s.,;:!?)])`, 'giu'), (_, antes) => `${antes}<@${m.id}>`);
  }
  return t;
}

/** O contrário, para editar: `<@id>` vira `@Nome`. */
export function paraEdicao(texto, membros = []) {
  return String(texto || '').replace(/<@([0-9a-f]{32})>/g, (x, id) => {
    const m = membros.find((p) => p.id === id);
    return m ? `@${m.name}` : x;
  });
}

/** No HTML já escapado do Markdown, `&lt;@id&gt;` vira a etiqueta da menção (o nome é escapado aqui). */
export function mencoesHtml(html, membros = [], meId = '') {
  return String(html).replace(/&lt;@([0-9a-f]{32})&gt;/g, (_, id) => {
    const m = membros.find((p) => p.id === id);
    return `<span class="ar-mencao${id === meId ? ' eu' : ''}">@${esc(m ? m.name : 'alguém')}</span>`;
  });
}

/** Sugestões de @menção para o que está sendo digitado antes do cursor. */
export function sugestoes(texto, cursor, membros = []) {
  const antes = String(texto || '').slice(0, cursor);
  const m = /(^|\s)@([\p{L}\p{N} ._-]{0,30})$/u.exec(antes);
  if (!m) return null;
  const termo = m[2];
  const t = semAcento(termo.trim());
  const lista = membros.filter((p) => semAcento(p.name).startsWith(t) || semAcento(p.name).split(/\s+/).some((w) => w.startsWith(t))).slice(0, 6);
  if (!lista.length || (termo.endsWith(' ') && !lista.some((p) => semAcento(p.name).startsWith(t + ' ')))) return null;
  return { inicio: cursor - termo.length - 1, lista };
}

const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const inicioDoDia = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };

/** "Hoje", "Ontem" ou "segunda-feira, 7 de dezembro" (com o ano quando não é o atual). */
export function rotuloDia(ts, agora = Date.now()) {
  const d = inicioDoDia(ts), h = inicioDoDia(agora);
  if (d === h) return 'Hoje';
  const ontem = new Date(h); ontem.setDate(ontem.getDate() - 1); // setDate, não 24 h: certo também na troca de horário de verão
  if (d === ontem.getTime()) return 'Ontem';
  const o = { weekday: 'long', day: 'numeric', month: 'long' };
  if (new Date(ts).getFullYear() !== new Date(agora).getFullYear()) o.year = 'numeric';
  return new Date(ts).toLocaleDateString('pt-BR', o);
}

export const hora = (ts) => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/**
 * Lista da conversa: separador por dia e mensagens; a mensagem do mesmo autor até 5 minutos depois da anterior vem
 * "compacta" (sem repetir nome e avatar), como no Slack. Mensagem com fio quebra o agrupamento da seguinte.
 */
export function agrupar(msgs = [], agora = Date.now()) {
  const out = [];
  let dia = null, ant = null;
  for (const m of msgs) {
    const d = inicioDoDia(m.ts);
    if (d !== dia) { out.push({ tipo: 'dia', rotulo: rotuloDia(m.ts, agora), chave: `dia-${d}` }); dia = d; ant = null; }
    const compacta = !!ant && ant.author === m.author && !ant.deleted && !m.deleted && !ant.replies && m.ts - ant.ts < 5 * 60_000;
    out.push({ tipo: 'msg', m, compacta, chave: m.id });
    ant = m;
  }
  return out;
}

/** Resumo do fio embaixo da mensagem. */
export function resumoFio(m, agora = Date.now()) {
  if (!m.replies) return '';
  const quando = m.last_reply ? (inicioDoDia(m.last_reply) === inicioDoDia(agora) ? `hoje às ${hora(m.last_reply)}` : rotuloDia(m.last_reply, agora).toLowerCase()) : '';
  return `${m.replies} ${m.replies === 1 ? 'resposta' : 'respostas'}${quando ? ` · última ${quando}` : ''}`;
}

/** Canais para a coluna: abertos (públicos e privados) e DMs separados; arquivados à parte. */
export function separarCanais(canais = []) {
  const abertos = canais.filter((c) => !c.archived);
  return {
    canais: abertos.filter((c) => c.kind !== 'dm').sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    dms: abertos.filter((c) => c.kind === 'dm'),
    arquivados: canais.filter((c) => c.archived && c.kind !== 'dm'),
  };
}
