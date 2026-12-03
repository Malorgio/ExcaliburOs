//! Atalho global (vale com o Excalibur em segundo plano): ⌃⌥Espaço traz a janela para a frente com a busca universal
//! aberta (decisão #64). Não conflita com ⌘Espaço (Spotlight) nem ⌃Espaço (idioma do teclado). Pode ser desligado em
//! Ajustes › Geral; se outro app já usa a combinação, o registro falha sem derrubar nada e o Excalibur segue sem ele.
//! Registrado só pelo Rust: o WebView não recebe capability do plugin.

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

pub fn atalho() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::Space)
}

/// Traz a janela principal para a frente (mesmo minimizada ou oculta) e abre a busca universal.
fn chamar(app: &AppHandle) {
    if let Some(w) = app.get_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
    let _ = app.emit_to("ui", "menu", "search");
}

pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, sc, ev| {
            if *sc == atalho() && ev.state() == ShortcutState::Pressed {
                chamar(app);
            }
        })
        .build()
}

/// Liga ou desliga conforme a preferência. Erro (combinação já usada por outro app) vira texto, nunca pânico.
pub fn aplicar(app: &AppHandle, ligado: bool) -> Result<(), String> {
    let gs = app.global_shortcut();
    let registrado = gs.is_registered(atalho());
    if ligado && !registrado {
        gs.register(atalho()).map_err(|e| format!("Não foi possível registrar ⌃⌥Espaço (outro app pode estar usando): {e}"))?;
    } else if !ligado && registrado {
        gs.unregister(atalho()).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Estado atual, para os Ajustes mostrarem se o registro funcionou.
#[tauri::command]
pub fn atalho_global_estado(app: AppHandle) -> bool {
    app.global_shortcut().is_registered(atalho())
}

#[cfg(test)]
mod tests {
    #[test]
    fn combinacao() {
        let a = super::atalho();
        assert!(a.matches(super::Modifiers::CONTROL | super::Modifiers::ALT, super::Code::Space));
        assert!(!a.matches(super::Modifiers::SUPER, super::Code::Space), "não pode ser ⌘Espaço (Spotlight)");
        assert!(!a.matches(super::Modifiers::CONTROL, super::Code::Space), "não pode ser ⌃Espaço (idioma)");
    }
}
