# Catálogo de aplicativos

Registro canônico dos apps do Excalibur OS: id no código, nome na interface, função, estado e o que falta.
O registro em código é `src/js/windows/registry.js`. Mudanças de nome ou de escopo entram como decisão numerada em
[`DECISIONS.md`](DECISIONS.md).

**Estado**: `real` = funciona de ponta a ponta e tem passo no autoteste · `parcial` = funciona, mas falta validação com conta,
aparelho ou parte do escopo · `planejado` = ainda não existe.

## Sistema

| id | Nome | Função | Estado | O que falta |
|---|---|---|---|---|
| `browser` | **Avalon** | Navegador e tela inicial: abas nativas com hibernação, bloqueio de rastreadores, downloads, permissões por site | real | — |
| `apps` | **Merlim** | Catálogo de apps por categoria; Utilidades (área de transferência, trechos, monitor, OCR, desinstalador) | real | — |
| `files` | **Acervo** | Arquivos confinados à pasta pessoal, coluna de favoritos, abrir com o app certo | real | Etiquetas |
| `trash` | **Lixeira** | Lixeira própria do Excalibur, restaurar e esvaziar com confirmação | real | — |
| `cloud` | **Nuvem** | Pastas dos serviços de nuvem encontrados no computador | real | Conexão por OAuth além do token |
| `vault` | **Cofre** | Senhas e segredos internos (chave dupla 2SKD, Argon2id, AES‑256‑GCM), TOTP, gerador, Sentinela | real | Preenchimento automático, passkeys, anexos |
| `privacy` | **Segurança** | Roteamento pela rede Tor, verificado antes de se declarar ativo; dados de navegação | parcial | Depende do `tor` instalado |
| `usb` | **USB** | Aparelhos nas portas USB, unidades removíveis (formatar, apagar com sobrescrita, ejetar), homologação, vigilância, histórico e relatórios | parcial | Teste com pendrive de verdade; Linux e Windows não testados em máquina real; bloqueio de verdade (extensão do sistema) |
| `help` | **Guia** | Ajuda pesquisável: primeiros passos conferidos (senha e Cofre), janelas e mesas, atalhos, privacidade, o que cada app faz e limites conhecidos; ⌘?, menu Sistema, Merlim | real | Conteúdo mantido à mão junto de `docs/STATUS.md` |
| `settings` | **Ajustes** | Aparência, Dock, conta e senha, contas do computador, atalhos, privacidade | real | — |

## Produtividade

| id | Nome | Função | Estado | O que falta |
|---|---|---|---|---|
| `office` | **Escritório** | Documento (.docx), Planilha (.xlsx) e Apresentação (.pptx) sobre motores dedicados, em processo isolado | real | Módulo PDF; régua, guias e mestre na Apresentação; motores embutidos no app instalado |
| `editor` | **Editor de Texto** | Texto puro, Markdown e código leve | real | — |
| `notes` | **Notas** | Notas em Markdown com links e etiquetas | real | — |
| `agenda` | **Agenda** | Calendário, lembretes, .ics | real | — |
| `fluxo` | **Fluxo** | Quadros de tarefas: listas, cartões, etiquetas, checklists, modelos e fundos | real | Colaboração entre computadores |
| `expenses` | **Controle** | Finanças pessoais em centavos, categorias, 50/30/20, CSV | real | Metas por categoria |
| `ops` | **Operador** | Propostas, cadastros, financeiro e folha de pagamento (férias, 13º, rescisão) | real | Estoque e notas fiscais |
| `hub` | **Hub** | CRM: contas, contatos, leads com conversão, funil de oportunidades; Marketing (segmentos, e-mails em blocos, campanhas A/B pelo Brevo, relatórios) | real | Marketing com conta real do Brevo; outros provedores |
| `reader` | **Leitor** | PDF, HTML e imagens avulsos | real | Sumário do PDF |
| `library` | **Livreiro** | Biblioteca de EPUB e PDF com estante, coleções, leitor paginado e destaques | real | — |
| `ai` | **Nova** | Assistente de IA local que age nos apps com confirmação; nunca lê o Cofre; rosto animado que reage ao pedido | real | Estabilidade com modelos pequenos |

## Criação

| id | Nome | Função | Estado | O que falta |
|---|---|---|---|---|
| `studio` | **Estúdio** | Foto, Vetor e Página: editores com menus, ferramentas, painéis e atalhos completos | real | Itens de menu desabilitados; CMYK e perfis de cor; módulos Som, Filme e Efeitos |
| `typeface` | **Typo** | Gerenciador de fontes: catálogo, amostras, coleções, comparar, instalar | real | Exportar .zip |
| `mosaic` | **Mosaico** | Referências visuais com coleções | real | — |
| `player` | **Taliesin** | Biblioteca de músicas e filmes (artistas, álbuns, gêneros, anos, direção/elenco, pastas, estatísticas), busca com filtros, fila arrastável, listas e .m3u, editor de etiquetas, MKV por conversão sem recodificar, continuar de onde parou, legendas | real | Trilhas de áudio alternativas e capítulos; HEVC em MKV depende do Mac |

## Desenvolvimento

| id | Nome | Função | Estado | O que falta |
|---|---|---|---|---|
| `code` | **Código** | Editor de código com explorador, busca no projeto, abas e editor dividido | real | Terminal integrado e depurador |
| `git` | **Repositórios** | Git local completo; publicar e clonar em serviços de hospedagem | real (local) · parcial (remoto) | Teste com contas reais |

## Comunicação

| id | Nome | Função | Estado | O que falta |
|---|---|---|---|---|
| `mail` | **Courier** | E-mail IMAP/SMTP: pastas, rascunhos, anexos, HTML isolado | parcial | Teste com contas reais |
| `chat` | **Morse** | Contatos e mensagens cifradas ponta a ponta (Nostr, NIP‑17) | parcial | Grupos, arquivos, teste com relays reais |
| `meet` | **Tavola** | Equipes, canais e chamadas de vídeo ponto a ponto | parcial | TURN, chamada com a Tavola fechada |
| `elo` | **Elo** | O celular no computador pela rede local: pelo navegador do celular (sem instalar) texto nos dois sentidos e bateria; notificações, mensagens e chamadas com o app | parcial | App do celular (Android e iOS) para notificações, mensagens e chamadas |
| `rede` | **Rede** | Aparelhos na rede local (IP, MAC, fabricante, nome, histórico de presença), tráfego deste Mac, Elo automático, registro | parcial | Varredura no app instalado com a permissão de Rede Local do macOS; adaptadores para roteadores com API (MikroTik, UniFi, OpenWrt); aviso e revogação no celular |
| `torrents` | **Torrents** | BitTorrent com conferência de peças e remoção pela Lixeira | real | Escolher pasta de destino; teste com enxame real |

## Lazer

| id | Nome | Função | Estado | O que falta |
|---|---|---|---|---|
| `chess` | **Gambito** | Xadrez com regras próprias, motor local opcional, análise, problemas, PGN | real · parcial (jogo online) | Variantes e livro de aberturas |

## Planejados

| id | Nome | Função |
|---|---|---|
| `transfer` | **Transmitir** | Cliente SFTP com credenciais no Cofre |

## Regras que valem para todo app

- Nada simulado: o que não funciona aparece desabilitado e explicado, ou não aparece.
- Nenhuma marca, ícone ou nome de produto de terceiros na interface.
- Bateria, Wi‑Fi, Bluetooth, volume e desligar na barra superior só mostram e fazem o que o sistema realmente informa e permite.
- Atualização só sob clique, sem telemetria.
