# Página — especificação de UI (menus, ferramentas, atalhos, painéis, diálogos)

> Descreve a interface do editor de diagramação de referência (o InDesign) para reimplementá-la no Estúdio › Página com código e ícones próprios. Nada foi copiado de código. Só o que as fontes públicas abaixo mostram está marcado como verificado.

## 1. Cabeçalho

| | |
|---|---|
| Data | 2026-12-03 |
| Método | comparação automática do nome em inglês de cada item com a lista pública de ações de menu do programa; atalhos conferidos em duas tabelas públicas |
| **[M]** Menus | lista de ações de menu do InDesign CS5, com área e submenu: <https://indisnip.wordpress.com/wp-content/uploads/2010/08/adobe-indesign-cs5-menuactions-items-list.pdf> |
| **[A]** Atalhos | <https://shortcut-tools.com/en/shortcuts/indesign/> (277 atalhos, Mac) e <https://www.dualpixel.com.br/labs/wp-content/uploads/2012/11/Atalhos-InDesign.pdf> |
| Não consultado | a central de ajuda da Adobe (helpx.adobe.com) recusa leitura automática (HTTP 403) |

**Como ler**

- **pt-BR**: rótulo usado no Excalibur. As fontes trazem os nomes em inglês; a tradução segue o vocabulário corrente do programa em português e **não foi conferida no programa instalado**.
- **[M]**: nome do item confirmado na lista de menus. **[A]**: atalho confirmado. **‡** (sozinho): item não encontrado na lista (a lista é de 2010; itens mais novos não aparecem nela). **atalho ‡**: o item existe, mas o atalho vem de conhecimento geral e não foi confirmado.
- A **ordem** dos itens dentro de cada menu segue o uso corrente do programa; a lista [M] dá a que menu e submenu cada item pertence, não a posição. Ordem **não verificada**.
- ↳ e recuo = submenu; `———` = separador; *itálico* = conteúdo montado em tempo de execução.
- Ficaram fora, de propósito: serviços ligados a conta ou nuvem do fabricante (revisão on-line, bibliotecas na nuvem, banco de imagens, navegador de arquivos próprio, InCopy).

**Totais**: 9 menus, 400 itens, 63 submenus, 142 atalhos visíveis. Conferência automática: `{ tot: 400, sub: 63, semFonte: 27, atalhos: 142, atalhosSemFonte: 44 }`.

## 2. Barra de menus

### Arquivo — File

| pt-BR | English | macOS | Comando | Habilitado quando | Efeito | Fonte |
|---|---|---|---|---|---|---|
| **Novo ▸** | **New ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Documento… | Document… | ⌘N | `file.new.document` | sempre | abre o diálogo Novo documento | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Livro… | Book… |  | `file.new.book` | sempre | reúne documentos num livro | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Biblioteca… | Library… |  | `file.new.library` | sempre | arquivo de objetos reutilizáveis | [M] |
| Abrir… | Open… | ⌘O | `file.open` | sempre | abre documento, modelo ou intercâmbio | [M] [A] |
| **Abrir recente ▸** | **Open Recent ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ *(montado em tempo de execução: `file.openRecent `)* | | | | | | |
| ——— | ——— | | | | | |
| Fechar | Close | ⌘W | `file.close` | documento aberto | pergunta se há alterações | [M] [A] |
| Salvar | Save | ⌘S | `file.save` | documento aberto | grava no arquivo | [M] [A] |
| Salvar como… | Save As… | ⇧⌘S | `file.saveAs` | documento aberto | escolhe nome e formato | [M] [A] |
| Salvar uma cópia… | Save a Copy… | ⌥⌘S | `file.saveACopy` | documento aberto | o documento continua com o nome original | [M] [A] |
| Reverter | Revert |  | `file.revert` | salvo e modificado | relê o arquivo | [M] |
| ——— | ——— | | | | | |
| Inserir… | Place… | ⌘D | `file.place` | documento aberto | carrega texto ou imagem no cursor | [M] [A] |
| Importar XML… | Import XML… |  | `file.importXml` | documento aberto | importa estrutura XML | [M] |
| ——— | ——— | | | | | |
| **Predefinições de PDF ▸** | **PDF Export Presets ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ [Impressão de alta qualidade]… | [High Quality Print]… |  | `file.pdfPreset` `{"preset":"alta"}` | documento aberto | exporta com a predefinição | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ [PDF/X-1a:2001]… | [PDF/X-1a:2001]… |  | `file.pdfPreset` `{"preset":"x1a"}` | documento aberto | exporta com a predefinição | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ [PDF/X-4:2008]… | [PDF/X-4:2008]… |  | `file.pdfPreset` `{"preset":"x4"}` | documento aberto | exporta com a predefinição | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ [Qualidade gráfica]… | [Press Quality]… |  | `file.pdfPreset` `{"preset":"grafica"}` | documento aberto | exporta com a predefinição | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ [Menor tamanho de arquivo]… | [Smallest File Size]… |  | `file.pdfPreset` `{"preset":"menor"}` | documento aberto | exporta com a predefinição | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Definir… | Define… |  | `file.pdfPresets.define` | sempre | edita as predefinições | [M] |
| Exportar… | Export… | ⌘E | `file.export` | documento aberto | PDF, EPUB, HTML, JPEG, PNG, SVG, intercâmbio, texto | [M] [A] |
| **Predefinições de documento ▸** | **Document Presets ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ [Padrão]… | [Default]… |  | `file.documentPreset.default` | sempre | novo documento com a predefinição | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Definir… | Define… |  | `file.documentPresets.define` | sempre | edita as predefinições | [M] |
| Configurar documento… | Document Setup… | ⌥⌘P | `file.documentSetup` | documento aberto | páginas, tamanho, sangria, espaçador | [M] [A] |
| Usuário… | User… |  | `file.user` | sempre | nome e cor de quem revisa | [M] |
| Informações do arquivo… | File Info… | ⌥⇧⌘I | `file.fileInfo` | documento aberto | metadados | [M] atalho ‡ |
| ——— | ——— | | | | | |
| Empacotar… | Package… | ⌥⇧⌘P | `file.package` | documento aberto | junta documento, fontes e vínculos numa pasta | [M] atalho ‡ |
| **Predefinições de impressão ▸** | **Print Presets ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Definir… | Define… |  | `file.printPresets.define` | sempre | edita as predefinições | [M] |
| Imprimir… | Print… | ⌘P | `file.print` | documento aberto | abre o diálogo de impressão | [M] [A] |
| Imprimir livreto… | Print Booklet… |  | `file.printBooklet` | documento aberto | imposição em páginas espelhadas | ‡ |

### Editar — Edit

