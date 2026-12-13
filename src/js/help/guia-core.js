// Guia (decisão #136, ROADMAP 0.2): conteúdo da ajuda e busca, sem DOM. Testado em tests/js/guia-core.test.mjs.
// Cada tópico tem itens { t, texto, kbd?, abrir? }; `abrir` = { app, payload? } vira um botão que abre o lugar de verdade.
// O texto descreve só o que existe: o que ainda não foi verificado fica em "Limites conhecidos" (de docs/STATUS.md).

export const TOPICOS = [
  {
    id: 'comecar', titulo: 'Primeiros passos', icone: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    itens: [
      { id: 'senha', t: 'Defina uma senha para a sessão', texto: 'Com senha, o Excalibur abre bloqueado e você pode bloquear a tela com ⌃⇧L. A senha fica só neste computador, guardada como hash.', abrir: { app: 'settings', payload: { section: 'conta' } } },
      { id: 'cofre', t: 'Crie o Cofre', texto: 'Senhas, chaves de API e tokens ficam só no Cofre, cifrados com a sua senha mestra e uma Secret Key. Guarde o Kit de Emergência fora do computador.', abrir: { app: 'vault' } },
      { id: 'aparencia', t: 'Escolha tema, cor e papel de parede', texto: 'Claro, escuro ou híbrido (Dock, Albion e colunas escuras com janelas claras), cor de destaque e fundo da Mesa e da tela de bloqueio.', abrir: { app: 'settings', payload: { section: 'aparencia' } } },
      { id: 'dock', t: 'Arrume a Dock', texto: 'Arraste os ícones para reordenar; clique com o botão direito num ícone para o menu do app. Posição, tamanho e estilo ficam em Ajustes › Mesa e Dock. Todos os apps estão no Merlim.', abrir: { app: 'settings', payload: { section: 'mesa' } } },
      { id: 'nova', t: 'Ligue a Nova com um modelo local', texto: 'A Nova conversa com um modelo que roda no seu computador (Ollama ou o modelo embutido). Nada sai da máquina sem você escolher um provedor.', abrir: { app: 'ai' } },
      { id: 'busca', t: 'Busque qualquer coisa com ⌘K', texto: 'Apps, arquivos, notas, favoritos e endereços na mesma caixa. ⌥Espaço abre a Nova rápida em qualquer lugar.', kbd: '⌘K' },
    ],
  },
  {
    id: 'janelas', titulo: 'Mesa, janelas e espaços', icone: '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M3 8h18"/>',
    itens: [
      { t: 'Mesa: seus arquivos no fundo da tela', texto: 'A Mesa mostra a pasta Mesa do computador. Botão direito no fundo: nova pasta, colar, organizar por nome, tipo, data ou tamanho, e pôr apps. Arraste para mudar de lugar, para dentro de uma pasta, para um app na Dock ou para a janela dele. Com ⌥, arrastar copia.', kbd: '⌃⌥D', abrir: { app: 'settings', payload: { section: 'mesa' } } },
      { t: 'Teclas da Mesa', texto: 'Espaço mostra o arquivo sem abrir; Enter renomeia no Mac (F2 nos outros); ⌘D duplica, ⌘C, ⌘X e ⌘V copiam, recortam e colam; ⌘⌫ manda para a Lixeira; ⌘Z desfaz; ⇧⌘N cria uma pasta. Digitar o começo do nome escolhe o item.' },
      { t: 'Visão geral das janelas', texto: 'Aperte Shift duas vezes, use o primeiro botão da Dock ou role para cima sobre a Dock. Dentro dela: ← → trocam de espaço, 1 a 9 vão direto, ⇧← ⇧→ levam a janela junto, Tab escolhe, Enter abre e Esc fecha. No trackpad, pince com dois dedos sobre a Mesa.', kbd: '⇧⇧' },
      { t: 'Albion', texto: 'Aperte Ctrl ou ⌘ duas vezes (a mesma tecla, rápido) para abrir e fechar a Albion — agenda, calculadora, mídia e avisos — sem tirar as mãos do teclado.', kbd: '⌃⌃ ⌘⌘' },
      { t: 'Espaços', texto: 'Cada espaço tem as próprias janelas. Crie com "+" na visão geral e arraste uma janela até outro espaço para movê-la. No Mac, ⌃⌥← e ⌃⌥→ trocam de espaço.', kbd: '⌃⌥← ⌃⌥→' },
      { t: 'Maximizar e modo foco', texto: '⌃⌘↑ maximiza ou restaura a janela em foco; maximizada, a barra dela vira a faixa do topo. ⌃⌘F esconde também a faixa até o ponteiro tocar a borda de cima.', kbd: '⌃⌘↑ ⌃⌘F' },
      { t: 'Encaixar à esquerda ou à direita', texto: 'Arraste a janela até a borda da tela ou use ⌃⌘← e ⌃⌘→ para dividir a tela entre duas janelas.', kbd: '⌃⌘← ⌃⌘→' },
      { t: 'Modo Excalibur', texto: 'Tela cheia como sistema principal: no Mac, a barra de menus e a Dock do macOS somem e ⌘Tab mostra as janelas do Excalibur. Para sair, segure Esc por 2 segundos, use o menu Sistema da Albion ou ⌃⌘E (F11 fora do Mac). ⌥⌘Esc continua valendo.', kbd: '⌃⌘E', abrir: { app: 'settings', payload: { section: 'geral' } } },
      { t: 'Colunas que encolhem', texto: 'O botão no alto da coluna da esquerda deixa só os ícones (Acervo, Notas, Courier, Cofre, Ajustes e outros). Cada app lembra a escolha.' },
    ],
  },
  {
    id: 'atalhos', titulo: 'Atalhos de teclado', icone: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
    itens: [
      ['⌘K', 'Busca universal'], ['⌥Espaço', 'Nova rápida'], ['⌃⌥Espaço', 'Traz o Excalibur com a busca, mesmo em outro app (se ligado nos Ajustes)'],
      ['⌘T', 'Nova aba na Avalon'], ['⌘L', 'Barra de endereço'], ['⌘W', 'Fechar aba ou janela'], ['⌘O', 'Abrir arquivo'],
      ['⌘M', 'Minimizar janela'], ['⌃⌘↑', 'Maximizar ou restaurar'], ['⌃⌘F', 'Modo foco'], ['⌃⌘← ⌃⌘→', 'Encaixar à esquerda ou à direita'],
      ['⇧⇧', 'Visão geral das janelas'], ['⌃⌥D', 'Mostrar a Mesa ou trazer as janelas de volta'], ['⌃⌘E', 'Modo Excalibur'], ['Segure Esc', 'Sair do Modo Excalibur'], ['⌘Tab', 'Alternar janelas (no Modo Excalibur)'],
      ['⌘,', 'Ajustes'], ['⌃⇧L', 'Bloquear a tela'], ['⌘?', 'Este Guia'],
    ].map(([kbd, t]) => ({ t, kbd, texto: '' })),
  },
  {
    id: 'privacidade', titulo: 'Privacidade e segurança', icone: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
    itens: [
      { t: 'Nada sai sem você pedir', texto: 'Sem telemetria, sem estatísticas de uso, sem anúncios. Fontes e ícones são servidos do próprio app; a previsão do tempo e a verificação de atualização só consultam a rede quando você liga ou clica.' },
      { t: 'Segredos só no Cofre', texto: 'Senhas de e-mail, tokens e chaves de API nunca vão para configurações ou registros: ficam no Cofre (Argon2id e AES-256-GCM). A Nova nunca lê o Cofre.', abrir: { app: 'vault' } },
      { t: 'Páginas da web isoladas', texto: 'As abas da Avalon não têm nenhuma permissão sobre o Excalibur. O bloqueador de rastreadores e o Modo Limpo ficam no menu da Avalon; o Tor e os dados de navegação, no app Segurança.', abrir: { app: 'privacy' } },
      { t: 'Tor de verdade ou nada', texto: 'O escudo Tor só aparece como ativo depois de o próprio Tor confirmar a conexão. Sem o Tor instalado, a Avalon avisa em vez de fingir.' },
      { t: 'Arquivos confinados e Lixeira', texto: 'Os apps só tocam na sua pasta pessoal, nunca em .ssh, .gnupg nem nos dados do Cofre. Apagar um arquivo manda para a Lixeira do Excalibur, de onde ele volta.', abrir: { app: 'trash' } },
    ],
  },
  { id: 'apps', titulo: 'Apps', icone: '<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>', itens: [] },
  {
    id: 'limites', titulo: 'Limites conhecidos', icone: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5h.01"/>',
    itens: [
      { t: 'Courier, Arauto e Tavola', texto: 'Ainda não foram validados com contas reais de e-mail nem entre dois computadores em redes diferentes. O Arauto ainda não convida nem sincroniza pela rede local: por enquanto cada servidor fica só neste computador.' },
      { t: 'Rede', texto: 'A varredura precisa da permissão de Rede Local do macOS. Só sub-redes até /22; aparelhos com endereço MAC privado podem aparecer como novos.' },
      { t: 'USB', texto: 'Bloquear e somente leitura estão desligados: sem uma extensão de segurança do sistema, nada é bloqueado de verdade. Ainda não testado com um pendrive.' },
      { t: 'Modo Excalibur fora do Mac', texto: 'No Windows e no Linux é só a tela cheia: o sistema continua dono de Alt+Tab e de Ctrl+Alt+Del. Com o foco numa página da Avalon, o alternador e o Esc segurado não respondem.' },
      { t: 'Distribuição', texto: 'O app ainda não é assinado nem notarizado pela Apple, e os motores do Escritório são compilados à parte.' },
    ],
  },
];

