//! Preenchimento de login pelo Cofre na Avalon (decisão #217).
//!
//! A página nunca pede nada ao Cofre: quem pergunta é a interface do Excalibur, e quem confere o endereço é este
//! arquivo, pelo WebView (e de novo dentro da página, no instante de preencher). A senha vai do Cofre direto para o
//! campo; a interface só recebe título e nome de usuário. Só https (ou localhost). Nada é preenchido sem um clique.
//! Login novo: quando a página sai de um formulário com senha, o par fica na memória do Rust até a pessoa decidir.

use super::comandos::{agora, alterar, com_sessao, espiar, novo_id};
use super::model::{self, Categoria, Estado, Item};
use super::totp;
use crate::state::AppState;
use serde::Serialize;
use serde_json::Value;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use url::Url;
use zeroize::Zeroizing;

// ------------------------------------------------------------------ endereços (puro)

/// Páginas de login compartilhadas por vários sites da mesma empresa.
const FAMILIAS: &[(&[&str], &[&str])] = &[
    (&["accounts.google.com"], &["google.com", "gmail.com", "youtube.com"]),
    (&["login.live.com", "login.microsoftonline.com"], &["microsoft.com", "live.com", "outlook.com", "hotmail.com", "office.com", "microsoftonline.com"]),
    (&["appleid.apple.com", "idmsa.apple.com", "account.apple.com"], &["apple.com", "icloud.com"]),
    (&["login.yahoo.com"], &["yahoo.com", "yahoo.com.br"]),
];

fn dentro(host: &str, base: &str) -> bool {
    host == base || host.strip_suffix(base).is_some_and(|r| r.ends_with('.'))
}

/// Host de um endereço salvo no Cofre (`https://www.site.com/x`, `site.com`), sem o `www.`.
pub fn host_salvo(u: &str) -> Option<String> {
    let u = u.trim();
    let u = if u.contains("://") { Url::parse(u) } else { Url::parse(&format!("https://{u}")) }.ok()?;
    if !matches!(u.scheme(), "http" | "https") {
        return None;
    }
    let h = u.host_str()?.trim_end_matches('.').to_ascii_lowercase();
    let h = h.strip_prefix("www.").unwrap_or(&h).to_string();
    (h == "localhost" || h.contains('.')).then_some(h)
}

/// O login salvo para `salvo` serve na página `pagina`? Mesmo host, subdomínio do salvo, ou a página de login da
/// mesma empresa. Nunca o contrário: um login de `conta.site.com` não aparece em `site.com` nem em `outro.site.com`.
pub fn serve(salvo: &str, pagina: &str) -> bool {
    let Some(s) = host_salvo(salvo) else { return false };
    let p = pagina.to_ascii_lowercase();
    dentro(&p, &s) || FAMILIAS.iter().any(|(logins, donos)| logins.contains(&p.as_str()) && donos.iter().any(|d| dentro(&s, d)))
}

/// Host da página, se for seguro preencher nela.
pub fn host_da_pagina(u: &Url) -> Option<String> {
    let h = u.host_str()?.to_ascii_lowercase();
    let local = h == "localhost" || h == "127.0.0.1";
    (u.scheme() == "https" || (u.scheme() == "http" && local)).then_some(h)
}

fn usuario(i: &Item) -> String {
    ["usuario", "email"].iter().find_map(|k| i.campo(k)).map(|c| c.valor.clone()).unwrap_or_default()
}

fn logins<'a>(itens: &'a [Item], host: &str) -> Vec<&'a Item> {
    let mut v: Vec<&Item> = itens.iter().filter(|i| i.categoria == Categoria::Login && i.estado == Estado::Ativo && i.senha().is_some() && i.urls.iter().any(|u| serve(u, host))).collect();
    v.sort_by(|a, b| b.favorito.cmp(&a.favorito).then_with(|| b.alterado.cmp(&a.alterado)));
    v
}

#[derive(Debug, PartialEq)]
pub enum Decisao {
    JaSalvo,
    Atualizar(String),
    Novo,
}

