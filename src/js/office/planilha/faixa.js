// Faixa de opções da Planilha: guias e grupos na ordem do Excel; cada linha é "comando do motor|rótulo|forma".
// Formas: g = botão grande · (vazio) = pequeno · m:nome = abre menu · d:nome = abre caixa · s:nome = lista/galeria · t = liga/desliga
// Comando com "!" ainda não existe no motor: aparece no lugar certo, desabilitado.
// Fora do produto (decisão #166), por isso não estão aqui: Mapas (serviço de mapas online de outra empresa), Objeto (incorporação
// OLE, do ecossistema do Office no Windows) e Relações (modelo de dados do Power Pivot, que o motor não tem).
const G = (nome, linhas, caixa = '') => ({ nome, caixa, itens: linhas.trim().split('\n').map((l) => { const [id, rotulo, forma = ''] = l.trim().split('|'); return { id: id.replace('!', ''), rotulo, forma, falta: id.endsWith('!') }; }) });

export const FAIXA = [
  { id: 'inicio', nome: 'Página Inicial', grupos: [
    G('Área de Transferência', `edit.paste|Colar|g m:colar
      edit.cut|Recortar
      edit.copy|Copiar
      edit.formatPainter|Pincel de Formatação`),
    G('Fonte', `home.fontName|Fonte|s:fonte
      home.fontSize|Tamanho da fonte|s:tamanho
      home.increaseFontSize|Aumentar tamanho da fonte
      home.decreaseFontSize|Diminuir tamanho da fonte
      home.bold|Negrito|t
      home.italic|Itálico|t
      home.underline|Sublinhado|t m:sublinhado
      home.borders|Bordas|m:bordas
      home.fillColor|Cor de preenchimento|s:cor
      home.fontColor|Cor da fonte|s:cor`, 'formatar:fonte'),
    G('Alinhamento', `home.alignTop|Alinhar em cima|t
      home.alignMiddle|Alinhar no meio|t
      home.alignBottom|Alinhar embaixo|t
      home.orientation|Orientação|m:orientacao
      home.wrapText|Quebrar texto automaticamente|t
      home.alignLeft|Alinhar à esquerda|t
      home.alignCenter|Centralizar|t
      home.alignRight|Alinhar à direita|t
      home.decreaseIndent|Diminuir recuo
      home.increaseIndent|Aumentar recuo
      home.mergeCenter|Mesclar e centralizar|m:mesclar`, 'formatar:alinhamento'),
    G('Número', `home.numberFormat|Formato de número|s:formato
      home.accounting|Formato de número de contabilização|m:moeda
      home.percent|Estilo de porcentagem
      home.comma|Separador de milhares
      home.increaseDecimal|Aumentar casas decimais
      home.decreaseDecimal|Diminuir casas decimais`, 'formatar:numero'),
    G('Estilos', `home.conditionalFormat|Formatação Condicional|g m:condicional
      home.formatAsTable|Formatar como Tabela|g s:tabela
      home.cellStyle|Estilos de Célula|g s:celula`),
    G('Células', `home.insertCells|Inserir|g m:inserir
      home.deleteCells|Excluir|g m:excluir
      home.formatCells|Formatar|g m:formatar`),
    G('Edição', `formulas.autoSum|AutoSoma|m:soma
      edit.fillDown|Preencher|m:preencher
      edit.clearContents|Limpar|m:limpar
      data.sort|Classificar e Filtrar|g m:classificar
      edit.find|Localizar e Selecionar|g m:localizar`),
  ] },
  { id: 'inserir', nome: 'Inserir', grupos: [
    G('Tabelas', `insert.pivotTable|Tabela Dinâmica|g d:dinamica
      insert.recommendedPivotTables|Tabelas Dinâmicas Recomendadas|g d:dinamicas
      insert.table|Tabela|g d:tabela`),
    G('Ilustrações', `insert.picture|Imagens|g d:imagem
      insert.shape|Formas|m:formas
      insert.icons|Ícones|m:icones
      insert.smartArt!|Diagrama
      insert.screenshot!|Captura de tela`),
    G('Gráficos', `insert.recommendedCharts|Gráficos Recomendados|g d:graficos
      insert.chart|Gráfico|g m:grafico
      insert.pivotChart|Gráfico Dinâmico`),
    G('Minigráficos', `insert.sparkline|Minigráfico|g m:mini`),
    G('Filtros', `insert.slicer|Segmentação de Dados|g d:segmentacao
      insert.timeline!|Linha do Tempo|g`),
    G('Links', `insert.link|Link|g d:link`),
    G('Comentários', `review.newComment|Comentário|g d:comentario`),
    G('Texto', `insert.textBox|Caixa de Texto|g
      pageLayout.headerFooter|Cabeçalho e Rodapé|d:cabecalho
      insert.wordArt|Texto decorativo|m:arte
      insert.signatureLine!|Linha de Assinatura`),
    G('Símbolos', `insert.equation|Equação|d:equacao
      insert.symbol|Símbolo|s:simbolo`),
    G('Controles de Célula', `insert.checkbox|Caixa de seleção|g`),
  ] },
  { id: 'desenhar', nome: 'Desenhar', grupos: [
    G('Ferramentas', `draw.pen|Caneta|g t
      draw.eraser|Borracha|g t
      draw.lasso|Seleção a laço|g t`),
    G('Converter', `draw.inkToShape|Tinta em forma|g`),
  ] },
  { id: 'layout', nome: 'Layout da Página', grupos: [
    G('Temas', `pageLayout.theme|Temas|g m:temas
      pageLayout.themeColors|Cores|m:temacores
      pageLayout.themeFonts|Fontes|m:temafontes
      pageLayout.themeEffects|Efeitos|m:temaefeitos`),
    G('Configurar Página', `pageLayout.margins|Margens|g m:margens
      pageLayout.orientation|Orientação|g m:papel
      pageLayout.size|Tamanho|g m:tamanhos
      pageLayout.printArea|Área de Impressão|g m:area
      pageLayout.breaks|Quebras|g m:quebras
      pageLayout.background|Plano de Fundo|g d:fundo
      pageLayout.printTitles|Imprimir Títulos|g d:titulos`, 'pagina'),
    G('Dimensionar para Ajustar', `pageLayout.scaleToFit|Largura, altura e escala|g d:escala`),
    G('Opções de Planilha', `view.gridlines|Exibir linhas de grade|t
      pageLayout.printGridlines|Imprimir linhas de grade|t
      view.headings|Exibir títulos|t
      pageLayout.printHeadings|Imprimir títulos|t`),
    G('Organizar', `arrange.bringForward|Avançar
      arrange.sendBackward|Recuar
      arrange.selectionPane|Painel de Seleção|d:objetos
      arrange.align|Alinhar|m:alinhar
      arrange.group|Agrupar
      arrange.rotate|Girar`),
  ] },
  { id: 'formulas', nome: 'Fórmulas', grupos: [
    G('Biblioteca de Funções', `formulas.insertFunction|Inserir Função|g d:funcao
      formulas.autoSum|AutoSoma|g m:soma
      formulas.recentlyUsed|Usadas Recentemente|m:fn
      formulas.financial|Financeira|m:fn
      formulas.logical|Lógica|m:fn
      formulas.text|Texto|m:fn
      formulas.dateTime|Data e Hora|m:fn
      formulas.lookupReference|Pesquisa e Referência|m:fn
      formulas.mathTrig|Matemática e Trigonometria|m:fn
      formulas.moreFunctions|Mais Funções|m:fnmais`),
    G('Nomes Definidos', `formulas.nameManager|Gerenciador de Nomes|g d:nomes
      formulas.defineName|Definir Nome|d:nome
      formulas.useInFormula|Usar em Fórmula|m:usarnome
      formulas.createFromSelection|Criar a partir da Seleção|d:criarnomes`),
    G('Auditoria de Fórmulas', `formulas.tracePrecedents|Rastrear Precedentes
      formulas.traceDependents|Rastrear Dependentes
      formulas.removeArrows|Remover Setas
      formulas.showFormulas|Mostrar Fórmulas|t
      formulas.errorChecking|Verificação de Erros|d:erros
      formulas.evaluateFormula|Avaliar Fórmula|d:avaliar
      formulas.watchWindow|Janela de Inspeção|g d:inspecao`),
    G('Cálculo', `formulas.calculationOptions|Opções de Cálculo|g m:calculo
      formulas.calculateNow|Calcular Agora
      formulas.calculateSheet|Calcular Planilha`),
  ] },
  { id: 'dados', nome: 'Dados', grupos: [
    G('Obter e Transformar Dados', `data.getData|Obter Dados|g d:dados
      data.fromTextCsv|De Texto/CSV|d:csv
      data.fromWeb!|Da Web
      data.fromTableRange|De Tabela/Intervalo`),
    G('Consultas e Conexões', `data.refreshAll|Atualizar Tudo|g
      data.queriesConnections|Consultas e Conexões|d:consultas`),
    G('Classificar e Filtrar', `data.sortAscending|Classificar de A a Z
      data.sortDescending|Classificar de Z a A
      data.sort|Classificar|g d:classificar
      data.filter|Filtro|g t
      data.clearFilter|Limpar
      data.reapply|Reaplicar
      data.advancedFilter|Avançado|d:filtro`),
    G('Ferramentas de Dados', `data.textToColumns|Texto para Colunas|g d:colunas
      data.flashFill|Preenchimento Relâmpago
      data.removeDuplicates|Remover Duplicadas|d:duplicadas
      data.validation|Validação de Dados|m:validacao
      data.consolidate|Consolidar|d:consolidar`),
    G('Previsão', `data.scenarioManager|Teste de Hipóteses|g m:hipoteses
      data.forecastSheet|Planilha de Previsão|g d:previsao`),
    G('Estrutura de Tópicos', `data.group|Agrupar|m:agrupar
      data.ungroup|Desagrupar|m:desagrupar
      data.subtotal|Subtotal|d:subtotal
      data.showDetail|Mostrar Detalhe
      data.hideDetail|Ocultar Detalhe`),
    G('Análise', `data.solver|Solver|d:solver
      data.analysisToolPak|Análise de Dados|d:analise`),
  ] },
  { id: 'revisao', nome: 'Revisão', grupos: [
    G('Revisão de Texto', `review.spelling|Verificar Ortografia|g d:ortografia
      review.thesaurus|Dicionário de Sinônimos|d:sinonimos
      review.workbookStatistics|Estatísticas da Pasta de Trabalho|d:estatisticas`),
    G('Acessibilidade', `review.checkAccessibility|Verificar Acessibilidade|g d:acessibilidade`),
    G('Comentários', `review.newComment|Novo Comentário|g d:comentario
      review.deleteComment|Excluir
      review.previousComment|Anterior
      review.nextComment|Próximo
      review.showComments|Mostrar Comentários|t`),
    G('Anotações', `review.newNote|Nova Anotação|d:anotacao
      review.showNote|Mostrar/Ocultar Anotação
      review.showAllNotes|Mostrar Todas as Anotações|t
      review.convertToComments|Converter em Comentários`),
    G('Proteger', `review.protectSheet|Proteger Planilha|g d:proteger
      review.unprotectSheet|Desproteger Planilha|d:desproteger
      review.protectWorkbook|Proteger Pasta de Trabalho|g d:protegerpasta
      review.allowEditRanges|Permitir Edição de Intervalos|d:intervalos`),
    G('Alterações', `review.showChanges!|Mostrar Alterações`),
  ] },
  { id: 'exibir', nome: 'Exibir', grupos: [
    G('Modos de Exibição', `view.normal|Normal|g t
      view.pageBreakPreview|Visualização da Quebra de Página|g t
      view.pageLayout|Layout da Página|g t
      view.customViews|Modos Personalizados|d:modos`),
    G('Mostrar', `view.ruler|Régua|t
      view.formulaBar|Barra de Fórmulas|t
      view.gridlines|Linhas de Grade|t
      view.headings|Títulos|t`),
    G('Zoom', `view.zoom|Zoom|g d:zoom
      view.zoom100|100%|g
      view.zoomToSelection|Zoom na Seleção|g`),
    G('Janela', `view.newWindow|Nova Janela
      view.freezePanes|Congelar Painéis|g m:congelar
      view.split|Dividir
      view.switchWindows|Alternar Janelas|m:janelas`),
    G('Macros', `view.macros|Macros|g d:macros
      macro.record|Gravar Macro|t`),
  ] },
  { id: 'automatizar', nome: 'Automatizar', grupos: [
    G('Ferramentas de Script', `automate.newScript|Novo Script|g d:script
      automate.allScripts|Todos os Scripts|g d:scripts
      automate.recordActions|Gravar Ações|g t
      automate.trustScripts|Confiar nos Scripts`),
  ] },
  { id: 'desenvolvedor', nome: 'Desenvolvedor', grupos: [
    G('Controles', `insert.button|Botão|g
      insert.spinButton|Botão de Rotação
      insert.slider|Barra de Rolagem
      control.format|Propriedades|d:controle`),
  ] },
  // guias que só aparecem com o objeto selecionado
  { id: 'tabela', nome: 'Design da Tabela', quando: 'tabela', grupos: [
    G('Propriedades', `table.rename|Nome da Tabela|d:nometabela
      table.resize|Redimensionar Tabela|d:redimensionar`),
    G('Ferramentas', `table.summarizePivot|Resumir com Tabela Dinâmica
      table.removeDuplicates|Remover Duplicadas
      table.convertToRange|Converter em Intervalo
      table.insertSlicer|Inserir Segmentação de Dados|g d:segmentacao`),
    G('Opções de Estilo de Tabela', `table.headerRow|Linha de Cabeçalho|t
      table.totalRow|Linha de Totais|t
      table.bandedRows|Linhas em Tiras|t
      table.firstColumn|Primeira Coluna|t
      table.lastColumn|Última Coluna|t
      table.bandedColumns|Colunas em Tiras|t`),
    G('Estilos de Tabela', `table.style|Estilos de Tabela|g s:tabela`),
  ] },
  { id: 'grafico', nome: 'Design do Gráfico', quando: 'chart', grupos: [
    G('Layouts de Gráfico', `chart.addElement|Adicionar Elemento Gráfico|g m:elemento
      chart.quickLayout|Layout Rápido|g m:layoutrapido`),
    G('Estilos de Gráfico', `chart.changeColors|Alterar Cores|g m:paleta
      chart.formatSelection|Formatar Seleção|d:serie
      chart.shapeFill|Preenchimento|s:cor`),
    G('Dados', `chart.switchRowColumn|Alternar Linha/Coluna|g
      chart.selectData|Selecionar Dados|g d:fonte`),
    G('Tipo', `chart.changeType|Alterar Tipo de Gráfico|g m:tipo`),
    G('Local', `chart.move|Mover Gráfico|g d:mover`),
  ] },
  { id: 'dinamica', nome: 'Tabela Dinâmica', quando: 'pivot', grupos: [
    G('Campo Ativo', `pivot.valueSettings|Configurações do Campo de Valor|d:campo
      pivot.collapse|Recolher Campo|d:recolher`),
    G('Agrupar e Filtrar', `pivot.group|Agrupar Campo|d:agruparcampo
      pivot.filter|Filtrar|d:filtrarcampo
      pivot.sort|Classificar|d:classificarcampo`),
    G('Dados', `pivot.refresh|Atualizar|g
      pivot.changeSource|Alterar Fonte de Dados|g d:fontedinamica`),
    G('Cálculos', `pivot.calculatedField|Campo Calculado|d:calculado`),
    G('Mostrar', `pivot.fieldList|Lista de Campos|g t`),
    G('Layout', `pivot.subtotals|Subtotais|m:subtotais
      pivot.grandTotals|Totais Gerais|m:totais
      pivot.reportLayout|Layout do Relatório|m:relatorio
      pivot.style|Estilos|s:dinamica`),
    G('Ações', `pivot.delete|Limpar Tudo`),
  ] },
];

/** Comandos citados na faixa (para o teste conferir com a lista do motor). */
export const idsDaFaixa = () => [...new Set(FAIXA.flatMap((g) => g.grupos.flatMap((x) => x.itens.filter((i) => !i.falta).map((i) => i.id))))];
