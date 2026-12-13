// Arauto pelo navegador (decisões #254, #258 e #259): servido pelo Excalibur de quem convidou, na rede local
// (arauto_web.rs). Sem bibliotecas. As regras de texto são as mesmas do app: `core.js` e `md.js` são os arquivos dele.
// Texto vindo do servidor entra como textContent; a única exceção é a mensagem em Markdown, que o renderMarkdown escapa antes.
// Celular primeiro: três abas embaixo e uma coluna por vez; a partir de 760 px, as colunas do app lado a lado.
import { renderMarkdown } from '/app/md.js';
import { EMOJIS, FORMATOS, agrupar, formatar, hora, iniciais, mencoesHtml, nomeDm, paraEdicao, paraEnvio, resumoFio, separarCanais, sugestoes } from '/app/core.js';

const raiz = document.getElementById('app');
const TOKEN = 'arauto.token';
const AVATARES = Array.from({ length: 9 }, (_, i) => `robo-${i}`);
const NOMES_AV = ['Robô azul', 'Robô rosa', 'Robô verde', 'Robô astronauta', 'Robô menta', 'Robô lilás', 'Robô capacete', 'Robô lâmpada', 'Robô noturno'];
const toque = matchMedia('(pointer: coarse)');
const largo = matchMedia('(min-width: 760px)');
const ICO = { // SVG estático
  voltar: '<path d="M14.5 5.5L8 12l6.5 6.500"/>', mais: '<path d="M12 5.500v13M5.5 12h13"/>', pontos: '<path d="M6 12h.01M12 12h.01M18 12h.01"/>', fechar: '<path d="M6.5 6.500l11 11M17.5 6.500l-11 11"/>',
  enviar: '<path d="M12 19V5.500M6 11.500l6-6 6 6"/>', canal: '<path d="M9.5 5L8 19M16 5l-1.5 14M5 9.500h14.500M4.5 14.500H19"/>', privado: '<rect x="6" y="11" width="12" height="8.500" rx="2"/><path d="M8.5 11V8.500a3.500 3.500 0 0 1 7 0V11"/>',
  diretas: '<path d="M4.500 6.500A2 2 0 0 1 6.500 4.500h11a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H11l-4.500 4v-4a2 2 0 0 1-2-2z"/>', voce: '<circle cx="12" cy="8.500" r="3.500"/><path d="M5 19.500c.8-3.400 3.600-5.200 7-5.200s6.200 1.800 7 5.200"/>',
};

let token = null;
try { token = localStorage.getItem(TOKEN); } catch { /* navegação privada: entra de novo a cada visita */ }
const S = { est: null, marca: -1, vivo: true, aba: 'canais', canal: null, msgs: [], temMais: false, fio: null, fioMsgs: [], perfil: false, rascunho: {} };

