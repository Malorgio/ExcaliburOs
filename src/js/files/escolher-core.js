// Contas do seletor de arquivos do Acervo (decisão #226), sem tela; testadas em tests/js/escolher-core.test.mjs.
import { extDe } from './recentes.js';

/** Extensões aceitas pelos filtros de quem chamou ([{ name, extensions }]); null = qualquer arquivo. */
export function extensoes(filtros) {
  const l = (filtros || []).flatMap((f) => f?.extensions || []).map((e) => e.toLowerCase());
  return l.length && !l.includes('*') ? new Set(l) : null;
}
/** Dá para escolher este item? Pasta só quando se pede uma pasta. */
export const serve = (item, { exts = null, pasta = false } = {}) => (pasta ? item.is_dir : !item.is_dir && (!exts || exts.has(extDe(item.name))));

export function ordenar(itens, chave = 'name', sentido = 1) {
  const nome = (a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true, sensitivity: 'base' });
  return [...itens].sort((a, b) => b.is_dir - a.is_dir || sentido * (chave === 'modified' ? a.modified - b.modified : chave === 'size' ? a.size - b.size : nome(a, b)) || nome(a, b));
}
/** Digitar um nome leva ao primeiro que começa com ele, procurando a partir de `de` e dando a volta. */
export function acharPorLetra(itens, letras, de = 0) {
  const q = limpo(letras), n = itens.length;
  for (let k = 0; k < n; k++) { const i = (de + k) % n; if (limpo(itens[i].name).startsWith(q)) return i; }
  return -1;
}
const limpo = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Índice depois de uma seta. Na grade, cima e baixo pulam uma linha (`colunas`). */
export function andar(i, n, tecla, colunas = 1) {
  if (!n) return -1;
  if (i < 0) return tecla === 'ArrowUp' || tecla === 'ArrowLeft' || tecla === 'End' ? n - 1 : 0;
  const d = { ArrowDown: colunas, ArrowUp: -colunas, ArrowRight: colunas > 1 ? 1 : 0, ArrowLeft: colunas > 1 ? -1 : 0 }[tecla];
  if (tecla === 'Home') return 0;
  if (tecla === 'End') return n - 1;
  const j = i + (d || 0);
  return j < 0 || j >= n ? i : j;
}
/** Pastas do caminho, a partir da pasta pessoal: [{ nome, path }]. */
export function trilha(path, casa) {
  const raiz = [casa, '/private' + casa].find((h) => casa && (path === h || path.startsWith(h + '/')));
  if (!raiz) return [{ nome: path.split('/').filter(Boolean).pop() || '/', path }];
  return [{ nome: 'Início', path: raiz }, ...path.slice(raiz.length).split('/').filter(Boolean).map((nome, i, l) => ({ nome, path: raiz + '/' + l.slice(0, i + 1).join('/') }))];
}
