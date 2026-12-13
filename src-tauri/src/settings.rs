//! Configurações em JSON (sem segredos: chaves de API vão para o Cofre).

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::AppHandle;

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(default)]
pub struct Settings {
    /// Vazio = cor do tema. Caso contrário #RRGGBB.
    pub accent: String,
    /// "light" | "hybrid" (claro com Dock, Albion e colunas da esquerda escuras, decisão #124) | "dark"
    pub theme: String,
    /// "grid" (Pontos, padrão) | "plain" (Cor sólida) | imagem de [`IMAGES`]
    pub wallpaper: String,
    /// Fundo da tela de bloqueio: vazio = igual à mesa; senão um valor de `wallpaper`.
    pub lock_wallpaper: String,
    /// Cor do fundo liso (#RRGGBB); vazio = cor do tema.
    pub desktop_color: String,
    pub dock_autohide: bool,
    /// "bottom" (padrão) | "left" | "right"
    pub dock_position: String,
    pub dock_order: Vec<String>,
    /// Ícones da Dock: "plain" (contorno, padrão) | "tiles" (caixas coloridas)
    pub dock_icons: String,
    /// Barra da Dock: "solid" (padrão) | "translucent"
    pub dock_bar: String,
    /// Tamanho dos ícones da Dock: "small" | "medium" (padrão) | "large"
    pub dock_size: String,
    /// Dock e Albion escuras mesmo com o tema claro (decisão #122)
    pub bars_dark: bool,
    /// Albion (painel do topo): abre ao parar o mouse, mostra a data fechada, aba ao abrir ("" = a última usada)
    pub albion_hover: bool,
    pub albion_date: bool,
    pub albion_tab: String,
    pub hibernate_secs: u64,
    /// Buscador da Avalon: um id de [`crate::busca::LISTA`] (decisão #234)
    pub search_engine: String,
    pub ai_endpoint: String,
    pub ai_model: String,
    pub clean_mode_default: bool,
    /// Cidade da previsão na Avalon; vazio = previsão desligada (nenhuma busca na rede).
    pub weather_city: String,
    /// Servidor STUN das chamadas da Tavola ("stun:host:porta"); vazio = nenhum (só conexões diretas).
    pub call_stun: String,
    /// Atalho global ⌃⌥Espaço (traz o Excalibur com a busca aberta, mesmo em segundo plano).
    pub global_shortcut: bool,
    /// Entrar no Modo Excalibur ao abrir (tela cheia como sistema principal, decisão #134).
    pub modo_excalibur: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            accent: String::new(),
            theme: "light".into(),
            wallpaper: "grid".into(),
            lock_wallpaper: String::new(),
            desktop_color: String::new(),
            dock_autohide: false,
            dock_position: "bottom".into(),
            dock_order: vec![],
            dock_icons: "plain".into(),
            dock_bar: "solid".into(),
            dock_size: "medium".into(),
            bars_dark: false,
            albion_hover: true,
            albion_date: false,
            albion_tab: String::new(),
            hibernate_secs: 180,
            search_engine: crate::busca::LISTA[0].id.into(),
            // Ollama (local). Qualquer endpoint compatível com a API /v1 de chat pode ser usado.
            ai_endpoint: "http://127.0.0.1:11434/v1".into(),
            ai_model: String::new(),
            clean_mode_default: false,
            weather_city: String::new(),
            call_stun: String::new(),
            global_shortcut: true,
            modo_excalibur: false,
        }
    }
}

fn path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let d = crate::contas::config(app)?;
    std::fs::create_dir_all(&d).map_err(es)?;
    Ok(d.join("settings.json"))
}

pub fn load(app: &AppHandle) -> Settings {
    let mut s: Settings = path(app)
        .ok()
        .and_then(|p| std::fs::read(p).ok())
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    // O verde antigo era o padrão da v0: volta a seguir a cor do tema.
    if s.accent.eq_ignore_ascii_case("#10b981") {
        s.accent.clear();
    }
    if !crate::busca::valido(&s.search_engine) {
        s.search_engine = crate::busca::LISTA[0].id.into();
    }
    s
}