/** O que cada app faz, numa linha (para o tópico Apps e a busca). App sem linha aqui aparece só com o nome. */
export const DESCRICAO = {
  apps: 'Todos os apps por categoria, e as Utilidades (área de transferência, trechos, monitor, OCR).', browser: 'Navegador com abas, favoritos, downloads, bloqueador e Tor.',
  ai: 'Assistente com modelo local; só usa o contexto que você adiciona.', files: 'Arquivos da pasta pessoal, Dropbox e a Lixeira.',
  notes: 'Notas em Markdown, com pastas, etiquetas e favoritas.', code: 'Editor de código com explorador, busca no projeto, abas e editor dividido.', git: 'Repositórios Git e GitHub.',
  camelot: 'Gestão da empresa: CRM, vendas, PDV, faturamento, compras, estoque, financeiro, RH e folha, marketing e contatos, com grade de módulos.', player: 'Músicas e vídeos, com biblioteca e fila.',
  library: 'Livros EPUB e PDF, com estante e progresso.', reader: 'Leitor de PDF, imagens e páginas salvas.',
  office: 'Documento, Planilha e Apresentação (.docx, .xlsx, .pptx).', editor: 'Texto simples e código, um arquivo por janela.',
  studio: 'Foto, Vetor e Página.', typeface: 'Fontes do Google Fonts, baixadas uma vez e usadas localmente.', mosaic: 'Coleções de imagens de inspiração.',
  cloud: 'Pastas dos serviços de nuvem encontrados no computador.', fluxo: 'Quadros com listas e cartões.', grafo: 'O mapa de como notas, pessoas, agenda, cartões e arquivos se ligam, e o que está solto.', agenda: 'Compromissos com avisos.', chess: 'Xadrez com PGN e motor.',
  expenses: 'Finanças pessoais por categoria, com a regra 50/30/20 e CSV.', mail: 'E-mail IMAP e SMTP, com HTML isolado e imagens remotas bloqueadas.', chat: 'Contatos e mensagens cifradas ponta a ponta (Nostr, NIP-17).',
  rede: 'Aparelhos na rede local e tráfego deste computador.', meet: 'Equipes, canais e chamadas de vídeo ponto a ponto.',
  vault: 'Senhas e segredos cifrados.', usb: 'Aparelhos e unidades USB: ejetar, formatar, homologar.', privacy: 'Rede Tor, verificada antes de se declarar ativa, e dados de navegação.',
  settings: 'Aparência, Dock, Albion, conta, rede e privacidade.', trash: 'Arquivos apagados, para restaurar ou apagar de vez.', torrents: 'BitTorrent com conferência de peças.',
  help: 'Esta ajuda: primeiros passos, atalhos e limites conhecidos.',
};

