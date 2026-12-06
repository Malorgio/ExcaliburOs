//! Remux sob demanda do Taliesin (decisão #114): MKV/WebM com vídeo H.264 ou HEVC e áudio AAC, MP3 ou AC-3 vira um MP4
//! no cache, **sem recodificar** (as amostras são copiadas como estão; só a caixa muda). Nada de ffmpeg nem código GPL:
//! a leitura do Matroska é do crate `matroska-demuxer` (MIT/Apache/Zlib) e o MP4 é escrito aqui, caixa por caixa
//! (ISO/IEC 14496-12 e -15). O que o motor do macOS não decodifica (XviD, VP9, DTS, Opus…) é recusado com o nome do codec.
//! Legendas de texto (S_TEXT/UTF8) saem como .srt ao lado do MP4.
//!
//! Formato do arquivo gerado: ftyp · mdat (amostras na ordem do MKV, já intercaladas) · moov no fim (uma amostra por
//! pedaço, co64). Assim cada byte é escrito uma única vez, sem cópia extra.

use std::fs::File;
use std::io::{BufReader, BufWriter, Read, Seek, SeekFrom, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;

const VIDEO_TS: u32 = 90_000;
const MOVIE_TS: u32 = 1000;

// ---------------------------------------------------------------- caixas

fn caixa(tipo: &[u8; 4], corpo: &[u8]) -> Vec<u8> {
    let mut v = Vec::with_capacity(corpo.len() + 8);
    v.extend_from_slice(&((corpo.len() + 8) as u32).to_be_bytes());
    v.extend_from_slice(tipo);
    v.extend_from_slice(corpo);
    v
}
fn caixa_cheia(tipo: &[u8; 4], versao: u8, flags: u32, corpo: &[u8]) -> Vec<u8> {
    let mut c = Vec::with_capacity(corpo.len() + 4);
    c.push(versao);
    c.extend_from_slice(&flags.to_be_bytes()[1..]);
    c.extend_from_slice(corpo);
    caixa(tipo, &c)
}
trait Be {
    fn u16(&mut self, v: u16);
    fn u32(&mut self, v: u32);
    fn u64(&mut self, v: u64);
}
impl Be for Vec<u8> {
    fn u16(&mut self, v: u16) {
        self.extend_from_slice(&v.to_be_bytes());
    }
    fn u32(&mut self, v: u32) {
        self.extend_from_slice(&v.to_be_bytes());
    }
    fn u64(&mut self, v: u64) {
        self.extend_from_slice(&v.to_be_bytes());
    }
}
const MATRIZ: [u32; 9] = [0x0001_0000, 0, 0, 0, 0x0001_0000, 0, 0, 0, 0x4000_0000];

// ---------------------------------------------------------------- codecs

#[derive(Debug, Clone, PartialEq)]
pub enum Codec {
    Avc(Vec<u8>),
    Hevc(Vec<u8>),
    /// AudioSpecificConfig
    Aac(Vec<u8>),
    Mp3,
    /// conteúdo da caixa dac3 (3 bytes), lido do primeiro quadro
    Ac3(Option<[u8; 3]>),
}

/// Nome legível de um codec do Matroska que o motor do macOS não toca (para a mensagem de erro).
pub fn nome_codec(id: &str) -> String {
    let n = match id {
        "V_MPEG4/ISO/ASP" | "V_MPEG4/ISO/SP" | "V_MPEG4/ISO/AP" => "MPEG-4 Parte 2 (XviD/DivX)",
        "V_MS/VFW/FOURCC" => "Vídeo para Windows (VFW)",
        "V_MPEG2" | "V_MPEG1" => "MPEG-2",
        "V_VP8" => "VP8",
        "V_VP9" => "VP9",
        "V_AV1" => "AV1",
        "V_THEORA" => "Theora",
        "A_DTS" | "A_DTS/EXPRESS" | "A_DTS/LOSSLESS" => "DTS",
        "A_EAC3" => "E-AC-3",
        "A_TRUEHD" => "Dolby TrueHD",
        "A_OPUS" => "Opus",
        "A_VORBIS" => "Vorbis",
        "A_FLAC" => "FLAC",
        _ if id.starts_with("A_PCM") => "PCM",
        _ if id.starts_with("V_REAL") || id.starts_with("A_REAL") => "RealMedia",
        _ => "",
    };
    if n.is_empty() {
        id.trim_start_matches(['V', 'A', '_']).to_string()
    } else {
        n.to_string()
    }
}

const FREQS: [u32; 13] = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

/// AudioSpecificConfig mínimo para MKV antigos sem CodecPrivate ("A_AAC/MPEG4/LC" etc.).
pub fn asc_sintetico(codec_id: &str, taxa: u32, canais: u8) -> Vec<u8> {
    let objeto: u8 = if codec_id.ends_with("/MAIN") { 1 } else if codec_id.ends_with("/SSR") { 3 } else if codec_id.ends_with("/LTP") { 4 } else { 2 };
    let idx = FREQS.iter().position(|&f| f == taxa).unwrap_or(4) as u8;
    vec![(objeto << 3) | (idx >> 1), ((idx & 1) << 7) | ((canais & 0x0F) << 3)]
}

/// Taxa de amostragem do AudioSpecificConfig (núcleo, sem SBR).
pub fn taxa_asc(asc: &[u8]) -> Option<u32> {
    if asc.len() < 2 {
        return None;
    }
    let idx = ((asc[0] & 0x07) << 1) | (asc[1] >> 7);
    if idx == 15 {
        if asc.len() < 5 {
            return None;
        }
        let b = ((asc[1] as u32 & 0x7F) << 17) | ((asc[2] as u32) << 9) | ((asc[3] as u32) << 1) | (asc[4] as u32 >> 7);
        return Some(b);
    }
    FREQS.get(idx as usize).copied()
}

/// dac3 (ETSI TS 102 366, F.4) a partir do cabeçalho de um quadro AC-3.
pub fn dac3(q: &[u8]) -> Option<[u8; 3]> {
    if q.len() < 8 || q[0] != 0x0B || q[1] != 0x77 {
        return None;
    }
    let mut b = Bits::new(&q[4..]);
    let fscod = b.ler(2)?;
    let frmsizecod = b.ler(6)?;
    let bsid = b.ler(5)?;
    let bsmod = b.ler(3)?;
    let acmod = b.ler(3)?;
    if acmod & 1 != 0 && acmod != 1 {
        b.ler(2)?;
    }
    if acmod & 4 != 0 {
        b.ler(2)?;
    }
    if acmod == 2 {
        b.ler(2)?;
    }
    let lfeon = b.ler(1)?;
    let v: u32 = (fscod << 22) | (bsid << 17) | (bsmod << 14) | (acmod << 11) | (lfeon << 10) | ((frmsizecod >> 1) << 5);
    Some([(v >> 16) as u8, (v >> 8) as u8, v as u8])
}

struct Bits<'a> {
    d: &'a [u8],
    p: usize,
}
impl<'a> Bits<'a> {
    fn new(d: &'a [u8]) -> Self {
        Self { d, p: 0 }
    }
    fn ler(&mut self, n: usize) -> Option<u32> {
        let mut v = 0u32;
        for _ in 0..n {
            let byte = *self.d.get(self.p / 8)?;
            v = (v << 1) | ((byte >> (7 - (self.p % 8))) & 1) as u32;
            self.p += 1;
        }
        Some(v)
    }
}

