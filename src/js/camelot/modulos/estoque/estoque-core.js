// Camelot › Estoque e Compras: partes puras (testadas em tests/js/estoque-core.test.mjs). Decisão #145.
// O cálculo de saldo e custo médio mora no Rust (estoque.rs); aqui só o que a tela mostra e filtra.

export const TIPO_MOV = { entrada: 'Entrada', saida: 'Saída', ajuste: 'Inventário', compra: 'Compra', estorno: 'Estorno' };
export const STATUS_COMPRA = { rascunho: 'Rascunho', pedido: 'Pedido', recebida: 'Recebida', cancelada: 'Cancelada' };
/** classe do .op-chip de cada situação (cores do operador.css) */
export const CHIP_COMPRA = { rascunho: '', pedido: 'enviada', recebida: 'ok', cancelada: 'recusada' };

const fmt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });
export const fmtQtd = (q) => fmt.format(Number(q) || 0);

/** "2,5" / "2.5" / "1.000,5" → número; vazio ou inválido → null. */
export function parseQtd(s) {
  let t = String(s ?? '').trim().replace(/\s/g, '');
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : null;
}

/** 'sem' (zerado ou negativo), 'baixo' (no mínimo ou abaixo) ou 'ok'. */
export function situacao(s) {
  if (s.qty <= 0) return 'sem';
  if (s.min > 0 && s.qty <= s.min) return 'baixo';
  return 'ok';
}

const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Abas: todos, baixo (abaixo do mínimo ou zerado com mínimo definido), sem (zerado). Busca em nome e código. */
export function filtrarSaldos(lista, termo = '', aba = 'todos') {
  const t = semAcento(termo.trim());
  const naAba = { todos: () => true, baixo: (s) => situacao(s) === 'baixo' || (s.min > 0 && situacao(s) === 'sem'), sem: (s) => situacao(s) === 'sem' }[aba] || (() => true);
  return lista.filter((s) => naAba(s) && (!t || semAcento(s.name).includes(t) || semAcento(s.code).includes(t)));
}

/** Números do topo: produtos, valor total em estoque (centavos) e quantos pedem reposição. */
export function resumo(lista) {
  return {
    produtos: lista.length,
    valor: lista.reduce((v, s) => v + (s.value || 0), 0),
    repor: lista.filter((s) => s.min > 0 && s.qty <= s.min).length,
  };
}

export const linhaTotal = (l) => Math.round((Number(l.qty) || 0) * (Number(l.cost) || 0));
export const totalCompra = (lines) => lines.reduce((t, l) => t + linhaTotal(l), 0);

/**
 * Linhas de um pedido para repor o que está no mínimo ou abaixo: pede o bastante para chegar ao dobro do mínimo,
 * pelo último custo médio (ou zero, para preencher). Nada a repor → [].
 */
export function sugerirCompra(lista) {
  return lista.filter((s) => s.min > 0 && s.qty <= s.min).map((s) => ({
    item: s.item, description: s.name, unit: s.unit || 'un', cost: s.cost || 0,
    qty: Math.max(Math.round((s.min * 2 - Math.max(s.qty, 0)) * 1000) / 1000, s.min),
  }));
}

/** Filtro da lista de pedidos: abertos (rascunho e pedido), recebidos, cancelados ou todos. */
export function filtrarCompras(lista, aba = 'abertos') {
  const naAba = { abertos: (p) => p.status === 'rascunho' || p.status === 'pedido', recebidos: (p) => p.status === 'recebida', cancelados: (p) => p.status === 'cancelada' }[aba];
  return naAba ? lista.filter(naAba) : lista;
}
