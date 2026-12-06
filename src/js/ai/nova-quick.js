// Nova rápida (estilo Siri): ⌥Espaço em qualquer lugar do Excalibur abre uma barra flutuante; você fala ou digita
// e a Nova age nos apps (mesmas ferramentas da janela da Nova). Esc fecha. Sem modelo de IA, lembretes e
// compromissos ainda funcionam pelo leitor de frases offline.
import { invoke } from '../api.js';
import { el, errMsg, overlayHooks, usarCss } from '../util.js';
import { renderMarkdown } from '../md.js';
import * as wm from '../windows/wm.js';
import { runAgent } from './nova-agent.js';
import { ativacao } from './nova-core.js';
import { escolher } from './nova-modelos.js';
import { stepEl, askConfirm, dictation } from './nova-ui.js';
import { isIntent, parseIntent } from './nova-intent.js';
import { intentCard } from './agent.js';
import { criarRosto } from './nova-rosto.js';
import { icon } from '../icons.js';

let node = null, history = [], busy = false, rosto = null;

// a Nova rápida abre sem nenhum app aberto: traz também o CSS compartilhado e o dos cartões do agente
export const css = () => { usarCss('apps/compartilhado'); usarCss('apps/ai'); if (!document.getElementById('nova-css')) document.head.append(el('link', { id: 'nova-css', rel: 'stylesheet', href: 'styles/nova.css' })); };

export function toggle(force) {
  if (node && force !== true) return close();
  if (node) { node.querySelector('input')?.focus(); return; }
  open();
}

function close() {
  if (!node) return;
  rosto?.destruir(); rosto = null;
  node.remove(); node = null; overlayHooks.pop();
}

function open() {
  css();
  const input = el('input', { type: 'text', class: 'campo-nu', placeholder: 'Peça à Nova… (ex.: “me lembre de pagar o aluguel dia 5 às 9h”)', 'aria-label': 'Pedido para a Nova', autocomplete: 'off' });
  const out = el('div', { class: 'nq-out', 'aria-live': 'polite' });
  let dict = null;
  const mic = el('button', { class: 'nq-mic', title: 'Falar (ditado)', 'aria-label': 'Falar', onclick: () => {
    if (dict) { dict.stop(); return; }
    dict = dictation((t, fin) => { input.value = t; if (fin) { dict = null; mic.classList.remove('on'); go(); } }, () => { dict = null; mic.classList.remove('on'); });
    if (!dict) { input.placeholder = 'Ditado indisponível aqui: use o ditado do macOS (Fn duas vezes).'; return; }
    mic.classList.add('on'); dict.start();
  } }, icon('mic', { size: 18 }));
  async function go() {
    const text = input.value.trim();
    if (!text || busy) return;
    busy = true; input.value = '';
    rosto?.fase('pensando');
    const turn = el('div', { class: 'nq-turn' }, el('div', { class: 'nq-you', text: text }));
    const steps = el('div', { class: 'nv-steps' });
    const thinking = el('div', { class: 'muted nq-thinking', text: 'Pensando…' });
    turn.append(steps, thinking); out.append(turn); out.scrollTop = out.scrollHeight;
    let status = null;
    try { status = await invoke('ai_status'); } catch { /* offline */ }
    try {
      const usar = status?.model || (status?.local ? escolher(status.models, text) : '');
      if (!ativacao(text) && (!status?.reachable || !usar)) {
        thinking.remove();
        if (isIntent(text)) { const p = parseIntent(text); if (p.title) { turn.append(intentCard(p, () => input.focus())); return; } }
        rosto?.fase('pronta', { pedido: text });
        turn.append(el('div', { class: 'nq-reply', text: 'Estou sem modelo de IA agora (abra a Nova e toque em Configurar). Lembretes e compromissos funcionam mesmo assim: “lembrar de … amanhã às 9”.' }));
        return;
      }
      const nodes = new Map();
      const { reply } = await runAgent({
        history, text, model: usar,
        onStep: (st) => { const n = stepEl(st); const o = nodes.get(st.id); if (o) o.replaceWith(n); else steps.append(n); nodes.set(st.id, n); out.scrollTop = out.scrollHeight; },
        confirm: (c) => askConfirm(steps, c),
      });
      thinking.remove();
      const b = el('div', { class: 'nq-reply md' }); b.innerHTML = renderMarkdown(reply); // o renderizador escapa antes
      turn.append(b);
      rosto?.falar(reply, { pedido: text });
      history.push({ role: 'user', content: text }, { role: 'assistant', content: reply });
      history = history.slice(-12);
    } catch (e) {
      thinking.remove(); rosto?.fase('erro');
      turn.append(el('div', { class: 'nq-reply', text: 'Não consegui: ' + errMsg(e).replace(/^NO_TOOLS: /, '') }));
    } finally { busy = false; out.scrollTop = out.scrollHeight; input.focus(); }
  }
  // o rosto reage ao que você escreve (pedido ou busca)
  input.addEventListener('input', () => { if (!busy) rosto?.fase('digitando', { pedido: input.value }); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); go(); }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
  node = el('div', { class: 'nq', role: 'dialog', 'aria-label': 'Nova rápida', onclick: (e) => { if (e.target === node) close(); } },
    el('div', { class: 'nq-box' },
      el('div', { class: 'nq-bar' }, (rosto = criarRosto({ tamanho: 34, classe: 'nr-mini' })).el, input, mic,
        el('button', { class: 'nq-more', title: 'Abrir a Nova', 'aria-label': 'Abrir a janela da Nova', onclick: () => { close(); wm.open('ai'); } }, icon('expand', { size: 17 }))),
      out,
      el('div', { class: 'nq-foot muted', text: '⌥Espaço abre e fecha · Enter envia · Esc fecha · ações sensíveis pedem confirmação' })));
  if (history.length) {
    for (let i = 0; i < history.length; i += 2) out.append(el('div', { class: 'nq-turn' }, el('div', { class: 'nq-you', text: history[i].content }), el('div', { class: 'nq-reply', text: history[i + 1]?.content || '' })));
  }
  overlayHooks.push();
  document.body.append(node);
  input.focus();
}
