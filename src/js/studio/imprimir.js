// Impressão dos três editores: cada página vira uma imagem (ou SVG) numa folha própria e o sistema abre o diálogo de impressão.
import { invoke } from '../api.js';
import { el } from '../util.js';
/** paginas: [{ src, w, h }] com w e h em mm. caber: reduz para a folha; senão sai no tamanho real. */
export async function imprimir(paginas, { caber = true } = {}) {
  const larg = paginas[0].w > paginas[0].h, css = el('style', { text: `@page { size: ${larg ? 'A4 landscape' : 'A4'}; margin: 8mm; }` });
  const no = el('div', { class: 'es-impressao' }, ...paginas.map((p) => el('div', { class: 'fl' }, el('img', { src: p.src, style: caber ? null : `width:${p.w}mm;height:${p.h}mm;max-width:none;max-height:none` })))); document.head.append(css); document.body.append(no); document.body.classList.add('es-imprimindo');
  try { await Promise.all([...no.querySelectorAll('img')].map((i) => i.decode())); await invoke('doc_print'); } finally { setTimeout(() => { no.remove(); css.remove(); document.body.classList.remove('es-imprimindo'); }, 1500); }
}
