// Funções puras da Tavola (testadas com node --test).

/** Endereço de chamada → o que abrir: chamada própria ("tavola:<id>") ou reunião de outro serviço. */
export function parseCallUrl(url) {
  const s = String(url || '').trim();
  const m = /^tavola:([a-z0-9-]{1,40})$/i.exec(s);
  if (m) return { kind: 'tavola', id: m[1] };
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const h = u.hostname.toLowerCase();
  const inDom = (d) => h === d || h.endsWith('.' + d);
  if (inDom('teams.microsoft.com') || inDom('teams.live.com') || inDom('teams.cloud.microsoft')) return { kind: 'external', provider: 'Microsoft Teams' };
  if (h === 'meet.google.com') return { kind: 'external', provider: 'Google Meet' };
  if (inDom('zoom.us') || inDom('zoom.com')) return { kind: 'external', provider: 'Zoom' };
  return null;
}

/** Servidores ICE a partir do ajuste "Servidor STUN" (vazio = nenhum: só a rede local/IPv6 direto). */
export function iceServers(stun) {
  const s = String(stun || '').trim();
  return /^stun:[a-z0-9.-]+(:\d{1,5})?$/i.test(s) ? [{ urls: s }] : [];
}

/**
 * Um sinal recebido deve ser tratado por esta chamada?
 * Ignora os próprios, os de outra chamada e os endereçados a outra pessoa.
 */
export function forMe(me, callId, from, sig) {
  return !!sig && from !== me && sig.call === callId && (!sig.to || sig.to === me);
}

/**
 * Colisão de ofertas (os dois ofereceram ao mesmo tempo): quem tem a npub "menor" cede
 * (descarta a própria oferta e responde à do outro). Mesma regra dos dois lados = sem impasse.
 */
export const yields = (me, other) => me < other;

/** Duração "m:ss" ou "h:mm:ss". */
export function fmtDuration(sec) {
  const s = Math.max(0, Math.floor(sec)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}
