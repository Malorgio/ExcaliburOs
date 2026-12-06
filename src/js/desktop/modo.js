// Modo Excalibur (decisão #134): a janela ocupa a tela toda e age como o sistema principal. No macOS a barra de menus e a
// Dock do macOS somem de vez, e ⌘Tab, ⌘H e o menu Apple ficam desligados (o Rust cuida disso); ⌥⌘Esc e o desligar
// continuam valendo. Nos outros sistemas é a tela cheia (F11).
// Entrar: Ajustes › Geral, menu Sistema da Albion, ⌃⌘E (F11 fora do Mac) ou ao abrir, se a preferência estiver ligada.
// Sair: segurar Esc por 2 s (com um anel de progresso), o menu Sistema, o mesmo atalho ou o Ajustes.
// Dentro do modo, ⌘Tab (Alt+Tab fora do Mac; no Mac o ⌥Tab também vale) abre o alternador de janelas do Excalibur
// (decisão #135): segure o modificador, Tab avança, ⇧Tab volta, soltar traz a janela escolhida, Esc cancela.
import { invoke } from '../api.js';
import { el, toast, errMsg, usarCss } from '../util.js';
import * as wm from '../windows/wm.js';
import { iconSvg, APPS } from '../windows/registry.js';
import { ordemAlternar, inicial, passo, teclaAlternador, soltouModificador, fracaoSegurada } from './modo-core.js';

const MAC = /Mac/.test(navigator.platform || navigator.userAgent);
const VISTO = 'exc.modoExcalibur.visto';
const SEGURAR = 2000; // ms segurando Esc para sair
const ATRASO_ANEL = 250; // um toque curto de Esc (fechar um diálogo) não mostra o anel

let ativo = false;
let ocupado = false;
export const estaAtivo = () => ativo;
const travado = () => document.body.classList.contains('locked');

export async function ligar(on) {
  on = !!on;
  if (on === ativo || ocupado) return ativo;
  ocupado = true;
  try {
    await invoke('modo_excalibur', { ligar: on });
    ativo = on;
    usarCss('sob-demanda/modo');
    document.documentElement.classList.toggle('modo-excalibur', on);
    if (on) { ouvir(); primeiraVez(); } else { calar(); fecharAlternador(false); cancelarEsc(); }
    document.dispatchEvent(new CustomEvent('exc-modo', { detail: on }));
  } catch (e) { toast(errMsg(e), true); }
  finally { ocupado = false; }
  return ativo;
}
export const alternar = () => ligar(!ativo);

/** No boot: entra no modo se a preferência "ao abrir" estiver ligada. */
export function iniciar(settings) { if (settings?.modo_excalibur) ligar(true); }

/** Item do menu Sistema da Albion. */
export const itemMenu = () => ativo
  ? { label: 'Sair do Modo Excalibur', kbd: MAC ? '⌃⌘E' : 'F11', action: () => ligar(false) }
  : { label: 'Modo Excalibur', kbd: MAC ? '⌃⌘E' : 'F11', action: () => ligar(true) };

// ---------------------------------------------------------------- primeira vez
function primeiraVez() {
  try { if (localStorage.getItem(VISTO)) return; localStorage.setItem(VISTO, '1'); } catch { /* sem armazenamento: mostra */ }
  const ok = el('button', { class: 'btn primary', type: 'button', text: 'Entendi' });
  const sair = MAC ? 'voltar ao Mac' : 'sair da tela cheia';
  const card = el('div', { class: 'modo-card', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'modo-card-t' },
    el('h2', { id: 'modo-card-t', text: 'Você está no Modo Excalibur' }),
    el('p', { class: 'modo-card-chave' }, el('kbd', { text: 'Esc' }), el('span', { text: ` Segure Esc por 2 s para ${sair}.` })),
    el('p', { class: 'muted', text: MAC
      ? 'Também dá para sair pelo menu Sistema (botão de energia da Albion) ou com ⌃⌘E. Os gestos de Mission Control do trackpad e ⌥⌘Esc continuam do macOS; ⌘Tab passa a mostrar as janelas do Excalibur.'
      : 'Também dá para sair pelo menu Sistema (botão de energia da Albion) ou com F11. Alt+Tab mostra as janelas do Excalibur quando o sistema deixa a tecla chegar a ele.' }),
    el('div', { class: 'modo-card-acoes' }, ok));
  const fechar = () => { card.remove(); removeEventListener('keydown', enter, true); };
  const enter = (e) => { if (e.key === 'Enter') { e.preventDefault(); fechar(); } };
  ok.addEventListener('click', fechar);
  addEventListener('keydown', enter, true);
  document.body.append(card);
  ok.focus();
}

