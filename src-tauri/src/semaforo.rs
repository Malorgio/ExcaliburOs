//! Semáforo do macOS (fechar, minimizar e zoom da janela do Excalibur) some no modo foco de uma janela maximizada e
//! volta quando o ponteiro chega à borda de cima (decisão #117). Só esconde os três botões nativos; nada muda na janela.

use tauri::{AppHandle, Manager};

#[tauri::command]
pub fn janela_semaforo(app: AppHandle, visivel: bool) -> Result<(), String> {
    let janela = app.get_window("main").ok_or("janela principal ausente")?;
    mostrar(janela, visivel)
}

#[cfg(target_os = "macos")]
fn mostrar(janela: tauri::Window, visivel: bool) -> Result<(), String> {
    let outra = janela.clone();
    janela
        .run_on_main_thread(move || {
            use objc2::{msg_send, runtime::AnyObject};
            let Ok(ns) = outra.ns_window() else { return };
            if ns.is_null() {
                return;
            }
            // SAFETY: `ns` é o NSWindow vivo da janela principal, usado na thread principal como o AppKit exige.
            let ns: &AnyObject = unsafe { &*ns.cast::<AnyObject>() };
            // NSWindowCloseButton = 0, NSWindowMiniaturizeButton = 1, NSWindowZoomButton = 2
            for tipo in 0usize..3 {
                // SAFETY: seletores públicos do NSWindow/NSButton; um botão ausente volta nulo e é pulado.
                let botao: *mut AnyObject = unsafe { msg_send![ns, standardWindowButton: tipo] };
                if let Some(b) = unsafe { botao.as_ref() } {
                    let _: () = unsafe { msg_send![b, setHidden: !visivel] };
                }
            }
        })
        .map_err(|e| e.to_string())
}

#[cfg(not(target_os = "macos"))]
fn mostrar(_janela: tauri::Window, _visivel: bool) -> Result<(), String> {
    Ok(())
}
