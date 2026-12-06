// Rosto da Nova — regras puras (sem DOM): qual expressão combina com o pedido, a busca ou a resposta.
// Testadas em tests/js/nova-rosto-core.test.mjs.

export const EXPRESSOES = {
  neutra: 'atenta', rindo: 'rindo', feliz: 'feliz', sorriso: 'sorrindo', lingua: 'brincalhona',
  marota: 'marota', surpresa: 'surpresa', apaixonada: 'apaixonada', chorando: 'triste',
};
/** Expressões em que os olhos são bolinhas (piscam); nas outras os olhos já são um desenho próprio. */
export const PISCA = new Set(['neutra', 'feliz', 'sorriso', 'lingua', 'marota', 'surpresa']);

const sem = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Ordem importa: a primeira regra que bate vence. Palavras inteiras (\b) para não pegar pedaços.
const REGRAS = [
  ['chorando', /\b(triste|tristeza|chorar|chorando|choro|morreu|faleceu|falecimento|luto|perdi|saudade|deprimid\w*|sozinh[oa]|desculp\w*|sinto muito|que pena)\b|😢|😭|💔/],
  ['apaixonada', /\b(amo|te amo|adoro|amor|lind[oa]s?|obrigad[oa]|valeu|gratidao|fofo|fofa|parabens|aniversario)\b|❤|♥|😍|🥰/],
  ['rindo', /\b(k{3,}|(?:ha){2,}h?|(?:he){2,}|(?:rs){2,}|lol|piada|engracad[oa]|zoeira|meme)\b|😂|🤣/],
  ['marota', /\b(raiva|bravo|brava|odeio|droga|merda|porcaria|irritad[oa]|chato|chata|briga|vinganca|segredo|esconder|pegadinha)\b|😠|😡|😈/],
  ['surpresa', /\b(uau|nossa|caramba|serio|incrivel|surpresa|socorro|urgente|emergencia|erro|falhou|quebrou|travou|perdido)\b|😮|😱|!{2,}|\?!/],
  ['lingua', /\b(jogo|jogar|brincar|xadrez|gambito|festa|ferias|praia|pizza|chocolate|doce|sorvete|musica|danca|filme|serie)\b|😜|😛/],
  ['feliz', /\b(oi|ola|bom dia|boa tarde|boa noite|eba|oba|otimo|otima|legal|maravilh\w*|perfeito|consegui|deu certo|sucesso|feito)\b|😀|😄|🙂|🎉/],
];

/** Expressão que reage ao texto (pedido, busca ou resposta). Sem nada especial: null (fica a do momento). */
export function reacao(texto) {
  const t = sem(texto);
  if (!t.trim()) return null;
  for (const [k, re] of REGRAS) if (re.test(t)) return k;
  return null;
}

/**
 * Estado do rosto numa fase da conversa.
 * fase: 'parada' | 'digitando' | 'pensando' | 'falando' | 'pronta' | 'erro'
 * Devolve { expressao, anim } — anim: '' | 'pensando' | 'falando'.
 */
export function rostoPara(fase, { pedido = '', resposta = '' } = {}) {
  switch (fase) {
    case 'digitando': return { expressao: reacao(pedido) || 'neutra', anim: '' };
    case 'pensando': return { expressao: 'neutra', anim: 'pensando' };
    case 'falando': return { expressao: reacao(pedido) === 'chorando' ? 'chorando' : 'sorriso', anim: 'falando' };
    case 'pronta': return { expressao: reacao(pedido) || reacao(resposta) || 'sorriso', anim: '' };
    case 'erro': return { expressao: 'surpresa', anim: '' };
    default: return { expressao: 'neutra', anim: '' };
  }
}

/** Quanto tempo (ms) a boca mexe para uma resposta: ~45 ms por caractere, entre 0,8 s e 6 s. */
export const tempoFala = (texto) => Math.max(800, Math.min(6000, String(texto || '').length * 45));

/**
 * Para onde a Nova olha (decisão #129): vetor do centro do rosto até o ponteiro, em px, vira {gx, gy} com
 * comprimento até 1. Perto do rosto o olhar é proporcional; a partir de `raio` px fica no máximo.
 */
export function olharPara(dx, dy, raio = 360) {
  const k = 1 / Math.max(raio, Math.hypot(dx, dy) || 0);
  const r = (v) => Math.round(v * k * 1000) / 1000 || 0;
  return { gx: r(dx), gy: r(dy) };
}

/** Reação às cócegas pelo número de cliques seguidos: ri, depois brinca, depois pede trégua. */
export function cocegas(n) {
  if (n >= 7) return { expressao: 'marota', forca: 1 };
  if (n >= 4) return { expressao: 'lingua', forca: 0.8 };
  return { expressao: 'rindo', forca: n >= 2 ? 0.6 : 0.4 };
}
/** Quanto tempo (ms) depois do último clique ela volta ao normal. */
export const FIM_COCEGAS = 1300;
