//! Motor do Escritório: um processo por janela, aberto só com o app. Uma linha JSON entra, uma linha JSON sai.
//! Uso: excalibur-escritorio planilha|documento|apresentacao
mod funcoes_pt;
mod grafico;
mod planilha;
use serde_json::{Value as Json, json};
use std::io::{BufRead, Write};

enum App {
    Planilha(Box<planilha::Planilha>),
    Documento(Box<wordcraft_engine::Session>),
    Apresentacao(Box<deckcraft_engine::Session>),
}

impl App {
    fn chamar(&mut self, m: &str, p: &Json) -> Result<Json, String> {
        match self {
            App::Planilha(s) => s.chamar(m, p),
            App::Documento(s) => s.run(m, p).map_err(|e| e.to_string()),
            App::Apresentacao(s) => s.execute(m, p).map_err(|e| e.to_string()),
        }
    }
}

fn main() {
    let mut app = match std::env::args().nth(1).as_deref() {
        Some("planilha") => App::Planilha(Box::new(planilha::Planilha::nova())),
        Some("documento") => App::Documento(Box::new(wordcraft_engine::Session::new(wordcraft_engine::doc::Document::new()))),
        Some("apresentacao") => App::Apresentacao(Box::default()),
        _ => {
            eprintln!("uso: excalibur-escritorio planilha|documento|apresentacao");
            std::process::exit(2);
        }
    };
    let mut saida = std::io::stdout().lock();
    for linha in std::io::stdin().lock().lines() {
        let Ok(linha) = linha else { break };
        let r = match serde_json::from_str::<Json>(&linha) {
            Ok(q) => match app.chamar(q["m"].as_str().unwrap_or(""), &q["p"]) {
                Ok(v) => json!({ "id": q["id"], "ok": v }),
                Err(e) => json!({ "id": q["id"], "erro": e }),
            },
            Err(e) => json!({ "id": null, "erro": e.to_string() }),
        };
        // o Excalibur fechou o cano: a janela acabou
        if writeln!(saida, "{r}").and_then(|()| saida.flush()).is_err() { break; }
    }
}
