// Avalon: navegador + tela inicial. Sem aba ativa mostra a Avalon (busca, recentes); abas, barra unificada,
// favoritos, histórico, downloads, permissões por site, Modo Limpo, Tor e envio à Nova.
// As abas são WebViews nativos posicionados sobre a área de conteúdo desta janela.
import { invoke, listen } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, ask } from '../util.js';
import * as wm from '../windows/wm.js';
import { popMenu } from '../desktop/menu.js';

let inst = null;

export async function mount(root, ctx) {
  const S = { snap: { tabs: [], active: null, tor: false, clean: false }, home: null, raf: 0, last: '' };
  const call = (cmd, args) => invoke(cmd, args).catch((e) => { toast(errMsg(e), true); throw e; });
  const active = () => S.snap.tabs.find((t) => t.id === S.snap.active);

  const tabsBox = el('div', { class: 'tabs', role: 'tablist' });
  const url = el('input', { type: 'text', spellcheck: 'false', placeholder: 'Buscar com DuckDuckGo ou digitar endereço (⌘L)', 'aria-label': 'Endereço' });
  const content = el('div', { class: 'bw-content' });
  const idle = el('div', { class: 'bw-idle' });
  const btn = (label, title, fn, cls = '') => el('button', { class: 'ib ' + cls, title, 'aria-label': title, text: label, onclick: fn });
  const bBack = btn('‹', 'Voltar', () => hist('back')), bFwd = btn('›', 'Avançar', () => hist('forward')), bRel = btn('↻', 'Recarregar', () => hist('reload'));
  const bStar = btn('☆', 'Favoritar esta página', toggleBookmark);
  const bClean = btn('◐', 'Modo Limpo: oculta feeds infinitos e recomendações', () => call('toggle_clean_mode', { enable: !S.snap.clean }));
  const bTor = btn('◉', 'Escudo Tor', () => toggleTor());
  const bDl = btn('⤓', 'Downloads', (e) => downloadsMenu(e));
  const dlBadge = el('span', { class: 'dl-badge', hidden: true });
  bDl.append(dlBadge);
  const bMore = btn('⋯', 'Mais', (e) => moreMenu(e));
  const bPin = btn('▦', 'Fixar imagens desta página no Mosaico', (e) => pinMenu(e));
  const form = el('form', { onsubmit: (e) => { e.preventDefault(); go(url.value); url.blur(); } }, url);
  // Pedido de câmera/microfone de um site (ver src-tauri/src/permissions.rs). Fica fora da área da
  // página nativa, que cobriria qualquer coisa desenhada dentro de `content`.
  const permBar = el('div', { class: 'perm-bar', role: 'alert', hidden: true });

  root.append(el('div', { class: 'bw' },
    el('div', { class: 'bw-tabs' }, tabsBox, btn('+', 'Nova aba (⌘T)', () => newTab())),
    el('div', { class: 'bw-tool' }, bBack, bFwd, bRel, form, bStar, bPin, bClean, bTor, bDl, bMore),
    permBar,
    content));
  content.append(idle);
  url.addEventListener('focus', () => url.select());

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
    bStar.textContent = on ? '★' : '☆'; toast(on ? 'Adicionado aos favoritos' : 'Removido dos favoritos');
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
  async function pinMenu(e) {
    const t = active();
    if (!t || t.hibernated) return toast('Abra uma página primeiro.', true);
    const r = e.currentTarget.getBoundingClientRect();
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
    popMenu(r.right - 240, r.bottom + 2, [
      { label: 'Enviar página à Nova', action: sendToAi },
      { label: 'Leitura em tema escuro', disabled: !active() || active().hibernated, action: () => call('apply_dark_reader', { id: active().id }) },
      'sep',
      { label: 'FAVORITOS', disabled: true },
      ...(bm.length ? bm.slice(0, 10).map((b) => ({ label: (b.title || b.url).slice(0, 38), action: open(b.url) })) : [{ label: 'Nenhum favorito', disabled: true }]),
      'sep',
      { label: 'HISTÓRICO RECENTE', disabled: true },
      ...(hs.length ? hs.map((h) => ({ label: (h.title || h.url).slice(0, 38), action: open(h.url) })) : [{ label: 'Vazio', disabled: true }]),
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

  // ---------- render
  function renderTabs() {
    clear(tabsBox);
    for (const t of S.snap.tabs) {
      tabsBox.append(el('div', {
        class: 'tab' + (t.id === S.snap.active ? ' active' : '') + (t.hibernated ? ' sleep' : ''), role: 'tab',
        title: t.hibernated ? `${t.url} (hibernada: recarrega ao focar)` : t.url,
        onclick: () => call('tab_activate', { id: t.id }),
        onauxclick: (e) => { if (e.button === 1) call('tab_close', { id: t.id }); },
      }, el('span', { class: 't', text: t.title || t.url }), el('span', { class: 'x', text: '×', onclick: (e) => { e.stopPropagation(); call('tab_close', { id: t.id }); } })));
    }
  }

  function renderChrome() {
    const t = active();
    if (document.activeElement !== url) url.value = t ? t.url : '';
    bClean.classList.toggle('on', S.snap.clean);
    bTor.classList.toggle('on', S.snap.tor);
    bTor.title = S.snap.tor ? 'Tor ativo (SOCKS5 127.0.0.1:9050) — clique para desligar' : 'Escudo Tor (desligado)';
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
    if (t) invoke('bookmarks_list').then((b) => { bStar.textContent = b.some((x) => x.url === t.url) ? '★' : '☆'; }).catch(() => {});
  }

  // ---------- posição do WebView nativo = área de conteúdo desta janela (recortada pela Dock)
  // setTimeout (e não requestAnimationFrame): o WebKit pausa o rAF com a janela do app coberta,
  // e aí a aba nativa ficaria com a visibilidade antiga.
  function sync() {
    clearTimeout(S.raf);
    S.raf = setTimeout(() => {
      const w = wm.topVisible();
      const r = content.getBoundingClientRect();
      let x1 = Math.max(r.left, 0), y1 = Math.max(r.top, 28), x2 = Math.min(r.right, innerWidth), y2 = Math.min(r.bottom, innerHeight);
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

  inst = {
    ctx, newTab, go, focusUrl: () => { url.focus(); },
    dbg: () => S.dbg,
    closeActiveTab: () => { const t = active(); if (t) call('tab_close', { id: t.id }); else ctx.win.close(); },
    cleanup: async () => {
      un1(); un2(); un3(); ro.disconnect(); clearTimeout(S.raf);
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
