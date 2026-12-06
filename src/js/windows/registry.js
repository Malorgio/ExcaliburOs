// Registro de aplicativos. Cada app é um módulo ES carregado só no primeiro uso (lazy loading).
// `group` define os separadores da Dock; `single` = uma janela por app; `dock:false` = só aparece quando em execução.

const I = {
  home: '<path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  // Merlim: monograma M (decisão #141, a partir da referência de Felipe) — dois arcos que descem até a haste central e
  // as pernas de fora soltas, no traço da Dock; a grade de quadrados ficou só para a Visão geral
  apps: '<path d="M3.5 6h1.8c3.8 0 6.7 3 6.7 6.8v6.7"/><path d="M20.5 6h-1.8c-3.8 0-6.7 3-6.7 6.8"/><path d="M5.2 11v8.5M18.8 11v8.5"/>',
  // Avalon: triângulo com entalhe (a forma é de Felipe, Asset-2.svg), cantos suaves
  browser: '<path d="M10.7 4.9a1.5 1.5 0 0 1 2.6 0l7.3 12.6a1.3 1.3 0 0 1-1.1 2h-4.1L12 15l-3.4 4.5H4.5a1.3 1.3 0 0 1-1.1-2z"/>',
  ai: '<path d="M12 3.2c.7 5.4 3.4 8.1 8.8 8.8-5.4.7-8.1 3.4-8.8 8.8-.7-5.4-3.4-8.1-8.8-8.8 5.4-.7 8.1-3.4 8.8-8.8z"/>',
  files: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  notes: '<path d="M20 13.5V7a3 3 0 0 0-3-3H7a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h6.5z"/><path d="M20 13.5h-4a2.5 2.5 0 0 0-2.5 2.5v4"/>',
  // Leitor: livro aberto (desenho de Sari Braga, Noun Project), redesenhado na grade 24 com traço 1.5
  reader: '<path d="M4 5L12 8.4L20 5V15.3C20 17.3 17.2 19.6 12 19.6C6.8 19.6 4 17.3 4 15.3Z"/><path d="M12 8.4V19.6"/>',
  editor: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  // Typo (gerenciador de fontes; código `fonte`): T com serifa
  typeface: '<path d="M5 8V5h14v3M12 5v14.5M9 19.5h6"/>',
  office: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  studio: '<path d="M12 20l-5.5-9.5L9 4h6l2.5 6.5z"/><circle cx="12" cy="11" r="1.4"/><path d="M12 12.5V20"/>',
  agenda: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M8.5 3v4M15.5 3v4"/>',
  mosaic: '<rect x="3.5" y="3.5" width="7" height="10" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="6" rx="1.5"/><rect x="3.5" y="16.5" width="7" height="4" rx="1.5"/><rect x="13.5" y="12.5" width="7" height="8" rx="1.5"/>',
  cloud: '<path d="M7 18.5h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.5 9.6 4.5 4.5 0 0 0 7 18.5z"/>',
  // Livreiro: livro fechado (≠ Leitor, que é o livro aberto)
  library: '<path d="M5 18.5V6a3 3 0 0 1 3-3h11v13H7.5a2.5 2.5 0 0 0 0 5H19v-5"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  chat: '<path d="M12 4.5c4.4 0 8 3 8 6.8s-3.6 6.8-8 6.8c-1 0-2-.15-2.9-.45L4.5 19.5l1.2-3.6C4.6 14.7 4 13.1 4 11.3 4 7.5 7.6 4.5 12 4.5z"/><path d="M8.3 11.3h.01M11 11.3h4.7"/>',
  meet: '<rect x="3" y="6" width="12" height="12" rx="2"/><path d="M15 10l6-3v10l-6-3z"/>',
  // Taliesin (player): reproduzir
  player: '<circle cx="12" cy="12" r="8.5"/><path d="M10 8.5v7l5.5-3.5z"/>',
  // Cofre (código `bainha`): porta com fechadura. Id `vault` mantido.
  vault: '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="12" cy="10.5" r="2"/><path d="M12 12.5V16"/>',
  privacy: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2.2 2.2L15.5 10"/>',
  // engrenagem de 6 dentes largos, cantos suaves
  settings: '<path d="M8.55 5.85Q9.24 5.46 9.35 4.57L9.43 4.03Q9.55 3.13 10.45 3.13L13.55 3.13Q14.45 3.13 14.57 4.03L14.65 4.57Q14.76 5.46 15.45 5.85L15.60 5.94Q16.28 6.34 17.11 5.99L17.62 5.78Q18.45 5.44 18.90 6.22L20.46 8.91Q20.91 9.69 20.19 10.24L19.76 10.58Q19.05 11.12 19.05 11.91L19.05 12.09Q19.05 12.88 19.76 13.42L20.19 13.76Q20.91 14.31 20.46 15.09L18.90 17.78Q18.45 18.56 17.62 18.22L17.11 18.01Q16.28 17.66 15.60 18.06L15.45 18.15Q14.76 18.54 14.65 19.43L14.57 19.97Q14.45 20.87 13.55 20.87L10.45 20.87Q9.55 20.87 9.43 19.97L9.35 19.43Q9.24 18.54 8.55 18.15L8.40 18.06Q7.72 17.66 6.89 18.01L6.38 18.22Q5.55 18.56 5.10 17.78L3.54 15.09Q3.09 14.31 3.81 13.76L4.24 13.42Q4.95 12.88 4.95 12.09L4.95 11.91Q4.95 11.12 4.24 10.58L3.81 10.24Q3.09 9.69 3.54 8.91L5.10 6.22Q5.55 5.44 6.38 5.78L6.89 5.99Q7.72 6.34 8.40 5.94z"/><circle cx="12" cy="12" r="3"/>',
  trash: '<path d="M4.5 7h15M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M6.5 7l.8 10.7A2.5 2.5 0 0 0 9.8 20h4.4a2.5 2.5 0 0 0 2.5-2.3L17.5 7"/>',
  // Código: chaves de código </> na grade 24
  code: '<path d="M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5"/><path d="M13.5 5l-3 14"/>',
  // Repositórios: ramificação (branch) do git na grade 24
  git: '<circle cx="6.5" cy="5.5" r="2"/><circle cx="6.5" cy="18.5" r="2"/><circle cx="17.5" cy="7.5" r="2"/><path d="M6.5 7.5v9"/><path d="M17.5 9.5c0 4.5-5 4-9.6 7.6"/>',
  // Operador: maleta (gestão da empresa) na grade 24
  ops: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7"/><path d="M3 12.5h18"/><path d="M11 12.5v1.5h2v-1.5"/>',
  // Hub (CRM): pessoas
  hub: '<circle cx="9" cy="8" r="3.5"/><path d="M2.75 19.5c.3-3.7 2.8-5.75 6.25-5.75s5.95 2.05 6.25 5.75"/><path d="M15.5 4.8a3.5 3.5 0 0 1 0 6.4M17.8 14.2c2 .8 3.25 2.65 3.45 5.3"/>',
  torrents: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  expenses: '<rect x="3.5" y="6" width="17" height="13" rx="3"/><path d="M20.5 10.5H16a2 2 0 0 0 0 4h4.5"/>',
  // Elo: dois elos de corrente
  elo: '<path d="M10.5 13.5a3.5 3.5 0 0 0 5 0l3.2-3.2a3.54 3.54 0 0 0-5-5L12.4 6.6"/><path d="M13.5 10.5a3.5 3.5 0 0 0-5 0l-3.2 3.2a3.54 3.54 0 0 0 5 5l1.3-1.3"/>',
  // Gambito: o peão, a peça que se sacrifica num gambito
  chess: '<circle cx="12" cy="7.2" r="3.75"/><path d="M10 10.4c0 3.1-1.1 5.3-3.6 7.1h11.2c-2.5-1.8-3.6-4-3.6-7.1"/><path d="M4.75 20.5h14.5"/>',
  // USB: o conector com as três pontas do símbolo USB
  usb: '<path d="M12 3v14.5"/><circle cx="12" cy="19" r="2"/><path d="M12 13l-4.5-3V7.5M12 11l4.5-2.5V6"/><path d="M10.5 4.5L12 3l1.5 1.5"/><circle cx="7.5" cy="6.5" r="1"/><rect x="15.5" y="4.5" width="2" height="2"/>',
  // Rede: três aparelhos ligados a um ponto
  rede: '<circle cx="12" cy="5.5" r="2.5"/><circle cx="5" cy="18.5" r="2.5"/><circle cx="19" cy="18.5" r="2.5"/><path d="M12 8v4.5M12 12.5l-5.3 4.2M12 12.5l5.3 4.2"/>',
  // Guia: ponto de interrogação num círculo
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.6v.5"/><path d="M12 17h.01"/>',
  fluxo: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 8v8M12 8v4.5M15.5 8v6"/>',
};