/// Amostras por quadro de MP3: 1152 no MPEG-1, 576 no MPEG-2/2.5.
pub fn amostras_mp3(q: &[u8]) -> u32 {
    if q.len() >= 2 && q[0] == 0xFF && (q[1] & 0xE0) == 0xE0 && (q[1] >> 3) & 3 != 3 {
        576
    } else {
        1152
    }
}

/// O quadro (formato com prefixo de tamanho, como no MKV e no MP4) tem um NAL de quadro-chave?
pub fn quadro_chave(dados: &[u8], tam_nal: usize, hevc: bool) -> bool {
    let mut i = 0usize;
    while i + tam_nal < dados.len() {
        let mut n = 0usize;
        for k in 0..tam_nal {
            n = (n << 8) | dados[i + k] as usize;
        }
        i += tam_nal;
        if n == 0 || i >= dados.len() {
            break;
        }
        let h = dados[i];
        if hevc {
            if (16..=21).contains(&((h >> 1) & 0x3F)) {
                return true;
            }
        } else if h & 0x1F == 5 {
            return true;
        }
        i += n;
    }
    false
}

/// Descritor do esds com tamanho em 4 bytes (forma expandida, aceita por todos os leitores).
fn descritor(tag: u8, corpo: &[u8]) -> Vec<u8> {
    let n = corpo.len() as u32;
    let mut v = vec![tag, 0x80 | ((n >> 21) & 0x7F) as u8, 0x80 | ((n >> 14) & 0x7F) as u8, 0x80 | ((n >> 7) & 0x7F) as u8, (n & 0x7F) as u8];
    v.extend_from_slice(corpo);
    v
}

fn esds(objeto: u8, dsi: Option<&[u8]>, id: u16) -> Vec<u8> {
    let mut dcd = vec![objeto, 0x15, 0, 0, 0];
    dcd.u32(0);
    dcd.u32(0);
    if let Some(d) = dsi {
        dcd.extend(descritor(5, d));
    }
    let mut es = Vec::new();
    es.u16(id);
    es.push(0);
    es.extend(descritor(4, &dcd));
    es.extend(descritor(6, &[2]));
    caixa_cheia(b"esds", 0, 0, &descritor(3, &es))
}

// ---------------------------------------------------------------- faixas

#[derive(Debug, Clone, Copy)]
pub struct Amostra {
    pub pos: u64,
    pub tam: u32,
    pub dur: u32,
    pub cts: u32,
    pub sync: bool,
}

#[derive(Debug)]
pub struct Faixa {
    pub id: u32,
    pub codec: Codec,
    pub timescale: u32,
    pub largura: u32,
    pub altura: u32,
    /// razão de aspecto do pixel (h, v) quando a exibição difere da imagem
    pub pasp: Option<(u32, u32)>,
    pub canais: u16,
    pub amostras: Vec<Amostra>,
    /// atraso da composição (vídeo com quadros B): a lista de edição começa aqui
    pub inicio_midia: u32,
    /// espera vazia antes da faixa, no tempo do filme (sincronia áudio × vídeo)
    pub espera: u32,
}

impl Faixa {
    fn video(&self) -> bool {
        matches!(self.codec, Codec::Avc(_) | Codec::Hevc(_))
    }
    fn duracao(&self) -> u64 {
        self.amostras.iter().map(|a| a.dur as u64).sum()
    }
    fn duracao_filme(&self) -> u64 {
        self.duracao().saturating_sub(self.inicio_midia as u64) * MOVIE_TS as u64 / self.timescale.max(1) as u64 + self.espera as u64
    }
}

