# PhotoCraft — especificação de UI (menus, ferramentas, atalhos, painéis, diálogos)

> Engenharia reversa **somente leitura** do código-fonte, para reimplementar a UI do Estúdio › Foto em HTML/JS. Nada foi compilado nem executado e nenhum código foi copiado: este arquivo só descreve a interface. Onde o código monta algo em tempo de execução (arquivos recentes, plug-ins, espaços salvos, documentos abertos), isso está dito. Onde a informação vive no framework `craft` (repositório craft-libs, **fora do clone**), está marcado "não determinado" com o motivo.

## 1. Cabeçalho

| | |
|---|---|
| Repositório | github.com/storytold/photocraft |
| Commit lido | `e81eeb05d7c6f4994fd48fee30b74f5e00dadff9` (2026-12-01 02:43 +01:00), versão do workspace `0.23.1` |
| Licença | `MIT OR Apache-2.0` (`Cargo.toml` › `[workspace.package] license`); usamos sob Apache-2.0, só como referência de UI |
| Traduções | github.com/storytold/craft-i18n `e56d26244bbac099bfd42e23fb12f78a4be418a7` (a revisão fixada em `craft-i18n.rev`) — `locales/pt-br/photocraft.tsv` + `locales/pt-br/common.tsv` |
| Data | 2026-11-30 |
| Método | clone esparso (`*.rs *.toml *.md *.tsv *.ftl *.json *.txt`), nada compilado nem executado. Extração por scripts Python sobre o código Rust: `crates/ui-egui/src/menu_catalog.rs` (`CATALOG`, 804 linhas de menu), `crates/engine-core/src/shell_commands.rs` (`SHELL_COMMANDS`, `TOOLS`), as tabelas de comandos do engine (`cmd!`, `CommandSpec {…}`, `filter_cmd!`, `spec!`, `section!`, `style_cmd!`, `kind_spec!`, `stack_spec!`, `ADJ`), a ordem do registro (`crates/engine/src/install/command_ids.txt`, 1018 ids), `crates/ui-egui/src/panels/tool_commands.rs` e `toolbar.rs`, `crates/algo/src/artistic.rs`; o resto foi lido à mão. A montagem dos menus reproduz `base_rows`/`menu_rows`/`build` de `crates/ui-egui/src/menus/items.rs:179-470` |

**Como ler as tabelas**

- **pt-BR**: rótulo que o app mostra em português. A busca é a mesma do app (`crates/ui-egui/src/i18n.rs:456`, `tr_id`): primeiro a linha `@id <comando>` do `photocraft.tsv`, desde que mantenha o "…" e os `{placeholders}` do inglês (`same_shape`, `:470`); senão a tradução do texto inglês (`tr`, `:445`), em que o `photocraft.tsv` tem prioridade sobre o `common.tsv`. Títulos de menu e submenu usam só `tr` (`items.rs:389-413`). **`†`** = a tradução veio do `common.tsv`, o catálogo compartilhado (o PhotoCraft **não** tem catálogo embutido: sem craft-i18n a interface fica só em inglês, `i18n.rs:1-14`). **`∅`** = sem tradução em nenhum dos dois; o app mostra o inglês.
- **macOS**: atalho padrão em ⌃⌥⇧⌘. O item mostra a tecla que o keymap dá ao comando (`shortcut_of`, `items.rs:140`). Para comandos do engine ou do shell, vale a tecla da própria definição; sem ela, vale a tecla do `CATALOG` (`command_rows`, `crates/ui-egui/src/input/shortcut_dispatch.rs:259-330`). Itens de painel em Janela executam o comando `window.toggle.*` (`panel_alias`, `menus/invoke.rs:19`): todos os itens que levam ao mesmo comando mostram a mesma tecla (F6 = Cor e Amostras; F8 = Navegador, Histograma e Informações). A regra "a tecla que outro comando ganha some do item" é do runtime do framework e não foi avaliada.
- **Habilitado quando**: a regra de `is_enabled` (`crates/ui-egui/src/menus/state.rs:19-144`) ou a função `enabled` do comando do engine, resumida quando o nome é óbvio (`has_doc` = documento aberto etc.); as demais ficam em `código`. **Neste commit todos os 689 itens da barra são "live"**: cada `id` tem comando no engine, no shell ou na UI (`is_live`, `items.rs:22`). O app ainda desabilita itens por regras extras: `enable_rules::disabled` (Plano de fundo, tipo de camada, documento de uma camada só), recorte pendente (`crop_ui::blocks`) e diálogo modal (`menu_gate`, `menus.rs:42`). Filtros continuam ativos numa camada de texto: escolher um pede para rasterizar (`state.rs:56`).
- **Efeito**: a string de parâmetros do próprio comando (texto-fonte, em inglês), cortada em ~110 caracteres. Itens terminados em "…" abrem diálogo. "executado pelo shell (UI)" = comando da interface, sem documentação de parâmetros.
- **Fonte**: `arquivo:linha` do item (`menu_catalog.rs`, `shell_commands.rs` ou a spec do engine) e, depois de "def", onde o comando está definido.
- ↳ e recuo = submenu; `———` = separador (há separadores do catálogo que podem ficar duplicados ou no fim do menu; se o framework os elimina não foi determinado); *itálico entre parênteses* = conteúdo montado em tempo de execução.

**Totais**

- **10 menus de topo** (`TOP_MENUS`, `crates/ui-egui/src/menus.rs:110`), mais o menu do aplicativo no Mac;
- **689 itens**, com submenus expandidos e sem contar as linhas dinâmicas;
- **62 submenus**, mais os submenus Aparência e Idioma que o framework monta;
- **141 separadores**;
- **102 itens com atalho visível**;
- **70 ferramentas**, das quais 61 têm tecla única;
- **32 painéis**;
- **22 ajustes** em Imagem › Ajustes, mais 3 correções automáticas;
- **78 itens no menu Filtro**, com submenus; a Galeria de filtros tem mais **47 efeitos**.

| Menu | Itens | Submenus | Separadores | Com atalho |
|---|---|---|---|---|
| Arquivo (File) | 55 | 6 | 20 | 16 |
| Editar (Edit) | 74 | 5 | 19 | 19 |
| Imagem (Image) | 61 | 6 | 16 | 12 |
| Camada (Layer) | 172 | 17 | 41 | 16 |
| Texto (Type) | 74 | 8 | 10 | 0 |
| Selecionar (Select) | 25 | 1 | 7 | 9 |
| Filtro (Filter) | 78 | 11 | 4 | 6 |
| Exibir (View) | 79 | 6 | 16 | 15 |
| Janela (Window) | 63 | 2 | 7 | 9 |
| Ajuda (Help) | 8 | 0 | 1 | 0 |

### Como a barra é montada (`crates/ui-egui/src/menus/items.rs`)

1. O **`CATALOG`** (`menu_catalog.rs:6`) traz a árvore do Photoshop na ordem do Photoshop, com separadores `---`. Cada linha tem caminho, rótulo, tecla e id (`items.rs:179-196`).
2. Os **comandos do shell** (`SHELL_COMMANDS`) e os **comandos do engine com menu** entram depois. Um comando é ignorado se já existe o mesmo id, ou o mesmo caminho com o mesmo rótulo (com ou sem "…"). Os demais vão para depois do item indicado em `PLACE_AFTER` (`items.rs:42-49`), ou para o fim do seu menu de topo (`:197-220`). Neste commit entram 25 itens assim, por exemplo Novo a partir da área de transferência, Girar vista, Relight, Cor para alfa e os links da Ajuda.
3. Há também **linhas dinâmicas**:
   - plug-ins em Filtro › Plug-ins (`plugin_ui.rs:22`);
   - Arquivo › Abrir recentes (`items.rs:271-291`);
   - espaços de trabalho salvos (`:293-305`);
   - "Verificar atualizações" movido para antes de Informações do sistema/Sobre, com um separador entre eles (`:307-316`);
   - documentos abertos no fim de Janela (`:317-329`).
4. Há **rótulos dinâmicos**:
   - Desfazer/Refazer nomeiam o passo;
   - Atenuar nomeia o passo (`edit.fade`);
   - Mesclar camadas vira "Mesclar grupo" quando só um grupo está selecionado;
   - Exportação rápida como PNG/JPG/GIF/WebP/EXR conforme as preferências;
   - Mostrar no Finder;
   - "Nova janela para {doc}";
   - Ativar/Desativar máscara de camada;
   - Criar máscara de corte vira Liberar máscara de corte (`:224-270`, `:331-353`).
   - Em Camada › Nova aparece só um dos dois itens: "Camada a partir do plano de fundo…" ou "Plano de fundo a partir da camada" (`menu_rows`, `:356-367`).
5. **Edit › Menus**: o usuário pode ocultar itens e colorir rótulos (vermelho, laranja, amarelo, verde, azul, violeta, cinza) (`:368-371`, cores em `:375`).
6. **⌥ alternativo**:
   - ⌥ num item de Imagem › Ajustes abre o diálogo com as últimas configurações (`{"lastSettings":true}`);
   - ⌥ em Mesclar vira Carimbar (`decorate`, `:162-176`).
7. Aparência (temas) e Idioma são submenus inseridos depois de Janela › Espaço de trabalho (`put_in_window`, `:415-420`). O submenu Idioma é só para Mac (`:460-464`).

### Regras de plataforma (macOS)

- O menu do aplicativo **PhotoCraft** (`APP_NAME`, `crates/ui-egui/src/menus/native_menu.rs:20`) é montado pelo `mac_layout` do craft-menu, que fica fora do clone, a partir de papéis marcados no modelo (`items.rs:448-455`):
  - **Sobre o PhotoCraft** = `help.about` (papel About);
  - **Ajustes ▸** = o submenu Editar › Preferências (papel Settings), cujo 1º item, Geral…, tem ⌘K;
  - **Aparência ▸** (temas claro e escuro do framework, mais favoritos; `prefs_ui/appearance.rs:77`): a lista de temas é do framework e não foi determinada;
  - **Idioma ▸** (Automático, mais um item por idioma);
  - **Sair do PhotoCraft** ⌘Q = Arquivo › Sair (`file.exit`, papel Quit);
  - Serviços, Ocultar e demais itens nativos vêm do framework e não foram determinados, nem se o item movido continua no menu de origem.
- A barra nativa do Mac e a barra dentro da janela vêm do **mesmo modelo** (`native_menu.rs:1-11`). A barra dentro da janela tem mnemônicos F, E, I, L, Y, S, T, V, W, H (`menus/bar.rs:9-20`) e pesquisa na Ajuda.
- Enquanto um diálogo está aberto, só Zoom, Reduzir, Ajustar à tela e 100% seguem ativos (`NAV_COMMANDS`, `crates/ui-egui/src/input/shortcuts.rs:95`).

## 2. Barra de menus

### Arquivo† — File

| pt-BR | English | macOS | Comando | Habilitado quando | Efeito | Fonte |
|---|---|---|---|---|---|---|
| Novo…† | New… | ⌘N | `file.new` | sempre | abre diálogo; `{"width":1..300000=1920,"height":1..300000=1080 (pixel counts are rounded),"mode":"bitmap\|rgb\|gray\|grays…` | crates/ui-egui/src/menu_catalog.rs:7 · def crates/engine-core/src/cmd/table/store/file_menu.rs:8 |
| Novo a partir da área de transferência | New from Clipboard |  | `file.newFromClipboard` | clipboard do motor ou do sistema | `{} (a new document the size of the clipboard image, holding it as one layer)` | crates/engine-core/src/cmd/edit_cmds.rs:1248 |
| Abrir…† | Open… | ⌘O | `file.open` | sempre | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:8 · def crates/engine-core/src/shell_commands.rs:28 |
| Abrir como… | Open As… | ⌥⇧⌘O | `file.openAs` | app nativo (não web) | abre diálogo; `{"path":str,"as":"psd\|png\|jpg\|tiff\|…"? (decode as this format),"approveHighMemory":bool=false (explicit…` | crates/ui-egui/src/menu_catalog.rs:9 · def crates/engine-core/src/cmd/file_cmds.rs:315 |
| Open as Smart Object…∅ | Open as Smart Object… |  | `file.openAsSmartObject` | app nativo (não web) | abre diálogo; `{"path":str,"confirmDamage":bool=false (a damaged PSD waits for an answer, as File > Open's does)} (opens t…` | crates/ui-egui/src/menu_catalog.rs:10 · def crates/engine-core/src/cmd/file_cmds.rs:324 |
| **Abrir recentes† ▸** | **Open Recent ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ *(um item por arquivo recente: `file.openRecent.<n>`, nome do arquivo; seguido de separador)* | | | | | | crates/ui-egui/src/menus/items.rs:269 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Limpar arquivos recentes | Clear Recent File List |  | `file.clearRecent` | há arquivos recentes | esvazia a lista de recentes | crates/ui-egui/src/menus/items.rs:285 |
| Abrir partes EXR… | Open EXR Parts… |  | `file.openExrParts` | app nativo (não web) | abre diálogo; `{"path":str (the EXR file),"view":"both\|left\|right"="both","part/<name>":bool (import this part as a laye…` | crates/ui-egui/src/menu_catalog.rs:11 · def crates/engine-core/src/cmd/exr_cmds.rs:80 |
| ——— | ——— | | | | | |
| Fechar† | Close | ⌘W | `file.close` | documento aberto | `{"document":index?,"save":"discard\|ask"\|false="discard","force":bool?,"discard":bool?} (false means disca…` | crates/ui-egui/src/menu_catalog.rs:13 · def crates/engine-core/src/cmd/table/core/file_menu.rs:5 |
| Fechar tudo† | Close All | ⌥⌘W | `file.closeAll` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:14 · def crates/engine-core/src/cmd/file_cmds.rs:277 |
| Fechar outros | Close Others | ⌥⌘P | `file.closeOthers` | documento aberto | `{"document":index? (the one to keep; default active)}` | crates/ui-egui/src/menu_catalog.rs:15 · def crates/engine-core/src/cmd/file_cmds.rs:279 |
| ——— | ——— | | | | | |
| Salvar† | Save | ⌘S | `file.save` | documento + serviço de exportação | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:17 · def crates/engine-core/src/shell_commands.rs:29 |
| Salvar como…† | Save As… | ⇧⌘S | `file.saveAs` | documento + serviço de exportação | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:18 · def crates/engine-core/src/shell_commands.rs:30 |
| Salvar uma cópia…† | Save a Copy… | ⌥⌘S | `file.saveACopy` | app nativo + documento | abre diálogo; `{"path":str (format from the extension),"quality":0..12? (JPEG),"jpegFormat":"baseline\|optimized\|progress…` | crates/ui-egui/src/menu_catalog.rs:19 · def crates/engine-core/src/cmd/file_cmds.rs:306 |
| Reverter† | Revert | F12 | `file.revert` | `can_revert` | `{} (reloads the saved file as one undoable step)` | crates/ui-egui/src/menu_catalog.rs:20 · def crates/engine-core/src/cmd/file_cmds.rs:304 |
| ——— | ——— | | | | | |
| **Exportar† ▸** | **Export ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Exportação rápida como PNG | Quick Export as PNG |  | `file.export.quickExportAsPng` | documento + serviço de exportação | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:22 · def crates/engine-core/src/shell_commands.rs:34 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Exportar como… | Export As… | ⌥⇧⌘W | `file.export.exportAs` | documento + serviço de exportação | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:23 · def crates/engine-core/src/shell_commands.rs:33 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Preferências de exportação… | Export Preferences… |  | `file.export.exportPreferences` | `export_preferences` | abre diálogo; `{"quickExportFormat":"png\|jpg\|gif\|webp\|exr"?,"quickExportLocation":"ask\|sameFolder"?,"jpegQuality":1..…` | crates/ui-egui/src/menu_catalog.rs:25 · def crates/engine-core/src/cmd/web_cmds.rs:97 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Salvar para Web (legado)… | Save for Web (Legacy)… | ⌥⇧⌘S | `file.export.saveForWebLegacy` | `save_for_web_enabled` | abre diálogo; `{"preset":"GIF 128 Dithered\|JPEG High\|PNG-24\|…"?,"format":"gif\|png8\|png24\|jpeg\|wbmp\|webp"="png24","…` | crates/ui-egui/src/menu_catalog.rs:27 · def crates/engine-core/src/cmd/web_cmds.rs:88 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Pranchetas em arquivos… | Artboards to Files… |  | `file.export.artboardsToFiles` | `export_artboards` | abre diálogo; `{"dir":folder,"format":"png\|png24\|png8\|jpg\|bmp\|tga\|tiff\|psd\|pdf\|…"="png" (png24 = truecolour .png,…` | crates/ui-egui/src/menu_catalog.rs:29 · def crates/engine-core/src/cmd/artboard_cmds.rs:1494 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Pranchetas em PDF… | Artboards to PDF… |  | `file.export.artboardsToPdf` | `export_artboards` | abre diálogo; `{"path":str (.pdf; with "mode":"perArtboard" only gives the defaults of "dir" and "prefix"),"mode":"multiPa…` | crates/ui-egui/src/menu_catalog.rs:30 · def crates/engine-core/src/cmd/artboard_cmds.rs:1502 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Camadas em arquivos… | Layers to Files… |  | `file.export.layersToFiles` | app nativo + documento | abre diálogo; `{"dir":folder,"format":"png\|jpg\|psd\|tiff\|…"="png","prefix":str=document name,"visibleOnly":bool=true,"t…` | crates/ui-egui/src/menu_catalog.rs:31 · def crates/engine-core/src/cmd/file_cmds.rs:433 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Composições de camadas em arquivos… | Layer Comps to Files… |  | `file.export.layerCompsToFiles` | `export_comps` | abre diálogo; `{"dir":folder,"format":"png\|jpg\|psd\|tiff\|…"="png","prefix":str=document name,"selectedOnly":bool=false …` | crates/ui-egui/src/menu_catalog.rs:32 · def crates/engine-vector/src/cmd/comps_cmds.rs:608 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Tabelas de pesquisa de cores… | Color Lookup Tables… |  | `file.export.colorLookupTables` | `has_adjustments` | abre diálogo; `{"path":str? (.cube; omit to return the text),"size":2..129=33,"title":str?,"scope":"all\|selected"="all","…` | crates/ui-egui/src/menu_catalog.rs:34 · def crates/engine-core/src/cmd/file_cmds.rs:442 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Conjuntos de dados como arquivos… | Data Sets as Files… |  | `file.export.dataSetsAsFiles` | `has_data_sets` | abre diálogo; `{dir, format?:png, dataSets?[names], naming?:"{name}\|{index}\|{document}"} → {files,count}: apply each dat…` | crates/ui-egui/src/menu_catalog.rs:35 · def crates/engine-core/src/cmd/variables_cmds.rs:612 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Demarcadores para o Illustrator… | Paths to Illustrator… |  | `file.export.pathsToIllustrator` | `has_document` | abre diálogo; `{"path":str? (.ai; omit to return the text),"paths":"documentBounds\|all\|work\|<path name>"="all" (documen…` | crates/ui-egui/src/menu_catalog.rs:36 · def crates/engine-core/src/cmd/print_cmds.rs:1824 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Renderizar vídeo… | Render Video… |  | `file.export.renderVideo` | documento aberto | abre diálogo; sem parâmetros | crates/ui-egui/src/menu_catalog.rs:37 · def crates/engine-core/src/cmd/video_cmds.rs:879 |
| **Gerar† ▸** | **Generate ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Recursos de imagem | Image Assets |  | `file.generate.imageAssets` | `generator_enabled` | `{"on":bool? (default: toggle),"dir":folder? (default <document>-assets next to the file)} → {enabled, files…` | crates/ui-egui/src/menu_catalog.rs:38 · def crates/engine-core/src/cmd/web_cmds.rs:115 |
| ——— | ——— | | | | | |
| Inserir incorporado… | Place Embedded… |  | `file.placeEmbedded` | app nativo + documento | abre diálogo; `{"path":str,"scale":%? (default: fit when larger than the canvas),"fit":bool? (default: Preferences > Gener…` | crates/ui-egui/src/menu_catalog.rs:40 · def crates/engine-core/src/cmd/file_cmds.rs:347 |
| Inserir vinculado… | Place Linked… |  | `file.placeLinked` | app nativo + documento | abre diálogo; `{"path":str,"scale":%?,"fit":bool? (default: Preferences > General > Resize Image During Place),"center":[x…` | crates/ui-egui/src/menu_catalog.rs:41 · def crates/engine-core/src/cmd/file_cmds.rs:356 |
| ——— | ——— | | | | | |
| Empacotar…† | Package… |  | `file.package` | app nativo + documento | abre diálogo; `{"dir":folder,"format":"pcraft\|psd\|psb"="pcraft"} → {folder, document, links, missing} (copies the docume…` | crates/ui-egui/src/menu_catalog.rs:43 · def crates/engine-core/src/cmd/print_cmds.rs:1815 |
| ——— | ——— | | | | | |
| **Automatizar† ▸** | **Automate ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Lote…† | Batch… |  | `file.automate.batch` | app nativo (não web) | abre diálogo; `{"action":name\|index\|[steps]? (used only when steps is absent; named actions exclude disabled steps),"set…` | crates/ui-egui/src/menu_catalog.rs:45 · def crates/engine-core/src/cmd/file_cmds.rs:396 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Criar droplet… | Create Droplet… |  | `file.automate.createDroplet` | app nativo (não web) | abre diálogo; `{"path":str (.pcdroplet),"steps":[[id,params]…]?,"action":name\|index\|[steps]? (used only when steps is ab…` | crates/ui-egui/src/menu_catalog.rs:46 · def crates/engine-core/src/cmd/automate_cmds.rs:823 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Cortar e endireitar fotos | Crop and Straighten Photos |  | `file.automate.cropAndStraightenPhotos` | regra do motor (ver def) | `{} → one new document per photo found on the scan (inside the selection when there is one)` | crates/ui-egui/src/menu_catalog.rs:48 · def crates/engine-core/src/cmd/photo_cmds.rs:1633 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Folha de contato II… | Contact Sheet II… |  | `file.automate.contactSheetII` | app nativo (não web) | abre diálogo; `{"input":folder\|[paths],"units":"inches\|cm\|mm\|pixels"="inches","width":8,"height":10,"resolution":ppi=3…` | crates/ui-egui/src/menu_catalog.rs:50 · def crates/engine-core/src/cmd/automate_cmds.rs:815 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Alteração de modo condicional… | Conditional Mode Change… |  | `file.automate.conditionalModeChange` | documento aberto | abre diálogo; `{"from":["rgb","grayscale","cmyk","lab","indexed","bitmap",…]\|"any"="any","to":"rgb\|grayscale\|cmyk\|lab"}` | crates/ui-egui/src/menu_catalog.rs:52 · def crates/engine-core/src/cmd/file_cmds.rs:387 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ajustar imagem… | Fit Image… |  | `file.automate.fitImage` | documento aberto | abre diálogo; `{"width":px,"height":px,"dontEnlarge":bool=false,"resample":"automatic\|preserveDetails\|bicubicSmoother\|b…` | crates/ui-egui/src/menu_catalog.rs:53 · def crates/engine-core/src/cmd/file_cmds.rs:374 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Correção de lente… | Lens Correction… |  | `file.automate.lensCorrection` | app nativo (não web) | abre diálogo; `{"input":folder\|[files],"output":folder,"format":"same\|jpg\|png\|tif\|psd","quality":0..12?, …Filter › Le…` | crates/ui-egui/src/menu_catalog.rs:54 · def crates/engine-core/src/cmd/lens_cmds.rs:507 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Mesclar para HDR Pro… | Merge to HDR Pro… |  | `file.automate.mergeToHdrPro` | sempre | abre diálogo; `{"paths":[str]\|folder,"useOpenDocuments":bool=false,"exposures":[ev]? (default EXIF, else estimated),"alig…` | crates/ui-egui/src/menu_catalog.rs:55 · def crates/engine-core/src/cmd/photo_cmds.rs:1623 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Photomerge… | Photomerge… |  | `file.automate.photomerge` | sempre | abre diálogo; `{"paths":[str]\|folder,"useOpenDocuments":bool=false,"layout":"auto\|perspective\|cylindrical\|spherical\|c…` | crates/ui-egui/src/menu_catalog.rs:56 · def crates/engine-core/src/cmd/photo_cmds.rs:1613 |
| **Scripts† ▸** | **Scripts ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Processador de imagens… | Image Processor… |  | `file.scripts.imageProcessor` | app nativo (não web) | abre diálogo; `{"source":"folder\|current\|open"="folder" (current processes a copy of the active document; open processes…` | crates/ui-egui/src/menu_catalog.rs:57 · def crates/engine-core/src/cmd/file_cmds.rs:405 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Excluir todas as camadas vazias | Delete All Empty Layers |  | `file.scripts.deleteAllEmptyLayers` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:59 · def crates/engine-core/src/cmd/extra_cmds.rs:1199 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Achatar todos os efeitos de camada | Flatten All Layer Effects |  | `file.scripts.flattenAllLayerEffects` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:60 · def crates/engine-core/src/cmd/file_cmds.rs:422 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Achatar todas as máscaras | Flatten All Masks |  | `file.scripts.flattenAllMasks` | documento aberto | `{} (pixel layers; masks on other layer kinds are left)` | crates/ui-egui/src/menu_catalog.rs:61 · def crates/engine-core/src/cmd/file_cmds.rs:424 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Gerenciador de eventos de scripts… | Script Events Manager… |  | `file.scripts.scriptEventsManager` | `script_events` | abre diálogo; `{"enabled":bool?,"add":{"event":"startApplication\|newDocument\|openDocument\|saveDocument\|closeDocument\|…` | crates/ui-egui/src/menu_catalog.rs:63 · def crates/engine-core/src/cmd/automate_cmds.rs:855 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Carregar arquivos na pilha… | Load Files into Stack… |  | `file.scripts.loadFilesIntoStack` | app nativo (não web) | abre diálogo; `{"paths":[str]\|folder,"align":bool=false (Auto-Align Layers on them first),"createSmartObject":bool=false}…` | crates/ui-egui/src/menu_catalog.rs:65 · def crates/engine-core/src/cmd/file_cmds.rs:414 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Estatísticas… | Statistics… |  | `file.scripts.statistics` | app nativo (não web) | abre diálogo; `{"mode":"mean\|median\|maximum\|minimum\|range\|summation\|variance\|standardDeviation\|skewness\|kurtosis\…` | crates/ui-egui/src/menu_catalog.rs:66 · def crates/engine-core/src/cmd/automate_cmds.rs:839 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Procurar…† | Browse… |  | `file.scripts.browse` | `browse` | abre diálogo; `{"path":script file \| "script":text \| "steps":[[id,params]…]} (JSON action, or one `command.id {json}` pe…` | crates/ui-egui/src/menu_catalog.rs:68 · def crates/engine-core/src/cmd/automate_cmds.rs:847 |
| **Importar† ▸** | **Import ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Conjuntos de dados variáveis… | Variable Data Sets… |  | `file.import.variableDataSets` | `has_variables` | abre diálogo; `{path, delimiter?} → {imported}: CSV header = variable names, each row a data set (first column may be the …` | crates/ui-egui/src/menu_catalog.rs:69 · def crates/engine-core/src/cmd/variables_cmds.rs:604 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Quadros de vídeo em camadas… | Video Frames to Layers… |  | `file.import.videoFramesToLayers` | documento aberto | abre diálogo; sem parâmetros | crates/ui-egui/src/menu_catalog.rs:70 · def crates/engine-core/src/cmd/video_cmds.rs:876 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Anotações… | Notes… |  | `file.import.notes` | documento aberto | abre diálogo; `{"path":".psd\|.psb\|.pcraft with notes"}` | crates/ui-egui/src/menu_catalog.rs:71 · def crates/engine-vector/src/cmd/notes_cmds.rs:299 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Suporte a WIA… | WIA Support… |  | `file.import.wiaSupport` | sempre | abre diálogo; `{} → {available, devices, note}: acquire from a scanner/camera (Windows only)` | crates/ui-egui/src/menu_catalog.rs:72 · def crates/engine-core/src/cmd/wia_cmds.rs:25 |
| ——— | ——— | | | | | |
| Informações do arquivo… | File Info… | ⌥⇧⌘I | `file.fileInfo` | documento aberto | abre diálogo; `{"title":str?,"author":str?,"authorTitle":str?,"description":str?,"keywords":[str]\|"a; b"?,"copyright":str…` | crates/ui-egui/src/menu_catalog.rs:74 · def crates/engine-core/src/cmd/file_cmds.rs:365 |
| ——— | ——— | | | | | |
| Imprimir…† | Print… | ⌘P | `file.print` | app nativo + documento | abre diálogo; `<PRINT_PARAMS>` | crates/ui-egui/src/menu_catalog.rs:76 · def crates/engine-core/src/cmd/print_cmds.rs:1774 |
| Imprimir uma cópia | Print One Copy | ⌥⇧⌘P | `file.printOneCopy` | app nativo + documento | `{} (the last Print settings, one copy; any Print key overrides)` | crates/ui-egui/src/menu_catalog.rs:77 · def crates/engine-core/src/cmd/print_cmds.rs:1806 |
| ——— | ——— | | | | | |
| Sair† | Exit | ⌘Q | `file.exit` | sempre | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:79 · def crates/engine-core/src/shell_commands.rs:31 |

### Editar† — Edit

| pt-BR | English | macOS | Comando | Habilitado quando | Efeito | Fonte |
|---|---|---|---|---|---|---|
| Desfazer† | Undo | ⌘Z | `edit.undo` | regra da UI (`menus/state.rs:19`) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:80 · def crates/engine-core/src/cmd/table/core/edit_menu.rs:6 |
| Refazer† | Redo | ⇧⌘Z | `edit.redo` | regra da UI (`menus/state.rs:19`) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:81 · def crates/engine-core/src/cmd/table/core/edit_menu.rs:7 |
| Alternar último estado | Toggle Last State | ⌥⌘Z | `edit.toggleLastState` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:82 · def crates/engine-core/src/cmd/edit_cmds.rs:1271 |
| ——— | ——— | | | | | |
| Atenuar… | Fade… | ⇧⌘F | `edit.fade` | `can_fade` | abre diálogo; `{"opacity":0..100=100,"mode":"normal\|dissolve\|darken\|multiply\|colorBurn\|linearBurn\|darkerColor\|light…` | crates/ui-egui/src/menu_catalog.rs:85 · def crates/engine-core/src/cmd/edit_menu_cmds.rs:333 |
| ——— | ——— | | | | | |
| Recortar† | Cut | ⌘X | `edit.cut` | regra da UI (`menus/state.rs:19`) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:87 · def crates/engine-core/src/cmd/edit_cmds.rs:1174 |
| Copiar† | Copy | ⌘C | `edit.copy` | regra da UI (`menus/state.rs:19`) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:88 · def crates/engine-core/src/cmd/edit_cmds.rs:1217 |
| Copiar mesclado | Copy Merged | ⇧⌘C | `edit.copyMerged` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:89 · def crates/engine-core/src/cmd/edit_cmds.rs:1233 |
| Colar† | Paste | ⌘V | `edit.paste` | clipboard do motor ou do sistema (sem documento, cria um) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:90 · def crates/engine-core/src/cmd/edit_cmds.rs:1235 |
| **Colar especial† ▸** | **Paste Special ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Colar no lugar | Paste in Place | ⇧⌘V | `edit.pasteSpecial.pasteInPlace` | `has_clip` | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:91 · def crates/engine-core/src/cmd/edit_cmds.rs:1257 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Colar dentro | Paste Into | ⌥⇧⌘V | `edit.pasteSpecial.pasteInto` | `has_clip_and_selection` | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:92 · def crates/engine-core/src/cmd/extra_cmds.rs:995 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Colar fora | Paste Outside |  | `edit.pasteSpecial.pasteOutside` | `has_clip_and_selection` | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:93 · def crates/engine-core/src/cmd/extra_cmds.rs:1004 |
| Limpar† | Clear |  | `edit.clear` | `has_pixel_or_channel` | `{"target":"mask"\|{"color":i}\|{"colors":[i,…]}?=Channels panel target,"layer":id\|name?=active} (a targete…` | crates/ui-egui/src/menu_catalog.rs:94 · def crates/engine-core/src/cmd/table/model/edit_menu.rs:5 |
| ——— | ——— | | | | | |
| Pesquisar… | Search… | ⌘F | `edit.search` | sempre | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:96 · def crates/engine-core/src/shell_commands.rs:82 |
| ——— | ——— | | | | | |
| Verificar ortografia… | Check Spelling… |  | `edit.checkSpelling` | regra do motor (ver def) | abre diálogo; `{"action":"list\|change\|changeAll\|addToDictionary\|removeFromDictionary\|suggest"="list","allLayers":bool…` | crates/ui-egui/src/menu_catalog.rs:98 · def crates/engine-core/src/cmd/type_spell_cmds.rs:289 |
| Localizar e substituir texto… | Find and Replace Text… |  | `edit.findAndReplaceText` | `can_find_replace` | abre diálogo; `{"find":text,"replace":text,"action":"changeAll\|find\|change\|changeFind","caseSensitive":bool=false,"whol…` | crates/ui-egui/src/menu_catalog.rs:99 · def crates/engine-core/src/cmd/edit_menu_cmds.rs:386 |
| ——— | ——— | | | | | |
| Preencher… | Fill… | ⇧F5 | `edit.fill` | `enabled` | abre diálogo; `{"contents":"foreground\|background\|color\|contentAware\|pattern\|history\|black\|gray\|white"="color","co…` | crates/ui-egui/src/menu_catalog.rs:101 · def crates/engine-paint/src/cmd/table/paint/edit_menu.rs:5 |
| Traçado… | Stroke… |  | `edit.stroke` | camada ativa de pixels | abre diálogo; `{"width":1..250=1,"color":"#rrggbb\|[r,g,b,a]"=foreground,"location":"inside\|center\|outside"="center","mo…` | crates/ui-egui/src/menu_catalog.rs:102 · def crates/engine-core/src/cmd/extra_cmds.rs:963 |
| Preenchimento sensível ao conteúdo… | Content-Aware Fill… |  | `edit.contentAwareFill` | `can_caf` | abre diálogo; `{"sampling":"auto\|rectangular\|custom","margin":px?,"area":[x,y,w,h]?,"channel":index\|name?,"samplingStro…` | crates/ui-egui/src/menu_catalog.rs:103 · def crates/engine-core/src/cmd/edit_menu_cmds.rs:349 |
| ——— | ——— | | | | | |
| Escala sensível ao conteúdo | Content-Aware Scale | ⌥⇧⌘C | `edit.contentAwareScale` | `content_aware_scale` | `{"width":px?,"height":px?,"scaleX":1..400=100,"scaleY":1..400=100,"x":px?,"y":px?,"amount":0..100=100,"prot…` | crates/ui-egui/src/menu_catalog.rs:105 · def crates/engine-core/src/cmd/edit_menu_cmds.rs:359 |
| Distorção de marionete | Puppet Warp |  | `edit.puppetWarp` | `pixel_layer` | `{"pins":[{"src":[x,y],"dst":[x,y],"rotate":deg?,"depth":n?}…],"mode":"rigid\|normal\|distort"="normal","den…` | crates/ui-egui/src/menu_catalog.rs:106 · def crates/engine-core/src/cmd/distort_cmds.rs:462 |
| Distorção de perspectiva | Perspective Warp |  | `edit.perspectiveWarp` | `pixel_layer` | `{"planes":[{"src":[[x,y]×4],"dst":[[x,y]×4]}…] (corners clockwise from top-left; corners that coincide in s…` | crates/ui-egui/src/menu_catalog.rs:107 · def crates/engine-core/src/cmd/distort_cmds.rs:482 |
| Transformação livre | Free Transform | ⌘T | `edit.freeTransform` | camada ativa (ou transformação sem deformação aberta) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:108 · def crates/engine-core/src/shell_commands.rs:32 |
| **Transformar† ▸** | **Transform ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Novamente | Again | ⇧⌘T | `edit.transform.again` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:109 · def crates/engine-core/src/cmd/edit_cmds.rs:1272 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Escala | Scale |  | `edit.transform.scale` | camada ativa (ou transformação sem deformação aberta) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:111 · def crates/engine-core/src/shell_commands.rs:35 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Girar† | Rotate |  | `edit.transform.rotate` | camada ativa (ou transformação sem deformação aberta) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:112 · def crates/engine-core/src/shell_commands.rs:36 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Inclinar† | Skew |  | `edit.transform.skew` | camada ativa (ou transformação sem deformação aberta) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:113 · def crates/engine-core/src/shell_commands.rs:37 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Distorcer† | Distort |  | `edit.transform.distort` | camada ativa (ou transformação sem deformação aberta) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:114 · def crates/engine-core/src/shell_commands.rs:38 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Perspectiva† | Perspective |  | `edit.transform.perspective` | camada ativa (ou transformação sem deformação aberta) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:115 · def crates/engine-core/src/shell_commands.rs:39 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Deformar | Warp |  | `edit.transform.warp` | camada ativa | `{"layer":id?,"rect":[x0,y0,x1,y1]? (warp box; default = layer content ∩ selection),"style":"custom\|none\|a…` | crates/ui-egui/src/menu_catalog.rs:116 · def crates/engine-core/src/cmd/warp_cmds.rs:793 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Dividir deformação horizontalmente | Split Warp Horizontally |  | `edit.transform.splitWarpHorizontally` | camada ativa | `{"warp":{…}? (the warp being edited; returned split),"rect":[x0,y0,x1,y1]?,"at":[x,y]? (document point; def…` | crates/ui-egui/src/menu_catalog.rs:118 · def crates/engine-core/src/cmd/warp_cmds.rs:823 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Dividir deformação verticalmente | Split Warp Vertically |  | `edit.transform.splitWarpVertically` | camada ativa | `{"warp":{…}? (the warp being edited; returned split),"rect":[x0,y0,x1,y1]?,"at":[x,y]? (document point; def…` | crates/ui-egui/src/menu_catalog.rs:119 · def crates/engine-core/src/cmd/warp_cmds.rs:833 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Dividir deformação em cruz | Split Warp Crosswise |  | `edit.transform.splitWarpCrosswise` | camada ativa | `{"warp":{…}? (the warp being edited; returned split),"rect":[x0,y0,x1,y1]?,"at":[x,y]? (document point; def…` | crates/ui-egui/src/menu_catalog.rs:120 · def crates/engine-core/src/cmd/warp_cmds.rs:813 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Remover divisão da deformação | Remove Warp Split |  | `edit.transform.removeWarpSplit` | camada ativa | `{"warp":{…}? (the warp being edited; returned split),"rect":[x0,y0,x1,y1]?,"at":[x,y]? (document point; def…` | crates/ui-egui/src/menu_catalog.rs:121 · def crates/engine-core/src/cmd/warp_cmds.rs:843 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Girar 180° | Rotate 180° |  | `edit.transform.rotate180` | camada ativa | `<TRANSFORM_TARGET>` | crates/ui-egui/src/menu_catalog.rs:123 · def crates/engine-core/src/cmd/extra_cmds.rs:971 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Girar 90° no sentido horário | Rotate 90° Clockwise |  | `edit.transform.rotate90Cw` | camada ativa | `<TRANSFORM_TARGET>` | crates/ui-egui/src/menu_catalog.rs:124 · def crates/engine-core/src/cmd/extra_cmds.rs:976 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Girar 90° no sentido anti-horário | Rotate 90° Counter Clockwise |  | `edit.transform.rotate90Ccw` | camada ativa | `<TRANSFORM_TARGET>` | crates/ui-egui/src/menu_catalog.rs:125 · def crates/engine-core/src/cmd/extra_cmds.rs:981 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Espelhar horizontalmente | Flip Horizontal |  | `edit.transform.flipHorizontal` | camada ativa | `<TRANSFORM_TARGET>` | crates/ui-egui/src/menu_catalog.rs:127 · def crates/engine-core/src/cmd/extra_cmds.rs:984 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Espelhar verticalmente | Flip Vertical |  | `edit.transform.flipVertical` | camada ativa | `<TRANSFORM_TARGET>` | crates/ui-egui/src/menu_catalog.rs:128 · def crates/engine-core/src/cmd/extra_cmds.rs:989 |
| Alinhar camadas automaticamente… | Auto-Align Layers… |  | `edit.autoAlignLayers` | `two_layers` | abre diálogo; `{"projection":"auto\|perspective\|cylindrical\|spherical\|collage\|reposition","reference":layer id?=the lo…` | crates/ui-egui/src/menu_catalog.rs:129 · def crates/engine-vector/src/cmd/align_cmds.rs:521 |
| Mesclar camadas automaticamente… | Auto-Blend Layers… |  | `edit.autoBlendLayers` | `blend_enabled` | abre diálogo; `{"method":"panorama\|stack","seamlessTones":bool=true,"haloControl":0..8=2,"depthMap":bool=false}` | crates/ui-egui/src/menu_catalog.rs:130 · def crates/engine-vector/src/cmd/align_cmds.rs:528 |
| ——— | ——— | | | | | |
| Definir predefinição de pincel… | Define Brush Preset… |  | `edit.defineBrushPreset` | `define_brush_preset` | abre diálogo; `{"name":text}` | crates/ui-egui/src/menu_catalog.rs:132 · def crates/engine-core/src/cmd/edit_menu_cmds.rs:368 |
| Definir padrão… | Define Pattern… |  | `edit.definePattern` | documento aberto | abre diálogo; `{"name":text,"rect":[x0,y0,x1,y1]?} → {"pattern":id} (name: default the document's name numbered past the l…` | crates/ui-egui/src/menu_catalog.rs:133 · def crates/engine-core/src/cmd/pattern_cmds.rs:461 |
| Definir forma personalizada… | Define Custom Shape… |  | `edit.defineCustomShape` | `can_define_shape` | abre diálogo; `{"name":text,"path":"work\|<saved path name>"?}` | crates/ui-egui/src/menu_catalog.rs:134 · def crates/engine-core/src/cmd/edit_menu_cmds.rs:377 |
| ——— | ——— | | | | | |
| **Limpar memória ▸** | **Purge ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Histórico de desfazer | Undo |  | `edit.purge.undo` | `can_purge_undo` | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:136 · def crates/engine-core/src/cmd/edit_menu_cmds.rs:341 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Área de transferência† | Clipboard |  | `edit.purge.clipboard` | `can_purge_clipboard` | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:137 · def crates/engine-core/src/cmd/edit_menu_cmds.rs:342 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Históricos | Histories |  | `edit.purge.histories` | `can_purge_histories` | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:138 · def crates/engine-core/src/cmd/edit_menu_cmds.rs:343 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Cache de vídeo | Video Cache |  | `edit.purge.videoCache` | sempre | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:139 · def crates/engine-core/src/cmd/edit_menu_cmds.rs:344 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Tudo | All |  | `edit.purge.all` | `can_purge_all` | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:141 · def crates/engine-core/src/cmd/edit_menu_cmds.rs:347 |
| ——— | ——— | | | | | |
| **Predefinições† ▸** | **Presets ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Gerenciador de predefinições… | Preset Manager… |  | `edit.presets.presetManager` | sempre | abre diálogo; `{"action":"list\|rename\|delete\|move","kind":"brushes\|customShapes\|patterns","index":n?,"name":str?,"new…` | crates/ui-egui/src/menu_catalog.rs:145 · def crates/engine-core/src/cmd/edit_menu_cmds.rs:395 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Migrar predefinições | Migrate Presets |  | `edit.presets.migratePresets` | sempre | `{path} → {migrated, added:{gradients,styles,shapes,patternGroups,toolPresets}}: merge a presets/preferences…` | crates/ui-egui/src/menu_catalog.rs:146 · def crates/engine-core/src/cmd/migrate_cmds.rs:80 |
| ——— | ——— | | | | | |
| Configurações de cores… | Color Settings… | ⇧⌘K | `edit.colorSettings` | sempre | abre diálogo; `{"preset":"Custom\|Europe General Purpose 3\|Europe Prepress 3\|Europe Web/Internet 2\|Monitor Color\|Japan…` | crates/ui-egui/src/menu_catalog.rs:148 · def crates/engine-core/src/cmd/color_cmds.rs:1755 |
| Atribuir perfil… | Assign Profile… |  | `edit.assignProfile` | `assign_profile_enabled` | abre diálogo; `{"profile":"working\|srgb\|display-p3\|adobe-rgb-compat\|prophoto-compat\|linear-srgb\|rec2020\|gray-gamma-…` | crates/ui-egui/src/menu_catalog.rs:149 · def crates/engine-core/src/cmd/color_cmds.rs:1737 |
| Converter em perfil… | Convert to Profile… |  | `edit.convertToProfile` | `convert_profile_enabled` | abre diálogo; `{"profile":"srgb\|display-p3\|adobe-rgb-compat\|prophoto-compat\|linear-srgb\|rec2020\|gray-gamma-2.2\|sgra…` | crates/ui-egui/src/menu_catalog.rs:150 · def crates/engine-core/src/cmd/color_cmds.rs:1746 |
| ——— | ——— | | | | | |
| Atalhos de teclado…† | Keyboard Shortcuts… | ⌥⇧⌘K | `edit.keyboardShortcuts` | `keyboard_shortcuts` | abre diálogo; `{"set":{"<command id>\|tools.temporary.hand\|zoomIn\|zoomOut":"Cmd+Shift+X"\|""(remove)\|null(default)}?,"a…` | crates/ui-egui/src/menu_catalog.rs:152 · def crates/engine-core/src/prefs/cmds.rs:219 |
| Menus… | Menus… | ⌥⇧⌘M | `edit.menus` | `menus` | abre diálogo; `{"hide":["<id>",…]?,"show":["<id>",…]?,"color":{"<id>":"red\|orange\|yellow\|green\|blue\|violet\|gray\|non…` | crates/ui-egui/src/menu_catalog.rs:153 · def crates/engine-core/src/prefs/cmds.rs:228 |
| Barra de ferramentas… | Toolbar… |  | `edit.toolbar` | `toolbar` | abre diálogo; `{"toolbar":[["<tool>",…],…]?,"extras":[["<tool>",…],…]?,"hidden":["<tool>",…]?,"reset":bool=false}` | crates/ui-egui/src/menu_catalog.rs:154 · def crates/engine-core/src/prefs/cmds.rs:237 |
| ——— | ——— | | | | | |
| **Preferências† ▸** | **Preferences ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Geral…† | General… | ⌘K | `edit.preferences.general` | sempre | abre diálogo; `{} (abre Preferências na seção general)` | crates/ui-egui/src/menu_catalog.rs:156 · def crates/engine-core/src/prefs/cmds.rs:200 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Integrações de IA… | AI Integrations… |  | `edit.preferences.integrations` | sempre | abre diálogo; `{} (abre Preferências na seção integrations)` | crates/ui-egui/src/menu_catalog.rs:158 · def crates/engine-core/src/prefs/cmds.rs:217 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Interface… | Interface… |  | `edit.preferences.interface` | sempre | abre diálogo; `{} (abre Preferências na seção interface)` | crates/ui-egui/src/menu_catalog.rs:159 · def crates/engine-core/src/prefs/cmds.rs:201 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Espaço de trabalho… | Workspace… |  | `edit.preferences.workspace` | sempre | abre diálogo; `{} (abre Preferências na seção workspace)` | crates/ui-egui/src/menu_catalog.rs:160 · def crates/engine-core/src/prefs/cmds.rs:202 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ferramentas… | Tools… |  | `edit.preferences.tools` | sempre | abre diálogo; `{} (abre Preferências na seção tools)` | crates/ui-egui/src/menu_catalog.rs:161 · def crates/engine-core/src/prefs/cmds.rs:203 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Registro do histórico… | History Log… |  | `edit.preferences.historyLog` | sempre | abre diálogo; `{} (abre Preferências na seção historyLog)` | crates/ui-egui/src/menu_catalog.rs:162 · def crates/engine-core/src/prefs/cmds.rs:204 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Manipulação de arquivos… | File Handling… |  | `edit.preferences.fileHandling` | sempre | abre diálogo; `{} (abre Preferências na seção fileHandling)` | crates/ui-egui/src/menu_catalog.rs:163 · def crates/engine-core/src/prefs/cmds.rs:205 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Exportação… | Export… |  | `edit.preferences.export` | sempre | abre diálogo; `{} (abre Preferências na seção export)` | crates/ui-egui/src/menu_catalog.rs:164 · def crates/engine-core/src/prefs/cmds.rs:206 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Desempenho… | Performance… |  | `edit.preferences.performance` | sempre | abre diálogo; `{} (abre Preferências na seção performance)` | crates/ui-egui/src/menu_catalog.rs:165 · def crates/engine-core/src/prefs/cmds.rs:207 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Discos de trabalho…† | Scratch Disks… |  | `edit.preferences.scratchDisks` | sempre | abre diálogo; `{} (abre Preferências na seção scratchDisks)` | crates/ui-egui/src/menu_catalog.rs:166 · def crates/engine-core/src/prefs/cmds.rs:208 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Cursores… | Cursors… |  | `edit.preferences.cursors` | sempre | abre diálogo; `{} (abre Preferências na seção cursors)` | crates/ui-egui/src/menu_catalog.rs:167 · def crates/engine-core/src/prefs/cmds.rs:209 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Transparência e gama… | Transparency & Gamut… |  | `edit.preferences.transparencyAndGamut` | sempre | abre diálogo; `{} (abre Preferências na seção transparencyAndGamut)` | crates/ui-egui/src/menu_catalog.rs:168 · def crates/engine-core/src/prefs/cmds.rs:210 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Unidades e réguas… | Units & Rulers… |  | `edit.preferences.unitsAndRulers` | sempre | abre diálogo; `{} (abre Preferências na seção unitsAndRulers)` | crates/ui-egui/src/menu_catalog.rs:169 · def crates/engine-core/src/prefs/cmds.rs:211 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Guias, grade e fatias… | Guides, Grid & Slices… |  | `edit.preferences.guidesGridAndSlices` | sempre | abre diálogo; `{} (abre Preferências na seção guidesGridAndSlices)` | crates/ui-egui/src/menu_catalog.rs:170 · def crates/engine-core/src/prefs/cmds.rs:212 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Plug-ins… | Plugins… |  | `edit.preferences.plugIns` | sempre | abre diálogo; `{} (abre Preferências na seção plugIns)` | crates/ui-egui/src/menu_catalog.rs:171 · def crates/engine-core/src/prefs/cmds.rs:213 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Tipo…† | Type… |  | `edit.preferences.type` | sempre | abre diálogo; `{} (abre Preferências na seção type)` | crates/ui-egui/src/menu_catalog.rs:172 · def crates/engine-core/src/prefs/cmds.rs:214 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Controles aprimorados… | Enhanced Controls… |  | `edit.preferences.enhancedControls` | sempre | abre diálogo; `{} (abre Preferências na seção enhancedControls)` | crates/ui-egui/src/menu_catalog.rs:173 · def crates/engine-core/src/prefs/cmds.rs:215 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Padrões RAW… | RAW Defaults… |  | `edit.preferences.rawDefaults` | sempre | abre diálogo; `{} (abre Preferências na seção rawDefaults)` | crates/ui-egui/src/menu_catalog.rs:175 · def crates/engine-core/src/prefs/cmds.rs:216 |

### Imagem† — Image

| pt-BR | English | macOS | Comando | Habilitado quando | Efeito | Fonte |
|---|---|---|---|---|---|---|
| **Modo† ▸** | **Mode ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Bitmap† | Bitmap |  | `image.mode.bitmap` | `bitmap` | `{"resolution":1..30000=document,"method":"diffusion\|threshold\|pattern\|halftone\|customPattern"="diffusio…` | crates/ui-egui/src/menu_catalog.rs:176 · def crates/engine-core/src/cmd/mode_cmds.rs:858 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Tons de cinza† | Grayscale |  | `image.mode.grayscale` | documento aberto | `{"profile":"<builtin id>\|working\|/path/to/profile.icc"=working,"intent":"perceptual\|relative\|saturation…` | crates/ui-egui/src/menu_catalog.rs:177 · def crates/engine-core/src/cmd/image_cmds.rs:1452 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Duotônico | Duotone |  | `image.mode.duotone` | `duotone` | `{"type":"duotone\|monotone\|tritone\|quadtone"="duotone","inks":json} (inks: [{"name","color":"#rrggbb","cu…` | crates/ui-egui/src/menu_catalog.rs:178 · def crates/engine-core/src/cmd/mode_cmds.rs:866 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Cores indexadas | Indexed Color |  | `image.mode.indexedColor` | `indexed_color` | `{"palette":"selective\|perceptual\|adaptive\|exact\|systemMac\|systemWindows\|web\|uniform"="selective","co…` | crates/ui-egui/src/menu_catalog.rs:179 · def crates/engine-core/src/cmd/mode_cmds.rs:838 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Cor RGB† | RGB Color |  | `image.mode.rgb` | documento aberto | `{"profile":"<builtin id>\|working\|/path/to/profile.icc"=working (Indexed→RGB preserves the document profil…` | crates/ui-egui/src/menu_catalog.rs:180 · def crates/engine-core/src/cmd/image_cmds.rs:1444 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Cor CMYK† | CMYK Color |  | `image.mode.cmyk` | documento aberto | `{"profile":"<builtin id>\|working\|/path/to/profile.icc"=working,"intent":"perceptual\|relative\|saturation…` | crates/ui-egui/src/menu_catalog.rs:181 · def crates/engine-core/src/cmd/image_cmds.rs:1460 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Cor Lab | Lab Color |  | `image.mode.lab` | documento aberto | `{"profile":"<builtin id>\|working\|/path/to/profile.icc"=working,"intent":"perceptual\|relative\|saturation…` | crates/ui-egui/src/menu_catalog.rs:182 · def crates/engine-core/src/cmd/image_cmds.rs:1468 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Multicanal | Multichannel |  | `image.mode.multichannel` | regra do motor (ver def) | `{} (flattens; RGB → Cyan/Magenta/Yellow, CMYK → Cyan/Magenta/Yellow/Black, Lab → Alpha 1–3, Grayscale → Bla…` | crates/ui-egui/src/menu_catalog.rs:183 · def crates/engine-core/src/cmd/multichannel_cmds.rs:268 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 8 bits/canal | 8 Bits/Channel |  | `image.mode.bits8` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:185 · def crates/engine-core/src/cmd/image_cmds.rs:1475 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 16 bits/canal | 16 Bits/Channel |  | `image.mode.bits16` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:186 · def crates/engine-core/src/cmd/image_cmds.rs:1476 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 32 bits/canal | 32 Bits/Channel |  | `image.mode.bits32` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:187 · def crates/engine-core/src/cmd/image_cmds.rs:1477 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Tabela de cores… | Color Table… |  | `image.mode.colorTable` | `color_table` | abre diálogo; `{"table":"custom\|blackBody\|grayscale\|spectrum\|systemMac\|systemWindows\|web"="custom","colors":json,"en…` | crates/ui-egui/src/menu_catalog.rs:189 · def crates/engine-core/src/cmd/mode_cmds.rs:850 |
| ——— | ——— | | | | | |
| **Ajustes† ▸** | **Adjustments ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Brilho/contraste… | Brightness/Contrast… |  | `image.adjustments.brightnessContrast` | como has_adjustable, e recusa camada de pixels oculta | abre diálogo; `{"brightness":-150..150=0,"contrast":-50..100=0,"legacy":bool=false}` | crates/ui-egui/src/menu_catalog.rs:191 · def crates/engine-core/src/cmd/table/image/adjustments.rs:10 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Níveis…† | Levels… | ⌘L | `image.adjustments.levels` | camada de pixels, objeto inteligente (vira filtro inteligente) ou canal alvo | abre diálogo; `{"inBlack":0..253=0,"gamma":0.01..9.99=1,"inWhite":2..255=255,"outBlack":0..255=0,"outWhite":0..255=255,"re…` | crates/ui-egui/src/menu_catalog.rs:192 · def crates/engine-core/src/cmd/table/image/adjustments.rs:11 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Curvas…† | Curves… | ⌘M | `image.adjustments.curves` | camada de pixels, objeto inteligente (vira filtro inteligente) ou canal alvo | abre diálogo; `{"points":json,"red":json,"green":json,"blue":json,"pencil":bool=false,"smooth":0..10=0,"eyedropper":json} …` | crates/ui-egui/src/menu_catalog.rs:193 · def crates/engine-core/src/cmd/table/image/adjustments.rs:16 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Exposição… | Exposure… |  | `image.adjustments.exposure` | camada de pixels, objeto inteligente (vira filtro inteligente) ou canal alvo | abre diálogo; `{"exposure":-20..20=0,"offset":-0.5..0.5=0,"gamma":0.01..9.99=1}` | crates/ui-egui/src/menu_catalog.rs:194 · def crates/engine-core/src/cmd/table/image/adjustments.rs:21 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Vibração… | Vibrance… |  | `image.adjustments.vibrance` | camada de pixels, objeto inteligente (vira filtro inteligente) ou canal alvo | abre diálogo; `{"vibrance":-100..100=0,"saturation":-100..100=0}` | crates/ui-egui/src/menu_catalog.rs:195 · def crates/engine-core/src/cmd/table/image/adjustments.rs:22 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Matiz/saturação… | Hue/Saturation… | ⌘U | `image.adjustments.hueSaturation` | camada de pixels, objeto inteligente (vira filtro inteligente) ou canal alvo | abre diálogo; `{"hue":-180..180=0,"saturation":-100..100=0,"lightness":-100..100=0,"colorize":bool=false,"reds":json,"yell…` | crates/ui-egui/src/menu_catalog.rs:196 · def crates/engine-core/src/cmd/table/image/adjustments.rs:23 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Equilíbrio de cores… | Color Balance… | ⌘B | `image.adjustments.colorBalance` | camada de pixels, objeto inteligente (vira filtro inteligente) ou canal alvo | abre diálogo; `{"shadows":json,"midtones":json,"highlights":json,"preserveLuminosity":bool=true} (each tone [cyan-red, mag…` | crates/ui-egui/src/menu_catalog.rs:197 · def crates/engine-core/src/cmd/table/image/adjustments.rs:28 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Preto e branco… | Black & White… | ⌥⇧⌘B | `image.adjustments.blackWhite` | camada de pixels, objeto inteligente (vira filtro inteligente) ou canal alvo | abre diálogo; `{"reds":-200..300=40,"yellows":-200..300=60,"greens":-200..300=40,"cyans":-200..300=60,"blues":-200..300=20…` | crates/ui-egui/src/menu_catalog.rs:198 · def crates/engine-core/src/cmd/table/image/adjustments.rs:33 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Filtro de fotos… | Photo Filter… |  | `image.adjustments.photoFilter` | camada de pixels, objeto inteligente (vira filtro inteligente) ou canal alvo | abre diálogo; `{"filter":"warming85\|warmingLBA\|warming81\|cooling80\|coolingLBB\|cooling82\|red\|orange\|yellow\|green\|…` | crates/ui-egui/src/menu_catalog.rs:199 · def crates/engine-core/src/cmd/table/image/adjustments.rs:38 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Misturador de canais… | Channel Mixer… |  | `image.adjustments.channelMixer` | camada de pixels, objeto inteligente (vira filtro inteligente) ou canal alvo | abre diálogo; `{"red":json,"green":json,"blue":json,"cyan":json,"magenta":json,"yellow":json,"black":json,"gray":json,"mon…` | crates/ui-egui/src/menu_catalog.rs:200 · def crates/engine-core/src/cmd/table/image/adjustments.rs:43 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Pesquisa de cores… | Color Lookup… |  | `image.adjustments.colorLookup` | camada de pixels, objeto inteligente (vira filtro inteligente) ou canal alvo | abre diálogo; `{"lut":"none\|warm\|cool\|tealOrange\|bleachBypass\|fadedFilm\|dayForNight\|monoContrast\|crossProcess"="no…` | crates/ui-egui/src/menu_catalog.rs:201 · def crates/engine-core/src/cmd/table/image/adjustments.rs:57 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Inverter† | Invert | ⌘I | `image.adjustments.invert` | camada de pixels, objeto inteligente (vira filtro inteligente) ou canal alvo | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:203 · def crates/engine-core/src/cmd/table/image/adjustments.rs:48 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Posterizar… | Posterize… |  | `image.adjustments.posterize` | camada de pixels, objeto inteligente (vira filtro inteligente) ou canal alvo | abre diálogo; `{"levels":2..255=4}` | crates/ui-egui/src/menu_catalog.rs:204 · def crates/engine-core/src/cmd/table/image/adjustments.rs:49 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Limiar… | Threshold… |  | `image.adjustments.threshold` | camada de pixels, objeto inteligente (vira filtro inteligente) ou canal alvo | abre diálogo; `{"level":1..255=128}` | crates/ui-egui/src/menu_catalog.rs:205 · def crates/engine-core/src/cmd/table/image/adjustments.rs:50 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Mapa de degradê… | Gradient Map… |  | `image.adjustments.gradientMap` | camada de pixels, objeto inteligente (vira filtro inteligente) ou canal alvo | abre diálogo; `{"stops":json,"reverse":bool=false,"dither":bool=false} (stops [[location 0..1, "#rrggbb"], …], 2..64)` | crates/ui-egui/src/menu_catalog.rs:206 · def crates/engine-core/src/cmd/table/image/adjustments.rs:51 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Cor seletiva… | Selective Color… |  | `image.adjustments.selectiveColor` | camada de pixels, objeto inteligente (vira filtro inteligente) ou canal alvo | abre diálogo; `{"method":"relative\|absolute"?="relative","relative":bool? (false = absolute; method wins when both are se…` | crates/ui-egui/src/menu_catalog.rs:207 · def crates/engine-core/src/cmd/table/image/adjustments.rs:52 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Sombras/realces… | Shadows/Highlights… |  | `image.adjustments.shadowsHighlights` | camada de pixels, objeto inteligente (vira filtro inteligente) ou canal alvo | abre diálogo; `{"shadowAmount":0..100=35,"shadowTone":0..100=50,"shadowRadius":0..2500=30,"highlightAmount":0..100=0,"high…` | crates/ui-egui/src/menu_catalog.rs:209 · def crates/engine-core/src/cmd/adjust_cmds.rs:836 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Tonalização HDR… | HDR Toning… |  | `image.adjustments.hdrToning` | documento aberto | abre diálogo; `{"radius":1..500=30,"strength":0.1..4=0.5,"gamma":0.1..2=1,"exposure":-5..5=0,"detail":-100..300=30,"shadow…` | crates/ui-egui/src/menu_catalog.rs:210 · def crates/engine-core/src/cmd/adjust_cmds.rs:860 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Dessaturar† | Desaturate | ⇧⌘U | `image.adjustments.desaturate` | camada de pixels, objeto inteligente (vira filtro inteligente) ou canal alvo | `{"target":"pixels"\|"mask"\|{"color":i}\|{"colors":[i,…]}?=Channels panel target,"layer":id\|name?=active}` | crates/ui-egui/src/menu_catalog.rs:212 · def crates/engine-core/src/cmd/table/image/image_menu.rs:10 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Corresponder cores… | Match Color… |  | `image.adjustments.matchColor` | camada ativa de pixels | abre diálogo; `{"source":doc,"sourceLayer":json,"luminance":1..200=100,"intensity":1..200=100,"fade":0..100=0,"neutralize"…` | crates/ui-egui/src/menu_catalog.rs:213 · def crates/engine-core/src/cmd/adjust_cmds.rs:852 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Substituir cor… | Replace Color… |  | `image.adjustments.replaceColor` | camada de pixels, objeto inteligente (vira filtro inteligente) ou canal alvo | abre diálogo; `{"localized":bool=false,"color":color,"fuzziness":0..200=40,"range":0..100=100,"hue":-180..180=0,"saturatio…` | crates/ui-egui/src/menu_catalog.rs:214 · def crates/engine-core/src/cmd/adjust_cmds.rs:844 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Equalizar | Equalize |  | `image.adjustments.equalize` | camada de pixels, objeto inteligente (vira filtro inteligente) ou canal alvo | `{"selectedAreaOnly":bool=true (with a selection, false equalizes the layer within the canvas by the selecti…` | crates/ui-egui/src/menu_catalog.rs:215 · def crates/engine-core/src/cmd/extra_cmds.rs:1021 |
| ——— | ——— | | | | | |
| Tom automático | Auto Tone | ⇧⌘L | `image.autoTone` | camada ativa de pixels | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:217 · def crates/engine-core/src/cmd/edit_cmds.rs:1268 |
| Contraste automático | Auto Contrast | ⌥⇧⌘L | `image.autoContrast` | camada ativa de pixels | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:218 · def crates/engine-core/src/cmd/edit_cmds.rs:1269 |
| Cor automática | Auto Color | ⇧⌘B | `image.autoColor` | camada ativa de pixels | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:219 · def crates/engine-core/src/cmd/edit_cmds.rs:1270 |
| ——— | ——— | | | | | |
| Tamanho da imagem… | Image Size… | ⌥⌘I | `image.imageSize` | documento aberto | abre diálogo; `{"width":number,"height":number,"units":"px\|pt"="px" (points use the document's current resolution),"perce…` | crates/ui-egui/src/menu_catalog.rs:221 · def crates/engine-core/src/cmd/image_cmds.rs:1412 |
| Tamanho da tela de pintura… | Canvas Size… | ⌥⌘C | `image.canvasSize` | documento aberto | abre diálogo; `{"width":number,"height":number,"units":"px\|percent"="px" (percent uses each current side; relative percen…` | crates/ui-egui/src/menu_catalog.rs:222 · def crates/engine-core/src/cmd/image_cmds.rs:1420 |
| **Rotação da imagem ▸** | **Image Rotation ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 180° | 180° |  | `image.imageRotation.180` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:223 · def crates/engine-core/src/cmd/table/model/image_menu.rs:28 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 90° no sentido horário | 90° Clockwise |  | `image.imageRotation.90cw` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:224 · def crates/engine-core/src/cmd/table/model/image_menu.rs:31 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 90° no sentido anti-horário | 90° Counter Clockwise |  | `image.imageRotation.90ccw` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:225 · def crates/engine-core/src/cmd/table/model/image_menu.rs:34 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Arbitrário… | Arbitrary… |  | `image.rotation.arbitrary` | `rotate_arbitrary_enabled` | abre diálogo; `{"angle":-359.99..359.99=0,"direction":"cw\|ccw"="cw","interpolation":"bicubic\|bilinear\|nearest" (absent:…` | crates/ui-egui/src/menu_catalog.rs:226 · def crates/engine-core/src/cmd/mode_cmds.rs:830 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Espelhar tela de pintura horizontalmente | Flip Canvas Horizontal |  | `image.imageRotation.flipCanvasHorizontal` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:228 · def crates/engine-core/src/cmd/table/model/image_menu.rs:22 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Espelhar tela de pintura verticalmente | Flip Canvas Vertical |  | `image.imageRotation.flipCanvasVertical` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:229 · def crates/engine-core/src/cmd/table/model/image_menu.rs:25 |
| Cortar† | Crop |  | `image.crop` | documento aberto | `{"x":px,"y":px,"width":px,"height":px,"angle":-3600..3600=0,"deleteCroppedPixels":bool=true,"contentAware":…` | crates/ui-egui/src/menu_catalog.rs:230 · def crates/engine-core/src/cmd/image_cmds.rs:1428 |
| Aparar… | Trim… |  | `image.trim` | documento aberto | abre diálogo; `{"basedOn":"transparent\|topLeft\|bottomRight"="transparent","top":bool=true,"bottom":bool=true,"left":bool…` | crates/ui-egui/src/menu_catalog.rs:231 · def crates/engine-core/src/cmd/image_cmds.rs:1436 |
| Revelar tudo | Reveal All |  | `image.revealAll` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:232 · def crates/engine-core/src/cmd/extra_cmds.rs:1029 |
| ——— | ——— | | | | | |
| Duplicar…† | Duplicate… |  | `image.duplicate` | documento aberto | abre diálogo; `{"name":str,"mergedOnly":bool=false}` | crates/ui-egui/src/menu_catalog.rs:234 · def crates/engine-core/src/cmd/image_cmds.rs:1478 |
| Aplicar imagem… | Apply Image… |  | `image.applyImage` | `has_apply_target` | abre diálogo; `{"source":{"document":index?,"layer":id\|name\|{"name":str}\|{"background":true}\|"merged"="merged","channe…` | crates/ui-egui/src/menu_catalog.rs:235 · def crates/engine-core/src/cmd/channel_cmds.rs:184 |
| Cálculos… | Calculations… |  | `image.calculations` | documento aberto | abre diálogo; `{"source1":{"document","layer","channel","invert"},"source2":{…},"blending":"multiply\|…"="multiply","opaci…` | crates/ui-egui/src/menu_catalog.rs:236 · def crates/engine-core/src/cmd/channel_cmds.rs:193 |
| ——— | ——— | | | | | |
| **Variáveis† ▸** | **Variables ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Definir… | Define… |  | `image.variables.define` | regra do motor (ver def) | abre diálogo; `{defs:[{name, layer:id, type:visibility\|textReplacement\|pixelReplacement, method?:fit\|fill\|asIs\|confor…` | crates/ui-egui/src/menu_catalog.rs:238 · def crates/engine-core/src/cmd/variables_cmds.rs:582 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Conjuntos de dados… | Data Sets… |  | `image.variables.dataSets` | regra do motor (ver def) | abre diálogo; `{dataSets:[{name, values:[{variable, kind:visibility\|text\|pixels, value}]}], append?} → {defs,dataSets,ac…` | crates/ui-egui/src/menu_catalog.rs:239 · def crates/engine-core/src/cmd/variables_cmds.rs:589 |
| Aplicar conjunto de dados… | Apply Data Set… |  | `image.applyDataSet` | `has_data_sets` | abre diálogo; `{name\|index} → {applied, index}: sets layer visibility/text/pixels from the data set (one history step)` | crates/ui-egui/src/menu_catalog.rs:240 · def crates/engine-core/src/cmd/variables_cmds.rs:596 |
| ——— | ——— | | | | | |
| Trapping… | Trap… |  | `image.trap` | regra do motor (ver def) | abre diálogo; `{width:px>=1=1} → {trapped,width}: spread inks at colour edges (CMYK only)` | crates/ui-egui/src/menu_catalog.rs:242 · def crates/engine-vector/src/cmd/trap_cmds.rs:50 |
| ——— | ——— | | | | | |
| **Análise ▸** | **Analysis ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Definir escala de medida… | Set Measurement Scale… |  | `image.analysis.setMeasurementScale` | documento aberto | abre diálogo; `{"preset":"default\|custom"="custom","pixelLength":px,"logicalLength":number,"units":str (e.g. "mm")} (no p…` | crates/ui-egui/src/menu_catalog.rs:244 · def crates/engine-core/src/cmd/analysis_cmds.rs:1357 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ **Selecionar pontos de dados ▸** | **Select Data Points ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Personalizado… | Custom… |  | `image.analysis.selectDataPoints` | sempre | abre diálogo; `{"selection":[keys]\|{key:bool}?,"ruler":[keys]\|{key:bool}?,"count":[keys]\|{key:bool}?,"reset":bool=false…` | crates/ui-egui/src/menu_catalog.rs:245 · def crates/engine-core/src/cmd/analysis_cmds.rs:1366 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Registrar medidas | Record Measurements |  | `image.analysis.recordMeasurements` | documento aberto | `{"source":"auto\|selection\|ruler\|count"="auto"} → appended Measurement Log rows (selection: summary + one…` | crates/ui-egui/src/menu_catalog.rs:247 · def crates/engine-core/src/cmd/analysis_cmds.rs:1375 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ferramenta Régua | Ruler Tool |  | `image.analysis.rulerTool` | documento aberto | `{"start":[x,y],"end":[x,y],"protractor":[x,y]\|null?,"clear":bool=false} (no params: read) → X/Y/W/H/angle/…` | crates/ui-egui/src/menu_catalog.rs:249 · def crates/engine-core/src/cmd/analysis_cmds.rs:1384 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ferramenta Contagem | Count Tool |  | `image.analysis.countTool` | documento aberto | `{} → count groups and markers (edit with count.*)` | crates/ui-egui/src/menu_catalog.rs:250 · def crates/engine-core/src/cmd/analysis_cmds.rs:1393 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Inserir marcador de escala… | Place Scale Marker… |  | `image.analysis.placeScaleMarker` | documento aberto | abre diálogo; `{"length":logical units=nice ≈ width/5,"font":str?,"fontSize":pt=12,"displayText":bool=true,"textPosition":…` | crates/ui-egui/src/menu_catalog.rs:252 · def crates/engine-core/src/cmd/analysis_cmds.rs:1402 |

### Camada† — Layer

| pt-BR | English | macOS | Comando | Habilitado quando | Efeito | Fonte |
|---|---|---|---|---|---|---|
| **Novo† ▸** | **New ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Camada… | Layer… | ⇧⌘N | `layer.new.layer` | documento aberto | abre diálogo; `{"name":str?,"clipToPrevious":bool=false (Use Previous Layer to Create Clipping Mask; inside a clip group t…` | crates/ui-egui/src/menu_catalog.rs:253 · def crates/engine-core/src/cmd/table/model/layer_menu.rs:21 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Camada a partir do plano de fundo… | Layer from Background… |  | `layer.new.layerFromBackground` | `has_background` | abre diálogo; `{"ifPresent":bool=false (true: a document without a Background is left as it is, as a Photoshop action's st…` | crates/ui-egui/src/menu_catalog.rs:254 · def crates/engine-core/src/cmd/extra_cmds.rs:1047 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Plano de fundo a partir da camada | Background from Layer |  | `layer.new.backgroundFromLayer` | `can_convert` | `{"layer":id?} (the active layer by default; transparent pixels take the background colour and the layer dro…` | crates/ui-egui/src/menu_catalog.rs:255 · def crates/engine-core/src/cmd/background_cmds.rs:116 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Grupo… | Group… |  | `layer.new.group` | documento aberto | abre diálogo; `{"name":text?,"color":"none\|red\|orange\|yellow\|green\|seafoam\|blue\|indigo\|magenta\|fuchsia\|violet\|g…` | crates/ui-egui/src/menu_catalog.rs:256 · def crates/engine-core/src/cmd/table/model/layer_menu.rs:30 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Grupo a partir de camadas… | Group from Layers… |  | `layer.new.groupFromLayers` | `can_group_from_layers` | abre diálogo; `{"layer":id?,"name":text?,"color":"none\|red\|orange\|yellow\|green\|seafoam\|blue\|indigo\|magenta\|fuchsi…` | crates/ui-egui/src/menu_catalog.rs:257 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:156 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Prancheta… | Artboard… |  | `layer.new.artboard` | documento aberto | abre diálogo; `{"rect":[x,y,w,h]? \| "x","y","width","height"? (default: canvas size, right of the last board),"preset":"i…` | crates/ui-egui/src/menu_catalog.rs:259 · def crates/engine-core/src/cmd/artboard_cmds.rs:1446 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Prancheta a partir de grupo | Artboard from Group |  | `layer.new.artboardFromGroup` | `has_plain_group` | `{"layer":id? (a top-level group; default active),"background":…?,"color":[r,g,b]\|"#rrggbb"?,"preset":str? …` | crates/ui-egui/src/menu_catalog.rs:260 · def crates/engine-core/src/cmd/artboard_cmds.rs:1454 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Prancheta a partir de camadas… | Artboard from Layers… |  | `layer.new.artboardFromLayers` | `has_free_layers` | abre diálogo; `{"name":text,"background":"white\|black\|transparent\|custom"="white","color":color,"width":px=0,"height":p…` | crates/ui-egui/src/menu_catalog.rs:261 · def crates/engine-core/src/cmd/artboard_cmds.rs:1462 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Quadro a partir de camadas | Frame from Layers |  | `layer.new.frameFromLayers` | camada ativa | `{"layer":id?,"name":str?}` | crates/ui-egui/src/menu_catalog.rs:262 · def crates/engine-core/src/cmd/frame_cmds.rs:403 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Camada via cópia | Layer Via Copy | ⌘J | `layer.new.layerViaCopy` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:264 · def crates/engine-core/src/cmd/edit_cmds.rs:1265 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Camada via recorte | Layer Via Cut | ⇧⌘J | `layer.new.layerViaCut` | `can_layer_via_cut` | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:265 · def crates/engine-core/src/cmd/edit_cmds.rs:1266 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Nova camada de texto | New Type Layer |  | `type.create` | documento aberto | `{"x":px,"y":px (baseline anchor of point text),"text":str,"box":[x,y,w,h]? (paragraph text),"name":str?,"al…` | crates/engine-core/src/cmd/type_cmds.rs:1043 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Nova camada de forma | New Shape Layer |  | `shape.create` | documento aberto | sem parâmetros | crates/engine-core/src/cmd/vector_cmds.rs:104 |
| Copy CSS∅ | Copy CSS |  | `layer.copyCSS` | regra do motor (ver def) | `{"layer":id?} (no layer: the selected layers) → {"css": text, "layers": [id…]}; the app puts the text on th…` | crates/ui-egui/src/menu_catalog.rs:266 · def crates/engine-vector/src/cmd/layer_css_cmds.rs:363 |
| Duplicar camada… | Duplicate Layer… |  | `layer.duplicate` | camada ativa | abre diálogo; `{"layer":id?,"inPlace":bool=false (artboards: keep the copy on the original instead of beside it),"name":st…` | crates/ui-egui/src/menu_catalog.rs:267 · def crates/engine-core/src/cmd/table/model/layer_menu.rs:68 |
| **Excluir† ▸** | **Delete ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Camada† | Layer |  | `layer.delete` | camada ativa | `{"layer":id?} (no layer: every selected layer)` | crates/ui-egui/src/menu_catalog.rs:268 · def crates/engine-core/src/cmd/table/model/layer_menu.rs:129 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Camadas ocultas | Hidden Layers |  | `layer.delete.hiddenLayers` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:269 · def crates/engine-core/src/cmd/extra_cmds.rs:1197 |
| ——— | ——— | | | | | |
| Exportação rápida como PNG | Quick Export as PNG | ⇧⌘' | `layer.quickExportAsPng` | camada ativa | `{"layer":id?,"path":text}` | crates/ui-egui/src/menu_catalog.rs:271 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1140 |
| Exportar como… | Export As… | ⌥⇧⌘' | `layer.exportAs` | camada ativa | abre diálogo; sem parâmetros | crates/ui-egui/src/menu_catalog.rs:272 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1146 |
| ——— | ——— | | | | | |
| Renomear camada… | Rename Layer… |  | `layer.renameLayer` | camada ativa | abre diálogo; `{"layer":id?,"name":str}` | crates/ui-egui/src/menu_catalog.rs:274 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:174 |
| **Estilo de camada ▸** | **Layer Style ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Opções de mesclagem… | Blending Options… |  | `layer.layerStyle.blendingOptions` | camada ativa | abre diálogo; `{"layer":id?,"blend":"normal\|multiply\|…"?,"opacity":0..100?,"fillOpacity":0..100?,"blendIf":{"channel":"g…` | crates/ui-egui/src/menu_catalog.rs:275 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1105 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Chanfro e entalhe… | Bevel & Emboss… |  | `layer.layerStyle.bevelEmboss` | camada ativa | abre diálogo; `{"style":"inner\|outer\|emboss\|pillow\|stroke","technique":"smooth\|chiselHard\|chiselSoft","contour":bool…` | crates/ui-egui/src/menu_catalog.rs:276 · def crates/engine-core/src/layer_style.rs:1247 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Traçado… | Stroke… |  | `layer.layerStyle.stroke` | camada ativa | abre diálogo; `{"size":px=1,"position":"inside\|outside\|center","color":"#rrggbb","from":"#rrggbb","to":"#rrggbb","method…` | crates/ui-egui/src/menu_catalog.rs:277 · def crates/engine-core/src/layer_style.rs:1231 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Sombra interna… | Inner Shadow… |  | `layer.layerStyle.innerShadow` | camada ativa | abre diálogo; `{"color":"#rrggbb","opacity":0..100=75,"blend":str,"angle":-360..360 (clamped, then wrapped into -180..180:…` | crates/ui-egui/src/menu_catalog.rs:278 · def crates/engine-core/src/layer_style.rs:1216 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Brilho interno… | Inner Glow… |  | `layer.layerStyle.innerGlow` | camada ativa | abre diálogo; `{"color":"#rrggbb","opacity":0..100=75,"blend":str="screen","technique":"softer\|precise","source":"edge\|c…` | crates/ui-egui/src/menu_catalog.rs:279 · def crates/engine-core/src/layer_style.rs:1226 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Acetinado… | Satin… |  | `layer.layerStyle.satin` | camada ativa | abre diálogo; `{"color":"#rrggbb","opacity":0..100=50,"blend":str,"angle":deg,"distance":px,"size":px,"contour":name\|curv…` | crates/ui-egui/src/menu_catalog.rs:280 · def crates/engine-core/src/layer_style.rs:1252 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Sobreposição de cores… | Color Overlay… |  | `layer.layerStyle.colorOverlay` | camada ativa | abre diálogo; `{"color":"#rrggbb","opacity":0..100=100,"blend":str,"add":bool}` | crates/ui-egui/src/menu_catalog.rs:281 · def crates/engine-core/src/layer_style.rs:1236 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Sobreposição de degradê… | Gradient Overlay… |  | `layer.layerStyle.gradientOverlay` | camada ativa | abre diálogo; `{"from":"#rrggbb","to":"#rrggbb","stops":[[0..1,"#rrggbb"],.]? (2..256 source stops),"opacityStops":[[0..1,…` | crates/ui-egui/src/menu_catalog.rs:282 · def crates/engine-core/src/layer_style.rs:1237 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Sobreposição de padrão… | Pattern Overlay… |  | `layer.layerStyle.patternOverlay` | camada ativa | abre diálogo; `{"pattern":id\|name?=first library pattern,"opacity":0..100=100,"blend":str,"scale":1..1000=100,"angle":deg…` | crates/ui-egui/src/menu_catalog.rs:283 · def crates/engine-core/src/layer_style.rs:1242 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Brilho externo… | Outer Glow… |  | `layer.layerStyle.outerGlow` | camada ativa | abre diálogo; `{"color":"#rrggbb","opacity":0..100=75,"blend":str="screen","technique":"softer\|precise","spread":0..100,"…` | crates/ui-egui/src/menu_catalog.rs:284 · def crates/engine-core/src/layer_style.rs:1221 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Sombra projetada…† | Drop Shadow… |  | `layer.layerStyle.dropShadow` | camada ativa | abre diálogo; `{"color":"#rrggbb","opacity":0..100=75,"blend":str="multiply","angle":deg=120,"useGlobalLight":bool,"distan…` | crates/ui-egui/src/menu_catalog.rs:285 · def crates/engine-core/src/layer_style.rs:1211 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Copiar estilo de camada | Copy Layer Style |  | `layer.layerStyle.copyLayerStyle` | camada ativa | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:287 · def crates/engine-core/src/cmd/extra_cmds.rs:1055 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Colar estilo de camada | Paste Layer Style |  | `layer.layerStyle.pasteLayerStyle` | regra do motor (ver def) | `{"layer":id?,"allowGroups":bool=true} (no layer: every selected layer but the Background; false skips group…` | crates/ui-egui/src/menu_catalog.rs:288 · def crates/engine-core/src/cmd/extra_cmds.rs:1072 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Limpar estilo de camada | Clear Layer Style |  | `layer.layerStyle.clear` | camada ativa | `{"layer":id? (no layer: every selected layer that has a style),"effect":index? (only that effect of "layer"…` | crates/ui-egui/src/menu_catalog.rs:289 · def crates/engine-core/src/layer_style.rs:1287 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Luz global… | Global Light… |  | `layer.layerStyle.globalLight` | `global_light_enabled` | abre diálogo; `{"angle":-360..360=120,"altitude":0..90=30}` | crates/ui-egui/src/menu_catalog.rs:291 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1113 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Criar camada | Create Layer |  | `layer.layerStyle.createLayer` | `has_effects` | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:292 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1120 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ocultar todos os efeitos | Hide All Effects |  | `layer.layerStyle.hideAllEffects` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:293 · def crates/engine-core/src/cmd/extra_cmds.rs:1140 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Dimensionar efeitos… | Scale Effects… |  | `layer.layerStyle.scaleEffects` | `has_effects` | abre diálogo; `{"scale":1..1000=100}` | crates/ui-egui/src/menu_catalog.rs:294 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1121 |
| **Filtro inteligente ▸** | **Smart Filter ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Desativar filtros inteligentes | Disable Smart Filters |  | `layer.smartFilter.disableSmartFilters` | `has_smart_filters` | `{"layer":id?,"enabled":bool? (default: toggle)}` | crates/ui-egui/src/menu_catalog.rs:295 · def crates/engine-core/src/cmd/smart_cmds.rs:344 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Excluir máscara de filtro | Delete Filter Mask |  | `layer.smartFilter.deleteFilterMask` | `has_filter_mask` | `{"layer":id?,"ifPresent":bool=false (true: a smart object without a filter mask is left as it is, as a Phot…` | crates/ui-egui/src/menu_catalog.rs:297 · def crates/engine-core/src/cmd/smart_cmds.rs:357 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Desativar máscara de filtro | Disable Filter Mask |  | `layer.smartFilter.disableFilterMask` | `has_filter_mask` | `{"layer":id?,"enabled":bool? (default: toggle)}` | crates/ui-egui/src/menu_catalog.rs:298 · def crates/engine-core/src/cmd/smart_cmds.rs:376 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Opções de mesclagem… | Blending Options… |  | `layer.smartFilter.blendingOptions` | `has_smart_filters` | abre diálogo; `{"layer":id?,"index":u32? (0 = bottom; default top),"blend":str?,"opacity":0..1?}` | crates/ui-egui/src/menu_catalog.rs:299 · def crates/engine-core/src/cmd/smart_cmds.rs:391 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Limpar filtros inteligentes | Clear Smart Filters |  | `layer.smartFilter.clearSmartFilters` | `has_smart_filters` | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:301 · def crates/engine-core/src/cmd/smart_cmds.rs:398 |
| ——— | ——— | | | | | |
| **Nova camada de preenchimento ▸** | **New Fill Layer ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Cor sólida… | Solid Color… |  | `layer.newFillLayer.solidColor` | documento aberto | abre diálogo; `{"color":"#rrggbb"=foreground,"cmyk":[c,m,y,k]? (inks 0..1 the colour was picked as: a CMYK document's fill…` | crates/ui-egui/src/menu_catalog.rs:303 · def crates/engine-core/src/cmd/table/model/layer_menu.rs:321 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Degradê… | Gradient… |  | `layer.newFillLayer.gradient` | documento aberto | abre diálogo; `{"from":"#rrggbb","to":"#rrggbb","angle":deg=90,"style":"linear\|radial\|angle\|reflected\|diamond","revers…` | crates/ui-egui/src/menu_catalog.rs:304 · def crates/engine-core/src/cmd/table/store/layer_menu.rs:5 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Padrão… | Pattern… |  | `layer.newFillLayer.pattern` | documento aberto | abre diálogo; `{"pattern":id\|name?=first library pattern,"patternName":name? (then `pattern` is an id; the name is used w…` | crates/ui-egui/src/menu_catalog.rs:305 · def crates/engine-core/src/cmd/pattern_cmds.rs:521 |
| **Nova camada de ajuste ▸** | **New Adjustment Layer ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Brilho/contraste… | Brightness/Contrast… |  | `layer.newAdjustmentLayer.brightnessContrast` | documento aberto | abre diálogo; `{"brightness":-150..150=0,"contrast":-50..100=0,"legacy":bool=false}` | crates/ui-egui/src/menu_catalog.rs:306 · def crates/engine-core/src/cmd/table/image/adjustments.rs:10 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Níveis…† | Levels… |  | `layer.newAdjustmentLayer.levels` | documento aberto | abre diálogo; `{"inBlack":0..253=0,"gamma":0.01..9.99=1,"inWhite":2..255=255,"outBlack":0..255=0,"outWhite":0..255=255,"re…` | crates/ui-egui/src/menu_catalog.rs:307 · def crates/engine-core/src/cmd/table/image/adjustments.rs:11 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Curvas…† | Curves… |  | `layer.newAdjustmentLayer.curves` | documento aberto | abre diálogo; `{"points":json,"red":json,"green":json,"blue":json,"pencil":bool=false,"smooth":0..10=0,"eyedropper":json} …` | crates/ui-egui/src/menu_catalog.rs:308 · def crates/engine-core/src/cmd/table/image/adjustments.rs:16 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Exposição… | Exposure… |  | `layer.newAdjustmentLayer.exposure` | documento aberto | abre diálogo; `{"exposure":-20..20=0,"offset":-0.5..0.5=0,"gamma":0.01..9.99=1}` | crates/ui-egui/src/menu_catalog.rs:309 · def crates/engine-core/src/cmd/table/image/adjustments.rs:21 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Vibração… | Vibrance… |  | `layer.newAdjustmentLayer.vibrance` | documento aberto | abre diálogo; `{"vibrance":-100..100=0,"saturation":-100..100=0}` | crates/ui-egui/src/menu_catalog.rs:310 · def crates/engine-core/src/cmd/table/image/adjustments.rs:22 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Matiz/saturação… | Hue/Saturation… |  | `layer.newAdjustmentLayer.hueSaturation` | documento aberto | abre diálogo; `{"hue":-180..180=0,"saturation":-100..100=0,"lightness":-100..100=0,"colorize":bool=false,"reds":json,"yell…` | crates/ui-egui/src/menu_catalog.rs:311 · def crates/engine-core/src/cmd/table/image/adjustments.rs:23 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Equilíbrio de cores… | Color Balance… |  | `layer.newAdjustmentLayer.colorBalance` | documento aberto | abre diálogo; `{"shadows":json,"midtones":json,"highlights":json,"preserveLuminosity":bool=true} (each tone [cyan-red, mag…` | crates/ui-egui/src/menu_catalog.rs:312 · def crates/engine-core/src/cmd/table/image/adjustments.rs:28 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Preto e branco… | Black & White… |  | `layer.newAdjustmentLayer.blackWhite` | documento aberto | abre diálogo; `{"reds":-200..300=40,"yellows":-200..300=60,"greens":-200..300=40,"cyans":-200..300=60,"blues":-200..300=20…` | crates/ui-egui/src/menu_catalog.rs:313 · def crates/engine-core/src/cmd/table/image/adjustments.rs:33 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Filtro de fotos… | Photo Filter… |  | `layer.newAdjustmentLayer.photoFilter` | documento aberto | abre diálogo; `{"filter":"warming85\|warmingLBA\|warming81\|cooling80\|coolingLBB\|cooling82\|red\|orange\|yellow\|green\|…` | crates/ui-egui/src/menu_catalog.rs:314 · def crates/engine-core/src/cmd/table/image/adjustments.rs:38 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Misturador de canais… | Channel Mixer… |  | `layer.newAdjustmentLayer.channelMixer` | documento aberto | abre diálogo; `{"red":json,"green":json,"blue":json,"cyan":json,"magenta":json,"yellow":json,"black":json,"gray":json,"mon…` | crates/ui-egui/src/menu_catalog.rs:315 · def crates/engine-core/src/cmd/table/image/adjustments.rs:43 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Pesquisa de cores… | Color Lookup… |  | `layer.newAdjustmentLayer.colorLookup` | documento aberto | abre diálogo; `{"lut":"none\|warm\|cool\|tealOrange\|bleachBypass\|fadedFilm\|dayForNight\|monoContrast\|crossProcess"="no…` | crates/ui-egui/src/menu_catalog.rs:316 · def crates/engine-core/src/cmd/table/image/adjustments.rs:57 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Inverter… | Invert… |  | `layer.newAdjustmentLayer.invert` | documento aberto | abre diálogo; sem parâmetros | crates/ui-egui/src/menu_catalog.rs:318 · def crates/engine-core/src/cmd/table/image/adjustments.rs:48 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Posterizar… | Posterize… |  | `layer.newAdjustmentLayer.posterize` | documento aberto | abre diálogo; `{"levels":2..255=4}` | crates/ui-egui/src/menu_catalog.rs:319 · def crates/engine-core/src/cmd/table/image/adjustments.rs:49 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Limiar… | Threshold… |  | `layer.newAdjustmentLayer.threshold` | documento aberto | abre diálogo; `{"level":1..255=128}` | crates/ui-egui/src/menu_catalog.rs:320 · def crates/engine-core/src/cmd/table/image/adjustments.rs:50 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Mapa de degradê… | Gradient Map… |  | `layer.newAdjustmentLayer.gradientMap` | documento aberto | abre diálogo; `{"stops":json,"reverse":bool=false,"dither":bool=false} (stops [[location 0..1, "#rrggbb"], …], 2..64)` | crates/ui-egui/src/menu_catalog.rs:321 · def crates/engine-core/src/cmd/table/image/adjustments.rs:51 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Cor seletiva… | Selective Color… |  | `layer.newAdjustmentLayer.selectiveColor` | documento aberto | abre diálogo; `{"method":"relative\|absolute"?="relative","relative":bool? (false = absolute; method wins when both are se…` | crates/ui-egui/src/menu_catalog.rs:322 · def crates/engine-core/src/cmd/table/image/adjustments.rs:52 |
| Opções de conteúdo da camada… | Layer Content Options… |  | `layer.layerContentOptions` | `has_content_options` | abre diálogo; sem parâmetros | crates/ui-egui/src/menu_catalog.rs:323 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1130 |
| ——— | ——— | | | | | |
| **Máscara de camada ▸** | **Layer Mask ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Revelar tudo | Reveal All |  | `layer.layerMask.revealAll` | camada ativa | `{"layer":id?} (no layer: every selected layer that can take a mask)` | crates/ui-egui/src/menu_catalog.rs:325 · def crates/engine-core/src/cmd/table/model/layer_menu.rs:221 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ocultar tudo† | Hide All |  | `layer.layerMask.hideAll` | camada ativa | `{"layer":id?} (no layer: every selected layer that can take a mask)` | crates/ui-egui/src/menu_catalog.rs:326 · def crates/engine-core/src/cmd/table/model/layer_menu.rs:230 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Revelar seleção | Reveal Selection |  | `layer.layerMask.revealSelection` | há seleção | `{"layer":id?} (no layer: every selected layer that can take a mask)` | crates/ui-egui/src/menu_catalog.rs:328 · def crates/engine-core/src/cmd/table/model/layer_menu.rs:239 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ocultar seleção | Hide Selection |  | `layer.layerMask.hideSelection` | `has_selection_layer` | `{"layer":id?} (no layer: every selected layer that can take a mask)` | crates/ui-egui/src/menu_catalog.rs:329 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1065 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ A partir da transparência | From Transparency |  | `layer.layerMask.fromTransparency` | camada ativa de pixels | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:330 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1063 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Excluir† | Delete |  | `layer.layerMask.delete` | camada ativa | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:332 · def crates/engine-core/src/cmd/table/model/layer_menu.rs:255 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Aplicar† | Apply |  | `layer.layerMask.apply` | `has_raster_with_mask` | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:333 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1062 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ativar máscara de camada | Enable Layer Mask |  | `layer.layerMask.enabled` | camada ativa tem máscara | `{"layer":id?,"enabled":bool? (default: toggle)}` | crates/ui-egui/src/menu_catalog.rs:335 · def crates/engine-core/src/cmd/extra_cmds.rs:1143 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Vincular máscara de camada | Link Layer Mask |  | `layer.layerMask.linked` | camada ativa tem máscara | `{"layer":id?,"linked":bool? (default: toggle)}` | crates/ui-egui/src/menu_catalog.rs:336 · def crates/engine-core/src/cmd/extra_cmds.rs:1152 |
| Mascarar todos os objetos | Mask All Objects |  | `layer.maskAllObjects` | camada ativa | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:337 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1072 |
| **Máscara vetorial ▸** | **Vector Mask ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Revelar tudo | Reveal All |  | `layer.vectorMask.revealAll` | camada ativa | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:338 · def crates/engine-core/src/cmd/vector_cmds.rs:314 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ocultar tudo† | Hide All |  | `layer.vectorMask.hideAll` | camada ativa | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:339 · def crates/engine-core/src/cmd/vector_cmds.rs:319 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Demarcador atual | Current Path |  | `layer.vectorMask.currentPath` | camada ativa | `{"layer":id?,"name":str\|"work"="work","hide":bool=false (Hide All: the path inverted; the Layers panel's A…` | crates/ui-egui/src/menu_catalog.rs:340 · def crates/engine-core/src/cmd/vector_cmds.rs:325 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Excluir† | Delete |  | `layer.vectorMask.delete` | camada ativa | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:342 · def crates/engine-core/src/cmd/vector_cmds.rs:304 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ativar máscara vetorial | Enable Vector Mask |  | `layer.vectorMask.enabled` | camada ativa | `{"layer":id?,"enabled":bool? (default: toggle)}` | crates/ui-egui/src/menu_catalog.rs:344 · def crates/engine-core/src/cmd/vector_cmds.rs:332 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Vincular máscara vetorial | Link Vector Mask |  | `layer.vectorMask.linked` | camada ativa | `{"layer":id?,"linked":bool? (default: toggle)}` | crates/ui-egui/src/menu_catalog.rs:345 · def crates/engine-core/src/cmd/vector_cmds.rs:335 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Adicionar máscara vetorial | Add Vector Mask |  | `layer.vectorMask.add` | camada ativa | `{"layer":id?,"path":{…}? \| "name":str\|"work"? (copy a document path),"hide":bool=false (Hide All = invert…` | crates/engine-core/src/cmd/vector_cmds.rs:279 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Máscara vetorial a partir do demarcador atual | Vector Mask from Current Path |  | `layer.vectorMask.fromPath` | camada ativa | `{"layer":id?,"name":str\|"work"="work"}` | crates/engine-core/src/cmd/vector_cmds.rs:287 |
| Criar máscara de corte | Create Clipping Mask | ⌥⌘G | `layer.createClippingMask` | camada ativa | `{"layer":id?} (no layer: every selected layer but the lowest clips to the layer below it)` | crates/ui-egui/src/menu_catalog.rs:346 · def crates/engine-core/src/cmd/table/model/layer_menu.rs:197 |
| ——— | ——— | | | | | |
| **Objetos inteligentes ▸** | **Smart Objects ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Converter em objeto inteligente | Convert to Smart Object |  | `layer.smartObjects.convertToSmartObject` | `convertible_to_smart` | `{"layer":id?} (default: combine selected layers)` | crates/ui-egui/src/menu_catalog.rs:348 · def crates/engine-core/src/cmd/smart_cmds.rs:234 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Novo objeto inteligente via cópia | New Smart Object via Copy |  | `layer.smartObjects.newSmartObjectViaCopy` | camada ativa é objeto inteligente | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:349 · def crates/engine-core/src/cmd/smart_cmds.rs:249 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Mostrar no Finder† | Reveal in Finder |  | `layer.smartObjects.revealInFinder` | `reveal_in_finder` | `{"dryRun":bool=false}` | crates/ui-egui/src/menu_catalog.rs:351 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1097 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Atualizar conteúdo modificado | Update Modified Content |  | `layer.smartObjects.updateModifiedContent` | `has_linked` | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:353 · def crates/engine-core/src/cmd/smart_cmds.rs:284 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Atualizar todo o conteúdo modificado | Update All Modified Content |  | `layer.smartObjects.updateAllModifiedContent` | regra do motor (ver def) | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:354 · def crates/engine-core/src/cmd/smart_cmds.rs:298 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Editar conteúdo | Edit Contents |  | `layer.smartObjects.editContents` | camada ativa é objeto inteligente | `{"layer":id?} → opens the contents as a new document; saving (layer.smartObjects.saveContents) or closing i…` | crates/ui-egui/src/menu_catalog.rs:356 · def crates/engine-core/src/cmd/smart_cmds.rs:252 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Redefinir transformação | Reset Transform |  | `layer.smartObjects.resetTransform` | `can_reset_transform` | `{"layer":id?} (the placement returns to 100 % of the current contents' own size with rotation, skew, Distor…` | crates/ui-egui/src/menu_catalog.rs:357 · def crates/engine-core/src/cmd/smart_cmds.rs:260 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Revincular ao arquivo… | Relink to File… |  | `layer.smartObjects.relinkToFile` | camada ativa é objeto inteligente | abre diálogo; `{"layer":id?,"path":str}` | crates/ui-egui/src/menu_catalog.rs:358 · def crates/engine-core/src/cmd/smart_cmds.rs:280 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Substituir conteúdo… | Replace Contents… |  | `layer.smartObjects.replaceContents` | camada ativa é objeto inteligente | abre diálogo; `{"layer":id?,"path":str}` | crates/ui-egui/src/menu_catalog.rs:359 · def crates/engine-core/src/cmd/smart_cmds.rs:271 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Exportar conteúdo… | Export Contents… |  | `layer.smartObjects.exportContents` | camada ativa é objeto inteligente | abre diálogo; `{"layer":id?,"path":str (another extension than the contents' own exports them in that format)}` | crates/ui-egui/src/menu_catalog.rs:360 · def crates/engine-core/src/cmd/smart_cmds.rs:273 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Incorporar vinculado | Embed Linked |  | `layer.smartObjects.convertToEmbedded` | `has_linked` | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:362 · def crates/engine-core/src/cmd/smart_cmds.rs:313 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Incorporar todos os vinculados | Embed All Linked |  | `layer.smartObjects.embedAllLinked` | `has_any_linked` | `{} (every linked smart object of the active document becomes embedded in one history step; a linked file th…` | crates/ui-egui/src/menu_catalog.rs:363 · def crates/engine-core/src/cmd/smart_cmds.rs:320 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Converter em vinculado… | Convert to Linked… |  | `layer.smartObjects.convertToLinked` | camada ativa é objeto inteligente | abre diálogo; `{"layer":id?,"path":str} (writes the contents there)` | crates/ui-egui/src/menu_catalog.rs:364 · def crates/engine-core/src/cmd/smart_cmds.rs:328 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Converter em camadas | Convert to Layers |  | `layer.smartObjects.convertToLayers` | camada ativa é objeto inteligente | `{"layer":id?} (contents unpacked at the placement: one layer, or a group named after the smart object; smar…` | crates/ui-egui/src/menu_catalog.rs:365 · def crates/engine-core/src/cmd/smart_cmds.rs:306 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ **Modo de pilha ▸** | **Stack Mode ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Entropia | Entropy |  | `layer.smartObjects.stackMode.entropy` | camada ativa é objeto inteligente | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:367 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1084 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Curtose | Kurtosis |  | `layer.smartObjects.stackMode.kurtosis` | camada ativa é objeto inteligente | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:368 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1085 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Máximo† | Maximum |  | `layer.smartObjects.stackMode.maximum` | camada ativa é objeto inteligente | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:369 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1086 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Média | Mean |  | `layer.smartObjects.stackMode.mean` | camada ativa é objeto inteligente | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:370 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1087 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Mediana† | Median |  | `layer.smartObjects.stackMode.median` | camada ativa é objeto inteligente | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:371 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1088 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Mínimo† | Minimum |  | `layer.smartObjects.stackMode.minimum` | camada ativa é objeto inteligente | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:372 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1089 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Intervalo† | Range |  | `layer.smartObjects.stackMode.range` | camada ativa é objeto inteligente | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:373 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1090 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Assimetria | Skewness |  | `layer.smartObjects.stackMode.skewness` | camada ativa é objeto inteligente | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:374 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1091 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Desvio padrão | Standard Deviation |  | `layer.smartObjects.stackMode.standardDeviation` | camada ativa é objeto inteligente | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:375 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1092 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Somatório | Summation |  | `layer.smartObjects.stackMode.summation` | camada ativa é objeto inteligente | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:376 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1093 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Variância | Variance |  | `layer.smartObjects.stackMode.variance` | camada ativa é objeto inteligente | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:377 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1094 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Nenhum† | None |  | `layer.smartObjects.stackMode.none` | camada ativa é objeto inteligente | `{"layer":id?}` | crates/engine-core/src/cmd/layer_menu_cmds.rs:1095 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Rasterizar† | Rasterize |  | `layer.smartObjects.rasterize` | camada ativa é objeto inteligente | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:379 · def crates/engine-core/src/cmd/smart_cmds.rs:250 |
| **Camadas de vídeo ▸** | **Video Layers ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Nova camada de vídeo em branco | New Blank Video Layer |  | `layer.videoLayers.newBlankVideoLayer` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:380 · def crates/engine-core/src/cmd/video_cmds.rs:863 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Nova camada de vídeo a partir de arquivo… | New Video Layer from File… |  | `layer.videoLayers.newVideoLayerFromFile` | documento aberto | abre diálogo; sem parâmetros | crates/ui-egui/src/menu_catalog.rs:381 · def crates/engine-core/src/cmd/video_cmds.rs:872 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Inserir quadro em branco | Insert Blank Frame |  | `layer.videoLayers.insertBlankFrame` | camada ativa é de vídeo | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:383 · def crates/engine-core/src/cmd/video_cmds.rs:864 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Duplicar quadro | Duplicate Frame |  | `layer.videoLayers.duplicateFrame` | camada ativa é de vídeo | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:384 · def crates/engine-core/src/cmd/video_cmds.rs:865 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Excluir quadro | Delete Frame |  | `layer.videoLayers.deleteFrame` | camada ativa é de vídeo | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:385 · def crates/engine-core/src/cmd/video_cmds.rs:866 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Substituir filmagem… | Replace Footage… |  | `layer.videoLayers.replaceFootage` | camada ativa é de vídeo | abre diálogo; sem parâmetros | crates/ui-egui/src/menu_catalog.rs:387 · def crates/engine-core/src/cmd/video_cmds.rs:873 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Interpretar filmagem… | Interpret Footage… |  | `layer.videoLayers.interpretFootage` | camada ativa é de vídeo | abre diálogo; sem parâmetros | crates/ui-egui/src/menu_catalog.rs:388 · def crates/engine-core/src/cmd/video_cmds.rs:874 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Mostrar vídeo alterado | Show Altered Video |  | `layer.videoLayers.showAlteredVideo` | camada ativa é de vídeo | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:390 · def crates/engine-core/src/cmd/video_cmds.rs:869 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Restaurar quadro | Restore Frame |  | `layer.videoLayers.restoreFrame` | camada ativa é de vídeo | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:392 · def crates/engine-core/src/cmd/video_cmds.rs:867 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Restaurar todos os quadros | Restore All Frames |  | `layer.videoLayers.restoreAllFrames` | camada ativa é de vídeo | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:393 · def crates/engine-core/src/cmd/video_cmds.rs:868 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Recarregar quadro | Reload Frame |  | `layer.videoLayers.reloadFrame` | camada ativa é de vídeo | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:394 · def crates/engine-core/src/cmd/video_cmds.rs:875 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Rasterizar† | Rasterize |  | `layer.videoLayers.rasterize` | camada ativa é de vídeo | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:396 · def crates/engine-core/src/cmd/video_cmds.rs:870 |
| **Rasterizar† ▸** | **Rasterize ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Tipo† | Type |  | `layer.rasterize.type` | camada ativa | `{"layer":id?} (no layer: every selected layer it applies to)` | crates/ui-egui/src/menu_catalog.rs:397 · def crates/engine-core/src/cmd/extra_cmds.rs:1171 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Forma† | Shape |  | `layer.rasterize.shape` | camada ativa | `{"layer":id?} (no layer: every selected shape layer)` | crates/ui-egui/src/menu_catalog.rs:398 · def crates/engine-core/src/cmd/vector_cmds.rs:339 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Conteúdo do preenchimento | Fill Content |  | `layer.rasterize.fillContent` | camada ativa | `{"layer":id?} (no layer: every selected layer it applies to)` | crates/ui-egui/src/menu_catalog.rs:399 · def crates/engine-core/src/cmd/extra_cmds.rs:1180 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Máscara vetorial | Vector Mask |  | `layer.rasterize.vectorMask` | camada ativa | `{"layer":id?} (multiplied into the layer mask)` | crates/ui-egui/src/menu_catalog.rs:400 · def crates/engine-core/src/cmd/vector_cmds.rs:306 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Objeto inteligente | Smart Object |  | `layer.rasterize.smartObject` | camada ativa | `{"layer":id?} (no layer: every selected layer it applies to)` | crates/ui-egui/src/menu_catalog.rs:401 · def crates/engine-core/src/cmd/extra_cmds.rs:1189 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Vídeo† | Video |  | `layer.rasterize.video` | camada ativa é de vídeo | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:402 · def crates/engine-core/src/cmd/video_cmds.rs:871 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Estilo de camada | Layer Style |  | `layer.rasterize.layerStyle` | regra do motor (ver def) | `{"layer":id?} (no layer: every selected layer with effects; bakes the effects, fill opacity and masks into …` | crates/ui-egui/src/menu_catalog.rs:403 · def crates/engine-vector/src/cmd/rasterize_style_cmds.rs:138 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Camada† | Layer |  | `layer.rasterize.layer` | camada ativa | `{"layer":id?} (no layer: every selected layer it applies to)` | crates/ui-egui/src/menu_catalog.rs:405 · def crates/engine-core/src/cmd/extra_cmds.rs:1161 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Todas as camadas | All Layers |  | `layer.rasterize.allLayers` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:406 · def crates/engine-core/src/cmd/extra_cmds.rs:1169 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Rasterizar texto | Rasterize Type |  | `type.rasterize` | documento aberto | `{"layer":id?}` | crates/engine-core/src/cmd/type_cmds.rs:1238 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Rasterizar forma | Rasterize Shape |  | `shape.rasterize` | camada ativa | `{"layer":id?}` | crates/engine-core/src/cmd/vector_cmds.rs:136 |
| ——— | ——— | | | | | |
| Nova fatia baseada em camada | New Layer Based Slice |  | `layer.newLayerBasedSlice` | `has_layer_for_slice` | `{"layer":id?,"name":str?,"url":str?,"alt":str?} (follows the layer's bounds with effects) → {slice, rect}` | crates/ui-egui/src/menu_catalog.rs:408 · def crates/engine-core/src/cmd/slice_cmds.rs:633 |
| ——— | ——— | | | | | |
| Agrupar camadas | Group Layers | ⌘G | `layer.groupLayers` | camada ativa | `{"layer":id?,"name":text?,"color":"none\|red\|orange\|yellow\|green\|seafoam\|blue\|indigo\|magenta\|fuchsi…` | crates/ui-egui/src/menu_catalog.rs:410 · def crates/engine-core/src/cmd/table/model/layer_menu.rs:54 |
| Desagrupar camadas | Ungroup Layers | ⇧⌘G | `layer.ungroupLayers` | `ungroup` | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:411 · def crates/engine-core/src/cmd/extra_cmds.rs:1205 |
| Ocultar camadas | Hide Layers | ⌘, | `layer.hideLayers` | camada ativa | `{"layer":id?} (shows them instead when every targeted layer is already hidden, so ⌘, toggles)` | crates/ui-egui/src/menu_catalog.rs:412 · def crates/engine-core/src/cmd/extra_cmds.rs:1217 |
| ——— | ——— | | | | | |
| **Organizar† ▸** | **Arrange ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Trazer para a frente† | Bring to Front | ⇧⌘] | `layer.arrange.bringToFront` | regra da UI (`menus/state.rs:19`) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:414 · def crates/engine-core/src/cmd/table/model/layer_menu.rs:185 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Avançar | Bring Forward | ⌘] | `layer.arrange.bringForward` | regra da UI (`menus/state.rs:19`) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:415 · def crates/engine-core/src/cmd/table/model/layer_menu.rs:173 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Recuar | Send Backward | ⌘[ | `layer.arrange.sendBackward` | regra da UI (`menus/state.rs:19`) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:416 · def crates/engine-core/src/cmd/table/model/layer_menu.rs:179 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Enviar para trás† | Send to Back | ⇧⌘[ | `layer.arrange.sendToBack` | regra da UI (`menus/state.rs:19`) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:417 · def crates/engine-core/src/cmd/table/model/layer_menu.rs:191 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Inverter† | Reverse |  | `layer.arrange.reverse` | `two_plus` | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:419 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:164 |
| **Combinar formas ▸** | **Combine Shapes ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Unir formas | Unite Shapes |  | `layer.combineShapes.unite` | camada ativa | `<COMBINE_PARAMS>` | crates/ui-egui/src/menu_catalog.rs:420 · def crates/engine-core/src/cmd/vector_cmds.rs:344 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Subtrair forma frontal | Subtract Front Shape |  | `layer.combineShapes.subtractFrontShape` | camada ativa | `<COMBINE_PARAMS>` | crates/ui-egui/src/menu_catalog.rs:421 · def crates/engine-core/src/cmd/vector_cmds.rs:345 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Unir formas na sobreposição | Unite Shapes at Overlap |  | `layer.combineShapes.intersectShapeAreas` | camada ativa | `<COMBINE_PARAMS>` | crates/ui-egui/src/menu_catalog.rs:422 · def crates/engine-core/src/cmd/vector_cmds.rs:351 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Subtrair formas na sobreposição | Subtract Shapes at Overlap |  | `layer.combineShapes.excludeOverlappingShapes` | camada ativa | `<COMBINE_PARAMS>` | crates/ui-egui/src/menu_catalog.rs:423 · def crates/engine-core/src/cmd/vector_cmds.rs:357 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Mesclar componentes de formas | Merge Shape Components |  | `layer.combineShapes.mergeShapeComponents` | camada ativa | `{"layer":id?,"tolerance":px=0.1} (bakes the path operations into plain combined outlines, traced from the e…` | crates/ui-egui/src/menu_catalog.rs:425 · def crates/engine-core/src/cmd/vector_cmds.rs:361 |
| **Alinhar† ▸** | **Align ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Bordas superiores | Top Edges |  | `layer.align.topEdges` | `can_align` | `<ALIGN>` | crates/ui-egui/src/menu_catalog.rs:426 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:114 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Centros verticais | Vertical Centers |  | `layer.align.verticalCenters` | `can_align` | `<ALIGN>` | crates/ui-egui/src/menu_catalog.rs:427 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:115 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Bordas inferiores | Bottom Edges |  | `layer.align.bottomEdges` | `can_align` | `<ALIGN>` | crates/ui-egui/src/menu_catalog.rs:428 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:116 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Bordas esquerdas | Left Edges |  | `layer.align.leftEdges` | `can_align` | `<ALIGN>` | crates/ui-egui/src/menu_catalog.rs:430 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:117 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Centros horizontais | Horizontal Centers |  | `layer.align.horizontalCenters` | `can_align` | `<ALIGN>` | crates/ui-egui/src/menu_catalog.rs:431 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:118 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Bordas direitas | Right Edges |  | `layer.align.rightEdges` | `can_align` | `<ALIGN>` | crates/ui-egui/src/menu_catalog.rs:432 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:119 |
| **Distribuir† ▸** | **Distribute ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Bordas superiores | Top Edges |  | `layer.distribute.topEdges` | ≥ 3 camadas selecionadas | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:433 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:120 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Centros verticais | Vertical Centers |  | `layer.distribute.verticalCenters` | ≥ 3 camadas selecionadas | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:434 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:121 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Bordas inferiores | Bottom Edges |  | `layer.distribute.bottomEdges` | ≥ 3 camadas selecionadas | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:435 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:125 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Bordas esquerdas | Left Edges |  | `layer.distribute.leftEdges` | ≥ 3 camadas selecionadas | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:437 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:126 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Centros horizontais | Horizontal Centers |  | `layer.distribute.horizontalCenters` | ≥ 3 camadas selecionadas | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:438 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:127 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Bordas direitas | Right Edges |  | `layer.distribute.rightEdges` | ≥ 3 camadas selecionadas | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:439 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:131 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Horizontalmente† | Horizontally |  | `layer.distribute.horizontally` | ≥ 3 camadas selecionadas | `{} (equal horizontal gaps)` | crates/ui-egui/src/menu_catalog.rs:441 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:133 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Verticalmente† | Vertically |  | `layer.distribute.vertically` | ≥ 3 camadas selecionadas | `{} (equal vertical gaps)` | crates/ui-egui/src/menu_catalog.rs:442 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:141 |
| ——— | ——— | | | | | |
| Bloquear camadas… | Lock Layers… | ⌘/ | `layer.lockLayers` | camada ativa | abre diálogo; `{"transparency":bool?,"pixels":bool?,"position":bool?,"artboard":bool?,"all":bool?} (none given: toggle loc…` | crates/ui-egui/src/menu_catalog.rs:444 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:166 |
| ——— | ——— | | | | | |
| Vincular camadas | Link Layers |  | `layer.linkLayers` | `can_link` | `{"linked":bool?} (omitted: toggle; explicit true links, false unlinks)` | crates/ui-egui/src/menu_catalog.rs:446 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:146 |
| Selecionar camadas vinculadas | Select Linked Layers |  | `layer.selectLinkedLayers` | `has_linked` | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:447 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:113 |
| ——— | ——— | | | | | |
| Mesclar camadas | Merge Layers | ⌘E | `layer.mergeLayers` | camada ativa | `{} (one layer selected: Merge Down)` | crates/ui-egui/src/menu_catalog.rs:449 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:154 |
| Mesclar visíveis | Merge Visible | ⇧⌘E | `layer.mergeVisible` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:450 · def crates/engine-core/src/cmd/edit_cmds.rs:1267 |
| Achatar imagem | Flatten Image |  | `layer.flattenImage` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:451 · def crates/engine-core/src/cmd/table/model/layer_menu.rs:303 |
| ——— | ——— | | | | | |
| **Halo ▸** | **Matting ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Descontaminar cores… | Color Decontaminate… |  | `layer.matting.colorDecontaminate` | camada ativa de pixels | abre diálogo; `{"amount":0..100=100,"radius":1..100=4}` | crates/ui-egui/src/menu_catalog.rs:453 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1077 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Remover franja… | Defringe… |  | `layer.matting.defringe` | camada ativa de pixels | abre diálogo; `{"width":1..200=1}` | crates/ui-egui/src/menu_catalog.rs:454 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1073 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Remover halo preto | Remove Black Matte |  | `layer.matting.removeBlackMatte` | camada ativa de pixels | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:455 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1074 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Remover halo branco | Remove White Matte |  | `layer.matting.removeWhiteMatte` | camada ativa de pixels | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:456 · def crates/engine-core/src/cmd/layer_menu_cmds.rs:1075 |
| Mesclar para baixo | Merge Down |  | `layer.mergeDown` | camada ativa | `{"layer":id?}` | crates/engine-core/src/cmd/table/model/layer_menu.rs:276 |
| Mesclar grupo | Merge Group |  | `layer.mergeGroup` | camada ativa | `{"layer":id?}` | crates/engine-core/src/cmd/table/model/layer_menu.rs:296 |

### Tipo† — Type

| pt-BR | English | macOS | Comando | Habilitado quando | Efeito | Fonte |
|---|---|---|---|---|---|---|
| **Painéis† ▸** | **Panels ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Painel Caractere | Character Panel |  | `type.panels.character` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:457 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Painel Parágrafo | Paragraph Panel |  | `type.panels.paragraph` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:458 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Painel Glifos | Glyphs Panel |  | `type.panels.glyphs` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:459 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Painel Estilos de caractere | Character Styles Panel |  | `type.panels.characterStyles` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:460 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Painel Estilos de parágrafo | Paragraph Styles Panel |  | `type.panels.paragraphStyles` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:461 |
| ——— | ——— | | | | | |
| **Suavização de serrilhado ▸** | **Anti-Alias ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Nenhum† | None |  | `type.antiAlias.none` | há texto alvo de formatação | `<FP>` | crates/ui-egui/src/menu_catalog.rs:463 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1015 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Nítido | Sharp |  | `type.antiAlias.sharp` | há texto alvo de formatação | `<FP>` | crates/ui-egui/src/menu_catalog.rs:464 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1016 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Definido | Crisp |  | `type.antiAlias.crisp` | há texto alvo de formatação | `<FP>` | crates/ui-egui/src/menu_catalog.rs:465 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1017 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Forte | Strong |  | `type.antiAlias.strong` | há texto alvo de formatação | `<FP>` | crates/ui-egui/src/menu_catalog.rs:466 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1018 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Suave | Smooth |  | `type.antiAlias.smooth` | há texto alvo de formatação | `<FP>` | crates/ui-egui/src/menu_catalog.rs:467 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1019 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ LCD do Windows | Windows LCD |  | `type.antiAlias.windowsLcd` | há texto alvo de formatação | `<FP>` | crates/ui-egui/src/menu_catalog.rs:469 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1020 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Windows† | Windows |  | `type.antiAlias.windows` | há texto alvo de formatação | `<FP>` | crates/ui-egui/src/menu_catalog.rs:470 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1021 |
| **Orientação† ▸** | **Orientation ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Horizontal† | Horizontal |  | `type.orientation.horizontal` | há texto alvo de formatação | `<FP>` | crates/ui-egui/src/menu_catalog.rs:471 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1022 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Vertical† | Vertical |  | `type.orientation.vertical` | há texto alvo de formatação | `<FP>` | crates/ui-egui/src/menu_catalog.rs:472 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1027 |
| **OpenType† ▸** | **OpenType ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ligaduras padrão | Standard Ligatures |  | `type.openType.standardLigatures` | há texto alvo de formatação | `<OT>` | crates/ui-egui/src/menu_catalog.rs:473 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1028 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Alternativas contextuais | Contextual Alternates |  | `type.openType.contextualAlternates` | há texto alvo de formatação | `<OT>` | crates/ui-egui/src/menu_catalog.rs:474 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1029 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ligaduras discricionárias | Discretionary Ligatures |  | `type.openType.discretionaryLigatures` | há texto alvo de formatação | `<OT>` | crates/ui-egui/src/menu_catalog.rs:475 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1032 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Floreio | Swash |  | `type.openType.swash` | há texto alvo de formatação | `<OT>` | crates/ui-egui/src/menu_catalog.rs:476 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1035 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Estilo antigo | Oldstyle |  | `type.openType.oldstyle` | há texto alvo de formatação | `<OT>` | crates/ui-egui/src/menu_catalog.rs:477 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1036 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Alternativas estilísticas | Stylistic Alternates |  | `type.openType.stylisticAlternates` | há texto alvo de formatação | `<OT>` | crates/ui-egui/src/menu_catalog.rs:478 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1037 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Alternativas para títulos | Titling Alternates |  | `type.openType.titlingAlternates` | há texto alvo de formatação | `<OT>` | crates/ui-egui/src/menu_catalog.rs:479 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1038 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ornamentos | Ornaments |  | `type.openType.ornaments` | há texto alvo de formatação | `<OT>` | crates/ui-egui/src/menu_catalog.rs:480 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1039 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ordinais† | Ordinals |  | `type.openType.ordinals` | há texto alvo de formatação | `<OT>` | crates/ui-egui/src/menu_catalog.rs:481 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1040 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Frações† | Fractions |  | `type.openType.fractions` | há texto alvo de formatação | `<OT>` | crates/ui-egui/src/menu_catalog.rs:482 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1041 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ **Numerals∅ ▸** | **Numerals ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Padrão† | Default |  | `type.openType.numerals.default` | há texto alvo de formatação | `<NP>` | crates/ui-egui/src/menu_catalog.rs:483 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1042 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Lining∅ | Lining |  | `type.openType.numerals.lining` | há texto alvo de formatação | `<NP>` | crates/ui-egui/src/menu_catalog.rs:484 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1047 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Estilo antigo | Oldstyle |  | `type.openType.numerals.oldstyle` | há texto alvo de formatação | `<NP>` | crates/ui-egui/src/menu_catalog.rs:485 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1050 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Proportional∅ | Proportional |  | `type.openType.numerals.proportional` | há texto alvo de formatação | `<NP>` | crates/ui-egui/src/menu_catalog.rs:486 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1053 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Tabular∅ | Tabular |  | `type.openType.numerals.tabular` | há texto alvo de formatação | `<NP>` | crates/ui-egui/src/menu_catalog.rs:487 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1058 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Proportional Lining∅ | Proportional Lining |  | `type.openType.numerals.proportionalLining` | há texto alvo de formatação | `<NP>` | crates/ui-egui/src/menu_catalog.rs:488 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1061 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Tabular Lining∅ | Tabular Lining |  | `type.openType.numerals.tabularLining` | há texto alvo de formatação | `<NP>` | crates/ui-egui/src/menu_catalog.rs:489 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1064 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Proportional Oldstyle∅ | Proportional Oldstyle |  | `type.openType.numerals.proportionalOldstyle` | há texto alvo de formatação | `<NP>` | crates/ui-egui/src/menu_catalog.rs:490 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1069 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Tabular Oldstyle∅ | Tabular Oldstyle |  | `type.openType.numerals.tabularOldstyle` | há texto alvo de formatação | `<NP>` | crates/ui-egui/src/menu_catalog.rs:491 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1072 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ **Stylistic Sets∅ ▸** | **Stylistic Sets ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Set 1∅ | Set 1 |  | `type.openType.stylisticSets.set1` | há texto alvo de formatação | `(alterna o conjunto estilístico ss01)` | crates/ui-egui/src/menu_catalog.rs:492 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1010 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Set 2∅ | Set 2 |  | `type.openType.stylisticSets.set2` | há texto alvo de formatação | `(alterna o conjunto estilístico ss02)` | crates/ui-egui/src/menu_catalog.rs:493 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1010 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Set 3∅ | Set 3 |  | `type.openType.stylisticSets.set3` | há texto alvo de formatação | `(alterna o conjunto estilístico ss03)` | crates/ui-egui/src/menu_catalog.rs:494 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1010 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Set 4∅ | Set 4 |  | `type.openType.stylisticSets.set4` | há texto alvo de formatação | `(alterna o conjunto estilístico ss04)` | crates/ui-egui/src/menu_catalog.rs:495 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1010 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Set 5∅ | Set 5 |  | `type.openType.stylisticSets.set5` | há texto alvo de formatação | `(alterna o conjunto estilístico ss05)` | crates/ui-egui/src/menu_catalog.rs:496 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1010 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Set 6∅ | Set 6 |  | `type.openType.stylisticSets.set6` | há texto alvo de formatação | `(alterna o conjunto estilístico ss06)` | crates/ui-egui/src/menu_catalog.rs:497 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1010 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Set 7∅ | Set 7 |  | `type.openType.stylisticSets.set7` | há texto alvo de formatação | `(alterna o conjunto estilístico ss07)` | crates/ui-egui/src/menu_catalog.rs:498 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1010 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Set 8∅ | Set 8 |  | `type.openType.stylisticSets.set8` | há texto alvo de formatação | `(alterna o conjunto estilístico ss08)` | crates/ui-egui/src/menu_catalog.rs:499 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1010 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Set 9∅ | Set 9 |  | `type.openType.stylisticSets.set9` | há texto alvo de formatação | `(alterna o conjunto estilístico ss09)` | crates/ui-egui/src/menu_catalog.rs:500 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1010 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Set 10∅ | Set 10 |  | `type.openType.stylisticSets.set10` | há texto alvo de formatação | `(alterna o conjunto estilístico ss10)` | crates/ui-egui/src/menu_catalog.rs:501 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1010 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Set 11∅ | Set 11 |  | `type.openType.stylisticSets.set11` | há texto alvo de formatação | `(alterna o conjunto estilístico ss11)` | crates/ui-egui/src/menu_catalog.rs:502 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1010 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Set 12∅ | Set 12 |  | `type.openType.stylisticSets.set12` | há texto alvo de formatação | `(alterna o conjunto estilístico ss12)` | crates/ui-egui/src/menu_catalog.rs:503 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1010 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Set 13∅ | Set 13 |  | `type.openType.stylisticSets.set13` | há texto alvo de formatação | `(alterna o conjunto estilístico ss13)` | crates/ui-egui/src/menu_catalog.rs:504 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1010 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Set 14∅ | Set 14 |  | `type.openType.stylisticSets.set14` | há texto alvo de formatação | `(alterna o conjunto estilístico ss14)` | crates/ui-egui/src/menu_catalog.rs:505 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1010 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Set 15∅ | Set 15 |  | `type.openType.stylisticSets.set15` | há texto alvo de formatação | `(alterna o conjunto estilístico ss15)` | crates/ui-egui/src/menu_catalog.rs:506 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1010 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Set 16∅ | Set 16 |  | `type.openType.stylisticSets.set16` | há texto alvo de formatação | `(alterna o conjunto estilístico ss16)` | crates/ui-egui/src/menu_catalog.rs:507 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1010 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Set 17∅ | Set 17 |  | `type.openType.stylisticSets.set17` | há texto alvo de formatação | `(alterna o conjunto estilístico ss17)` | crates/ui-egui/src/menu_catalog.rs:508 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1010 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Set 18∅ | Set 18 |  | `type.openType.stylisticSets.set18` | há texto alvo de formatação | `(alterna o conjunto estilístico ss18)` | crates/ui-egui/src/menu_catalog.rs:509 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1010 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Set 19∅ | Set 19 |  | `type.openType.stylisticSets.set19` | há texto alvo de formatação | `(alterna o conjunto estilístico ss19)` | crates/ui-egui/src/menu_catalog.rs:510 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1010 |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ Set 20∅ | Set 20 |  | `type.openType.stylisticSets.set20` | há texto alvo de formatação | `(alterna o conjunto estilístico ss20)` | crates/ui-egui/src/menu_catalog.rs:511 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1010 |
| ——— | ——— | | | | | |
| Criar demarcador de trabalho | Create Work Path |  | `type.createWorkPath` | `has_text` | `<LP>` | crates/ui-egui/src/menu_catalog.rs:513 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1077 |
| Converter em forma | Convert to Shape |  | `type.convertToShape` | `has_text` | `<LP>` | crates/ui-egui/src/menu_catalog.rs:514 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1078 |
| ——— | ——— | | | | | |
| Rasterizar camada de texto | Rasterize Type Layer |  | `type.rasterizeTypeLayer` | `has_text` | `<LP>` | crates/ui-egui/src/menu_catalog.rs:516 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1079 |
| ——— | ——— | | | | | |
| Converter em texto de parágrafo | Convert to Paragraph Text |  | `type.convertToParagraphText` | `has_point_text` | `<LP>` | crates/ui-egui/src/menu_catalog.rs:518 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1080 |
| Converter em texto de ponto | Convert to Point Text |  | `type.convertToPointText` | `has_box_text` | `<LP>` | crates/ui-egui/src/menu_catalog.rs:519 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1081 |
| Deformar texto… | Warp Text… |  | `type.warpText` | há texto alvo de formatação | abre diálogo; `{"layer":id? or "layers":[id,…]? (default selected Type layers),"range":[startChar,endChar]? (an inline edi…` | crates/ui-egui/src/menu_catalog.rs:520 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1083 |
| ——— | ——— | | | | | |
| **Tamanho da visualização de fontes ▸** | **Font Preview Size ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Pequeno† | Small |  | `type.fontPreviewSize.small` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:522 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Médio | Medium |  | `type.fontPreviewSize.medium` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:523 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Grande† | Large |  | `type.fontPreviewSize.large` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:524 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Extragrande | Extra Large |  | `type.fontPreviewSize.extraLarge` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:525 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Enorme | Huge |  | `type.fontPreviewSize.huge` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:526 |
| **Opções de idioma ▸** | **Language Options ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Recursos padrão | Default Features |  | `type.languageOptions.defaultFeatures` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:527 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Recursos do Leste Asiático | East Asian Features |  | `type.languageOptions.eastAsianFeatures` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:528 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Recursos do Oriente Médio | Middle Eastern Features |  | `type.languageOptions.middleEasternFeatures` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:529 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Compositor do Oriente Médio e Sul da Ásia | Middle Eastern & South Asian Composer |  | `type.languageOptions.middleEasternAndSouthAsianComposer` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:531 |
| ——— | ——— | | | | | |
| Atualizar todas as camadas de texto | Update All Text Layers |  | `type.updateAllTextLayers` | documento tem camada de texto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:533 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1107 |
| Substituir todas as fontes ausentes | Replace All Missing Fonts |  | `type.replaceAllMissingFonts` | documento tem camada de texto | `{} (with the default family)` | crates/ui-egui/src/menu_catalog.rs:534 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1108 |
| Resolver fontes ausentes… | Resolve Missing Fonts… |  | `type.resolveMissingFonts` | documento tem camada de texto | abre diálogo; `{"map":{"Missing Family":"Installed Family"}?} (no map: list the missing families)` | crates/ui-egui/src/menu_catalog.rs:535 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1114 |
| ——— | ——— | | | | | |
| Colar Lorem Ipsum | Paste Lorem Ipsum |  | `type.pasteLoremIpsum` | documento aberto | `{"layer":id?,"at":char? (default end),"new":bool=false (new paragraph text layer)}` | crates/ui-egui/src/menu_catalog.rs:537 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1122 |
| ——— | ——— | | | | | |
| Carregar estilos de texto padrão | Load Default Type Styles |  | `type.loadDefaultTypeStyles` | `has_defaults` | `<FP>` | crates/ui-egui/src/menu_catalog.rs:539 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1137 |
| Salvar estilos de texto padrão | Save Default Type Styles |  | `type.saveDefaultTypeStyles` | `has_text` | `{} (from the active type layer; new type layers start from them)` | crates/ui-egui/src/menu_catalog.rs:540 · def crates/engine-core/src/cmd/type_extra_cmds.rs:1130 |

### Selecionar† — Select

| pt-BR | English | macOS | Comando | Habilitado quando | Efeito | Fonte |
|---|---|---|---|---|---|---|
| Selecionar tudo | All | ⌘A | `select.all` | regra da UI (`menus/state.rs:19`) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:541 · def crates/engine-core/src/cmd/table/core/select_menu.rs:7 |
| Desmarcar† | Deselect | ⌘D | `select.deselect` | há seleção | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:542 · def crates/engine-core/src/cmd/table/core/select_menu.rs:23 |
| Selecionar novamente | Reselect | ⇧⌘D | `select.reselect` | `can_reselect` | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:543 · def crates/engine-core/src/cmd/extra_cmds.rs:1012 |
| Inverter | Inverse | ⇧⌘I | `select.inverse` | há seleção | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:544 · def crates/engine-core/src/cmd/table/core/select_menu.rs:34 |
| Converter em forma | Convert to Shape |  | `select.convertToShape` | há seleção | `{"tolerance":0.5..10 px=2} → shape.info` | crates/ui-egui/src/menu_catalog.rs:545 · def crates/engine-core/src/cmd/vector_cmds.rs:368 |
| ——— | ——— | | | | | |
| Todas as camadas | All Layers | ⌥⌘A | `select.allLayers` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:547 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:95 |
| Desmarcar camadas | Deselect Layers |  | `select.deselectLayers` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:548 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:96 |
| Localizar camadas | Find Layers | ⌥⇧⌘F | `select.findLayers` | documento aberto | `{"name":str?} (filters the Layers panel by Name, a case-insensitive substring, selecting none of the matche…` | crates/ui-egui/src/menu_catalog.rs:549 · def crates/engine-core/src/cmd/layer_multi_cmds.rs:105 |
| Isolar camadas | Isolate Layers |  | `select.isolateLayers` | camada ativa | `{"on":bool? (default: toggle)} — Layers panel lists only the selected layers → {isolated, layers}` | crates/ui-egui/src/menu_catalog.rs:550 · def crates/engine-core/src/cmd/select_extra_cmds.rs:240 |
| ——— | ——— | | | | | |
| Intervalo de cores… | Color Range… |  | `select.colorRange` | documento aberto | abre diálogo; `{"select":"sampledColors\|reds\|yellows\|greens\|cyans\|blues\|magentas\|highlights\|midtones\|shadows\|ski…` | crates/ui-egui/src/menu_catalog.rs:552 · def crates/engine-core/src/cmd/selection_cmds.rs:883 |
| Área de foco… | Focus Area… |  | `select.focusArea` | documento aberto | abre diálogo; `{"range":0..1=0.5,"noise":0..1=0,"sampleAllLayers":bool=true,"mode":"replace\|add\|subtract\|intersect"="re…` | crates/ui-egui/src/menu_catalog.rs:553 · def crates/engine-core/src/cmd/smartselect_cmds.rs:915 |
| Assunto† | Subject |  | `select.subject` | documento aberto | `{"sampleAllLayers":bool=false,"mode":"replace\|add\|subtract\|intersect"="replace"} (samples the selected l…` | crates/ui-egui/src/menu_catalog.rs:554 · def crates/engine-core/src/cmd/smartselect_cmds.rs:899 |
| Céu | Sky |  | `select.sky` | documento aberto | `{"mode":"replace\|add\|subtract\|intersect"="replace","sampleAllLayers":bool=true,"threshold":0..100=50 (hi…` | crates/ui-egui/src/menu_catalog.rs:555 · def crates/engine-core/src/cmd/select_extra_cmds.rs:230 |
| Selecionar e mascarar… | Select and Mask… | ⌥⌘R | `select.selectAndMask` | como `select.refineEdge` | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:556 · def crates/engine-core/src/shell_commands.rs:40 |
| ——— | ——— | | | | | |
| **Modificar† ▸** | **Modify ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Borda… | Border… |  | `select.modify.border` | há seleção | abre diálogo; `{"radius":1..200=1}` | crates/ui-egui/src/menu_catalog.rs:558 · def crates/engine-core/src/cmd/selection_cmds.rs:890 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Suavizar… | Smooth… |  | `select.modify.smooth` | há seleção | abre diálogo; `{"radius":1..500=1,"applyAtCanvasBounds":bool=false}` | crates/ui-egui/src/menu_catalog.rs:559 · def crates/engine-core/src/cmd/selection_cmds.rs:891 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Expandir… | Expand… |  | `select.modify.expand` | há seleção | abre diálogo; `{"radius":1..500=1,"applyAtCanvasBounds":bool=false}` | crates/ui-egui/src/menu_catalog.rs:560 · def crates/engine-core/src/cmd/selection_cmds.rs:894 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Contrair… | Contract… |  | `select.modify.contract` | há seleção | abre diálogo; `{"radius":1..500=1,"applyAtCanvasBounds":bool=false}` | crates/ui-egui/src/menu_catalog.rs:561 · def crates/engine-core/src/cmd/selection_cmds.rs:898 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Difusão… | Feather… | ⇧F6 | `select.modify.feather` | há seleção | abre diálogo; `{"radius":0.1..1000=1,"applyAtCanvasBounds":bool=false}` | crates/ui-egui/src/menu_catalog.rs:562 · def crates/engine-core/src/cmd/selection_cmds.rs:906 |
| ——— | ——— | | | | | |
| Aumentar | Grow |  | `select.grow` | há seleção | `{"tolerance":0..255=32,"sampleAllLayers":bool=false}` | crates/ui-egui/src/menu_catalog.rs:564 · def crates/engine-core/src/cmd/selection_cmds.rs:913 |
| Semelhante | Similar |  | `select.similar` | há seleção | `{"tolerance":0..255=32,"sampleAllLayers":bool=false}` | crates/ui-egui/src/menu_catalog.rs:565 · def crates/engine-core/src/cmd/selection_cmds.rs:914 |
| ——— | ——— | | | | | |
| Transformar seleção | Transform Selection |  | `select.transformSelection` | há seleção | `{"rect":[x0,y0,x1,y1]? (frame; default = selection bounds),"quad"\|"corners":[[x,y]×4]? (where the frame's …` | crates/ui-egui/src/menu_catalog.rs:567 · def crates/engine-core/src/cmd/select_extra_cmds.rs:250 |
| ——— | ——— | | | | | |
| Editar no modo de máscara rápida | Edit in Quick Mask Mode | Q | `select.editInQuickMaskMode` | documento aberto | `{"on":bool?=toggle}` | crates/ui-egui/src/menu_catalog.rs:569 · def crates/engine-core/src/cmd/channel_cmds.rs:182 |
| ——— | ——— | | | | | |
| Carregar seleção… | Load Selection… |  | `select.loadSelection` | documento aberto | abre diálogo; `{"channel":index\|name\|"composite"\|"red\|green\|blue\|…"\|"transparency"\|"mask"\|"vectorMask"\|"quickMas…` | crates/ui-egui/src/menu_catalog.rs:571 · def crates/engine-core/src/cmd/channel_cmds.rs:174 |
| Salvar seleção… | Save Selection… |  | `select.saveSelection` | há seleção | abre diálogo; `{"name":str?,"channel":"new"\|index\|name="new","document":index?,"operation":"new\|replace\|add\|subtract\…` | crates/ui-egui/src/menu_catalog.rs:572 · def crates/engine-core/src/cmd/channel_cmds.rs:165 |

### Filtro† — Filter

| pt-BR | English | macOS | Comando | Habilitado quando | Efeito | Fonte |
|---|---|---|---|---|---|---|
| Último filtro | Last Filter | ⌥⌘F | `filter.lastFilter` | regra do motor (ver def) | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:573 · def crates/engine-core/src/filters.rs:546 |
| ——— | ——— | | | | | |
| Converter para filtros inteligentes | Convert for Smart Filters |  | `filter.convertForSmartFilters` | `not_smart` | `{"layer":id?} (default: combine selected layers)` | crates/ui-egui/src/menu_catalog.rs:575 · def crates/engine-core/src/cmd/smart_cmds.rs:242 |
| ——— | ——— | | | | | |
| Galeria de filtros… | Filter Gallery… |  | `filter.filterGallery` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"effects":json,"foreground":json,"background":json,"list":bool}` | crates/ui-egui/src/menu_catalog.rs:577 · def crates/engine-core/src/cmd/gallery_cmds.rs:175 |
| Filtro Revelação RAW… | RAW Develop Filter… | ⇧⌘A | `filter.cameraRaw` | `raw_enabled` | abre diálogo; `{"temperature":-100..100=0,"tint":-100..100=0,"exposure":-5..5=0,"contrast":-100..100=0,"highlights":-100..…` | crates/ui-egui/src/menu_catalog.rs:578 · def crates/engine-core/src/cmd/lens_cmds.rs:497 |
| Grande angular adaptável… | Adaptive Wide Angle… | ⌥⇧⌘A | `filter.adaptiveWideAngle` | camada filtrável | abre diálogo; `{"model":"auto\|fisheye\|perspective\|fullSpherical","focalLength":0..200=0,"cropFactor":0.1..10=1,"scale":…` | crates/ui-egui/src/menu_catalog.rs:579 · def crates/engine-core/src/cmd/lens_cmds.rs:487 |
| Correção de lente… | Lens Correction… | ⇧⌘R | `filter.lensCorrection` | camada filtrável | abre diálogo; `{"profile":"none\|auto\|generic","focalLength":mm=0,"correctDistortion":bool=true,"correctVignette":bool=tr…` | crates/ui-egui/src/menu_catalog.rs:580 · def crates/engine-core/src/cmd/lens_cmds.rs:477 |
| Liquefazer… | Liquify… | ⇧⌘X | `filter.liquify` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"strokes":[{"tool":"forwardWarp\|reconstruct\|smooth\|twirlCw\|twirlCcw\|pucker\|bloat\|pushLeft\|freeze\|…` | crates/ui-egui/src/menu_catalog.rs:581 · def crates/engine-core/src/cmd/distort_cmds.rs:452 |
| Ponto de fuga… | Vanishing Point… | ⌥⌘V | `filter.vanishingPoint` | camada ativa | abre diálogo; `{"planes":[{"corners":[[x,y]×4]} \| {"from":plane,"edge":"top\|right\|bottom\|left","angle":deg=90,"depth":…` | crates/ui-egui/src/menu_catalog.rs:582 · def crates/engine-core/src/cmd/vp_cmds.rs:300 |
| ——— | ——— | | | | | |
| **Desfoque† ▸** | **Blur ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Média† | Average |  | `filter.blur.average` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:584 · def crates/engine-core/src/filters.rs:486 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Desfoque† | Blur |  | `filter.blur.blur` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:585 · def crates/engine-core/src/filters.rs:487 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Desfocar mais | Blur More |  | `filter.blur.blurMore` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:586 · def crates/engine-core/src/filters.rs:488 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Desfoque de caixa… | Box Blur… |  | `filter.blur.boxBlur` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"radius":1..2000=1}` | crates/ui-egui/src/menu_catalog.rs:587 · def crates/engine-core/src/filters.rs:493 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Desfoque gaussiano… | Gaussian Blur… |  | `filter.blur.gaussianBlur` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"radius":0.1..1000=1}` | crates/ui-egui/src/menu_catalog.rs:588 · def crates/engine-core/src/filters.rs:485 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Desfoque de lente… | Lens Blur… |  | `filter.blur.lensBlur` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"radius":0..100=15,"shape":"hexagon\|triangle\|square\|pentagon\|heptagon\|octagon","bladeCurvature":0..10…` | crates/ui-egui/src/menu_catalog.rs:589 · def crates/engine-core/src/filters_ext.rs:823 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Desfoque de movimento… | Motion Blur… |  | `filter.blur.motionBlur` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"angle":-360..360=0,"distance":1..2000=10}` | crates/ui-egui/src/menu_catalog.rs:590 · def crates/engine-core/src/filters.rs:494 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Desfoque radial… | Radial Blur… |  | `filter.blur.radialBlur` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"amount":1..100=10,"method":"spin\|zoom","quality":"draft\|good\|best"="good","centerX":0..1=0.5,"centerY"…` | crates/ui-egui/src/menu_catalog.rs:591 · def crates/engine-core/src/filters.rs:496 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Desfoque de forma… | Shape Blur… |  | `filter.blur.shapeBlur` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"radius":5..1000=10,"shape":"circle\|ring\|square\|diamond\|triangle\|hexagon\|star\|heart\|cross","shapeI…` | crates/ui-egui/src/menu_catalog.rs:592 · def crates/engine-core/src/filters_ext.rs:829 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Desfoque inteligente… | Smart Blur… |  | `filter.blur.smartBlur` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"radius":0.1..100=3,"threshold":0.1..100=25,"quality":"high\|medium\|low","mode":"normal\|edgeOnly\|overla…` | crates/ui-egui/src/menu_catalog.rs:593 · def crates/engine-core/src/filters_ext.rs:817 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Desfoque de superfície… | Surface Blur… |  | `filter.blur.surfaceBlur` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"radius":1..100=5,"threshold":2..255=15}` | crates/ui-egui/src/menu_catalog.rs:594 · def crates/engine-core/src/filters.rs:501 |
| **Galeria de desfoque ▸** | **Blur Gallery ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Desfoque de campo… | Field Blur… |  | `filter.blurGallery.fieldBlur` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"blur":0..500=15,"centerX":0..1=0.5,"centerY":0..1=0.5,"pins":json}` | crates/ui-egui/src/menu_catalog.rs:595 · def crates/engine-core/src/filters_ext.rs:848 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Desfoque de íris… | Iris Blur… |  | `filter.blurGallery.irisBlur` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"blur":0..500=15,"centerX":0..1=0.5,"centerY":0..1=0.5,"radiusX":0.01..1=0.35,"radiusY":0.01..1=0.25,"angl…` | crates/ui-egui/src/menu_catalog.rs:596 · def crates/engine-core/src/filters_ext.rs:842 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Tilt-shift… | Tilt-Shift… |  | `filter.blurGallery.tiltShift` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"blur":0..500=15,"centerX":0..1=0.5,"centerY":0..1=0.5,"angle":-90..90=0,"focus":0..1=0.1,"transition":0.0…` | crates/ui-egui/src/menu_catalog.rs:597 · def crates/engine-core/src/filters_ext.rs:836 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Desfoque de demarcador… | Path Blur… |  | `filter.blurGallery.pathBlur` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"speed":0..500=50,"taper":0..100=0,"startX":0..1=0.2,"startY":0..1=0.5,"endX":0..1=0.8,"endY":0..1=0.5,"pa…` | crates/ui-egui/src/menu_catalog.rs:598 · def crates/engine-core/src/filters_ext.rs:860 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Desfoque de giro… | Spin Blur… |  | `filter.blurGallery.spinBlur` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"blurAngle":0..360=15,"centerX":0..1=0.5,"centerY":0..1=0.5,"radiusX":0.01..1=0.3,"radiusY":0.01..1=0.3,"a…` | crates/ui-egui/src/menu_catalog.rs:599 · def crates/engine-core/src/filters_ext.rs:854 |
| **Distorcer† ▸** | **Distort ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Deslocar… | Displace… |  | `filter.distort.displace` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"horizontal":-999..999=10,"vertical":-999..999=10,"fit":"stretch\|tile","undefinedAreas":"repeat\|wrap","m…` | crates/ui-egui/src/menu_catalog.rs:600 · def crates/engine-core/src/filters_ext.rs:765 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Comprimir… | Pinch… |  | `filter.distort.pinch` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"amount":-100..100=50}` | crates/ui-egui/src/menu_catalog.rs:601 · def crates/engine-core/src/filters.rs:527 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Coordenadas polares… | Polar Coordinates… |  | `filter.distort.polarCoordinates` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"mode":"rectangularToPolar\|polarToRectangular"}` | crates/ui-egui/src/menu_catalog.rs:602 · def crates/engine-core/src/filters.rs:536 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Encrespar… | Ripple… |  | `filter.distort.ripple` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"amount":-999..999=100,"size":"small\|medium\|large"}` | crates/ui-egui/src/menu_catalog.rs:603 · def crates/engine-core/src/filters.rs:535 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Cisalhamento… | Shear… |  | `filter.distort.shear` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"amount":-100..100=0,"undefinedAreas":"wrap\|repeat","points":json}` | crates/ui-egui/src/menu_catalog.rs:604 · def crates/engine-core/src/filters_ext.rs:771 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Esferizar… | Spherize… |  | `filter.distort.spherize` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"amount":-100..100=100,"mode":"normal\|horizontalOnly\|verticalOnly"}` | crates/ui-egui/src/menu_catalog.rs:605 · def crates/engine-core/src/filters.rs:528 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Torcer… | Twirl… |  | `filter.distort.twirl` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"angle":-999..999=50}` | crates/ui-egui/src/menu_catalog.rs:606 · def crates/engine-core/src/filters.rs:526 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Onda…† | Wave… |  | `filter.distort.wave` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"generators":1..999=5,"wavelengthMin":1..998=10,"wavelengthMax":2..999=120,"amplitudeMin":1..998=5,"amplit…` | crates/ui-egui/src/menu_catalog.rs:607 · def crates/engine-core/src/filters.rs:530 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ziguezague… | ZigZag… |  | `filter.distort.zigZag` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"amount":-100..100=10,"ridges":0..20=5,"style":"pondRipples\|outFromCenter\|aroundCenter"}` | crates/ui-egui/src/menu_catalog.rs:608 · def crates/engine-core/src/filters_ext.rs:772 |
| **Ruído† ▸** | **Noise ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Adicionar ruído… | Add Noise… |  | `filter.noise.addNoise` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"amount":0.1..400=12.5,"distribution":"uniform\|gaussian","monochromatic":bool,"seed":u32=0}` | crates/ui-egui/src/menu_catalog.rs:609 · def crates/engine-core/src/filters.rs:515 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Remover manchas | Despeckle |  | `filter.noise.despeckle` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:610 · def crates/engine-core/src/filters.rs:492 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Poeira e arranhões… | Dust & Scratches… |  | `filter.noise.dustAndScratches` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"radius":1..500=1,"threshold":0..255=0}` | crates/ui-egui/src/menu_catalog.rs:611 · def crates/engine-core/src/filters.rs:521 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Mediana… | Median… |  | `filter.noise.median` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"radius":1..500=1}` | crates/ui-egui/src/menu_catalog.rs:612 · def crates/engine-core/src/filters.rs:520 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Reduzir ruído… | Reduce Noise… |  | `filter.noise.reduceNoise` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"strength":0..10=6,"preserveDetails":0..100=60,"reduceColorNoise":0..100=45,"sharpenDetails":0..100=25,"re…` | crates/ui-egui/src/menu_catalog.rs:613 · def crates/engine-core/src/filters_ext.rs:810 |
| **Pixelização ▸** | **Pixelate ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Meio-tom colorido… | Color Halftone… |  | `filter.pixelate.colorHalftone` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"maxRadius":4..127=8,"channel1":-10000..10000=108,"channel2":-10000..10000=162,"channel3":-10000..10000=90…` | crates/ui-egui/src/menu_catalog.rs:614 · def crates/engine-core/src/filters_ext.rs:726 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Cristalizar…† | Crystallize… |  | `filter.pixelate.crystallize` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"cellSize":3..300=10,"seed":u32=0}` | crates/ui-egui/src/menu_catalog.rs:615 · def crates/engine-core/src/filters_ext.rs:732 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Facetar | Facet |  | `filter.pixelate.facet` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:616 · def crates/engine-core/src/filters_ext.rs:733 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Fragmento | Fragment |  | `filter.pixelate.fragment` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:617 · def crates/engine-core/src/filters_ext.rs:734 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Mezzotint… | Mezzotint… |  | `filter.pixelate.mezzotint` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"type":"fineDots\|mediumDots\|grainyDots\|coarseDots\|shortLines\|mediumLines\|longLines\|shortStrokes\|me…` | crates/ui-egui/src/menu_catalog.rs:618 · def crates/engine-core/src/filters_ext.rs:735 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Mosaico… | Mosaic… |  | `filter.pixelate.mosaic` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"cellSize":2..200=10}` | crates/ui-egui/src/menu_catalog.rs:619 · def crates/engine-core/src/filters.rs:522 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Pontilhar…† | Pointillize… |  | `filter.pixelate.pointillize` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"cellSize":3..300=5,"seed":u32=0,"background":json}` | crates/ui-egui/src/menu_catalog.rs:620 · def crates/engine-core/src/filters_ext.rs:741 |
| **Renderizar ▸** | **Render ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Chama… | Flame… |  | `filter.render.flame` | documento aberto | abre diálogo; `{"flameType":"oneFlameAlongPath\|multipleFlamesAlongPath\|multipleFlamesPathDirections\|multipleFlamesVario…` | crates/ui-egui/src/menu_catalog.rs:621 · def crates/engine-core/src/cmd/render_cmds.rs:205 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Moldura… | Picture Frame… |  | `filter.render.pictureFrame` | documento aberto | abre diálogo; `{"frame":"vineWithFlowers\|vineWithLeaves\|ivy\|roses\|daisies\|berries\|bamboo\|waves\|zigzag\|dots\|rope\…` | crates/ui-egui/src/menu_catalog.rs:622 · def crates/engine-core/src/cmd/render_cmds.rs:215 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Árvore… | Tree… |  | `filter.render.tree` | documento aberto | abre diálogo; `{"baseTreeType":1..34=1,"lightDirection":1..5=3,"leavesAmount":0..100=50,"leavesSize":0..200=100,"branchesH…` | crates/ui-egui/src/menu_catalog.rs:623 · def crates/engine-core/src/cmd/render_cmds.rs:225 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Nuvens | Clouds |  | `filter.render.clouds` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | `{"seed":u32=0,"foreground":json,"background":json}` | crates/ui-egui/src/menu_catalog.rs:625 · def crates/engine-core/src/filters_ext.rs:779 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Nuvens por diferença | Difference Clouds |  | `filter.render.differenceClouds` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | `{"seed":u32=0,"foreground":json,"background":json}` | crates/ui-egui/src/menu_catalog.rs:626 · def crates/engine-core/src/filters_ext.rs:780 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Fibras… | Fibers… |  | `filter.render.fibers` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"variance":1..64=16,"strength":1..64=4,"seed":u32\|i32=0 (a negative seed is its 32-bit pattern, as action…` | crates/ui-egui/src/menu_catalog.rs:627 · def crates/engine-core/src/filters_ext.rs:781 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Reflexo de lente… | Lens Flare… |  | `filter.render.lensFlare` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"brightness":10..300=100,"centerX":0..1=0.5,"centerY":0..1=0.5,"lens":"zoom\|prime35\|prime105\|moviePrime…` | crates/ui-egui/src/menu_catalog.rs:628 · def crates/engine-core/src/filters_ext.rs:787 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Efeitos de iluminação… | Lighting Effects… |  | `filter.render.lightingEffects` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"lightType":"spot\|point\|infinite","intensity":-100..100=75,"lightX":0..1=0.25,"lightY":0..1=0.2,"lightZ"…` | crates/ui-egui/src/menu_catalog.rs:629 · def crates/engine-core/src/filters_ext.rs:793 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Reiluminar… | Relight… |  | `filter.render.relight` | `relight_enabled` | abre diálogo; `{"angle":-180..180=45,"elevation":0..90=40,"intensity":0..100=40,"ambient":0..100=55,"warmth":-100..100=0,"…` | crates/engine-core/src/filters_ext.rs:799 |
| **Nitidez† ▸** | **Sharpen ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Aplicar nitidez | Sharpen |  | `filter.sharpen.sharpen` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:630 · def crates/engine-core/src/filters.rs:489 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Tornar as bordas nítidas | Sharpen Edges |  | `filter.sharpen.sharpenEdges` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:631 · def crates/engine-core/src/filters.rs:491 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Mais nitidez | Sharpen More |  | `filter.sharpen.sharpenMore` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:632 · def crates/engine-core/src/filters.rs:490 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Nitidez inteligente… | Smart Sharpen… |  | `filter.sharpen.smartSharpen` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"amount":1..500=100,"radius":0.1..64=1,"reduceNoise":0..100=10}` | crates/ui-egui/src/menu_catalog.rs:633 · def crates/engine-core/src/filters.rs:509 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Máscara de nitidez… | Unsharp Mask… |  | `filter.sharpen.unsharpMask` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"amount":1..500=50,"radius":0.1..1000=1,"threshold":0..255=0}` | crates/ui-egui/src/menu_catalog.rs:634 · def crates/engine-core/src/filters.rs:503 |
| **Estilização ▸** | **Stylize ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Difundir… | Diffuse… |  | `filter.stylize.diffuse` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"mode":"normal\|darkenOnly\|lightenOnly\|anisotropic","seed":u32=0}` | crates/ui-egui/src/menu_catalog.rs:635 · def crates/engine-core/src/filters_ext.rs:743 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Entalhe… | Emboss… |  | `filter.stylize.emboss` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"angle":-180..180=135,"height":1..100=3,"amount":1..500=100}` | crates/ui-egui/src/menu_catalog.rs:636 · def crates/engine-core/src/filters.rs:523 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Extrusão… | Extrude… |  | `filter.stylize.extrude` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"type":"blocks\|pyramids","size":2..255=30,"depth":1..255=30,"depthMode":"random\|levelBased","solidFrontF…` | crates/ui-egui/src/menu_catalog.rs:637 · def crates/engine-core/src/filters_ext.rs:744 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Indicação de arestas | Find Edges |  | `filter.stylize.findEdges` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:638 · def crates/engine-core/src/filters.rs:524 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Pintura a óleo… | Oil Paint… |  | `filter.stylize.oilPaint` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"stylization":0.1..10=4,"cleanliness":0..10=5,"scale":0.1..10=1,"bristleDetail":0..10=5,"lighting":bool=tr…` | crates/ui-egui/src/menu_catalog.rs:639 · def crates/engine-core/src/filters_ext.rs:750 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Solarizar† | Solarize |  | `filter.stylize.solarize` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:640 · def crates/engine-core/src/filters.rs:525 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Ladrilhos… | Tiles… |  | `filter.stylize.tiles` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"count":1..99=10,"maxOffset":1..99=10,"fill":"background\|foreground\|inverse\|unaltered","seed":u32=0,"fo…` | crates/ui-egui/src/menu_catalog.rs:641 · def crates/engine-core/src/filters_ext.rs:756 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Traçar contorno… | Trace Contour… |  | `filter.stylize.traceContour` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"level":0..255=128,"edge":"lower\|upper"}` | crates/ui-egui/src/menu_catalog.rs:642 · def crates/engine-core/src/filters_ext.rs:762 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Vento… | Wind… |  | `filter.stylize.wind` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"method":"wind\|blast\|stagger","direction":"fromRight\|fromLeft","seed":u32=0}` | crates/ui-egui/src/menu_catalog.rs:643 · def crates/engine-core/src/filters_ext.rs:763 |
| **Vídeo† ▸** | **Video ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Desentrelaçar… | De-Interlace… |  | `filter.video.deInterlace` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"eliminate":"oddFields\|evenFields","createBy":"interpolation\|duplication"}` | crates/ui-egui/src/menu_catalog.rs:644 · def crates/engine-core/src/filters_ext.rs:870 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Cores NTSC† | NTSC Colors |  | `filter.video.ntscColors` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:645 · def crates/engine-core/src/filters_ext.rs:876 |
| **Outros ▸** | **Other ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Personalizado… | Custom… |  | `filter.other.custom` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"kernel":int[25],"scale":1..9999=1,"offset":-9999..9999=0}` | crates/ui-egui/src/menu_catalog.rs:646 · def crates/engine-core/src/filters_ext.rs:867 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ HSB/HSL | HSB/HSL |  | `filter.other.hsbHsl` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | `{"inputMode":"rgb\|hsb\|hsl","rowOrder":"hsb\|hsl\|rgb"}` | crates/ui-egui/src/menu_catalog.rs:647 · def crates/engine-core/src/filters_ext.rs:868 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Passa-alta… | High Pass… |  | `filter.other.highPass` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"radius":0.1..1000=10}` | crates/ui-egui/src/menu_catalog.rs:648 · def crates/engine-core/src/filters.rs:537 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Máximo… | Maximum… |  | `filter.other.maximum` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"radius":0.2..500=1,"preserve":"squareness\|roundness"}` | crates/ui-egui/src/menu_catalog.rs:649 · def crates/engine-core/src/filters.rs:539 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Mínimo… | Minimum… |  | `filter.other.minimum` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"radius":0.2..500=1,"preserve":"squareness\|roundness"}` | crates/ui-egui/src/menu_catalog.rs:650 · def crates/engine-core/src/filters.rs:538 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Deslocamento… | Offset… |  | `filter.other.offset` | camada ativa filtrável (ou canal/Máscara Rápida alvo) | abre diálogo; `{"horizontal":px=0,"vertical":px=0,"undefinedAreas":"wrap\|repeat\|transparent"}` | crates/ui-egui/src/menu_catalog.rs:651 · def crates/engine-core/src/filters.rs:541 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Cor para alfa… | Color to Alpha… |  | `filter.other.colorToAlpha` | regra do motor (ver def) | abre diálogo; `{"color":color=#ffffff,"transparencyThreshold":0..1=0,"opacityThreshold":0..1=1}` | crates/engine-core/src/cmd/color_to_alpha_cmds.rs:107 |
| **Plug-ins† ▸** | **Plug-ins ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ *(um item por plug-in WebAssembly instalado, `plugin.filter.<id>`, “…” se tiver parâmetros; seguido de separador)* | | | | | | crates/ui-egui/src/menus/plugin_ui.rs:22 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Instalar plug-in… | Install Plug-in… |  | `plugin.install` | sempre | abre diálogo; `{"path":text,"data":json,"replace":bool=true} (path: a .wasm file, native only; data: the module as base64)` | crates/engine-core/src/cmd/plugin_cmds.rs:264 |

### Exibir† — View

| pt-BR | English | macOS | Comando | Habilitado quando | Efeito | Fonte |
|---|---|---|---|---|---|---|
| **Configuração de prova ▸** | **Proof Setup ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Personalizado… | Custom… |  | `view.proofSetup.custom` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:652 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ CMYK de trabalho | Working CMYK |  | `view.proofSetup.workingCmyk` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:654 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Chapa ciano de trabalho | Working Cyan Plate |  | `view.proofSetup.workingCyanPlate` | documento aberto | `{} (sets the proof and turns Proof Colors on)` | crates/ui-egui/src/menu_catalog.rs:655 · def crates/engine-core/src/proof_sim.rs:298 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Chapa magenta de trabalho | Working Magenta Plate |  | `view.proofSetup.workingMagentaPlate` | documento aberto | `{} (sets the proof and turns Proof Colors on)` | crates/ui-egui/src/menu_catalog.rs:656 · def crates/engine-core/src/proof_sim.rs:299 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Chapa amarela de trabalho | Working Yellow Plate |  | `view.proofSetup.workingYellowPlate` | documento aberto | `{} (sets the proof and turns Proof Colors on)` | crates/ui-egui/src/menu_catalog.rs:657 · def crates/engine-core/src/proof_sim.rs:300 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Chapa preta de trabalho | Working Black Plate |  | `view.proofSetup.workingBlackPlate` | documento aberto | `{} (sets the proof and turns Proof Colors on)` | crates/ui-egui/src/menu_catalog.rs:658 · def crates/engine-core/src/proof_sim.rs:301 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Chapas CMY de trabalho | Working CMY Plates |  | `view.proofSetup.workingCmyPlate` | documento aberto | `{} (sets the proof and turns Proof Colors on)` | crates/ui-egui/src/menu_catalog.rs:659 · def crates/engine-core/src/proof_sim.rs:302 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ RGB Macintosh legado (Gamma 1.8) | Legacy Macintosh RGB (Gamma 1.8) |  | `view.proofSetup.legacyMacintoshRgb` | documento aberto | `{} (sets the proof and turns Proof Colors on)` | crates/ui-egui/src/menu_catalog.rs:661 · def crates/engine-core/src/proof_sim.rs:303 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ RGB padrão da Internet (sRGB) | Internet Standard RGB (sRGB) |  | `view.proofSetup.internetStandardRgb` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:662 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ RGB do monitor | Monitor RGB |  | `view.proofSetup.monitorRgb` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:663 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Daltonismo - tipo protanopia | Color Blindness - Protanopia-type |  | `view.proofSetup.colorBlindnessProtanopia` | documento aberto | `{} (sets the proof and turns Proof Colors on)` | crates/ui-egui/src/menu_catalog.rs:665 · def crates/engine-core/src/proof_sim.rs:304 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Daltonismo - tipo deuteranopia | Color Blindness - Deuteranopia-type |  | `view.proofSetup.colorBlindnessDeuteranopia` | documento aberto | `{} (sets the proof and turns Proof Colors on)` | crates/ui-egui/src/menu_catalog.rs:666 · def crates/engine-core/src/proof_sim.rs:305 |
| Cores de prova | Proof Colors | ⌘Y | `view.proofColors` | documento aberto | `{"on":bool=toggle}` | crates/ui-egui/src/menu_catalog.rs:667 · def crates/engine-core/src/cmd/color_cmds.rs:1783 |
| Aviso de gama | Gamut Warning | ⇧⌘Y | `view.gamutWarning` | documento aberto | `{"on":bool=toggle,"threshold":deltaE=4,"profile":"<proof profile override>"}` | crates/ui-egui/src/menu_catalog.rs:668 · def crates/engine-core/src/cmd/color_cmds.rs:1785 |
| ——— | ——— | | | | | |
| **Proporção de pixels ▸** | **Pixel Aspect Ratio ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Proporção de pixels personalizada… | Custom Pixel Aspect Ratio… |  | `view.pixelAspectRatio.custom` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:670 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Quadrado† | Square |  | `view.pixelAspectRatio.square` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:672 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ D1/DV NTSC (0.91) | D1/DV NTSC (0.91) |  | `view.pixelAspectRatio.d1DvNtsc` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:673 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ D1/DV PAL (1.09) | D1/DV PAL (1.09) |  | `view.pixelAspectRatio.d1DvPal` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:674 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ D1/DV NTSC widescreen (1.21) | D1/DV NTSC Widescreen (1.21) |  | `view.pixelAspectRatio.d1DvNtscWidescreen` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:675 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ HDV 1080/DVCPRO HD 720 (1.33) | HDV 1080/DVCPRO HD 720 (1.33) |  | `view.pixelAspectRatio.hdv1080` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:676 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ D1/DV PAL widescreen (1.46) | D1/DV PAL Widescreen (1.46) |  | `view.pixelAspectRatio.d1DvPalWidescreen` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:677 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ DVCPRO HD 1080/HDV 1080 (1.5) | DVCPRO HD 1080/HDV 1080 (1.5) |  | `view.pixelAspectRatio.dvcproHd1080` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:678 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Anamórfico 2:1 (2) | Anamorphic 2:1 (2) |  | `view.pixelAspectRatio.anamorphic2To1` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:679 |
| Correção da proporção de pixels | Pixel Aspect Ratio Correction |  | `view.pixelAspectRatioCorrection` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:680 |
| ——— | ——— | | | | | |
| Opções de visualização de 32 bits… | 32-bit Preview Options… |  | `view.thirtyTwoBitPreviewOptions` | `is_32` | abre diálogo; `{"method":"exposureGamma\|highlightCompression"="exposureGamma","exposure":-20..20=0,"gamma":0.1..9.99=1}` | crates/ui-egui/src/menu_catalog.rs:682 · def crates/engine-core/src/proof_sim.rs:306 |
| ——— | ——— | | | | | |
| Aumentar zoom | Zoom In | ⌘= | `view.zoomIn` | documento aberto | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:684 · def crates/engine-core/src/shell_commands.rs:57 |
| Diminuir zoom | Zoom Out | ⌘- | `view.zoomOut` | documento e zoom acima do mínimo | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:685 · def crates/engine-core/src/shell_commands.rs:58 |
| Ajustar à tela | Fit on Screen | ⌘0 | `view.fitOnScreen` | documento aberto | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:686 · def crates/engine-core/src/shell_commands.rs:59 |
| Ajustar camada(s) à tela | Fit Layer(s) on Screen |  | `view.fitLayersOnScreen` | documento aberto | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:687 |
| Ajustar prancheta à tela | Fit Artboard on Screen |  | `view.fitArtboardOnScreen` | documento com pranchetas | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:688 |
| 100% | 100% | ⌘1 | `view.actualPixels` | documento aberto | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:689 · def crates/engine-core/src/shell_commands.rs:60 |
| 200% | 200% |  | `view.twoHundredPercent` | documento aberto | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:690 |
| Tamanho de impressão | Print Size |  | `view.printSize` | documento aberto | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:691 |
| ——— | ——— | | | | | |
| Espelhar horizontalmente | Flip Horizontal |  | `view.flipHorizontal` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:693 |
| Girar visualização para a esquerda | Rotate View Left | ⌥⇧, | `view.rotateLeft` | documento aberto | executado pelo shell (UI) | crates/engine-core/src/shell_commands.rs:62 |
| Girar visualização para a direita | Rotate View Right | ⌥⇧. | `view.rotateRight` | documento aberto | executado pelo shell (UI) | crates/engine-core/src/shell_commands.rs:63 |
| Redefinir visualização | Reset View |  | `view.resetView` | documento aberto | executado pelo shell (UI) | crates/engine-core/src/shell_commands.rs:64 |
| **Modo de tela ▸** | **Screen Mode ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Modo de tela padrão | Standard Screen Mode |  | `view.screenMode.standard` | documento aberto | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:694 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Modo de tela cheia com barra de menus | Full Screen Mode With Menu Bar |  | `view.screenMode.fullScreenWithMenuBar` | documento aberto | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:695 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Modo de tela cheia | Full Screen Mode |  | `view.screenMode.fullScreen` | documento aberto | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:696 |
| ——— | ——— | | | | | |
| Extras | Extras | ⌘H | `view.extras` | regra da UI (`menus/state.rs:19`) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:698 · def crates/engine-core/src/shell_commands.rs:48 |
| **Mostrar† ▸** | **Show ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Bordas da camada | Layer Edges |  | `view.show.layerEdges` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:699 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Bordas da seleção | Selection Edges |  | `view.show.selectionEdges` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:700 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Demarcador de destino | Target Path | ⇧⌘H | `view.show.targetPath` | regra da UI (`menus/state.rs:19`) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:701 · def crates/engine-core/src/shell_commands.rs:49 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Grade† | Grid | ⌘' | `view.show.grid` | sempre | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:702 · def crates/engine-core/src/shell_commands.rs:42 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Guias† | Guides | ⌘; | `view.show.guides` | sempre | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:703 · def crates/engine-core/src/shell_commands.rs:43 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Guias da tela de pintura | Canvas Guides |  | `view.show.canvasGuides` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:704 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Guias da prancheta | Artboard Guides |  | `view.show.artboardGuides` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:705 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Contagem | Count |  | `view.show.count` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:706 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Guias inteligentes | Smart Guides |  | `view.show.smartGuides` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:707 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Fatias† | Slices |  | `view.show.slices` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:708 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Anotações | Notes |  | `view.show.notes` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:709 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Grade de pixels | Pixel Grid |  | `view.show.pixelGrid` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:710 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Visualização do pincel | Brush Preview |  | `view.show.brushPreview` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:711 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Malha† | Mesh |  | `view.show.mesh` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:712 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Editar alfinetes | Edit Pins |  | `view.show.editPins` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:713 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Tudo | All |  | `view.show.all` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:715 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Opções de exibição de extras… | Show Extras Options… |  | `view.show.showExtrasOptions` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:716 |
| ——— | ——— | | | | | |
| Réguas† | Rulers | ⌘R | `view.rulers` | sempre | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:718 · def crates/engine-core/src/shell_commands.rs:41 |
| ——— | ——— | | | | | |
| Encaixar | Snap | ⇧⌘; | `view.snap` | sempre | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:720 · def crates/engine-core/src/shell_commands.rs:44 |
| **Encaixar em ▸** | **Snap To ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Guias† | Guides |  | `view.snapTo.guides` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:721 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Grade† | Grid |  | `view.snapTo.grid` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:722 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Camadas† | Layers |  | `view.snapTo.layers` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:723 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Fatias† | Slices |  | `view.snapTo.slices` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:724 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Limites do documento | Document Bounds |  | `view.snapTo.documentBounds` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:725 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Tudo | All |  | `view.snapTo.all` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:727 |
| ——— | ——— | | | | | |
| **Guias† ▸** | **Guides ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Editar guias selecionadas | Edit Selected Guides |  | `view.editSelectedGuides` | há guia selecionada | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:729 · def crates/engine-core/src/shell_commands.rs:46 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Bloquear guias† | Lock Guides | ⌥⌘; | `view.lockGuides` | sempre | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:730 · def crates/engine-core/src/shell_commands.rs:45 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Limpar guias† | Clear Guides |  | `view.clearGuides` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:731 · def crates/engine-core/src/cmd/edit_cmds.rs:1310 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Limpar guias selecionadas | Clear Selected Guides |  | `view.clearSelectedGuides` | há guia selecionada | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:732 · def crates/engine-core/src/shell_commands.rs:47 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Limpar guias da prancheta selecionada | Clear Selected Artboard Guides |  | `view.clearSelectedArtboardGuides` | `has_active_artboard` | `{} (guides inside the active artboard)` | crates/ui-egui/src/menu_catalog.rs:733 · def crates/engine-core/src/cmd/artboard_cmds.rs:1478 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Limpar guias da tela de pintura | Clear Canvas Guides |  | `view.clearCanvasGuides` | documento aberto | sem parâmetros | crates/ui-egui/src/menu_catalog.rs:734 · def crates/engine-core/src/cmd/file_cmds.rs:460 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Nova guia… | New Guide… |  | `view.newGuide` | documento aberto | abre diálogo; `{"orientation":"horizontal\|vertical","position":px or "<number><unit>","color":"lightBlue\|lightRed\|green…` | crates/ui-egui/src/menu_catalog.rs:735 · def crates/engine-core/src/cmd/edit_cmds.rs:1283 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Novo layout de guias… | New Guide Layout… |  | `view.newGuideLayout` | documento aberto | abre diálogo; `{"columns":n=0,"width":len?,"gutter":len=0,"rows":n=0,"height":len?,"rowGutter":len=gutter,"margin":len\|[t…` | crates/ui-egui/src/menu_catalog.rs:736 · def crates/engine-core/src/cmd/file_cmds.rs:451 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Novas guias a partir da forma | New Guides From Shape |  | `view.newGuidesFromShape` | `has_shape` | `{"layer":id?}` | crates/ui-egui/src/menu_catalog.rs:737 · def crates/engine-core/src/cmd/file_cmds.rs:459 |
| ——— | ——— | | | | | |
| Bloquear fatias | Lock Slices |  | `view.lockSlices` | documento aberto | `{"on":bool? (default: toggle)} → {locked}` | crates/ui-egui/src/menu_catalog.rs:739 · def crates/engine-core/src/cmd/slice_cmds.rs:640 |
| Limpar fatias | Clear Slices |  | `view.clearSlices` | `has_slices` | `{} (deletes every user and layer-based slice) → {cleared}` | crates/ui-egui/src/menu_catalog.rs:740 · def crates/engine-core/src/cmd/slice_cmds.rs:641 |
| ——— | ——— | | | | | |
| Visualização de padrão | Pattern Preview |  | `view.patternPreview` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:742 |
| Visualização de pixel art | Pixel Art Preview |  | `view.pixelArtPreview` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:743 |

### Janela† — Window

| pt-BR | English | macOS | Comando | Habilitado quando | Efeito | Fonte |
|---|---|---|---|---|---|---|
| **Organizar† ▸** | **Arrange ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Todas lado a lado verticalmente | Tile All Vertically |  | `window.arrange.tileAllVertically` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:744 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Todas lado a lado horizontalmente | Tile All Horizontally |  | `window.arrange.tileAllHorizontally` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:745 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 2 janelas horizontal | 2-up Horizontal |  | `window.arrange.twoUpHorizontal` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:746 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 2 janelas vertical | 2-up Vertical |  | `window.arrange.twoUpVertical` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:747 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 3 janelas horizontal | 3-up Horizontal |  | `window.arrange.threeUpHorizontal` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:748 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 3 janelas vertical | 3-up Vertical |  | `window.arrange.threeUpVertical` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:749 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 3 janelas empilhadas | 3-up Stacked |  | `window.arrange.threeUpStacked` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:750 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 4 janelas | 4-up |  | `window.arrange.fourUp` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:751 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ 6 janelas | 6-up |  | `window.arrange.sixUp` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:752 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Consolidar tudo em guias | Consolidate All to Tabs |  | `window.arrange.consolidateAllToTabs` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:753 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Cascata | Cascade |  | `window.arrange.cascade` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:755 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Lado a lado | Tile |  | `window.arrange.tile` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:756 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Flutuar na janela | Float in Window |  | `window.arrange.floatInWindow` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:757 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Flutuar tudo em janelas | Float All in Windows |  | `window.arrange.floatAllInWindows` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:758 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Corresponder zoom | Match Zoom |  | `window.arrange.matchZoom` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:760 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Corresponder local | Match Location |  | `window.arrange.matchLocation` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:761 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Corresponder rotação | Match Rotation |  | `window.arrange.matchRotation` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:762 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Corresponder tudo | Match All |  | `window.arrange.matchAll` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:763 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Nova janela† | New Window |  | `window.arrange.newWindowForDocument` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:765 |
| **Espaço de trabalho ▸** | **Workspace ▸** | | submenu | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Essenciais | Essentials |  | `window.workspace.essentials` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:766 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Fotografia | Photography |  | `window.workspace.photography` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:767 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Pintura† | Painting |  | `window.workspace.painting` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:768 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Pixel art | Pixel Art |  | `window.workspace.pixelArt` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:769 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Gráficos e Web | Graphic and Web |  | `window.workspace.graphicAndWeb` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:770 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Movimento† | Motion |  | `window.workspace.motion` | regra da UI (`menus/state.rs:19`) | executado pela UI | crates/ui-egui/src/menu_catalog.rs:771 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ *(se houver espaços salvos: separador + um item ✓ por espaço salvo, `window.workspace.<id>`)* | | | | | | crates/ui-egui/src/menus/items.rs:292 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Redefinir espaço de trabalho | Reset Workspace |  | `workspace.reset` | regra da UI (`menus/state.rs:19`) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:773 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Novo espaço de trabalho… | New Workspace… |  | `workspace.new` | regra da UI (`menus/state.rs:19`) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:774 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Excluir espaço de trabalho… | Delete Workspace… |  | `workspace.delete` | regra da UI (`menus/state.rs:19`) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:775 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ ——— | ——— | | | | | |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Atalhos de teclado…† | Keyboard Shortcuts… | ⌥⇧⌘K | `edit.keyboardShortcuts` | `keyboard_shortcuts` | abre diálogo; `{"set":{"<command id>\|tools.temporary.hand\|zoomIn\|zoomOut":"Cmd+Shift+X"\|""(remove)\|null(default)}?,"a…` | crates/ui-egui/src/menu_catalog.rs:777 · def crates/engine-core/src/prefs/cmds.rs:219 |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ Bloquear espaço de trabalho | Lock Workspace |  | `workspace.lock` | regra da UI (`menus/state.rs:19`) | executado pelo shell (UI) | crates/ui-egui/src/menu_catalog.rs:778 |
| ——— | ——— | | | | | |
| Ações† | Actions | ⌥F9 | `window.panel.actions` | sempre | executado pela UI | crates/ui-egui/src/menu_catalog.rs:780 |
| Ajustes† | Adjustments |  | `window.panel.adjustments` | sempre | mostra/oculta o painel | crates/ui-egui/src/menu_catalog.rs:781 |
| Configurações do pincel | Brush Settings | F5 | `window.panel.brushSettings` | sempre | mostra/oculta o painel | crates/ui-egui/src/menu_catalog.rs:782 |
| Pincéis† | Brushes |  | `window.panel.brushes` | sempre | mostra/oculta o painel | crates/ui-egui/src/menu_catalog.rs:783 |
| Canais† | Channels |  | `window.panel.channels` | sempre | executado pela UI | crates/ui-egui/src/menu_catalog.rs:784 |
| Caractere† | Character |  | `window.panel.character` | sempre | executado pela UI | crates/ui-egui/src/menu_catalog.rs:785 |
| Estilos de caractere | Character Styles |  | `window.panel.characterStyles` | sempre | executado pela UI | crates/ui-egui/src/menu_catalog.rs:786 |
| Origem da clonagem | Clone Source |  | `window.panel.cloneSource` | sempre | executado pela UI | crates/ui-egui/src/menu_catalog.rs:787 |
| Cor† | Color | F6 | `window.panel.color` | sempre | mostra/oculta o painel | crates/ui-egui/src/menu_catalog.rs:788 |
| Glifos† | Glyphs |  | `window.panel.glyphs` | sempre | executado pela UI | crates/ui-egui/src/menu_catalog.rs:789 |
| Degradês | Gradients |  | `window.panel.gradients` | sempre | executado pela UI | crates/ui-egui/src/menu_catalog.rs:790 |
| Histograma† | Histogram | F8 | `window.panel.histogram` | sempre | mostra/oculta o painel | crates/ui-egui/src/menu_catalog.rs:791 |
| Histórico† | History |  | `window.panel.history` | sempre | mostra/oculta o painel | crates/ui-egui/src/menu_catalog.rs:792 |
| Informações† | Info | F8 | `window.panel.info` | sempre | mostra/oculta o painel | crates/ui-egui/src/menu_catalog.rs:793 |
| Composições de camadas | Layer Comps |  | `window.panel.layerComps` | sempre | executado pela UI | crates/ui-egui/src/menu_catalog.rs:794 |
| Camadas† | Layers | F7 | `window.panel.layers` | sempre | mostra/oculta o painel | crates/ui-egui/src/menu_catalog.rs:795 |
| Registro de medidas | Measurement Log |  | `window.panel.measurementLog` | sempre | executado pela UI | crates/ui-egui/src/menu_catalog.rs:796 |
| Teclas modificadoras | Modifier Keys |  | `window.panel.modifierKeys` | sempre | executado pela UI | crates/ui-egui/src/menu_catalog.rs:797 |
| Navegador† | Navigator | F8 | `window.panel.navigator` | sempre | mostra/oculta o painel | crates/ui-egui/src/menu_catalog.rs:798 |
| Anotações | Notes |  | `window.panel.notes` | sempre | executado pela UI | crates/ui-egui/src/menu_catalog.rs:799 |
| Parágrafo† | Paragraph |  | `window.panel.paragraph` | sempre | executado pela UI | crates/ui-egui/src/menu_catalog.rs:800 |
| Estilos de parágrafo | Paragraph Styles |  | `window.panel.paragraphStyles` | sempre | executado pela UI | crates/ui-egui/src/menu_catalog.rs:801 |
| Demarcadores | Paths |  | `window.panel.paths` | sempre | executado pela UI | crates/ui-egui/src/menu_catalog.rs:802 |
| Padrões | Patterns |  | `window.panel.patterns` | sempre | executado pela UI | crates/ui-egui/src/menu_catalog.rs:803 |
| Propriedades† | Properties |  | `window.panel.properties` | sempre | mostra/oculta o painel | crates/ui-egui/src/menu_catalog.rs:804 |
| Formas† | Shapes |  | `window.panel.shapes` | sempre | executado pela UI | crates/ui-egui/src/menu_catalog.rs:805 |
| Estilos† | Styles |  | `window.panel.styles` | sempre | executado pela UI | crates/ui-egui/src/menu_catalog.rs:806 |
| Amostras† | Swatches | F6 | `window.panel.swatches` | sempre | mostra/oculta o painel | crates/ui-egui/src/menu_catalog.rs:807 |
| Linha do tempo† | Timeline |  | `window.panel.timeline` | sempre | executado pela UI | crates/ui-egui/src/menu_catalog.rs:808 |
| Predefinições de ferramentas | Tool Presets |  | `window.panel.toolPresets` | sempre | executado pela UI | crates/ui-egui/src/menu_catalog.rs:809 |
| ——— | ——— | | | | | |
| Opções† | Options |  | `window.panel.options` | sempre | mostra/oculta o painel | crates/ui-egui/src/menu_catalog.rs:811 |
| Ferramentas† | Tools |  | `window.panel.tools` | sempre | mostra/oculta o painel | crates/ui-egui/src/menu_catalog.rs:812 |
| Barra de tarefas contextual | Contextual Task Bar |  | `window.panel.contextualTaskBar` | sempre | mostra/oculta o painel | crates/ui-egui/src/menu_catalog.rs:813 |
| *(com documento aberto: separador + um item ✓ por documento aberto, na ordem das abas; `window.document.<n>`)* | | | | | | crates/ui-egui/src/menus/items.rs:317 |

### Ajuda† — Help

| pt-BR | English | macOS | Comando | Habilitado quando | Efeito | Fonte |
|---|---|---|---|---|---|---|
| Participe do Discord do ArtCraft…† | Join the ArtCraft Discord… |  | `help.discord` | sempre | executado pelo shell (UI) | crates/engine-core/src/shell_commands.rs:83 |
| Site do PhotoCraft | PhotoCraft Website |  | `help.website` | sempre | executado pelo shell (UI) | crates/engine-core/src/shell_commands.rs:84 |
| Site do ArtCraft† | ArtCraft Website |  | `help.artcraftWebsite` | sempre | executado pelo shell (UI) | crates/engine-core/src/shell_commands.rs:85 |
| PhotoCraft no GitHub | PhotoCraft on GitHub |  | `help.github` | sempre | executado pelo shell (UI) | crates/engine-core/src/shell_commands.rs:86 |
| Relatar um problema…† | Report an Issue… |  | `help.reportIssue` | sempre | executado pelo shell (UI) | crates/engine-core/src/shell_commands.rs:87 |
| Verificar atualizações… | Check for Updates… |  | `help.checkForUpdates` | sempre | executado pelo shell (UI) | crates/engine-core/src/shell_commands.rs:88 |
| ——— | ——— | | | | | |
| Informações do sistema… | System Info… |  | `help.systemInfo` | sempre | executado pelo shell (UI) | crates/engine-core/src/shell_commands.rs:89 |
| Sobre o PhotoCraft | About PhotoCraft |  | `help.about` | sempre | executado pelo shell (UI) | crates/engine-core/src/shell_commands.rs:90 |

## 3. Ferramentas

Fontes:
- a ordem e os grupos vêm de `TOOL_SECTIONS` (`crates/ui-egui/src/panels/toolbar.rs:36-63`) e de `DEFAULT_TOOLBAR` (`crates/engine-core/src/prefs.rs:1411-1434`), que estão na mesma ordem lida slot a slot;
- o rótulo, o ícone e a tecla de cada ferramenta vêm de `ToolCommand` (`crates/ui-egui/src/panels/tool_commands.rs:16-160`), equivalente a `TOOLS` em `crates/engine-core/src/shell_commands.rs:95-167`.

### 3.1 Layout e comportamento da barra de ferramentas

- **Coluna única** encaixada à esquerda (dock *Start*, 60 px; `registry.rs:337-365`). Não vira ícones nem divide coluna; pode flutuar ou ir para a direita (`registry.rs:283-293`). O número de colunas pode ser ajustado (`ui.set toolbarColumns`).
- **5 seções separadas por filetes**, com **22 slots**. Cada slot é um botão com *flyout*: mostra a última ferramenta usada do grupo e abre a lista do grupo ao clicar e segurar ou com o clique direito (`ToolRail`/`FlyoutButton` do framework; `toolbar.rs:30-35`).
- Uma **letra** escolhe a 1ª ferramenta do grupo que tem essa tecla, ou mantém a atual se ela já é do grupo. **⇧+letra** avança dentro do grupo, na ordem do layout e atravessando slots (`toolbar.rs:88-93`). Preferência "Usar tecla Shift para trocar ferramenta", ligada por padrão (§6).
- **Rodapé da barra**: botão "…" (gaveta Editar barra de ferramentas, também em `edit.toolbar`), cores de frente e fundo com trocar (X) e padrão (D), Máscara rápida (Q) e Modo de tela (F) (§4.17).
- **Edit › Toolbar** permite reordenar, ocultar e mover ferramentas para "Extra Tools". Fica salvo em `ToolbarCustomization` (`prefs.rs:1397-1500`).

Rótulos das seções (os nomes são nossos; o código não nomeia as seções):
1. Mover
2. Seleção, corte e medição
3. Retoque e pintura
4. Desenho e texto
5. Navegação

### 3.2 Catálogo na ordem exata

Na coluna Slot, ★ marca a ferramenta que o slot mostra por padrão; em negrito está a 1ª de cada slot. Ferramentas sem tecla única: Letreiro de linha única e de coluna única, Desfoque, Nitidez, Borrar, Pincel de ajuste, Adicionar, Excluir e Converter ponto de ancoragem.

| Seção | Slot | Ferramenta (pt-BR) | English | Tecla | Ícone | Comando | Fonte |
|---|---|---|---|---|---|---|---|
| 1 — Mover | 1 ★ | **Ferramenta Mover** | Move Tool | V | move | `tools.select.move` | crates/ui-egui/src/panels/tool_commands.rs:18 |
| 1 | 1 | Ferramenta Prancheta | Artboard Tool | V | artboard | `tools.select.artboard` | crates/ui-egui/src/panels/tool_commands.rs:20 |
| 2 — Seleção, corte e medição | 2 ★ | **Ferramenta Letreiro retangular** | Rectangular Marquee Tool | M | square-dashed | `tools.select.rectMarquee` | crates/ui-egui/src/panels/tool_commands.rs:22 |
| 2 | 2 | Ferramenta Letreiro elíptico | Elliptical Marquee Tool | M | ellipse_dashed | `tools.select.ellipseMarquee` | crates/ui-egui/src/panels/tool_commands.rs:24 |
| 2 | 2 | Ferramenta Letreiro de linha única | Single Row Marquee Tool |  | marquee_row | `tools.select.singleRowMarquee` | crates/ui-egui/src/panels/tool_commands.rs:26 |
| 2 | 2 | Ferramenta Letreiro de coluna única | Single Column Marquee Tool |  | marquee_column | `tools.select.singleColumnMarquee` | crates/ui-egui/src/panels/tool_commands.rs:28 |
| 2 | 3 ★ | **Ferramenta Laço†** | Lasso Tool | L | lasso | `tools.select.lasso` | crates/ui-egui/src/panels/tool_commands.rs:30 |
| 2 | 3 | Ferramenta Laço poligonal | Polygonal Lasso Tool | L | pentagon | `tools.select.polygonLasso` | crates/ui-egui/src/panels/tool_commands.rs:32 |
| 2 | 3 | Ferramenta Laço magnético | Magnetic Lasso Tool | L | lasso_magnetic | `tools.select.magneticLasso` | crates/ui-egui/src/panels/tool_commands.rs:34 |
| 2 | 4 ★ | **Ferramenta Seleção de objeto** | Object Selection Tool | W | square-dashed-mouse-pointer | `tools.select.objectSelection` | crates/ui-egui/src/panels/tool_commands.rs:127 |
| 2 | 4 | Ferramenta Seleção rápida | Quick Selection Tool | W | quick_selection | `tools.select.quickSelection` | crates/ui-egui/src/panels/tool_commands.rs:125 |
| 2 | 4 | Ferramenta Varinha mágica | Magic Wand Tool | W | wand_sparkles | `tools.select.magicWand` | crates/ui-egui/src/panels/tool_commands.rs:36 |
| 2 | 5 ★ | **Ferramenta Corte demarcado** | Crop Tool | C | crop | `tools.select.crop` | crates/ui-egui/src/panels/tool_commands.rs:38 |
| 2 | 5 | Ferramenta Corte demarcado em perspectiva | Perspective Crop Tool | C | perspective_crop | `tools.select.perspectiveCrop` | crates/ui-egui/src/panels/tool_commands.rs:40 |
| 2 | 5 | Ferramenta Fatia† | Slice Tool | C | slice_knife | `tools.select.slice` | crates/ui-egui/src/panels/tool_commands.rs:166 |
| 2 | 5 | Ferramenta Seleção de fatia | Slice Select Tool | C | slice_select | `tools.select.sliceSelect` | crates/ui-egui/src/panels/tool_commands.rs:168 |
| 2 | 6 ★ | **Ferramenta Quadro** | Frame Tool | K | frame_placeholder | `tools.select.frame` | crates/ui-egui/src/panels/tool_commands.rs:170 |
| 2 | 7 ★ | **Ferramenta Conta-gotas†** | Eyedropper Tool | I | pipette | `tools.select.eyedropper` | crates/ui-egui/src/panels/tool_commands.rs:42 |
| 2 | 7 | Color Sampler Tool∅ | Color Sampler Tool | I | sampler | `tools.select.colorSampler` | crates/ui-egui/src/panels/tool_commands.rs:44 |
| 2 | 7 | Ferramenta Régua | Ruler Tool | I | ruler | `tools.select.ruler` | crates/ui-egui/src/panels/tool_commands.rs:46 |
| 2 | 7 | Ferramenta Anotação | Note Tool | I | message-square | `tools.select.note` | crates/ui-egui/src/panels/tool_commands.rs:48 |
| 2 | 7 | Ferramenta Contagem | Count Tool | I | target | `tools.select.count` | crates/ui-egui/src/panels/tool_commands.rs:50 |
| 3 — Retoque e pintura | 8 ★ | **Ferramenta Pincel de recuperação para manchas** | Spot Healing Brush Tool | J | bandage | `tools.select.spotHealing` | crates/ui-egui/src/panels/tool_commands.rs:93 |
| 3 | 8 | Ferramenta Remover | Remove Tool | J | bandage_sparkle | `tools.select.remove` | crates/ui-egui/src/panels/tool_commands.rs:91 |
| 3 | 8 | Ferramenta Pincel de recuperação | Healing Brush Tool | J | bandage | `tools.select.healing` | crates/ui-egui/src/panels/tool_commands.rs:95 |
| 3 | 8 | Ferramenta Correção | Patch Tool | J | lasso_select | `tools.select.patch` | crates/ui-egui/src/panels/tool_commands.rs:97 |
| 3 | 8 | Ferramenta Mover sensível ao conteúdo | Content-Aware Move Tool | J | arrow-left-right | `tools.select.contentAwareMove` | crates/ui-egui/src/panels/tool_commands.rs:99 |
| 3 | 8 | Ferramenta Olhos vermelhos | Red Eye Tool | J | eye | `tools.select.redEye` | crates/ui-egui/src/panels/tool_commands.rs:101 |
| 3 | 9 ★ | **Ferramenta Pincel** | Brush Tool | B | brush | `tools.select.brush` | crates/ui-egui/src/panels/tool_commands.rs:52 |
| 3 | 9 | Ferramenta Lápis† | Pencil Tool | B | pencil | `tools.select.pencil` | crates/ui-egui/src/panels/tool_commands.rs:54 |
| 3 | 9 | Ferramenta Substituição de cor | Color Replacement Tool | B | brush_replace | `tools.select.colorReplacement` | crates/ui-egui/src/panels/tool_commands.rs:58 |
| 3 | 9 | Ferramenta Pincel misturador | Mixer Brush Tool | B | palette | `tools.select.mixerBrush` | crates/ui-egui/src/panels/tool_commands.rs:56 |
| 3 | 10 ★ | **Ferramenta Carimbo** | Clone Stamp Tool | S | stamp | `tools.select.cloneStamp` | crates/ui-egui/src/panels/tool_commands.rs:103 |
| 3 | 10 | Ferramenta Carimbo de padrão | Pattern Stamp Tool | S | grid | `tools.select.patternStamp` | crates/ui-egui/src/panels/tool_commands.rs:105 |
| 3 | 11 ★ | **Ferramenta Pincel do histórico** | History Brush Tool | Y | history-brush | `tools.select.historyBrush` | crates/ui-egui/src/panels/tool_commands.rs:107 |
| 3 | 11 | Ferramenta Pincel do histórico da arte | Art History Brush Tool | Y | sparkles | `tools.select.artHistoryBrush` | crates/ui-egui/src/panels/tool_commands.rs:109 |
| 3 | 12 ★ | **Ferramenta Borracha†** | Eraser Tool | E | eraser | `tools.select.eraser` | crates/ui-egui/src/panels/tool_commands.rs:60 |
| 3 | 12 | Ferramenta Borracha de plano de fundo | Background Eraser Tool | E | eraser_background | `tools.select.backgroundEraser` | crates/ui-egui/src/panels/tool_commands.rs:62 |
| 3 | 12 | Ferramenta Borracha mágica | Magic Eraser Tool | E | eraser_magic | `tools.select.magicEraser` | crates/ui-egui/src/panels/tool_commands.rs:64 |
| 3 | 13 ★ | **Ferramenta Degradê** | Gradient Tool | G | gradient | `tools.select.gradient` | crates/ui-egui/src/panels/tool_commands.rs:66 |
| 3 | 13 | Ferramenta Lata de tinta | Paint Bucket Tool | G | paint_bucket | `tools.select.paintBucket` | crates/ui-egui/src/panels/tool_commands.rs:68 |
| 3 | 14 ★ | **Ferramenta Desfoque** | Blur Tool |  | droplet | `tools.select.blur` | crates/ui-egui/src/panels/tool_commands.rs:111 |
| 3 | 14 | Ferramenta Nitidez | Sharpen Tool |  | triangle | `tools.select.sharpen` | crates/ui-egui/src/panels/tool_commands.rs:113 |
| 3 | 14 | Ferramenta Borrar | Smudge Tool |  | pointer | `tools.select.smudge` | crates/ui-egui/src/panels/tool_commands.rs:115 |
| 3 | 15 ★ | **Adjustment Brush Tool∅** | Adjustment Brush Tool |  | adjustment_layer | `tools.select.adjustmentBrush` | crates/ui-egui/src/panels/tool_commands.rs:117 |
| 3 | 16 ★ | **Ferramenta Subexposição** | Dodge Tool | O | lollipop | `tools.select.dodge` | crates/ui-egui/src/panels/tool_commands.rs:119 |
| 3 | 16 | Ferramenta Superexposição | Burn Tool | O | flame | `tools.select.burn` | crates/ui-egui/src/panels/tool_commands.rs:121 |
| 3 | 16 | Ferramenta Esponja | Sponge Tool | O | cloud | `tools.select.sponge` | crates/ui-egui/src/panels/tool_commands.rs:123 |
| 4 — Desenho e texto | 17 ★ | **Ferramenta Caneta†** | Pen Tool | P | pen_tool | `tools.select.pen` | crates/ui-egui/src/panels/tool_commands.rs:136 |
| 4 | 17 | Ferramenta Caneta de forma livre | Freeform Pen Tool | P | pen_freeform | `tools.select.freeformPen` | crates/ui-egui/src/panels/tool_commands.rs:138 |
| 4 | 17 | Ferramenta Caneta de curvatura | Curvature Pen Tool | P | pen_curvature | `tools.select.curvaturePen` | crates/ui-egui/src/panels/tool_commands.rs:140 |
| 4 | 17 | Ferramenta Adicionar ponto de ancoragem | Add Anchor Point Tool |  | pen_add_anchor | `tools.select.addAnchorPoint` | crates/ui-egui/src/panels/tool_commands.rs:142 |
| 4 | 17 | Ferramenta Excluir ponto de ancoragem | Delete Anchor Point Tool |  | pen_delete_anchor | `tools.select.deleteAnchorPoint` | crates/ui-egui/src/panels/tool_commands.rs:144 |
| 4 | 17 | Ferramenta Converter ponto | Convert Point Tool |  | convert_point | `tools.select.convertPoint` | crates/ui-egui/src/panels/tool_commands.rs:146 |
| 4 | 18 ★ | **Ferramenta Texto horizontal** | Horizontal Type Tool | T | type | `tools.select.type` | crates/ui-egui/src/panels/tool_commands.rs:70 |
| 4 | 18 | Ferramenta Texto vertical† | Vertical Type Tool | T | type-vertical | `tools.select.verticalType` | crates/ui-egui/src/panels/tool_commands.rs:72 |
| 4 | 18 | Ferramenta Máscara de texto vertical | Vertical Type Mask Tool | T | type_mask_vertical | `tools.select.verticalTypeMask` | crates/ui-egui/src/panels/tool_commands.rs:76 |
| 4 | 18 | Ferramenta Máscara de texto horizontal | Horizontal Type Mask Tool | T | type_mask | `tools.select.horizontalTypeMask` | crates/ui-egui/src/panels/tool_commands.rs:74 |
| 4 | 19 ★ | **Ferramenta Seleção de demarcador** | Path Selection Tool | A | mouse_pointer_2 | `tools.select.pathSelection` | crates/ui-egui/src/panels/tool_commands.rs:148 |
| 4 | 19 | Ferramenta Seleção direta | Direct Selection Tool | A | direct_select | `tools.select.directSelection` | crates/ui-egui/src/panels/tool_commands.rs:150 |
| 4 | 20 ★ | **Ferramenta Retângulo†** | Rectangle Tool | U | rectangle-horizontal | `tools.select.rectangle` | crates/ui-egui/src/panels/tool_commands.rs:152 |
| 4 | 20 | Ferramenta Elipse† | Ellipse Tool | U | circle | `tools.select.ellipseShape` | crates/ui-egui/src/panels/tool_commands.rs:154 |
| 4 | 20 | Ferramenta Triângulo | Triangle Tool | U | triangle | `tools.select.triangle` | crates/ui-egui/src/panels/tool_commands.rs:156 |
| 4 | 20 | Ferramenta Polígono† | Polygon Tool | U | pentagon | `tools.select.polygon` | crates/ui-egui/src/panels/tool_commands.rs:158 |
| 4 | 20 | Star Tool∅ | Star Tool | U | star | `tools.select.star` | crates/ui-egui/src/panels/tool_commands.rs:160 |
| 4 | 20 | Ferramenta Linha | Line Tool | U | slash | `tools.select.line` | crates/ui-egui/src/panels/tool_commands.rs:162 |
| 4 | 20 | Ferramenta Forma personalizada | Custom Shape Tool | U | cloud | `tools.select.customShape` | crates/ui-egui/src/panels/tool_commands.rs:164 |
| 5 — Navegação | 21 ★ | **Ferramenta Mão†** | Hand Tool | H | hand | `tools.select.hand` | crates/ui-egui/src/panels/tool_commands.rs:85 |
| 5 | 21 | Ferramenta Girar visualização | Rotate View Tool | R | compass | `tools.select.rotateView` | crates/ui-egui/src/panels/tool_commands.rs:87 |
| 5 | 22 ★ | **Ferramenta Zoom†** | Zoom Tool | Z | zoom_in | `tools.select.zoom` | crates/ui-egui/src/panels/tool_commands.rs:89 |

### 3.3 Barra de opções por ferramenta

Fonte geral: `crates/ui-egui/src/panels/options_bar.rs:194` (`body`). Caminhos abaixo relativos a `crates/` (`ui/` = `ui-egui/src/`). Rótulos: inglês do código → pt-BR pelo lookup `tr` (linha de contexto vazio em `photocraft.tsv`; **†** = veio de `common.tsv`; **∅** = sem tradução, o app mostra o inglês). Padrões vêm de `ToolOptions::default()` (`ui/state/tool_options.rs:473-610`) e `BrushSettings::default()` (`paint/src/brush.rs:643`) quando o código os dá.

**Partes fixas da barra (toda ferramenta)**

| Posição | Controle | Comportamento | Fonte |
|---|---|---|---|
| início | **Início†** (Home), botão alternável | mostra/oculta a tela inicial; desabilitado sem documentos com "auto mostrar início" ligado | `ui/panels/options_bar.rs:265-290`, `:296` |
| 2º | ícone da ferramenta atual | clique direito → menu "Tool": **Redefinir ferramenta** (`tool.reset`) / **Redefinir todas as ferramentas** (`tool.resetAll`, pede confirmação — `shell_commands.rs:12`); acinzentado durante Distorção (warp) | `ui/panels/options_bar.rs:299-305`, `:28-45` |
| fim | botão Pesquisar (dica "Search for tools, help, and more") → `edit.search` | `ui/panels/options_bar.rs:138-148` |
| fim | **Escolher espaço de trabalho** ∅ ("Choose a Workspace"), botão-menu | itens = comandos de Janela › Espaço de trabalho | `ui/panels/options_bar.rs:150-153` |
| conforme o estado | par **Confirmar/Cancelar** (✓ / ⊘) | aparece só com edição pendente: Simetria, Corte demarcado ("Commit/Cancel current crop operation" ∅), Corte em perspectiva ("Commit" ∅ / Cancelar†), Remover ("Apply the removal" ∅), Mover sensível ao conteúdo ("Commit/Cancel transform" ∅), Texto | `ui/panels/options_bar.rs:76-95`, `ui/tools/retouch_ui/bar.rs:63-65` |

Ordem de substituição: com Transformação livre aberta a barra inteira vira a barra de transformação (`ui/tools/transform_tool/options_bar.rs:24`, controles do framework `craft`); idem Simetria e os espaços de Distorção (`options_bar.rs:197-205`). Ferramentas "tipo pincel" que não são Pincel/Lápis/Misturador/Borracha/Pincel de ajuste (e a Seleção rápida) ganham primeiro o **seletor de predefinição de pincel** + botão **Configurações do pincel** (abre `window.panel.brushSettings`) (`options_bar.rs:211-216`, `ui/tools/brush_picker.rs:241`, `:366`).

**Controles por ferramenta (ordem do `DEFAULT_TOOLBAR`, `engine-core/src/prefs.rs:1411`)**

Tipos: [seg] = botões segmentados; [num] = campo numérico (faixa; padrão); [menu] = lista; [cx] = caixa de seleção; [btn] = botão; [tog] = botão alternável só-ícone; *dica* = texto apagado.

| Ferramenta | Controles na barra, em ordem | Fonte |
|---|---|---|
| **Ferramenta Mover** / Move | [cx]+[menu] **Seleção automática:** (padrão ligado; alvo Grupo / **Camada†** = padrão `layer`) · [cx] **Mostrar controles de transformação** (desligado) · faixa de alinhamento + botão **Opções†** com itens marcáveis *Mostrar limites da camada ao passar o cursor* (lig.), *Expandir grupo de camadas ao clicar* (lig.), *Mostrar limites ao passar o cursor em Camadas* (lig.) | `ui/panels/options_bar/navigate.rs:23-33`, `ui/tools/align_bar.rs:67-89` |
| **Ferramenta Prancheta** / Artboard | `ArtboardBar` do framework (tamanho/predefinições — campos não determinados: estão em craft-libs) + botão **Opções†** (menu) | `ui/tools/artboard_tool.rs:309`, `ui/tools/artboard_tool/bar.rs:271-281` |
| **Letreiro retangular / elíptico / linha única / coluna única** (Marquee) | [seg] modo de seleção ∅ (Nova / Adicionar / Subtrair / Interseção; rótulos do framework) · [num] **Difusão†** (0–1000 px; 0) · [cx] **Suavização de serrilhado** (lig.; acinzentada exceto no Elíptico) · células Estilo/L/⇄/A (`ConstraintFields` do framework: Normal / Proporção fixa / Tamanho fixo; unidades Pixels, Polegadas, Centímetros, Milímetros, Pontos, Paicas, Porcentagem; padrão Normal 1×1 px; acinzentadas em linha/coluna única) · [btn] **Selecionar e mascarar…** (`select.selectAndMask`) | `ui/panels/options_bar/selection.rs:184-197`, `:57-66`, `:100-104`, `:125-161` |
| **Laço† / Laço poligonal / Laço magnético** | [seg] modo · [num] Difusão† · [cx] Suavização de serrilhado · (só Magnético) [num] **Largura†** (1–256 px; dica "[ e ] alteram"), [num] **Contraste†** (1–100 %), [num] **Frequência†** (0–100), [tog] *Usar a pressão da mesa digitalizadora para alterar a largura da caneta* — padrões do Magnético: não determinado (`MagneticSettings::default()` está no framework) · [btn] Selecionar e mascarar… · *dica*: Laço "Hold Alt while drawing for straight segments"; contorno aberto "Click the first point or press ↩ to close · Esc cancels" (Magnético acrescenta "⌫ removes a point") | `ui/panels/options_bar/selection.rs:204-276` |
| **Seleção de objeto** / Object Selection | [seg] modo · [btn] **Atualizar†** + [btn-menu] "Set additional options" ∅: *Localizador de objetos* (lig.), *Object Subtract* ∅ (lig.), *Auto Refresh* ∅ / *Manual Refresh* ∅ (Auto) · [cx] **Usar amostra de todas as camadas** · [cx] **Hard Edge** ∅ (lig.) · [btn] **Selecionar assunto** (`select.subject`) | `ui/tools/retouch_ui/bar/select.rs:40-85` |
| **Seleção rápida** / Quick Selection | seletor de pincel · [cx] Usar amostra de todas as camadas · [cx] **Aprimorar borda** (desl.) · *dica* "⌥ to subtract" · [btn] Selecionar assunto | `ui/tools/retouch_ui/bar/select.rs:26-33` |
| **Varinha mágica** / Magic Wand | [seg] modo · [menu] **Tamanho da amostra†** (framework `SampleSizeSelect`; padrão 1 px = Ponto) · [num] **Tolerância†** (0–255; 32) · [cx] Suavização de serrilhado (lig.) · [cx] **Contíguo** (lig.) · [cx] Usar amostra de todas as camadas · [btn] Selecionar assunto · [btn] Selecionar e mascarar… | `ui/panels/options_bar/selection.rs:280-307` |
| **Corte demarcado** / Crop | `CropBar` do framework: predefinições de proporção (+ do usuário), Endireitar, Redefinir, entrada "Seleção", ajuda de preenchimento; campos/padrões não determinados (`CropSettings` em craft-libs) · ✓/⊘ quando pendente | `ui/tools/crop_ui/bar.rs:13-30`, `:111` |
| **Corte demarcado em perspectiva** | `PerspectiveCropBar` do framework (L/A/resolução — `CropSizeFields`) + [cx] grade (lig.) | `ui/tools/perspective_crop_ui.rs:205-215` |
| **Fatia† / Seleção de fatia** | `SliceBar` do framework (modo Fatia ou Selecionar; respeita Exibir › Travar fatias) | `ui/tools/slice_ui.rs:345-356` |
| **Ferramenta Quadro** / Frame | [seg] "Frame shape" ∅: retângulo / elipse / triângulo / polígono / personalizado · [num] **Lados** "#" (3–100; só polígono) · seletor de forma (só personalizado) · traçado do quadro | `ui/tools/frame_tool.rs:813-850` |
| **Conta-gotas†** / Eyedropper | `EyedropperBar` do framework (Tamanho da amostra, Amostra; padrões em craft-libs) | `ui/tools/eyedropper_ui.rs:12-18` |
| **Color Sampler Tool** ∅ | `SamplerOptions` do framework: Tamanho da amostra (compartilhado com o Conta-gotas) + **Limpar tudo†** (`view.colorSamplers.clear`) | `ui/tools/analysis/bars.rs:206-214` |
| **Ferramenta Régua** / Ruler | `RulerBar` do framework: leitura, *Usar escala de medição*, **Endireitar camada** (`image.analysis.straightenLayer`), Limpar | `ui/tools/analysis/bars.rs:84-105` |
| **Ferramenta Anotação** / Note | [texto] **Autor†** · amostra **Cor†** · [btn] **Limpar tudo†** · [tog] *Mostrar ou ocultar o painel Anotações* | `ui/tools/analysis/bars.rs:183-199` |
| **Ferramenta Contagem** / Count | leitura "Count: {n}" · [menu] **Grupo** (grupos + Renomear…†) · [btn] visibilidade do grupo · [btn] novo grupo · [btn] excluir grupo · [btn] **Limpar†** · amostra de cor do grupo · [num] **Tamanho do marcador** (1–10) · [num] **Tamanho dos rótulos** (8–72) | `ui/tools/analysis/bars.rs:27-29`, `:107-166` |
| **Pincel de recuperação para manchas** / Spot Healing | seletor de pincel · [rádio] **Tipo†**: Sensível ao conteúdo (padrão) / Criar textura / Correspondência por proximidade · [cx] Usar amostra de todas as camadas | `ui/tools/retouch_ui/bar/heal.rs:122-134` |
| **Ferramenta Remover** / Remove | seletor de pincel · [cx] "Sample all layers" ∅ · [cx] **Remover após cada traço** (lig.) · [cx] **Criar nova camada** (desl.; só com alvo de pixels) · ✓/⊘ com traço pendente | `ui/tools/retouch_ui/bar/heal.rs:70-78` |
| **Pincel de recuperação** / Healing | seletor de pincel · [menu] **Modo†** (Normal, Substituir†, —, Multiplicação, Tela, Escurecer, Clarear, —, Cor, Luminosidade) · [cx] **Alinhado** (lig.) · [menu] **Sample** ∅: Camada atual (padrão) / Atual e abaixo / Todas as camadas · *dica* "⌥-click to set the source" | `ui/panels/options_bar.rs:310-357`, `ui/panels/options_bar/fill.rs:25-42`, `ui/tools/retouch_ui/bar/heal.rs:137-150` |
| **Ferramenta Correção** / Patch | [seg] modo de seleção · [menu] **Correção**: Normal† (padrão) / Sensível ao conteúdo · Normal → [rádio] Origem† (padrão) / Destino†; Sensível → [num] **Structure** ∅ (1–7; 4), [num] **Cor†** (0–10; 0), [cx] Usar amostra… · *dica* "Lasso around an area, then drag the selection" | `ui/tools/retouch_ui/bar/heal.rs:81-99` |
| **Mover sensível ao conteúdo** | [seg] modo · [menu] **Modo†**: Mover† / Estender (padrão Mover) · [num] Structure ∅ (1–7; 4) · [num] Cor† (0–10; 0) · [cx] Usar amostra… · [cx] **Transformar ao soltar** (lig.) · *dica* | `ui/tools/retouch_ui/bar/heal.rs:102-118` |
| **Ferramenta Olhos vermelhos** | [num] **Tamanho da pupila** (1–100; 50) · [num] **Quantidade de escurecimento** (0–100; 50) · *dica* "Click a red pupil to neutralize it" | `ui/tools/retouch_ui/bar/history.rs:170-176` |
| **Pincel / Lápis† / Pincel misturador** | seletor de pincel + Configurações do pincel · `PaintBar` do framework: [menu] **Modo†** (modos de mesclagem com **Atrás** e **Limpar†** após Dissolver — só Pincel/Lápis), [num] **Opacidade†** (1–100 %; 100), [num] **Fluxo** (1–100 %; 100; não no Lápis), aerógrafo (acúmulo; desl.), [num] **Suavização** (opções: corda puxada, recuperar, ajustar ao zoom), pressão p/ opacidade e p/ tamanho (desl.), Lápis: *Apagamento automático* (desl.); Misturador: carga/limpar, Úmido/Carga/Mistura/Fluxo, combinação, *Usar amostra de todas as camadas* · menu de Simetria (Pincel, Lápis, Borracha) | `ui/panels/options_bar/paint.rs:283-345`, `:97-140`; ordem/rótulos exatos do `PaintBar`: não determinado (craft-libs) |
| **Substituição de cor** / Color Replacement | seletor de pincel · [num] **Ângulo†** (−180–180) · [tog] pressão p/ tamanho · [menu] **Modo†**: Matiz† / Saturação† / Cor† (padrão) / Luminosidade† · [seg] amostragem: **contínua** (padrão) / **uma vez** / **amostra do plano de fundo** · [menu] "Limits" ∅: Não contíguo / Contíguo (padrão) / Indicação de arestas · [num] **Tolerância†** (1–100 %; 30) · [cx] Suavização de serrilhado (lig.) | `ui/tools/retouch_ui/bar/tone.rs:193-215` |
| **Carimbo** / Clone Stamp | seletor de pincel · [menu] Modo† (dica "Painting Mode"; "Normal" vira **Limiar†** em Cores indexadas) · [num] Opacidade† (1–100 % inteiro) · [num] Fluxo (1–100 %) · [cx] Alinhado (lig.) · [menu] Sample ∅ (Camada atual) · *dica* ⌥-clique | `ui/panels/options_bar.rs:310-370`, `ui/tools/retouch_ui/bar/heal.rs:137-150` |
| **Carimbo de padrão** | seletor de pincel · [menu] Modo† (com Atrás) · Opacidade† · Fluxo · [cx] Alinhado (lig.) · [cx] **Impressionista** (desl.) · [menu] **Padrão†** (ou *No patterns*) · [num] **Escala†** (1–1000 %; 100) · [num] **Ângulo†** (−180–180°; 0) | `ui/panels/options_bar.rs:355-370`, `ui/tools/retouch_ui/bar/history.rs:146-167` |
| **Pincel do histórico** | seletor de pincel · Modo† · [num] Opacidade† (1–100) · [num] Fluxo (1–100) · legenda da origem ("Paints from the document's opening state" / "Source: {name}") | `ui/panels/options_bar.rs:370-400`, `ui/tools/retouch_ui/bar/history.rs:54-62` |
| **Pincel do histórico da arte** | seletor de pincel · [num] Opacidade† (1–100 %) + [tog] pressão p/ opacidade · [menu] **Estilo†**: Curto cerrado (padrão), Tight Medium, Tight Long, Loose Medium, Loose Long, Dab, Tight Curl, Loose Curl · [num] **Área†** (0–500 px; 50) · [num] **Tolerância†** (0–100; 0) · [num] Ângulo† + [tog] pressão p/ tamanho | `ui/panels/options_bar.rs:376-388`, `ui/tools/retouch_ui/bar/history.rs:65-130` |
| **Borracha†** / Eraser | seletor de pincel (desativado no modo Bloco) · `PaintBar` com [menu] modo Pincel (padrão) / Lápis / Bloco · Opacidade/Fluxo/Suavização · *Apagar para histórico* (desl.) · Simetria | `ui/panels/options_bar/paint.rs:60-75`, `:283-300` |
| **Borracha de plano de fundo** | seletor de pincel · [seg] amostragem: contínua (padrão) / uma vez / amostra do plano de fundo · [menu] **Limites:** Não contíguo / Contíguo (padrão) / Indicação de arestas · [num] **Tolerância:†** (1–100 %; 50) · [num] Ângulo† (−180–180) · [cx] **Proteger a cor de primeiro plano** (desl.) · [tog] pressão p/ tamanho | `ui/tools/eraser_ui.rs:181-252` |
| **Borracha mágica** | [num] Tolerância:† (0–255; 32) · [cx] Suavização de serrilhado · [cx] Contíguo · [cx] Usar amostra de todas as camadas · [num] Opacidade:† (1–100 %; 100) | `ui/tools/eraser_ui.rs:170-179` |
| **Ferramenta Degradê** / Gradient | [menu] modo: Degradê / "Classic gradient" ∅ (padrão Degradê) · amostra **Seletor de degradê** (clique abre o Editor) + seta de predefinições · [seg] "Gradient style" ∅ (padrão Linear; estilos de `GradientStyle::ALL`, framework) · (só Clássico) [menu] Modo† (Modo de mesclagem†) + [num] Opacidade† (1–100 %; 100) · [cx] **Inverter†** (desl.) · [cx] **Pontilhamento** (lig.) | `ui/tools/gradient_ui/bar.rs:40-96` |
| **Lata de tinta** / Paint Bucket | [menu] Origem†: **Primeiro plano** (padrão) / Padrão† · [menu] Modo† (dica "Fill Mode"; com Atrás e Limpar†) · [num] Opacidade† (1–100 % inteiro; 100) · [num] Tolerância† (0–255 inteiro; 32) · [cx] Suavização de serrilhado (lig.) · [cx] Contíguo (lig.) · [cx] **Todas as camadas** (desl.) | `ui/panels/options_bar/fill.rs:99-160` |
| **Desfoque / Nitidez / Borrar** | seletor de pincel · [menu] Modo† (Borrar: dica "Painting Mode"; padrão Normal) · [num] **Intensidade†** (1–100 %; 50) · [num] Ângulo† (Borrar trunca frações; Nitidez) · [cx] Usar amostra de todas as camadas · Nitidez: [cx] **Proteger detalhes** (lig.) · Borrar: [cx] **Pintura com o dedo** (desl.) | `ui/tools/retouch_ui/bar/tone.rs:148-190` |
| **Adjustment Brush Tool** ∅ | [menu] "Adjustment:" ∅ (tipo; padrão `DEFAULT_KIND` do engine; itens acinzentados por modo/profundidade) · [seg] "Mask mode" ∅ (+ adicionar / − subtrair; padrão adicionar) · [tog] pressão p/ tamanho · [btn] escolher objeto · [cx] **Sobrepor†** (desl.) · [num] Opacidade:† (1–100 %) + [tog] pressão · [num] "Flow:" ∅ (1–100 %) + [tog] aerógrafo | `ui/tools/adjustment_brush.rs:115-185` |
| **Subexposição / Superexposição** (Dodge/Burn) | seletor de pincel · [menu] **Intervalo†**: Sombras† / Meios-tons† (padrão) / Realces† · [num] **Exposição†** (1–100 %; 50) · [num] Ângulo† · [cx] **Proteger tons** (lig.) · [tog] pressão p/ tamanho | `ui/tools/retouch_ui/bar/tone.rs:36-60` |
| **Esponja** / Sponge | seletor de pincel · [menu] Modo†: Dessaturar† (padrão) / Saturar · [num] Fluxo (1–100 %; 50) · [cx] **Vibração†** (lig.) | `ui/tools/retouch_ui/bar/tone.rs:69-75` |
| **Caneta† / Caneta de forma livre / Caneta de curvatura** | [menu] modo Forma/Demarcador (Pixels não é oferecido; padrão Demarcador) · (modo Forma) Preenchimento:†/Traçado:† + largura/estilo do traço + **W:†**/H: ∅ (leitura) · alinhar bordas · menus Operações / Alinhamento / Organização de demarcador · (Caneta) engrenagem "Set additional pen and path options" ∅ + [cx] **Adicionar/excluir automaticamente** (lig.) · (Forma livre) [num] **Ajuste de curva:** (0,5–10 px; 2) + *dica* · (Curvatura) *dica* | `ui/tools/vector_ui/options.rs:162-240` |
| **Adicionar / Excluir ponto de ancoragem** | só *dica* "No options for the … Tool." | `ui/tools/vector_ui/options.rs:87-93` |
| **Converter ponto** | não determinado: não aparece em `options_bar` (`vector_ui/options.rs:57-63` não a inclui) → barra só com as partes fixas | `ui/tools/vector_ui/options.rs:56-64` |
| **Texto horizontal / vertical / máscaras** | `TypeBar` do framework: família, estilo, tamanho, suavização, alinhamento, cor, **Deformar texto** (`type.warpText`), botão painéis (`window.panel.character`); padrões Inter / Regular / 50 / "sharp" / esquerda | `ui/tools/type_tool/options_bar.rs:7-38`; padrões `ui/state/tool_options.rs:501-505` |
| **Seleção de demarcador / Seleção direta** | menu Operações de demarcador (se há demarcadores ativos) · sem forma alvo: *dica* "Drag to move the selected path"; com forma: mesmas opções de forma (abaixo) | `ui/tools/vector_ui/options.rs:74-86` |
| **Retângulo† / Elipse† / Triângulo / Polígono† / Star Tool ∅ / Linha / Forma personalizada** | [menu] modo (Forma padrão / Demarcador / Pixels; com Demarcador: botões "Criar") · Preenchimento:†/Traçado:†/W:†/H: ∅ (`shape_options`) · [num] **Raio†** (cantos) / **Lados** (Polígono/Estrela, 3–20; 5) / **Espessura†** (Linha; 1 px) · menus Operações/Alinhamento/Organização · Retângulo: engrenagem de restrições (`BoxConstraintsPopover`) · Linha: setas (início/fim desl., largura 5, comprimento 10, concavidade 0) · **Alinhar bordas** (lig.) | `ui/tools/vector_ui/options.rs:96-160`, `ui/tools/shape_options.rs:170-231`, `:310` |
| **Ferramenta Mão† / Girar visualização / Zoom†** | `NavigateBar` do framework: Mão → *Rolar todas as janelas* (desl.) + 100 % / Ajustar à tela / Preencher tela; Zoom → Ampliar/Reduzir (padrão Ampliar), *Redimensionar janelas*, *Zoom contínuo* (lig.), botões de vista; Girar → ângulo + Redefinir | `ui/panels/options_bar/navigate.rs:49-80` |


## 4. Painéis e espaço de trabalho

### 4.1 Layout padrão: espaço "Essenciais" (*Essentials*)

O primeiro lançamento e Redefinir espaço de trabalho mostram Essenciais (`default_workspace`, `crates/ui-egui/src/panels/registry.rs:401-404`). O layout completo é montado por `full_layout` (`registry.rs:348-366`), e cada espaço predefinido só fecha o que não mostra (`preset`, `:389-399`).

**Da esquerda para a direita:**

1. **Barra de ferramentas**: sozinha numa coluna encaixada à esquerda, com 60 px (`TOOLBAR_DOCK_WIDTH`, `:336`).
2. **Área do documento**: abas de documento sobre o canvas, com cerca de 80% da largura (`SplitSize::Ratio(0.8)`, `:355`). Abaixo dela fica a Linha do tempo (220 px, `:315`), fechada em Essenciais.
3. **Dock à direita**, com duas colunas:
   - **Coluna de ícones** (recolhida), junto ao canvas. Tem os grupos, de cima para baixo:
     1. **Navegador** | Histograma | Informações
     2. **Histórico** | Ações | Composições de camadas
     3. **Pincéis**
   - **Coluna expandida**, na borda da janela. Tem os grupos de abas, de cima para baixo (`EXPANDED_GROUPS`, `:333`):
     1. **Cor** | Amostras | Degradês | Padrões (aba da frente: Cor)
     2. **Propriedades** | Ajustes
     3. *(Caractere | Parágrafo: existe, mas Essenciais o fecha)*
     4. **Camadas** | Canais | Demarcadores

   Em negrito está a aba da frente de cada grupo. Os grupos vêm de `LEGACY_GROUPS`, `:304-312`. O teste `essentials_keeps_navigator_history_and_brushes_as_icons` (`panel_docking/tests.rs:363-374`) confirma que Cor, Propriedades e Camadas aparecem na frente, enquanto Navegador, Histórico e Pincéis ficam abertos como ícones.

**Painéis flutuantes** (fechados em Essenciais), cada um na sua janela:
- Estilos, Formas, Predefinições de ferramentas, Origem da clonagem, Estilos de caractere e de parágrafo, Glifos, Configurações do pincel, Teclas modificadoras e Editor de degradê abrem em (400, 140);
- Registro de medidas e Anotações ficam ancorados à direita de uma janela de referência de 1440 px (`float_rect`, `:320-330`).

**Acima do canvas:**
- a barra de menus;
- a barra de opções da ferramenta, que começa com Início e o ícone da ferramenta e termina com Pesquisar e o seletor de espaço de trabalho (§3.3).

**Embaixo:** a barra de status (§4.15).

**Outros espaços predefinidos** (`preset_panels`, `:368-386`). Todos mostram a barra de ferramentas e os grupos inteiros:

| Espaço | Grupos mostrados |
|---|---|
| Fotografia | Navegador, Histórico, Propriedades, Camadas |
| Pintura | Cor, Camadas |
| Pixel art | Cor, Navegador, Camadas |
| Gráficos e Web | Propriedades, Caractere, Camadas |
| Movimento | Propriedades, Camadas + Linha do tempo |

O usuário salva espaços próprios com Janela › Espaço de trabalho › Novo… e pode bloqueá-los. Um espaço pode capturar também atalhos, menus e barra de ferramentas (`EXTRAS`, `menus/workspace_ui.rs:61`).


> **Aviso geral sobre os painéis.** Quase todos os painéis do PhotoCraft são *widgets do framework* `craft` (repositório craft-libs, **não incluído no clone**): `LayersPanel` (`craft::layers::ui::panel`), `ChannelsPanel` (`craft::imaging::ui::channels`), `ScopePanel` (histograma), `ColorPanel`/`ColorPanelMenu`, `SwatchesMenu`, `InfoPanel`, `NavigatorPanel`, `PathsPanel`, `AdjustmentsPanel`, `BrushSettingsPanel`, `TextStylesPanel`, a barra `ToolRail`/`RailFooter` e os diálogos `NewDocumentDialog`, `ImageSize`, `CanvasSize`, `ExportAs`, `HostedSaveForWeb`. O repositório só traz o *lado do app*: que comandos cada evento roda, as linhas de menu que o app acrescenta e os estados. Por isso **a ordem visual exata dos botões de rodapé, a anatomia pixel a pixel das linhas e os itens de menu que o próprio framework gera são "não determinado"** — estão no craft-libs. Abaixo está tudo o que o código do app permite afirmar.

### 4.2 Registro de painéis (o que existe)

Fonte: `crates/ui-egui/src/panels/registry.rs:68-189` (`PANELS`). Ícone = nome no conjunto de ícones da UI.

| id | pt-BR | English | ícone | tipo | altura mín./padrão | fonte |
|---|---|---|---|---|---|---|
| `toolbar` | Ferramentas | Tools | move | dock (coluna própria) | — | registry.rs:69 |
| `color` | Cor | Color | palette | dock | 160 (compacto 100) | registry.rs:70-76 |
| `swatches` | Amostras | Swatches | swatch_book | dock | — | registry.rs:77-82 |
| `gradients` | Degradês | Gradients | blend | dock | — | registry.rs:83 |
| `patterns` | Padrões | Patterns | grid | dock | — | registry.rs:84 |
| `properties` | Propriedades | Properties | adjustments | dock | 220 (130) | registry.rs:85 |
| `adjustments` | Ajustes | Adjustments | contrast | dock | — | registry.rs:86 |
| `character` | Caractere | Character | type | dock | 240 (130) | registry.rs:87-96 |
| `paragraph` | Parágrafo | Paragraph | pilcrow | dock | — | registry.rs:97-103 |
| `navigator` | Navegador | Navigator | navigation | dock | 180 (110) | registry.rs:104 |
| `histogram` | Histograma | Histogram | chart_line | dock | — | registry.rs:105-111 |
| `info` | Informações | Info | info | dock | — | registry.rs:112 |
| `history` | Histórico | History | clock | dock | 170 (100) | registry.rs:113-119 |
| `actions` | Ações | Actions | play | dock | — | registry.rs:120-125 |
| `layerComps` | Composições de camadas | Layer Comps | copy | dock | — | registry.rs:126-130 |
| `layers` | Camadas | Layers | layers | dock | 290 (170), mín. 110 | registry.rs:131-137 |
| `channels` | Canais | Channels | squares_subtract | dock | mín. 110 | registry.rs:138-143 |
| `paths` | Demarcadores | Paths | pen_tool | dock | mín. 110 | registry.rs:144 |
| `brushes` | Pincéis | Brushes | brush | dock | 170 (120) | registry.rs:145 |
| `styles` | Estilos | Styles | sparkles | flutuante 300×420 | — | registry.rs:146-151 |
| `shapes` | Formas | Shapes | square | flutuante 300×420 | — | registry.rs:152 |
| `toolPresets` | Predefinições de ferramentas | Tool Presets | target | flutuante 300×380 | — | registry.rs:153 |
| `cloneSource` | Origem da clonagem | Clone Source | stamp | flutuante 300×360 | — | registry.rs:154 |
| `characterStyles` | Estilos de caractere | Character Styles | type | flutuante 280×360 | — | registry.rs:155-165 |
| `paragraphStyles` | Estilos de parágrafo | Paragraph Styles | pilcrow | flutuante 280×360 | — | registry.rs:166-176 |
| `glyphs` | Glifos | Glyphs | text_cursor | flutuante 360×320 | — | registry.rs:177 |
| `timeline` | Linha do tempo | Timeline | split_horizontal | dock (abaixo do canvas, 220 px) | — | registry.rs:178 |
| `brushSettings` | Configurações do pincel | Brush Settings | brush_cleaning | flutuante 520×460 | — | registry.rs:179-185 |
| `modifierKeys` | Teclas modificadoras | Modifier Keys | keyboard | flutuante 240×140 | — | registry.rs:186 |
| `gradientEditor` | Editor de degradê | Gradient Editor | blend | flutuante 520×440 | — | registry.rs:187 |
| `measurementLog` | Registro de medidas | Measurement Log | ruler | flutuante 620×320 | — | registry.rs:188 |
| `notes` | Anotações | Notes | square_plus | flutuante 260×300 | — | registry.rs:189 |

Total: **32 painéis** (incluindo a barra de ferramentas). Largura mínima de painel de dock: 220 px (`MIN_WIDTH`, registry.rs:34). Painéis flutuantes abrem em (400, 140) — exceto Registro de medidas e Anotações, ancorados à direita de uma janela de referência de 1440 px (registry.rs:322-331). Todo painel de dock ganha do framework as linhas de dock no menu do painel (Fechar, Fechar grupo de abas…) depois das linhas do app (comentário em `history_menu_ui.rs:1-4`).

### 4.3 Camadas — Layers

Fontes: `crates/ui-egui/src/panels/layers.rs:17-82` (montagem), `layers_tree.rs` (modelo e menus de contexto), `layers_events.rs` (o que cada evento roda), `layers_panel_ui.rs` (menu do painel e Opções), `layer_menu_ui.rs` (menu de contexto da camada), `layer_filter_ui.rs` (filtro).

- **Widget**: `craft::layers::ui::panel::LayersPanel` (framework). Sem documento mostra o aviso centralizado "Nenhum documento" / *No document* (layers.rs:31-34).
- **Linha de camada** (o que o app fornece ao widget, `PhotoLayers`, layers_tree.rs:169-198): visibilidade (olho; tecla de alternar = atalho de `layer.hideLayers`, layers.rs:52-54), miniatura (tamanhos Nenhuma/Pequena/Média/Grande; conteúdo recortado aos limites da camada ou do documento), miniatura de máscara de camada, miniatura de máscara vetorial, nome (renomear por duplo clique; `layer.renameLayer`), linha "fx" com efeitos expansíveis (`fx_collapsed`), linhas de Filtros inteligentes sob objetos inteligentes, marca de recorte (*clip line*, `LayersEvent::ClipLine`, layers_events.rs:312-315), cor de rótulo (`LabelColor`), vínculo (`layer.linkLayers`), glifo do tipo de ajuste para camadas de ajuste (`adjustment_kind`, layers_tree.rs:787-807). Anatomia visual (ordem dos ícones, larguras): **não determinado** (framework).
- **Barra superior do painel** (campos que o app liga ao widget): modo de mesclagem (lista `blend_options`: "Passagem" só para grupos + `BlendMode::LAYER_MODES` + o modo próprio do Paint.NET se a camada veio de .pdn — layers.rs:11-15), Opacidade e Preenchimento (`LayerPropertyEdit::Opacity/Fill`, layers_events.rs:468), **bloqueios** `LockKind::Transparency` (pixels transparentes), `Pixels` (pixels da imagem), `Position` (posição), `Artboard` (aninhamento em prancheta) → `layer.setProps`/locks (layers_events.rs:482-487); "Bloquear tudo" vem do diálogo *Lock Layers…*.
- **Barra de filtro** (layer_filter_ui.rs:47-95): filtrar por `by` = Tipo (kinds: pixel, ajuste, texto, forma, objeto inteligente), Nome, Efeito, Modo (modos de camada, sem Passagem), Atributo (inclui Vazia / Não vazia), Cor (rótulo none/red/…/gray), Objeto inteligente (vinculado/incorporado/ausente), Prancheta, Grupo; botão para ligar/desligar o filtro (`Show Filters`). Ordem visual: não determinado (framework).
- **Botões de rodapé** (eventos `LayersFooterAction`, layers_events.rs:498-560): Vincular camadas (`layer.linkLayers`); fx / Estilo de camada (`Style(kind)` → abre Estilo de camada naquele efeito); Adicionar máscara (`layer.layerMask.revealAll`/`revealSelection`; ⌥ = `hideAll`/`hideSelection` — `layer_menu_ui.rs:17-24`; com demarcador ativo, `layer.vectorMask.currentPath`); Nova camada de preenchimento/ajuste (`Adjustment(id)` → `layer.newAdjustmentLayer.*`/preenchimento); Novo grupo (⌥ = pergunta / "Grupo a partir de camadas…"; ⌘ = abaixo); Nova camada (⌥ = abre o diálogo; ⌘ = cria abaixo); Excluir (com confirmação; apaga também a linha de Filtro inteligente selecionada). Arrastar linhas para Excluir apaga camadas/efeitos; para Nova camada duplica; para Novo grupo agrupa (`FooterDrop`, layers_events.rs:280-310). Ordem visual dos botões: não determinado.
- **Menu do painel** (☰), `layers_panel_ui.rs:127-152`:
  1. *(só com o Plano de fundo ativo)* Camada a partir do plano de fundo… (`layer.new.layerFromBackground`) — separador
  2. Nova camada… (`layer.new.layer`) · Novo grupo… (`layer.new.group`) · Duplicar camada… / Duplicar camadas… com várias (`layer.duplicate`) · Grupo a partir de camadas… (`layer.new.groupFromLayers`)
  3. — Achatar imagem (`layer.flattenImage`)
  4. — Bloquear camadas… (`layers.LockLayersDialog`, abre o diálogo com "Tudo" marcado) · Renomear camada… (`layer.renameLayer`) · Mostrar/Ocultar camadas (`layer.showLayers`/`layer.hideLayers`, conforme haja oculta na seleção)
  5. — Nova prancheta (`layer.new.artboard`)
  6. — *(linhas do framework `craft::layers::ui::panel::panel_rows`: Mostrar filtros ✓, Recortar miniaturas ✓, Recolher tudo, Opções do painel… — rótulos exatos não determinados)*
- **Opções do painel** salvas em `ui.layersPanelOptions` (layers_panel_ui.rs:52-65): tamanho da miniatura, mostrar filtros, usar máscaras padrão em camadas de preenchimento, expandir novos efeitos, adicionar "cópia" a camadas copiadas, pré-visualizar no canvas ao reordenar, mostrar selos de máscara. Recorte de miniaturas = preferência `interface.clipThumbnailsToLayerBounds`.
- **Menus de contexto** (clique direito), `layers_tree.rs:573-783`:
  - *Espaço vazio*: Sem miniaturas · Miniaturas pequenas · Miniaturas médias · Miniaturas grandes — Recortar miniaturas aos limites da camada · Recortar miniaturas aos limites do documento (marcados).
  - *Miniatura da camada* (menu curto): Opções de mesclagem… · Edit Adjustment…∅ (só camada de ajuste) — Select Pixels∅ — Add/Subtract/Intersect Transparency Mask∅ (exigem seleção) — tamanhos e recorte de miniatura.
  - *Miniatura da máscara de camada*: Desativar/Ativar máscara de camada — Excluir máscara de camada · Aplicar máscara de camada (cinza em grupo) — Adicionar máscara à seleção · Subtrair máscara da seleção · Fazer interseção da máscara com a seleção — Selecionar e mascarar… · Enhance edge∅ — Opções de máscara….
  - *Miniatura da máscara vetorial*: Disable Vector Mask∅/Ativar máscara vetorial — Excluir máscara vetorial · Rasterize Vector Mask∅.
  - *Linha de efeitos* (`layer_menu_ui.rs:163-177`): Opções de mesclagem… — Copiar/Colar/Limpar estilo de camada — Luz global… · Criar camada · Ocultar todos os efeitos · Dimensionar efeitos….
  - *Linha da camada* (`layer_menu_ui.rs:66-160`, ordem do Photoshop 2026, podada por tipo): Opções de mesclagem… — Duplicar camada(s)… · Excluir camada(s) · Grupo a partir de camadas… — Exportação rápida como PNG · Exportar como… — [grupo: Nova prancheta · Prancheta a partir de grupo] · Prancheta a partir de camadas… · Quadro a partir de camadas… · [forma/texto: Converter em quadro…] — Converter em objeto inteligente · Rasterizar (texto: Rasterizar texto + Criar demarcador de trabalho + Converter em forma; objeto inteligente: Editar conteúdo, Redefinir transformação, Substituir conteúdo…, Revincular ao arquivo…, Converter em camadas, Rasterizar camada) · [com efeitos] Rasterizar estilo de camada — Adicionar/Ativar/Aplicar/Excluir máscara de camada · Criar/Liberar máscara de corte — Vincular camadas · Selecionar camadas vinculadas — Copiar/Colar/Limpar estilo de camada — Mesclar para baixo / Mesclar grupo / Mesclar camadas · Mesclar visíveis · Achatar imagem — Renomear camada….
- **Teclado/mouse**: ⌘-clique na miniatura carrega a seleção (`select.loadSelection`), clique em grupo com ⌘ etc.: ver `layers_events.rs` (detalhes de modificadores além dos citados: não levantados).

### 4.4 Propriedades — Properties

Fonte: `crates/ui-egui/src/panels/properties.rs:1-110`. Um *Inspector* cujo corpo depende do alvo (`Body`, properties.rs:11-21):
- **Documento** (nada ou só o Plano de fundo ativo) — `doc_props_ui.rs:95-195`: seção **Tela de pintura** (Canvas Size L/A ligados, X/Y, botões Retrato/Paisagem, Resolução "{dpi} pixels/polegada", Modo de cor, Profundidade, Preenchimento = Cor do plano de fundo), seção **Réguas e grades** (Unidades), seção **Guias** (alternar Mostrar guias, Bloquear guias; botões Nova guia…, Limpar guias). Com várias camadas selecionadas, *Alinhar e distribuir* acima.
- **Camada** — `layer_props_ui.rs`: cabeçalho com ícone e tipo ("Type Layer", "Curves", "Artboard"…, properties.rs:24-46), seção **Transformar** (L, A, X, Y, ângulo, vínculo de proporção; layer_props_ui.rs:168), **Alinhar e distribuir** (212), **Ações rápidas** (255-268) por tipo (225-245): pixel → Remover plano de fundo, Selecionar assunto; texto → Converter em forma, Converter em texto de parágrafo/de ponto, Criar texto deformado, Rasterizar texto; forma → Rasterizar forma, Converter em objeto inteligente; objeto inteligente → Editar conteúdo, Converter em camadas, Rasterizar objeto inteligente; grupo → Desagrupar camadas, Converter em objeto inteligente; preenchimento → Rasterizar conteúdo de preenchimento.
- **Camada de ajuste** (properties.rs:140-163): chave "Recortar na camada abaixo", o editor do ajuste (`adjust_editors::layer_editor` — os mesmos controles dos diálogos de Imagem › Ajustes), chave "Ajuste visível", botão "Redefinir para os padrões".
- **Máscara de camada / vetorial** (`mask_props_ui.rs:43-140`): título Máscara de camada / Máscara vetorial, Densidade 0–100 % (padrão 100), Difusão 0–1000 px (padrão 0, escala de potência 3), linha **Refinar**: Selecionar e mascarar…, Intervalo de cores…, Inverter (só na máscara).
- Menu do painel: nenhum próprio (registry.rs:85 não define `rows`).

### 4.5 Ajustes — Adjustments

Fonte: `panels/properties/adjustments.rs:11-14`. Widget `AdjustmentsPanel` (framework): grade de ícones; um clique cria a camada de ajuste `layer.newAdjustmentLayer.<tipo>`. Tipos (de `layers_tree.rs:787-807` e `engine-core/src/cmd/table/image/adjustments.rs:9-60`): Brilho/Contraste, Níveis, Curvas, Exposição, Vibratilidade, Matiz/Saturação, Equilíbrio de cores, Preto e branco, Filtro de fotos, Mixer de canais, Pesquisa de cores, Inverter, Posterizar, Limiar, Mapa de degradê, Cor seletiva (16). Ordem e agrupamento na grade: não determinado (framework). Sem menu de painel.

### 4.6 Histórico — History

Fontes: `panels/history.rs:130-205`, `history_menu_ui.rs:9-51`.
- Mostra instantâneos (snapshots) no topo e a lista de estados; clique seleciona (volta ao estado), clique na coluna de origem define a origem do Pincel de histórico (`history.setSource`), renomear instantâneo por duplo clique (`history.renameSnapshot`).
- Rodapé (eventos): Novo documento a partir do estado (`HistoryEvent::NewDocument`), Novo instantâneo (`NewSnapshot`, com modificadores), Excluir (`Delete`). Ordem visual: não determinado.
- Menu do painel (history_menu_ui.rs:9-22): Avançar um passo · Retroceder um passo — Novo instantâneo… · Excluir · Limpar histórico · Novo documento — Opções de histórico…. (Com um instantâneo selecionado, Excluir apaga o instantâneo.) Desabilitados durante Transformação livre ou corte pendente (history_menu_ui.rs:35-45).

### 4.7 Cor — Color

Fontes: `panels/color.rs:1-2`, `registry.rs:70-76, 191-210`, `color_panel_ui.rs`. Widget `ColorPanel` do framework sobre as cores da ferramenta (frente/fundo, layout `ForegroundBackground`); edições viram `tools.setColors` (um passo por gesto) e recolorem a seleção. O **menu do painel vem inteiro do framework** (`ColorPanelMenu::rows(ColorPanelLayout::ForegroundBackground)`, registry.rs:72): modos de controle deslizante, copiar cor como texto (a linha de cópia joga o texto na área de transferência, registry.rs:203-209). Itens exatos: não determinado (framework). As opções escolhidas são salvas nas preferências (color_panel_ui.rs:1-2).

### 4.8 Amostras — Swatches

Fonte: `panels/swatches_ui.rs:74-280`. Grade de amostras das predefinições (`presets().swatches`); clique define a cor de frente. Menu do painel = `SwatchesMenu::rows()` (framework, swatches_ui.rs:256-258); comandos vistos no app: Importar, Substituir, Exportar (troca .ase), e `swatches.reset/import/export` ligados ao runtime (`shortcut_dispatch.rs:129-131`). Exportar fica cinza sem amostra. Formatos: .aco, .act, .ase (`file_dialog/filters.rs:150`).

### 4.9 Histograma — Histogram

Fonte: `panels/histogram_panel.rs:538-665`. `ScopePanel` (framework) com visões Compacta, Expandida e Todos os canais; menu do painel (`ScopePanel::panel_rows()`, :630): Compact View · Expanded View · All Channels View (rádio) — Show Statistics · Show Channels in Color (✓) — Uncached Refresh (precisa documento). Fonte (camada/composto/seleção) e estatísticas (média, desvio, mediana, pixels, nível, contagem, percentil — `statistics_json`, :669) mostradas na visão expandida. Rótulos pt-BR do framework: não determinado.

### 4.10 Canais — Channels

Fonte: `panels/channels_panel.rs:230-470`. `ChannelsPanel` (framework `craft::imaging::ui::channels`). Linhas: composto + um por canal de cor, canais alfa, máscara rápida e máscara da camada ativa; olho (visibilidade), clique = alvo, ⌘-clique = carregar seleção, renomear, reordenar arrastando.
- Rodapé (`ChannelsFooterButton`, :261-271, :331-339, :393-395): Carregar canal como seleção · Salvar seleção como canal · Novo canal · Excluir canal (arrastar canal sobre Novo = duplicar; sobre Excluir = apagar).
- Menu do painel (`channels::panel_rows()`, :436-440; comandos `ChannelsCommands`): Novo canal… · Duplicar canal… · Excluir canal · Novo canal de cor especial… · Mesclar canal de cor especial · Opções de canal… · Dividir canais · Mesclar canais… · Converter em alfa · Salvar seleção · Carregar seleção · Sair da máscara rápida · Ativar/desativar máscara de camada · Excluir máscara de camada · "Cor indica áreas mascaradas/selecionadas" (variantes do enum; rótulos e ordem exatos: framework, não determinado).

### 4.11 Demarcadores — Paths

Fonte: `crates/ui-egui/src/tools/vector_ui/paths_panel.rs` (327 linhas). `PathsPanel` (framework). Linhas: demarcadores salvos, o Demarcador de trabalho (*Work Path*) e, em itálico/temporário, o demarcador de forma ou máscara vetorial da camada selecionada. Rodapé (`PathsFooterButton`, :239-290): Preencher (`path.fill`), Traçar (`path.stroke`), Carregar como seleção (`path.toSelection`), Criar demarcador de trabalho a partir da seleção (`select.toWorkPath`), Adicionar máscara vetorial (`layer.vectorMask.fromPath`), Novo, Excluir (`path.delete`). Renomear = `path.rename`. Menu do painel: não determinado (framework, via `PathsEvent::Command`).

### 4.12 Navegador, Informações

- **Navegador** (`panels/navigator.rs`): `NavigatorPanel` do framework ligado à vista principal do documento ativo — miniatura com o retângulo da vista, controle de zoom. Sem documento: "Nenhum documento".
- **Informações** (`panels/info.rs:118-198`): `InfoPanel` (framework) com: cor sob o ponteiro em RGB e CMYK (amostrada no tamanho de amostra do Conta-gotas, média à escala de zoom, :10-27), posição X/Y na unidade da régua (ou ponto da régua/guia em arraste), L/A da seleção, do recorte ou da régua, tamanho do documento, leituras dos Amostradores de cor (#1…#n, :173-190).

### 4.13 Pincéis e Configurações do pincel

Fontes: `panels/brush_panel.rs:1-15, 207-250`, `brush_settings.rs`, `brush_sections.rs:1-4`.
- **Pincéis**: predefinições em grupos recolhíveis com miniatura da ponta e prévia de traço, campo Tamanho e campo de busca.
- **Configurações do pincel** (F5, flutuante): à esquerda a lista de seções com caixas de ativação e cadeado (Forma da ponta do pincel, Dinâmica da forma, Dispersão, Textura, Pincel duplo, Dinâmica de cor, Transferência, Pose do pincel — `brush_sections.rs:1-4`; depois vêm cinco linhas que só alternam, `brush_panel.rs:3-4`, cujos nomes não foram levantados no clone), à direita os controles da seção, embaixo a faixa de prévia do traço. Cada edição vira um `tools.setBrush`.
- Menu do painel (:207-216): Nova predefinição de pincel… — Limpar controles do pincel · Redefinir todos os bloqueios (ativo se houver bloqueio) · Copiar textura para outras ferramentas (ativo se Textura ligada).

### 4.14 Demais painéis (resumo)

- **Degradês, Padrões, Formas, Predefinições de ferramentas, Origem da clonagem** (`preset_panels.rs`): navegadores de predefinições em grupos (`preset_browser.rs:97-110`). **Estilos** tem menu próprio (`preset_browser::styles_rows`, :541-600: novo/salvar/importar estilos — comandos `PresetCommands`).
- **Caractere / Parágrafo** (`type_tool::character_panel`): controles tipográficos (fonte, estilo, tamanho, entrelinha, kerning, tracking, cor; alinhamento e recuos no Parágrafo). Detalhamento: fora deste fragmento.
- **Estilos de caractere / de parágrafo**: lista `TextStylesPanel` (framework), menu `TextStylesPanel::panel_rows()` (type_panels_ui/styles.rs:13-16).
- **Ações**: `craft::automation::ui::actions` (framework), menu `actions::panel_rows` (actions/menu.rs:27-31).
- **Composições de camadas**: lista + opções por composição (visibilidade, posição, aparência); sem menu (comps_ui.rs:31-38).
- **Linha do tempo, Glifos, Teclas modificadoras** (trava ⌘/⌥/⇧ para uso por toque), **Editor de degradê**, **Registro de medidas**, **Anotações**: painéis especializados; sem menu de painel no app.

### 4.15 Barra de status

Fontes: `panels/status_bar.rs:1-140`, `panels/chrome_ui.rs:55-110`. Barra inferior com: zoom do documento ativo (campo editável), um **item de informação escolhível** — Tamanhos do documento, Perfil do documento ("perfil (Nbpc)"), Dimensões do documento (**padrão**), Escala de medida, Tamanhos de rascunho, Eficiência, Tempo, Ferramenta atual, Contagem de camadas (chrome_ui.rs:55-75) — mensagem de status (erros em destaque) e, à direita, progresso de tarefas com botão Cancelar e nota de caminho de renderização (CPU/GPU).

### 4.16 Barra de título e abas de documento

Fonte: `panels/title_bar.rs:8-60`. Barra superior: marca do app, menus e o título do documento (nome + "•" se houver alterações não salvas; com Preferências › Interface › Mostrar nome do arquivo no título desligado, só o nome do app). Nada na ponta direita (seletor de espaço de trabalho, busca e aparência ficam em Janela › Espaço de trabalho, Editar › Pesquisar e Janela › Aparência). Abas de documento: widget do framework (dock do canvas), com menu de contexto próprio (testes em `doc_tab_menu_tests.rs`; itens: não levantados aqui). A **barra de opções** começa com o botão Início (*Home*) e o ícone da ferramenta (clique direito: Redefinir ferramenta / Redefinir todas as ferramentas) e termina com o seletor de espaço de trabalho "Choose a Workspace"∅ (`panels/options_bar.rs:150-155, 225-300`).

### 4.17 Rodapé da barra de ferramentas

Fonte: `panels/toolbar.rs:158-235, 405-435`. Abaixo das ferramentas: botão "…" (abre a gaveta *Editar barra de ferramentas*, :72-75); **amostras de cor** frente/fundo (`PairWell`; clique abre o seletor; ícone de troca → `tools.swapColors` (X); ícone de padrão → `tools.defaultColors` (D), :410-431); botão **Editar no modo de máscara rápida** (`select.editInQuickMaskMode`, aceso enquanto ativo; aviso "No pixels are selected." uma vez, :158-180); botão **Modo de tela** (`ScreenModeButton`, ciclo Padrão / Tela cheia com menu / Tela cheia, :227). Com a barra em duas colunas os dois botões ficam lado a lado, senão empilhados (:221-235).

### 4.18 Menu de contexto do canvas

Fonte: `crates/ui-egui/src/canvas/canvas_tool_menu.rs` (o tipo de menu depende da ferramenta e de onde se clica, :1-5, :1240-1290).
- **Ferramentas de seleção com seleção ativa** (`SELECTION_MENU`, :623-660): Desmarcar · Inverter seleção · Difusão… · Selecionar e mascarar… — Salvar seleção… · Criar demarcador de trabalho… — Camada via cópia · Camada via recorte · Nova camada… — Transformação livre · Transformar seleção · Distorcer · Perspectiva — Excluir e preencher seleção · Preenchimento… · Traçado… · Preenchimento sensível ao conteúdo… — Último filtro — Atenuar….
- **Sem seleção** (`NO_SELECTION_MENU`, :663-669): Selecionar tudo · Selecionar novamente · Intervalo de cores… — Carregar seleção….
- **Zoom** (`VIEW_MENU`, :602-611): Ajustar à tela · Preencher tela · 100% · 200% · Tamanho de impressão — Aumentar zoom · Diminuir zoom. **Mão** (`HAND_MENU`, :614-619): Ajustar à tela · 100% · 200% · Tamanho de impressão.
- **Conta-gotas** (`EYEDROPPER_MENU`, :742-752): Amostra pontual · Média de 3×3 · 5×5 · 11×11 · 31×31 · 51×51 · 101×101 — Copiar cor como HTML · Copiar código hexadecimal da cor.
- **Fora da imagem (área de colagem)** (`PASTEBOARD_MOVE_MENU`, :169-179; com a Mover acrescenta "Hide Contextual Task Bar"∅): Padrão · Preto · Cinza-escuro · Cinza médio · Cinza-claro · Personalizado · Selecionar cor personalizada….
- Outros: texto em edição (`TYPE_EDIT_MENU`, :186), camada de texto (`TYPE_LAYER_MENU`, :261), guia (`GUIDE_MENU`, :313), Contagem (:676), Caneta (`PEN_MENU`, :767), formas (`SHAPE_MENU`, :857), Amostrador (:1000), Mover conteúdo sensível/Remendo (:697-728); ferramentas de pintura abrem a lista de modos de mesclagem (`brush_mode_menu.rs`).


## 5. Ajustes de imagem e filtros

A coluna Parâmetros vem da string de parâmetros do próprio comando, na notação do engine: `nome` faixa = padrão (`a..b=d`), `bool`, `"x|y"` (escolha), `json` (estrutura), `?` (opcional). É a mesma fonte que o diálogo genérico e os diálogos próprios usam para montar campos e padrões (ver `crates/algo/src/artistic.rs:4-6`).

- **Imagem › Ajustes** e **Camada › Nova camada de ajuste** vêm da mesma tabela, `ADJ` (`crates/engine-core/src/cmd/table/image/adjustments.rs:9-60`). São os mesmos 16 tipos, com os mesmos parâmetros. A camada de ajuste acrescenta `opacity` 0..1 = 1, `name`, `mode` = normal e `clipToPrevious` = false (`:62-69`).
- Ajustes no menu de Imagem que não são camada de ajuste: Sombras/realces, Tonificação HDR, Dessaturar (⇧⌘U), Corresponder cor, Substituir cor e Equalizar.
- **⌥ no item** abre o diálogo com as últimas configurações (`items.rs:169-171`).
- Num objeto inteligente, o ajuste vira **filtro inteligente** (`adjust_cmds.rs:433-434`).


### 5.1 Imagem › Ajustes (ordem do menu)

| pt-BR | English | macOS | Comando | Parâmetros do diálogo (`nome` faixa/tipo = **padrão**) | Def |
|---|---|---|---|---|---|
| **Ajustes†** | **Adjustments** | | | | |
| Brilho/contraste… | Brightness/Contrast… |  | `image.adjustments.brightnessContrast` | `brightness` -150..150 = **0**; `contrast` -50..100 = **0**; `legacy` bool = **false** | crates/engine-core/src/cmd/table/image/adjustments.rs:10 |
| Níveis…† | Levels… | ⌘L | `image.adjustments.levels` | `inBlack` 0..253 = **0**; `gamma` 0.01..9.99 = **1**; `inWhite` 2..255 = **255**; `outBlack` 0..255 = **0**; `outWhite` 0..255 = **255**; `red` json; `green` json; `blue` json; `eyedropper` json — *(top level = composite; per channel {"inBlack","gamma","inWhite","outBlack","outWhite"} under red/green/blue, gray, cyan/magenta/yellow/black or lightness/a/b; eyedropper = the dialog's Set Black/Neutral Gray/White Point picker {"point":"black\|gray\|white","…* | crates/engine-core/src/cmd/table/image/adjustments.rs:11 |
| Curvas…† | Curves… | ⌘M | `image.adjustments.curves` | `points` json; `red` json; `green` json; `blue` json; `pencil` bool = **false**; `smooth` 0..10 = **0**; `eyedropper` json — *(curves as [[in,out],…] in 0..255, 2..19 points: points = composite; red/green/blue, gray, cyan/magenta/yellow/black or lightness/a/b per channel; pencil = drawn curves (Draw to modify the curve): each curve is 256 output levels in 0..255 (point curves give…* | crates/engine-core/src/cmd/table/image/adjustments.rs:16 |
| Exposição… | Exposure… |  | `image.adjustments.exposure` | `exposure` -20..20 = **0**; `offset` -0.5..0.5 = **0**; `gamma` 0.01..9.99 = **1** | crates/engine-core/src/cmd/table/image/adjustments.rs:21 |
| Vibração… | Vibrance… |  | `image.adjustments.vibrance` | `vibrance` -100..100 = **0**; `saturation` -100..100 = **0** | crates/engine-core/src/cmd/table/image/adjustments.rs:22 |
| Matiz/saturação… | Hue/Saturation… | ⌘U | `image.adjustments.hueSaturation` | `hue` -180..180 = **0**; `saturation` -100..100 = **0**; `lightness` -100..100 = **0**; `colorize` bool = **false**; `reds` json; `yellows` json; `greens` json; `cyans` json; `blues` json; `magentas` json — *(per range {"hue","saturation","lightness","range":[4 hue degrees]}; colorize: hue 0..360, saturation 0..100)* | crates/engine-core/src/cmd/table/image/adjustments.rs:23 |
| Equilíbrio de cores… | Color Balance… | ⌘B | `image.adjustments.colorBalance` | `shadows` json; `midtones` json; `highlights` json; `preserveLuminosity` bool = **true** — *(each tone [cyan-red, magenta-green, yellow-blue] in -100..100)* | crates/engine-core/src/cmd/table/image/adjustments.rs:28 |
| Preto e branco… | Black & White… | ⌥⇧⌘B | `image.adjustments.blackWhite` | `reds` -200..300 = **40**; `yellows` -200..300 = **60**; `greens` -200..300 = **40**; `cyans` -200..300 = **60**; `blues` -200..300 = **20**; `magentas` -200..300 = **80**; `tint` bool = **false**; `tintColor` "#rrggbb" | crates/engine-core/src/cmd/table/image/adjustments.rs:33 |
| Filtro de fotos… | Photo Filter… |  | `image.adjustments.photoFilter` | `filter` "warming85\|warmingLBA\|warming81\|cooling80\|coolingLBB\|cooling82\|red\|orange\|yellow\|green\|cyan\|blue\|violet\|magenta\|sepia\|deepRed\|deepBlue\|deepEmerald\|deepYellow\|underwater"; `color` "#rrggbb"; `density` 0..100 = **25**; `preserveLuminosity` bool = **true** | crates/engine-core/src/cmd/table/image/adjustments.rs:38 |
| Misturador de canais… | Channel Mixer… |  | `image.adjustments.channelMixer` | `red` json; `green` json; `blue` json; `cyan` json; `magenta` json; `yellow` json; `black` json; `gray` json; `monochrome` bool = **false** — *(per output channel [red %, green %, blue %, constant %] in -200..200; CMYK documents (or cyan/magenta/yellow/black keys): per ink output [cyan %, magenta %, yellow %, black %, constant %]; gray = the monochrome mix; monochrome is unsupported for CMYK outputs)* | crates/engine-core/src/cmd/table/image/adjustments.rs:43 |
| Pesquisa de cores… | Color Lookup… |  | `image.adjustments.colorLookup` | `lut` "none\|warm\|cool\|tealOrange\|bleachBypass\|fadedFilm\|dayForNight\|monoContrast\|crossProcess" = **"none"**; `file` text; `dataOrder` "rgb\|bgr" = **"rgb"**; `tableOrder` "rgb\|bgr" = **"bgr"**; `interpolation` "trilinear\|tetrahedral" = **"tetrahedral"**; `dither` bool = **true**; `data` text; `dataEncoding` "text\|base64" = **"text"**; `fileName` text; `lutFormat` "auto\|cube\|3dl\|look" = **"auto"** — *(file: LUT path; data: file text or encoded bytes; lutFormat overrides format detection, auto detects it; dataOrder/tableOrder: how a 3D .cube's lines and nodes are ordered, ignored for other files)* | crates/engine-core/src/cmd/table/image/adjustments.rs:57 |
| Inverter† | Invert | ⌘I | `image.adjustments.invert` | sem parâmetros (aplica direto) | crates/engine-core/src/cmd/table/image/adjustments.rs:48 |
| Posterizar… | Posterize… |  | `image.adjustments.posterize` | `levels` 2..255 = **4** | crates/engine-core/src/cmd/table/image/adjustments.rs:49 |
| Limiar… | Threshold… |  | `image.adjustments.threshold` | `level` 1..255 = **128** | crates/engine-core/src/cmd/table/image/adjustments.rs:50 |
| Mapa de degradê… | Gradient Map… |  | `image.adjustments.gradientMap` | `stops` json; `reverse` bool = **false**; `dither` bool = **false** — *(stops [[location 0..1, "#rrggbb"], …], 2..64)* | crates/engine-core/src/cmd/table/image/adjustments.rs:51 |
| Cor seletiva… | Selective Color… |  | `image.adjustments.selectiveColor` | `method` "relative\|absolute"? = **"relative"**; `relative` bool? (false = absolute; method wins when both are set); `colors` "reds\|yellows\|greens\|cyans\|blues\|magentas\|whites\|neutrals\|blacks"? = **"reds"**; `cyan` -100..100? = **0**; `magenta` -100..100? = **0**; `yellow` -100..100? = **0**; `black` -100..100? = **0**; `reds` json?; `yellows` json?; `greens` json?; `cyans` json?; `blues` json?; `magentas` json?; `whites` json?; `neutrals` json?; `blacks` json? — *(per-range [c,m,y,k] arrays)* | crates/engine-core/src/cmd/table/image/adjustments.rs:52 |
| Sombras/realces… | Shadows/Highlights… |  | `image.adjustments.shadowsHighlights` | `shadowAmount` 0..100 = **35**; `shadowTone` 0..100 = **50**; `shadowRadius` 0..2500 = **30**; `highlightAmount` 0..100 = **0**; `highlightTone` 0..100 = **50**; `highlightRadius` 0..2500 = **30**; `color` -100..100 = **20**; `midtone` -100..100 = **0**; `blackClip` 0..50 = **0.01**; `whiteClip` 0..50 = **0.01** | crates/engine-core/src/cmd/adjust_cmds.rs:836 |
| Tonalização HDR… | HDR Toning… |  | `image.adjustments.hdrToning` | `radius` 1..500 = **30**; `strength` 0.1..4 = **0.5**; `gamma` 0.1..2 = **1**; `exposure` -5..5 = **0**; `detail` -100..300 = **30**; `shadow` -100..100 = **0**; `highlight` -100..100 = **0**; `vibrance` -100..100 = **0**; `saturation` -100..100 = **20**; `curve` [[in,out],…] 0..255 — *(flattens the image)* | crates/engine-core/src/cmd/adjust_cmds.rs:860 |
| Dessaturar† | Desaturate | ⇧⌘U | `image.adjustments.desaturate` | `target` "pixels"\|"mask"\|{"color":i}\|{"colors":[i,…]}? = **Channels panel target**; `layer` id\|name? = **active** | crates/engine-core/src/cmd/table/image/image_menu.rs:10 |
| Corresponder cores… | Match Color… |  | `image.adjustments.matchColor` | `source` doc; `sourceLayer` json; `luminance` 1..200 = **100**; `intensity` 1..200 = **100**; `fade` 0..100 = **0**; `neutralize` bool = **false**; `useSelectionInSource` bool = **false**; `useSelectionInTarget` bool = **false** — *(source: document index; sourceLayer: layer id, default the merged image)* | crates/engine-core/src/cmd/adjust_cmds.rs:852 |
| Substituir cor… | Replace Color… |  | `image.adjustments.replaceColor` | `localized` bool = **false**; `color` color; `fuzziness` 0..200 = **40**; `range` 0..100 = **100**; `hue` -180..180 = **0**; `saturation` -100..100 = **0**; `lightness` -100..100 = **0**; `points` [[x,y],…]?; `subtractPoints` [[x,y],…]?; `order` ["+"\|"-",…]?; `labMinimum` [L,a,b]?; `labMaximum` [L,a,b]? — *(Lab bounds: a finite ordered D50 box, mutually exclusive with color/points/subtractPoints/order/localized/range; composite pixel-layer target only. Otherwise color ("#rrggbb") defaults to the foreground; localized points use range % of the longer side; sev…* | crates/engine-core/src/cmd/adjust_cmds.rs:844 |
| Equalizar | Equalize |  | `image.adjustments.equalize` | `selectedAreaOnly` bool = **true (with a selection, false equalizes the layer within the canvas by the selection's histogram)** | crates/engine-core/src/cmd/extra_cmds.rs:1021 |

### 5.2 Correções automáticas (Imagem, nível superior)

| pt-BR | English | macOS | Comando | Parâmetros do diálogo (`nome` faixa/tipo = **padrão**) | Def |
|---|---|---|---|---|---|
| Tom automático | Auto Tone | ⇧⌘L | `image.autoTone` | sem parâmetros (aplica direto) | crates/engine-core/src/cmd/edit_cmds.rs:1268 |
| Contraste automático | Auto Contrast | ⌥⇧⌘L | `image.autoContrast` | sem parâmetros (aplica direto) | crates/engine-core/src/cmd/edit_cmds.rs:1269 |
| Cor automática | Auto Color | ⇧⌘B | `image.autoColor` | sem parâmetros (aplica direto) | crates/engine-core/src/cmd/edit_cmds.rs:1270 |

### 5.3 Filtro (ordem do menu, submenus expandidos)

| pt-BR | English | macOS | Comando | Parâmetros do diálogo (`nome` faixa/tipo = **padrão**) | Def |
|---|---|---|---|---|---|
| Último filtro | Last Filter | ⌥⌘F | `filter.lastFilter` | sem parâmetros (aplica direto) | crates/engine-core/src/filters.rs:546 |
| Converter para filtros inteligentes | Convert for Smart Filters |  | `filter.convertForSmartFilters` | `layer` id? — *(default: combine selected layers)* | crates/engine-core/src/cmd/smart_cmds.rs:242 |
| Galeria de filtros… | Filter Gallery… |  | `filter.filterGallery` | `effects` json; `foreground` json; `background` json; `list` bool | crates/engine-core/src/cmd/gallery_cmds.rs:175 |
| Filtro Revelação RAW… | RAW Develop Filter… | ⇧⌘A | `filter.cameraRaw` | `temperature` -100..100 = **0**; `tint` -100..100 = **0**; `exposure` -5..5 = **0**; `contrast` -100..100 = **0**; `highlights` -100..100 = **0**; `shadows` -100..100 = **0**; `whites` -100..100 = **0**; `blacks` -100..100 = **0**; `texture` -100..100 = **0**; `clarity` -100..100 = **0**; `dehaze` -100..100 = **0**; `vibrance` -100..100 = **0**; `saturation` -100..100 = **0**; `curveHighlights` -100..100 = **0**; `curveLights` -100..100 = **0**; `curveDarks` -100..100 = **0**; `curveShadows` -100..100 = **0**; `curveSplits` [25,50,75]; `pointCurve` [[in,out]]; `pointCurveRed` [[in,out]]; `pointCurveGreen` [[in,out]]; `pointCurveBlue` [[in,out]]; `hslHue` [8]; `hslSat` [8]; `hslLum` [8]; `gradeShadows` {"hue":deg,"sat":0..100,"lum":-100..100}; `gradeMidtones` {}; `gradeHighlights` {}; `gradeGlobal` {}; `gradeBlending` 0..100 = **50**; `gradeBalance` -100..100 = **0**; `shadowTint` -100..100 = **0**; `calibrationHue` [red,green,blue] -100..100; `calibrationSat` [red,green,blue] -100..100 (the Calibration panel: Shadows tint and the primaries' hue and saturation); `sharpenAmount` 0..150 = **0**; `sharpenRadius` 0.5..3 = **1**; `sharpenDetail` 0..100 = **25**; `sharpenMasking` 0..100 = **0**; `noiseLuminance` 0..100 = **0**; `noiseLuminanceDetail` 0..100 = **50**; `noiseColor` 0..100 = **0**; `noiseColorDetail` 0..100 = **50**; `grainAmount` 0..100 = **0**; `grainSize` 0..100 = **25**; `grainRoughness` 0..100 = **50**; `vignetteAmount` -100..100 = **0**; `vignetteMidpoint` 0..100 = **50**; `vignetteRoundness` -100..100 = **0**; `vignetteFeather` 0..100 = **50**; `vignetteHighlights` 0..100 = **0**; `vignetteStyle` "highlightPriority\|colorPriority\|paintOverlay"; `seed` u32 = **0**; `encodingGamma` number? (the transfer curve of the document it was set on; filled in from the active document) | crates/engine-core/src/cmd/lens_cmds.rs:497 |
| Grande angular adaptável… | Adaptive Wide Angle… | ⌥⇧⌘A | `filter.adaptiveWideAngle` | `model` "auto\|fisheye\|perspective\|fullSpherical"; `focalLength` 0..200 = **0**; `cropFactor` 0.1..10 = **1**; `scale` 50..150 = **100**; `constraints` [{"a":[x,y],"b":[x,y],"orientation":"free\|horizontal\|vertical"}] | crates/engine-core/src/cmd/lens_cmds.rs:487 |
| Correção de lente… | Lens Correction… | ⇧⌘R | `filter.lensCorrection` | `profile` "none\|auto\|generic"; `focalLength` mm = **0**; `correctDistortion` bool = **true**; `correctVignette` bool = **true**; `correctCA` bool = **true**; `autoScale` bool = **false**; `distortion` -100..100 = **0**; `redCyan` -100..100 = **0**; `blueYellow` -100..100 = **0**; `vignetteAmount` -100..100 = **0**; `vignetteMidpoint` 0..100 = **50**; `vertical` -100..100 = **0**; `horizontal` -100..100 = **0**; `angle` -180..180 = **0**; `scale` 50..150 = **100**; `edge` "transparency\|edgeExtension\|black\|white"; `straighten` [[x,y],[x,y]]? | crates/engine-core/src/cmd/lens_cmds.rs:477 |
| Liquefazer… | Liquify… | ⇧⌘X | `filter.liquify` | `strokes` [{"tool":"forwardWarp\|reconstruct\|smooth\|twirlCw\|twirlCcw\|pucker\|bloat\|pushLeft\|freeze\|thaw\|lassoMask\|reconstructAll","size":px=100,"density":0-100=50,"pressure":0-100=100,"rate":0-100=80,"points":[[x,y,pressure?,ms?]…] (ms: milliseconds since the previous point; a point with it follows the pointer exactly and times the stationary tools in real time, as the dialog records them),"amount":%? (twirlCcw: twirlCw reversed, what an Alt-drag with Twirl Clockwise records; reconstructAll; lassoMask: 1 freezes the polygon in points, 0 thaws it)}…]; `meshSize` px? (field resolution, px per node; default 2, or 4 above 4 MP); `layer` id? — *— strokes replay in order on a fresh field; a selection limits the effect; on a smart object it becomes a smart filter* | crates/engine-core/src/cmd/distort_cmds.rs:452 |
| Ponto de fuga… | Vanishing Point… | ⌥⌘V | `filter.vanishingPoint` | `planes` [{"corners":[[x,y]×4]} \| {"from":plane,"edge":"top\|right\|bottom\|left","angle":deg=90,"depth":1}]; `focalLength` px = **0**; `paste` [{"plane":0,"layer":id? (else the clipboard),"at":[u,v]=[0.25,0.25],"width":0..1=0.5}]; `clone` [{"source":[x,y],"points":[[x,y]],"size":px=40,"hardness":0..100=50,"opacity":0..100=100}]; `newLayer` bool = **false**; `layer` id\|name? (else the active layer) | crates/engine-core/src/cmd/vp_cmds.rs:300 |
| **Desfoque†** | **Blur** | | | | |
| Média† | Average |  | `filter.blur.average` | sem parâmetros (aplica direto) | crates/engine-core/src/filters.rs:486 |
| Desfoque† | Blur |  | `filter.blur.blur` | sem parâmetros (aplica direto) | crates/engine-core/src/filters.rs:487 |
| Desfocar mais | Blur More |  | `filter.blur.blurMore` | sem parâmetros (aplica direto) | crates/engine-core/src/filters.rs:488 |
| Desfoque de caixa… | Box Blur… |  | `filter.blur.boxBlur` | `radius` 1..2000 = **1** | crates/engine-core/src/filters.rs:493 |
| Desfoque gaussiano… | Gaussian Blur… |  | `filter.blur.gaussianBlur` | `radius` 0.1..1000 = **1** | crates/engine-core/src/filters.rs:485 |
| Desfoque de lente… | Lens Blur… |  | `filter.blur.lensBlur` | `radius` 0..100 = **15**; `shape` "hexagon\|triangle\|square\|pentagon\|heptagon\|octagon"; `bladeCurvature` 0..100 = **0**; `rotation` 0..360 = **0**; `depthMap` "none\|transparency\|layerMask\|channel"; `depthChannel` index\|name?; `focalDistance` 0..255 = **0**; `invert` bool; `brightness` 0..100 = **0**; `threshold` 0..255 = **255**; `noise` 0..100 = **0**; `distribution` "uniform\|gaussian"; `monochromatic` bool; `seed` u32 = **0** | crates/engine-core/src/filters_ext.rs:823 |
| Desfoque de movimento… | Motion Blur… |  | `filter.blur.motionBlur` | `angle` -360..360 = **0**; `distance` 1..2000 = **10** | crates/engine-core/src/filters.rs:494 |
| Desfoque radial… | Radial Blur… |  | `filter.blur.radialBlur` | `amount` 1..100 = **10**; `method` "spin\|zoom"; `quality` "draft\|good\|best" = **"good"**; `centerX` 0..1 = **0.5**; `centerY` 0..1 = **0.5** | crates/engine-core/src/filters.rs:496 |
| Desfoque de forma… | Shape Blur… |  | `filter.blur.shapeBlur` | `radius` 5..1000 = **10**; `shape` "circle\|ring\|square\|diamond\|triangle\|hexagon\|star\|heart\|cross"; `shapeId` str?; `shapeName` str?; `shapePath` json?; `shapeOriginType` 9? (recorded ATN metadata) — *(custom shape: exact installed id, name, or portable path; ids never fall back to names)* | crates/engine-core/src/filters_ext.rs:829 |
| Desfoque inteligente… | Smart Blur… |  | `filter.blur.smartBlur` | `radius` 0.1..100 = **3**; `threshold` 0.1..100 = **25**; `quality` "high\|medium\|low"; `mode` "normal\|edgeOnly\|overlayEdge" | crates/engine-core/src/filters_ext.rs:817 |
| Desfoque de superfície… | Surface Blur… |  | `filter.blur.surfaceBlur` | `radius` 1..100 = **5**; `threshold` 2..255 = **15** | crates/engine-core/src/filters.rs:501 |
| **Galeria de desfoque** | **Blur Gallery** | | | | |
| Desfoque de campo… | Field Blur… |  | `filter.blurGallery.fieldBlur` | `blur` 0..500 = **15**; `centerX` 0..1 = **0.5**; `centerY` 0..1 = **0.5**; `pins` json | crates/engine-core/src/filters_ext.rs:848 |
| Desfoque de íris… | Iris Blur… |  | `filter.blurGallery.irisBlur` | `blur` 0..500 = **15**; `centerX` 0..1 = **0.5**; `centerY` 0..1 = **0.5**; `radiusX` 0.01..1 = **0.35**; `radiusY` 0.01..1 = **0.25**; `angle` -180..180 = **0**; `roundness` 0..100 = **0**; `feather` 0..0.99 = **0.5**; `pins` json | crates/engine-core/src/filters_ext.rs:842 |
| Tilt-shift… | Tilt-Shift… |  | `filter.blurGallery.tiltShift` | `blur` 0..500 = **15**; `centerX` 0..1 = **0.5**; `centerY` 0..1 = **0.5**; `angle` -90..90 = **0**; `focus` 0..1 = **0.1**; `transition` 0.01..1 = **0.15** | crates/engine-core/src/filters_ext.rs:836 |
| Desfoque de demarcador… | Path Blur… |  | `filter.blurGallery.pathBlur` | `speed` 0..500 = **50**; `taper` 0..100 = **0**; `startX` 0..1 = **0.2**; `startY` 0..1 = **0.5**; `endX` 0..1 = **0.8**; `endY` 0..1 = **0.5**; `paths` json | crates/engine-core/src/filters_ext.rs:860 |
| Desfoque de giro… | Spin Blur… |  | `filter.blurGallery.spinBlur` | `blurAngle` 0..360 = **15**; `centerX` 0..1 = **0.5**; `centerY` 0..1 = **0.5**; `radiusX` 0.01..1 = **0.3**; `radiusY` 0.01..1 = **0.3**; `angle` -180..180 = **0**; `pins` json | crates/engine-core/src/filters_ext.rs:854 |
| **Distorcer†** | **Distort** | | | | |
| Deslocar… | Displace… |  | `filter.distort.displace` | `horizontal` -999..999 = **10**; `vertical` -999..999 = **10**; `fit` "stretch\|tile"; `undefinedAreas` "repeat\|wrap"; `mapDocument` doc; `mapPath` text; `mapLayer` json | crates/engine-core/src/filters_ext.rs:765 |
| Comprimir… | Pinch… |  | `filter.distort.pinch` | `amount` -100..100 = **50** | crates/engine-core/src/filters.rs:527 |
| Coordenadas polares… | Polar Coordinates… |  | `filter.distort.polarCoordinates` | `mode` "rectangularToPolar\|polarToRectangular" | crates/engine-core/src/filters.rs:536 |
| Encrespar… | Ripple… |  | `filter.distort.ripple` | `amount` -999..999 = **100**; `size` "small\|medium\|large" | crates/engine-core/src/filters.rs:535 |
| Cisalhamento… | Shear… |  | `filter.distort.shear` | `amount` -100..100 = **0**; `undefinedAreas` "wrap\|repeat"; `points` json | crates/engine-core/src/filters_ext.rs:771 |
| Esferizar… | Spherize… |  | `filter.distort.spherize` | `amount` -100..100 = **100**; `mode` "normal\|horizontalOnly\|verticalOnly" | crates/engine-core/src/filters.rs:528 |
| Torcer… | Twirl… |  | `filter.distort.twirl` | `angle` -999..999 = **50** | crates/engine-core/src/filters.rs:526 |
| Onda…† | Wave… |  | `filter.distort.wave` | `generators` 1..999 = **5**; `wavelengthMin` 1..998 = **10**; `wavelengthMax` 2..999 = **120**; `amplitudeMin` 1..998 = **5**; `amplitudeMax` 1..999 = **35**; `type` "sine\|triangle\|square"; `undefinedAreas` "wrap\|repeat"; `seed` u32 = **0** | crates/engine-core/src/filters.rs:530 |
| Ziguezague… | ZigZag… |  | `filter.distort.zigZag` | `amount` -100..100 = **10**; `ridges` 0..20 = **5**; `style` "pondRipples\|outFromCenter\|aroundCenter" | crates/engine-core/src/filters_ext.rs:772 |
| **Ruído†** | **Noise** | | | | |
| Adicionar ruído… | Add Noise… |  | `filter.noise.addNoise` | `amount` 0.1..400 = **12.5**; `distribution` "uniform\|gaussian"; `monochromatic` bool; `seed` u32 = **0** | crates/engine-core/src/filters.rs:515 |
| Remover manchas | Despeckle |  | `filter.noise.despeckle` | sem parâmetros (aplica direto) | crates/engine-core/src/filters.rs:492 |
| Poeira e arranhões… | Dust & Scratches… |  | `filter.noise.dustAndScratches` | `radius` 1..500 = **1**; `threshold` 0..255 = **0** | crates/engine-core/src/filters.rs:521 |
| Mediana… | Median… |  | `filter.noise.median` | `radius` 1..500 = **1** | crates/engine-core/src/filters.rs:520 |
| Reduzir ruído… | Reduce Noise… |  | `filter.noise.reduceNoise` | `strength` 0..10 = **6**; `preserveDetails` 0..100 = **60**; `reduceColorNoise` 0..100 = **45**; `sharpenDetails` 0..100 = **25**; `removeJpegArtifact` bool | crates/engine-core/src/filters_ext.rs:810 |
| **Pixelização** | **Pixelate** | | | | |
| Meio-tom colorido… | Color Halftone… |  | `filter.pixelate.colorHalftone` | `maxRadius` 4..127 = **8**; `channel1` -10000..10000 = **108**; `channel2` -10000..10000 = **162**; `channel3` -10000..10000 = **90**; `channel4` -10000..10000 = **45** | crates/engine-core/src/filters_ext.rs:726 |
| Cristalizar…† | Crystallize… |  | `filter.pixelate.crystallize` | `cellSize` 3..300 = **10**; `seed` u32 = **0** | crates/engine-core/src/filters_ext.rs:732 |
| Facetar | Facet |  | `filter.pixelate.facet` | sem parâmetros (aplica direto) | crates/engine-core/src/filters_ext.rs:733 |
| Fragmento | Fragment |  | `filter.pixelate.fragment` | sem parâmetros (aplica direto) | crates/engine-core/src/filters_ext.rs:734 |
| Mezzotint… | Mezzotint… |  | `filter.pixelate.mezzotint` | `type` "fineDots\|mediumDots\|grainyDots\|coarseDots\|shortLines\|mediumLines\|longLines\|shortStrokes\|mediumStrokes\|longStrokes"; `seed` u32 = **0** | crates/engine-core/src/filters_ext.rs:735 |
| Mosaico… | Mosaic… |  | `filter.pixelate.mosaic` | `cellSize` 2..200 = **10** | crates/engine-core/src/filters.rs:522 |
| Pontilhar…† | Pointillize… |  | `filter.pixelate.pointillize` | `cellSize` 3..300 = **5**; `seed` u32 = **0**; `background` json | crates/engine-core/src/filters_ext.rs:741 |
| **Renderizar** | **Render** | | | | |
| Chama… | Flame… |  | `filter.render.flame` | `flameType` "oneFlameAlongPath\|multipleFlamesAlongPath\|multipleFlamesPathDirections\|multipleFlamesVariousLength\|candleLight\|multipleFlamesOneDirection"; `length` 1..1000 = **150**; `randomizeLength` bool; `width` 1..1000 = **40**; `angle` -180..180 = **0**; `interval` 1..1000 = **60**; `adjustIntervalForLoops` bool = **true**; `useCustomColor` bool; `color` color; `turbulent` 0..100 = **25**; `jag` 0..100 = **25**; `opacity` 0..100 = **75**; `flameLines` 1..100 = **20**; `flameBottomAlignment` 0..100 = **20**; `flameStyle` "normal\|violent\|flat"; `flameShape` "parallel\|toCenter\|spread\|oval\|pointed"; `randomizeShapes` bool; `seed` u32 = **0**; `quality` "draft\|low\|medium\|high\|fine"; `path` text; `newLayer` bool — *→ {layer,newLayer,bounds,primitives,usedPath}* | crates/engine-core/src/cmd/render_cmds.rs:205 |
| Moldura… | Picture Frame… |  | `filter.render.pictureFrame` | `frame` "vineWithFlowers\|vineWithLeaves\|ivy\|roses\|daisies\|berries\|bamboo\|waves\|zigzag\|dots\|rope\|scallops\|doubleLine\|snowflakes\|stars\|hearts"\|1..16; `margin` 0..30 = **4**; `size` 1..100 = **50**; `arrangement` 1..100 = **50**; `lines` 1..5 = **1**; `thickness` 1..100 = **30**; `fade` 0..100 = **0**; `vineColor` color; `flowerColor` color; `leafColor` color; `seed` u32 = **0**; `newLayer` bool — *→ {layer,newLayer,bounds,primitives,frame}* | crates/engine-core/src/cmd/render_cmds.rs:215 |
| Árvore… | Tree… |  | `filter.render.tree` | `baseTreeType` 1..34 = **1**; `lightDirection` 1..5 = **3**; `leavesAmount` 0..100 = **50**; `leavesSize` 0..200 = **100**; `branchesHeight` 50..300 = **100**; `branchesThickness` 50..200 = **100**; `defaultLeaves` bool = **true**; `leavesColor` color; `customBranchColor` bool; `branchesColor` color; `flatShading` bool; `seed` u32 = **0**; `x` 0..1 = **0.5**; `y` 0..1 = **0.95**; `size` 0.05..2 = **0.8**; `newLayer` bool — *→ {layer,newLayer,bounds,primitives,treeType}* | crates/engine-core/src/cmd/render_cmds.rs:225 |
| Nuvens | Clouds |  | `filter.render.clouds` | `seed` u32 = **0**; `foreground` json; `background` json | crates/engine-core/src/filters_ext.rs:779 |
| Nuvens por diferença | Difference Clouds |  | `filter.render.differenceClouds` | `seed` u32 = **0**; `foreground` json; `background` json | crates/engine-core/src/filters_ext.rs:780 |
| Fibras… | Fibers… |  | `filter.render.fibers` | `variance` 1..64 = **16**; `strength` 1..64 = **4**; `seed` u32\|i32 = **0 (a negative seed is its 32-bit pattern, as actions record it)**; `foreground` json; `background` json | crates/engine-core/src/filters_ext.rs:781 |
| Reflexo de lente… | Lens Flare… |  | `filter.render.lensFlare` | `brightness` 10..300 = **100**; `centerX` 0..1 = **0.5**; `centerY` 0..1 = **0.5**; `lens` "zoom\|prime35\|prime105\|moviePrime" — *(normalized centre: 0..1 is the canvas; agents and actions may pass values outside it, which place the flare off the canvas unclamped)* | crates/engine-core/src/filters_ext.rs:787 |
| Efeitos de iluminação… | Lighting Effects… |  | `filter.render.lightingEffects` | `lightType` "spot\|point\|infinite"; `intensity` -100..100 = **75**; `lightX` 0..1 = **0.25**; `lightY` 0..1 = **0.2**; `lightZ` 0..2 = **0.6**; `targetX` 0..1 = **0.5**; `targetY` 0..1 = **0.55**; `cone` 1..89 = **45**; `hotspot` 0..100 = **50**; `angle` -180..180 = **135**; `elevation` 0..90 = **45**; `gloss` -100..100 = **0**; `metallic` -100..100 = **0**; `exposure` -100..100 = **0**; `ambience` -100..100 = **8**; `texture` "none\|red\|green\|blue\|alpha\|luminance"; `height` 0..100 = **50**; `whiteIsHigh` bool = **true**; `radius` 0.01..10 = **0.8**; `color` color; `lights` json | crates/engine-core/src/filters_ext.rs:793 |
| Reiluminar… | Relight… |  | `filter.render.relight` | `angle` -180..180 = **45**; `elevation` 0..90 = **40**; `intensity` 0..100 = **40**; `ambient` 0..100 = **55**; `warmth` -100..100 = **0**; `softness` 1..100 = **25** | crates/engine-core/src/filters_ext.rs:799 |
| **Nitidez†** | **Sharpen** | | | | |
| Aplicar nitidez | Sharpen |  | `filter.sharpen.sharpen` | sem parâmetros (aplica direto) | crates/engine-core/src/filters.rs:489 |
| Tornar as bordas nítidas | Sharpen Edges |  | `filter.sharpen.sharpenEdges` | sem parâmetros (aplica direto) | crates/engine-core/src/filters.rs:491 |
| Mais nitidez | Sharpen More |  | `filter.sharpen.sharpenMore` | sem parâmetros (aplica direto) | crates/engine-core/src/filters.rs:490 |
| Nitidez inteligente… | Smart Sharpen… |  | `filter.sharpen.smartSharpen` | `amount` 1..500 = **100**; `radius` 0.1..64 = **1**; `reduceNoise` 0..100 = **10** | crates/engine-core/src/filters.rs:509 |
| Máscara de nitidez… | Unsharp Mask… |  | `filter.sharpen.unsharpMask` | `amount` 1..500 = **50**; `radius` 0.1..1000 = **1**; `threshold` 0..255 = **0** | crates/engine-core/src/filters.rs:503 |
| **Estilização** | **Stylize** | | | | |
| Difundir… | Diffuse… |  | `filter.stylize.diffuse` | `mode` "normal\|darkenOnly\|lightenOnly\|anisotropic"; `seed` u32 = **0** | crates/engine-core/src/filters_ext.rs:743 |
| Entalhe… | Emboss… |  | `filter.stylize.emboss` | `angle` -180..180 = **135**; `height` 1..100 = **3**; `amount` 1..500 = **100** | crates/engine-core/src/filters.rs:523 |
| Extrusão… | Extrude… |  | `filter.stylize.extrude` | `type` "blocks\|pyramids"; `size` 2..255 = **30**; `depth` 1..255 = **30**; `depthMode` "random\|levelBased"; `solidFrontFaces` bool; `maskIncompleteBlocks` bool; `seed` u32 = **0** | crates/engine-core/src/filters_ext.rs:744 |
| Indicação de arestas | Find Edges |  | `filter.stylize.findEdges` | sem parâmetros (aplica direto) | crates/engine-core/src/filters.rs:524 |
| Pintura a óleo… | Oil Paint… |  | `filter.stylize.oilPaint` | `stylization` 0.1..10 = **4**; `cleanliness` 0..10 = **5**; `scale` 0.1..10 = **1**; `bristleDetail` 0..10 = **5**; `lighting` bool = **true**; `angle` -180..180 = **-60**; `shine` 0..10 = **1** | crates/engine-core/src/filters_ext.rs:750 |
| Solarizar† | Solarize |  | `filter.stylize.solarize` | sem parâmetros (aplica direto) | crates/engine-core/src/filters.rs:525 |
| Ladrilhos… | Tiles… |  | `filter.stylize.tiles` | `count` 1..99 = **10**; `maxOffset` 1..99 = **10**; `fill` "background\|foreground\|inverse\|unaltered"; `seed` u32 = **0**; `foreground` json; `background` json | crates/engine-core/src/filters_ext.rs:756 |
| Traçar contorno… | Trace Contour… |  | `filter.stylize.traceContour` | `level` 0..255 = **128**; `edge` "lower\|upper" | crates/engine-core/src/filters_ext.rs:762 |
| Vento… | Wind… |  | `filter.stylize.wind` | `method` "wind\|blast\|stagger"; `direction` "fromRight\|fromLeft"; `seed` u32 = **0** | crates/engine-core/src/filters_ext.rs:763 |
| **Vídeo†** | **Video** | | | | |
| Desentrelaçar… | De-Interlace… |  | `filter.video.deInterlace` | `eliminate` "oddFields\|evenFields"; `createBy` "interpolation\|duplication" | crates/engine-core/src/filters_ext.rs:870 |
| Cores NTSC† | NTSC Colors |  | `filter.video.ntscColors` | sem parâmetros (aplica direto) | crates/engine-core/src/filters_ext.rs:876 |
| **Outros** | **Other** | | | | |
| Personalizado… | Custom… |  | `filter.other.custom` | `kernel` int[25]; `scale` 1..9999 = **1**; `offset` -9999..9999 = **0** | crates/engine-core/src/filters_ext.rs:867 |
| HSB/HSL | HSB/HSL |  | `filter.other.hsbHsl` | `inputMode` "rgb\|hsb\|hsl"; `rowOrder` "hsb\|hsl\|rgb" | crates/engine-core/src/filters_ext.rs:868 |
| Passa-alta… | High Pass… |  | `filter.other.highPass` | `radius` 0.1..1000 = **10** | crates/engine-core/src/filters.rs:537 |
| Máximo… | Maximum… |  | `filter.other.maximum` | `radius` 0.2..500 = **1**; `preserve` "squareness\|roundness" | crates/engine-core/src/filters.rs:539 |
| Mínimo… | Minimum… |  | `filter.other.minimum` | `radius` 0.2..500 = **1**; `preserve` "squareness\|roundness" | crates/engine-core/src/filters.rs:538 |
| Deslocamento… | Offset… |  | `filter.other.offset` | `horizontal` px = **0**; `vertical` px = **0**; `undefinedAreas` "wrap\|repeat\|transparent" | crates/engine-core/src/filters.rs:541 |
| Cor para alfa… | Color to Alpha… |  | `filter.other.colorToAlpha` | `color` color = **#ffffff**; `transparencyThreshold` 0..1 = **0**; `opacityThreshold` 0..1 = **1** | crates/engine-core/src/cmd/color_to_alpha_cmds.rs:107 |
| **Plug-ins†** | **Plug-ins** | | | | |
| Instalar plug-in… | Install Plug-in… |  | `plugin.install` | `path` text; `data` json; `replace` bool = **true** — *(path: a .wasm file, native only; data: the module as base64)* | crates/engine-core/src/cmd/plugin_cmds.rs:264 |

### 5.4 Galeria de filtros (Filtro › Galeria de filtros…, `filter.filterGallery`)

Os 47 efeitos **não são itens de menu** (`crates/engine-core/src/cmd/gallery_cmds.rs:1-2`). São camadas de efeito empilhadas dentro do diálogo da Galeria, aplicadas em ordem. Cada efeito também existe como comando `filter.gallery.<chave>` para automação. As categorias e os parâmetros vêm de `crates/algo/src/artistic.rs:39-91`.

| Categoria | pt-BR | English | Chave (`filter.gallery.<chave>`) | Parâmetros (`nome` faixa/tipo = **padrão**; em listas "a\|b" o 1º é o padrão) | Fonte |
|---|---|---|---|---|---|
| Artístico† | Lápis de cor | Colored Pencil | `coloredPencil` | `pencilWidth` 1..24 = **4**; `strokePressure` 0..15 = **8**; `paperBrightness` 0..50 = **25** | crates/algo/src/artistic.rs:40 |
| Artístico† | Recorte de jornal | Cutout | `cutout` | `numberOfLevels` 2..8 = **4**; `edgeSimplicity` 0..10 = **4**; `edgeFidelity` 1..3 = **2** | crates/algo/src/artistic.rs:41 |
| Artístico† | Pincel seco | Dry Brush | `dryBrush` | `brushSize` 0..10 = **2**; `brushDetail` 0..10 = **8**; `texture` 1..3 = **1** | crates/algo/src/artistic.rs:42 |
| Artístico† | Granulado do filme | Film Grain | `filmGrain` | `grain` 0..20 = **4**; `highlightArea` 0..20 = **0**; `intensity` 0..10 = **10** | crates/algo/src/artistic.rs:43 |
| Artístico† | Afresco | Fresco | `fresco` | `brushSize` 0..10 = **2**; `brushDetail` 0..10 = **8**; `texture` 1..3 = **1** | crates/algo/src/artistic.rs:44 |
| Artístico† | Brilho neon† | Neon Glow | `neonGlow` | `glowSize` -24..24 = **5**; `glowBrightness` 0..50 = **15**; `glowColor` json | crates/algo/src/artistic.rs:45 |
| Artístico† | Manchas de tinta | Paint Daubs | `paintDaubs` | `brushSize` 1..50 = **8**; `sharpness` 0..40 = **7**; `brushType` "simple\|lightRough\|darkRough\|wideSharp\|wideBlurry\|sparkle" | crates/algo/src/artistic.rs:46 |
| Artístico† | Espátula | Palette Knife | `paletteKnife` | `strokeSize` 1..50 = **25**; `strokeDetail` 1..3 = **3**; `softness` 0..10 = **0** | crates/algo/src/artistic.rs:47 |
| Artístico† | Plastificação | Plastic Wrap | `plasticWrap` | `highlightStrength` 0..20 = **15**; `detail` 1..15 = **9**; `smoothness` 1..15 = **7** | crates/algo/src/artistic.rs:48 |
| Artístico† | Arestas posterizadas | Poster Edges | `posterEdges` | `edgeThickness` 0..10 = **2**; `edgeIntensity` 0..10 = **1**; `posterization` 0..6 = **2** | crates/algo/src/artistic.rs:49 |
| Artístico† | Pastéis ásperos | Rough Pastels | `roughPastels` | `strokeLength` 0..40 = **6**; `strokeDetail` 1..20 = **4**; `texture` "canvas\|brick\|burlap\|sandstone"; `scaling` 50..200 = **100**; `relief` 0..50 = **20**; `light` "bottom\|bottomLeft\|left\|topLeft\|top\|topRight\|right\|bottomRight"; `invert` bool | crates/algo/src/artistic.rs:50 |
| Artístico† | Bastão de borrar | Smudge Stick | `smudgeStick` | `strokeLength` 0..10 = **2**; `highlightArea` 0..20 = **0**; `intensity` 0..10 = **10** | crates/algo/src/artistic.rs:51 |
| Artístico† | Esponja | Sponge | `sponge` | `brushSize` 0..10 = **2**; `definition` 0..25 = **12**; `smoothness` 1..15 = **5** | crates/algo/src/artistic.rs:52 |
| Artístico† | Pintura de base | Underpainting | `underpainting` | `brushSize` 0..40 = **6**; `textureCoverage` 0..40 = **16**; `texture` "canvas\|brick\|burlap\|sandstone"; `scaling` 50..200 = **100**; `relief` 0..50 = **4**; `light` "top\|topRight\|right\|bottomRight\|bottom\|bottomLeft\|left\|topLeft"; `invert` bool | crates/algo/src/artistic.rs:53 |
| Artístico† | Aquarela | Watercolor | `watercolor` | `brushDetail` 1..14 = **9**; `shadowIntensity` 0..10 = **1**; `texture` 1..3 = **1** | crates/algo/src/artistic.rs:54 |
| Traçados de pincel | Bordas acentuadas | Accented Edges | `accentedEdges` | `edgeWidth` 1..14 = **2**; `edgeBrightness` 0..50 = **38**; `smoothness` 1..15 = **5** | crates/algo/src/artistic.rs:56 |
| Traçados de pincel | Traçados angulares | Angled Strokes | `angledStrokes` | `directionBalance` 0..100 = **50**; `strokeLength` 3..50 = **15**; `sharpness` 0..10 = **3** | crates/algo/src/artistic.rs:57 |
| Traçados de pincel | Hachura | Crosshatch | `crosshatch` | `strokeLength` 3..50 = **9**; `sharpness` 0..20 = **6**; `strength` 1..3 = **1** | crates/algo/src/artistic.rs:58 |
| Traçados de pincel | Traçados escuros | Dark Strokes | `darkStrokes` | `balance` 0..10 = **5**; `blackIntensity` 0..10 = **6**; `whiteIntensity` 0..10 = **2** | crates/algo/src/artistic.rs:59 |
| Traçados de pincel | Contornos com tinta | Ink Outlines | `inkOutlines` | `strokeLength` 1..50 = **4**; `darkIntensity` 0..50 = **20**; `lightIntensity` 0..50 = **10** | crates/algo/src/artistic.rs:60 |
| Traçados de pincel | Respingo† | Spatter | `spatter` | `sprayRadius` 0..25 = **10**; `smoothness` 1..15 = **5** | crates/algo/src/artistic.rs:61 |
| Traçados de pincel | Traçados borrifados | Sprayed Strokes | `sprayedStrokes` | `strokeLength` 0..20 = **12**; `sprayRadius` 0..25 = **7**; `strokeDirection` "rightDiagonal\|horizontal\|leftDiagonal\|vertical" | crates/algo/src/artistic.rs:62 |
| Traçados de pincel | Sumi-e† | Sumi-e | `sumiE` | `strokeWidth` 3..15 = **10**; `strokePressure` 0..15 = **2**; `contrast` 0..40 = **16** | crates/algo/src/artistic.rs:63 |
| Distorcer† | Brilho difuso | Diffuse Glow | `diffuseGlow` | `graininess` 0..10 = **6**; `glowAmount` 0..20 = **10**; `clearAmount` 0..20 = **15**; `background` json | crates/algo/src/artistic.rs:65 |
| Distorcer† | Vidro† | Glass | `glass` | `distortion` 0..20 = **5**; `smoothness` 1..15 = **3**; `texture` "frosted\|blocks\|canvas\|tinyLens"; `scaling` 50..200 = **100**; `invert` bool | crates/algo/src/artistic.rs:66 |
| Distorcer† | Ondulação do oceano | Ocean Ripple | `oceanRipple` | `rippleSize` 1..15 = **9**; `rippleMagnitude` 0..20 = **9** | crates/algo/src/artistic.rs:67 |
| Croqui | Baixo-relevo | Bas Relief | `basRelief` | `detail` 1..15 = **13**; `smoothness` 1..15 = **3**; `light` "bottom\|bottomLeft\|left\|topLeft\|top\|topRight\|right\|bottomRight"; `foreground` json; `background` json | crates/algo/src/artistic.rs:69 |
| Croqui | Giz e carvão | Chalk & Charcoal | `chalkCharcoal` | `charcoalArea` 0..20 = **6**; `chalkArea` 0..20 = **6**; `strokePressure` 0..5 = **1**; `foreground` json; `background` json | crates/algo/src/artistic.rs:70 |
| Croqui | Carvão | Charcoal | `charcoal` | `charcoalThickness` 1..7 = **1**; `detail` 0..5 = **5**; `lightDarkBalance` 0..100 = **50**; `foreground` json; `background` json | crates/algo/src/artistic.rs:71 |
| Croqui | Cromo | Chrome | `chrome` | `detail` 0..10 = **4**; `smoothness` 0..10 = **7** | crates/algo/src/artistic.rs:72 |
| Croqui | Crayon Conté | Conté Crayon | `conteCrayon` | `foregroundLevel` 1..15 = **11**; `backgroundLevel` 1..15 = **7**; `texture` "canvas\|brick\|burlap\|sandstone"; `scaling` 50..200 = **100**; `relief` 0..50 = **4**; `light` "top\|topRight\|right\|bottomRight\|bottom\|bottomLeft\|left\|topLeft"; `invert` bool; `foreground` json; `background` json | crates/algo/src/artistic.rs:73 |
| Croqui | Caneta gráfica | Graphic Pen | `graphicPen` | `strokeLength` 1..15 = **15**; `lightDarkBalance` 0..100 = **50**; `strokeDirection` "rightDiagonal\|horizontal\|leftDiagonal\|vertical"; `foreground` json; `background` json | crates/algo/src/artistic.rs:74 |
| Croqui | Padrão de meio-tom† | Halftone Pattern | `halftonePattern` | `size` 1..12 = **1**; `contrast` 0..50 = **5**; `patternType` "dot\|circle\|line"; `foreground` json; `background` json | crates/algo/src/artistic.rs:75 |
| Croqui | Papel de carta | Note Paper | `notePaper` | `imageBalance` 0..50 = **25**; `graininess` 0..20 = **10**; `relief` 0..25 = **11**; `foreground` json; `background` json | crates/algo/src/artistic.rs:76 |
| Croqui | Fotocópia† | Photocopy | `photocopy` | `detail` 1..24 = **7**; `darkness` 1..50 = **8**; `foreground` json; `background` json | crates/algo/src/artistic.rs:77 |
| Croqui | Gesso | Plaster | `plaster` | `imageBalance` 0..50 = **20**; `smoothness` 1..15 = **2**; `light` "top\|topRight\|right\|bottomRight\|bottom\|bottomLeft\|left\|topLeft"; `foreground` json; `background` json | crates/algo/src/artistic.rs:78 |
| Croqui | Reticulação | Reticulation | `reticulation` | `density` 0..50 = **12**; `foregroundLevel` 0..50 = **40**; `backgroundLevel` 0..50 = **5**; `foreground` json; `background` json | crates/algo/src/artistic.rs:79 |
| Croqui | Carimbo† | Stamp | `stamp` | `lightDarkBalance` 0..50 = **25**; `smoothness` 1..50 = **5**; `foreground` json; `background` json | crates/algo/src/artistic.rs:80 |
| Croqui | Bordas rasgadas | Torn Edges | `tornEdges` | `imageBalance` 0..50 = **25**; `smoothness` 1..15 = **11**; `contrast` 1..25 = **17**; `foreground` json; `background` json | crates/algo/src/artistic.rs:81 |
| Croqui | Papel molhado | Water Paper | `waterPaper` | `fiberLength` 3..50 = **15**; `brightness` 0..100 = **60**; `contrast` 0..100 = **80** | crates/algo/src/artistic.rs:82 |
| Estilização | Bordas brilhantes | Glowing Edges | `glowingEdges` | `edgeWidth` 1..14 = **2**; `edgeBrightness` 0..20 = **6**; `smoothness` 1..15 = **5** | crates/algo/src/artistic.rs:84 |
| Textura† | Craquelê | Craquelure | `craquelure` | `crackSpacing` 2..100 = **15**; `crackDepth` 0..10 = **6**; `crackBrightness` 0..10 = **9** | crates/algo/src/artistic.rs:86 |
| Textura† | Granulação | Grain | `grain` | `intensity` 0..100 = **40**; `contrast` 0..100 = **50**; `grainType` "regular\|soft\|sprinkles\|clumped\|contrasty\|enlarged\|stippled\|horizontal\|vertical\|speckle"; `foreground` json; `background` json | crates/algo/src/artistic.rs:87 |
| Textura† | Ladrilhos de mosaico | Mosaic Tiles | `mosaicTiles` | `tileSize` 2..100 = **12**; `groutWidth` 1..15 = **3**; `lightenGrout` 0..10 = **9** | crates/algo/src/artistic.rs:88 |
| Textura† | Retalhos† | Patchwork | `patchwork` | `squareSize` 0..10 = **4**; `relief` 0..25 = **8** | crates/algo/src/artistic.rs:89 |
| Textura† | Vitral† | Stained Glass | `stainedGlass` | `cellSize` 2..50 = **10**; `borderThickness` 1..20 = **4**; `lightIntensity` 0..10 = **3**; `foreground` json | crates/algo/src/artistic.rs:90 |
| Textura† | Texturizador | Texturizer | `texturizer` | `texture` "canvas\|brick\|burlap\|sandstone"; `scaling` 50..200 = **100**; `relief` 0..50 = **4**; `light` "top\|topRight\|right\|bottomRight\|bottom\|bottomLeft\|left\|topLeft"; `invert` bool | crates/algo/src/artistic.rs:91 |

## 6. Atalhos fora dos menus

Notação macOS: Cmd→⌘, Alt→⌥, Ctrl→⌃ (o `Ctrl+Tab` fica ⌃), Shift→⇧. "Fonte" relativa a `crates/`.

### 6.1 Teclas mantidas (momentâneas)

| Tecla (macOS) | Ação | Condição | Fonte |
|---|---|---|---|
| Espaço (mantido) | Ferramenta Mão temporária ("Hand Tool (hold)" ∅) | durante o arraste de letreiro/laço/forma: reposiciona a forma em vez de rolar | `engine-core/src/prefs/shortcuts.rs:125`; `ui/input/hold_keys.rs:9-10`; execução: framework (`ui/input/shortcut_dispatch.rs:122`) |
| ⌘Espaço (mantido) | Zoom In temporário; arrastar = zoom contínuo | — | `engine-core/src/prefs/shortcuts.rs:126` |
| ⌥Espaço; também ⌘⌥Espaço | Zoom Out temporário | ⌘⌥Espaço é tecla alternativa | `engine-core/src/prefs/shortcuts.rs:127`, `:149` |
| `` ` `` (crase, mantida) | Pincel/Lápis apagam com o próprio pincel (Modo mostra "Limpar") | só Pincel e Lápis | `engine-core/src/prefs/shortcuts.rs:128`; `ui/input/hold_keys.rs:7-8`; `ui/panels/options_bar/paint.rs:106-107` |
| ⌘ (mantido) | vira a Ferramenta Mover (stand-in) | todas exceto Texto, Mover, Mão, Zoom, Girar, Corte, Corte em perspectiva, Fatia e as vetoriais; não com transformação aberta | `ui/canvas/tools/mod.rs:235-239`, `:542`, `:659` |
| ⌥ (mantido) + clique | Conta-gotas temporário (amostra o primeiro plano) | Pincel, Lápis, Degradê, Lata de tinta, Borracha de plano de fundo, Substituição de cor; formas (Ret., Elipse, Triângulo, Polígono, Estrela, Personalizada) também atualizam o Preenchimento; ⌃⌥ excluído | `ui/canvas/cursor_policy.rs:129-142`; `ui/canvas/tools/mod.rs:543`, `:662` |
| ⌥ + clique | define a origem | Carimbo, Pincel de recuperação | `ui/canvas/tools/mod.rs:544`; `ui/canvas/tools/retouch.rs:105` |
| ⌃⌥ + arrastar | redimensiona o pincel na tela (←→ diâmetro, ↑↓ dureza ou opacidade) | ferramentas de pintura; gesto e taxas do framework (`BrushResize`) | `ui/tools/brush_resize.rs:1-9`, `:77-80` |
| letra da ferramenta mantida ≥ 0,3 s (ou usada na tela) | ferramenta de mola: ao soltar volta a anterior; Z mantido + ⌥ = reduzir | não com ⇧/⌥+letra, nem digitando | `ui/input/spring_tools.rs:1-31` |
| ⇧ ao arrastar (Mover) | trava em 8 direções; ⌥ no início duplica | Ferramenta Mover | `ui/tools/move_mods.rs:1-9` |

### 6.2 Ferramentas: letras e ciclagem

| Tecla | Ferramentas do grupo (ordem do toolbar) | Fonte |
|---|---|---|
| V | Mover, Prancheta | `engine-core/src/shell_commands.rs:97-98` |
| M | Letreiro retangular, Letreiro elíptico (linha/coluna única: sem tecla) | `:99-102` |
| L | Laço†, Laço poligonal, Laço magnético | `:103-105` |
| W | Seleção de objeto, Seleção rápida, Varinha mágica | `:106`, `:147-148` |
| C | Corte demarcado, Corte em perspectiva, Fatia†, Seleção de fatia | `:107-108`, `:164-165` |
| K | Quadro | `:166` |
| I | Conta-gotas†, Color Sampler ∅, Régua, Anotação, Contagem | `:109-113` |
| J | Recuperação p/ manchas, Remover, Pincel de recuperação, Correção, Mover sensível ao conteúdo, Olhos vermelhos | `:130-135` |
| B | Pincel, Lápis†, Substituição de cor, Pincel misturador | `:114-117` |
| S | Carimbo, Carimbo de padrão | `:136-137` |
| Y | Pincel do histórico, Pincel do histórico da arte | `:138-139` |
| E | Borracha†, Borracha de plano de fundo, Borracha mágica | `:118-120` |
| G | Degradê, Lata de tinta | `:121-122` |
| O | Subexposição, Superexposição, Esponja (Desfoque/Nitidez/Borrar/Pincel de ajuste: sem tecla) | `:140-146` |
| P | Caneta†, Caneta de forma livre, Caneta de curvatura (Adicionar/Excluir/Converter ponto: sem tecla) | `:149-154` |
| T | Texto horizontal, Texto vertical†, Máscara de texto vertical, Máscara de texto horizontal | `:123-126` |
| A | Seleção de demarcador, Seleção direta | `:155-156` |
| U | Retângulo†, Elipse†, Triângulo, Polígono†, Star ∅, Linha, Forma personalizada | `:157-163` |
| H | Mão† | `:127` |
| R | Girar visualização | `:128` |
| Z | Zoom† | `:129` |
| ⇧+letra | "Next {1ª ferramenta}" — avança no grupo na ordem do layout (através dos slots); preferência *Usar tecla Shift para trocar ferramenta* (padrão lig.) | `ui/input/shortcut_dispatch.rs:266-273`; `ui/panels/toolbar.rs:88-93`; `engine-core/src/prefs.rs:506`, `:542` |
| letra do grupo atual | também cicla o grupo (não "mola") | `ui/input/spring_tools.rs:10` |

### 6.3 Teclas de pintura, cor, camadas e canais (comandos sem item de menu)

| Tecla (macOS) | Ação | Condição | Fonte |
|---|---|---|---|
| 1…9, 0 | opacidade 10…90 %, 100 %; dois dígitos rápidos = valor exato (4,5 → 45 %) | Pincel/Lápis/Borracha/Carimbo/Pincel do histórico: opacidade do pincel; Degradê/Lata: opacidade da ferramenta; Borracha de plano de fundo e Substituição de cor: Tolerância; Borracha mágica: Opacidade; ferramentas sem opacidade (Mover, seleção, Texto…): opacidade da camada; ferramentas de intensidade/exposição: nada. Teclas e temporização: framework (`OpacityDigit`) | `ui/input/opacity_keys.rs:1-13`, `:48-56` |
| ⇧ + dígitos | Fluxo (trocado com Opacidade com aerógrafo ligado; Lápis: Opacidade); camada: Preenchimento | idem | `ui/input/opacity_keys.rs:3-6` |
| ⌥1 … ⌥0 | Suavização 10 %…100 % ("Brush Smoothing N%") | Pincel, Lápis, Borracha | `ui/input/shortcut_dispatch.rs:285-291`; `ui/input/opacity_keys.rs:9`, `:68` |
| ⇧+ / ⇧− | próximo/anterior modo de mesclagem (circular) | modo da ferramenta se ela tem Modo (Pincel, Lápis, Lata, Degradê, carimbos, Pincel do histórico, Recuperação); senão das camadas selecionadas | `ui/input/blend_keys.rs:1-10` |
| ⇧⌥ + letra | escolhe modo (ex.: ⇧⌥M Multiplicação, ⇧⌥S Tela); tabela de letras: não determinado (no framework `BlendKeys`, craft-libs) | Substituição de cor: só Normal/Multiplicação/Matiz/Luminosidade, aplicados à camada | `ui/input/blend_keys.rs:1-13`, `:61-73` |
| [ / ] | Diminuir / Aumentar tamanho do pincel | — | `engine-paint/src/cmd/brush_key_cmds.rs:162-163` |
| ⇧[ / ⇧] | Diminuir / Aumentar dureza do pincel | só ferramentas que pintam com ponta de pincel | `engine-paint/src/cmd/brush_key_cmds.rs:164-165`; regra em `ui/menus/state.rs` (`tools.decreaseBrushHardness`, `is_brushlike`) |
| , / . | Pincel anterior / Próximo pincel (predefinições, circular) | — | `engine-paint/src/cmd/brush_key_cmds.rs:166-167` |
| ⇧, / ⇧. | Primeiro / Último pincel | — | `engine-paint/src/cmd/brush_key_cmds.rs:168-169` |
| ← / → (⇧: 15°) | gira a ponta do pincel 1° | ferramentas de pintura; sem ⌥/⌘ | `ui/tools/move_mods.rs:158-160`; `engine-paint/src/cmd/brush_key_cmds.rs:171-175` |
| D | Cores padrão de primeiro plano e plano de fundo | — | `engine-core/src/cmd/table/core/tools.rs:42` |
| X | Alternar cores de primeiro plano e plano de fundo | — | `engine-core/src/cmd/table/core/tools.rs:37` |
| Q | Editar no modo de máscara rápida (alterna; também botão no rodapé do toolbar) | há documento | `engine-core/src/cmd/channel_cmds.rs:182`; `ui/input/shortcut_dispatch.rs:346-348` |
| ⌥⌫ | "Fill with Foreground Color" ∅ | — | `engine-paint/src/cmd/fill_key_cmds.rs:117` |
| ⌘⌫ | "Fill with Background Color" ∅ | — | `engine-paint/src/cmd/fill_key_cmds.rs:127` |
| ⌥⇧⌫ / ⌘⇧⌫ | idem, preservando transparência ∅ | — | `engine-paint/src/cmd/fill_key_cmds.rs:137`, `:147` |
| ⌘⌥⌫ | "Fill from History" ∅ | — | `engine-paint/src/cmd/fill_key_cmds.rs:157` |
| ⌘⌥E | **Carimbar para baixo** (Stamp Down) | — | `engine-paint/src/cmd/stamp_cmds.rs:168` |
| ⌘⌥⇧E | **Carimbar visíveis** (Stamp Visible) | — | `engine-paint/src/cmd/stamp_cmds.rs:158` |
| ⌥] / ⌥[ | Selecionar camada acima / abaixo | — | `engine-core/src/cmd/layer_nav_cmds.rs` l.98-99 |
| ⌥. / ⌥, | Selecionar camada superior / inferior | — | `layer_nav_cmds.rs:100-101` |
| ⌥⇧] / ⌥⇧[ | Adicionar camada acima / abaixo à seleção | — | `layer_nav_cmds.rs:102-103` |
| ⌘2 | "Target Composite Channel" ∅ | — | `engine-core/src/cmd/channel_cmds.rs:279` |
| ⌘3 … ⌘9 | "Target Channel 3…9" ∅ | canal existe | `engine-core/src/cmd/channel_cmds.rs:290-296` |
| ⌘\\ | "Target Layer Mask" ∅ | camada com máscara | `engine-core/src/cmd/channel_cmds.rs:281` |
| \\ | "Toggle Layer Mask Overlay" ∅ | — | `engine-core/src/cmd/mask_view_cmds.rs:24`, `:200-206` |
| ⌘⌥2 | "Load Luminosity" ∅ (seleção pela luminosidade) | — | `engine-core/src/cmd/channel_cmds.rs:286` |
| ⌘↩ / ⌘⇧↩ / ⌘⌥↩ / ⌘⌥⇧↩ | demarcador → seleção: fazer / adicionar / subtrair / interseção ∅ | — | `engine-core/src/cmd/vector_cmds.rs:209`, `:220`, `:230`, `:241` |
| + / − | operação de demarcador (combinar/subtrair) | Canetas e Seleção de demarcador | `ui/input/shortcuts.rs:411` (`path_components::handle_keys`) |
| ⌘⇧. / ⌘⇧, | "Increase/Decrease Type Size" ∅ (2 pt) | camada de texto | `engine-core/src/cmd/type_cmds.rs:1295-1296` |
| ⌘⌥⇧. / ⌘⌥⇧, | idem de 10 em 10 ∅ | camada de texto | `engine-core/src/cmd/type_cmds.rs:1297-1298` |

### 6.4 Janela, vista e edição (comandos do shell sem menu)

| Tecla (macOS) | Ação | Condição | Fonte |
|---|---|---|---|
| F / ⇧F | **Alternar modo de tela** / "Cycle Screen Mode Backward" ∅ | sem tela cheia sem documento; não editando texto | `engine-core/src/shell_commands.rs:50-51`; `ui/menus.rs` (`refused`) |
| ⌘⇧F1 / ⌘⇧F2 | **Escurecer / Clarear interface** (4 temas) | sempre | `engine-core/src/shell_commands.rs:53-54` |
| ⌘⌥T | **Transformação livre de uma cópia** | camada ativa, sem transformação aberta | `engine-core/src/shell_commands.rs:55`; `ui/menus/state.rs` |
| Tab | **Mostrar/ocultar todos os painéis** (Ferramentas, barra de opções e dock) | — | `engine-core/src/shell_commands.rs:75` |
| ⇧Tab | **Mostrar/ocultar painéis** (só o dock) | — | `engine-core/src/shell_commands.rs:76` |
| ⌃Tab / ⌃⇧Tab | **Próximo / Documento anterior** (⌘Tab é do sistema) | há documento | `engine-core/src/shell_commands.rs:80-81` |
| ↑↓←→ (⇧: 10 px) | desloca camadas (Mover) ou o contorno da seleção (1 pixel de tela); ⌥ duplica antes; série de toques = 1 passo de histórico (pausa padrão 1000 ms) | ⌘+setas fazem o mesmo de outras ferramentas (⌘ = Mover); não com laço aberto, transformação ou texto | `ui/tools/move_mods.rs:10`, `:144-156`; `ui/input/hold_keys.rs:6`, `:51-55`; `ui/input/nudge_bundle.rs:1-11`; `engine-core/src/prefs.rs:556` |
| Esc (ocioso) | 1º zera rotação da vista; senão sai da tela cheia; senão Desmarcar (exceto com o Pincel) | ninguém mais tomou o Esc (gesto, texto, paleta, menus, diálogos, popups) | `ui/input/shortcuts.rs:326-368` |
| Esc (Adic./Excl. ponto; Seleção de demarcador) | estágios: oculta âncoras → desmarca o demarcador; desmarca componentes | — | `ui/input/shortcuts.rs:369-410` |
| ↩ / Esc | confirma / cancela transformação, corte, corte em perspectiva, texto, Remover | sessão aberta (botões ✓/⊘ da barra fazem o mesmo) | `ui/tools/perspective_crop_ui.rs:134`; `ui/panels/options_bar.rs:76-95`; leitura das teclas: framework |
| ↩ / ⌫ | fecha / remove ponto do laço aberto | Laço poligonal / magnético | `ui/panels/options_bar/selection.rs:217-226` |

### 6.5 Teclas alternativas e variantes com ⌥ de itens de menu

| Tecla | Ação | Fonte |
|---|---|---|
| F2 / F3 / F4 | Recortar / Copiar / Colar (além de ⌘X/⌘C/⌘V) | `engine-core/src/prefs/shortcuts.rs:140-142` |
| ⇧⌫ | Editar › Preencher… | `engine-core/src/prefs/shortcuts.rs:143` |
| ⇧F7 | Selecionar › Inverter | `:144` |
| ⌘+ | Ampliar (além de ⌘=) | `:145` |
| ⌘⌥0 | 100 % (além de ⌘1) | `:146` |
| F9 | Janela › Ações | `:147` |
| (só fora do Mac) ⌃F4 | Fechar | `:150-151` |
| ⌥ ao escolher um item de Imagem › Ajustes (ou ⌥ + seu atalho, ex. ⌘⌥L, ⌘⌥M) | abre o diálogo com as últimas configurações (`{"lastSettings":true}`) | `ui/menus/items.rs:168-171`; `ui/input/shortcut_dispatch.rs:341-343` |
| ⌥ + Camada › Nova › Camada (⌘⇧N → ⌘⌥⇧N) | cria a camada sem diálogo | `ui/input/shortcut_dispatch.rs:338-343` |
| ⌥ em Mesclar visíveis / Mesclar abaixo / Mesclar camadas | vira Carimbar visíveis / Carimbar para baixo | `ui/menus/items.rs:172-173`; `engine-paint/src/cmd/stamp_cmds.rs:182-187` |

Observação: o Linux (Cinnamon, MATE, Xfce, KDE<6) captura ⌥+clique; o app só detecta e avisa na barra de status (`ui/input/alt_grab.rs:1-11`) — irrelevante no macOS.

## 7. Diálogos principais

### 7.1 Novo documento — File › New… (⌘N)

Fontes: UI `crates/ui-egui/src/dialogs/new_doc_ui.rs:41-295` (o diálogo em si é `NewDocumentDialog` do framework); comando `crates/engine-core/src/cmd/table/store/file_menu.rs:8-14`; presets `crates/engine-core/src/cmd/document_preset_cmds.rs`.

| Campo (`file.new`) | Faixa / valores | Padrão do comando |
|---|---|---|
| Nome (`name`) | texto | — ("Sem título-N" pelo app: não determinado) |
| Largura (`width`) | 1..300000 px (arredondado) | 1920 |
| Altura (`height`) | 1..300000 px | 1080 |
| Unidade do campo | px, in, cm, mm, pt, pica (`unit_key`, new_doc_ui.rs:230-239) | unidade da régua |
| Resolução (`resolution`) | 1..30000 ppi | 72 |
| Modo de cor (`mode`) | Bitmap, RGB, Tons de cinza, CMYK, Lab | rgb |
| Profundidade (`depth`) | 1 (só Bitmap), 8, 16, 32 bits | 8 |
| Conteúdo do fundo (`background`) | Branco, Preto, Cor do plano de fundo, Transparente (não em Bitmap), personalizada `#rrggbb` (seletor de cor) | white |
| Prancheta (`artboard`) | bool — uma prancheta sobre a tela, com "Camada 1" vazia, sem Plano de fundo | false |
| Perfil (`profile`) | "working" (perfil de trabalho), "none" (Não gerenciar cor), id embutido ou arquivo .icc | working |
| Proporção de pixel | lista + personalizadas (`custom_pixel_aspects`, :148-158) | quadrado |

- O diálogo **abre com as últimas configurações usadas** (`app.new_document_options()`, :42) e, se houver imagem na área de transferência, oferece a predefinição **Área de transferência** no tamanho dela e abre nela (:43-44, :59-61).
- Resoluções de impressão/tela vêm de Preferências › Unidades e réguas (:47-49, :62-67).
- **Predefinições salvas** do usuário (até 256, `MAX_PRESETS`, document_preset_cmds.rs:19): salvar/excluir/renomear → `document.presets.save/delete/rename` (new_doc_ui.rs:104-118). **Recentes**: até 20 (`MAX_RECENT`, :21), `document.recent.add`.
- **Categorias embutidas (Foto, Impressão, Arte e ilustração, Web, Dispositivos móveis, Filme e vídeo…)**: **não determinado** — vivem no `NewDocumentDialog` do craft-libs, fora do clone.
- Botões: Criar / Fechar (framework).

### 7.2 Tamanho da imagem — Image › Image Size… (⌥⌘I no catálogo)

Fontes: comando `crates/engine-core/src/cmd/image_cmds.rs:1411-1418`; UI `crates/ui-egui/src/dialogs/sizing.rs:142-262` (formulário `ImageSize` do framework).

| Campo | Valores | Padrão |
|---|---|---|
| Largura / Altura | número na unidade escolhida; vinculadas (restringir proporções, do framework) | tamanho atual |
| Unidade | Pixels, Porcentagem, Polegadas, Centímetros, Milímetros, Pontos, Paicas (+ Colunas com largura/medianiz das preferências) (sizing.rs:22-33) | unidade da régua (ou px ao reabrir um passo gravado) |
| Resolução | ppi | a do documento |
| Reamostrar | Automático, Preservar detalhes, Bicúbica mais suave, Bicúbica mais nítida, Bicúbica, Vizinho mais próximo, Bilinear, Lanczos; desligado = `none` (muda só a resolução) (sizing.rs:50-63) | Preferências › Geral › Interpolação de imagem = **Bicúbica automática** (prefs.rs:324) |
| Leitura "Tamanho da imagem:" | bytes da imagem achatada (ex.: "138.1M") | — |

- Documento em Cores indexadas: só Automático e Vizinho mais próximo (sizing.rs:160-166).
- Parâmetros extras só por script: `percent`, `keepPrintSize`, `scaleStyles=true`, `units px|pt`.
- Atalho do catálogo: ⌥⌘I (`menu_catalog.rs:221`); Tamanho da tela: ⌥⌘C (`menu_catalog.rs:222`).

### 7.3 Tamanho da tela de pintura — Image › Canvas Size… (⌥⌘C no catálogo)

Fontes: comando `image_cmds.rs:1419-1426`; UI `sizing.rs:75-107, 172-180, 252-261`.

| Campo | Valores | Padrão |
|---|---|---|
| Largura / Altura | número na unidade | tamanho atual |
| Unidade | as mesmas do Tamanho da imagem; o comando aceita `px` ou `percent` | unidade da régua |
| Relativo | bool (no comando: soma ao tamanho; o diálogo envia sempre absoluto, `relative:false`) | false |
| Âncora | grade 3×3: topLeft, top, topRight, left, center, right, bottomLeft, bottom, bottomRight | center |
| Cor da extensão | Primeiro plano, Plano de fundo, Branco, Preto, Cinza (#808080), Outra (#rrggbb), Transparente (só sem Plano de fundo — `has_background`) | background |

### 7.4 Exportar como — File › Export › Export As… (⌥⇧⌘W)

Fontes: `crates/ui-egui/src/dialogs/export_dialog.rs` (1358 linhas; o diálogo é `ExportAs` do framework com prévia e estimativa de tamanho).

| Configuração (`SETTINGS`, :43-58) | Valores (`valid_setting`, :64-79) | Padrão |
|---|---|---|
| Formato | PNG, JPG, WebP, TIFF, TGA, ICO, JPEG XL (:29; lista = `ExportFormat::standard()` + JPEG XL, :227-231) | png |
| Qualidade | 1..100 (JPG e WebP com perdas) | 85 (:617) |
| Sem perdas | bool (WebP) | false |
| Transparência | bool (JPG nunca) | true |
| Dimensionamento | `scale` (Escala 1..1000 %) ou `pixels` (Largura/Altura 1..MAX_PX + Travar proporção) | escala 100 % |
| Reamostragem | Bicúbica, Automática, Bicúbica mais nítida, Bicúbica mais suave, Bilinear, Vizinho mais próximo, Preservar detalhes (:235-243) | `bicubicAutomatic` (export_preset_cmds.rs:31) |
| Metadados | Nenhum, EXIF (direitos autorais e contato), Todos | — (chave ausente mantém EXIF/resolução) |
| Bits TGA | auto, 24, 32 | auto |
| Espaço de cor | Documento ou sRGB (`profile`) + Incorporar perfil (`embedProfile`, padrão true) | — |

- JPG sai **progressivo**, subamostragem 4:2:0 com qualidade ≤ 50 (:620-636).
- **Predefinições de exportação** salvas (`preset_library`, :246-256). O diálogo **lembra a última configuração** (`REMEMBER`, :36).
- Também serve à *Exportação rápida* (File e Layer › Quick Export as PNG; camadas selecionadas exportadas uma por arquivo, :372-400). A Exportação rápida do menu Arquivo usa o formato de Preferências › Exportar: PNG (padrão), JPG, GIF, WebP ou EXR (`menus/items.rs:220-236`; prefs.rs:722), qualidade JPEG das preferências = 85 (prefs.rs:724).

### 7.5 Salvar para Web (legado) — File › Export › Save for Web (Legacy)… (⌥⇧⌘S)

Fontes: comando `crates/engine-core/src/cmd/web_cmds.rs:87-95`; predefinições `web_cmds/settings.rs:279-319`; UI `crates/ui-egui/src/dialogs/file_ui/web.rs` (`HostedSaveForWeb` do framework, prévia codificada de verdade).

- **Predefinições** (12 na lista, :279-292): GIF 128 com pontilhamento, GIF 128 sem pontilhamento, GIF 32 com/sem, GIF 64 com/sem, GIF restritivo (paleta Web, 256), JPEG Alta (q 60), JPEG Baixa (10), JPEG Média (30), PNG-24, PNG-8 128 com pontilhamento. Aceitas mas fora da lista: JPEG Máxima (100), JPEG Muito alta (80).
- **Parâmetros** (faixa = padrão): formato `gif|png8|png24|jpeg|wbmp|webp` = png24; paleta `perceptual|selective|adaptive|restrictive|exact|systemMac|systemWindows|uniform` = selective; cores 2..256 = 256; tabela de cores fixa/edições; pontilhamento `none|diffusion|pattern|noise` = diffusion, quantidade 0..100 = 88; transparência = true; fosco `#rrggbb|none` = none; entrelaçado = false; aderência à Web 0..100 = 0; qualidade 0..100 = 60 (JPEG/WebP com perdas); sem perdas (WebP) = false; progressivo = false; otimizado = true; incorporar ICC = false; metadados `none|copyright|copyrightAndContact|allExceptCameraInfo|all` = copyright; converter para sRGB = true; tamanho (largura/altura/porcentagem) e reamostragem `bicubic|bilinear|nearest`; fatias (`all|user|selected`) com saída HTML opcional e pasta `images`.
- Habilitado: `save_for_web_enabled` (documento RGB etc.; regra de modo em `color_cmds.rs:774-790`).

### 7.6 Opções de formato ao Salvar como

Fonte: `crates/ui-egui/src/dialogs/format_prompts.rs:1-60` — Salvar, Salvar como e Salvar uma cópia "estacionam" o salvamento atrás de um diálogo para estes formatos:
- **Opções de JPEG** (`jpeg_options_ui.rs:1-20`, :138-150): Qualidade na escala do Photoshop **0–12** (Baixa 0–4, Média 5–7, Alta 8–9, Máxima 10–12; mapeada para 1–100 por `jpeg_quality`, `engine-core/src/cmd/file_cmds/save.rs:218-220`); Opções de formato: Linha de base ("Padrão"), Linha de base otimizada, Progressiva; leitura do tamanho do arquivo. Começa na qualidade do próprio JPEG aberto, senão na última resposta, senão nas Preferências de exportação (85 → ~10). Fosco e Varreduras: não oferecidos.
- **Opções de TIFF** (`tiff_options_ui.rs:1-12`): Compressão (Nenhuma, LZW, ZIP), Salvar pirâmide de imagem, Salvar transparência (sem Plano de fundo), "Descartar camadas e salvar uma cópia" (TIFF com camadas).
- **Opções de Targa** (`targa_options_ui.rs:1-10`): 24 ou 32 bits/pixel (32 grava o alfa).
- **Opções de DDS** (`dds_options_ui.rs:1-10`): sem compressão ou BC1/BC2/BC3 (DXT1/3/5); gerar mipmaps.

## 8. Formatos de arquivo

Fonte principal: `crates/ui-egui/src/file_dialog/filters.rs`.

### 8.1 Abrir (File › Open…, ⌘O) — `OPEN_EXTS`, filters.rs:12-17; filtros por formato, :25-60

| Formato | Extensões |
|---|---|
| Photoshop | psd, psb, psdt |
| PhotoCraft (nativo) | pcraft |
| Affinity | af, afdesign, afphoto, afpub |
| Amiga IFF | iff, lbm, ilbm |
| BMP | bmp, dib |
| DDS | dds |
| DICOM | dcm, dicom, dc3 |
| DPX e Cineon | dpx, cin |
| FITS | fits, fit, fts |
| GIF | gif |
| GIMP | xcf, xcfgz, gz |
| HEIF | heic, heif, hif |
| ICO | ico |
| JPEG | jpg, jpeg |
| Krita | kra, krz |
| OpenEXR | exr |
| OpenRaster | ora |
| Paint.NET | pdn |
| PCX | pcx |
| PNG | png |
| Portable Bitmap | pbm, pgm, ppm, pnm, pam, pfm |
| QOI | qoi |
| Radiance HDR | hdr |
| RAW | dng, cr2, cr3, nef, nrw, arw, pef, orf, rw2, raf |
| SVG | svg, svgz |
| Targa | tga |
| TIFF | tif, tiff |
| WebP | webp |
| XPM | xpm |
| Recursos (vão para bibliotecas) | abr (pincéis), grd (degradês), asl (estilos), aco/act/ase (amostras), kys (atalhos) |

Total: 29 formatos de imagem/documento + 5 tipos de recurso, 76 extensões. Leitores no crate `crates/io` (`psd_import`, `ora`, `kra`, `pdn`, `pdf_import`, `raw.rs`, `flat`…) e o pacote nativo em `crates/format` (`.pcraft` = zip com `manifest.json`, blocos 256×256 zstd, blobs; `crates/format/src/lib.rs:1-10`). Também: File › Open As…, Open as Smart Object…, Open EXR Parts…, New from Clipboard.

### 8.2 Salvar como (⇧⌘S) — `SAVE_FILTERS`, filters.rs:68-97

PSD (psd, psb) · PSB Documento grande (psb) · PhotoCraft (pcraft) · Amiga IFF (iff) · BMP (bmp, dib) · Cineon (cin) · DDS (dds) · DPX (dpx) · FITS (fits, fit) · GIF (gif) · ICO (ico, até 256×256 com alfa) · JPEG (jpg, jpeg) · JPEG XL (jxl) · Netpbm (pnm; o codificador escolhe P5/P6/P7/PFM) · OpenEXR (exr) · OpenRaster (ora) · PDF (pdf) · PNG (png) · Radiance HDR (hdr) · Targa (tga) · TIFF (tif, tiff) · WebP (webp) — **22 tipos**. O tipo da extensão sugerida vem primeiro; o padrão é PSD (.pcraft para documentos .pcraft) (:62-67, :169-205).
- **Mantêm camadas**: psd, psb, pcraft, ora (+ kra, xcf no estimador) (`crates/io/src/export_estimate.rs:15-17`); TIFF pode guardar camadas (`crates/io/src/tiff_layers.rs:84`, opção "Descartar camadas"); PDF mantém camadas em Pranchetas para PDF (`engine-core/src/cmd/artboard_cmds.rs:967-969`). Os demais gravam a imagem achatada.
- **Salvar uma cópia** restringe a lista conforme modo/profundidade: RGB 8 bits = tudo menos cin/exr/hdr; RGB 32 bits = psd/psb/pcraft + codecs que escrevem float RGB; CMYK 8 bits = psd, psb, pcraft, jpg, pdf, tif (filters.rs:100-133).
- Exportação de recursos: Amostras de cor (.aco), Tabela de cores (.act), Swatch Exchange (.ase) (:137).

### 8.3 Exportar

- **Exportar como**: PNG, JPG, WebP, TIFF, TGA, ICO, JPEG XL (export_dialog.rs:29) — 7.
- **Exportação rápida**: PNG (padrão), JPG, GIF, WebP, EXR — 5 (`menus/items.rs:220-236`; na versão web só PNG).
- **Salvar para Web (legado)**: GIF, PNG-8, PNG-24, JPEG, WBMP, WebP — 6 (web_cmds.rs:92).
- Outros itens de File › Export (pranchetas/camadas/composições para arquivos, PDF, tabelas de pesquisa de cor, demarcadores para Illustrator, vídeo): ver §2 (barra de menus).

## 9. Prioridade para o Excalibur (Estúdio › Foto)

Este é o subconjunto que sugerimos reimplementar primeiro, na ordem de uso típico. O nome, a tecla, o padrão e o lugar de cada coisa seguem as seções acima, para que quem conhece o PhotoCraft ou o Photoshop se oriente sem esforço.

A coluna **Viável em JS/canvas** considera o WebView do Tauri no macOS (WebKit), **sem dependências**:
- ✅ dá para fazer direto com Canvas 2D e `ImageData`;
- ◐ dá, mas com algoritmo próprio de porte médio ou com limitação;
- ✗ não cabe no subconjunto (exige ML, codec complexo ou o motor inteiro).

Onde o custo por pixel for alto, o cálculo pode ir para um Web Worker com `OffscreenCanvas`. A alternativa é um comando Rust, decisão que fica para o `docs/DECISIONS.md`.

**Avisos de WebKit**, com base no conhecimento geral das APIs; verificar na versão mínima do macOS antes de depender deles:
- não contar com `CanvasRenderingContext2D.filter` para desfoques: fazer o desfoque em JS;
- `canvas.toBlob('image/webp')` não é garantido: o navegador pode devolver PNG;
- PNG e JPEG são garantidos.

### P0 — núcleo (MVP)

| Área | O que reimplementar (ref. PhotoCraft) | Viável em JS/canvas | Observações para a implementação |
|---|---|---|---|
| Documento | Novo… ⌘N (L, A, resolução, fundo branco/transparente/cor; padrão 1920×1080, 72 ppi, RGB 8 bits — §7.1); Abrir ⌘O (PNG/JPEG/WebP via `<img>`/`createImageBitmap`); Fechar ⌘W | ✅ | Só RGB 8 bits no MVP. Modos CMYK, Lab e 16/32 bits ficam fora |
| Camadas | Painel Camadas (olho, miniatura, nome, renomear com duplo clique, arrastar para reordenar); Nova camada ⇧⌘N; Duplicar; Excluir; Opacidade; **Modo de mesclagem**; bloqueio de transparência e de posição; Mesclar camadas ⌘E (`layer.mergeLayers`); Mesclar visíveis ⇧⌘E; Achatar; grupos simples | ✅ / ◐ | Os modos usam `globalCompositeOperation` (multiply, screen, overlay, darken, lighten, color-dodge, color-burn, hard-light, soft-light, difference, exclusion, hue, saturation, color, luminosity). "Passagem" de grupo e Preenchimento ≠ Opacidade exigem compor em JS (◐) |
| Seleção | Letreiro retangular/elíptico (M; ⇧ quadrado, ⌥ do centro), Laço e Laço poligonal (L), **Varinha mágica** (W; tolerância 32, contíguo, suavização), Selecionar tudo ⌘A, Desmarcar ⌘D, Inverter ⇧⌘I, Difusão (⇧F6), modos Nova/Adicionar/Subtrair/Interseção na barra | ✅ | A seleção vira uma máscara alfa (canvas em tons de cinza) e as formigas marchando um contorno tracejado. Varinha = flood fill no `ImageData`; difusão = desfoque da máscara |
| Mover e transformar | Mover (V; setas 1 px, ⇧ 10 px; ⌥ duplica); Transformação livre ⌘T (escala, rotação, ↩/Esc) | ✅ / ◐ | Escala e rotação usam `setTransform`. Distorcer/Perspectiva/Deformar exigem malha de triângulos (◐) |
| Recortar | Corte demarcado (C) com alças, proporção, ↩ confirma; Imagem › Cortar; Aparar | ✅ | — |
| Pintura | **Pincel** (B; tamanho, dureza, opacidade, fluxo; `[ ]` tamanho, `⇧[ ⇧]` dureza, dígitos = opacidade), **Lápis**, **Borracha** (E), **Lata de tinta** (G; tolerância 32, contíguo), **Degradê** (G; linear, radial, angular; editor simples de paradas) | ✅ | O pincel carimba círculos com gradiente radial ao longo do traço (espaçamento de cerca de 25% do diâmetro). A lata é um flood fill. O degradê usa `createLinearGradient`/`createRadialGradient`/`createConicGradient` |
| Cor | Cores de frente e fundo, D (padrão), X (trocar); **Conta-gotas** (I; amostra 1 px, 3×3, 5×5); painel Cor (HSB/RGB/hex); Amostras | ✅ | `getImageData` 1×1 ou média de N×N |
| Texto | Texto horizontal (T): fonte, tamanho, cor, alinhamento; editar no canvas; Rasterizar | ✅ / ◐ | `fillText` com as fontes baixadas pelo app Fonte (já servidas localmente). A edição inline pode ser um `<textarea>` sobreposto |
| Navegação | **Mão** (H; Espaço mantido), **Zoom** (Z; ⌘= ⌘− ⌘0 ⌘1; ⌘Espaço/⌥Espaço mantidos), Girar vista (R) opcional | ✅ | Escala e deslocamento do viewport; o documento não muda |
| Histórico | Desfazer ⌘Z / Refazer ⇧⌘Z; painel Histórico (lista de estados, clique volta) | ✅ / ◐ | Guardar por passo só as regiões alteradas (tiles), para caber na meta de RAM; limite de estados configurável |
| Ajustes (Imagem › Ajustes) | Brilho/Contraste, **Níveis ⌘L**, **Curvas ⌘M**, Exposição, **Matiz/Saturação ⌘U**, Equilíbrio de cores ⌘B, Preto e branco ⌥⇧⌘B, **Inverter ⌘I**, **Dessaturar ⇧⌘U**, Posterizar, Limiar, Vibração | ✅ | Todos são operações por pixel ou LUT de 256 entradas. Usar exatamente as faixas e os padrões de §5.1 |
| Filtros | **Desfoque gaussiano** (raio 0,1–1000; 1), Desfoque de caixa, Desfoque de movimento, **Máscara de nitidez** (quantidade 50%, raio 1, limiar 0), Aplicar nitidez, Adicionar ruído, Mediana, Mosaico, Alto-passo, Deslocamento; Último filtro ⌥⌘F | ✅ | Desfoque gaussiano separável (ou 3 passadas de caixa); nitidez = original + quantidade × (original − desfoque). Aplicar na camada ativa, ou na seleção se houver |
| Tamanho | **Tamanho da imagem** ⌥⌘I (L/A em px ou %, vincular proporção, reamostragem Vizinho mais próximo/Bilinear/Bicúbica); **Tamanho da tela** ⌥⌘C (âncora 3×3, cor da extensão) | ✅ / ◐ | Vizinho mais próximo e bilinear são diretos. Bicúbica ou Lanczos de qualidade exigem convolução em JS (◐). Não usar `imageSmoothingQuality` como substituto da bicúbica |
| Exportar | **Exportar como** ⌥⇧⌘W (PNG/JPEG, qualidade 1–100 = 85, escala %); **Exportação rápida como PNG** | ✅ | `canvas.toBlob`. Pedir o caminho pelo Rust (`files::scoped`) |
| Salvar | Salvar ⌘S / Salvar como ⇧⌘S num **formato aberto com camadas** | ◐ | Sugestão: **OpenRaster (.ora)**, um ZIP com `stack.xml` e PNGs, que o PhotoCraft lê e grava (§8). ZIP sem compressão é trivial em JS. PSD fica fora do MVP |

### P1 — logo depois

| Área | Itens | Viável |
|---|---|---|
| Máscaras | Máscara de camada (Adicionar, Ativar/Desativar, Aplicar, Excluir; pintar na máscara), Máscara rápida Q, Máscara de corte ⌥⌘G | ✅ |
| Seleção | Selecionar › Modificar (Borda, Suavizar, Expandir, Contrair), Expandir seleção / Semelhante, Intervalo de cores, Transformar seleção, Salvar/Carregar seleção | ✅ / ◐ |
| Retoque | Carimbo (S; ⌥-clique define a origem), Borracha mágica, Borracha de plano de fundo, Desfoque/Nitidez/Borrar, Subexposição/Superexposição/Esponja (O) | ✅ / ◐ |
| Ajustes | Filtro de fotos, Mixer de canais, Mapa de degradê, Cor seletiva, Pesquisa de cores (.cube), **Camadas de ajuste** não destrutivas (painel Propriedades) | ✅ / ◐ |
| Painéis | Propriedades (documento/camada/ajuste), Histograma, Informações, Navegador, Canais (só visualização RGB e alfa) | ✅ |
| Imagem | Rotação da imagem (180°, 90° horário/anti-horário), Inverter horizontal/vertical, Tom/Contraste/Cor automáticos | ✅ |
| Filtros | Pixelização (Cristalizar, Meio-tom colorido), Estilização (Entalhe, Indicação de arestas, Solarizar), Distorção (Redemoinho, Espremer, Esfera, Onda, Coordenadas polares), Renderizar › Nuvens | ✅ / ◐ |
| Estilos de camada | Sombra projetada, Traçado, Brilho externo, Sobreposição de cor | ◐ |

### P2 — depois ou fora de escopo

- ◐ Formas vetoriais (U), Caneta e demarcadores (P/A), texto em caminho e vertical.
- ◐ Pranchetas, Composições de camadas, Ações.
- ✗ Exige ML ou modelos: Seleção de objeto, Selecionar assunto, Remover, Remover plano de fundo, Preenchimento sensível ao conteúdo, Seleção rápida (aproximável com crescimento de região, ◐).
- ✗ Codec ou algoritmo de grande porte: Liquefazer, Correção de lente, Grande-angular adaptável, Ponto de fuga, RAW, PSD completo, HDR, Desfoque de lente, Redução de ruído e a Galeria de filtros (47 efeitos).
- ✗ Gerenciamento de cor (perfis ICC, prova), CMYK, Lab, 16 e 32 bits, impressão, vídeo e linha do tempo, plug-ins WebAssembly.

### Notas de fidelidade

- **Rótulos**: usar os rótulos pt-BR das tabelas acima (craft-i18n). Os marcados com ∅ precisam de tradução nossa.
- **Atalhos**: usar a coluna macOS. Não há conflito com o sistema, porque o PhotoCraft já evita os reservados (⌘Tab, ⌘⇧Tab, ⌘⌥Esc, ⌘\`; `crates/engine-core/src/prefs/shortcuts.rs:160-166`). O Excalibur ainda precisa conferir conflitos com os atalhos globais da Dock e do ⌘K.
- **Dados abertos**: o projeto pede formato aberto. ORA e PNG por camada atendem; o `.pcraft` do PhotoCraft é ZIP com blocos zstd (`crates/format/src/lib.rs:1-10`), e o zstd não está disponível no WebKit sem dependência.
