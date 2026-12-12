//! Elo › Espelho, gestão do celular (decisão #215): lixeira no próprio celular, instalar/desinstalar/guardar apps e
//! desligar um aparelho do Wi‑Fi. Ideias do AndroidFileSync (GPL, só ideias; #213), escritas do zero.
//!
//! Apagar nunca apaga: move para `/sdcard/.ExcaliburLixeira/<id>/item/`, com o caminho de origem em `<id>/origem`.
//! Só "Esvaziar" e "Apagar de vez" removem, e só dentro dessa pasta, por um id que é feito de números.

use crate::elo_android::{aspas, caminho_ok, existentes, livre, nome_do_pacote, nome_livre, pacote_ok, rodar, serie_ok, shell};
use serde::Serialize;

const LIXEIRA: &str = "/sdcard/.ExcaliburLixeira";

// ------------------------------------------------------------------ partes puras

/// O que pode ir para a lixeira: algo dentro do armazenamento, menos a raiz, a pasta Android (dados dos apps) e
/// qualquer coisa oculta (a própria lixeira inclusive). O armazenamento não diferencia maiúsculas de minúsculas.
pub fn apagavel(c: &str) -> bool {
    if !caminho_ok(c) {
        return false;
    }
    let Some(resto) = ["/sdcard/", "/storage/emulated/0/", "/storage/self/primary/"].iter().find_map(|r| c.strip_prefix(r)) else { return false };
    let partes: Vec<&str> = resto.split('/').collect();
    partes.iter().all(|p| !p.is_empty() && !p.starts_with('.')) && !partes[0].eq_ignore_ascii_case("android")
}

/// Id de um item da lixeira: o instante em milissegundos. Só números, porque vira parte de um `rm -rf`.
pub fn id_ok(s: &str) -> bool {
    (12..=16).contains(&s.len()) && s.chars().all(|c| c.is_ascii_digit())
}

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Apagado {
    pub id: String,
    pub nome: String,
    /// Pasta de onde saiu.
    pub de: String,
    pub pasta: bool,
    pub tamanho: u64,
    /// Quando foi apagado (segundos).
    pub data: u64,
}

/// Linhas `id|tipo|tamanho|origem`; os mais recentes primeiro.
pub fn ler_lixeira(s: &str) -> Vec<Apagado> {
    let mut v: Vec<Apagado> = s
        .lines()
        .filter_map(|l| {
            let mut it = l.splitn(4, '|');
            let id = it.next().filter(|i| id_ok(i))?.to_string();
            let pasta = it.next()? == "directory";
            let tamanho = it.next()?.parse().ok()?;
            let (de, nome) = it.next().filter(|o| apagavel(o))?.rsplit_once('/')?;
            Some(Apagado { data: id.parse::<u64>().ok()? / 1000, id, nome: nome.into(), de: de.into(), pasta, tamanho })
        })
        .collect();
    v.sort_by(|a, b| b.id.cmp(&a.id));
    v
}

/// Saída do `pm path`: os .apk do app (o principal e as partes).
pub fn ler_apks(s: &str) -> Vec<String> {
    s.lines()
        .filter_map(|l| l.trim().strip_prefix("package:"))
        .filter(|p| p.starts_with('/') && p.ends_with(".apk") && !p.split('/').any(|x| x == ".."))
        .map(str::to_string)
        .collect()
}

/// `versionName=` do `dumpsys package`, só com o que cabe num nome de arquivo.
pub fn ler_versao(s: &str) -> String {
    let v = s.lines().find_map(|l| l.trim().strip_prefix("versionName=")).unwrap_or("");
    v.chars().filter(|c| c.is_ascii_alphanumeric() || ".-_".contains(*c)).take(40).collect::<String>().trim_matches('.').to_string()
}

