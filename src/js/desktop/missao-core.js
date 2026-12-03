// Visão geral das janelas e mesas (decisão #57) — funções puras, testadas em tests/js/missao-core.test.js.

/**
 * Distribui janelas (cada uma { w, h }) numa área W×H sem sobrepor, mantendo a proporção de cada uma, como o
 * Mission Control: escolhe o número de colunas que deixa as miniaturas maiores. Devolve [{ x, y, escala }] na mesma
 * ordem (x, y = canto superior esquerdo da miniatura dentro da área; nunca amplia: escala ≤ 1).
 */
export function grade(janelas, W, H, folga = 24) {
  const n = janelas.length;
  if (!n || W <= 0 || H <= 0) return [];
  let melhor = null;
  for (let cols = 1; cols <= n; cols++) {
    const linhas = Math.ceil(n / cols);
    const cw = (W - folga * (cols + 1)) / cols, ch = (H - folga * (linhas + 1)) / linhas;
    if (cw <= 0 || ch <= 0) continue;
    const escalas = janelas.map((j) => Math.min(1, cw / j.w, ch / j.h));
    const area = escalas.reduce((s, e, i) => s + e * e * janelas[i].w * janelas[i].h, 0);
    if (!melhor || area > melhor.area) melhor = { cols, linhas, cw, ch, escalas, area };
  }
  if (!melhor) return janelas.map(() => ({ x: 0, y: 0, escala: 0.1 }));
  const { cols, linhas, cw, ch, escalas } = melhor;
  // centraliza a grade inteira na vertical e cada linha (possivelmente incompleta) na horizontal
  const top0 = (H - (linhas * ch + (linhas - 1) * folga)) / 2;
  return janelas.map((j, i) => {
    const l = Math.floor(i / cols), c = i % cols;
    const naLinha = Math.min(cols, n - l * cols);
    const left0 = (W - (naLinha * cw + (naLinha - 1) * folga)) / 2;
    const e = escalas[i];
    return { x: left0 + c * (cw + folga) + (cw - j.w * e) / 2, y: top0 + l * (ch + folga) + (ch - j.h * e) / 2, escala: e };
  });
}

/** Mesa vizinha (sem dar a volta), como no macOS. */
export function vizinha(lista, atual, passo) {
  const i = lista.indexOf(atual);
  if (i < 0) return lista[0];
  return lista[Math.max(0, Math.min(lista.length - 1, i + passo))];
}

/** Para onde vão as janelas de uma mesa removida: a anterior, ou a seguinte se era a primeira. */
export function destinoAoRemover(lista, removida) {
  const i = lista.indexOf(removida);
  if (i < 0 || lista.length < 2) return null;
  return i > 0 ? lista[i - 1] : lista[1];
}

/** Atalho de teclado → ação. Ctrl+Option (⌃⌥) porque ⌃↑ e ⌃←/→ o macOS captura antes do app. */
export function atalho(e) {
  if (!e.ctrlKey || !e.altKey || e.metaKey) return null;
  if (e.key === 'ArrowUp') return { acao: 'visao' };
  if (e.key === 'ArrowDown') return { acao: 'sair' };
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') return { acao: e.shiftKey ? 'mover' : 'ir', passo: e.key === 'ArrowLeft' ? -1 : 1 };
  const d = /^Digit([1-9])$/.exec(e.code || '');
  if (d) return { acao: 'numero', n: Number(d[1]) };
  return null;
}
