// Faixa de opções da Apresentação: guias e grupos na ordem do PowerPoint; cada linha é "comando do motor|rótulo|forma".
// Formas: g = botão grande · (vazio) = pequeno · m:nome = abre menu · d:nome = abre caixa · s:nome = lista/galeria · t = liga/desliga
// Comando terminado em ! aparece apagado ("ainda não disponível"). Guias com `quando` só aparecem no contexto (forma, imagem, tabela, gráfico, diagrama, mestre).
const G = (nome, linhas, caixa = '') => ({ nome, caixa, itens: linhas.trim().split('\n').map((l) => { const [id, rotulo, forma = ''] = l.trim().split('|'); return { id: id.replace('!', ''), rotulo, forma, falta: id.endsWith('!') }; }) });

const FONTE = G('Fonte', `format.font|Fonte|s:fonte
  format.size|Tamanho da fonte|s:tamanho
  format.grow|Aumentar tamanho da fonte
  format.shrink|Diminuir tamanho da fonte
  format.clear|Limpar toda a formatação
  format.bold|Negrito|t
  format.italic|Itálico|t
  format.underline|Sublinhado|t
  format.textShadow|Sombra do texto|t
  format.strikethrough|Tachado|t
  format.spacing|Espaçamento entre caracteres|m:espacamentochar
  format.case|Maiúsculas e minúsculas|m:maiusculas
  format.highlight|Cor de realce do texto|s:realce
  format.color|Cor da fonte|s:cor`, 'fonte');
const PARAGRAFO = G('Parágrafo', `format.bullets|Marcadores|t m:marcadores
  format.numbering|Numeração|t m:numeracao
  format.outdent|Diminuir nível da lista
  format.indent|Aumentar nível da lista
  format.lineSpacing|Espaçamento entre linhas|m:espacamento
  format.alignLeft|Alinhar à esquerda|t
  format.alignCenter|Centralizar|t
  format.alignRight|Alinhar à direita|t
  format.justify|Justificar|t
  format.columns|Colunas|m:colunas
  format.direction|Direção do texto|m:direcao
  format.anchor|Alinhar texto|m:ancora
  smartArt.fromText|Converter em diagrama|m:paradiagrama`, 'paragrafo');

