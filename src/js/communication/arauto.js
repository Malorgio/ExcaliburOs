// Arauto (decisão #152): chat de equipe 100% local, no estilo do Slack. Servidores (espaços de trabalho) que qualquer
// pessoa cria com um clique, sem administrador; #canais públicos e privados; mensagens diretas 1:1 e em grupo; fios;
// reações; @menções; busca; Markdown com blocos de código. Tudo fica no banco local (src-tauri/src/arauto.rs); nenhum
// servidor externo, SDK ou mensageiro de terceiros. Etapa 3 (decisão #153): convites por código/QR e sincronização com a
// equipe na mesma rede local (src-tauri/src/arauto_rede.rs), ligada só enquanto esta janela está aberta.
import { invoke, listen } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, ask, abrirModal, fecharModal, encolhivel } from '../util.js';
import { renderMarkdown } from '../md.js';
import * as wm from '../windows/wm.js';
import {
  EMOJIS, iniciais, nomeCanal, nomeDm, paraEnvio, paraEdicao, mencoesHtml, sugestoes, hora, agrupar, resumoFio, separarCanais, rotuloDia,
} from './arauto-core.js';

const ULTIMO = 'exc.arauto.ultimo'; // preferência de tela (qual servidor/canal reabrir), não é dado sensível
let inst = null;

const svg = (d) => { const v = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); v.setAttribute('viewBox', '0 0 24 24'); v.setAttribute('aria-hidden', 'true'); v.innerHTML = d; return v; }; // SVG estático
const ICO_CANAL = '<path d="M9.5 5L8 19M16 5l-1.5 14M5 9.5h14.5M4.5 14.5H19"/>';
const ICO_PRIVADO = '<rect x="6" y="11" width="12" height="8.5" rx="2"/><path d="M8.5 11V8.5a3.5 3.5 0 0 1 7 0V11"/>';
const ICO_AGENDA = '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c.8-3.4 3.6-5.2 7-5.2s6.2 1.8 7 5.2"/>';
const lerUltimo = () => { try { return JSON.parse(localStorage.getItem(ULTIMO) || '{}'); } catch { return {}; } };
const gravarUltimo = (o) => { try { localStorage.setItem(ULTIMO, JSON.stringify(o)); } catch { /* sem armazenamento */ } };

/** Caixa de diálogo do Arauto (mesmo visual do confirmBox). `corpo` são nós; `ok()` devolve true para fechar. */
function dialogo(titulo, corpo, { ok = 'Salvar', aoOk, extra = null } = {}) {
  const fechar = () => { fecharModal(overlay); };
  const confirmar = async () => { if (await aoOk()) fechar(); };
  const overlay = el('div', { class: 'share-overlay', onclick: (e) => { if (e.target === overlay) fechar(); } },
    el('div', { class: 'card col ar-dialogo', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo },
      el('h3', { style: 'margin:0', text: titulo }), ...corpo,
      el('div', { class: 'row', style: 'justify-content:flex-end' }, extra, el('div', { class: 'grow' }),
        el('button', { class: 'btn', text: aoOk ? 'Cancelar' : 'Fechar', onclick: fechar }), aoOk ? el('button', { class: 'btn primary', text: ok, onclick: confirmar }) : null)));
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') fechar();
    if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox' && aoOk) confirmar();
  });
  abrirModal(overlay);
  overlay.querySelector('input, textarea, button')?.focus();
  return fechar;
}
const campo = (rotulo, input, dica) => el('label', { class: 'col', style: 'gap:4px' }, el('span', { class: 'muted', text: rotulo }), input, dica || null);

