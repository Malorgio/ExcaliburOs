// Funções puras do Fluxo (sem DOM), testadas com node --test.

/** Posição de inserção pela altura do ponteiro sobre os centros verticais dos cartões da coluna. */
export function dropIndex(mids, y) {
  const i = mids.findIndex((m) => y < m);
  return i === -1 ? mids.length : i;
}