/// Tempos de vídeo: os blocos do MKV vêm na ordem de decodificação com o tempo de **apresentação**. O MP4 quer o tempo de
/// decodificação (stts) e a diferença até a apresentação (ctts). DTS = PTS ordenados; o atraso `d` garante ctts ≥ 0.
/// Devolve (durações, deslocamentos ctts, d).
pub fn tempos_video(pts: &[i64], dur_padrao: u32) -> (Vec<u32>, Vec<u32>, u32) {
    if pts.is_empty() {
        return (vec![], vec![], 0);
    }
    let mut ord = pts.to_vec();
    ord.sort_unstable();
    let d = pts.iter().zip(&ord).map(|(p, o)| o - p).max().unwrap_or(0).max(0);
    let base = ord[0];
    let dts: Vec<i64> = ord.iter().map(|o| o - base).collect();
    let mut durs: Vec<u32> = dts.windows(2).map(|w| (w[1] - w[0]).max(1) as u32).collect();
    durs.push(durs.last().copied().unwrap_or(dur_padrao.max(1)));
    let ctts = pts.iter().zip(&ord).map(|(p, o)| (p - o + d) as u32).collect();
    (durs, ctts, d as u32)
}

fn stts(amostras: &[Amostra]) -> Vec<u8> {
    let mut runs: Vec<(u32, u32)> = vec![];
    for a in amostras {
        match runs.last_mut() {
            Some((n, d)) if *d == a.dur => *n += 1,
            _ => runs.push((1, a.dur)),
        }
    }
    let mut c = Vec::new();
    c.u32(runs.len() as u32);
    for (n, d) in runs {
        c.u32(n);
        c.u32(d);
    }
    caixa_cheia(b"stts", 0, 0, &c)
}

fn ctts(amostras: &[Amostra]) -> Option<Vec<u8>> {
    if amostras.iter().all(|a| a.cts == 0) {
        return None;
    }
    let mut runs: Vec<(u32, u32)> = vec![];
    for a in amostras {
        match runs.last_mut() {
            Some((n, o)) if *o == a.cts => *n += 1,
            _ => runs.push((1, a.cts)),
        }
    }
    let mut c = Vec::new();
    c.u32(runs.len() as u32);
    for (n, o) in runs {
        c.u32(n);
        c.u32(o);
    }
    Some(caixa_cheia(b"ctts", 0, 0, &c))
}

fn entrada_amostra(f: &Faixa) -> Vec<u8> {
    let mut e = vec![0u8; 6];
    e.u16(1);
    match &f.codec {
        Codec::Avc(cfg) | Codec::Hevc(cfg) => {
            e.extend_from_slice(&[0u8; 16]);
            e.u16(f.largura as u16);
            e.u16(f.altura as u16);
            e.u32(0x0048_0000);
            e.u32(0x0048_0000);
            e.u32(0);
            e.u16(1);
            e.extend_from_slice(&[0u8; 32]);
            e.u16(0x18);
            e.u16(0xFFFF);
            let hevc = matches!(f.codec, Codec::Hevc(_));
            e.extend(caixa(if hevc { b"hvcC" } else { b"avcC" }, cfg));
            if let Some((h, v)) = f.pasp {
                let mut p = Vec::new();
                p.u32(h);
                p.u32(v);
                e.extend(caixa(b"pasp", &p));
            }
            caixa(if hevc { b"hvc1" } else { b"avc1" }, &e)
        }
        _ => {
            e.extend_from_slice(&[0u8; 8]);
            e.u16(f.canais.max(1));
            e.u16(16);
            e.u32(0);
            e.u32(f.timescale.min(65535) << 16);
            match &f.codec {
                Codec::Aac(asc) => {
                    e.extend(esds(0x40, Some(asc), f.id as u16));
                    caixa(b"mp4a", &e)
                }
                Codec::Mp3 => {
                    e.extend(esds(0x6B, None, f.id as u16));
                    caixa(b"mp4a", &e)
                }
                Codec::Ac3(d) => {
                    e.extend(caixa(b"dac3", &d.unwrap_or([0x10, 0x3D, 0xC0])));
                    caixa(b"ac-3", &e)
                }
                _ => unreachable!(),
            }
        }
    }
}

