//! Modelo de dados da Bainha: cofres, itens por categoria, campos e histórico de senhas.
//!
//! Regra herdada do Cofre do Excalibur: a interface **nunca** recebe valores ocultos (senha, CVV, chave TOTP)
//! nas listagens nem no detalhe. Eles só saem do backend em `item_revelar` (ação explícita do usuário) ou
//! direto para a área de transferência. Ao salvar, campo oculto vazio = manter o valor atual.
//!
//! Compilado também sem serde (`--cfg puro`) para os testes do núcleo rodarem sem crates.

#[cfg(not(puro))]
use serde::{Deserialize, Serialize};

pub const LIMITE_HISTORICO: usize = 20;
pub const DIAS_NA_LIXEIRA: u64 = 30;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
#[cfg_attr(not(puro), derive(Serialize, Deserialize), serde(rename_all = "lowercase"))]
pub enum Categoria {
    #[default]
    Login,
    Senha,
    Nota,
    Cartao,
    Identidade,
    Banco,
    Api,
    Wifi,
    Licenca,
}

impl Categoria {
    #[cfg_attr(not(test), allow(dead_code))] // só os testes usam por enquanto
    pub fn todas() -> [Categoria; 9] {
        use Categoria::*;
        [Login, Senha, Nota, Cartao, Identidade, Banco, Api, Wifi, Licenca]
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
#[cfg_attr(not(puro), derive(Serialize, Deserialize), serde(rename_all = "lowercase"))]
pub enum TipoCampo {
    #[default]
    Texto,
    Oculto,
    Email,
    Url,
    Telefone,
    Data,
    MesAno,
    Totp,
    Numero,
}

impl TipoCampo {
    /// Campos cujo valor nunca vai para a interface sem pedido explícito.
    pub fn secreto(self) -> bool {
        matches!(self, TipoCampo::Oculto | TipoCampo::Totp)
    }
}

#[derive(Clone, Debug, PartialEq, Default)]
#[cfg_attr(not(puro), derive(Serialize, Deserialize), serde(default, rename_all = "camelCase"))]
pub struct Campo {
    pub id: String,
    pub rotulo: String,
    pub tipo: TipoCampo,
    pub valor: String,
    pub secao: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
#[cfg_attr(not(puro), derive(Serialize, Deserialize), serde(rename_all = "lowercase"))]
pub enum Estado {
    #[default]
    Ativo,
    Arquivado,
    Excluido,
}

#[derive(Clone, Debug, PartialEq, Default)]
#[cfg_attr(not(puro), derive(Serialize, Deserialize), serde(default, rename_all = "camelCase"))]
pub struct Historico {
    pub valor: String,
    pub ts: u64,
}

#[derive(Clone, Debug, PartialEq, Default)]
#[cfg_attr(not(puro), derive(Serialize, Deserialize), serde(default, rename_all = "camelCase"))]
pub struct Item {
    pub id: String,
    pub cofre: String,
    pub categoria: Categoria,
    pub titulo: String,
    pub campos: Vec<Campo>,
    pub urls: Vec<String>,
    pub notas: String,
    pub tags: Vec<String>,
    pub favorito: bool,
    pub estado: Estado,
    pub excluido_em: u64,
    pub criado: u64,
    pub alterado: u64,
    pub senha_alterada: u64,
    pub historico: Vec<Historico>,
}

#[derive(Clone, Debug, PartialEq, Default)]
#[cfg_attr(not(puro), derive(Serialize, Deserialize), serde(default, rename_all = "camelCase"))]
pub struct Cofre {
    pub id: String,
    pub nome: String,
    pub descricao: String,
    pub criado: u64,
}

#[derive(Clone, Debug, PartialEq, Default)]
#[cfg_attr(not(puro), derive(Serialize, Deserialize), serde(default, rename_all = "camelCase"))]
pub struct Dados {
    pub versao: u32,
    pub cofres: Vec<Cofre>,
    pub itens: Vec<Item>,
    /// Cofre oculto "Sistema": segredos nomeados que outros apps do Excalibur guardam (chave Nostr do Morse,
    /// senhas de app do Courier, tokens de Repositórios/Dropbox, chaves de API da Nova e da Fonte).
    /// Nunca aparece na interface da Bainha, não entra no CSV exportado e só é lido pelo Rust.
    pub segredos: std::collections::BTreeMap<String, String>,
}

// ---------- visões para a interface (sem segredos) ----------

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(not(puro), derive(Serialize), serde(rename_all = "camelCase"))]
pub struct Resumo {
    pub id: String,
    pub cofre: String,
    pub categoria: Categoria,
    pub titulo: String,
    pub subtitulo: String,
    pub url: String,
    pub tags: Vec<String>,
    pub favorito: bool,
    pub estado: Estado,
    pub alterado: u64,
    pub tem_totp: bool,
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(not(puro), derive(Serialize), serde(rename_all = "camelCase"))]
pub struct CampoPublico {
    pub id: String,
    pub rotulo: String,
    pub tipo: TipoCampo,
    /// Vazio quando o campo é secreto.
    pub valor: String,
    pub preenchido: bool,
    pub secao: String,
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(not(puro), derive(Serialize), serde(rename_all = "camelCase"))]
pub struct Detalhe {
    pub id: String,
    pub cofre: String,
    pub categoria: Categoria,
    pub titulo: String,
    pub campos: Vec<CampoPublico>,
    pub urls: Vec<String>,
    pub notas: String,
    pub tags: Vec<String>,
    pub favorito: bool,
    pub estado: Estado,
    pub criado: u64,
    pub alterado: u64,
    pub senha_alterada: u64,
    /// Só as datas; os valores antigos saem um a um por `item_revelar_historico`.
    pub historico: Vec<u64>,
}

fn campo(id: &str, rotulo: &str, tipo: TipoCampo) -> Campo {
    Campo { id: id.into(), rotulo: rotulo.into(), tipo, valor: String::new(), secao: String::new() }
}

/// Campos-padrão de cada categoria (o formulário "Novo item" começa com eles).
pub fn modelo(cat: Categoria) -> Vec<Campo> {
    use TipoCampo::*;
    match cat {
        Categoria::Login => vec![campo("usuario", "nome de usuário", Texto), campo("senha", "senha", Oculto)],
        Categoria::Senha => vec![campo("senha", "senha", Oculto)],
        Categoria::Nota => vec![],
        Categoria::Cartao => vec![
            campo("titular", "nome no cartão", Texto),
            campo("numero", "número", Oculto),
            campo("validade", "validade", MesAno),
            campo("cvv", "código de segurança", Oculto),
            campo("pin", "PIN", Oculto),
            campo("bandeira", "bandeira", Texto),
        ],
        Categoria::Identidade => vec![
            campo("nome", "nome completo", Texto),
            campo("nascimento", "data de nascimento", Data),
            campo("cpf", "CPF", Oculto),
            campo("rg", "RG", Oculto),
            campo("email", "e-mail", Email),
            campo("telefone", "telefone", Telefone),
            campo("endereco", "endereço", Texto),
        ],
        Categoria::Banco => vec![
            campo("banco", "banco", Texto),
            campo("agencia", "agência", Numero),
            campo("conta", "conta", Numero),
            campo("pix", "chave Pix", Texto),
            campo("senha", "senha", Oculto),
        ],
        Categoria::Api => vec![
            campo("usuario", "nome de usuário", Texto),
            campo("credencial", "credencial", Oculto),
            campo("servidor", "servidor", Url),
            campo("expira", "expira em", Data),
        ],
        Categoria::Wifi => vec![campo("rede", "nome da rede", Texto), campo("senha", "senha", Oculto), campo("seguranca", "segurança", Texto)],
        Categoria::Licenca => vec![
            campo("versao", "versão", Texto),
            campo("chave", "chave de licença", Oculto),
            campo("licenciado", "licenciado para", Texto),
            campo("email", "e-mail", Email),
            campo("compra", "data da compra", Data),
        ],
    }
}

impl Item {
    pub fn campo(&self, id: &str) -> Option<&Campo> {
        self.campos.iter().find(|c| c.id == id)
    }

    pub fn senha(&self) -> Option<&str> {
        self.campo("senha").map(|c| c.valor.as_str()).filter(|v| !v.is_empty())
    }

    pub fn totp(&self) -> Option<&str> {
        self.campos.iter().find(|c| c.tipo == TipoCampo::Totp && !c.valor.is_empty()).map(|c| c.valor.as_str())
    }

    pub fn subtitulo(&self) -> String {
        let v = |id: &str| self.campo(id).map(|c| c.valor.clone()).unwrap_or_default();
        match self.categoria {
            Categoria::Cartao => {
                let n: String = v("numero").chars().filter(|c| c.is_ascii_digit()).collect();
                if n.len() >= 4 {
                    format!("•••• {}", &n[n.len() - 4..])
                } else {
                    v("titular")
                }
            }
            Categoria::Identidade => v("nome"),
            Categoria::Banco => v("banco"),
            Categoria::Wifi => v("rede"),
            Categoria::Nota => self.notas.lines().next().unwrap_or("").chars().take(60).collect(),
            _ => self.campos.iter().find(|c| !c.tipo.secreto() && !c.valor.is_empty()).map(|c| c.valor.clone()).unwrap_or_default(),
        }
    }

    pub fn resumo(&self) -> Resumo {
        Resumo {
            id: self.id.clone(),
            cofre: self.cofre.clone(),
            categoria: self.categoria,
            titulo: self.titulo.clone(),
            subtitulo: self.subtitulo(),
            url: self.urls.first().cloned().unwrap_or_default(),
            tags: self.tags.clone(),
            favorito: self.favorito,
            estado: self.estado,
            alterado: self.alterado,
            tem_totp: self.totp().is_some(),
        }
    }

    pub fn detalhe(&self) -> Detalhe {
        Detalhe {
            id: self.id.clone(),
            cofre: self.cofre.clone(),
            categoria: self.categoria,
            titulo: self.titulo.clone(),
            campos: self
                .campos
                .iter()
                .map(|c| CampoPublico {
                    id: c.id.clone(),
                    rotulo: c.rotulo.clone(),
                    tipo: c.tipo,
                    valor: if c.tipo.secreto() { String::new() } else { c.valor.clone() },
                    preenchido: !c.valor.is_empty(),
                    secao: c.secao.clone(),
                })
                .collect(),
            urls: self.urls.clone(),
            notas: self.notas.clone(),
            tags: self.tags.clone(),
            favorito: self.favorito,
            estado: self.estado,
            criado: self.criado,
            alterado: self.alterado,
            senha_alterada: self.senha_alterada,
            historico: self.historico.iter().map(|h| h.ts).collect(),
        }
    }
}

fn normaliza_tags(tags: &[String]) -> Vec<String> {
    let mut v: Vec<String> = tags.iter().map(|t| t.trim().trim_start_matches('#').trim().to_string()).filter(|t| !t.is_empty()).collect();
    v.sort_by_key(|t| t.to_lowercase());
    v.dedup_by(|a, b| a.eq_ignore_ascii_case(b));
    v
}

/// Aplica uma edição vinda da interface sobre o item atual (ou cria um novo).
/// - campo secreto com valor vazio mantém o valor anterior de mesmo `id`;
/// - campo removido da lista é apagado;
/// - mudança da senha principal vai para o histórico (máx. 20) e atualiza `senha_alterada`;
/// - `id`, `criado`, `estado` e histórico nunca vêm da interface.
pub fn aplicar_edicao(atual: Option<&Item>, mut novo: Item, novo_id: &str, agora: u64) -> Result<Item, String> {
    novo.titulo = novo.titulo.trim().to_string();
    if novo.titulo.is_empty() {
        return Err("Dê um título ao item.".into());
    }
    if novo.cofre.is_empty() {
        return Err("Escolha um cofre.".into());
    }
    let mut ids = std::collections::HashSet::new();
    for (i, c) in novo.campos.iter_mut().enumerate() {
        if c.id.trim().is_empty() {
            c.id = format!("campo{}", i + 1);
        }
        if !ids.insert(c.id.clone()) {
            return Err(format!("Campo repetido: {}", c.rotulo));
        }
        if c.tipo == TipoCampo::Totp && !c.valor.trim().is_empty() {
            super::totp::parse(&c.valor)?;
            c.valor = c.valor.trim().to_string();
        }
        if let Some(a) = atual {
            if c.tipo.secreto() && c.valor.is_empty() {
                if let Some(ant) = a.campo(&c.id) {
                    c.valor = ant.valor.clone();
                }
            }
        }
    }
    novo.urls = novo.urls.iter().map(|u| u.trim().to_string()).filter(|u| !u.is_empty()).collect();
    novo.tags = normaliza_tags(&novo.tags);
    match atual {
        Some(a) => {
            novo.id = a.id.clone();
            novo.criado = a.criado;
            novo.estado = a.estado;
            novo.excluido_em = a.excluido_em;
            novo.historico = a.historico.clone();
            novo.senha_alterada = a.senha_alterada;
            let antes = a.senha().unwrap_or("");
            let mudou = antes != novo.senha().unwrap_or("");
            if !antes.is_empty() && mudou {
                novo.historico.insert(0, Historico { valor: antes.to_string(), ts: agora });
                novo.historico.truncate(LIMITE_HISTORICO);
            }
            if mudou {
                novo.senha_alterada = agora;
            }
        }
        None => {
            novo.id = novo_id.to_string();
            novo.criado = agora;
            novo.estado = Estado::Ativo;
            novo.excluido_em = 0;
            novo.historico = vec![];
            novo.senha_alterada = if novo.senha().is_some() { agora } else { 0 };
        }
    }
    novo.alterado = agora;
    Ok(novo)
}

/// Move entre Ativo / Arquivado / Excluído (lixeira de 30 dias).
pub fn mudar_estado(item: &mut Item, estado: Estado, agora: u64) {
    item.excluido_em = if estado == Estado::Excluido { agora } else { 0 };
    item.estado = estado;
    item.alterado = agora;
}

/// Apaga de vez o que está na lixeira há mais de 30 dias. Devolve quantos saíram.
pub fn limpar_lixeira(d: &mut Dados, agora: u64) -> usize {
    let antes = d.itens.len();
    d.itens.retain(|i| !(i.estado == Estado::Excluido && agora.saturating_sub(i.excluido_em) > DIAS_NA_LIXEIRA * 86_400));
    antes - d.itens.len()
}

/// Dados novos: um cofre "Pessoal".
pub fn dados_iniciais(id_cofre: &str, agora: u64) -> Dados {
    Dados {
        versao: 1,
        cofres: vec![Cofre { id: id_cofre.into(), nome: "Pessoal".into(), descricao: "Seu cofre particular.".into(), criado: agora }],
        itens: vec![],
        segredos: Default::default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn login(senha: &str) -> Item {
        let mut c = modelo(Categoria::Login);
        c[0].valor = "felipe".into();
        c[1].valor = senha.into();
        Item { cofre: "c1".into(), titulo: "Exemplo".into(), campos: c, urls: vec![" https://ex.com ".into(), "".into()], tags: vec!["#Trabalho".into(), "trabalho".into(), " ".into()], ..Default::default() }
    }

    #[test]
    fn criar_e_editar_mantem_segredo_e_historico() {
        let a = aplicar_edicao(None, login("velha-senha-1"), "i1", 100).unwrap();
        assert_eq!((a.id.as_str(), a.criado, a.senha_alterada), ("i1", 100, 100));
        assert_eq!(a.urls, vec!["https://ex.com"]);
        assert_eq!(a.tags, vec!["#Trabalho".trim_start_matches('#')]);

        // edição sem senha (vazio = manter)
        let b = aplicar_edicao(Some(&a), login(""), "x", 200).unwrap();
        assert_eq!(b.senha(), Some("velha-senha-1"));
        assert!(b.historico.is_empty());
        assert_eq!((b.id.as_str(), b.criado, b.senha_alterada, b.alterado), ("i1", 100, 100, 200));

        // troca de senha → histórico
        let c = aplicar_edicao(Some(&b), login("nova-senha-2"), "x", 300).unwrap();
        assert_eq!(c.senha(), Some("nova-senha-2"));
        assert_eq!(c.historico, vec![Historico { valor: "velha-senha-1".into(), ts: 300 }]);
        assert_eq!(c.senha_alterada, 300);
    }

    #[test]
    fn detalhe_e_resumo_nao_vazam_segredos() {
        let mut i = aplicar_edicao(None, login("s3gr3do!"), "i1", 1).unwrap();
        i.campos.push(Campo { id: "otp".into(), rotulo: "senha de uso único".into(), tipo: TipoCampo::Totp, valor: "JBSWY3DPEHPK3PXP".into(), secao: String::new() });
        let d = i.detalhe();
        let s = format!("{:?}{:?}", d, i.resumo());
        assert!(!s.contains("s3gr3do!") && !s.contains("JBSWY3DP"));
        assert!(d.campos.iter().filter(|c| c.tipo.secreto()).all(|c| c.preenchido && c.valor.is_empty()));
        assert!(i.resumo().tem_totp);
        assert_eq!(i.resumo().subtitulo, "felipe");
    }

    #[test]
    fn validacoes() {
        let mut x = login("a");
        x.titulo = "  ".into();
        assert!(aplicar_edicao(None, x, "i", 1).is_err());
        let mut y = login("a");
        y.campos.push(Campo { id: "otp".into(), tipo: TipoCampo::Totp, valor: "não é base32!".into(), ..Default::default() });
        assert!(aplicar_edicao(None, y, "i", 1).is_err());
        let mut z = login("a");
        z.campos.push(Campo { id: "usuario".into(), ..Default::default() });
        assert!(aplicar_edicao(None, z, "i", 1).is_err());
    }

    #[test]
    fn cartao_mostra_so_final() {
        let mut c = modelo(Categoria::Cartao);
        c[1].valor = "4111 1111 1111 1234".into();
        let i = Item { categoria: Categoria::Cartao, campos: c, ..Default::default() };
        assert_eq!(i.subtitulo(), "•••• 1234");
    }

    #[test]
    fn lixeira_de_30_dias() {
        let mut d = dados_iniciais("c1", 0);
        let mut a = aplicar_edicao(None, login("x"), "a", 0).unwrap();
        let b = aplicar_edicao(None, login("y"), "b", 0).unwrap();
        mudar_estado(&mut a, Estado::Excluido, 1000);
        d.itens = vec![a, b];
        assert_eq!(limpar_lixeira(&mut d, 1000 + 29 * 86_400), 0);
        assert_eq!(limpar_lixeira(&mut d, 1000 + 31 * 86_400), 1);
        assert_eq!(d.itens[0].id, "b");
    }

    #[test]
    fn todas_as_categorias_tem_modelo_sem_ids_repetidos() {
        for c in Categoria::todas() {
            let m = modelo(c);
            let mut ids: Vec<_> = m.iter().map(|x| x.id.clone()).collect();
            ids.sort();
            ids.dedup();
            assert_eq!(ids.len(), m.len());
        }
    }
}
