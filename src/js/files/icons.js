// Ícones de arquivo do Acervo: mesmo sistema do Dock (grade 24, traço 1.5, pontas arredondadas, sem preenchimento).
// São SVG estáticos (sem dados externos), então podem ir para innerHTML.

const PAGE = '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>';
const onPage = (glyph) => PAGE + glyph;

const SVG = {
  pasta: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  texto: onPage('<path d="M9 11h6M9 14h6M9 17h4"/>'),
  markdown: onPage('<path d="M8.5 17.5v-5l2 2.2 2-2.2v5"/><path d="M15.5 12.5v5M14 16l1.5 1.5L17 16"/>'),
  codigo: onPage('<path d="M10 11.5 8 14l2 2.5M14 11.5l2 2.5-2 2.5"/>'),
  html: onPage('<circle cx="12" cy="14.5" r="3.5"/><path d="M8.5 14.5h7M12 11c1.2 1.2 1.2 5.8 0 7M12 11c-1.2 1.2-1.2 5.8 0 7"/>'),
  pdf: onPage('<path d="M8.5 11.5 12 13l3.5-1.5v4.6c0 .9-1.3 1.9-3.5 1.9s-3.5-1-3.5-1.9z"/><path d="M12 13v5"/>'),
  documento: onPage('<path d="M9.5 11h5M12 11v6"/>'),
  planilha: onPage('<path d="M8.5 11h7v7h-7zM8.5 14.5h7M12 11v7"/>'),
  apresentacao: onPage('<path d="M8.5 11h7v4.5h-7zM12 15.5V18M10.5 18h3"/>'),
  compactado: onPage('<path d="M11 3v1.5M13 4.5V6M11 6v1.5M13 7.5V9"/><rect x="10.5" y="11" width="3" height="4" rx="1"/>'),
  imagem: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="M20 15l-4.5-4.5L6 19"/>',
  video: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M10.5 9.5v5l4-2.5z"/>',
  audio: '<path d="M10 17.5V7l8-2v10.5"/><circle cx="8" cy="17.5" r="2"/><circle cx="16" cy="15.5" r="2"/>',
  fonte: onPage('<path d="M9 18l3-7.5 3 7.5M10.1 15.5h3.8"/>'),
  pacote: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>',
  torrent: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  arquivo: PAGE,
};

const EXT = {
  imagem: 'png jpg jpeg gif webp svg bmp heic heif tif tiff ico avif psd',
  video: 'mp4 mov m4v mkv avi webm',
  audio: 'mp3 wav m4a aac flac ogg opus aiff aif',
  pdf: 'pdf',
  documento: 'doc docx odt rtf pages epub pagina',
  planilha: 'xls xlsx ods numbers csv tsv',
  apresentacao: 'ppt pptx odp key',
  markdown: 'md markdown',
  texto: 'txt log',
  html: 'html htm',
  codigo: 'js mjs cjs ts tsx jsx rs py rb go java c h cpp hpp cs swift kt sh zsh bash php sql css scss json toml yaml yml xml lua dart vue',
  compactado: 'zip rar 7z tar gz tgz bz2 xz zst',
  fonte: 'ttf otf woff woff2',
  pacote: 'dmg pkg app iso exe msi deb rpm apk',
  torrent: 'torrent',
};
const BY_EXT = Object.fromEntries(Object.entries(EXT).flatMap(([cat, list]) => list.split(' ').map((e) => [e, cat])));

/** Categoria visual de uma entrada ({ name, is_dir }). */
export function fileCategory(entry) {
  if (entry?.is_dir) return 'pasta';
  const name = String(entry?.name || '');
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return 'arquivo'; // sem extensão ou arquivo oculto tipo ".zshrc"
  return BY_EXT[name.slice(dot + 1).toLowerCase()] || 'arquivo';
}

/** SVG do ícone (string estática). */
export function fileIconSvg(entry) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${SVG[fileCategory(entry)]}</svg>`;
}

export const CATEGORIES = Object.keys(SVG);

const LABEL = {
  pasta: 'Pasta', texto: 'Texto', markdown: 'Markdown', codigo: 'Código', html: 'Página HTML', pdf: 'PDF',
  documento: 'Documento', planilha: 'Planilha', apresentacao: 'Apresentação', compactado: 'Arquivo compactado',
  imagem: 'Imagem', video: 'Vídeo', audio: 'Áudio', fonte: 'Fonte', pacote: 'Instalador ou imagem de disco',
  torrent: 'Torrent', arquivo: 'Arquivo',
};
/** Nome do tipo em pt-BR (coluna "Tipo" do Acervo). */
export const fileTypeLabel = (entry) => LABEL[fileCategory(entry)];

/** Extensão curta para o selo do ícone grande (até 4 letras, em maiúsculas); vazio sem extensão. */
export function fileExt(entry) {
  const name = String(entry?.name || ''), dot = name.lastIndexOf('.');
  return entry?.is_dir || dot <= 0 ? '' : name.slice(dot + 1, dot + 5).toUpperCase();
}

// Ícones grandes (grade do Acervo, aba Arquivos da Albion), como os do Finder: pasta preenchida e folha com o selo da
// extensão na cor do tipo. Desenhados no tamanho em que aparecem, então o traço é o mesmo em todos. CSS em
// styles/sob-demanda/icones-grandes.css.
const PASTA_G = '<svg viewBox="0 0 48 40" aria-hidden="true"><path d="M3.5 8.5a4 4 0 0 1 4-4h9.8a3 3 0 0 1 2.1.9l2.7 2.7a3 3 0 0 0 2.1.9h16.3a4 4 0 0 1 4 4v19.5a4 4 0 0 1-4 4h-33a4 4 0 0 1-4-4z"/><path class="tampa" d="M3.5 14.5h41V31.5a4 4 0 0 1-4 4h-33a4 4 0 0 1-4-4z"/></svg>';
const FOLHA_G = '<svg viewBox="0 0 40 48" aria-hidden="true"><path d="M9 3.5h16.5l9.5 9.5v29.5a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-37a2 2 0 0 1 2-2z"/><path class="dobra" d="M25.5 3.5V11a2 2 0 0 0 2 2H35"/></svg>';
/** Ícone grande de uma entrada: `<span class="ig ig-pasta|ig-folha" data-cat>` com o SVG estático e o selo. `el` vem de util.js. */
export function iconeGrande(entry, el, extra = '') {
  const cat = fileCategory(entry), pasta = cat === 'pasta';
  const s = el('span', { class: `ig ${pasta ? 'ig-pasta' : 'ig-folha'} ${extra}`.trim(), 'data-cat': cat, 'aria-hidden': 'true' });
  s.innerHTML = pasta ? PASTA_G : FOLHA_G; // SVG estático deste arquivo
  const ext = fileExt(entry);
  if (ext && !pasta) s.append(el('span', { class: 'ext', text: ext }));
  return s;
}