fn trak(f: &Faixa, dur_filme: u64) -> Vec<u8> {
    let video = f.video();
    let dur_faixa = f.duracao_filme().min(dur_filme);
    let mut tk = Vec::new();
    tk.u32(0);
    tk.u32(0);
    tk.u32(f.id);
    tk.u32(0);
    tk.u32(dur_faixa as u32);
    tk.extend_from_slice(&[0u8; 8]);
    tk.u16(0);
    tk.u16(if video { 0 } else { 1 });
    tk.u16(if video { 0 } else { 0x0100 });
    tk.u16(0);
    for m in MATRIZ {
        tk.u32(m);
    }
    let (lw, lh) = match f.pasp {
        Some((h, v)) if v > 0 => ((f.largura as u64 * h as u64 / v as u64) as u32, f.altura),
        _ => (f.largura, f.altura),
    };
    tk.u32(if video { lw << 16 } else { 0 });
    tk.u32(if video { lh << 16 } else { 0 });
    let mut t = caixa_cheia(b"tkhd", 0, 3, &tk);

    // lista de edição: espera vazia (sincronia) e início da mídia (atraso da composição)
    let mut el = Vec::new();
    let mut n = 0u32;
    if f.espera > 0 {
        el.u32(f.espera);
        el.u32(u32::MAX); // -1 = vazio
        el.u32(0x0001_0000);
        n += 1;
    }
    el.u32((dur_faixa - f.espera as u64) as u32);
    el.u32(f.inicio_midia);
    el.u32(0x0001_0000);
    n += 1;
    let mut elst = Vec::new();
    elst.u32(n);
    elst.extend(el);
    t.extend(caixa(b"edts", &caixa_cheia(b"elst", 0, 0, &elst)));

    let mut md = Vec::new();
    md.u32(0);
    md.u32(0);
    md.u32(f.timescale);
    md.u32(f.duracao() as u32);
    md.u16(0x55C4); // "und"
    md.u16(0);
    let mut mdia = caixa_cheia(b"mdhd", 0, 0, &md);
    let mut hd = Vec::new();
    hd.u32(0);
    hd.extend_from_slice(if video { b"vide" } else { b"soun" });
    hd.extend_from_slice(&[0u8; 12]);
    hd.extend_from_slice(if video { b"VideoHandler\0" } else { b"SoundHandler\0" });
    mdia.extend(caixa_cheia(b"hdlr", 0, 0, &hd));

    let mut minf = if video { caixa_cheia(b"vmhd", 0, 1, &[0u8; 8]) } else { caixa_cheia(b"smhd", 0, 0, &[0u8; 4]) };
    let mut dref = Vec::new();
    dref.u32(1);
    dref.extend(caixa_cheia(b"url ", 0, 1, &[]));
    minf.extend(caixa(b"dinf", &caixa_cheia(b"dref", 0, 0, &dref)));

    let mut stsd = Vec::new();
    stsd.u32(1);
    stsd.extend(entrada_amostra(f));
    let mut stbl = caixa_cheia(b"stsd", 0, 0, &stsd);
    stbl.extend(stts(&f.amostras));
    if let Some(c) = ctts(&f.amostras) {
        stbl.extend(c);
    }
    if video && !f.amostras.iter().all(|a| a.sync) {
        let s: Vec<u32> = f.amostras.iter().enumerate().filter(|(_, a)| a.sync).map(|(i, _)| i as u32 + 1).collect();
        let mut c = Vec::new();
        c.u32(s.len() as u32);
        for i in s {
            c.u32(i);
        }
        stbl.extend(caixa_cheia(b"stss", 0, 0, &c));
    }
    let mut stsc = Vec::new();
    stsc.u32(1);
    stsc.u32(1);
    stsc.u32(1);
    stsc.u32(1);
    stbl.extend(caixa_cheia(b"stsc", 0, 0, &stsc));
    let mut stsz = Vec::with_capacity(8 + 4 * f.amostras.len());
    stsz.u32(0);
    stsz.u32(f.amostras.len() as u32);
    for a in &f.amostras {
        stsz.u32(a.tam);
    }
    stbl.extend(caixa_cheia(b"stsz", 0, 0, &stsz));
    let mut co = Vec::with_capacity(4 + 8 * f.amostras.len());
    co.u32(f.amostras.len() as u32);
    for a in &f.amostras {
        co.u64(a.pos);
    }
    stbl.extend(caixa_cheia(b"co64", 0, 0, &co));
    minf.extend(caixa(b"stbl", &stbl));
    mdia.extend(caixa(b"minf", &minf));
    t.extend(caixa(b"mdia", &mdia));
    caixa(b"trak", &t)
}

/// moov completo para as faixas (amostras com posição absoluta no arquivo).
pub fn moov(faixas: &[Faixa]) -> Vec<u8> {
    let dur = faixas.iter().map(Faixa::duracao_filme).max().unwrap_or(0);
    let mut mv = Vec::new();
    mv.u32(0);
    mv.u32(0);
    mv.u32(MOVIE_TS);
    mv.u32(dur as u32);
    mv.u32(0x0001_0000);
    mv.u16(0x0100);
    mv.extend_from_slice(&[0u8; 10]);
    for m in MATRIZ {
        mv.u32(m);
    }
    mv.extend_from_slice(&[0u8; 24]);
    mv.u32(faixas.iter().map(|f| f.id).max().unwrap_or(0) + 1);
    let mut c = caixa_cheia(b"mvhd", 0, 0, &mv);
    for f in faixas {
        c.extend(trak(f, dur));
    }
    caixa(b"moov", &c)
}

pub fn ftyp() -> Vec<u8> {
    let mut c = Vec::new();
    c.extend_from_slice(b"isom");
    c.u32(512);
    for m in [b"isom", b"iso2", b"avc1", b"mp41"] {
        c.extend_from_slice(m);
    }
    caixa(b"ftyp", &c)
}

// ---------------------------------------------------------------- MKV → MP4

/// Leitor que conta a posição (para o progresso).
struct Contador<R> {
    r: R,
    pos: Arc<AtomicU64>,
}
impl<R: Read> Read for Contador<R> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        let n = self.r.read(buf)?;
        self.pos.fetch_add(n as u64, Ordering::Relaxed);
        Ok(n)
    }
}
impl<R: Seek> Seek for Contador<R> {
    fn seek(&mut self, p: SeekFrom) -> std::io::Result<u64> {
        let n = self.r.seek(p)?;
        self.pos.store(n, Ordering::Relaxed);
        Ok(n)
    }
}

#[derive(Debug, Default, serde::Serialize)]
pub struct Resultado {
    /// aviso honesto (ex.: áudio em DTS ficou de fora)
    pub aviso: Option<String>,
    /// legendas de texto extraídas (.srt)
    pub legendas: Vec<String>,
}

