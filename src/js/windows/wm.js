// Gerenciador de janelas: abrir, focar, arrastar, redimensionar, minimizar, maximizar, restaurar.
import { preparar } from './colunas.js';
import { caber } from './caber.js';
import { el, errMsg, overlayHooks, usarCss } from '../util.js';
import { invoke } from '../api.js';
export { usarCss };
import { APPS, APP_CSS, AUSENTES } from './registry.js';


export const bus = new EventTarget();
const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));

/** Preenchido por app.js (evita dependência circular): openApp, call, toast, ... */
export const ctxBase = {};

const layer = document.getElementById('windows');
const wins = new Map();
let seq = 1, zTop = 10, focusedId = null, cascade = 0, overlays = 0, dockReserve = 76; // igual a dockLook().reserve (dock-core.js)

export const list = () => [...wins.values()];
export const byApp = (appId) => list().filter((w) => w.appId === appId);
export const get = (id) => wins.get(id);
export const focusedWin = () => wins.get(focusedId) || null;
export const setDockReserve = (px) => { dockReserve = px; list().forEach((w) => w.state === 'max' && fit(w)); };

/** Overlays (menus, busca, diálogos) escondem o WebView nativo das abas, que ficaria por cima. */
export const pushOverlay = () => { overlays++; emit('change'); };
export const popOverlay = () => { overlays = Math.max(0, overlays - 1); emit('change'); };
export const overlayActive = () => overlays > 0;
overlayHooks.push = pushOverlay;
overlayHooks.pop = popOverlay;

/** Janela visível mais acima na mesa atual (a única em que o WebView nativo pode aparecer sem cobrir outras). */
export function topVisible() {
  let best = null;
  for (const w of wins.values()) if (w.state !== 'min' && w.espaco === espacoAtual && (!best || w.z > best.z)) best = w;
  return best;
}

// ---------- mesas (áreas de trabalho, como os Espaços do macOS; decisão #57)
// Cada janela pertence a uma mesa; só as da mesa atual aparecem. Ids crescentes, ordem = ordem de criação.
let espacosIds = [1], espacoAtual = 1, proxEspaco = 2;
export const espacos = () => ({ lista: espacosIds.slice(), atual: espacoAtual });
const aplicarEspaco = () => wins.forEach((w) => w.el.classList.toggle('outra-mesa', w.espaco !== espacoAtual));
function focarTopo() {
  const next = topVisible();
  focusedId = next ? next.id : null;
  wins.forEach((x) => x.el.classList.toggle('focused', x.id === focusedId));
}
export function irParaEspaco(n) {
  if (!espacosIds.includes(n) || n === espacoAtual) return;
  espacoAtual = n;
  aplicarEspaco(); focarTopo();
  emit('espaco', { atual: n }); emit('change');
}
export function novoEspaco() {
  if (espacosIds.length >= 9) return null;
  const n = proxEspaco++;
  espacosIds.push(n);
  emit('espaco', { atual: espacoAtual }); emit('change');
  return n;
}
/** Remove a mesa; as janelas dela vão para a vizinha (nada fecha). */
export function removerEspaco(n) {
  const i = espacosIds.indexOf(n);
  if (i < 0 || espacosIds.length < 2) return;
  const destino = i > 0 ? espacosIds[i - 1] : espacosIds[1];
  wins.forEach((w) => { if (w.espaco === n) w.espaco = destino; });
  espacosIds.splice(i, 1);
  if (espacoAtual === n) espacoAtual = destino;
  aplicarEspaco(); focarTopo();
  emit('espaco', { atual: espacoAtual }); emit('change');
}
export function moverParaEspaco(id, n) {
  const w = wins.get(id);
  if (!w || !espacosIds.includes(n) || w.espaco === n) return;
  w.espaco = n;
  aplicarEspaco();
  if (focusedId === id && n !== espacoAtual) focarTopo();
  emit('espaco', { atual: espacoAtual }); emit('change');
}

const area = () => layer.getBoundingClientRect();

