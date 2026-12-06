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

/// Modo Excalibur (decisão #134): a janela ocupa a tela inteira e passa a agir como o sistema principal.
/// No macOS é a tela cheia simples (sem outro Space) com a barra de menus e a Dock do macOS escondidas de vez (não voltam
/// com o mouse no topo), ⌘Tab, ⌘H e o menu Apple desligados. ⌥⌘Esc (Forçar Encerrar) e o desligar continuam valendo de
/// propósito: são a saída de emergência. Nos outros sistemas é a tela cheia comum (sem travar Alt+Tab nem Ctrl+Alt+Del).
#[tauri::command]
pub fn modo_excalibur(app: AppHandle, ligar: bool) -> Result<(), String> {
    let janela = app.get_window("main").ok_or("janela principal ausente")?;
    janela.set_simple_fullscreen(ligar).map_err(|e| e.to_string())?;
    travar(janela, ligar)
}

#[cfg(target_os = "macos")]
fn travar(janela: tauri::Window, ligar: bool) -> Result<(), String> {
    if !ligar {
        return Ok(()); // a tela cheia simples devolve sozinha as opções de apresentação que estavam antes
    }
    janela
        .run_on_main_thread(|| {
            use objc2::{class, msg_send, runtime::AnyObject};
            // HideDock 1<<1 | HideMenuBar 1<<3 | DisableAppleMenu 1<<4 | DisableProcessSwitching 1<<5 | DisableHideApplication 1<<8.
            // Fora de propósito: DisableForceQuit (1<<6) e DisableSessionTermination (1<<7).
            const OPCOES: usize = (1 << 1) | (1 << 3) | (1 << 4) | (1 << 5) | (1 << 8);
            // SAFETY: NSApplication.sharedApplication e setPresentationOptions: na thread principal, como o AppKit exige;
            // a combinação respeita as regras do AppKit (esconder o menu exige esconder a Dock; Apple/troca exigem os dois).
            let ns_app: *mut AnyObject = unsafe { msg_send![class!(NSApplication), sharedApplication] };
            if let Some(a) = unsafe { ns_app.as_ref() } {
                let _: () = unsafe { msg_send![a, setPresentationOptions: OPCOES] };
            }
        })
        .map_err(|e| e.to_string())
}

#[cfg(not(target_os = "macos"))]
fn travar(_janela: tauri::Window, _ligar: bool) -> Result<(), String> {
    Ok(())
}