| pt-BR | English | macOS | Comando | Habilitado quando | Efeito | Fonte |
|---|---|---|---|---|---|---|
| Desfazer | Undo | ⌘Z | `edit.undo` | há o que desfazer | nomeia o passo | ‡ [A] |
| Refazer | Redo | ⇧⌘Z | `edit.redo` | há o que refazer | nomeia o passo | [M] [A] |
| ——— | ——— | | | | | |
| Recortar | Cut | ⌘X | `edit.cut` | há seleção | move para a área de transferência | [M] [A] |
| Copiar | Copy | ⌘C | `edit.copy` | há seleção | copia | [M] [A] |
| Colar | Paste | ⌘V | `edit.paste` | há conteúdo copiado | no centro da janela ou no texto | [M] [A] |
| Colar sem formatação | Paste without Formatting | ⇧⌘V | `edit.pastePlain` | texto copiado | usa a formatação do destino | [M] [A] |
| Colar em | Paste Into | ⌥⌘V | `edit.pasteInto` | quadro selecionado | o objeto copiado vira conteúdo do quadro | [M] [A] |
| Colar no local | Paste in Place | ⌥⇧⌘V | `edit.pasteInPlace` | há conteúdo copiado | mesma posição na página | [M] [A] |
| Limpar | Clear | ⌫ | `edit.clear` | há seleção | exclui | [M] atalho ‡ |
| ——— | ——— | | | | | |
| Duplicar | Duplicate | ⌥⇧⌘D | `edit.duplicate` | há seleção | cópia com o último deslocamento | [M] [A] |
| Etapa e repetição… | Step and Repeat… | ⌥⌘U | `edit.stepAndRepeat` | há seleção | várias cópias com deslocamento, em linha ou grade | [M] atalho ‡ |
| ——— | ——— | | | | | |
| Selecionar tudo | Select All | ⌘A | `edit.selectAll` | documento aberto | objetos da página espelhada ou texto da matéria | [M] [A] |
| Desmarcar tudo | Deselect All | ⇧⌘A | `edit.deselectAll` | há seleção | desmarca | [M] [A] |
| ——— | ——— | | | | | |
| Editar original | Edit Original |  | `edit.editOriginal` | imagem vinculada | abre no app do arquivo | [M] |
| Editar no Editor de matérias | Edit in Story Editor | ⌘Y | `edit.storyEditor` | texto selecionado | janela só com o texto | [M] [A] |
| ——— | ——— | | | | | |
| Aplicação rápida… | Quick Apply… | ⌘↩ | `edit.quickApply` | documento aberto | busca estilos e comandos pelo nome | [M] [A] |
| Localizar/Alterar… | Find/Change… | ⌘F | `edit.findChange` | documento aberto | texto, GREP, glifo, objeto | [M] [A] |
| Localizar próximo | Find Next | ⌥⌘F | `edit.findNext` | há busca | próxima ocorrência | [M] [A] |
| ——— | ——— | | | | | |
| **Ortografia ▸** | **Spelling ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Verificar ortografia… | Check Spelling… | ⌘I | `edit.spelling.check` | documento aberto | confere a seleção, a matéria ou o documento | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ortografia dinâmica | Dynamic Spelling |  | `edit.spelling.dynamic` | documento aberto | sublinha palavras suspeitas | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Autocorreção | Autocorrect |  | `edit.spelling.autocorrect` | sempre | corrige ao digitar | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Dicionário… | Dictionary… |  | `edit.spelling.dictionary` | sempre | palavras adicionadas | [M] |
| ——— | ——— | | | | | |
| **Espaço de mesclagem da transparência ▸** | **Transparency Blend Space ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ RGB do documento | Document RGB |  | `edit.blendSpace` `{"space":"rgb"}` | documento aberto | mesclagem em RGB | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ CMYK do documento | Document CMYK |  | `edit.blendSpace` `{"space":"cmyk"}` | documento aberto | mesclagem em CMYK | [M] |
| Predefinições do nivelador de transparência… | Transparency Flattener Presets… |  | `edit.flattenerPresets` | sempre | edita as predefinições | [M] |
| ——— | ——— | | | | | |
| Configurações de cor… | Color Settings… |  | `edit.colorSettings` | sempre | perfis de trabalho | [M] |
| Atribuir perfis… | Assign Profiles… |  | `edit.assignProfiles` | documento aberto | troca o perfil sem converter | [M] |
| Converter em perfil… | Convert to Profile… |  | `edit.convertToProfile` | documento aberto | converte as cores | [M] |
| Atalhos de teclado… | Keyboard Shortcuts… |  | `edit.keyboardShortcuts` | sempre | lista e edita os atalhos | [M] |
| Menus… | Menus… |  | `edit.menus` | sempre | mostra, esconde ou colore itens | [M] |
| **Preferências ▸** | **Preferences ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Geral… | General… | ⌘K | `edit.preferences` `{"page":"geral"}` | sempre | preferências | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Interface… | Interface… |  | `edit.preferences` `{"page":"interface"}` | sempre | preferências | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Texto… | Type… |  | `edit.preferences` `{"page":"texto"}` | sempre | preferências | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Texto avançado… | Advanced Type… |  | `edit.preferences` `{"page":"texto-avancado"}` | sempre | preferências | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Composição… | Composition… |  | `edit.preferences` `{"page":"composicao"}` | sempre | preferências | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Unidades e incrementos… | Units & Increments… |  | `edit.preferences` `{"page":"unidades"}` | sempre | preferências | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Grades… | Grids… |  | `edit.preferences` `{"page":"grades"}` | sempre | preferências | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Guias e área de trabalho… | Guides & Pasteboard… |  | `edit.preferences` `{"page":"guias"}` | sempre | preferências | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Dicionário… | Dictionary… |  | `edit.preferences` `{"page":"dicionario"}` | sempre | preferências | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ortografia… | Spelling… |  | `edit.preferences` `{"page":"ortografia"}` | sempre | preferências | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Autocorreção… | Autocorrect… |  | `edit.preferences` `{"page":"autocorrecao"}` | sempre | preferências | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Notas… | Notes… |  | `edit.preferences` `{"page":"notas"}` | sempre | preferências | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Controlar alterações… | Track Changes… |  | `edit.preferences` `{"page":"alteracoes"}` | sempre | preferências | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Exibição do Editor de matérias… | Story Editor Display… |  | `edit.preferences` `{"page":"editor"}` | sempre | preferências | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Desempenho de exibição… | Display Performance… |  | `edit.preferences` `{"page":"exibicao"}` | sempre | preferências | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Aparência do preto… | Appearance of Black… |  | `edit.preferences` `{"page":"preto"}` | sempre | preferências | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Manipulação de arquivos… | File Handling… |  | `edit.preferences` `{"page":"arquivos"}` | sempre | preferências | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Manipulação da área de transferência… | Clipboard Handling… |  | `edit.preferences` `{"page":"transferencia"}` | sempre | preferências | [M] |

### Layout — Layout

| pt-BR | English | macOS | Comando | Habilitado quando | Efeito | Fonte |
|---|---|---|---|---|---|---|
| **Páginas ▸** | **Pages ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Adicionar página | Add Page | ⇧⌘P | `layout.pages.add` | documento aberto | depois da página atual, com a mesma mestre | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Inserir páginas… | Insert Pages… |  | `layout.pages.insert` | documento aberto | quantidade, posição e mestre | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Mover páginas… | Move Pages… |  | `layout.pages.move` | documento aberto | reordena | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Duplicar página espelhada | Duplicate Spread |  | `layout.pages.duplicate` | documento aberto | copia as páginas e o conteúdo | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Excluir páginas… | Delete Pages… |  | `layout.pages.delete` | mais de uma página | pede o intervalo | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Aplicar página-mestre a páginas… | Apply Master to Pages… |  | `layout.pages.applyMaster` | documento aberto | escolhe a mestre e o intervalo | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Substituir todos os itens da página-mestre | Override All Master Page Items | ⌥⇧⌘L | `layout.pages.overrideAll` | página com itens da mestre | os itens ficam editáveis na página | [M] atalho ‡ |
| ——— | ——— | | | | | |
| Margens e colunas… | Margins and Columns… |  | `layout.marginsAndColumns` | documento aberto | margens, número de colunas e medianiz | [M] |
| Guias de régua… | Ruler Guides… |  | `layout.rulerGuides` | documento aberto | cor e limite de exibição | [M] |
| Criar guias… | Create Guides… |  | `layout.createGuides` | documento aberto | linhas e colunas de guias | [M] |
| Ajustar layout… | Layout Adjustment… |  | `layout.adjust` | documento aberto | reflui ao mudar tamanho ou margens | [M] |
| ——— | ——— | | | | | |
| Primeira página | First Page | ⇧⌘PageUp | `layout.firstPage` | documento aberto | vai à página | [M] atalho ‡ |
| Página anterior | Previous Page | ⇧PageUp | `layout.previousPage` | documento aberto | vai à página | [M] [A] |
| Próxima página | Next Page | ⇧PageDown | `layout.nextPage` | documento aberto | vai à página | [M] [A] |
| Última página | Last Page | ⇧⌘PageDown | `layout.lastPage` | documento aberto | vai à página | [M] atalho ‡ |
| Próxima página espelhada | Next Spread | ⌥PageDown | `layout.nextSpread` | documento aberto | vai à página | [M] [A] |
| Página espelhada anterior | Previous Spread | ⌥PageUp | `layout.previousSpread` | documento aberto | vai à página | [M] [A] |
| Ir para página… | Go to Page… | ⌘J | `layout.goToPage` | documento aberto | aceita número ou prefixo da mestre | [M] [A] |
| Voltar | Go Back | ⌘PageUp | `layout.goBack` | há histórico | vista anterior | [M] [A] |
| Avançar | Go Forward | ⌘PageDown | `layout.goForward` | há histórico | vista seguinte | [M] [A] |
| ——— | ——— | | | | | |
| Opções de numeração e seção… | Numbering & Section Options… |  | `layout.numbering` | documento aberto | início, estilo e prefixo | [M] |
| ——— | ——— | | | | | |
| Sumário… | Table of Contents… |  | `layout.toc` | documento aberto | gera pelos estilos de parágrafo | [M] |
| Atualizar sumário | Update Table of Contents |  | `layout.tocUpdate` | sumário selecionado | refaz as entradas | [M] |
| Estilos de sumário… | Table of Contents Styles… |  | `layout.tocStyles` | documento aberto | guarda configurações de sumário | [M] |

### Texto — Type