const app = (title, icon, load, size, extra = {}) => ({ title, icon: I[icon], load, size, single: true, dock: true, group: 0, ...extra });

export const APPS = {
  apps: app('Merlim', 'apps', () => import('../workspace/merlim.js'), [960, 640], { group: 0 }),
  // Avalon = navegador + tela inicial: sem aba ativa mostra a Avalon (busca, recentes); as abas vivem na mesma janela.
  browser: app('Avalon', 'browser', () => import('../navigation/browser.js'), [1100, 720], { group: 0 }),
  ai: app('Nova', 'ai', () => import('../ai/star.js'), [980, 680], { group: 1 }),
  files: app('Acervo', 'files', () => import('../files/explorer.js'), [900, 600], { group: 2 }),
  notes: app('Notas', 'notes', () => import('../notes/notes.js'), [1000, 640], { group: 2 }),
  code: app('Código', 'code', () => import('../code/code.js'), [1240, 780], { group: 2 }),
  git: app('Repositórios', 'git', () => import('../workspace/repos.js'), [1120, 720], { group: 2 }),
  ops: app('Operador', 'ops', () => import('../operador/operador.js'), [1160, 760], { group: 2 }),
  hub: app('Hub', 'hub', () => import('../hub/hub.js'), [1240, 780], { group: 2 }),
  player: app('Taliesin', 'player', () => import('../media/taliesin.js'), [1040, 640], { group: 2 }),
  library: app('Livreiro', 'library', () => import('../documents/livreiro.js'), [1060, 760], { group: 2 }),
  reader: app('Leitor', 'reader', () => import('../documents/reader.js'), [820, 680], { group: 2, single: false }),
  office: app('Escritório', 'office', () => import('../office/escritorio.js'), [1000, 760], { group: 2, single: false }),
  // Editor de texto (.md/.txt/código): fora da Dock; abre pelo Acervo/Merlim/⌘K
  editor: app('Editor de Texto', 'editor', () => import('../documents/editor.js'), [820, 640], { group: 2, single: false, dock: false }),
  studio: app('Estúdio', 'studio', () => import('../studio/estudio.js'), [1180, 760], { group: 2, single: false }),
  typeface: app('Typo', 'typeface', () => import('../fonts/fonte.js'), [1060, 740], { group: 2, dock: false }),
  mosaic: app('Mosaico', 'mosaic', () => import('../workspace/mosaico.js'), [1100, 740], { group: 2 }),
  cloud: app('Nuvem', 'cloud', () => import('../files/nuvem.js'), [760, 640], { group: 2, dock: false }),
  fluxo: app('Fluxo', 'fluxo', () => import('../workspace/fluxo.js'), [1100, 680], { group: 2 }),
  agenda: app('Agenda', 'agenda', () => import('../workspace/agenda.js'), [1100, 720], { group: 2 }),
  chess: app('Gambito', 'chess', () => import('../games/gambito.js'), [1120, 760], { group: 2 }),
  expenses: app('Controle', 'expenses', () => import('../workspace/controle.js'), [1000, 720], { group: 2 }),
  mail: app('Courier', 'mail', () => import('../communication/mail.js'), [980, 640], { group: 3 }),
  chat: app('Morse', 'chat', () => import('../communication/chat.js'), [860, 600], { group: 3 }),
  elo: app('Elo', 'elo', () => import('../communication/elo.js'), [460, 720], { group: 3 }),
  rede: app('Rede', 'rede', () => import('../navigation/rede.js'), [1000, 680], { group: 3, dock: false }),
  meet: app('Tavola', 'meet', () => import('../communication/meet.js'), [980, 660], { group: 3 }),
  vault: app('Cofre', 'vault', () => import('../workspace/bainha/bainha.js'), [1040, 660], { group: 4 }),
  usb: app('USB', 'usb', () => import('../settings/usb.js'), [1040, 700], { group: 4, dock: false }),
  privacy: app('Segurança', 'privacy', () => import('../settings/privacy.js'), [640, 640], { group: 4 }),
  settings: app('Ajustes', 'settings', () => import('../settings/settings.js'), [760, 600], { group: 5 }),
  help: app('Guia', 'help', () => import('../help/guia.js'), [900, 680], { group: 5, dock: false }),
  trash: app('Lixeira', 'trash', () => import('../files/trash.js'), [640, 460], { group: 5 }),
  torrents: app('Torrents', 'torrents', () => import('../files/torrents.js'), [720, 480], { group: 2, dock: false }),
};

