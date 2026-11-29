# Design system (extraído do HTML unificado)

Fonte: `design/Excalibur-WorkOS-Design-System-Unificado.html` (1490 linhas). O arquivo empilha camadas de CSS; **vale a última** na cascata.

## ⚠ Correção importante sobre a paleta
A camada inicial (linha 6) usa verde `#4ade80` sobre preto `#0d0d0d`. **Ela é sobrescrita** nas linhas 1339–1385 por uma paleta **azul‑acinzentada sóbria**. A paleta final (a que o usuário vê) é a abaixo. Não use `#4ade80` nem `#10b981`.

## Tokens finais

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--ac` | `#536F96` | `#8BA4C7` | cor de destaque |
| `--bg` | `#F3F4F6` | `#17191D` | fundo de janela/app |
| `--s1` | `#FFFFFF` | `#202329` | superfície 1 (cartões, painéis) |
| `--s2` | `#E9EBEF` | `#2A2E36` | superfície 2 (hover, campos) |
| `--fg` | `#20242B` | `#E8EAF0` | texto |
| `--dim` | `#68717D` | `#A0A6B2` | texto secundário |
| `--bd` | `#D9DDE4` | `#383D47` | bordas |
| `--glass` | `rgba(255,255,255,.97)` | `rgba(32,35,41,.97)` | menus, popovers, menubar |

Comuns: `--radius-sm:7px; --radius-md:10px; --radius-lg:14px; --shadow-panel:0 10px 32px rgba(0,0,0,.24); --app-radius:10px; --app-gap:12px; --app-pad:16px; --ac-soft: color-mix(in srgb,var(--ac) 14%,var(--s1))`.

Temas: `data-theme="light|dark"` no `<html>` + `auto` via `prefers-color-scheme` (`:root:not([data-theme=…])`). Wallpapers usam `--wa/--wb/--wbg` (gradientes CSS, sem imagens).

## Decisão pendente (registrar em DECISIONS.md)
O seletor de cor de destaque do protótipo (linha ~591, `accent="${c}"`) permite trocar `--ac`. Mantenha a troca, mas a **cor padrão** é a da tabela acima, e todo texto sobre `--ac` precisa passar contraste AA.

## Regras de componente
- Raios: controles 7px, cartões 10px, janelas/popovers 14px. Botões primários em pílula.
- Superfícies planas com borda `--bd`; sombra só em janelas e popovers (`--shadow-panel`). Sem gradientes decorativos nos apps.
- Tipografia da interface: fonte do sistema (`-apple-system`…). O protótipo só usa webfont no app Fonte (amostras). **Nada de CDN em runtime.**
- Menubar e Dock usam `--glass` com `backdrop-filter`; respeitar `prefers-reduced-motion` e `prefers-reduced-transparency`.
- Janelas: arrastar pela barra, redimensionar nas bordas, magnetismo nas bordas/cantos (meia tela, quartos, maximizar), minimizar para o Dock, foco por z-index.
- Responsivo: o HTML tem breakpoints de 480 a 780px; para o app desktop, mantenha mínimos de janela (≈ 360×280) e layouts que colapsam a barra lateral abaixo de ~640px de largura **da janela** (container queries), não da tela.

## Para o Claude Code: como migrar o CSS atual
`src/styles/tokens.css` ainda tem a paleta antiga (`--accent:#10b981`, `--accent-2`). Passos: (1) substituir pelos tokens acima mantendo aliases temporários `--accent: var(--ac)`; (2) rodar grep por cores hex fixas nos 5 CSS e trocar por tokens; (3) adicionar o modo claro e o `auto`; (4) validar contraste nos dois temas.
