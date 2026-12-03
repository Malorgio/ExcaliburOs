// Tela de bloqueio com PIN (conta local). Aparece ao abrir o Excalibur, pelo menu e depois de X minutos parado.
// Esconde as abas e a chamada (WebViews nativos) enquanto estiver na tela. O PIN só é conferido no Rust (hash Argon2id).
// Limite: protege o acesso à interface; os dados em disco são protegidos pelo Cofre e pelo FileVault.
import { invoke, listen } from '../api.js';
import { el, overlayHooks, usarCss } from '../util.js';
import { applyWallpaper } from './wallpapers.js';

let account = null, node = null, lastActive = Date.now(), timer = null;
const subs = new Set();
let look = {}; // ajustes atuais (papel de parede da tela de bloqueio)
document.addEventListener('exc-settings', (e) => { look = e.detail || {}; });

export const isLocked = () => !!node;
export const getAccount = () => account;
/** Avisa quando a conta muda (Ajustes, Courier, Morse leem daqui). */
export function onAccount(fn) { subs.add(fn); if (account) fn(account); return () => subs.delete(fn); }
export function setAccount(a) { account = a; subs.forEach((f) => { try { f(a); } catch { /* ignora */ } }); }

export const initials = (name) => (name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('') || '•';

export async function init() {
  try { setAccount(await invoke('account_get')); } catch { setAccount({ name: '', email: '', phone: '', has_pin: false, lock_min: 10 }); }
  for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel']) addEventListener(ev, () => { lastActive = Date.now(); }, { capture: true, passive: true });
  listen('tabs-changed', () => { lastActive = Date.now(); }); // navegar numa aba também conta como uso
  clearInterval(timer);
  timer = setInterval(() => {
    const m = account?.lock_min || 0;
    if (account?.has_pin && m > 0 && !node && Date.now() - lastActive > m * 60000) lock();
  }, 15000);
  if (account?.has_pin) lock();
}

export function lock() {
  if (node || !account?.has_pin) return false;
  const dots = el('div', { class: 'lk-dots', 'aria-hidden': 'true' });
  const input = el('input', { class: 'lk-input', type: 'password', inputmode: 'numeric', autocomplete: 'off', maxlength: '8', 'aria-label': 'PIN' });
  const msg = el('div', { class: 'lk-msg', role: 'alert' });
  const clock = el('div', { class: 'lk-clock' });
  const date = el('div', { class: 'lk-date' });
  const tick = () => {
    const d = new Date();
    clock.textContent = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    date.textContent = d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  };
  tick();
  const clockTimer = setInterval(tick, 10000);
  const paintDots = () => { dots.replaceChildren(...Array.from({ length: Math.max(4, input.value.length) }, (_, i) => el('span', { class: i < input.value.length ? 'on' : '' }))); };
  let busy = false;
  const submit = async () => {
    if (busy || input.value.length < 4) return;
    busy = true; msg.textContent = '';
    try {
      if (await invoke('pin_verify', { pin: input.value })) { unlock(); return; }
      msg.textContent = 'PIN incorreto.';
      node.querySelector('.lk-card').classList.remove('shake'); void node.offsetWidth; node.querySelector('.lk-card').classList.add('shake');
    } catch (e) { msg.textContent = String(e?.message ?? e); }
    input.value = ''; paintDots(); busy = false; input.focus();
  };
  const press = (k) => {
    if (k === '⌫') input.value = input.value.slice(0, -1);
    else if (k === 'ok') return submit();
    else if (input.value.length < 8) input.value += k;
    paintDots(); input.focus();
  };
  input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, '').slice(0, 8); paintDots(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
  const key = (k, label) => el('button', { class: 'lk-key' + (k === 'ok' ? ' ok' : ''), type: 'button', text: label ?? k, 'aria-label': k === '⌫' ? 'Apagar' : k === 'ok' ? 'Desbloquear' : k, onclick: () => press(k) });
  node = el('div', { id: 'lock', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Excalibur bloqueado' },
    el('div', { class: 'lk-top' }, clock, date),
    el('div', { class: 'lk-card' },
      el('div', { class: 'lk-avatar', 'aria-hidden': 'true', text: initials(account.name) }),
      el('div', { class: 'lk-name', text: account.name || 'Excalibur' }),
      el('label', { class: 'lk-label', text: 'Digite seu PIN' }),
      dots, input, msg,
      el('div', { class: 'lk-pad' }, ...['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => key(k)), key('⌫'), key('0'), key('ok', '→'))),
    el('div', { class: 'lk-foot', text: 'Bloqueio do Excalibur — seus arquivos em disco são protegidos pelo Cofre e pelo FileVault.' }));
  node._stop = () => clearInterval(clockTimer);
  // nada por trás recebe teclado enquanto bloqueado
  node._trap = (e) => { if (node && !node.contains(e.target)) { e.stopPropagation(); e.preventDefault(); input.focus(); } };
  addEventListener('keydown', node._trap, true);
  addEventListener('focusin', node._trap, true);
  overlayHooks.push();
  applyWallpaper(node, look.lock_wallpaper || look.wallpaper, look.lock_wallpaper ? "" : look.desktop_color);
  node.style.visibility = 'hidden'; // o borrão (body.locked, CSS do boot) já protege a tela enquanto o CSS do cartão chega
  document.body.append(node);
  document.body.classList.add('locked');
  usarCss('sob-demanda/bloqueio').then(() => { if (node) node.style.visibility = ''; });
  paintDots();
  setTimeout(() => input.focus(), 50);
  return true;
}

function unlock() {
  if (!node) return;
  node._stop(); removeEventListener('keydown', node._trap, true); removeEventListener('focusin', node._trap, true);
  node.classList.add('out');
  const n = node; node = null;
  document.body.classList.remove('locked');
  overlayHooks.pop();
  lastActive = Date.now();
  setTimeout(() => n.remove(), 220);
}