/// O que fazer com um login digitado na página.
pub fn decidir(itens: &[Item], host: &str, usr: &str, senha: &str) -> Decisao {
    let v = logins(itens, host);
    if v.iter().any(|i| i.senha() == Some(senha) && (usr.is_empty() || usuario(i).eq_ignore_ascii_case(usr))) {
        return Decisao::JaSalvo;
    }
    match v.iter().find(|i| !usr.is_empty() && usuario(i).eq_ignore_ascii_case(usr)) {
        Some(i) => Decisao::Atualizar(i.id.clone()),
        None => Decisao::Novo,
    }
}

// ------------------------------------------------------------------ dentro da página

/// Funções comuns: campos visíveis e o usuário que acompanha a senha. Roda num escopo próprio.
const CAMPOS: &str = r#"
  var vis=function(e){if(e.disabled||e.readOnly)return false;var r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>1&&r.height>1&&s.visibility!=='hidden'&&s.display!=='none'&&+s.opacity>0;};
  var ac=function(e){return (e.getAttribute('autocomplete')||'').toLowerCase();};
  var todos=[].slice.call(document.querySelectorAll('input'));
  var senhas=todos.filter(function(e){return e.type==='password'&&vis(e);});
  var pw=senhas.filter(function(e){return ac(e).indexOf('new-password')<0;})[0]||null;
  if(senhas.length>1&&!senhas.some(function(e){return ac(e).indexOf('current-password')>=0;}))pw=null;
  var texto=function(e){return /^(text|email|tel|)$/.test(e.type)&&ac(e).indexOf('one-time-code')<0&&e.getAttribute('role')!=='searchbox';};
  var nome=/user|login|e-?mail|cpf|usu[aá]rio|identifier|account|conta/i;
  var dica=function(e){return /username|email/.test(ac(e))||e.type==='email'||nome.test((e.name||'')+' '+(e.id||'')+' '+(e.placeholder||'')+' '+(e.getAttribute('aria-label')||''));};
  var acha=function(s){if(s){var a=todos.filter(function(e){return texto(e)&&vis(e)&&(!s.form||e.form===s.form)&&(e.compareDocumentPosition(s)&4);});return a.filter(dica).pop()||a.pop()||null;}
    return todos.filter(function(e){return texto(e)&&vis(e)&&(/username/.test(ac(e))||(dica(e)&&!/search|busca|newsletter/i.test((e.name||'')+(e.id||'')+(e.form?(e.form.action||''):''))));})[0]||null;};
  var us=acha(pw), otp=todos.filter(function(e){return ac(e).indexOf('one-time-code')>=0&&vis(e);})[0]||null;
"#;

fn js_detectar() -> String {
    format!("(function(){{try{{{CAMPOS} return {{u:!!us,p:!!pw,o:!!otp}};}}catch(e){{return null;}}}})()")
}

/// Preenche só se a página ainda for a do host conferido. `null` = não mexe naquele campo.
fn js_preencher(host: &str, usr: Option<&str>, senha: Option<&str>, codigo: Option<&str>) -> String {
    let j = |v: Option<&str>| v.map(|s| Value::from(s).to_string()).unwrap_or_else(|| "null".into());
    format!(
        r#"(function(){{if(location.hostname.toLowerCase()!=={host}||!(location.protocol==='https:'||/^(localhost|127\.0\.0\.1)$/.test(location.hostname)))return null;
  try{{{CAMPOS}
  var por=function(e,v){{e.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,v);e.dispatchEvent(new Event('input',{{bubbles:true}}));e.dispatchEvent(new Event('change',{{bubbles:true}}));}};
  var U={u},P={p},O={o},r={{u:false,p:false,o:false}};
  if(U&&us){{por(us,U);r.u=true;}} if(P&&pw){{por(pw,P);r.p=true;}} if(O&&otp){{por(otp,O);r.o=true;}}
  return r;}}catch(e){{return null;}}}})()"#,
        host = Value::from(host),
        u = j(usr),
        p = j(senha),
        o = j(codigo)
    )
}

