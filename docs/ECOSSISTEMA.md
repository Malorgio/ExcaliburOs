# Excalibur como ecossistema — integração entre apps, produtividade e privacidade

Análise pedida por Felipe (2026-11-29). Descreve **como os apps conversam**, o que falta construir e em que ordem.
É um plano: cada item só vira "real" no `APP-CATALOG.md` depois de funcionar de ponta a ponta (CLAUDE.md §6).

## 1. Princípios

1. **Um dado, um dono.** Cada tipo de dado tem um app dono e um formato aberto: nota = Markdown (Notas), documento = .docx (Escritório),
   ilustração = .svg (Estúdio), quadro = SQLite exportável em Markdown (Fluxo), finanças = SQLite/CSV (Controle), contato = SQLite (Conta/Morse).
   Os outros apps **pedem** ao dono; ninguém duplica o dado.
2. **Integração por intenção, não por acoplamento.** Um barramento único de ações (`ctx.share(item)`, `ctx.openWith(item, app)`),
   igual ao "Compartilhar" do sistema: quem tem o dado oferece, quem sabe tratar se registra. Nenhum app importa o código de outro.
3. **Privacidade por padrão.** Nada sai do computador sem um clique que diga **para onde** vai (Morse, Courier, Nuvem, link).
   A Nova só lê o que o usuário entrega (contexto explícito) e **propõe** ações; mover, apagar e enviar pedem confirmação e
   passam pela Lixeira do Excalibur.
4. **Tempo do usuário.** Cada integração precisa economizar passos reais (menos cópia/cola, menos arquivo perdido, menos duplicata).

## 2. Peças comuns (infraestrutura — construir antes dos apps novos)

| Peça | O que é | Quem usa |
|---|---|---|
| **Conta do usuário** | Perfil local: nome, e-mail, telefone, foto. SQLite (não é segredo). PIN da tela de bloqueio como hash Argon2id (`vault.rs`). | Courier (remetente), Morse (meu número / npub), Agenda (convites), Operador (dados da empresa), propostas e documentos (autor) |
| **Tela de bloqueio com PIN** | Ao abrir, ao voltar do repouso e após X min parado. Esconde janelas e WebViews das abas. **Limite honesto:** é controle de acesso da interface; a proteção dos dados em disco é o Cofre (Argon2id + AES-GCM) e o FileVault do macOS. | Sistema |
| **Barramento de compartilhamento** (`share.js`) | `ctx.share({kind, title, text?, path?, url?})` abre o painel "Enviar para…" com os destinos registrados. | Todos |
| **Exportar como** (`export.js`) | Conversores locais: Markdown → .docx (motor do Documento), → PDF (impressão), → HTML; SVG → PNG; planilha → CSV/.xlsx. | Notas, Fluxo, Controle, Agenda, Mosaico |
| **Busca universal (⌘K)** | Já existe; passa a indexar Notas, arquivos, contatos, cartões, eventos e pins. | Todos |
| **Notificações e lembretes** | Fila local (SQLite) + notificação do sistema; nada de servidor. | Agenda, Nova, Fluxo (prazos), Controle (contas) |
| **Organizador (motor da Nova)** | Hash de conteúdo (BLAKE3) para duplicatas, regras de taxonomia, propostas de mover em lote com prévia; tudo reversível pela Lixeira. | Nova, Acervo, Nuvem |

## 3. Matriz de integração (quem oferece → quem recebe)

| De \ Para | Morse | Courier | Nova | Notas | Escritório | Fluxo | Agenda | Mosaico | Nuvem | Acervo |
|---|---|---|---|---|---|---|---|---|---|---|
| **Notas** | enviar nota | enviar como corpo/anexo .md/.pdf | resumir, revisar, tarefas | — | exportar .docx/.pdf | virar cartão(ões) | datas viram eventos | — | sincronizar pasta | arquivo .md |
| **Escritório** | enviar arquivo | anexar | revisar texto, fórmulas | trecho → nota | — | anexar ao cartão | — | — | salvar na nuvem | abrir/salvar |
| **Estúdio** | enviar PNG | anexar PNG/SVG | descrever imagem (modelo local) | — | inserir imagem | capa do cartão | — | referência ← pins | salvar na nuvem | abrir .svg |
| **Avalon** | enviar link | enviar link | resumir página (só ao pedir) | salvar trecho | — | link no cartão | — | **fixar imagem** | — | downloads |
| **Fluxo** | convidar/avisar | convite por e-mail | quebrar tarefa em passos | ata do quadro | — | — | prazos na agenda | — | — | anexos |
| **Agenda** | lembrete | convite .ics | planejar o dia | nota da reunião | — | cartões com prazo | — | — | — | .ics |
| **Courier** | — | — | resumir/rascunhar (local) | e-mail → nota | anexo abre no app dono | e-mail → cartão | convite → evento | — | anexos → nuvem | anexos |
| **Morse** | — | — | rascunho de resposta | conversa → nota | arquivo recebido | mensagem → cartão | combinado → evento | — | — | arquivos recebidos |
| **Controle** | — | enviar relatório | categorizar gastos | — | relatório .xlsx | — | contas a pagar → lembrete | — | — | CSV |
| **Operador** | enviar proposta | enviar proposta/holerite | redigir proposta | — | proposta .docx/.pdf | pipeline de vendas | vencimentos | — | — | arquivos da empresa |

