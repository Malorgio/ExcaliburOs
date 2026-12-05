//! Motor do Escritório: um processo por janela, aberto só com o app. Uma linha JSON entra, uma linha JSON sai.
//! Uso: excalibur-escritorio planilha|documento|apresentacao
mod apresentacao;
mod documento;
mod funcoes_pt;
mod grafico;
mod planilha;
use serde_json::{Value as Json, json};
use std::io::{BufRead, Write};

enum App {
    Planilha(Box<planilha::Planilha>),
    Documento(Box<documento::Documento>),
    Apresentacao(Box<apresentacao::Apresentacao>),
}

impl App {
    fn chamar(&mut self, m: &str, p: &Json) -> Result<Json, String> {
        match self {
            App::Planilha(s) => s.chamar(m, p),
            App::Documento(s) => s.chamar(m, p),
            App::Apresentacao(s) => s.chamar(m, p),
        }
    }
}

fn main() {
    let mut app = match std::env::args().nth(1).as_deref() {
        Some("planilha") => App::Planilha(Box::new(planilha::Planilha::nova())),
        Some("documento") => App::Documento(Box::new(documento::Documento::novo())),
        Some("apresentacao") => App::Apresentacao(Box::new(apresentacao::Apresentacao::nova())),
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
