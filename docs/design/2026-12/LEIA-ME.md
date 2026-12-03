# Pacote de atualização visual — Excalibur (dez/2026)

Este pacote traz tudo o que fizemos nesta rodada de design:

- **Dock com "Caixas coloridas" por categoria**: caixa tingida e glifo colorido. Produtividade é azul, Comunicação é verde, e assim por diante.
- **O Merlim** segue o mesmo visual.
- **Barra superior**: sem o ícone da espada; o sino ganhou um glifo novo e o contador fica em pílula na cor de destaque (sem o vermelho); o texto "Direta/Tor" virou só o escudo, com a explicação no tooltip.
- **Ajustes › Sobre**: o bloco "Princípios" virou "Nossos compromissos".
- **Implementação da auditoria de design**: tokens de tipo, espaço, raio e linhas; botão, campo, card e janela padronizados; fim dos `undefined`/`null`/`NaN` na tela; textos reescritos; simplificações em Escritório, Estúdio e Notas; Dock inicial com 10 apps.

## O que tem aqui

| Arquivo | Para quê |
|---|---|
| `Excalibur_WorkOS_preview.html` | O protótipo navegável com tudo aplicado. Abra no navegador. |
| `css/excalibur-refinamentos.css` | **Todo** o CSS novo, num arquivo só. É aditivo: carregado por último, sobrepõe regras e não exige apagar nada. |
| `MUDANCAS-JS.md` | As 27 mudanças de JavaScript do app, com onde fica cada uma, o motivo, o código de referência e o trecho exato. Gerado pelo mesmo script que montou o protótipo. |
| `PROMPT-CLAUDE-CODE.md` | Roteiro pronto para colar no Claude Code no seu Mac, para ele aplicar tudo no código-fonte com segurança. |
| `ferramentas/build_prototipo.py` | O script que gera o protótipo a partir do preview original. É a fonte única de verdade das mudanças. |
| `antes-depois/` | Capturas de referência para conferir o resultado. |

## Por que não dá conflito com o que você já avançou

1. **O CSS não edita nada.** Ele entra como arquivo novo, carregado depois do resto. Se o seu projeto mudou um componente desde o preview, o pior caso é uma regra que não pega (e dá para ver na hora). Nunca se perde trabalho.
2. **As mudanças de JS são localizadas por texto, não por número de linha.** Cada uma traz a string que aparece na interface ("Princípios", "Este Mac", "Senha de app"…). Se o texto já mudou no seu projeto, a mudança é pulada e anotada, em vez de sobrescrever a sua versão.
3. **Nada é aplicado em cima do seu trabalho sem um ramo próprio.** O roteiro manda criar `design/refinamentos-dez26` primeiro. Se não gostar, é só não fazer o merge.
4. **As mudanças `P01` a `P04` são só do simulador do preview.** Estão marcadas como `preview` e **não devem** ir para o projeto.

## Como aplicar (recomendado: com o Claude Code)

1. Copie esta pasta para dentro do repositório, por exemplo em `design-updates/2026-12/`.
2. No terminal, dentro do repositório:

   ```bash
   git status
   ```

   Confirme que não há nada pendente. Se houver, faça commit ou `git stash` antes.
3. Abra o Claude Code no repositório e cole o conteúdo de `PROMPT-CLAUDE-CODE.md`.
4. Ao final, ele mostra um relatório (aplicado / já estava / pulado) e roda o app para você conferir.

## Como aplicar à mão

1. Crie o ramo:

   ```bash
   git switch -c design/refinamentos-dez26
   ```

2. Copie `css/excalibur-refinamentos.css` para a pasta de estilos e importe-o **por último** (depois de todos os outros CSS).
3. Siga `MUDANCAS-JS.md` item a item: busque a string citada, ajuste e marque. Pule os itens `preview`.
4. Rode o app e compare com `antes-depois/`.

## Como desfazer

- **Tudo:**

  ```bash
  git switch -
  ```

  Depois apague o ramo, ou simplesmente não faça o merge.
- **Só o visual novo:** remova o import de `excalibur-refinamentos.css`.
- **Só o Dock enxuto (J04):** volte a lista `DOCK_PADRAO` para a anterior. Quem já personalizou o Dock nunca é afetado.

## O que ficou de fora (e por quê)

- **Papéis de parede vazios, editor de Código vazio e datas em inglês no preview.** Não são bugs: o preview roda sem a pasta `assets/` e num navegador em inglês. No app, no seu Mac, isso funciona.
- **Estados vazios centralizados (Fluxo, Courier, Cofre).** Exigem mudar o HTML de cada tela; vale uma rodada própria.
- **Unificar as 17 variantes de botão e tirar o "sotaque" de Fluxo, Código e Repositórios.** O CSS novo já iguala o `.btn` base, mas as classes próprias de cada app precisam ser migradas uma a uma no código-fonte.
- **Trocar os estilos inline de 11px por classes.** A seção 8 do CSS é uma ponte: sobe esses textos para 12px até a migração.