// ---------- janela maximizada (decisão #117): a barra da janela sobe para a faixa da Albion
// A janela maximizada cobre também a faixa do alto; a barra dela fica com a altura da faixa: título e menu da janela à
// esquerda (depois do semáforo do macOS), a notch no meio e os botões –/▢/× à direita. Assim o conteúdo começa logo
// abaixo da faixa. A faixa é zona do sistema, como a barra de menus do Mac com notch: ali só o documento
// aberto e os controles, do lado direito da notch (decisão #228). As ferramentas do app ficam DENTRO da janela, na
// altura normal (decisão #139: subir as barras para a faixa espremia tudo em 22 px colado na notch).
const raiz = document.documentElement;
if (/Mac/.test(navigator.platform || navigator.userAgent)) raiz.classList.add('mac'); // reserva o lugar do semáforo
const faixaH = () => parseFloat(getComputedStyle(raiz).getPropertyValue('--menubar-h')) || 28;
const INTERATIVO = 'button, input, select, textarea, a[href], [role="button"], [contenteditable="true"], [contenteditable=""]';
let notchObs = null;

function fit(w) {
  const a = area(), h = faixaH();
  Object.assign(w.el.style, { left: '0px', top: -h + 'px', width: a.width + 'px', height: a.height - dockReserve + h + 'px' });
  medirBarra(w);
}

/** Lugar da notch dentro da barra da janela maximizada: o que fica à esquerda e o vão do meio. */
function medirBarra(w) {
  if (w.state !== 'max') return;
  const notch = document.querySelector('#menubar .mb-notch');
  if (notch && !notchObs) { notchObs = new ResizeObserver(() => list().forEach((x) => x.state === 'max' && medirBarra(x))); notchObs.observe(notch); }
  // offset*: sem a escala da animação da Albion (#240); ela fica centrada em offsetLeft
  const n = notch && { width: notch.offsetWidth, left: notch.offsetLeft - notch.offsetWidth / 2 }, r = w.el.getBoundingClientRect();
  const recuo = parseFloat(getComputedStyle(w.bar).paddingLeft) || 0;
  const esq = n?.width ? n.left - r.left - recuo - 16 : (r.width - recuo) / 2 - 70;
  w.el.style.setProperty('--wb-esq', Math.max(80, Math.round(esq)) + 'px');
  w.el.style.setProperty('--wb-meio', (n?.width ? Math.round(n.width + 32) : 140) + 'px');
}

/** Clique direito na barra da janela: menus do app (também no ícone da Dock) e os comandos da janela. Na maximizada não há
 *  mais botão com o nome do app e a seta: Felipe pediu para tirar de todas (decisão #228). */
async function menuJanela(w, e) {
  e.preventDefault();
  const { clientX, clientY } = e;
  const { popMenu } = await import('../desktop/menu.js');
  let doApp = [];
  try { doApp = (typeof w.ctx?.menus === 'function' && w.ctx.menus()) || []; } catch { doApp = []; }
  popMenu(clientX, clientY, [
    ...doApp, ...(doApp.length ? ['sep'] : []),
    { label: w.state === 'max' ? 'Restaurar o tamanho' : 'Maximizar', kbd: '⌃⌘↑', action: () => toggleMax(w.id) },
    { label: 'Minimizar', kbd: '⌘M', action: () => minimize(w.id) },
    { label: 'Modo foco', kbd: '⌃⌘F', checked: !!w.foco, action: () => alternarFoco(w.id) },
    'sep',
    { label: 'Fechar', kbd: '⌘W', action: () => close(w.id) },
  ]);
}

// ids antigos: `home` virou parte da Avalon (`browser`)
const ALIAS = { home: 'browser' };
// Hub e Operador viraram módulos do Camelot (decisão #144). O id antigo (Nova, Dock salva, links entre apps, autoteste)
// abre o Camelot no módulo certo e reaproveita a janela do Camelot que já estiver aberta, como faziam os apps de uma janela.
const VIROU_CAMELOT = new Set(['hub', 'ops']);

