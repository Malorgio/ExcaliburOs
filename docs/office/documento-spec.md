# Especificação de interface — Escritório › Documento, pt-BR

> Referência funcional para reimplementar um processador de texto cujos menus, faixa de opções e atalhos
> correspondam ao editor de referência. **Só estrutura funcional**: nenhum logotipo, ícone ou marca do fabricante.
> Não é interpretação: registra o que o editor de referência faz e como rotula.

- **Produto coberto:** editor de texto de referência para Mac (canal atual, versão 16.x), interface em português do Brasil.
- **Data da pesquisa:** 29/11/2026.
- **Notação de teclas:** ⌘ Command · ⇧ Shift · ⌥ Option · ⌃ Control · ↩ Return · ⇥ Tab · ⎋ Esc · ⌫ Delete (apagar para trás) · ⌦ Delete para frente · ↖ Home · ↘ End · ⇞ Page Up · ⇟ Page Down · Fn (tecla de função do MacBook).
- **Marcação de confiabilidade:**
  - Entradas com fonte trazem o código da fonte (S1, S2…).
  - Entradas sem fonte oficial encontrada, escritas a partir de conhecimento próprio, levam **(não verificado)**. Antes de implementar, confirme no editor de referência.
  - `*` em um atalho = o fabricante avisa que ele **conflita com atalhos padrão do macOS** (S1).

## 0. Fontes

| Código | Fonte | Uso |
|---|---|---|
| S1 | fabricante Support (pt-BR), "Atalhos de teclado do editor de referência", aba macOS — (página pública de atalhos do editor de referência) | Todas as tabelas de atalhos da §4. Na página, o símbolo ⌘ é uma imagem (`mac-cmd.gif`, alt "o botão Comando no macOS"); aqui foi transcrito como ⌘. |
| S1en | Mesma página em inglês — (página pública de atalhos do editor de referência) | Conferência linha a linha de S1 (mesmas 160+ linhas; nenhuma divergência de tecla encontrada). |
| S1win | Mesma página S1, aba Windows | Só para nomes pt-BR das guias da faixa de opções e dos modos de exibição (Windows e Mac usam os mesmos rótulos de guia). |
| S2 | fabricante Support (pt-BR), "Usar um leitor de tela para explorar e navegar no editor de referência", seção macOS — (página pública de atalhos do editor de referência) | Ordem do foco F6, barra de status, barra de ferramentas de acesso rápido, página inicial (⇧⌘P), Preferências (⌘,), barra de menus. |
| S3 | fabricante Support (pt-BR), "Alterar a fonte padrão no editor de referência", aba macOS — (página pública de atalhos do editor de referência) | Caminho Formatar › Fonte, botão Padrão. |
| S4 | fabricante Support (pt-BR), "Mostrar contagem de palavras", aba macOS — (página pública de atalhos do editor de referência) | Contagem na barra de status; Ferramentas › Contagem de Palavras. |
| S5 | fabricante Support (pt-BR), "Criar uma lista com marcas ou numerada no editor de referência" — (página pública de atalhos do editor de referência) | Regras de lista automática, Return duas vezes, Reiniciar numeração. (Página "Aplica-se a editor de referência 2016 para Mac"; texto em pt-PT.) |
| S6 | fabricante Support (pt-BR), "Modos de documento no editor de referência" — (página pública de atalhos do editor de referência) | Modos Edição / Revisar / Visualização (seletor ao lado de Compartilhar). |
| S7 | fabricante Support (pt-BR), "Ajuda do editor de referência" — (página pública de atalhos do editor de referência) | Confirma que o menu Ajuda da barra de menus tem a busca de recursos/comandos. |
| W1 | repositório de referência, `docs/typing-parity.md` (reimplementação clean-room; só conferência) — https://repositório de referência/blob/main/docs/typing-parity.md | Comportamento de listas, Tab/⇧Tab, Enter em item vazio, colar texto. Usado só como confirmação cruzada; o próprio documento marca o que observou no editor de referência. |
| W2 | repositório de referência, `docs/ui-parity.md` — https://repositório de referência/blob/main/docs/ui-parity.md | Conteúdo da barra de status, Foco, Tela Inteira (⌃⌘F). Só conferência. |

**Não encontrado em fonte oficial:** o fabricante não publica uma lista completa dos itens da barra de menus do macOS nem dos grupos e comandos da faixa de opções do editor de referência. As §2 e §3 vêm, portanto, quase inteiramente de conhecimento próprio e estão marcadas **(não verificado)**. Atalhos que aparecem nelas e que também estão em S1 levam a fonte S1 na coluna do atalho.

**Observações sobre as fontes:**
- Várias páginas "pt-br" do suporte usam termos de Portugal ("separador Base", "Tipo de Letra", "friso"). A interface pt-BR do editor de referência usa **guia Página Inicial**, **Fonte** e **faixa de opções**. Esta especificação usa os termos pt-BR.
- Os nomes das guias de revisão e exibição aparecem de formas diferentes no próprio suporte: S1win diz "guia Revisar" e "guia Exibição"; S2 (macOS) diz "Examinar" e "Exibir". O rótulo pt-BR na interface do editor de referência é **Revisão** e **Exibir** (não verificado). Escolha um e registre em `docs/DECISIONS.md`.

---

## 1. Janela do documento (estrutura geral)

Ordem do foco ao pressionar **F6** (para frente) e **⇧F6** (para trás), segundo S2 (macOS):

1. **Área de conteúdo** — o documento. O leitor de tela anuncia a página e a posição do ponto de inserção.
2. **Barra de status** (rodapé) — estatísticas: página atual/total, contagem de palavras, idioma do texto, nível de zoom. Anúncio de exemplo: "Página seis de quatorze".
3. **Barra de ferramentas de acesso rápido** (no topo, na barra de título) — por exemplo, **Salvamento Automático**, **Imprimir**, **Desfazer** e o nome do documento.
4. **Linha de guias da faixa de opções** — guias como Página Inicial, Inserir, Revisão, Exibir, mais os botões **Compartilhar** e **Comentários** à direita.

Outros elementos:

- **Página inicial / Galeria de documentos.** Fica à esquerda um painel de guias e, à direita, o conteúdo da guia escolhida. Nela se cria um documento, se procuram modelos, se abre um existente e se vê a conta. Atalho a partir do documento: **⇧⌘P** (S2).
- **Preferências do editor de referência:** **⌘,** abre a janela; Esc fecha (S2). Nela estão AutoCorreção, opções da faixa de opções etc. (S2).
- **Barra de menus do aplicativo:** inclui o menu Arquivo e opções para editar texto e formatar tabelas (S2). No VoiceOver, o foco vai até ela com ⌃⌥M (S2; atalho do VoiceOver, não do editor de referência).
- **Seletor de modo** (canto superior direito, ao lado de Compartilhar): **Edição**, **Revisar**, **Visualização** (S6).
  - **Visualização:** somente leitura.
  - **Revisar:** permite comentários e sugestões, e liga automaticamente "Controlar Alterações — Somente Minhas".
  - **Edição:** acesso completo, se houver permissão.
- **Painel de Navegação:** é ligado pela guia Exibir. Tem as abas "Miniaturas" e "Mapa do documento" (S2, texto pt-PT: "painel Miniaturas", "Mapa do documento").
- **Expandir ou recolher a faixa de opções:** ⌘⌥R (S1).

---

## 2. Barra de menus do macOS

Todo o conteúdo desta seção é **(não verificado)**, exceto onde a coluna Fonte indica outra coisa. A ordem segue o editor de referência 16.x para Mac. `—` indica um separador. `▸` indica um submenu.

### 2.1 editor de referência (menu do aplicativo)

| # | Item | Atalho | Efeito | Fonte |
|---|---|---|---|---|
| 1 | Sobre o fabricante editor de referência | — | Abre a janela de versão e licença | (não verificado) |
| — | — | | | |
| 2 | Preferências… | ⌘, | Abre a janela Preferências do editor de referência (Criação e Revisão de Texto, Saída e Compartilhamento, Configurações Pessoais) | S2 (atalho); rótulo (não verificado) |
| — | — | | | |
| 3 | Entrar… / Sair (conta) | — | Entra ou sai da conto fabricante | (não verificado) |
| — | — | | | |
| 4 | Serviços ▸ | — | Submenu padrão do macOS | (não verificado) |
| — | — | | | |
| 5 | Ocultar editor de referência | ⌘H | Oculta o aplicativo | (não verificado) |
| 6 | Ocultar Outros | ⌥⌘H | Oculta os outros aplicativos | (não verificado) |
| 7 | Mostrar Tudo | — | Mostra os aplicativos ocultos | (não verificado) |
| — | — | | | |
| 8 | Sair do editor de referência | ⌘Q | Fecha o aplicativo e pergunta sobre documentos não salvos | (não verificado) |

### 2.2 Arquivo

