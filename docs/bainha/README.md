# Bainha

Gerenciador de senhas do **Excalibur OS**: local, gratuito e sem telemetria.
Mesma pilha do Excalibur (**Tauri v2 + Rust + HTML/CSS/JS vanilla**, sem build step) e mesmo design system
(tokens de `src/styles/tokens.css`, copiados sem alteração).

> Na lenda, a bainha de Excalibur valia mais que a espada: quem a carregava não sangrava.

**Integrada ao Excalibur** no lugar do Cofre (decisão #42 em `docs/DECISIONS.md`): código em `src-tauri/src/bainha/`
e `src/js/workspace/bainha/`, estilos em `src/styles/bainha.css`, testes em `tests/rust/puro.sh` e `tests/js/bainha-core.test.mjs`.
Este README veio do app avulso: as seções "Rodar" e "Estrutura" abaixo descrevem aquele projeto.

## O que já faz

| Recurso | Como funciona no Cofre | Estado |
|---|---|---|
| Senha mestra + Secret Key (2SKD) | Argon2id(senha) ⊕ HKDF(Secret Key) → chave que embrulha a chave da conta | código ✔ / testes Rust com crates pendentes |
| Kit de Emergência | Tela + impressão da Secret Key | ✔ |
| Cofres (vaults) | Vários cofres, mover itens entre eles | ✔ |
| Tipos de item | Login, Senha, Nota segura, Cartão, Identidade, Conta bancária, Credencial de API, Wi‑Fi, Licença | ✔ |
| Campos personalizados e seções | Texto, oculto, e-mail, URL, telefone, data, mês/ano, número, TOTP | ✔ |
| Senhas de uso único (TOTP) | Código ao vivo com contador, chave Base32 ou `otpauth://` | ✔ (RFC 6238, SHA-1/SHA-256) |
| Gerador | Aleatória, memorável (palavras em pt-BR), PIN — com entropia real | ✔ |
| Auditoria de senhas | **Sentinela**: fracas, reutilizadas, sem HTTPS, antigas, cartões vencendo | ✔ |
| Senhas vazadas | Consulta ao Have I Been Pwned por botão, com k-anonimato (só 5 caracteres do SHA-1 saem) | ✔ |
| Favoritos, etiquetas, busca | Busca sem acento, etiquetas aninhadas (`bancos/pj`) | ✔ |
| Arquivo e Excluídos recentemente | Lixeira de 30 dias, restaurar, apagar de vez | ✔ |
| Histórico de senhas | Últimas 20, reveladas uma a uma | ✔ |
| Bloqueio automático | Configurável (1 min–4 h) + ⌘⇧L | ✔ |
| Área de transferência | Limpa sozinha (10–90 s) se ninguém trocou o conteúdo | ✔ |
| Importar | CSV dos gerenciadores de senha e navegadores mais comuns | ✔ |
| Exportar | CSV compatível com outros gerenciadores (pede a senha mestra) e backup cifrado | ✔ |

### Ainda não disponível
Preenchimento automático e extensão de navegador · passkeys · sincronização entre dispositivos e compartilhamento
de cofres · anexos e item "Documento" · agente SSH e geração de chaves · Travel Mode · lista de sites que aceitam 2FA
(a Sentinela não diz "este site aceita 2FA") · apps móveis. Nada disso é simulado na interface: simplesmente não aparece.

## Rodar

```bash
cd src-tauri
cargo check && cargo clippy -- -D warnings && cargo test
cargo tauri dev            # precisa do tauri-cli v2: cargo install tauri-cli --version "^2"
```

Testes que rodam **sem crates.io** (foi assim que esta versão foi verificada):

```bash
tests/rust/puro.sh         # núcleo Rust só com std: sha, totp, gerador, força, modelo, Sentinela, CSV, Secret Key, caminhos
node --test tests/js/*.test.mjs
node tools/check-invokes.mjs   # invoke() do JS × assinaturas Rust (ferramenta do Excalibur, sem alteração)
node tools/contrast.mjs        # contraste AA dos tokens
```

Prévia da interface num navegador comum, com backend falso em memória (sem cifra, só para ver a tela):

```bash
python3 -m http.server 8765   # na raiz do projeto
# abrir http://localhost:8765/tools/previa/index.html  (?tema=light|dark, ?estado=bloqueada|nova)
```

## Onde ficam os dados

| Arquivo | Conteúdo |
|---|---|
| `<dados do app>/Bainha/bainha.enc` | Conta cifrada (formato em [SEGURANCA.md](SEGURANCA.md)) |
| `<dados do app>/Bainha/bainha.enc.anterior` | Versão anterior (gravação atômica) |
| `<dados do app>/Bainha/dispositivo.chave` | Secret Key deste computador (0600) |
| `<dados do app>/Bainha/prefs.json` | Tempo de bloqueio e da área de transferência (sem segredos) |

`<dados do app>` = `~/Library/Application Support` no macOS, `~/.local/share` no Linux e `%APPDATA%` no Windows.

## Estrutura

```
src-tauri/src/bainha/   ← módulo Rust inteiro (vai para o Excalibur como está)
  sha.rs totp.rs gen.rs palavras.rs model.rs sentinela.rs csvio.rs chave.rs caminho.rs   (só std)
  conta.rs  (Argon2id + AES-256-GCM)    comandos.rs  (31 comandos bainha_*)
src/js/bainha/          ← app vanilla: bainha.js (mount/unmount) + bainha-core.js (funções puras)
src/styles/bainha.css   ← só tokens do design system, prefixo .bn-
src/js/util.js, api.js, styles/tokens.css   ← cópias idênticas das do Excalibur
```

## Capturas (prévia com dados de exemplo)

![Detalhe de um login, tema escuro](capturas/detalhe-escuro.png)
![Sentinela, tema claro](capturas/sentinela-claro.png)
