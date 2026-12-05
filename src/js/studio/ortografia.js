// Ortografia dos editores: usa o corretor do sistema (sem rede) e um dicionário próprio, guardado neste computador.
import { invoke } from '../api.js';
import { el, clear } from '../util.js';
import { janela, dialogo } from './ui.js';

const K = 'studio-dicionario', dic = () => { try { return JSON.parse(localStorage.getItem(K)) || []; } catch { return []; } };
export const adicionar = (p) => localStorage.setItem(K, JSON.stringify([...new Set([...dic(), p])].sort((a, b) => a.localeCompare(b))));
export async function editarDicionario(A) { const v = await dialogo(A.host, { titulo: 'Dicionário', larg: 380, campos: [{ k: 't', tipo: 'area', rotulo: 'Palavras aceitas (uma por linha)', padrao: dic().join('\n') }] }); if (v) localStorage.setItem(K, JSON.stringify([...new Set(v.t.split('\n').map((x) => x.trim()).filter(Boolean))])); A.aoPref?.(); }

/** Tira da lista o que o usuário mandou ignorar. Puro. */
export function filtrar(erros, t, { ignMai, ignNum, lista = [] }) {
  const s = new Set(lista.map((x) => x.toLowerCase()));
  return erros.map(([a, n]) => ({ a, b: a + n, p: t.slice(a, a + n) })).filter((x) => /\p{L}/u.test(x.p) && !s.has(x.p.toLowerCase()) && !(ignMai && x.p.length > 1 && x.p === x.p.toUpperCase()) && !(ignNum && /\d/.test(x.p)));
}
const limpo = (t) => t.replace(/[-]/g, ' '); // caracteres especiais da Página não são letras
export async function conferir(t, pref) { if (!t.trim()) return []; const r = await invoke('studio_ortografia', { texto: limpo(t), idioma: pref.idioma }); return filtrar(r.erros, t, { ...pref, lista: dic() }); }

