// Núcleo puro do Escritório › PDF (decisão #171): posições na página, tamanhos, ordem das páginas e nomes de saída.
// Sem DOM: testado por tests/js/pdf-core.test.mjs. As áreas são frações da página a partir do canto de cima à esquerda,
// como o Rust (pdf_edit.rs) espera.

/** As 9 posições da grade 3 × 3, na ordem de leitura. */
export const POSICOES = [
  ['tl', 'Em cima, à esquerda'], ['tc', 'Em cima, no centro'], ['tr', 'Em cima, à direita'],
  ['ml', 'No meio, à esquerda'], ['mc', 'No centro'], ['mr', 'No meio, à direita'],
  ['bl', 'Embaixo, à esquerda'], ['bc', 'Embaixo, no centro'], ['br', 'Embaixo, à direita'],
];

/** Tamanho (fração da largura e da altura da página) de cada tipo de marca. */
export const TAMANHOS = {
  nota: { w: 0.05, h: 0.035 },
  texto: { w: 0.42, h: 0.08 },
  realce: { w: 0.6, h: 0.03 },
  assinatura: { w: 0.32, h: 0.09 },
};

export const MARGEM = 0.06;

/** Área { x, y, w, h } para uma posição da grade e um tipo de marca, dentro das margens. */
export function areaDe(pos, tipo) {
  const t = TAMANHOS[tipo];
  if (!t) throw new Error(`Tipo desconhecido: ${tipo}`);
  if (!POSICOES.some(([id]) => id === pos)) throw new Error(`Posição desconhecida: ${pos}`);
  const col = pos[1] === 'l' ? 0 : pos[1] === 'c' ? 1 : 2;
  const lin = pos[0] === 't' ? 0 : pos[0] === 'm' ? 1 : 2;
  const x = col === 0 ? MARGEM : col === 1 ? (1 - t.w) / 2 : 1 - MARGEM - t.w;
  const y = lin === 0 ? MARGEM : lin === 1 ? (1 - t.h) / 2 : 1 - MARGEM - t.h;
  return { x: arred(x), y: arred(y), w: t.w, h: t.h };
}

const arred = (v) => Math.round(v * 10000) / 10000;

/** A área cabe na página? (o Rust confere de novo; aqui é para avisar antes) */
export function areaValida(a) {
  const ok = (v) => Number.isFinite(v) && v >= 0 && v <= 1;
  return !!a && ok(a.x) && ok(a.y) && ok(a.w) && ok(a.h) && a.w > 0 && a.h > 0 && a.x + a.w <= 1.0001 && a.y + a.h <= 1.0001;
}

/** "Contrato.pdf" + "assinado" → "Contrato (assinado).pdf"; tira um sufixo anterior igual para não empilhar. */
export function nomeSaida(caminho, sufixo) {
  const nome = String(caminho || 'Documento.pdf').split(/[\\/]/).pop() || 'Documento.pdf';
  const base = nome.replace(/\.pdf$/i, '').replace(/ \((assinado|anotado|páginas|juntos)( \d+)?\)$/i, '');
  return `${base || 'Documento'} (${sufixo}).pdf`;
}

/** Pasta do arquivo (para sugerir o destino ao lado do original). */
export const pastaDe = (caminho) => String(caminho || '').replace(/[\\/][^\\/]*$/, '');

/** Move o item i em d posições, sem sair da lista. Devolve uma cópia. */
export function mover(lista, i, d) {
  const j = i + d;
  if (i < 0 || i >= lista.length || j < 0 || j >= lista.length) return lista.slice();
  const c = lista.slice();
  const [x] = c.splice(i, 1);
  c.splice(j, 0, x);
  return c;
}

/** Estado inicial das páginas a partir do pdf_info: cada uma com o número original, giro extra e se sai. */
export const paginasDe = (info) => (info?.paginas || []).map((p, i) => ({ n: i + 1, giro: 0, sai: false, largura: p.largura, altura: p.altura, rotacao: p.rotacao }));

