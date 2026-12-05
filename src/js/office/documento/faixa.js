// Faixa de opções do Documento: guias e grupos na ordem do Word; cada linha é "comando do motor|rótulo|forma".
// Formas: g = botão grande · (vazio) = pequeno · m:nome = abre menu · d:nome = abre caixa · s:nome = lista/galeria · t = liga/desliga
// Guias com `quando` só aparecem no contexto (tabela, imagem, forma, equação, cabeçalho, gráfico).
const G = (nome, linhas, caixa = '') => ({ nome, caixa, itens: linhas.trim().split('\n').map((l) => { const [id, rotulo, forma = ''] = l.trim().split('|'); return { id: id.replace('!', ''), rotulo, forma, falta: id.endsWith('!') }; }) });

export const FAIXA = [
  { id: 'inicio', nome: 'Página Inicial', grupos: [
    G('Área de Transferência', `edit.paste|Colar|g m:colar
      edit.cut|Recortar
      edit.copy|Copiar
      edit.formatPainter|Pincel de Formatação|t`, 'area'),
    G('Fonte', `format.font|Fonte|s:fonte
      format.size|Tamanho da fonte|s:tamanho
      format.growFont|Aumentar tamanho da fonte
      format.shrinkFont|Diminuir tamanho da fonte
      format.changeCase|Maiúsculas e minúsculas|m:maiusculas
      format.clear|Limpar toda a formatação
      format.bold|Negrito|t
      format.italic|Itálico|t
      format.underline|Sublinhado|t m:sublinhado
      format.strikethrough|Tachado|t
      format.subscript|Subscrito|t
      format.superscript|Sobrescrito|t
      format.textEffects|Efeitos de texto|m:efeitos
      format.highlight|Cor de realce do texto|s:realce
      format.color|Cor da fonte|s:cor`, 'fonte'),
    G('Parágrafo', `para.bullets|Marcadores|t m:marcadores
      para.numbering|Numeração|t m:numeracao
      para.multilevel|Lista de vários níveis|m:multinivel
      para.outdent|Diminuir recuo
      para.indent|Aumentar recuo
      para.sort|Classificar|d:classificar
      view.marks|Mostrar tudo|t
      para.alignLeft|Alinhar à esquerda|t
      para.alignCenter|Centralizar|t
      para.alignRight|Alinhar à direita|t
      para.justify|Justificar|t
      para.lineSpacing|Espaçamento de linha e parágrafo|m:espacamento
      para.shading|Sombreamento|s:sombra
      para.borders|Bordas|m:bordas`, 'paragrafo'),
    G('Estilos', `para.style|Estilos|s:estilos
      view.stylesPane|Painel de estilos|t`, 'estilos'),
    G('Edição', `edit.find|Localizar|d:localizar
      edit.replace|Substituir|d:substituir
      select.all|Selecionar|m:selecionar`),
    G('Revisor', `review.spelling|Ortografia e gramática|g d:ortografia`),
  ] },
  { id: 'inserir', nome: 'Inserir', grupos: [
    G('Páginas', `insert.coverPage|Folha de Rosto|d:capa
      insert.blankPage|Página em Branco
      insert.pageBreak|Quebra de Página`),
    G('Tabelas', `insert.table|Tabela|g s:tabela`),
    G('Ilustrações', `insert.picture|Imagens|g
      insert.shape|Formas|m:formas
      insert.icon|Ícones|d:icones
      insert.smartArt|Diagrama|m:diagrama
      insert.chart|Gráfico|m:grafico`),
    G('Links', `insert.link|Link|d:link
      insert.bookmark|Indicador|d:indicador
      insert.crossReference|Referência cruzada|d:refcruzada`),
    G('Comentários', `review.newComment|Comentário|g d:comentario`),
    G('Cabeçalho e Rodapé', `insert.header|Cabeçalho|m:cabecalho
      insert.footer|Rodapé|m:rodape
      insert.pageNumber|Número de Página|m:numpagina`),
    G('Texto', `insert.textBox|Caixa de Texto|g
      insert.quickParts|Partes Rápidas|m:partes
      insert.wordArt|Texto decorativo|d:wordart
      insert.dropCap|Letra Capitular|m:capitular
      insert.signatureLine|Linha de assinatura|d:assinatura
      insert.dateTime|Data e Hora|d:datahora
      insert.textFromFile|Texto do arquivo|d:textoarquivo`),
    G('Símbolos', `insert.equation|Equação|m:equacao
      insert.symbol|Símbolo|s:simbolo`),
  ] },
  { id: 'desenhar', nome: 'Desenhar', grupos: [
    G('Ferramentas', `draw.select|Selecionar|t
      draw.lasso|Seleção com laço|t
      draw.eraser|Borracha|t`),
    G('Canetas', `draw.pen|Caneta|g t
      draw.pencil|Lápis|g t
      draw.highlighter|Marca-texto|g t`),
    G('Converter', `draw.inkToShape|Tinta em forma|t
      draw.convertInk|Converter em formas`),
    G('Reproduzir', `draw.replay|Reprodução de tinta`),
  ] },
  { id: 'design', nome: 'Design', grupos: [
    G('Formatação do Documento', `design.theme|Temas|g m:temas
      design.styleSet|Conjunto de estilos|m:conjuntos
      design.themeColors|Cores|m:corestema
      design.themeFonts|Fontes|m:fontestema
      design.paragraphSpacing|Espaçamento entre parágrafos|m:espacodesign
      design.setDefault|Definir como Padrão`),
    G('Plano de Fundo da Página', `design.watermark|Marca-d'água|g m:marcadagua
      design.pageColor|Cor da Página|g s:corpagina
      design.pageBorders|Bordas de Página|g d:bordaspagina`),
  ] },
  { id: 'layout', nome: 'Layout', grupos: [
    G('Configurar Página', `layout.margins|Margens|g m:margens
      layout.orientation|Orientação|g m:orientacao
      layout.size|Tamanho|g m:tamanho
      layout.columns|Colunas|g m:colunas
      layout.break|Quebras|m:quebras
      layout.lineNumbers|Números de Linha|m:numlinhas
      layout.hyphenation|Hifenização|m:hifenizacao`, 'pagina'),
    G('Parágrafo', `para.indents|Recuos|d:recuos
      para.spacing|Espaçamento|d:espacos`, 'paragrafo'),
    G('Organizar', `arrange.position|Posição|m:posicao
      arrange.wrap|Quebra de texto automática|m:quebratexto
      arrange.bringForward|Avançar
      arrange.sendBackward|Recuar
      arrange.selectionPane|Painel de Seleção
      arrange.align|Alinhar|m:alinharobj
      arrange.group|Agrupar
      arrange.ungroup|Desagrupar
      arrange.rotate|Girar|m:girar`),
  ] },
  { id: 'referencias', nome: 'Referências', grupos: [
    G('Sumário', `references.toc|Sumário|g m:sumario
      references.addText|Adicionar Texto|m:nivel
      references.updateToc|Atualizar Sumário`),
    G('Notas de Rodapé', `references.footnote|Inserir Nota de Rodapé|g
      references.endnote|Inserir Nota de Fim
      references.nextFootnote|Próxima Nota de Rodapé
      references.notes|Mostrar Notas`),
    G('Citações e Bibliografia', `references.citation|Inserir Citação|g d:citacao
      references.sources|Gerenciar Fontes|d:fontes
      references.citationStyle|Estilo|m:estilocitacao
      references.bibliography|Bibliografia|m:bibliografia`),
    G('Legendas', `references.caption|Inserir Legenda|g d:legenda
      references.tableOfFigures|Inserir Índice de Ilustrações
      references.updateFigures|Atualizar Tabela
      insert.crossReference|Referência Cruzada|d:refcruzada`),
    G('Índice', `references.markEntry|Marcar Entrada|g d:entrada
      references.index|Inserir Índice|d:indice
      references.updateIndex|Atualizar Índice`),
  ] },
  { id: 'correspondencias', nome: 'Correspondências', grupos: [
    G('Criar', `mailings.envelopes|Envelopes|g d:envelope
      mailings.labels|Etiquetas|g d:etiquetas`),
    G('Iniciar Mala Direta', `mailings.start|Iniciar Mala Direta|g m:maladireta
      mailings.recipients|Selecionar Destinatários|g d:destinatarios
      mailings.editRecipients|Editar Lista de Destinatários|d:listadest`),
    G('Gravar e Inserir Campos', `mailings.highlightFields|Realçar Campos de Mesclagem|t
      mailings.addressBlock|Bloco de Endereço
      mailings.greetingLine|Linha de Saudação
      mailings.insertField|Inserir Campo de Mesclagem|m:campomala`),
    G('Visualizar Resultados', `mailings.preview|Visualizar Resultados|g t
      mailings.first|Primeiro registro
      mailings.previous|Registro anterior
      mailings.next|Próximo registro
      mailings.last|Último registro`),
    G('Concluir', `mailings.finish|Concluir e Mesclar|g`),
  ] },
  { id: 'revisao', nome: 'Revisão', grupos: [
    G('Revisão de Texto', `review.spelling|Ortografia e Gramática|g d:ortografia
      review.thesaurus|Dicionário de Sinônimos|d:sinonimos
      review.wordCount|Contar Palavras|d:contagem`),
    G('Fala', `review.readAloud|Ler em Voz Alta|g t`),
    G('Acessibilidade', `file.accessibility|Verificar Acessibilidade|g d:acessibilidade`),
    G('Idioma', `review.language|Idioma|g m:idioma`),
    G('Comentários', `review.newComment|Novo Comentário|g d:comentario
      review.deleteComment|Excluir
      review.previousComment|Anterior
      review.nextComment|Próximo
      view.commentsPane|Mostrar Comentários|t`),
    G('Controle', `review.trackChanges|Controlar Alterações|g t
      review.showMarkup|Mostrar Marcações|t
      review.changes|Painel de Revisão`),
    G('Alterações', `review.accept|Aceitar|g m:aceitar
      review.reject|Rejeitar|m:rejeitar
      review.previousChange|Anterior
      review.nextChange|Próxima`),
    G('Comparar', `review.compare|Comparar|g d:comparar`),
    G('Proteger', `review.restrict|Restringir Edição|g d:restringir`),
  ] },
  { id: 'exibir', nome: 'Exibir', grupos: [
    G('Modos de Exibição', `view.readMode|Modo de Leitura|g t
      view.printLayout|Layout de Impressão|g t
      view.webLayout|Layout da Web|t
      view.outline|Estrutura de Tópicos|t
      view.draft|Rascunho|t`),
    G('Imersivo', `view.focus|Foco|g t
      view.immersive|Leitura Avançada|t`),
    G('Mostrar', `view.ruler|Régua|t
      view.gridlines|Linhas de Grade|t
      view.navigationPane|Painel de Navegação|t`),
    G('Zoom', `view.zoom|Zoom|g d:zoom
      view.zoom100|100%|g
      view.onePage|Uma Página
      view.multiplePages|Várias Páginas
      view.pageWidth|Largura da Página`),
    G('Janela', `view.split|Dividir|t
      view.sideBySide|Lado a Lado|t`),
    G('Macros', `tools.macros|Macros|g m:macros`),
  ] },
  { id: 'cabecalho', nome: 'Cabeçalho e Rodapé', quando: 'cabecalho', grupos: [
    G('Cabeçalho e Rodapé', `insert.header|Cabeçalho|m:cabecalho
      insert.footer|Rodapé|m:rodape
      insert.pageNumber|Número de Página|m:numpagina`),
    G('Inserir', `insert.dateTime|Data e Hora|d:datahora
      insert.docProperty|Informações do Documento|m:propdoc
      insert.picture|Imagens`),
    G('Navegação', `hf.previous|Anterior
      hf.next|Próximo
      layout.linkToPrevious|Vincular ao Anterior|t`),
    G('Opções', `layout.differentFirstPage|Primeira Página Diferente|t
      layout.differentOddEven|Diferentes em Páginas Pares e Ímpares|t`),
    G('Posição', `hf.position|Posição|d:posicaocab`),
    G('Fechar', `insert.closeHeader|Fechar Cabeçalho e Rodapé|g`),
  ] },
  { id: 'tabdesign', nome: 'Design da Tabela', quando: 'tabela', grupos: [
    G('Opções de Estilo de Tabela', `look.headerRow|Linha de Cabeçalho|t
      look.totalRow|Linha de Total|t
      look.bandedRows|Linhas em Tiras|t
      look.firstColumn|Primeira Coluna|t
      look.lastColumn|Última Coluna|t
      look.bandedColumns|Colunas em Tiras|t`),
    G('Estilos de Tabela', `table.style|Estilos de Tabela|s:estilotabela
      table.shading|Sombreamento|s:sombratabela`),
    G('Bordas', `table.borders|Bordas|g m:bordastabela`),
  ] },
  { id: 'tablayout', nome: 'Layout da Tabela', quando: 'tabela', grupos: [
    G('Tabela', `table.select|Selecionar|m:seltabela
      table.viewGridlines|Exibir Linhas de Grade|t
      table.properties|Propriedades|d:proptabela`),
    G('Linhas e Colunas', `table.delete|Excluir|g m:exctabela
      table.insertRowAbove|Inserir Acima|g
      table.insertRowBelow|Inserir Abaixo
      table.insertColumnLeft|Inserir à Esquerda
      table.insertColumnRight|Inserir à Direita`),
    G('Mesclar', `table.merge|Mesclar Células
      table.split|Dividir Células|d:dividircelulas
      table.splitTable|Dividir Tabela`),
    G('Tamanho da Célula', `table.autofit|AutoAjuste|m:autoajuste
      table.rowHeight|Altura|d:alturalinha
      table.columnWidth|Largura|d:larguracoluna
      table.distributeRows|Distribuir Linhas
      table.distributeColumns|Distribuir Colunas`),
    G('Alinhamento', `table.cellAlign|Alinhamento|m:alinhacelula
      table.textDirection|Direção do Texto
      table.cellMargins|Margens da Célula|d:margenscelula`),
    G('Dados', `table.sort|Classificar|d:classificartabela
      table.repeatHeader|Repetir Linhas de Cabeçalho|t
      table.toText|Converter em Texto
      table.formula|Fórmula|d:formula`),
  ] },
  { id: 'imagem', nome: 'Formato da Imagem', quando: 'imagem', grupos: [
    G('Ajustar', `picture.removeBackground|Remover Plano de Fundo|g
      picture.corrections|Correções|m:correcoes
      picture.color|Cor|m:corimagem
      picture.effects|Efeitos Artísticos|m:artisticos
      picture.transparency|Transparência|m:transparencia
      picture.compress|Compactar Imagens
      picture.change|Alterar Imagem
      picture.reset|Redefinir Imagem`),
    G('Estilos de Imagem', `picture.style|Estilos de Imagem|m:estiloimagem
      picture.border|Borda da Imagem|s:bordaimagem`),
    G('Acessibilidade', `object.altText|Texto Alt|g d:textoalt`),
    G('Organizar', `arrange.position|Posição|m:posicao
      arrange.wrap|Quebra de Texto Automática|m:quebratexto
      arrange.bringForward|Avançar
      arrange.sendBackward|Recuar
      arrange.rotate|Girar|m:girar`),
    G('Tamanho', `picture.crop|Cortar|d:cortar
      picture.size|Tamanho|d:tamanhoobj`),
  ] },
  { id: 'forma', nome: 'Formato da Forma', quando: 'forma', grupos: [
    G('Inserir Formas', `insert.shape|Formas|m:formas
      shape.change|Alterar Forma|m:trocaforma
      insert.textBox|Caixa de Texto`),
    G('Estilos de Forma', `shape.fill|Preenchimento da Forma|s:preenchimento
      shape.outline|Contorno da Forma|s:contorno
      shape.effects|Efeitos de Forma|m:efeitosforma`),
    G('Estilos de Texto Decorativo', `wordArt.textFill|Preenchimento do Texto|s:corwordart
      wordArt.transform|Transformar|m:transformar`),
    G('Texto', `shape.textDirection|Direção do Texto
      shape.alignText|Alinhar Texto|m:alinhatexto`),
    G('Acessibilidade', `object.altText|Texto Alt|g d:textoalt`),
    G('Organizar', `arrange.position|Posição|m:posicao
      arrange.wrap|Quebra de Texto Automática|m:quebratexto
      arrange.bringForward|Avançar
      arrange.sendBackward|Recuar
      arrange.group|Agrupar
      arrange.rotate|Girar|m:girar`),
    G('Tamanho', `shape.size|Tamanho|d:tamanhoobj`),
  ] },
  { id: 'grafico', nome: 'Design do Gráfico', quando: 'grafico', grupos: [
    G('Layouts de Gráfico', `chart.title|Título do Gráfico|d:titulografico
      chart.legend|Legenda|m:legenda
      chart.dataLabels|Rótulos de Dados|t`),
    G('Dados', `chart.editData|Editar Dados|g d:dadosgrafico`),
    G('Tipo', `chart.type|Alterar Tipo de Gráfico|g m:tipografico`),
    G('Organizar', `arrange.wrap|Quebra de Texto Automática|m:quebratexto
      object.altText|Texto Alt|d:textoalt`),
  ] },
  { id: 'equacao', nome: 'Equação', quando: 'equacao', grupos: [
    G('Ferramentas', `insert.equation|Equação|g m:equacao
      equation.convert|Converter|m:converter
      equation.normalText|Texto Normal|t`),
    G('Símbolos', `equation.insertSymbol|Símbolos|s:simbolomat`),
    G('Estruturas', `equation.insertStructure|Estruturas|g m:estruturas`),
    G('Fechar', `equation.exit|Sair da Equação|g`),
  ] },
];
