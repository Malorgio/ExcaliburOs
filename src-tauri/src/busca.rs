//! Buscador da Avalon (decisão #234): DuckDuckGo por padrão, trocável em Ajustes › Geral › Navegador.
//! As sugestões enquanto se digita vão só para o buscador escolhido; os que não têm esse serviço ficam sem sugestões
//! (nunca caem em outro, para o texto não ir a quem a pessoa não escolheu).

use std::sync::atomic::{AtomicUsize, Ordering};

pub struct Buscador {
    pub id: &'static str,
    /// página inicial, aberta numa aba sem endereço
    pub inicio: &'static str,
    /// a pesquisa codificada entra no fim
    pub busca: &'static str,
    /// endereço que responde `["texto", ["sugestão", …]]`
    pub sugestoes: Option<&'static str>,
}

const fn b(id: &'static str, inicio: &'static str, busca: &'static str, sugestoes: Option<&'static str>) -> Buscador {
    Buscador { id, inicio, busca, sugestoes }
}

/// O primeiro é o padrão. Os nomes ficam em `src/js/navigation/buscadores.js` (o teste JS confere os ids).
pub const LISTA: [Buscador; 8] = [
    b("duckduckgo", "https://duckduckgo.com/", "https://duckduckgo.com/?q=", Some("https://duckduckgo.com/ac/?type=list&q=")),
    b("google", "https://www.google.com/", "https://www.google.com/search?q=", Some("https://suggestqueries.google.com/complete/search?client=firefox&ie=utf-8&oe=utf-8&q=")),
    b("bing", "https://www.bing.com/", "https://www.bing.com/search?q=", None),
    b("brave", "https://search.brave.com/", "https://search.brave.com/search?q=", Some("https://search.brave.com/api/suggest?q=")),
    b("ecosia", "https://www.ecosia.org/", "https://www.ecosia.org/search?q=", Some("https://ac.ecosia.org/?type=list&q=")),
    b("startpage", "https://www.startpage.com/", "https://www.startpage.com/sp/search?query=", None),
    b("qwant", "https://www.qwant.com/", "https://www.qwant.com/?q=", None),
    b("yahoo", "https://search.yahoo.com/", "https://search.yahoo.com/search?p=", Some("https://search.yahoo.com/sugg/ff?output=fxjson&command=")),
];

static ATUAL: AtomicUsize = AtomicUsize::new(0);

pub fn valido(id: &str) -> bool {
    LISTA.iter().any(|x| x.id == id)
}

/// Passa a valer na hora, para as próximas pesquisas. Id desconhecido volta ao padrão.
pub fn definir(id: &str) {
    ATUAL.store(LISTA.iter().position(|x| x.id == id).unwrap_or(0), Ordering::Relaxed);
}

pub fn atual() -> &'static Buscador {
    &LISTA[ATUAL.load(Ordering::Relaxed).min(LISTA.len() - 1)]
}

pub fn codificar(t: &str) -> String {
    url::form_urlencoded::byte_serialize(t.trim().as_bytes()).collect()
}

pub fn url_de(b: &Buscador, texto: &str) -> String {
    format!("{}{}", b.busca, codificar(texto))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enderecos_validos_e_texto_codificado() {
        for x in &LISTA {
            let u = url::Url::parse(&url_de(x, "pão & café #1")).unwrap();
            assert_eq!(u.scheme(), "https", "{}", x.id);
            assert!(u.query_pairs().any(|(_, v)| v == "pão & café #1"), "{}: {u}", x.id);
            assert!(u.fragment().is_none(), "{}", x.id);
            assert!(x.sugestoes.map_or(true, |s| s.starts_with("https://") && s.ends_with('=')), "{}", x.id);
        }
        assert!(valido("google") && !valido("altavista"));
        assert_eq!(LISTA[0].id, "duckduckgo");
    }
}
