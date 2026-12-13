//! Miniplayer do Taliesin (decisão #256): uma janelinha própria, sempre à frente de tudo (dos outros apps e das páginas da
//! Avalon, que são WebViews nativos e cobririam qualquer HTML). Só mostra e comanda: quem toca continua sendo o `<video>` do
//! Taliesin, então abrir ou fechar o miniplayer não interrompe nada. A janela, e a memória dela, só existe enquanto aberta.
//!
//! Sem capability nenhuma: a página é nossa (`src/mini.html`), o estado chega por `eval` com JSON e os botões voltam por
//! `tl_mini_acao`, que só aceita a lista fechada abaixo. Arrastar é feito aqui no Rust, a pedido da página.
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder};

const JANELA: &str = "mini";
const LARGURA: f64 = 320.0;
const ALTURA: f64 = 76.0;
const MARGEM: f64 = 20.0;

static ESTADO: Mutex<Option<Value>> = Mutex::new(None);
/// Onde a pessoa deixou a janela, enquanto o Excalibur estiver aberto.
static LUGAR: Mutex<Option<PhysicalPosition<i32>>> = Mutex::new(None);

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn so_daqui(webview: &tauri::Webview, label: &str) -> Result<(), String> {
    if webview.label() == label {
        Ok(())
    } else {
        Err("Pedido recusado.".into())
    }
}

/// Ações que só repassamos ao player.
fn repassa(acao: &str) -> bool {
    ["alternar", "anterior", "proximo", "posicao"].contains(&acao)
}

fn mandar(app: &AppHandle) {
    let (Some(j), Ok(g)) = (app.get_webview_window(JANELA), ESTADO.lock()) else { return };
    if let Some(v) = g.as_ref() {
        // JSON dentro de script: `</` não tem efeito num eval, e U+2028/2029 são válidos em texto JS desde o ES2019
        let _ = j.eval(format!("window.pintar && window.pintar({v})"));
    }
}

/// Abre o miniplayer com o que está tocando. `seMinimizada`: só se a janela do Excalibur estiver mesmo minimizada (a página
/// não sabe a diferença entre minimizada e coberta por outro app). Devolve se ele está aberto.
#[tauri::command]
pub async fn tl_mini_abrir(app: AppHandle, webview: tauri::Webview, estado: Value, se_minimizada: bool) -> Result<bool, String> {
    so_daqui(&webview, "ui")?;
    *ESTADO.lock().map_err(es)? = Some(estado);
    let principal = app.get_window("main").ok_or("Janela principal fechada.")?;
    if app.get_webview_window(JANELA).is_some() {
        mandar(&app);
        return Ok(true);
    }
    if se_minimizada && !principal.is_minimized().map_err(es)? {
        return Ok(false);
    }
    let b = WebviewWindowBuilder::new(&app, JANELA, WebviewUrl::App("mini.html".into()))
        .title("Miniplayer do Taliesin")
        .inner_size(LARGURA, ALTURA)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .accept_first_mouse(true)
        .focused(false)
        .visible(false);
    let j = b.build().map_err(es)?;
    let guardado = *LUGAR.lock().map_err(es)?;
    let lugar = guardado.or_else(|| {
        let m = principal.current_monitor().ok().flatten().or_else(|| principal.primary_monitor().ok().flatten())?;
        let (a, f) = (m.work_area(), m.scale_factor());
        Some(canto((a.position.x, a.position.y), (a.size.width, a.size.height), f))
    });
    if let Some(p) = lugar {
        let _ = j.set_position(p);
    }
    j.show().map_err(es)?;
    Ok(true)
}

/// Canto de baixo, à direita, da área útil da tela (em pixels físicos).
fn canto(pos: (i32, i32), tam: (u32, u32), escala: f64) -> PhysicalPosition<i32> {
    let px = |v: f64| (v * escala).round() as i32;
    PhysicalPosition::new(pos.0 + tam.0 as i32 - px(LARGURA + MARGEM), pos.1 + tam.1 as i32 - px(ALTURA + MARGEM))
}

#[tauri::command]
pub async fn tl_mini_estado(app: AppHandle, webview: tauri::Webview, estado: Value) -> Result<(), String> {
    so_daqui(&webview, "ui")?;
    *ESTADO.lock().map_err(es)? = Some(estado);
    mandar(&app);
    Ok(())
}

#[tauri::command]
pub async fn tl_mini_fechar(app: AppHandle, webview: tauri::Webview) -> Result<(), String> {
    so_daqui(&webview, "ui")?;
    fechar(&app);
    Ok(())
}

/// Fecha e guarda o lugar. Também quando a janela principal fecha: sozinho ele seguraria o Excalibur aberto.
pub fn fechar(app: &AppHandle) {
    if let Some(j) = app.get_webview_window(JANELA) {
        if let (Ok(p), Ok(mut g)) = (j.outer_position(), LUGAR.lock()) {
            *g = Some(p);
        }
        let _ = j.destroy();
    }
    if let Ok(mut g) = ESTADO.lock() {
        *g = None;
    }
}

/// Botões do miniplayer.
#[tauri::command]
pub async fn tl_mini_acao(app: AppHandle, webview: tauri::Webview, acao: String, valor: Option<f64>) -> Result<(), String> {
    so_daqui(&webview, JANELA)?;
    match acao.as_str() {
        "pronto" => mandar(&app),
        "arrastar" => webview.window().start_dragging().map_err(es)?,
        "fechar" => {
            fechar(&app);
            let _ = app.emit_to("ui", "tl-mini", json!({ "acao": "fechar" }));
        }
        "expandir" => {
            if let Some(w) = app.get_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
            let _ = app.emit_to("ui", "tl-mini", json!({ "acao": "expandir" }));
            fechar(&app);
        }
        a if repassa(a) => {
            let _ = app.emit_to("ui", "tl-mini", json!({ "acao": a, "valor": valor.filter(|v| v.is_finite()) }));
        }
        _ => return Err("Ação desconhecida.".into()),
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn canto_da_tela_em_pixels_fisicos() {
        assert_eq!(canto((0, 50), (2880, 1700), 2.0), PhysicalPosition::new(2880 - 680, 50 + 1700 - 192));
        assert_eq!(canto((-1920, 0), (1920, 1080), 1.0), PhysicalPosition::new(-340, 1080 - 96), "segunda tela à esquerda");
    }

    #[test]
    fn so_repassa_a_lista() {
        assert!(repassa("alternar") && repassa("posicao"));
        assert!(!repassa("fs_delete") && !repassa(""));
    }
}
