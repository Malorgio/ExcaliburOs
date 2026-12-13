// Tela de bloqueio (decisões #113 e #255): data e hora em cima, avatar, nome e campo de senha (com "mostrar" e a seta de
// entrar) embaixo; Teclado virtual, Suspender e Mudar usuário no rodapé. Usa o papel de parede escolhido para ela.
// Aparece ao abrir o Excalibur, pelo menu (⌃⇧L) e depois de X minutos parado.
// A senha só é conferida no Rust (hash Argon2id, com limite de tentativas). Mudar para outra conta reinicia o Excalibur
// nela (contas.rs): nada da conta anterior fica na memória. Esconde as abas e a chamada (WebViews nativos) enquanto
// estiver na tela. Limite: protege o acesso à interface; os dados em disco são protegidos pelo Cofre e pelo FileVault.
import { invoke, listen } from '../api.js';
import { el, overlayHooks, usarCss } from '../util.js';
import { icon } from '../icons.js';
import { applyWallpaper } from './wallpapers.js';
import { precisaBloquear, podeTrocar, iniciaisDe, relogio, teclado, aplicarTecla } from './lock-core.js';
import { avatarConteudo } from './avatar.js';

let account = null, node = null, lastActive = Date.now(), timer = null;
let sessao = { ativa: 'principal', principal: true, contas: [], entrada_ok: false };
const subs = new Set();
let look = {}; // ajustes atuais (papel de parede da tela de bloqueio)
document.addEventListener('exc-settings', (e) => { look = e.detail || {}; });

export const isLocked = () => !!node;
export const getAccount = () => account;
/** Contas deste computador (Ajustes › Conta e a tela de bloqueio leem daqui). */
export const getSessao = () => sessao;
/** Avisa quando a conta muda (Ajustes, Courier, Arauto leem daqui). */
export function onAccount(fn) { subs.add(fn); if (account) fn(account); return () => subs.delete(fn); }
export function setAccount(a) { account = a; subs.forEach((f) => { try { f(a); } catch { /* ignora */ } }); }
export async function recarregarContas() {
  try { sessao = { ...sessao, contas: await invoke('contas_listar') }; if (account) subs.forEach((f) => f(account)); } catch { /* mantém */ }
  return sessao;
}
/** A conta aberta como aparece no registro (nome, cor e avatar). */
export const contaAtiva = () => sessao?.contas?.find((c) => c.id === sessao.ativa) || null;

export const initials = (name) => iniciaisDe(name) || '•';

