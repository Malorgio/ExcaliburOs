// Partes puras da Dock (testadas com node --test).

/** Lista da Dock com `id` junto de `target` (antes, ou depois se `after`); sem alvo na lista, vai para o fim. */
export function placed(list, id, target, after = false) {
  const out = list.filter((a) => a !== id);
  const i = target ? out.indexOf(target) : -1;
  out.splice(i < 0 ? out.length : i + (after ? 1 : 0), 0, id);
  return out;
}
