# Auditoria de UI/UX e proposta de tokens — dez/2026

Status: **aprovada e aplicada** (Felipe, 2026-12-08; decisão #154). Respostas e o que foi feito: seção 7.

> **Revisão #155 (mesmo dia):** onde este texto diz azul `#0066FF`/`#4D8DFF`, vale o verde-azulado `#30BEBF` no claro (tinta escura; como texto, `--ac-text #177475`, decisão #157) /
> `#38B09D` (escuro); onde diz pílula em botão, busca ou segmentado, vale quadrado arredondado (`--r-btn` 10 px; busca 12).
> O toggle continua pílula. Detalhes em `docs/DECISIONS.md` #155.

Escopo: `src/styles/**` (54 arquivos CSS), componentes de `src/js/util.js`, Ajustes (`src/js/settings/settings.js`),
tela de bloqueio (`src/js/desktop/lock.js` + `sob-demanda/bloqueio.css`) e entrada do Cofre (`bainha.css`).
Fora do escopo desta rodada (outra sessão está mexendo): `src/js/communication/arauto*.js` e `src/styles/apps/chat.css`.

Direção pedida: superfícies claras e suaves, accent cirúrgico em azul elétrico, tipografia do sistema leve e espaçada,
cantos generosos, botões em pílula, bordas de 1 px no lugar de sombras, escala de 4/8 px.

---

## 1. Números medidos (2026-12-08, `src/styles/**`)

| Medida | Valor | Leitura |
|---|---:|---|
| Cores hex fixas nos CSS | 583 | muita cor fora dos tokens; o tema e a cor de destaque não alcançam essas regras |
| `box-shadow` | 140 | sombra usada como borda, como anel de foco e como relevo, sem regra |
| Valores distintos de `border-radius` | 56 | de 3 px a 24 px, com 7, 9, 10, 11, 12, 13, 14… |
| Valores distintos de `font-size` | 48 | 11 / 11,5 / 12 / 12,5 / 13 / 13,5…; sem escala |
| Gradientes | 35 | vários decorativos (bloqueio, cartões) |
| `backdrop-filter` | 40 | vidro em lugares que não flutuam sobre o papel de parede |
| `!important` | 84 | sinal de camadas brigando (tokens → components → refinamentos → app) |
| `style: '…'` inline no JS | 485 | 44 deles são `font-size:11px`, hoje "consertados" por uma regra-ponte em `refinamentos.css §8` |

Comando: `docs/design/metricas.ps1` (anexo A). Contraste: `docs/design/contraste.ps1` (porta de `tools/contrast.mjs`).

## 2. Diagnóstico geral

1. **Três camadas de tokens.** `tokens.css` (cores, raios 7/10/14), `refinamentos.css` (escala nova `--sp-*`, `--r-*` 6/8/12/14,
   `--fs-*`, `--line`, `--fill-*`) e aliases antigos (`--accent`, `--card`, `--muted`). Os apps misturam as três.
2. **Accent em excesso.** O item ativo dos Ajustes é um bloco sólido na cor de destaque; anéis de foco, ícones "on",
   badges, links, tags e pontos decorativos (`.st-pledges li::before`) também usam o accent. Ele deixa de guiar o olho.
3. **Cartão dentro de janela.** Ajustes, Escudo, Cofre e vários apps embrulham cada grupo num cartão com borda, raio
   e fundo próprio (`.st-group`) sobre um fundo quase igual: caixa dentro de caixa, sem ganho de hierarquia.
4. **Botões sem família.** `.btn` (base), `.btn.primary`, `.btn.danger`, `.btn.link`, `.icb`, `.seg button`, `.lk-entrar`,
   `.lk-acao`, `.lk-link`, `.lk-ir`, `.tv-btn`, `.sort-btn` e os botões próprios de Fluxo, Código e Repositórios. Raio 8 px
   no `.btn`, 14 px no bloqueio, 999 px em alguns chips. Hover diferente em cada um.
5. **Campos.** O campo base usa `color-mix(fg 4%, bg)`: fica cinza sobre cinza no tema claro. Não há componente de busca
   (cada app faz a sua) nem de dropdown além do `<select>` nativo.
6. **Tipografia.** Títulos em 600 com tamanhos soltos (15, 16, 18, 20, 21 px). Texto de apoio em 11–12 px inline.
   Rótulos de metadados às vezes em caixa alta (`.st-nav-title`, `.lk-tag`), às vezes não.
7. **Sombras.** Janelas com sombra dupla pesada no escuro (`0 22px 60px rgba(0,0,0,.55)`); miniaturas de papel de parede,
   avatar do bloqueio e cartão de vidro com sombra própria.
8. **Densidade dos Ajustes.** 9 seções, sem busca; o rótulo "SISTEMA" no topo do menu não informa nada; textos de ajuda longos
   (Conta e Contas neste computador têm parágrafos de 3–4 linhas); o campo numérico de hibernação aparece vazio na prévia.
9. **Bloqueio.** Hora gigante à esquerda + cartão de vidro à direita + barra de ações + rótulo "Excalibur · sessão bloqueada":
   quatro focos de atenção. Gradiente roxo/azul decorativo quando não há papel de parede. Dois botões de entrar (seta dentro
   do campo e "Entrar" quando a conta não tem senha) com estilos diferentes.

## 3. Proposta de tokens (o "novo padrão")

Os nomes `--ac --bg --s1 --s2 --fg --dim --bd` continuam (todo o código já usa); muda o valor. Os aliases antigos
(`--accent`, `--card`, `--muted`, `--border`…) continuam apontando para eles, então os 54 CSS herdam a paleta sem edição.

### 3.1 Cor

| Token | Claro | Escuro (proposta, ver decisão 3) | Uso |
|---|---|---|---|
| `--bg` | `#F8F9FA` | `#0F1115` | fundo da janela, colunas laterais |
| `--s1` | `#FFFFFF` | `#171A1F` | conteúdo, campos, cartões flutuantes |
| `--s2` | `#F3F4F6` | `#22252C` | hover, segmentado, trilho |
| `--fg` | `#111827` | `#F3F4F6` | texto |
| `--dim` | `#6B7280` | `#9CA3AF` | texto de apoio, ícones inativos |
| `--bd` | `#E5E7EB` | `#2A2E36` | toda borda e divisória |
| `--ac` | `#0066FF` | `#4D8DFF` | CTA primário, indicador ativo, toggle ligado, foco |
| `--ac-ink` | `#FFFFFF` | `#0B0D12` | texto sobre o accent |
| `--ac-hover` | `#0052CC` | `#6FA3FF` | hover do CTA |
| `--ac-soft` | `color-mix(--ac 10%, --s1)` | idem 16% | fundo de seleção (nunca bloco sólido) |
| `--ac-grad` | `linear-gradient(135deg, #0066FF, #00B3FF)` | idem com `#4D8DFF → #38C6FF` | só no CTA principal de boas‑vindas/login |

Contraste medido (fórmula de `tools/contrast.mjs`, rodada em PowerShell porque esta máquina não tem node):

| Par | Claro | Escuro |
|---|---:|---:|
| texto / fundo | 16,83 | 17,17 |
| texto de apoio / conteúdo (s1) | 4,83 | 6,87 |
| texto de apoio / fundo (bg) | 4,59 | — |
| accent como texto / s1 | 4,83 | 5,46 |
| tinta sobre accent (botão) | 4,83 | 6,08 |
| tinta sobre accent no hover | 6,82 | — |

Limites encontrados e a regra que os resolve:
- `#6B7280` sobre `#F3F4F6` dá **4,39:1** (falha). Regra: texto de apoio não fica sobre `--s2`; linhas com hover passam o texto para `--fg`.
- Branco sobre `#4D8DFF` dá 3,2:1: no escuro a tinta do accent é escura (`#0B0D12`), como já é hoje.
- Trilho do toggle desligado precisa de 3:1 contra o fundo (componente de UI): cinza `#9CA3AF` dá 2,54:1. Usar trilho
  `--s2` com contorno `--toggle-off` (`#8A919E` claro / `#6B7280` escuro), a calcular na aplicação.

### 3.2 Forma, espaço, tipo, elevação

```css
/* espaço: base 4 px */
--sp-1: 4px; --sp-2: 8px; --sp-3: 12px; --sp-4: 16px; --sp-5: 20px; --sp-6: 24px; --sp-8: 32px; --sp-10: 40px; --sp-12: 48px;
/* raio: cantos generosos */
--r-xs: 6px;   /* chips de teclado, badges quadrados */
--r-sm: 8px;   /* itens de lista, menu */
--r-md: 12px;  /* campos, selects, segmentado */
--r-lg: 16px;  /* cartões, grupos */
--r-xl: 20px;  /* janelas, diálogos, cartão de login */
--r-pill: 999px; /* botões, busca, toggles, badges */
/* tipo: fonte do sistema (sem webfont, sem CDN) */
--font: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
--fs-xs: 12px; --fs-sm: 13px; --fs-md: 14px; --fs-lg: 16px; --fs-xl: 20px; --fs-2xl: 28px; --fs-3xl: 40px;
--fw-regular: 400; --fw-medium: 500; --fw-semibold: 600;  /* títulos em 500; 600 só em botão e número */
--tr-tight: -0.011em; --tr-caps: 0.08em;
/* elevação: borda primeiro; sombra só no que flutua */
--line: 1px solid var(--bd);
--shadow-float: 0 1px 2px rgba(17,24,39,.04), 0 8px 24px rgba(17,24,39,.08);   /* menus, popovers, diálogos */
--shadow-win:   0 1px 2px rgba(17,24,39,.04), 0 12px 32px rgba(17,24,39,.10);  /* janela focada */
--ring: 0 0 0 3px color-mix(in srgb, var(--ac) 28%, transparent);
--dur: 120ms; --ease: cubic-bezier(.2,.0,.0,1);
```

Regras:
1. **Accent só em 4 lugares:** botão primário, indicador do item ativo (barra de 3 px ou texto), toggle ligado, foco.
   Links de texto usam `--ac`; ícones, badges informativos, tags e decoração não.
   Desde a decisão #232 o botão primário é um tom do accent com contorno, não mais o verde cheio.
2. **Borda, não sombra.** Superfícies internas: `1px solid var(--bd)`. Sombra só em janela, menu, popover e diálogo.
3. **Vidro só sobre o papel de parede:** Dock, barra superior, Albion, menus da mesa, cartão do bloqueio. Nunca dentro de janela.
   Respeita `prefers-reduced-transparency` (vira `--s1` sólido).
4. **Uma divisória, não um cartão:** seções dentro de uma janela se separam por `border-top: 1px solid var(--bd)` e espaço (`--sp-6`).
5. **Títulos:** h1 28/500, h2 20/500, h3 14/600. Texto 14/1,5. Apoio 13 `--dim`. Mínimo 12 px.
6. **Metadados:** 11–12 px, caixa alta, `letter-spacing: var(--tr-caps)`, `--dim`, peso 500.
7. **Estados:** hover = `--s2` (120 ms); active = `transform: scale(.98)` em botões; foco = `--ring` + borda `--ac`;
   desabilitado = 45 % de opacidade, sem hover. Todo item clicável tem os quatro.
8. **Movimento:** 120–160 ms, nada de bounce; `prefers-reduced-motion` zera transições (já existe em `tokens.css`).

## 4. Componentes (padrão novo)

| Componente | Classe | Regra |
|---|---|---|
| Botão primário | `.btn.primary` | pílula, 36 px (32 px compacto), `--ac` sólido, `--ac-ink`, peso 600; hover `--ac-hover` |
| Secundário | `.btn` | pílula, fundo `--s1`, `1px solid var(--bd)`, texto `--fg`; hover `--s2` |
| Ghost | `.btn.ghost` | pílula, sem fundo e sem borda; hover `--s2` |
| Perigo | `.btn.danger` | secundário com texto `--danger-fg`; hover fundo `--danger-bg` |
| Link | `.btn.link` | sem moldura, `--ac`, sublinha no hover |
| Só ícone | `.icb` | 32 px, raio `--r-sm`, `--dim`; hover `--s2` + `--fg`; ligado: `--fg` com ponto/linha de accent, sem fundo azul |
| Campo | `input, select, textarea` | 36 px, raio `--r-md`, fundo `--s1`, `1px solid var(--bd)`; foco borda `--ac` + `--ring` |
| Busca | `.busca` (novo) | pílula, ícone de lupa à esquerda, campo nu, atalho/limpar à direita, `:focus-within` com anel |
| Dropdown | `select` | mesmo campo + seta SVG própria (`appearance: none`) |
| Toggle | `input.sw` | 40×24 pílula; desligado trilho `--s2` + contorno 3:1; ligado `--ac`; botão branco sem sombra pesada |
| Segmentado | `.seg` | trilho `--s2` pílula; opção ativa `--s1` com borda `--bd` (sem azul) |
| Grupo de ajustes | `.st-group` | sem cartão: título de seção + linhas separadas por divisória |
| Linha de ajuste | `.st-row` | rótulo + ajuda à esquerda, controle à direita, 48 px de altura mínima, divisória entre linhas |
| Menu lateral | `.st-nav` | 220 px fixo, fundo `--bg`, busca no topo, item ativo: fundo `--s2` + barra de 3 px `--ac` + texto `--fg` 500 |

## 5. Telas

### 5.1 Ajustes (`settings.js`, `compartilhado.css`, `apps/settings.css`)
- **Diagnóstico:** item ativo em bloco azul sólido; grupos em cartões com borda; sem busca; rótulo "SISTEMA" redundante;
  títulos de grupo repetem o nome da seção ("Geral" › "Modo Excalibur" › "Modo Excalibur"); ajudas longas; botões que
  abrem outro app misturados com ajustes.
- **Novo:** duas colunas. Esquerda fixa (220 px) com **busca rápida** que filtra seções *e* ajustes (cada linha ganha
  palavras‑chave; Enter abre a primeira); lista de seções com o novo item ativo. Direita: título da seção (20/500),
  seções separadas por divisória fina, linhas rótulo/controle. Atalhos para outros apps viram `.btn.ghost` com seta "↗".
  Encolher a coluna (já existe, `encolhivel`) continua.
- **Microcopy:** cortar ajudas para uma linha onde der; o detalhe longo (ex.: Contas) vai para um "Saiba mais" que expande.

### 5.2 Tela de bloqueio (`lock.js`, `bloqueio.css`)
- **Diagnóstico:** quatro focos (hora, cartão, rótulo, barra), gradiente decorativo roxo, dois estilos de botão de entrar,
  rótulo "Excalibur · sessão bloqueada" redundante com o próprio cartão.
- **Novo:** um cartão de vidro **centralizado** (raio 20, borda `rgba(255,255,255,.18)`, sem sombra dupla), com hora pequena
  no topo do cartão (ou acima dele), avatar 72 px, nome, campo de senha em pílula com "mostrar" e **um** botão primário
  "Desbloquear" (pílula, accent ou gradiente). Mensagens: "Senha incorreta. Tente de novo." / "Caps Lock ativado".
  Ações secundárias (Mudar usuário, Suspender, Teclado) como ghost brancos no rodapé. Sem papel de parede: fundo liso escuro
  `#0F1115` com um único brilho sutil do accent, nada de roxo.
- Continua: tudo no Rust (Argon2id), foco preso, `inert` no resto, `aria-live` nas mensagens.

### 5.3 Entrada do Cofre (`bainha.js`, `bainha.css`)
- **Diagnóstico e novo:** o mesmo padrão de cartão centralizado do bloqueio, mas dentro da janela (sem vidro: `--s1` com
  `1px solid var(--bd)`), um campo, um CTA "Abrir o Cofre", link "Esqueci a senha / usar Kit de Emergência" como ghost.
  Arquivo a confirmar antes de editar (o Cofre tem regras próprias em `docs/bainha/`).

### 5.4 Demais apps (herdam pela troca de tokens)
- Janelas (`windows.css`): raio 20, borda `--bd`, sombra só `--shadow-win` na focada; barra de título 40 px sem divisória forte.
- Dock e barra superior: continuam em vidro; "Caixas coloridas" continua opcional e o padrão segue "Contorno" (menos cor).
- Cores fixas por app (583 hex): migrar em rodadas por app, começando pelas que quebram no tema (Fluxo, Código, Repositórios).

## 6. Decisões caras de desfazer (perguntar ao Felipe)

1. O novo padrão substitui o HTML do design system como fonte nº 1 de cores e forma? E o HTML deve ser atualizado?
2. `#0066FF` vira o accent padrão (e a escolha em Ajustes continua valendo), ou é só uma opção?
3. Como fica o tema escuro: análogo grafite com azul mais claro, ou mantém o escuro atual?
4. Alcance desta rodada (CLAUDE.md: "não faça refactor amplo sem pedir").

Respostas registradas em `docs/DECISIONS.md` (ver número na seção 7).

## 7. Respostas e plano de aplicação

Respostas do Felipe (2026-12-08), todas na opção recomendada:
1. **Fonte nº 1:** este documento substitui o HTML em cores, raios, tipo e componentes; o HTML continua em nomes, layout e
   comportamento e **não é editado**. `CLAUDE.md` §1 e `docs/DESIGN-SYSTEM.md` atualizados.
2. **Accent:** `#0066FF` (claro) / `#4D8DFF` (escuro) é o padrão; a escolha em Ajustes › Aparência continua.
3. **Escuro:** grafite análogo (tabela 3.1).
4. **Alcance:** tokens + componentes + Ajustes, bloqueio e Cofre. Cores fixas por app ficam para rodadas por app.

O que foi aplicado:

| Onde | O quê |
|---|---|
| `src/styles/tokens.css` | paleta nova nos três blocos (escuro, claro, automático), `--ac-hover`, `--toggle-off`, sombras leves, fonte com Inter/Segoe UI, campo base no `--s1` com raio 12, barra de rolagem fina |
| `src/styles/refinamentos.css` | reescrito como camada de componentes: escala §0 (raios 6/8/12/16/20/pílula, espaço até 48, tipo até 40), botões em pílula (primário, secundário, ghost, perigo, link, `.lg`), `.icb` sem azul, campos 32 px, `select` com seta própria, `.busca`, toggle com contorno 3:1, segmentado sem azul, `.card` sem sombra, h1–h3 em peso 500/600, `.meta`, janela com raio 16 |
| `sob-demanda/barras-escuras.css`, `sob-demanda/tema-hibrido.css` | tokens do escuro novo e accent `#4D8DFF` nas barras e colunas escuras |
| `apps/compartilhado.css` | `.st-*` (Ajustes, Camelot, Guia, Repositórios): coluna 224 px em `--bg` com busca, item ativo com barra de 3 px, seções com divisória em vez de cartão, linhas de 40 px |
| `settings.js` + `settings-core.js` | busca rápida (filtra seções por nome e palavras, sem acento; Enter abre; marca o ajuste achado), sem o rótulo "SISTEMA", ajudas com classe `.st-ajuda` em vez de `font-size:11px` inline, "Saiba mais" recolhível em Contas, seletor de cor começa no accent do tema |
| `lock.js` + `sob-demanda/bloqueio.css` | cartão centralizado, hora em cima, **uma** ação principal "Desbloquear"/"Entrar" (pílula no accent), sem o rótulo "sessão bloqueada" e sem o gradiente roxo, ações do rodapé como fantasmas, `prefers-reduced-transparency` |
| `bainha.js` + `bainha.css` | entrada do Cofre no mesmo padrão (cartão com borda, logo neutro, campos em pílula, erro inline abaixo do botão no lugar do toast, link "Usar a Secret Key…", rodapé em `.meta`) |
| `tools/contrast.mjs`, `tests/js/dock-core.test.mjs`, `selftest.js`, `code.js`, `elo_web/elo.css` | valores novos; autoteste dos Ajustes ganhou a busca; bloqueio confere o botão "Desbloquear" |
| `tests/js/settings-core.test.mjs` | teste da busca rápida (5 casos) |

Contraste (`docs/design/contraste.ps1`): **0 falhas** em escuro, claro e barras escuras no claro.

Métricas depois (`metricas.ps1`): hex 593, sombras 144, raios distintos 60, tamanhos de fonte 53, `!important` 86,
estilos inline 478 (`font-size:11px` inline: 44 → 37). Os totais quase não mudam porque a limpeza por app ficou fora
desta rodada (decisão #154 D); o ganho é que os 54 CSS herdam a paleta e os componentes pelos tokens.

Próximas rodadas sugeridas (por app, menores primeiro): Fluxo, Código, Repositórios (cores e botões próprios);
Escritório (seleção da planilha ainda em `#536f96` fixo); Avalon (chip ativo em bloco azul); Dock "Caixas coloridas"
continua opcional e o padrão segue "Contorno".

## Anexo A — como medir
`docs/design/metricas.ps1 -Root <pasta ExcaliburOs>` conta hex, sombras, raios, tamanhos de fonte, gradientes, vidros e
`!important` em `src/styles`, e estilos inline no JS. Rode antes e depois de cada rodada.
