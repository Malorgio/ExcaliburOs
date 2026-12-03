// Elo — funções puras (testadas em tests/js/elo-core.test.mjs). Portadas de elo/apps/desktop/src/lib/format.ts.

export function quando(ts, agora = Date.now()) {
  const s = Math.max(0, Math.round((agora - ts) / 1000));
  if (s < 60) return 'agora';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const d = new Date(ts), hoje = new Date(agora);
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === hoje.toDateString()) return hora;
  if (new Date(agora - 86_400_000).toDateString() === d.toDateString()) return `ontem, ${hora}`;
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

export function duracao(s) {
  if (!s) return '';
  const m = Math.floor(s / 60), ss = s % 60;
  return m ? `${m} min${ss ? ` ${ss} s` : ''}` : `${ss} s`;
}

export const iniciais = (nome) => (nome || '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || '#';

export const contagem = (fim, agora = Date.now()) => {
  const s = Math.max(0, Math.ceil((fim - agora) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Mensagens → conversas (mais recente primeiro), cada uma com as mensagens em ordem cronológica. */
export function conversas(mensagens) {
  const m = new Map();
  for (const x of [...mensagens].sort((a, b) => a.ts - b.ts)) {
    if (!m.has(x.conversa)) m.set(x.conversa, []);
    m.get(x.conversa).push(x);
  }
  return [...m.entries()].map(([conversa, msgs]) => ({
    conversa, msgs,
    nome: msgs.find((x) => x.nome)?.nome || msgs.find((x) => x.de)?.de || 'Contato',
    ultima: msgs[msgs.length - 1],
  })).sort((a, b) => b.ultima.ts - a.ultima.ts);
}