/** Apps que esta compilação não tem (build leve): id → título. Saem do APPS no boot, antes de a Dock ser desenhada. */
export const AUSENTES = {};
export function retirar(ids) {
  for (const id of ids) if (APPS[id]) { AUSENTES[id] = APPS[id].title; delete APPS[id]; }
}

/** CSS de cada app, carregado só quando o app abre (Leveza em Primeiro Lugar; decisão #60). Caminhos relativos a styles/. */
export const APP_CSS = {
  agenda: ['apps/agenda'], ai: ['apps/ai'], apps: ['apps/apps'], chat: ['apps/chat'], rede: ['apps/rede'], usb: ['apps/usb'], cloud: ['apps/cloud'], expenses: ['apps/expenses'], files: ['apps/files'], fluxo: ['apps/fluxo'], git: ['apps/git'], library: ['apps/library'], mail: ['apps/mail'], meet: ['apps/meet'], mosaic: ['apps/mosaic'], notes: ['apps/notes'], office: ['apps/office'], reader: ['apps/reader'], settings: ['apps/settings'], help: ['apps/guia'],
  player: ['taliesin'], vault: ['bainha'], studio: ['studio'], browser: ['apps/browser'],
};

export const DEFAULT_DOCK = ['browser', 'apps', 'ai', 'files', 'notes', 'agenda', 'mail', 'chat', 'settings', 'trash'];
// ícone do app pelo que o registro define (ex.: `browser` usa o ⌂ da Avalon); fallback pelo id
export const iconSvg = (id) => `<svg viewBox="0 0 24 24" aria-hidden="true">${APPS[id]?.icon || I[id] || ''}</svg>`;
