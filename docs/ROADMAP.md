# Roadmap — Excalibur OS

Leitura do estado atual (dezembro de 2026) e das próximas entregas. Cada versão só é dada como pronta quando a bateria completa
passa sem falha: `cargo clippy -- -D warnings` (completo, leve e autoteste), `cargo test`, `tests/rust/puro.sh`,
`node --test tests/js/*.test.mjs`, `node tools/check-invokes.mjs`, `node tools/contrast.mjs` e `tools/selftest.sh`. Números de
desempenho novos entram em [`PERF.md`](PERF.md).

`[x]` = feito, com evidência (teste, autoteste ou medição) · `[ ]` = a fazer.

---

## Onde estamos: 0.1 · prévia de desenvolvimento

A base está pronta e verificada no app real:

- **Casca**: barra superior, Dock, janelas com magnetismo, mesas, busca ⌘K, tela de bloqueio com PIN. Boot em 476 ms, 205 MB de
  RAM com WebKit, 0,95 % de CPU em repouso (medianas).
- **31 apps** registrados, carregados só no primeiro uso, cada um com o próprio CSS. Abrir um app leva de 40 a 99 ms.
- **Escritório** com Documento, Planilha e Apresentação sobre motores dedicados, isolados num processo com sandbox.
- **Estúdio** com Foto, Vetor e Página.
- **Segurança**: abas web sem nenhuma permissão, caminhos confinados à pasta pessoal, segredos só no Cofre, zero telemetria.
- **Qualidade**: 269 testes Rust, 250 testes JS e 119 passos de autoteste de ponta a ponta; integração contínua a cada push.

O que separa a prévia de uma versão pública é **distribuição** e **validação com contas e aparelhos reais**.

---

## 0.2 · Distribuível

Instalar e atualizar sem ferramentas de desenvolvimento.

- [x] Motores do Escritório empacotados dentro do app — `tools/empacotar.sh --bundles app`, decisão #142; rodado no Mac em
      2026-12-08: `Excalibur.app` de 91 MB com `Contents/MacOS/excalibur-escritorio` (74 MB), assinatura ad hoc conferida
      por `codesign --verify --deep --strict`, instalado em /Applications e aberto sem erro (falta abrir um .docx pelo .app)
- [ ] Assinatura e notarização no macOS; instalador `.dmg` — `tools/empacotar.sh`, decisão #143; falta o certificado
      Developer ID e a chave de notarização, e rodar no Mac
