# Design system

**Fonte de cores, raios, tipo e componentes:** `design/AUDITORIA-UI-2026-12.md` (decisão #154, dez/2026).
**Fonte de nomes, layout e comportamento:** `design/Excalibur-OS-Design-System-Unificado.html` (as cores e raios dele não valem mais).

Este arquivo é o resumo para consulta rápida. Em caso de dúvida, vale a auditoria.

## Tokens de cor (`src/styles/tokens.css`)

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--ac` | `#30BEBF` | `#38B09D` | cor de destaque padrão em preenchimento (#155/#157; o usuário pode trocar em Ajustes › Aparência) |
| `--ac-ink` | `#0B0D12` | `#0B0D12` | texto sobre o destaque (com cor própria, calculado em `app.js`) |
| `--ac-hover` | `#2AACAD` | `#5CC9B6` | hover do botão primário |
| `--ac-fill` / `--ac-fill-ink` / `--ac-fill-hover` | `#1A8283` / `#FFFFFF` / `#167071` | `#38B09D` / `#0B0D12` / `#5CC9B6` | fundo no accent que leva texto: botão primário, item ativo, chip, selo (#158) |
| `--ac-text` | `#177475` | `#38B09D` | destaque como texto, link, ícone colorido, foco e borda de campo focado (nunca `--ac` para texto) |
| `--teal-50…900` | `#ECF8F5` … `#38B09D` (500) … `#0F5E52` | | escala do accent |
| `--bg` | `#F8F9FA` | `#0F1115` | fundo da janela, colunas laterais |
| `--s1` | `#FFFFFF` | `#171A1F` | conteúdo, campos, cartões |
| `--s2` | `#F3F4F6` | `#22252C` | hover, segmentado, trilho |
| `--fg` | `#111827` | `#F3F4F6` | texto |
| `--dim` | `#6B7280` | `#9CA3AF` | texto de apoio (no claro, nunca sobre `--s2`) |
| `--bd` | `#E5E7EB` | `#2A2E36` | toda borda e divisória |
| `--toggle-off` | `#828A97` | `#6B7280` | contorno e botão do toggle desligado (3:1) |

Temas: `data-theme="light|dark"` no `<html>` + automático por `prefers-color-scheme`. O Híbrido e "Dock e Albion escuras"
usam os tokens do escuro nas barras e colunas (`sob-demanda/tema-hibrido.css`, `sob-demanda/barras-escuras.css`).
Contraste: `node tools/contrast.mjs` (sem node: `docs/design/contraste.ps1`).

## Forma, espaço, tipo (`src/styles/refinamentos.css` §0)
- Espaço: `--sp-1…12` = 4, 8, 12, 16, 20, 24, 32, 40, 48 px.
- Raio: `--r-xs 6` · `--r-sm 8` (itens de lista) · `--r-md 12` (campos) · `--r-lg 16` (cartões, janelas) · `--r-xl 20` (diálogos, login) · `--r-btn 10` (botões e trilho do segmentado, quadrado arredondado; opções 7) · `--r-pill 999` (só toggle e contador).
- Ícones: grade 24, traço 1,5, pontas e junções redondas; equilíbrio pelo peso visual (quadrado ~15 px, retângulo largo 17×13, forma redonda ou diagonal até ~17 px).
- Tipo: fonte do sistema (`-apple-system`, SF Pro, Inter se instalada, Segoe UI). Sem webfont, sem CDN.
  `--fs-xs 12 · sm 13 · md 14 · lg 16 · xl 20 · 2xl 28 · 3xl 40`. Títulos em peso 500; 600 só em botão, h3 e número.
- Metadados: `.meta` (11 px, caixa alta, `letter-spacing: .08em`, `--dim`).
- Elevação: borda de 1 px `--bd`. Sombra (`--shadow-panel`, `--shadow-win`) só em janela, menu, popover e diálogo.
  Vidro só sobre o papel de parede (Dock, barra, Albion, bloqueio), com `prefers-reduced-transparency`.

## Componentes (`refinamentos.css` §1–4)
- `.btn` secundário (contorno) · `.btn.primary` CTA sólido · `.btn.ghost` · `.btn.danger` · `.btn.link` · `.btn.lg` (40 px). Todos em quadrado arredondado (`--r-btn`), largura mínima igual à altura.
- `.btn.danger`: neutro em repouso, vermelho só no hover/foco e no botão final do `confirmBox` (`.confirma`) (#159).
- Ícones de coluna lateral: padrão da Dock, cinza neutro (`--fg` 80%), destaque só no item atual; encolhida, 40×40 com ícone de 22 px (#159).
- `.icb` botão só de ícone; "ligado" = `--s2` + `--fg` (sem azul).
- Campos, `select` (seta própria) e `textarea`: 32 px, raio 12, fundo `--s1`, foco = borda accent + `--ring`.
- `.busca`: raio 12, com lupa e campo `.campo-nu`.
- `input.sw` toggle; `.seg` segmentado (opção ativa em `--s1` com borda, sem azul).
- Telas de duas colunas: `.st`, `.st-nav` (busca + itens com barra de 3 px no accent), `.st-page`, `.st-group` (seção com divisória, sem cartão), `.st-row`.
- Login: cartão centralizado com uma ação principal (`lock.js`, Cofre em `bainha.js`).

## Regras
1. Accent só em CTA primário, indicador ativo, toggle ligado e foco (e links de texto).
2. Nada de cor hex fixa em CSS de app: use tokens. As 583 que existem são migradas por app (auditoria §5.4).
3. Estados: hover `--s2` · active `scale(.98)` · foco `--ring` · desabilitado 45 %. Transição 120 ms; `prefers-reduced-motion` zera.
4. Janelas: arrastar pela barra, redimensionar nas bordas, magnetismo, minimizar para o Dock (comportamento do HTML).
5. Responsivo por container queries da janela; mínimos ≈ 360×280.