/// Os erros do instalador do Android, em português.
pub fn traduzir_pacote(e: &str) -> String {
    let casos = [
        ("UPDATE_INCOMPATIBLE", "Já existe esse app no celular com outra assinatura. Desinstale o atual antes (os dados dele se perdem)."),
        ("VERSION_DOWNGRADE", "O celular já tem uma versão mais nova desse app."),
        ("INSUFFICIENT_STORAGE", "Falta espaço no celular."),
        ("OLDER_SDK", "Esse app precisa de um Android mais novo."),
        ("NO_MATCHING_ABIS", "Esse app não foi feito para o processador deste celular."),
        ("MISSING_SPLIT", "Esse .apk é só uma parte do app. Use a pasta completa (base.apk com os arquivos split_)."),
        ("USER_RESTRICTED", "O celular recusou. Em alguns modelos é preciso ativar “Instalar via USB” nas Opções do desenvolvedor."),
        ("INSTALL_FAILED_ABORTED", "A instalação foi recusada no celular."),
        ("VERIFICATION_FAILURE", "O Play Protect do celular barrou esse app."),
        ("INSTALL_PARSE_FAILED", "O arquivo não é um app do Android válido."),
        ("DELETE_FAILED_DEVICE_POLICY_MANAGER", "Esse app administra o celular. Tire essa permissão nas Configurações antes de desinstalar."),
    ];
    casos.iter().find(|(k, _)| e.contains(k)).map(|(_, t)| t.to_string()).unwrap_or_else(|| e.to_string())
}

// ------------------------------------------------------------------ lixeira

/// Move um arquivo ou pasta para a lixeira do celular. Devolve o id, para desfazer.
#[tauri::command]
pub async fn elo_android_apagar(serie: String, caminho: String) -> Result<String, String> {
    if !apagavel(&caminho) {
        return Err("Esse item não pode ir para a lixeira.".into());
    }
    let id = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|e| e.to_string())?.as_millis().to_string();
    let cmd = format!(
        "O={}; T={LIXEIRA}; I=$T/{id}; [ -e \"$O\" ] || {{ echo 'O item não está mais no celular.' >&2; exit 3; }}; \
         mkdir -p $T && mkdir $I && mkdir $I/item && : > $T/.nomedia && printf '%s' \"$O\" > $I/origem && mv \"$O\" $I/item/ || \
         {{ rmdir $I/item && rm -f $I/origem && rmdir $I; echo 'O celular não deixou mover o item para a lixeira.' >&2; exit 4; }}",
        aspas(&caminho)
    );
    shell(&serie, &cmd, 120).await.map(|_| id)
}

#[tauri::command]
pub async fn elo_android_lixeira(serie: String) -> Result<Vec<Apagado>, String> {
    let cmd = format!("for d in {LIXEIRA}/*; do [ -f \"$d/origem\" ] || continue; printf '%s|%s|%s\\n' \"${{d##*/}}\" \"$(stat -c '%F|%s' \"$d\"/item/* 2>/dev/null)\" \"$(cat \"$d/origem\")\"; done; true");
    Ok(ler_lixeira(&shell(&serie, &cmd, 30).await?))
}

/// Devolve o item à pasta de origem (recriada se sumiu), sem sobrescrever. Devolve o caminho final.
#[tauri::command]
pub async fn elo_android_restaurar(serie: String, id: String) -> Result<String, String> {
    if !id_ok(&id) {
        return Err("Item inválido.".into());
    }
    let origem = shell(&serie, &format!("cat {LIXEIRA}/{id}/origem"), 10).await?;
    if !apagavel(&origem) {
        return Err("O caminho de origem desse item não é válido.".into());
    }
    let (pasta, nome) = origem.rsplit_once('/').ok_or("Item inválido.")?;
    let destino = format!("{pasta}/{}", nome_livre(nome, &existentes(&serie, pasta).await?));
    let cmd = format!(
        "D={}; I={LIXEIRA}/{id}; mkdir -p {} && [ ! -e \"$D\" ] && mv $I/item/* \"$D\" || {{ echo 'O celular não deixou restaurar o item.' >&2; exit 4; }}; rmdir $I/item && rm -f $I/origem && rmdir $I; true",
        aspas(&destino),
        aspas(pasta)
    );
    shell(&serie, &cmd, 120).await.map(|_| destino)
}

