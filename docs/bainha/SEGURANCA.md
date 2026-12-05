# Segurança da Bainha

## Chaves

```
senha mestra ──NFKC──► Argon2id (64 MiB, t=3, p=1, sal 16 B) ──► A (32 B)
Secret Key (128 bits) ──► HKDF-SHA256(sal, info "BNH1 secret key") ──► B (32 B)
KEK = A ⊕ B
KEK ──AES-256-GCM──► embrulha a chave da conta (32 B aleatórios)
chave da conta ──AES-256-GCM──► corpo (JSON com cofres e itens)
```

- **Secret Key**: 16 bytes de `OsRng`, mostrados como `B1-XXXXXX-XXXXX-XXXXX-XXXXX-XXXXX` (Base32 Crockford, sem I/L/O/U;
  a leitura aceita minúsculas, espaços e confunde I/L→1, O→0). Fica em `dispositivo.chave` (0600) e no Kit de Emergência.
  Nunca entra no `bainha.enc`.
- **O que isso protege**: quem copiar só o `bainha.enc` (backup, nuvem, pendrive, a cópia `.anterior`) não consegue
  testar senhas mestras por força bruta, porque falta a Secret Key (128 bits).
- **O que não protege**: quem tem o disco inteiro deste computador tem os dois arquivos. Aí sobra a senha mestra + Argon2id.
  É o modelo de derivação em duas chaves (2SKD), todo no dispositivo, sem servidor. A interface não promete mais que isso.
- **Troca de senha mestra**: sal novo, KEK nova, a chave da conta é re-embrulhada. A Secret Key continua a mesma.
  Backups antigos abrem com a senha antiga.

## Formato de `bainha.enc`

| Bytes | Conteúdo |
|---|---|
| 0–3 | `BNH1` |
| 4–15 | Argon2 m (KiB), t, p — u32 LE |
| 16–31 | sal |
| 32–43 | nonce da chave embrulhada |
| 44–91 | chave da conta cifrada (32 + tag 16) — **AAD = bytes 0–31** |
| 92–103 | nonce do corpo (novo a cada gravação) |
| 104– | corpo cifrado + tag — **AAD = bytes 0–91** |

Mudar qualquer byte do cabeçalho, trocar parâmetros do Argon2 (downgrade) ou colar o corpo de outro arquivo faz a
abertura falhar. Parâmetros fora de faixa (m < 19 MiB ou > 1 GiB, t > 10, p > 4) são recusados antes de rodar o Argon2.

Gravação: temporário 0600 → `fsync` → `rename`; o arquivo anterior vira `bainha.enc.anterior`.

## Interface

- Listas e detalhe nunca recebem valores de campos ocultos nem chaves TOTP (`preenchido: true`, `valor: ""`).
- Valores saem do Rust só em `bainha_revelar` (botão Mostrar / Atual na edição) ou direto para a área de transferência.
- Ao salvar, campo secreto vazio = manter. Remover o campo da lista = apagar.
- Área de transferência: limpa após N s, **só se** ainda contiver o mesmo texto (não apaga o que você copiou depois).
- Senha mestra é normalizada (NFKC) no JS antes de ir ao Rust, para "é" composto e decomposto darem a mesma chave.
- Strings sensíveis no Rust ficam em `Zeroizing` (senha mestra, Secret Key, chaves, JSON em claro, CSV).
  Limite: cópias que o WebView e o serde fazem não são zeradas.
- DOM só por `el()`; endereços só viram link se forem `http(s)` (`urlSegura`); `javascript:`/`file:` ficam como texto.
- CSP: `script-src 'self'`, `frame-src 'none'`, `object-src 'none'`, sem `connect-src` externo.
  Capabilities: `core:default`, arrastar janela, `dialog:allow-save`, `opener:allow-open-url`. Sem fs, sem shell.

## Rede

Uma única chamada de rede existe: **Verificar vazamentos**, por botão e com confirmação. Envia
`GET https://api.pwnedpasswords.com/range/<5 primeiros hex do SHA-1>` com `Add-Padding: true`. A senha e o hash completo
nunca saem. Nada roda em segundo plano. Sem ícones de sites (favicons) — o avatar é a inicial do título.

## Caminhos

Exportar CSV e backup usam `caminho::saida()`: absoluto, sem `..`, pai existente e canônico dentro da pasta do usuário,
fora de `.ssh`, `.gnupg`, `Keychains` e da pasta de dados da Bainha, e o destino não pode ser symlink
(mesma política do `files::scoped()` do Excalibur). Importar não usa caminho: o texto vem de um `<input type=file>`.

## Não auditado
Ninguém além do autor revisou esta implementação. As primitivas (Argon2id, AES-256-GCM) vêm dos crates RustCrypto
`argon2` 0.5 e `aes-gcm` 0.10, os mesmos do Cofre do Excalibur. SHA-1/SHA-256/HMAC/HKDF próprios (`sha.rs`) passam nos
vetores oficiais (FIPS 180, RFC 2202, RFC 4231, RFC 5869) e só servem para TOTP, HIBP e a derivação da Secret Key.
