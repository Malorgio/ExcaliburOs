// Lógica pura do Modo Excalibur e do alternador de janelas (decisões #134 e #135); testada em tests/js/modo-core.test.mjs.

/** Ordem do alternador: a janela em foco primeiro, depois as outras da mais recente (z maior) para a mais antiga.
 *  As minimizadas vão ao fim, como no ⌘Tab do macOS (que também lista apps sem janela visível). */
export function ordemAlternar(janelas, focadaId = null) {
  const peso = (w) => (w.id === focadaId ? 2 : w.state === 'min' ? 0 : 1);
  return janelas.slice().sort((a, b) => peso(b) - peso(a) || (b.z || 0) - (a.z || 0));
}

/** Índice inicial ao abrir: a janela anterior (a segunda da lista), para que um toque rápido alterne entre as duas. */
export const inicial = (n) => (n > 1 ? 1 : 0);

/** Próximo índice, dando a volta nas pontas. */
export const passo = (i, n, dir) => (n ? (((i + dir) % n) + n) % n : 0);

/** Tecla do alternador: { abre|avanca|volta|confirma|cancela } ou null.
 *  `mod` diz se a tecla que segura o alternador (⌘ no Mac, Alt nos outros; no Mac o Alt também vale) está apertada. */
export function teclaAlternador(e, { mac = true, aberto = false } = {}) {
  const mod = e.altKey || (mac && e.metaKey);
  if (e.key === 'Tab' && mod && !e.ctrlKey) return aberto ? (e.shiftKey ? 'volta' : 'avanca') : (e.shiftKey ? 'abre-volta' : 'abre');
  if (!aberto) return null;
  if (e.key === 'Escape') return 'cancela';
  if (e.key === 'ArrowRight') return 'avanca';
  if (e.key === 'ArrowLeft') return 'volta';
  if (e.key === 'Enter') return 'confirma';
  return null;
}

/** Soltou a tecla que segura o alternador? Então a janela escolhida vem para a frente. */
export const soltouModificador = (e, mac = true) => e.key === 'Alt' || (mac && e.key === 'Meta');

/** Segurar Esc para sair: devolve a fração (0–1) já segurada; 1 = sair. */
export const fracaoSegurada = (inicio, agora, total = 2000) => (inicio == null ? 0 : Math.min(1, Math.max(0, (agora - inicio) / total)));
