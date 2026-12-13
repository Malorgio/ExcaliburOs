// Visão geral das janelas + mesas (como o Mission Control do macOS; decisão #57).
// As próprias janelas encolhem e se espalham numa grade (transform, sem copiar conteúdo); no alto, a faixa das mesas:
// clicar troca de mesa, "+" cria, arrastar uma janela até uma mesa a move para lá. Clicar numa janela a traz para a frente.
// Atalhos (⌃⌥ porque ⌃↑ e ⌃←/→ o macOS captura antes de qualquer app): ⌃⌥↑ visão geral, ⌃⌥←/→ mesa vizinha,
// ⌃⌥1–9 mesa N, ⌃⌥⇧←/→ leva a janela em foco junto. No trackpad: pinçar com dois dedos na mesa (fundo) abre a visão geral.
// O gesto de três dedos para cima é do macOS: ele não chega a nenhum app.
// Decisão #131: em qualquer sistema, Shift duas vezes abre e fecha; dentro da visão geral, ← → trocam de mesa, 1–9 vão à
// mesa, ⇧← ⇧→ levam a janela, Tab escolhe e Enter abre. Os ⌃⌥ ficam só no Mac (AltGr no Windows, mesas do GNOME no Linux).
// Na Dock: o primeiro botão e rolar para cima sobre ela.
import * as wm from '../windows/wm.js';
import { el, usarCss } from '../util.js';
import { iconSvg } from '../windows/registry.js';
import { grade, vizinha, atalho, shiftDuplo, teclaNaVisao } from './missao-core.js';

const MAC = /Mac/.test(navigator.platform || navigator.userAgent);

const layer = document.getElementById('windows');
let aberto = null; // { raiz, faixa, alvos: Map(id → hit), rel: Function }
let ultimo = { acao: '', t: 0 };

const visiveis = () => wm.list().filter((w) => w.state !== 'min' && w.espaco === wm.espacos().atual);

function hud(texto) {
  usarCss('sob-demanda/visao');
  let h = document.getElementById('mesa-hud');
  if (!h) { h = el('div', { id: 'mesa-hud', role: 'status', 'aria-live': 'polite' }); document.body.append(h); }
  h.textContent = texto;
  h.classList.add('on');
  clearTimeout(h._t); h._t = setTimeout(() => h.classList.remove('on'), 900);
}
const nomeMesa = (n) => `Espaço ${wm.espacos().lista.indexOf(n) + 1}`;

function desenharFaixa() {
  const { lista, atual } = wm.espacos();
  const f = aberto.faixa;
  f.replaceChildren();
  for (const n of lista) {
    const ws = wm.list().filter((w) => w.espaco === n);
    const icones = el('div', { class: 'mesa-ics', 'aria-hidden': 'true' });
    for (const w of ws.slice(0, 6)) { const s = el('span'); s.innerHTML = iconSvg(w.appId); icones.append(s); } // SVG estático do registro
    const card = el('button', { class: 'mesa' + (n === atual ? ' atual' : ''), 'data-mesa': String(n), 'aria-label': `${nomeMesa(n)}, ${ws.length} janela(s)`, 'aria-current': n === atual ? 'true' : false,
      onclick: () => { wm.irParaEspaco(n); layout(); desenharFaixa(); } },
    el('div', { class: 'mesa-mini' }, ws.length ? icones : el('span', { class: 'mesa-vazia', text: 'vazio' })), el('span', { class: 'mesa-nome', text: nomeMesa(n) }));
    const item = el('div', { class: 'mesa-item' }, card);
    if (lista.length > 1) item.append(el('button', { class: 'mesa-x', 'aria-label': `Remover ${nomeMesa(n)} (as janelas vão para o espaço ao lado)`, title: 'Remover espaço', text: '×', onclick: () => { wm.removerEspaco(n); layout(); desenharFaixa(); } }));
    f.append(item);
  }
  if (lista.length < 9) f.append(el('button', { class: 'mesa-nova', 'aria-label': 'Novo espaço', title: 'Novo espaço', text: '+', onclick: () => { wm.novoEspaco(); desenharFaixa(); } }));
}

