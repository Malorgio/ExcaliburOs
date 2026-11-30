//! Previsão do tempo da Avalon (Open-Meteo, sem chave e sem conta).
//! Privacidade: nada é buscado até o usuário digitar uma cidade; só o nome da cidade e as coordenadas
//! dela saem do computador (nunca o IP para geolocalização). Respeita o Tor se estiver ligado.
//! Resultado guardado em memória por 30 minutos.

use crate::state::AppState;
use once_cell::sync::Lazy;
use serde::Serialize;
use serde_json::Value;
use std::sync::atomic::Ordering;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::State;

#[derive(Serialize, Clone, Debug)]
pub struct Day {
    pub date: String,
    pub max: f64,
    pub min: f64,
    pub code: i64,
    pub desc: String,
    pub icon: String,
    pub rain: f64,
}

#[derive(Serialize, Clone, Debug)]
pub struct Weather {
    pub place: String,
    pub region: String,
    pub temp: f64,
    pub feels: f64,
    pub code: i64,
    pub desc: String,
    pub icon: String,
    pub wind: f64,
    pub humidity: f64,
    pub is_day: bool,
    pub days: Vec<Day>,
    pub fetched: u64,
}

static CACHE: Lazy<Mutex<Option<(String, Instant, Weather)>>> = Lazy::new(|| Mutex::new(None));
const TTL: Duration = Duration::from_secs(30 * 60);

/// Código WMO → (descrição em pt-BR, ícone: sol | parcial | nuvem | neblina | garoa | chuva | neve | trovoada).
pub fn describe(code: i64) -> (&'static str, &'static str) {
    match code {
        0 => ("Céu limpo", "sol"),
        1 => ("Predomínio de sol", "parcial"),
        2 => ("Parcialmente nublado", "parcial"),
        3 => ("Nublado", "nuvem"),
        45 | 48 => ("Neblina", "neblina"),
        51 | 53 | 55 | 56 | 57 => ("Garoa", "garoa"),
        61 | 63 | 66 => ("Chuva", "chuva"),
        65 | 67 => ("Chuva forte", "chuva"),
        71 | 73 | 75 | 77 | 85 | 86 => ("Neve", "neve"),
        80 | 81 => ("Pancadas de chuva", "chuva"),
        82 => ("Pancadas fortes", "chuva"),
        95 | 96 | 99 => ("Trovoadas", "trovoada"),
        _ => ("Tempo indefinido", "nuvem"),
    }
}

fn clean_city(c: &str) -> Result<String, String> {
    let c: String = c.chars().filter(|c| !c.is_control()).collect::<String>().trim().to_string();
    if c.is_empty() {
        return Err("Digite o nome da cidade.".into());
    }
    if c.chars().count() > 80 {
        return Err("Nome de cidade longo demais.".into());
    }
    Ok(c)
}

async fn get_json(state: &AppState, url: reqwest::Url) -> Result<Value, String> {
    let mut cb = reqwest::Client::builder().timeout(Duration::from_secs(15)).redirect(reqwest::redirect::Policy::none());
    if state.tor_on.load(Ordering::Relaxed) {
        cb = cb.proxy(reqwest::Proxy::all(crate::tor::SOCKS_REMOTE_DNS).map_err(|e| e.to_string())?);
    }
    let r = cb.build().map_err(|e| e.to_string())?.get(url).send().await.map_err(|_| "Sem conexão com o serviço de previsão (Open-Meteo).".to_string())?;
    if !r.status().is_success() {
        return Err(format!("O serviço de previsão respondeu {}.", r.status().as_u16()));
    }
    r.json::<Value>().await.map_err(|e| e.to_string())
}

