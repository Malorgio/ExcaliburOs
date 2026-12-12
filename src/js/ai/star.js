// AI Star: conversa em streaming com modelo local (Ollama) ou endpoint configurado pelo usuário.
// O contexto enviado é sempre o que o usuário adicionou explicitamente (chips removíveis).
import { icon } from '../icons.js';
import { criarRosto, juntos } from './nova-rosto.js';
import { invoke, listen, pickFile } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, fmtDate, encolhivel } from '../util.js';
import { renderMarkdown } from '../md.js';
import * as wm from '../windows/wm.js';
import { popMenu } from '../desktop/menu.js';
import { share } from '../share.js';
import { exportMenuItems } from '../export.js';
import { isIntent, parseIntent } from './nova-intent.js';
import { intentCard, mountAgent } from './agent.js';
import { runAgent } from './nova-agent.js';
import { stepEl, askConfirm, dictation } from './nova-ui.js';
import { saudacao, ativacao } from './nova-core.js';
import { escolher, simples } from './nova-modelos.js';
import { getAccount } from '../desktop/lock.js';

let inst = null;

// ícone de traço (grade 24), SVG estático deste arquivo
const ico = (d) => { const s = el('span', { class: 'ai-ico', 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 24 24">${d}</svg>`; return s; };

export async function mount(root, ctx) {
  if (!document.getElementById('nova-css')) document.head.append(el('link', { id: 'nova-css', rel: 'stylesheet', href: 'styles/nova.css' }));
  const S = { conv: null, msgs: [], context: [], status: null, streaming: false, stream: '', editing: null, raf: 0 };
  const call = (cmd, args) => invoke(cmd, args).catch((e) => { toast(errMsg(e), true); throw e; });
  // rosto: só o grande, na conversa vazia. O pequeno na caixa de texto repetia a janela e o próprio rosto (decisão #168).
  const rosto = juntos(criarRosto({ tamanho: 104 }));
  const ultimoPedido = () => S.msgs.findLast((m) => m.role === 'user')?.content || '';

  const list = el('div', { class: 'list lado-so-aberta' });
  const model = el('select', { title: 'Modelo', 'aria-label': 'Modelo' });
  const badge = el('div', { class: 'ai-selo muted' });
  const msgs = el('div', { class: 'ai-msgs' });
  const col = el('div', { class: 'ai-col' });
  const chips = el('div', { class: 'refs' });
  const input = el('textarea', { rows: '1', class: 'campo-nu', placeholder: 'Como posso ajudar?', 'aria-label': 'Mensagem' });
  const sendBtn = el('button', { class: 'btn primary ai-b', title: 'Enviar (Enter)', 'aria-label': 'Enviar', onclick: () => send() }, ico('<path d="M12 19V5M6 11l6-6 6 6"/>'));
  const stopBtn = el('button', { class: 'btn ai-b', title: 'Parar', 'aria-label': 'Parar', hidden: true, onclick: () => { S.abort?.abort(); invoke('ai_cancel', { conv: S.conv }); } }, ico('<rect x="7" y="7" width="10" height="10" rx="2"/>'));
  let dict = null;
  const micBtn = el('button', { class: 'btn ai-b', title: 'Falar com a Nova (ditado do macOS)', 'aria-label': 'Ditado', onclick: () => {
    if (dict) { dict.stop(); return; }
    dict = dictation((t, fin) => { input.value = t; if (fin) { dict = null; micBtn.classList.remove('on'); send(); } }, () => { dict = null; micBtn.classList.remove('on'); });
    if (!dict) return toast('Ditado indisponível aqui. Use o ditado do macOS (tecla Fn duas vezes) no campo de texto.', true);
    micBtn.classList.add('on'); dict.start();
  } }, ico('<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/>'));
  const ctxBtn = el('button', { class: 'btn ai-b', title: 'Adicionar contexto: janela, página ou arquivo', 'aria-label': 'Adicionar contexto', onclick: (e) => contextMenu(e) }, ico('<path d="M12 5.5v13M5.5 12h13"/>'));
  msgs.append(col);
  const intentSlot = el('div', { class: 'nv-slot' });
  const agentBox = el('div', { class: 'ai-agent', hidden: true });
  let agentReady = false;
  const modeBtns = el('div', { class: 'seg', role: 'tablist', 'aria-label': 'Modo da Nova' });
  function setMode(m) {
    modo = m;
    if (!conf.hidden) { configurar(false); return; }
    const agent = m === 'agent';
    msgs.hidden = agent; aiIn.hidden = agent; agentBox.hidden = !agent;
    modeBtns.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.m === m));
    if (agent && !agentReady) { agentReady = true; mountAgent(agentBox); }
  }
  modeBtns.append(el('button', { 'data-m': 'chat', class: 'on', text: 'Conversa', onclick: () => setMode('chat') }), el('button', { 'data-m': 'agent', text: 'Agente', onclick: () => setMode('agent') }));
  const aiIn = el('div', { class: 'ai-in' }, el('div', { class: 'box' }, intentSlot, chips,
    el('div', { class: 'ai-caixa' }, input, el('div', { class: 'ai-linha' }, ctxBtn, model, el('span', { class: 'grow' }), micBtn, stopBtn, sendBtn)), badge));

  // Configurar: tela própria, no lugar da conversa
  const conf = el('div', { class: 'ai-conf', hidden: true });
  const confBtn = el('button', { class: 'btn ai-b', title: 'Modelos e APIs', 'aria-label': 'Configurar modelos e APIs', 'aria-pressed': 'false', onclick: () => configurar(conf.hidden) },
    ico('<path d="M4 8h9M17 8h3M4 16h3M11 16h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>'));
  let modo = 'chat', fecharConf = null;
  async function configurar(abrir) {
    if (abrir === !conf.hidden) return;
    conf.hidden = !abrir; confBtn.classList.toggle('on', abrir); confBtn.setAttribute('aria-pressed', String(abrir));
    if (!abrir) { fecharConf?.(); fecharConf = null; clear(conf); setMode(modo); return; }
    msgs.hidden = aiIn.hidden = agentBox.hidden = true;
    modeBtns.querySelectorAll('button').forEach((b) => b.classList.remove('on'));
    const limpar = await (await import('./nova-config.js')).montar(conf, { aoMudar: loadStatus, abrirSite: (u) => wm.ctxBase.navigate(u) });
    if (conf.hidden) limpar(); else fecharConf = limpar;
  }

  const main = el('div', { class: 'ai-main vazia' },
    el('div', { class: 'ai-top' }, modeBtns, el('div', { class: 'grow' }), confBtn),
    msgs, agentBox, conf, aiIn);
  root.append(el('div', { class: 'ai' },
    encolhivel(el('div', { class: 'ai-side' },
      el('button', { class: 'btn primary ai-nova', 'aria-label': 'Nova conversa', onclick: () => newConv() }, icon('plus'), el('span', { class: 'lado-texto', 'aria-hidden': 'true', text: 'Nova conversa' })), list), 'nova', 'as conversas', { icones: true }),
    main));

  ctx.getText = () => S.msgs.map((m) => `${m.role === 'user' ? 'Você' : 'Nova'}: ${m.content}`).join('\n\n');

  // ---------- status do provedor
  async function loadStatus() {
    try { S.status = await invoke('ai_status'); } catch (e) { S.status = { reachable: false, error: errMsg(e), models: [], model: '', local: true, endpoint: '' }; }
    const s = S.status;
    clear(model);
    const opts = s.models.length ? s.models : (s.model ? [s.model] : []);
    if (!opts.length || !s.local) model.append(el('option', { value: '', text: opts.length ? 'Escolha o modelo' : 'Sem modelo' }));
    else model.append(el('option', { value: '', text: 'Automático' })); // conversa curta no menor; o resto no que age nos apps
    opts.forEach((m) => model.append(el('option', { value: m, text: m, selected: m === s.model })));
    if (s.model && !opts.includes(s.model)) model.append(el('option', { value: s.model, text: s.model + ' (indisponível)', selected: true }));
    badge.textContent = !s.reachable ? 'Offline' : s.local ? '' : 'Provedor externo: suas mensagens saem do computador';
    badge.classList.toggle('externo', s.reachable && !s.local); // sair do computador merece destaque; o resto é discreto
    sendBtn.disabled = false; // offline: pedidos de lembrete ainda funcionam; o resto explica o motivo
    paint();
  }

  /** Modelo do pedido: o escolhido na lista ou, no automático, o que serve para ele. */
  const usar = (texto, contexto = false) => model.value || (S.status?.local ? escolher(S.status.models, texto, { contexto }) : '');

  // ---------- conversas
  async function loadList() {
    const cs = await invoke('conv_list').catch(() => []);
    clear(list);
    if (!cs.length) list.append(el('div', { class: 'empty', text: 'Nenhuma conversa.' }));
    cs.forEach((c) => list.append(el('div', { class: 'list-item row' + (c.id === S.conv ? ' active' : ''), onclick: () => openConv(c.id) },
      el('div', { class: 'grow', style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, el('div', { text: c.title }), el('div', { class: 'muted', text: fmtDate(c.ts) })),
      el('button', { class: 'btn', title: 'Excluir', text: '×', onclick: async (e) => { e.stopPropagation(); if (await confirmBox(`Excluir a conversa “${c.title}”?`, { ok: 'Excluir' })) { await call('conv_delete', { id: c.id }); if (S.conv === c.id) { S.conv = null; S.msgs = []; } await loadList(); paint(); } } }))));
  }

  async function openConv(id) { if (!conf.hidden) { modo = 'chat'; configurar(false); } S.conv = id; S.editing = null; S.msgs = await call('conv_messages', { id }); await loadList(); paint(true); }
  async function newConv() { if (!conf.hidden) { modo = 'chat'; configurar(false); } S.conv = null; S.msgs = []; S.editing = null; await loadList(); paint(); input.focus(); }

  // ---------- render
  function bubble(m) {
    const node = el('div', { class: 'm ' + m.role });
    node.append(el('div', { class: 'who', text: m.role === 'user' ? 'Você' : 'Nova' }));
    if (m.role === 'user') {
      node.append(el('div', { class: 'bubble', text: m.content }));
      let refs = [];
      try { refs = m.refs ? JSON.parse(m.refs) : []; } catch { /* sem refs */ }
      if (refs.length) node.append(el('div', { class: 'refs' }, el('span', { class: 'muted', text: 'Contexto usado:' }), ...refs.map((r) => el('span', { class: 'chip', text: r.label }))));
      node.append(el('div', { class: 'acts' }, el('button', { text: 'Copiar', onclick: () => copy(m.content) }), el('button', { text: 'Editar', onclick: () => { S.editing = m; input.value = m.content; input.focus(); toast('Editando: ao enviar, esta mensagem e as seguintes serão substituídas.'); } })));
    } else {
      const b = el('div', { class: 'bubble md' });
      b.innerHTML = renderMarkdown(m.content); // renderizador escapa HTML antes de formatar
      decorateCode(b);
      node.append(b, el('div', { class: 'acts' },
        el('button', { text: 'Copiar', onclick: () => copy(m.content) }),
        el('button', { text: 'Regenerar', onclick: () => regenerate(m) }),
        el('button', { text: 'Salvar como nota', onclick: () => saveNote(m) }),
        el('button', { text: 'Abrir no Editor', onclick: () => ctx.openApp('editor', { payload: { text: m.content, name: 'Resposta da Nova.md' } }) }), el('button', { text: 'Enviar…', onclick: () => share({ from: 'ai', title: 'Resposta da Nova', text: m.content }) }), el('button', { text: 'Exportar…', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); popMenu(r.left, r.bottom + 2, exportMenuItems(() => ({ md: m.content, title: 'Resposta da Nova' }))); } })));
    }
    return node;
  }

  function decorateCode(b) {
    b.querySelectorAll('pre').forEach((pre) => {
      const c = el('button', { class: 'btn', style: 'position:absolute;top:6px;right:6px;padding:1px 8px;font-size:11px', text: 'Copiar', onclick: () => copy(pre.innerText.replace(/\nCopiar$/, '')) });
      pre.append(c);
    });
  }

  function paint(scroll = false) {
    clear(col);
    if (!S.msgs.length && !S.streaming) {
      const s = S.status;
      col.append(el('div', { class: 'ai-ola' }, rosto.rostos[0].el,
        el('h2', { text: saudacao(new Date(), getAccount()?.name) }),
        s && !s.reachable ? el('p', { class: 'muted', title: s.error || '', text: 'Estou sem um modelo de IA agora. Toque em Configurar para conectar um. Lembretes e compromissos funcionam mesmo assim.' }) : null));
    }
    S.msgs.forEach((m) => col.append(bubble(m)));
    if (S.streaming && !S.agindo) { // o agente desenha a própria resposta em andamento
      const b = el('div', { class: 'bubble md typing' });
      b.innerHTML = renderMarkdown(S.stream);
      col.append(el('div', { class: 'm assistant', id: 'live' }, el('div', { class: 'who', text: 'Nova' }), b));
    }
    main.classList.toggle('vazia', !S.msgs.length && !S.streaming);
    sendBtn.hidden = S.streaming; stopBtn.hidden = !S.streaming;
    sendBtn.disabled = false;
    clear(chips);
    S.context.forEach((c, i) => chips.append(el('span', { class: 'chip', title: `${c.text.length} caracteres` }, c.label, el('span', { class: 'x', title: 'Remover', text: '×', onclick: () => { S.context.splice(i, 1); paint(); } }))));
    if (scroll || S.streaming) msgs.scrollTop = msgs.scrollHeight;
  }

  const copy = async (t) => { try { await navigator.clipboard.writeText(t); toast('Copiado'); } catch { toast('Não foi possível copiar', true); } };

  // ---------- contexto autorizado
  async function contextMenu(e) {
    const r = e.currentTarget.getBoundingClientRect();
    const src = wm.contextSources('ai');
    popMenu(r.left, r.top - 4, [
      ...(src.length ? src.map((s) => ({ label: 'Janela: ' + s.label.slice(0, 40), action: async () => { try { addCtx(s.label, await s.get()); } catch (er) { toast(errMsg(er), true); } } })) : [{ label: 'Nenhuma janela com conteúdo', disabled: true }]),
      'sep',
      { label: 'Página atual do navegador', action: addPage },
      { label: 'Arquivo…', action: addFile },
    ], { anchor: 'bottom' });
  }
  function addCtx(label, text) {
    if (!text?.trim()) return toast('Sem texto para adicionar.', true);
    S.context.push({ label, text }); paint(); toast(`Contexto adicionado: ${label}`);
  }
  async function addPage() {
    const snap = await invoke('tabs_snapshot').catch(() => null);
    const t = snap?.tabs.find((x) => x.id === snap.active);
    if (!t || t.hibernated) return toast('Abra e ative uma página no navegador primeiro.', true);
    const un = await listen('page-text', (ev) => { if (ev.payload.tab === t.id) { un(); addCtx('Página: ' + t.title, ev.payload.text); } });
    setTimeout(un, 8000);
    call('request_page_text', { id: t.id }).catch(un);
  }
  async function addFile() {
    const path = await pickFile([{ name: 'Documentos', extensions: ['md', 'txt', 'pdf', 'json', 'csv', 'html'] }]);
    if (!path) return;
    try {
      const text = /\.pdf$/i.test(path) ? await invoke('pdf_text', { path: (await invoke('pdf_prepare', { source: path, tor: false })).path }) : await invoke('fs_read_text', { path, maxBytes: 400000 });
      addCtx('Arquivo: ' + path.split('/').pop(), text);
    } catch (er) { toast(errMsg(er), true); }
  }

  async function saveNote(m) {
    try {
      const title = 'Nova ' + new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '.');
      const path = await invoke('notes_create', { name: title, folder: 'IA' });
      await invoke('notes_write', { path, content: `# ${title}\n\n#ia\n\n${m.content}\n` });
      toast('Nota criada: ' + path);
    } catch (er) { toast(errMsg(er), true); }
  }

  // ---------- enviar / regenerar
  async function start(content, context) {
    const texto = content ?? S.msgs.findLast((m) => m.role === 'user')?.content ?? '';
    try {
      S.streaming = true; S.stream = ''; paint(true); rosto.fase('pensando');
      await invoke('ai_send', { conv: S.conv, content, context, model: usar(texto, !!context?.length) });
    } catch (e) {
      S.streaming = false; toast(errMsg(e), true); rosto.fase('erro');
      S.msgs = await invoke('conv_messages', { id: S.conv }).catch(() => S.msgs); paint(true);
    }
  }

  async function send() {
    const text = input.value.trim();
    if (!text || S.streaming) return;
    // pedido de lembrete/compromisso: a Nova monta e você confirma (não vai para o modelo; funciona offline)
    if (isIntent(text) && !S.context.length && (!S.status?.reachable || S.noTools)) {
      const parsed = parseIntent(text);
      if (parsed.title && (parsed.at || /lembr/i.test(text))) {
        input.value = '';
        clear(intentSlot).append(intentCard(parsed, () => input.focus()));
        return;
      }
    }
    // frase de ativação do modo total: responde com o estado real mesmo sem modelo (decisão #137)
    if (ativacao(text)) { if (!S.conv) S.conv = await call('conv_new', {}); input.value = ''; return agent(text); }
    if (!S.status?.reachable || !usar(text)) { toast('A Nova está sem modelo: escolha um em Configurar.', true); configurar(true); return; }
    if (!S.conv) S.conv = await call('conv_new', {});
    // sem contexto anexado e sem edição: a Nova age (ferramentas); com contexto, conversa em streaming como antes
    const conversa = !model.value && S.status.local && simples(text);
    if (!S.context.length && !S.editing && !S.noTools && !conversa) { input.value = ''; return agent(text); }
    if (S.editing) { await call('msgs_truncate', { conv: S.conv, fromId: S.editing.id }); S.msgs = await invoke('conv_messages', { id: S.conv }); S.editing = null; }
    const context = S.context.slice(); S.context = []; input.value = '';
    S.msgs.push({ id: -1, role: 'user', content: text, refs: context.length ? JSON.stringify(context) : null });
    await start(text, context);
  }

  // ---------- agente: a Nova usa as ferramentas dos apps
  async function agent(text) {
    S.streaming = true; S.agindo = true; S.msgs.push({ id: -1, role: 'user', content: text }); paint(true);
    rosto.fase('pensando');
    const live = el('div', { class: 'm assistant', id: 'live' }, el('div', { class: 'who', text: 'Nova' }));
    const stepsBox = el('div', { class: 'nv-steps' });
    const thinking = el('div', { class: 'bubble muted ai-pensando', role: 'status', text: 'Pensando…' });
    live.append(stepsBox, thinking); col.append(live); msgs.scrollTop = msgs.scrollHeight;
    const nodes = new Map();
    const ctrl = new AbortController(); S.abort = ctrl;
    try {
      await call('ai_msg_add', { conv: S.conv, role: 'user', content: text });
      const history = S.msgs.slice(0, -1).filter((m) => m.role === 'user' || m.role === 'assistant');
      const { reply, steps } = await runAgent({
        history, text, model: S.status?.reachable ? usar(text) : '', signal: ctrl.signal,
        onStep: (st) => { const n = stepEl(st); const old = nodes.get(st.id); if (old) old.replaceWith(n); else stepsBox.append(n); nodes.set(st.id, n); msgs.scrollTop = msgs.scrollHeight; },
        confirm: (c) => askConfirm(stepsBox, c),
      });
      const log = steps.filter((x) => x.status === 'done').map((x) => `- ${x.say || x.name}`).join('\n');
      await call('ai_msg_add', { conv: S.conv, role: 'assistant', content: reply + (log ? `\n\n*Ações:*\n${log}` : '') });
      S.streaming = false; thinking.remove();
      const b = el('div', { class: 'bubble md' }); b.innerHTML = renderMarkdown(reply); live.append(b); // o renderizador escapa antes de formatar
      rosto.falar(reply, { pedido: text });
      live.removeAttribute('id');
      S.msgs = await invoke('conv_messages', { id: S.conv }).catch(() => S.msgs);
      await loadList();
    } catch (e) {
      S.streaming = false; S.agindo = false; thinking.remove();
      const m = errMsg(e);
      if (m.startsWith('NO_TOOLS')) {
        toast(m.replace(/^NO_TOOLS: /, ''), true);
        S.noTools = true; live.remove(); S.msgs.pop();
        await call('msgs_truncate', { conv: S.conv, fromId: (S.msgs[S.msgs.length - 1]?.id ?? 0) + 1 }).catch(() => {});
        input.value = text; return send();
      }
      live.append(el('div', { class: 'bubble', text: 'Não consegui: ' + m })); rosto.fase('erro');
    } finally { S.agindo = false; sendBtn.hidden = false; stopBtn.hidden = true; S.abort = null; }
  }

  async function regenerate(m) {
    if (S.streaming) return;
    await call('msgs_truncate', { conv: S.conv, fromId: m.id });
    S.msgs = await invoke('conv_messages', { id: S.conv });
    await start(null, null);
  }

  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  // a caixa cresce com o texto, até o limite do CSS
  input.addEventListener('input', () => {
    input.style.height = 'auto'; input.style.height = input.scrollHeight + 'px';
    if (!S.streaming) rosto.fase('digitando', { pedido: input.value }); // o rosto reage ao que você escreve
  });
  // a escolha fica gravada (a Nova rápida usa a mesma)
  model.addEventListener('change', () => { invoke('settings_set', { patch: { ai_model: model.value } }).catch(() => {}); paint(); });

  const un = [
    await listen('ai-chunk', (e) => {
      if (e.payload.conv !== S.conv) return;
      if (!S.stream) rosto.fase('falando', { pedido: ultimoPedido() });
      S.stream += e.payload.text;
      cancelAnimationFrame(S.raf);
      S.raf = requestAnimationFrame(() => { const live = document.querySelector('#live .bubble'); if (live && root.contains(live)) { live.innerHTML = renderMarkdown(S.stream); msgs.scrollTop = msgs.scrollHeight; } });
    }),
    await listen('ai-done', async (e) => {
      if (e.payload.conv !== S.conv) { loadList(); return; }
      const dito = S.stream; S.streaming = false; S.stream = '';
      if (e.payload.error) { toast(e.payload.error, true); rosto.fase('erro'); } else rosto.fase('pronta', { pedido: ultimoPedido(), resposta: dito });
      S.msgs = await invoke('conv_messages', { id: S.conv }).catch(() => S.msgs);
      await loadList(); paint(true);
    }),
  ];
  inst = { openConv, addCtx, input, un, ctx, setMode, configurar, rosto };

  await Promise.all([loadStatus(), loadList()]);
  paint();
  handle(ctx.payload);
  input.focus();
}

function handle(p) {
  if (!p || !inst) return;
  if (p.conv) inst.openConv(p.conv);
  if (p.context) inst.addCtx(p.context.label, p.context.text);
  if (p.prompt) inst.input.value = p.prompt;
  if (p.mode) inst.setMode(p.mode);
  if (p.configurar) inst.configurar(true);
}

export function onOpen(opts) { handle(opts?.payload); }
export function unmount() { inst?.configurar(false); inst?.un.forEach((u) => u()); inst?.rosto.destruir(); inst = null; }