| # | Item | Atalho | Efeito | Fonte |
|---|---|---|---|---|
| 1 | Novo Documento | ⌘N | Cria um documento em branco a partir do Normal.dotm | (não verificado) |
| 2 | Novo a partir de Modelo… | ⇧⌘P | Abre a Galeria de documentos (página inicial) | S2 (atalho ⇧⌘P = página inicial); rótulo (não verificado) |
| 3 | Abrir… | ⌘O | Abre o seletor de arquivo (Recentes, Compartilhados, Locais) | (não verificado) |
| 4 | Abrir Recentes ▸ | — | Lista os arquivos recentes; último item "Mais…" | (não verificado) |
| — | — | | | |
| 5 | Fechar | ⌘W | Fecha a janela do documento atual | (não verificado); S1 também lista **⌘F4** para "Fechar o documento atual" |
| 6 | Salvar | ⌘S | Salva; se o documento ainda não tem nome, abre Salvar como | (não verificado) |
| 7 | Salvar como… | ⇧⌘S | Abre a caixa de diálogo Salvar como | S1 |
| 8 | Salvar como Modelo… | — | Salva como .dotx/.dotm em Modelos Personalizados do Office | (não verificado) |
| 9 | Procurar Histórico de Versões | — | Abre o painel Histórico de Versões (documentos na nuvem) | (não verificado) |
| — | — | | | |
| 10 | Compartilhar ▸ | — | Convidar Pessoas…, Copiar Link, Enviar uma Cópia ▸ (Documento do editor de referência, PDF) | (não verificado) |
| — | — | | | |
| 11 | Reduzir Tamanho do Arquivo… | — | Compacta as imagens do documento | (não verificado) |
| 12 | Senhas… | — | Define a senha de abertura e a de modificação | (não verificado) |
| 13 | Restringir Permissões ▸ | — | IRM (sem restrição, restrito, gerenciar credenciais) | (não verificado) |
| 14 | Proteger Documento… | — | Protege contra alterações (rastreadas, comentários, formulários) | (não verificado) |
| — | — | | | |
| 15 | Configurar Página… | — | Abre a caixa de diálogo de página do macOS (tamanho do papel, orientação, escala) | (não verificado) |
| 16 | Imprimir… | ⌘P | Abre a caixa de diálogo Imprimir | S1 |
| — | — | | | |
| 17 | Propriedades… | — | Abre a caixa de diálogo de propriedades do documento (Resumo, Estatísticas, Personalizar) | (não verificado) |

### 2.3 Editar

| # | Item | Atalho | Efeito | Fonte |
|---|---|---|---|---|
| 1 | Desfazer *ação* | ⌘Z ou F1 | Desfaz a ação anterior; o rótulo traz o nome da ação ("Desfazer Digitação") | S1 |
| 2 | Refazer / Repetir *ação* | ⌘Y | Refaz a ação anterior, se possível. Quando não há o que refazer, o item vira "Repetir" | S1 (atalho); rótulo (não verificado) |
| — | — | | | |
| 3 | Recortar | ⌘X ou F2 | Recorta a seleção para a área de transferência | S1 |
| 4 | Copiar | ⌘C ou F3 | Copia a seleção para a área de transferência | S1 |
| 5 | Copiar Formatação | ⌘⌥C | Copia a formatação do texto selecionado | S1 (atalho); rótulo (não verificado) |
| 6 | Colar | ⌘V ou F4 | Cola o conteúdo da área de transferência | S1 |
| 7 | Colar Especial… | ⌃⌘V | Abre a caixa de diálogo Colar Especial (formatos, Colar vínculo) | S1 |
| 8 | Colar e Combinar Formatação | ⇧⌘V | Cola apenas o texto | S1 (atalho e efeito "Colar apenas o texto"); rótulo (não verificado) |
| 9 | Colar Formatação | ⌘⌥V | Aplica a formatação copiada | S1 (atalho); rótulo (não verificado) |
| — | — | | | |
| 10 | Limpar ▸ | — | Limpar Formatação; Limpar Conteúdo | (não verificado) |
| 11 | Selecionar Tudo | ⌘A | Seleciona todo o conteúdo do documento | S1 |
| — | — | | | |
| 12 | Localizar ▸ | — | Submenu: | (não verificado) |
| 12.1 | ↳ Localizar… | ⌘F | Leva o foco à caixa "Pesquisar no documento" | S1 |
| 12.2 | ↳ Substituir… (Localizar e Substituir) | ⌃H | Exibe o painel Localizar e Substituir | S1 |
| 12.3 | ↳ Localização Avançada e Substituição… | — | Abre a caixa de diálogo clássica, com Mais opções (formato, especial, curingas) | (não verificado) |
| 12.4 | ↳ Ir para… | ⌘⌥G ou F5 | Exibe a caixa de diálogo Ir para | S1 |
| — | — | | | |
| 13 | Vínculos… | — | Gerencia os vínculos OLE (atualizar, quebrar) | (não verificado) |
| 14 | Objeto | — | Edita/converte o objeto selecionado | (não verificado) |
| — | — | | | |
| 15 | Iniciar Ditado… | Fn Fn | Ditado do macOS | (não verificado) |
| 16 | Emoji e Símbolos | ⌃⌘Espaço | Visualizador de Caracteres do macOS | (não verificado) |

### 2.4 Exibir

| # | Item | Atalho | Efeito | Fonte |
|---|---|---|---|---|
| 1 | Rascunho | ⌘⌥N | Modo Rascunho: texto contínuo, sem margens, sem cabeçalho e rodapé | (não verificado) |
| 2 | Estrutura de Tópicos | ⌘⌥O | Modo Estrutura de Tópicos; abre a guia contextual Estrutura de Tópicos | (não verificado) |
| 3 | Layout de Impressão | ⌘⌥P | Modo padrão: páginas como serão impressas | (não verificado) |
| 4 | Layout da Web | — | O texto se ajusta à largura da janela, sem quebras de página | (não verificado) |
| 5 | Foco | — | Tela cheia só com o documento; Esc sai | (não verificado); W2 descreve Exibir › Foco |
| 6 | Leitura Avançada | — | Abre a Leitura Avançada (largura de coluna, cor de página, espaçamento, sílabas, Ler em Voz Alta) | (não verificado) |
| — | — | | | |
| 7 | Faixa de Opções | ⌘⌥R | Mostra ou oculta a faixa de opções | S1 (atalho "Expanda ou minimize a faixa de opções") |
| 8 | Régua | — | Mostra ou oculta as réguas | (não verificado) |
| 9 | Marcas de Formatação | ⌘8 | Mostra ou oculta ¶, espaços, tabulações | (não verificado) |
| — | — | | | |
| 10 | Barra Lateral ▸ | — | Painel de Navegação; Painel de Revisão; Seletor? | (não verificado) |
| 11 | Cabeçalho e Rodapé | — | Entra na edição de cabeçalho e rodapé | (não verificado) |
| 12 | Notas de Rodapé | — | Vai ao painel ou à área das notas | (não verificado) |
| 13 | Marcação | — | Mostra ou oculta a marcação de revisão | (não verificado) |
| — | — | | | |
| 14 | Zoom… | — | Abre a caixa de diálogo Zoom (ver §5.7) | (não verificado) |
| — | — | | | |
| 15 | Entrar em Tela Inteira | ⌃⌘F | Tela inteira do macOS | (não verificado); W2 também registra ⌃⌘F |

### 2.5 Inserir

| # | Item | Atalho | Efeito | Fonte |
|---|---|---|---|---|
| 1 | Quebra ▸ | — | Submenu: | (não verificado) |
| 1.1 | ↳ Quebra de Página | ⌘↩ | Insere uma quebra de página | S1 |
| 1.2 | ↳ Quebra de Coluna | ⇧⌘↩ | Insere uma quebra de coluna | S1 |
| 1.3 | ↳ Quebra Automática de Texto | ⇧↩ (quebra de linha) | Termina a linha sem terminar o parágrafo | S1 (⇧↩ = quebra de linha); rótulo (não verificado) |
| — | — | | | |
| 1.4 | ↳ Quebra de Seção (Próxima Página) | — | Nova seção que começa na página seguinte | (não verificado) |
| 1.5 | ↳ Quebra de Seção (Contínua) | — | Nova seção na mesma página | (não verificado) |
| 1.6 | ↳ Quebra de Seção (Página Ímpar) | — | Nova seção na próxima página ímpar | (não verificado) |
| 1.7 | ↳ Quebra de Seção (Página Par) | — | Nova seção na próxima página par | (não verificado) |
| 2 | Números de Página… | — | Caixa de diálogo: posição, alinhamento, mostrar na primeira página, Formatar… | (não verificado) |
| 3 | Data e Hora… | — | Caixa de diálogo de formatos; "Atualizar automaticamente" insere um campo DATE | (não verificado) |
| 4 | AutoTexto ▸ | ⌥F3 (criar entrada) | Novo…, lista de entradas | S1 (⌥F3 "Criar uma entrada de AutoTexto"); rótulo (não verificado) |
| 5 | Campo… | ⌘F9 (campo vazio) | Caixa de diálogo Campo (categorias, nomes de campo, opções) | S1 (⌘F9 "Inserir um campo vazio"); rótulo (não verificado) |
| 6 | Símbolo Avançado… | — | Caixa de diálogo Símbolo (Símbolos / Caracteres Especiais) | (não verificado) |
| — | — | | | |
| 7 | Comentário Novo | ⌘⌥A | Insere um comentário | S1 |
| 8 | Nota de Rodapé… | ⌘⌥F (rodapé) / ⌘⌥E (nota de fim) | Caixa de diálogo Notas de Rodapé e Notas de Fim | S1 (atalhos); rótulo (não verificado) |
| 9 | Legenda… | — | Insere uma legenda (Figura, Tabela, Equação) | (não verificado) |
| 10 | Referência Cruzada… | — | Insere um campo REF/PAGEREF | (não verificado) |
| 11 | Índices e Sumários… | — | Sumário, Índice, Índice de Ilustrações, Índice de Autoridades | (não verificado) |
| 12 | Indicador… | ⇧⌘F5 | Caixa de diálogo Indicador | S1 (F5: "⌘⇧F5 exibe a caixa de diálogo Indicador") |
| 13 | Link… | ⌘K | Caixa de diálogo Inserir Hiperlink | (não verificado) |
| — | — | | | |
| 14 | Imagem ▸ | — | Navegador de Fotos…, Imagem do Arquivo…, Imagens Online…, Ícones, Imagens de Banco de Imagens… | (não verificado) |
| 15 | Formas | — | Galeria de formas | (não verificado) |
| 16 | Caixa de Texto ▸ | — | Desenhar Caixa de Texto, Caixa de Texto Vertical | (não verificado) |
| 17 | SmartArt / Gráfico ▸ | — | Galerias de SmartArt e de gráficos | (não verificado) |
| 18 | Objeto… | — | Insere um objeto OLE | (não verificado) |
| 19 | Equação | ⌃= | Insere uma equação | (não verificado) |
| 20 | Arquivo… | — | Insere o conteúdo de outro arquivo | (não verificado) |
| 21 | Marca-d'água… | — | Caixa de diálogo Inserir Marca-d'água (texto ou imagem) | (não verificado) |

