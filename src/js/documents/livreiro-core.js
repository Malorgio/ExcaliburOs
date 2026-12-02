// Funções puras da estante do Livreiro (sem DOM, sem Tauri): testadas em tests/js/livreiro-core.test.mjs.

/** Seções da Biblioteca na barra lateral (como no Kindle: Todos, Livros, Documentos…). */
export const SECOES = [
  { id: 'todos', nome: 'Todos', icone: 'todos' },
  { id: 'livros', nome: 'Livros', icone: 'livro' },
  { id: 'documentos', nome: 'Documentos', icone: 'documento' },
  { id: 'lendo', nome: 'Lendo agora', icone: 'lendo' },
  { id: 'concluidos', nome: 'Concluídos', icone: 'concluido' },
];

export const STATUS = [['todos', 'Todos'], ['lendo', 'Lendo'], ['novos', 'Não iniciados'], ['concluidos', 'Concluídos']];
export const ORDENS = [['recent', 'Lidos recentemente'], ['added', 'Adicionados recentemente'], ['title', 'Título'], ['author', 'Autor'], ['progress', 'Progresso']];

export const lendo = (b) => b.progress > 0 && b.progress < 0.99;
export const concluido = (b) => b.progress >= 0.99;

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Livro pertence à seção? (`c:<nome>` = coleção). */
export function naSecao(b, secao) {
  if (secao === 'livros') return b.format === 'epub';
  if (secao === 'documentos') return b.format === 'pdf';
  if (secao === 'lendo') return lendo(b);
  if (secao === 'concluidos') return concluido(b);
  if (secao?.startsWith('c:')) return b.collection === secao.slice(2);
  return true;
}

/** Filtra por seção, status e busca (título ou autor, sem diferenciar acentos). */
export function filtrar(livros, { secao = 'todos', status = 'todos', q = '' } = {}) {
  const busca = semAcento(q.trim());
  return livros.filter((b) => naSecao(b, secao)
    && (status === 'todos' || (status === 'lendo' && lendo(b)) || (status === 'novos' && b.progress === 0) || (status === 'concluidos' && concluido(b)))
    && (!busca || semAcento(`${b.title} ${b.author}`).includes(busca)));
}

/** Ordena uma cópia da lista. */
export function ordenar(livros, ordem) {
  const v = [...livros];
  const txt = (a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' });
  if (ordem === 'title') v.sort((a, b) => txt(a.title, b.title));
  else if (ordem === 'author') v.sort((a, b) => txt(a.author || '￿', b.author || '￿') || txt(a.title, b.title));
  else if (ordem === 'progress') v.sort((a, b) => b.progress - a.progress || txt(a.title, b.title));
  else if (ordem === 'added') v.sort((a, b) => b.added - a.added);
  else v.sort((a, b) => b.opened - a.opened || b.added - a.added);
  return v;
}

/** Contagens da barra lateral: por seção e por coleção (inclui coleções vazias). */
export function contagens(livros, colecoes = []) {
  const secoes = Object.fromEntries(SECOES.map((s) => [s.id, livros.filter((b) => naSecao(b, s.id)).length]));
  const cols = Object.fromEntries(colecoes.map((c) => [c, 0]));
  for (const b of livros) if (b.collection) cols[b.collection] = (cols[b.collection] || 0) + 1;
  return { secoes, colecoes: cols };
}

/** Último livro aberto e não concluído (cartão "Continuar lendo" no pé da barra lateral). */
export const continuar = (livros) => livros.filter((b) => b.opened && !concluido(b)).sort((a, b) => b.opened - a.opened)[0] || null;

/** Título do cabeçalho para a seção atual. */
export const tituloSecao = (secao) => (secao?.startsWith('c:') ? secao.slice(2) : secao === 'todos' ? 'Biblioteca' : SECOES.find((s) => s.id === secao)?.nome || 'Biblioteca');
