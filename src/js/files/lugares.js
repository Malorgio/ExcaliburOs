// Ícones dos lugares do Acervo e do seletor de arquivos.
import { APPS } from '../windows/registry.js';

// ícones da coluna de lugares (SVG estático, grade 24, mesmo traço do Dock)
export const LUGAR = {
  inicio: '<path d="M4 11l8-6.5 8 6.5M6 9.5V19h12V9.5"/><path d="M10 19v-5h4v5"/>',
  mesa: '<rect x="3.5" y="4.5" width="17" height="11.5" rx="2"/><path d="M9 20h6M12 16v4"/>',
  documentos: '<path d="M7 3.5h6.5L18 8v10.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2zM13 3.5V8.5h5M8.5 13h7M8.5 16.5h5"/>',
  downloads: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v8M8.5 12.5L12 16l3.5-3.5"/>',
  imagens: '<rect x="4" y="5" width="16" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.5"/><path d="M5 17.5l4.5-4 3 2.5 3.5-3.5 4 3.5"/>',
  musicas: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  videos: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M7.5 5v14M16.5 5v14M3.5 9.5h4M3.5 14.5h4M16.5 9.5h4M16.5 14.5h4"/>',
  projetos: '<path d="M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4l2 2h8A1.5 1.5 0 0 1 20.5 9v8a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17z"/><path d="M10 11l-2 2 2 2M14 11l2 2-2 2"/>',
  livros: '<path d="M12 6.5c-2-1.5-4.8-2-8-2v13c3.2 0 6 .5 8 2 2-1.5 4.8-2 8-2v-13c-3.2 0-6 .5-8 2zM12 6.5v13"/>',
  modelos: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 9.5h16M10 9.5V20"/>',
  mac: '<rect x="4" y="5" width="16" height="11" rx="2.5"/><path d="M9 19.5h6M12 16v3.5"/>',
  // Notas e Lixeira são apps: o mesmo desenho da Dock (registry.js), para não haver duas lixeiras
  notas: APPS.notes?.icon || '',
  lixeira: APPS.trash?.icon || '',
  nuvem: '<path d="M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9.5a4.5 4.5 0 0 1-.5 9z"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
};