### 2.6 Formatar

| # | Item | Atalho | Efeito | Fonte |
|---|---|---|---|---|
| 1 | Fonte… | ⌘D | Caixa de diálogo Fonte (abas Fonte e Avançado; botão **Padrão…**, que define a fonte padrão depois de confirmar com "Sim") | S1 (⌘D) + S3 (caminho Formatar › Fonte, botão Padrão) |
| 2 | Parágrafo… | ⌘⌥M | Caixa de diálogo Parágrafo (Recuos e Espaçamento; Quebras de Linha e de Página) | (não verificado) |
| 3 | Marcadores e Numeração… | — | Caixa de diálogo de listas | (não verificado) |
| 4 | Bordas e Sombreamento… | — | Abas Bordas, Borda da Página, Sombreamento | (não verificado) |
| 5 | Colunas… | — | Número de colunas, largura, linha entre colunas | (não verificado) |
| 6 | Tabulação… | — | Caixa de diálogo Tabulações | (não verificado) |
| 7 | Capitular… | — | Letra capitular (Nenhum, Capitular, Na Margem) | (não verificado) |
| 8 | Direção do Texto… | — | Orientação do texto em caixa de texto ou célula | (não verificado) |
| 9 | Alterar Maiúsculas e Minúsculas… | ⇧F3 (alternar) | Primeira letra da frase maiúscula, minúscula, MAIÚSCULAS, Colocar Cada Palavra em Maiúscula, aLTERNAR | S1 (⇧F3); rótulo (não verificado) |
| — | — | | | |
| 10 | Documento… | — | Margens, layout, Configurar Página… | (não verificado) |
| 11 | Tema ▸ | — | Temas do documento | (não verificado) |
| 12 | Estilo… | — | Caixa de diálogo Estilo (Novo, Modificar, Excluir, Organizador) | (não verificado) |
| 13 | Revelar Formatação… | — | Painel com a formatação da seleção | (não verificado) |
| 14 | AutoFormatação… | ⌘⌥K | Aplica a AutoFormatação ao documento | S1 (⌘⌥K "Habilitar a formatação automática"); rótulo (não verificado) |
| — | — | | | |
| 15 | Organizar / Agrupar / Girar ▸ | — | Para objetos selecionados | (não verificado) |

### 2.7 Ferramentas

| # | Item | Atalho | Efeito | Fonte |
|---|---|---|---|---|
| 1 | Ortografia e Gramática… | ⌘⌥L ou F7 | Abre a verificação (painel Editor) | S1 |
| 2 | Dicionário de Sinônimos… | ⇧F7 | Painel Dicionário de Sinônimos | S1 |
| 3 | Pesquisa Inteligente… | ⌃⌥⌘L | Painel Pesquisa Inteligente (Bing) | (não verificado) |
| 4 | Dicionário | ⌥⇧F7 | Abre o Dicionário | S1 |
| 5 | Hifenização… | — | Automática ou manual, zona, número de hifens consecutivos | (não verificado) |
| 6 | Idioma… | — | Define o idioma de revisão da seleção ("Não verificar ortografia ou gramática") | (não verificado) |
| 7 | Contagem de Palavras… | ⇧⌘G | Caixa de diálogo com páginas, palavras, caracteres, parágrafos e linhas | S4 (item de menu); atalho (não verificado) |
| 8 | AutoCorreção… | — | Preferências › AutoCorreção (AutoCorreção, Formatação Automática ao Digitar, Matemática) | (não verificado) |
| — | — | | | |
| 9 | Controlar Alterações ▸ | ⇧⌘E (ligar/desligar) | Controlar Alterações; Aceitar ou Rejeitar…; Comparar Documentos…; Combinar Documentos… | S1 (⇧⌘E); rótulos (não verificado) |
| 10 | Proteger Documento… | — | Proteção de edição | (não verificado) |
| — | — | | | |
| 11 | Gerenciador de Mala Direta… | — | Assistente de mala direta | (não verificado) |
| 12 | Envelopes… | — | Caixa de diálogo Envelopes | (não verificado) |
| 13 | Etiquetas… | — | Caixa de diálogo Etiquetas | (não verificado) |
| — | — | | | |
| 14 | Macro ▸ | — | Submenu: | (não verificado) |
| 14.1 | ↳ Macros… | ⌥F8 | Caixa de diálogo Macro (criar, executar, editar, excluir) | S1 |
| 14.2 | ↳ Gravar Nova Macro… | — | Inicia a gravação | (não verificado) |
| 14.3 | ↳ Editor do Visual Basic | ⌥F11 | Abre o editor VBA | S1 |
| 15 | Modelos e Suplementos… | — | Modelo anexado, suplementos globais, Organizador | (não verificado) |
| 16 | Personalizar Teclado… | — | Atribui atalhos a comandos, estilos, macros | (não verificado) |
| 17 | Suplementos do editor de referência… / Obter Suplementos | — | Suplementos | (não verificado) |

### 2.8 Tabela

| # | Item | Atalho | Efeito | Fonte |
|---|---|---|---|---|
| 1 | Inserir ▸ | — | Tabela…; Colunas à Esquerda; Colunas à Direita; Linhas Acima; Linhas Abaixo; Células… | (não verificado) |
| 1.x | ↳ Inserir uma linha | ⌃⌘I | Insere uma linha | S1 |
| 2 | Excluir ▸ | — | Tabela; Colunas; Linhas; Células… | (não verificado) |
| 3 | Selecionar ▸ | — | Tabela; Coluna; Linha; Célula | (não verificado) |
| — | — | | | |
| 4 | Mesclar Células | — | Junta as células selecionadas | (não verificado) |
| 5 | Dividir Células… | — | Número de linhas e colunas | (não verificado) |
| 6 | Dividir Tabela | — | Divide a tabela acima da linha atual | (não verificado) |
| — | — | | | |
| 7 | AutoAjuste ▸ | — | AutoAjuste ao Conteúdo; AutoAjuste à Janela; Largura Fixa da Coluna; Distribuir Linhas Uniformemente; Distribuir Colunas Uniformemente | (não verificado) |
| 8 | Repetir como Linhas de Cabeçalho | — | Repete a linha em cada página | (não verificado) |
| — | — | | | |
| 9 | Converter ▸ | — | Converter Texto em Tabela…; Converter Tabela em Texto… | (não verificado) |
| 10 | Classificar… | — | Classifica por até 3 chaves | (não verificado) |
| 11 | Fórmula… | — | Insere um campo = (SUM(ABOVE)…) | (não verificado) |
| — | — | | | |
| 12 | Linhas de Grade | — | Mostra ou oculta as linhas de grade não impressas | (não verificado) |
| 13 | Propriedades da Tabela… | — | Abas Tabela, Linha, Coluna, Célula, Texto Alternativo | (não verificado) |

### 2.9 Janela

