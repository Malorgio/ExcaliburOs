// Funções puras do Fluxo (sem DOM), testadas com node --test.

/** Posição de inserção pela altura do ponteiro sobre os centros verticais dos cartões da coluna. */
export function dropIndex(mids, y) {
  const i = mids.findIndex((m) => y < m);
  return i === -1 ? mids.length : i;
}

/** "AAAA-MM-DD" ou "AAAA-MM-DDTHH:MM" → Date local (data sem hora = fim do dia, como no Trello: vence às 23:59). */
export function parseDue(s) {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(s);
  if (!m) return null;
  return m[4] != null ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : new Date(+m[1], +m[2] - 1, +m[3], 23, 59);
}

/** Estado do selo de entrega: 'complete' (verde), 'overdue' (vermelho), 'soon' (amarelo, < 24 h), '' (neutro). */
export function dueState(due, done, now = new Date()) {
  const d = parseDue(due);
  if (!d) return '';
  if (done) return 'complete';
  const ms = d - now;
  if (ms < 0) return 'overdue';
  return ms < 24 * 3600 * 1000 ? 'soon' : '';
}

const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** "2026-12-31T18:00" → "31 de dez, 18:00"; ano só quando não é o ano corrente. */
export function fmtDue(s, now = new Date()) {
  const d = parseDue(s);
  if (!d) return '';
  let out = `${d.getDate()} de ${MES[d.getMonth()]}`;
  if (d.getFullYear() !== now.getFullYear()) out += ` de ${d.getFullYear()}`;
  if (s.includes('T')) out += `, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return out;
}

/** Iniciais do membro (avatar): "Ana Maria Souza" → "AS". */
export const initials = (name) => {
  const p = String(name || '').trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() || '?';
};

/**
 * Filtro de cartões (menu "Filtro" do Trello). f = { text, labels: Set|Array, members: Set|Array, noLabels, noMembers,
 * due: '' | 'none' | 'overdue' | 'soon' | 'complete' | 'week' }. Critérios diferentes se somam (E); dentro de etiquetas/membros, OU.
 */
export function matchCard(card, f, now = new Date()) {
  if (!f) return true;
  const text = (f.text || '').trim().toLowerCase();
  if (text && !(`${card.title}\n${card.notes || ''}`.toLowerCase().includes(text))) return false;
  const labels = [...(f.labels || [])], members = [...(f.members || [])];
  if ((labels.length || f.noLabels) && !((f.noLabels && !card.labels.length) || labels.some((l) => card.labels.includes(l)))) return false;
  if ((members.length || f.noMembers) && !((f.noMembers && !card.members.length) || members.some((m) => card.members.includes(m)))) return false;
  if (f.due) {
    const st = dueState(card.due, card.done, now), d = parseDue(card.due);
    if (f.due === 'none' && card.due) return false;
    if (f.due === 'overdue' && st !== 'overdue') return false;
    if (f.due === 'soon' && st !== 'soon') return false;
    if (f.due === 'complete' && st !== 'complete') return false;
    if (f.due === 'week' && !(d && !card.done && d - now >= 0 && d - now < 7 * 86400000)) return false;
  }
  return true;
}

export const filterActive = (f) => !!(f && ((f.text || '').trim() || [...(f.labels || [])].length || [...(f.members || [])].length || f.noLabels || f.noMembers || f.due));

/** Progresso de checklist em % inteiro (Trello mostra 0% com lista vazia). */
export const progress = (items) => (items.length ? Math.round((items.filter((i) => i.done).length / items.length) * 100) : 0);

/** Tempo relativo em pt-BR para a atividade ("agora mesmo", "há 5 minutos", "ontem às 14:02", "3 de dez às 09:10"). */
export function since(ts, now = Date.now()) {
  const s = Math.floor(now / 1000) - ts;
  if (s < 60) return 'agora mesmo';
  if (s < 3600) { const m = Math.floor(s / 60); return `há ${m} minuto${m > 1 ? 's' : ''}`; }
  if (s < 86400 && new Date(ts * 1000).getDate() === new Date(now).getDate()) { const h = Math.floor(s / 3600); return `há ${h} hora${h > 1 ? 's' : ''}`; }
  const d = new Date(ts * 1000), hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const y = new Date(now); y.setDate(y.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `ontem às ${hm}`;
  return `${d.getDate()} de ${MES[d.getMonth()]}${d.getFullYear() !== new Date(now).getFullYear() ? ` de ${d.getFullYear()}` : ''} às ${hm}`;
}

const FUNDO_IMG = /^img:([a-z]{1,24})$/;
/**
 * Fundo do quadro → { cls, url }: cor da paleta vira classe `fx-c-<cor>`; `img:<nome>` vira a imagem da galeria local
 * (`assets/wallpapers/<nome>.svg`, só letras minúsculas — o Rust também valida a lista). Vazio = fundo padrão.
 */
export function fundo(bg) {
  const m = FUNDO_IMG.exec(bg || '');
  if (m) return { cls: 'fx-img', url: `assets/wallpapers/${m[1]}.svg` };
  return /^[a-z]{1,16}$/.test(bg || '') ? { cls: 'fx-c-' + bg, url: '' } : { cls: '', url: '' };
}

// ---------- quadro compartilhado (decisão #233)
const nomes = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}`);