/// Papéis de parede em imagem (SVG em `src/assets/wallpapers`, desenhos de Felipe).
pub const IMAGES: [&str; 5] = ["ondas", "mares", "poente", "floresta", "brumas"];

fn valid_wallpaper(w: &str) -> bool {
    w == "plain" || w == "grid" || IMAGES.contains(&w)
}

fn valid_stun(s: &str) -> bool {
    let Some(rest) = s.strip_prefix("stun:") else { return false };
    let (host, port) = rest.split_once(':').unwrap_or((rest, "3478"));
    !host.is_empty() && host.len() <= 200 && host.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-') && port.parse::<u16>().is_ok()
}

/// Visual da Dock: valor fora da lista volta ao padrão (configurações antigas ou editadas à mão).
fn dock_look(s: &mut Settings) {
    if !["plain", "tiles"].contains(&s.dock_icons.as_str()) {
        s.dock_icons = "plain".into();
    }
    if !["solid", "translucent"].contains(&s.dock_bar.as_str()) {
        s.dock_bar = "solid".into();
    }
    if !["small", "medium", "large"].contains(&s.dock_size.as_str()) {
        s.dock_size = "medium".into();
    }
}

/// Temas aceitos: o Híbrido (decisão #124) é o claro com a Dock, a Albion e as colunas da esquerda escuras.
/// O "auto" (seguir o sistema) saiu em 2026-12-09 (decisão #191); ajustes antigos com ele viram "light".
fn tema_valido(t: &str) -> bool {
    ["light", "hybrid", "dark"].contains(&t)
}

fn is_hex(c: &str) -> bool {
    c.len() == 7 && c.starts_with('#') && c[1..].chars().all(|c| c.is_ascii_hexdigit())
}

#[tauri::command]
pub fn settings_get(app: AppHandle) -> Settings {
    load(&app)
}

