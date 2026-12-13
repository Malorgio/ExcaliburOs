// Formatação do Notas (decisão #236): funções puras de texto → texto, sem DOM. O arquivo continua Markdown comum,
// que o Obsidian e o Bear abrem. Cada função recebe o texto e a seleção [a, b] e devolve { t, a, b }.

/** Cores do marca-texto: o emoji depois de `==` é a convenção do Bear; sem emoji é o amarelo. */
export const CORES = [['amarelo', 'Amarelo', ''], ['verde', 'Verde', '🟢'], ['vermelho', 'Vermelho', '🔴'], ['azul', 'Azul', '🔵'], ['roxo', 'Roxo', '🟣']];

/** Põe ou tira um par de marcas em volta da seleção (ou da palavra sob o cursor). */
export function envolver(t, a, b, abre, fecha = abre) {
  if (a === b) { // sem seleção: a palavra tocada pelo cursor
    const letra = /[\p{L}\p{N}_-]/u;
    while (a > 0 && letra.test(t[a - 1])) a--;
    while (b < t.length && letra.test(t[b])) b++;
  }
  while (a < b && /\s/.test(t[a])) a++; // `** x**` não é negrito: os espaços ficam fora
  while (b > a && /\s/.test(t[b - 1])) b--;
  const dentro = t.slice(a, b), na = abre.length, nf = fecha.length;
  // `*` sozinho não pode confundir-se com a metade de um `**`
  const asteriscos = (i, d) => { let n = 0; while (t[i] === '*') { n++; i += d; } return n; };
  const casa = abre === '*' ? (e, d) => e % 2 === 1 && d % 2 === 1 : abre === '**' ? (e, d) => e >= 2 && d >= 2 : () => true;
  if (t.slice(a - na, a) === abre && a >= na && t.slice(b, b + nf) === fecha && casa(asteriscos(a - 1, -1), asteriscos(b, 1))) {
    return { t: t.slice(0, a - na) + dentro + t.slice(b + nf), a: a - na, b: b - na };
  }
  if (b - a >= na + nf && dentro.startsWith(abre) && dentro.endsWith(fecha) && casa(asteriscos(a, 1), asteriscos(b - 1, -1))) {
    return { t: t.slice(0, a) + dentro.slice(na, dentro.length - nf) + t.slice(b), a, b: b - na - nf };
  }
  return { t: t.slice(0, a) + abre + dentro + fecha + t.slice(b), a: a + na, b: b + na };
}

/** Marca-texto: trocar de cor não empilha marcas; `cor` nula tira. */
export function marcar(t, a, b, emoji) {
  const re = /==(🟢|🔴|🔵|🟣)?([^=\n]+)==/gu;
  for (let m; (m = re.exec(t));) {
    if (m.index > a || m.index + m[0].length < b) continue;
    const novo = emoji == null || (m[1] || '') === emoji ? m[2] : `==${emoji}${m[2]}==`, ini = m.index + (novo === m[2] ? 0 : 2 + emoji.length);
    return { t: t.slice(0, m.index) + novo + t.slice(m.index + m[0].length), a: ini, b: ini + m[2].length };
  }
  return emoji == null ? { t, a, b } : envolver(t, a, b, '==' + emoji, '==');
}

/** Aplica `f(linha, i)` às linhas tocadas pela seleção e devolve as linhas inteiras selecionadas. */
function linhas(t, a, b, f) {
  const ini = t.lastIndexOf('\n', a - 1) + 1;
  if (b > a && t[b - 1] === '\n') b--;
  let fim = t.indexOf('\n', b); if (fim < 0) fim = t.length;
  const velhas = t.slice(ini, fim).split('\n'), novas = velhas.map(f), novo = novas.join('\n');
  if (a === b) { const c = Math.max(ini, a + novo.length - (fim - ini)); return { t: t.slice(0, ini) + novo + t.slice(fim), a: c, b: c }; }
  return { t: t.slice(0, ini) + novo + t.slice(fim), a: ini, b: ini + novo.length };
}

