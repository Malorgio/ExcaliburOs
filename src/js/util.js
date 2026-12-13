import { APPS, iconSvg } from './windows/registry.js';
import { chaveLado } from './desktop/tema-core.js';
// Helpers de DOM seguros: nunca interpolam texto externo em innerHTML.

export function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (k === 'value') n.value = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return n;
}

/** Carrega um CSS de app ou de uma parte da mesa uma vez, ANTES do refinamentos.css (mesma precedência de quando tudo vinha no boot). */
export function usarCss(nome) {
  const id = 'css-' + nome.replace(/\W/g, '-');
  const ja = document.getElementById(id);
  if (ja) return ja._pronto || Promise.resolve();
  const l = el('link', { id, rel: 'stylesheet', href: `styles/${nome}.css` });
  l._pronto = new Promise((ok) => { l.onload = ok; l.onerror = ok; });
  const ref = document.querySelector('link[href="styles/refinamentos.css"]');
  if (ref) document.head.insertBefore(l, ref); else document.head.append(l);
  return l._pronto;
}

/**
 * Botão de encolher no alto de uma coluna da esquerda (decisão #124). O estado fica lembrado por app; colunas
 * redesenhadas a cada pintura podem chamar de novo (lê o estado salvo). Devolve a própria coluna.
 * Com { icones: true } (decisões #130 e #132), encolhida ela mostra só os ícones: o texto (`lado-texto` e os
 * seletores de cada app em encolher.css) sai da tela mas continua para o leitor de tela, e o nome vira dica ao passar
 * o mouse; o que não cabe (busca, títulos de grupo: `lado-some`) some. `aoMudar(encolhida)` deixa o app redesenhar.
 */
export const ladoEncolhido = (app) => { try { return localStorage.getItem(chaveLado(app)) === '1'; } catch { return false; } };

export function encolhivel(lado, app, rotulo = 'a barra lateral', { icones = false, aoMudar = null } = {}) {
  usarCss('sob-demanda/encolher');
  usarCss('sob-demanda/lateral'); // item escolhido e títulos de grupo iguais em todas as colunas (decisão #192)
  const k = chaveLado(app);
  let fechado = false;
  try { fechado = localStorage.getItem(k) === '1'; } catch { /* sem armazenamento */ }
  // sem espaço na janela (`lado.apertar`), ela encolhe sozinha; abrir assim mesmo vale só até o espaço voltar
  let apertada = false, aberta = false;
  const fechada = () => (apertada ? !aberta : fechado);
  const b = el('button', { type: 'button', class: 'lado-encolher' });
  b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4.5" y="5.5" width="15" height="13" rx="2.5"/><path d="M9.5 5.5v13"/></svg>'; // SVG estático
  // o botão fica sempre no mesmo ponto da coluna, aberta ou encolhida: 6 px da esquerda e 10 px do alto (decisão #165).
  // Nas colunas com ícones o CSS já põe isso; nas outras o recuo é do app, então o botão compensa pela margem.
  const medir = () => {
    if (fechada() || icones || !b.isConnected) return;
    const L = lado.getBoundingClientRect(), r = b.getBoundingClientRect(), cs = getComputedStyle(b);
    if (!L.width || !r.width) return; // a coluna ainda não entrou na tela: o observador abaixo chama de novo
    const ml = (parseFloat(cs.marginLeft) || 0) + (L.left + 6 - r.left), mt = (parseFloat(cs.marginTop) || 0) + (L.top + 10 - r.top);
    b.style.marginLeft = `${Math.round(Math.max(-24, Math.min(24, ml)))}px`;
    b.style.marginTop = `${Math.round(Math.max(-24, Math.min(24, mt)))}px`;
  };
  const alinhar = () => {
    b.style.marginLeft = ''; b.style.marginTop = '';
    if (fechada() || icones) return;
    requestAnimationFrame(() => requestAnimationFrame(medir)); // depois do redesenho do app (aoMudar)
  };
  // a coluna costuma nascer fora da tela (o app monta antes de anexar): mede quando ela ganha tamanho
  if (!icones && typeof ResizeObserver === 'function') new ResizeObserver(() => { if (!b.style.marginLeft) medir(); }).observe(lado);
  const aplica = () => {
    const fechado = fechada();
    lado.classList.toggle('lado-encolhido', fechado);
    b.setAttribute('aria-expanded', String(!fechado));
    b.setAttribute('aria-label', fechado ? `Mostrar ${rotulo}` : `Encolher ${rotulo}`);
    b.title = fechado ? `Mostrar ${rotulo}` : `Encolher ${rotulo}`;
    b.setAttribute('aria-description', fechado ? '' : 'Setas esquerda e direita mudam a largura.');
    alinhar();
  };
  b.addEventListener('click', () => {
    if (apertada) aberta = !aberta; else { fechado = !fechado; try { localStorage.setItem(k, fechado ? '1' : '0'); } catch { /* sem armazenamento */ } }
    aplica(); aoMudar?.(fechada());
  });
  lado.apertar = (v) => { if (v === apertada) return; apertada = v; aberta = false; aplica(); aoMudar?.(fechada()); };
  lado.classList.toggle('lado-icones', icones);
  // encolhida só com ícones: o nome do item aparece como dica (o texto saiu da tela)
  if (icones && !lado._dica) {
    lado._dica = true;
    lado.addEventListener('pointerover', (e) => {
      const it = e.target.closest?.('button, [role="button"], .list-item');
      if (!it || it === b || !lado.classList.contains('lado-encolhido') || it.title) return;
      const nome = it.getAttribute('aria-label') || it.textContent.trim().replace(/\s+/g, ' ');
      if (nome) { it.title = nome; it.dataset.dicaLado = '1'; }
    });
  }
  // a coluna pode animar a largura: mede de novo quando a animação termina
  if (!lado._alinhar) lado.addEventListener('transitionend', (e) => { if (e.target === lado) lado._alinhar?.(); });
  lado._alinhar = alinhar;
  lado.prepend(b);
  lado.botaoEncolher = b; // quem limpa a coluna ao redesenhar põe o botão de volta: clear(lado).append(lado.botaoEncolher, …)
  aplica();
  return lado;
}