/// Mescla um patch parcial e valida os campos.
#[tauri::command]
pub fn settings_set(app: AppHandle, patch: Value) -> Result<Settings, String> {
    let mut cur = serde_json::to_value(load(&app)).map_err(es)?;
    if let (Some(c), Some(p)) = (cur.as_object_mut(), patch.as_object()) {
        for (k, v) in p {
            if c.contains_key(k) {
                c.insert(k.clone(), v.clone());
            }
        }
    }
    let mut s: Settings = serde_json::from_value(cur).map_err(es)?;
    if !valid_wallpaper(&s.wallpaper) {
        s.wallpaper = "grid".into(); // valores antigos ("waves", "aurora", "dark"…) viram o padrão
    }
    if !s.lock_wallpaper.is_empty() && !valid_wallpaper(&s.lock_wallpaper) {
        s.lock_wallpaper.clear();
    }
    if s.theme == "auto" {
        s.theme = "light".into();
    }
    if !tema_valido(&s.theme) {
        return Err("Tema inválido.".into());
    }
    if !s.accent.is_empty() && !is_hex(&s.accent) {
        return Err("Cor de destaque inválida (use #RRGGBB).".into());
    }
    if !s.desktop_color.is_empty() && !is_hex(&s.desktop_color) {
        return Err("Cor do fundo inválida (use #RRGGBB).".into());
    }
    s.weather_city = s.weather_city.chars().filter(|c| !c.is_control()).take(80).collect::<String>().trim().to_string();
    s.call_stun = s.call_stun.trim().to_string();
    if !s.call_stun.is_empty() && !valid_stun(&s.call_stun) {
        return Err("Servidor STUN inválido: use stun:endereço:porta (ex.: stun:stun.exemplo.org:3478).".into());
    }
    if !["bottom", "left", "right"].contains(&s.dock_position.as_str()) {
        s.dock_position = "bottom".into();
    }
    dock_look(&mut s);
    if !["", "hoje", "controles", "arquivos", "copiados", "calculadora"].contains(&s.albion_tab.as_str()) {
        s.albion_tab.clear();
    }
    if !(30..=86_400).contains(&s.hibernate_secs) {
        return Err("Tempo de hibernação deve ficar entre 30s e 24h.".into());
    }
    if !crate::busca::valido(&s.search_engine) {
        return Err("Buscador desconhecido.".into());
    }
    if !(s.ai_endpoint.starts_with("http://") || s.ai_endpoint.starts_with("https://")) {
        return Err("Endpoint de IA deve começar com http:// ou https://".into());
    }
    let tmp = path(&app)?.with_extension("tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(&s).map_err(es)?).map_err(es)?;
    std::fs::rename(tmp, path(&app)?).map_err(es)?;
    crate::busca::definir(&s.search_engine);
    if patch.get("global_shortcut").is_some() {
        crate::atalho::aplicar(&app, s.global_shortcut)?; // preferência salva; o erro diz se outro app já usa a combinação
    }
    Ok(s)
}

#[cfg(test)]
mod tests {
    #[test]
    fn cores_hex() {
        assert!(super::is_hex("#1a2B3c"));
        assert!(!super::is_hex("#12345"));
        assert!(!super::is_hex("red"));
        assert!(!super::is_hex("#12345g"));
    }

    #[test]
    fn papeis_de_parede() {
        assert!(super::valid_wallpaper("brumas") && super::valid_wallpaper("grid"));
        assert!(!super::valid_wallpaper("aurora") && !super::valid_wallpaper("../x"));
    }

    #[test]
    fn visual_da_dock() {
        let mut s = super::Settings::default();
        assert_eq!((s.dock_icons.as_str(), s.dock_bar.as_str(), s.dock_size.as_str()), ("plain", "solid", "medium"));
        s.dock_icons = "tiles".into();
        s.dock_bar = "translucent".into();
        s.dock_size = "large".into();
        super::dock_look(&mut s);
        assert_eq!((s.dock_icons.as_str(), s.dock_bar.as_str(), s.dock_size.as_str()), ("tiles", "translucent", "large"));
        s.dock_icons = "<script>".into();
        s.dock_bar = "glass".into();
        s.dock_size = "".into();
        super::dock_look(&mut s);
        assert_eq!((s.dock_icons.as_str(), s.dock_bar.as_str(), s.dock_size.as_str()), ("plain", "solid", "medium"));
        // settings.json antigo, sem os campos novos: entra com o padrão
        let old: super::Settings = serde_json::from_str(r#"{"theme":"dark"}"#).unwrap();
        assert_eq!(old.dock_icons, "plain");
        assert!(old.albion_hover && !old.albion_date);
    }

    #[test]
    fn barras_escuras() {
        assert!(!super::Settings::default().bars_dark);
        let old: super::Settings = serde_json::from_str(r#"{"theme":"light"}"#).unwrap();
        assert!(!old.bars_dark);
        // o settings_set mescla o pedido no JSON atual e relê: a opção sobrevive à volta
        let mut v = serde_json::to_value(super::Settings::default()).unwrap();
        v["bars_dark"] = serde_json::Value::Bool(true);
        let s: super::Settings = serde_json::from_value(v).unwrap();
        assert!(s.bars_dark && s.theme == "light");
    }

    #[test]
    fn tema_hibrido() {
        assert!(super::tema_valido("hybrid") && super::tema_valido("light") && super::tema_valido("dark"));
        assert!(!super::tema_valido("auto"), "o Automático saiu (decisão #191)");
        assert!(!super::tema_valido("Hybrid") && !super::tema_valido("") && !super::tema_valido("sepia"));
        let s: super::Settings = serde_json::from_str(r#"{"theme":"hybrid"}"#).unwrap();
        assert_eq!(s.theme, "hybrid");
    }

    #[test]
    fn stun() {
        assert!(super::valid_stun("stun:stun.exemplo.org:3478") && super::valid_stun("stun:10.0.0.2"));
        assert!(!super::valid_stun("turn:x:1") && !super::valid_stun("stun:a b") && !super::valid_stun("stun:x:99999"));
    }
}