/** Troca `"` e `'` digitados pelas aspas certas conforme o que vem antes. Puro. */
export const aspas = (c, antes) => { const abre = !antes || /[\s([{“‘—–-]/.test(antes); return c === '"' ? (abre ? '“' : '”') : c === "'" ? (abre ? '‘' : '’') : c; };
/** Palavra logo antes do cursor → correção da lista do usuário ("errado = certo"). Mantém a maiúscula inicial. Puro. */
export function autocorrigir(palavra, trocas) {
  for (const l of trocas.split('\n')) { const [a, b] = l.split('=').map((x) => x?.trim()); if (!a || !b || a.toLowerCase() !== palavra.toLowerCase()) continue; return palavra[0] !== palavra[0].toLowerCase() ? b[0].toUpperCase() + b.slice(1) : b; } return null;
}
/** Liga aspas e autocorreção num campo de texto do editor (Foto e Vetor). */
export function ligarCampo(a, A) {
  a.spellcheck = !!A.pref.dinamica; a.lang = A.pref.idioma.replace('_', '-');
  a.addEventListener('beforeinput', (e) => {
    if (e.inputType !== 'insertText' || !e.data || e.isComposing) return; const p = a.selectionStart, ant = a.value.slice(0, p);
    if (A.pref.aspas && /^["']$/.test(e.data)) { e.preventDefault(); a.setRangeText(aspas(e.data, ant.slice(-1)), p, a.selectionEnd, 'end'); a.dispatchEvent(new Event('input')); } else if (A.pref.auto && /[\s.,;:!?]/.test(e.data)) { const w = /[\p{L}]+$/u.exec(ant)?.[0], c = w && autocorrigir(w, A.pref.trocas); if (c) a.setRangeText(c, p - w.length, p, 'end'); }
  });
}

/**
 * Janela “Verificar ortografia”. blocos() → [{ t, trocar(a, b, novo), mostrar(a, b) }], relido a cada passo.
 * `fim(n)` roda ao fechar, com quantas trocas foram feitas.
 */
export async function verificar(A, blocos, fim) {
  const ign = new Set(), L = await invoke('studio_ortografia', { texto: '', idioma: A.pref.idioma }).catch((e) => { A.erro(e); return null; }); if (!L) return;
  let bi = 0, pos = 0, at = null, n = 0, vez = 0;
  const pal = el('strong', { text: '…' }), novo = el('input', { 'aria-label': 'Alterar para' }), li = el('div', { class: 'es-lista', style: 'height:150px' }), bt = (t, f, c = '') => el('button', { class: 'btn ' + c, text: t, onclick: f });
  const nomes = new Intl.DisplayNames(['pt-BR'], { type: 'language' }), idi = el('select', { 'aria-label': 'Idioma', onchange: () => { A.pref.idioma = idi.value; bi = pos = 0; prox(); } }, ...L.idiomas.map((x) => { let r = x; try { r = nomes.of(x.replace('_', '-')); } catch { /* código */ } return el('option', { value: x, text: r, selected: x === A.pref.idioma || null }); }));
  const trocar = (b, x, t) => { b.trocar(x.a, x.b, t); n++; };
  const prox = async () => {
    const v = ++vez; at = null; bs.forEach((b) => (b.disabled = true)); const l = blocos();
    try { for (; bi < l.length; bi++, pos = 0) { const e = (await conferir(l[bi].t, A.pref)).find((x) => x.a >= pos && !ign.has(x.p)); if (v !== vez) return; if (e) { at = e; break; } } } catch (e) { A.erro(e); return fechar(); }
    clear(li); if (!at) { pal.textContent = 'Verificação concluída.'; novo.value = ''; return; }
    pal.textContent = at.p; l[bi].mostrar?.(at.a, at.b); bs.forEach((b) => (b.disabled = false)); novo.value = at.p; const s = await invoke('studio_sugestoes', { palavra: at.p, idioma: A.pref.idioma }).catch(() => []); if (v !== vez) return;
    if (s[0]) novo.value = s[0]; for (const x of s) li.append(el('div', { class: 'es-li' + (x === s[0] ? ' on' : ''), onclick: (e) => { novo.value = x; li.querySelector('.on')?.classList.remove('on'); e.currentTarget.classList.add('on'); }, ondblclick: () => alterar() }, el('span', { class: 'nm', text: x }))); if (!s.length) li.append(el('p', { class: 'muted es-nota', text: 'Sem sugestões.' })); novo.focus(); novo.select();
  };
  const alterar = () => { if (!at) return; const b = blocos()[bi]; pos = at.a + novo.value.length; trocar(b, at, novo.value); prox(); };
  const tudo = async () => { const p = at.p, t = novo.value; for (let i = 0; i < blocos().length; i++) for (const x of (await conferir(blocos()[i].t, A.pref)).filter((e) => e.p === p).reverse()) trocar(blocos()[i], x, t); prox(); };
  const bs = [bt('Ignorar', () => { pos = at.b; prox(); }), bt('Ignorar tudo', () => { ign.add(at.p); prox(); }), bt('Alterar', alterar, 'primary'), bt('Alterar tudo', tudo), bt('Adicionar', () => { adicionar(at.p); prox(); })];
  const fechar = () => { vez++; removeEventListener('keydown', tecla, true); j.fechar(); fim?.(n); A.casca.focar(); }, tecla = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); fechar(); } else if (e.key === 'Enter' && e.target === novo) { e.preventDefault(); e.stopImmediatePropagation(); alterar(); } };
  const j = janela(A.host, 'Verificar ortografia', el('div', { class: 'row', style: 'gap:14px;align-items:flex-start' }, el('div', { class: 'es-form grow', style: 'min-width:0' }, el('div', { class: 'es-campo largo' }, el('span', { class: 'es-lb', text: 'Não encontrada' }), pal), el('label', { class: 'es-campo largo' }, el('span', { class: 'es-lb', text: 'Alterar para' }), novo), li, el('label', { class: 'es-campo largo' }, el('span', { class: 'es-lb', text: 'Idioma' }), idi)), el('div', { class: 'es-col', style: 'display:flex;flex-direction:column;gap:6px' }, ...bs)), { larg: 500, botoes: [el('span', { class: 'grow' }), bt('Concluído', () => fechar())] });
  addEventListener('keydown', tecla, true); prox();
}
