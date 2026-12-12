// Avalon: navegador + tela inicial. Sem aba ativa mostra a Avalon (busca, recentes); abas, barra unificada,
// favoritos, histórico, downloads, permissões por site, Modo Limpo, Tor e envio à Nova.
// Barra no padrão dos navegadores (decisão #51): Voltar · Avançar · Recarregar · [cadeado/Tor | endereço | ☆] ·
// Downloads · ⋯ (o resto fica no menu). Ícones SVG de traço, grade 24 (sem caracteres Unicode).
// As abas são WebViews nativos posicionados sobre a área de conteúdo desta janela.
import { invoke, listen } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, ask } from '../util.js';
import { caminho } from '../icons.js';
import * as wm from '../windows/wm.js';
import { popMenu } from '../desktop/menu.js';
import { destravarCofre, bloqueado } from '../cofre-ui.js';
import { APPS } from '../windows/registry.js';

let inst = null;

export async function mount(root, ctx) {
  const S = { snap: { tabs: [], active: null, tor: false, clean: false }, home: null, raf: 0, last: '' };
  const call = (cmd, args) => invoke(cmd, args).catch((e) => { toast(errMsg(e), true); throw e; });
  const active = () => S.snap.tabs.find((t) => t.id === S.snap.active);

  const tabsBox = el('div', { class: 'tabs', role: 'tablist' });
  const url = el('input', { type: 'text', spellcheck: 'false', placeholder: 'Pesquisar ou digitar endereço', title: 'Endereço (⌘L) — pesquisa no DuckDuckGo', 'aria-label': 'Endereço' });
  const content = el('div', { class: 'bw-content' });
  const idle = el('div', { class: 'bw-idle' });
  // ícones de traço (grade 24) — SVG estático deste arquivo
  const IC = {
    // os comuns vêm do conjunto do sistema (icons.js), para o mesmo traço da Dock e dos outros apps (decisão #140)
    voltar: caminho('back'), avancar: caminho('forward'), recarregar: caminho('refresh'), estrela: caminho('star'),
    baixar: caminho('download'), mais: caminho('more'), nova: caminho('plus'), cadeado: '<rect x="5.5" y="10.5" width="13" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
    aberto: '<rect x="5.5" y="10.5" width="13" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 6.6-1.6"/><path d="M12 14v2.5"/>',
    tor: '<path d="M12 3.5l7.5 3v5.5c0 4.7-3.2 7.6-7.5 8.5-4.3-.9-7.5-3.8-7.5-8.5V6.5z"/><path d="M9 12l2 2 4-4.5"/>',
    fechar: caminho('close'),
    chave: '<circle cx="8" cy="15" r="3.5"/><path d="M10.5 12.5L19 4M16 7l2 2M13.5 9.5l1.5 1.5"/>',
    inicio: APPS.browser.icon, // o triângulo da Avalon, o mesmo da Dock
  };
  const svg = (k, cheio = false) => { const n = el('span', { class: 'bw-ic', 'aria-hidden': 'true' }); n.innerHTML = `<svg viewBox="0 0 24 24"${cheio ? ' class="cheio"' : ''}>${IC[k]}</svg>`; return n; };
  const btn = (icone, title, fn, cls = '') => el('button', { class: 'ib ' + cls, title, 'aria-label': title, onclick: fn }, svg(icone));
  const bBack = btn('voltar', 'Voltar (⌘[)', () => hist('back')), bFwd = btn('avancar', 'Avançar (⌘])', () => hist('forward')), bRel = btn('recarregar', 'Recarregar (⌘R)', () => hist('reload'));
  const bStar = el('button', { class: 'bw-star', title: 'Adicionar aos favoritos', 'aria-label': 'Adicionar aos favoritos', 'aria-pressed': 'false', onclick: () => toggleBookmark() }, svg('estrela'));
  const bChave = el('button', { class: 'bw-star bw-chave', type: 'button', title: 'Senhas do Cofre', 'aria-label': 'Senhas do Cofre', hidden: true, onclick: () => menuCofre() }, svg('chave'));
  const seguro = el('span', { class: 'bw-seguro', 'aria-live': 'polite' });
  const bDl = btn('baixar', 'Downloads', (e) => downloadsMenu(e), 'bw-dl');
  const dlBadge = el('span', { class: 'dl-badge', hidden: true });
  bDl.append(dlBadge);
  const bMore = btn('mais', 'Mais opções', (e) => moreMenu(e));
  const form = el('form', { class: 'bw-end', onsubmit: (e) => { e.preventDefault(); go(url.value); url.blur(); } }, seguro, url, bChave, bStar);
  // Pedido de câmera/microfone de um site (ver src-tauri/src/permissions.rs). Fica fora da área da
  // página nativa, que cobriria qualquer coisa desenhada dentro de `content`.
  const permBar = el('div', { class: 'perm-bar', role: 'alert', hidden: true });
  // estado do preenchimento pelo Cofre (fica aqui em cima porque a primeira lista de abas já passa por ele)
  let cofre = null; // { tab, url, dados }
  let proposta = null; // { tab, site, usuario, atualizar }
  let dispensada = ''; // site em que a pessoa fechou a oferta
  const cofreBar = el('div', { class: 'perm-bar cofre-bar', role: 'status', hidden: true });

  // Cromo em duas linhas, igual na janela normal e na maximizada (decisão #179; substitui a linha compacta das #117 e #133):
  //   faixa de abas:  [⌂ Início] [aba] [aba] … [+]
  //   navegação:      ← → ⟳  ·  [🔒 endereço ☆] no centro exato da janela  ·  ⬇ ⋯
  // A aba ativa tem a cor da barra de navegação e se encaixa nela; o Início da Avalon é uma aba fixa só com o ícone.
  const bNova = btn('nova', 'Nova aba (⌘T)', () => newTab(), 'bw-nova');
  const bInicio = el('button', { class: 'bw-inicio', role: 'tab', title: 'Início da Avalon', 'aria-label': 'Início da Avalon', onclick: () => (S.snap.active ? call('tab_home').catch(() => {}) : null) } /* já no Início: nada a fazer */, svg('inicio'));
  const linhaAbas = el('div', { class: 'bw-tabs', role: 'toolbar', 'aria-label': 'Abas' }, bInicio, tabsBox, bNova);
  const gNav = el('div', { class: 'bw-grupo' }, bBack, bFwd, bRel), gUtil = el('div', { class: 'bw-grupo' }, bDl, bMore);
  const linhaTool = el('div', { class: 'bw-tool', role: 'toolbar', 'aria-label': 'Navegação' }, gNav, form, gUtil);
  root.append(el('div', { class: 'bw' }, linhaAbas, linhaTool, permBar, cofreBar, content));
  content.append(idle);
  url.addEventListener('focus', () => url.select());
  url.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); url.blur(); } });
  url.addEventListener('blur', () => renderChrome());
  const focarEndereco = () => { url.focus(); url.select(); };

  // ---------- ações
  async function go(input) {
    if (!input?.trim()) return;
    const t = active();
    if (t) await call('tab_navigate', { id: t.id, input }); else await call('tab_new', { url: input });
  }
  // sem endereço = volta para a tela inicial da Avalon (a busca de lá cria a aba)
  const newTab = (u) => (u ? call('tab_new', { url: u }) : call('tab_home').then(() => setTimeout(() => S.home?.root.querySelector('.search input')?.focus(), 150)));
  const hist = (action) => { const t = active(); if (t && !t.hibernated) call('tab_history', { id: t.id, action }).catch(() => {}); };
  async function toggleBookmark() {
    const t = active(); if (!t) return;
    const on = await call('bookmark_toggle', { url: t.url, title: t.title });
    pintarEstrela(on); toast(on ? 'Adicionado aos favoritos' : 'Removido dos favoritos');
  }
  async function toggleTor() {
    toast(S.snap.tor ? 'Desligando Tor…' : 'Iniciando Tor (abas serão recarregadas)…');
    try {
      const on = await invoke('toggle_tor', { enable: !S.snap.tor });
      if (on) {
        const v = await invoke('tor_verify');
        if (v.routed_through_tor === true) toast('Tor verificado: tráfego saindo pela rede Tor.');
        else toast('Tor ligado, mas NÃO verificado como Tor. ' + v.note, true);
      } else toast('Tor desligado: rede direta.');
    } catch (e) { toast(errMsg(e), true); }
  }
  async function sendToAi() {
    const t = active(); if (!t) return toast('Nenhuma página aberta.', true);
    const un = await listen('page-text', (e) => {
      if (e.payload.tab !== t.id) return;
      un();
      wm.open('ai', { payload: { context: { label: 'Página: ' + t.title, text: e.payload.text } } });
    });
    setTimeout(un, 8000);
    call('request_page_text', { id: t.id }).catch(() => un());
  }
  // Mosaico: escolhe a coleção e liga o modo "clique numa imagem para fixar" na aba (ver src-tauri/src/mosaico.rs)
  const pintarEstrela = (on) => { bStar.classList.toggle('on', on); bStar.setAttribute('aria-pressed', String(on)); bStar.title = on ? 'Remover dos favoritos' : 'Adicionar aos favoritos'; bStar.setAttribute('aria-label', bStar.title); };
  async function pinMenu(r) {
    const t = active();
    if (!t || t.hibernated) return toast('Abra uma página primeiro.', true);
    const cols = await invoke('mosaic_collections').catch(() => []);
    const start = (collection) => call('mosaic_pick_mode', { tab: t.id, collection }).then(() => toast('Clique nas imagens da página para fixar. Concluir (ou Esc) encerra.')).catch(() => {});
    popMenu(r.left - 120, r.bottom + 2, [
      { label: 'Fixar imagens em…', disabled: true },
      ...cols.map((c) => ({ label: `${c.name}  (${c.count})`, action: () => start(c.id) })),
      'sep',
      { label: 'Nova coleção…', action: async () => { const n = await ask('Nome da coleção'); if (n?.trim()) start(await call('mosaic_collection_save', { id: null, name: n })); } },
      { label: 'Abrir o Mosaico', action: () => wm.open('mosaic') },
    ]);
  }

  async function moreMenu(e) {
    const r = e.currentTarget.getBoundingClientRect();
    const [bm, hs] = await Promise.all([invoke('bookmarks_list').catch(() => []), invoke('history_list', { limit: 12 }).catch(() => [])]);
    const open = (u) => () => newTab(u);
    const pagina = !!active() && !active().hibernated;
    popMenu(r.right - 260, r.bottom + 2, [
      { label: 'Nova aba', kbd: '⌘T', action: () => newTab() },
      'sep',
      { label: 'Favoritos', items: bm.length ? bm.slice(0, 20).map((b) => ({ label: (b.title || b.url).slice(0, 48), action: open(b.url) })) : [{ label: 'Nenhum favorito', disabled: true }] },
      { label: 'Histórico', items: hs.length ? hs.map((h) => ({ label: (h.title || h.url).slice(0, 48), action: open(h.url) })) : [{ label: 'Vazio', disabled: true }] },
      { label: 'Downloads', action: () => downloadsMenu({ currentTarget: bDl }) },
      'sep',
      { label: 'Navegar pelo Tor', checked: S.snap.tor, action: () => toggleTor() },
      { label: 'Modo Limpo (sem feeds e recomendações)', checked: S.snap.clean, action: () => call('toggle_clean_mode', { enable: !S.snap.clean }) },
      { label: 'Leitura em tema escuro', disabled: !pagina, action: () => call('apply_dark_reader', { id: active().id }) },
      'sep',
      { label: 'Fixar imagens no Mosaico…', disabled: !pagina, action: () => pinMenu(r) },
      { label: 'Senhas do Cofre…', disabled: !pagina, action: () => menuCofre() },
      { label: 'Enviar página à Nova', disabled: !pagina, action: sendToAi },
      'sep',
      { label: 'Limpar histórico e sessão…', action: async () => {
        if (!(await confirmBox('Apagar o histórico e recarregar as abas sem cookies? Isso não pode ser desfeito.', { ok: 'Apagar' }))) return;
        await call('privacy_wipe'); toast('Histórico apagado e abas recarregadas sem cookies.');
      } },
    ]);
  }

  // ---------- downloads (vão para ~/Downloads/Excalibur; ver src-tauri/src/downloads.rs)
  let downloads = [];
  const paintDl = () => {
    const n = downloads.filter((d) => d.status === 'baixando').length;
    dlBadge.hidden = !n; dlBadge.textContent = String(n);
    bDl.classList.toggle('on', n > 0);
  };
  function downloadsMenu(e) {
    const r = e.currentTarget.getBoundingClientRect();
    const icon = { baixando: '⤓', 'concluído': '✓', falhou: '✕' };
    const items = downloads.slice(0, 12).map((d) => ({
      label: `${icon[d.status] || ''} ${d.name}${d.status === 'falhou' ? ' (falhou)' : d.status === 'baixando' ? ' (baixando…)' : ''}`.slice(0, 48),
      disabled: d.status !== 'concluído',
      action: () => ctx.openFile(d.path),
    }));
    const folder = downloads[0]?.path.replace(/\/[^/]*$/, '');
    popMenu(r.right - 260, r.bottom + 2, [
      ...(items.length ? items : [{ label: 'Nenhum download ainda', disabled: true }]),
      'sep',
      { label: 'Abrir pasta no Acervo', disabled: !folder, action: () => ctx.openApp('files', { payload: { path: folder } }) },
      { label: 'Limpar lista (os arquivos ficam)', disabled: !downloads.some((d) => d.status !== 'baixando'), action: () => call('downloads_clear') },
    ]);
  }

  // menus da barra superior
  ctx.menus = () => {
    const t = active(), pagina = !!t && !t.hibernated;
    return [
      { label: 'Arquivo', items: [
        { label: 'Nova aba', kbd: '⌘T', action: () => newTab() },
        { label: 'Abrir endereço', kbd: '⌘L', action: focarEndereco },
        'sep',
        { label: 'Fechar aba', kbd: '⌘W', disabled: !t, action: () => call('tab_close', { id: t.id }) },
      ] },
      { label: 'Navegação', items: [
        { label: 'Voltar', kbd: '⌘[', disabled: !pagina, action: () => hist('back') },
        { label: 'Avançar', kbd: '⌘]', disabled: !pagina, action: () => hist('forward') },
        { label: 'Recarregar', kbd: '⌘R', disabled: !pagina, action: () => hist('reload') },
        'sep',
        { label: bStar.classList.contains('on') ? 'Remover dos favoritos' : 'Adicionar aos favoritos', disabled: !t, action: toggleBookmark },
        { label: 'Privacidade', items: [
          { label: 'Navegar pelo Tor', checked: S.snap.tor, action: () => toggleTor() },
          { label: 'Modo Limpo', checked: S.snap.clean, action: () => call('toggle_clean_mode', { enable: !S.snap.clean }) },
          { label: 'Leitura em tema escuro', disabled: !pagina, action: () => call('apply_dark_reader', { id: t.id }) },
          'sep',
          { label: 'Limpar histórico e sessão…', action: async () => {
            if (!(await confirmBox('Apagar o histórico e recarregar as abas sem cookies? Isso não pode ser desfeito.', { ok: 'Apagar' }))) return;
            await call('privacy_wipe'); toast('Histórico apagado e abas recarregadas sem cookies.');
          } },
        ] },
        { label: 'Fixar imagens no Mosaico…', disabled: !pagina, action: () => pinMenu(bMore.getBoundingClientRect()) },
        { label: 'Senhas do Cofre…', disabled: !pagina, action: () => menuCofre() },
        { label: 'Enviar página à Nova', disabled: !pagina, action: sendToAi },
      ] },
    ];
  };

  // ---------- render
  // Aba (decisões #138 e #141): o favicon do próprio site quando ele tem um (lido pela página ao carregar, validado
  // no Rust) — sem favicon, sem ícone: nada de marca inventada. Título da página, ou o domínio sem "www.".
  const hostDe = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const marcaAba = (t) => (/^data:image\/png;base64,/.test(t.icon || '') ? el('img', { class: 'fav', src: t.icon, alt: '', draggable: 'false' }) : null);
  function renderTabs() {
    clear(tabsBox);
    const inicio = !S.snap.active;
    bInicio.classList.toggle('active', inicio); bInicio.setAttribute('aria-selected', String(inicio));
    for (const t of S.snap.tabs) {
      const ativa = t.id === S.snap.active;
      tabsBox.append(el('div', {
        class: 'tab' + (ativa ? ' active' : '') + (t.hibernated ? ' sleep' : ''), role: 'tab', tabindex: '0', 'aria-selected': String(ativa),
        title: t.hibernated ? `${t.url} (hibernada: recarrega ao focar)` : t.url,
        onclick: () => (ativa ? null : call('tab_activate', { id: t.id })),
        onkeydown: (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); e.currentTarget.click(); } },
        onauxclick: (e) => { if (e.button === 1) call('tab_close', { id: t.id }); },
      }, marcaAba(t), el('span', { class: 't', text: t.title || hostDe(t.url) || 'Nova aba' }), el('span', { class: 'x', role: 'button', 'aria-label': 'Fechar aba', title: 'Fechar aba (⌘W)', onclick: (e) => { e.stopPropagation(); call('tab_close', { id: t.id }); } }, svg('fechar'))));
    }
  }

  function renderChrome() {
    const t = active();
    if (document.activeElement !== url) url.value = t ? t.url : '';
    // indicador no campo de endereço: Tor (quando ligado) ou cadeado (HTTPS) / cadeado aberto (HTTP)
    const ta = active(), u = ta?.url || '';
    const k = S.snap.tor ? 'tor' : /^https:/i.test(u) ? 'cadeado' : /^http:/i.test(u) ? 'aberto' : '';
    seguro.replaceChildren(...(k ? [svg(k)] : []));
    seguro.className = 'bw-seguro' + (k ? ' ' + k : '');
    seguro.title = k === 'tor' ? 'Navegando pelo Tor (SOCKS5 127.0.0.1:9050)' : k === 'cadeado' ? 'Conexão cifrada (HTTPS)' : k === 'aberto' ? 'Conexão sem cifra (HTTP)' : '';
    if (t && t.hibernated) idle.textContent = 'Aba hibernada para economizar memória. Recarregando…';
    else idle.textContent = t ? 'Página em segundo plano: clique na janela para exibi-la.' : '';
    idle.style.display = t ? '' : 'none';
    ctx.win.setTitle(t ? t.title : '');
    if (!t && !S.home) mountHome(); else if (t && S.home) unmountHome();
  }

  async function mountHome() {
    S.home = { root: el('div', { style: 'position:absolute;inset:0;overflow:auto' }) };
    content.append(S.home.root);
    const mod = await import('../workspace/home.js');
    S.home.mod = mod;
    await mod.mount(S.home.root, { ...ctx, navigate: (q) => go(q), openApp: ctx.openApp });
  }
  async function unmountHome() {
    const h = S.home; S.home = null;
    try { await h.mod?.unmount?.(); } catch { /* ignora */ }
    h.root.remove();
  }

  function apply(snap) {
    S.snap = snap;
    renderTabs(); renderChrome(); sync();
    const t = active();
    if (t?.hibernated) call('tab_activate', { id: t.id }).catch(() => {});
    verCofre();
    if (t) invoke('bookmarks_list').then((b) => { pintarEstrela(b.some((x) => x.url === t.url)); }).catch(() => {});
  }

  // ---------- posição do WebView nativo = área de conteúdo desta janela (recortada pela Dock)
  // setTimeout (e não requestAnimationFrame): o WebKit pausa o rAF com a janela do app coberta,
  // e aí a aba nativa ficaria com a visibilidade antiga.
  async function fotografar() {
    const limite = new Promise((r) => setTimeout(r, 350));
    const foto = await Promise.race([invoke('browser_foto').catch(() => null), limite]);
    if (!foto?.byteLength) return;
    tirarFoto();
    S.foto = URL.createObjectURL(new Blob([foto], { type: 'image/jpeg' }));
    await Promise.race([new Promise((r) => { const i = new Image(); i.onload = i.onerror = r; i.src = S.foto; }), limite]);
    content.style.background = `url(${S.foto}) 0 0 / 100% auto no-repeat`;
  }
  function tirarFoto() { if (!S.foto) return; content.style.background = ''; URL.revokeObjectURL(S.foto); S.foto = null; }
  function sync() {
    clearTimeout(S.raf);
    S.raf = setTimeout(async () => {
      const w = wm.topVisible();
      const r = content.getBoundingClientRect();
      // abaixo da faixa da Albion; no modo foco a faixa some e só fica a borda de 4 px que traz o cromo de volta
      let x1 = Math.max(r.left, 0), y1 = Math.max(r.top, document.body.classList.contains('foco') ? 4 : 28), x2 = Math.min(r.right, innerWidth), y2 = Math.min(r.bottom, innerHeight);
      const dock = document.getElementById('dock');
      if (document.body.classList.contains('dock-auto')) y2 = Math.min(y2, innerHeight - 8);
      else {
        const d = dock.getBoundingClientRect();
        if (x2 > d.left && x1 < d.right && y2 > d.top - 4) y2 = Math.min(y2, d.top - 4);
      }
      const ok = !!active() && !active().hibernated && w?.ctx === ctx && !wm.overlayActive() && x2 - x1 > 20 && y2 - y1 > 20;
      S.dbg = { active: active()?.id, hibernated: active()?.hibernated, top: w?.appId, topIsMe: w?.ctx === ctx, overlay: wm.overlayActive(), rect: [x1, y1, x2 - x1, y2 - y1], ok };
      const key = [x1, y1, x2 - x1, y2 - y1, ok].join();
      if (key === S.last) return;
      S.last = key;
      // um menu ou painel vai abrir por cima: deixa uma foto da página no lugar, para a tela não piscar
      if (!ok && S.avista && w?.ctx === ctx && wm.overlayActive()) { await fotografar(); if (S.last !== key) return; }
      S.avista = ok;
      if (ok) setTimeout(() => { if (S.avista) tirarFoto(); }, 250);
      invoke('browser_set_rect', { x: x1, y: y1, w: Math.max(0, x2 - x1), h: Math.max(0, y2 - y1), visible: ok }).catch(() => {});
    }, 0);
  }
  const onGeo = () => sync();
  wm.bus.addEventListener('geometry', onGeo);
  wm.bus.addEventListener('change', onGeo);
  const ro = new ResizeObserver(sync); ro.observe(content);

  const un1 = await listen('tabs-changed', (e) => apply(e.payload));
  const un2 = await listen('downloads-changed', (e) => {
    const before = new Map(downloads.map((d) => [d.id, d.status]));
    downloads = e.payload; paintDl();
    for (const d of downloads) {
      if (before.get(d.id) === d.status) continue;
      if (d.status === 'baixando' && !before.has(d.id)) toast('Baixando ' + d.name + '…');
      else if (d.status === 'concluído' && before.has(d.id)) toast('Download concluído: ' + d.name);
      else if (d.status === 'falhou' && before.has(d.id)) toast('Download falhou: ' + d.name, true);
    }
  });
  downloads = await invoke('downloads_list').catch(() => []); paintDl();

  // ---------- permissões por site: o pedido já foi negado; aqui o usuário decide para as próximas vezes
  const KIND = { camera: 'a câmera', microphone: 'o microfone' };
  let pending = null; // { tab, site, kinds:Set }
  const paintPerm = () => {
    clear(permBar);
    permBar.hidden = !pending;
    if (!pending) { sync(); return; }
    const what = [...pending.kinds].map((k) => KIND[k] || k).join(' e ');
    const decideAll = async (decision) => {
      const p = pending; pending = null; paintPerm();
      try {
        for (const kind of p.kinds) await invoke('site_perm_set', { site: p.site, kind, decision });
        if (decision === 'allow') { toast(`${p.site} pode usar ${what}. Recarregando a página…`); call('tab_history', { id: p.tab, action: 'reload' }).catch(() => {}); }
        else toast(`${p.site} bloqueado para ${what}.`);
      } catch (e) { toast(errMsg(e), true); }
    };
    permBar.append(el('span', { class: 'grow', text: `${pending.site} quer usar ${what}. O pedido foi negado; permitir neste site?` }),
      el('button', { class: 'btn primary', text: 'Permitir', onclick: () => decideAll('allow') }),
      el('button', { class: 'btn', text: 'Bloquear', onclick: () => decideAll('block') }),
      el('button', { class: 'btn', text: 'Agora não', 'aria-label': 'Fechar aviso', onclick: () => { pending = null; paintPerm(); } }));
    sync();
  };
  const un3 = await listen('permission-request', (e) => {
    const { tab, site, kind } = e.payload;
    if (pending && pending.site === site && pending.tab === tab) pending.kinds.add(kind);
    else pending = { tab, site, kinds: new Set([kind]) };
    paintPerm();
  });

  // ---------- senhas do Cofre (decisão #217; src-tauri/src/bainha/preencher.rs). A página nunca pergunta nada ao Cofre:
  // a cada página nova a Avalon pergunta ao Rust quais logins são deste site e recebe só título e usuário.
  const deQuem = (i) => i.usuario || i.titulo;
  const pintarCofre = () => {
    clear(cofreBar);
    const t = active(), d = cofre && t && cofre.tab === t.id ? cofre.dados : null;
    bChave.hidden = !t || t.hibernated || !d?.site;
    bChave.classList.toggle('on', !!d?.itens.length);
    const x = (fn) => el('button', { class: 'btn', text: 'Agora não', onclick: fn });
    if (proposta) {
      const p = proposta, quem = p.usuario ? ` de ${p.usuario}` : '';
      cofreBar.append(svg('chave'), el('span', { class: 'grow', text: p.atualizar ? `Atualizar no Cofre a senha${quem} em ${p.site}?` : `Guardar no Cofre o login${quem} em ${p.site}?` }),
        x(() => { proposta = null; invoke('cofre_proposta', { aceitar: false }).catch(() => {}); pintarCofre(); }),
        el('button', { class: 'btn primary', text: p.atualizar ? 'Atualizar' : 'Guardar', onclick: async () => {
          try {
            if (!(await destravarCofre('Para guardar este login.'))) return;
            await invoke('cofre_proposta', { aceitar: true });
            proposta = null; toast(p.atualizar ? 'Senha atualizada no Cofre.' : 'Login guardado no Cofre.'); verCofre(true);
          } catch (e) { proposta = null; toast(errMsg(e), true); pintarCofre(); }
        } }));
    } else if (d?.formulario && !cofre.feito && dispensada !== d.site && (d.itens.length || d.cofre === 'bloqueado')) {
      const fechar = x(() => { dispensada = d.site; pintarCofre(); });
      if (d.itens.length) {
        const [a] = d.itens;
        cofreBar.append(svg('chave'), el('span', { class: 'grow', text: `Entrar em ${d.site} como ${deQuem(a)}` }), fechar,
          ...(d.itens.length > 1 ? [el('button', { class: 'btn', text: 'Outra conta…', onclick: () => menuCofre() })] : []),
          el('button', { class: 'btn primary', text: 'Preencher', onclick: () => preencher(a.id) }));
      } else cofreBar.append(svg('chave'), el('span', { class: 'grow', text: 'Desbloqueie o Cofre para ver se há um login deste site.' }), fechar,
        el('button', { class: 'btn primary', text: 'Desbloquear', onclick: async () => { if (await destravarCofre(`Para procurar o login de ${d.site}.`)) verCofre(true); } }));
    }
    const some = !cofreBar.childElementCount;
    if (cofreBar.hidden !== some) { cofreBar.hidden = some; sync(); }
  };
  async function verCofre(forcar = false) {
    const t = active();
    if (!t || t.hibernated) { cofre = null; return pintarCofre(); }
    if (!forcar && cofre?.tab === t.id && cofre.url === t.url) return pintarCofre();
    const pedido = cofre = { tab: t.id, url: t.url, dados: null };
    // muitos sites montam o formulário depois de carregar: três olhadas e chega (nada fica rodando)
    for (const espera of [0, 900, 2200]) {
      if (espera) await new Promise((r) => setTimeout(r, espera));
      if (cofre !== pedido || inst === null) return;
      const d = await invoke('cofre_sugestoes', { tab: t.id }).catch(() => null);
      if (cofre !== pedido) return;
      if (d) pedido.dados = d;
      pintarCofre();
      if (!d?.site || d.formulario) return;
    }
  }
  async function preencher(id) {
    const t = active(); if (!t) return;
    try {
      const r = await invoke('cofre_preencher', { tab: t.id, id });
      if (cofre) cofre.feito = true; // some só nesta página: se a senha estiver errada, a próxima oferece de novo
      pintarCofre();
      toast(r === 'senha' ? 'Login preenchido. Confira e entre.' : r === 'codigo' ? 'Código de uso único preenchido.' : 'Usuário preenchido. Continue: a senha entra na próxima tela.');
    } catch (e) {
      if (bloqueado(e)) { if (await destravarCofre('Para preencher este login.')) return preencher(id); return; }
      toast(errMsg(e), true);
    }
  }
  async function menuCofre() {
    const t = active(); if (!t || t.hibernated) return;
    if (!(await destravarCofre('Para usar suas senhas nesta página.'))) return;
    const d = await invoke('cofre_sugestoes', { tab: t.id }).catch((e) => { toast(errMsg(e), true); return null; });
    if (!d) return;
    if (!d.site) return toast('O Cofre só preenche em páginas com conexão segura (https).', true);
    cofre = { tab: t.id, url: t.url, dados: d }; pintarCofre();
    const r = (bChave.hidden ? bMore : bChave).getBoundingClientRect();
    popMenu(r.right - 260, r.bottom + 4, [
      { label: d.itens.length ? `Logins de ${d.site}` : `Nenhum login de ${d.site} no Cofre`, disabled: true },
      ...d.itens.map((i) => ({ label: deQuem(i).slice(0, 40) + (i.usuario && i.titulo && i.titulo !== d.site ? ` (${i.titulo.slice(0, 24)})` : ''), action: () => preencher(i.id) })),
      'sep',
      { label: 'Guardar o login digitado', action: () => invoke('cofre_capturar', { tab: t.id }).then((p) => { proposta = p; pintarCofre(); }).catch((e) => toast(errMsg(e), true)) },
      { label: 'Abrir o Cofre', action: () => wm.open('vault') },
    ]);
  }
  const un5 = await listen('cofre-proposta', (e) => { proposta = e.payload; pintarCofre(); });
  const un6 = await listen('tab-carregada', (e) => { if (e.payload === active()?.id) verCofre(true); });

  // botões sobre a imagem (src-tauri/src/imagem.js): erro ou "Nova coleção…" no menu de coleções
  const un4 = await listen('avalon-imagem', async (e) => {
    if (e.payload.tipo === 'erro') return toast(e.payload.texto, true);
    const n = await ask('Nome da coleção');
    if (!n?.trim()) return;
    try { await invoke('mosaic_pin_pendente', { collection: await invoke('mosaic_collection_save', { id: null, name: n }) }); } catch (err) { toast(errMsg(err), true); }
  });

  inst = {
    ctx, newTab, go, focusUrl: focarEndereco,
    dbg: () => S.dbg,
    closeActiveTab: () => { const t = active(); if (t) call('tab_close', { id: t.id }); else ctx.win.close(); },
    cleanup: async () => {
      un1(); un2(); un3(); un4(); un5(); un6(); cofre = null; ro.disconnect(); clearTimeout(S.raf);
      wm.bus.removeEventListener('geometry', onGeo); wm.bus.removeEventListener('change', onGeo);
      if (S.home) await unmountHome();
      await invoke('browser_suspend').catch(() => {}); // fecha os WebViews; as abas ficam salvas como hibernadas
    },
  };

  apply(await call('tabs_snapshot', { restore: true }));
  handle(ctx.payload);
}

function handle(p) {
  if (!p || !inst) return;
  if (p.navigateTo) {
    // pesquisa vinda de outro app: abre em nova aba para não perder a atual
    inst.newTab(p.navigateTo);
  } else if (p.newTab) inst.newTab('');
  if (p.focusUrl) setTimeout(() => inst.focusUrl(), 50);
}

export function onOpen(opts) { handle(opts?.payload); }
export function closeActiveTab() { inst?.closeActiveTab(); }
// Diagnóstico (autoteste): entradas da última decisão de mostrar/esconder a aba nativa.
export function _debug() { return inst?.dbg?.() ?? null; }
// `ctx` evita que o unmount atrasado de uma janela já fechada desmonte uma janela nova do Browser.
export async function unmount(ctx) { if (inst && ctx && inst.ctx !== ctx) return; const i = inst; inst = null; await i?.cleanup(); }