/** Tópico Apps a partir do registro ({ id: { title } }), em ordem alfabética, sem o próprio Guia. */
export function itensApps(apps) {
  return Object.entries(apps).filter(([id]) => id !== 'help')
    .map(([id, a]) => ({ t: a.title, texto: DESCRICAO[id] || '', abrir: { app: id } }))
    .sort((a, b) => a.t.localeCompare(b.t, 'pt-BR'));
}

export const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Busca em todos os tópicos: cada palavra do termo precisa aparecer no título, no texto ou no atalho do item
 *  (sem acento, sem diferença de maiúsculas). Devolve só os tópicos com resultado, na ordem original. */
export function buscar(topicos, termo) {
  const palavras = semAcento(termo).split(/\s+/).filter(Boolean);
  if (!palavras.length) return topicos;
  return topicos.map((tp) => ({ ...tp, itens: tp.itens.filter((it) => {
    const alvo = semAcento(`${tp.titulo} ${it.t} ${it.texto} ${it.kbd || ''}`);
    return palavras.every((p) => alvo.includes(p));
  }) })).filter((tp) => tp.itens.length);
}

/** Progresso dos primeiros passos: `feitos` = Set dos ids conferidos de verdade (senha, Cofre…). */
export function progresso(itens, feitos) {
  const conferiveis = itens.filter((i) => i.id && CONFERIVEIS.includes(i.id));
  return { feitos: conferiveis.filter((i) => feitos.has(i.id)).length, total: conferiveis.length };
}
/** Passos que o Guia consegue conferir no sistema (os outros só têm o botão de abrir). */
export const CONFERIVEIS = ['senha', 'cofre'];