export function clear(node) { node.replaceChildren(); return node; }

/** Notificação discreta (canto superior direito). */
/**
 * Notificação no canto superior direito, no estilo do macOS e do design system: cartão largo e translúcido, discreto,
 * sem cores. Mostra o ícone (traço, monocromático) e o nome do app envolvido — o informado em `opts.app` ou o da janela
 * em foco; sem app ligado, sem ícone. Clique dispensa; com o ponteiro em cima, não some. Erro: título "Atenção".
 */
export function toast(msg, isErr = false, opts = {}) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const appId = opts.app ?? document.querySelector('#windows .win.focused')?.dataset.app ?? null;
  const app = appId ? APPS[appId] : null;
  const ic = app ? el('span', { class: 'toast-ic', 'aria-hidden': 'true' }) : null;
  if (ic) ic.innerHTML = iconSvg(appId); // SVG estático do registro
  const titulo = isErr ? (app ? `${app.title} · Atenção` : 'Atenção') : app?.title || '';
  const t = el('div', { class: 'toast' + (isErr ? ' err' : '') + (ic ? '' : ' sem-ic'), role: isErr ? 'alert' : 'status', title: 'Clique para dispensar' },
    ic,
    el('span', { class: 'toast-corpo' },
      titulo ? el('span', { class: 'toast-cab' }, el('strong', { text: titulo }), el('span', { class: 'toast-hora', text: 'agora' })) : null,
      el('span', { class: 'toast-msg', text: String(msg) })));
  let fim = 0;
  const sair = () => { t.classList.add('saindo'); setTimeout(() => t.remove(), 180); };
  const armar = () => { clearTimeout(fim); fim = setTimeout(sair, isErr ? 6000 : 4000); };
  t.addEventListener('click', sair);
  t.addEventListener('pointerenter', () => clearTimeout(fim));
  t.addEventListener('pointerleave', armar);
  box.append(t);
  while (box.children.length > 4) box.firstChild.remove();
  armar();
}

/** Preenchido pelo gerenciador de janelas: overlays escondem o WebView nativo das abas. */
export const overlayHooks = { push() {}, pop() {} };