// ---------------------------------------------------------------- teclas enquanto o modo está ligado
let escInicio = null, escRaf = 0, anel = null;
function cancelarEsc() { escInicio = null; cancelAnimationFrame(escRaf); escRaf = 0; anel?.remove(); anel = null; }
function desenharAnel() {
  if (escInicio == null) return;
  const decorrido = performance.now() - escInicio, f = fracaoSegurada(escInicio, performance.now(), SEGURAR);
  if (decorrido >= ATRASO_ANEL && !anel) {
    anel = el('div', { class: 'modo-anel', role: 'status', 'aria-live': 'polite' });
    anel.innerHTML = '<svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true"><circle cx="18" cy="18" r="15" class="fundo"/><circle cx="18" cy="18" r="15" class="prog" pathLength="100"/></svg>'; // SVG estático
    anel.append(el('span', { text: MAC ? 'Segure Esc para voltar ao Mac' : 'Segure Esc para sair da tela cheia' }));
    document.body.append(anel);
  }
  anel?.querySelector('.prog')?.setAttribute('stroke-dashoffset', String(100 - f * 100));
  if (f >= 1) { cancelarEsc(); ligar(false); return; }
  escRaf = requestAnimationFrame(desenharAnel);
}

function aoTeclar(e) {
  if (travado()) return;
  const a = teclaAlternador(e, { mac: MAC, aberto: !!alt });
  if (a) {
    e.preventDefault(); e.stopPropagation();
    if (a === 'abre' || a === 'abre-volta') abrirAlternador(a === 'abre' ? 1 : -1);
    else if (a === 'avanca' || a === 'volta') mover(a === 'avanca' ? 1 : -1);
    else if (a === 'confirma') fecharAlternador(true);
    else if (a === 'cancela') fecharAlternador(false);
    return;
  }
  if (e.key === 'Escape' && !e.repeat && escInicio == null) { escInicio = performance.now(); escRaf = requestAnimationFrame(desenharAnel); }
}
function aoSoltar(e) {
  if (e.key === 'Escape') cancelarEsc();
  if (alt && soltouModificador(e, MAC)) fecharAlternador(true);
}
function aoSair() { cancelarEsc(); fecharAlternador(false); } // trocar de app no meio cancela tudo
function ouvir() { addEventListener('keydown', aoTeclar, true); addEventListener('keyup', aoSoltar, true); addEventListener('blur', aoSair); }
function calar() { removeEventListener('keydown', aoTeclar, true); removeEventListener('keyup', aoSoltar, true); removeEventListener('blur', aoSair); }

// ---------------------------------------------------------------- alternador de janelas (decisão #135)
let alt = null; // { raiz, lista, i, itens }
function abrirAlternador(dir) {
  const lista = ordemAlternar(wm.list(), wm.focusedWin()?.id);
  if (!lista.length) { toast('Nenhuma janela aberta.'); return; }
  usarCss('sob-demanda/modo');
  const anuncio = el('div', { class: 'alt-nome', id: 'alt-nome', 'aria-live': 'polite' });
  const faixa = el('div', { class: 'alt-faixa', role: 'listbox', 'aria-label': 'Janelas do Excalibur', 'aria-orientation': 'horizontal', tabindex: '-1' });
  const itens = lista.map((w, k) => {
    const ico = el('span', { class: 'alt-ico', 'aria-hidden': 'true' }); ico.innerHTML = iconSvg(w.appId); // SVG estático do registro
    const nome = w.titleEl.textContent || APPS[w.appId]?.title || '';
    const item = el('div', { class: 'alt-item' + (w.state === 'min' ? ' min' : ''), role: 'option', id: `alt-${k}`, 'aria-selected': 'false',
      'aria-label': nome + (w.state === 'min' ? ', minimizada' : '') }, ico, el('span', { class: 'alt-rot', text: APPS[w.appId]?.title || nome }));
    item.addEventListener('pointerenter', () => marcar(k));
    item.addEventListener('click', () => { marcar(k); fecharAlternador(true); });
    return item;
  });
  faixa.append(...itens);
  const raiz = el('div', { class: 'alt-raiz' }, el('div', { class: 'alt-painel' }, faixa, anuncio));
  raiz.addEventListener('pointerdown', (e) => { if (e.target === raiz) fecharAlternador(false); });
  document.body.append(raiz);
  wm.pushOverlay();
  alt = { raiz, faixa, anuncio, lista, itens, i: 0 };
  marcar(dir > 0 ? inicial(lista.length) : passo(0, lista.length, -1));
  faixa.focus({ preventScroll: true });
}
function marcar(k) {
  if (!alt) return;
  alt.i = k;
  alt.itens.forEach((x, j) => { x.setAttribute('aria-selected', String(j === k)); x.classList.toggle('sel', j === k); });
  alt.faixa.setAttribute('aria-activedescendant', `alt-${k}`);
  alt.anuncio.textContent = alt.itens[k].getAttribute('aria-label');
  alt.itens[k].scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}
const mover = (dir) => alt && marcar(passo(alt.i, alt.lista.length, dir));
function fecharAlternador(escolher) {
  if (!alt) return;
  const w = alt.lista[alt.i];
  alt.raiz.remove(); alt = null;
  wm.popOverlay();
  if (escolher && w && wm.get(w.id)) wm.focus(w.id);
}

// para o autoteste: abre e anda pelo alternador sem depender de teclas do sistema
export const __alternador = { abrir: abrirAlternador, mover, fechar: fecharAlternador, estado: () => alt && { i: alt.i, n: alt.lista.length, id: alt.lista[alt.i].id } };
