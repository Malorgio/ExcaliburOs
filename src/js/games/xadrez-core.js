// Xadrez — funções puras (testadas em tests/js/xadrez-core.test.mjs). As regras de verdade ficam no Rust (xadrez/regras.rs):
// aqui só o que a tela precisa sem ida ao backend: ler o tabuleiro do FEN, nomes de casas, relógio, barra de avaliação,
// geometria de setas e a forma de um premove (sem checar bloqueio/xeque: isso é conferido quando o premove é jogado).

export const FEN_INICIAL = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export const ARQUIVOS = 'abcdefgh';

/** Casa (a1 = 0 … h8 = 63) ↔ nome. */
export const nomeCasa = (s) => ARQUIVOS[s % 8] + (Math.floor(s / 8) + 1);
export const lerCasa = (t) => {
  if (!/^[a-h][1-8]$/.test(t || '')) return -1;
  return (t.charCodeAt(1) - 49) * 8 + (t.charCodeAt(0) - 97);
};

/** FEN → { casas: Array(64) de 'P','n'… ou null, vez: 'w'|'b', lance: n }. */
export function lerFen(fen) {
  const [tab = '', vez = 'w', , , , n = '1'] = String(fen || '').trim().split(/\s+/);
  const casas = Array(64).fill(null);
  const fileiras = tab.split('/');
  if (fileiras.length !== 8) return null;
  for (let i = 0; i < 8; i++) {
    let c = 0;
    for (const ch of fileiras[i]) {
      if (/\d/.test(ch)) c += Number(ch);
      else if (/[pnbrqkPNBRQK]/.test(ch) && c < 8) { casas[(7 - i) * 8 + c] = ch; c++; }
      else return null;
    }
    if (c !== 8) return null;
  }
  return { casas, vez: vez === 'b' ? 'b' : 'w', lance: Math.max(1, parseInt(n, 10) || 1) };
}

export const corDe = (p) => (p ? (p === p.toUpperCase() ? 'w' : 'b') : null);

/** Material (peões=1, cavalo/bispo=3, torre=5, dama=9) e peças capturadas de cada lado, para o painel. */
const VALOR = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const COMPLETO = { p: 8, n: 2, b: 2, r: 2, q: 1 };
export function material(casas) {
  const conta = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  for (const p of casas) if (p && p.toLowerCase() !== 'k') conta[corDe(p)][p.toLowerCase()]++;
  const soma = (c) => Object.entries(conta[c]).reduce((s, [t, n]) => s + VALOR[t] * n, 0);
  // capturadas POR cada lado = peças do outro que faltam (promoções podem dar negativo: ignora)
  const faltam = (c) => Object.keys(COMPLETO).flatMap((t) => Array(Math.max(0, COMPLETO[t] - conta[c][t])).fill(t));
  return { brancas: soma('w'), pretas: soma('b'), capturadasPorBrancas: faltam('b'), capturadasPorPretas: faltam('w') };
}

/** Lista de SAN → linhas [{ n, w: {san, ply}, b: {san, ply} }]; `preto` = a partida começa com as pretas. */
export function pares(san, lanceInicial = 1, preto = false) {
  const out = [];
  let n = lanceInicial;
  let i = 0;
  if (preto && san.length) { out.push({ n, w: null, b: { san: san[0], ply: 1 } }); i = 1; n++; }
  for (; i < san.length; i += 2) {
    out.push({ n, w: { san: san[i], ply: i + 1 }, b: san[i + 1] ? { san: san[i + 1], ply: i + 2 } : null });
    n++;
  }
  return out;
}

