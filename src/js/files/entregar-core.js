// O que cada app recebe quando um arquivo é solto nele ou escolhido em "Abrir com" (decisão #220). Só dados e funções
// puras; testado em tests/js/entregar-core.test.mjs. As ações ficam em entregar.js.
import { fileCategory } from './icons.js';

const ext = (n) => (/\.([^.]+)$/.exec(n || '')?.[1] || '').toLowerCase();
const cat = (...l) => (i) => !i.is_dir && l.includes(fileCategory(i));
const exts = (...l) => (i) => !i.is_dir && l.includes(ext(i.name));
const ou = (...fs) => (i) => fs.some((f) => f(i));
const arquivo = (i) => !i.is_dir;

/** id do app → { serve(item), verbo, abre } — `abre`: entra em "Abrir com" (os outros só recebem, sem abrir). */
export const RECEBE = {
  reader: { serve: ou(cat('pdf', 'html'), exts('png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp')), verbo: 'Abrir no Leitor', abre: true },
  library: { serve: exts('epub', 'pdf'), verbo: 'Adicionar ao Livreiro', abre: true },
  office: { serve: exts('docx', 'xlsx', 'xlsm', 'xls', 'ods', 'pptx', 'potx', 'ppt'), verbo: 'Abrir no Escritório', abre: true },
  studio: { serve: exts('svg', 'psd', 'pagina', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'), verbo: 'Abrir no Estúdio', abre: true },
  player: { serve: cat('audio', 'video'), verbo: 'Tocar no Taliesin', abre: true },
  editor: { serve: ou(cat('texto', 'markdown', 'codigo', 'html'), exts('csv', 'tsv')), verbo: 'Abrir no Editor de Texto', abre: true },
  code: { serve: ou((i) => i.is_dir, cat('texto', 'markdown', 'codigo', 'html'), exts('csv')), verbo: 'Abrir no Código', abre: true },
  git: { serve: (i) => i.is_dir, verbo: 'Abrir em Repositórios', abre: true },
  torrents: { serve: cat('torrent'), verbo: 'Baixar em Torrents', abre: true },
  chess: { serve: exts('pgn'), verbo: 'Abrir no Gambito', abre: true },
  ai: { serve: ou(cat('texto', 'markdown', 'codigo', 'html', 'pdf'), exts('csv')), verbo: 'Usar como contexto da Nova' },
  notes: { serve: cat('texto', 'markdown'), verbo: 'Criar uma nota com o conteúdo' },
  agenda: { serve: exts('ics'), verbo: 'Importar na Agenda' },
  expenses: { serve: exts('csv'), verbo: 'Importar no Controle' },
  mosaic: { serve: exts('png', 'jpg', 'jpeg', 'gif', 'webp'), verbo: 'Guardar no Mosaico' },
  typeface: { serve: (i) => i.is_dir, verbo: 'Adicionar pasta de fontes ao Typo' },
  mail: { serve: arquivo, verbo: 'Anexar a uma mensagem no Courier' },
  fluxo: { serve: arquivo, verbo: 'Criar um cartão no Fluxo' },
  cloud: { serve: arquivo, verbo: 'Enviar ao Dropbox' },
  files: { serve: () => true, verbo: 'Mostrar no Acervo' },
  trash: { serve: () => true, verbo: 'Mover para a Lixeira' },
};

/** O app recebe todos esses itens? */
export const recebe = (id, itens) => !!itens?.length && !!RECEBE[id] && itens.every(RECEBE[id].serve);
/** Apps que abrem todos esses itens, para o menu "Abrir com". */
export const abrem = (itens, tem = () => true) => Object.keys(RECEBE).filter((id) => RECEBE[id].abre && tem(id) && recebe(id, itens));
/** Apps que aproveitam os itens sem ser "abrir" (anexar, importar, virar nota), para o menu "Usar em". */
export const usam = (itens, tem = () => true) => Object.keys(RECEBE).filter((id) => !RECEBE[id].abre && id !== 'files' && id !== 'trash' && tem(id) && recebe(id, itens));