/** O que o pdf_paginas recebe: a ordem (sem as excluídas) e os giros (pela numeração original). */
export function planoPaginas(paginas) {
  const ordem = paginas.filter((p) => !p.sai).map((p) => p.n);
  const giros = paginas.filter((p) => !p.sai && p.giro % 360 !== 0).map((p) => ({ pagina: p.n, graus: ((p.giro % 360) + 360) % 360 }));
  return { ordem, giros };
}

/** Houve mudança nas páginas? (para habilitar o botão e avisar ao fechar) */
export function paginasMudaram(paginas) {
  return paginas.some((p, i) => p.sai || p.giro % 360 !== 0 || p.n !== i + 1);
}

/** Giro somado, sempre em 0, 90, 180 ou 270. */
export const girar = (atual, graus) => ((((atual + graus) % 360) + 360) % 360);

/** Tamanho em cm para mostrar (1 pt = 1/72 pol). "21 × 29,7 cm" */
export function tamanhoCm(largura, altura) {
  const cm = (pt) => (Math.round((pt / 72) * 2.54 * 10) / 10).toLocaleString('pt-BR');
  return `${cm(largura)} × ${cm(altura)} cm`;
}

/** Nome de um formato conhecido, com folga de 2 pt (A4, Carta, Ofício, A3, A5). */
export function formato(largura, altura) {
  const [a, b] = [Math.min(largura, altura), Math.max(largura, altura)];
  const F = [['A4', 595.3, 841.9], ['Carta', 612, 792], ['Ofício', 612, 1008], ['A3', 841.9, 1190.6], ['A5', 419.5, 595.3]];
  const f = F.find(([, w, h]) => Math.abs(a - w) <= 2 && Math.abs(b - h) <= 2);
  return f ? `${f[0]}${largura > altura ? ' deitada' : ''}` : '';
}

/** Anotação pronta para o pdf_anotar: a área marcada na página ou, sem ela, uma posição da grade. Lança erro com a
 *  mensagem para o usuário. */
export function notaDe({ tipo, pagina, pos, area = null, texto = '', cor = null }, total) {
  if (!TAMANHOS[tipo] || tipo === 'assinatura') throw new Error('Escolha nota, texto ou realce.');
  const n = Number(pagina);
  if (!Number.isInteger(n) || n < 1 || n > total) throw new Error(`Escolha uma página de 1 a ${total}.`);
  const t = String(texto).trim();
  if ((tipo === 'nota' || tipo === 'texto') && !t) throw new Error(tipo === 'nota' ? 'Escreva o texto da nota.' : 'Escreva o texto que vai na página.');
  if (t.length > 4000) throw new Error('Texto longo demais (até 4.000 caracteres).');
  const c = cor && /^#[0-9a-f]{6}$/i.test(cor) ? cor : null;
  return { pagina: n, tipo, area: area || areaDe(pos, tipo), texto: t, cor: c };
}

export const ROTULO_TIPO = { nota: 'Nota', texto: 'Texto', realce: 'Realce' };

/** Uma linha curta para a lista de anotações pendentes. */
export function resumoNota(n) {
  const pos = POSICOES.find(([id]) => {
    const a = areaDe(id, n.tipo);
    return a.x === n.area.x && a.y === n.area.y;
  })?.[1]?.toLowerCase(), onde = pos ? `, ${pos}` : '';
  const txt = n.texto ? ` · “${n.texto.length > 40 ? n.texto.slice(0, 39) + '…' : n.texto}”` : '';
  return `${ROTULO_TIPO[n.tipo]} na página ${n.pagina}${onde}${txt}`;
}

// ---------------------------------------------------------------- navegação e zoom (decisão #229)

export const ZOOMS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
const PT = 96 / 72; // 1 pt do PDF em px de CSS, com zoom de 100%

