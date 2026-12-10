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

/** Anotação pronta para o pdf_anotar, a partir do formulário. Lança erro com a mensagem para o usuário. */
export function notaDe({ tipo, pagina, pos, texto = '', cor = null }, total) {
  if (!TAMANHOS[tipo] || tipo === 'assinatura') throw new Error('Escolha nota, texto ou realce.');
  const n = Number(pagina);
  if (!Number.isInteger(n) || n < 1 || n > total) throw new Error(`Escolha uma página de 1 a ${total}.`);
  const t = String(texto).trim();
  if ((tipo === 'nota' || tipo === 'texto') && !t) throw new Error(tipo === 'nota' ? 'Escreva o texto da nota.' : 'Escreva o texto que vai na página.');
  if (t.length > 4000) throw new Error('Texto longo demais (até 4.000 caracteres).');
  const c = cor && /^#[0-9a-f]{6}$/i.test(cor) ? cor : null;
  return { pagina: n, tipo, area: areaDe(pos, tipo), texto: t, cor: c };
}

export const ROTULO_TIPO = { nota: 'Nota', texto: 'Texto', realce: 'Realce' };

/** Uma linha curta para a lista de anotações pendentes. */
export function resumoNota(n) {
  const onde = POSICOES.find(([id]) => {
    const a = areaDe(id, n.tipo);
    return a.x === n.area.x && a.y === n.area.y;
  })?.[1]?.toLowerCase() || 'posição própria';
  const txt = n.texto ? ` · “${n.texto.length > 40 ? n.texto.slice(0, 39) + '…' : n.texto}”` : '';
  return `${ROTULO_TIPO[n.tipo]} na página ${n.pagina}, ${onde}${txt}`;
}
