// Rosto animado da Nova (decisão #116): pisca, dá piscadinhas, mexe a boca quando responde, olha de um lado
// para o outro enquanto pensa e muda de expressão conforme o pedido ou a busca. As animações são CSS
// (styles/nova.css, desligadas com "reduzir movimento"); o único timer é o que encerra a fala, e ele é do rosto.
// Decisão #129: respira, vira a cabeça e os olhos para o ponteiro (um ouvinte por rosto, tirado no destruir) e
// sente cócegas ao ser clicada: ri, brinca e, se insistir, pede trégua.
import { ARTE } from './nova-rosto-arte.js';
import { EXPRESSOES, PISCA, rostoPara, tempoFala, olharPara, cocegas, FIM_COCEGAS } from './nova-rosto-core.js';

const NS = 'http://www.w3.org/2000/svg';
const LUZ = '#8be4e4';
const no = (tag, attrs = {}, ...kids) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  n.append(...kids);
  return n;
};
const traco = ([d, tipo, w]) => (tipo === 's'
  ? no('path', { d, fill: 'none', stroke: LUZ, 'stroke-width': String(w || 3), 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })
  : no('path', { d, fill: LUZ }));
const maxY = (d) => Math.max(...(d.match(/-?[\d.]+/g) || []).filter((_, i) => i % 2).map(Number));

function cabeca() {
  const antena = no('g', { class: 'nr-antena' });
  const g = no('g', { class: 'nr-cabeca' });
  for (const [d, cor] of ARTE.base) {
    const p = no('path', { d, fill: cor });
    // haste e bolinha da antena: tudo que termina bem acima da tela
    if (maxY(d) < ARTE.tela[1] - 25) antena.append(p); else g.append(p);
  }
  g.prepend(antena);
  return g;
}

function rostoDe(expr) {
  const f = ARTE.faces[expr] || ARTE.faces.neutra;
  // olho direito tem um <g> a mais: a piscadinha (só ele) soma com a piscada dos dois
  const olhoE = no('g', { class: 'nr-olho nr-e' }, no('g', { class: 'nr-pisca' }, ...f.e.map(traco)));
  const olhoD = no('g', { class: 'nr-olho nr-d' }, no('g', { class: 'nr-pisca' }, no('g', { class: 'nr-pisca2' }, ...f.d.map(traco))));
  // bocas da fala: fechada, sorriso e aberta, alternadas pelo CSS
  const falas = no('g', { class: 'nr-falas' },
    ...['neutra', 'surpresa', 'sorriso'].map((k, i) => no('g', { class: `nr-fala nr-fala${i}` }, ...ARTE.faces[k].b.map(traco))));
  return no('g', { class: 'nr-rosto' }, no('g', { class: 'nr-olhos' }, olhoE, olhoD), no('g', { class: 'nr-boca' }, ...f.b.map(traco)), falas);
}

/**
 * Cria um rosto. tamanho em px (largura). Devolve:
 * el, expressao(k), fase(f, ctx) — fases de rostoPara —, falar(texto, ctx) e destruir().
 */
export function criarRosto({ tamanho = 96, classe = '' } = {}) {
  const svg = no('svg', { class: `nr ${classe}`.trim(), viewBox: `0 0 ${ARTE.w} ${ARTE.h}`, width: String(tamanho), height: String(Math.round(tamanho * ARTE.h / ARTE.w)), role: 'img', 'aria-label': 'Nova' });
  // camadas: respiração › tremor das cócegas › giro da cabeça › (cabeça, mira dos olhos e boca)
  const mira = no('g', { class: 'nr-mira' });
  const giro = no('g', { class: 'nr-giro' }, cabeca(), mira);
  svg.append(no('g', { class: 'nr-respira' }, no('g', { class: 'nr-treme' }, giro)));
  let atual = '', anim = '', fim = 0;

  // ---- olhar acompanha o ponteiro (só com movimento permitido)
  let raf = 0, px = 0, py = 0, volta = 0;
  const centro = () => { svg.style.setProperty('--gx', '0'); svg.style.setProperty('--gy', '0'); };
  const aplicar = () => {
    raf = 0;
    if (!svg.isConnected) return;
    const r = svg.getBoundingClientRect();
    if (!r.width) return;
    const { gx, gy } = olharPara(px - (r.left + r.width / 2), py - (r.top + r.height * 0.6));
    svg.style.setProperty('--gx', String(gx)); svg.style.setProperty('--gy', String(gy));
  };
  const mover = (e) => {
    px = e.clientX; py = e.clientY;
    if (!raf) raf = requestAnimationFrame(aplicar);
    clearTimeout(volta); volta = setTimeout(centro, 6000); // parado: volta a olhar para a frente
  };
  const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!quieto) { addEventListener('pointermove', mover, { passive: true }); document.documentElement.addEventListener('mouseleave', centro); }

  // ---- cócegas
  let cliques = 0, fimC = 0, antes = null;
  const pararCocegas = () => {
    clearTimeout(fimC); svg.classList.remove('cocegas'); cliques = 0;
    const k = antes; antes = null;
    return k;
  };
  svg.addEventListener('pointerdown', () => {
    cliques++;
    if (antes === null) antes = atual;
    const c = cocegas(cliques);
    svg.style.setProperty('--forca', String(c.forca));
    svg.classList.remove('cocegas'); void svg.getBoundingClientRect(); svg.classList.add('cocegas'); // reinicia o tremor a cada clique
    api.expressao(c.expressao);
    clearTimeout(fimC);
    fimC = setTimeout(() => { const k = pararCocegas(); if (k) api.expressao(k); }, FIM_COCEGAS);
  });
  const api = {
    el: svg,
    expressao(k) {
      if (!ARTE.faces[k]) k = 'neutra';
      if (k !== atual) {
        atual = k;
        mira.replaceChildren(rostoDe(k));
        svg.dataset.x = k;
        svg.toggleAttribute('data-pisca', PISCA.has(k));
      }
      svg.setAttribute('aria-label', `Nova, ${anim === 'pensando' ? 'pensando' : anim === 'falando' ? 'respondendo' : EXPRESSOES[k]}`);
      return api;
    },
    fase(f, ctx = {}) {
      clearTimeout(fim); pararCocegas(); // a conversa manda mais que a brincadeira
      const r = rostoPara(f, ctx);
      anim = r.anim;
      svg.classList.toggle('pensando', anim === 'pensando');
      svg.classList.toggle('falando', anim === 'falando');
      return api.expressao(r.expressao);
    },
    /** Mexe a boca por um tempo proporcional à resposta e termina na expressão que reage ao pedido/resposta. */
    falar(resposta, ctx = {}) {
      api.fase('falando', ctx);
      fim = setTimeout(() => api.fase('pronta', { ...ctx, resposta }), tempoFala(resposta));
      return api;
    },
    destruir() {
      clearTimeout(fim); clearTimeout(volta); pararCocegas(); cancelAnimationFrame(raf);
      removeEventListener('pointermove', mover); document.documentElement.removeEventListener('mouseleave', centro);
      svg.remove();
    },
  };
  return api.expressao('neutra');
}

/** Vários rostos (ex.: o grande da tela vazia e o pequeno da caixa de texto) mexendo juntos. */
export function juntos(...rostos) {
  return {
    rostos,
    fase: (f, ctx) => rostos.forEach((r) => r.fase(f, ctx)),
    falar: (t, ctx) => rostos.forEach((r) => r.falar(t, ctx)),
    destruir: () => rostos.forEach((r) => r.destruir()),
  };
}
