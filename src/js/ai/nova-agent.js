// Ciclo do agente da Nova: modelo → ferramentas → modelo … até a resposta final (no máximo 8 rodadas).
// A interface recebe cada passo (onStep) e decide as confirmações (confirm) — nada "ask" roda sem um sim.
import { invoke } from '../api.js';
import * as wm from '../windows/wm.js';
import { getAccount } from '../desktop/lock.js';
import { byName, toolSchemas } from './nova-tools.js';
import { ferramentas } from './nova-modelos.js';
import { agentPrompt, parseArgs, clip, ativacao, relatorioModoTotal } from './nova-core.js';
import { APPS } from '../windows/registry.js';

const MAX_ROUNDS = 8;
const CHAVE_TOTAL = 'exc.nova.modoTotal'; // preferência de interface, não segredo (localStorage já é separado por conta)

/** Modo total de acesso (decisão #137): todas as ferramentas vão em todo pedido, não só as do assunto. */
export const modoTotal = () => { try { return localStorage.getItem(CHAVE_TOTAL) === '1'; } catch { return false; } };
function definirModoTotal(on) { try { if (on) localStorage.setItem(CHAVE_TOTAL, '1'); else localStorage.removeItem(CHAVE_TOTAL); } catch { /* sem armazenamento */ } }

/** A frase de ativação liga ou desliga o modo total e responde com o estado real (sem modelo: funciona offline). */
export async function responderAtivacao(text, model = '') {
  const a = ativacao(text);
  if (!a) return null;
  definirModoTotal(a === 'ligar');
  return relatorioModoTotal({ ligar: a === 'ligar', ferramentas: toolSchemas().length, apps: Object.keys(APPS).length, modelo: model });
}

export function systemMessage() {
  const f = wm.focusedWin();
  return { role: 'system', content: agentPrompt({ user: getAccount()?.name || '', focused: f?.titleEl.textContent || '', windows: wm.list().map((w) => w.titleEl.textContent), modoTotal: modoTotal() }) };
}

/**
 * Roda o agente.
 * @param {object} o
 * @param {Array} o.history mensagens anteriores ({role, content}) da conversa
 * @param {string} o.text pedido do usuário
 * @param {string} [o.model]
 * @param {(step) => void} [o.onStep] {kind:'tool', name, level, args, status:'running'|'done'|'error'|'denied', say, error, undo, open}
 * @param {(call) => Promise<boolean>} [o.confirm] pergunta ao usuário antes de ferramentas "ask"
 * @param {(msgs, tools) => Promise<{content, tool_calls}>} [o.complete] troca o modelo (testes)
 * @returns {Promise<{reply: string, steps: object[]}>}
 */
export async function runAgent({ history = [], text, model, onStep = () => {}, confirm = async () => false, complete, signal } = {}) {
  const ativ = await responderAtivacao(text, model);
  if (ativ) return { reply: ativ, steps: [] };
  const call = complete || ((messages, tools) => invoke('ai_complete', { messages, tools, model: model || null }));
  const nomes = modoTotal() ? new Set(toolSchemas().map((t) => t.function.name)) : ferramentas(text, history.filter((m) => m.role === 'user').map((m) => m.content));
  const tools = toolSchemas().filter((t) => nomes.has(t.function.name));
  const msgs = [systemMessage(), ...history.slice(-16).map((m) => ({ role: m.role, content: m.content })), { role: 'user', content: text }];
  const steps = [];
  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (signal?.aborted) return { reply: 'Parei.', steps };
    const r = await call(msgs, tools);
    const calls = r.tool_calls || [];
    if (!calls.length) return { reply: (r.content || '').trim() || 'Pronto.', steps };
    msgs.push({ role: 'assistant', content: r.content || '', tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.arguments } })), ...(r.claude ? { claude: r.claude } : {}) }); // claude: blocos originais, que precisam voltar intactos
    for (const c of calls) {
      const t = byName.get(c.name);
      const step = { kind: 'tool', id: c.id, name: c.name, level: t?.level || 'read', args: {}, status: 'running' };
      let result;
      try {
        if (!t) throw new Error(`Ferramenta desconhecida: ${c.name}`);
        step.args = parseArgs(c.arguments);
        for (const req of t.required) if (step.args[req] == null || step.args[req] === '') throw new Error(`Falta “${req}”.`);
        if (t.level === 'ask' || t.pergunta?.(step.args)) { // pergunta(args): "act" que vira "ask" conforme o pedido (enviar de verdade)
          step.status = 'confirm'; onStep({ ...step });
          if (!(await confirm({ name: c.name, args: step.args, description: t.description }))) {
            step.status = 'denied'; steps.push(step); onStep({ ...step });
            msgs.push({ role: 'tool', tool_call_id: c.id, content: 'O usuário preferiu não fazer isso agora (cancelou). Diga em uma frase que não foi feito e não tente de novo.' });
            continue;
          }
          step.status = 'running';
        }
        onStep({ ...step });
        const out = await t.run(step.args);
        Object.assign(step, { status: 'done', say: out.say, undo: out.undo || null, open: out.open || null });
        result = out.text;
      } catch (e) {
        Object.assign(step, { status: 'error', error: e?.message || String(e) });
        result = `Erro: ${step.error}`;
      }
      steps.push(step); onStep({ ...step });
      msgs.push({ role: 'tool', tool_call_id: c.id, content: clip(result, 60000) });
    }
  }
  return { reply: 'Fiz o que deu dentro do limite de passos. Quer que eu continue?', steps };
}

/** Rótulo curto de cada ferramenta para a interface. */
export const TOOL_LABEL = {
  open_app: 'Abrir app', list_windows: 'Ver janelas', open_url: 'Abrir na Avalon', set_theme: 'Mudar tema', set_wallpaper: 'Papel de parede', lock_screen: 'Bloquear tela',
  list_agenda: 'Consultar Agenda', create_event: 'Criar compromisso', update_event: 'Corrigir compromisso', delete_event: 'Apagar compromisso', list_reminders: 'Ver lembretes', create_reminder: 'Criar lembrete',
  search_contacts: 'Procurar contato', save_contact: 'Salvar contato', message_contact: 'Mensagem',
  search_notes: 'Buscar notas', read_note: 'Ler nota', create_note: 'Criar nota', edit_note: 'Editar nota',
  search_files: 'Buscar arquivos', read_file: 'Ler arquivo', write_file: 'Gravar arquivo', open_file: 'Abrir arquivo',
  list_boards: 'Ver Fluxo', create_card: 'Criar cartão', move_card: 'Mover cartão',
  contexto_unificado: 'Busca em tudo', agenda_conflitos: 'Conflitos da Agenda', horarios_livres: 'Horários livres', planejar_semana: 'Planejar a semana', criar_varios: 'Criar compromissos', executar_script: 'Rodar script',
  add_transaction: 'Lançar no Controle', finance_summary: 'Resumo financeiro', business_overview: 'Ver a gestão no Camelot',
};
