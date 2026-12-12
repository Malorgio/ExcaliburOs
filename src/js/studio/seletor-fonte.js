// Seletor de família de fonte com prévia: cada nome aparece desenhado na própria fonte, no tamanho escolhido em
// Texto › Tamanho da visualização de fontes. Sem prévia (tamanho 0) vira a lista comum do sistema.
import { el, clear } from '../util.js';
import { lista } from './ui.js';

export const TAMANHOS_PREVIA = { small: ['Pequeno', 11], medium: ['Médio', 14], large: ['Grande', 18], extraLarge: ['Extragrande', 24], huge: ['Enorme', 32] };
const CHAVE = 'studio-previa-fonte';
export const tamanhoPrevia = () => { const k = localStorage.getItem(CHAVE); return k in TAMANHOS_PREVIA ? k : 'medium'; };
export const definirTamanhoPrevia = (k) => { if (k in TAMANHOS_PREVIA) localStorage.setItem(CHAVE, k); };

/** Botão que abre a lista de famílias com prévia. `fontes` é a lista de nomes; `on(nome)` ao escolher. */
export function seletorFonte({ valor, fontes, on, larg, dica = 'Família da fonte', tam }) {
  const px = TAMANHOS_PREVIA[tam || tamanhoPrevia()]?.[1];
  const nomes = [...new Set([valor, ...(fontes || [])])].filter(Boolean);
  if (!px) return lista({ valor, opcoes: nomes, larg, dica, on });
  const b = el('button', { type: 'button', class: 'es-fonte-btn', title: dica, 'aria-label': `${dica}: ${valor}`, 'aria-haspopup': 'listbox', style: larg ? `width:${larg}px` : null, text: valor });
  let pop = null;
  const fechar = () => { pop?.remove(); pop = null; document.removeEventListener('pointerdown', fora, true); b.setAttribute('aria-expanded', 'false'); };
  const fora = (e) => { if (pop && !pop.contains(e.target) && e.target !== b) fechar(); };
  const escolher = (n) => { fechar(); b.textContent = n; b.setAttribute('aria-label', `${dica}: ${n}`); on?.(n); b.focus(); };
  b.onclick = () => {
    if (pop) return fechar();
    const busca = el('input', { type: 'search', class: 'es-fonte-busca', placeholder: 'Procurar fonte', 'aria-label': 'Procurar fonte' }), li = el('div', { class: 'es-fonte-lista', role: 'listbox', 'aria-label': dica });
    let atual = Math.max(0, nomes.indexOf(valor)), vis = [];
    const marca = () => { li.querySelectorAll('[role=option]').forEach((o, i) => { const s = i === atual; o.setAttribute('aria-selected', String(s)); o.classList.toggle('on', s); if (s) o.scrollIntoView({ block: 'nearest' }); }); };
    const pinta = () => { const q = busca.value.trim().toLowerCase(); vis = nomes.filter((n) => !q || n.toLowerCase().includes(q)).slice(0, 400); clear(li); atual = Math.min(Math.max(0, vis.indexOf(b.textContent)), Math.max(0, vis.length - 1)); vis.forEach((n) => { const o = el('div', { role: 'option', class: 'es-fonte-op', tabindex: '-1', title: n, onclick: () => escolher(n) }, el('span', { class: 'nm', text: n }), el('span', { class: 'amostra', style: `font-family:"${n.replace(/["\\]/g, '')}";font-size:${px}px`, text: 'Abc' })); li.append(o); }); if (!vis.length) li.append(el('p', { class: 'muted es-nota', text: 'Nenhuma fonte com esse nome.' })); marca(); };
    busca.oninput = pinta;
    busca.onkeydown = (e) => { if (e.key === 'ArrowDown') { atual = Math.min(vis.length - 1, atual + 1); marca(); e.preventDefault(); } else if (e.key === 'ArrowUp') { atual = Math.max(0, atual - 1); marca(); e.preventDefault(); } else if (e.key === 'Enter' && vis[atual]) { escolher(vis[atual]); e.preventDefault(); } else if (e.key === 'Escape') { fechar(); b.focus(); e.preventDefault(); e.stopPropagation(); } };
    pop = el('div', { class: 'es-fonte-pop' }, busca, li); document.body.append(pop);
    const r = b.getBoundingClientRect(), alt = Math.min(360, innerHeight - 16); pop.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 300))}px`; pop.style.top = `${r.bottom + 4 + alt > innerHeight ? Math.max(8, r.top - alt - 4) : r.bottom + 4}px`; pop.style.maxHeight = `${alt}px`;
    pinta(); b.setAttribute('aria-expanded', 'true'); document.addEventListener('pointerdown', fora, true); busca.focus();
  };
  const n = el('span', { class: 'es-campo' }, b); n.definir = (v) => { b.textContent = v; }; return n;
}