| pt-BR | English | macOS | Comando | Habilitado quando | Efeito | Fonte |
|---|---|---|---|---|---|---|
| **Fonte ▸** | **Font ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ *(montado em tempo de execução: `type.font `)* | | | | | | |
| **Tamanho ▸** | **Size ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Outro… | Other… |  | `type.size.other` | texto ou quadro | digita o tamanho | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 6 | 6 |  | `type.size` `{"size":6}` | texto ou quadro | corpo em pt | ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 8 | 8 |  | `type.size` `{"size":8}` | texto ou quadro | corpo em pt | ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 9 | 9 |  | `type.size` `{"size":9}` | texto ou quadro | corpo em pt | ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 10 | 10 |  | `type.size` `{"size":10}` | texto ou quadro | corpo em pt | ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 11 | 11 |  | `type.size` `{"size":11}` | texto ou quadro | corpo em pt | ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 12 | 12 |  | `type.size` `{"size":12}` | texto ou quadro | corpo em pt | ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 14 | 14 |  | `type.size` `{"size":14}` | texto ou quadro | corpo em pt | ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 18 | 18 |  | `type.size` `{"size":18}` | texto ou quadro | corpo em pt | ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 24 | 24 |  | `type.size` `{"size":24}` | texto ou quadro | corpo em pt | ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 30 | 30 |  | `type.size` `{"size":30}` | texto ou quadro | corpo em pt | ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 36 | 36 |  | `type.size` `{"size":36}` | texto ou quadro | corpo em pt | ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 48 | 48 |  | `type.size` `{"size":48}` | texto ou quadro | corpo em pt | ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 60 | 60 |  | `type.size` `{"size":60}` | texto ou quadro | corpo em pt | ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 72 | 72 |  | `type.size` `{"size":72}` | texto ou quadro | corpo em pt | ‡ |
| ——— | ——— | | | | | |
| Caractere | Character | ⌘T | `window.panel.character` | sempre | mostra o painel | [M] [A] |
| Parágrafo | Paragraph | ⌥⌘T | `window.panel.paragraph` | sempre | mostra o painel | [M] [A] |
| Tabulações | Tabs | ⇧⌘T | `type.tabs` | texto selecionado | régua de tabulações | [M] [A] |
| Glifos | Glyphs |  | `window.panel.glyphs` | sempre | mostra o painel | [M] |
| Matéria | Story |  | `window.panel.story` | sempre | alinhamento óptico de margem | [M] |
| Estilos de caractere | Character Styles | ⇧⌘F11 | `window.panel.characterStyles` | sempre | mostra o painel | [M] [A] |
| Estilos de parágrafo | Paragraph Styles | ⌘F11 | `window.panel.paragraphStyles` | sempre | mostra o painel | [M] [A] |
| ——— | ——— | | | | | |
| Criar contornos | Create Outlines | ⇧⌘O | `type.createOutlines` | texto ou quadro | letras viram caminhos | [M] [A] |
| Localizar fonte… | Find Font… |  | `type.findFont` | documento aberto | lista e troca fontes usadas | [M] |
| **Alterar capitalização ▸** | **Change Case ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ MAIÚSCULAS | UPPERCASE |  | `type.case` `{"to":"upper"}` | texto selecionado | troca as letras | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ minúsculas | lowercase |  | `type.case` `{"to":"lower"}` | texto selecionado | troca as letras | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Iniciais Maiúsculas | Title Case |  | `type.case` `{"to":"title"}` | texto selecionado | troca as letras | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Primeira maiúscula da frase | Sentence case |  | `type.case` `{"to":"sentence"}` | texto selecionado | troca as letras | [M] |
| **Texto no caminho ▸** | **Type on Path ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Opções… | Options… |  | `type.path.options` | texto no caminho | efeito, alinhamento, espaçamento | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Excluir texto do caminho | Delete Type from Path |  | `type.path.delete` | texto no caminho | o caminho fica | [M] |
| ——— | ——— | | | | | |
| **Notas ▸** | **Notes ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Nova nota | New Note |  | `type.notes.new` | cursor no texto | insere nota | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Converter em nota | Convert to Note |  | `type.notes.convert` | texto selecionado | o trecho vira nota | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Próxima nota | Next Note |  | `type.notes.next` | há notas | navega | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Remover todas as notas | Remove All Notes |  | `type.notes.removeAll` | há notas | exclui | [M] |
| **Controlar alterações ▸** | **Track Changes ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Controlar alterações na matéria atual | Track Changes in Current Story |  | `type.track.story` | cursor no texto | liga o registro | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Próxima alteração | Next Change |  | `type.track.next` | há alterações | navega | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Aceitar alteração | Accept Change |  | `type.track.accept` | sobre uma alteração | aceita | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Rejeitar alteração | Reject Change |  | `type.track.reject` | sobre uma alteração | rejeita | ‡ |
| ——— | ——— | | | | | |
| Inserir nota de rodapé | Insert Footnote |  | `type.footnote.insert` | cursor no texto | numeração automática | [M] |
| Opções de notas de rodapé do documento… | Document Footnote Options… |  | `type.footnote.options` | documento aberto | numeração e layout | [M] |
| **Variáveis de texto ▸** | **Text Variables ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Definir… | Define… |  | `type.variables.define` | documento aberto | cria e edita | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ *(montado em tempo de execução: `type.variables `)* | | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Converter variável em texto | Convert Variable to Text |  | `type.variables.convert` | sobre uma variável | fixa o valor | [M] |
| **Listas com marcadores e numeradas ▸** | **Bulleted & Numbered Lists ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Aplicar/Remover marcadores | Apply/Remove Bullets |  | `type.list.bullets` | texto ou quadro | alterna nos parágrafos | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Aplicar/Remover números | Apply/Remove Numbers |  | `type.list.numbers` | texto ou quadro | alterna nos parágrafos | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Reiniciar/Continuar numeração | Restart/Continue Numbering |  | `type.list.restart` | parágrafo numerado | alterna | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Definir listas… | Define Lists… |  | `type.list.define` | documento aberto | listas entre matérias | [M] |
| ——— | ——— | | | | | |
| **Inserir caractere especial ▸** | **Insert Special Character ▸** | | submenu | | | |
| **&nbsp;&nbsp;&nbsp;&nbsp;↳ Símbolos ▸** | **Symbols ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Marcador | Bullet Character | ⌥8 | `type.insert` `{"c":"•"}` | cursor no texto | insere • | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Símbolo de copyright | Copyright Symbol | ⌥G | `type.insert` `{"c":"©"}` | cursor no texto | insere © | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Reticências | Ellipsis | ⌥; | `type.insert` `{"c":"…"}` | cursor no texto | insere … | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Símbolo de parágrafo | Paragraph Symbol |  | `type.insert` `{"c":"¶"}` | cursor no texto | insere ¶ | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Símbolo de marca registrada | Registered Trademark Symbol | ⌥R | `type.insert` `{"c":"®"}` | cursor no texto | insere ® | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Símbolo de seção | Section Symbol |  | `type.insert` `{"c":"§"}` | cursor no texto | insere § | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Símbolo de marca comercial | Trademark Symbol |  | `type.insert` `{"c":"™"}` | cursor no texto | insere ™ | [M] |
| **&nbsp;&nbsp;&nbsp;&nbsp;↳ Marcadores ▸** | **Markers ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Número da página atual | Current Page Number | ⌥⇧⌘N | `type.marker` `{"m":"pagina"}` | cursor no texto | número automático | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Número da próxima página | Next Page Number |  | `type.marker` `{"m":"proxima"}` | cursor no texto | página do próximo quadro | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Número da página anterior | Previous Page Number |  | `type.marker` `{"m":"anterior"}` | cursor no texto | página do quadro anterior | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Marcador de seção | Section Marker |  | `type.marker` `{"m":"secao"}` | cursor no texto | texto da seção | [M] |
| **&nbsp;&nbsp;&nbsp;&nbsp;↳ Hifens e travessões ▸** | **Hyphens and Dashes ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Travessão | Em Dash | ⌥⇧- | `type.insert` `{"c":"—"}` | cursor no texto | insere — | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Meia-risca | En Dash | ⌥- | `type.insert` `{"c":"–"}` | cursor no texto | insere – | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Hífen opcional | Discretionary Hyphen | ⇧⌘- | `type.insert` `{"c":"­"}` | cursor no texto | só aparece na quebra | ‡ [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Hífen incondicional | Nonbreaking Hyphen | ⌥⌘- | `type.insert` `{"c":"‑"}` | cursor no texto | não quebra a linha | [M] [A] |
| **&nbsp;&nbsp;&nbsp;&nbsp;↳ Aspas ▸** | **Quotation Marks ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Aspas duplas de abertura | Double Left Quotation Marks | ⌥[ | `type.insert` `{"c":"“"}` | cursor no texto | insere “ | ‡ atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Aspas duplas de fechamento | Double Right Quotation Marks | ⌥⇧[ | `type.insert` `{"c":"”"}` | cursor no texto | insere ” | ‡ atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Aspa simples de abertura | Single Left Quotation Mark | ⌥] | `type.insert` `{"c":"‘"}` | cursor no texto | insere ‘ | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Aspa simples de fechamento | Single Right Quotation Mark | ⌥⇧] | `type.insert` `{"c":"’"}` | cursor no texto | insere ’ | [M] atalho ‡ |
| **&nbsp;&nbsp;&nbsp;&nbsp;↳ Outro ▸** | **Other ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Tabulação | Tab |  | `type.insert` `{"c":"\t"}` | cursor no texto | tabulação | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Tabulação de recuo à direita | Right Indent Tab |  | `type.rightTab` | cursor no texto | alinha o resto à direita | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Recuar até aqui | Indent to Here |  | `type.indentHere` | cursor no texto | recua as linhas seguintes | [M] |
| **Inserir espaço em branco ▸** | **Insert White Space ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Espaço M | Em Space |  | `type.insert` `{"c":" "}` | cursor no texto | largura do corpo | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Espaço N | En Space |  | `type.insert` `{"c":" "}` | cursor no texto | metade do corpo | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Espaço incondicional | Nonbreaking Space | ⌥⌘X | `type.insert` `{"c":" "}` | cursor no texto | não quebra a linha | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Espaço incondicional (largura fixa) | Nonbreaking Space (Fixed Width) |  | `type.insert` `{"c":" "}` | cursor no texto | não quebra nem estica | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Espaço ínfimo | Hair Space |  | `type.insert` `{"c":" "}` | cursor no texto | 1/24 do corpo | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Espaço de um sexto | Sixth Space |  | `type.insert` `{"c":" "}` | cursor no texto | 1/6 do corpo | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Espaço fino | Thin Space |  | `type.insert` `{"c":" "}` | cursor no texto | 1/8 do corpo | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Espaço de um quarto | Quarter Space |  | `type.insert` `{"c":" "}` | cursor no texto | 1/4 do corpo | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Espaço de um terço | Third Space |  | `type.insert` `{"c":" "}` | cursor no texto | 1/3 do corpo | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Espaço de pontuação | Punctuation Space |  | `type.insert` `{"c":" "}` | cursor no texto | largura do ponto | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Espaço de algarismo | Figure Space |  | `type.insert` `{"c":" "}` | cursor no texto | largura do número | [M] |
| **Inserir caractere de quebra ▸** | **Insert Break Character ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Quebra de coluna | Column Break |  | `type.break` `{"b":"coluna"}` | cursor no texto | próxima coluna | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Quebra de quadro | Frame Break |  | `type.break` `{"b":"quadro"}` | cursor no texto | próximo quadro | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Quebra de página | Page Break |  | `type.break` `{"b":"pagina"}` | cursor no texto | próximo quadro em outra página | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Quebra de página ímpar | Odd Page Break |  | `type.break` `{"b":"impar"}` | cursor no texto | próxima página ímpar | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Quebra de página par | Even Page Break |  | `type.break` `{"b":"par"}` | cursor no texto | próxima página par | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Quebra de linha forçada | Forced Line Break | ⇧↩ | `type.insert` `{"c":" "}` | cursor no texto | sem novo parágrafo | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Quebra de linha opcional | Discretionary Line Break |  | `type.insert` `{"c":"​"}` | cursor no texto | ponto de quebra | [M] |
| Preencher com texto de espaço reservado | Fill with Placeholder Text |  | `type.placeholder` | quadro de texto | completa o quadro | [M] |
| ——— | ——— | | | | | |
| Mostrar caracteres ocultos | Show Hidden Characters | ⌥⌘I | `type.hiddenCharacters` | documento aberto | espaços, parágrafos e quebras | [M] [A] |

### Objeto — Object

| pt-BR | English | macOS | Comando | Habilitado quando | Efeito | Fonte |
|---|---|---|---|---|---|---|
| **Transformar ▸** | **Transform ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Mover… | Move… | ⇧⌘M | `object.transform.move` | há seleção | distância e ângulo, com opção de cópia | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Dimensionar… | Scale… |  | `object.transform.scale` | há seleção | percentual em X e Y | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Girar… | Rotate… |  | `object.transform.rotate` | há seleção | ângulo | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Inclinar… | Shear… |  | `object.transform.shear` | há seleção | ângulo e eixo | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Girar 90° em sentido horário | Rotate 90° CW |  | `object.transform.cw` | há seleção | gira | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Girar 90° em sentido anti-horário | Rotate 90° CCW |  | `object.transform.ccw` | há seleção | gira | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Girar 180° | Rotate 180° |  | `object.transform.180` | há seleção | gira | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Virar horizontalmente | Flip Horizontal |  | `object.transform.flipH` | há seleção | espelha | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Virar verticalmente | Flip Vertical |  | `object.transform.flipV` | há seleção | espelha | [M] |
| **Transformar novamente ▸** | **Transform Again ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Transformar novamente | Transform Again | ⌥⌘3 | `object.again` | houve transformação | repete a última | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Transformar novamente individualmente | Transform Again Individually |  | `object.againEach` | houve transformação | em cada objeto | [M] |
| **Organizar ▸** | **Arrange ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Trazer para a frente | Bring to Front | ⇧⌘] | `object.arrange.front` | há seleção | topo da camada | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Trazer para frente | Bring Forward | ⌘] | `object.arrange.forward` | há seleção | uma posição | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Enviar para trás | Send Backward | ⌘[ | `object.arrange.backward` | há seleção | uma posição | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Enviar para o fundo | Send to Back | ⇧⌘[ | `object.arrange.back` | há seleção | fundo da camada | [M] [A] |
| **Selecionar ▸** | **Select ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Primeiro objeto acima | First Object Above | ⌥⇧⌘] | `object.select.first` | há seleção | muda a seleção | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Próximo objeto acima | Next Object Above | ⌥⌘] | `object.select.above` | há seleção | muda a seleção | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Próximo objeto abaixo | Next Object Below | ⌥⌘[ | `object.select.below` | há seleção | muda a seleção | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Último objeto abaixo | Last Object Below | ⌥⇧⌘[ | `object.select.last` | há seleção | muda a seleção | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Contêiner | Container | Esc | `object.select.container` | conteúdo selecionado | seleciona o quadro | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Conteúdo | Content | ⇧Esc | `object.select.content` | quadro com conteúdo | seleciona a imagem | [M] [A] |
| ——— | ——— | | | | | |
| Agrupar | Group | ⌘G | `object.group` | duas ou mais seleções | cria grupo | [M] [A] |
| Desagrupar | Ungroup | ⇧⌘G | `object.ungroup` | grupo selecionado | desfaz o grupo | [M] [A] |
| Bloquear | Lock | ⌘L | `object.lock` | há seleção | impede mover e selecionar | [M] [A] |
| Desbloquear tudo na página espelhada | Unlock All on Spread | ⌥⌘L | `object.unlockAll` | há itens bloqueados | libera | [M] [A] |
| Ocultar | Hide | ⌘3 | `object.hide` | há seleção | esconde | [M] atalho ‡ |
| Mostrar tudo na página espelhada | Show All on Spread |  | `object.showAll` | há itens ocultos | mostra | [M] |
| ——— | ——— | | | | | |
| Opções do quadro de texto… | Text Frame Options… | ⌘B | `object.textFrameOptions` | quadro de texto | colunas, espaçamento interno, alinhamento vertical | [M] [A] |
| **Objeto ancorado ▸** | **Anchored Object ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Inserir… | Insert… |  | `object.anchor.insert` | cursor no texto | objeto que anda com o texto | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Opções… | Options… |  | `object.anchor.options` | objeto ancorado | posição em relação à linha | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Soltar | Release |  | `object.anchor.release` | objeto ancorado | volta a ser independente | [M] |
| **Ajustar ▸** | **Fitting ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Preencher quadro proporcionalmente | Fill Frame Proportionally | ⌥⇧⌘C | `object.fit` `{"how":"preencher"}` | quadro com imagem | corta o excesso | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ajustar conteúdo proporcionalmente | Fit Content Proportionally | ⌥⇧⌘E | `object.fit` `{"how":"caber"}` | quadro com imagem | cabe inteiro | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ajustar quadro ao conteúdo | Fit Frame to Content | ⌥⌘C | `object.fit` `{"how":"quadro"}` | quadro com conteúdo | muda o quadro | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ajustar conteúdo ao quadro | Fit Content to Frame | ⌥⌘E | `object.fit` `{"how":"esticar"}` | quadro com imagem | distorce para caber | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Centralizar conteúdo | Center Content | ⇧⌘E | `object.fit` `{"how":"centro"}` | quadro com imagem | centraliza | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Limpar opções de ajuste do quadro | Clear Frame Fitting Options |  | `object.fit.clear` | quadro com opções | volta ao padrão | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Opções de ajuste do quadro… | Frame Fitting Options… |  | `object.fit.options` | quadro | corte, alinhamento e ajuste automático | [M] |
| **Conteúdo ▸** | **Content ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Gráfico | Graphic |  | `object.content` `{"to":"grafico"}` | quadro vazio | tipo do quadro | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Texto | Text |  | `object.content` `{"to":"texto"}` | quadro vazio | tipo do quadro | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Não atribuído | Unassigned |  | `object.content` `{"to":"nenhum"}` | quadro vazio | tipo do quadro | [M] |
| **Efeitos ▸** | **Effects ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Transparência… | Transparency… |  | `object.effects.transparency` | há seleção | opacidade e modo | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Sombra projetada… | Drop Shadow… | ⌥⌘M | `object.effects.dropShadow` | há seleção | efeito | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Sombra interna… | Inner Shadow… |  | `object.effects.innerShadow` | há seleção | efeito | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Brilho externo… | Outer Glow… |  | `object.effects.outerGlow` | há seleção | efeito | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Brilho interno… | Inner Glow… |  | `object.effects.innerGlow` | há seleção | efeito | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Chanfro e entalhe… | Bevel and Emboss… |  | `object.effects.bevel` | há seleção | efeito | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Acetinado… | Satin… |  | `object.effects.satin` | há seleção | efeito | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Difusão básica… | Basic Feather… |  | `object.effects.feather` | há seleção | efeito | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Difusão direcional… | Directional Feather… |  | `object.effects.directional` | há seleção | efeito | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Difusão de gradiente… | Gradient Feather… |  | `object.effects.gradient` | há seleção | efeito | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Limpar efeitos | Clear Effects |  | `object.effects.clear` | objeto com efeitos | remove | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Limpar toda a transparência | Clear All Transparency |  | `object.effects.clearAll` | objeto com efeitos | remove também a opacidade | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Luz global… | Global Light… |  | `object.effects.light` | documento aberto | ângulo comum das sombras | [M] |
| Opções de canto… | Corner Options… |  | `object.corners` | quadro retangular | raio e forma de cada canto | [M] |
| Opções de camada do objeto… | Object Layer Options… |  | `object.layerOptions` | arquivo com camadas | mostra ou esconde camadas | [M] |
| **Legendas ▸** | **Captions ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Configurar legendas… | Caption Setup… |  | `object.captions.setup` | documento aberto | metadado, posição e estilo | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Gerar legenda dinâmica | Generate Live Caption |  | `object.captions.live` | imagem | acompanha o metadado | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Gerar legenda estática | Generate Static Caption |  | `object.captions.static` | imagem | texto fixo | [M] |
| ——— | ——— | | | | | |
| **Traçado de recorte ▸** | **Clipping Path ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Opções… | Options… | ⌥⇧⌘K | `object.clipping.options` | imagem | recorte por borda, alfa ou caminho | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Converter traçado de recorte em quadro | Convert Clipping Path to Frame |  | `object.clipping.toFrame` | imagem com recorte | vira quadro | [M] |
| ——— | ——— | | | | | |
| **Caminhos ▸** | **Paths ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Unir | Join |  | `object.paths.join` | caminhos abertos | liga as pontas | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Abrir caminho | Open Path |  | `object.paths.open` | caminho fechado | abre no ponto selecionado | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Fechar caminho | Close Path |  | `object.paths.close` | caminho aberto | fecha | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Inverter caminho | Reverse Path |  | `object.paths.reverse` | caminho | inverte o sentido | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Criar caminho composto | Make Compound Path | ⌘8 | `object.paths.compound` | dois caminhos | furos | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Desfazer caminho composto | Release Compound Path | ⌥⇧⌘8 | `object.paths.release` | caminho composto | separa | [M] atalho ‡ |
| **Pathfinder ▸** | **Pathfinder ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Adicionar | Add |  | `object.pathfinder` `{"op":"unir"}` | dois objetos | união | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Subtrair | Subtract |  | `object.pathfinder` `{"op":"subtrair"}` | dois objetos | tira os da frente | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Interseção | Intersect |  | `object.pathfinder` `{"op":"intersecao"}` | dois objetos | parte comum | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Excluir sobreposição | Exclude Overlap |  | `object.pathfinder` `{"op":"excluir"}` | dois objetos | tira a parte comum | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Menos fundo | Minus Back |  | `object.pathfinder` `{"op":"menosFundo"}` | dois objetos | tira os de trás | [M] |
| **Converter forma ▸** | **Convert Shape ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Retângulo | Rectangle |  | `object.shape` `{"to":"ret"}` | quadro | troca a forma | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Retângulo arredondado | Rounded Rectangle |  | `object.shape` `{"to":"arred"}` | quadro | troca a forma | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Retângulo chanfrado | Beveled Rectangle |  | `object.shape` `{"to":"chanfro"}` | quadro | troca a forma | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Retângulo arredondado invertido | Inverse Rounded Rectangle |  | `object.shape` `{"to":"inverso"}` | quadro | troca a forma | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Elipse | Ellipse |  | `object.shape` `{"to":"elipse"}` | quadro | troca a forma | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Triângulo | Triangle |  | `object.shape` `{"to":"tri"}` | quadro | troca a forma | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Polígono | Polygon |  | `object.shape` `{"to":"pol"}` | quadro | troca a forma | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Linha | Line |  | `object.shape` `{"to":"linha"}` | quadro | troca a forma | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Linha ortogonal | Orthogonal Line |  | `object.shape` `{"to":"orto"}` | quadro | troca a forma | [M] |
| **Interativo ▸** | **Interactive ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Converter em botão | Convert to Button |  | `object.interactive.button` | objeto | ação ao clicar no PDF | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Definir ordem de tabulação… | Set Tab Order… |  | `object.interactive.tabOrder` | há botões | ordem dos campos | [M] |
| **Desempenho de exibição ▸** | **Display ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Exibição rápida | Fast Display |  | `object.display` `{"q":"rapida"}` | objeto | caixa cinza | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Exibição típica | Typical Display |  | `object.display` `{"q":"tipica"}` | objeto | prévia | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Exibição de alta qualidade | High Quality Display |  | `object.display` `{"q":"alta"}` | objeto | resolução cheia | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Usar configuração da vista | Use View Setting |  | `object.display` `{"q":"vista"}` | objeto | segue Exibir | [M] |

### Tabela — Table

| pt-BR | English | macOS | Comando | Habilitado quando | Efeito | Fonte |
|---|---|---|---|---|---|---|
| Inserir tabela… | Insert Table… | ⌥⇧⌘T | `table.insert` | cursor no texto | linhas, colunas, cabeçalho e rodapé | [M] atalho ‡ |
| Converter texto em tabela… | Convert Text to Table… |  | `table.fromText` | texto selecionado | separadores de coluna e linha | [M] |
| Converter tabela em texto… | Convert Table to Text… |  | `table.toText` | em tabela | separadores | [M] |
| ——— | ——— | | | | | |
| **Opções de tabela ▸** | **Table Options ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Configuração da tabela… | Table Setup… | ⌥⇧⌘B | `table.options` `{"tab":"config"}` | em tabela | dimensões, borda e espaçamento | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Traçados de linha alternados… | Alternating Row Strokes… |  | `table.options` `{"tab":"linhas"}` | em tabela | padrão de traços | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Traçados de coluna alternados… | Alternating Column Strokes… |  | `table.options` `{"tab":"colunas"}` | em tabela | padrão de traços | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Preenchimentos alternados… | Alternating Fills… |  | `table.options` `{"tab":"cores"}` | em tabela | faixas de cor | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Cabeçalhos e rodapés… | Headers and Footers… |  | `table.options` `{"tab":"cabecalho"}` | em tabela | linhas repetidas | [M] |
| **Opções de célula ▸** | **Cell Options ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Texto… | Text… | ⌥⌘B | `table.cell` `{"tab":"texto"}` | em tabela | espaçamento, alinhamento e corte | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Traçados e preenchimentos… | Strokes and Fills… |  | `table.cell` `{"tab":"traco"}` | em tabela | borda e cor | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Linhas e colunas… | Rows and Columns… |  | `table.cell` `{"tab":"medidas"}` | em tabela | altura, largura e quebra | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Linhas diagonais… | Diagonal Lines… |  | `table.cell` `{"tab":"diagonais"}` | em tabela | diagonais | [M] |
| ——— | ——— | | | | | |
| **Inserir ▸** | **Insert ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Linha… | Row… | ⌘9 | `table.insertRow` | em tabela | acima ou abaixo | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Coluna… | Column… | ⌥⌘9 | `table.insertColumn` | em tabela | à esquerda ou à direita | [M] [A] |
| **Excluir ▸** | **Delete ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Linha | Row | ⌘⌫ | `table.deleteRow` | em tabela | exclui | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Coluna | Column | ⇧⌫ | `table.deleteColumn` | em tabela | exclui | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Tabela | Table |  | `table.deleteTable` | em tabela | exclui | [M] |
| **Selecionar ▸** | **Select ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Célula | Cell | ⌘/ | `table.select` `{"what":"celula"}` | em tabela | seleciona | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Linha | Row | ⌘3 | `table.select` `{"what":"linha"}` | em tabela | seleciona | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Coluna | Column | ⌥⌘3 | `table.select` `{"what":"coluna"}` | em tabela | seleciona | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Tabela | Table | ⌥⌘A | `table.select` `{"what":"tabela"}` | em tabela | seleciona | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Linhas de cabeçalho | Header Rows |  | `table.select` `{"what":"cabecalho"}` | em tabela | seleciona | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Linhas de corpo | Body Rows |  | `table.select` `{"what":"corpo"}` | em tabela | seleciona | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Linhas de rodapé | Footer Rows |  | `table.select` `{"what":"rodape"}` | em tabela | seleciona | [M] |
| ——— | ——— | | | | | |
| Mesclar células | Merge Cells |  | `table.merge` | várias células | une | [M] |
| Desfazer mesclagem de células | Unmerge Cells |  | `table.unmerge` | célula mesclada | separa | [M] |
| Dividir célula horizontalmente | Split Cell Horizontally |  | `table.splitH` | uma célula | divide | [M] |
| Dividir célula verticalmente | Split Cell Vertically |  | `table.splitV` | uma célula | divide | [M] |
| ——— | ——— | | | | | |
| **Converter linhas ▸** | **Convert Rows ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Em cabeçalho | To Header |  | `table.convertRows` `{"to":"cabecalho"}` | primeiras linhas | repete no topo | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Em corpo | To Body |  | `table.convertRows` `{"to":"corpo"}` | cabeçalho ou rodapé | linha comum | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Em rodapé | To Footer |  | `table.convertRows` `{"to":"rodape"}` | últimas linhas | repete no fim | [M] |
| ——— | ——— | | | | | |
| Distribuir linhas uniformemente | Distribute Rows Evenly |  | `table.distributeRows` | várias linhas | mesma altura | [M] |
| Distribuir colunas uniformemente | Distribute Columns Evenly |  | `table.distributeColumns` | várias colunas | mesma largura | [M] |
| ——— | ——— | | | | | |
| Ir para linha… | Go to Row… |  | `table.goToRow` | em tabela | navega | [M] |

### Exibir — View

| pt-BR | English | macOS | Comando | Habilitado quando | Efeito | Fonte |
|---|---|---|---|---|---|---|
| Visualizar sobreimpressão | Overprint Preview | ⌥⇧⌘Y | `view.overprint` | documento aberto | simula tintas sobrepostas | [M] [A] |
| **Configuração de prova ▸** | **Proof Setup ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Personalizar… | Custom… |  | `view.proofSetup` `{"p":"outro"}` | documento aberto | perfil | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ CMYK do documento | Document CMYK |  | `view.proofSetup` `{"p":"doc"}` | documento aberto | perfil | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ CMYK de trabalho | Working CMYK |  | `view.proofSetup` `{"p":"cmyk"}` | documento aberto | perfil | [M] |
| Cores de prova | Proof Colors |  | `view.proofColors` | documento aberto | simula a impressão | [M] |
| ——— | ——— | | | | | |
| Mais zoom | Zoom In | ⌘= | `view.zoomIn` | documento aberto | próximo nível | [M] [A] |
| Menos zoom | Zoom Out | ⌘- | `view.zoomOut` | documento aberto | nível anterior | [M] [A] |
| Ajustar página à janela | Fit Page in Window | ⌘0 | `view.fitPage` | documento aberto | zoom | [M] [A] |
| Ajustar página espelhada à janela | Fit Spread in Window | ⌥⌘0 | `view.fitSpread` | documento aberto | zoom | [M] [A] |
| Tamanho real | Actual Size | ⌘1 | `view.actualSize` | documento aberto | 100% | [M] [A] |
| Área de trabalho inteira | Entire Pasteboard | ⌥⇧⌘0 | `view.entirePasteboard` | documento aberto | zoom | [M] [A] |
| ——— | ——— | | | | | |
| **Modo de tela ▸** | **Screen Mode ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Normal | Normal |  | `view.screenMode` `{"m":"normal"}` | documento aberto | com guias e bordas | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Visualização | Preview |  | `view.screenMode` `{"m":"previa"}` | documento aberto | só a página | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Sangria | Bleed |  | `view.screenMode` `{"m":"sangria"}` | documento aberto | página e sangria | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Espaçador | Slug |  | `view.screenMode` `{"m":"espacador"}` | documento aberto | página, sangria e espaçador | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Apresentação | Presentation | ⇧W | `view.presentation` | documento aberto | tela cheia, uma página por vez | [M] [A] |
| **Desempenho de exibição ▸** | **Display Performance ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Exibição rápida | Fast Display |  | `view.display` `{"q":"rapida"}` | documento aberto | caixas cinza | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Exibição típica | Typical Display |  | `view.display` `{"q":"tipica"}` | documento aberto | prévias | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Exibição de alta qualidade | High Quality Display |  | `view.display` `{"q":"alta"}` | documento aberto | resolução cheia | [M] |
| ——— | ——— | | | | | |
| Réguas | Hide Rulers | ⌘R | `view.rulers` | documento aberto | mostra ou esconde | [M] [A] |
| **Extras ▸** | **Extras ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Bordas de quadro | Show Frame Edges | ⌃⌘H | `view.frameEdges` | documento aberto | mostra ou esconde | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Encadeamentos de texto | Show Text Threads | ⌥⌘Y | `view.textThreads` | documento aberto | linhas entre quadros | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Captador de conteúdo | Hide Content Grabber |  | `view.contentGrabber` | documento aberto | alvo no centro das imagens | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Cantos dinâmicos | Hide Live Corners |  | `view.liveCorners` | documento aberto | alça amarela | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Notas | Hide Notes |  | `view.notes` | documento aberto | mostra ou esconde | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Hiperlinks | Show Hyperlinks |  | `view.hyperlinks` | documento aberto | mostra ou esconde | [M] |
| **Grades e guias ▸** | **Grids & Guides ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Guias | Show Guides | ⌘; | `view.guides` | documento aberto | mostra ou esconde | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Bloquear guias | Lock Guides | ⌥⌘; | `view.lockGuides` | documento aberto | alterna | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Bloquear guias de coluna | Lock Column Guides |  | `view.lockColumnGuides` | documento aberto | alterna | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ajustar às guias | Snap to Guides | ⇧⌘; | `view.snapGuides` | documento aberto | alterna | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Guias inteligentes | Smart Guides | ⌘U | `view.smartGuides` | documento aberto | alinha a objetos próximos | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Excluir todas as guias da página espelhada | Delete All Guides on Spread |  | `view.deleteGuides` | há guias | exclui | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Grade de linha de base | Show Baseline Grid | ⌥⌘' | `view.baselineGrid` | documento aberto | mostra ou esconde | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Grade do documento | Show Document Grid | ⌘' | `view.documentGrid` | documento aberto | mostra ou esconde | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ajustar à grade do documento | Snap to Document Grid | ⇧⌘' | `view.snapGrid` | documento aberto | alterna | [M] atalho ‡ |
| **Estrutura ▸** | **Structure ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Mostrar estrutura | Show Structure | ⌥⌘1 | `view.structure` | documento aberto | árvore XML | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Quadros marcados | Show Tagged Frames |  | `view.taggedFrames` | documento aberto | cores das marcas | [M] |
| **Editor de matérias ▸** | **Story Editor ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Coluna de nome do estilo | Show Style Name Column |  | `view.storyStyles` | editor aberto | alterna | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Régua de profundidade | Show Depth Ruler |  | `view.storyRuler` | editor aberto | alterna | [M] |

### Janela — Window

| pt-BR | English | macOS | Comando | Habilitado quando | Efeito | Fonte |
|---|---|---|---|---|---|---|
| **Organizar ▸** | **Arrange ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Cascata | Cascade |  | `window.arrange` `{"m":"cascata"}` | vários documentos | organiza | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Lado a lado | Tile |  | `window.arrange` `{"m":"lado"}` | vários documentos | organiza | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Flutuar na janela | Float in Window |  | `window.arrange` `{"m":"flutuar"}` | documento em aba | organiza | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Consolidar todas as janelas | Consolidate All Windows |  | `window.arrange` `{"m":"juntar"}` | janelas flutuantes | organiza | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Nova janela | New Window |  | `window.new` | documento aberto | outra vista do mesmo documento | [M] |
| **Espaço de trabalho ▸** | **Workspace ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ [Básico] | [Essentials] |  | `window.workspace` `{"w":"basico"}` | sempre | conjunto de painéis | ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ [Livro] | [Book] |  | `window.workspace` `{"w":"livro"}` | sempre | conjunto de painéis | ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ [Impressão e provas] | [Printing and Proofing] |  | `window.workspace` `{"w":"impressao"}` | sempre | conjunto de painéis | ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ [Tipografia] | [Typography] |  | `window.workspace` `{"w":"tipografia"}` | sempre | conjunto de painéis | ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ *(montado em tempo de execução: `window.workspace.custom `)* | | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Redefinir espaço de trabalho | Reset Workspace |  | `window.workspace.reset` | sempre | volta ao conjunto original | ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Novo espaço de trabalho… | New Workspace… |  | `window.workspace.new` | sempre | guarda os painéis atuais | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Excluir espaço de trabalho… | Delete Workspace… |  | `window.workspace.delete` | há espaço salvo | exclui | [M] |
| ——— | ——— | | | | | |
| Amostras | Swatches | F5 | `window.panel.swatches` | sempre | mostra o painel | [M] [A] |
| Camadas | Layers | F7 | `window.panel.layers` | sempre | mostra o painel | [M] [A] |
| Controle | Control | ⌥⌘6 | `window.panel.control` | sempre | barra de opções | [M] atalho ‡ |
| **Cor ▸** | **Color ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Cor | Color | F6 | `window.panel.color` | sempre | mostra o painel | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Gradiente | Gradient |  | `window.panel.gradient` | sempre | mostra o painel | [M] |
| **Editorial ▸** | **Editorial ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Controlar alterações | Track Changes |  | `window.panel.trackChanges` | sempre | mostra o painel | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Notas | Notes |  | `window.panel.notes` | sempre | mostra o painel | [M] |
| Efeitos | Effects | ⇧⌘F10 | `window.panel.effects` | sempre | mostra o painel | [M] atalho ‡ |
| **Estilos ▸** | **Styles ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Estilos de caractere | Character Styles | ⇧⌘F11 | `window.panel.characterStyles` | sempre | mostra o painel | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Estilos de célula | Cell Styles |  | `window.panel.cellStyles` | sempre | mostra o painel | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Estilos de objeto | Object Styles | ⌘F7 | `window.panel.objectStyles` | sempre | mostra o painel | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Estilos de parágrafo | Paragraph Styles | ⌘F11 | `window.panel.paragraphStyles` | sempre | mostra o painel | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Estilos de tabela | Table Styles |  | `window.panel.tableStyles` | sempre | mostra o painel | [M] |
| Ferramentas | Tools |  | `window.panel.tools` | sempre | barra de ferramentas | [M] |
| Informações | Info | F8 | `window.panel.info` | sempre | mostra o painel | [M] [A] |
| **Interativo ▸** | **Interactive ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Botões | Buttons |  | `window.panel.buttons` | sempre | mostra o painel | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Hiperlinks | Hyperlinks |  | `window.panel.hyperlinks` | sempre | mostra o painel | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Marcadores | Bookmarks |  | `window.panel.bookmarks` | sempre | mostra o painel | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Transições de página | Page Transitions |  | `window.panel.transitions` | sempre | mostra o painel | [M] |
| **Objeto e layout ▸** | **Object & Layout ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Alinhar | Align | ⇧F7 | `window.panel.align` | sempre | mostra o painel | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Pathfinder | Pathfinder |  | `window.panel.pathfinder` | sempre | mostra o painel | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Transformar | Transform |  | `window.panel.transform` | sempre | mostra o painel | [M] |
| Páginas | Pages | ⌘F12 | `window.panel.pages` | sempre | mostra o painel | [M] [A] |
| Propriedades | Properties |  | `window.panel.properties` | sempre | mostra o painel | ‡ |
| **Saída ▸** | **Output ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Atributos | Attributes |  | `window.panel.attributes` | sempre | mostra o painel | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Comprovação | Preflight | ⌥⇧⌘F | `window.panel.preflight` | sempre | mostra o painel | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Visualização de separações | Separations Preview | ⇧F6 | `window.panel.separations` | sempre | mostra o painel | [M] atalho ‡ |
| **Texto e tabelas ▸** | **Type & Tables ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Caractere | Character | ⌘T | `window.panel.character` | sempre | mostra o painel | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Glifos | Glyphs |  | `window.panel.glyphs` | sempre | mostra o painel | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Índice | Index | ⇧F8 | `window.panel.index` | sempre | mostra o painel | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Matéria | Story |  | `window.panel.story` | sempre | mostra o painel | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Parágrafo | Paragraph | ⌥⌘T | `window.panel.paragraph` | sempre | mostra o painel | [M] [A] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Referências cruzadas | Cross-References |  | `window.panel.crossReferences` | sempre | mostra o painel | [M] |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Tabela | Table | ⇧F9 | `window.panel.table` | sempre | mostra o painel | [M] atalho ‡ |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Texto condicional | Conditional Text |  | `window.panel.conditional` | sempre | mostra o painel | [M] |
| Texto em contorno | Text Wrap | ⌥⌘W | `window.panel.textWrap` | sempre | mostra o painel | [M] [A] |
| Traçado | Stroke | ⌘F10 | `window.panel.stroke` | sempre | mostra o painel | [M] [A] |
| **Utilitários ▸** | **Utilities ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Scripts | Scripts | ⌥⌘F11 | `window.panel.scripts` | sempre | mostra o painel | [M] atalho ‡ |
| Vínculos | Links | ⇧⌘D | `window.panel.links` | sempre | mostra o painel | [M] [A] |
| ——— | ——— | | | | | |
| *(montado em tempo de execução: `window.document `)* | | | | | | |

### Ajuda — Help

| pt-BR | English | macOS | Comando | Habilitado quando | Efeito | Fonte |
|---|---|---|---|---|---|---|
| Atalhos de teclado | Keyboard Shortcuts |  | `help.shortcuts` | sempre | lista os atalhos desta versão | [M] |
| Sobre | About |  | `help.about` | sempre | versão do Estúdio | ‡ |

## 3. Ferramentas

Uma coluna à esquerda, na ordem abaixo. O 1º de cada grupo é o visível; segurar o botão (ou clicar com o botão direito) abre o grupo. Fonte dos nomes: lista [M] (área *Tools*); teclas: [A], salvo ‡. A divisão em grupos é de uso corrente (‡).

| Grupo | Ferramenta (pt-BR) | English | Tecla | id |
|---|---|---|---|---|
| 1 | Ferramenta Seleção | Selection Tool | V | `selecao` |
| 2 | Ferramenta Seleção direta | Direct Selection Tool | A | `direta` |
| 3 | Ferramenta Página | Page Tool | ⇧P | `pagina` |
| 4 | Ferramenta Espaço | Gap Tool | U | `espaco` |
| 5 | Ferramenta Texto | Type Tool | T | `texto` |
| 5 | Ferramenta Texto no caminho | Type on a Path Tool | ⇧T | `textoCaminho` |
| 6 | Ferramenta Linha | Line Tool | \ | `linha` |
| 7 | Ferramenta Caneta | Pen Tool | P | `caneta` |
| 7 | Ferramenta Adicionar ponto de ancoragem | Add Anchor Point Tool | = | `addPonto` |
| 7 | Ferramenta Excluir ponto de ancoragem | Delete Anchor Point Tool | - | `delPonto` |
| 7 | Ferramenta Converter ponto de direção | Convert Direction Point Tool | ⇧C | `convPonto` |
| 8 | Ferramenta Lápis | Pencil Tool | N | `lapis` |
| 8 | Ferramenta Suavizar | Smooth Tool | | `suavizar` |
| 8 | Ferramenta Apagar | Erase Tool | | `apagar` |
| 9 | Ferramenta Quadro de retângulo | Rectangle Frame Tool | F | `quadroRet` |
| 9 | Ferramenta Quadro de elipse | Ellipse Frame Tool | | `quadroElipse` |
| 9 | Ferramenta Quadro de polígono | Polygon Frame Tool | | `quadroPoligono` |
| 10 | Ferramenta Retângulo | Rectangle Tool | M | `ret` |
| 10 | Ferramenta Elipse | Ellipse Tool | L | `elipse` |
| 10 | Ferramenta Polígono | Polygon Tool | | `poligono` |
| 11 | Ferramenta Tesoura | Scissors Tool | C | `tesoura` |
| 12 | Ferramenta Transformação livre | Free Transform Tool | E | `livre` |
| 12 | Ferramenta Girar | Rotate Tool | R | `girar` |
| 12 | Ferramenta Escala | Scale Tool | S | `escala` |
| 12 | Ferramenta Inclinar | Shear Tool | O | `inclinar` |
| 13 | Ferramenta Amostra de gradiente | Gradient Swatch Tool | G | `gradiente` |
| 14 | Ferramenta Difusão de gradiente | Gradient Feather Tool | ⇧G | `difusaoGradiente` |
| 15 | Ferramenta Nota | Note Tool | | `nota` |
| 16 | Ferramenta Conta-gotas | Eyedropper Tool | I | `contaGotas` |
| 16 | Ferramenta Medida | Measure Tool | K | `medida` |
| 17 | Ferramenta Mão | Hand Tool | H | `mao` |
| 18 | Ferramenta Zoom | Zoom Tool | Z | `zoom` |

Abaixo das ferramentas: preenchimento e traçado (X alterna o alvo, ⇧X troca as cores), formatação afeta contêiner ou texto (J), aplicar cor `,`, gradiente `.`, nenhum `/`, e o modo de tela (W alterna Normal e Visualização). Fonte: [A].

### 3.1 Comportamento dos quadros

1. Todo conteúdo fica num **quadro**. Quadro de texto tem porta de entrada (canto superior esquerdo) e de saída (inferior direito).
2. Porta de saída com **+ vermelho** = texto excedente. Clicar na porta carrega o cursor; clicar em outro quadro (ou arrastar) continua a matéria ali.
3. Clicar com texto carregado cria o quadro na largura da coluna; ⌥ clique = semiautomático; ⇧ clique = automático, criando páginas até acabar o texto [A].
4. Duplo clique com Seleção entra no texto; `Esc` volta a selecionar o quadro [A].
5. Imagem: arrastar a alça muda só o quadro; ⌘ arrastar escala quadro e conteúdo; ⇧⌘ mantém a proporção [A]. Seleção direta (ou o alvo central) move a imagem dentro do quadro.
6. Itens da página-mestre aparecem nas páginas com borda pontilhada e não são selecionáveis; ⇧⌘ clique os **substitui** na página [A].

## 4. Painéis e espaço de trabalho

Básico: barra de ferramentas à esquerda, barra Controle em cima, à direita **Propriedades** | Páginas | Camadas; recolhidos: Amostras, Traçado, Cor, Estilos de parágrafo, Estilos de caractere, Vínculos. Composição exata dos espaços de trabalho: ‡.

| Painel | Conteúdo |
|---|---|
| Páginas | mestres em cima (`[Nenhuma]`, `A-Página-mestre`), páginas espelhadas embaixo; arrastar mestre sobre página aplica; botões nova página e excluir |
| Camadas | olho, cadeado, cor; objetos listados dentro da camada |
| Estilos de parágrafo / caractere | `[Parágrafo básico]` / `[Nenhum]`, `+` quando há substituição, ⌥ clique limpa; duplo clique edita |
| Caractere | família, estilo, corpo, entrelinha (entre parênteses = automática 120%), kerning, tracking, escala V/H, linha de base, inclinação, idioma |
| Parágrafo | alinhamentos (9), recuos esq./dir./1ª linha, espaço antes/depois, capitular, hifenizar, alinhar à grade de linha de base |
| Amostras | [Nenhuma], [Papel], [Preto], [Registro], cores de processo; matiz |
| Traçado | espessura, junção, ponta, tipo, alinhamento |
| Texto em contorno | sem contorno, caixa, forma do objeto, saltar objeto, próxima coluna; afastamentos |
| Vínculos | arquivo, página, estado, resolução efetiva |
| Alinhar, Pathfinder, Transformar, Efeitos, Tabela, Glifos, Comprovação | como o nome diz |

## 5. Atalhos fora dos menus

| Ação | Tecla (Mac) | Fonte |
|---|---|---|
| Alternar Normal/Visualização | W | [A] |
| Mover seleção; ×10; 1/10 | setas; ⇧setas; ⇧⌘setas | [A] |
| Duplicar com deslocamento | ⌥setas | [A] |
| Corpo +/− ; ×5 | ⇧⌘. / ⇧⌘, ; ⌥⇧⌘. / ⌥⇧⌘, | [A] |
| Entrelinha; kerning/tracking; linha de base | ⌥↑↓; ⌥←→; ⌥⇧↑↓ | [A] |
| Negrito, itálico, normal, sublinhado, tachado | ⇧⌘B, ⇧⌘I, ⇧⌘Y, ⇧⌘U, ⌃⇧⌘/ | [A] |
| Versais, versaletes, sobrescrito, subscrito | ⇧⌘K, ⇧⌘H, ⇧⌘=, ⌥⇧⌘= | [A] |
| Alinhar esq., centro, dir., justificar, justificar tudo | ⇧⌘L, ⇧⌘C, ⇧⌘R, ⇧⌘J, ⇧⌘F | [A] |
| Entrelinha automática; hifenizar; grade de linha de base | ⌥⇧⌘A; ⌥⇧⌘H; ⌥⇧⌘G | [A] |
| Redefinir estilo de caractere; de parágrafo | ⌥⇧⌘C; ⌥⇧⌘R | [A] |
| Todos os painéis; todos menos Ferramentas e Controle | Tab; ⇧Tab | [A] |
| Escala do objeto +1% / −1%; 5% | ⌘. / ⌘, ; ⌥⌘. / ⌥⌘, | [A] |
| Zoom 200%, 400%, 50%; seleção na janela; último zoom | ⌘2, ⌘4, ⌘5; ⌥⌘=; ⌥⌘2 | [A] |
| Mão; zoom temporários | Espaço (⌥Espaço no texto); ⌘Espaço / ⌥⌘Espaço | [A] |
| Próximo quadro da matéria | ⌥⌘PageDown | [A] |
| Célula seguinte / anterior; célula × texto | Tab / ⇧Tab; Esc | [A] |

⌥⇧⌘C aparece duas vezes nas fontes: *Preencher quadro proporcionalmente* (com quadro selecionado) e *Redefinir estilo de caractere* (com texto). O contexto decide.

## 6. Diálogos principais

- **Novo documento** (⌘N): tamanho predefinido, largura, altura, orientação, páginas, **página espelhada**, página inicial, **quadro de texto principal**, colunas, medianiz, margens (superior, inferior, interna, externa, com corrente), sangria e espaçador. Unidade padrão: mm.
- **Margens e colunas**; **Opções do quadro de texto** (colunas fixas, medianiz, equilibrar colunas, espaçamento interno, justificação vertical, deslocamento da 1ª linha de base, ignorar texto em contorno).
- **Etapa e repetição** (contagem, grade, deslocamentos); **Mover / Dimensionar / Girar / Inclinar** com *Copiar* e *Visualizar*.
- **Opções de estilo de parágrafo**: geral (baseado em, próximo estilo), formatos básicos e avançados, recuos e espaço, tabulações, filetes, hifenização, justificação, capitulares, cor, marcadores e numeração.
- **Inserir tabela**: linhas de corpo, colunas, cabeçalho, rodapé. **Exportar PDF**: intervalo, páginas ou páginas espelhadas, qualidade das imagens, marcas de corte, sangria, espaçador.

## 7. Formatos

| Operação | Formatos |
|---|---|
| Documento próprio | `.pagina` (JSON aberto, imagens embutidas ou vinculadas) |
| Inserir | `.txt`, `.md`, imagens; `.docx` e `.rtf` depois |
| Exportar | `.pdf` (texto vetorial com fontes embutidas), `.png`, `.jpg`, `.txt`; `.idml`, `.epub` depois |

O formato nativo do programa de referência é fechado e não é lido. O intercâmbio público é o IDML (XML compactado).

## 8. Prioridade

- **P0**: documento com páginas espelhadas e mestres; quadros de texto, imagem e forma; matérias encadeadas; estilos de parágrafo e caractere; margens, colunas, guias e grade de linha de base; amostras; camadas; tabelas; PDF.
- **P1**: localizar/alterar, sumário, listas, notas de rodapé, texto em contorno, efeitos básicos, seções, IDML.
- **P2**: livro, XML, interativo, separações, condicional, controle de alterações.