/** Título de nível 1 a 6; 0 = texto normal; repetir o mesmo nível volta ao normal. */
export function titulo(t, a, b, n) {
  return linhas(t, a, b, (l) => { const m = /^(#{1,6})\s+/.exec(l), corpo = m ? l.slice(m[0].length) : l; return n && m?.[1].length !== n ? `${'#'.repeat(n)} ${corpo}` : corpo; });
}

const ITEM = /^(\s*)(?:([-*+])\s+\[([ xX])\]\s+|([-*+])\s+|(\d+)[.)]\s+)/;
const tipoDe = (l) => { const m = ITEM.exec(l); return !m ? null : m[2] ? 'tarefa' : m[4] ? 'marcador' : 'numero'; };
/** 'tarefa' (- [ ]), 'marcador' (-), 'numero' (1.); se todas as linhas já são desse tipo, tira. */
export function lista(t, a, b, tipo) {
  const ini = t.lastIndexOf('\n', a - 1) + 1; let fim = t.indexOf('\n', Math.max(a, b - 1)); if (fim < 0) fim = t.length;
  const alvo = t.slice(ini, fim).split('\n').filter((l) => l.trim()), tirar = alvo.length > 0 && alvo.every((l) => tipoDe(l) === tipo);
  let n = 0;
  return linhas(t, a, b, (l) => {
    if (!l.trim() && alvo.length) return l;
    const m = ITEM.exec(l), recuo = m ? m[1] : /^\s*/.exec(l)[0], corpo = m ? l.slice(m[0].length) : l.slice(recuo.length);
    return tirar ? recuo + corpo : recuo + { tarefa: '- [ ] ', marcador: '- ', numero: `${++n}. ` }[tipo] + corpo;
  });
}

export function citar(t, a, b) {
  const ini = t.lastIndexOf('\n', a - 1) + 1; let fim = t.indexOf('\n', Math.max(a, b - 1)); if (fim < 0) fim = t.length;
  const tirar = t.slice(ini, fim).split('\n').every((l) => /^>/.test(l));
  return linhas(t, a, b, (l) => (tirar ? l.replace(/^>\s?/, '') : '> ' + l));
}

/** Um bloco (tabela, régua, código) entra em linhas só dele; `sel` = trecho do bloco que fica selecionado. */
export function bloco(t, a, b, texto, sel = null) {
  const antes = t.slice(0, a), depois = t.slice(b);
  const cola = !antes || antes.endsWith('\n\n') ? '' : antes.endsWith('\n') ? '\n' : '\n\n', fecha = depois.startsWith('\n') ? '\n' : '\n\n';
  const i = antes.length + cola.length, [x, y] = sel || [texto.length + 1, texto.length + 1];
  return { t: antes + cola + texto + fecha + depois, a: i + x, b: i + y };
}
export const tabela = (t, a, b) => bloco(t, b, b, '| Coluna 1 | Coluna 2 | Coluna 3 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |', [2, 10]);
export const regua = (t, a, b) => bloco(t, b, b, '---');
export const codigo = (t, a, b) => (a === b ? bloco(t, a, b, '```\n\n```', [4, 4]) : bloco(t, a, b, '```\n' + t.slice(a, b).replace(/\n$/, '') + '\n```'));

/** Ligação: endereço selecionado pede o texto; texto selecionado pede o endereço. */
export function ligar(t, a, b) {
  const s = t.slice(a, b).replace(/[[\]\n]/g, ' ').trim();
  const url = /^https?:\/\/\S+$/.test(s), novo = url ? `[texto](${s})` : `[${s || 'texto'}](https://)`;
  const x = a + (url || !s ? 1 : novo.length - 9), y = url || !s ? x + 5 : x + 8;
  return { t: t.slice(0, a) + novo + t.slice(b), a: x, b: y };
}
export const inserir = (t, a, b, s) => ({ t: t.slice(0, a) + s + t.slice(b), a: a + s.length, b: a + s.length });

/** Enter dentro de lista, tarefa ou citação continua; num item vazio, sai. Devolve null quando não é o caso. */
export function continuar(t, pos) {
  const ini = t.lastIndexOf('\n', pos - 1) + 1, l = t.slice(ini, pos), m = ITEM.exec(l) || /^(\s*)>\s?/.exec(l);
  if (!m) return null;
  const fimLinha = t.indexOf('\n', pos), resto = t.slice(pos, fimLinha < 0 ? t.length : fimLinha);
  if (!l.slice(m[0].length).trim() && !resto.trim()) return { t: t.slice(0, ini) + t.slice(pos), a: ini, b: ini };
  const marca = m[2] ? `${m[1]}${m[2]} [ ] ` : m[4] ? `${m[1]}${m[4]} ` : m[5] ? `${m[1]}${+m[5] + 1}. ` : `${m[1]}> `;
  return inserir(t, pos, pos, '\n' + marca);
}

/** Marca ou desmarca a tarefa da linha `n` (a caixinha da visualização). */
export function alternarTarefa(t, n) {
  const ls = t.split('\n'); if (ls[n] == null) return t;
  ls[n] = ls[n].replace(/^(\s*[-*+]\s+\[)([ xX])(\])/, (_, x, c, y) => x + (c === ' ' ? 'x' : ' ') + y);
  return ls.join('\n');
}

/** Números do painel de informações. Leitura a 200 palavras por minuto; nota vazia não tem tempo. */
export function estatistica(t) {
  const limpo = t.replace(/^\s*(?:#{1,6}|>|[-*+](?:\s+\[[ xX]\])?|\d+[.)])\s+/gm, '').replace(/<\/?u>|[*_=~`|]+/g, '');
  const palavras = (limpo.match(/[\p{L}\p{N}]+(?:[-'’.,][\p{L}\p{N}]+)*/gu) || []).length;
  return { palavras, caracteres: [...t].length, paragrafos: t.split(/\n\s*\n/).filter((p) => p.trim()).length, minutos: palavras ? Math.max(1, Math.round(palavras / 200)) : 0 };
}

/** Títulos da nota, fora dos blocos de código: [{ nivel, texto, pos }]. */
export function sumario(t) {
  const out = []; let pos = 0, cod = false;
  for (const l of t.split('\n')) {
    if (l.startsWith('```')) cod = !cod;
    const m = !cod && /^(#{1,6})\s+(.+)$/.exec(l);
    if (m) out.push({ nivel: m[1].length, texto: m[2].replace(/[*_`~]|==/g, '').trim(), pos });
    pos += l.length + 1;
  }
  return out;
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const m = (s) => `<i class="nm">${s}</i>`;
function trecho(s) {
  // pedaços de código saem antes, para nada ser interpretado dentro deles
  return s.split(/(`[^`\n]+`)/).map((p, i) => {
    if (i % 2) return `<span class="nc">${esc(p)}</span>`;
    return esc(p)
      .replace(/\*\*([^*\n]+)\*\*/g, (_, x) => `<b>${m('**')}${x}${m('**')}</b>`)
      .replace(/(^|[^*>])\*([^*\n<]+)\*(?!\*)/g, (_, c, x) => `${c}<em>${m('*')}${x}${m('*')}</em>`)
      .replace(/~~([^~\n]+)~~/g, (_, x) => `${m('~~')}<s>${x}</s>${m('~~')}`)
      .replace(/&lt;u&gt;(.+?)&lt;\/u&gt;/g, (_, x) => `${m('&lt;u&gt;')}<u>${x}</u>${m('&lt;/u&gt;')}`)
      .replace(/==(🟢|🔴|🔵|🟣)?([^=\n]+)==/gu, (_, e, x) => `<mark class="mk ${CORES.find((c) => c[2] === (e || ''))[0]}">${m('==' + (e || ''))}${x}${m('==')}</mark>`)
      .replace(/(\[\[[^\]\n]+\]\]|https?:\/\/[^\s)<]+)/g, '<span class="nl">$1</span>')
      .replace(/(^|\s)(#[\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu, '$1<span class="nl">$2</span>');
  }).join('');
}
/** HTML da camada colorida sob o texto: os mesmos caracteres, na mesma ordem, só com estilo. Tudo escapado. */
export function colorir(t) {
  let cod = false;
  return t.split('\n').map((l) => {
    if (l.startsWith('```')) { cod = !cod; return `<span class="nc">${esc(l)}</span>`; }
    if (cod) return `<span class="nc">${esc(l)}</span>`;
    let x = /^(#{1,6}\s+)(.*)$/.exec(l);
    if (x) return `<span class="nh">${m(x[1])}${trecho(x[2])}</span>`;
    x = /^(\s*[-*+]\s+\[[xX]\]\s+)(.*)$/.exec(l);
    if (x) return `<span class="nl">${esc(x[1])}</span><span class="nf">${trecho(x[2])}</span>`;
    x = ITEM.exec(l) || /^>\s?/.exec(l);
    if (x) return `<span class="nl">${esc(x[0])}</span>${trecho(l.slice(x[0].length))}`;
    return trecho(l);
  }).join('\n') + '\n';
}