/** Tamanho da página como aparece: o /Rotate do arquivo já conta; o giro ainda não salvo, não. */
export const deitada = (p) => (((p.rotacao || 0) % 180) + 180) % 180 === 90;
export const medida = (p) => (deitada(p) ? { w: p.altura, h: p.largura } : { w: p.largura, h: p.altura });

/** Escala para o modo: 'largura' e 'pagina' cabem no espaço dado (`colunas` lado a lado, `vao` entre elas); número = zoom. */
export function escalaDe(modo, p, { w, h }, colunas = 1, vao = 16) {
  if (typeof modo === 'number') return Math.min(4, Math.max(0.1, modo));
  const m = medida(p), larg = (w - vao * (colunas + 1)) / colunas / (m.w * PT), alt = (h - vao * 2) / (m.h * PT);
  return Math.min(4, Math.max(0.1, modo === 'pagina' ? Math.min(larg, alt) : larg));
}
export const emPx = (p, escala) => { const m = medida(p); return { w: Math.round(m.w * PT * escala), h: Math.round(m.h * PT * escala) }; };
/** Próximo degrau de zoom a partir da escala atual. */
export function degrau(escala, d) {
  return d > 0 ? ZOOMS.find((z) => z > escala + 0.01) || ZOOMS.at(-1) : [...ZOOMS].reverse().find((z) => z < escala - 0.01) || ZOOMS[0];
}
/** Página que ocupa o ponto `y` da rolagem, pelos topos de cada folha (crescentes). Devolve o índice. */
export function paginaEm(topos, y) {
  let a = 0, b = topos.length - 1;
  while (a < b) { const m = (a + b + 1) >> 1; if (topos[m] <= y) a = m; else b = m - 1; }
  return Math.max(0, a);
}
/** O que a pessoa digitou no campo de página → número válido, ou null. */
export function paginaDigitada(t, total) { const n = parseInt(String(t).trim(), 10); return Number.isFinite(n) && total ? Math.min(total, Math.max(1, n)) : null; }

/** Leva as páginas escolhidas (por `n`) para antes da posição `para`, mantendo a ordem entre elas. */
export function moverPara(lista, ns, para) {
  const sai = new Set(ns), antes = lista.slice(0, para).filter((p) => !sai.has(p.n)).length, resto = lista.filter((p) => !sai.has(p.n));
  return [...resto.slice(0, antes), ...lista.filter((p) => sai.has(p.n)), ...resto.slice(antes)];
}

const apara = (a) => { const x = Math.min(1, Math.max(0, a.x)), y = Math.min(1, Math.max(0, a.y)); return { x: arred(x), y: arred(y), w: arred(Math.min(a.w, 1 - x)), h: arred(Math.min(a.h, 1 - y)) }; };
/** Área de uma marca do tipo com o centro no ponto clicado, inteira dentro da página. */
export function areaEm(x, y, tipo) { const t = TAMANHOS[tipo]; return apara({ x: Math.min(1 - t.w, Math.max(0, x - t.w / 2)), y: Math.min(1 - t.h, Math.max(0, y - t.h / 2)), w: t.w, h: t.h }); }
/** Área entre dois cantos arrastados, em qualquer direção; null se for só um tremor do ponteiro. */
export function areaEntre(a, b) { const r = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }; return r.w < 0.01 && r.h < 0.005 ? null : apara({ ...r, w: Math.max(r.w, 0.01), h: Math.max(r.h, 0.008) }); }

/** Da página como aparece para a página sem o /Rotate, que é o que o pdf_edit.rs espera. `naTela` faz o caminho de volta. */
export function semGiro(a, graus) {
  const { x, y, w, h } = a;
  const r = { 0: a, 90: { x: y, y: 1 - x - w, w: h, h: w }, 180: { x: 1 - x - w, y: 1 - y - h, w, h }, 270: { x: 1 - y - h, y: x, w: h, h: w } }[girar(graus || 0, 0)];
  return apara(r);
}
export const naTela = (a, graus) => semGiro(a, girar(-(graus || 0), 0));
