// Lógica pura da Mesa (decisão #220): grade, posições, ordenação, seleção e nomes. Testada em tests/js/mesa-core.test.mjs.
// Posição = { c, l }: coluna contada a partir da DIREITA e linha a partir do alto, como no Finder. Contar da direita faz
// os ícones acompanharem a borda quando a janela muda de tamanho. Fora da grade, c e l podem ser frações.

export const CHAVE = 'excalibur.mesa'; // o localStorage já é separado por conta
export const TAMANHOS = { pequeno: { w: 84, h: 88, ig: 46 }, medio: { w: 100, h: 106, ig: 60 }, grande: { w: 124, h: 132, ig: 82 } };
export const ORDENS = [['', 'Livre'], ['nome', 'Nome'], ['tipo', 'Tipo'], ['data', 'Data de modificação'], ['tamanho', 'Tamanho']];
export const PADRAO = { mostrar: true, tamanho: 'medio', ordem: '', grade: true, pos: {}, apps: [] };

/** Preferências salvas, com o que faltar ou vier torto trocado pelo padrão. */
export function lerPrefs(texto) {
  let p = {};
  try { p = JSON.parse(texto || '{}') || {}; } catch { p = {}; }
  const pos = {};
  for (const [k, v] of Object.entries(p.pos && typeof p.pos === 'object' ? p.pos : {})) {
    if (Number.isFinite(v?.c) && Number.isFinite(v?.l) && v.c >= 0 && v.l >= 0) pos[k] = { c: v.c, l: v.l };
  }
  return {
    mostrar: p.mostrar !== false, grade: p.grade !== false, pos,
    tamanho: TAMANHOS[p.tamanho] ? p.tamanho : PADRAO.tamanho,
    ordem: ORDENS.some(([id]) => id === p.ordem) ? p.ordem : '',
    apps: Array.isArray(p.apps) ? [...new Set(p.apps.filter((a) => typeof a === 'string'))] : [],
  };
}

/** Quantas colunas e linhas cabem na área. */
export const medidas = (W, H, t) => ({ cols: Math.max(1, Math.floor(W / t.w)), lins: Math.max(1, Math.floor(H / t.h)) });

const cel = (c, l) => `${Math.round(c)},${Math.round(l)}`;

/** Primeira célula livre, de cima para baixo e da direita para a esquerda; null com a Mesa cheia. */
export function celulaLivre(ocupadas, cols, lins) {
  for (let c = 0; c < cols; c++) for (let l = 0; l < lins; l++) if (!ocupadas.has(cel(c, l))) return { c, l };
  return null;
}

/**
 * Posição de cada chave na tela. As salvas que cabem ficam onde estão; as novas e as que não cabem (janela menor) vão para
 * a primeira célula livre, sem mexer no que está salvo. `sobra`: as que não couberam em lugar nenhum.
 */
export function dispor(chaves, salvas, cols, lins) {
  const pos = new Map(), ocupadas = new Set(), espera = [], sobra = [];
  for (const k of chaves) {
    const p = salvas[k];
    if (p && p.c <= cols - 1 && p.l <= lins - 1 && !ocupadas.has(cel(p.c, p.l))) { pos.set(k, { c: p.c, l: p.l }); ocupadas.add(cel(p.c, p.l)); } else espera.push(k);
  }
  for (const k of espera) {
    const p = celulaLivre(ocupadas, cols, lins);
    if (!p) { sobra.push(k); continue; }
    pos.set(k, p); ocupadas.add(cel(p.c, p.l));
  }
  return { pos, sobra };
}

const texto = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
/** Ordena itens { nome, tipo, is_dir, modified, size, app }: apps, depois pastas, depois arquivos, como na lista do Acervo. */
export function ordenar(itens, ordem) {
  const grupo = (i) => (i.app ? 0 : i.is_dir ? 1 : 2);
  const por = {
    data: (a, b) => (b.modified || 0) - (a.modified || 0), tamanho: (a, b) => (b.size || 0) - (a.size || 0),
    tipo: (a, b) => texto.compare(a.tipo || '', b.tipo || ''),
  }[ordem] || (() => 0);
  return itens.slice().sort((a, b) => grupo(a) - grupo(b) || por(a, b) || texto.compare(a.nome, b.nome));
}

