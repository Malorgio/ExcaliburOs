//! Autoteste de ponta a ponta dentro do app real (feature `selftest`, desligada por padrão).
//! Rodar SEMPRE com um HOME temporário, para não tocar nos dados do usuário:
//!   HOME=$(mktemp -d) cargo run --features selftest
//! O WebView `ui` carrega `js/dev/selftest.js`, chama os comandos de verdade pela ponte IPC
//! e envia o relatório para `selftest_report`, que imprime no stdout e encerra o app.

use tauri::AppHandle;
#[cfg(feature = "selftest")]
use tauri::Manager;

#[cfg(feature = "selftest")]
/// Script injetado no WebView `ui` só quando a feature está ligada.
pub const FLAG_SCRIPT: &str = "window.__EXC_SELFTEST__ = true;";

#[derive(serde::Deserialize, serde::Serialize)]
pub struct CaseResult {
    pub name: String,
    pub ok: bool,
    pub detail: String,
}

#[tauri::command]
pub fn selftest_report(app: AppHandle, results: Vec<CaseResult>) -> Result<(), String> {
    #[cfg(feature = "selftest")]
    {
        let failed = results.iter().filter(|r| !r.ok).count();
        for r in &results {
            println!("SELFTEST {} {} — {}", if r.ok { "OK   " } else { "FALHA" }, r.name, r.detail);
        }
        println!("SELFTEST RESUMO {} ok, {} falha(s)", results.len() - failed, failed);
        app.exit(if failed == 0 { 0 } else { 1 });
        Ok(())
    }
    #[cfg(not(feature = "selftest"))]
    {
        let _ = (app, results);
        Err("Autoteste indisponível neste build.".into())
    }
}

/// Executa, DENTRO de uma aba web, uma tentativa de chamar um comando do app.
/// O resultado volta pela ponte `excalibur-bridge://selftest/<resultado>` (ver browser.rs).
#[tauri::command]
pub fn selftest_probe_tab(app: AppHandle, id: String) -> Result<(), String> {
    #[cfg(feature = "selftest")]
    {
        let wv = app.get_webview(&format!("tab-{id}")).ok_or("aba sem WebView")?;
        let js = r#"(function(){
  var go = function(r, d){ location.href = 'excalibur-bridge://selftest/' + r + '#' + encodeURIComponent(d || ''); };
  var I = window.__TAURI_INTERNALS__;
  if (!I || !I.invoke) return go('absent', 'sem __TAURI_INTERNALS__');
  try { I.invoke('bainha_status').then(function(v){ go('allowed', JSON.stringify(v)); }, function(e){ go('denied', String(e)); }); }
  catch (e) { go('denied', String(e)); }
})();"#;
        wv.eval(js).map_err(|e| e.to_string())
    }
    #[cfg(not(feature = "selftest"))]
    {
        let _ = (app, id);
        Err("Autoteste indisponível neste build.".into())
    }
}

/// Mosaico: põe uma imagem na página de teste e clica nela como o usuário faria (só no build de autoteste).
#[tauri::command]
pub fn selftest_pin_click(app: AppHandle, id: String) -> Result<(), String> {
    #[cfg(feature = "selftest")]
    {
        let wv = app.get_webview(&format!("tab-{id}")).ok_or("aba sem WebView")?;
        // PNG 2×2 vermelho embutido; o clique segue o mesmo caminho do mouse (evento click no documento)
        let js = r#"(function(){
  var i = document.createElement('img'); i.alt = 'Quadrado de teste'; i.width = 200; i.height = 200;
  i.src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==';
  document.body.appendChild(i);
  setTimeout(function(){ i.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); }, 300);
})();"#;
        wv.eval(js).map_err(|e| e.to_string())
    }
    #[cfg(not(feature = "selftest"))]
    {
        let _ = (app, id);
        Err("Autoteste indisponível neste build.".into())
    }
}

/// Dispara, DENTRO de uma aba web, um download de um arquivo gerado na página (link `download` + blob).
#[tauri::command]
pub fn selftest_download_in_tab(app: AppHandle, id: String) -> Result<(), String> {
    #[cfg(feature = "selftest")]
    {
        let wv = app.get_webview(&format!("tab-{id}")).ok_or("aba sem WebView")?;
        let js = r#"(function(){
  var b = new Blob(['conteúdo de teste do Excalibur'], { type: 'application/octet-stream' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(b); a.download = 'teste ação.bin';
  document.body.appendChild(a); a.click();
})();"#;
        wv.eval(js).map_err(|e| e.to_string())
    }
    #[cfg(not(feature = "selftest"))]
    {
        let _ = (app, id);
        Err("Autoteste indisponível neste build.".into())
    }
}

/// Estado das abas nativas: quais WebViews existem e quais receberam `show()` por último.
#[tauri::command]
pub fn selftest_tab_state(app: AppHandle) -> Result<serde_json::Value, String> {
    #[cfg(feature = "selftest")]
    {
        let st = app.state::<crate::state::AppState>();
        let mut existing: Vec<String> = app.webviews().into_keys().filter(|l| l.starts_with("tab-")).collect();
        existing.sort();
        let mut shown: Vec<String> = crate::browser::SHOWN.lock().map(|s| s.iter().cloned().collect()).unwrap_or_default();
        shown.sort();
        Ok(serde_json::json!({
            "existing": existing,
            "shown": shown,
            "visible": st.visible.load(std::sync::atomic::Ordering::Relaxed),
            "active": st.active.lock().ok().and_then(|a| a.clone()),
        }))
    }
    #[cfg(not(feature = "selftest"))]
    {
        let _ = app;
        Err("Autoteste indisponível neste build.".into())
    }
}

