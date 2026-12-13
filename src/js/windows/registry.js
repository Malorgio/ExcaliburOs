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
  files: '<path d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2h7.4a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  // canto dobrado sem junção aguda (decisão #155): a diagonal tem as pontas arredondadas e a dobra termina dentro dela
  notes: '<path d="M19.5 12.5v-5a3 3 0 0 0-3-3h-9a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3h5a2 2 0 0 0 1.4-.6l5-5a2 2 0 0 0 .6-1.4z"/><path d="M13.5 19.3v-2.8a2 2 0 0 1 2-2h2.8"/>',
  // Leitor: livro aberto (desenho de Sari Braga, Noun Project), redesenhado na grade 24 com traço 1.5
  reader: '<path d="M4 5L12 8.4L20 5V15.3C20 17.3 17.2 19.6 12 19.6C6.8 19.6 4 17.3 4 15.3Z"/><path d="M12 8.4V19.6"/>',
  editor: '<path d="M5 19l.8-3.3a2 2 0 0 1 .5-.9l8.9-8.9a2 2 0 0 1 2.8 0l.1.1a2 2 0 0 1 0 2.8l-8.9 8.9a2 2 0 0 1-.9.5z"/>',
  // Typo (gerenciador de fontes; código `fonte`): T com serifa
  typeface: '<path d="M5.5 8V6.5A1.5 1.5 0 0 1 7 5h10a1.5 1.5 0 0 1 1.5 1.5V8"/><path d="M12 5v14M9.5 19h5"/>',
  office: '<rect x="5" y="4" width="14" height="16" rx="3"/><path d="M9 9h6M9 12.5h6M9 16h3"/>',
  studio: '<path d="M11 19.1l-4.7-7.4a2 2 0 0 1-.2-1.8l1.7-4.6A2 2 0 0 1 9.7 4h4.6a2 2 0 0 1 1.9 1.3l1.7 4.6a2 2 0 0 1-.2 1.8L13 19.1a1.2 1.2 0 0 1-2 0z"/><circle cx="12" cy="10.5" r="1.6"/><path d="M12 12.1v7.3"/>',
  agenda: '<rect x="4.5" y="5.5" width="15" height="14" rx="3"/><path d="M4.5 10h15M8.5 3.5V7M15.5 3.5V7"/>',
  mosaic: '<rect x="4" y="4" width="6.5" height="8.5" rx="2"/><rect x="13.5" y="4" width="6.5" height="5.5" rx="2"/><rect x="4" y="15.5" width="6.5" height="4.5" rx="1.8"/><rect x="13.5" y="12.5" width="6.5" height="7.5" rx="2"/>',
  cloud: '<path d="M7 18.5h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.5 9.6 4.5 4.5 0 0 0 7 18.5z"/>',
  // Livreiro: livro fechado (≠ Leitor, que é o livro aberto)
  library: '<path d="M5.5 17.7V6.5A2.5 2.5 0 0 1 8 4h9a1.5 1.5 0 0 1 1.5 1.5v10H7.7a2.2 2.2 0 0 0 0 4.5h9.8a1 1 0 0 0 1-1v-3.5"/>',
  mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="M7.5 9.5l4.5 3 4.5-3"/>',
  chat: '<path d="M20 11.5c0 3.9-3.6 7-8 7-1.1 0-2.1-.2-3-.5l-4.5 1.5 1.3-3.4C4.7 14.8 4 13.2 4 11.5c0-3.9 3.6-7 8-7s8 3.1 8 7z"/>',
  meet: '<rect x="3.5" y="6.5" width="11.5" height="11" rx="3"/><path d="M15 10.9l3.9-2.3a1 1 0 0 1 1.6.9v5a1 1 0 0 1-1.6.9L15 13.1"/>',
  // Taliesin (player): reproduzir, só o triângulo de cantos suaves
  player: '<path d="M6.5 6.2a1.9 1.9 0 0 1 2.9-1.65l9 5.8a1.95 1.95 0 0 1 0 3.3l-9 5.8a1.9 1.9 0 0 1-2.9-1.65z"/>',
  // Cofre (código `bainha`): porta com fechadura. Id `vault` mantido.
  vault: '<rect x="4.5" y="4.5" width="15" height="15" rx="3.5"/><circle cx="12" cy="10.6" r="1.9"/><path d="M12 12.5v3"/>',
  privacy: '<path d="M11.3 4.1a2 2 0 0 1 1.4 0l5 1.8A2 2 0 0 1 19 7.8v4.1c0 4.1-2.7 6.9-7 8.2-4.3-1.3-7-4.1-7-8.2V7.8a2 2 0 0 1 1.3-1.9z"/><path d="M9.2 12l2 2 3.6-3.8"/>',
  // engrenagem de 6 dentes largos, cantos suaves
  settings: '<path d="M8.96 6.59Q9.57 6.24 9.67 5.46L9.74 4.99Q9.84 4.19 10.64 4.19L13.36 4.19Q14.16 4.19 14.26 4.99L14.33 5.46Q14.43 6.24 15.04 6.59L15.17 6.67Q15.77 7.02 16.5 6.71L16.95 6.53Q17.68 6.23 18.07 6.91L19.44 9.28Q19.84 9.97 19.21 10.45L18.83 10.75Q18.2 11.23 18.2 11.92L18.2 12.08Q18.2 12.77 18.83 13.25L19.21 13.55Q19.84 14.03 19.44 14.72L18.07 17.09Q17.68 17.77 16.95 17.47L16.5 17.29Q15.77 16.98 15.17 17.33L15.04 17.41Q14.43 17.76 14.33 18.54L14.26 19.01Q14.16 19.81 13.36 19.81L10.64 19.81Q9.84 19.81 9.74 19.01L9.67 18.54Q9.57 17.76 8.96 17.41L8.83 17.33Q8.23 16.98 7.5 17.29L7.05 17.47Q6.32 17.77 5.93 17.09L4.56 14.72Q4.16 14.03 4.79 13.55L5.17 13.25Q5.8 12.77 5.8 12.08L5.8 11.92Q5.8 11.23 5.17 10.75L4.79 10.45Q4.16 9.97 4.56 9.28L5.93 6.91Q6.32 6.23 7.05 6.53L7.5 6.71Q8.23 7.02 8.83 6.67z"/><circle cx="12" cy="12" r="2.6"/>',
  trash: '<path d="M4.5 7h15M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M6.5 7l.8 10.7A2.5 2.5 0 0 0 9.8 20h4.4a2.5 2.5 0 0 0 2.5-2.3L17.5 7"/>',
  // Código: chaves de código </> na grade 24
  code: '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4"/><path d="M13.3 5.8l-2.6 12.4"/>',
  // Repositórios: ramificação (branch) do git na grade 24
  git: '<circle cx="7" cy="6" r="2"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="8" r="2"/><path d="M7 8v8"/><path d="M17 10c0 3-2.2 3.7-5.2 4.1-2 .3-3.6.8-4.3 2"/>',
  // Camelot (gestão da empresa, decisão #144): escudo com ameias no alto, um contorno só, no traço limpo do
  // Acervo, da Nova e do Avalon (desenho próprio; pedido de Felipe em 2026-12-08)
  camelot: '<path d="M5.5 4.5h1.4a.9.9 0 0 1 .9.9V6a1 1 0 0 0 1 1h.7a1 1 0 0 0 1-1v-.6a.9.9 0 0 1 .9-.9h1.2a.9.9 0 0 1 .9.9V6a1 1 0 0 0 1 1h.7a1 1 0 0 0 1-1v-.6a.9.9 0 0 1 .9-.9h1.4a1 1 0 0 1 1 1V12c0 4.3-3.2 7-7.5 8.5C7.7 19 4.5 16.3 4.5 12V5.5a1 1 0 0 1 1-1z"/>',
  // Operador (hoje módulos do Camelot): maleta na grade 24
  ops: '<rect x="4" y="7.5" width="16" height="12" rx="3"/><path d="M9 7.5v-1a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1"/><path d="M4 12.8h16"/>',
  // Hub (CRM): pessoas
  hub: '<circle cx="9" cy="8" r="3.5"/><path d="M2.75 19.5c.3-3.7 2.8-5.75 6.25-5.75s5.95 2.05 6.25 5.75"/><path d="M15.5 4.8a3.5 3.5 0 0 1 0 6.4M17.8 14.2c2 .8 3.25 2.65 3.45 5.3"/>',
  torrents: '<path d="M12 4.5v10M7.8 10.5L12 14.7l4.2-4.2M5.5 19h13"/>',
  expenses: '<rect x="3.5" y="6" width="17" height="13" rx="3"/><path d="M20.5 10.5H16a2 2 0 0 0 0 4h4.5"/>',
  // Xadrez: o cavalo, num contorno só (desenho próprio)
  chess: '<path d="M8.4 17.2c0-2.6 1.4-4.1 3.1-5.6.9-.8 1.3-1.5 1.2-2.5-.9.9-1.9 1.2-2.9 1.3-.5.1-.8.4-1.1.7-.5.5-1.2.5-1.7 0l-.6-.6c-.5-.5-.5-1.1-.2-1.7.8-1.2 1.3-2.2 1.7-3.2.5-1.2 1.3-1.9 2.4-2.2l.3-1c.1-.5.6-.6.9-.3l1.3 1.2c3.5.5 5.5 3.3 5.4 6.9-.1 2.7-.6 4.8-1.5 7z"/><path d="M7 20.3h11.2"/>',
  // USB: um pendrive
  usb: '<rect x="7" y="9.5" width="10" height="11" rx="3"/><path d="M9.5 9.5V5A1.5 1.5 0 0 1 11 3.5h2A1.5 1.5 0 0 1 14.5 5v4.5"/><path d="M12 13.5v3"/>',
  // Rede: três aparelhos ligados a um ponto
  rede: '<circle cx="12" cy="6" r="2.4"/><circle cx="6" cy="17.8" r="2.4"/><circle cx="18" cy="17.8" r="2.4"/><path d="M10.9 8.2L7.1 15.6M13.1 8.2l3.8 7.4"/>',
  // Guia: ponto de interrogação num círculo
  help: '<circle cx="12" cy="12" r="8.2"/><path d="M9.7 9.7a2.3 2.3 0 1 1 3.4 2c-.7.4-1.1.9-1.1 1.6"/><path d="M12 16.2h.01"/>',
  // Grafo: um ponto grande com ramos de tamanhos diferentes (≠ Rede, que é o triângulo de três aparelhos)
  grafo: '<circle cx="10.5" cy="12.5" r="3.2"/><circle cx="18.6" cy="6" r="1.9"/><circle cx="5" cy="5.2" r="1.5"/><circle cx="18.4" cy="17.6" r="1.5"/><circle cx="6" cy="19.4" r="1.5"/><path d="M13 10.5l4.1-3.3M8.8 9.8L5.9 6.5M13.4 13.9l3.6 2.8M9 15.3l-2.2 2.8"/>',
  fluxo: '<rect x="4" y="4.5" width="16" height="15" rx="3.5"/><path d="M8.4 8.5v7M12 8.5v3.8M15.6 8.5v5.4"/>',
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
  // Camelot: ERP + CRM com grade de módulos, como o Escritório. Substitui o Hub e o Operador (ids antigos: wm.js).
  camelot: app('Camelot', 'camelot', () => import('../camelot/camelot.js'), [1240, 780], { group: 2, single: false }),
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
  grafo: app('Grafo', 'grafo', () => import('../workspace/grafo.js'), [1120, 720], { group: 2, dock: false }),
  agenda: app('Agenda', 'agenda', () => import('../workspace/agenda.js'), [1100, 720], { group: 2 }),
  chess: app('Xadrez', 'chess', () => import('../games/xadrez.js'), [1160, 760], { group: 2 }),
  expenses: app('Controle', 'expenses', () => import('../workspace/controle.js'), [1000, 720], { group: 2 }),
  mail: app('Courier', 'mail', () => import('../communication/mail.js'), [980, 640], { group: 3 }),
  chat: app('Arauto', 'chat', () => import('../communication/arauto.js'), [1040, 660], { group: 3 }), // ex-Morse (#152): mesmo id e mesmo ícone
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
  agenda: ['apps/agenda'], ai: ['apps/ai'], camelot: ['apps/camelot'], apps: ['apps/apps'], chat: ['apps/chat'], rede: ['apps/rede'], usb: ['apps/usb'], cloud: ['apps/cloud'], expenses: ['apps/expenses'], files: ['apps/files'], fluxo: ['apps/fluxo'], grafo: ['apps/grafo'], git: ['apps/git'], library: ['apps/library'], mail: ['apps/mail'], meet: ['apps/meet'], mosaic: ['apps/mosaic'], notes: ['apps/notes'], office: ['apps/office', 'folha'], reader: ['apps/reader'], settings: ['apps/settings'], help: ['apps/guia'],
  player: ['taliesin'], vault: ['bainha'], studio: ['studio'], browser: ['apps/browser'],
};

export const DEFAULT_DOCK = ['browser', 'apps', 'ai', 'files', 'notes', 'agenda', 'mail', 'chat', 'settings', 'trash'];
// ícone do app pelo que o registro define (ex.: `browser` usa o ⌂ da Avalon); fallback pelo id
export const iconSvg = (id) => `<svg viewBox="0 0 24 24" aria-hidden="true">${APPS[id]?.icon || I[id] || ''}</svg>`;
