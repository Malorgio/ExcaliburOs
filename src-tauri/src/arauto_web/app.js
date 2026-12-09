// Arauto pelo navegador: servido pelo Excalibur de quem convidou, na rede local (arauto_web.rs). Sem bibliotecas.
// Todo texto vindo do servidor entra como textContent, nunca como HTML.
'use strict';
(function () {
  const app = document.getElementById('app');
  const TOKEN = 'arauto.token';
  let token = null, estado = null, canal = null, msgs = [], marca = -1, vivo = true, gaveta = false;
  try { token = localStorage.getItem(TOKEN); } catch (e) { /* navegação privada: entra de novo a cada visita */ }

  const h = (tag, attrs, ...filhos) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const f of filhos.flat()) if (f != null) n.append(f);
    return n;
  };
  const limpar = (n) => { while (n.firstChild) n.firstChild.remove(); return n; };

  async function api(metodo, caminho, corpo) {
    const r = await fetch(caminho, { method: metodo, headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { 'X-Arauto': token } : {}), body: corpo ? JSON.stringify(corpo) : undefined, cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { sairLocal(); throw new Error(j.erro || 'Acesso expirado.'); }
    if (!r.ok) throw new Error(j.erro || 'Algo deu errado (' + r.status + ').');
    return j;
  }
  function sairLocal() { token = null; try { localStorage.removeItem(TOKEN); } catch (e) { /* ok */ } vivo = false; telaConvite(); }

  // ---------- entrar pelo convite (o segredo vem no fragmento da URL: não vai em cabeçalho nem em log)
  function segredo() { const m = /(?:^#|&)c=([A-Za-z0-9_-]+)/.exec(location.hash); return m ? m[1] : ''; }
  function telaConvite(msg) {
    const c = segredo();
    limpar(app).append(h('main', { class: 'cartao' },
      h('h1', { text: 'Arauto' }),
      c ? h('p', { text: 'Você foi convidado para um servidor do Arauto. Escreva como quer aparecer para a equipe.' })
        : h('p', { text: 'Para entrar, abra o convite (QR ou link) que alguém do servidor gerou no Arauto: Convidar pessoas.' }),
      msg ? h('p', { class: 'erro', role: 'alert', text: msg }) : null,
      c ? h('form', { onsubmit: entrar },
        h('label', { for: 'nome', text: 'Seu nome' }),
        h('input', { id: 'nome', name: 'nome', autocomplete: 'name', maxlength: '40', required: true, autofocus: true }),
        h('button', { type: 'submit', text: 'Entrar no servidor' })) : null,
      h('p', { class: 'nota', text: 'Esta página vem do computador de quem convidou, na sua rede local. A conexão do navegador não é cifrada: use só em redes de confiança.' })));
  }
  async function entrar(e) {
    e.preventDefault();
    const nome = e.target.nome.value.trim(), b = e.target.querySelector('button');
    b.disabled = true; b.textContent = 'Entrando…';
    try {
      const r = await api('POST', '/api/entrar', { c: segredo(), nome });
      token = r.token;
      try { localStorage.setItem(TOKEN, token); } catch (er) { /* só nesta visita */ }
      history.replaceState(null, '', '/');
      vivo = true; iniciar();
    } catch (er) { telaConvite(er.message); }
  }

  // ---------- conversa
  const hora = (ts) => new Date(ts).toLocaleString('pt-BR', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
  const nomeCanal = (c) => (c.kind === 'dm' ? (estado.members.filter((m) => c.members.includes(m.id) && !m.me).map((m) => m.name).join(', ') || 'Mensagem direta') : '# ' + c.name);

  function pintar() {
    if (!estado) return;
    const atual = estado.channels.find((c) => c.id === canal);
    const lista = h('nav', { class: 'canais' + (gaveta ? ' aberta' : ''), 'aria-label': 'Canais' },
      h('div', { class: 'srv' }, h('strong', { text: estado.server.name }), h('span', { class: 'eu', text: estado.eu.name })),
      h('ul', {}, estado.channels.filter((c) => !c.archived).map((c) => h('li', {},
        h('button', { class: 'canal' + (c.id === canal ? ' on' : '') + (c.unread ? ' novo' : ''), 'aria-current': c.id === canal ? 'page' : null, onclick: () => abrir(c.id) },
          h('span', { text: nomeCanal(c) }), c.unread ? h('span', { class: 'badge', text: String(c.unread) }) : null)))),
      h('button', { class: 'sair', onclick: async () => { try { await api('POST', '/api/sair'); } catch (e) { /* já saiu */ } sairLocal(); }, text: 'Sair deste aparelho' }));
    const corpo = h('section', { class: 'conversa', 'aria-label': atual ? nomeCanal(atual) : 'Conversa' },
      h('header', {}, h('button', { class: 'menu', 'aria-label': 'Canais', onclick: () => { gaveta = !gaveta; pintar(); }, text: '☰' }),
        h('div', { class: 'tit' }, h('strong', { text: atual ? nomeCanal(atual) : '' }), atual && atual.topic ? h('span', { text: atual.topic }) : null)),
      h('ol', { class: 'msgs', id: 'msgs' }, msgs.map((m) => h('li', { class: 'msg' + (m.mine ? ' minha' : '') },
        h('div', { class: 'cab' }, h('strong', { text: m.author_name }), h('time', { text: hora(m.ts) + (m.edited ? ' (editada)' : '') })),
        h('p', { class: m.deleted ? 'apagada' : '', text: m.deleted ? 'mensagem apagada' : m.text }),
        m.replies ? h('span', { class: 'resp', text: m.replies + (m.replies === 1 ? ' resposta' : ' respostas') + ' (veja no Arauto do computador)' }) : null,
        h('div', { class: 'reacoes' }, m.reactions.map((r) => h('button', { class: 'reacao' + (r.mine ? ' on' : ''), 'aria-pressed': String(r.mine), onclick: () => reagir(m.id, r.emoji), text: r.emoji + ' ' + r.count })),
          m.deleted ? null : h('button', { class: 'reacao mais', 'aria-label': 'Reagir com 👍', onclick: () => reagir(m.id, '👍'), text: '👍+' }))))),
      atual && !atual.archived ? h('form', { class: 'escrever', onsubmit: enviar },
        h('textarea', { name: 't', rows: '1', placeholder: 'Mensagem para ' + nomeCanal(atual), 'aria-label': 'Mensagem', maxlength: '4000', onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.target.form.requestSubmit(); } } }),
        h('button', { type: 'submit', text: 'Enviar' })) : h('p', { class: 'nota', text: 'Canal arquivado.' }));
    limpar(app).append(h('div', { class: 'tela' }, lista, corpo));
    const ol = document.getElementById('msgs'); if (ol) ol.scrollTop = ol.scrollHeight;
  }

  async function carregar() {
    estado = await api('GET', '/api/estado');
    marca = estado.marca;
    if (!canal || !estado.channels.some((c) => c.id === canal)) canal = (estado.channels.find((c) => c.kind === 'public' && !c.archived) || estado.channels[0] || {}).id || null;
    msgs = canal ? (await api('GET', '/api/mensagens?canal=' + encodeURIComponent(canal))).slice().sort((a, b) => a.ts - b.ts) : [];
    pintar();
  }
  async function abrir(id) { canal = id; gaveta = false; await carregar().catch(erroTela); }
  async function enviar(e) {
    e.preventDefault();
    const t = e.target.t.value.trim(); if (!t) return;
    e.target.t.value = '';
    try { await api('POST', '/api/enviar', { canal, texto: t }); await carregar(); } catch (er) { e.target.t.value = t; alert(er.message); }
  }
  async function reagir(id, emoji) { try { await api('POST', '/api/reagir', { id, emoji }); await carregar(); } catch (er) { alert(er.message); } }
  function erroTela(e) { if (token) limpar(app).append(h('main', { class: 'cartao' }, h('h1', { text: 'Arauto' }), h('p', { class: 'erro', text: e.message }), h('p', { text: 'Confira se o Arauto está aberto no computador de quem convidou e se você está na mesma rede.' }), h('button', { onclick: () => iniciar(), text: 'Tentar de novo' }))); }

  // espera longa: o servidor responde quando algo muda (ou em ~25 s)
  async function esperar() {
    while (vivo && token) {
      try {
        const r = await api('GET', '/api/esperar?marca=' + marca);
        if (r.marca !== marca) await carregar();
      } catch (e) { if (!token) return; await new Promise((ok) => setTimeout(ok, 4000)); }
    }
  }
  async function iniciar() { try { await carregar(); esperar(); } catch (e) { erroTela(e); } }

  if (token) iniciar(); else telaConvite();
})();
