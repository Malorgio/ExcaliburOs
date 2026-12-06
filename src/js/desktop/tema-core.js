// Tema (decisões #122 e #124) — regra pura, testada em tests/js/tema-core.test.mjs.

export const TEMAS = [['auto', 'Automático (segue o sistema)'], ['light', 'Claro'], ['hybrid', 'Híbrido (barras e colunas escuras)'], ['dark', 'Escuro']];

/**
 * O que a raiz recebe a partir dos ajustes. O híbrido é o tema claro com a Dock, a Albion e as colunas da esquerda
 * escuras: continua `data-theme="light"`, para todas as regras do tema claro valerem nas janelas.
 * @returns {{ tema: 'light'|'dark'|null, barras: boolean, laterais: boolean }} tema null = automático
 */
export function temaEfetivo(s = {}) {
  const hibrido = s.theme === 'hybrid';
  const tema = hibrido ? 'light' : s.theme === 'light' || s.theme === 'dark' ? s.theme : null;
  return { tema, barras: hibrido || !!s.bars_dark, laterais: hibrido };
}

/** Lado encolhido salvo por app (só o estado da tela; nada de dado pessoal). */
export const chaveLado = (app) => `excalibur.lado.${String(app).replace(/[^\w-]/g, '')}`;