/** Posições novas das `chaves` movidas por (dc, dl) colunas e linhas. O bloco inteiro para na borda, sem se desfazer. */
export function mover(pos, chaves, dc, dl, cols, lins, grade = true) {
  const l = chaves.filter((k) => pos.has(k)).map((k) => [k, pos.get(k)]);
  if (!l.length) return {};
  const lim = (d, vs, max) => Math.max(-Math.min(...vs), Math.min(max - Math.max(...vs), d));
  let x = lim(dc, l.map(([, p]) => p.c), cols - 1), y = lim(dl, l.map(([, p]) => p.l), lins - 1);
  if (grade) { x = Math.round(x); y = Math.round(y); }
  const r = {}, movidas = new Set(l.map(([k]) => k));
  const ocupadas = new Set([...pos].filter(([k]) => !movidas.has(k)).map(([, p]) => cel(p.c, p.l)));
  for (const [k, p] of l) {
    let q = { c: p.c + x, l: p.l + y };
    if (grade) {
      q = { c: Math.round(q.c), l: Math.round(q.l) };
      if (ocupadas.has(cel(q.c, q.l))) q = maisPerto(ocupadas, q, cols, lins) || p;
    }
    ocupadas.add(cel(q.c, q.l));
    r[k] = q;
  }
  return r;
}

/** Célula livre mais próxima de `alvo`. */
export function maisPerto(ocupadas, alvo, cols, lins) {
  let melhor = null, d = Infinity;
  for (let c = 0; c < cols; c++) for (let l = 0; l < lins; l++) {
    const x = (c - alvo.c) ** 2 + (l - alvo.l) ** 2;
    if (x < d && !ocupadas.has(cel(c, l))) { d = x; melhor = { c, l }; }
  }
  return melhor;
}

/** Encaixa tudo na grade, cada ícone na célula livre mais próxima de onde está. */
export function arrumar(pos, cols, lins) {
  const r = {}, ocupadas = new Set();
  for (const [k, p] of pos) {
    const q = maisPerto(ocupadas, p, cols, lins);
    if (q) { r[k] = q; ocupadas.add(cel(q.c, q.l)); }
  }
  return r;
}

/** Ícone vizinho pelas setas: o mais próximo naquela direção, preferindo o que está alinhado. */
export function vizinho(pos, de, tecla) {
  const chaves = [...pos.keys()];
  const p = pos.get(de);
  if (!p) return chaves[0] ?? null;
  const [dc, dl] = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[tecla] || [0, 0];
  let melhor = null, nota = Infinity;
  for (const k of chaves) {
    const q = pos.get(k), x = q.c - p.c, y = q.l - p.l, frente = x * dc + y * dl;
    if (k === de || frente <= 0.25) continue;
    const n = frente + 3 * Math.abs(dc ? y : x);
    if (n < nota) { nota = n; melhor = k; }
  }
  return melhor;
}

/** Seleção depois de um clique: ⌘ soma ou tira; ⇧ estende da âncora até ali, na ordem visual; sem nada, só o clicado. */
export function selecionar(sel, k, ordem, ancora, { somar = false, estender = false } = {}) {
  if (estender && ancora != null && ordem.includes(ancora)) {
    const [a, b] = [ordem.indexOf(ancora), ordem.indexOf(k)].sort((x, y) => x - y);
    return new Set([...(somar ? sel : []), ...ordem.slice(a, b + 1)]);
  }
  if (!somar) return new Set([k]);
  const s = new Set(sel);
  if (!s.delete(k)) s.add(k);
  return s;
}

/** Ordem de leitura: de cima para baixo, da direita para a esquerda (a mesma em que os ícones entram). */
export const leitura = (pos) => [...pos].sort((a, b) => Math.round(a[1].c) - Math.round(b[1].c) || a[1].l - b[1].l).map(([k]) => k);

export const cruza = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** "Nova pasta", "Nova pasta 2"…: o primeiro nome que ninguém usa (o disco do Mac não distingue maiúsculas). */
export function nomeLivre(nomes, base, ext = '') {
  const usados = new Set(nomes.map((n) => n.toLocaleLowerCase('pt-BR')));
  for (let i = 1; ; i++) {
    const n = (i > 1 ? `${base} ${i}` : base) + ext;
    if (!usados.has(n.toLocaleLowerCase('pt-BR'))) return n;
  }
}

/** Fim do trecho do nome que entra selecionado ao renomear: tudo menos a extensão (pastas: tudo). */
export function fimDoNome(nome, pasta = false) {
  const p = nome.lastIndexOf('.');
  return pasta || p <= 0 ? nome.length : p;
}

/** Motivo para recusar um nome, ou '' se serve. */
export function nomeRuim(n) {
  if (!n.trim()) return 'O nome não pode ficar vazio.';
  if (/[/\\:]/.test(n)) return 'O nome não pode ter /, \\ nem :.';
  if (n.startsWith('.')) return 'Um nome que começa com ponto fica oculto. Escolha outro.';
  return '';
}
