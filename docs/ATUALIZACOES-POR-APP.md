# Atualização por app

Decisão #202. Cada app do Excalibur é versionado e entregue sozinho, sem tocar no shell (mesa, Dock, janelas, `util.js`, tokens). O código continua onde está em `src/`; o que muda é quem é dono de cada arquivo.

## Onde fica cada coisa

| Caminho | O que é |
| --- | --- |
| `apps/<id>/app.json` | Nome, ícone, versão, se vem no Starter, módulo de entrada e a lista de arquivos de `src/` que pertencem só a esse app. |
| `apps/<id>/NOTAS.md` | Notas de cada versão, a mais nova no topo (`## 0.1.1 · 2026-12-12`). |
| `shell/shell.json` | Versão do shell, os arquivos dele e os módulos **compartilhados** (usados por mais de um app). |
| `site/catalogo.json` | O catálogo que o sistema lê para avisar de atualizações. Gerado; não edite à mão. |

## Como os donos são decididos

`node tools/apps-catalogo.mjs mapa` lê `src/index.html`, `src/js/windows/registry.js` (apps e `APP_CSS`) e segue os imports:

1. **Shell** = o que o `index.html` carrega e tudo o que o `app.js` alcança por `import` estático, mais as partes do shell carregadas sob demanda que nenhum app usa, mais os ativos de `src/assets/`.
2. **App** = o que o módulo do app (e o CSS dele em `APP_CSS`) alcança e que não é do shell.
3. **Compartilhado** = arquivo que dois ou mais apps alcançam. Vai junto com o shell, porque trocá-lo numa atualização de um app poderia quebrar outro.

Rode `mapa` de novo sempre que um app ganhar ou perder arquivos. Versões e Starter já gravados são mantidos.

## Lançar uma versão de um app

```bash
node tools/apps-catalogo.mjs versao notes patch "Busca nas notas mais rápida."
git push origin main notes@0.1.1
node tools/apps-catalogo.mjs catalogo        # atualiza site/catalogo.json
```

`versao` sobe a versão em `app.json`, escreve a nota no topo do `NOTAS.md`, faz o commit e cria a tag `<id>@<versão>`. A tag marca exatamente os arquivos daquela versão do app.

## Lançar uma versão do sistema (instalador)

Decisão #208. O número do instalador mora em vários lugares (`src-tauri/tauri.conf.json`, os `Cargo.toml` e `Cargo.lock` do app e do motor do Escritório, e `shell/shell.json`). Um comando muda todos juntos:

```bash
node tools/versao-sistema.mjs patch "Correções no Estúdio e no Acervo."   # ou minor, major, ou um número: 0.2.0
git push origin HEAD v0.1.1
```

Ele recusa se houver mudanças sem commit ou se a tag já existir, escreve a nota no topo de `docs/VERSOES.md`, faz o commit e cria a tag. O push da tag dispara `.github/workflows/instaladores.yml`, que primeiro roda `node tools/versao-sistema.mjs verificar vX.Y.Z` (falha se algum arquivo estiver em outra versão), depois gera os `.dmg` e cria o rascunho de Release com a nota de `docs/VERSOES.md`. Ao publicar o rascunho, o botão de download do site passa a apontar para a versão nova.

O shell não tem versão própria separada: ele só chega às pessoas dentro do instalador, então anda junto com a versão do sistema.

## O que a verificação garante

`node tools/apps-catalogo.mjs verificar` falha quando:

- um arquivo tem mais de um dono (app × app ou app × shell);
- um arquivo listado não existe mais em `src/`;
- a versão em `app.json` não é semântica ou não está no topo do `NOTAS.md`.

Rode junto com a bateria da seção 5 do `CLAUDE.md`. Testes das funções puras: `node --test tests/js/apps-catalogo.test.mjs`.

## O catálogo

```json
{ "formato": 1, "gerado": "2026-12-11",
  "shell": { "versao": "0.1.0", "sha256": "…" },
  "apps": [ { "id": "notes", "nome": "Notas", "versao": "0.1.0", "starter": true,
              "tag": "notes@0.1.0", "arquivos": 2, "sha256": "…", "notas": { "versao": "0.1.0", "data": "…", "texto": "…" } } ] }
```

O `sha256` cobre os arquivos do app (caminho + conteúdo, em ordem). O sistema compara com o que tem instalado para saber se aquele app mudou.

## Ainda não feito

- O lado do sistema: o Excalibur ainda não lê o catálogo nem baixa um app sozinho. Quando for feito, a consulta segue as regras da seção 3 do `CLAUDE.md` (só com a opção ligada em Ajustes, nunca em laço de menos de 60 s, sem enviar dados do usuário) e a troca de arquivos de um app só pode escrever nos caminhos listados no `app.json` dele.
- Assinatura do catálogo: hoje o `sha256` só detecta mudança; para confiar num download, o catálogo precisa ser assinado.