/** ms → "5:03", "0:09.4" (décimos abaixo de 10 s), "1:02:05". */
export function fmtRelogio(ms) {
  const v = Math.max(0, ms || 0);
  if (v < 10000) return `0:0${Math.floor(v / 1000)}.${Math.floor((v % 1000) / 100)}`;
  const s = Math.floor(v / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Relógio com incremento (Fischer). `agora` injetável para teste. */
export function novoRelogio(minutos, incremento, agora = Date.now()) {
  return { w: minutos * 60000, b: minutos * 60000, inc: incremento * 1000, vez: 'w', desde: null, acabou: null, _t: agora };
}
/** Tempo restante de quem está jogando agora (sem mutar). */
export function restante(r, cor, agora = Date.now()) {
  if (r.desde == null || r.vez !== cor || r.acabou) return r[cor];
  return Math.max(0, r[cor] - (agora - r.desde));
}
/** Começa a contar para `cor` (primeiro lance ou depois de um lance). */
export function iniciar(r, cor, agora = Date.now()) { return { ...r, vez: cor, desde: agora }; }
/** Quem jogou (`cor`) paga o tempo gasto, ganha o incremento, e passa a vez. */
export function apertar(r, cor, agora = Date.now()) {
  if (r.acabou) return r;
  const gasto = r.desde != null && r.vez === cor ? agora - r.desde : 0;
  const resto = r[cor] - gasto;
  if (resto <= 0) return { ...r, [cor]: 0, acabou: cor, desde: null };
  const outro = cor === 'w' ? 'b' : 'w';
  return { ...r, [cor]: resto + r.inc, vez: outro, desde: agora };
}
/** Confere se a bandeira caiu; devolve o relógio parado com `acabou` = cor sem tempo. */
export function conferir(r, agora = Date.now()) {
  if (r.acabou || r.desde == null) return r;
  return restante(r, r.vez, agora) <= 0 ? { ...r, [r.vez]: 0, acabou: r.vez, desde: null } : r;
}

/** Avaliação (centipeões ou mate, ponto de vista das brancas) → % da barra branca (0–100). */
export function barraAvaliacao(cp, mate) {
  if (mate != null && mate !== 0) return mate > 0 ? 100 : 0;
  if (mate === 0) return 50;
  const v = Math.max(-2000, Math.min(2000, cp || 0));
  return Math.round((50 + 50 * (2 / (1 + Math.exp(-0.004 * v)) - 1)) * 10) / 10;
}
export function textoAvaliacao(cp, mate) {
  if (mate != null) return mate === 0 ? '#' : `${mate > 0 ? '' : '−'}M${Math.abs(mate)}`;
  const v = (cp || 0) / 100;
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
}

/** Centro da casa em coordenadas 0–8 da tela (com o tabuleiro virado ou não). */
export function centro(s, orient = 'w') {
  const c = s % 8, l = Math.floor(s / 8);
  return orient === 'w' ? { x: c + 0.5, y: 7 - l + 0.5 } : { x: 7 - c + 0.5, y: l + 0.5 };
}
/** Casa sob o ponto (fx, fy em 0–1 do tabuleiro). */
export function casaNoPonto(fx, fy, orient = 'w') {
  if (fx < 0 || fy < 0 || fx >= 1 || fy >= 1) return -1;
  const c = Math.floor(fx * 8), r = Math.floor(fy * 8);
  return orient === 'w' ? (7 - r) * 8 + c : r * 8 + (7 - c);
}
/** Seta de `de` para `para` (unidades de casa), recuada para não cobrir as peças. */
export function seta(de, para, orient = 'w') {
  const a = centro(de, orient), b = centro(para, orient);
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
  const ux = dx / d, uy = dy / d;
  return { x1: a.x + ux * 0.25, y1: a.y + uy * 0.25, x2: b.x - ux * 0.35, y2: b.y - uy * 0.35 };
}

/** O formato de movimento é possível para a peça (premove: ignora bloqueios e xeque, que o motor confere depois)? */
export function formaPossivel(peca, de, para) {
  if (!peca || de === para || de < 0 || para < 0) return false;
  const dc = (para % 8) - (de % 8), dl = Math.floor(para / 8) - Math.floor(de / 8);
  const ac = Math.abs(dc), al = Math.abs(dl);
  switch (peca.toLowerCase()) {
    case 'p': {
      const f = corDe(peca) === 'w' ? 1 : -1, inicio = corDe(peca) === 'w' ? 1 : 6;
      return (dc === 0 && (dl === f || (dl === 2 * f && Math.floor(de / 8) === inicio))) || (ac === 1 && dl === f);
    }
    case 'n': return (ac === 1 && al === 2) || (ac === 2 && al === 1);
    case 'b': return ac === al;
    case 'r': return ac === 0 || al === 0;
    case 'q': return ac === al || ac === 0 || al === 0;
    case 'k': return (ac <= 1 && al <= 1) || (al === 0 && ac === 2);
    default: return false;
  }
}

/** Lance UCI precisa de escolha de promoção? (peão chegando à última fileira) */
export function ehPromocao(peca, para) {
  if (!peca || peca.toLowerCase() !== 'p') return false;
  const l = Math.floor(para / 8);
  return (corDe(peca) === 'w' && l === 7) || (corDe(peca) === 'b' && l === 0);
}

/** Tempo de pensar do computador por nível (1–20), em ms. */
export const tempoMotor = (nivel) => Math.round(150 + Math.min(20, Math.max(1, nivel)) * 60);

/** Estado do problema: o lance do usuário confere com a solução? `daMate`: o lance dá xeque-mate (como no Lichess,
 *  qualquer mate no último lance da solução vale). */
export function conferirProblema(solucao, feitos, lance, daMate = false) {
  const i = feitos.length;
  if (i >= solucao.length) return { ok: false, fim: true };
  const certo = solucao[i] === lance || (daMate && i === solucao.length - 1);
  if (!certo) return { ok: false, fim: false };
  const resposta = solucao[i + 1] || null;
  return { ok: true, resposta, fim: i + (resposta ? 2 : 1) >= solucao.length };
}

/** Nome do nível do computador (1–20), para a pessoa se situar; não é uma categoria oficial de jogador. */
export const nomeNivel = (n) => (n <= 3 ? 'Iniciante' : n <= 7 ? 'Casual' : n <= 12 ? 'Intermediário' : n <= 16 ? 'Avançado' : n < 20 ? 'Muito forte' : 'Força máxima');