/** Estado de erro de um app que não abriu: o que houve em português, tentar de novo e o detalhe técnico recolhido. */
function erroAoAbrir(titulo, e, tentar) {
  // texto vindo do Rust já é uma frase para a pessoa; exceção de JS é detalhe técnico
  const doSistema = typeof e === 'string';
  return el('div', { class: 'app-erro', role: 'alert' },
    el('h2', { text: `Não foi possível abrir ${titulo}` }),
    el('p', { class: 'muted', text: doSistema ? e : 'Algo deu errado ao carregar o app. Tente de novo; se continuar, feche e abra o Excalibur.' }),
    el('button', { class: 'btn primary', text: 'Tentar de novo', onclick: tentar }),
    doSistema ? '' : el('details', {}, el('summary', { text: 'Detalhes técnicos' }), el('code', { text: errMsg(e) })));
}

export function open(appId, opts = {}) {
  appId = ALIAS[appId] || appId;
  if (VIROU_CAMELOT.has(appId) && APPS.camelot) {
    opts = { ...opts, payload: { ...(opts.payload || {}), de: appId } };
    appId = 'camelot';
    const ex = byApp('camelot').at(-1);
    if (ex) {
      restore(ex.id); focus(ex.id);
      ex.ready?.then(() => { try { ex.mod?.onOpen?.(opts, ex.ctx); } catch { /* app decide */ } });
      return ex;
    }
  }
  if (appId === 'code' && AUSENTES.code && opts.payload?.path) appId = 'editor'; // build leve: o arquivo abre no Editor de Texto
  const app = APPS[appId];
  if (!app) {
    if (AUSENTES[appId]) ctxBase.toast?.(`${AUSENTES[appId]} não vem na versão leve do Excalibur.`);
    return null;
  }
  if (app.single) {
    const ex = byApp(appId)[0];
    if (ex) {
      restore(ex.id); focus(ex.id);
      try { ex.mod?.onOpen?.(opts, ex.ctx); } catch { /* app decide */ }
      return ex;
    }
  }
  const a = area();
  const w = Math.min(app.size[0], a.width - 30), h = Math.min(app.size[1], a.height - dockReserve - 10);
  const off = (cascade++ % 8) * 26;
  const id = 'w' + seq++;
  const titleEl = el('div', { class: 'win-title', text: app.title });
  const body = el('div', { class: 'win-body' });
  // maximizada, o documento aberto (o que o app passa em setTitle) fica do outro lado da notch, antes dos controles
  const docEl = el('div', { class: 'wb-doc' });
  const bZ = el('button', { class: 'z', title: 'Maximizar (⌃⌘↑)', 'aria-label': 'Maximizar', onclick: () => toggleMax(id) });
  const bar = el('div', { class: 'win-bar' },
    el('div', { class: 'wb-esq' }, titleEl),
    el('div', { class: 'wb-meio', 'aria-hidden': 'true' }),
    el('div', { class: 'wb-dir' }, docEl,
      el('div', { class: 'win-ctl' },
        el('button', { class: 'c', title: 'Fechar (⌘W)', 'aria-label': 'Fechar', onclick: () => close(id) }),
        el('button', { class: 'm', title: 'Minimizar (⌘M)', 'aria-label': 'Minimizar', onclick: () => minimize(id) }),
        bZ)));
  // a cascata nunca empurra a janela para fora da área visível (acima da Dock)
  const left = Math.max(10, Math.min((a.width - w) / 2 - 60 + off, a.width - w - 10));
  const top = Math.max(0, Math.min(14 + off, a.height - dockReserve - h));
  const node = el('div', { class: 'win', role: 'dialog', 'aria-label': app.title, 'data-app': appId, style: `left:${left}px;top:${top}px;width:${w}px;height:${h}px` },
    bar, body, ...['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map((d) => el('div', { class: 'rz ' + d, 'data-d': d })));
  preparar(node, appId); // larguras de coluna lembradas (#235)
  tela ||= telaLivre();
  const win = { id, appId, el: node, body, bar, bZ, titleEl, foco: false, state: 'normal', prev: null, z: ++zTop, mod: null, ctx: null, espaco: espacoAtual };
  wins.set(id, win);
  layer.append(node);
  node.addEventListener('pointerdown', () => focus(id), true);
  bar.addEventListener('pointerdown', (e) => startDrag(e, win));
  bar.addEventListener('contextmenu', (e) => { if (!e.target.closest(INTERATIVO)) menuJanela(win, e); });
  bar.addEventListener('dblclick', (e) => { if (!e.target.closest(INTERATIVO)) toggleMax(id); });
  node.querySelectorAll('.rz').forEach((r) => r.addEventListener('pointerdown', (e) => startResize(e, win, r.dataset.d)));

  win.ctx = { ...ctxBase, win: { id, setTitle: (t) => { titleEl.textContent = t ? `${t} — ${app.title}` : app.title; docEl.textContent = t || ''; docEl.title = t || ''; }, close: () => close(id), maximizada: () => win.state === 'max' }, payload: opts.payload, query: new URLSearchParams(opts.query || ''), getText: null };
  focus(id);
  // `ready` resolve quando o mount termina: fechar a janela antes disso precisa esperar por ele,
  // senão o mount continua depois do fechamento e deixa recursos órfãos (ex.: abas nativas do Browser).
  // CSS: o compartilhado entre apps (uma vez, no primeiro app aberto) e o do próprio app, antes do mount
  win.ready = Promise.all([app.load(), usarCss('apps/compartilhado'), ...(APP_CSS[appId] || []).map(usarCss)])
    .then(([mod]) => { win.mod = mod; return mod.mount(body, win.ctx); })
    .then((r) => { ajustarAoConteudo(win); return r; })
    .catch((e) => { body.replaceChildren(erroAoAbrir(app.title, e, () => { close(id, { force: true }).then(() => open(appId, opts)); })); });
  emit('change');
  return win;
}

/**
 * Ao abrir, a janela cresce o bastante para o conteúdo não começar cortado nem com rolagem (pedido do Felipe,
 * decisão #164): mede o quanto cada área rolável ou recortada passa do espaço que tem e soma isso ao tamanho, até o
 * limite da área livre (acima da Dock), e puxa a janela para dentro dela. Mede logo depois do mount e de novo quando
 * os dados chegam (o app costuma pintar a lista depois); para assim que a pessoa arrasta, redimensiona ou maximiza.
 * Lista que não cabe nem na tela toda continua rolando: aí a janela só fica do tamanho da tela.
 */
function ajustarAoConteudo(w) {
  const passo = () => {
    if (!wins.has(w.id) || w.mexeu || w.state !== 'normal' || w.espaco !== espacoAtual) return;
    const corpo = w.body.getBoundingClientRect();
    if (!corpo.width || !corpo.height) return;
    const a = area(), s = w.el.style, ow = w.el.offsetWidth, oh = w.el.offsetHeight;
    const maxW = a.width - 20, maxH = a.height - dockReserve - 10;
    // o maior excesso que ainda cabe crescendo (lista maior que a tela vai rolar de qualquer jeito e não conta)
    let dx = 0, dy = 0, n = 0;
    const ver = (x) => {
      if (++n > 4000) return;
      const cs = getComputedStyle(x);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') return;
      const corta = cs.overflowX !== 'visible' || cs.overflowY !== 'visible' || x === w.body;
      // fora: texto só para leitor de tela (1 px) e reticências de propósito (nome comprido numa linha)
      if (corta && x.clientHeight >= 8 && x.clientWidth >= 8) {
        const y = x.scrollHeight - x.clientHeight, xx = x.scrollWidth - x.clientWidth;
        if (y > dy && oh + y + 2 <= maxH) dy = y;
        // textarea, editores de código e grades largas rolam de lado por natureza: só conta o vertical neles
        if (xx > dx && ow + xx + 2 <= maxW && cs.textOverflow !== 'ellipsis' && !/^(TEXTAREA|PRE|CANVAS)$/.test(x.tagName) && cs.whiteSpace !== 'pre') dx = xx;
      }
      for (const k of x.children) ver(k);
    };
    ver(w.body);
    // a última ampliação não diminuiu o que sobrava (área de altura fixa, carrossel): volta ao tamanho de antes e para
    const u = w.ajuste;
    if (u && (dy > 2 && dy >= u.dy - 2 && oh > u.h || dx > 2 && dx >= u.dx - 2 && ow > u.w)) {
      w.mexeu = true;
      s.width = u.w + 'px'; s.height = u.h + 'px'; s.left = u.l + 'px'; s.top = u.t + 'px';
      emit('geometry', { id: w.id });
      return;
    }
    if (dx <= 2 && dy <= 2) return;
    const W = dx > 2 ? Math.ceil(ow + dx + 2) : ow, H = dy > 2 ? Math.ceil(oh + dy + 2) : oh;
    if (W === ow && H === oh) return;
    w.ajuste = { dx, dy, w: ow, h: oh, l: w.el.offsetLeft, t: w.el.offsetTop };
    s.width = W + 'px'; s.height = H + 'px';
    s.left = Math.max(10, Math.min(w.el.offsetLeft, a.width - W - 10)) + 'px';
    s.top = Math.max(0, Math.min(w.el.offsetTop, a.height - dockReserve - H)) + 'px';
    emit('geometry', { id: w.id });
  };
  // logo depois do mount, quando os dados costumam ter chegado e quando terminam de chegar (timers curtos, presos à janela)
  requestAnimationFrame(passo);
  for (const ms of [350, 1200]) setTimeout(() => requestAnimationFrame(passo), ms);
}

export function focus(id) {
  const w = wins.get(id);
  if (!w) return;
  if (w.espaco !== espacoAtual) irParaEspaco(w.espaco); // como no macOS: focar uma janela leva à mesa dela
  if (w.state === 'min') restore(id);
  // já em foco: nada muda. Sem isto, todo clique dentro de uma janela emitia 'change' e quem redesenha nesse evento
  // (Merlim, barra superior) trocava os botões entre o mousedown e o mouseup — o clique se perdia.
  if (focusedId === id && w.el.classList.contains('focused')) return;
  focusedId = id;
  w.z = ++zTop;
  w.el.style.zIndex = w.z;
  wins.forEach((x) => x.el.classList.toggle('focused', x.id === id));
  emit('change');
}

/** Clique na Mesa: nenhuma janela fica em foco (os atalhos passam a valer para a Mesa, como no Finder). */
export function desfocar() {
  if (focusedId == null) return;
  focusedId = null;
  wins.forEach((x) => x.el.classList.remove('focused'));
  emit('change');
}

export function minimize(id) {
  const w = wins.get(id);
  if (!w) return;
  w.wasMax = w.state === 'max';
  w.state = 'min';
  w.el.classList.add('min');
  if (focusedId === id) {
    const next = topVisible();
    focusedId = next ? next.id : null;
    wins.forEach((x) => x.el.classList.toggle('focused', x.id === focusedId));
  }
  emit('change');
}

export function restore(id) {
  const w = wins.get(id);
  if (!w || w.state !== 'min') return;
  w.el.classList.remove('min');
  w.state = w.wasMax ? 'max' : 'normal';
  emit('change');
}

export function toggleMax(id) {
  const w = wins.get(id);
  if (!w) return;
  if (w.state === 'min') restore(id);
  if (w.state === 'max') {
    Object.assign(w.el.style, w.prev || {});
    w.prev = null; w.state = 'normal'; w.el.classList.remove('max', 'foco'); w.foco = false;
    medirBarra(w);
  } else {
    const s = w.el.style;
    w.prev = { left: s.left, top: s.top, width: s.width, height: s.height };
    w.state = 'max'; w.el.classList.add('max'); fit(w);
  }
  const max = w.state === 'max';
  w.bZ.title = max ? 'Restaurar o tamanho (⌃⌘↑)' : 'Maximizar (⌃⌘↑)'; w.bZ.setAttribute('aria-label', max ? 'Restaurar o tamanho' : 'Maximizar');
  emit('geometry', { id }); emit('change');
}

// ---------- modo foco (decisão #117): a janela maximizada fica sem barra, sem faixa da Albion e sem o semáforo do macOS;
// encostar o ponteiro na borda de cima mostra tudo de novo até ele descer para o conteúdo. ⌃⌘F liga e desliga.
let focoAtivo = false;
export function alternarFoco(id) {
  const w = wins.get(id);
  if (!w) return;
  if (w.state === 'min') restore(id);
  w.foco = !w.foco;
  if (w.foco && w.state !== 'max') toggleMax(id);
  w.el.classList.toggle('foco', w.foco);
  focus(id);
  emit('change'); emit('geometry', { id });
}
export const emFoco = () => focoAtivo;
const semaforo = (visivel) => invoke('janela_semaforo', { visivel }).catch(() => {});
function cromoDe(t) { return t ? [...t.el.querySelectorAll('.win-bar, [data-cromo]')] : []; }
function verCromo(on) {
  if (document.body.classList.contains('foco-ver') === on) return;
  document.body.classList.toggle('foco-ver', on);
  semaforo(on);
  emit('geometry', {});
}
/** Segura o cromo à vista: menu ou painel aberto, ou o foco do teclado dentro dele. */
const prenderCromo = () => overlays > 0 || cromoDe(topVisible()).some((n) => n.contains(document.activeElement));
function vigiaFoco(e) {
  if (!document.body.classList.contains('foco-ver')) { if (e.clientY <= 3) verCromo(true); return; }
  const fundo = Math.max(0, ...cromoDe(topVisible()).map((n) => n.getBoundingClientRect().bottom));
  if (e.clientY > fundo + 16 && !prenderCromo()) verCromo(false);
}
// o ponteiro sai do WebView de interface (para a página nativa da Avalon, por exemplo): esconde de novo
const saiFoco = () => { if (document.body.classList.contains('foco-ver') && !prenderCromo()) verCromo(false); };
function pintarFoco() {
  const t = topVisible();
  const on = !!(t?.foco && t.state === 'max');
  if (on === focoAtivo) return;
  focoAtivo = on;
  document.body.classList.toggle('foco', on);
  document.body.classList.remove('foco-ver');
  semaforo(!on);
  if (on) { addEventListener('pointermove', vigiaFoco); raiz.addEventListener('mouseleave', saiFoco); }
  else { removeEventListener('pointermove', vigiaFoco); raiz.removeEventListener('mouseleave', saiFoco); }
}
bus.addEventListener('change', pintarFoco);

export async function close(id, { force = false } = {}) {
  const w = wins.get(id);
  if (!w) return;
  // o app pode segurar o fechamento (ex.: documento com alterações não salvas)
  if (!force && w.ctx?.beforeClose) {
    let ok = true;
    try { ok = await w.ctx.beforeClose(); } catch { ok = true; }
    if (!ok || !wins.has(id)) return;
  }
  // some da tela na hora; o unmount só roda depois que o mount terminar (ver `ready` em open)
  w.el.remove();
  wins.delete(id);
  if (focusedId === id) {
    const next = topVisible();
    focusedId = next ? next.id : null;
    wins.forEach((x) => x.el.classList.toggle('focused', x.id === focusedId));
  }
  emit('change');
  try { await w.ready; } catch { /* o próprio open já mostrou o erro */ }
  try { await w.mod?.unmount?.(w.ctx); } catch { /* ignora */ }
}

// ---------- arrastar / redimensionar
// Magnetismo (DESIGN-SYSTEM.md): soltar com o ponteiro na borda esquerda/direita = meia tela;
// nos cantos = quarto; na borda de cima = maximizar. Uma prévia mostra o encaixe antes de soltar.
const SNAP_EDGE = 14, SNAP_CORNER = 64;
let ghost = null;

function snapZone(x, y) {
  const a = area();
  const lx = x - a.left, ly = y - a.top, H = a.height - dockReserve;
  const L = lx <= SNAP_EDGE, R = lx >= a.width - SNAP_EDGE, T = ly <= SNAP_EDGE;
  if ((L || R) && ly <= SNAP_CORNER) return L ? 'nw' : 'ne';
  if ((L || R) && ly >= H - SNAP_CORNER) return L ? 'sw' : 'se';
  if (L) return 'w';
  if (R) return 'e';
  if (T) return 'max';
  return null;
}

function zoneRect(z) {
  const a = area(), W = a.width, H = a.height - dockReserve, hw = Math.round(W / 2), hh = Math.round(H / 2);
  return {
    max: [0, 0, W, H], w: [0, 0, hw, H], e: [hw, 0, W - hw, H],
    nw: [0, 0, hw, hh], ne: [hw, 0, W - hw, hh], sw: [0, hh, hw, H - hh], se: [hw, hh, W - hw, H - hh],
  }[z];
}

function showGhost(z) {
  if (!z) { ghost?.remove(); ghost = null; return; }
  if (!ghost) { ghost = el('div', { class: 'snap-ghost', 'aria-hidden': 'true' }); layer.append(ghost); }
  const [l, t, w, h] = zoneRect(z);
  Object.assign(ghost.style, { left: l + 'px', top: t + 'px', width: w + 'px', height: h + 'px', zIndex: zTop + 1 });
}

function startDrag(e, w, seguindo = false) {
  if (!seguindo && (e.target.closest(INTERATIVO) || e.button !== 0)) return;
  w.mexeu = true;
  if (w.state === 'max') return armarSaida(e, w);
  const s = w.el.style;
  // Janela encaixada volta ao tamanho anterior ao ser arrastada, mantendo o ponteiro na mesma proporção da barra.
  if (w.snapPrev) {
    const ratio = (e.clientX - w.el.getBoundingClientRect().left) / parseFloat(s.width);
    s.width = w.snapPrev.width; s.height = w.snapPrev.height;
    s.left = (e.clientX - area().left - ratio * parseFloat(s.width)) + 'px';
    w.snapPrev = null;
  }
  const ox = e.clientX - parseFloat(s.left), oy = e.clientY - parseFloat(s.top);
  let zone = null;
  document.body.classList.add('dragging-win');
  const move = (ev) => {
    const a = area(), ww = parseFloat(s.width);
    s.left = Math.min(a.width - 80, Math.max(80 - ww, ev.clientX - ox)) + 'px';
    s.top = Math.min(a.height - 40, Math.max(0, ev.clientY - oy)) + 'px';
    const z = snapZone(ev.clientX, ev.clientY);
    if (z !== zone) { zone = z; showGhost(z); }
    emit('geometry', { id: w.id });
  };
  const up = () => {
    document.body.classList.remove('dragging-win'); removeEventListener('pointermove', move); removeEventListener('pointerup', up);
    showGhost(null);
    if (zone === 'max') toggleMax(w.id);
    else if (zone) {
      const [l, t, ww, hh] = zoneRect(zone);
      w.snapPrev = { width: s.width, height: s.height };
      Object.assign(s, { left: l + 'px', top: t + 'px', width: ww + 'px', height: hh + 'px' });
    }
    emit('geometry', { id: w.id });
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
}

/** Arrastar a barra da janela maximizada para baixo devolve o tamanho anterior e segue arrastando, como no macOS. */
function armarSaida(e, w) {
  const x0 = e.clientX, y0 = e.clientY;
  const fim = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', fim); };
  const move = (ev) => {
    if (ev.clientY - y0 < 8) return;
    fim();
    const r = w.el.getBoundingClientRect(), prop = (x0 - r.left) / r.width;
    toggleMax(w.id);
    const s = w.el.style, a = area(), ww = parseFloat(s.width);
    s.left = Math.round(ev.clientX - a.left - prop * ww) + 'px';
    s.top = Math.max(0, Math.round(ev.clientY - a.top - 14)) + 'px';
    startDrag(ev, w, true);
  };
  addEventListener('pointermove', move); addEventListener('pointerup', fim);
}

/** Encaixa a janela numa zona do magnetismo ('w' esquerda, 'e' direita, 'nw'…'se' quartos, 'max'), como ao arrastar. */
export function snap(id, zone) {
  const w = wins.get(id);
  if (!w || !zoneRect(zone)) return;
  if (w.state === 'min') restore(id);
  if (zone === 'max') { if (w.state !== 'max') toggleMax(id); return; }
  if (w.state === 'max') toggleMax(id);
  const s = w.el.style, [l, t, ww, hh] = zoneRect(zone);
  if (!w.snapPrev) w.snapPrev = { width: s.width, height: s.height };
  Object.assign(s, { left: l + 'px', top: t + 'px', width: ww + 'px', height: hh + 'px' });
  focus(id);
  emit('geometry', { id }); emit('change');
}

function startResize(e, w, d) {
  if (w.state === 'max' || e.button !== 0) return;
  w.mexeu = true; // o tamanho agora é da pessoa: ajustarAoConteudo não mexe mais
  w.snapPrev = null; // redimensionar à mão desfaz o encaixe
  e.preventDefault();
  const s = w.el.style;
  const st = { x: e.clientX, y: e.clientY, l: parseFloat(s.left), t: parseFloat(s.top), w: parseFloat(s.width), h: parseFloat(s.height) };
  const MINW = 360, MINH = 240;
  document.body.classList.add('dragging-win');
  const move = (ev) => {
    const dx = ev.clientX - st.x, dy = ev.clientY - st.y;
    let { l, t, w: ww, h: hh } = st;
    if (d.includes('e')) ww = Math.max(MINW, st.w + dx);
    if (d.includes('s')) hh = Math.max(MINH, st.h + dy);
    if (d.includes('w')) { ww = Math.max(MINW, st.w - dx); l = st.l + (st.w - ww); }
    if (d.includes('n')) { hh = Math.max(MINH, st.h - dy); t = Math.max(0, st.t + (st.h - hh)); hh = st.h + (st.t - t); }
    Object.assign(s, { left: l + 'px', top: t + 'px', width: ww + 'px', height: hh + 'px' });
    emit('geometry', { id: w.id });
  };
  const up = () => { document.body.classList.remove('dragging-win'); removeEventListener('pointermove', move); removeEventListener('pointerup', up); emit('geometry', { id: w.id }); };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
}

// A tela mudou de tamanho (outro monitor, painel da demonstração): a maximizada se ajusta e a solta que estava inteira
// continua inteira. Quando o espaço volta, ela volta ao tamanho de antes, se ninguém mexeu nela nesse meio tempo.
let tela = null;
const telaLivre = () => { const a = area(); return { w: a.width, h: a.height - dockReserve }; };
const px = (r) => ({ left: r.l + 'px', top: r.t + 'px', width: r.w + 'px', height: r.h + 'px' });
function reajustar() {
  const agora = telaLivre(), antes = tela || agora;
  if (agora.w < 1 || agora.h < 1) return; // minimizada ou escondida: não é um tamanho
  tela = agora;
  for (const w of list()) {
    if (w.state === 'max') fit(w);
    const s = w.state === 'max' ? w.prev : w.el.style; // da maximizada, o tamanho a que ela vai voltar
    if (!s) continue;
    const r = { l: parseFloat(s.left) || 0, t: parseFloat(s.top) || 0, w: parseFloat(s.width), h: parseFloat(s.height) };
    if (!r.w || !r.h) continue;
    const intacta = w.livre && ['l', 't', 'w', 'h'].every((k) => w.livre.posto[k] === r[k]);
    const base = intacta ? w.livre.de : r;
    const novo = caber(base, intacta ? w.livre.tela : antes, agora);
    if (novo) { w.livre = { de: base, tela: intacta ? w.livre.tela : antes, posto: novo }; Object.assign(s, px(novo)); }
    else if (intacta) { Object.assign(s, px(base)); w.livre = null; }
  }
}
addEventListener('resize', () => { reajustar(); emit('geometry', {}); });

/** O elemento está mesmo à vista? (Excalibur visível, nada oculto, mesa atual, janela não coberta por inteiro por outra) */
export function visivel(node) {
  if (document.hidden || !node?.isConnected || !node.getClientRects().length) return false; // min, outra mesa e display:none
  const w = list().find((x) => x.el.contains(node));
  if (!w) return true;
  const r = w.el.getBoundingClientRect();
  return !list().some((x) => {
    if (x === w || x.state === 'min' || x.espaco !== espacoAtual || x.z <= w.z) return false;
    const a = x.el.getBoundingClientRect();
    return a.left <= r.left && a.top <= r.top && a.right >= r.right && a.bottom >= r.bottom;
  });
}
/** Para consultas periódicas: `setInterval(soVisivel(node, consulta), ms)` só consulta com a tela à vista (decisão #66). */
export const soVisivel = (node, fn) => () => { if (visivel(node)) fn(); };

/** Fontes de contexto para a IA: janelas abertas cujo app expõe `ctx.getText`. */
export function contextSources(excludeApp) {
  return list().filter((w) => w.appId !== excludeApp && typeof w.ctx?.getText === 'function')
    .map((w) => ({ id: w.id, label: w.titleEl.textContent, get: () => w.ctx.getText() }));
}
