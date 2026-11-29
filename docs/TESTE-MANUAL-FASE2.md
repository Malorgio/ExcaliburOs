# Teste manual da Fase 2 (janela real do Tauri)

Já coberto automaticamente pelo autoteste (`tools/selftest.sh`): a lógica por trás de Cofre, Acervo, Lixeira, Notas, Nova, abertura de aba e isolamento. Este roteiro confere a **interface** (cliques, mensagens, layout).

Rodar `cd src-tauri && cargo tauri dev`. Marque cada linha com ✅, ❌ (e a mensagem) ou "pulado".
Para ver erros: clique direito na janela → Inspecionar Elemento → Console.

## Cofre
- [ ] Criar cofre com senha curta (< 10) → recusa com mensagem
- [ ] Criar cofre com senha válida → abre vazio
- [ ] Nova entrada (título, usuário, gerar senha) → salva e aparece na lista
- [ ] Copiar senha → cola em outro app; após 30 s a área de transferência fica vazia
- [ ] Bloquear → desbloquear com senha errada ("Senha mestra incorreta") e com a certa
- [ ] Editar a entrada deixando a senha vazia → a senha antiga continua

## Acervo e Lixeira
- [ ] Navegar pela pasta pessoal; tentar abrir `~/.ssh` → "Acesso negado: pasta protegida"
- [ ] Criar pasta, renomear, copiar e mover um arquivo
- [ ] Mover para a Lixeira dois arquivos com o mesmo nome em seguida → os dois aparecem na Lixeira
- [ ] Restaurar ambos → voltam (o segundo com "cópia" no nome)
- [ ] Esvaziar Lixeira → pede confirmação

## Notas, Leitor, Editor
- [ ] Criar nota, escrever com `[[link]]` e `#tag`, fechar e reabrir → conteúdo salvo
- [ ] Excluir nota → pede confirmação e a nota aparece na Lixeira (restaurável)
- [ ] Abrir um PDF local no Leitor; "✨ Nova" envia o texto (se a Nova estiver configurada)
- [ ] Editor: abrir .md, editar, salvar, reabrir

## Browser e Segurança
- [ ] Nova aba, digitar um endereço e uma busca; voltar/avançar/recarregar
- [ ] Trocar de aba, fechar aba; esperar 3 min sem usar uma aba → ela hiberna e volta ao clicar
- [ ] Modo Limpo liga/desliga
- [ ] Downloads: baixar um arquivo de um site → contador no botão ⤓, aviso de concluído, arquivo em ~/Downloads/Excalibur abre pela lista
- [ ] Permissões: abrir uma sala de Chamada (vdo.ninja ou Jitsi) → o macOS pode pedir câmera para o Excalibur; depois o Browser mostra "quer usar a câmera" → Permitir → a aba recarrega e a câmera funciona; em Segurança aparece a regra; Remover → o pedido volta a ser negado e perguntado
- [ ] Segurança → Apagar dados de navegação → pede confirmação
- [ ] **Isolamento**: numa aba web, abrir o Inspetor e rodar
      `window.__TAURI_INTERNALS__?.invoke('vault_status')` → deve falhar (comando negado ou indefinido)
- [ ] Tor (instalado): ligar → a menubar só mostra "Tor" depois da verificação (se a 1ª verificação falhar, tente de novo após ~10 s)

## Ajustes e mesa
- [ ] Trocar tema, cor de destaque, papel de parede; ocultar Dock
- [ ] Arrastar janela à borda/canto/topo (magnetismo); clique direito na mesa; Merlim fixa app no Dock

## Courier, Morse, Chamada, Torrents (precisam de conta/rede)
- [ ] Courier: salvar senha de app (Cofre desbloqueado), listar caixa de entrada, abrir mensagem com imagens (devem aparecer bloqueadas)
- [ ] Courier: pastas aparecem com nomes em português; salvar rascunho → aparece em Rascunhos (também no webmail do provedor); reabrir, editar, salvar de novo (substitui); enviar a partir do rascunho (o rascunho some)
- [ ] Courier: abrir mensagem com anexo → salvar abre o arquivo; enviar para si mesmo uma mensagem com PDF anexado e conferir no webmail
- [ ] Morse: com o Cofre desbloqueado, ver a própria `npub`; salvar outra `npub` sua como contato; enviar mensagem (aparece na conversa como sua) e receber no outro aparelho/cliente Nostr
- [ ] Chamada: gerar sala e abrir o link
- [ ] Torrents: adicionar um magnet de distribuição Linux; ver progresso; pausar e retomar; remover mantendo os arquivos e removendo com arquivos (vão para a Lixeira)

## Nova (precisa do Ollama)
- [ ] Sem Ollama (pare a aba "ollama serve") → mensagem explicando como instalar, app não quebra
- [ ] Com Ollama rodando: Ajustes → Nova → modelo `qwen2.5:0.5b`; conversa → conversa em streaming; cancelar no meio funciona