/// Apaga de vez um item (`id`) ou a lixeira inteira. A interface confirma antes.
#[tauri::command]
pub async fn elo_android_esvaziar(serie: String, id: Option<String>) -> Result<(), String> {
    let alvo = match id {
        Some(i) if id_ok(&i) => format!("{LIXEIRA}/{i}"),
        Some(_) => return Err("Item inválido.".into()),
        None => LIXEIRA.to_string(),
    };
    shell(&serie, &format!("rm -rf {alvo}"), 120).await.map(|_| ())
}

// ------------------------------------------------------------------ apps

/// Instala (ou atualiza, mantendo os dados) um .apk do Mac. Se for o `base.apk` de uma cópia em partes, instala todas.
#[tauri::command]
pub async fn elo_android_instalar_apk(serie: String, arquivo: String) -> Result<(), String> {
    if !serie_ok(&serie) {
        return Err("Aparelho inválido.".into());
    }
    let apk = crate::files::scoped(&arquivo)?;
    if !apk.is_file() || !apk.extension().is_some_and(|e| e.eq_ignore_ascii_case("apk")) {
        return Err("Escolha um arquivo .apk.".into());
    }
    let mut arqs = vec![apk.to_string_lossy().into_owned()];
    if apk.file_name().is_some_and(|n| n == "base.apk") {
        let irmaos = apk.parent().and_then(|p| std::fs::read_dir(p).ok()).into_iter().flatten().flatten();
        let mut partes: Vec<String> = irmaos.filter(|e| e.file_name().to_str().is_some_and(|n| n.starts_with("split_") && n.ends_with(".apk")) && e.file_type().is_ok_and(|t| t.is_file())).map(|e| e.path().to_string_lossy().into_owned()).collect();
        partes.sort();
        arqs.append(&mut partes);
    }
    let mut args = vec!["-s", serie.as_str(), if arqs.len() > 1 { "install-multiple" } else { "install" }, "-r"];
    args.extend(arqs.iter().map(String::as_str));
    rodar(&args, 600).await.map(|_| ()).map_err(|e| traduzir_pacote(&e))
}

/// Desinstala um app instalado pelo usuário, com os dados dele. A interface confirma antes.
#[tauri::command]
pub async fn elo_android_desinstalar(serie: String, pacote: String) -> Result<(), String> {
    if !pacote_ok(&pacote) {
        return Err("App inválido.".into());
    }
    let alvo = format!("package:{pacote}");
    if !shell(&serie, "pm list packages -3", 20).await?.lines().any(|l| l.trim() == alvo) {
        return Err("Só dá para desinstalar apps que você instalou (esse é do sistema).".into());
    }
    rodar(&["-s", &serie, "uninstall", &pacote], 120).await.map(|_| ()).map_err(|e| traduzir_pacote(&e))
}

