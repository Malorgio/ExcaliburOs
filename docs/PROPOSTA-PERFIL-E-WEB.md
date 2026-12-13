# Arauto: perfil, servidor e versão web — avaliação e proposta

Escrita e construída em 2026-12-13, a pedido do Felipe. O que foi feito está nas decisões #257 a #260. Duas diferenças em relação ao texto abaixo: não existe "quem pode convidar" (seria uma proteção que não existe, #260), e o QR continua com o IP, com a página indo para o `.local` quando o aparelho alcança (#258). A tabela a seguir descreve como era **antes**.

## Como funciona hoje (lido no código)

| | No Excalibur | Pelo navegador |
|---|---|---|
| Nome | Vem de Ajustes › Conta. Mudou lá, muda para todos quando o Arauto abre | Digitado ao entrar; não dá para mudar depois |
| Avatar | A conta tem (robôs ou iniciais), mas o Arauto mostra só iniciais | Não tem |
| E-mail e telefone | Ficam na conta; o Arauto não usa nem envia | Não tem |
| Ver o perfil de alguém | Não existe | Não existe |
| Servidor | Qualquer membro renomeia e cria canais. Sem ícone nem descrição. Apagar só apaga a cópia local | Só o nome aparece |
| Conversa | Canais, diretas, fios, reações, busca, Markdown | Canais e reação 👍. Não abre diretas novas nem fios; o Markdown aparece cru |

Três problemas que a pessoa sente no navegador:

1. **Sair e voltar cria outra pessoa.** Quem perde o acesso entra com um convite novo e vira um segundo "Ana" na lista.
2. **O endereço pode mudar.** O link usa o IP do computador. Se o roteador der outro IP, o link salvo para de abrir e o navegador esquece quem a pessoa era, porque o acesso fica preso ao endereço.
3. **Sem HTTPS não há notificação nem instalação como app.** É regra dos navegadores para páginas `http://` na rede local.

## Proposta

### 1. Um perfil só: a conta do Excalibur
- Nome e avatar da conta aparecem no Arauto, no Fluxo compartilhado e na web. Editar em um lugar vale para todos.
- Campos novos, opcionais: **cargo** (uma linha) e **status** ("em reunião").
- **E-mail e telefone desligados por padrão**, com uma chave para cada um, por servidor. Nada da conta sai do computador sem a pessoa ligar.
- Na primeira vez em um servidor: "É assim que a equipe vai ver você", com a prévia do cartão e o que será compartilhado.
- Vai dentro do evento `member`, que já é assinado por quem o escreve; versões antigas ignoram os campos novos.

### 2. Cartão da pessoa
Clicar em um avatar abre nome, cargo, status, contatos que ela liberou e dois botões: **Mensagem** e **Salvar na agenda**. Salvar é sempre escolha de quem clica.

### 3. Entrar pelo navegador
- Uma tela: nome do servidor e de quem convidou, escolha do avatar, nome e **Entrar**.
- Depois, **Meu perfil** para mudar nome, avatar e cargo.
- **Voltar como a mesma pessoa**: quem hospeda gera um link de retorno para aquele aparelho, em vez de um convite novo.
- O link passa a usar o nome do computador na rede (`mac-do-felipe.local`), que não muda com o IP, com o IP como reserva. Precisa de teste em Android, onde o suporte a `.local` varia.

### 4. Desenho da web
- **Celular**: três abas embaixo (Canais, Diretas, Você), uma coluna por vez, voltar no alto, campo de mensagem sempre visível com os mesmos ícones de formatação.
- **Computador**: as mesmas colunas do app, com os mesmos tokens de cor, raio e texto.
- Entram: diretas, fios, Markdown formatado, reações à escolha e contador de não lidas no título da aba.

### 5. Editar o servidor
Painel com nome, ícone (cor e letra ou emoji), descrição e quem pode convidar. Continua sem administrador para o conteúdo. Só o computador que hospeda tira o acesso de aparelhos do navegador.

## O que fica de fora, e por quê
- **Usar fora da rede local**: precisa de um caminho pela internet. O Excalibur não tem servidor próprio e não vai fingir que tem. A opção a estudar é um endereço Tor do computador que hospeda.
- **Foto no avatar**: depois. Cada foto precisa viajar e ficar guardada em todos os computadores da equipe.
- **Notificação no celular**: só com HTTPS.

## Ordem sugerida
1. Perfil único, cartão da pessoa e entrada pela web com avatar (itens 1, 2 e 3).
2. Novo desenho da web, começando pelo celular (item 4).
3. Edição do servidor e endereço `.local` (item 5 e fim do 3).
