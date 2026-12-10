// Tema (decisões #122 e #124) — regra pura, testada em tests/js/tema-core.test.mjs.

/** Sem "Automático (segue o sistema)" desde 2026-12-09 (decisão #180): ajustes antigos com 'auto' ficam no Claro. */
export const TEMAS = [['light', 'Claro'], ['hybrid', 'Híbrido (barras e colunas escuras)'], ['dark', 'Escuro']];

/**
 * O que a raiz recebe a partir dos ajustes. O híbrido é o tema claro com a Dock, a Albion e as colunas da esquerda
 * escuras: continua `data-theme="light"`, para todas as regras do tema claro valerem nas janelas.
 * @returns {{ tema: 'light'|'dark', barras: boolean, laterais: boolean }}
 */
export function temaEfetivo(s = {}) {
  const hibrido = s.theme === 'hybrid';
  const tema = s.theme === 'dark' ? 'dark' : 'light'; // 'auto' antigo e valores desconhecidos: Claro
  return { tema, barras: hibrido || !!s.bars_dark, laterais: hibrido };
}

/** Lado encolhido salvo por app (só o estado da tela; nada de dado pessoal). */
export const chaveLado = (app) => `excalibur.lado.${String(app).replace(/[^\w-]/g, '')}`;