const SV = (d) => `<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const IC = { // SVG estático
  lua: SV('<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/><path d="M15 4h3l-3 3.5h3M19.5 8.5h2l-2 2.5h2"/>'),
  trocar: SV('<circle cx="9" cy="9" r="3"/><path d="M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6"/><circle cx="16.5" cy="11" r="2.4"/><path d="M15.2 15.1c2.4-.4 4.6.9 5.3 3.9"/><path d="M14 3.5h5.5l-1.8-1.6M19.5 6.5H14l1.8 1.6"/>'),
  teclado: SV('<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 9.5h.01M9 9.5h.01M12 9.5h.01M15 9.5h.01M18 9.5h.01M6 12.5h.01M9 12.5h.01M12 12.5h.01M15 12.5h.01M18 12.5h.01M8 15.2h8"/>'),
  seta: SV('<path d="M5 12h13M12.5 6.5l5.5 5.5-5.5 5.5"/>'),
  pessoa: SV('<circle cx="12" cy="8.5" r="3.6"/><path d="M5 19.5c.9-3.7 3.7-5.6 7-5.6s6.1 1.9 7 5.6"/>'),
};
const svg = (k, size) => {
  const s = el('span', { class: 'lk-ic', 'aria-hidden': 'true' }); s.innerHTML = IC[k];
  if (size) { s.firstChild.setAttribute('width', String(size)); s.firstChild.setAttribute('height', String(size)); }
  return s;
};

export async function init() {
  try { setAccount(await invoke('account_get')); } catch { setAccount({ name: '', email: '', phone: '', has_pin: false, lock_min: 10 }); }
  try { sessao = await invoke('conta_sessao'); } catch { /* conta única */ }
  for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel']) addEventListener(ev, () => { lastActive = Date.now(); }, { capture: true, passive: true });
  listen('tabs-changed', () => { lastActive = Date.now(); }); // navegar numa aba também conta como uso
  clearInterval(timer);
  timer = setInterval(() => {
    const m = account?.lock_min || 0;
    if (precisaBloquear(account, sessao.contas) && m > 0 && !node && Date.now() - lastActive > m * 60000) lock();
  }, 15000);
  // acabou de trocar de conta com a senha conferida: entra direto (passe de uso único, conferido no Rust)
  if (precisaBloquear(account, sessao.contas) && !sessao.entrada_ok) lock();
}

/** Bloqueia. Devolve false quando não há o que proteger (conta única sem senha). */
export function lock() {
  if (node || !precisaBloquear(account, sessao.contas)) return false;
  const conta = () => sessao.contas.find((c) => c.id === sessao.ativa) || { id: sessao.ativa, nome: account?.name || '', cor: 210, tem_senha: !!account?.has_pin };
  let alvo = conta(); // conta escolhida na tela
  let escolhendo = false, busy = false, vk = null, vkEstado = { maiuscula: false, simbolos: false };

  const clock = el('div', { class: 'lk-clock' }), date = el('div', { class: 'lk-date' });
  const tick = () => { const r = relogio(); clock.textContent = r.hora; date.textContent = r.data; };
  tick();
  const clockTimer = setInterval(tick, 10000);

  const msg = el('div', { class: 'lk-msg', role: 'alert' });
  const input = el('input', { class: 'lk-senha', type: 'password', autocomplete: 'current-password', placeholder: 'Senha', 'aria-label': 'Senha', spellcheck: 'false', maxlength: '128' });
  const olho = el('button', { class: 'lk-olho', type: 'button', 'aria-label': 'Mostrar senha', 'aria-pressed': 'false', onclick: () => {
    const ver = input.type === 'password'; input.type = ver ? 'text' : 'password';
    olho.setAttribute('aria-pressed', String(ver)); olho.setAttribute('aria-label', ver ? 'Ocultar senha' : 'Mostrar senha');
    olho.replaceChildren(icon(ver ? 'eyeOff' : 'eye', { size: 16 })); input.focus();
  } }, icon('eye', { size: 16 }));
  // uma ação principal só: a seta dentro do campo; sem campo (conta sem senha), um botão de texto (decisão #255)
  const ir = el('button', { class: 'lk-ir', type: 'button', onclick: () => submit() });
  const campo = el('div', { class: 'lk-campo' }, input, olho, ir);
  const caps = el('div', { class: 'lk-caps', 'aria-live': 'polite' });
  const vigiaCaps = (e) => { caps.textContent = e.getModifierState?.('CapsLock') ? 'Caps Lock ativado' : ''; };
  input.addEventListener('keydown', vigiaCaps); input.addEventListener('keyup', vigiaCaps);
  const centro = el('div', { class: 'lk-centro' });

  const avatar = (c) => el('div', { class: 'lk-avatar', style: `--lk-cor:${c.cor ?? 210}`, 'aria-hidden': 'true' }, avatarConteudo(c) || svg('pessoa', 38));

  function pintarCentro() {
    if (escolhendo) {
      centro.replaceChildren(
        el('div', { class: 'lk-titulo', text: 'Escolha a conta' }),
        el('div', { class: 'lk-dica', text: 'Cada conta tem as próprias pastas e ajustes.' }),
        el('ul', { class: 'lk-contas', role: 'list' }, ...sessao.contas.map((c) => el('li', {},
          el('button', { class: 'lk-conta' + (c.id === alvo.id ? ' atual' : ''), type: 'button', 'aria-label': `Entrar como ${c.nome || 'conta principal'}${c.id === sessao.ativa ? ' (conta aberta)' : ''}`,
            onclick: () => { alvo = c; escolhendo = false; msg.textContent = ''; pintarCentro(); setTimeout(() => input.focus(), 30); } },
            avatar(c), el('span', { class: 'lk-conta-nome', text: c.nome || 'Conta principal' }),
            c.id === sessao.ativa ? el('span', { class: 'lk-conta-dica', text: 'Aberta' }) : null)))),
        el('button', { class: 'lk-link', type: 'button', text: 'Voltar', onclick: () => { escolhendo = false; pintarCentro(); input.focus(); } }));
      setTimeout(() => centro.querySelector('.lk-conta.atual, .lk-conta')?.focus(), 30);
      return;
    }
    input.value = ''; input.type = 'password'; olho.replaceChildren(icon('eye', { size: 16 })); olho.setAttribute('aria-pressed', 'false'); caps.textContent = '';
    const outra = alvo.id !== sessao.ativa, semSenha = alvo.tem_senha === false && !outra;
    const rotulo = outra || semSenha ? 'Entrar' : 'Desbloquear';
    ir.classList.toggle('texto', semSenha); ir.setAttribute('aria-label', rotulo); ir.title = semSenha ? '' : rotulo;
    if (semSenha) ir.textContent = rotulo; else ir.replaceChildren(svg('seta', 15));
    if (!semSenha) campo.append(ir);
    centro.replaceChildren(...[avatar(alvo), el('div', { class: 'lk-name', text: alvo.nome || account?.name || 'Excalibur' }),
      outra ? el('div', { class: 'lk-sub', text: 'O Excalibur vai reiniciar nesta conta.' })
        : semSenha ? el('div', { class: 'lk-dica', text: 'Esta conta não tem senha.' }) : null,
      semSenha ? ir : campo, caps, msg].filter(Boolean));
    node?.querySelector('.lk-card')?.setAttribute('aria-label', `Conta ${alvo.nome || 'principal'}`);
  }

  const tremer = () => { const c = node?.querySelector('.lk-card'); if (!c) return; c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake'); };
  async function submit() {
    if (busy) return;
    if (alvo.tem_senha !== false && !input.value) { msg.textContent = 'Digite a senha.'; input.focus(); return; }
    busy = true; msg.textContent = ''; ir.disabled = true;
    try {
      const r = await invoke('conta_entrar', { id: alvo.id, senha: input.value });
      if (!r.ok) { msg.textContent = 'Senha incorreta. Tente de novo.'; tremer(); }
      else if (r.reiniciar) {
        msg.textContent = `Abrindo a conta ${alvo.nome}…`;
        node.classList.add('saindo');
        await invoke('conta_reiniciar').catch((e) => { msg.textContent = String(e?.message ?? e); });
        return;
      } else { unlock(); return; }
    } catch (e) { msg.textContent = String(e?.message ?? e); }
    input.value = ''; busy = false; ir.disabled = false; input.focus();
  }
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });

  // ---------------- teclado virtual
  function pintarTeclado() {
    if (!vk) return;
    vk.replaceChildren(...teclado(vkEstado).map((linha) => el('div', { class: 'lk-vk-linha' }, ...linha.map((t) => {
      const especial = ['⇧', '⌫', '↵', '?123', 'ABC', 'espaço'].includes(t);
      const rot = { '⇧': 'Maiúsculas', '⌫': 'Apagar', '↵': 'Entrar', '?123': 'Símbolos', ABC: 'Letras', espaço: 'Espaço' }[t] || t;
      return el('button', { class: 'lk-vk-t' + (especial ? ' esp' : '') + (t === 'espaço' ? ' espaco' : '') + (t === '⇧' && vkEstado.maiuscula ? ' on' : ''), type: 'button', tabindex: '-1', 'aria-label': rot,
        onpointerdown: (e) => e.preventDefault(), // o foco fica no campo de senha
        onclick: () => tecla(t) }, t === 'espaço' ? '' : t);
    }))));
  }
  function tecla(t) {
    if (t === '⇧') { vkEstado.maiuscula = !vkEstado.maiuscula; return pintarTeclado(); }
    if (t === '?123' || t === 'ABC') { vkEstado.simbolos = t === '?123'; return pintarTeclado(); }
    if (!input.isConnected) return;
    const r = aplicarTecla(input.value, t, input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length);
    input.value = r.valor; input.setSelectionRange(r.cursor, r.cursor); input.focus();
    if (vkEstado.maiuscula && !['⌫', '↵'].includes(t)) { vkEstado.maiuscula = false; pintarTeclado(); }
    if (r.enviar) submit();
  }
  const bTeclado = el('button', { class: 'lk-teclado-b', type: 'button', 'aria-pressed': 'false', 'aria-label': 'Teclado virtual', onclick: () => {
    if (vk) { vk.remove(); vk = null; bTeclado.setAttribute('aria-pressed', 'false'); node.classList.remove('com-teclado'); return; }
    vk = el('div', { class: 'lk-vk', role: 'group', 'aria-label': 'Teclado virtual' }); pintarTeclado(); node.append(vk);
    bTeclado.setAttribute('aria-pressed', 'true'); node.classList.add('com-teclado'); input.focus();
  } }, svg('teclado', 18), el('span', { text: 'Teclado virtual' }));
  bTeclado.classList.add('lk-acao-b');

  // ---------------- ações de baixo
  const acao = (ic, rotulo, fn, extra = {}) => el('button', { class: 'lk-acao', type: 'button', 'aria-label': rotulo, onclick: fn, ...extra }, svg(ic, 18), el('span', { text: rotulo }));
  const acoes = el('div', { class: 'lk-acoes' },
    acao('lua', 'Suspender', async () => { try { await invoke('system_power', { action: 'sleep' }); } catch (e) { msg.textContent = String(e?.message ?? e); } }),
    podeTrocar(sessao.contas) ? acao('trocar', 'Mudar usuário', () => { escolhendo = true; msg.textContent = ''; pintarCentro(); }, { 'aria-label': 'Mudar usuário' }) : null);

  node = el('div', { id: 'lock', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Excalibur bloqueado' },
    el('div', { class: 'lk-layout' },
      el('div', { class: 'lk-top' }, date, clock),
      el('div', { class: 'lk-card', role: 'group' }, centro)),
    el('div', { class: 'lk-rodape' }, bTeclado, acoes));
  pintarCentro();
  node._stop = () => clearInterval(clockTimer);
  // nada por trás recebe teclado enquanto bloqueado
  node._trap = (e) => { if (node && !node.contains(e.target)) { e.stopPropagation(); e.preventDefault(); (node.querySelector('.lk-senha') || node.querySelector('button'))?.focus(); } };
  addEventListener('keydown', node._trap, true);
  addEventListener('focusin', node._trap, true);
  overlayHooks.push();
  applyWallpaper(node, look.lock_wallpaper || look.wallpaper, look.lock_wallpaper ? '' : look.desktop_color);
  node.style.visibility = 'hidden'; // o borrão (body.locked, CSS do boot) já protege a tela enquanto o CSS do cartão chega
  document.body.append(node);
  document.body.classList.add('locked');
  // o que está por trás sai da árvore de acessibilidade: leitor de tela não lê janelas nem Dock com a tela bloqueada
  node._inertes = [...document.body.children].filter((e) => e !== node && !e.inert);
  node._inertes.forEach((e) => { e.inert = true; });
  usarCss('sob-demanda/bloqueio').then(() => { if (node) node.style.visibility = ''; });
  setTimeout(() => input.focus(), 50);
  return true;
}

function unlock() {
  if (!node) return;
  node._stop(); removeEventListener('keydown', node._trap, true); removeEventListener('focusin', node._trap, true);
  node._inertes.forEach((e) => { e.inert = false; });
  node.classList.add('out');
  const n = node; node = null;
  document.body.classList.remove('locked');
  overlayHooks.pop();
  lastActive = Date.now();
  setTimeout(() => n.remove(), 220);
}