/** Quem está com o quadro, em uma frase. `pessoas` = [{ name, me, online, viewing }] (fluxo_share_people). */
export function resumoPessoas(pessoas) {
  const outros = (pessoas || []).filter((p) => !p.me);
  if (!outros.length) return 'Só você está no servidor por enquanto.';
  const vendo = outros.filter((p) => p.viewing).map((p) => p.name);
  if (vendo.length > 3) return `${vendo.length} pessoas estão vendo agora.`;
  if (vendo.length) return `${nomes(vendo)} ${vendo.length > 1 ? 'estão' : 'está'} vendo agora.`;
  const on = outros.filter((p) => p.online).length;
  return on ? `${on} ${on > 1 ? 'pessoas' : 'pessoa'} online, ninguém mais vendo este quadro.` : 'Ninguém mais online agora.';
}

/** Situação de uma pessoa na lista do quadro compartilhado. */
export const situacao = (p) => (p.me ? 'você' : p.viewing ? 'vendo agora' : p.online ? 'online' : '');

/** Estado da sincronização: { tipo: 'ligada' | 'cofre' | 'parada', texto }. `rede` = { active, erro }. */
export function estadoSinc(rede) {
  if (rede?.active) return { tipo: 'ligada', texto: 'As mudanças vão direto para quem está na mesma rede. Sem ninguém por perto, ficam guardadas e seguem depois.' };
  if (/cofre/i.test(rede?.erro || '')) return { tipo: 'cofre', texto: 'O Cofre está bloqueado. Você pode editar; as mudanças seguem quando ele for desbloqueado.' };
  return { tipo: 'parada', texto: 'Sem rede agora. Você pode editar; as mudanças seguem quando ela voltar.' };
}

/** Quadros de outras pessoas que apareceram entre duas leituras da lista. */
export function chegaram(antes, depois) {
  const tinha = new Set((antes || []).map((b) => b.share?.id).filter(Boolean));
  return (depois || []).filter((b) => b.share && !b.share.mine && !tinha.has(b.share.id));
}

/** Texto da confirmação para parar de compartilhar (ou sair) e para excluir o quadro. */
export function avisoFim(share, excluir = false) {
  if (!share) return '';
  if (share.mine) return `Ele deixa de ser compartilhado com ${share.server_name}. Quem já recebeu fica com uma cópia própria.`;
  return excluir ? `Você sai do quadro de ${share.owner_name}. Para as outras pessoas ele continua.`
    : 'Uma cópia fica neste computador e não recebe mais mudanças. Para voltar, o quadro precisa ser compartilhado de novo.';
}
