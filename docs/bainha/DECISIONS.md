# Decisões (Bainha)

Formato do Excalibur: numeradas, reversíveis decididas aqui; caras de desfazer ficam para o Felipe (ver INTEGRACAO.md §3).

**B1 — Nome "Bainha", id `keyring`.** Nomes de apps do Excalibur são pt-BR com sabor arturiano (Avalon, Merlim, Kamelot);
a bainha de Excalibur é o objeto que protege quem a carrega. "Cofre" já existe. Id em inglês minúsculo, como pede o catálogo.

**B2 — App avulso com o contrato do `wm.js`.** `mount(root, ctx)`/`unmount()` e `ctx.win.setTitle`/`ctx.navigate`,
para integrar sem adaptar. A casca `main.js` só simula esse `ctx`.

**B3 — Comandos com prefixo `bainha_`.** Evita colisão com `vault_*` e outros quando entrar no `lib.rs` do Excalibur.

**B4 — Secret Key (2SKD) além da senha mestra.** É o diferencial de segurança do 1Password e protege backups e cópias
soltas do arquivo. Sem servidor, a Secret Key mora num arquivo separado. Limite documentado em SEGURANCA.md.

**B5 — Envelope (chave da conta embrulhada).** Trocar a senha mestra re-embrulha 32 bytes em vez de recifrar tudo com
outra chave, e prepara cofres compartilháveis no futuro.

**B6 — Núcleo Rust só com std.** sha/totp/gerador/força/modelo/Sentinela/CSV/Secret Key/caminhos não dependem de crates.
Assim eles compilam e testam com `rustc --test` mesmo sem crates.io (que é como esta versão foi verificada), e o modelo
compila sem serde via `--cfg puro`. SHA/HMAC/HKDF próprios só para TOTP, HIBP e derivação — cifra e KDF vêm de crates.

**B7 — Estimador de força próprio e espelhado (Rust e JS).** zxcvbn não existe sem dependência nova. O estimador é
conservador e a interface sempre diz "estimativa"; o gerador mostra a entropia **exata** do processo. Mesmos casos de
teste nos dois lados (`CASOS_FORCA` ↔ `bainha-core.test.mjs`).

**B8 — Lista de palavras própria em pt-BR (480 palavras, ~8,9 bits/palavra).** Padrão de 6 palavras (~53 bits) + separador;
entropia mostrada a partir do tamanho real da lista. Uma lista maior (tipo EFF, 7776) fica para depois, offline.

**B9 — Sem favicons.** Buscar ícones de sites seria rede não pedida. Avatar = iniciais do título; demais tipos, ícone da categoria.

**B10 — Vazamentos só por botão, k-anonimato + `Add-Padding`.** Regra do Excalibur: zero chamadas de rede não pedidas.

**B11 — Importar por conteúdo, exportar por caminho validado.** Importar lê o arquivo no WebView (`<input type=file>`),
então nenhum caminho vindo da UI é aberto para leitura. Exportar passa por `caminho::saida()` e exige a senha mestra.

**B12 — Texto selecionado em `--fg` sobre `--ac-soft`.** `--ac` sobre `--ac-soft` dá 4,30:1 no tema claro (abaixo de AA);
o ícone continua em `--ac` (3:1 basta para ícone).

**B13 — Lixeira de 30 dias limpa no desbloqueio.** Sem tarefa em segundo plano; a limpeza roda quando a conta abre.