// ---------------------------------------------------------------- utilidades
function h(tag, attrs, ...filhos) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'text') n.textContent = v;
    else if (k === 'cor') n.style.setProperty('--av-cor', v); // a CSP barra style="…"; pela API pode
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const f of filhos.flat()) if (f != null && f !== false) n.append(f);
  return n;
}
function ico(d) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = ICO[d] || d; // só SVG deste arquivo e do core.js
  return s;
}
const matiz = (t) => [...String(t || '')].reduce((a, c) => (a * 31 + c.codePointAt(0)) % 360, 7);
function avatar(p, classe = '') {
  const robo = AVATARES.includes(p?.avatar);
  return h('span', { class: `av ${classe}`, cor: p?.color || matiz(p?.name), 'aria-hidden': 'true' }, robo ? h('img', { src: `/avatar/${p.avatar}.svg`, alt: '' }) : iniciais(p?.name));
}
const quadro = (nome, cara) => h('span', { class: 'quadro' + (cara.color !== 180 ? ' cor' : ''), cor: cara.color, 'aria-hidden': 'true', text: cara.icon || iniciais(nome) });
function aviso(t, erro = false) {
  document.querySelector('.aviso')?.remove();
  const n = h('div', { class: 'aviso' + (erro ? ' erro' : ''), role: erro ? 'alert' : 'status', text: t });
  (document.querySelector('dialog[open]') || document.body).append(n);
  setTimeout(() => n.remove(), 4500);
}
async function api(metodo, caminho, corpo) {
  const r = await fetch(caminho, { method: metodo, headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Arauto': token } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined, cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { sairLocal(); throw new Error(j.erro || 'Acesso expirado.'); }
  if (!r.ok) throw new Error(j.erro || `Algo deu errado (${r.status}).`);
  return j;
}
const tentar = async (f) => { try { return await f(); } catch (e) { if (token) aviso(e instanceof TypeError ? 'Sem conexão com o computador que hospeda o servidor.' : e.message, true); return undefined; } };
/** Folha de ações: sobe de baixo no celular, fica no centro no computador. <dialog> já prende o foco e fecha com Esc. */
function folha(titulo, ...nos) {
  const antes = document.activeElement;
  const d = h('dialog', { class: 'folha', 'aria-label': titulo, onclick: (e) => { if (e.target === d) d.close(); }, onclose: () => { d.remove(); if (antes?.isConnected) antes.focus(); } },
    h('div', { class: 'folha-corpo' }, h('header', {}, h('h2', { text: titulo }), h('button', { class: 'icb', 'aria-label': 'Fechar', onclick: () => d.close() }, ico('fechar'))), ...nos));
  document.body.append(d); d.showModal();
  return d;
}

// ---------------------------------------------------------------- entrar (o segredo vem no fragmento da URL: não vai em cabeçalho nem em log)
const segredo = () => /(?:^#|&)c=([A-Za-z0-9_-]+)/.exec(location.hash)?.[1] || '';
function sairLocal() { token = null; try { localStorage.removeItem(TOKEN); } catch { /* ok */ } S.vivo = false; S.est = null; document.title = 'Arauto'; telaEntrada(); }

/** O endereço com o nome do computador não muda quando o roteador troca o IP. Só vai para ele se este aparelho o alcança. */
function alcanca(nome) {
  return new Promise((ok) => {
    const i = new Image(), fim = (v) => { clearTimeout(t); i.onload = i.onerror = null; ok(v); };
    const t = setTimeout(() => fim(false), 1500);
    i.onload = () => fim(true); i.onerror = () => fim(false);
    i.src = `http://${nome}:${location.port}/avatar/robo-0.svg?sonda`;
  });
}
function escolhaAvatar(atual, aoMudar, nome) {
  let valor = atual || '';
  const op = (a) => h('button', { type: 'button', role: 'radio', 'data-a': a, 'aria-label': a ? NOMES_AV[AVATARES.indexOf(a)] : 'Iniciais', onclick: () => { valor = a; marcar(); aoMudar?.(valor); } }, avatar({ avatar: a, name: nome() || 'Você' }));
  const g = h('div', { class: 'avs', role: 'radiogroup', 'aria-label': 'Avatar' }, AVATARES.map(op), op(''));
  const marcar = () => { for (const b of g.children) { const on = b.dataset.a === valor; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; } };
  g.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
    e.preventDefault(); const l = [...g.children]; const b = l[(l.findIndex((x) => x.dataset.a === valor) + d + l.length) % l.length]; b.click(); b.focus();
  });
  marcar();
  return { no: g, valor: () => valor };
}
const cartao = (...nos) => { raiz.className = ''; raiz.replaceChildren(h('main', { class: 'cartao' }, ...nos)); };
const NOTA_REDE = 'Esta página vem do computador de quem convidou, pela sua rede local. No navegador a conexão não é cifrada: use em uma rede de confiança.';

async function telaEntrada() {
  const c = segredo();
  if (!c) {
    cartao(h('h1', { text: 'Arauto' }), h('p', { text: 'Para entrar, abra o QR ou o link que alguém do servidor gerou em Convidar pessoas.' }),
      h('p', { class: 'nota', text: 'Já participava? Peça a quem hospeda um link de retorno: você volta com o mesmo nome e as mesmas conversas.' }));
    return;
  }
  let v;
  try { v = await api('POST', '/api/convite', { c }); } catch (e) {
    cartao(h('h1', { text: 'Arauto' }), h('p', { class: 'erro', role: 'alert', text: e instanceof TypeError ? 'Não deu para falar com o computador de quem convidou.' : e.message }), h('button', { class: 'primario', text: 'Tentar de novo', onclick: telaEntrada }));
    return;
  }
  // quem já está neste servidor e abre o convite de novo continua sendo a mesma pessoa
  if (token && !v.volta) {
    const est = await api('GET', '/api/estado').catch(() => null);
    if (est?.server.id === v.id) { history.replaceState(null, '', '/'); iniciar(); return; }
    if (!token) return;
  }
  if (v.local && /^[\d.]+$/.test(location.hostname) && await alcanca(v.local)) { location.replace(`http://${v.local}:${location.port}/#c=${c}`); return; }
  const entrar = async (botao, corpo) => {
    botao.disabled = true;
    try {
      const r = await api('POST', '/api/entrar', { c, ...corpo });
      token = r.token;
      try { localStorage.setItem(TOKEN, token); } catch { /* só nesta visita */ }
      history.replaceState(null, '', '/');
      iniciar();
    } catch (e) { botao.disabled = false; aviso(e.message, true); }
  };
  const topo = [quadro(v.servidor, v.cara), h('h1', { text: v.servidor }), v.cara.description ? h('p', { text: v.cara.description }) : null];
  if (v.volta) {
    const b = h('button', { class: 'primario', text: 'Continuar', onclick: () => entrar(b, {}) });
    cartao(...topo, h('div', { class: 'quem' }, avatar(v.volta), h('span', { text: `Você volta como ${v.volta.name}, com as mesmas conversas.` })), b, h('p', { class: 'nota', text: NOTA_REDE }));
    return;
  }
  const nome = h('input', { id: 'nome', autocomplete: 'name', maxlength: '40', required: true, enterkeyhint: 'go' });
  const av = escolhaAvatar(AVATARES[Math.floor(Math.random() * AVATARES.length)], null, () => nome.value);
  const b = h('button', { class: 'primario', type: 'submit', text: 'Entrar' });
  cartao(...topo,
    h('div', { class: 'quem' }, avatar({ ...v.perfil, name: v.quem }, 'p'), h('span', { text: `${v.quem || 'Alguém'} convidou você · ${v.pessoas} ${v.pessoas === 1 ? 'pessoa' : 'pessoas'}` })),
    h('form', { onsubmit: (e) => { e.preventDefault(); entrar(b, { nome: nome.value.trim(), avatar: av.valor() }); } },
      h('span', { class: 'rot', text: 'Escolha um avatar' }), av.no, h('label', { class: 'rot', for: 'nome', text: 'Seu nome' }), nome, b),
    h('p', { class: 'nota', text: NOTA_REDE }));
  if (!toque.matches) nome.focus();
}

// ---------------------------------------------------------------- dados
const membros = () => S.est?.members || [];
const membro = (id) => membros().find((m) => m.id === id);
const canalAtual = () => S.est?.channels.find((c) => c.id === S.canal) || null;
const daDireta = (c) => { const o = c.members.filter((id) => id !== S.est.eu.id); return (o.length === 1 && membro(o[0])) || (!o.length && S.est.eu) || { name: nomeDm(c, membros(), S.est.eu.id) }; };
const titulo = (c) => (c.kind === 'dm' ? nomeDm(c, membros(), S.est.eu.id) : c.name);

async function lerMsgs() {
  if (!S.canal) { S.msgs = []; return; }
  const lido = document.hidden ? 0 : 1;
  const novas = await api('GET', `/api/mensagens?canal=${encodeURIComponent(S.canal)}&lido=${lido}`);
  // quem já abriu páginas anteriores continua com elas
  const corte = novas[0]?.ts ?? Infinity;
  const antigas = S.msgs.filter((m) => m.channel === S.canal && m.ts < corte);
  if (!antigas.length) S.temMais = novas.length >= 60;
  S.msgs = novas.length >= 60 ? [...antigas, ...novas] : novas;
  if (lido) { const c = canalAtual(); if (c) { c.unread = 0; c.mentions = 0; } }
}
async function carregar() {
  S.est = await api('GET', '/api/estado');
  S.marca = S.est.marca;
  if (S.canal && !canalAtual()) { S.canal = null; S.fio = null; }
  if (!S.canal && largo.matches && !S.perfil) S.canal = separarCanais(S.est.channels).canais[0]?.id || null;
  await lerMsgs();
  if (S.fio) { try { S.fioMsgs = await api('GET', `/api/fio?id=${encodeURIComponent(S.fio)}`); } catch { S.fio = null; } }
}
function contarNoTitulo() {
  const n = S.est.channels.reduce((t, c) => t + (c.archived ? 0 : c.unread), 0);
  document.title = `${n ? `(${n}) ` : ''}${S.est.server.name} · Arauto`;
}

// ---------------------------------------------------------------- estrutura: cada coluna se redesenha sozinha; o campo de escrever nunca é refeito no meio
const col = {};
function montar() {
  col.lista = h('nav', { class: 'lista', 'aria-label': 'Conversas' });
  col.conversa = h('main', { class: 'conversa' });
  col.fio = h('aside', { class: 'fio', 'aria-label': 'Fio' });
  col.abas = h('nav', { class: 'abas', 'aria-label': 'Seções' });
  raiz.className = 'tela';
  raiz.replaceChildren(h('p', { class: 'sem-rede', role: 'status', hidden: true, text: 'Sem conexão com o computador que hospeda o servidor. Tentando de novo…' }), col.lista, col.conversa, col.fio, col.abas);
}
const semRede = (v) => { const n = raiz.querySelector('.sem-rede'); if (n) n.hidden = !v; };
function pintarTudo() { vista(); pintarLista(); if (S.perfil) telaPerfil(); else pintarConversa(); pintarFio(); pintarAbas(); contarNoTitulo(); }
/** Ao chegar novidade: lista e mensagens, sem tocar no que a pessoa está escrevendo. */
function atualizar() {
  vista(); pintarLista(); pintarAbas(); contarNoTitulo();
  if (!S.perfil) { if (col.conversa.dataset.canal === (S.canal || '')) pintarMsgs(); else pintarConversa(); }
  if (S.fio && col.fio.dataset.fio === S.fio) pintarFioMsgs(); else pintarFio();
}
function vista() { raiz.dataset.vista = S.fio ? 'fio' : S.perfil ? 'voce' : S.canal ? 'conversa' : 'lista'; raiz.dataset.aba = S.perfil ? 'voce' : S.aba; }

// o gesto de voltar do celular fecha a conversa ou o fio, em vez de sair da página
const avancar = () => { if (!largo.matches) history.pushState({ n: 1 }, ''); };
const voltar = () => { if (!largo.matches && history.state?.n) history.back(); else fecharNivel(); };
function fecharNivel() { if (S.fio) S.fio = null; else if (S.canal) S.canal = null; pintarTudo(); }
addEventListener('popstate', () => { if (S.est && (S.fio || S.canal)) fecharNivel(); });
largo.addEventListener('change', () => { if (S.est) carregar().then(pintarTudo).catch(() => {}); });

async function abrirCanal(id) {
  const veio = !S.canal || S.perfil;
  S.canal = id; S.fio = null; S.perfil = false; S.msgs = []; S.temMais = false;
  S.aba = S.est.channels.find((c) => c.id === id)?.kind === 'dm' ? 'diretas' : 'canais';
  if (veio) avancar();
  await tentar(lerMsgs);
  if (S.est) pintarTudo();
}
async function abrirFio(id) {
  const l = await tentar(() => api('GET', `/api/fio?id=${encodeURIComponent(id)}`));
  if (!l) return;
  S.fio = id; S.fioMsgs = l; avancar(); vista(); pintarFio();
  if (!toque.matches) col.fio.querySelector('textarea')?.focus();
}
async function conversarCom(id) {
  const r = await tentar(() => api('POST', '/api/direta', { membro: id }));
  if (!r) return;
  await tentar(async () => { S.est = await api('GET', '/api/estado'); });
  abrirCanal(r.canal);
}

// ---------------------------------------------------------------- coluna das conversas
function pintarLista() {
  const { canais, dms } = separarCanais(S.est.channels);
  const item = (c) => h('button', { class: 'item' + (c.unread ? ' novo' : ''), 'aria-current': c.id === S.canal && !S.perfil ? 'page' : null, onclick: () => abrirCanal(c.id) },
    c.kind === 'dm' ? avatar(daDireta(c), 'p') : ico(c.kind === 'private' ? 'privado' : 'canal'),
    h('span', { class: 'nome', text: titulo(c) }), c.unread ? h('span', { class: 'qtd', text: c.unread > 99 ? '99+' : String(c.unread), 'aria-label': `${c.unread} não lidas` }) : null);
  const topo = col.lista.scrollTop;
  col.lista.replaceChildren(
    h('header', { class: 'cab' }, quadro(S.est.server.name, S.est.server), h('div', { class: 'tit' }, h('h1', { text: S.est.server.name }), h('span', { text: `${membros().length} ${membros().length === 1 ? 'pessoa' : 'pessoas'}` }))),
    h('section', { class: 'g-canais' }, h('div', { class: 'grupo' }, h('h2', { text: 'Canais' })), canais.map(item)),
    h('section', { class: 'g-diretas' }, h('div', { class: 'grupo' }, h('h2', { text: 'Mensagens diretas' }), h('button', { class: 'icb', 'aria-label': 'Nova mensagem direta', onclick: novaDireta }, ico('mais'))),
      dms.map(item), dms.length ? null : h('p', { class: 'nota', text: 'Nenhuma conversa direta ainda.' })),
    h('button', { class: 'item eu', 'aria-current': S.perfil ? 'page' : null, onclick: abrirPerfil }, avatar(S.est.eu, 'p'), h('span', { class: 'nome', text: S.est.eu.name })));
  col.lista.scrollTop = topo;
}
function pintarAbas() {
  const n = (f) => S.est.channels.filter((c) => !c.archived && f(c)).reduce((t, c) => t + c.unread, 0);
  const aba = (id, i, t, q) => h('button', { 'aria-current': (S.perfil ? 'voce' : S.aba) === id ? 'page' : null, onclick: () => { if (id === 'voce') abrirPerfil(); else { S.perfil = false; S.aba = id; S.canal = null; pintarTudo(); } } },
    h('span', { class: 'aba-ico' }, ico(i), q ? h('i', { 'aria-label': `${q} não lidas` }) : null), h('span', { text: t }));
  col.abas.replaceChildren(aba('canais', 'canal', 'Canais', n((c) => c.kind !== 'dm')), aba('diretas', 'diretas', 'Diretas', n((c) => c.kind === 'dm')), aba('voce', 'voce', 'Você', 0));
}
function novaDireta() {
  const outros = membros().filter((m) => !m.me);
  const d = folha('Nova mensagem direta', outros.length
    ? h('div', { class: 'opcoes' }, outros.map((m) => h('button', { onclick: () => { d.close(); conversarCom(m.id); } }, avatar(m, 'p'), h('span', { class: 'nome', text: m.name }), m.role ? h('span', { class: 'dim', text: m.role }) : null)))
    : h('p', { class: 'nota', text: 'Por enquanto só você está neste servidor.' }));
}
function cartaoPessoa(id) {
  const m = membro(id); if (!m) return;
  if (m.me) { abrirPerfil(); return; }
  const d = folha(m.name,
    h('div', { class: 'rosto' }, avatar(m, 'g'), h('div', {}, m.role ? h('strong', { text: m.role }) : null, m.status ? h('span', { class: 'dim', text: m.status }) : null, !m.role && !m.status ? h('span', { class: 'dim', text: `Em ${S.est.server.name}` }) : null)),
    m.email || m.phone ? h('div', { class: 'opcoes' }, m.email ? h('a', { href: `mailto:${encodeURI(m.email)}` }, h('span', { class: 'dim', text: 'E-mail' }), h('span', { class: 'nome', text: m.email })) : null,
      m.phone ? h('a', { href: `tel:${m.phone}` }, h('span', { class: 'dim', text: 'Telefone' }), h('span', { class: 'nome', text: m.phone })) : null) : null,
    h('button', { class: 'primario', text: 'Mensagem', onclick: () => { d.close(); conversarCom(id); } }));
}

// ---------------------------------------------------------------- mensagens
function corpoMsg(m) {
  const n = h('div', { class: 'texto' });
  if (m.deleted) { n.append(h('span', { class: 'dim', text: 'Mensagem apagada.' })); return n; }
  n.innerHTML = mencoesHtml(renderMarkdown(m.text), membros(), S.est.eu.id); // os dois escapam o texto antes
  for (const a of n.querySelectorAll('a')) { if (/^https?:\/\//.test(a.getAttribute('href') || '')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; } else a.replaceWith(a.textContent); }
  return n;
}
function mensagem(m, { compacta = false, noFio = false } = {}) {
  const p = membro(m.author) || { name: m.author_name };
  return h('li', { class: 'msg' + (compacta ? ' compacta' : ''), 'data-id': m.id },
    compacta ? h('span', { class: 'quando', text: hora(m.ts) }) : h('button', { class: 'av-b', 'aria-label': `Perfil de ${p.name}`, onclick: () => cartaoPessoa(m.author) }, avatar(p)),
    h('div', { class: 'miolo' },
      compacta ? null : h('div', { class: 'cab-msg' }, h('strong', { text: p.name }), h('time', { datetime: new Date(m.ts).toISOString(), text: hora(m.ts) + (m.edited ? ' (editada)' : '') })),
      corpoMsg(m),
      m.reactions.length ? h('div', { class: 'reacoes' }, m.reactions.map((r) => h('button', { 'aria-pressed': String(r.mine), 'aria-label': `${r.emoji}, ${r.count}`, onclick: () => reagir(m.id, r.emoji), text: `${r.emoji} ${r.count}` }))) : null,
      !noFio && m.replies ? h('button', { class: 'link', onclick: () => abrirFio(m.id), text: resumoFio(m) }) : null),
    m.deleted ? null : h('button', { class: 'icb acoes', 'aria-label': 'Ações da mensagem', onclick: () => acoesMsg(m, noFio) }, ico('pontos')));
}
function acoesMsg(m, noFio) {
  const op = (t, f, classe = '') => h('button', { class: classe, onclick: () => { d.close(); f(); } }, h('span', { class: 'nome', text: t }));
  const d = folha('Mensagem',
    h('div', { class: 'emojis', role: 'group', 'aria-label': 'Reagir' }, EMOJIS.map((e) => h('button', { 'aria-label': `Reagir com ${e}`, text: e, onclick: () => { d.close(); reagir(m.id, e); } }))),
    h('div', { class: 'opcoes' }, noFio ? null : op('Responder no fio', () => abrirFio(m.id)),
      m.mine ? op('Editar', () => editar(m)) : null, m.mine ? op('Apagar…', () => apagar(m), 'perigo') : null));
}
async function depois(f) { const r = await tentar(f); if (r === undefined) return; await tentar(carregar); if (S.est) atualizar(); }
const reagir = (id, emoji) => depois(() => api('POST', '/api/reagir', { id, emoji }));
function editar(m) {
  const t = h('textarea', { rows: '4', 'aria-label': 'Editar mensagem', maxlength: '40000' }); t.value = paraEdicao(m.text, membros());
  const d = folha('Editar mensagem', t, h('button', { class: 'primario', text: 'Salvar', onclick: () => { const v = paraEnvio(t.value, membros()).trim(); if (!v) return; d.close(); depois(() => api('POST', '/api/editar', { id: m.id, texto: v })); } }));
  t.focus();
}
function apagar(m) {
  const d = folha('Apagar esta mensagem?', h('p', { text: 'Ela some para todos neste servidor e não dá para desfazer.' }),
    h('div', { class: 'par' }, h('button', { text: 'Cancelar', onclick: () => d.close() }), h('button', { class: 'perigo', text: 'Apagar', onclick: () => { d.close(); if (S.fio === m.id) S.fio = null; depois(() => api('POST', '/api/apagar', { id: m.id })); } })));
}
const linhas = (l, o = {}) => agrupar(l).map((x) => (x.tipo === 'dia' ? h('li', { class: 'dia', text: x.rotulo }) : mensagem(x.m, { compacta: x.compacta, ...o })));
/** Troca as mensagens sem perder o lugar: quem está no fim continua no fim. */
function trocar(ol, nos, fim) {
  const noFim = fim || ol.scrollHeight - ol.scrollTop - ol.clientHeight < 90, topo = ol.scrollTop;
  ol.replaceChildren(...nos);
  ol.scrollTop = noFim ? ol.scrollHeight : topo;
}
function pintarMsgs(fim = false) {
  const ol = col.conversa.querySelector('.msgs'), c = canalAtual(); if (!ol || !c) return;
  trocar(ol, S.msgs.length ? [S.temMais ? h('li', { class: 'mais' }, h('button', { class: 'link', text: 'Mensagens anteriores', onclick: anteriores })) : null, ...linhas(S.msgs)].filter(Boolean)
    : [h('li', { class: 'parada' }, h('strong', { text: c.kind === 'dm' ? titulo(c) : `#${c.name}` }), h('span', { text: 'Nenhuma mensagem ainda. Escreva a primeira.' }))], fim);
}
async function anteriores() {
  const l = await tentar(() => api('GET', `/api/mensagens?canal=${encodeURIComponent(S.canal)}&antes=${S.msgs[0].ts}`));
  if (!l) return;
  S.temMais = l.length >= 60; S.msgs = [...l, ...S.msgs];
  const ol = col.conversa.querySelector('.msgs'), alt = ol.scrollHeight;
  pintarMsgs(); ol.scrollTop = ol.scrollHeight - alt;
}
function pintarConversa() {
  const c = canalAtual();
  col.conversa.dataset.canal = S.canal || '';
  if (!c) { col.conversa.replaceChildren(h('p', { class: 'parada', text: 'Escolha uma conversa.' })); return; }
  col.conversa.setAttribute('aria-label', `Conversa em ${titulo(c)}`);
  col.conversa.replaceChildren(
    h('header', { class: 'cab' }, h('button', { class: 'icb so-cel', 'aria-label': 'Voltar', onclick: voltar }, ico('voltar')), c.kind === 'dm' ? avatar(daDireta(c), 'p') : null,
      h('div', { class: 'tit' }, h('h2', { text: c.kind === 'dm' ? titulo(c) : `#${c.name}` }), c.topic ? h('span', { text: c.topic }) : null)),
    h('ol', { class: 'msgs', 'aria-live': 'polite' }),
    c.archived ? h('p', { class: 'nota', text: 'Este canal está arquivado: só leitura.' }) : campo(c.id, null, `Mensagem para ${c.kind === 'dm' ? titulo(c) : '#' + c.name}`));
  pintarMsgs(true);
}
function pintarFio() {
  col.fio.dataset.fio = S.fio || '';
  if (!S.fio) { col.fio.replaceChildren(); return; }
  col.fio.replaceChildren(
    h('header', { class: 'cab' }, h('button', { class: 'icb so-cel', 'aria-label': 'Voltar', onclick: voltar }, ico('voltar')), h('div', { class: 'tit' }, h('h2', { text: 'Fio' })),
      h('button', { class: 'icb so-larga', 'aria-label': 'Fechar o fio', onclick: voltar }, ico('fechar'))),
    h('ol', { class: 'msgs', 'aria-live': 'polite' }), campo(S.canal, S.fio, 'Responder…'));
  pintarFioMsgs(true);
}
function pintarFioMsgs(fim = false) {
  const [pai, ...resp] = S.fioMsgs; const ol = col.fio.querySelector('.msgs'); if (!pai || !ol) return;
  trocar(ol, [mensagem(pai, { noFio: true }), h('li', { class: 'dia', text: resp.length ? `${resp.length} ${resp.length === 1 ? 'resposta' : 'respostas'}` : 'Nenhuma resposta ainda' }), ...linhas(resp, { noFio: true }).filter((n) => !n.classList.contains('dia'))], fim);
}

/** Campo de mensagem: os mesmos ícones de formatação do app. No toque, Enter quebra linha e o botão envia. */
function campo(canal, pai, dica) {
  const chave = pai || canal;
  const t = h('textarea', { rows: '1', placeholder: dica, 'aria-label': dica, maxlength: '40000' }); t.value = S.rascunho[chave] || '';
  const sug = h('div', { class: 'sugestoes', role: 'listbox', 'aria-label': 'Mencionar', hidden: true });
  const ajustar = () => { t.style.height = 'auto'; t.style.height = `${Math.min(t.scrollHeight, innerHeight * 0.3)}px`; b.disabled = !t.value.trim(); };
  const mudou = () => { S.rascunho[chave] = t.value; ajustar(); };
  const sugerir = () => {
    const s = sugestoes(t.value, t.selectionStart, membros()); sug.hidden = !s; if (!s) return;
    sug.replaceChildren(...s.lista.map((p) => h('button', { type: 'button', role: 'option', onpointerdown: (e) => e.preventDefault(), onclick: () => {
      const fim = t.selectionStart; t.value = `${t.value.slice(0, s.inicio)}@${p.name} ${t.value.slice(fim)}`; const i = s.inicio + p.name.length + 2; t.focus(); t.setSelectionRange(i, i); sug.hidden = true; mudou();
    } }, avatar(p, 'p'), h('span', { class: 'nome', text: p.name }))));
  };
  const enviar = async () => {
    const texto = paraEnvio(t.value, membros()).trim(); if (!texto || b.disabled) return;
    b.disabled = true;
    const r = await tentar(() => api('POST', '/api/enviar', { canal, texto, pai }));
    if (!r) { b.disabled = false; return; }
    t.value = ''; delete S.rascunho[chave]; ajustar(); sug.hidden = true;
    await tentar(carregar);
    if (S.est) { atualizar(); if (pai) pintarFioMsgs(true); else pintarMsgs(true); t.focus(); }
  };
  const b = h('button', { class: 'enviar', type: 'submit', 'aria-label': 'Enviar' }, ico('enviar'));
  const aplicar = (tipo) => { const r = formatar(t.value, t.selectionStart, t.selectionEnd, tipo); t.value = r.texto; t.focus(); t.setSelectionRange(r.ini, r.fim); mudou(); };
  t.addEventListener('input', () => { mudou(); sugerir(); });
  t.addEventListener('keydown', (e) => {
    if (!sug.hidden && (e.key === 'Enter' || e.key === 'Tab')) { e.preventDefault(); sug.querySelector('button').click(); return; }
    if (!sug.hidden && e.key === 'Escape') { sug.hidden = true; return; }
    const atalho = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && { b: 'negrito', i: 'italico', e: 'codigo' }[e.key.toLowerCase()];
    if (atalho) { e.preventDefault(); aplicar(atalho); return; }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !toque.matches) { e.preventDefault(); enviar(); }
  });
  requestAnimationFrame(ajustar);
  return h('form', { class: 'campo', onsubmit: (e) => { e.preventDefault(); enviar(); } }, sug, t,
    h('div', { class: 'campo-pe' }, h('div', { class: 'formatos', role: 'toolbar', 'aria-label': 'Formatação' }, FORMATOS.map(([tipo, nome, , d]) => h('button', { type: 'button', class: 'icb', 'aria-label': nome, title: nome, onpointerdown: (e) => e.preventDefault(), onclick: () => aplicar(tipo) }, ico(d)))), b));
}

// ---------------------------------------------------------------- Você
function abrirPerfil() { if (S.perfil) return; S.perfil = true; S.fio = null; S.canal = null; pintarTudo(); }
function telaPerfil() {
  const eu = S.est.eu, e = (k, a) => { const i = h('input', { id: `p-${k}`, ...a }); i.value = eu[k] || ''; return i; };
  const nome = e('name', { maxlength: '40', autocomplete: 'name', required: true }), cargo = e('role', { maxlength: '60', placeholder: 'Opcional: Design, Vendas…' }), status = e('status', { maxlength: '80', placeholder: 'Opcional: em reunião até 15 h' });
  const email = e('email', { type: 'email', autocomplete: 'email', placeholder: 'Opcional' }), fone = e('phone', { type: 'tel', autocomplete: 'tel', placeholder: 'Opcional: com DDD' });
  const av = escolhaAvatar(eu.avatar, null, () => nome.value);
  const rot = (t, i) => h('div', { class: 'linha' }, h('label', { class: 'rot', for: i.id, text: t }), i);
  const b = h('button', { class: 'primario', type: 'submit', text: 'Salvar' });
  col.conversa.dataset.canal = 'voce'; col.conversa.setAttribute('aria-label', 'Meu perfil');
  col.conversa.replaceChildren(h('header', { class: 'cab' }, h('div', { class: 'tit' }, h('h2', { text: 'Meu perfil' }))),
    h('div', { class: 'rolavel' }, h('form', { class: 'perfil', onsubmit: async (ev) => {
      ev.preventDefault(); b.disabled = true;
      const r = await tentar(() => api('POST', '/api/perfil', { nome: nome.value, avatar: av.valor(), color: eu.color, role: cargo.value, status: status.value, email: email.value, phone: fone.value }));
      b.disabled = false;
      if (r) { await tentar(carregar); if (S.est) pintarTudo(); aviso('Perfil salvo.'); }
    } }, av.no, rot('Nome', nome), rot('Cargo', cargo), rot('Status', status), rot('E-mail', email), rot('Telefone', fone),
    h('p', { class: 'nota', text: 'O que você preencher aparece para todo o servidor. E-mail e telefone são opcionais.' }), b,
    h('button', { type: 'button', text: 'Sair deste aparelho…', onclick: sair }), h('p', { class: 'nota', text: NOTA_REDE }))));
}
function sair() {
  const d = folha('Sair deste aparelho?', h('p', { text: 'Suas mensagens continuam no servidor. Para voltar como a mesma pessoa, peça um link de retorno a quem hospeda.' }),
    h('div', { class: 'par' }, h('button', { text: 'Cancelar', onclick: () => d.close() }), h('button', { class: 'perigo', text: 'Sair', onclick: async () => { d.close(); try { await api('POST', '/api/sair'); } catch { /* já saiu */ } sairLocal(); } })));
}

// ---------------------------------------------------------------- vida da página
let espera = 0;
/** Espera longa: o servidor responde quando algo muda (ou em ~25 s). Um laço só por vez. */
async function esperar() {
  const minha = ++espera;
  while (S.vivo && token && minha === espera) {
    try {
      const r = await api('GET', `/api/esperar?marca=${S.marca}`);
      if (minha !== espera) return;
      semRede(false);
      if (r.marca !== S.marca) { await carregar(); atualizar(); }
    } catch { if (!token) return; semRede(true); await new Promise((ok) => setTimeout(ok, 4000)); }
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.est && token) carregar().then(() => { semRede(false); atualizar(); }).catch(() => semRede(true)); });
// com o teclado do celular aberto, a tela é só a parte visível
const ajustarAltura = () => document.documentElement.style.setProperty('--alt', `${Math.round(visualViewport.height)}px`);
if (window.visualViewport) { visualViewport.addEventListener('resize', ajustarAltura); ajustarAltura(); }

async function iniciar() {
  S.vivo = true;
  try { await carregar(); montar(); pintarTudo(); esperar(); } catch (e) {
    if (token) cartao(h('h1', { text: 'Arauto' }), h('p', { class: 'erro', role: 'alert', text: e instanceof TypeError ? 'Sem conexão com o computador que hospeda o servidor.' : e.message }),
      h('p', { text: 'Confira se o Excalibur está aberto nele e se este aparelho está no mesmo Wi‑Fi.' }), h('button', { class: 'primario', text: 'Tentar de novo', onclick: iniciar }));
  }
}
if (token && !segredo()) iniciar(); else telaEntrada();
