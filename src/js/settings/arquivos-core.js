// Núcleo puro de Ajustes › Arquivos (decisões #241 e #243), testado em tests/js/arquivos-core.test.mjs.

/** `~` no lugar da pasta pessoal, para mostrar. */
export const curto = (p) => String(p || '').replace(/^(\/Users|\/home)\/[^/]+/, '~');

/** Nome da pasta do Mac sem o sufixo que a distingue fora do grupo "Do Mac". */
export const semSufixo = (n) => String(n || '').replace(/ do Mac$/, '');

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * Troca caminhos dentro de um texto guardado (um caminho solto, um JSON ou uma chave). Vale o par mais específico, só
 * quando o caminho acaba ali ou continua numa subpasta: `/a/Excalibur` não casa com `/a/Excalibur-Dropbox`.
 */
export function trocarCaminhos(texto, pares) {
  const js = (p) => JSON.stringify(p).slice(1, -1); // dentro de JSON, aspas e barras invertidas vêm escapadas
  const mapa = new Map(pares.flatMap(({ de, para }) => [[de, para], [js(de), js(para)]]));
  if (!mapa.size) return texto;
  const r = new RegExp(`(?:${[...mapa.keys()].sort((a, b) => b.length - a.length).map(esc).join('|')})(?=/|"|$)`, 'g');
  return texto.replace(r, (m) => mapa.get(m));
}

/** Aplica `trocarCaminhos` às chaves e aos valores de um armazenamento. Devolve quantas entradas mudaram. */
export function trocarNoArmazenamento(st, pares) {
  let n = 0;
  for (const k of Array.from({ length: st.length }, (_, i) => st.key(i))) {
    const v = st.getItem(k), nk = trocarCaminhos(k, pares), nv = trocarCaminhos(v, pares);
    if (nk === k && nv === v) continue;
    if (nk !== k) st.removeItem(k);
    st.setItem(nk, nv); n++;
  }
  return n;
}
