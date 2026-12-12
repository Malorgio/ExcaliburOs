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
///
/// Com a janela já na tela cheia do macOS (botão verde, outro Space), `set_simple_fullscreen` não faz nada e não avisa: o
/// modo ligava só no nome e, ao sair, a janela continuava ocupando a tela. Por isso a tela cheia do macOS é desfeita antes,
/// na entrada e na saída (decisão #227).
#[tauri::command]
pub async fn modo_excalibur(app: AppHandle, ligar: bool) -> Result<(), String> {
    let janela = app.get_window("main").ok_or("janela principal ausente")?;
    if janela.is_fullscreen().unwrap_or(false) {
        janela.set_fullscreen(false).map_err(|e| e.to_string())?;
        for _ in 0..40 {
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
            if !janela.is_fullscreen().unwrap_or(false) {
                break;
            }
        }
        // a animação de saída do Space ainda termina depois que o estado muda
        tokio::time::sleep(std::time::Duration::from_millis(700)).await;
    }
    janela.set_simple_fullscreen(ligar).map_err(|e| e.to_string())?;
    vigiar_esc(&app, ligar)?;
    travar(janela, ligar)
}

/// Enquanto o modo está ligado, avisa a interface quando Esc desce e sobe (`modo-esc`), mesmo com o foco numa página da
/// Avalon, que é outro WebView e fica com as teclas (decisão #227). Só olha: a tecla segue para quem ia recebê-la, e
/// nenhuma outra tecla é lida. Sem efeito com o modo desligado.
#[cfg(target_os = "macos")]
fn vigiar_esc(app: &AppHandle, ligar: bool) -> Result<(), String> {
    use std::sync::atomic::{AtomicUsize, Ordering};
    static VIGIA: AtomicUsize = AtomicUsize::new(0); // ponteiro do monitor em uso, 0 sem nenhum; só muda na thread principal
    let outro = app.clone();
    app.run_on_main_thread(move || {
        use objc2::{class, msg_send, runtime::AnyObject};
        let atual = VIGIA.swap(0, Ordering::SeqCst);
        if atual != 0 {
            // SAFETY: `atual` é o monitor devolvido pelo AppKit e retido abaixo; sai do AppKit e é solto uma única vez.
            unsafe {
                let m = atual as *mut AnyObject;
                let _: () = msg_send![class!(NSEvent), removeMonitor: m];
                let _: () = msg_send![m, release];
            }
        }
        if !ligar {
            return;
        }
        let bloco = block2::RcBlock::new(move |ev: *mut AnyObject| -> *mut AnyObject {
            use tauri::Emitter;
            // SAFETY: o AppKit entrega um NSEvent vivo de tecla (a máscara só pede esses dois tipos).
            if let Some(e) = unsafe { ev.as_ref() } {
                let tecla: u16 = unsafe { msg_send![e, keyCode] };
                if tecla == 53 {
                    let tipo: usize = unsafe { msg_send![e, type] };
                    let repete: bool = tipo == 10 && unsafe { msg_send![e, isARepeat] };
                    if !repete {
                        let _ = outro.emit_to("ui", "modo-esc", tipo == 10);
                    }
                }
            }
            ev
        });
        // NSEventMaskKeyDown = 1 << 10, NSEventMaskKeyUp = 1 << 11
        let mascara: u64 = (1 << 10) | (1 << 11);
        // SAFETY: método público de classe do NSEvent, na thread principal; o AppKit copia o bloco.
        let m: *mut AnyObject = unsafe { msg_send![class!(NSEvent), addLocalMonitorForEventsMatchingMask: mascara, handler: &*bloco] };
        if !m.is_null() {
            let _: *mut AnyObject = unsafe { msg_send![m, retain] };
            VIGIA.store(m as usize, Ordering::SeqCst);
        }
    })
    .map_err(|e| e.to_string())
}

#[cfg(not(target_os = "macos"))]
fn vigiar_esc(_app: &AppHandle, _ligar: bool) -> Result<(), String> {
    Ok(())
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
