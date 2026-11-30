// Funções puras das Utilidades do Merlim (testadas com node --test).

/** Primeira linha útil do texto, encurtada (para a lista do histórico e dos trechos). */
export function clipPreview(text, max = 200) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

/** 93784 s → "1 dia, 2 h" ; 3700 → "1 h 1 min" ; 120 → "2 min". */
export function fmtUptime(secs) {
  const s = Math.max(0, Math.floor(secs || 0));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d) return `${d} dia${d > 1 ? 's' : ''}, ${h} h`;
  if (h) return `${h} h ${m} min`;
  return `${m} min`;
}

export const sumSizes = (items) => items.reduce((a, x) => a + (x.size || 0), 0);

/** Filtro da lista do Homebrew: texto + "todos" | "desatualizados" | "formulas" | "casks". */
export function filterPkgs(pkgs, q, mode) {
  const t = String(q || '').trim().toLowerCase();
  return pkgs.filter((p) => (!t || p.name.toLowerCase().includes(t))
    && (mode === 'desatualizados' ? !!p.latest : mode === 'formulas' ? !p.cask : mode === 'casks' ? p.cask : true));
}
