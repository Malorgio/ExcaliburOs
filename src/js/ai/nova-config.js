// Nova › Configurar: baixar modelos grátis que rodam neste computador (Ollama) ou ligar um provedor por API.
import { invoke, listen } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, fmtBytes } from '../util.js';
import { CATALOGO, PROVEDORES } from './nova-modelos.js';

const LOCAL = 'http://127.0.0.1:11434/v1';

/** Desenha a tela em `box`. `aoMudar` roda quando os modelos ou o provedor mudam. Devolve a função de limpeza. */
export async function montar(box, { aoMudar, abrirSite }) {
  let vivo = true, aba = 'local';
  const baixando = new Map(); // modelo → { feito, total }
  const corpo = el('div', { class: 'nc-corpo' });
  const abas = el('div', { class: 'seg', role: 'tablist', 'aria-label': 'Origem dos modelos' });
  box.append(el('div', { class: 'nc' }, el('h2', { text: 'Modelos da Nova' }), abas, corpo));
  const tentar = async (f) => { try { await f(); } catch (e) { toast(errMsg(e), true); } };

  function pintarAbas() {
    clear(abas).append(...[['local', 'Grátis, neste computador'], ['api', 'Por API']].map(([k, n]) => el('button', { role: 'tab', class: aba === k ? 'on' : '', 'aria-selected': String(aba === k), text: n, onclick: () => { aba = k; pintar(); } })));
  }

  async function pintar() {
    pintarAbas();
    const partes = await (aba === 'local' ? telaLocal() : telaApi());
    if (vivo) clear(corpo).append(...partes.filter(Boolean));
  }

  // ---------- modelos do Ollama
  const baixar = (modelo) => tentar(async () => {
    baixando.set(modelo, { feito: 0, total: 0 });
    const p = invoke('ai_local_baixar', { modelo });
    pintar();
    await p; // o fim (certo ou errado) também chega por evento, que redesenha a lista
  });

  function linha(m, instalado) {
    const b = baixando.get(m.id);
    const acao = b
      ? el('button', { class: 'btn', text: 'Cancelar', onclick: () => invoke('ai_local_cancelar', { modelo: m.id }) })
      : instalado
        ? el('button', { class: 'btn', text: 'Remover', 'aria-label': `Remover ${m.id}`, onclick: async () => { if (await confirmBox(`Remover o modelo ${m.id} deste computador?`, { ok: 'Remover' })) tentar(async () => { await invoke('ai_local_remover', { modelo: m.id }); aoMudar(); pintar(); }); } })
        : el('button', { class: 'btn primary', text: 'Baixar', 'aria-label': `Baixar ${m.id}`, onclick: () => baixar(m.id) });
    return el('div', { class: 'nc-linha', 'data-modelo': m.id },
      el('div', { class: 'grow' }, el('strong', { text: m.nome || m.id }), el('div', { class: 'muted', text: [m.tam, m.para].filter(Boolean).join(' · ') }),
        b ? el('progress', { max: '1', value: '0', 'aria-label': `Baixando ${m.id}` }) : null), acao);
  }

  async function telaLocal() {
    let l;
    try { l = await invoke('ai_local'); } catch (e) { return [el('p', { class: 'muted', text: errMsg(e) })]; }
    if (!l.ligado) {
      return [el('p', { text: l.instalado ? 'O Ollama, que roda os modelos, está desligado.' : 'Os modelos grátis rodam pelo Ollama, que ainda não está instalado.' }),
        l.instalado
          ? el('button', { class: 'btn primary', text: 'Ligar o Ollama', onclick: () => tentar(async () => { await invoke('ai_local_ligar'); await new Promise((r) => setTimeout(r, 1500)); aoMudar(); pintar(); }) })
          : el('button', { class: 'btn primary', text: 'Abrir o site do Ollama', onclick: () => abrirSite('https://ollama.com/download') })];
    }
    for (const m of l.baixando) if (!baixando.has(m)) baixando.set(m, { feito: 0, total: 0 });
    const tem = new Map(l.modelos);
    const extras = [...tem.keys()].filter((k) => !CATALOGO.some((c) => c.id === k));
    const outro = el('input', { placeholder: 'Outro modelo do Ollama (ex.: gemma3:4b)', 'aria-label': 'Nome do modelo', spellcheck: 'false' });
    const st = await invoke('ai_status').catch(() => null);
    return [
      st && st.endpoint !== LOCAL ? el('div', { class: 'nc-aviso' }, el('span', { class: 'grow', text: 'A Nova está usando um provedor por API.' }),
        el('button', { class: 'btn', text: 'Usar os deste computador', onclick: () => tentar(async () => { await invoke('settings_set', { patch: { ai_endpoint: LOCAL, ai_model: '' } }); aoMudar(); pintar(); }) })) : null,
      ...CATALOGO.map((m) => linha(m, tem.has(m.id))),
      ...extras.map((id) => linha({ id, tam: fmtBytes(tem.get(id)) }, true)),
      ...[...baixando.keys()].filter((k) => !tem.has(k) && !CATALOGO.some((c) => c.id === k)).map((id) => linha({ id }, false)),
      el('form', { class: 'nc-outro', onsubmit: (e) => { e.preventDefault(); const n = outro.value.trim(); if (n) baixar(n); } }, outro, el('button', { class: 'btn', text: 'Baixar' })),
    ];
  }

  // ---------- provedores por API
  async function telaApi() {
    const st = await invoke('ai_status').catch(() => ({ endpoint: LOCAL, model: '', models: [] }));
    const atual = PROVEDORES.find((p) => p.url === st.endpoint);
    const quem = el('select', { 'aria-label': 'Provedor' }, ...PROVEDORES.map((p) => el('option', { value: p.url, text: p.nome, selected: p === atual ? true : null })), el('option', { value: '', text: 'Outro endereço', selected: !atual && st.endpoint !== LOCAL ? true : null }));
    const url = el('input', { 'aria-label': 'Endereço da API', placeholder: 'https://…/v1', spellcheck: 'false', value: !atual && st.endpoint !== LOCAL ? st.endpoint : '' });
    const chave = el('input', { type: 'password', 'aria-label': 'Chave de API', placeholder: 'Chave de API (vazio = usar a que já está no Cofre)', autocomplete: 'off', spellcheck: 'false' });
    const modelo = el('select', { 'aria-label': 'Modelo do provedor', onchange: () => tentar(async () => { await invoke('settings_set', { patch: { ai_model: modelo.value } }); aoMudar(); }) });
    const campoModelo = el('label', { class: 'nc-campo' }, el('span', { text: 'Modelo' }), modelo);
    const encher = (l, sel) => { clear(modelo).append(el('option', { value: '', text: 'Escolha o modelo' }), ...l.map((m) => el('option', { value: m, text: m, selected: m === sel ? true : null }))); campoModelo.hidden = !l.length; };
    encher(st.endpoint !== LOCAL && st.reachable ? st.models : [], st.model);
    const campoUrl = el('label', { class: 'nc-campo' }, el('span', { text: 'Endereço' }), url);
    const ajustar = () => { campoUrl.hidden = !!quem.value; };
    quem.addEventListener('change', () => { ajustar(); encher([], ''); chave.value = ''; }); ajustar();
    const ligar = el('button', { class: 'btn primary', text: 'Conectar' });
    const form = el('form', { class: 'nc-form', onsubmit: (e) => {
      e.preventDefault();
      ligar.disabled = true;
      tentar(async () => {
        const l = await invoke('ai_provedor', { endpoint: quem.value || url.value, chaveApi: chave.value, modelo: '' });
        const { model: ja } = await invoke('ai_status').catch(() => ({}));
        chave.value = ''; encher(l, ja || ''); aoMudar();
        toast(ja ? `Conectado. A Nova já está usando o ${ja}.` : 'Conectado. Escolha o modelo.', false, { app: 'ai' });
      }).finally(() => { ligar.disabled = false; });
    } },
    el('label', { class: 'nc-campo' }, el('span', { text: 'Provedor' }), quem), campoUrl, el('label', { class: 'nc-campo' }, el('span', { text: 'Chave' }), chave), ligar, campoModelo,
    el('p', { class: 'muted', text: 'A chave fica no Cofre. Com uma API, suas mensagens vão para o provedor, e ele pode cobrar pelo uso.' }));
    return [form];
  }

  const un = await listen('ai-baixa', (e) => {
    const { modelo, feito, total, fim, erro } = e.payload;
    if (fim) {
      baixando.delete(modelo);
      if (!erro) toast(`${modelo} está pronto para usar.`, false, { app: 'ai' });
      aoMudar(); if (aba === 'local') pintar();
      return;
    }
    baixando.set(modelo, { feito, total });
    const p = corpo.querySelector(`[data-modelo="${CSS.escape(modelo)}"] progress`);
    if (p && total) { p.value = feito / total; p.title = `${fmtBytes(feito)} de ${fmtBytes(total)}`; }
  });
  await pintar();
  return () => { vivo = false; un(); };
}
