// Funções puras do Taliesin (player de áudio e vídeo; sem DOM): testadas em tests/js/taliesin-core.test.mjs.
// O motor é o <video>/<audio> do WebKit do macOS: só listamos como "toca" o que ele de fato reproduz.

export const VIDEO_OK = ['mp4', 'm4v', 'mov', 'webm'];
export const AUDIO_OK = ['mp3', 'm4a', 'aac', 'wav', 'flac', 'aif', 'aiff', 'caf'];
/** Formatos comuns que o WebKit não decodifica: aparecem na fila com aviso, nunca "tocando" de mentira. */
export const NAO_TOCA = ['mkv', 'avi', 'wmv', 'flv', 'mpg', 'mpeg', 'ts', 'm2ts', 'vob', 'ogg', 'ogv', 'oga', 'opus', 'wma', 'ape', 'rmvb', '3gp'];
export const LEGENDAS = ['srt', 'vtt', 'ass', 'ssa'];

export const extensao = (p) => (/\.([a-z0-9]{1,5})$/i.exec(String(p || '')) || [])[1]?.toLowerCase() || '';
export const nomeArquivo = (p) => String(p || '').split(/[\\/]/).pop() || '';
export const semExtensao = (n) => n.replace(/\.[^.]+$/, '');

/** { kind: 'video'|'audio'|null, toca: bool } */
export function tipoMidia(p) {
  const e = extensao(p);
  if (VIDEO_OK.includes(e)) return { kind: 'video', toca: true };
  if (AUDIO_OK.includes(e)) return { kind: 'audio', toca: true };
  if (NAO_TOCA.includes(e)) return { kind: ['ogg', 'oga', 'opus', 'wma', 'ape'].includes(e) ? 'audio' : 'video', toca: false };
  return { kind: null, toca: false };
}

/** Segundos → "m:ss" ou "h:mm:ss". */
export function fmtTempo(s) {
  if (!Number.isFinite(s) || s < 0) return '0:00';
  s = Math.floor(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** "00:01:02,345" / "1:02.5" → segundos. */
export function lerTempo(t) {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(String(t).trim());
  if (!m) return null;
  return (Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3]) + Number((m[4] || '0').padEnd(3, '0')) / 1000;
}

const vttTempo = (s) => {
  const ms = Math.round(s * 1000), h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), sec = Math.floor((ms % 60000) / 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
};
// texto da legenda vai para um <track> (o navegador trata como texto); tiramos as marcas de estilo do SRT/ASS
const limparTexto = (t) => t.replace(/\{\\[^}]*\}/g, '').replace(/<(?!\/?(?:i|b|u)>)[^>]*>/gi, '').replace(/\\N/g, '\n');