## 4. Apps novos e redesenhos pedidos

### 4.1 Mosaico (referências visuais, estilo Pinterest)
- Coleções (pastas) e pins: imagem + URL de origem + título + tags + nota.
- **Integração com a Avalon:** clique com o botão direito em qualquer imagem → "Fixar no Mosaico › coleção". O pin guarda a **URL** e uma
  **miniatura local** recortada da própria aba (a imagem já carregada), sem baixar o original. Abrir o pin em tamanho grande carrega da
  origem só quando o usuário pede — e o Mosaico avisa que isso faz um pedido ao site (privacidade).
- Busca por tag/coleção/texto; "Baixar original" é ação explícita (vai para Downloads/Excalibur).
- Estúdio lê coleções do Mosaico como painel de referências.

### 4.2 Morse redesenhado (número de telefone + mensageiros externos)
- O contato passa a ter **telefone** (E.164) além de npub. Na ficha: botões **WhatsApp**, **Telegram**, **Signal**, **SMS/iMessage**, **Ligar**,
  que abrem os apps oficiais por links públicos (`https://wa.me/<número>`, `tg://resolve?phone=`, `sgnl://signal.me/#p/+<número>`, `sms:`, `tel:`).
- Conversas pelos apps externos acontecem **nesses apps**: o Excalibur não lê nem guarda essas mensagens (dizer isso na tela).
- O canal interno continua Nostr (NIP-17, E2E) — é o único em que o Excalibur garante a cifra.
- Meu número/npub vêm da **Conta**. Importar contatos do macOS (Contacts) só por ação explícita.

### 4.3 Nova como agente ativo
- **Organização com taxonomia:** proposta de estrutura `Documentos/{Pessoal, Trabalho, Finanças, Estudos}`, `Imagens/{Fotos, Capturas, Referências}`…,
  regras editáveis. Capturas de tela soltas na Mesa/Downloads há mais de N dias → "Capturas/AAAA-MM" ou Lixeira (o usuário escolhe).
