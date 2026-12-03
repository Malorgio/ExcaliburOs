// Registro de aplicativos. Cada app é um módulo ES carregado só no primeiro uso (lazy loading).
// `group` define os separadores da Dock; `single` = uma janela por app; `dock:false` = só aparece quando em execução.

const I = {
  home: '<path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  apps: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
  // Avalon: triângulo com entalhe (desenho de Felipe, Asset-2.svg), na grade 24 com traço 1.5
  browser: '<path d="M12 16L10.25 18.5H3L12 5.5L21 18.5H13.75Z"/>',
  ai: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>',
  files: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  notes: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 2.5v3M15 2.5v3M8.5 11h7M8.5 14.5h7M8.5 18h4"/>',
  // Leitor: livro aberto (desenho de Sari Braga, Noun Project), redesenhado na grade 24 com traço 1.5
  reader: '<path d="M4 5L12 8.4L20 5V15.3C20 17.3 17.2 19.6 12 19.6C6.8 19.6 4 17.3 4 15.3Z"/><path d="M12 8.4V19.6"/>',
  editor: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  // Fonte: "Aa" desenhado (A com travessão e a de bojo)
  typeface: '<path d="M3 19L8 5l5 14M5 14.5h6"/><circle cx="17.5" cy="15.5" r="3.2"/><path d="M20.7 12v7"/>',
  office: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  studio: '<path d="M12 20l-5.5-9.5L9 4h6l2.5 6.5z"/><circle cx="12" cy="11" r="1.4"/><path d="M12 12.5V20"/>',
  agenda: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/><path d="M8 13h2M12 13h2M16 13h.01M8 16.5h2M12 16.5h2"/>',
  mosaic: '<rect x="3.5" y="3.5" width="7" height="10" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="6" rx="1.5"/><rect x="3.5" y="16.5" width="7" height="4" rx="1.5"/><rect x="13.5" y="12.5" width="7" height="8" rx="1.5"/>',
  cloud: '<path d="M7 18.5h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.5 9.6 4.5 4.5 0 0 0 7 18.5z"/>',
  // Livreiro: livro fechado com fita marcadora (≠ Leitor, que é o livro aberto)
  library: '<path d="M5.5 5.5A2.5 2.5 0 0 1 8 3h10.5v15H8a2.5 2.5 0 0 0-2.5 2.5z"/><path d="M5.5 20.5A2.5 2.5 0 0 1 8 18h10.5v3H8"/><path d="M10 3v6.5l2-1.5 2 1.5V3"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  chat: '<path d="M12 4.5c4.4 0 8 3 8 6.8s-3.6 6.8-8 6.8c-1 0-2-.15-2.9-.45L4.5 19.5l1.2-3.6C4.6 14.7 4 13.1 4 11.3 4 7.5 7.6 4.5 12 4.5z"/><path d="M8.3 11.3h.01M11 11.3h4.7"/>',
  meet: '<rect x="3" y="6" width="12" height="12" rx="2"/><path d="M15 10l6-3v10l-6-3z"/>',
  // Taliesin (player): harpa do bardo, grade 24
  player: '<path d="M6 20.5V6a3 3 0 0 1 5.6-1.5C13.8 8.4 16.4 11.6 19.5 13.5"/><path d="M6 20.5h11.5l2-7"/><path d="M9.5 9v9.5M13 12v6.5M16.5 14.5v4"/>',
  // Cofre (código `bainha`): porta de cofre-forte com volante de 3 raios e dobradiças, grade 24. Id `vault` mantido.
  vault: '<rect x="3.5" y="4" width="17" height="16" rx="3"/><circle cx="12.5" cy="12" r="4"/><circle cx="12.5" cy="12" r="1.3" fill="currentColor" stroke="none"/><path d="M12.5 10.7V8M13.63 12.65L15.96 14M11.37 12.65L9.04 14"/><path d="M6.5 8v2M6.5 14v2"/>',
  privacy: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2.2 2.2L15.5 10"/>',
  // engrenagem de 8 dentes na grade 24, mesmo traço dos demais
  settings: '<path d="M18.69 9.93L21.02 10.17L21.02 13.83L18.69 14.07L18.19 15.27L19.67 17.08L17.08 19.67L15.27 18.19L14.07 18.69L13.83 21.02L10.17 21.02L9.93 18.69L8.73 18.19L6.92 19.67L4.33 17.08L5.81 15.27L5.31 14.07L2.98 13.83L2.98 10.17L5.31 9.93L5.81 8.73L4.33 6.92L6.92 4.33L8.73 5.81L9.93 5.31L10.17 2.98L13.83 2.98L14.07 5.31L15.27 5.81L17.08 4.33L19.67 6.92L18.19 8.73Z"/><circle cx="12" cy="12" r="3"/>',
  trash: '<path d="M5 7.5h14"/><path d="M10 7.5V6a2 2 0 0 1 4 0v1.5"/><path d="M6.5 7.5l1 11a2 2 0 0 0 2 1.8h5a2 2 0 0 0 2-1.8l1-11"/><path d="M9.5 12h5"/>',
  // Código: chaves de código </> na grade 24
  code: '<path d="M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5"/><path d="M13.5 5l-3 14"/>',
  // Repositórios: ramificação (branch) do git na grade 24
  git: '<circle cx="6.5" cy="5.5" r="2"/><circle cx="6.5" cy="18.5" r="2"/><circle cx="17.5" cy="7.5" r="2"/><path d="M6.5 7.5v9"/><path d="M17.5 9.5c0 4.5-5 4-9.6 7.6"/>',
  // Operador: maleta (gestão da empresa) na grade 24
  ops: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7"/><path d="M3 12.5h18"/><path d="M11 12.5v1.5h2v-1.5"/>',
  // Hub (CRM): nó central ligado a três contatos, na grade 24
  hub: '<circle cx="12" cy="12" r="2.6"/><circle cx="5.5" cy="6" r="2"/><circle cx="18.5" cy="6" r="2"/><circle cx="12" cy="20" r="2"/><path d="M7 7.4l3 2.7M17 7.4l-3 2.7M12 14.6V18"/>',
  torrents: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  expenses: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/><path d="M16.5 14.5h1.5"/><path d="M6 6l9-3 1.2 3"/>',
  // Elo (o celular no Excalibur): celular com elo de corrente, grade 24
  elo: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M10.5 18.5h3"/><path d="M10 9.5a2 2 0 0 1 2-2h.5M14 10.5a2 2 0 0 1-2 2h-.5"/>',
  // Gambito (xadrez): cavalo de perfil, grade 24
  chess: '<path d="M7 20h11M8.5 20c0-3.2 1-5 3.2-7 .8-.7 1-1.6.4-2.3-1.1 1.1-2.6 1.5-3.9 1.7L7 11.2c.1-2.3 1.7-4.4 3.6-5.8l.5-2.2 1.7 1.6c3.6.3 6.2 3.3 6.2 7.6V20"/><circle cx="11.2" cy="7.8" r=".6" fill="currentColor"/>',
  fluxo: '<rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M9.2 4v16M14.8 4v16"/><path d="M5.6 7.5h1.6M11.2 7.5h1.6M16.8 7.5h1.6M5.6 10.5h1.6M11.2 10.5h1.6"/>',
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
  typeface: app('Fonte', 'typeface', () => import('../fonts/fonte.js'), [1060, 740], { group: 2, dock: false }),
  mosaic: app('Mosaico', 'mosaic', () => import('../workspace/mosaico.js'), [1100, 740], { group: 2 }),
  cloud: app('Nuvem', 'cloud', () => import('../files/nuvem.js'), [760, 640], { group: 2, dock: false }),
  fluxo: app('Fluxo', 'fluxo', () => import('../workspace/fluxo.js'), [1100, 680], { group: 2 }),
  agenda: app('Agenda', 'agenda', () => import('../workspace/agenda.js'), [1100, 720], { group: 2 }),
  chess: app('Gambito', 'chess', () => import('../games/gambito.js'), [1120, 760], { group: 2 }),
  expenses: app('Controle', 'expenses', () => import('../workspace/controle.js'), [1000, 720], { group: 2 }),
  mail: app('Courier', 'mail', () => import('../communication/mail.js'), [980, 640], { group: 3 }),
  chat: app('Morse', 'chat', () => import('../communication/chat.js'), [860, 600], { group: 3 }),
  elo: app('Elo', 'elo', () => import('../communication/elo.js'), [460, 720], { group: 3 }),
  meet: app('Tavola', 'meet', () => import('../communication/meet.js'), [980, 660], { group: 3 }),
  vault: app('Cofre', 'vault', () => import('../workspace/bainha/bainha.js'), [1040, 660], { group: 4 }),
  privacy: app('Segurança', 'privacy', () => import('../settings/privacy.js'), [640, 640], { group: 4 }),
  settings: app('Ajustes', 'settings', () => import('../settings/settings.js'), [760, 600], { group: 5 }),
  trash: app('Lixeira', 'trash', () => import('../files/trash.js'), [640, 460], { group: 5 }),
  torrents: app('Torrents', 'torrents', () => import('../files/torrents.js'), [720, 480], { group: 2, dock: false }),
};