function layout() {
  if (!aberto) return;
  // janelas que saíram da mesa atual voltam ao normal
  for (const w of wm.list()) if (!visiveis().includes(w)) limparJanela(w);
  for (const [id, hit] of aberto.alvos) if (!visiveis().some((w) => w.id === id)) { hit.remove(); aberto.alvos.delete(id); }
  const ws = visiveis();
  const a = layer.getBoundingClientRect();
  const topo = 132, base = 96; // faixa das mesas em cima, Dock embaixo
  const W = a.width - 64, H = Math.max(120, a.height - topo - base);
  const dims = ws.map((w) => ({ w: w.el.offsetWidth, h: w.el.offsetHeight }));
  const pos = grade(dims, W, H, 28);
  ws.forEach((w, i) => {
    const p = pos[i], x = 32 + p.x, y = topo + p.y, left = w.el.offsetLeft, top = w.el.offsetTop;
    w.el.classList.add('na-visao');
    w.el.style.transform = `translate(${x - left}px, ${y - top}px) scale(${p.escala})`;
    let hit = aberto.alvos.get(w.id);
    if (!hit) {
      hit = el('button', { class: 'visao-alvo', 'aria-label': `${w.titleEl.textContent} — trazer para a frente` }, el('span', { class: 'visao-rot', text: w.titleEl.textContent }));
      hit.addEventListener('pointerdown', (e) => arrastar(e, w, hit));
      hit.addEventListener('click', (e) => { if (e.detail === 0) fechar(w.id); }); // Enter ou Espaço no teclado
      aberto.raiz.append(hit);
      aberto.alvos.set(w.id, hit);
    }
    Object.assign(hit.style, { left: a.left + x + 'px', top: a.top + y + 'px', width: dims[i].w * p.escala + 'px', height: dims[i].h * p.escala + 'px' });
    hit.dataset.x = x; hit.dataset.y = y; hit.dataset.e = p.escala;
  });
  aberto.vazio.hidden = ws.length > 0;
}

function limparJanela(w) {
  w.el.classList.remove('na-visao', 'arrastando');
  w.el.style.transform = '';
}

/** Arrastar uma janela (na visão geral) até uma mesa da faixa: move para lá. Clique simples: foca. */
function arrastar(e, w, hit) {
  if (e.button !== 0) return;
  e.preventDefault();
  const x0 = e.clientX, y0 = e.clientY;
  let movendo = false, alvo = null;
  const mover = (ev) => {
    const dx = ev.clientX - x0, dy = ev.clientY - y0;
    if (!movendo && Math.hypot(dx, dy) < 6) return;
    movendo = true;
    w.el.classList.add('arrastando'); hit.classList.add('arrastando');
    const x = +hit.dataset.x + dx, y = +hit.dataset.y + dy;
    w.el.style.transform = `translate(${x - w.el.offsetLeft}px, ${y - w.el.offsetTop}px) scale(${hit.dataset.e})`;
    hit.style.transform = `translate(${dx}px, ${dy}px)`;
    const sob = document.elementsFromPoint(ev.clientX, ev.clientY).find((n) => n.classList?.contains('mesa') || n.classList?.contains('mesa-nova'));
    if (sob !== alvo) { alvo?.classList.remove('soltar'); alvo = sob || null; alvo?.classList.add('soltar'); }
  };
  const soltar = () => {
    removeEventListener('pointermove', mover); removeEventListener('pointerup', soltar);
    hit.style.transform = ''; hit.classList.remove('arrastando'); w.el.classList.remove('arrastando');
    if (!movendo) { fechar(w.id); return; }
    alvo?.classList.remove('soltar');
    // soltar no "+" cria a mesa e leva a janela para ela (como no Mission Control)
    const n = !alvo ? null : alvo.classList.contains('mesa-nova') ? wm.novoEspaco() : Number(alvo.dataset.mesa);
    if (n && n !== w.espaco) wm.moverParaEspaco(w.id, n);
    layout(); desenharFaixa();
  };
  addEventListener('pointermove', mover); addEventListener('pointerup', soltar);
}

export async function abrir() {
  if (aberto || document.body.classList.contains('locked')) return;
  await usarCss('sob-demanda/visao');
  if (aberto) return;
  wm.pushOverlay(); // esconde as páginas nativas (Avalon, Tavola), que ficariam por cima
  const faixa = el('div', { class: 'mesas', role: 'toolbar', 'aria-label': 'Espaços' });
  const vazio = el('p', { class: 'visao-vazia', text: 'Nenhuma janela neste espaço.', hidden: true });
  // os atalhos ficam na folha de atalhos; aqui só o leitor de tela os ouve
  const raiz = el('div', { id: 'visao', role: 'dialog', 'aria-label': 'Visão geral das janelas', tabindex: '-1',
    'aria-description': 'Setas trocam de espaço, 1 a 9 vão ao espaço, Shift com as setas leva a janela, Tab escolhe, Enter abre, Esc fecha.' }, faixa, vazio);
  raiz.addEventListener('pointerdown', (e) => { if (e.target === raiz || e.target === vazio) fechar(); });
  document.body.append(raiz);
  layer.classList.add('visao');
  document.body.classList.add('visao'); // a Albion some enquanto a visão geral está aberta (#240)
  if (document.getElementById('notch')) import('./notch.js').then((m) => m.fechar());
  document.getElementById('desktop')?.classList.add('visao'); // o desfoque cobre a tela toda (atrás da barra e da Dock lateral)
  aberto = { raiz, faixa, vazio, alvos: new Map() };
  desenharFaixa(); layout();
  aberto.rel = () => layout();
  addEventListener('resize', aberto.rel);
  (aberto.alvos.get(wm.focusedWin()?.id) || raiz).focus(); // começa na janela em foco: Tab anda pelas outras
}