export const errMsg = (e) => (typeof e === 'string' ? e : e?.message || JSON.stringify(e));

export function debounce(fn, ms = 200) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function fmtBytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return (n / 1024 ** i).toFixed(i ? 1 : 0) + ' ' + u[i];
}

export function fmtDate(secs) {
  return secs ? new Date(secs * 1000).toLocaleDateString('pt-BR') : '';
}

const FOCAVEIS = 'button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/** Abre um véu modal (decisão #182, lote 2): põe na tela, esconde o WebView das abas, prende o Tab dentro do véu,
 *  guarda o foco anterior (devolvido por fecharModal) e foca o primeiro campo ou o botão primário.
 *  `aoEsc`: chamado no Esc (só para quem ainda não trata o Esc). `foco`: elemento a focar no lugar do padrão. */
export function abrirModal(veu, { aoEsc = null, foco = null } = {}) {
  veu._antes = document.activeElement;
  veu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && aoEsc) { e.preventDefault(); e.stopPropagation(); aoEsc(); return; }
    if (e.key !== 'Tab') return;
    const f = [...veu.querySelectorAll(FOCAVEIS)].filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && (i === -1 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
  });
  overlayHooks.push();
  document.body.append(veu);
  (foco || veu.querySelector('input:not([type="checkbox"]):not([type="radio"]), select, textarea, .btn.primary, button'))?.focus();
}

/** Fecha um véu aberto por abrirModal e devolve o foco. Chamar duas vezes não faz nada. */
export function fecharModal(veu) {
  if (!veu?.isConnected) return;
  veu.remove();
  overlayHooks.pop();
  const a = veu._antes;
  if (a?.isConnected) a.focus?.({ preventScroll: true });
}

/** Véu + alerta (decisão #182): título, texto de apoio opcional, ações à direita; Esc cancela; o foco fica preso no alerta
 *  e volta para onde estava ao fechar. Estilo em desktop.css (.veu, .alerta). */
function alerta({ titulo, texto, campo, acoes, foco }) {
  const id = 'al' + Math.random().toString(36).slice(2, 8);
  const caixa = el('div', { class: 'alerta', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': id + 't', ...(texto ? { 'aria-describedby': id + 'd' } : {}) },
    el('div', { class: 'alerta-titulo', id: id + 't', text: titulo }),
    texto ? el('div', { class: 'alerta-texto', id: id + 'd', text: texto }) : null,
    campo || null,
    el('div', { class: 'alerta-acoes' }, ...acoes));
  const veu = el('div', { class: 'veu' }, caixa);
  abrirModal(veu, { foco });
  return { veu, fechar: () => fecharModal(veu) };
}

/** Diálogo simples de entrada de texto. */
export function ask(label, { type = 'text', value = '', ok = 'OK', texto = '' } = {}) {
  return new Promise((resolve) => {
    const input = el('input', { type, value, 'aria-label': label });
    const done = (v) => { a.fechar(); resolve(v); };
    const a = alerta({ titulo: label, texto, campo: input, acoes: [
      el('button', { class: 'btn', text: 'Cancelar', onclick: () => done(null) }),
      el('button', { class: 'btn primary', text: ok, onclick: () => done(input.value) })] });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(input.value); } });
    a.veu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); done(null); } });
    input.focus(); input.select();
  });
}

/** Confirmação. Perigosa (padrão): a ação fica em vermelho e o foco começa em Cancelar, para Enter nunca apagar sem querer. */
export function confirmBox(message, { ok = 'Confirmar', danger = true, texto = '' } = {}) {
  return new Promise((resolve) => {
    const done = (v) => { a.fechar(); resolve(v); };
    const bCancel = el('button', { class: 'btn', text: 'Cancelar', onclick: () => done(false) });
    const bOk = el('button', { class: 'btn ' + (danger ? 'danger confirma' : 'primary'), text: ok, onclick: () => done(true) });
    const a = alerta({ titulo: message, texto, acoes: [bCancel, bOk] });
    a.veu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); done(false); } });
    (danger ? bCancel : bOk).focus();
  });
}