/** Apps que esta compilação não tem (build leve): id → título. Saem do APPS no boot, antes de a Dock ser desenhada. */
export const AUSENTES = {};
export function retirar(ids) {
  for (const id of ids) if (APPS[id]) { AUSENTES[id] = APPS[id].title; delete APPS[id]; }
}

/** CSS de cada app, carregado só quando o app abre (Low Hardware First; decisão #60). Caminhos relativos a styles/. */
export const APP_CSS = {
  agenda: ['apps/agenda'], ai: ['apps/ai'], apps: ['apps/apps'], chat: ['apps/chat'], cloud: ['apps/cloud'], expenses: ['apps/expenses'], files: ['apps/files'], fluxo: ['apps/fluxo'], git: ['apps/git'], library: ['apps/library'], mail: ['apps/mail'], meet: ['apps/meet'], mosaic: ['apps/mosaic'], notes: ['apps/notes'], office: ['apps/office'], reader: ['apps/reader'], settings: ['apps/settings'],
  player: ['taliesin'], vault: ['bainha'], studio: ['studio'], browser: ['apps/browser'],
};

export const DEFAULT_DOCK = ['browser', 'apps', 'ai', 'files', 'notes', 'agenda', 'mail', 'chat', 'settings', 'trash'];
// ícone do app pelo que o registro define (ex.: `browser` usa o ⌂ da Avalon); fallback pelo id
export const iconSvg = (id) => `<svg viewBox="0 0 24 24" aria-hidden="true">${APPS[id]?.icon || I[id] || ''}</svg>`;