export async function mount(root, ctx) {
  const S = {
    me: '', servers: [], srv: null, vs: null, canal: null, msgs: [], temMais: false,
    fio: null, fioMsgs: [], vista: 'canal', busca: '', achados: [], pessoas: [], rascunho: {}, rolar: true,
    rede: { active: false, erro: '' }, online: [],
  };
  const online = (id) => S.online.includes(id);
  const box = el('div', { class: 'arauto' });
  root.append(box);
  const membros = () => S.vs?.members || [];
  const canalAtual = () => S.vs?.channels.find((c) => c.id === S.canal) || null;
  const tituloCanal = (c) => (c.kind === 'dm' ? nomeDm(c, membros(), S.me) : c.name);

  // ---------- dados
  async function carregarVisao() {
    const v = await invoke('ar_state');
    S.me = v.me; S.servers = v.servers;
  }
  async function abrirServidor(id, canal = null) {
    S.srv = id; S.vista = 'canal'; S.fio = null;
    try { S.vs = await invoke('ar_server', { id }); } catch (e) { toast(errMsg(e), true); S.vs = null; }
    await lerPresenca();
    const { canais } = separarCanais(S.vs?.channels || []);
    const alvo = canal && S.vs?.channels.some((c) => c.id === canal) ? canal : (canais.find((c) => c.name === 'geral') || canais[0] || S.vs?.channels[0])?.id || null;
    await abrirCanal(alvo);
  }
  async function abrirCanal(id, fio = null) {
    S.canal = id; S.vista = 'canal'; S.msgs = []; S.temMais = false; S.fio = null; S.rolar = true;
    if (id) {
      try {
        S.msgs = await invoke('ar_messages', { channel: id, before: null });
        S.temMais = S.msgs.length >= 60;
        await invoke('ar_read', { channel: id });
        const c = canalAtual(); if (c) { c.unread = 0; c.mentions = 0; }
        await carregarVisao();
      } catch (e) { toast(errMsg(e), true); }
    }
    gravarUltimo({ srv: S.srv, canal: S.canal });
    pintar();
    if (fio) abrirFio(fio);
  }
  async function maisAntigas() {
    if (!S.msgs.length) return;
    try {
      const antes = await invoke('ar_messages', { channel: S.canal, before: S.msgs[0].ts });
      S.temMais = antes.length >= 60;
      const lista = box.querySelector('.ar-main .ar-lista');
      const alt = lista?.scrollHeight || 0;
      S.msgs = [...antes, ...S.msgs]; S.rolar = false;
      pintar();
      const nova = box.querySelector('.ar-main .ar-lista');
      if (nova) nova.scrollTop = nova.scrollHeight - alt; // fica onde estava
    } catch (e) { toast(errMsg(e), true); }
  }
  async function recarregarCanal() {
    if (!S.canal) return;
    const lista = box.querySelector('.ar-main .ar-lista');
    const noFim = !lista || lista.scrollHeight - lista.scrollTop - lista.clientHeight < 80;
    try {
      const n = Math.max(60, S.msgs.length);
      let l = await invoke('ar_messages', { channel: S.canal, before: null });
      while (l.length < n && l.length >= 60) { const a = await invoke('ar_messages', { channel: S.canal, before: l[0].ts }); if (!a.length) break; l = [...a, ...l]; if (a.length < 60) break; }
      S.msgs = l;
      await invoke('ar_read', { channel: S.canal });
      S.vs = await invoke('ar_server', { id: S.srv });
      await carregarVisao();
    } catch (e) { toast(errMsg(e), true); }
    S.rolar = noFim;
    const topo = lista?.scrollTop;
    pintar();
    if (!noFim && topo != null) { const nl = box.querySelector('.ar-main .ar-lista'); if (nl) nl.scrollTop = topo; }
  }
  // ---------- rede local (decisão #153)
  async function ligarRede() {
    try { S.rede = { ...(await invoke('ar_net_start')), erro: '' }; }
    catch (e) { S.rede = { active: false, erro: errMsg(e) }; }
  }
  async function lerPresenca() {
    try { S.online = S.srv && S.rede.active ? await invoke('ar_presence', { server: S.srv }) : []; } catch { S.online = []; }
  }
  /** Mudanças vindas da rede: refaz a tela sem atrapalhar quem está editando. */
  async function aoMudarRede(srv) {
    if (box.querySelector('.ar-msg textarea')) return; // edição de mensagem aberta: espera o próximo aviso
    if (srv && srv === S.srv) {
      const tinhaCanal = !!S.canal;
      try { S.vs = await invoke('ar_server', { id: S.srv }); } catch { /* servidor apagado aqui */ }
      if (!tinhaCanal || !canalAtual()) { await carregarVisao(); await abrirServidor(S.srv, S.canal); return; }
      if (S.fio) { try { S.fioMsgs = await invoke('ar_thread', { id: S.fio }); } catch { S.fio = null; } }
      await recarregarCanal();
      return;
    }
    try { await carregarVisao(); } catch { /* segue com o que tem */ }
    pintar();
  }
  function convidar() {
    const s = S.vs.server;
    const quadro = el('div', { class: 'ar-qr', 'aria-label': 'QR do convite pelo navegador', role: 'img' });
    const link = el('input', { readonly: true, spellcheck: 'false', 'aria-label': 'Link do convite pelo navegador', value: 'Gerando…' });
    const codigo = el('input', { readonly: true, spellcheck: 'false', 'aria-label': 'Código do convite', value: 'Gerando…' });
    const onde = el('p', { class: 'muted', style: 'margin:0;font-size:12px' });
    const aparelhos = el('div', { class: 'col', style: 'gap:4px' });
    const copiar = (campo, o_que) => el('button', { class: 'btn', text: 'Copiar', disabled: true, onclick: async () => {
      try { await navigator.clipboard.writeText(campo.value); toast(`${o_que} copiado.`); } catch { campo.select(); toast('Selecione e copie com ⌘C.', true); }
    } });
    const copLink = copiar(link, 'Link'), copCod = copiar(codigo, 'Código');
    const quando = (ms) => (ms ? new Date(ms).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
    async function pintarAparelhos() {
      let l = [];
      try { l = await invoke('ar_web_devices', { server: s.id }); } catch { /* sem a lista */ }
      clear(aparelhos).append(l.length
        ? el('div', { class: 'col', style: 'gap:4px' }, ...l.map((a) => el('div', { class: 'row', style: 'gap:8px;align-items:center' },
          el('span', { style: 'flex:1', text: `${a.name} · visto ${quando(a.seen)}` }),
          el('button', { class: 'btn', text: 'Tirar acesso', onclick: async () => {
            if (!(await confirmBox(`Tirar o acesso de “${a.name}”? O aparelho sai do servidor; as mensagens dele continuam no histórico.`, { ok: 'Tirar acesso' }))) return;
            try { await invoke('ar_web_revoke', { server: s.id, id: a.id }); toast('Acesso removido.'); pintarAparelhos(); } catch (e) { toast(errMsg(e), true); }
          } }))))
        : el('p', { class: 'muted', style: 'margin:0;font-size:12px', text: 'Nenhum aparelho entrou pelo navegador ainda.' }));
    }
    dialogo(`Convidar pessoas para ${s.name}`, [
      el('strong', { text: 'Celular, tablet ou outro computador' }),
      el('p', { class: 'muted', style: 'margin:0;font-size:13px', text: 'Aponte a câmera para o QR (ou abra o link) num aparelho na mesma rede Wi‑Fi: o Arauto abre no navegador, sem instalar nada. O convite vale 15 minutos e serve para quantas pessoas abrirem nesse tempo.' }),
      quadro, el('div', { class: 'row', style: 'gap:6px' }, link, copLink),
      el('strong', { text: 'Quem tem o Excalibur' }),
      el('p', { class: 'muted', style: 'margin:0;font-size:13px', text: 'No Arauto: + › Entrar com convite, e cole este código. Entre computadores as mensagens vão direto, cifradas, sem servidor no meio.' }),
      el('div', { class: 'row', style: 'gap:6px' }, codigo, copCod), onde,
      el('p', { class: 'ar-aviso', text: 'Qualquer pessoa com o link ou o código entra no servidor. Pelo navegador, a conexão na rede local não é cifrada: use só em redes de confiança. O servidor só funciona com o Arauto aberto neste Mac.' }),
      el('strong', { text: 'Aparelhos pelo navegador' }), aparelhos,
    ], { aoOk: null });
    pintarAparelhos();
    invoke('ar_invite', { server: s.id }).then((c) => {
      codigo.value = c.code; copCod.disabled = false;
      if (c.web) { link.value = c.web; copLink.disabled = false; } else link.value = 'Não deu para ligar o Arauto pelo navegador (porta ocupada).';
      quadro.innerHTML = c.svg; // SVG gerado no Rust a partir do QR (só <rect>/<path>, sem texto externo)
      onde.textContent = `Este computador: ${c.host}, porta ${c.port}. Fica online enquanto o Arauto estiver aberto.`;
      Promise.all([carregarVisao(), invoke('ar_server', { id: s.id }).then((v) => { if (S.srv === s.id) S.vs = v; })]).then(lerPresenca).then(pintar).catch(() => {});
    }).catch((e) => { codigo.value = ''; link.value = ''; onde.textContent = errMsg(e); });
  }
  function entrarComConvite() {
    const cod = el('textarea', { rows: '3', spellcheck: 'false', 'aria-label': 'Código do convite', placeholder: 'ARAUTO-…', style: 'font-family:var(--mono, monospace);font-size:12px' });
    dialogo('Entrar com convite', [
      el('p', { class: 'muted', style: 'margin:0;font-size:13px', text: 'Cole o código que recebeu de alguém do servidor. Vocês precisam estar na mesma rede local, com o Arauto aberto nos dois computadores.' }),
      cod,
    ], { ok: 'Entrar', aoOk: async () => {
      if (!cod.value.trim()) { cod.focus(); return false; }
      try {
        const id = await invoke('ar_join', { code: cod.value });
        S.rede = { ...(await invoke('ar_net_status')), erro: '' };
        await carregarVisao(); await abrirServidor(id);
        return true;
      } catch (e) { toast(errMsg(e), true); return false; }
    } });
  }
  function maisServidor() {
    const fechar = dialogo('Servidores', [
      el('div', { class: 'col', style: 'gap:6px' },
        el('button', { class: 'btn primary', text: 'Criar servidor', onclick: () => { fechar(); criarServidor(); } }),
        el('button', { class: 'btn', text: 'Entrar com convite…', onclick: () => { fechar(); entrarComConvite(); } })),
    ], { aoOk: null });
  }
  function estadoRede() {
    if (S.rede.active) {
      if (!S.vs?.server.shared) return el('span', { class: 'muted ar-rede', text: 'Só neste computador · use Convidar para chamar a equipe' });
      const n = Math.max(0, S.online.length - 1);
      return el('span', { class: 'muted ar-rede on', text: n ? `Na rede · ${n} ${n === 1 ? 'pessoa' : 'pessoas'} online` : 'Na rede · ninguém mais online agora' });
    }
    if (/cofre/i.test(S.rede.erro)) {
      return el('span', { class: 'muted ar-rede' }, 'Cofre bloqueado: só neste computador. ',
        el('button', { class: 'ar-link', text: 'Abrir o Cofre', onclick: () => (ctx?.openApp ? ctx.openApp('vault') : wm.open('vault')) }));
    }
    return el('span', { class: 'muted ar-rede', title: S.rede.erro || '', text: 'Só neste computador' });
  }

  async function abrirFio(id) {
    try { S.fioMsgs = await invoke('ar_thread', { id }); S.fio = id; } catch (e) { toast(errMsg(e), true); S.fio = null; }
    pintar();
    box.querySelector('.ar-fio textarea')?.focus();
  }

  // ---------- coluna dos servidores
  function rail() {
    const b = (s) => el('button', {
      class: 'ar-srv' + (s.id === S.srv && S.vista !== 'agenda' ? ' on' : ''), 'aria-label': `${s.name}${s.mentions ? `, ${s.mentions} menções` : s.unread ? ', mensagens não lidas' : ''}`,
      'aria-current': s.id === S.srv ? 'true' : null, title: s.name, onclick: () => abrirServidor(s.id),
    }, iniciais(s.name), s.mentions ? el('i', { class: 'ar-pill', text: s.mentions > 99 ? '99+' : String(s.mentions) }) : s.unread && s.id !== S.srv ? el('i', { class: 'ar-ponto' }) : null);
    return el('nav', { class: 'ar-rail', 'aria-label': 'Servidores' },
      ...S.servers.map(b),
      el('button', { class: 'ar-srv mais', title: 'Criar servidor ou entrar com convite', 'aria-label': 'Criar servidor ou entrar com convite', text: '+', onclick: maisServidor }),
      el('div', { class: 'ar-rail-sep', 'aria-hidden': 'true' }),
      el('button', { class: 'ar-srv' + (S.vista === 'agenda' ? ' on' : ''), title: 'Agenda de contatos', 'aria-label': 'Agenda de contatos', onclick: abrirAgenda }, svg(ICO_AGENDA)));
  }

  // ---------- coluna dos canais
  function lado() {
    if (!S.vs) return null; // sem servidor aberto não há canais: nada de coluna vazia (decisão #167)
    const { canais, dms, arquivados } = separarCanais(S.vs.channels);
    const item = (c) => {
      const sel = c.id === S.canal && S.vista === 'canal';
      return el('button', {
        class: 'ar-item' + (sel ? ' sel' : '') + (c.unread && !sel ? ' nlido' : ''), 'aria-current': sel ? 'page' : null,
        'aria-label': `${c.kind === 'dm' ? 'Mensagem direta com ' : c.kind === 'private' ? 'Canal privado ' : 'Canal '}${tituloCanal(c)}${c.mentions ? `, ${c.mentions} menções` : c.unread ? ', não lido' : ''}`,
        onclick: () => abrirCanal(c.id),
      },
      c.kind === 'dm' ? el('span', { class: 'fx-avatar' + (c.members.some((id) => id !== S.me && online(id)) ? ' ar-on' : ''), style: 'width:20px;height:20px;font-size:9px;border-radius:5px', text: iniciais(tituloCanal(c)) })
        : svg(c.kind === 'private' ? ICO_PRIVADO : ICO_CANAL),
      el('span', { class: 'nome', text: tituloCanal(c) }),
      c.mentions && !sel ? el('span', { class: 'ar-qtd', text: String(c.mentions) }) : null);
    };
    const grupo = (rotulo, acao, dica) => el('div', { class: 'ar-grupo lado-some' }, el('span', { text: rotulo }), el('button', { title: dica, 'aria-label': dica, text: '+', onclick: acao }));
    const eu = membros().find((m) => m.me);
    const nav = el('aside', { class: 'ar-side', 'aria-label': `Canais de ${S.vs.server.name}` },
      el('div', { class: 'ar-side-cab lado-some' }, el('h2', { text: S.vs.server.name, title: S.vs.server.name }),
        el('button', { class: 'btn', style: 'padding:2px 8px', title: 'Opções do servidor', 'aria-label': 'Opções do servidor', text: '⋯', onclick: opcoesServidor })),
      grupo('Canais', () => criarCanal(), 'Criar canal'),
      ...canais.map(item),
      grupo('Mensagens diretas', novaDm, 'Nova mensagem direta'),
      ...dms.map(item),
      dms.length ? null : el('div', { class: 'muted lado-some', style: 'font-size:12px;padding:2px 8px', text: 'Nenhuma conversa direta ainda.' }),
      arquivados.length ? el('details', { class: 'lado-so-aberta', style: 'padding:6px 2px 0' }, el('summary', { class: 'muted', style: 'font-size:12px;cursor:pointer;padding:0 6px', text: `Arquivados (${arquivados.length})` }), ...arquivados.map(item)) : null,
      el('div', { class: 'ar-side-pe lado-so-aberta' },
        el('div', { class: 'row', style: 'gap:8px;padding:2px 6px' }, el('span', { class: 'fx-avatar', style: 'width:24px;height:24px;font-size:10px', text: iniciais(eu?.name) }),
          el('span', { class: 'col', style: 'gap:0;min-width:0' }, el('strong', { style: 'font-size:13px', text: eu?.name || 'Você' }),
            estadoRede()))));
    return encolhivel(nav, 'arauto', 'os canais', { icones: true });
  }

  // ---------- uma mensagem
  function textoHtml(m) {
    const n = el('div', { class: 'ar-texto' });
    if (m.deleted) { n.append(el('span', { class: 'apagada', text: 'Mensagem apagada.' })); return n; }
    n.innerHTML = mencoesHtml(renderMarkdown(m.text), membros(), S.me); // renderMarkdown escapa antes de transformar; o nome da menção é escapado em mencoesHtml
    if (m.edited) n.lastElementChild?.append(el('span', { class: 'ar-editada', title: new Date(m.edited).toLocaleString('pt-BR'), text: '(editada)' }));
    n.addEventListener('click', (e) => {
      const a = e.target.closest('a');
      if (!a) return;
      e.preventDefault();
      if (a.dataset.ext && /^https?:\/\//.test(a.getAttribute('href') || '')) ctx?.navigate?.(a.getAttribute('href')); // abre no Avalon, só com o clique
    });
    return n;
  }
  function mensagem(m, { compacta = false, emFio = false, achado = null } = {}) {
    const meCita = !m.mine && m.text.includes(`<@${S.me}>`);
    const acoes = m.deleted || achado ? null : el('div', { class: 'ar-acoes', role: 'toolbar', 'aria-label': 'Ações da mensagem' },
      el('button', { title: 'Reagir', 'aria-label': 'Reagir', text: '☺', onclick: (e) => escolherEmoji(e.currentTarget, m, emFio) }),
      !emFio ? el('button', { title: 'Responder no fio', 'aria-label': 'Responder no fio', text: '💬', onclick: () => abrirFio(m.id) }) : null,
      m.mine ? el('button', { title: 'Editar', 'aria-label': 'Editar mensagem', text: '✎', onclick: (e) => editar(e.currentTarget.closest('.ar-msg'), m, emFio) }) : null,
      m.mine ? el('button', { title: 'Apagar', 'aria-label': 'Apagar mensagem', text: '🗑', onclick: () => apagar(m, emFio) }) : null);
    const reacoes = m.reactions.length ? el('div', { class: 'ar-reacoes' }, ...m.reactions.map((r) => el('button', {
      class: 'ar-reacao' + (r.mine ? ' mine' : ''), 'aria-pressed': String(r.mine), title: r.mine ? 'Tirar sua reação' : 'Reagir também',
      'aria-label': `${r.emoji} ${r.count}`, disabled: !!achado, onclick: () => reagir(m, r.emoji, emFio),
    }, r.emoji, el('b', { text: String(r.count) })))) : null;
    const fio = !emFio && !achado && m.replies ? el('button', { class: 'ar-fio-link', onclick: () => abrirFio(m.id) }, resumoFio(m)) : null;
    const quando = el('time', { datetime: new Date(m.ts).toISOString(), title: new Date(m.ts).toLocaleString('pt-BR'), text: achado ? `${rotuloDia(m.ts)}, ${hora(m.ts)}` : hora(m.ts) });
    return el('div', { class: 'ar-msg' + (compacta ? ' compacta' : '') + (meCita ? ' me-cita' : '') + (achado ? ' ar-achado' : ''), 'data-id': m.id, tabindex: achado ? '0' : null,
      onclick: achado ? () => abrirCanal(achado.canal, m.parent || null) : null, onkeydown: achado ? (e) => { if (e.key === 'Enter') abrirCanal(achado.canal, m.parent || null); } : null },
    achado ? el('div', { class: 'ar-achado-onde', text: achado.onde }) : null,
    compacta ? el('span', { class: 'quando-c', text: hora(m.ts) }) : el('span', { class: 'fx-avatar', text: iniciais(m.author_name) }),
    el('div', { style: 'min-width:0' },
      compacta ? null : el('div', { class: 'ar-msg-cab' }, el('strong', { text: m.author_name || 'Alguém' }), quando),
      textoHtml(m), reacoes, fio),
    acoes);
  }

  // ---------- campo de mensagem (Enter envia, Shift+Enter quebra linha, @ sugere pessoas)
  function compositor(canal, parent = null) {
    const chave = parent || canal.id;
    const t = el('textarea', { rows: '1', 'aria-label': parent ? 'Responder no fio' : `Mensagem para ${canal.kind === 'dm' ? tituloCanal(canal) : '#' + canal.name}`,
      placeholder: parent ? 'Responder…' : canal.kind === 'dm' ? `Mensagem para ${tituloCanal(canal)}` : `Mensagem para #${canal.name}`, maxlength: '40000' });
    t.value = S.rascunho[chave] || '';
    const ajustar = () => { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 200) + 'px'; };
    let sug = null, sel = 0;
    const caixa = el('div', { class: 'ar-compor' });
    const fecharSug = () => { sug = null; caixa.querySelector('.ar-sugest')?.remove(); };
    const pintarSug = () => {
      caixa.querySelector('.ar-sugest')?.remove();
      if (!sug) return;
      caixa.append(el('div', { class: 'ar-sugest', role: 'listbox', 'aria-label': 'Mencionar' }, ...sug.lista.map((p, i) => el('button', {
        class: i === sel ? 'on' : '', role: 'option', 'aria-selected': String(i === sel), onmousedown: (e) => { e.preventDefault(); escolher(p); },
      }, el('span', { class: 'fx-avatar', text: iniciais(p.name) }), el('span', { text: p.name + (p.me ? ' (você)' : '') })))));
    };
    const escolher = (p) => {
      const fim = t.selectionStart;
      t.value = t.value.slice(0, sug.inicio) + '@' + p.name + ' ' + t.value.slice(fim);
      const pos = sug.inicio + p.name.length + 2;
      t.setSelectionRange(pos, pos); fecharSug(); S.rascunho[chave] = t.value; t.focus();
    };
    const enviar = async () => {
      const texto = paraEnvio(t.value, membros()).trim();
      if (!texto) return;
      t.disabled = true;
      try {
        await invoke('ar_send', { channel: canal.id, text: texto, parent });
        t.value = ''; delete S.rascunho[chave];
        if (parent) { S.fioMsgs = await invoke('ar_thread', { id: parent }); }
        await recarregarCanal();
        box.querySelector(parent ? '.ar-fio textarea' : '.ar-main textarea')?.focus();
      } catch (e) { toast(errMsg(e), true); t.disabled = false; t.focus(); }
    };
    t.addEventListener('input', () => {
      S.rascunho[chave] = t.value; ajustar();
      sug = sugestoes(t.value, t.selectionStart, membros()); sel = 0; pintarSug();
    });
    t.addEventListener('blur', () => setTimeout(fecharSug, 120));
    t.addEventListener('keydown', (e) => {
      if (sug) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + sug.lista.length) % sug.lista.length; pintarSug(); return; }
        if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); escolher(sug.lista[sel]); return; }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fecharSug(); return; }
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); enviar(); }
      if (e.key === 'ArrowUp' && !t.value && !parent) { // seta para cima no campo vazio edita a sua última mensagem, como no Slack
        const minha = [...S.msgs].reverse().find((m) => m.mine && !m.deleted);
        const n = minha && box.querySelector(`.ar-main .ar-msg[data-id="${minha.id}"]`);
        if (n) { e.preventDefault(); editar(n, minha, false); }
      }
    });
    caixa.append(t, el('div', { class: 'ar-compor-pe' },
      el('span', { class: 'muted', text: 'Enter envia · Shift+Enter quebra a linha · **negrito**, *itálico*, `código` e ``` para bloco' }),
      el('button', { class: 'btn primary', style: 'padding:3px 12px', text: 'Enviar', onclick: enviar })));
    requestAnimationFrame(ajustar);
    return caixa;
  }

  // ---------- ações nas mensagens
  async function depoisDeMudar(emFio) {
    if (emFio && S.fio) { try { S.fioMsgs = await invoke('ar_thread', { id: S.fio }); } catch { S.fio = null; } }
    await recarregarCanal();
  }
  async function reagir(m, emoji, emFio) {
    try { await invoke('ar_react', { id: m.id, emoji }); await depoisDeMudar(emFio); } catch (e) { toast(errMsg(e), true); }
  }
  function escolherEmoji(botao, m, emFio) {
    document.querySelector('.ar-emojis')?.remove();
    const r = botao.getBoundingClientRect();
    const fechar = () => { painel.remove(); removeEventListener('pointerdown', fora, true); };
    const fora = (e) => { if (!painel.contains(e.target)) fechar(); };
    const painel = el('div', { class: 'ar-emojis', role: 'dialog', 'aria-label': 'Escolher reação', style: `top:${Math.min(r.bottom + 4, innerHeight - 130)}px;left:${Math.max(8, Math.min(r.left - 160, innerWidth - 220))}px` },
      ...EMOJIS.map((em) => el('button', { 'aria-label': `Reagir com ${em}`, text: em, onclick: () => { fechar(); reagir(m, em, emFio); } })),
      el('button', { style: 'grid-column:span 6;width:auto;font-size:12px', text: 'Outro emoji…', onclick: async () => {
        fechar();
        const v = await ask('Cole ou digite um emoji');
        if (v && v.trim()) reagir(m, v.trim(), emFio);
      } }));
    painel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { fechar(); botao.focus(); } });
    document.body.append(painel);
    setTimeout(() => addEventListener('pointerdown', fora, true), 0);
    painel.querySelector('button')?.focus();
  }
  function editar(no, m, emFio) {
    const alvo = no?.querySelector('.ar-texto');
    if (!alvo) return;
    const t = el('textarea', { 'aria-label': 'Editar mensagem', style: 'width:100%;min-height:60px;font:inherit', maxlength: '40000' });
    t.value = paraEdicao(m.text, membros());
    const salvar = async () => {
      const texto = paraEnvio(t.value, membros()).trim();
      if (!texto) { toast('A mensagem não pode ficar vazia. Para tirá-la, use Apagar.', true); return; }
      try { await invoke('ar_edit', { id: m.id, text: texto }); await depoisDeMudar(emFio); } catch (e) { toast(errMsg(e), true); }
    };
    const cancelar = () => pintar();
    t.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); salvar(); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelar(); }
    });
    alvo.replaceWith(el('div', { class: 'col', style: 'gap:6px' }, t,
      el('div', { class: 'row', style: 'gap:6px' }, el('button', { class: 'btn', text: 'Cancelar', onclick: cancelar }), el('button', { class: 'btn primary', text: 'Salvar', onclick: salvar }),
        el('span', { class: 'muted', style: 'font-size:11px', text: 'Enter salva · Esc cancela' }))));
    no.querySelector('.ar-acoes')?.remove();
    t.focus(); t.setSelectionRange(t.value.length, t.value.length);
  }
  async function apagar(m, emFio) {
    if (!(await confirmBox('Apagar esta mensagem? Ela some para todos neste servidor e não dá para desfazer.', { ok: 'Apagar' }))) return;
    try {
      await invoke('ar_delete', { id: m.id });
      if (m.id === S.fio) S.fio = null;
      await depoisDeMudar(emFio);
    } catch (e) { toast(errMsg(e), true); }
  }

  // ---------- conversa
  function lista(msgs, opts = {}) {
    return agrupar(msgs).map((x) => (x.tipo === 'dia' ? el('div', { class: 'ar-dia', role: 'separator', text: x.rotulo }) : mensagem(x.m, { compacta: x.compacta, ...opts })));
  }
  function principal() {
    if (S.vista === 'agenda') return agenda();
    if (!S.servers.length) {
      return el('main', { class: 'ar-main' }, el('div', { class: 'ar-vazio' },
        el('h2', { text: 'Bem-vindo ao Arauto' }),
        el('p', { class: 'muted', text: 'Converse com sua equipe em canais, mensagens diretas e fios, tudo guardado neste computador. Não há administrador: qualquer pessoa cria um servidor com um clique.' }),
        el('div', { class: 'row', style: 'gap:8px;justify-content:center' }, el('button', { class: 'btn primary', text: 'Criar servidor', onclick: criarServidor }), el('button', { class: 'btn', text: 'Entrar com convite…', onclick: entrarComConvite })),
        el('p', { class: 'muted', style: 'font-size:12px', text: 'Para conversar com a equipe, todos ficam na mesma rede local (Wi‑Fi ou cabo): as mensagens vão de computador para computador, cifradas, sem internet.' })));
    }
    if (S.vista === 'busca') return busca();
    if (S.vista === 'agenda') return agenda();
    const c = canalAtual();
    if (!c && S.vs && !S.vs.channels.length) {
      return el('main', { class: 'ar-main' }, el('div', { class: 'ar-vazio', role: 'status' }, el('h2', { text: 'Conectando a quem convidou…' }),
        el('p', { class: 'muted', text: S.rede.active ? 'Assim que alguém deste servidor aparecer na rede com o Arauto aberto, os canais e as mensagens chegam aqui.' : 'A rede local está desligada. ' + (S.rede.erro || '') })));
    }
    if (!c) return el('main', { class: 'ar-main' }, el('div', { class: 'ar-vazio' }, el('p', { class: 'muted', text: 'Escolha ou crie um canal.' }), el('button', { class: 'btn primary', text: 'Criar canal', onclick: () => criarCanal() })));
    const buscaInput = el('input', { type: 'search', placeholder: `Buscar em ${S.vs.server.name}`, 'aria-label': 'Buscar mensagens', value: S.busca,
      onkeydown: (e) => { if (e.key === 'Enter') buscar(e.target.value); } });
    const vazio = el('div', { class: 'ar-vazio' },
      el('h2', { text: c.kind === 'dm' ? tituloCanal(c) : `#${c.name}` }),
      el('p', { class: 'muted', text: c.kind === 'dm' ? (c.members.length <= 1 ? 'Seu espaço de anotações: só você vê o que escrever aqui.' : 'Início da conversa direta.') : `Este é o começo de #${c.name}.${c.topic ? ' ' + c.topic : ''}` }));
    const corpo = el('div', { class: 'ar-lista', 'aria-live': 'polite', 'aria-label': 'Mensagens' },
      S.temMais ? el('div', { class: 'ar-mais' }, el('button', { class: 'btn', text: 'Mensagens anteriores', onclick: maisAntigas })) : null,
      S.msgs.length ? lista(S.msgs) : vazio);
    const cab = el('header', { class: 'ar-cab' },
      el('h3', { text: c.kind === 'dm' ? tituloCanal(c) : `${c.kind === 'private' ? '🔒 ' : '# '}${c.name}` }),
      el('span', { class: 'ar-topico', title: c.topic || '', text: c.archived ? 'Arquivado: só leitura até ser reaberto.' : c.topic || '' }),
      c.kind === 'dm' ? null : el('button', { class: 'btn', style: 'padding:3px 10px', text: 'Detalhes', 'aria-label': 'Detalhes do canal', onclick: () => detalhesCanal(c) }),
      buscaInput);
    const m = el('main', { class: 'ar-main', 'aria-label': `Conversa em ${tituloCanal(c)}` }, cab, corpo,
      c.archived ? el('div', { class: 'muted', style: 'padding:10px 16px 14px;font-size:13px', text: 'Este canal está arquivado. Reabra em Detalhes para voltar a escrever.' }) : compositor(c));
    if (S.rolar) requestAnimationFrame(() => { corpo.scrollTop = corpo.scrollHeight; });
    return m;
  }
  function painelFio() {
    if (!S.fio || S.vista !== 'canal') return null;
    const c = canalAtual();
    const [raiz, ...resp] = S.fioMsgs;
    if (!raiz || !c) return null;
    const corpo = el('div', { class: 'ar-lista' },
      el('div', { class: 'ar-fio-raiz' }, mensagem(raiz, { emFio: true })),
      el('div', { class: 'ar-fio-qtd', text: resp.length ? `${resp.length} ${resp.length === 1 ? 'resposta' : 'respostas'}` : 'Nenhuma resposta ainda.' }),
      ...lista(resp, { emFio: true }));
    requestAnimationFrame(() => { corpo.scrollTop = corpo.scrollHeight; });
    return el('aside', { class: 'ar-fio', 'aria-label': 'Fio' },
      el('header', { class: 'ar-cab' }, el('h3', { text: 'Fio' }), el('span', { class: 'ar-topico', text: c.kind === 'dm' ? tituloCanal(c) : `#${c.name}` }),
        el('button', { class: 'btn', style: 'padding:2px 9px', 'aria-label': 'Fechar o fio', title: 'Fechar (Esc)', text: '✕', onclick: () => { S.fio = null; pintar(); } })),
      corpo, c.archived || raiz.deleted ? null : compositor(c, raiz.id));
  }

  // ---------- busca
  async function buscar(q) {
    S.busca = q;
    if (!q.trim()) return;
    try { S.achados = await invoke('ar_search', { server: S.srv, query: q }); S.vista = 'busca'; pintar(); box.querySelector('.ar-cab input')?.focus(); }
    catch (e) { toast(errMsg(e), true); }
  }
  function busca() {
    const input = el('input', { type: 'search', 'aria-label': 'Buscar mensagens', value: S.busca, onkeydown: (e) => { if (e.key === 'Enter') buscar(e.target.value); if (e.key === 'Escape') voltar(); } });
    const voltar = () => { S.vista = 'canal'; pintar(); };
    const onde = (a) => (a.channel_kind === 'dm' ? 'Mensagem direta' : `${a.channel_kind === 'private' ? '🔒 ' : '#'}${a.channel_name}`) + (a.msg.parent ? ' · no fio' : '');
    return el('main', { class: 'ar-main', 'aria-label': 'Resultados da busca' },
      el('header', { class: 'ar-cab' }, el('button', { class: 'btn', style: 'padding:3px 10px', text: '← Voltar', onclick: voltar }),
        el('h3', { text: `Busca: ${S.busca}` }), el('span', { class: 'ar-topico', text: S.achados.length >= 50 ? 'Mostrando as 50 mais recentes' : `${S.achados.length} ${S.achados.length === 1 ? 'mensagem' : 'mensagens'}` }), input),
      el('div', { class: 'ar-lista' }, S.achados.length
        ? S.achados.map((a) => mensagem(a.msg, { achado: { canal: a.msg.channel, onde: onde(a) } }))
        : el('div', { class: 'ar-vazio' }, el('p', { class: 'muted', text: 'Nada encontrado. A busca ignora acentos e maiúsculas e procura todas as palavras.' }))));
  }

  // ---------- servidores e canais
  async function criarServidor() {
    const nome = await ask('Nome do novo servidor (por exemplo, o nome da equipe ou do projeto)', { ok: 'Criar' });
    if (!nome?.trim()) return;
    try { const id = await invoke('ar_server_create', { name: nome }); await carregarVisao(); await abrirServidor(id); toast(`Servidor “${nome.trim()}” criado com o canal #geral.`); }
    catch (e) { toast(errMsg(e), true); }
  }
  function opcoesServidor() {
    const s = S.vs.server;
    const fechar = dialogo(s.name, [
      el('p', { class: 'muted', style: 'margin:0;font-size:13px', text: `${membros().length} ${membros().length === 1 ? 'membro' : 'membros'} · criado em ${new Date(s.created).toLocaleDateString('pt-BR')}. Não há administrador: qualquer membro pode renomear ou criar canais.` }),
      el('div', { class: 'ar-escolha', role: 'list', 'aria-label': 'Membros' }, ...membros().map((m) => el('span', { role: 'listitem', class: 'row', style: 'gap:8px' },
        el('span', { class: 'fx-avatar' + (online(m.id) ? ' ar-on' : ''), style: 'width:22px;height:22px;font-size:10px', text: iniciais(m.name) }),
        el('span', { text: m.name + (m.me ? ' (você)' : '') }), el('span', { class: 'muted', style: 'font-size:11px', text: online(m.id) ? 'online' : '' })))),
      el('div', { class: 'col', style: 'gap:6px' },
        el('button', { class: 'btn primary', text: 'Convidar pessoas…', onclick: () => { fechar(); convidar(); } }),
        el('button', { class: 'btn', text: 'Renomear servidor…', onclick: async () => {
          fechar();
          const n = await ask('Novo nome do servidor', { value: s.name, ok: 'Renomear' });
          if (!n?.trim() || n.trim() === s.name) return;
          try { await invoke('ar_server_rename', { id: s.id, name: n }); await carregarVisao(); await abrirServidor(s.id, S.canal); } catch (e) { toast(errMsg(e), true); }
        } }),
        el('button', { class: 'btn danger', text: 'Apagar servidor deste computador…', onclick: async () => {
          fechar();
          if (!(await confirmBox(`Apagar “${s.name}” deste computador? Todos os canais, mensagens e reações dele somem daqui e não dá para desfazer. Os quadros do Fluxo compartilhados nele viram cópias só deste computador. Quem continua no servidor não perde nada.`, { ok: 'Apagar servidor' }))) return;
          try {
            await invoke('ar_server_delete', { id: s.id });
            await carregarVisao();
            if (S.servers.length) await abrirServidor(S.servers[0].id); else { S.srv = null; S.vs = null; S.canal = null; pintar(); }
            toast('Servidor apagado.');
          } catch (e) { toast(errMsg(e), true); }
        } })),
    ], { aoOk: null });
  }
  function escolhaDeMembros(marcados = []) {
    const outros = membros().filter((m) => !m.me);
    if (!outros.length) return { no: el('p', { class: 'muted', style: 'margin:0;font-size:12px', text: 'Por enquanto só você está neste servidor.' }), ids: () => [] };
    const caixas = outros.map((m) => { const c = el('input', { type: 'checkbox', value: m.id }); c.checked = marcados.includes(m.id); return [m, c]; });
    return {
      no: el('div', { class: 'ar-escolha', role: 'group', 'aria-label': 'Pessoas' }, ...caixas.map(([m, c]) => el('label', {}, c, el('span', { class: 'fx-avatar', style: 'width:22px;height:22px;font-size:10px', text: iniciais(m.name) }), m.name))),
      ids: () => caixas.filter(([, c]) => c.checked).map(([m]) => m.id),
    };
  }
  function criarCanal() {
    const nome = el('input', { maxlength: '80', autocomplete: 'off', placeholder: 'por exemplo: projeto-alfa', spellcheck: 'false' });
    const previa = el('span', { class: 'muted', style: 'font-size:12px' });
    nome.addEventListener('input', () => { const n = nomeCanal(nome.value); previa.textContent = n ? `Vai se chamar #${n}` : ''; });
    const topico = el('input', { maxlength: '250', placeholder: 'Opcional: do que se fala aqui' });
    const privado = el('input', { type: 'checkbox' });
    const quem = escolhaDeMembros();
    const blocoQuem = el('div', { class: 'col', style: 'gap:4px', hidden: true }, el('span', { class: 'muted', style: 'font-size:12px', text: 'Quem participa (além de você)' }), quem.no);
    privado.addEventListener('change', () => { blocoQuem.hidden = !privado.checked; });
    dialogo('Criar canal', [
      campo('Nome', nome, previa), campo('Tópico', topico),
      el('label', { class: 'row', style: 'gap:8px' }, privado, el('span', { text: 'Privado: só quem for adicionado vê o canal' })),
      blocoQuem,
    ], { ok: 'Criar', aoOk: async () => {
      if (!nomeCanal(nome.value)) { toast('Dê um nome ao canal (letras, números ou hífen).', true); nome.focus(); return false; }
      try {
        const id = await invoke('ar_channel_create', { server: S.srv, name: nome.value, private: privado.checked, topic: topico.value || null, members: privado.checked ? quem.ids() : null });
        S.vs = await invoke('ar_server', { id: S.srv });
        await abrirCanal(id);
        return true;
      } catch (e) { toast(errMsg(e), true); return false; }
    } });
  }
  function novaDm() {
    const quem = escolhaDeMembros();
    dialogo('Nova mensagem direta', [
      el('p', { class: 'muted', style: 'margin:0;font-size:13px', text: 'Escolha uma pessoa para conversar a dois, ou até oito para um grupo. Sem ninguém marcado, abre o seu espaço de anotações.' }),
      quem.no,
    ], { ok: 'Abrir', aoOk: async () => {
      try {
        const id = await invoke('ar_dm_open', { server: S.srv, members: quem.ids() });
        S.vs = await invoke('ar_server', { id: S.srv });
        await abrirCanal(id);
        return true;
      } catch (e) { toast(errMsg(e), true); return false; }
    } });
  }
  function detalhesCanal(c) {
    const nome = el('input', { maxlength: '80', value: c.name, spellcheck: 'false' });
    const topico = el('input', { maxlength: '250', value: c.topic || '' });
    const ultimoAberto = separarCanais(S.vs.channels).canais.length <= 1 && !c.archived;
    const quem = c.kind === 'private' ? el('p', { class: 'muted', style: 'margin:0;font-size:12px', text: 'Participantes: ' + c.members.map((id) => membros().find((m) => m.id === id)?.name || 'alguém').join(', ') }) : null;
    const fechar = dialogo(`${c.kind === 'private' ? '🔒 ' : '#'}${c.name}`, [
      campo('Nome', nome), campo('Tópico', topico), quem,
    ], {
      ok: 'Salvar',
      extra: el('button', { class: 'btn', disabled: ultimoAberto, title: ultimoAberto ? 'O servidor precisa de ao menos um canal aberto' : '', text: c.archived ? 'Reabrir canal' : 'Arquivar canal', onclick: async () => {
        if (!c.archived && !(await confirmBox(`Arquivar #${c.name}? As mensagens continuam guardadas e dá para reabrir depois.`, { ok: 'Arquivar', danger: false }))) return;
        try { await invoke('ar_channel_update', { id: c.id, change: { archived: !c.archived } }); fechar(); S.vs = await invoke('ar_server', { id: S.srv }); await abrirCanal(c.id); }
        catch (e) { toast(errMsg(e), true); }
      } }),
      aoOk: async () => {
        const change = {};
        if (nomeCanal(nome.value) !== c.name) change.name = nome.value;
        if (topico.value !== (c.topic || '')) change.topic = topico.value;
        if (!Object.keys(change).length) return true;
        try { await invoke('ar_channel_update', { id: c.id, change }); S.vs = await invoke('ar_server', { id: S.srv }); pintar(); return true; }
        catch (e) { toast(errMsg(e), true); return false; }
      },
    });
  }

  // ---------- agenda (contatos guardados neste computador; a npub serve às chamadas da Távola)
  async function abrirAgenda() {
    try { S.pessoas = await invoke('people_list'); } catch (e) { toast(errMsg(e), true); S.pessoas = []; }
    S.vista = 'agenda'; S.fio = null; pintar();
  }
  function editarPessoa(p = {}) {
    const ins = {};
    const f = (rotulo, k, attrs = {}) => { const i = el(k === 'notes' ? 'textarea' : 'input', { 'aria-label': rotulo, ...attrs }); i.value = p[k] || ''; ins[k] = i; return campo(rotulo, i); };
    dialogo(p.id ? 'Editar contato' : 'Novo contato', [
      f('Nome', 'name', { maxlength: '80', autocomplete: 'off' }),
      f('Telefone (com DDD)', 'phone', { type: 'tel', placeholder: '+55 11 98765-4321' }),
      f('E-mail', 'email', { type: 'email' }),
      f('Chave pública Nostr (npub1…, opcional, usada pela Távola)', 'npub', { spellcheck: 'false' }),
      f('Observações', 'notes', { rows: '2' }),
      el('p', { class: 'muted', style: 'margin:0;font-size:11px', text: 'Fica só neste computador. Informe ao menos telefone, e-mail ou npub.' }),
    ], { aoOk: async () => {
      const person = { id: p.id || 0, ...Object.fromEntries(Object.entries(ins).map(([k, i]) => [k, i.value])) };
      try { await invoke('person_save', { person }); await abrirAgenda(); toast('Contato salvo.'); return true; } catch (e) { toast(errMsg(e), true); return false; }
    } });
  }
  function agenda() {
    return el('main', { class: 'ar-main', 'aria-label': 'Agenda de contatos' },
      el('header', { class: 'ar-cab' }, el('h3', { text: 'Agenda' }), el('span', { class: 'ar-topico', text: 'Contatos guardados neste computador' }),
        el('button', { class: 'btn primary', style: 'padding:3px 12px', text: 'Novo contato', onclick: () => editarPessoa() })),
      el('div', { class: 'ar-agenda' }, S.pessoas.length ? S.pessoas.map((p) => el('div', { class: 'ar-pessoa' },
        el('span', { class: 'fx-avatar', text: iniciais(p.name) }),
        el('div', { class: 'col' }, el('strong', { text: p.name }), el('span', { class: 'muted', text: [p.phone, p.email, p.npub ? 'npub (Távola)' : ''].filter(Boolean).join(' · ') })),
        p.email ? el('button', { class: 'btn', text: 'E-mail', title: 'Escrever no Courier', onclick: () => wm.open('mail', { payload: { compose: { to: p.email, subject: '', body: '' } } }) }) : null,
        el('button', { class: 'btn', text: 'Editar', onclick: () => editarPessoa(p) }),
        el('button', { class: 'btn', text: 'Excluir', 'aria-label': `Excluir ${p.name}`, onclick: async () => {
          if (!(await confirmBox(`Excluir “${p.name}” da agenda?`, { ok: 'Excluir' }))) return;
          try { await invoke('person_delete', { id: p.id }); await abrirAgenda(); } catch (e) { toast(errMsg(e), true); }
        } })))
        : el('div', { class: 'ar-vazio' }, el('p', { class: 'muted', text: 'Nenhum contato ainda.' }), el('button', { class: 'btn primary', text: 'Novo contato', onclick: () => editarPessoa() }))));
  }

  // ---------- desenho
  function pintar() {
    const foco = document.activeElement;
    const focoChave = foco && box.contains(foco) && foco.tagName === 'TEXTAREA' ? (foco.closest('.ar-fio') ? 'fio' : 'main') : null;
    const lado0 = box.querySelector('.ar-side');
    const rolagemLado = lado0?.scrollTop || 0;
    const l = lado();
    box.classList.toggle('sem-lado', !l);
    clear(box).append(...[rail(), l, principal()].filter(Boolean));
    const f = painelFio(); if (f) box.append(f);
    const l1 = box.querySelector('.ar-side'); if (l1) l1.scrollTop = rolagemLado;
    if (focoChave) box.querySelector(focoChave === 'fio' ? '.ar-fio textarea' : '.ar-main textarea')?.focus();
  }

  const teclas = (e) => {
    if (wm.topVisible?.()?.ctx !== ctx) return;
    if (e.key === 'Escape' && S.fio && !document.querySelector('.ar-emojis') && !e.defaultPrevented) { S.fio = null; pintar(); }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && e.shiftKey) { e.preventDefault(); box.querySelector('.ar-cab input[type="search"]')?.focus(); }
  };
  addEventListener('keydown', teclas);

  // pedido de outro app: abrir um canal (ex.: depois de "Enviar para… › Arauto")
  const tratar = async (p) => {
    if (!p?.channel) return;
    const srv = p.server || S.srv;
    if (srv && srv !== S.srv) await abrirServidor(srv, p.channel); else await abrirCanal(p.channel);
  };
  // avisos do Rust (rede): agrupados em 300 ms para não redesenhar a cada pacote
  let tRede = 0, vivo = true, unl = null;
  const pendentes = new Set();
  const aoAviso = (e) => {
    const p = e?.payload || {};
    if (p.tipo === 'entrada' && p.erro) toast(p.erro, true);
    if (p.tipo === 'rede') invoke('ar_net_status').then((r) => { S.rede = { ...r, erro: r.active ? '' : S.rede.erro }; }).catch(() => {});
    pendentes.add(p.tipo === 'mudou' ? p.server || '' : '');
    clearTimeout(tRede);
    tRede = setTimeout(async () => {
      if (!vivo) return;
      const lista = [...pendentes]; pendentes.clear();
      await lerPresenca();
      if (lista.includes(S.srv)) await aoMudarRede(S.srv); else if (lista.some(Boolean)) await aoMudarRede(null); else pintar();
    }, 300);
  };
  try { unl = await listen('arauto', aoAviso); } catch { /* sem eventos (prévia) */ }
  inst = { ctx, tratar, limpar: () => {
    vivo = false; clearTimeout(tRede); unl?.();
    removeEventListener('keydown', teclas); document.querySelector('.ar-emojis')?.remove();
    invoke('ar_net_stop').catch(() => {}); // fechado = offline: não escuta nem anuncia nada
  } };

  try { await carregarVisao(); } catch (e) { toast(errMsg(e), true); }
  await ligarRede();
  const u = lerUltimo();
  const srv = S.servers.find((s) => s.id === (ctx?.payload?.server || u.srv)) || S.servers[0];
  if (srv) await abrirServidor(srv.id, ctx?.payload?.channel || (srv.id === u.srv ? u.canal : null)); else pintar();
}
export function onOpen(opts) { inst?.tratar(opts?.payload); }
export function unmount(ctx) { if (inst && ctx && inst.ctx !== ctx) return; inst?.limpar(); inst = null; }
