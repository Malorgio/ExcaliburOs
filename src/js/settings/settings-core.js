// Núcleo puro dos Ajustes (sem DOM): busca rápida do menu lateral (decisão #154).

/** Minúsculas, sem acento e sem espaço nas pontas: "Notificações" e "notificacoes" viram a mesma coisa. */
export const normalizar = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/**
 * Seções que casam com a busca, na ordem do menu. Casa pelo nome da seção ou pelas palavras dela.
 * @param {string} q texto digitado
 * @param {Array<[string, string, ...unknown[]]>} secoes [chave, nome, …]
 * @param {Record<string, string>} palavras palavras extras por chave
 */
export function filtrarSecoes(q, secoes, palavras = {}) {
  const n = normalizar(q);
  if (!n) return secoes;
  return secoes.filter(([k, nome]) => normalizar(`${nome} ${palavras[k] || ''}`).includes(n));
}
