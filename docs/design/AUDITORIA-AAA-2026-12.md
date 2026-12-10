# Auditoria AAA da shell (HIG: clareza, deferência, profundidade) — 2026-12-10

Status: **primeiro lote aplicado** (decisão #182). O padrão de cor, raio e componentes continua sendo
`AUDITORIA-UI-2026-12.md` (#154/#155/#157/#158). Este documento não o substitui; ele aperta o que ficou solto:
**elevação, véu, movimento, diálogos e disciplina de tokens**.

Como foi feito: métricas por `docs/design/metricas.ps1`, leitura de `tokens.css`, `refinamentos.css`, `desktop.css`
e `util.js`, e um percurso pela shell na prévia (1100×660, claro e escuro). Foram vistos: a mesa, a notch, a Albion,
a busca ⌘K, o menu do sistema e o de contexto, uma janela focada e uma de fundo, o aviso e a confirmação.

**O que não foi visto.** Faltam o app real no macOS e no WebKit nativo (vibrancy e fontes SF reais), a tela de bloqueio
com papel de parede, a Visão geral, o modo Excalibur e o Cofre aberto. Sem toolchain nesta máquina não rodam
`node --test` nem `cargo`, e o autoteste no app também não roda.

---

## 1. Diagnóstico: onde a shell ainda parece improvisada

### 1.1 Disciplina de tokens está piorando, não melhorando

| Medida | 12-08 (depois do #154) | 12-10 | Leitura |
|---|---:|---:|---|
| hex fixos | 593 | **646** | +53 em dois dias: código novo (Studio, Foto) entra com cor fixa |
| `box-shadow` | 144 | **155** | sombra continua sendo escrita à mão |
| raios distintos | 60 | **62** | |
| tamanhos de fonte distintos | 53 | 53 | 11,5 px ainda existe (`.toast-hora`) |
| `!important` | 86 | **92** | |
| estilo inline no JS | 478 | 477 | |

**Por que é amador.** Um sistema existe quando o código novo não consegue sair dele. Hoje existe a escala, mas nada
impede de escrever ao lado dela, e é essa variação que o olho percebe como "feito por partes".

### 1.2 Elevação sem hierarquia
- **Menus.** Usavam `0 12px 30px rgba(0,0,0,.5)` também no tema claro. Era a sombra mais pesada da shell, acima da janela
  focada, num objeto de 236 px, e lia como "recortado e colado". O raio era 8 com item de raio 5 e padding 4, ou seja,
  cantos não concêntricos.
- **Avisos (toast).** Tinham uma sombra própria (`.22` + `.12`), sem relação com nenhum token.
- **Diálogos.** O cartão não tinha sombra nenhuma; tudo apoiava no véu preto de 60%. A ordem de profundidade
  menu > janela > diálogo estava invertida.

### 1.3 Véus pretos fixos
- **Onde.** `confirmBox`/`ask` usavam 60% de preto, a busca ⌘K 45%, e `compartilhado.css` também 45% (`.st-*`, nos
  diálogos dos apps). O Arauto tinha 60% inline.
- **Por que é ruim.** No tema claro, um véu preto de 60% apaga a mesa: o diálogo deixa de ser uma camada sobre o
  contexto e vira uma tela nova. Pela HIG, o véu é um tom do próprio tema, leve o bastante para o contexto continuar
  legível.

### 1.4 Diálogos sem gramática
- **Hierarquia.** `confirmBox` era `card col` com um `<div>` de texto e dois botões: sem título, sem texto de apoio, sem
  hierarquia tipográfica.
- **Teclado.** Esc não cancelava a confirmação, o foco não ficava preso no diálogo e não voltava ao fechar.
- **Botões.** Faltava a regra "foco começa em Cancelar quando a ação é destrutiva". O foco ficava no documento, então
  Enter não fazia nada, mas Tab chegava primeiro em "Cancelar" só por sorte da ordem.
- **Dez cópias.** Há dez diálogos de app que repetem a mesma moldura com `style:` inline (`hub.js`, `operador.js`,
  `code.js`, `meet.js`, `avatar.js`, `usb.js`, `agenda.js`, `merlim-utils.js`, `repos.js`, `arauto.js`), cada um com o
  seu próprio véu e o seu `aria-*`.

### 1.5 Movimento contraditório
- **Contradição.** O padrão diz "nada de bounce", mas o aviso entrava com `cubic-bezier(.2,.9,.3,1.1)`, que passa do
  ponto.
- **Durações soltas.** As durações eram escritas à mão (.28s, .18s, 80ms, 120ms) e não havia token de entrada ou saída.
- **Menus.** Apareciam sem transição, o que lê como "pisca", enquanto a notch e a Albion animam.

### 1.6 Accent fora dos quatro lugares (visto, não corrigido)
- **Albion › Hoje.** A aba ativa leva fundo `--accent-soft` e borda `--accent`, e o dia selecionado da semana tem o
  mesmo tratamento. São dois destaques no mesmo painel de 430 px, e o olho não sabe qual é a seleção principal.
- **Menu.** O hover do menu em bloco sólido de accent é coerente com o macOS (seleção de menu é a cor de destaque) e
  **fica**.

### 1.7 Microdetalhes vistos
- **Rótulos de seção das Notas.** "PASTAS" e "TAGS" (Notas) estão em caixa alta sem `--tr-caps` e desalinhados com os
  ícones dos itens.
- **Atalhos nos menus.** Usavam algarismos proporcionais: `⌘,` e `⌘?` não alinhavam pela direita com `F11`.
- **Aviso.** O horário do aviso usa 11,5 px, fora da escala; o mínimo da escala é 12.

## 2. Identidade a preservar (não mexer)

1. **A notch central:** busca · hora · energia, que expande na Albion. É a assinatura da shell e substitui a barra de menus.
2. **A Dock flutuante:** ícones de traço monocromático (1,5 px, viewBox 24), ponto de app aberto e "Contorno" como padrão.
3. **A mesa pontilhada** e o vidro **só** sobre o papel de parede (Dock, notch, menus, avisos).
4. **A janela maximizada fundida com a faixa do sistema** (#179–#181) e a Avalon com a linha de abas.
5. **O accent verde-azulado** (#155/#157), os nomes arturianos e a tipografia do sistema (sem webfont).

O refinamento é **subtrativo**: menos sombras, menos véu, menos accent e menos valores, sem trocar a forma.

## 3. Sistema de design: tokens

Os tokens de cor, raio, espaço e tipo **já existem** (`tokens.css`, `refinamentos.css §0`). O que faltava foi
acrescentado com o #182.

### 3.1 Tipografia (existente, com as regras de uso)
| Token | Valor | Uso |
|---|---|---|
| `--fs-xs` | 12 | metadado, hora do aviso, legenda. **Mínimo absoluto.** |
| `--fs-sm` | 13 | texto de apoio, botões, itens densos |
| `--fs-md` | 14 | texto de UI, título de alerta (600) |
| `--fs-lg` / `--fs-xl` | 16 / 20 | título de seção / de página |
| `--fs-2xl` / `--fs-3xl` | 28 / 40 | hero (boas‑vindas, bloqueio) |
| `--tr-caps` | .08em | todo rótulo em caixa alta |
| números | `font-variant-numeric: tabular-nums` | hora, contadores, atalhos, tabelas |

### 3.2 Paleta e superfícies (existente)
`--bg` (fundo) · `--s1` (conteúdo, campo, alerta) · `--s2` (hover, trilho) · `--bd` (toda borda) · `--fg` / `--dim`.
O accent só aparece pelos papéis `--ac`, `--ac-text` e `--ac-fill`/`--ac-fill-ink` (#158).

### 3.3 Espaço e raio (existente)
- **Espaço:** base 4 (`--sp-1`…`--sp-12`).
- **Raios:** 6/8/12/16/20 e `--r-btn` 10.
- **Regra nova de concentricidade:** raio de dentro = raio de fora − padding. Exemplo: menu 10 com padding 5 dá item 5.

### 3.4 Elevação e translucidez (**novo**, #182)
| Camada | Token | Claro | Escuro |
|---|---|---|---|
| plano (dentro da janela) | `1px solid var(--bd)` | — | — |
| janela de fundo / focada | `--shadow-win` / `--shadow-win-f` | 6/20 · 12/32 | 8/24 · 16/40 |
| menu, popover | `--shadow-menu` | anel .5px + 10/28 a 14% | anel .5px + 10/28 a 42% |
| aviso | `--shadow-toast` | 10/28 a 12% | 10/28 a 36% |
| diálogo | `--shadow-modal` | 24/56 a 18% | 24/56 a 50% |
| véu de diálogo | `--scrim` | `rgba(17,24,39,.28)` | `rgba(5,6,8,.48)` |
| véu leve (busca) | `--scrim-leve` | `.10` | `.22` |

**Regras:**
- A ordem de profundidade é plano < janela < menu/aviso < diálogo.
- Vidro (`backdrop-filter`) só nas camadas que flutuam sobre a mesa.
- `prefers-reduced-transparency` vira `--s1` sólido.

### 3.5 Movimento (**novo**, #182)
| Token | Valor | Uso |
|---|---|---|
| `--dur-1` | 90 ms | pressionar (scale .98) |
| `--dur` | 120 ms | hover, cor, borda |
| `--dur-2` | 180 ms | entrada/saída de menu, aviso, véu, alerta |
| `--ease` | `(.2,0,0,1)` | estado |
| `--ease-out` | `(.16,1,.3,1)` | entrada (desacelera, **sem** passar do ponto) |
| `--ease-in` | `(.4,0,1,1)` | saída |

**Regras:** entrar = opacidade + escala .97 → 1, a partir da origem do gatilho; sair é mais curto que entrar; nada
acima de 240 ms na shell; `prefers-reduced-motion` zera tudo.

## 4. Refatoração

### 4.1 Aplicado agora (#182)
| Arquivo | Mudança |
|---|---|
| `src/styles/tokens.css` | `--shadow-menu`, `--shadow-toast`, `--shadow-modal`, `--scrim`, `--scrim-leve` nos três blocos de tema |
| `src/styles/refinamentos.css` | `--dur-1`, `--dur-2`, `--ease-out`, `--ease-in` |
| `src/styles/desktop.css` | menu: raio 10 concêntrico, padding 5, item com 28 px de altura mínima, sombra do token, entrada de 120 ms com escala; atalhos em algarismos tabulares; véu da busca `--scrim-leve`; aviso sem bounce (180 ms, saída `--ease-in`), sombra do token; **`.veu` e `.alerta`** novos; diálogos de app (`.card.col[role=dialog]`) ganham `--shadow-modal` |
| `src/js/util.js` | `confirmBox`/`ask` sobre um `alerta()` comum, com `role=alertdialog`, `aria-labelledby`/`describedby`, título 14/600, texto de apoio opcional (`texto:`), ações à direita com largura mínima de 88, **Esc cancela**, **Tab preso**, foco volta ao elemento anterior, foco inicial em **Cancelar** quando perigoso e no primário quando não é |
| `src/js/dev/selftest.js` | os quatro seletores `.card .btn` aceitam `.alerta` |

Verificado na prévia, no claro e no escuro:
- **Alerta:** 380 px, sombra e véu do token. O foco começa em Cancelar, Tab alterna e Esc devolve `false`.
- **`ask`:** abre com o campo focado e selecionado, e Enter devolve o valor.
- **Menu e aviso:** novos nos dois temas, sem erro novo no console.

### 4.2 Próximos lotes (por arquivo, menores primeiro)
1. ~~**Diálogos de app → `alerta`/`.veu`.**~~ **Feito no #183** com `abrirModal`/`fecharModal` (13 diálogos, 11 arquivos; véu `--scrim`, foco preso e devolvido). Texto original: Trocar as dez molduras inline por uma função exportada
   `dialogo({ titulo, corpo, acoes, largura })` em `util.js`, com a mesma armadilha de foco. Arquivos: os dez do §1.4,
   mais `compartilhado.css:51` (véu de 45% de preto → `--scrim`). Teste: um passo de autoteste que abre cada um e
   confere `aria-modal`, Esc e foco devolvido.
2. **Feito no #184.** **Albion (`sob-demanda/notch.css:23,52`).** A aba ativa passa a fundo `--s2` com texto `--fg` 600, sem borda accent.
   O accent fica só no dia selecionado (o indicador ativo).
3. **Feito no #184.** **Notas (`apps/notes.css`).** Rótulos de seção com `.meta` (12/500/caixa alta/`--tr-caps`), alinhados ao texto
   dos itens.
4. **Feito no #184.** **Avisos.** `.toast-hora` passa a `--fs-xs` e `.toast-cab strong` a `--fs-sm`.
5. **Feito no #185** (elevações literais 48 → 13; o resto é anel de borda, sombra interna ou indicador). **Sombras restantes (155).** Trocar toda sombra literal pelos cinco tokens. Começar por `windows.css`, `dock.css`,
   `notch.css` e `merlim.css`, que são a shell; os apps vêm depois.
6. **Feito no #186** (catraca por arquivo; `tools/check-tokens.mjs` + `.ps1`, linha de base em `tools/tokens-linha-de-base.json`). **Trava contra regressão.** `tools/check-tokens.mjs` (node) e um espelho `docs/design/metricas.ps1 -Falhar` que
   falham quando um CSS **novo ou alterado** traz hex, `box-shadow` literal, `font-size` fora da escala ou duração
   fora dos tokens. Isso fecha o §1.1; sem trava, os números voltam a subir.
7. **Feito no #187** (cores de documento com nome em `studio.css`; não seguem o tema de propósito). **Cores do Studio e da Foto.** São os +53 hex do §1.1; migrar para tokens.

## 5. Checklist AAA (objetivo, por tela)

Marque só com evidência (medição, prévia ou autoteste).

**Clareza**
- [ ] Nenhum texto abaixo de 12 px; títulos usam a escala (14/16/20/28/40).
- [ ] Contraste: texto ≥ 4,5:1 e componentes ≥ 3:1 nos dois temas (`contraste.ps1` com 0 falhas).
- [ ] Um único foco visual por tela: no máximo **um** elemento com accent em bloco.
- [ ] Rótulos em caixa alta sempre com `--tr-caps`, peso 500 e `--dim`.
- [ ] Números que mudam (hora, contadores, atalhos) em `tabular-nums`.

**Deferência**
- [ ] Accent só em CTA, indicador ativo, toggle ligado e foco.
- [ ] Nenhum cartão dentro de janela onde uma divisória basta.
- [ ] Vidro só no que flutua sobre a mesa; `prefers-reduced-transparency` respeitado.
- [ ] Véu de diálogo pelo `--scrim` do tema (nunca preto fixo).

**Profundidade**
- [ ] Sombras só pelos tokens; ordem plano < janela < menu/aviso < diálogo.
- [ ] Raios concêntricos (dentro = fora − padding).
- [ ] Entrada com origem no gatilho (menu abre do ponto clicado, Albion da notch).

**Layout, ritmo e microdetalhes**
- [ ] Todo espaçamento múltiplo de 4; alvos clicáveis ≥ 28 px (shell) e ≥ 32 px (apps).
- [ ] Ícones na grade: centros alinhados em coluna entre linhas vizinhas (±1 px), como na Avalon (#180).
- [ ] Ellipsis em todo texto que pode estourar; nenhuma quebra de layout a 560 px de largura.

**Interação e acessibilidade**
- [ ] Todo clicável tem hover, active, foco visível e desabilitado.
- [ ] Diálogos: `role` certo, `aria-modal`, Esc cancela, foco preso e devolvido, destrutivo começa em Cancelar.
- [ ] Movimento dentro dos tokens, sem passar do ponto; `prefers-reduced-motion` zera tudo.
- [ ] Teclado alcança tudo o que o mouse alcança (Dock, notch, menus, abas).

**Sistema**
- [x] Nenhum CSS piora em cor, sombra, fonte ou tempo: `node tools/check-tokens.mjs` (ou `tools/check-tokens.ps1`) sai 0 (#186).
- [ ] Autoteste e `node --test` verdes depois de cada lote.

## 6. O que preciso ver para fechar o diagnóstico

1. **Captura do app real no macOS**, nos dois temas, com papel de parede: a mesa, a notch aberta e um menu sobre uma
   janela. A prévia usa Chromium no Windows, sem vibrancy real e com Segoe UI no lugar do SF, então peso e espessura do
   vidro podem estar diferentes.
   *Padrão enquanto isso:* manter o vidro com `blur(20–30px) saturate(180%)` e `--glass` a 94%; não reduzir.
2. **A tela de bloqueio com papel de parede escuro e claro.** O contraste do cartão de vidro depende da imagem.
   *Padrão:* um véu de 24% sob o cartão quando a luminância média da imagem passar de 0,6.
3. **Resultado do autoteste** (`tools/selftest.sh`) depois deste lote. É o que confirma que os quatro passos com
   `.alerta` continuam achando os botões.

## Anexo — números depois dos lotes 1–5 (2026-12-10)

`metricas.ps1` agora ignora comentários; `check-tokens` conta por papel.

| Medida | Antes (#182) | Depois (#186) |
|---|---:|---:|
| hex reais (sem comentários) | — | 559 (576 → 559 com o #187) |
| elevação literal | 48 | 16 (13 + 3 reservas de `var()`) |
| estilo inline no JS | 477 | 467 |
| diálogos com véu preto fixo | 14 | 0 |
| arquivos sob a trava | 0 | 54 |