/// O login digitado na página (senha visível e não vazia).
fn js_capturar() -> String {
    format!(
        r#"(function(){{try{{{CAMPOS} var s=senhas.filter(function(e){{return e.value;}})[0]; if(!s)return null;
  var u=acha(s)||todos.filter(function(e){{return e.value&&(/username/.test(ac(e))||e.type==='email');}})[0];
  return {{h:location.hostname.toLowerCase(),u:(u&&u.value||'').slice(0,300),p:s.value.slice(0,1000)}};}}catch(e){{return null;}}}})()"#
    )
}

async fn avaliar(app: &AppHandle, tab: &str, js: String) -> Option<Value> {
    let wv = app.get_webview(&format!("tab-{tab}"))?;
    let (tx, rx) = tokio::sync::oneshot::channel::<String>();
    let tx = Mutex::new(Some(tx));
    wv.eval_with_callback(js, move |s| {
        if let Some(t) = tx.lock().ok().and_then(|mut g| g.take()) {
            let _ = t.send(s);
        }
    })
    .ok()?;
    let s = Zeroizing::new(tokio::time::timeout(Duration::from_secs(2), rx).await.ok()?.ok()?);
    serde_json::from_str::<Value>(&s).ok().filter(Value::is_object)
}

fn host_atual(app: &AppHandle, tab: &str) -> Result<String, String> {
    let wv = app.get_webview(&format!("tab-{tab}")).ok_or("A aba está hibernada: ative-a primeiro.")?;
    host_da_pagina(&wv.url().map_err(|e| e.to_string())?).ok_or_else(|| "O Cofre só preenche em páginas com conexão segura (https).".into())
}

// ------------------------------------------------------------------ comandos

#[derive(Serialize)]
pub struct Sugestao {
    pub id: String,
    pub titulo: String,
    pub usuario: String,
}

#[derive(Serialize)]
pub struct Sugestoes {
    /// aberto | bloqueado | ausente
    pub cofre: &'static str,
    /// Site da página; vazio quando não dá para preencher nela.
    pub site: String,
    /// A página mostra agora um campo de senha ou de usuário.
    pub formulario: bool,
    pub itens: Vec<Sugestao>,
}

/// Logins do Cofre para a página da aba. Não conta como uso do Cofre (senão navegar o manteria aberto para sempre).
#[tauri::command]
pub async fn cofre_sugestoes(app: AppHandle, st: State<'_, AppState>, tab: String) -> Result<Sugestoes, String> {
    let Ok(host) = host_atual(&app, &tab) else { return Ok(Sugestoes { cofre: "ausente", site: String::new(), formulario: false, itens: vec![] }) };
    let campos = avaliar(&app, &tab, js_detectar()).await;
    let tem = |k: &str| campos.as_ref().and_then(|c| c.get(k)).and_then(Value::as_bool).unwrap_or(false);
    let itens = espiar(&st.bainha, |d| logins(&d.itens, &host).into_iter().map(|i| Sugestao { id: i.id.clone(), titulo: i.titulo.clone(), usuario: usuario(i) }).collect::<Vec<_>>());
    let cofre = if itens.is_some() { "aberto" } else if super::comandos::existe() { "bloqueado" } else { "ausente" };
    Ok(Sugestoes { cofre, site: host.strip_prefix("www.").unwrap_or(&host).into(), formulario: tem("p") || tem("u") || tem("o"), itens: itens.unwrap_or_default() })
}