| # | Item | Atalho | Efeito | Fonte |
|---|---|---|---|---|
| 1 | Minimizar | ⌘M | Minimiza a janela | (não verificado) |
| 2 | Zoom | — | Zoom da janela (macOS) | (não verificado) |
| — | — | | | |
| 3 | Nova Janela | — | Abre outra janela para o mesmo documento (título "Doc:2") | (não verificado) |
| 4 | Organizar Tudo | — | Organiza as janelas lado a lado | (não verificado) |
| 5 | Dividir | — | Divide a janela em dois painéis | (não verificado) |
| — | — | | | |
| 6 | Trazer Tudo para a Frente | — | Padrão do macOS | (não verificado) |
| — | — | | | |
| 7 | (lista de documentos abertos) | ⌘\` / ⇧⌘\` | Alterna para a próxima / a anterior | S1 (⌘ + acento grave) |
| 7a | Próxima janela de documento | ⌘F6 / ⇧⌘F6 | Alterna para a janela de documento seguinte / anterior | S1 |

### 2.10 Ajuda

| # | Item | Atalho | Efeito | Fonte |
|---|---|---|---|---|
| 1 | Pesquisar (campo) | ⇧⌘/ | Busca recursos, comandos e artigos de ajuda | S7 (existência e função); atalho é o padrão do macOS (não verificado) |
| 2 | Ajuda do editor de referência | — | Abre o painel de ajuda | (não verificado) |
| 3 | Contatar o Suporte | — | Abre o suporte | (não verificado) |
| 4 | Comentários | — | Envia comentários à fabricante | (não verificado) |
| 5 | Mostrar Treinamento | — | Vídeos de treinamento | (não verificado) |
| 6 | Novidades | — | Notas de versão | (não verificado) |
| 7 | Verificar Atualizações | — | Abre o fabricante AutoUpdate | (não verificado) |

> Para reimplementar: o Excalibur não envia nada à fabricante. Os itens 3–7 viram "Sobre", ajuda local ou são omitidos. O item 1 (busca de comandos) deve existir.

---

## 3. Faixa de opções

Ordem das guias (editor de referência, documento comum): **Página Inicial · Inserir · Desenhar · Design · Layout · Referências · Correspondências · Revisão · Exibir** (+ Desenvolvedor, desligada por padrão), com o campo **Diga-me / Pesquisar**, **Comentários** e **Compartilhar** à direita.

- Fonte dos nomes: S1win lista Página Inicial, Inserir, Design, Layout, Referências, Correspondências, Revisar/Revisão, Exibição/Exibir e Desenvolvedor. S2 confirma Página Inicial, Inserir, Exibir, Compartilhar e Comentários no Mac. A presença e a posição de "Desenhar" e todos os grupos e comandos abaixo são **(não verificado)**.
- No Mac os grupos **não têm rótulo visível** por padrão. A preferência "Mostrar rótulos de grupo" os liga (não verificado).

### 3.1 Página Inicial

| Grupo | Comandos (ordem) | Atalhos | Fonte |
|---|---|---|---|
| Área de Transferência | Colar ▾ (Colar, Colar Especial…, Colar e Combinar Formatação) · Recortar · Copiar · Pincel de Formatação | ⌘V, ⌃⌘V, ⇧⌘V; ⌘X; ⌘C; ⌘⌥C/⌘⌥V (copiar/colar formatação) | S1 (atalhos); comandos (não verificado) |
| Fonte | Nome da Fonte · Tamanho da Fonte · Aumentar Tamanho da Fonte · Diminuir Tamanho da Fonte · Maiúsculas e Minúsculas ▾ · Limpar Toda a Formatação · Negrito · Itálico · Sublinhado ▾ · Tachado · Subscrito · Sobrescrito · Efeitos de Texto ▾ · Cor do Realce do Texto ▾ · Cor da Fonte ▾ | ⇧⌘> / ⇧⌘<; ⌘] / ⌘[ (±1 pt); ⇧F3; ⌘B; ⌘I; ⌘U; ⇧⌘X (tachado); ⇧⌘- (subscrito, como S1 lista); ⌘D (caixa Fonte) | S1 (atalhos); comandos (não verificado). Sobrescrito ⇧⌘= (não verificado) |
| Parágrafo | Marcadores ▾ · Numeração ▾ · Lista de Vários Níveis ▾ · Diminuir Recuo · Aumentar Recuo · Classificar · Mostrar/Ocultar ¶ · Alinhar à Esquerda · Centralizar · Alinhar à Direita · Justificar · Espaçamento de Linha e Parágrafo ▾ · Sombreamento ▾ · Bordas ▾ | ⇧⌘L (lista com marcadores); ⇧⌘M / ⌃⇧M (recuo); ⌘L ⌘E ⌘R ⌘J; ⌘1 ⌘2 ⌘5 (espaçamento) | S1 (atalhos); comandos (não verificado); Mostrar ¶ ⌘8 (não verificado) |
| Estilos | Galeria de Estilos (Normal, Sem Espaçamento, Título 1, Título 2, Título, Subtítulo, Ênfase Sutil, Ênfase, Ênfase Intensa, Forte, Citação, Citação Intensa, Referência Sutil, Referência Intensa, Título do Livro, Parágrafo da Lista) · Painel de Estilos | ⇧⌘N (Normal); ⌘⌥1/2/3 (Títulos 1–3) | S1 (atalhos); galeria (não verificado) |
| Edição (Mac: botões soltos) | Localizar ▾ · Substituir · Ditar ▾ · Complementos · Editor · Copilot | ⌘F; ⌃H; ⌘⌥L (Ortografia) | S1 (atalhos); comandos (não verificado) |
| Sensibilidade / Leitura Avançada | conforme a licença | — | (não verificado) |

### 3.2 Inserir

| Grupo | Comandos | Atalhos | Fonte |
|---|---|---|---|
| Páginas | Folha de Rosto ▾ · Página em Branco · Quebra ▾ (Página, Coluna, Quebra Automática de Texto, Seção: Próxima Página, Contínua, Página Par, Página Ímpar) | ⌘↩ (página), ⇧⌘↩ (coluna), ⇧↩ (linha) | S1 (atalhos); comandos (não verificado) |
| Tabelas | Tabela ▾ (grade, Inserir Tabela…, Desenhar Tabela, Converter Texto em Tabela…, Planilha) | — | (não verificado) |
| Ilustrações | Imagens ▾ · Formas ▾ · Ícones · Modelos 3D ▾ · SmartArt · Gráfico ▾ · Captura de Tela ▾ | — | (não verificado) |
| Suplementos | Obter Suplementos · Meus Suplementos · Wikipédia | — | (não verificado) |
| Mídia | Vídeo Online | — | (não verificado) |
| Links | Link ▾ · Indicador · Referência Cruzada | ⌘K (Link); ⇧⌘F5 (Indicador) | S1 (Indicador); restante (não verificado) |
| Comentários | Comentário Novo | ⌘⌥A | S1 |
| Cabeçalho e Rodapé | Cabeçalho ▾ · Rodapé ▾ · Número de Página ▾ | — | (não verificado) |
| Texto | Caixa de Texto ▾ · Partes Rápidas ▾ (AutoTexto, Campo…) · WordArt ▾ · Letra Capitular ▾ · Linha de Assinatura · Data e Hora · Objeto ▾ | ⌥F3 (AutoTexto), ⌘F9 (campo vazio) | S1 (atalhos); comandos (não verificado) |
| Símbolos | Equação ▾ · Símbolo Avançado ▾ | (,C,) → ©; ⌥R → ®; ⌥2 → ™ | S1 (atalhos); comandos (não verificado) |

### 3.3 Desenhar

| Grupo | Comandos | Atalhos | Fonte |
|---|---|---|---|
| Ferramentas de desenho | Selecionar (Laço) · Borracha · Canetas (Caneta, Lápis, Marca-texto, com cor/espessura) · Adicionar Caneta | ⌃⌘Z (alternar o modo de desenho) | S1 (⌃⌘Z); comandos (não verificado) |
| Converter | Tinta para Forma · Tinta para Matemática | — | (não verificado) |
| Inserir | Tela de Desenho | — | (não verificado) |
| Repetir | Reprodução de Tinta | — | (não verificado) |

### 3.4 Design

| Grupo | Comandos | Fonte |
|---|---|---|
| Temas | Temas ▾ | (não verificado) |
| Formatação do Documento | Galeria de Conjuntos de Estilos · Cores ▾ · Fontes ▾ · Espaçamento entre Parágrafos ▾ · Efeitos ▾ · Definir como Padrão | (não verificado) |
| Plano de Fundo da Página | Marca-d'água ▾ · Cor da Página ▾ · Bordas de Página | (não verificado) |

### 3.5 Layout

| Grupo | Comandos | Fonte |
|---|---|---|
| Configurar Página | Margens ▾ (Normal, Estreita, Moderada, Larga, Espelhada, Margens Personalizadas…) · Orientação ▾ (Retrato, Paisagem) · Tamanho ▾ (A4, Carta…) · Colunas ▾ · Quebras ▾ · Números de Linha ▾ · Hifenização ▾ | (não verificado) |
| Parágrafo | Recuo: Esquerdo / Direito (caixas numéricas) · Espaçamento: Antes / Depois (caixas numéricas) | (não verificado) |
| Organizar | Posição ▾ · Quebra de Texto Automática ▾ · Avançar · Recuar · Painel de Seleção · Alinhar ▾ · Agrupar ▾ · Girar ▾ | (não verificado) |

### 3.6 Referências

| Grupo | Comandos | Atalhos | Fonte |
|---|---|---|---|
| Sumário | Sumário ▾ · Atualizar Sumário · Adicionar Texto ▾ | — | (não verificado) |
| Notas de Rodapé | Inserir Nota de Rodapé · Inserir Nota de Fim · Próxima Nota de Rodapé ▾ · Mostrar Notas | ⌘⌥F / ⌘⌥E | S1 (atalhos); comandos (não verificado) |
| Pesquisa | Pesquisador / Pesquisa Inteligente | — | (não verificado) |
| Citações e Bibliografia | Inserir Citação ▾ · Citações (painel) · Estilo de Bibliografia ▾ · Bibliografia ▾ | — | (não verificado) |
| Legendas | Inserir Legenda · Inserir Índice de Ilustrações · Atualizar Tabela · Referência Cruzada | — | (não verificado) |
| Índice | Marcar Entrada · Inserir Índice · Atualizar Índice | — | (não verificado) |
| Índice de Autoridades | Marcar Citação · Inserir Índice de Autoridades · Atualizar Índice | — | (não verificado) |

### 3.7 Correspondências

| Grupo | Comandos | Fonte |
|---|---|---|
| Criar | Envelopes · Etiquetas | (não verificado) |
| Iniciar Mala Direta | Iniciar Mala Direta ▾ · Selecionar Destinatários ▾ · Editar Lista de Destinatários | (não verificado) |
| Gravar e Inserir Campos | Realçar Campos de Mesclagem · Bloco de Endereço · Linha de Saudação · Inserir Campo de Mesclagem ▾ · Regras ▾ · Coincidir Campos | (não verificado) |
| Visualizar Resultados | Visualizar Resultados · Primeiro / Anterior / registro / Próximo / Último · Localizar Destinatário · Verificar se Há Erros | (não verificado) |
| Concluir | Concluir e Mesclar ▾ (Editar Documentos Individuais, Imprimir Documentos, Mesclar para E-mail) | (não verificado) |

S1 (Windows) lista atalhos de mala direta, mas S1 (macOS) não. No Mac, nenhum atalho de mala direta é documentado.

### 3.8 Revisão

| Grupo | Comandos | Atalhos | Fonte |
|---|---|---|---|
| Revisão de Texto | Editor (Ortografia e Gramática) · Dicionário de Sinônimos · Contagem de Palavras | ⌘⌥L / F7; ⇧F7; ⇧⌘G | S1 (F7, ⇧F7, ⌘⌥L); ⇧⌘G (não verificado) |
| Fala | Ler em Voz Alta | — | (não verificado) |
| Acessibilidade | Verificar Acessibilidade | — | (não verificado) |
| Idioma | Traduzir ▾ · Idioma ▾ (Definir Idioma de Revisão…) | — | (não verificado) |
| Comentários | Comentário Novo · Excluir ▾ · Anterior · Próximo · Mostrar Comentários | ⌘⌥A | S1 |
| Controle | Controlar Alterações (Para Todos / Somente Minhas) · Exibir para Revisão ▾ (Marcação Simples, Toda a Marcação, Sem Marcação, Original) · Mostrar Marcações ▾ · Painel de Revisão ▾ | ⇧⌘E | S1 (⇧⌘E); comandos (não verificado) |
| Alterações | Aceitar ▾ · Rejeitar ▾ · Anterior · Próxima | — | (não verificado) |
| Comparar | Comparar ▾ (Comparar Documentos…, Combinar Documentos…) | — | (não verificado) |
| Proteger | Bloquear Autores · Proteger Documento · Restringir Permissões | — | (não verificado) |
| Tinta | Ocultar Tinta ▾ | — | (não verificado) |

No Painel de Revisão: **⌘↖** vai ao início da lista de comentários e **⌘↘** ao fim. Dentro de um comentário, **↖** vai ao início e **↘** ao fim (S1).

### 3.9 Exibir

| Grupo | Comandos | Fonte |
|---|---|---|
| Modos | Leitura Avançada · Foco · Layout de Impressão · Layout da Web · Estrutura de Tópicos · Rascunho | (não verificado); S2 confirma o botão de alternar "Painel de navegação" nesta guia |
| Movimentação de Página | Vertical · Lado a Lado | (não verificado) |
| Mostrar | Régua · Linhas de Grade · Painel de Navegação | S2 (Painel de Navegação); restante (não verificado) |
| Zoom | Zoom (caixa de diálogo) · 100% · Uma Página · Várias Páginas · Largura da Página | (não verificado) |
| Janela | Nova Janela · Organizar Tudo · Dividir | (não verificado) |
| Macros | Macros ▾ · Gravar Macro | ⌥F8 = Macros (S1) |
| Propriedades | Propriedades do Documento | (não verificado) |

### 3.10 Guias contextuais (aparecem conforme a seleção)

| Guia | Quando aparece | Grupos/comandos principais | Fonte |
|---|---|---|---|
| Design da Tabela | Cursor em tabela | Opções de Estilo de Tabela (Linha de Cabeçalho, Linha de Total, Linhas em Tiras, Primeira Coluna, Última Coluna, Colunas em Tiras) · Estilos de Tabela · Sombreamento · Estilos de Borda · Espessura da Linha · Cor da Caneta · Bordas · Pincel de Borda | (não verificado) |
| Layout da Tabela | Cursor em tabela | Selecionar · Linhas de Grade · Propriedades · Desenhar Tabela · Borracha · Excluir · Inserir Acima/Abaixo/à Esquerda/à Direita · Mesclar Células · Dividir Células · Dividir Tabela · AutoAjuste · Altura/Largura · Distribuir Linhas/Colunas · Alinhamento (9 posições) · Direção do Texto · Margens das Células · Classificar · Repetir Linhas de Cabeçalho · Converter em Texto · Fórmula | (não verificado) |
| Cabeçalho e Rodapé | Edição de cabeçalho/rodapé | Cabeçalho · Rodapé · Número de Página · Data e Hora · Imagens · Anterior · Próxima · Vincular ao Anterior · Primeira Página Diferente · Páginas Pares e Ímpares Diferentes · Mostrar Texto do Documento · Posição do cabeçalho/rodapé · Fechar Cabeçalho e Rodapé | (não verificado) |
| Formato da Imagem | Imagem selecionada | Remover Plano de Fundo · Correções · Cor · Efeitos Artísticos · Transparência · Compactar · Alterar Imagem · Redefinir · Estilos · Borda · Efeitos · Texto Alt · Posição · Quebra de Texto · Organizar · Cortar · Altura/Largura | (não verificado) |
| Formato da Forma | Forma ou caixa de texto selecionada | Inserir Formas · Estilos de Forma · Preenchimento · Contorno · Efeitos · Estilos de WordArt · Texto · Organizar · Tamanho | (não verificado) |
| Estrutura de Tópicos | Modo Estrutura de Tópicos | Promover para Título 1 · Promover · Nível ▾ · Rebaixar · Rebaixar para Corpo de Texto · Mover para Cima · Mover para Baixo · Expandir · Recolher · Mostrar Nível ▾ · Mostrar Formatação do Texto · Mostrar Somente a Primeira Linha · Mostrar Documento · Fechar Modo de Exibição de Estrutura de Tópicos | (não verificado); atalhos em §4.12 (S1) |
| Equação | Dentro de uma equação | Equação · Profissional/Linear · Conversões · Símbolos · Estruturas | (não verificado) |

---

## 4. Atalhos de teclado completos (editor de referência, conforme o fabricante)

**Fonte de todas as tabelas desta seção: S1 (aba macOS), conferida com S1en.** As descrições em pt-BR são as de S1, sem alteração além da notação das teclas. `*` = conflita com atalho do macOS (S1). Ao reimplementar, o app pode tratar os `*` como opcionais.

Observações de S1:
- Muitos atalhos com Ctrl no Windows também funcionam com Control no editor de referência, mas não todos.
- F1–F12 podem exigir **Fn**, a menos que "Usar as teclas F1, F2 etc. como teclas de função padrão" esteja ativado no macOS.
- Para usar a faixa de opções pelo teclado, o macOS deve ter "Acesso total ao teclado" em **Todos os controles** (⌃F7).

### 4.1 Atalhos usados com frequência

| Ação | Teclas |
|---|---|
| Desfazer a ação anterior. | ⌘Z ou F1 |
| Refazer a ação anterior, se possível. | ⌘Y |
| Recortar o conteúdo selecionado para a área de transferência. | ⌘X ou F2 |
| Copiar o conteúdo selecionado para a área de transferência. | ⌘C ou F3 |
| Colar os conteúdos da Área de transferência. | ⌘V ou F4 |
| Colar apenas o texto. | ⇧⌘V |
| Ampliar. | ⌘+ |
| Reduzir. | ⌘- |
| Voltar para o zoom de 100%. | ⌘0 |
| Aumentar ou diminuir o zoom com o mouse. | ⌘+rolagem |
| Exibir o menu de atalho do item selecionado. * | ⇧F10 |
| Exibir a caixa de diálogo Ir para. | ⌘⌥G ou F5 |
| Exibir a caixa de diálogo Ortografia e Gramática. | ⌘⌥L ou F7 |
| Habilitar o modo de seleção estendida. | F8 |
| Alternar para a próxima janela. | ⌘\` (acento grave) |
| Alternar para a janela anterior. | ⇧⌘\` |
| Exibir a caixa de diálogo Salvar como. | ⇧⌘S |
| Localizar texto (mover o foco para a caixa Pesquisar no documento). | ⌘F |
| Exibir o painel Localizar e substituir. | ⌃H |
| Exibir a caixa de diálogo Imprimir. | ⌘P |
| Fechar o documento atual. | ⌘F4 |
| Expandir ou minimizar a faixa de opções. | ⌘⌥R |
| Localizar o próximo erro ortográfico ou gramatical (requer "Verificar ortografia ao digitar"). | ⌥F7 |
| Abrir o dicionário. | ⌥⇧F7 |

### 4.2 Navegar pelo documento

| Ação | Teclas |
|---|---|
| Mover o cursor uma palavra para a esquerda. | ⌥← |
| Mover o cursor uma palavra para a direita. | ⌥→ |
| Mover o cursor um parágrafo para cima. | ⌘↑ |
| Mover o cursor um parágrafo para baixo. | ⌘↓ |
| Mover o cursor para o início da linha atual. | ⌘← ou ↖ (Home) |
| Mover o cursor para o final da linha atual. | ⌘→ ou ↘ (End) |
| Mover o cursor para o início da página anterior. | ⌘⇞ (MacBook: ⌘Fn↑) |
| Mover o cursor para o início da página seguinte. | ⌘⇟ (MacBook: ⌘Fn↓) |
| Mover o cursor para o início do documento. | ⌘↖ (MacBook: ⌘Fn←) |
| Mover o cursor para o final do documento. | ⌘↘ (MacBook: ⌘Fn→) |
| Mover para o ponto de inserção anterior. | ⇧F5 |
| Rolar o documento uma tela para cima, movendo o cursor. | ⇞ |
| Rolar o documento uma tela para baixo, movendo o cursor. | ⇟ |

### 4.3 Selecionar texto e elementos gráficos

S1 dá a regra geral: a combinação que move o cursor, somada a ⇧, seleciona o mesmo trecho.

| Ação | Teclas |
|---|---|
| Selecionar vários itens que não estão próximos uns dos outros. | Selecionar o primeiro, manter ⌘ e clicar nos demais |
| Selecionar texto. | ⇧+setas |
| Selecionar a palavra à esquerda. | ⇧⌥← |
| Selecionar a palavra à direita. | ⇧⌥→ |
| Selecionar até o início da linha atual. | ⇧⌘← ou ⇧↖ |
| Selecionar até o final da linha atual. | ⇧⌘→ ou ⇧↘ |
| Selecionar até o início do parágrafo atual. | ⇧⌘↑ |
| Selecionar até o final do parágrafo atual. | ⇧⌘↓ |
| Selecionar até o início da tela. | ⇧⇞ |
| Selecionar até o final da tela. | ⇧⇟ |
| Selecionar até o início do documento. | ⇧⌘↖ |
| Selecionar até o final do documento. | ⇧⌘↘ |
| Selecionar até o final da janela. | ⇧⌥⌘⇟ |
| Selecionar todo o conteúdo do documento. | ⌘A |

### 4.4 Estender uma seleção

| Ação | Teclas |
|---|---|
| Começar a estender a seleção. * (Nesse modo, clicar estende a seleção até o ponto clicado.) | F8 |
| Selecionar o caractere mais próximo à esquerda. | F8, ← |
| Selecionar o caractere mais próximo à direita. | F8, → |
| Expandir a seleção (palavra → frase → parágrafo → seção → documento). | F8 repetidamente |
| Reduzir a seleção. * | ⇧F8 |
| Selecionar um bloco de texto vertical. | ⇧⌘F8 e depois as setas |
| Parar de expandir a seleção. | Esc |

### 4.5 Editar texto e elementos gráficos

| Ação | Teclas |
|---|---|
| Recortar para a área de transferência. | ⌘X / F2 |
| Copiar para a área de transferência. | ⌘C / F3 |
| Colar da área de transferência. | ⌘V / F4 |
| Exibir a caixa de diálogo Colar Especial. | ⌃⌘V |
| Recortar o conteúdo selecionado para o Especial (Spike). | ⌘F3 |
| Colar o conteúdo do Especial. | ⇧⌘F3 |
| Copiar a formatação do texto selecionado. | ⌘⌥C |
| Colar a formatação do texto selecionado. | ⌘⌥V |
| Colar apenas o texto. | ⇧⌘V |
| Criar uma entrada de AutoTexto. | ⌥F3 |

### 4.6 Alinhar e formatar parágrafos (inclui estilos)

| Ação | Teclas |
|---|---|
| Centralizar o parágrafo. | ⌘E |
| Justificar o parágrafo. | ⌘J |
| Alinhar o parágrafo à esquerda. | ⌘L |
| Alinhar o parágrafo à direita. | ⌘R |
| Recuar o parágrafo. | ⌃⇧M |
| Remover o recuo de um parágrafo. | ⇧⌘M |
| Criar um recuo deslocado. | ⌘T |
| Remover um recuo deslocado. | ⇧⌘T |
| Aplicar espaçamento simples ao parágrafo. | ⌘1 |
| Aplicar espaçamento duplo ao parágrafo. | ⌘2 |
| Aplicar espaçamento entre linhas de 1,5 ao parágrafo. | ⌘5 |
| Habilitar a formatação automática. | ⌘⌥K |
| Aplicar o estilo Normal. | ⇧⌘N |
| Aplicar o estilo Título 1. | ⌘⌥1 |
| Aplicar o estilo Título 2. | ⌘⌥2 |
| Aplicar o estilo Título 3. | ⌘⌥3 |
| Aplicar o estilo de Lista (com o cursor no início de uma linha). | ⇧⌘L |
| Inserir um espaço incondicional. | ⌥Espaço |

### 4.7 Formatar caracteres

| Ação | Teclas |
|---|---|
| Aumentar o tamanho da fonte. | ⇧⌘> |
| Diminuir o tamanho da fonte. | ⇧⌘< |
| Aumentar em 1 ponto o tamanho da fonte. | ⌘] |
| Diminuir em 1 ponto o tamanho da fonte. | ⌘[ |
| Exibir a caixa de diálogo Fonte. | ⌘D |
| Alternar o texto entre maiúsculas, minúsculas e capitalização de título. | ⇧F3 |
| Alterar o texto para todas as letras maiúsculas. | ⇧⌘A |
| Aplicar formatação de negrito. | ⌘B |
| Adicionar uma lista com marcadores. | ⇧⌘L |
| Aplicar formatação de sublinhado. | ⌘U |
| Aplicar sublinhado às palavras, mas não aos espaços. | ⇧⌘W |
| Aplicar formatação de sublinhado duplo. | ⇧⌘D |
| Aplicar formatação em itálico. | ⌘I |
| Aplicar formatação em versalete. | ⇧⌘K |
| Aplicar formatação em tachado. | ⇧⌘X |
| Aplicar formatação com subscrito. | ⇧⌘- |

Lacunas de S1: a página **não lista** sobrescrito nem itálico/negrito de seleção parcial.
- Sobrescrito no editor de referência: **⇧⌘=** (não verificado).
- Subscrito: S1 diz ⇧⌘-. O editor de referência costuma usar **⌘=** (não verificado). Teste no editor de referência antes de escolher.
- Limpar formatação de caractere **⌃Espaço** e realce **⇧⌘H** (não verificado).

### 4.8 Inserir caracteres especiais

| Ação | Teclas |
|---|---|
| Inserir um campo vazio. | ⌘F9 |
| Inserir uma quebra de linha. | ⇧↩ |
| Inserir uma quebra de página. | ⌘↩ |
| Inserir uma quebra de coluna. | ⇧⌘↩ |
| Inserir um hífen condicional. | ⌘⌥- |
| Inserir um hífen incondicional. | ⇧⌥- |
| Inserir o símbolo de direitos autorais (©). | digitar `(`, `c`, `)` (AutoCorreção) |
| Inserir o símbolo de marca registrada (®). | ⌥R |
| Inserir o símbolo de marca comercial (™). | ⌥2 |

### 4.9 Tabelas — mover-se

| Ação | Teclas |
|---|---|
| Ir para a próxima célula e selecionar seu conteúdo. | ⇥ |
| Ir para a célula anterior e selecionar seu conteúdo. | ⇧⇥ |
| Mover-se para a próxima linha. | ↓ |
| Ir para a linha anterior. | ↑ |
| Ir para a primeira célula da linha. | ⌃↖ |
| Ir para a última célula da linha. | ⌃↘ |
| Ir para a primeira célula da coluna. | ⌃⇞ |
| Ir para a última célula da coluna. | ⌃⇟ |
| Adicionar uma nova linha ao final da tabela. | ⇥ no final da última linha |
| Inserir uma linha. | ⌃⌘I |

### 4.10 Tabelas — selecionar, redimensionar, parágrafos e tabulação

| Ação | Teclas |
|---|---|
| Selecionar o conteúdo da próxima célula. | ⇥ |
| Selecionar o conteúdo da célula anterior. | ⇧⇥ |
| Estender a seleção para as células adjacentes. | ⇧+setas |
| Selecionar uma linha. | Na primeira ou última célula da linha, ⇧⌥↘ ou ⇧⌥↖ (S1 diz "Shift+Alt+End ou Home") |
| **Régua:** manter as colunas à direita e mudar a largura da tabela. | arrastar o limite da coluna na régua |
| **Régua:** mover uma única linha de coluna e manter a largura da tabela. | ⇧+arrastar |
| **Régua:** redimensionar igualmente as colunas à direita e manter a largura. | ⇧⌘+arrastar |
| **Régua:** redimensionar proporcionalmente as colunas à direita e manter a largura. | ⌘+arrastar |
| **Na tabela:** mover uma única linha de coluna e manter a largura. | arrastar o limite |
| **Na tabela:** manter as colunas à direita e mudar a largura. | ⇧+arrastar |
| **Na tabela:** redimensionar igualmente as colunas à direita. | ⇧⌘+arrastar |
| **Na tabela:** redimensionar proporcionalmente as colunas à direita. | ⌘+arrastar |
| (Dica S1) Desativar o ajuste ao redimensionar e ver as medidas na régua. | manter ⌥ junto |
| Inserir um novo parágrafo em uma célula. | ↩ |
| Inserir um caractere de tabulação em uma célula. | ⌥⇥ |

### 4.11 Desenho

| Ação | Teclas |
|---|---|
| Alternar o modo de desenho. | ⌃⌘Z |

### 4.12 Campos

| Ação | Teclas |
|---|---|
| Inserir um campo DATE. | ⌃⇧D |
| Inserir um campo LISTNUM. | ⌘⌥⇧L |
| Inserir um campo PAGE. | ⌃⇧P |
| Inserir um campo TIME. | ⌃⇧T |
| Inserir um campo vazio. | ⌘F9 |
| Atualizar os campos selecionados. * | F9 |
| Alternar entre o código de campo e seu resultado. * | ⇧F9 |
| Alternar entre todos os códigos de campo e seus resultados. | ⌥F9 |
| Executar GOTOBUTTON ou MACROBUTTON de um campo que exibe resultados. | ⌥⇧F9 |
| Proteger (bloquear) um campo. | ⌘F11 |
| Desbloquear um campo. | ⇧⌘F11 |
| Desvincular o campo atual. | ⇧⌘F9 (da tabela F9) |
| Ir para o próximo campo. * | F11 |
| Ir para o campo anterior. * | ⇧F11 |

### 4.13 Estrutura de tópicos (só no modo Estrutura de Tópicos)

| Ação | Teclas |
|---|---|
| Promover um parágrafo. | ⌃⇧← |
| Rebaixar um parágrafo. | ⌃⇧→ |
| Rebaixar o parágrafo para corpo de texto. | ⇧⌘N |
| Mover os parágrafos selecionados para cima. * | ⌃⇧↑ |
| Mover os parágrafos selecionados para baixo. * | ⌃⇧↓ |
| Expandir o texto embaixo de um título. | ⌃⇧+ |
| Recolher o texto embaixo de um título. * | ⌃⇧- |
| Expandir todos os títulos e o corpo de texto, ou recolher todo o corpo de texto. | ⌃⇧A |
| Alternar entre mostrar a primeira linha do corpo de texto e todo o corpo de texto. | ⌃⇧L |
| Mostrar todos os títulos até o nível especificado. | ⌃⇧+número do nível |

### 4.14 Revisar um documento

| Ação | Teclas |
|---|---|
| Inserir um comentário. | ⌘⌥A |
| Ativar ou desativar o controle de alterações. | ⇧⌘E |
| Ir para o início de um comentário. | ↖ |
| Ir para o final de um comentário. | ↘ (nem todo teclado tem End) |
| Ir para o início da lista de comentários (Painel de Revisão). | ⌘↖ |
| Ir para o final da lista de comentários (Painel de Revisão). | ⌘↘ |

### 4.15 Notas de rodapé e notas de fim

| Ação | Teclas |
|---|---|
| Inserir uma nota de rodapé. | ⌘⌥F |
| Inserir uma nota de fim. | ⌘⌥E |

### 4.16 Idiomas da direita para a esquerda

Requer que os atalhos estejam habilitados para a fonte de entrada nos Ajustes de Teclado do macOS (S1).

| Ação | Teclas |
|---|---|
| Alternar a direção da escrita para da direita para a esquerda. | ⌃⌘← |
| Alternar a direção da escrita para da esquerda para a direita. | ⌃⌘→ |

### 4.17 Zoom

| Ação | Teclas |
|---|---|
| Ampliar. | ⌘+ |
| Reduzir. | ⌘- |
| Retornar ao zoom de 100%. | ⌘0 |
| Aumentar e diminuir o zoom. | ⌘+rolagem |

### 4.18 Teclas de função (tabela completa de S1)

| Tecla | Sozinha | ⇧ | ⌘ | ⇧⌘ | ⌥ | ⌥⇧ |
|---|---|---|---|---|---|---|
| F1 | Desfaz a ação anterior | — | — | — | — | — |
| F2 | Recorta para a área de transferência | Copia o texto/gráfico selecionado para um ponto escolhido com as setas (↩ confirma, Esc cancela) | — | — | — | — |
| F3 | Copia para a área de transferência | Alterna maiúsculas/minúsculas/título | Recorta para o Especial | Cola o Especial | Cria entrada de AutoTexto | — |
| F4 | Cola da área de transferência | Repete a última ação Localizar ou Ir para | (S1 repete "Shift+F4" com ⌘; ambíguo) | — | — | — |
| F5 | Exibe Ir para | Move o cursor para a última alteração | — | Exibe a caixa de diálogo Indicador | — | — |
| F6 | Alterna documento → painel de tarefas → barra de status → faixa de opções (inclui os painéis de uma janela dividida) | Alterna documento → faixa de opções → barra de status → painel de tarefas | Próxima janela de documento | Janela de documento anterior | — | — |
| F7 | Ortografia e Gramática | Painel Dicionário de Sinônimos | — | Atualiza informações vinculadas de um documento de origem do editor de referência | Próximo erro ortográfico/gramatical | Abre o Dicionário |
| F8 | Estende a seleção * | Reduz a seleção * | — | Liga/desliga o modo de seleção estendida (as setas estendem) | Caixa de diálogo Macro | — |
| F9 | Atualiza os campos selecionados * | Alterna código de campo/resultado * | Insere campo vazio | Desvincula o campo atual | Alterna todos os códigos/resultados | Executa GOTOBUTTON/MACROBUTTON |
| F10 | — | Menu de contexto do item selecionado * | — | — | — | — |
| F11 | Próximo campo * | Campo anterior * | Bloqueia o campo atual | Desbloqueia o campo atual | Abre o editor do Visual Basic for Applications | — |

S1 não documenta a tecla F12 no Mac.

### 4.19 Atalhos citados em outras fontes (fora de S1)

| Ação | Teclas | Fonte |
|---|---|---|
| Ir para a página inicial (Galeria) a partir do documento | ⇧⌘P | S2 |
| Abrir Preferências do editor de referência | ⌘, | S2 |
| Navegar entre as áreas da janela | F6 / ⇧F6 | S2 |
| Ir para o painel de navegação / alternar painéis | ⌘F6 | S2 (texto pt-PT) |
| Tela inteira | ⌃⌘F | W2; (não verificado) no fabricante |
| Mostrar/ocultar marcas de formatação | ⌘8 | (não verificado) |
| Hiperlink | ⌘K | (não verificado) |
| Caixa de diálogo Parágrafo | ⌘⌥M | (não verificado) |
| Contagem de Palavras | ⇧⌘G | (não verificado) |
| Layout de Impressão / Estrutura de Tópicos / Rascunho | ⌘⌥P / ⌘⌥O / ⌘⌥N | (não verificado); equivalentes Ctrl+Alt+P/O/N em S1win |
| Sobrescrito | ⇧⌘= | (não verificado) |
| Remover formatação de caractere | ⌃Espaço | (não verificado) |
| Realce | ⇧⌘H | (não verificado) |
| Novo, Abrir, Salvar, Fechar, Sair | ⌘N, ⌘O, ⌘S, ⌘W, ⌘Q | (não verificado) — convenção do macOS |
| Abrir equação | ⌃= | (não verificado) |

---

## 5. Comportamentos para uma reimplementação fiel

### 5.1 Documento padrão (Normal.dotm, pt-BR)

| Propriedade | Valor | Fonte |
|---|---|---|
| Fonte do corpo | Aptos (Corpo). Documentos antigos ou modelos anteriores a 2024: Calibri | (não verificado); a troca Calibri → Aptos é citada em respostas do fabricante Q&A, sem página de suporte oficial com os valores |
| Tamanho | 12 pt no Mac | (não verificado) |
| Fonte dos títulos | Aptos Display (antes: Calibri Light) | (não verificado) |
| Espaçamento entre linhas | Múltiplos 1,15 | (não verificado) |
| Espaço depois do parágrafo | 8 pt; antes 0 pt | (não verificado) |
| Tamanho do papel | A4 (21 × 29,7 cm) para a localidade pt-BR | (não verificado) |
| Margens | Superior 2,5 cm, inferior 2,5 cm, esquerda 3 cm, direita 3 cm | (não verificado) |
| Tabulação padrão | 1,25 cm | (não verificado) |
| Idioma de revisão | Português (Brasil) | (não verificado) |
| Como mudar o padrão | Formatar › Fonte… (⌘D) → escolher fonte e tamanho → **Padrão…** → **Sim** → OK | S3 |

### 5.2 Listas automáticas

Regras com fonte:
- Começar um parágrafo com `* ` (asterisco + espaço) ou com `1.` cria uma lista com marcadores ou numerada. O editor de referência então mostra o botão **Opções de AutoCorreção**, com "Parar a Criação Automática de Listas com Marcadores" / "Parar a Criação Automática de Listas Numeradas" (S5).
- **Return duas vezes** no fim da lista termina a lista (S5).
- Selecionar linhas e clicar em Marcadores ou Numeração na Página Inicial converte cada linha ou parágrafo em item. Clicar de novo remove a formatação de lista (S5).
- **Reiniciar Numeração** fica no menu de contexto do item (⌃clique) (S5).
- **Aumentar Recuo** na Página Inicial desce os itens selecionados de nível (S5).
- **⇧⌘L** aplica o estilo de Lista com o cursor no início de uma linha (S1).

Regras observadas no editor de referência e registradas por W1 (conferência; marque como "observado por terceiros"):

| Teclas | Resultado |
|---|---|
| `* ` `- ` `1. ` `1) ` `a. ` `a) ` `A. ` `i. ` `I. ` + texto | Lista com marcador, marcador traço, 1. 1) a. a) A. i. I. |
| `> ` `-> ` `=> ` + texto | Lista com marcador de seta |
| `1. ` depois de outra lista | Nova lista que recomeça em 1 |
| ↩ num item vazio de nível 1 | Sai da lista; o parágrafo volta a Normal |
| ↩ num item vazio aninhado | Sobe um nível; só o item de nível 1 vazio sai da lista |
| `* ` seguido de ↩ (nada digitado) | Cancela a lista |
| ⇥ / ⇧⇥ no início de um item | Rebaixa / promove o nível |
| ⇥ com o parágrafo inteiro selecionado | Recua o parágrafo uma tabulação padrão |
| ⇥ com seleção parcial | Substitui a seleção por uma tabulação |
| ⌫ no início de um item | 1º: remove o número e mantém o recuo; 2º: parágrafo Normal (não junta com o anterior) |
| ↩ no meio / no início de um item | Divide o item / cria um item vazio acima |
| ⇧↩ num item | Quebra de linha dentro do mesmo item |
| ⌘Z logo após uma AutoFormatação | Desfaz só a AutoFormatação (`* ` volta como texto) |
| `1. ` digitado em Título 1 | Numera e mantém o estilo Título |

### 5.3 Tab e Shift+Tab

- **Em tabela:** ⇥ vai para a próxima célula e seleciona o conteúdo; ⇧⇥ vai para a anterior. ⇥ na última célula cria uma nova linha. ⌥⇥ insere um caractere de tabulação na célula (S1).
- **Em lista:** ver §5.2 (W1; S5 indica Aumentar Recuo).
- **Em texto comum:** insere tabulação. No início de um parágrafo, com "Definir recuo à esquerda e de primeira linha com tabulação e backspace" ligado na AutoCorreção, ajusta o recuo (não verificado).

### 5.4 Recortar e colar inteligentes

- O editor de referência tem a opção **"Ajustar espaçamento entre frases e palavras automaticamente"** em Preferências › Editar, ligada por padrão. Ao colar ou recortar, ela acrescenta ou remove o espaço entre palavras para não deixar espaço duplo nem palavras grudadas (não verificado).
- **Colar apenas o texto** (⇧⌘V): o texto assume o estilo do parágrafo de destino e a formatação do texto antes do cursor. Cada linha vira um parágrafo; linhas vazias viram parágrafos vazios; numa lista, viram itens (W1, citando a descrição do fabricante das opções de colar).
- Depois de colar, aparece o botão **Opções de Colagem**: Manter Formatação Original, Mesclar Formatação, Manter Somente Texto (não verificado).
- **Especial (Spike):** ⌘F3 recorta e acumula vários trechos; ⇧⌘F3 cola todos como um grupo (S1).

### 5.5 Barra de status

Conteúdo, da esquerda para a direita:

| Elemento | Comportamento | Fonte |
|---|---|---|
| Página X de Y | Página atual / total. O leitor de tela anuncia "Página seis de quatorze" | S2 |
| N palavras | Contagem do documento. Com seleção: "N de M palavras". Clicar abre a caixa Contagem de Palavras (caracteres com e sem espaços, parágrafos, linhas, páginas; opção de incluir caixas de texto e notas) | S4; S2 |
| Idioma do texto | Ex.: "Português (Brasil)". Clicar abre a caixa Idioma | S2 (presença); clique (não verificado) |
| Ícone de revisão de texto | Estado da verificação ortográfica | (não verificado) |
| Acessibilidade | "Acessibilidade: Tudo pronto" / "Investigar" | (não verificado) |
| Foco | Botão que entra no modo Foco | (não verificado) |
| Botões de modo | Layout de Impressão; Layout da Web | (não verificado) |
| Zoom | Controle deslizante de zoom com − e + e a porcentagem | S2 (nível de zoom); controle (não verificado) |

Clicar com o botão direito (⌃clique) na barra de status abre a lista do que ela mostra (não verificado).

### 5.6 Modos de exibição

| Modo | Comportamento | Fonte |
|---|---|---|
| Layout de Impressão | Padrão. Páginas com margens, cabeçalho e rodapé como serão impressos | S1win (nome); comportamento (não verificado) |
| Layout da Web | O texto quebra na largura da janela; não há páginas | (não verificado); W2 |
| Estrutura de Tópicos | Parágrafos como tópicos por nível de título; guia contextual Estrutura de Tópicos; atalhos em §4.13 | S1 (atalhos e nome "Estrutura de tópicos"); guia (não verificado) |
| Rascunho | Texto contínuo; quebras mostradas como linhas pontilhadas; sem cabeçalho e rodapé nem objetos flutuantes | S1win (nome); comportamento (não verificado) |
| Foco | Tela cheia com só o documento sobre fundo escuro; a faixa de opções aparece ao levar o ponteiro ao topo; Esc sai. Combina com qualquer layout | (não verificado); W2 |
| Leitura Avançada | Coluna de largura ajustável, cor de página, espaçamento, sílabas, Ler em Voz Alta | (não verificado) |
| Modos de documento | Edição / Revisar / Visualização (seletor ao lado de Compartilhar; Revisar liga "Controlar Alterações — Somente Minhas") | S6 |

### 5.7 Zoom

- Atalhos (S1): ⌘+ amplia; ⌘- reduz; ⌘0 volta a 100%; ⌘+rolagem.
- Caixa de diálogo Zoom (não verificado):
  - Predefinições: 200%, 100%, 75%, Largura da página, Largura do texto, Página inteira, Várias páginas.
  - Campo Porcentagem: 10%–500%.
- Guia Exibir › Zoom: Uma Página, Várias Páginas, Largura da Página, 100% (não verificado).
- Passo do controle deslizante: 10% (não verificado).

### 5.8 Outros comportamentos com fonte

- **Seleção estendida (F8):** cada F8 aumenta a seleção (palavra → frase → parágrafo → seção → documento); ⇧F8 reduz; Esc encerra. Em modo estendido, clicar estende a seleção até o ponto clicado (S1).
- **Bloco vertical:** ⇧⌘F8 e depois as setas (S1).
- **⇧F5:** volta ao ponto de inserção anterior, isto é, à última alteração (S1).
- **⇧F3:** alterna entre maiúsculas, minúsculas e capitalização de título (S1).
- **(c)** → © pela AutoCorreção (S1).

---

## 6. Núcleo para a primeira versão fiel

Tudo acima continua listado. Para uma primeira versão que "parece editor de referência" para quem já usa editor de referência no Mac, o núcleo é o conjunto abaixo. Ele prioriza o que está em S1 (atalhos com fonte), porque é o que o usuário digita sem olhar.

1. **Arquivo:** Novo (⌘N), Abrir (⌘O), Fechar (⌘W), Salvar (⌘S), Salvar como (⇧⌘S), Imprimir (⌘P), Exportar PDF. A página inicial (⇧⌘P) pode ser uma versão simples.
2. **Editar:** Desfazer/Refazer (⌘Z/⌘Y), Recortar/Copiar/Colar (⌘X/⌘C/⌘V), Colar apenas o texto (⇧⌘V), Copiar/Colar formatação (⌘⌥C/⌘⌥V), Selecionar Tudo (⌘A), Localizar (⌘F), Localizar e Substituir (⌃H), Ir para (⌘⌥G).
3. **Navegação e seleção:** todas as linhas de §4.2–§4.3 e F8/⇧F8/Esc (§4.4).
4. **Caractere:** ⌘B ⌘I ⌘U, ⇧⌘D, ⇧⌘W, ⇧⌘X, ⇧⌘K, ⇧⌘A, subscrito e sobrescrito, ⌘]/⌘[, ⇧⌘>/⇧⌘<, ⇧F3, caixa Fonte (⌘D) com Padrão…, cor da fonte, realce.
5. **Parágrafo:** ⌘L ⌘E ⌘R ⌘J, ⌘1 ⌘2 ⌘5, recuo (⌃⇧M/⇧⌘M), recuo deslocado (⌘T/⇧⌘T), espaçamento antes/depois, caixa Parágrafo.
6. **Estilos:** Normal (⇧⌘N), Título 1–3 (⌘⌥1–3), galeria com Título, Subtítulo, Citação, Parágrafo da Lista.
7. **Listas:** marcadores (⇧⌘L), numeração, multinível, AutoFormatação ao digitar (§5.2), ⇥/⇧⇥, ↩ em item vazio, Reiniciar Numeração.
8. **Inserir:** quebra de linha/página/coluna (⇧↩, ⌘↩, ⇧⌘↩), quebra de seção, tabela, imagem, link, número de página, cabeçalho e rodapé, nota de rodapé (⌘⌥F), comentário (⌘⌥A), símbolo, espaço incondicional (⌥Espaço), hífens (⌘⌥-, ⇧⌥-).
9. **Tabelas:** navegação §4.9, inserir/excluir linhas e colunas, mesclar/dividir, ⌥⇥, AutoAjuste.
10. **Layout:** margens, orientação, tamanho (A4), colunas.
11. **Revisão:** ortografia ao digitar e Ortografia e Gramática (⌘⌥L), Contagem de Palavras, Controlar Alterações (⇧⌘E) com Aceitar/Rejeitar, comentários.
12. **Exibir:** Layout de Impressão (padrão), Layout da Web, Rascunho, Foco, Régua, Marcas de formatação, Painel de Navegação, zoom (⌘+, ⌘-, ⌘0) e barra de status (§5.5).

**Fica para depois:** Desenhar, Correspondências, Referências avançadas (índices, citações, bibliografia), campos e F9/F11, Estrutura de Tópicos completa, macros/VBA, Especial (Spike), Restringir Permissões, Pesquisa Inteligente/Copilot, Leitura Avançada. No Excalibur, o que depende de rede ou de conto fabricante é **removido**, não simulado (CLAUDE.md §2).

---

## Apêndice — contagem desta especificação

- Menus da barra de menus: 10. Linhas de item: 152 (incluem subitens e linhas de submenu; separadores não contam).
- Faixa de opções: 9 guias fixas (55 grupos) + 7 guias contextuais. Cerca de 200 comandos nomeados nas colunas "Comandos", sem contar itens de galeria.
- Atalhos: 186 linhas de tabela transcritas de S1 (Mac) em §4.1–§4.18, sendo 11 linhas de teclas de função que reúnem cerca de 40 combinações. Mais 15 linhas em §4.19, de outras fontes ou não verificadas.
- Ocorrências de "(não verificado)": cerca de 230. Praticamente todas as §2 e §3, e parte da §5.