- **Duplicatas:** hash de conteúdo; mostra grupos, mantém o mais antigo/o da pasta certa, o resto vai para a **Lixeira do Excalibur** (restaurável).
- **Agenda e lembretes:** cria eventos e lembretes a partir de texto ("me lembra de pagar o aluguel dia 5"), com confirmação.
- **Sempre com prévia:** lista do que vai mover/apagar → confirmar → relatório; nada em segundo plano sem permissão ligada pelo usuário.
- Ferramentas da Nova (tool calling do modelo local) com permissão por ferramenta; a Nova continua sem acesso ao Cofre.
- **Agente executiva (decisão #137):** recebe um objetivo, encadeia as ferramentas de vários apps e entrega "Missão executada" por app;
  o **modo total de acesso** ("Ativar modo total de acesso para a Nova no Excalibur.") leva todas as ferramentas em todo pedido e
  responde com o estado real do Elo. O que não tem ferramenta (fotos e SMS do celular, fixar no Mosaico) vira um pacote pronto, nunca uma ação fingida.

### 4.4 Fluxo completo + colaboração
- Funções completas de quadro: cartão abre em modal com descrição, checklist, etiquetas coloridas com nome, membros, datas de início/entrega,
  anexos, capa, comentários e atividade; arquivar; filtros; menu do quadro; fundo do quadro; modelos.
- **Feito na rede local (decisão #233):** o quadro é compartilhado com os membros de um servidor do Arauto, sem relay nem servidor externo. O que segue, pela internet via Nostr, continua só desenhado.
- **Colaboração:** convidar participantes pelo npub (ou link de convite); o quadro é sincronizado como eventos Nostr cifrados (NIP-44) entre os
  membros, via relays escolhidos. **Limite honesto:** depende de relays de terceiros (o conteúdo vai cifrado); sem servidor próprio, edição
  simultânea do mesmo campo resolve "último a salvar vence".
- Compartilhar painel: somente leitura por link exportado (HTML estático) ou como membro.

### 4.5 Equipes e chamadas de vídeo
- Equipes e canais com chat (Nostr, grupos NIP-29 ou mensagens NIP-17 em grupo), conversas 1:1, chamadas de voz e vídeo **a partir do chat**
  (WebRTC; sinalização pelo próprio canal Nostr; servidores STUN/TURN configuráveis — sem TURN próprio algumas redes não conectam).
- Agendar reunião (Agenda), compartilhar tela, levantar a mão, reações, lista de participantes.
- O fluxo atual (vdo.ninja/Jitsi) fica como alternativa.

### 4.6 Livreiro
- Biblioteca de PDF/EPUB: capas, coleções, progresso, marcações e notas (exportáveis para Notas), modo de leitura com tema/fonte/margem.

### 4.7 Operador (suíte de gestão, ERP leve)
- Módulos: Cadastros (empresa, clientes, fornecedores, produtos/serviços), **Proposta comercial** (modelo → .docx/.pdf pelo Escritório),
  Pedidos e faturamento, Contas a pagar/receber (integra o Controle), **Folha de pagamento**, Estoque, Relatórios.
- **Folha de pagamento:** cálculo de INSS, IRRF e FGTS por tabela **versionada por ano** (editável), férias, 13º, rescisão; holerite em PDF.
  **Limite honesto:** é apoio de cálculo; obrigações legais (eSocial, DCTFWeb) não são transmitidas pelo Excalibur, e as tabelas precisam
  ser conferidas com um contador a cada mudança de lei.

### 4.8 Nuvem
- App "Nuvem" que aparece **fixo no Acervo** como local, com uma pasta por serviço:
  - **iCloud Drive:** pasta local `~/Library/Mobile Documents/com~apple~CloudDocs` (sem API, sem senha).
  - **Dropbox / Google Drive / OneDrive:** OAuth PKCE pelo navegador do sistema; token **só no Cofre**.
  - **MEGA:** SDK/protocolo próprio com criptografia do lado do cliente — avaliar viabilidade (decisão aberta).
- Download sob demanda, nada sincroniza sozinho sem o usuário ligar.

### 4.9 Editor de código
- Motor de edição de código aberto (licença MIT) empacotado localmente, sem CDN; árvore de arquivos, abas, busca no projeto,
  terminal integrado (pty no Rust), Git (status/diff/commit) e paleta de comandos com atalhos padrão do macOS.
- Extensões do marketplace não entram (licença do marketplace e rede); temas e linguagens embutidos.

### 4.10 Merlim + utilidades
- Histórico da área de transferência (local, com limpeza automática), colar como texto simples, limpar URL de rastreadores, monitor do sistema,
  "estante" de arquivos, snippets de texto, captura de tela com anotação e OCR offline, desinstalador/limpador, gerenciador do Homebrew.
- O que depende de APIs privilegiadas do macOS (volume por app, controle de ventoinha, mouse) exige permissões de Acessibilidade e um helper
  nativo — avaliar caso a caso.

### 4.11 Escritório e Estúdio completos
- Especificações em `docs/office/*-spec.md` e `docs/studio/*-spec.md`; cada módulo implementa menus, atalhos e comportamento item a item.

## 5. Ordem proposta

1. **Base:** Conta + tela de bloqueio com PIN → barramento de compartilhamento + "Exportar como" → notificações/lembretes.
2. **Integrações das Notas** (exportar .docx/.pdf, enviar no Morse/Courier, com a Nova) — primeira prova do barramento.
3. **Fluxo** completo (local) → colaboração Nostr.
4. **Morse** com telefone + apps externos → **Tavola** (equipes e chamadas).
5. **Nova agente** (organizador, duplicatas, lembretes) + **Agenda**.
6. **Mosaico** + integração Avalon.
7. **Nuvem** (iCloud primeiro, depois Dropbox/Google/OneDrive).
8. **Livreiro**, **Operador**, **Editor de código**, **utilidades do Merlim**.
9. Em paralelo e contínuo: fidelidade do Escritório e do Estúdio às especificações.

## 6. Riscos e decisões abertas

- Colaboração (Fluxo, Chamada) sem servidor próprio depende de relays Nostr e STUN/TURN de terceiros — decidir se o Excalibur oferece um relay
  próprio opcional.
- MEGA e mensageiros externos: só por links oficiais/SDKs; nada de engenharia reversa de protocolos fechados.
- Folha de pagamento tem implicação legal — tabelas versionadas e aviso claro.
- Fidelidade de menus e atalhos cobre estrutura funcional; marcas, ícones e arte de terceiros nunca entram.
