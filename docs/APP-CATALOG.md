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
| `files` | **Acervo** | Arquivos confinados à pasta pessoal, coluna de favoritos, abrir com o app certo, arrastar entre pastas, a Mesa e os apps, .zip, visualização rápida com a barra de espaço (#220, #247) | real | Etiquetas |
| `trash` | **Lixeira** | Lixeira própria do Excalibur, restaurar e esvaziar com confirmação | real | — |
| `cloud` | **Nuvem** | Pastas dos serviços de nuvem encontrados no computador | real | Conexão por OAuth além do token |
| `vault` | **Cofre** | Senhas e segredos internos (chave dupla 2SKD, Argon2id, AES‑256‑GCM), TOTP, gerador, Sentinela; reconhece o site aberto na Avalon, preenche o login e oferece guardar o novo (#217) | real | Preencher em apps do macOS, passkeys, anexos |
| `privacy` | **Segurança** | Roteamento pela rede Tor, verificado antes de se declarar ativo; dados de navegação | parcial | Depende do `tor` instalado |
| `usb` | **USB** | Aparelhos nas portas USB, unidades removíveis (formatar, apagar com sobrescrita, ejetar), homologação, vigilância, histórico e relatórios | parcial | Teste com pendrive de verdade; Linux e Windows não testados em máquina real; bloqueio de verdade (extensão do sistema) |
| `help` | **Guia** | Ajuda pesquisável: primeiros passos conferidos (senha e Cofre), Mesa, janelas e espaços, atalhos, privacidade, o que cada app faz e limites conhecidos; ⌘?, menu Sistema, Merlim | real | Conteúdo mantido à mão junto de `docs/STATUS.md` |
| `settings` | **Ajustes** | Aparência, Dock, conta e senha, contas do computador, atalhos, privacidade | real | — |

## Produtividade

| id | Nome | Função | Estado | O que falta |
|---|---|---|---|---|
| `office` | **Escritório** | Documento (.docx), Planilha (.xlsx) e Apresentação (.pptx) sobre motores dedicados, em processo isolado; PDF com miniaturas, sumário, busca, anotações, assinatura visual e junção (#229); coluna para passar de um a outro (#222) | real | Imprimir PDF; navegação de PDF fora do macOS; régua, guias e mestre na Apresentação; motores embutidos no app instalado |
| `editor` | **Editor de Texto** | Texto puro, Markdown e código leve | real | — |
| `notes` | **Notas** | Notas em Markdown com links e etiquetas (barra de formatação, marca-texto, tarefas, imagens e painel de informações, #236; grafo da nota com Agenda, Fluxo, pessoas e arquivos, #239) | real | — |
| `agenda` | **Agenda** | Calendário, lembretes, .ics | real | — |
| `grafo` | **Grafo** | Mapa do que se liga a quê entre notas, pessoas, agenda, lembretes, Fluxo, arquivos e etiquetas, com o motivo; busca, filtros e itens soltos (#245) | real | Só ligações literais; até 400 itens por tipo |
| `fluxo` | **Fluxo** | Quadros de tarefas: listas, cartões, etiquetas, checklists, modelos e fundos; quadro compartilhado com um servidor do Arauto na mesma rede (#233) | real | Compartilhar foi testado com duas instâncias no mesmo Mac, não entre duas máquinas; só rede local; anexos não viajam; sem papéis |
| `expenses` | **Controle** | Finanças pessoais em centavos, categorias, 50/30/20, CSV | real | Metas por categoria |
| `camelot` | **Camelot** | Gestão da empresa em grade de módulos (#144): CRM (contas, contatos, leads com conversão, funil, atividades), Vendas (propostas, cadastros, itens), Financeiro, RH e Folha (férias, 13º, rescisão), Marketing (segmentos, e-mails em blocos, campanhas A/B pelo Brevo, relatórios), Contatos (cadastro único de parceiros para CRM e Vendas, com possíveis duplicados; #149), Configurações, Estoque (saldo, custo médio, mínimo, inventário; #145) , Compras (pedidos a fornecedores; receber entra no estoque e em A pagar; #145) e Faturamento (faturas de cobrança sem valor fiscal, da proposta aceita ou avulsas, com parcelas e baixa no estoque; #146) e PDV (venda de balcão com leitor de código de barras, troco e cupom não fiscal; #147, com sessão de caixa: abertura, sangria, suprimento e fechamento com diferença; #148). Os ids antigos `hub` e `ops` abrem o Camelot | real (módulos herdados do Hub e do Operador); a grade, Contatos, Estoque, Compras, Faturamento e PDV ainda sem testes e autoteste rodados no Mac | NF-e/NFS-e/NFC-e; PDV com um caixa por vez; Marketing com conta real do Brevo |
| `reader` | **Leitor** | PDF, HTML e imagens avulsos | real | Sumário do PDF |
| `library` | **Livreiro** | Biblioteca de EPUB e PDF com estante, coleções, leitor paginado e destaques; capa tirada do arquivo (#224) | real | Capa de PDF fora do macOS |
| `ai` | **Nova** | Assistente de IA local que age nos apps com confirmação, ou pela API do Claude com a chave do usuário (#225); nunca lê o Cofre; rosto animado que reage ao pedido | real · parcial (API do Claude sem teste com chave de verdade) | Estabilidade com modelos pequenos |

## Criação

| id | Nome | Função | Estado | O que falta |
|---|---|---|---|---|
| `studio` | **Estúdio** | Foto, Vetor e Página: editores com menus, ferramentas, painéis e atalhos completos | real (inventário: Foto 505/678, Vetor 560/719, Página 348/400 itens de menu; clique direito com submenus) | Itens de menu desabilitados (lista em `docs/studio/inventario-*.md`); CMYK e perfis de cor; módulos Som, Filme e Efeitos |
| `typeface` | **Typo** | Gerenciador de fontes: biblioteca por origem, pasta e coleção, filtros de estilo e alfabeto, amostras, comparar, instalar | real | Exportar .zip |
| `mosaic` | **Mosaico** | Referências visuais com coleções | real | — |
| `player` | **Taliesin** | Biblioteca de músicas e filmes (artistas, álbuns, gêneros, anos, direção/elenco, pastas, estatísticas), busca com filtros, fila arrastável, listas e .m3u, editor de etiquetas, MKV por conversão sem recodificar, continuar de onde parou, legendas, miniplayer sempre à frente (#256) | real | Trilhas de áudio alternativas e capítulos; HEVC em MKV depende do Mac |

## Desenvolvimento

| id | Nome | Função | Estado | O que falta |
|---|---|---|---|---|
| `code` | **Código** | Editor de código com explorador, busca no projeto, abas e editor dividido | real | Terminal integrado e depurador |
| `git` | **Repositórios** | Git local completo; publicar e clonar em serviços de hospedagem | real (local) · parcial (remoto) | Teste com contas reais |

## Comunicação

| id | Nome | Função | Estado | O que falta |
|---|---|---|---|---|
| `mail` | **Courier** | E-mail IMAP/SMTP com senha de app (Gmail, iCloud, Yahoo…): testa o login antes de guardar, pastas, rascunhos, anexos, HTML isolado | parcial | Teste com contas reais; Outlook (exige OAuth) |
| `chat` | **Arauto** (ex-Morse, #152) | Chat de equipe 100% local no estilo do Slack: servidores sem administrador, canais, DMs, fios, reações, menções, busca; convite por QR para o navegador ou por código para o Excalibur, com o servidor ligado em segundo plano (#254); perfil da conta com cartão da pessoa (#257); página web com canais, diretas, fios e perfil (#258, #259); agenda de contatos | parcial | Página web não testada em celular de verdade; sem aviso no celular (falta HTTPS); rede local (#153: convites, sincronização assinada e cifrada, presença) testada com duas instâncias no mesmo Mac pelo Fluxo compartilhado (#233), não entre duas máquinas; arquivos, notificações; migração das equipes da Távola |
| `meet` | **Tavola** | Equipes, canais e chamadas de vídeo ponto a ponto | parcial | TURN, chamada com a Tavola fechada |
| `elo` | **Elo** | O celular no computador | **congelado** (#216) | Fora do produto desde 2026-12-12; código na tag `elo-congelado` |
| `rede` | **Rede** | Aparelhos na rede local (IP, MAC, fabricante, nome, histórico de presença), tráfego deste Mac, registro | parcial | Varredura no app instalado com a permissão de Rede Local do macOS; adaptadores para roteadores com API (MikroTik, UniFi, OpenWrt); aviso e revogação no celular |
| `torrents` | **Torrents** | BitTorrent com conferência de peças e remoção pela Lixeira | real | Escolher pasta de destino; teste com enxame real |

## Lazer

| id | Nome | Função | Estado | O que falta |
|---|---|---|---|---|
| `chess` | **Xadrez** (ex-Gambito, #230) | Regras próprias, motor local opcional, análise, problemas, PGN | real · parcial (jogo online) | Variantes e livro de aberturas |

## Planejados

| id | Nome | Função |
|---|---|---|
| `transfer` | **Transmitir** | Cliente SFTP com credenciais no Cofre |

## Regras que valem para todo app

- Nada simulado: o que não funciona aparece desabilitado e explicado, ou não aparece.
- Nenhuma marca, ícone ou nome de produto de terceiros na interface.
- Bateria, Wi‑Fi, Bluetooth, volume e desligar na barra superior só mostram e fazem o que o sistema realmente informa e permite.
- Atualização só sob clique, sem telemetria.