/// Preenche o login escolhido. Em sites que pedem a senha só na tela seguinte, espera por ela até 40 s.
/// Devolve `senha` (preenchida), `usuario` (falta a senha, o Cofre espera) ou `codigo` (só o código de uso único).
#[tauri::command]
pub async fn cofre_preencher(app: AppHandle, st: State<'_, AppState>, tab: String, id: String) -> Result<&'static str, String> {
    let host = host_atual(&app, &tab)?;
    let pegar = |host: &str| {
        com_sessao(&st.bainha, |s| {
            let i = logins(&s.dados.itens, host).into_iter().find(|i| i.id == id).ok_or("Esse login não é deste site.")?;
            let codigo = i.totp().and_then(|t| totp::parse(t).ok()).map(|t| totp::code(&t, agora()).0);
            Ok((usuario(i), Zeroizing::new(i.senha().unwrap_or_default().to_string()), codigo))
        })
    };
    let (u, p, c) = pegar(&host)?;
    let r = avaliar(&app, &tab, js_preencher(&host, Some(&u).filter(|u| !u.is_empty()).map(|u| u.as_str()), Some(&p), c.as_deref())).await.ok_or("A página mudou antes de preencher. Tente de novo.")?;
    let fez = |r: &Value, k: &str| r.get(k).and_then(Value::as_bool).unwrap_or(false);
    if fez(&r, "p") {
        return Ok("senha");
    }
    if fez(&r, "o") {
        return Ok("codigo");
    }
    if !fez(&r, "u") {
        return Err("Não achei os campos de login nesta página. Abra a tela de entrar do site e tente de novo.".into());
    }
    // login em duas telas: a senha só entra quando o campo aparecer, e o endereço é conferido outra vez
    let app2 = app.clone();
    tauri::async_runtime::spawn(async move {
        for _ in 0..40 {
            tokio::time::sleep(Duration::from_secs(1)).await;
            let Ok(h) = host_atual(&app2, &tab) else { return };
            if !avaliar(&app2, &tab, js_detectar()).await.is_some_and(|c| fez(&c, "p")) {
                continue;
            }
            let st = app2.state::<AppState>();
            let senha = com_sessao(&st.bainha, |s| Ok(logins(&s.dados.itens, &h).into_iter().find(|i| i.id == id).and_then(|i| i.senha()).map(|p| Zeroizing::new(p.to_string())))).ok().flatten();
            if let Some(p) = senha {
                let _ = avaliar(&app2, &tab, js_preencher(&h, None, Some(&p), None)).await;
            }
            return;
        }
    });
    Ok("usuario")
}

// ------------------------------------------------------------------ login novo ou senha trocada

struct Proposta {
    host: String,
    usuario: String,
    senha: Zeroizing<String>,
    /// Item a atualizar; `None` = login novo.
    item: Option<String>,
    quando: u64,
}

static PROPOSTA: Mutex<Option<Proposta>> = Mutex::new(None);

/// Lê o formulário da aba e guarda a proposta. Devolve o que a interface pode mostrar (sem a senha).
async fn propor(app: &AppHandle, tab: &str) -> Option<Value> {
    let st = app.state::<AppState>();
    // com o Cofre fechado, nem lê a página
    espiar(&st.bainha, |_| ())?;
    let aba = st.tabs.lock().ok()?.iter().find(|t| t.id == tab).map(|t| t.url.clone())?;
    let host = host_da_pagina(&Url::parse(&aba).ok()?)?;
    let v = avaliar(app, tab, js_capturar()).await?;
    let txt = |k: &str| v.get(k).and_then(Value::as_str).unwrap_or("");
    if txt("h") != host || txt("p").is_empty() {
        return None;
    }
    let (usr, senha) = (txt("u").trim().to_string(), Zeroizing::new(txt("p").to_string()));
    let item = match espiar(&st.bainha, |d| decidir(&d.itens, &host, &usr, &senha))? {
        Decisao::JaSalvo => return None,
        Decisao::Atualizar(id) => Some(id),
        Decisao::Novo => None,
    };
    let site = host.strip_prefix("www.").unwrap_or(&host).to_string();
    let ev = serde_json::json!({ "tab": tab, "site": site, "usuario": usr, "atualizar": item.is_some() });
    *PROPOSTA.lock().ok()? = Some(Proposta { host: site, usuario: usr, senha, item, quando: agora() });
    Some(ev)
}

/// A aba vai sair da página: se havia um login digitado, oferece guardar.
pub fn ao_navegar(app: &AppHandle, tab: &str) {
    let (app, tab) = (app.clone(), tab.to_string());
    tauri::async_runtime::spawn(async move {
        if let Some(ev) = propor(&app, &tab).await {
            let _ = app.emit_to("ui", "cofre-proposta", ev);
        }
    });
}

/// Pedido pelo menu: guarda o login que está digitado agora (sites que entram sem trocar de página).
#[tauri::command]
pub async fn cofre_capturar(app: AppHandle, st: State<'_, AppState>, tab: String) -> Result<Value, String> {
    com_sessao(&st.bainha, |_| Ok(()))?;
    host_atual(&app, &tab)?;
    propor(&app, &tab).await.ok_or_else(|| "Não há login novo para guardar: digite usuário e senha na página, ou ele já está no Cofre.".into())
}

/// Responde à proposta. Devolve o id do item guardado.
#[tauri::command]
pub fn cofre_proposta(st: State<'_, AppState>, aceitar: bool) -> Result<Option<String>, String> {
    let mut g = PROPOSTA.lock().map_err(|e| e.to_string())?;
    if !aceitar {
        *g = None;
        return Ok(None);
    }
    let p = g.as_ref().filter(|p| agora().saturating_sub(p.quando) < 600).ok_or("Esse login não está mais na memória. Entre no site de novo para guardar.")?;
    let id = alterar(&st.bainha, |d| {
        let t = agora();
        let pos = p.item.as_ref().and_then(|id| d.itens.iter().position(|i| &i.id == id));
        let mut item = match pos {
            Some(x) => d.itens[x].clone(),
            None => Item {
                cofre: d.cofres.first().map(|c| c.id.clone()).ok_or("O Cofre não tem nenhum cofre criado.")?,
                categoria: Categoria::Login,
                titulo: p.host.clone(),
                campos: model::modelo(Categoria::Login),
                urls: vec![format!("{}://{}", if p.host == "localhost" || p.host == "127.0.0.1" { "http" } else { "https" }, p.host)],
                ..Default::default()
            },
        };
        for c in &mut item.campos {
            match c.id.as_str() {
                "senha" => c.valor = p.senha.to_string(),
                "usuario" if pos.is_none() => c.valor = p.usuario.clone(),
                _ => {}
            }
        }
        // aplicar_edicao guarda a senha antiga no histórico
        let novo = model::aplicar_edicao(pos.map(|x| &d.itens[x]), item, &novo_id(), t)?;
        let id = novo.id.clone();
        match pos {
            Some(x) => d.itens[x] = novo,
            None => d.itens.push(novo),
        }
        Ok(id)
    })?;
    *g = None;
    Ok(Some(id))
}

// ------------------------------------------------------------------ autoteste

/// Site de login de mentira em 127.0.0.1, com as duas formas (uma tela e duas telas).
#[cfg(feature = "selftest")]
#[tauri::command]
pub async fn cofre_site_teste() -> Result<u16, String> {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.map_err(|e| e.to_string())?;
    let porta = l.local_addr().map_err(|e| e.to_string())?.port();
    tauri::async_runtime::spawn(async move {
        while let Ok((mut s, _)) = l.accept().await {
            let mut b = vec![0u8; 8192];
            let n = s.read(&mut b).await.unwrap_or(0);
            let req = String::from_utf8_lossy(&b[..n]).into_owned();
            let cam = req.split_whitespace().nth(1).unwrap_or("/").to_string();
            let corpo = match cam.split('?').next().unwrap_or("") {
                "/entrar" => "<title>Entrar</title><input type=search name=busca><form action=/ok method=post><input name=email type=email><input name=senha type=password autocomplete=current-password><button id=b>Entrar</button></form>",
                "/duas" => "<title>Duas telas</title><form onsubmit=\"event.preventDefault();document.body.innerHTML='<input id=s type=password>';\"><input name=identifier autocomplete=username><button id=b>Continuar</button></form>",
                "/cadastro" => "<title>Cadastro</title><form><input name=email type=email><input type=password autocomplete=new-password><input type=password autocomplete=new-password></form>",
                _ => "<title>Dentro</title><p>Bem-vindo</p>",
            };
            let r = format!("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{corpo}", corpo.len());
            let _ = s.write_all(r.as_bytes()).await;
        }
    });
    Ok(porta)
}
#[cfg(not(feature = "selftest"))]
#[tauri::command]
pub async fn cofre_site_teste() -> Result<u16, String> {
    Err("Só no autoteste.".into())
}

/// Roda um trecho na aba e devolve o resultado (só no autoteste).
#[cfg(feature = "selftest")]
#[tauri::command]
pub async fn cofre_aba_teste(app: AppHandle, tab: String, js: String) -> Result<Value, String> {
    avaliar(&app, &tab, js).await.ok_or_else(|| "sem resposta".into())
}
#[cfg(not(feature = "selftest"))]
#[tauri::command]
pub async fn cofre_aba_teste(tab: String, js: String) -> Result<Value, String> {
    let _ = (tab, js);
    Err("Só no autoteste.".into())
}

#[cfg(test)]
mod testes {
    use super::*;

    fn login(id: &str, url: &str, u: &str, p: &str) -> Item {
        let mut campos = model::modelo(Categoria::Login);
        campos[0].valor = u.into();
        campos[1].valor = p.into();
        Item { id: id.into(), titulo: id.into(), campos, urls: vec![url.into()], ..Default::default() }
    }

    #[test]
    fn endereco_certo() {
        for (s, p) in [
            ("https://www.github.com/login", "github.com"),
            ("github.com", "www.github.com"),
            ("http://site.com.br", "conta.site.com.br"),
            ("https://mail.google.com", "accounts.google.com"),
            ("gmail.com", "accounts.google.com"),
            ("https://outlook.com", "login.live.com"),
            ("http://localhost:8080/x", "localhost"),
        ] {
            assert!(serve(s, p), "{s} devia servir em {p}");
        }
    }

    #[test]
    fn endereco_errado() {
        for (s, p) in [
            ("github.com", "github.com.evil.com"),
            ("github.com", "evilgithub.com"),
            ("conta.site.com", "site.com"),
            ("a.github.io", "b.github.io"),
            ("google.com", "login.live.com"),
            ("evilgoogle.com", "accounts.google.com"),
            ("com", "site.com"),
            ("", "site.com"),
            ("javascript:alert(1)", "site.com"),
            ("file:///etc/passwd", "site.com"),
        ] {
            assert!(!serve(s, p), "{s} NÃO devia servir em {p}");
        }
        let h = |u: &str| host_da_pagina(&Url::parse(u).unwrap());
        assert_eq!(h("https://Site.com/x").as_deref(), Some("site.com"));
        assert_eq!(h("http://site.com"), None, "sem https não preenche");
        assert_eq!(h("http://localhost.evil.com"), None);
        assert_eq!(h("http://127.0.0.1:9/x").as_deref(), Some("127.0.0.1"));
    }

    #[test]
    fn decide_o_que_guardar() {
        let mut v = vec![login("a", "site.com", "Ana@x.com", "um"), login("b", "outro.com", "ana@x.com", "dois")];
        assert_eq!(decidir(&v, "site.com", "ana@x.com", "um"), Decisao::JaSalvo);
        assert_eq!(decidir(&v, "site.com", "", "um"), Decisao::JaSalvo);
        assert_eq!(decidir(&v, "site.com", "ana@x.com", "nova"), Decisao::Atualizar("a".into()));
        assert_eq!(decidir(&v, "site.com", "bia", "um"), Decisao::Novo);
        assert_eq!(decidir(&v, "terceiro.com", "ana@x.com", "um"), Decisao::Novo);
        v[0].estado = Estado::Excluido;
        assert_eq!(decidir(&v, "site.com", "ana@x.com", "um"), Decisao::Novo, "item na lixeira não conta");
    }

    #[test]
    fn script_escapa_a_senha() {
        let js = js_preencher("a.com", Some("x"), Some("a\"b\\c</script>\n'"), None);
        assert!(js.contains(r#"P="a\"b\\c</script>\n'""#), "{js}");
        assert!(js.contains("O=null"));
    }
}
