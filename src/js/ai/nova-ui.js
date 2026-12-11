// Peças visuais do agente: linha de cada ação (com Desfazer/Abrir) e cartão de confirmação.
import { el, toast, errMsg } from '../util.js';
import { TOOL_LABEL } from './nova-agent.js';

const ICON = { running: '…', done: '✓', error: '!', denied: '×', confirm: '?' };

function describe(name, a) {
  switch (name) {
    case 'delete_event': return `Apagar o compromisso ${a.title ? `“${a.title}”` : a.id} da Agenda?`;
    case 'write_file': return `Gravar ${String(a.path).split('/').pop()}? ${a.summary || ''}`;
    case 'lock_screen': return 'Bloquear a tela agora?';
    case 'message_contact': return `Enviar pela Távola para ${a.who}?`;
    case 'criar_varios': return `Criar ${Array.isArray(a.events) ? a.events.length : 0} compromisso(s) na Agenda?`;
    case 'executar_script': return `Rodar este script (${a.language === 'python' ? 'Python' : 'shell'}, sem internet, numa caixa de areia)? ${a.goal || ''}`;
    default: return `${TOOL_LABEL[name] || name}?`;
  }
}

/** Linha de uma ação já feita (ou em andamento). Atualize chamando de novo com o mesmo step.id. */
export function stepEl(step) {
  const undo = step.status === 'done' && step.undo;
  const node = el('div', { class: `nv-step ${step.status}`, 'data-id': step.id || '' },
    el('span', { class: 'nv-step-ic', 'aria-hidden': 'true', text: ICON[step.status] || '•' }),
    el('span', { class: 'nv-step-t' }, el('strong', { text: TOOL_LABEL[step.name] || step.name }),
      el('span', { class: 'muted', text: step.status === 'error' ? step.error : step.status === 'denied' ? 'não autorizado' : step.say || '' })),
    step.status === 'done' && step.open ? el('button', { class: 'btn', text: 'Abrir', onclick: () => step.open() }) : null,
    undo ? el('button', { class: 'btn', text: 'Desfazer', onclick: async (e) => {
      e.currentTarget.disabled = true;
      try { await step.undo(); node.classList.add('undone'); e.currentTarget.textContent = 'Desfeito'; toast('Desfeito.'); } catch (er) { toast(errMsg(er), true); e.currentTarget.disabled = false; }
    } }) : null);
  return node;
}

/** Mostra (dentro de `host`) um cartão pedindo confirmação; resolve true/false. */
export function askConfirm(host, call) {
  return new Promise((resolve) => {
    const done = (v) => { card.remove(); resolve(v); };
    const lista = call.name === 'criar_varios' && Array.isArray(call.args.events) ? call.args.events.map((e) => `${String(e.start || '').replace('T', ' ')}  ${e.title || ''}${e.location ? ' @ ' + e.location : ''}`).join('\n') : null;
    const texto = lista ?? (['write_file', 'message_contact', 'executar_script'].includes(call.name) ? String(call.args.content ?? call.args.text ?? call.args.code ?? '') : null);
    const preview = texto != null ? el('pre', { class: 'nv-preview', text: texto.slice(0, 3000) }) : null;
    const card = el('div', { class: 'nv-confirm', role: 'alertdialog', 'aria-label': 'Confirmar ação da Nova' },
      el('strong', { text: describe(call.name, call.args) }), preview,
      el('div', { class: 'row' }, el('button', { class: 'btn', text: 'Não', onclick: () => done(false) }), el('button', { class: 'btn primary', text: 'Sim, pode fazer', onclick: () => done(true) })));
    host.append(card);
    card.querySelector('.btn.primary').focus();
  });
}

/** Ditado por voz quando o sistema oferece (Web Speech). Devolve null se não houver. */
export function dictation(onText, onEnd) {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!R) return null;
  let rec = null;
  return {
    start() {
      rec = new R(); rec.lang = 'pt-BR'; rec.interimResults = true; rec.continuous = false;
      rec.onresult = (e) => onText([...e.results].map((r) => r[0].transcript).join(''), e.results[e.results.length - 1].isFinal);
      rec.onerror = (e) => { toast(e.error === 'not-allowed' ? 'Sem permissão para o microfone/ditado.' : 'O ditado falhou.', true); onEnd?.(); };
      rec.onend = () => onEnd?.();
      rec.start();
    },
    stop() { try { rec?.stop(); } catch { /* já parou */ } },
  };
}