/// Copia o instalador do app para Transferências/Elo/Apps (um .apk, ou uma pasta se ele vier em partes). O Android não
/// deixa copiar os dados do app. Devolve o caminho no Mac.
#[tauri::command]
pub async fn elo_android_guardar_app(serie: String, pacote: String) -> Result<String, String> {
    if !pacote_ok(&pacote) {
        return Err("App inválido.".into());
    }
    let apks = ler_apks(&shell(&serie, &format!("pm path {pacote}"), 20).await?);
    if apks.is_empty() {
        return Err("O celular não mostrou o instalador desse app.".into());
    }
    let versao = ler_versao(&shell(&serie, &format!("dumpsys package {pacote}"), 20).await.unwrap_or_default());
    let nome = format!("{} {versao}", nome_do_pacote(&pacote)).trim().to_string();
    let raiz = crate::files::scoped("~/Downloads")?.join("Elo").join("Apps");
    std::fs::create_dir_all(&raiz).map_err(|e| e.to_string())?;
    if let [unico] = apks.as_slice() {
        let d = livre(&raiz, &format!("{nome}.apk"));
        let t = d.to_string_lossy().into_owned();
        if let Err(e) = rodar(&["-s", &serie, "pull", unico, &t], 600).await {
            let _ = std::fs::remove_file(&d);
            return Err(e);
        }
        return Ok(t);
    }
    let pasta = (1..1000).map(|i| raiz.join(if i == 1 { nome.clone() } else { format!("{nome} ({i})") })).find(|p| !p.exists()).ok_or("Muitas cópias desse app.")?;
    std::fs::create_dir(&pasta).map_err(|e| e.to_string())?;
    for a in &apks {
        let d = pasta.join(a.rsplit('/').next().unwrap_or("app.apk"));
        if let Err(e) = rodar(&["-s", &serie, "pull", a, &d.to_string_lossy()], 600).await {
            let _ = std::fs::remove_dir_all(&pasta); // pasta criada agora, por esta chamada
            return Err(e);
        }
    }
    Ok(pasta.to_string_lossy().into_owned())
}