struct Sel {
    num: u64,
    codec: Codec,
    prefixo: Vec<u8>,
    tam_nal: usize,
    taxa: u32,
    canais: u16,
    quadro_amostras: u32,
    dur_padrao_ns: u64,
    largura: u32,
    altura: u32,
    pasp: Option<(u32, u32)>,
    pts: Vec<i64>,
    amostras: Vec<Amostra>,
    primeiro_ns: Option<i64>,
}

fn prefixo_de(t: &matroska_demuxer::TrackEntry) -> Result<Vec<u8>, String> {
    use matroska_demuxer::{ContentCompAlgo, ContentEncodingValue};
    let mut p = vec![];
    for enc in t.content_encodings().unwrap_or(&[]) {
        match enc.encoding() {
            ContentEncodingValue::Compression(c) if c.algo() == ContentCompAlgo::Stripping => p.extend_from_slice(c.settings().unwrap_or(&[])),
            ContentEncodingValue::Compression(_) => return Err("Este MKV usa compressão interna (zlib) e o Taliesin não a abre.".into()),
            ContentEncodingValue::Encryption(_) => return Err("Este MKV é cifrado.".into()),
            ContentEncodingValue::Unknown => {}
        }
    }
    Ok(p)
}

fn gcd(a: u64, b: u64) -> u64 {
    if b == 0 {
        a
    } else {
        gcd(b, a % b)
    }
}

/// trilha de legenda: número, idioma e (início ms, fim ms, texto)
type Legenda = (u64, String, Vec<(i64, i64, String)>);

