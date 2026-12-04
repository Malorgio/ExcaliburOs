// Impressão dos três editores: cada página vira uma imagem (ou SVG) numa folha própria e o sistema abre o diálogo de impressão.
import { invoke } from '../api.js';
import { el } from '../util.js';
/** paginas: [{ src, w, h }] com w e h em mm. caber: reduz para a folha; senão sai no tamanho real. */
export async function imprimir(paginas, { caber = true } = {}) {
  const larg = paginas[0].w > paginas[0].h, css = el('style', { text: `@page { size: ${larg ? 'A4 landscape' : 'A4'}; margin: 8mm; }` });
  const no = el('div', { class: 'es-impressao' }, ...paginas.map((p) => el('div', { class: 'fl' }, el('img', { src: p.src, style: caber ? null : `width:${p.w}mm;height:${p.h}mm;max-width:none;max-height:none` })))); document.head.append(css); document.body.append(no); document.body.classList.add('es-imprimindo');
  // a folha (invisível na tela) fica até a pessoa voltar a mexer no app: o diálogo do sistema ainda lê a página depois que o comando volta
  const limpar = () => { removeEventListener('pointerdown', limpar, true); removeEventListener('keydown', limpar, true); for (const q of paginas) if (q.src.startsWith('blob:')) URL.revokeObjectURL(q.src); no.remove(); css.remove(); document.body.classList.remove('es-imprimindo'); };
  try { await Promise.all([...no.querySelectorAll('img')].map((i) => i.decode())); await invoke('doc_print'); addEventListener('pointerdown', limpar, true); addEventListener('keydown', limpar, true); } catch (e) { limpar(); throw e; }
}
