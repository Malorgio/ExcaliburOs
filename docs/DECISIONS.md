# Decisões (preencher durante o trabalho)

| # | Decisão | Status | Notas |
|---|---|---|---|
| 1 | Paleta padrão = azul‑acinzentada final do HTML (`#536F96` / `#8BA4C7`) | proposta | `#4ade80` é camada antiga |
| 2 | Resolução de nomes (Estúdio/Kamelot/Notas/Caderno/Morse/Guia) | **decidida** (ver #9) | ver APP-CATALOG |
| 3 | Tela de bloqueio: autenticar com senha mestra do Cofre / Touch ID, ou não implementar | **aberta — perguntar ao usuário** | nunca "qualquer senha" |
| 4 | Remover Wi‑Fi/Bluetooth/Reiniciar/Desligar simulados | **decidida** (ver #9) | |
| 5 | Substituir "conectar por telefone/SMS" por chave Nostr | proposta | |
| 6 | Git: `git2` vs CLI | aberta | |
| 7 | Pulso/Imprensa (clones de X/Medium): incluir? | aberta — perguntar | baixa prioridade |
| 8 | Dropbox: OAuth PKCE vs token manual | aberta | |
| 9 | **Design híbrido** (Felipe + Claude, 2026-11-29): Dock do app atual (ícones de linha monocromáticos, placa branca/preta lisa, sem caixas coloridas; destaque só no app ativo) + estrutura do protótipo para janelas (semáforo colorido, título à esquerda, raio maior, mais respiro), menubar (nome do app em foco + Arquivo/Editar/Visualizar/Janela/Ajuda; só indicadores reais) e papel de parede de ondas (padrão; "liso" continua opção). Nomes arturianos do APP-CATALOG; nada de marcas de terceiros. Início sem letreiro nem fileira de atalhos duplicando o Dock | **decidida** | descarta: cores por app no Dock, Wi‑Fi/Bluetooth/Volume/atualização/avatar simulados, hubs que duplicam o Dock |
| 10 | **Avalon é o navegador** (pedido de Felipe, 2026-11-29): uma janela só; sem aba ativa mostra a tela inicial (busca, recentes), as abas ficam na mesma janela; o app "Excalibur Browser" deixa de existir (`home` vira apelido de `browser`); ícone ⌂; + e ⌘T voltam à tela inicial; abrir/reabrir não carrega aba sozinha | **decidida** | |
| 11 | **Chamada de vídeo é app próprio** (pedido de Felipe): a sala vdo.ninja/Jitsi roda num WebView dedicado dentro da janela da Chamada; só esses hosts; câmera/microfone só para eles; fechar encerra | **decidida** | o serviço continua sendo de terceiros |
| 12 | **Fluxo** (pedido de Felipe): app de quadros estilo Trello — quadros/listas/cartões no SQLite, arrastar e soltar, exportar Markdown | **decidida** | não estava no protótipo |
| 13 | **Controle**: valores em centavos inteiros; 50/30/20 com Necessidades = Moradia, Alimentação, Transporte, Saúde; Planos = demais despesas; Futuro = saldo positivo | **decidida** | o protótipo só mostrava a referência |
| 14 | **Livreiro volta a existir** (pedido de Felipe): biblioteca de PDF/EPUB estilo Kindle, separada do Leitor (que continua abrindo arquivos avulsos) | **decidida** | revê a fusão Livreiro→Leitor do APP-CATALOG |
| 15 | **Escritório** (pedido de Felipe): o Editor de Documentos vira uma suíte de escritório com **motor próprio** (sem LibreOffice embutido). Módulos: Documento (.docx, primeiro), Planilha (.xlsx), Apresentação (.pptx), PDF. Documento = folha A4 editável (contentEditable) ↔ modelo JSON ↔ `.docx` via `docx-rs` no Rust. Módulos que ainda não existem aparecem como "em breve", desabilitados. O editor Markdown/texto continua como **Editor de Texto**, fora do Dock (abre .md/.txt pelo Acervo); em Docks salvos, `editor` vira `office` | **decidida** | compatibilidade cobre o que o modelo conhece (ver STATUS); campos, comentários, controle de alterações, cabeçalho/rodapé, seções e estilos personalizados do .docx se perdem ao salvar |
| 16 | **Papel de parede** (pedido de Felipe): só **Pontos** (padrão) e **Cor sólida**; Ondas e Aurora removidos. Configurações antigas com `waves`/`aurora` passam a Pontos | **decidida** | revê o "Ondas como padrão" da #9 |