/// Converte `origem` (MKV/WebM) em `destino` (MP4). `progresso` recebe 0..=1000; `cancelar` interrompe.
pub fn mkv_para_mp4(origem: &Path, destino: &Path, progresso: &dyn Fn(u32), cancelar: &AtomicBool) -> Result<Resultado, String> {
    use matroska_demuxer::{Frame, MatroskaFile, TrackType};
    let total = std::fs::metadata(origem).map_err(|e| e.to_string())?.len().max(1);
    let pos = Arc::new(AtomicU64::new(0));
    let leitor = Contador { r: BufReader::with_capacity(1 << 20, File::open(origem).map_err(|e| e.to_string())?), pos: pos.clone() };
    let mut mkv = MatroskaFile::open(leitor).map_err(|e| format!("MKV inválido: {e}"))?;
    let escala = mkv.info().timestamp_scale().get(); // ns por unidade de tempo do MKV
    let mut res = Resultado::default();

    // vídeo: o primeiro compatível; recusa com o nome do codec se não houver
    let tracks = mkv.tracks().to_vec();
    let videos: Vec<_> = tracks.iter().filter(|t| t.track_type() == TrackType::Video).collect();
    let mut v_sel = None;
    for t in &videos {
        let cfg = t.codec_private().map(<[u8]>::to_vec).unwrap_or_default();
        let codec = match t.codec_id() {
            "V_MPEG4/ISO/AVC" if cfg.len() > 6 => Codec::Avc(cfg.clone()),
            "V_MPEGH/ISO/HEVC" if cfg.len() > 22 => Codec::Hevc(cfg.clone()),
            _ => continue,
        };
        let tam_nal = match &codec {
            Codec::Avc(c) => (c[4] & 3) as usize + 1,
            Codec::Hevc(c) => (c[21] & 3) as usize + 1,
            _ => 4,
        };
        let vd = t.video().ok_or("Faixa de vídeo sem dimensões.")?;
        let (pw, ph) = (vd.pixel_width().get() as u32, vd.pixel_height().get() as u32);
        let pasp = match (vd.display_width(), vd.display_height()) {
            (Some(dw), Some(dh)) => {
                let (h, v) = (dw.get() * ph as u64, dh.get() * pw as u64);
                let g = gcd(h, v).max(1);
                (h != v).then_some(((h / g) as u32, (v / g) as u32))
            }
            _ => None,
        };
        v_sel = Some(Sel {
            num: t.track_number().get(),
            codec,
            prefixo: prefixo_de(t)?,
            tam_nal,
            taxa: VIDEO_TS,
            canais: 0,
            quadro_amostras: 0,
            dur_padrao_ns: t.default_duration().map(|d| d.get()).unwrap_or(41_708_333),
            largura: pw,
            altura: ph,
            pasp,
            pts: vec![],
            amostras: vec![],
            primeiro_ns: None,
        });
        break;
    }
    let Some(mut vs) = v_sel else {
        let nome = videos.first().map(|t| nome_codec(t.codec_id())).unwrap_or_else(|| "nenhum".into());
        return Err(format!("O vídeo deste arquivo usa {nome}, que o motor do macOS não decodifica. Converter exigiria recodificar, e o Taliesin não recodifica."));
    };

    // áudio: o padrão entre os compatíveis, senão o primeiro compatível
    let audios: Vec<_> = tracks.iter().filter(|t| t.track_type() == TrackType::Audio).collect();
    let compat = |t: &&matroska_demuxer::TrackEntry| matches!(t.codec_id(), "A_AAC" | "A_MPEG/L3" | "A_AC3") || t.codec_id().starts_with("A_AAC/");
    let escolhido = audios.iter().filter(|t| compat(t)).find(|t| t.flag_default()).or_else(|| audios.iter().find(|t| compat(t)));
    let mut a_sel = match escolhido {
        Some(t) => {
            let au = t.audio().ok_or("Faixa de áudio sem taxa.")?;
            let taxa_mkv = au.sampling_frequency().round() as u32;
            let canais = au.channels().get() as u16;
            let (codec, taxa, quadro) = match t.codec_id() {
                "A_MPEG/L3" => (Codec::Mp3, taxa_mkv, 1152),
                "A_AC3" => (Codec::Ac3(None), taxa_mkv, 1536),
                id => {
                    let asc = t.codec_private().filter(|c| c.len() >= 2).map(<[u8]>::to_vec).unwrap_or_else(|| asc_sintetico(id, taxa_mkv, canais as u8));
                    let taxa = taxa_asc(&asc).unwrap_or(taxa_mkv);
                    (Codec::Aac(asc), taxa, 1024)
                }
            };
            Some(Sel {
                num: t.track_number().get(),
                codec,
                prefixo: prefixo_de(t)?,
                tam_nal: 0,
                taxa: taxa.max(1),
                canais,
                quadro_amostras: quadro,
                dur_padrao_ns: 0,
                largura: 0,
                altura: 0,
                pasp: None,
                pts: vec![],
                amostras: vec![],
                primeiro_ns: None,
            })
        }
        None => None,
    };
    if a_sel.is_none() && !audios.is_empty() {
        let nomes: Vec<String> = audios.iter().map(|t| nome_codec(t.codec_id())).collect();
        res.aviso = Some(format!("O áudio deste arquivo ({}) não toca no motor do macOS: o vídeo vai sem som.", nomes.join(", ")));
    } else if let Some(a) = &a_sel {
        let outros: Vec<String> = audios.iter().filter(|t| t.track_number().get() != a.num && !compat(t)).map(|t| nome_codec(t.codec_id())).collect();
        if !outros.is_empty() {
            res.aviso = Some(format!("Faixas de áudio em {} ficaram de fora (o motor do macOS não as toca).", outros.join(", ")));
        }
    }

    // legendas de texto
    let mut legendas: Vec<Legenda> = tracks
        .iter()
        .filter(|t| t.track_type() == TrackType::Subtitle && t.codec_id() == "S_TEXT/UTF8")
        .map(|t| (t.track_number().get(), t.language().unwrap_or("und").to_string(), vec![]))
        .collect();

    // passo único: ftyp + mdat (cabeçalho de 64 bits, tamanho preenchido no fim)
    let tmp = destino.with_extension("parcial");
    let mut out = BufWriter::with_capacity(1 << 20, File::create(&tmp).map_err(|e| e.to_string())?);
    let ft = ftyp();
    out.write_all(&ft).map_err(|e| e.to_string())?;
    out.write_all(&[0, 0, 0, 1, b'm', b'd', b'a', b't', 0, 0, 0, 0, 0, 0, 0, 0]).map_err(|e| e.to_string())?;
    let inicio_mdat = ft.len() as u64;
    let mut escrito = inicio_mdat + 16;
    let ns = |ts: u64| (ts as i128 * escala as i128) as i64;
    let mut fr = Frame::default();
    let mut ultimo = 0u32;
    let resultado: Result<(), String> = (|| {
        loop {
            if cancelar.load(Ordering::Relaxed) {
                return Err("cancelado".into());
            }
            if !mkv.next_frame(&mut fr).map_err(|e| format!("MKV danificado: {e}"))? {
                break;
            }
            let p = (pos.load(Ordering::Relaxed) * 1000 / total) as u32;
            if p >= ultimo + 5 {
                ultimo = p;
                progresso(p.min(999));
            }
            if let Some(l) = legendas.iter_mut().find(|l| l.0 == fr.track) {
                let t = ns(fr.timestamp);
                let d = fr.duration.map(ns).unwrap_or(2_000_000_000);
                l.2.push((t, t + d, String::from_utf8_lossy(&fr.data).into_owned()));
                continue;
            }
            let s = if fr.track == vs.num {
                &mut vs
            } else if let Some(a) = a_sel.as_mut().filter(|a| a.num == fr.track) {
                a
            } else {
                continue;
            };
            let t = ns(fr.timestamp);
            s.primeiro_ns.get_or_insert(t);
            let tam = (s.prefixo.len() + fr.data.len()) as u32;
            out.write_all(&s.prefixo).and_then(|_| out.write_all(&fr.data)).map_err(|e| e.to_string())?;
            let sync = match &s.codec {
                Codec::Avc(_) => quadro_chave(&[&s.prefixo[..], &fr.data[..]].concat(), s.tam_nal, false) || fr.is_keyframe == Some(true) && s.amostras.is_empty(),
                Codec::Hevc(_) => quadro_chave(&[&s.prefixo[..], &fr.data[..]].concat(), s.tam_nal, true),
                Codec::Ac3(d) => {
                    if d.is_none() {
                        s.codec = Codec::Ac3(dac3(&fr.data));
                    }
                    true
                }
                Codec::Mp3 => {
                    if s.amostras.is_empty() {
                        s.quadro_amostras = amostras_mp3(&fr.data);
                    }
                    true
                }
                Codec::Aac(_) => true,
            };
            s.amostras.push(Amostra { pos: escrito, tam, dur: s.quadro_amostras, cts: 0, sync });
            s.pts.push(((t as i128) * VIDEO_TS as i128 / 1_000_000_000) as i64);
            escrito += tam as u64;
        }
        Ok(())
    })();
    if let Err(e) = resultado {
        drop(out);
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    if vs.amostras.is_empty() {
        drop(out);
        let _ = std::fs::remove_file(&tmp);
        return Err("O arquivo não tem quadros de vídeo.".into());
    }
    if !vs.amostras.iter().any(|a| a.sync) {
        vs.amostras[0].sync = true;
    }

    // tempos do vídeo e sincronia
    let dur_padrao = (vs.dur_padrao_ns as u128 * VIDEO_TS as u128 / 1_000_000_000) as u32;
    let (durs, offs, d) = tempos_video(&vs.pts, dur_padrao);
    for ((a, du), o) in vs.amostras.iter_mut().zip(durs).zip(offs) {
        a.dur = du;
        a.cts = o;
    }
    let v_ini = vs.pts.iter().min().copied().unwrap_or(0) as i128 * 1_000_000_000 / VIDEO_TS as i128;
    let a_ini = a_sel.as_ref().and_then(|a| a.primeiro_ns).map(|x| x as i128).unwrap_or(v_ini);
    let origem_t = v_ini.min(a_ini);
    let espera = |ini: i128| ((ini - origem_t) * MOVIE_TS as i128 / 1_000_000_000) as u32;
    let mut faixas = vec![Faixa {
        id: 1,
        codec: vs.codec,
        timescale: VIDEO_TS,
        largura: vs.largura,
        altura: vs.altura,
        pasp: vs.pasp,
        canais: 0,
        amostras: vs.amostras,
        inicio_midia: d,
        espera: espera(v_ini),
    }];
    if let Some(a) = a_sel.filter(|a| !a.amostras.is_empty()) {
        faixas.push(Faixa { id: 2, codec: a.codec, timescale: a.taxa, largura: 0, altura: 0, pasp: None, canais: a.canais, amostras: a.amostras, inicio_midia: 0, espera: espera(a_ini) });
    }

    let fim_mdat = escrito;
    out.write_all(&moov(&faixas)).map_err(|e| e.to_string())?;
    let mut f = out.into_inner().map_err(|e| e.to_string())?;
    f.seek(SeekFrom::Start(inicio_mdat + 8)).map_err(|e| e.to_string())?;
    f.write_all(&(fim_mdat - inicio_mdat).to_be_bytes()).map_err(|e| e.to_string())?;
    f.sync_all().map_err(|e| e.to_string())?;
    drop(f);
    std::fs::rename(&tmp, destino).map_err(|e| e.to_string())?;

    for (i, (_, lingua, cues)) in legendas.into_iter().enumerate().filter(|(_, l)| !l.2.is_empty()) {
        let srt = destino.with_extension(format!("{}.{}.srt", i + 1, lingua.replace(['/', '\\', '.'], "")));
        if std::fs::write(&srt, para_srt(&cues, origem_t as i64)).is_ok() {
            res.legendas.push(srt.to_string_lossy().into_owned());
        }
    }
    progresso(1000);
    Ok(res)
}

/// Legendas (início, fim em ns, texto) → SRT, no tempo do MP4 (que começa em `origem` ns).
pub fn para_srt(cues: &[(i64, i64, String)], origem: i64) -> String {
    let t = |ns: i64| {
        let ms = ((ns - origem).max(0) / 1_000_000) as u64;
        format!("{:02}:{:02}:{:02},{:03}", ms / 3_600_000, (ms / 60_000) % 60, (ms / 1000) % 60, ms % 1000)
    };
    cues.iter().enumerate().map(|(i, (a, b, txt))| format!("{}\n{} --> {}\n{}\n", i + 1, t(*a), t(*b), txt.trim())).collect::<Vec<_>>().join("\n")
}

/// Codec de vídeo de um AVI (fourcc do BITMAPINFOHEADER da primeira faixa "vids"), para a mensagem honesta.
pub fn codec_avi(cabeca: &[u8]) -> Option<String> {
    let i = cabeca.windows(4).position(|w| w == b"vids")?;
    let j = i + cabeca[i..].windows(4).position(|w| w == b"strf")?;
    let fcc = cabeca.get(j + 8 + 16..j + 8 + 20)?;
    let s: String = fcc.iter().map(|&c| if c.is_ascii_graphic() { c as char } else { ' ' }).collect();
    let s = s.trim().to_ascii_uppercase();
    Some(match s.as_str() {
        "XVID" | "DIVX" | "DX50" | "FMP4" | "MP4V" => "MPEG-4 Parte 2 (XviD/DivX)".to_string(),
        "H264" | "X264" | "AVC1" => "H.264 dentro de AVI".to_string(),
        "MJPG" => "Motion JPEG".to_string(),
        "" => return None,
        _ => s,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tempos_com_quadros_b() {
        // ordem de decodificação I P B B (PTS 0, 3, 1, 2): DTS = 0,1,2,3 e o atraso d = 1 deixa todo ctts ≥ 0
        let (durs, ctts, d) = tempos_video(&[0, 3, 1, 2], 1);
        assert_eq!(durs, [1, 1, 1, 1]);
        assert_eq!((d, ctts), (1, vec![1, 3, 0, 0]));
        // apresentação = DTS + ctts = PTS + d em todas as amostras
        for pts in [vec![0i64, 2, 1], vec![2, 0, 1], vec![1, 0, 2], vec![0, 1, 2]] {
            let (_, c, d) = tempos_video(&pts, 1);
            let mut ord = pts.clone();
            ord.sort();
            for i in 0..pts.len() {
                assert_eq!(ord[i] - ord[0] + c[i] as i64, pts[i] - ord[0] + d as i64);
            }
        }
        assert_eq!(tempos_video(&[0, 1, 2], 5), (vec![1, 1, 1], vec![0, 0, 0], 0));
    }

    #[test]
    fn caixas_tem_tamanho_certo() {
        let c = caixa(b"free", &[1, 2, 3]);
        assert_eq!(c, [0, 0, 0, 11, b'f', b'r', b'e', b'e', 1, 2, 3]);
        let f = caixa_cheia(b"stsc", 0, 1, &[]);
        assert_eq!(f, [0, 0, 0, 12, b's', b't', b's', b'c', 0, 0, 0, 1]);
        assert_eq!(&ftyp()[4..8], b"ftyp");
    }

    #[test]
    fn dac3_de_quadro_51() {
        // 0B77, crc, fscod=0 (48k) frmsizecod=0x1C (448 kbps → bit_rate_code 14), bsid=8, bsmod=0, acmod=7, cmix, surmix, lfe=1
        let mut q = vec![0x0B, 0x77, 0, 0];
        // bits: 00 011100 | 01000 000 | 111 01 01 1
        q.extend_from_slice(&[0b0001_1100, 0b0100_0000, 0b1110_1011, 0b1000_0000]);
        let d = dac3(&q).unwrap();
        let v = ((d[0] as u32) << 16) | ((d[1] as u32) << 8) | d[2] as u32;
        assert_eq!(v >> 22, 0); // fscod
        assert_eq!((v >> 17) & 0x1F, 8); // bsid
        assert_eq!((v >> 11) & 7, 7); // acmod
        assert_eq!((v >> 10) & 1, 1); // lfe
        assert_eq!((v >> 5) & 0x1F, 14); // bit_rate_code
        assert!(dac3(&[0, 0, 0]).is_none());
    }

    #[test]
    fn asc_e_taxas() {
        assert_eq!(asc_sintetico("A_AAC/MPEG4/LC", 48000, 2), vec![0x11, 0x90]);
        assert_eq!(taxa_asc(&[0x11, 0x90]), Some(48000));
        assert_eq!(taxa_asc(&[0x12, 0x10]), Some(44100));
        assert_eq!(amostras_mp3(&[0xFF, 0xFB]), 1152);
        assert_eq!(amostras_mp3(&[0xFF, 0xF3]), 576);
    }

    #[test]
    fn quadro_chave_avc_e_hevc() {
        assert!(quadro_chave(&[0, 0, 0, 2, 0x65, 0x88], 4, false)); // IDR
        assert!(!quadro_chave(&[0, 0, 0, 2, 0x41, 0x9A], 4, false)); // fatia P
        assert!(quadro_chave(&[0, 0, 0, 1, 0x09, 0, 0, 0, 2, 0x65, 0], 4, false)); // AUD + IDR
        assert!(quadro_chave(&[0, 0, 0, 2, 19 << 1, 1], 4, true)); // IDR_W_RADL
        assert!(!quadro_chave(&[0, 0, 0, 2, 1 << 1, 1], 4, true));
    }

    #[test]
    fn moov_com_duas_faixas() {
        let a = |n: u64| Amostra { pos: 100 + n * 10, tam: 10, dur: 3000, cts: 0, sync: n == 0 };
        let v = Faixa { id: 1, codec: Codec::Avc(vec![1, 0x64, 0, 0x1F, 0xFF, 0xE0, 0]), timescale: 90000, largura: 1920, altura: 800, pasp: None, canais: 0, amostras: (0..30).map(a).collect(), inicio_midia: 0, espera: 0 };
        let s = Faixa { id: 2, codec: Codec::Aac(vec![0x11, 0x90]), timescale: 48000, largura: 0, altura: 0, pasp: None, canais: 2, amostras: (0..47).map(|n| Amostra { pos: 1000 + n, tam: 1, dur: 1024, cts: 0, sync: true }).collect(), inicio_midia: 0, espera: 20 };
        let m = moov(&[v, s]);
        assert_eq!(&m[4..8], b"moov");
        assert_eq!(u32::from_be_bytes([m[0], m[1], m[2], m[3]]) as usize, m.len());
        for t in [b"mvhd", b"trak", b"avc1", b"avcC", b"mp4a", b"esds", b"stss", b"co64", b"elst"] {
            assert!(m.windows(4).any(|w| w == t), "falta {}", String::from_utf8_lossy(t));
        }
        // duração do filme: a maior faixa (áudio: 47 × 1024 / 48000 = 1002 ms + 20 ms de espera)
        let i = m.windows(4).position(|w| w == b"mvhd").unwrap();
        let dur = u32::from_be_bytes([m[i + 20], m[i + 21], m[i + 22], m[i + 23]]);
        assert_eq!(dur, 1022);
    }

    #[test]
    fn srt_e_avi() {
        let s = para_srt(&[(2_000_000_000, 3_500_000_000, "Olá\n".into())], 1_000_000_000);
        assert_eq!(s, "1\n00:00:01,000 --> 00:00:02,500\nOlá\n");
        let mut h = b"RIFF....AVI LIST....strhvids".to_vec();
        h.extend_from_slice(b"xxxxstrf\x28\0\0\0");
        h.extend_from_slice(&[0u8; 16]);
        h.extend_from_slice(b"XVID");
        assert_eq!(codec_avi(&h).as_deref(), Some("MPEG-4 Parte 2 (XviD/DivX)"));
        assert_eq!(nome_codec("A_DTS"), "DTS");
    }

    /// Remux de um arquivo real: `MKV_IN=… MP4_OUT=… cargo test remux_de_arquivo -- --ignored` (o autoteste faz o mesmo no app).
    #[test]
    #[ignore]
    fn remux_de_arquivo() {
        let (Ok(a), Ok(b)) = (std::env::var("MKV_IN"), std::env::var("MP4_OUT")) else { return };
        let r = mkv_para_mp4(Path::new(&a), Path::new(&b), &|_| {}, &AtomicBool::new(false)).unwrap();
        eprintln!("{r:?}");
    }
}
