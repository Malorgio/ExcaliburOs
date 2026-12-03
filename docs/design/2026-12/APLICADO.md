# Pacote de design dez/2026 — o que foi aplicado no Excalibur

Origem: `Excalibur_pacote_design_dez26.zip` (feito sobre um preview minificado). Decisão #59. Os documentos do pacote
estão nesta pasta; as capturas `antes-depois/` e o protótipo HTML (8 MB) não foram copiados para o repositório.

| ID | Status | Onde / observação |
|---|---|---|
| CSS | aplicado | `src/styles/refinamentos.css`, carregado por último em `index.html`. Adaptado: glifo das caixas no tema claro com 72% da cor (era 78%): com 78% o amarelo de Desenvolvimento ficava em 2,90:1. Seção 5 (sino, escudo "Direta/Tor", espada) não pega: a barra superior foi redesenhada antes (decisão #52/#54) e não tem esses elementos — regras inofensivas. |
| J01 | adaptado | `dock-core.js`: `CATEGORIAS` + `APP_CATEGORIA`. Apps que não estavam no pacote: `hub` → Produtividade, `elo` → Comunicação, `ops` → Produtividade (o pacote dizia Desenvolvimento; o Operador é gestão de empresa), e uma categoria nova **Entretenimento** (`#C77DDB`) para `player` (Taliesin) e `chess` (Gambito). O teste confere que todo app do registro tem categoria e contraste ≥ 3:1 nos dois temas. |
| J01b | já estava | só existia no bundle minificado. |
| J02 | aplicado | `dock.js`: `document.body.dataset.icons`. |
| J03 | aplicado | `merlim.js`: `--tile` no ícone. |
| J04 | aplicado | `registry.js`: Dock inicial com 10 apps. Quem já personalizou não muda. |
| J05 | pulado | não há sino na barra superior atual. O glifo novo foi usado no Elo (aba Notificações). |
| J06 | aplicado | `home.js` (Avalon). |
| J07 | aplicado | `merlim.js`. |
| J08 | aplicado | `settings.js` (Geral). |
| J09, J11, J26 | aplicado + ampliado | o `el()` já ignorava `null`; o bug é o `append` nativo. `tools/check-append-null.mjs` achou **9** casos (Segurança, Morse, Repositórios, barra superior/Wi‑Fi, Taliesin, Planilha, Ajustes › Sobre ×2, Cofre) e corrigiu todos; agora roda na bateria de verificação. |
| J10 | aplicado | `privacy.js`. |
| J12 | aplicado | `controle.js`. |
| J13 | aplicado | `escritorio.js`: só os cartões prontos. Rótulo "Nova Planilha" corrigido. |
| J14 | aplicado | `escritorio.js`: sem "Novo documento"/"Nova planilha" duplicados (o autoteste clica nos cartões). |
| J15 | aplicado | `estudio.js`: só Vetor aparece. |
| J16 | adaptado | no código-fonte o botão "Nova" que manda texto para a assistente fica no **Livreiro** (trecho do livro), não nas Notas: virou "Perguntar à Nova". |
| J17 | aplicado | `explorer.js`. |
| J18, J19 | aplicado | `star.js`. |
| J20 | adaptado | mantido "(brew install tor)" no fim: é a única pista de como instalar. |
| J21, J22, J27 | aplicado | `privacy.js`. |
| J23, J24 | aplicado | `mail.js`. |
| J25 | aplicado | `settings.js` › Sobre: "Nossos compromissos". |
| P01–P04 | não se aplicam | só do simulador do preview. |
