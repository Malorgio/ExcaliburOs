//! Bloqueio de anúncios/rastreadores e limpeza de URLs (sem rede, sem telemetria).

use once_cell::sync::Lazy;
use std::collections::HashSet;
use url::Url;

/// Domínios bloqueados (e todos os seus subdomínios).
static BLOCKED_HOSTS: Lazy<HashSet<&'static str>> = Lazy::new(|| {
    [
        "doubleclick.net", "googlesyndication.com", "googleadservices.com",
        "google-analytics.com", "googletagmanager.com", "googletagservices.com",
        "adservice.google.com", "facebook.net", "connect.facebook.net",
        "analytics.twitter.com", "ads-twitter.com", "ads.linkedin.com",
        "px.ads.linkedin.com", "snap.licdn.com", "bat.bing.com", "clarity.ms",
        "hotjar.com", "static.hotjar.com", "mixpanel.com", "segment.io",
        "segment.com", "amplitude.com", "fullstory.com", "mouseflow.com",
        "crazyegg.com", "optimizely.com", "criteo.com", "criteo.net",
        "taboola.com", "outbrain.com", "scorecardresearch.com", "quantserve.com",
        "adnxs.com", "rubiconproject.com", "pubmatic.com", "openx.net",
        "adsrvr.org", "amazon-adsystem.com", "moatads.com", "chartbeat.com",
        "newrelic.com", "nr-data.net", "sentry.io", "branch.io", "appsflyer.com",
        "adjust.com", "tiktok-analytics.com", "analytics.tiktok.com",
        "ads.yahoo.com", "pixel.facebook.com", "ads.pinterest.com",
        "trk.pinterest.com", "hs-analytics.net", "hubspot.com", "marketo.net",
        "pardot.com", "mktoresp.com", "yandex.ru", "mc.yandex.ru",
    ]
    .into_iter()
    .collect()
});

/// Parâmetros de rastreamento removidos das URLs.
const TRACKING_PARAMS: &[&str] = &[
    "fbclid", "gclid", "gclsrc", "dclid", "msclkid", "yclid", "twclid",
    "igshid", "mc_cid", "mc_eid", "_hsenc", "_hsmi", "mkt_tok", "ref_src",
    "wickedid", "oly_enc_id", "oly_anon_id", "vero_id", "s_cid",
];

pub fn is_blocked_host(host: &str) -> bool {
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    let mut candidate = host.as_str();
    loop {
        if BLOCKED_HOSTS.contains(candidate) {
            return true;
        }
        match candidate.find('.') {
            Some(i) => candidate = &candidate[i + 1..],
            None => return false,
        }
    }
}

pub fn is_blocked_url(url: &Url) -> bool {
    url.host_str().map(is_blocked_host).unwrap_or(false)
}

fn is_tracking_param(key: &str) -> bool {
    let k = key.to_ascii_lowercase();
    k.starts_with("utm_") || TRACKING_PARAMS.contains(&k.as_str())
}

/// Remove `utm_*`, `fbclid`, `gclid` etc. Retorna `Some(nova)` se algo mudou.
pub fn clean_url(url: &Url) -> Option<Url> {
    if !url.query_pairs().any(|(k, _)| is_tracking_param(&k)) {
        return None;
    }
    let kept: Vec<(String, String)> = url
        .query_pairs()
        .filter(|(k, _)| !is_tracking_param(k))
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    let mut cleaned = url.clone();
    if kept.is_empty() {
        cleaned.set_query(None);
    } else {
        cleaned.query_pairs_mut().clear().extend_pairs(kept);
    }
    Some(cleaned)
}

/// Converte o texto da barra unificada em URL (busca DuckDuckGo se não for URL).
pub fn resolve_input(input: &str) -> String {
    let t = input.trim();
    if t.is_empty() {
        return "excalibur://home".into();
    }
    if t.starts_with("excalibur://") {
        return t.to_string();
    }
    if let Ok(u) = Url::parse(t) {
        if matches!(u.scheme(), "http" | "https" | "file" | "about") {
            return t.to_string();
        }
    }
    let looks_like_host = !t.contains(' ')
        && t.contains('.')
        && t.split('.').next_back().map(|s| s.len() >= 2).unwrap_or(false);
    if looks_like_host || t.starts_with("localhost") {
        return format!("https://{t}");
    }
    let enc: String = url::form_urlencoded::byte_serialize(t.as_bytes()).collect();
    format!("https://duckduckgo.com/?q={enc}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_subdomains() {
        assert!(is_blocked_host("stats.doubleclick.net"));
        assert!(!is_blocked_host("example.com"));
    }

    #[test]
    fn cleans_params() {
        let u = Url::parse("https://a.com/p?id=1&utm_source=x&fbclid=2").unwrap();
        assert_eq!(clean_url(&u).unwrap().as_str(), "https://a.com/p?id=1");
    }

    #[test]
    fn resolves_search() {
        assert_eq!(resolve_input("rust lang"), "https://duckduckgo.com/?q=rust+lang");
        assert_eq!(resolve_input("example.com"), "https://example.com");
    }
}
