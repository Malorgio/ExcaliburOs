//! Foto da página à vista na Avalon. A página é uma camada nativa acima da interface e precisa sumir quando um menu ou
//! a notch abre; a foto fica no lugar dela para a tela não piscar. Só vai para a interface, nunca para o disco.

use crate::state::AppState;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn browser_foto(app: AppHandle, state: State<'_, AppState>) -> Result<tauri::ipc::Response, String> {
    let id = state.active.lock().map_err(|e| e.to_string())?.clone().ok_or("Nenhuma página aberta.")?;
    tirar(&app, &format!("tab-{id}")).await.map(tauri::ipc::Response::new)
}

#[cfg(target_os = "macos")]
async fn tirar(app: &AppHandle, label: &str) -> Result<Vec<u8>, String> {
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
    use objc2_foundation::{NSDictionary, NSError};
    use tauri::Manager;
    let wv = app.get_webview(label).ok_or("A página está dormindo.")?;
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<Vec<u8>>>();
    wv.with_webview(move |pw| {
        let tx = std::cell::Cell::new(Some(tx));
        let pronto = block2::RcBlock::new(move |img: *mut NSImage, _: *mut NSError| {
            // SAFETY: o WebKit entrega uma NSImage válida durante a chamada, ou nulo em caso de erro.
            let jpeg = unsafe { img.as_ref() }.and_then(|i| {
                let rep = NSBitmapImageRep::imageRepWithData(&*i.TIFFRepresentation()?)?;
                // SAFETY: dicionário de propriedades vazio é aceito para JPEG.
                unsafe { rep.representationUsingType_properties(NSBitmapImageFileType::JPEG, &NSDictionary::new()) }.map(|d| d.to_vec())
            });
            if let Some(t) = tx.take() {
                let _ = t.send(jpeg);
            }
        });
        // SAFETY: no macOS, `inner()` é o WKWebView desta aba, vivo enquanto o closure roda na thread principal.
        unsafe {
            let w = &*pw.inner().cast::<objc2_web_kit::WKWebView>();
            w.takeSnapshotWithConfiguration_completionHandler(None, &pronto);
        }
    })
    .map_err(|e| e.to_string())?;
    let r = tokio::time::timeout(std::time::Duration::from_millis(600), rx).await;
    r.ok().and_then(Result::ok).flatten().ok_or_else(|| "Sem foto da página.".into())
}

#[cfg(not(target_os = "macos"))]
async fn tirar(_: &AppHandle, _: &str) -> Result<Vec<u8>, String> {
    Err("Só no macOS.".into())
}
