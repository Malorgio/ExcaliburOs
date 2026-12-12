// Listas e grades virtuais do Taliesin (decisão #114): só as linhas visíveis existem no DOM, então milhares de faixas
// ou filmes rolam leves. Altura de linha fixa; a grade recalcula colunas quando a janela muda de tamanho.
import { el, clear } from '../util.js';
import { janela, grade } from './taliesin-core.js';

/**
 * Lista virtual dentro de `scroller`. `linha(i)` devolve o nó da linha i (posicionado aqui).
 * Devolve { atualizar(n), focar(i), destruir() }.
 */
export function listaVirtual(scroller, { n, alt, linha, papel = 'listbox', rotulo = '', aoPintar = null }) {
  const corpo = el('div', { class: 'tl-v', role: papel, 'aria-label': rotulo, style: `height:${n * alt}px` });
  clear(scroller).append(corpo);
  let total = n, raf = 0, feitos = new Map();
  const pintar = () => {
    raf = 0;
    const { ini, fim } = janela(scroller.scrollTop, scroller.clientHeight || 600, alt, total);
    for (const [i, nodo] of feitos) if (i < ini || i >= fim) { nodo.remove(); feitos.delete(i); }
    for (let i = ini; i < fim; i++) {
      if (feitos.has(i)) continue;
      const nodo = linha(i);
      nodo.style.top = `${i * alt}px`; nodo.style.height = `${alt}px`;
      nodo.dataset.i = String(i);
      corpo.append(nodo); feitos.set(i, nodo);
    }
    aoPintar?.();
  };
  const agendar = () => { if (!raf) raf = requestAnimationFrame(pintar); };
  scroller.addEventListener('scroll', agendar, { passive: true });
  const ro = new ResizeObserver(agendar); ro.observe(scroller);
  pintar();
  return {
    atualizar(novo = total) { total = novo; corpo.style.height = `${total * alt}px`; for (const x of feitos.values()) x.remove(); feitos.clear(); pintar(); },
    focar(i) {
      if (i < 0 || i >= total) return;
      const top = i * alt;
      if (top < scroller.scrollTop) scroller.scrollTop = top; else if (top + alt > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = top + alt - scroller.clientHeight;
      pintar(); feitos.get(i)?.focus();
    },
    destruir() { scroller.removeEventListener('scroll', agendar); ro.disconnect(); cancelAnimationFrame(raf); },
  };
}

/**
 * Grade virtual de cartões (álbuns, filmes): as linhas da grade são virtualizadas; `cartao(i, larg)` devolve o cartão.
 * `proporcao` = altura da imagem / largura; `extra` = altura do texto abaixo dela.
 */
export function gradeVirtual(scroller, { n, min = 160, gap = 16, proporcao = 1, extra = 48, cartao, rotulo = '' }) {
  const corpo = el('div', { class: 'tl-v tl-v-grade', role: 'listbox', 'aria-label': rotulo });
  clear(scroller).append(corpo);
  let g = { cols: 1, larg: min }, altLinha = 0, feitos = new Map(), raf = 0, ultimaLarg = -1;
  const medir = () => {
    const w = (scroller.clientWidth || 800) - 32;
    if (w === ultimaLarg) return false;
    ultimaLarg = w; g = grade(w, min, gap);
    altLinha = Math.round(g.larg * proporcao + extra + gap);
    corpo.style.height = `${Math.ceil(n / g.cols) * altLinha + 16}px`;
    for (const x of feitos.values()) x.remove();
    feitos.clear();
    return true;
  };
  const pintar = () => {
    raf = 0; medir();
    const linhas = Math.ceil(n / g.cols);
    const { ini, fim } = janela(scroller.scrollTop, scroller.clientHeight || 600, altLinha, linhas, 2);
    for (const [r, nodo] of feitos) if (r < ini || r >= fim) { nodo.remove(); feitos.delete(r); }
    for (let r = ini; r < fim; r++) {
      if (feitos.has(r)) continue;
      const linha = el('div', { class: 'tl-v-linha', role: 'presentation', style: `top:${r * altLinha + 16}px;gap:${gap}px` });
      for (let c = 0; c < g.cols; c++) {
        const i = r * g.cols + c;
        if (i >= n) break;
        const k = cartao(i, g.larg); k.style.width = `${g.larg}px`; k.dataset.i = String(i);
        linha.append(k);
      }
      corpo.append(linha); feitos.set(r, linha);
    }
  };
  const agendar = () => { if (!raf) raf = requestAnimationFrame(pintar); };
  scroller.addEventListener('scroll', agendar, { passive: true });
  const ro = new ResizeObserver(agendar); ro.observe(scroller);
  pintar();
  return {
    colunas: () => g.cols,
    focar(i) {
      const r = Math.floor(i / g.cols), top = r * altLinha;
      if (top < scroller.scrollTop) scroller.scrollTop = top; else if (top + altLinha > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = top + altLinha - scroller.clientHeight;
      pintar(); corpo.querySelector(`[data-i="${i}"]`)?.focus();
    },
    destruir() { scroller.removeEventListener('scroll', agendar); ro.disconnect(); cancelAnimationFrame(raf); },
  };
}