/// Desliga do Mac um celular conectado sem fio (continua pareado).
#[tauri::command]
pub async fn elo_android_desconectar(serie: String) -> Result<(), String> {
    if !serie_ok(&serie) {
        return Err("Aparelho inválido.".into());
    }
    rodar(&["disconnect", &serie], 10).await.map(|_| ())
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn o_que_pode_ir_para_a_lixeira() {
        assert!(apagavel("/sdcard/DCIM") && apagavel("/sdcard/Download/a b's.txt") && apagavel("/storage/emulated/0/x"));
        for c in ["/sdcard", "/sdcard/", "/sdcard//DCIM", "/sdcard/DCIM/", "/sdcard/Android", "/sdcard/android/data", "/sdcard/.ExcaliburLixeira", "/sdcard/./DCIM", "/sdcard/a/../b", "/storage/emulated/0", "/data/x", ""] {
            assert!(!apagavel(c), "{c}");
        }
        assert!(id_ok("1765500000000"));
        assert!(!id_ok("") && !id_ok("17655") && !id_ok("17655000000/.") && !id_ok("1765500000000;x") && !id_ok("*"));
    }

    #[test]
    fn lixeira() {
        let s = "1765500000000|regular file|12|/sdcard/nota.txt\n1765500009000|directory|4096|/sdcard/DCIM/a|b\nlixo\n1765500000001||/sdcard/vazio\n1765500000002|regular file|1|/data/x\n";
        let v = ler_lixeira(s);
        assert_eq!(v.len(), 2);
        assert_eq!((v[0].nome.as_str(), v[0].de.as_str(), v[0].pasta), ("a|b", "/sdcard/DCIM", true));
        assert_eq!(v[1], Apagado { id: "1765500000000".into(), nome: "nota.txt".into(), de: "/sdcard".into(), pasta: false, tamanho: 12, data: 1_765_500_000 });
    }

    #[test]
    fn pacotes() {
        assert_eq!(ler_apks("package:/data/app/~~x==/com.a-1/base.apk\npackage:/data/app/~~x==/com.a-1/split_config.pt.apk\npackage:/a/../b.apk\nx\n").len(), 2);
        assert_eq!(ler_versao("  Packages:\n    versionName=2.24.1/beta 3\n    versionName=1\n"), "2.24.1beta3");
        assert_eq!(ler_versao("nada"), "");
        assert!(traduzir_pacote("adb: failed to install x.apk: Failure [INSTALL_FAILED_VERSION_DOWNGRADE: …]").contains("mais nova"));
        assert_eq!(traduzir_pacote("outro"), "outro");
    }

    /// Contra um Android de verdade (emulador ou celular em EXC_SERIE): lixeira de ida e volta e o ciclo de um app.
    /// `EXC_SERIE=emulator-5554 EXC_APK=~/…/Elo.apk cargo test celular_real -- --ignored --nocapture`
    /// Desinstala o app do Elo do aparelho e o reinstala: use o emulador.
    #[test]
    #[ignore]
    fn celular_real() {
        let s = || std::env::var("EXC_SERIE").expect("EXC_SERIE");
        tokio::runtime::Runtime::new().expect("rt").block_on(async {
            let base = "/sdcard/Download/Teste d'Elo";
            shell(&s(), &format!("mkdir -p {0}/sub && echo oi > {0}/sub/f.txt && echo a > {1}", aspas(base), aspas(&format!("{base}/Ação $(x).txt"))), 10).await.expect("preparar");
            // arquivo: vai, aparece na lixeira, volta sem sobrescrever o que nasceu no lugar
            let arq = format!("{base}/Ação $(x).txt");
            let id = elo_android_apagar(s(), arq.clone()).await.expect("apagar");
            assert!(!existentes(&s(), base).await.expect("ls").contains(&"Ação $(x).txt".to_string()));
            let l = elo_android_lixeira(s()).await.expect("lixeira");
            let it = l.iter().find(|i| i.id == id).expect("na lixeira");
            assert_eq!((it.nome.as_str(), it.de.as_str(), it.tamanho), ("Ação $(x).txt", base, 2));
            shell(&s(), &format!("echo novo > {}", aspas(&arq)), 10).await.expect("ocupar");
            assert_eq!(elo_android_restaurar(s(), id.clone()).await.expect("restaurar"), format!("{base}/Ação $(x) (2).txt"));
            assert_eq!(shell(&s(), &format!("cat {}", aspas(&arq)), 10).await.expect("cat"), "novo\n");
            assert!(elo_android_restaurar(s(), id).await.is_err());
            // pasta inteira: vai, a origem some, volta com o conteúdo
            let id = elo_android_apagar(s(), base.into()).await.expect("apagar pasta");
            assert!(elo_android_apagar(s(), base.into()).await.is_err(), "apagou o que não existe");
            assert!(elo_android_lixeira(s()).await.expect("lixeira").iter().any(|i| i.id == id && i.pasta));
            assert_eq!(elo_android_restaurar(s(), id).await.expect("restaurar pasta"), base);
            assert_eq!(shell(&s(), &format!("cat {}/sub/f.txt", aspas(base)), 10).await.expect("cat"), "oi\n");
            // apagar de vez
            let id = elo_android_apagar(s(), base.into()).await.expect("apagar pasta");
            elo_android_esvaziar(s(), Some(id.clone())).await.expect("apagar de vez");
            assert!(!elo_android_lixeira(s()).await.expect("lixeira").iter().any(|i| i.id == id));
            // apps: instalar, guardar, desinstalar, instalar da cópia
            let apk = std::env::var("EXC_APK").expect("EXC_APK");
            elo_android_instalar_apk(s(), apk).await.expect("instalar");
            let copia = elo_android_guardar_app(s(), "org.excalibur.elo".into()).await.expect("guardar");
            elo_android_desinstalar(s(), "org.excalibur.elo".into()).await.expect("desinstalar");
            assert!(elo_android_desinstalar(s(), "org.excalibur.elo".into()).await.is_err());
            assert!(elo_android_desinstalar(s(), "com.android.settings".into()).await.is_err());
            elo_android_instalar_apk(s(), copia.clone()).await.expect("instalar da cópia");
            println!("cópia: {copia}");
            let ruim = std::path::Path::new(&copia).with_file_name("ruim.apk");
            std::fs::write(&ruim, "x").expect("ruim");
            println!("apk inválido: {}", elo_android_instalar_apk(s(), ruim.to_string_lossy().into_owned()).await.expect_err("aceitou lixo"));
            std::fs::remove_file(ruim).expect("rm");
            std::fs::remove_file(copia).expect("rm");
        });
    }
}