export const FAIXA = [
  { id: 'inicio', nome: 'Página Inicial', grupos: [
    G('Área de Transferência', `edit.paste|Colar|g m:colar
      edit.cut|Recortar
      edit.copy|Copiar
      format.painter|Pincel de Formatação|t`),
    G('Slides', `slide.new|Novo Slide|g m:novoslide
      slide.layout|Layout|m:layouts
      slide.reset|Redefinir
      section.add|Seção|m:secao`),
    FONTE, PARAGRAFO,
    G('Desenho', `shape.insert|Formas|g m:formas
      arrange.menu|Organizar|g m:organizar
      shape.quickStyle|Estilos Rápidos|g s:estilosrapidos
      shape.fill|Preenchimento da forma|s:preenchimento
      shape.line|Contorno da forma|s:contorno
      shape.effects|Efeitos de forma|m:efeitosforma`),
    G('Edição', `text.find|Localizar|d:localizar
      text.replace|Substituir|d:substituir
      edit.selectAll|Selecionar|m:selecionar`),
    G('Designer', `design.ideas|Ideias de Design|g d:ideias`),
  ] },
  { id: 'inserir', nome: 'Inserir', grupos: [
    G('Slides', `slide.new|Novo Slide|g m:novoslide
      slide.reuse|Reutilizar Slides|d:reutilizar`),
    G('Tabelas', `insert.table|Tabela|g s:tabela`),
    G('Imagens', `insert.picture|Imagens|g
      insert.photoAlbum|Álbum de Fotografias|d:album`),
    G('Ilustrações', `shape.insert|Formas|m:formas
      insert.icon|Ícones|d:icones
      insert.smartArt|Diagrama|m:diagrama
      insert.chart|Gráfico|m:grafico`),
    G('Links', `insert.zoom|Zoom|m:zoominserir
      insert.hyperlink|Link|d:link
      shape.action|Ação|d:acao`),
    G('Comentários', `comment.add|Comentário|g d:comentario`),
    G('Texto', `insert.textBox|Caixa de Texto|g
      design.headerFooter|Cabeçalho e Rodapé|d:rodape
      insert.wordArt|Texto Decorativo|m:wordart
      insert.dateTime|Data e Hora|d:datahora
      insert.slideNumber|Número do Slide`),
    G('Símbolos', `insert.symbol|Símbolo|g s:simbolo`),
    G('Mídia', `insert.video|Vídeo|g
      insert.audio|Áudio|g`),
  ] },
  { id: 'desenhar', nome: 'Desenhar', grupos: [
    G('Ferramentas', `tool.select|Selecionar|g t
      tool.pen|Caneta|g t
      tool.highlighter|Marca-texto|g t
      tool.eraser|Borracha|g t`),
    G('Converter', `draw.inkToShape|Tinta em Forma|g`),
  ] },
  { id: 'design', nome: 'Design', grupos: [
    G('Temas', `design.theme|Temas|g m:temas
      design.variant|Variantes|m:variantes
      design.colors|Cores|m:cores
      design.fonts|Fontes|m:fontestema
      design.effects|Efeitos|m:efeitostema`),
    G('Personalizar', `design.slideSize|Tamanho do Slide|g m:tamanhoslide
      design.background|Formatar Plano de Fundo|g d:fundo
      design.hideBackgroundGraphics|Ocultar Gráficos de Fundo|t`),
    G('Designer', `design.ideas|Ideias de Design|g d:ideias`),
  ] },
  { id: 'transicoes', nome: 'Transições', grupos: [
    G('Visualização', `transition.preview|Visualizar|g`),
    G('Transição para este Slide', `transition.set|Transições|g m:transicoes
      transition.options|Opções de Efeito|g m:opcoestransicao`),
    G('Intervalo', `transition.sound|Som|m:som
      transition.duration|Duração|d:duracaotransicao
      transition.applyAll|Aplicar a Todos
      transition.onClick|Ao clicar com o mouse|t
      transition.after|Após|d:apos`),
  ] },
  { id: 'animacoes', nome: 'Animações', grupos: [
    G('Visualização', `animation.preview|Visualizar|g`),
    G('Animação', `animation.set|Animações|g m:animacoes
      animation.options|Opções de Efeito|g m:opcoesanimacao`),
    G('Animação Avançada', `animation.add|Adicionar Animação|g m:adicionaranimacao
      animation.pane|Painel de Animação|t
      animation.painter|Pincel de Animação|t`),
    G('Intervalo', `animation.start|Iniciar|m:iniciar
      animation.timing|Duração e Atraso|d:intervaloanimacao
      animation.earlier!|Mover Antes
      animation.later!|Mover Depois`),
  ] },
  { id: 'apresentacao', nome: 'Apresentação de Slides', grupos: [
    G('Iniciar Apresentação de Slides', `show.fromStart|Do Começo|g
      show.fromCurrent|Do Slide Atual|g
      show.customShow|Apresentação Personalizada|g d:personalizada`),
    G('Configurar', `show.setup|Configurar Apresentação|g d:configurar
      slide.hide|Ocultar Slide|g t`),
  ] },
  { id: 'revisao', nome: 'Revisão', grupos: [
    G('Revisão de Texto', `review.spelling|Ortografia|g d:ortografia
      review.thesaurus|Dicionário de Sinônimos|d:sinonimos`),
    G('Acessibilidade', `review.accessibility|Verificar Acessibilidade|g d:acessibilidade`),
    G('Idioma', `format.language|Idioma|g m:idioma`),
    G('Comentários', `comment.add|Novo Comentário|g d:comentario
      comment.delete|Excluir|m:excluircomentario
      comment.prev|Anterior
      comment.next|Próximo
      view.comments|Mostrar Comentários|t`),
    G('Comparar', `review.compare|Comparar|g d:comparar
      review.endCompare|Encerrar Revisão`),
  ] },
  { id: 'exibir', nome: 'Exibir', grupos: [
    G('Modos de Exibição de Apresentação', `view.normal|Normal|g t
      view.sorter|Classificação de Slides|g t
      view.notesPage|Anotações|g t
      view.reading|Modo de Exibição de Leitura|g t`),
    G('Modos de Exibição Mestres', `view.slideMaster|Slide Mestre|g
      view.handoutMaster|Folheto Mestre|g
      view.notesMaster|Anotações Mestras|g`),
    G('Mostrar', `view.ruler!|Régua|t
      view.gridlines|Linhas de Grade|t
      view.guides!|Guias|t
      view.notes|Anotações|t`),
    G('Zoom', `view.zoom|Zoom|g d:zoom
      view.fit|Ajustar à Janela|g`),
  ] },
  { id: 'forma', nome: 'Formato da Forma', quando: 'forma', grupos: [
    G('Inserir Formas', `shape.insert|Formas|m:formas
      shape.change|Alterar Forma|m:trocaforma
      shape.editPoints|Editar Pontos|t
      insert.textBox|Caixa de Texto
      shape.merge|Mesclar Formas|m:mesclar`),
    G('Estilos de Forma', `shape.quickStyle|Estilos Rápidos|g s:estilosrapidos
      shape.fill|Preenchimento da forma|s:preenchimento
      shape.line|Contorno da forma|s:contorno
      shape.effects|Efeitos de forma|m:efeitosforma`),
    G('Estilos de Texto Decorativo', `format.textWarp|Transformar|m:transformar
      format.textOutline|Contorno do texto|s:contornotexto
      format.color|Preenchimento do texto|s:cor`),
    G('Acessibilidade', `shape.altText|Texto Alt|g d:textoalt`),
    G('Organizar', `arrange.bringForward|Avançar|m:avancar
      arrange.sendBackward|Recuar|m:recuar
      selection.pane|Painel de Seleção|t
      arrange.align|Alinhar|m:alinhar
      arrange.group|Agrupar|m:agrupar
      arrange.rotate|Girar|m:girar`),
    G('Tamanho', `shape.sizePosition|Tamanho e Posição|g d:tamanho`),
  ] },
  { id: 'imagem', nome: 'Formato da Imagem', quando: 'imagem', grupos: [
    G('Ajustar', `picture.removeBackground|Remover Plano de Fundo|g
      picture.adjust|Correções|m:correcoes
      picture.recolor|Cor|m:recolorir
      picture.artisticEffect|Efeitos Artísticos|m:artisticos
      picture.transparency|Transparência|m:transparencia
      picture.compress|Compactar Imagens|d:compactar
      picture.change|Alterar Imagem
      picture.reset|Redefinir Imagem`),
    G('Estilos de Imagem', `picture.style|Estilos de Imagem|g m:estilosimagem
      shape.line|Borda da Imagem|s:contorno
      shape.effects|Efeitos de Imagem|m:efeitosforma`),
    G('Acessibilidade', `shape.altText|Texto Alt|g d:textoalt`),
    G('Organizar', `arrange.bringForward|Avançar|m:avancar
      arrange.sendBackward|Recuar|m:recuar
      selection.pane|Painel de Seleção|t
      arrange.align|Alinhar|m:alinhar
      arrange.group|Agrupar|m:agrupar
      arrange.rotate|Girar|m:girar`),
    G('Tamanho', `picture.crop|Cortar|g d:cortar
      shape.sizePosition|Tamanho e Posição|d:tamanho`),
  ] },
  { id: 'tabdesign', nome: 'Design da Tabela', quando: 'tabela', grupos: [
    G('Opções de Estilo de Tabela', `look.headerRow|Linha de Cabeçalho|t
      look.firstColumn|Primeira Coluna|t
      look.totalRow|Linha de Totais|t
      look.lastColumn|Última Coluna|t
      look.bandedRows|Linhas em Tiras|t
      look.bandedColumns|Colunas em Tiras|t`),
    G('Estilos de Tabela', `table.style|Estilos de Tabela|g s:estilotabela
      table.cellFill|Sombreamento|s:sombratabela
      table.borders|Bordas|m:bordastabela`),
  ] },
  { id: 'tablayout', nome: 'Layout', quando: 'tabela', grupos: [
    G('Linhas e Colunas', `table.deleteRow|Excluir|g m:exctabela
      table.insertRowAbove|Inserir Acima
      table.insertRowBelow|Inserir Abaixo
      table.insertColumnLeft|Inserir à Esquerda
      table.insertColumnRight|Inserir à Direita`),
    G('Mesclar', `table.merge|Mesclar Células
      table.split|Dividir Células`),
    G('Tamanho da Célula', `table.distributeRows|Distribuir Linhas
      table.distributeColumns|Distribuir Colunas
      table.cellMargins|Margens da Célula|m:margenscelula`),
    G('Alinhamento', `table.alignLeft|Alinhar à esquerda
      table.alignCenter|Centralizar
      table.alignRight|Alinhar à direita
      table.alignTop|Alinhar em cima
      table.alignMiddle|Centralizar verticalmente
      table.alignBottom|Alinhar embaixo`),
  ] },
  { id: 'grafico', nome: 'Design do Gráfico', quando: 'grafico', grupos: [
    G('Layouts de Gráfico', `chart.options|Adicionar Elemento|g m:elementosgrafico`),
    G('Dados', `chart.data|Editar Dados|g d:dadosgrafico`),
    G('Tipo', `chart.type|Alterar Tipo de Gráfico|g m:tipografico`),
  ] },
  { id: 'diagrama', nome: 'Design do Diagrama', quando: 'diagrama', grupos: [
    G('Criar Gráfico', `smartArt.addNode|Adicionar Forma|g
      smartArt.promote|Promover
      smartArt.demote|Rebaixar
      smartArt.nodes|Painel de Texto|d:textodiagrama`),
    G('Layouts', `smartArt.layout|Layouts|g m:layoutdiagrama`),
    G('Estilos', `smartArt.colors|Alterar Cores|g m:coresdiagrama
      smartArt.style|Estilos|g m:estilosdiagrama`),
    G('Converter', `smartArt.toText|Converter em Texto
      smartArt.toShapes|Converter em Formas`),
  ] },
  { id: 'mestre', nome: 'Slide Mestre', quando: 'mestre', grupos: [
    G('Editar Mestre', `master.insertLayout|Inserir Layout|g
      master.deleteLayout|Excluir
      master.renameLayout|Renomear|d:renomearlayout
      master.preserve|Preservar|t`),
    G('Layout Mestre', `master.insertPlaceholder|Inserir Espaço Reservado|g m:espacoreservado
      master.title!|Título|t
      master.footers!|Rodapés|t`),
    G('Editar Tema', `design.theme|Temas|g m:temas
      design.colors|Cores|m:cores
      design.fonts|Fontes|m:fontestema`),
    G('Fechar', `view.closeMaster|Fechar Modo de Exibição Mestre|g`),
  ] },
];