export function fechar(focoId = null) {
  if (!aberto) return;
  const a = aberto; aberto = null;
  removeEventListener('resize', a.rel);
  wm.list().forEach(limparJanela);
  layer.classList.remove('visao');
  document.body.classList.remove('visao');
  document.getElementById('desktop')?.classList.remove('visao');
  a.raiz.remove();
  wm.popOverlay();
  if (focoId) wm.focus(focoId);
}

export const estaAberta = () => !!aberto;
export function alternar() { if (aberto) fechar(); else abrir(); }

function irPara(n) {
  if (n == null || n === wm.espacos().atual) return;
  wm.irParaEspaco(n);
  if (aberto) { layout(); desenharFaixa(); } else hud(nomeMesa(n));
}

/** Executa uma ação de atalho (teclado ou menu nativo); a mesma ação repetida em < 250 ms conta uma vez. */
export function executar(a) {
  const agora = Date.now(), chave = `${a.acao}${a.passo || ''}${a.n || ''}`;
  if (chave === ultimo.acao && agora - ultimo.t < 250) return;
  ultimo = { acao: chave, t: agora };
  const { lista, atual } = wm.espacos();
  if (a.acao === 'visao') alternar();
  else if (a.acao === 'mesa') { fechar(); import('./mesa.js').then((m) => m.mostrarMesa()); }
  else if (a.acao === 'abrir') abrir();
  else if (a.acao === 'sair') fechar();
  else if (a.acao === 'ir') irPara(vizinha(lista, atual, a.passo));
  else if (a.acao === 'numero') irPara(lista[a.n - 1]);
  else if (a.acao === 'mover') {
    const w = wm.focusedWin(), n = vizinha(lista, atual, a.passo);
    if (!w || n === atual) return;
    wm.moverParaEspaco(w.id, n); irPara(n); wm.focus(w.id);
  }
}

export function instalar() {
  const duplo = shiftDuplo();
  addEventListener('keydown', (e) => {
    duplo('down', e.key, e.timeStamp, e.repeat);
    if (aberto && e.key === 'Escape') { e.preventDefault(); fechar(); return; }
    const a = atalho(e, MAC) || (aberto ? teclaNaVisao(e) : null);
    if (!a) return;
    e.preventDefault(); e.stopPropagation();
    executar(a);
  }, true);
  addEventListener('keyup', (e) => {
    if (duplo('up', e.key, e.timeStamp) && !document.body.classList.contains('locked')) executar({ acao: 'visao' });
  }, true);
  addEventListener('blur', () => duplo('down', '', 0)); // trocar de app no meio não vale como toque
  // trackpad: pinçar (dois dedos) sobre o fundo da mesa abre a visão geral (gesto do WebKit no macOS)
  const fundo = document.getElementById('desktop') || document.body;
  fundo.addEventListener('gestureend', (e) => { if (!aberto && e.scale < 0.75 && !e.target.closest?.('.win')) abrir(); });
  wm.bus.addEventListener('change', () => { if (aberto) { layout(); desenharFaixa(); } });
}

/** Itens para o menu Janela da barra superior. */
export function itensMenu() {
  const { lista, atual } = wm.espacos();
  const w = wm.focusedWin();
  return [
    { label: 'Visão geral das janelas', kbd: '⇧⇧', action: abrir },
    { label: 'Mostrar a Mesa', kbd: MAC ? '⌃⌥D' : null, action: () => executar({ acao: 'mesa' }) },
    { label: 'Novo espaço', disabled: lista.length >= 9, action: () => { const n = wm.novoEspaco(); if (n) irPara(n); } },
    { label: 'Espaço à esquerda', kbd: MAC ? '⌃⌥←' : null, disabled: lista[0] === atual, action: () => executar({ acao: 'ir', passo: -1 }) },
    { label: 'Espaço à direita', kbd: MAC ? '⌃⌥→' : null, disabled: lista.at(-1) === atual, action: () => executar({ acao: 'ir', passo: 1 }) },
    { label: 'Mover janela para o espaço à direita', kbd: MAC ? '⌃⌥⇧→' : null, disabled: !w || lista.at(-1) === atual, action: () => executar({ acao: 'mover', passo: 1 }) },
    ...(lista.length > 1 ? [{ label: `Remover ${nomeMesa(atual)}`, action: () => wm.removerEspaco(atual) }] : []),
  ];
}