- [x] Verificar atualização só sob clique, consultando a página de versões do repositório (Ajustes; teste ao vivo `atualizacao_ao_vivo` em 2026-12-06: o GitHub respondeu 404 = nenhuma versão publicada, decisão #127)
- [ ] Medir boot, RAM e tamanho do app com os motores embutidos e registrar em `PERF.md` — comando pronto:
      `tools/perf.sh --app <caminho do Excalibur.app>`
- [x] Guia de primeiros passos dentro do app (app **Guia**, decisão #136; autoteste "Guia")

## 0.3 · Comunicação validada

Os apps de comunicação saem de 🟡 para 🟢.

- [ ] Courier com contas reais de e-mail (roteiro manual em `TESTE-MANUAL-FASE2.md`)
- [ ] Tavola entre dois computadores reais, inclusive atravessando NAT
- [ ] Arauto (#152): convites e sincronização na rede local com mensagens assinadas (Ed25519) e cifradas (AES-256-GCM), presença e migração das equipes da Tavola (Etapa 3); arquivos com prévia e download (Etapa 4); notificações e Nova (Etapa 5). Etapas 1 e 2 (renomear, tirar conectores, motor e tela numa máquina) feitas e compiladas (`cargo test` verde em 2026-12-08); Etapa 3 (#153: eventos assinados, rede local, convites, presença) compilada, com a sincronização entre dois bancos testada (`dois_computadores_convergem`, corrigida em 2026-12-08), ainda sem teste entre duas máquinas; falta a migração das equipes da Távola
- [ ] App do celular do Elo (Android e iOS): pareamento por QR, notificações, mensagens e área de transferência — Android escrito e compilado (decisão #212, `tools/elo-android.sh`); testado no emulador (`tools/elo-android-teste.sh`); falta celular físico e resposta por um app de mensagens real; iOS depois
- [x] Taliesin: biblioteca, fila arrastável, editor de etiquetas e MKV (H.264 + AAC) por conversão sem recodificar — decisão #114, autoteste
- [ ] Taliesin: MKV com HEVC, AC‑3 e legendas embutidas verificado com arquivos reais
- [ ] Repositórios: publicar e clonar com contas reais

## 0.4 · Marketing no Hub

Relacionamento com leads em escala local (até cerca de 50 mil contatos em SQLite).

- [x] Segmentação com grupos E/OU aninhados e contagem ao vivo — decisão #115, `cargo test` (50 mil leads em 64 ms), autoteste
- [x] Editor de e-mail por arrastar, com campos de mesclagem e rodapé de descadastro obrigatório — decisão #115, autoteste
- [x] Campanhas com teste A/B, envio de teste e agendamento, por um provedor de e-mail cuja chave fica no Cofre — Brevo; autoteste com um Brevo de teste em 127.0.0.1
- [x] Relatórios por campanha com exportação CSV e PDF
- [x] Ferramentas da Nova para consultar métricas e rascunhar segmentos e e-mails, com registro de auditoria
- [ ] Marketing: envio e resultados conferidos com uma conta real do Brevo e domínio verificado (SPF/DKIM)
- [ ] Marketing: outros provedores (Amazon SES, Mailgun) pela mesma interface — código feito (decisão #151: envio pelos dois, resultados pelo Mailgun; o SES não deixa consultar resultados); `cargo test` verde em 2026-12-08 (`mk_provedor`); falta conferir com contas reais

## 0.5 · Rede e Elo automático

Visão da rede local e sincronização do celular sem fricção.

- [ ] Descoberta de aparelhos na rede local: IP, MAC, nome, fabricante, tipo e histórico de presença (app Rede, decisão #118; lógica
      testada; a mesma sondagem vê 3 aparelhos num processo com a permissão; falta ver a varredura no app instalado com a permissão de Rede Local dada)
- [ ] Sincronização automática do Elo ao entrar na rede, depois de um pareamento único com escopo visível, aviso no celular e
      revogação pelos dois lados (lado do computador pronto: "Elo automático" liga o Elo quando o celular pareado aparece;
      falta o app do celular)
- [ ] Interface de adaptadores para roteadores com API (banda por aparelho, bloqueio, limites), desabilitada sem equipamento compatível
- [ ] Ferramentas da Nova para consultar aparelhos e apontar anomalias, com auditoria (consultar, apelidar, varrer e apontar
      anomalias, com Registro; decisão #160; falta rodar `node --test` e o autoteste com uma rede real)

## 0.6 · Gestor de USB

Unidades móveis com segurança, no macOS, no Windows e no Linux.

- [ ] Inventário ao vivo de portas e aparelhos USB: fabricante, produto, série, tipo, velocidade, ponto de montagem, sistema de
      arquivos, capacidade e saúde quando o disco informa (app USB, decisão #119; macOS conferido com imagem de disco, falta pendrive
      de verdade; Linux e Windows só com amostras)
- [ ] Formatar (exFAT, FAT32, NTFS, ext4, APFS; GPT ou MBR), apagar com sobrescrita e ejetar, com progresso ao vivo; discos internos
      e do sistema nunca aparecem como formatáveis; confirmação digitando o rótulo (macOS conferido no autoteste com imagem de disco:
      exFAT/GPT pela janela, FAT32/MBR, zeros, ejetar, disco interno recusado; NTFS e ext4 só no Linux/Windows, não testados)
- [ ] Lista de aparelhos homologados, alerta e ejeção automática do que não está nela; histórico de conexões e de formatações
- [ ] Relatórios com exportação CSV e PDF; ferramentas da Nova com confirmação e auditoria (Nova consulta histórico, gera relatório e liga a vigilância, decisão #161; falta o PDF conferido no app e rodar `node --test` e o autoteste)
- [x] Bloqueio real e modo somente leitura aparecem desabilitados e explicados enquanto exigirem extensão de sistema (USB › Ajustes)

## 1.0 · Lançamento

- [ ] Acessibilidade revisada app a app (leitor de tela, teclado, foco, contraste)
- [ ] Listas grandes medidas com cerca de mil itens (Camelot › CRM, Livreiro, Fluxo) e paginadas onde pesar
- [ ] Meta de RAM documentada e cumprida numa máquina de 4–8 GB
- [x] Itens de menu ainda desabilitados no Estúdio e no Escritório reduzidos ao que não faz sentido no produto — Estúdio (decisão #163: 167 itens fora, desabilitados Foto 193 → 112, Vetor 144 → 84, Página 46 → 20) e Escritório (#166: 3 fora, ficam 12 que esperam o motor); `studio-inventario.mjs --conferir` rodado no Mac em 2026-12-09 (Foto 511/608, Vetor 575/659, Página 348/374)
- [ ] Escritório › PDF: ler, anotar, juntar e assinar — escrito (decisão #171: tela com páginas, anotar, assinatura visual e juntar; comandos em `pdf_edit.rs`), conferido só na prévia com `invoke` simulado. Falta para marcar: compilar, `cargo test` e o passo do autoteste no Mac; depois, posições cientes do /Rotate e escolher o lugar clicando na página

---

## Depois da 1.0

- **Extensões**: pasta de extensões do usuário com manifesto, execução isolada e permissões visíveis em Segurança
- **Estúdio**: Som, Filme e Efeitos
- **Automação**: scripts do usuário disparados pela Nova ou por atalhos
- **Outras plataformas**: Windows e Linux (a arquitetura já separa o que é específico do macOS)

## Já entregue (resumo)

| Área | Destaques |
|---|---|
| Fundação | Compilação, design system unificado, temas claro/escuro, catálogo de apps |
| Leveza | CSS por app (boot com 37,6 KB), consultas só com a janela visível, hibernação de abas, motores sob demanda, build leve de 9,3 MB |
| Segurança | Zero `unwrap()` fora de testes, permissões mínimas, escopo de arquivos por arquivo, abas web isoladas |
| Apps | Navegador, arquivos, Cofre, Escritório, Estúdio, Notas, Agenda, Fluxo, Controle, Camelot (antigos Operador e Hub), Código, Repositórios, Gambito, Taliesin, Livreiro, Torrents |
| Processo | Integração contínua com build de release e limite de tamanho do binário; autoteste no app real a cada entrega |

O histórico completo das decisões está em [`DECISIONS.md`](DECISIONS.md).
