// App Grafo (decisão #245): a parte sem DOM, testada em tests/js/grafo-mapa.test.mjs.
export const TIPOS = [
  ['nota', 'Notas', 'Nota'], ['pessoa', 'Pessoas', 'Pessoa'], ['evento', 'Agenda', 'Compromisso'], ['lembrete', 'Lembretes', 'Lembrete'],
  ['cartao', 'Fluxo', 'Cartão do Fluxo'], ['arquivo', 'Arquivos', 'Arquivo'], ['etiqueta', 'Etiquetas', 'Etiqueta'],
];
export const semAcento = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Para cada item, quem está ligado a ele e por quê: [[{ i, motivo }]]. */
export function vizinhanca(mapa) {
  const v = mapa.nos.map(() => []);
  for (const l of mapa.ligacoes) { v[l.de].push({ i: l.para, motivo: l.motivo }); v[l.para].push({ i: l.de, motivo: l.motivo }); }
  return v;
}

/** Quantos itens há de cada tipo (só os tipos que existem), na ordem de TIPOS. */
export const contar = (mapa) => TIPOS.map(([tipo, nome]) => ({ tipo, nome, n: mapa.nos.filter((x) => x.tipo === tipo).length })).filter((t) => t.n);

/**
 * O que a lista mostra: índices dos ligados ou dos soltos, sem os tipos escondidos e com todas as palavras da busca.
 * Ligado = tem ao menos uma ligação com algo que não está escondido. Ligados: do mais ligado ao menos; soltos: por nome.
 */
export function listar(mapa, viz, { soltos = false, ocultos = new Set(), termo = '' } = {}) {
  const palavras = semAcento(termo).split(/\s+/).filter(Boolean);
  const grau = (i) => viz[i].filter((x) => !ocultos.has(mapa.nos[x.i].tipo)).length;
  const r = [];
  mapa.nos.forEach((n, i) => {
    if (ocultos.has(n.tipo)) return;
    const g = grau(i), alvo = semAcento(`${n.titulo} ${n.detalhe}`);
    if ((g === 0) === soltos && palavras.every((p) => alvo.includes(p))) r.push({ i, g });
  });
  const nome = (x) => mapa.nos[x.i].titulo;
  return r.sort((a, b) => b.g - a.g || nome(a).localeCompare(nome(b), 'pt-BR', { sensitivity: 'base' })).map((x) => x.i);
}

/** Pontos de partida numa espiral: sempre os mesmos para a mesma lista, sem nenhum em cima do outro. */
export const espiral = (n) => Array.from({ length: n }, (_, k) => { const r = 26 * Math.sqrt(k + 0.5), a = k * 2.39996; return { x: r * Math.cos(a), y: r * Math.sin(a), vx: 0, vy: 0 }; });

/**
 * Um passo do arranjo. `P`: pontos { x, y, vx, vy, preso? }; `L`: pares [a, b]; `calor` de 1 a 0.
 * A repulsão só olha os vizinhos numa grade, então o custo cresce com o número de itens, não com o quadrado dele.
 */
export function passo(P, L, calor, { celula = 170, mola = 80 } = {}) {
  const grade = new Map(), chave = (x, y) => x * 73856093 ^ y * 19349663;
  P.forEach((p, i) => { p.cx = Math.floor(p.x / celula); p.cy = Math.floor(p.y / celula); const k = chave(p.cx, p.cy), c = grade.get(k); if (c) c.push(i); else grade.set(k, [i]); });
  P.forEach((p, i) => {
    for (let gx = -1; gx <= 1; gx++) for (let gy = -1; gy <= 1; gy++) {
      for (const j of grade.get(chave(p.cx + gx, p.cy + gy)) || []) {
        if (j <= i) continue;
        const q = P[j]; let dx = p.x - q.x, dy = p.y - q.y, d2 = dx * dx + dy * dy;
        if (d2 > celula * celula) continue;
        if (d2 < 1) { dx = (i % 7) - 3 || 1; dy = (j % 5) - 2 || 1; d2 = dx * dx + dy * dy; }
        const f = Math.min(6, 1700 / d2) * calor, d = Math.sqrt(d2);
        p.vx += dx / d * f; p.vy += dy / d * f; q.vx -= dx / d * f; q.vy -= dy / d * f;
      }
    }
  });
  const grau = new Array(P.length).fill(0);
  for (const [a, b] of L) { grau[a]++; grau[b]++; }
  for (const [a, b] of L) {
    const p = P[a], q = P[b], dx = q.x - p.x, dy = q.y - p.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
    const f = (d - mola) * 0.12 * calor / Math.sqrt(Math.min(grau[a], grau[b])), t = grau[b] / (grau[a] + grau[b]); // quem tem mais ligações anda menos
    p.vx += dx / d * f * t; p.vy += dy / d * f * t; q.vx -= dx / d * f * (1 - t); q.vy -= dy / d * f * (1 - t);
  }
  for (const p of P) {
    p.vx -= p.x * 0.006 * calor; p.vy -= p.y * 0.006 * calor; p.vx *= 0.72; p.vy *= 0.72;
    if (p.preso) { p.vx = p.vy = 0; continue; }
    p.x += p.vx; p.y += p.vy;
  }
}

/** Zoom e posição para caber tudo: { k, x, y } (tela = ponto × k + x|y). */
export function enquadrar(P, w, h, margem = 48) {
  if (!P.length) return { k: 1, x: w / 2, y: h / 2 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of P) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  const k = Math.max(0.08, Math.min(1.5, (w - 2 * margem) / Math.max(1, x1 - x0), (h - 2 * margem) / Math.max(1, y1 - y0)));
  return { k, x: w / 2 - k * (x0 + x1) / 2, y: h / 2 - k * (y0 + y1) / 2 };
}
/** Aproxima mantendo parado o ponto da tela (px, py). */
export function zoom(v, fator, px, py) {
  const k = Math.max(0.08, Math.min(4, v.k * fator)), r = k / v.k;
  return { k, x: px - (px - v.x) * r, y: py - (py - v.y) * r };
}
export const raio = (g) => 4.5 + Math.min(9, Math.sqrt(g) * 2);
