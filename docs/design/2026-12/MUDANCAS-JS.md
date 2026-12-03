# Mudanças de JavaScript — guia de aplicação

Gerado pelo mesmo script que montou o protótipo (`ferramentas/build_prototipo.py`), então este guia e o HTML navegável nunca divergem.

Os trechos **"no bundle"** são o texto exato do build minificado do preview. Servem para localizar o ponto: no seu código-fonte os nomes de variáveis são outros, mas as **strings** (textos entre aspas) são as mesmas — busque por elas.

**Tipos:** `app` = aplicar no projeto · `preview` = só existe no simulador do HTML; **não aplique**.

| ID | Tipo | Onde | O quê |
|---|---|---|---|
| J01 | app | Dock (módulo do Dock: mapa de cores por app, hoje chamado de tile colors) | Troca a cor individual de cada app por uma cor de CATEGORIA. Mantém o mesmo mapa app → cor que o Dock já usa em --tile. |
| J01b | app | Dock (declaração das variáveis do mapa de cores) | Declara as duas variáveis novas junto das existentes (só necessário no bundle; no código-fonte são os exports acima). |
| J02 | app | Dock — função que aplica os ajustes visuais (define dataset.icons/bar/size do #dock) | Publica o modo dos ícones também no <body>, para o Merlim seguir o mesmo visual. |
| J03 | app | Merlim — criação do ícone de cada app (div.merlim-ico) | Passa a cor da categoria para o ícone do Merlim (variável CSS --tile). |
| J04 | app | Dock — ordem padrão (lista usada quando o usuário ainda não personalizou o Dock) | Dock inicial mais enxuto: 10 apps em vez de 23. Quem já tem ordem salva NÃO é afetado; os outros apps continuam no Merlim. |
| J05 | app | Barra superior — botão do sino (innerHTML do .mb-bell) | Glifo do sino redesenhado: mais arredondado, traço equilibrado com busca e bateria. |
| J06 | app | Avalon — página inicial, rodapé de estatísticas (get_stats) | Nunca mostra "undefined": trata contagem ausente como 0, flexiona singular/plural e usa texto humano. |
| J07 | app | Merlim — linha de consumo (system_stats) | Monta a linha só com as partes que existem (sem "undefined abas" nem "· undefined"). |
| J08 | app | Ajustes › Geral — bloco "Uso de recursos (medido)" | Esconde a linha de abas e a nota quando o dado não existe. |
| J09 | app | Segurança — lista de privacidade (resultado do "Verificar agora") | BUG REAL: Element.append(null) escreve a palavra "null" na tela. Troca o null por "" (ou filtre os filhos antes do append). |
| J10 | app | Segurança — linha "Rastreadores bloqueados" | Contagem ausente vira 0. |
| J11 | app | Morse — barra de abas (botão "Sair desta conta…") | Mesmo bug do J09: append(null) mostrava "null" no canto da barra. |
| J26 | app | Repositórios — barra superior (botão de sincronizar) | Mesmo bug do J09/J11: sem repositório aberto, append(null) mostrava "null" ao lado dos seletores. |
| J12 | app | Controle — Planejamento 50/30/20 | Valor ausente vira R$ 0,00 em vez de "R$ NaN". |
| J13 | app | Escritório — tela inicial (grade de tipos de arquivo) | Esconde os cartões "em breve" (Apresentação, PDF). Produto premium não exibe o que não entrega. |
| J14 | app | Escritório — botões abaixo da grade | Remove "Novo documento" e "Nova planilha": duplicavam os cartões logo acima. Fica só "Abrir…". |
| J15 | app | Estúdio — tela inicial (grade de tipos) | Mesmo critério do J13 para os cartões "em breve". |
| J16 | app | Notas — barra do editor | "Nova" era ambíguo (parecia "nova nota"); o botão envia a nota para a assistente. |
| J17 | app | Acervo — coluna "Local" | Nome do sistema, não do hardware. |
| J18 | app | Nova — estado sem modelo (título) | Tom humano. |
| J19 | app | Nova — estado sem modelo (explicação) | Sem URL técnica e sem apontar para "Configurações → IA e modelos", seção que não existe nos Ajustes. |
| J20 | app | Segurança — "Escudo Tor" | Benefício primeiro; detalhe técnico fora da tela. |
| J21 | app | Segurança — "Verificar agora" | Diz o que o usuário ganha. |
| J22 | app | Segurança — nota de limites | Nome correto do app (Avalon) e linguagem direta. |
| J27 | app | Segurança — "Permissões por site" | Nome correto do app (Avalon) e frase mais direta. |
| J23 | app | Courier — tela de conexão (placeholder da senha) | Rótulo curto; a explicação fica no texto de apoio. |
| J24 | app | Courier — tela de conexão (texto de apoio) | Sem siglas IMAP/SMTP; diz o que fazer. |
| J25 | app | Ajustes › Sobre — bloco "Princípios" | Vira "Nossos compromissos": três itens com título e explicação (estilo em .st-pledges no CSS). |
| P01 | preview | Simulador do preview — settings_set | O app envia {patch:{…}}; o simulador ignorava "patch" e os Ajustes não mudavam nada na tela. |
| P02 | preview | Simulador do preview — get_stats | Devolve dados plausíveis em vez de {}. |
| P03 | preview | Simulador do preview — system_stats | Campos com os nomes que o app lê. |
| P04 | preview | Simulador do preview — controle_summary (plano 50/30/20) | Devolve actual/target em centavos, como o app espera. |

## J01 · Dock (módulo do Dock: mapa de cores por app, hoje chamado de tile colors)

**Tipo:** `app`  
**O quê:** Troca a cor individual de cada app por uma cor de CATEGORIA. Mantém o mesmo mapa app → cor que o Dock já usa em --tile.

Como fica no código-fonte (referência):
```js
// Antes: um objeto { apps:"#4b5a70", browser:"#1d8a66", ... } e fallback "#5f6875".
// Depois:
export const CATEGORIAS = {
  prod: ["Produtividade", "#5B9BF5"], web: ["Internet", "#2EC4D6"], com: ["Comunicação", "#3DCB7E"],
  dev: ["Desenvolvimento", "#E3B341"], cria: ["Criatividade", "#F06A9B"], ia: ["Inteligência", "#A486F2"],
  leit: ["Leitura", "#F08A4B"], seg: ["Segurança", "#EF5B5B"], sis: ["Sistema", "#8F98A8"],
};
export const APP_CATEGORIA = {"apps": "sis", "browser": "web", "ai": "ia", "files": "prod", "notes": "prod", "code": "dev", "git": "dev", "ops": "dev", "library": "leit", "reader": "leit", "office": "prod", "editor": "prod", "studio": "cria", "typeface": "cria", "mosaic": "cria", "cloud": "web", "fluxo": "prod", "agenda": "prod", "expenses": "prod", "mail": "com", "chat": "com", "meet": "com", "vault": "seg", "privacy": "seg", "settings": "sis", "trash": "sis", "torrents": "web"};
export const TILE_COLORS = Object.fromEntries(
  Object.entries(APP_CATEGORIA).map(([app, cat]) => [app, CATEGORIAS[cat][1]]));
export const TILE_FALLBACK = "#8F98A8";
// App novo: acrescente uma linha em APP_CATEGORIA.
```

No bundle — antes (expressão regular):
```js
Cr=\{apps:"#4b5a70".*?\},\$r="#5f6875"
```
No bundle — depois:
```js
XcCat={prod:["Produtividade","#5B9BF5"],web:["Internet","#2EC4D6"],com:["Comunica\xE7\xE3o","#3DCB7E"],dev:["Desenvolvimento","#E3B341"],cria:["Criatividade","#F06A9B"],ia:["Intelig\xEAncia","#A486F2"],leit:["Leitura","#F08A4B"],seg:["Seguran\xE7a","#EF5B5B"],sis:["Sistema","#8F98A8"]},XcMap={apps:"sis",browser:"web",ai:"ia",files:"prod",notes:"prod",code:"dev",git:"dev",ops:"dev",library:"leit",reader:"leit",office:"prod",editor:"prod",studio:"cria",typeface:"cria",mosaic:"cria",cloud:"web",fluxo:"prod",agenda:"prod",expenses:"prod",mail:"com",chat:"com",meet:"com",vault:"seg",privacy:"seg",settings:"sis",trash:"sis",torrents:"web"},Cr=Object.fromEntries(Object.entries(XcMap).map(([k,c])=>[k,XcCat[c][1]])),$r="#8F98A8"
```

## J01b · Dock (declaração das variáveis do mapa de cores)

**Tipo:** `app`  
**O quê:** Declara as duas variáveis novas junto das existentes (só necessário no bundle; no código-fonte são os exports acima).

No bundle — antes:
```js
var Cr,$r,Ar,Lr=
```
No bundle — depois:
```js
var XcCat,XcMap,Cr,$r,Ar,Lr=
```

## J02 · Dock — função que aplica os ajustes visuais (define dataset.icons/bar/size do #dock)

**Tipo:** `app`  
**O quê:** Publica o modo dos ícones também no <body>, para o Merlim seguir o mesmo visual.

Como fica no código-fonte (referência):
```js
dock.dataset.icons = cfg.icons;
document.body.dataset.icons = cfg.icons;   // ← nova linha
```

No bundle — antes:
```js
st.dataset.icons=ya.icons,
```
No bundle — depois:
```js
st.dataset.icons=ya.icons,document.body.dataset.icons=ya.icons,
```

## J03 · Merlim — criação do ícone de cada app (div.merlim-ico)

**Tipo:** `app`  
**O quê:** Passa a cor da categoria para o ícone do Merlim (variável CSS --tile).

Como fica no código-fonte (referência):
```js
const ico = el("div", { class: "merlim-ico" });
ico.style.setProperty("--tile", TILE_COLORS[appId] || TILE_FALLBACK);   // ← nova linha
ico.innerHTML = appIcon(appId);
```

No bundle — antes:
```js
ue=t("div",{class:"merlim-ico"});ue.innerHTML=fn(N);
```
No bundle — depois:
```js
ue=t("div",{class:"merlim-ico"});ue.style.setProperty("--tile",(typeof Cr<"u"&&Cr&&Cr[N])||"#8F98A8");ue.innerHTML=fn(N);
```

## J04 · Dock — ordem padrão (lista usada quando o usuário ainda não personalizou o Dock)

**Tipo:** `app`  
**O quê:** Dock inicial mais enxuto: 10 apps em vez de 23. Quem já tem ordem salva NÃO é afetado; os outros apps continuam no Merlim.

Como fica no código-fonte (referência):
```js
const DOCK_PADRAO = ["browser", "apps", "ai", "files", "notes", "agenda", "mail", "chat", "settings", "trash"];
```

No bundle — antes:
```js
Br=["browser","apps","ai","files","notes","reader","library","office","studio","code","git","mosaic","fluxo","agenda","ops","expenses","mail","chat","meet","vault","privacy","settings","trash"]
```
No bundle — depois:
```js
Br=["browser","apps","ai","files","notes","agenda","mail","chat","settings","trash"]
```

## J05 · Barra superior — botão do sino (innerHTML do .mb-bell)

**Tipo:** `app`  
**O quê:** Glifo do sino redesenhado: mais arredondado, traço equilibrado com busca e bateria.

Como fica no código-fonte (referência):
```js
<svg viewBox="0 0 24 24"><path d="M6.5 9.5a5.5 5.5 0 0 1 11 0c0 3.6.9 5.6 1.9 6.8.3.4 0 .9-.4.9H5c-.5 0-.7-.5-.4-.9 1-1.2 1.9-3.2 1.9-6.8Z"/><path d="M10 20.2a2.2 2.2 0 0 0 4 0"/></svg>
```

No bundle — antes:
```js
to.innerHTML='<svg viewBox="0 0 24 24"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 21h4"/></svg>'
```
No bundle — depois:
```js
to.innerHTML='<svg viewBox="0 0 24 24"><path d="M6.5 9.5a5.5 5.5 0 0 1 11 0c0 3.6.9 5.6 1.9 6.8.3.4 0 .9-.4.9H5c-.5 0-.7-.5-.4-.9 1-1.2 1.9-3.2 1.9-6.8Z"/><path d="M10 20.2a2.2 2.2 0 0 0 4 0"/></svg>'
```

## J06 · Avalon — página inicial, rodapé de estatísticas (get_stats)

**Tipo:** `app`  
**O quê:** Nunca mostra "undefined": trata contagem ausente como 0, flexiona singular/plural e usa texto humano.

Como fica no código-fonte (referência):
```js
const n = Number(stats.blocked) || 0;
footer.textContent = [
  n ? `${n} ${n > 1 ? "rastreadores bloqueados" : "rastreador bloqueado"}` : "Nenhum rastreador bloqueado ainda",
  stats.tor ? "Via Tor" : "Conexão direta",
  "Sem telemetria",
].join(" · ");
```

No bundle — antes:
```js
S.textContent=`${R.blocked} rastreadores bloqueados \xB7 Rede: ${R.tor?"Tor":"direta"} \xB7 Sem telemetria`
```
No bundle — depois:
```js
let Xb=Number(R.blocked)||0;S.textContent=`${Xb?Xb+(Xb>1?" rastreadores bloqueados":" rastreador bloqueado"):"Nenhum rastreador bloqueado ainda"} \xB7 ${R.tor?"Via Tor":"Conex\xE3o direta"} \xB7 Sem telemetria`
```

## J07 · Merlim — linha de consumo (system_stats)

**Tipo:** `app`  
**O quê:** Monta a linha só com as partes que existem (sem "undefined abas" nem "· undefined").

Como fica no código-fonte (referência):
```js
line.textContent = [mem,
  st.tabs_live != null ? `${st.tabs_live} abas ativas, ${st.tabs_hibernated ?? 0} hibernadas` : "",
  st.note].filter(Boolean).join(" · ");
```

No bundle — antes:
```js
s.textContent=`${z} \xB7 ${v.tabs_live} abas ativas, ${v.tabs_hibernated} hibernadas \xB7 ${v.note}`
```
No bundle — depois:
```js
s.textContent=[z,v.tabs_live!=null?`${v.tabs_live} abas ativas, ${v.tabs_hibernated??0} hibernadas`:"",v.note].filter(Boolean).join(" \xB7 ")
```

## J08 · Ajustes › Geral — bloco "Uso de recursos (medido)"

**Tipo:** `app`  
**O quê:** Esconde a linha de abas e a nota quando o dado não existe.

Como fica no código-fonte (referência):
```js
st.tabs_live != null ? el("div", { text: `Abas: ${st.tabs_live} ativas, ${st.tabs_hibernated ?? 0} hibernadas` }) : null,
st.note ? hint(st.note) : null
```

No bundle — antes:
```js
t("div",{text:`Abas: ${s.tabs_live} ativas, ${s.tabs_hibernated} hibernadas`}),v(s.note)
```
No bundle — depois:
```js
s.tabs_live!=null?t("div",{text:`Abas: ${s.tabs_live} ativas, ${s.tabs_hibernated??0} hibernadas`}):null,s.note?v(s.note):null
```

## J09 · Segurança — lista de privacidade (resultado do "Verificar agora")

**Tipo:** `app`  
**O quê:** BUG REAL: Element.append(null) escreve a palavra "null" na tela. Troca o null por "" (ou filtre os filhos antes do append).

Como fica no código-fonte (referência):
```js
// Padrão seguro para qualquer append com filhos condicionais:
container.append(...[a, cond ? b : null, c].filter(Boolean));
```

No bundle — antes:
```js
:null,i("Modo Limpo"
```
No bundle — depois:
```js
:"",i("Modo Limpo"
```

## J10 · Segurança — linha "Rastreadores bloqueados"

**Tipo:** `app`  
**O quê:** Contagem ausente vira 0.

No bundle — antes:
```js
`${o.stats.blocked} requisi\xE7\xF5es bloqueadas nesta sess\xE3o.`
```
No bundle — depois:
```js
`${Number(o.stats.blocked)||0} requisi\xE7\xF5es bloqueadas nesta sess\xE3o.`
```

## J11 · Morse — barra de abas (botão "Sair desta conta…")

**Tipo:** `app`  
**O quê:** Mesmo bug do J09: append(null) mostrava "null" no canto da barra.

Como fica no código-fonte (referência):
```js
tabsBar.append(...tabs, spacer, ...(logoutBtn ? [logoutBtn] : []));
```

No bundle — antes:
```js
}}):null)}async function x(M,R,Z)
```
No bundle — depois:
```js
}}):"")}async function x(M,R,Z)
```

## J26 · Repositórios — barra superior (botão de sincronizar)

**Tipo:** `app`  
**O quê:** Mesmo bug do J09/J11: sem repositório aberto, append(null) mostrava "null" ao lado dos seletores.

Como fica no código-fonte (referência):
```js
topBar.append(repoPicker, branchPicker, ...(syncBtn ? [syncBtn] : []), spacer, accountsBtn);
```

No bundle — antes:
```js
S,"sync"+(e.busy?" busy":"")):null,t("div",{class:"grow"})
```
No bundle — depois:
```js
S,"sync"+(e.busy?" busy":"")):"",t("div",{class:"grow"})
```

## J12 · Controle — Planejamento 50/30/20

**Tipo:** `app`  
**O quê:** Valor ausente vira R$ 0,00 em vez de "R$ NaN".

No bundle — antes:
```js
`${He(v.actual)} de ${He(v.target)}`
```
No bundle — depois:
```js
`${He(v.actual||0)} de ${He(v.target||0)}`
```

## J13 · Escritório — tela inicial (grade de tipos de arquivo)

**Tipo:** `app`  
**O quê:** Esconde os cartões "em breve" (Apresentação, PDF). Produto premium não exibe o que não entrega.

Como fica no código-fonte (referência):
```js
...TIPOS.filter(t => t.ready).map(t => tile(t))
```

No bundle — antes:
```js
...Um.map(g=>t("button",{class:"office-tile"
```
No bundle — depois:
```js
...Um.filter(g=>g.ready).map(g=>t("button",{class:"office-tile"
```

## J14 · Escritório — botões abaixo da grade

**Tipo:** `app`  
**O quê:** Remove "Novo documento" e "Nova planilha": duplicavam os cartões logo acima. Fica só "Abrir…".

No bundle — antes:
```js
t("button",{class:"btn primary",text:"Novo documento",onclick:()=>s(null)}),t("button",{class:"btn primary",text:"Nova planilha",onclick:()=>i(null)}),
```
No bundle — depois:
```js
// (trecho removido)
```

## J15 · Estúdio — tela inicial (grade de tipos)

**Tipo:** `app`  
**O quê:** Mesmo critério do J13 para os cartões "em breve".

No bundle — antes:
```js
...sf.map(c=>t("button",{class:"office-tile"
```
No bundle — depois:
```js
...sf.filter(c=>c.ready).map(c=>t("button",{class:"office-tile"
```

## J16 · Notas — barra do editor

**Tipo:** `app`  
**O quê:** "Nova" era ambíguo (parecia "nova nota"); o botão envia a nota para a assistente.

No bundle — antes:
```js
class:"btn",text:"Nova",onclick:()=>e.current
```
No bundle — depois:
```js
class:"btn",text:"Perguntar \xE0 Nova",onclick:()=>e.current
```

## J17 · Acervo — coluna "Local"

**Tipo:** `app`  
**O quê:** Nome do sistema, não do hardware.

No bundle — antes:
```js
"Nuvem":"Este Mac"
```
No bundle — depois:
```js
"Nuvem":"Este computador"
```

## J18 · Nova — estado sem modelo (título)

**Tipo:** `app`  
**O quê:** Tom humano.

No bundle — antes:
```js
text:"Nenhum modelo de IA dispon\xEDvel no momento."
```
No bundle — depois:
```js
text:"A Nova ainda n\xE3o tem um modelo."
```

## J19 · Nova — estado sem modelo (explicação)

**Tipo:** `app`  
**O quê:** Sem URL técnica e sem apontar para "Configurações → IA e modelos", seção que não existe nos Ajustes.

No bundle — antes:
```js
`O Excalibur funciona normalmente sem IA. Para conversar, rode um modelo local (por exemplo, Ollama em ${Y.endpoint||"http://127.0.0.1:11434"}) ou configure outro endpoint compat\xEDvel em Configura\xE7\xF5es \u2192 IA e modelos.`
```
No bundle — depois:
```js
"Tudo no Excalibur funciona sem ela. Para conversar, toque em Configurar e conecte um modelo \u2014 pode ser um que roda neste computador, como o Ollama."
```

## J20 · Segurança — "Escudo Tor"

**Tipo:** `app`  
**O quê:** Benefício primeiro; detalhe técnico fora da tela.

No bundle — antes:
```js
"Envia as abas do navegador por um proxy SOCKS5 local (127.0.0.1:9050). Requer o servi\xE7o `tor` instalado (brew install tor)."
```
No bundle — depois:
```js
"Navegue pelo Tor para esconder seu endere\xE7o. Precisa do Tor instalado neste computador."
```

## J21 · Segurança — "Verificar agora"

**Tipo:** `app`  
**O quê:** Diz o que o usuário ganha.

No bundle — antes:
```js
"Consulta check.torproject.org pelo proxy para confirmar a sa\xEDda (s\xF3 sob clique)."
```
No bundle — depois:
```js
"Confirma se o navegador est\xE1 mesmo saindo pelo Tor."
```

## J22 · Segurança — nota de limites

**Tipo:** `app`  
**O quê:** Nome correto do app (Avalon) e linguagem direta.

No bundle — antes:
```js
"Limites: o bloqueio \xE9 por lista de dom\xEDnios e script injetado, n\xE3o \xE9 \xE0 prova de fingerprinting. Tor s\xF3 cobre as abas do Excalibur Browser, n\xE3o os outros apps (IA, e-mail, chat, Dropbox)."
```
No bundle — depois:
```js
"O Tor protege s\xF3 as abas do Avalon; os outros apps usam a conex\xE3o normal. O bloqueio de rastreadores reduz, mas n\xE3o impede totalmente, a identifica\xE7\xE3o do navegador."
```

## J27 · Segurança — "Permissões por site"

**Tipo:** `app`  
**O quê:** Nome correto do app (Avalon) e frase mais direta.

No bundle — antes:
```js
"C\xE2mera e microfone nas abas do Browser. Sem uma decis\xE3o salva, o pedido \xE9 negado e o Browser pergunta. Outros recursos (localiza\xE7\xE3o, notifica\xE7\xF5es) s\xE3o sempre negados."
```
No bundle — depois:
```js
"Quando um site pede c\xE2mera ou microfone, o Avalon pergunta antes. Localiza\xE7\xE3o e notifica\xE7\xF5es s\xE3o sempre negadas."
```

## J23 · Courier — tela de conexão (placeholder da senha)

**Tipo:** `app`  
**O quê:** Rótulo curto; a explicação fica no texto de apoio.

No bundle — antes:
```js
placeholder:"Senha de app (n\xE3o a senha normal)"
```
No bundle — depois:
```js
placeholder:"Senha de app"
```

## J24 · Courier — tela de conexão (texto de apoio)

**Tipo:** `app`  
**O quê:** Sem siglas IMAP/SMTP; diz o que fazer.

No bundle — antes:
```js
"A senha \xE9 guardada somente no Cofre (precisa estar desbloqueado). Use uma senha de aplicativo do provedor. A conex\xE3o IMAP/SMTP vai direto ao provedor, sem servidor intermedi\xE1rio."
```
No bundle — depois:
```js
"Crie uma senha de app no site do seu e-mail \u2014 n\xE3o use a senha de sempre. Ela fica guardada no Cofre, e a conex\xE3o vai direto ao seu provedor."
```

## J25 · Ajustes › Sobre — bloco "Princípios"

**Tipo:** `app`  
**O quê:** Vira "Nossos compromissos": três itens com título e explicação (estilo em .st-pledges no CSS).

Como fica no código-fonte (referência):
```js
group(el("h3", { text: "Nossos compromissos" }), el("ul", { class: "st-pledges" },
  el("li", {}, el("strong", { text: "Gratuito de verdade" }), el("span", { text: "Sem anúncios e sem assinatura." })),
  el("li", {}, el("strong", { text: "Seus dados são seus" }), el("span", { text: "Tudo fica neste computador, e não há telemetria. Só sai daqui o que você mesmo pedir." })),
  el("li", {}, el("strong", { text: "Segredos bem guardados" }), el("span", { text: "Senhas e chaves ficam no Cofre, protegidas com criptografia forte (Argon2id + AES-256-GCM)." }))))
```

No bundle — antes:
```js
z(t("h3",{text:"Princ\xEDpios"}),v("Gratuito, sem an\xFAncios e sem telemetria. Seus dados ficam neste computador; segredos s\xF3 no Cofre (Argon2id + AES-256-GCM)."))
```
No bundle — depois:
```js
z(t("h3",{text:"Nossos compromissos"}),t("ul",{class:"st-pledges"},t("li",{},t("strong",{text:"Gratuito de verdade"}),t("span",{text:"Sem an\xFAncios e sem assinatura."})),t("li",{},t("strong",{text:"Seus dados s\xE3o seus"}),t("span",{text:"Tudo fica neste computador, e n\xE3o h\xE1 telemetria. S\xF3 sai daqui o que voc\xEA mesmo pedir."})),t("li",{},t("strong",{text:"Segredos bem guardados"}),t("span",{text:"Senhas e chaves ficam no Cofre, protegidas com criptografia forte (Argon2id + AES-256-GCM)."}))))
```

## P01 · Simulador do preview — settings_set

**Tipo:** `preview`  
**O quê:** O app envia {patch:{…}}; o simulador ignorava "patch" e os Ajustes não mudavam nada na tela.

No bundle — antes:
```js
settings_set: (a) => { Object.assign(S, a.settings || a); return { ...S }; },
```
No bundle — depois:
```js
settings_set: (a) => { Object.assign(S, a.patch || a.settings || a); return { ...S }; },
```

## P02 · Simulador do preview — get_stats

**Tipo:** `preview`  
**O quê:** Devolve dados plausíveis em vez de {}.

No bundle — antes:
```js
get_stats: () => ({}),
```
No bundle — depois:
```js
get_stats: () => ({ blocked: 128, tor: false }),
```

## P03 · Simulador do preview — system_stats

**Tipo:** `preview`  
**O quê:** Campos com os nomes que o app lê.

No bundle — antes:
```js
system_stats: () => ({ rss_mb: 215, rss: 215*1048576, cpu: 1.2 })
```
No bundle — depois:
```js
system_stats: () => ({ rss_kb: 215*1024, tabs_live: 2, tabs_hibernated: 1, note: "", cpu: 1.2 })
```

## P04 · Simulador do preview — controle_summary (plano 50/30/20)

**Tipo:** `preview`  
**O quê:** Devolve actual/target em centavos, como o app espera.

No bundle — antes:
```js
plan:[{name:'Necessidades',target:50,pct:0,cents:0},{name:'Desejos',target:30,pct:0,cents:0},{name:'Poupança',target:20,pct:0,cents:0}]
```
No bundle — depois:
```js
plan:[{name:'Necessidades',target:Math.round(inc*.5),actual:(cats['Moradia']||0)+(cats['Alimentação']||0)},{name:'Desejos',target:Math.round(inc*.3),actual:cats['Lazer']||0},{name:'Poupança',target:Math.round(inc*.2),actual:Math.max(0,inc-exp)}]
```