/** Legenda .srt (ou .ass/.ssa, só o texto) → WebVTT com `atraso` (segundos) aplicado. Linhas quebradas são toleradas. */
export function paraVtt(texto, ext = 'srt', atraso = 0) {
  const cues = [];
  const src = String(texto || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  if (ext === 'vtt') {
    if (!atraso) return src.startsWith('WEBVTT') ? src : 'WEBVTT\n\n' + src;
    for (const bloco of src.split(/\n\n+/)) {
      const m = /([\d:.]+)\s*-->\s*([\d:.]+)(.*)\n([\s\S]*)/.exec(bloco);
      if (m) cues.push([lerTempo(m[1]), lerTempo(m[2]), m[4]]);
    }
  } else if (ext === 'ass' || ext === 'ssa') {
    for (const l of src.split('\n')) {
      if (!l.startsWith('Dialogue:')) continue;
      const p = l.slice(9).split(',');
      if (p.length < 10) continue;
      cues.push([lerTempo(p[1]), lerTempo(p[2]), limparTexto(p.slice(9).join(','))]);
    }
  } else {
    for (const bloco of src.split(/\n\n+/)) {
      const m = /(\d[\d:,.]*)\s*-->\s*(\d[\d:,.]*)[^\n]*\n([\s\S]*)/.exec(bloco);
      if (m) cues.push([lerTempo(m[1]), lerTempo(m[2]), limparTexto(m[3].trim())]);
    }
  }
  return 'WEBVTT\n\n' + cues.filter(([a, b, t]) => a != null && b != null && t)
    .map(([a, b, t]) => [Math.max(0, a + atraso), Math.max(0, b + atraso), t])
    .filter(([a, b]) => b > a)
    .map(([a, b, t], i) => `${i + 1}\n${vttTempo(a)} --> ${vttTempo(b)}\n${t.replace(/-->/g, '→')}`).join('\n\n') + '\n';
}

/** Legendas da mesma pasta que combinam com o vídeo ("Filme.mkv" ↔ "Filme.srt", "Filme.pt-BR.srt"), melhores primeiro. */
export function legendasPara(video, candidatos) {
  const base = semExtensao(nomeArquivo(video)).toLowerCase();
  const nota = (p) => {
    const n = semExtensao(nomeArquivo(p)).toLowerCase();
    if (n === base) return 3;
    if (n.startsWith(base + '.')) return /\.(pt|por|pt-br|ptbr)$/.test(n) ? 2.5 : 2;
    return 0;
  };
  return candidatos.filter((p) => LEGENDAS.includes(extensao(p)) && nota(p) > 0).sort((a, b) => nota(b) - nota(a) || a.localeCompare(b));
}

/** Próximo índice da fila. repetir: 'nao' | 'um' | 'todos'. `ordem` = permutação quando aleatório. null = fim. */
export function proximo(i, n, { repetir = 'nao', ordem = null, passo = 1 } = {}) {
  if (!n) return null;
  if (repetir === 'um' && passo === 1) return i;
  const seq = ordem || Array.from({ length: n }, (_, k) => k);
  const pos = seq.indexOf(i);
  let j = pos + passo;
  if (j >= n || j < 0) { if (repetir === 'todos') j = (j + n) % n; else return null; }
  return seq[j];
}

/** Permutação embaralhada (Fisher–Yates) começando por `primeiro`. `rnd` injetável para teste. */
export function embaralhar(n, primeiro = 0, rnd = Math.random) {
  const v = Array.from({ length: n }, (_, k) => k).filter((k) => k !== primeiro);
  for (let k = v.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [v[k], v[j]] = [v[j], v[k]]; }
  return n ? [primeiro, ...v] : [];
}

/** Velocidades oferecidas (IINA usa ⌘[ ⌘] para ×0,5 / ×2). */
export const VELOCIDADES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3, 4];
export const limitarVelocidade = (v) => Math.min(4, Math.max(0.25, Math.round(v * 100) / 100));

/** Filtro CSS dos ajustes de imagem (brilho/contraste/saturação/matiz/gama aproximado em %). */
export function filtroVideo({ brilho = 100, contraste = 100, saturacao = 100, matiz = 0 } = {}) {
  const c = (v, a, b) => Math.min(b, Math.max(a, Number(v) || 0));
  return `brightness(${c(brilho, 0, 200)}%) contrast(${c(contraste, 0, 200)}%) saturate(${c(saturacao, 0, 300)}%) hue-rotate(${c(matiz, -180, 180)}deg)`;
}

// ---------------------------------------------------------------- biblioteca, fila e editor (decisão #114)

/** Linhas visíveis de uma lista virtual (altura fixa por linha), com folga acima e abaixo. */
export function janela(scrollTop, altura, alt, n, folga = 6) {
  if (!n || alt <= 0) return { ini: 0, fim: 0 };
  const ini = Math.max(0, Math.floor(scrollTop / alt) - folga);
  const fim = Math.min(n, Math.ceil((scrollTop + altura) / alt) + folga);
  return { ini, fim };
}

/** Colunas e largura dos cartões de uma grade que preenche `largura` (cartão com no mínimo `min` px). */
export function grade(largura, min = 150, gap = 14) {
  const cols = Math.max(1, Math.floor((largura + gap) / (min + gap)));
  return { cols, larg: Math.floor((largura - gap * (cols - 1)) / cols) };
}

