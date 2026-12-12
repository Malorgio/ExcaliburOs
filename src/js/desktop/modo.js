// Modo Excalibur (decisão #134): a janela ocupa a tela toda e age como o sistema principal. No macOS a barra de menus e a
// Dock do macOS somem de vez, e ⌘Tab, ⌘H e o menu Apple ficam desligados (o Rust cuida disso); ⌥⌘Esc e o desligar
// continuam valendo. Nos outros sistemas é a tela cheia (F11).
// Entrar: Ajustes › Geral, menu Sistema da Albion, ⌃⌘E (F11 fora do Mac) ou ao abrir, se a preferência estiver ligada.
// Sair: segurar Esc por 2 s (um disco enche no centro da tela), o menu Sistema, o mesmo atalho ou o Ajustes.
// Dentro do modo, ⌘Tab (Alt+Tab fora do Mac; no Mac o ⌥Tab também vale) abre o alternador de janelas do Excalibur
// (decisão #135): segure o modificador, Tab avança, ⇧Tab volta, soltar traz a janela escolhida, Esc cancela.
import { invoke, listen } from '../api.js';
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
    if (on) { ouvir(); primeiraVez(); } else { calar(); fecharAlternador(false); escInicio = null; }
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
// Segurar Esc (decisão #227): um disco grande no centro enche enquanto a tecla está apertada; cheio, sai. Soltar antes
// esvazia o disco e diz que faltou segurar. Enquanto ele está na tela as páginas nativas saem da frente, senão o cobririam.
let escInicio = null, escRaf = 0, disco = null, discoFim = 0;
function tirarDisco() { clearTimeout(discoFim); discoFim = 0; if (!disco) return; disco.raiz.remove(); disco = null; wm.popOverlay(); }
function porDisco() {
  tirarDisco();
  const raiz = el('div', { class: 'modo-disco' });
  raiz.innerHTML = '<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52" class="fundo"/><circle cx="60" cy="60" r="52" class="prog" pathLength="100"/></svg><kbd aria-hidden="true">esc</kbd>'; // SVG estático
  const texto = el('p', { role: 'status', text: MAC ? 'Continue segurando para voltar ao Mac' : 'Continue segurando para sair' });
  raiz.append(texto);
  document.body.append(raiz);
  wm.pushOverlay();
  disco = { raiz, texto, prog: raiz.querySelector('.prog') };
}
// por estilo, não por atributo: o CSS ganhava do atributo e o anel nunca andava
const encher = (f) => disco?.prog.style.setProperty('stroke-dashoffset', String(100 - f * 100));
function cancelarEsc({ soltou = false } = {}) {
  const tinha = escInicio != null;
  escInicio = null; cancelAnimationFrame(escRaf); escRaf = 0;
  if (!disco || (soltou && !tinha)) return;
  if (!soltou) return tirarDisco();
  disco.raiz.classList.add('soltou'); encher(0);
  disco.texto.textContent = 'Segure até o disco completar';
  discoFim = setTimeout(tirarDisco, 900);
}
function desenharDisco() {
  if (escInicio == null) return;
  const agora = performance.now(), f = fracaoSegurada(escInicio, agora, SEGURAR);
  if (agora - escInicio >= ATRASO_ANEL && (!disco || discoFim)) porDisco();
  encher(f);
  if (f >= 1) { escInicio = null; escRaf = 0; sairPeloEsc(); return; }
  escRaf = requestAnimationFrame(desenharDisco);
}
async function sairPeloEsc() {
  if (disco) { disco.raiz.classList.add('cheio'); disco.texto.textContent = 'Saindo…'; }
  try { await ligar(false); } finally { tirarDisco(); }
}
const apertarEsc = () => { if (ativo && !ocupado && escInicio == null && !travado() && !alt) { escInicio = performance.now(); cancelAnimationFrame(escRaf); escRaf = requestAnimationFrame(desenharDisco); } };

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
  if (e.key === 'Escape') apertarEsc(); // a repetição também vale: se algo interrompeu a contagem, ela recomeça sem soltar a tecla
}
function aoSoltar(e) {
  if (e.key === 'Escape') cancelarEsc({ soltou: true });
  if (alt && soltouModificador(e, MAC)) fecharAlternador(true);
}
function aoSair() { cancelarEsc(); fecharAlternador(false); } // trocar de app no meio cancela tudo
let pararNativo = null; // Esc visto pelo macOS, com o foco em qualquer página (semaforo.rs)
function ouvir() { pararNativo ??= listen('modo-esc', (e) => (e.payload ? apertarEsc() : cancelarEsc({ soltou: true }))); addEventListener('keydown', aoTeclar, true); addEventListener('keyup', aoSoltar, true); addEventListener('blur', aoSair); }
function calar() { pararNativo?.then((f) => f?.()).catch(() => {}); pararNativo = null; removeEventListener('keydown', aoTeclar, true); removeEventListener('keyup', aoSoltar, true); removeEventListener('blur', aoSair); }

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
