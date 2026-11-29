# Novas funcionalidades pedidas depois do prompt definitivo

Todas: local‑first, sem telemetria, sem feed algorítmico, sem CDN em runtime, rede somente por ação explícita do usuário.

## 1. Mosaico — mural de inspirações (id `inspire`)
Pedido: "similar ao Pinterest, mais clean, para guardar inspirações"; referências: Cosmos, Dieline, Same Energy, Siteinspire, Are.na, Lummi.
- **Modelo**: cada item = arquivo de imagem em `~/Documents/ExcaliburVault/Mosaico/<coleção>/` + sidecar `.json` (título, nota, fonte/URL, autor, tags, cores, data). Formato aberto, legível sem o app.
- **Grade** masonry (CSS columns ou grid com alturas calculadas), lazy‑load de miniaturas (gerar thumbs em cache), zoom em tela cheia, navegação por teclado.
- **Coleções** (estilo canais do Are.na): criar/renomear/mover; um item pode estar em várias (via links lógicos no SQLite ou listas nos sidecars).
- **Salvar de**: arrastar arquivo, colar imagem (⌘V), URL de imagem (download sob clique), e **"Salvar no Mosaico"** a partir do Excalibur Browser (menu de contexto/atalho). Guardar URL de origem e autor para atribuição.
- **Busca**: texto (título/nota/tags) + **por cor** (extrair paleta dominante ao salvar, no Rust) + "parecidos" por cor (simples, sem ML remoto). Nada de upload para serviços de similaridade.
- **Exportar**: coleção → pasta/zip; copiar imagem; abrir no Estúdio.
- **Fora de escopo (por privacidade)**: feed, recomendações, contas, curtidas, rastreamento. Direitos autorais: o app guarda cópia pessoal com atribuição; avisar que a licença é do autor.
- **Aceite**: salvar 3 formas (arrastar, colar, URL), criar coleção, buscar por cor, reabrir o app offline com tudo presente, 1000 itens rolando sem travar (medir e registrar).

## 2. Fonte — gerenciador de tipografia (id `typeface`)
Pedido: "type face manager com fontes do Google".
- **Catálogo**: baixar a lista da Google Fonts Developer API **somente sob clique em "Atualizar catálogo"** (chave API do usuário guardada no Cofre; alternativa sem chave: repositório público `google/fonts` no GitHub). Cache local em SQLite.
- **Sem CDN em runtime**: ao "Adicionar à biblioteca", baixar os arquivos (TTF/WOFF2) para `~/Library/Application Support/Excalibur/fonts/` e usar `@font-face` com `asset:` local. A pré‑visualização de famílias não baixadas mostra só nome/categoria (sem carregar fonte remota).
- **Recursos**: busca/filtro (categoria, idioma, peso), texto de amostra e tamanho, comparar até 3 famílias, favoritos, coleções, informações de licença (OFL/Apache) visíveis, exportar `@font-face` CSS ou zip.
- **Instalar no sistema** (macOS: `~/Library/Fonts`) **com confirmação explícita** e opção de remover. Nunca sobrescrever fontes existentes.
- **Integração**: fontes da biblioteca disponíveis no Estúdio e no Editor de Documentos.
- **Aceite**: baixar uma família, usá‑la offline, instalar/remover do sistema, exportar CSS.

## 3. Repositórios — Git estilo GitHub Desktop (id `git`)
Pedido: "github for desktop; cria um repositório local e pode ser publicado no GitHub".
- **Motor**: preferir crate `git2` (libgit2, vendored) para init/status/diff/stage/commit/branch/log/clone/pull/push; alternativa: CLI `git` do sistema (verificar presença e informar se faltar). Decidir e registrar em DECISIONS.md.
- **Funções**: criar repo (init + .gitignore/README/licença opcionais), adicionar repo existente, alterações (arquivo a arquivo, diff lado a lado), stage parcial, commit (nome/e‑mail configuráveis), branches (criar/trocar/mesclar), histórico, clone por URL, pull/push, desfazer último commit local.
- **Publicar no GitHub**: `POST https://api.github.com/user/repos` (nome, descrição, privado/público), depois adicionar `origin` e push. Autenticação por **PAT** ou OAuth **device flow** (sem servidor próprio). **Token só no Cofre**, nunca em `.git/config`, URL de remoto ou logs; usar credential callback do git2 em memória.
- **Segurança**: caminhos via `files::scoped()`; nunca executar hooks de repositório clonado sem aviso (git2 não executa por padrão; o CLI sim → usar `core.hooksPath=/dev/null` ao clonar); confirmar push forçado; nunca rodar comandos vindos do repositório.
- **Aceite**: criar repo local → commit → publicar (privado) num repositório real de teste → alterar → push; clone de um repo público; tudo com token no Cofre. **Sem conta GitHub de teste não dá para marcar `real`** — registre isso.