/** Duração somada da fila: { secs, faltam } (itens sem duração conhecida, abertos de fora da biblioteca). */
export function duracaoFila(fila) {
  let secs = 0, faltam = 0;
  for (const x of fila) { if (x?.dur > 0) secs += x.dur; else faltam++; }
  return { secs, faltam };
}

/** "2 h 05 min", "48 min", "35 s". */
export function fmtLonga(s) {
  if (!Number.isFinite(s) || s <= 0) return '0 min';
  if (s < 60) return `${Math.round(s)} s`;
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
}

/**
 * Move `de` para a posição `para` (índice antes da remoção, como num arrastar: soltar entre a e b = índice de b).
 * Devolve { lista, atual } com o índice da faixa tocando (`atual`) acompanhando a mudança.
 */
export function mover(lista, de, para, atual = -1) {
  const v = lista.slice();
  if (de < 0 || de >= v.length) return { lista: v, atual };
  const [x] = v.splice(de, 1);
  const alvo = Math.max(0, Math.min(v.length, para > de ? para - 1 : para));
  v.splice(alvo, 0, x);
  let a = atual;
  if (atual === de) a = alvo;
  else if (atual >= 0) { if (de < atual && alvo >= atual) a = atual - 1; else if (de > atual && alvo <= atual) a = atual + 1; }
  return { lista: v, atual: a };
}

/** Insere `novos` na posição `em` e devolve { lista, atual } com o índice atual corrigido. */
export function inserir(lista, novos, em, atual = -1) {
  const v = lista.slice();
  const k = Math.max(0, Math.min(v.length, em));
  v.splice(k, 0, ...novos);
  return { lista: v, atual: atual >= k ? atual + novos.length : atual };
}

/** Valor comum de um campo em vários itens (editor em lote): o valor, ou `undefined` se diferem. */
export function comum(itens, campo) {
  if (!itens.length) return '';
  const v = itens[0][campo] ?? '';
  return itens.every((x) => (x[campo] ?? '') === v) ? v : undefined;
}

/** Campos alterados no editor: só o que o usuário mexeu vai para o arquivo (em lote, o resto fica como está). */
export function alterados(original, editado) {
  const out = {};
  for (const [k, v] of Object.entries(editado)) {
    const a = original[k] ?? '';
    if (String(v ?? '').trim() !== String(a ?? '').trim()) out[k] = typeof v === 'string' ? v.trim() : v;
  }
  return out;
}

/** Item de fila a partir de uma linha da biblioteca (ou de um caminho solto). */
export function itemFila(x) {
  if (typeof x === 'string') return { path: x, title: semExtensao(nomeArquivo(x)), sub: '', dur: 0, kind: tipoMidia(x).kind || 'video', cover: '' };
  return { path: x.path, title: x.title || semExtensao(nomeArquivo(x.path)), sub: x.kind === 'audio' ? [x.artist, x.album].filter(Boolean).join(' — ') : (x.year ? String(x.year) : ''), dur: x.dur || 0, kind: x.kind, cover: x.cover || x.thumb || '', id: x.id, playable: x.playable };
}

/** O que fazer com um arquivo: 'toca', 'remux' (MKV), 'avi' (explicar o codec) ou 'nao'. */
export function caminhoDeToque(path, playable) {
  const e = extensao(path);
  if (e === 'mkv') return playable === 0 ? 'nao' : 'remux';
  if (e === 'avi') return 'avi';
  return tipoMidia(path).toca ? 'toca' : 'nao';
}

/** Miniplayer (decisão #256): quando abrir ou fechar sozinho, dado o que mudou. */
export function decidirMini({ escondido, antes, tocando, aberto, sozinho, auto }) {
  if (escondido && !antes && tocando && auto && !aberto) return 'abrir';
  if (!escondido && antes && aberto && sozinho) return 'fechar';
  return '';
}