/// Monta a previsão a partir do JSON do Open-Meteo (separado para testar sem rede).
pub fn parse(place: &str, region: &str, v: &Value) -> Result<Weather, String> {
    let cur = v.get("current").ok_or("Resposta sem o tempo atual.")?;
    let f = |o: &Value, k: &str| o.get(k).and_then(Value::as_f64).unwrap_or(0.0);
    let code = cur.get("weather_code").and_then(Value::as_i64).unwrap_or(-1);
    let (desc, icon) = describe(code);
    let d = v.get("daily").cloned().unwrap_or(Value::Null);
    let arr = |k: &str| d.get(k).and_then(Value::as_array).cloned().unwrap_or_default();
    let (dates, maxs, mins, codes, rains) = (arr("time"), arr("temperature_2m_max"), arr("temperature_2m_min"), arr("weather_code"), arr("precipitation_probability_max"));
    let days = dates
        .iter()
        .enumerate()
        .map(|(i, t)| {
            let c = codes.get(i).and_then(Value::as_i64).unwrap_or(-1);
            let (desc, icon) = describe(c);
            Day {
                date: t.as_str().unwrap_or_default().to_string(),
                max: maxs.get(i).and_then(Value::as_f64).unwrap_or(0.0),
                min: mins.get(i).and_then(Value::as_f64).unwrap_or(0.0),
                code: c,
                desc: desc.into(),
                icon: icon.into(),
                rain: rains.get(i).and_then(Value::as_f64).unwrap_or(0.0),
            }
        })
        .collect();
    Ok(Weather {
        place: place.into(),
        region: region.into(),
        temp: f(cur, "temperature_2m"),
        feels: f(cur, "apparent_temperature"),
        code,
        desc: desc.into(),
        icon: icon.into(),
        wind: f(cur, "wind_speed_10m"),
        humidity: f(cur, "relative_humidity_2m"),
        is_day: cur.get("is_day").and_then(Value::as_i64).unwrap_or(1) == 1,
        days,
        fetched: crate::state::now_secs(),
    })
}

/// Previsão para a cidade escolhida pelo usuário. `force` ignora o cache de 30 min.
#[tauri::command]
pub async fn weather_get(state: State<'_, AppState>, city: String, force: bool) -> Result<Weather, String> {
    let city = clean_city(&city)?;
    let key = city.to_lowercase();
    if !force {
        if let Ok(g) = CACHE.lock() {
            if let Some((k, at, w)) = g.as_ref() {
                if *k == key && at.elapsed() < TTL {
                    return Ok(w.clone());
                }
            }
        }
    }
    let mut geo = reqwest::Url::parse("https://geocoding-api.open-meteo.com/v1/search").map_err(|e| e.to_string())?;
    geo.query_pairs_mut().append_pair("name", &city).append_pair("count", "1").append_pair("language", "pt").append_pair("format", "json");
    let g = get_json(&state, geo).await?;
    let hit = g.get("results").and_then(Value::as_array).and_then(|a| a.first()).ok_or_else(|| format!("Cidade não encontrada: {city}."))?;
    let (lat, lon) = (hit.get("latitude").and_then(Value::as_f64).ok_or("Cidade sem coordenadas.")?, hit.get("longitude").and_then(Value::as_f64).ok_or("Cidade sem coordenadas.")?);
    let place = hit.get("name").and_then(Value::as_str).unwrap_or(&city).to_string();
    let region = [hit.get("admin1"), hit.get("country")].iter().filter_map(|v| v.and_then(Value::as_str)).collect::<Vec<_>>().join(", ");
    let mut fc = reqwest::Url::parse("https://api.open-meteo.com/v1/forecast").map_err(|e| e.to_string())?;
    fc.query_pairs_mut()
        .append_pair("latitude", &format!("{lat:.3}"))
        .append_pair("longitude", &format!("{lon:.3}"))
        .append_pair("current", "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day")
        .append_pair("daily", "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max")
        .append_pair("timezone", "auto")
        .append_pair("forecast_days", "5");
    let w = parse(&place, &region, &get_json(&state, fc).await?)?;
    if let Ok(mut c) = CACHE.lock() {
        *c = Some((key, Instant::now(), w.clone()));
    }
    Ok(w)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codigos_wmo() {
        assert_eq!(describe(0).1, "sol");
        assert_eq!(describe(63).0, "Chuva");
        assert_eq!(describe(95).1, "trovoada");
        assert_eq!(describe(1234).1, "nuvem");
    }

    #[test]
    fn le_resposta() {
        let v: Value = serde_json::from_str(r#"{"current":{"temperature_2m":24.3,"apparent_temperature":25.1,"relative_humidity_2m":70,"weather_code":2,"wind_speed_10m":9.5,"is_day":1},
            "daily":{"time":["2026-11-30","2026-12-01"],"temperature_2m_max":[28.1,26],"temperature_2m_min":[18,17.5],"weather_code":[2,61],"precipitation_probability_max":[10,80]}}"#).unwrap();
        let w = parse("São Paulo", "São Paulo, Brasil", &v).unwrap();
        assert_eq!(w.icon, "parcial");
        assert_eq!(w.days.len(), 2);
        assert_eq!(w.days[1].desc, "Chuva");
        assert!((w.temp - 24.3).abs() < 1e-9);
        assert!(clean_city("  ").is_err());
    }
}
