// Grafo da nota aberta (decisão #239): a parte sem DOM, testada em tests/js/grafo-nota.test.mjs.
export const TIPOS = [
  ['nota', 'Notas'], ['pessoa', 'Pessoas'], ['evento', 'Agenda'], ['lembrete', 'Lembretes'], ['cartao', 'Fluxo'], ['arquivo', 'Arquivos'],
];

/** Junta os itens por tipo, na ordem de TIPOS, sem os vazios. `mais` traz quantos ficaram de fora. */
export function agrupar(itens, mais = {}) {
  return TIPOS.map(([tipo, nome]) => ({ tipo, nome, itens: itens.filter((i) => i.tipo === tipo), mais: mais[tipo] || 0 })).filter((g) => g.itens.length);
}

/** Divide os grupos entre esquerda e direita do centro com alturas parecidas: cada um vai para o lado mais curto. */
export function dividir(grupos) {
  const lados = [[], []], alt = [0, 0];
  for (const g of grupos) { const k = alt[1] < alt[0] ? 1 : 0; lados[k].push(g); alt[k] += g.itens.length + 1; }
  return lados;
}

/** Curva do centro até a borda do item, saindo e chegando na horizontal. */
export const curva = (x1, y1, x2, y2) => { const m = (x1 + x2) / 2; return `M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}`; };

const D = { day: 'numeric', month: 'short' };
/** Segunda linha do item: a data em português (com ano se não for o atual) ou o que o Rust mandou. */
export function detalhe(i, agora = new Date()) {
  if ((i.tipo !== 'evento' && i.tipo !== 'lembrete') || !i.detalhe) return i.detalhe || '';
  const dia = i.detalhe.length <= 10, d = new Date(dia ? i.detalhe + 'T12:00' : i.detalhe);
  if (Number.isNaN(+d)) return '';
  const ano = d.getFullYear() !== agora.getFullYear() ? { year: 'numeric' } : {};
  return d.toLocaleDateString('pt-BR', { ...D, ...ano }) + (dia ? '' : ', ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
}
