//! Regras do xadrez (só `std`): posição, lances legais, xeque, mate, afogamento, roque, en passant, promoção,
//! FEN, SAN (ler e escrever) e empates (50 lances, repetição tripla, material insuficiente).
//! Próprio do Excalibur: o crate popular (`shakmaty`) é GPL-3.0 e não pode ser linkado (CLAUDE.md, código de terceiros).
//! Conferido por perft contra os números de referência (posição inicial e "Kiwipete").

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Cor {
    Brancas,
    Pretas,
}

impl Cor {
    pub fn outra(self) -> Cor {
        match self {
            Cor::Brancas => Cor::Pretas,
            Cor::Pretas => Cor::Brancas,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Tipo {
    Peao,
    Cavalo,
    Bispo,
    Torre,
    Dama,
    Rei,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Peca {
    pub cor: Cor,
    pub tipo: Tipo,
}

/// Lance: casas 0..64 (a1 = 0, h8 = 63) e promoção opcional.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Lance {
    pub de: u8,
    pub para: u8,
    pub promo: Option<Tipo>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Posicao {
    pub casas: [Option<Peca>; 64],
    pub vez: Cor,
    /// Direitos de roque: K, Q (brancas), k, q (pretas).
    pub roque: [bool; 4],
    pub en_passant: Option<u8>,
    pub meio_lances: u32,
    pub lance_n: u32,
}

pub const FEN_INICIAL: &str = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const fn col(s: u8) -> i8 {
    (s % 8) as i8
}
const fn lin(s: u8) -> i8 {
    (s / 8) as i8
}
fn casa(c: i8, l: i8) -> Option<u8> {
    ((0..8).contains(&c) && (0..8).contains(&l)).then(|| (l * 8 + c) as u8)
}
pub fn nome_casa(s: u8) -> String {
    format!("{}{}", (b'a' + s % 8) as char, s / 8 + 1)
}
pub fn ler_casa(t: &str) -> Option<u8> {
    let b = t.as_bytes();
    if b.len() != 2 || !(b'a'..=b'h').contains(&b[0]) || !(b'1'..=b'8').contains(&b[1]) {
        return None;
    }
    Some((b[1] - b'1') * 8 + (b[0] - b'a'))
}

const CAVALO: [(i8, i8); 8] = [(1, 2), (2, 1), (2, -1), (1, -2), (-1, -2), (-2, -1), (-2, 1), (-1, 2)];
const REI: [(i8, i8); 8] = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)];
const DIAG: [(i8, i8); 4] = [(1, 1), (1, -1), (-1, 1), (-1, -1)];
const RETAS: [(i8, i8); 4] = [(1, 0), (-1, 0), (0, 1), (0, -1)];

fn letra(t: Tipo) -> char {
    match t {
        Tipo::Peao => 'p',
        Tipo::Cavalo => 'n',
        Tipo::Bispo => 'b',
        Tipo::Torre => 'r',
        Tipo::Dama => 'q',
        Tipo::Rei => 'k',
    }
}
fn tipo_de(c: char) -> Option<Tipo> {
    Some(match c.to_ascii_lowercase() {
        'p' => Tipo::Peao,
        'n' => Tipo::Cavalo,
        'b' => Tipo::Bispo,
        'r' => Tipo::Torre,
        'q' => Tipo::Dama,
        'k' => Tipo::Rei,
        _ => return None,
    })
}

impl Lance {
    pub fn uci(&self) -> String {
        format!("{}{}{}", nome_casa(self.de), nome_casa(self.para), self.promo.map(letra).map(String::from).unwrap_or_default())
    }
}

impl Posicao {
    pub fn inicial() -> Posicao {
        // FEN fixo e válido
        Posicao::de_fen(FEN_INICIAL).unwrap_or(Posicao { casas: [None; 64], vez: Cor::Brancas, roque: [false; 4], en_passant: None, meio_lances: 0, lance_n: 1 })
    }

    pub fn de_fen(fen: &str) -> Result<Posicao, String> {
        let p: Vec<&str> = fen.split_whitespace().collect();
        if p.len() < 4 {
            return Err("FEN incompleto.".into());
        }
        let mut casas = [None; 64];
        let linhas: Vec<&str> = p[0].split('/').collect();
        if linhas.len() != 8 {
            return Err("FEN: o tabuleiro precisa de 8 fileiras.".into());
        }
        for (i, f) in linhas.iter().enumerate() {
            let l = 7 - i as i8;
            let mut c = 0i8;
            for ch in f.chars() {
                if let Some(d) = ch.to_digit(10) {
                    c += d as i8;
                } else {
                    let tipo = tipo_de(ch).ok_or_else(|| format!("FEN: peça desconhecida '{ch}'."))?;
                    let s = casa(c, l).ok_or("FEN: fileira longa demais.")?;
                    casas[s as usize] = Some(Peca { cor: if ch.is_ascii_uppercase() { Cor::Brancas } else { Cor::Pretas }, tipo });
                    c += 1;
                }
            }
            if c != 8 {
                return Err(format!("FEN: a fileira {} não tem 8 casas.", 8 - i));
            }
        }
        let vez = match p[1] {
            "w" => Cor::Brancas,
            "b" => Cor::Pretas,
            _ => return Err("FEN: vez deve ser w ou b.".into()),
        };
        let roque = [p[2].contains('K'), p[2].contains('Q'), p[2].contains('k'), p[2].contains('q')];
        let en_passant = if p[3] == "-" { None } else { Some(ler_casa(p[3]).ok_or("FEN: casa de en passant inválida.")?) };
        let meio_lances = p.get(4).and_then(|x| x.parse().ok()).unwrap_or(0);
        let lance_n = p.get(5).and_then(|x| x.parse().ok()).unwrap_or(1).max(1);
        let pos = Posicao { casas, vez, roque, en_passant, meio_lances, lance_n };
        for cor in [Cor::Brancas, Cor::Pretas] {
            if pos.casas.iter().filter(|x| **x == Some(Peca { cor, tipo: Tipo::Rei })).count() != 1 {
                return Err("FEN: cada lado precisa de exatamente um rei.".into());
            }
        }
        if pos.em_xeque(pos.vez.outra()) {
            return Err("FEN: o lado que não joga está em xeque.".into());
        }
        Ok(pos)
    }

    pub fn fen(&self) -> String {
        let mut s = String::new();
        for l in (0..8).rev() {
            let mut vazias = 0;
            for c in 0..8 {
                match self.casas[(l * 8 + c) as usize] {
                    None => vazias += 1,
                    Some(p) => {
                        if vazias > 0 {
                            s.push_str(&vazias.to_string());
                            vazias = 0;
                        }
                        let ch = letra(p.tipo);
                        s.push(if p.cor == Cor::Brancas { ch.to_ascii_uppercase() } else { ch });
                    }
                }
            }
            if vazias > 0 {
                s.push_str(&vazias.to_string());
            }
            if l > 0 {
                s.push('/');
            }
        }
        let roque: String = ['K', 'Q', 'k', 'q'].iter().zip(self.roque).filter(|(_, ok)| *ok).map(|(c, _)| *c).collect();
        format!(
            "{} {} {} {} {} {}",
            s,
            if self.vez == Cor::Brancas { 'w' } else { 'b' },
            if roque.is_empty() { "-".into() } else { roque },
            self.en_passant.map(nome_casa).unwrap_or_else(|| "-".into()),
            self.meio_lances,
            self.lance_n
        )
    }

    /// Chave de repetição: a posição sem os relógios de lances.
    pub fn chave(&self) -> String {
        self.fen().split_whitespace().take(4).collect::<Vec<_>>().join(" ")
    }

    fn rei(&self, cor: Cor) -> Option<u8> {
        (0..64u8).find(|&s| self.casas[s as usize] == Some(Peca { cor, tipo: Tipo::Rei }))
    }

    /// A casa `s` é atacada por peças da cor `por`?
    pub fn atacada(&self, s: u8, por: Cor) -> bool {
        let (c, l) = (col(s), lin(s));
        let e = |cc: i8, ll: i8, tipos: &[Tipo]| casa(cc, ll).and_then(|x| self.casas[x as usize]).is_some_and(|p| p.cor == por && tipos.contains(&p.tipo));
        let dl = if por == Cor::Brancas { -1 } else { 1 };
        if e(c - 1, l + dl, &[Tipo::Peao]) || e(c + 1, l + dl, &[Tipo::Peao]) {
            return true;
        }
        if CAVALO.iter().any(|(dc, dd)| e(c + dc, l + dd, &[Tipo::Cavalo])) || REI.iter().any(|(dc, dd)| e(c + dc, l + dd, &[Tipo::Rei])) {
            return true;
        }
        for (dirs, tipos) in [(&DIAG, [Tipo::Bispo, Tipo::Dama]), (&RETAS, [Tipo::Torre, Tipo::Dama])] {
            for (dc, dd) in dirs.iter() {
                let (mut cc, mut ll) = (c + dc, l + dd);
                while let Some(x) = casa(cc, ll) {
                    if let Some(p) = self.casas[x as usize] {
                        if p.cor == por && tipos.contains(&p.tipo) {
                            return true;
                        }
                        break;
                    }
                    cc += dc;
                    ll += dd;
                }
            }
        }
        false
    }

    pub fn em_xeque(&self, cor: Cor) -> bool {
        self.rei(cor).is_some_and(|r| self.atacada(r, cor.outra()))
    }

    fn pseudo(&self) -> Vec<Lance> {
        let mut v = Vec::with_capacity(48);
        let eu = self.vez;
        for s in 0..64u8 {
            let Some(p) = self.casas[s as usize] else { continue };
            if p.cor != eu {
                continue;
            }
            let (c, l) = (col(s), lin(s));
            let alvo_ok = |x: u8| self.casas[x as usize].map_or(true, |q| q.cor != eu);
            match p.tipo {
                Tipo::Peao => {
                    let (dl, inicio, ultima) = if eu == Cor::Brancas { (1, 1, 7) } else { (-1, 6, 0) };
                    let push = |para: u8, v: &mut Vec<Lance>| {
                        if lin(para) == ultima {
                            for t in [Tipo::Dama, Tipo::Torre, Tipo::Bispo, Tipo::Cavalo] {
                                v.push(Lance { de: s, para, promo: Some(t) });
                            }
                        } else {
                            v.push(Lance { de: s, para, promo: None });
                        }
                    };
                    if let Some(f) = casa(c, l + dl) {
                        if self.casas[f as usize].is_none() {
                            push(f, &mut v);
                            if l == inicio {
                                if let Some(f2) = casa(c, l + 2 * dl) {
                                    if self.casas[f2 as usize].is_none() {
                                        v.push(Lance { de: s, para: f2, promo: None });
                                    }
                                }
                            }
                        }
                    }
                    for dc in [-1, 1] {
                        if let Some(x) = casa(c + dc, l + dl) {
                            if self.casas[x as usize].is_some_and(|q| q.cor != eu) || self.en_passant == Some(x) {
                                push(x, &mut v);
                            }
                        }
                    }
                }
                Tipo::Cavalo | Tipo::Rei => {
                    let saltos = if p.tipo == Tipo::Cavalo { &CAVALO } else { &REI };
                    for (dc, dd) in saltos.iter() {
                        if let Some(x) = casa(c + dc, l + dd) {
                            if alvo_ok(x) {
                                v.push(Lance { de: s, para: x, promo: None });
                            }
                        }
                    }
                }
                Tipo::Bispo | Tipo::Torre | Tipo::Dama => {
                    let dirs: Vec<(i8, i8)> = match p.tipo {
                        Tipo::Bispo => DIAG.to_vec(),
                        Tipo::Torre => RETAS.to_vec(),
                        _ => DIAG.iter().chain(RETAS.iter()).copied().collect(),
                    };
                    for (dc, dd) in dirs {
                        let (mut cc, mut ll) = (c + dc, l + dd);
                        while let Some(x) = casa(cc, ll) {
                            match self.casas[x as usize] {
                                None => v.push(Lance { de: s, para: x, promo: None }),
                                Some(q) => {
                                    if q.cor != eu {
                                        v.push(Lance { de: s, para: x, promo: None });
                                    }
                                    break;
                                }
                            }
                            cc += dc;
                            ll += dd;
                        }
                    }
                }
            }
        }
        // roque: rei e torre na casa de origem, casas livres, rei não passa por casa atacada
        let (base, ki, qi) = if eu == Cor::Brancas { (0u8, 0, 1) } else { (56u8, 2, 3) };
        let rei = Some(Peca { cor: eu, tipo: Tipo::Rei });
        let torre = Some(Peca { cor: eu, tipo: Tipo::Torre });
        if self.casas[(base + 4) as usize] == rei && !self.atacada(base + 4, eu.outra()) {
            let livre = |xs: &[u8]| xs.iter().all(|&x| self.casas[(base + x) as usize].is_none());
            let seguro = |xs: &[u8]| xs.iter().all(|&x| !self.atacada(base + x, eu.outra()));
            if self.roque[ki] && self.casas[(base + 7) as usize] == torre && livre(&[5, 6]) && seguro(&[5, 6]) {
                v.push(Lance { de: base + 4, para: base + 6, promo: None });
            }
            if self.roque[qi] && self.casas[base as usize] == torre && livre(&[1, 2, 3]) && seguro(&[2, 3]) {
                v.push(Lance { de: base + 4, para: base + 2, promo: None });
            }
        }
        v
    }

    /// Aplica um lance (sem verificar legalidade; use `legais`).
    pub fn jogar(&self, m: Lance) -> Posicao {
        let mut p = self.clone();
        let Some(peca) = p.casas[m.de as usize] else { return p };
        let captura = p.casas[m.para as usize].is_some();
        let mut zera = captura || peca.tipo == Tipo::Peao;
        if peca.tipo == Tipo::Peao && Some(m.para) == self.en_passant && !captura {
            let cap = if peca.cor == Cor::Brancas { m.para - 8 } else { m.para + 8 };
            p.casas[cap as usize] = None;
            zera = true;
        }
        if peca.tipo == Tipo::Rei && (col(m.de) - col(m.para)).abs() == 2 {
            let (t_de, t_para) = if col(m.para) == 6 { (m.de + 3, m.de + 1) } else { (m.de - 4, m.de - 1) };
            p.casas[t_para as usize] = p.casas[t_de as usize];
            p.casas[t_de as usize] = None;
        }
        p.casas[m.para as usize] = Some(Peca { cor: peca.cor, tipo: m.promo.unwrap_or(peca.tipo) });
        p.casas[m.de as usize] = None;
        for (i, canto, rei) in [(0, 7u8, 4u8), (1, 0, 4), (2, 63, 60), (3, 56, 60)] {
            if m.de == canto || m.para == canto || m.de == rei {
                p.roque[i] = false;
            }
        }
        p.en_passant = (peca.tipo == Tipo::Peao && (lin(m.para) - lin(m.de)).abs() == 2).then(|| (m.de + m.para) / 2);
        p.meio_lances = if zera { 0 } else { p.meio_lances + 1 };
        if peca.cor == Cor::Pretas {
            p.lance_n += 1;
        }
        p.vez = peca.cor.outra();
        p
    }

    pub fn legais(&self) -> Vec<Lance> {
        let eu = self.vez;
        self.pseudo().into_iter().filter(|&m| !self.jogar(m).em_xeque(eu)).collect()
    }

    pub fn material_insuficiente(&self) -> bool {
        let pecas: Vec<(u8, Peca)> = (0..64u8).filter_map(|s| self.casas[s as usize].map(|p| (s, p))).filter(|(_, p)| p.tipo != Tipo::Rei).collect();
        match pecas.as_slice() {
            [] => true,
            [(_, p)] => matches!(p.tipo, Tipo::Cavalo | Tipo::Bispo),
            [(a, p), (b, q)] => p.tipo == Tipo::Bispo && q.tipo == Tipo::Bispo && p.cor != q.cor && (col(*a) + lin(*a)) % 2 == (col(*b) + lin(*b)) % 2,
            _ => false,
        }
    }

    /// SAN do lance (o lance precisa ser legal nesta posição).
    pub fn san(&self, m: Lance) -> String {
        let Some(peca) = self.casas[m.de as usize] else { return m.uci() };
        let mut s = String::new();
        if peca.tipo == Tipo::Rei && (col(m.de) - col(m.para)).abs() == 2 {
            s.push_str(if col(m.para) == 6 { "O-O" } else { "O-O-O" });
        } else {
            let captura = self.casas[m.para as usize].is_some() || (peca.tipo == Tipo::Peao && Some(m.para) == self.en_passant);
            if peca.tipo == Tipo::Peao {
                if captura {
                    s.push((b'a' + m.de % 8) as char);
                }
            } else {
                s.push(letra(peca.tipo).to_ascii_uppercase());
                let rivais: Vec<Lance> = self.legais().into_iter().filter(|o| o.para == m.para && o.de != m.de && self.casas[o.de as usize] == Some(peca)).collect();
                if !rivais.is_empty() {
                    let mesma_col = rivais.iter().any(|o| col(o.de) == col(m.de));
                    let mesma_lin = rivais.iter().any(|o| lin(o.de) == lin(m.de));
                    if !mesma_col {
                        s.push((b'a' + m.de % 8) as char);
                    } else if !mesma_lin {
                        s.push((b'1' + m.de / 8) as char);
                    } else {
                        s.push_str(&nome_casa(m.de));
                    }
                }
            }
            if captura {
                s.push('x');
            }
            s.push_str(&nome_casa(m.para));
            if let Some(t) = m.promo {
                s.push('=');
                s.push(letra(t).to_ascii_uppercase());
            }
        }
        let depois = self.jogar(m);
        if depois.em_xeque(depois.vez) {
            s.push(if depois.legais().is_empty() { '#' } else { '+' });
        }
        s
    }

    /// Lê um lance em SAN (tolerante: "0-0", sem "+"/"#", anotações "!?") ou UCI ("e2e4", "e7e8q").
    pub fn ler_lance(&self, texto: &str) -> Option<Lance> {
        let t: String = texto.trim().trim_end_matches(['+', '#', '!', '?']).replace('0', "O").chars().filter(|c| !c.is_whitespace()).collect();
        let legais = self.legais();
        if t.len() >= 4 {
            if let (Some(de), Some(para)) = (ler_casa(&t[0..2].to_lowercase()), ler_casa(&t[2..4].to_lowercase().replace('O', "0"))) {
                let promo = t.chars().nth(4).and_then(tipo_de);
                if let Some(m) = legais.iter().find(|m| m.de == de && m.para == para && (m.promo == promo || (promo.is_none() && m.promo == Some(Tipo::Dama) && t.len() == 4))) {
                    return Some(*m);
                }
            }
        }
        let norm = |x: &str| x.trim_end_matches(['+', '#']).replace('=', "");
        let alvo = norm(&t);
        legais.into_iter().find(|&m| norm(&self.san(m)) == alvo)
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Fim {
    Mate(Cor),
    Afogamento,
    CinquentaLances,
    Repeticao,
    MaterialInsuficiente,
}

/// Situação após uma sequência de posições (a última é a atual). `None` = partida em andamento.
pub fn fim(historico: &[Posicao]) -> Option<Fim> {
    let p = historico.last()?;
    if p.legais().is_empty() {
        return Some(if p.em_xeque(p.vez) { Fim::Mate(p.vez.outra()) } else { Fim::Afogamento });
    }
    if p.material_insuficiente() {
        return Some(Fim::MaterialInsuficiente);
    }
    if p.meio_lances >= 100 {
        return Some(Fim::CinquentaLances);
    }
    let k = p.chave();
    if historico.iter().filter(|x| x.chave() == k).count() >= 3 {
        return Some(Fim::Repeticao);
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn perft(p: &Posicao, d: u32) -> u64 {
        if d == 0 {
            return 1;
        }
        p.legais().into_iter().map(|m| perft(&p.jogar(m), d - 1)).sum()
    }

    #[test]
    fn perft_inicial_e_kiwipete() {
        let p = Posicao::inicial();
        assert_eq!(perft(&p, 1), 20);
        assert_eq!(perft(&p, 2), 400);
        assert_eq!(perft(&p, 3), 8902);
        // Kiwipete: roque, en passant, promoção e cravadas (números de referência do chessprogramming.org)
        let k = Posicao::de_fen("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1").unwrap();
        assert_eq!(perft(&k, 1), 48);
        assert_eq!(perft(&k, 2), 2039);
        assert_eq!(perft(&k, 3), 97862);
        // posição 3 (en passant descobrindo xeque)
        let p3 = Posicao::de_fen("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1").unwrap();
        assert_eq!(perft(&p3, 4), 43238);
    }

    #[test]
    fn fen_ida_e_volta() {
        for f in [FEN_INICIAL, "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", "8/8/8/8/8/8/6k1/4K2R w K - 12 40"] {
            assert_eq!(Posicao::de_fen(f).unwrap().fen(), f);
        }
        assert!(Posicao::de_fen("8/8/8/8/8/8/8/8 w - - 0 1").is_err());
        assert!(Posicao::de_fen("rnbqkbnr/pppppppp/8/8 w KQkq - 0 1").is_err());
    }

    #[test]
    fn san_mate_roque_promocao_desambiguacao() {
        // mate do pastor
        let mut p = Posicao::inicial();
        for (san, esperado) in [("e4", "e4"), ("e5", "e5"), ("Bc4", "Bc4"), ("Nc6", "Nc6"), ("Qh5", "Qh5"), ("Nf6", "Nf6"), ("Qxf7", "Qxf7#")] {
            let m = p.ler_lance(san).unwrap_or_else(|| panic!("{san}"));
            assert_eq!(p.san(m), esperado);
            p = p.jogar(m);
        }
        assert_eq!(fim(&[p]), Some(Fim::Mate(Cor::Brancas)));
        let r = Posicao::de_fen("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1").unwrap();
        assert_eq!(r.san(r.ler_lance("O-O").unwrap()), "O-O");
        assert_eq!(r.san(r.ler_lance("0-0-0").unwrap()), "O-O-O");
        let pr = Posicao::de_fen("8/P6k/8/8/8/8/8/K7 w - - 0 1").unwrap();
        assert_eq!(pr.san(pr.ler_lance("a8=Q").unwrap()), "a8=Q");
        assert_eq!(pr.ler_lance("a7a8n").unwrap().promo, Some(Tipo::Cavalo));
        let d = Posicao::de_fen("k7/8/8/8/8/8/8/KN3N2 w - - 0 1").unwrap();
        assert_eq!(d.san(d.ler_lance("Nbd2").unwrap()), "Nbd2");
        assert!(d.ler_lance("Nd2").is_none(), "ambíguo deve ser recusado");
    }

    #[test]
    fn en_passant_afogamento_material_repeticao() {
        let p = Posicao::de_fen("k7/8/8/3pP3/8/8/8/K7 w - d6 0 1").unwrap();
        let m = p.ler_lance("exd6").unwrap();
        assert_eq!(p.san(m), "exd6");
        assert!(p.jogar(m).casas[ler_casa("d5").unwrap() as usize].is_none(), "peão capturado sai");
        let af = Posicao::de_fen("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1").unwrap();
        assert_eq!(fim(&[af]), Some(Fim::Afogamento));
        assert!(Posicao::de_fen("k7/8/8/8/8/8/8/KB6 w - - 0 1").unwrap().material_insuficiente());
        assert!(!Posicao::de_fen("k7/8/8/8/8/8/8/KR6 w - - 0 1").unwrap().material_insuficiente());
        let mut h = vec![Posicao::inicial()];
        for l in ["Nf3", "Nf6", "Ng1", "Ng8", "Nf3", "Nf6", "Ng1", "Ng8"] {
            let p = h.last().unwrap().clone();
            h.push(p.jogar(p.ler_lance(l).unwrap()));
        }
        assert_eq!(fim(&h), Some(Fim::Repeticao));
    }

    #[test]
    fn roque_proibido_atravessando_xeque() {
        let p = Posicao::de_fen("4k3/8/8/8/8/8/5r2/4K2R w K - 0 1").unwrap();
        assert!(p.ler_lance("O-O").is_none());
    }
}
