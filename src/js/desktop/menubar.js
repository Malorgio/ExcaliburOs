// Barra superior (decisão #44): à esquerda a marca do Excalibur OS e os menus (Arquivo, Editar…); no centro data e
// hora, que abrem o calendário; à direita a bandeja com rede/Tor, volume, Bluetooth, Wi‑Fi e bateria lidos do macOS
// (bandeja.rs). Nada simulado: o que o macOS não informa não aparece.
import { invoke, listen } from '../api.js';
import * as missao from './missao.js';
import { el, clear, confirmBox, toast, errMsg, usarCss } from '../util.js';
import { APPS } from '../windows/registry.js';
import * as wm from '../windows/wm.js';
import * as dock from '../dock/dock.js';
import { popMenu, closeMenu } from './menu.js';
import { gradeMes, somarMeses, rotuloBarra, ymd, diaSemana, decada, barrasBateria, MESES, MESES_CURTOS, DIAS_SEMANA } from './calendario-core.js';

const bar = document.getElementById('menubar');

// ícones da bandeja (SVG estático, grade 24, traço 1.6) — nenhum dado externo entra aqui
const SVG = (inner) => `<svg viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;
const IC = {
  escudo: SVG('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>'),
  escudoOk: SVG('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2.2 2.2L15.5 10"/>'),
  som: SVG('<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>'),
  mudo: SVG('<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>'),
  bt: SVG('<path d="M7 7.5l10 9-5 4.5V3l5 4.5-10 9"/>'),
  btOff: SVG('<path d="M7 7.5l10 9-5 4.5V3l5 4.5-10 9" opacity=".45"/><path d="M4 4l16 16"/>'),
  wifi: SVG('<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.3a9.5 9.5 0 0 1 13 0M8.6 15.5a5 5 0 0 1 6.8 0"/><path d="M12 19h.01"/>'),
  wifiSem: SVG('<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.3a9.5 9.5 0 0 1 13 0M8.6 15.5a5 5 0 0 1 6.8 0" opacity=".4"/><path d="M12 19h.01"/>'),
  wifiOff: SVG('<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.3a9.5 9.5 0 0 1 13 0M8.6 15.5a5 5 0 0 1 6.8 0" opacity=".4"/><path d="M4 4l16 16"/>'),
  raio: '<path d="M12.5 8.5l-3 4h3l-1.5 3" />',
};
const bateriaSvg = (pct, carregando) => {
  const n = barrasBateria(pct);
  const barras = Array.from({ length: n }, (_, i) => `<rect x="${4.3 + i * 3.6}" y="9.3" width="2.6" height="5.4" rx=".5" fill="currentColor" stroke="none"/>`).join('');
  return SVG(`<rect x="2.5" y="7.5" width="17" height="9" rx="2"/><path d="M21.5 10.5v3"/>${carregando ? IC.raio : barras}`);
};

export function init({ openSettings, openSearch, lock }) {
  // o menu rouba o foco: guardamos o último campo editável para Editar agir nele
  let lastEdit = null;
  document.addEventListener('focusin', (e) => {
    const t = e.target;
    if (t instanceof HTMLElement && !t.closest('#menubar, .menu') && (t.isContentEditable || t.matches('input, textarea'))) lastEdit = t;
  });
  const edit = (cmd) => async () => {
    const t = lastEdit && lastEdit.isConnected ? lastEdit : null;
    if (!t) return;
    t.focus();
    if (cmd === 'paste') {
      try { const txt = await navigator.clipboard.readText(); document.execCommand('insertText', false, txt); } catch { toast('Use ⌘V para colar.'); }
      return;
    }
    if (cmd === 'selectAll' && t.matches('input, textarea')) { t.select(); return; }
    document.execCommand(cmd);
  };
  const power = async (action, msg, ok) => {
    if (msg && !(await confirmBox(msg, { ok, danger: false }))) return;
    try { await invoke('system_power', { action }); } catch (e) { toast(errMsg(e), true); }
  };
  const settingsAt = (section, check = false) => wm.open('settings', { payload: { section, check } });
  const left = el('div', { class: 'mb-left' });
  const marca = el('button', { class: 'mb-marca', 'aria-label': 'Excalibur OS', title: 'Excalibur OS' }, el('span', { class: 'mb-marca-img', 'aria-hidden': 'true' }));
  const clock = el('button', { class: 'mb-btn mb-clock', 'aria-label': 'Data e hora: abrir o calendário', 'aria-haspopup': 'dialog' });
  const tray = el('div', { class: 'mb-tray', role: 'group', 'aria-label': 'Bandeja do sistema' });
  bar.replaceChildren(el('div', { class: 'mb-lado' }, marca, left), el('div', { class: 'mb-spacer', 'data-tauri-drag-region': '' }), el('div', { class: 'mb-centro' }, clock), tray);
  bar.setAttribute('data-tauri-drag-region', '');
  // a marca abre o mesmo menu do sistema que o primeiro título (como o logotipo no canto do Plasma/macOS)
  marca.onclick = () => left.querySelector('.mb-btn')?.click();

  const menuBtn = (label, items, cls = '') => {
    const b = el('button', { class: 'mb-btn ' + cls, text: label });
    b.menu = { label, items }; // para o recolhimento em » quando faltar espaço
    b.onclick = () => {
      b.classList.add('open');
      const r = b.getBoundingClientRect();
      popMenu(r.left, r.bottom + 2, typeof items === 'function' ? items() : items, { onClose: () => b.classList.remove('open') });
    };
    // como no macOS: com um menu aberto, passar o mouse em outro título abre o outro
    b.onmouseenter = () => { const o = left.querySelector('.mb-btn.open'); if (o && o !== b) { o.classList.remove('open'); b.click(); } };
    return b;
  };

  const aplicar = async (patch) => {
    try { const st = await invoke('settings_set', { patch }); document.dispatchEvent(new CustomEvent('exc-apply', { detail: st })); } catch (e) { toast(errMsg(e), true); }
  };
  const cfg = () => wm.ctxBase.settings?.() || {};
  const currentTheme = () => cfg().theme || document.documentElement.dataset.theme || 'auto';
  const abrirArquivo = async () => {
    const p = await window.__TAURI__?.dialog?.open({ multiple: false }).catch(() => null);
    if (p) wm.ctxBase.openFile(p);
  };
  const recentes = () => { try { return JSON.parse(localStorage.getItem('exc.recentFiles') || '[]'); } catch { return []; } };
  const nomeDe = (p) => p.split('/').pop();
  const daApp = (f) => (f ? wm.byApp(f.appId) : []);
  const pasta = (sub) => async () => {
    const lugares = await invoke('fs_places').catch(() => []);
    const home = lugares[0]?.path;
    if (!home) return toast('Pasta pessoal não encontrada.', true);
    wm.open('files', { payload: { path: sub ? `${home}/${sub}` : home } });
  };
  const atalhos = [['⌘K', 'Busca universal'], ['⌥Espaço', 'Nova rápida'], ['⌘T', 'Nova aba na Avalon'], ['⌘L', 'Barra de endereço'], ['⌘W', 'Fechar aba ou janela'],
    ['⌘O', 'Abrir arquivo'], ['⌘M', 'Minimizar janela'], ['⌃⌘F', 'Maximizar / restaurar'], ['⌃⌘← / ⌃⌘→', 'Encaixar à esquerda / direita'], ['⌘,', 'Ajustes'], ['⌃⇧L', 'Bloquear tela']];

  // Menus do sistema. Um app pode acrescentar os seus com ctx.menus() → [{ label, items }]: menu com o mesmo nome
  // (Arquivo, Editar, Visualizar…) substitui o do sistema; os demais entram antes de Janela. Só itens que agem de verdade.
  const renderLeft = () => {
    const f = wm.focusedWin();
    let appMenus = null;
    try { appMenus = f?.ctx?.menus?.() || null; } catch { appMenus = null; }
    const doApp = (label) => appMenus?.find((m) => m.label === label);
    const app = f ? APPS[f.appId] : null;
    const sistema = {
      Arquivo: () => {
        const w = wm.focusedWin();
        const rec = recentes();
        return [
          { label: 'Nova janela', disabled: !w || APPS[w.appId].single, action: () => wm.open(w.appId) },
          { label: 'Abrir arquivo…', kbd: '⌘O', action: abrirArquivo },
          { label: 'Ir para', items: [
            { label: 'Pasta pessoal', action: pasta('') }, { label: 'Mesa', action: pasta('Desktop') },
            { label: 'Documentos', action: pasta('Documents') }, { label: 'Downloads', action: pasta('Downloads') },
            'sep', { label: 'Lixeira', action: () => wm.open('trash') },
          ] },
          { label: 'Abrir recente', items: rec.length ? [...rec.map((p) => ({ label: nomeDe(p), action: () => wm.ctxBase.openFile(p) })), 'sep',
            { label: 'Limpar lista', action: () => { try { localStorage.removeItem('exc.recentFiles'); } catch { /* ok */ } } }] : [{ label: 'Nenhum arquivo recente', disabled: true }] },
          'sep',
          { label: 'Fechar janela', kbd: '⌘W', disabled: !w, action: () => wm.close(w.id) },
          { label: 'Fechar todas as janelas', disabled: !wm.list().length, action: () => wm.list().forEach((x) => wm.close(x.id)) },
        ];
      },
      Editar: [
        { label: 'Desfazer', kbd: '⌘Z', action: edit('undo') },
        { label: 'Refazer', kbd: '⇧⌘Z', action: edit('redo') },
        'sep',
        { label: 'Recortar', kbd: '⌘X', action: edit('cut') },
        { label: 'Copiar', kbd: '⌘C', action: edit('copy') },
        { label: 'Colar', kbd: '⌘V', action: edit('paste') },
        { label: 'Colar sem formatação', kbd: '⌥⇧⌘V', action: edit('paste') },
        { label: 'Selecionar tudo', kbd: '⌘A', action: edit('selectAll') },
      ],
      Visualizar: () => {
        const st = cfg(), t = currentTheme(), w = wm.focusedWin();
        return [
          { label: 'Tema', items: [['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Escuro']].map(([v, n]) => ({ label: n, checked: t === v, action: () => aplicar({ theme: v }) })) },
          { label: 'Papel de parede', items: [['grid', 'Pontos'], ['plain', 'Cor sólida'], ['ondas', 'Ondas'], ['mares', 'Marés'], ['poente', 'Poente'], ['floresta', 'Floresta'], ['brumas', 'Brumas']]
            .map(([v, n]) => ({ label: n, checked: (st.wallpaper || 'grid') === v, action: () => aplicar({ wallpaper: v }) })) },
          { label: 'Dock', items: [
            { label: 'Ocultar automaticamente', checked: !!st.dock_autohide, action: () => aplicar({ dock_autohide: !st.dock_autohide }) },
            'sep',
            ...[['bottom', 'Embaixo'], ['left', 'À esquerda'], ['right', 'À direita']].map(([v, n]) => ({ label: n, checked: (st.dock_position || 'bottom') === v, action: () => aplicar({ dock_position: v }) })),
          ] },
          'sep',
          { label: w?.state === 'max' ? 'Restaurar tamanho' : 'Maximizar janela', kbd: '⌃⌘F', disabled: !w, action: () => wm.toggleMax(w.id) },
        ];
      },
    };
    const lista = (x) => (typeof x === 'function' ? x() : x);
    // `somar: true`: os itens do app entram antes dos do sistema, em vez de substituir o menu
    const menuSistema = (label) => {
      const m = doApp(label);
      if (m?.somar) return menuBtn(label, () => [...lista(m.items), 'sep', ...lista(sistema[label])]);
      return menuBtn(label, m ? m.items : sistema[label]);
    };
    // no máximo UM menu próprio por app (o resto vai em submenus dele): a barra não cresce nem empurra nada
    const extras = (appMenus || []).filter((m) => !['Arquivo', 'Editar', 'Visualizar', 'Janela', 'Ajuda'].includes(m.label)).slice(0, 1);
    left.replaceChildren(...[
      // menu do sistema: tudo aqui faz algo de verdade
      menuBtn('Excalibur OS', [
        { label: 'Sobre este Excalibur', action: () => settingsAt('sobre') },
        { label: 'Atualização de software…', action: () => settingsAt('sobre', true) },
        'sep',
        { label: 'Configurações do sistema…', kbd: '⌘,', action: openSettings },
        { label: 'Merlim (apps e utilidades)', action: () => wm.open('apps') },
        { label: 'Busca universal', kbd: '⌘K', action: openSearch },
        'sep',
        { label: 'Bloquear tela', kbd: '⌃⇧L', action: lock },
        { label: 'Suspender', action: () => power('sleep') },
        { label: 'Reiniciar…', action: () => power('restart', 'Reiniciar o Mac agora? O macOS pede para salvar o que estiver aberto nos outros apps.', 'Reiniciar') },
        { label: 'Desligar…', action: () => power('shutdown', 'Desligar o Mac agora? O macOS pede para salvar o que estiver aberto nos outros apps.', 'Desligar') },
      ], 'strong'),
      // menu com o nome do app em foco, como no macOS
      app ? menuBtn(app.title, () => [
        { label: `Sobre o ${app.title}`, action: () => toast(`${app.title} — app do Excalibur OS. Atalhos e ajuda: menu Ajuda.`) },
        { label: dock.isPinned(f.appId) ? 'Remover da Dock' : 'Manter na Dock', action: () => dock.togglePin(f.appId) },
        'sep',
        { label: `Ocultar ${app.title}`, action: () => daApp(f).forEach((x) => wm.minimize(x.id)) },
        { label: `Fechar ${app.title}`, action: () => daApp(f).forEach((x) => wm.close(x.id)) },
      ], 'app') : null,
      menuSistema('Arquivo'),
      menuSistema('Editar'),
      menuSistema('Visualizar'),
      ...extras.map((m) => menuBtn(m.label, m.items)),
      doApp('Janela') ? menuBtn('Janela', doApp('Janela').items) : menuBtn('Janela', () => {
        const w = wm.focusedWin();
        const ws = wm.list();
        return [
          { label: 'Minimizar', kbd: '⌘M', disabled: !w, action: () => wm.minimize(w.id) },
          { label: w?.state === 'max' ? 'Restaurar' : 'Maximizar', kbd: '⌃⌘F', disabled: !w, action: () => wm.toggleMax(w.id) },
          { label: 'Encaixar à esquerda', kbd: '⌃⌘←', disabled: !w, action: () => wm.snap(w.id, 'w') },
          { label: 'Encaixar à direita', kbd: '⌃⌘→', disabled: !w, action: () => wm.snap(w.id, 'e') },
          'sep',
          ...missao.itensMenu(),
          'sep',
          ...(ws.length ? ws.map((x) => ({ label: (x.state === 'min' ? '(min) ' : '') + x.titleEl.textContent, checked: x.id === w?.id, action: () => { wm.restore(x.id); wm.focus(x.id); } }))
            : [{ label: 'Nenhuma janela aberta', disabled: true }]),
        ];
      }),
      doApp('Ajuda') ? menuBtn('Ajuda', doApp('Ajuda').items) : menuBtn('Ajuda', [
        { label: 'Busca universal', kbd: '⌘K', action: openSearch },
        { label: 'Atalhos de teclado', items: atalhos.map(([k, t]) => ({ label: t, kbd: k, disabled: true })) },
        'sep',
        { label: 'Sobre este Excalibur', action: () => settingsAt('sobre') },
      ]),
    ].filter(Boolean));
  };
  // atalhos tratados aqui (o menu nativo já cuida de ⌘T, ⌘W, ⌘L e ⌘K)
  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey) return;
    const w = wm.focusedWin();
    if (e.metaKey && !e.ctrlKey && !e.shiftKey && e.code === 'KeyO') { e.preventDefault(); abrirArquivo(); }
    else if (e.metaKey && !e.ctrlKey && !e.shiftKey && e.code === 'KeyM' && w) { e.preventDefault(); wm.minimize(w.id); }
    else if (e.metaKey && e.ctrlKey && e.code === 'KeyF' && w) { e.preventDefault(); wm.toggleMax(w.id); }
    else if (e.metaKey && e.ctrlKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && w) { e.preventDefault(); wm.snap(w.id, e.key === 'ArrowLeft' ? 'w' : 'e'); }
  });

  // Data e hora ficam SEMPRE no centro. Se os menus chegarem perto do relógio (janela estreita, nome de app longo),
  // os últimos se recolhem num botão », em vez de empurrar ou passar por baixo do relógio.
  const caber = () => {
    renderLeft(); // sempre do zero: recolher de novo sem redesenhar perderia os menus já recolhidos
    const limite = () => clock.getBoundingClientRect().left - 12;
    const recolhidos = [];
    let botoes = [...left.querySelectorAll('.mb-btn')];
    const fim = () => { const b = [...left.querySelectorAll('.mb-btn')].at(-1); return b ? b.getBoundingClientRect().right : 0; };
    while (fim() > limite() && botoes.length > 2) {
      const b = botoes.pop(); recolhidos.unshift(b.menu); b.remove();
      if (!left.querySelector('.mb-mais')) left.append(menuBtn('»', () => recolhidos.map((m) => ({ label: m.label, items: typeof m.items === 'function' ? m.items() : m.items })), 'mb-mais'));
      botoes = [...left.querySelectorAll('.mb-btn:not(.mb-mais)')];
    }
    const mais = left.querySelector('.mb-mais');
    if (mais) mais.setAttribute('aria-label', 'Mais menus: ' + recolhidos.map((m) => m.label).join(', '));
  };
  wm.bus.addEventListener('change', caber);
  addEventListener('resize', caber);
  renderLeft();
  requestAnimationFrame(caber);

  // ====================== painéis (calendário e bandeja) ======================
  let painelAberto = null;
  const fecharPainel = () => {
    if (!painelAberto) return;
    const p = painelAberto; painelAberto = null;
    p.node.remove(); p.botao.classList.remove('open'); p.botao.setAttribute('aria-expanded', 'false');
    document.removeEventListener('mousedown', p.fora, true); document.removeEventListener('keydown', p.tecla, true);
    wm.popOverlay();
  };
  /** Abre um painel ancorado num botão da barra. `onde`: 'centro' (embaixo, centralizado) ou 'direita'. */
  const abrirPainel = (botao, montar, onde = 'direita', rotulo = '') => {
    const mesmo = painelAberto?.botao === botao;
    fecharPainel(); closeMenu();
    if (mesmo) return null;
    const node = el('div', { class: 'mb-painel', role: 'dialog', 'aria-label': rotulo || botao.getAttribute('aria-label') || '' });
    const fora = (e) => { if (!node.contains(e.target) && !botao.contains(e.target)) fecharPainel(); };
    const tecla = (e) => { if (e.key === 'Escape') { e.stopPropagation(); fecharPainel(); botao.focus(); } };
    painelAberto = { node, botao, fora, tecla };
    botao.classList.add('open'); botao.setAttribute('aria-expanded', 'true');
    montar(node);
    document.body.append(node);
    wm.pushOverlay();
    const r = botao.getBoundingClientRect(), w = node.offsetWidth;
    const x = onde === 'centro' ? r.left + r.width / 2 - w / 2 : r.right - w;
    Object.assign(node.style, { left: Math.max(6, Math.min(innerWidth - w - 6, x)) + 'px', top: r.bottom + 4 + 'px' });
    document.addEventListener('mousedown', fora, true); document.addEventListener('keydown', tecla, true);
    node.querySelector('button, input, [tabindex]')?.focus();
    return node;
  };
  const titulo = (t, ...extra) => el('div', { class: 'mb-p-titulo' }, el('strong', { text: t }), ...extra);
  const linha = (t, cls = 'muted') => el('div', { class: 'mb-p-linha ' + cls, text: t });
  const ajustes = (painel, texto) => el('button', { class: 'btn mb-p-ajustes', text: texto, onclick: () => { fecharPainel(); invoke('tray_open', { painel }).catch((e) => toast(errMsg(e), true)); } });

  // ====================== calendário (centro) ======================
  const tick = () => { clock.textContent = rotuloBarra(new Date()); };
  tick();
  setTimeout(() => { tick(); setInterval(tick, 60000); }, (60 - new Date().getSeconds()) * 1000);

  clock.onclick = async () => { await usarCss('sob-demanda/calendario'); abrirPainel(clock, (node) => {
    const hoje = new Date();
    let sel = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
    let vis = { ano: sel.getFullYear(), mes: sel.getMonth() };
    let modo = 'dias';
    const esq = el('div', { class: 'cal-esq' }), dir = el('div', { class: 'cal-dir' });
    node.classList.add('mb-cal');
    node.append(esq, dir);

    const pintarEsq = async () => {
      const lista = el('div', { class: 'cal-ev', 'aria-live': 'polite' }, linha('Carregando…'));
      clear(esq).append(
        el('div', { class: 'cal-hoje' }, el('span', { class: 'cal-num', text: String(sel.getDate()) }),
          el('span', { class: 'cal-sem' }, el('span', { text: diaSemana(sel) }), el('span', { class: 'muted', text: `${MESES[sel.getMonth()]} de ${sel.getFullYear()}` }))),
        lista,
        el('button', { class: 'btn', text: 'Abrir Agenda', onclick: () => { fecharPainel(); wm.open('agenda'); } }));
      let occ = [];
      try {
        const fim = new Date(sel.getFullYear(), sel.getMonth(), sel.getDate() + 1);
        occ = await invoke('agenda_range', { from: ymd(sel) + 'T00:00', to: ymd(fim) + 'T00:00' });
      } catch { occ = null; }
      clear(lista);
      if (occ === null) lista.append(linha('Não foi possível ler a Agenda.'));
      else if (!occ.length) lista.append(linha(ymd(sel) === ymd(hoje) ? 'Nenhum compromisso hoje.' : 'Nenhum compromisso neste dia.'));
      else for (const o of occ) {
        lista.append(el('button', { class: 'cal-item', onclick: () => { fecharPainel(); wm.open('agenda'); } },
          el('span', { class: 'h', text: o.all_day ? 'Dia todo' : String(o.occ_start || '').slice(11, 16) }), el('span', { class: 't', text: o.title })));
      }
    };

    const pintarDir = () => {
      const nav = (n) => () => { vis = modo === 'anos' ? { ano: vis.ano + n * 12, mes: vis.mes } : modo === 'meses' ? { ano: vis.ano + n, mes: vis.mes } : somarMeses(vis, n); pintarDir(); };
      const cab = modo === 'dias' ? `${MESES[vis.mes]} ${vis.ano}` : modo === 'meses' ? String(vis.ano) : `${decada(vis.ano)[1]}–${decada(vis.ano)[10]}`;
      const aba = (m, t) => el('button', { class: 'cal-aba' + (modo === m ? ' on' : ''), role: 'tab', 'aria-selected': String(modo === m), text: t, onclick: () => { modo = m; pintarDir(); } });
      const grade = el('div', { class: 'cal-grade ' + modo, role: 'grid' });
      if (modo === 'dias') {
        grade.append(...DIAS_SEMANA.map((d) => el('span', { class: 'cal-ds', text: d })));
        for (const c of gradeMes(vis.ano, vis.mes)) {
          const d = new Date(c.ano, c.mes, c.dia);
          const eHoje = ymd(d) === ymd(hoje), eSel = ymd(d) === ymd(sel);
          grade.append(el('button', { class: 'cal-d' + (c.fora ? ' fora' : '') + (eHoje ? ' hoje' : '') + (eSel ? ' sel' : ''), text: String(c.dia),
            'aria-label': d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), 'aria-current': eHoje ? 'date' : null,
            onclick: () => { sel = d; if (c.fora) vis = { ano: c.ano, mes: c.mes }; pintarDir(); pintarEsq(); } }));
        }
      } else if (modo === 'meses') {
        grade.append(...MESES_CURTOS.map((m, i) => el('button', { class: 'cal-d' + (i === hoje.getMonth() && vis.ano === hoje.getFullYear() ? ' hoje' : ''), text: m, onclick: () => { vis = { ano: vis.ano, mes: i }; modo = 'dias'; pintarDir(); } })));
      } else {
        const anos = decada(vis.ano);
        grade.append(...anos.map((a, i) => el('button', { class: 'cal-d' + (i === 0 || i === 11 ? ' fora' : '') + (a === hoje.getFullYear() ? ' hoje' : ''), text: String(a), onclick: () => { vis = { ano: a, mes: vis.mes }; modo = 'meses'; pintarDir(); } })));
      }
      clear(dir).append(
        el('div', { class: 'cal-topo' }, el('strong', { class: 'cal-mes', text: cab }),
          el('div', { class: 'cal-nav' },
            el('button', { class: 'mb-ib', 'aria-label': 'Anterior', text: '‹', onclick: nav(-1) }),
            el('button', { class: 'mb-ib', text: 'Hoje', onclick: () => { sel = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()); vis = { ano: sel.getFullYear(), mes: sel.getMonth() }; modo = 'dias'; pintarDir(); pintarEsq(); } }),
            el('button', { class: 'mb-ib', 'aria-label': 'Seguinte', text: '›', onclick: nav(1) }))),
        el('div', { class: 'cal-abas', role: 'tablist' }, aba('dias', 'Dias'), aba('meses', 'Meses'), aba('anos', 'Anos')),
        grade);
    };
    pintarDir(); pintarEsq();
  }, 'centro', 'Calendário'); };

  // ====================== bandeja (direita) ======================
  let tor = false, bloqueados = 0, estado = null;
  const bRede = el('button', { class: 'mb-ti', 'aria-label': 'Rede e privacidade' });
  const bSom = el('button', { class: 'mb-ti', 'aria-label': 'Volume' });
  const bBt = el('button', { class: 'mb-ti', 'aria-label': 'Bluetooth' });
  const bWifi = el('button', { class: 'mb-ti', 'aria-label': 'Wi‑Fi' });
  const bBat = el('button', { class: 'mb-ti mb-bat', 'aria-label': 'Bateria' });
  tray.append(bRede, bSom, bBt, bWifi, bBat);

  const pintarBandeja = () => {
    bRede.innerHTML = tor ? IC.escudoOk : IC.escudo; // SVG estático
    bRede.classList.toggle('ok', tor);
    bRede.title = `${tor ? 'Tor ligado' : 'Rede direta'} · ${bloqueados} rastreadores bloqueados`;
    const s = estado;
    bSom.hidden = !s?.volume; bBt.hidden = s?.bluetooth == null; bBat.hidden = !s?.bateria; bWifi.hidden = !s?.wifi?.dispositivo;
    if (s?.volume) { bSom.innerHTML = s.volume.mudo || s.volume.nivel === 0 ? IC.mudo : IC.som; bSom.title = s.volume.mudo ? 'Sem som' : `Volume ${s.volume.nivel}%`; }
    if (s?.bluetooth != null) { bBt.innerHTML = s.bluetooth ? IC.bt : IC.btOff; bBt.title = `Bluetooth ${s.bluetooth ? 'ligado' : 'desligado'}`; }
    if (s?.wifi?.dispositivo) {
      const w = s.wifi;
      bWifi.innerHTML = !w.ligado ? IC.wifiOff : w.conectado ? IC.wifi : IC.wifiSem;
      bWifi.title = !w.ligado ? 'Wi‑Fi desligado' : w.conectado ? `Wi‑Fi: ${w.rede || 'conectado'}` : 'Wi‑Fi sem rede';
    }
    if (s?.bateria) {
      const b = s.bateria;
      bBat.replaceChildren();
      bBat.insertAdjacentHTML('beforeend', bateriaSvg(b.percentual, b.carregando)); // SVG montado só com números
      bBat.append(el('span', { class: 'pct', text: `${b.percentual}%` }));
      bBat.classList.toggle('baixa', b.percentual <= 15 && !b.na_tomada);
      bBat.title = `Bateria ${b.percentual}%${b.carregando ? ' · carregando' : b.na_tomada ? ' · na tomada' : b.restante ? ` · ${b.restante} restantes` : ''}`;
    }
  };
  const lerBandeja = async (completo = false) => { try { estado = await invoke('tray_status', { completo }); } catch { /* mantém o último */ } pintarBandeja(); };
  const pollStats = async () => {
    try { const s = await invoke('get_stats'); bloqueados = Number(s.blocked) || 0; tor = !!s.tor; pintarBandeja(); } catch { /* ignora */ }
  };
  listen('tabs-changed', (e) => { tor = !!e.payload.tor; pintarBandeja(); });
  pintarBandeja(); lerBandeja(); pollStats();
  // Baixo consumo (AUDIT.md §2.2): nada de leitura com o Excalibur escondido ou sem foco; bandeja a cada 60 s
  // (cada leitura dispara processos do sistema) e estatísticas a cada 15 s; ao voltar o foco, atualiza na hora.
  const ativo = () => !document.hidden && document.hasFocus();
  setInterval(() => { if (!document.hidden) pollStats(); }, 15000);
  setInterval(() => { if (ativo()) lerBandeja(); }, 60000);
  let ultimaVolta = 0;
  addEventListener('focus', () => { if (Date.now() - ultimaVolta > 10000) { ultimaVolta = Date.now(); lerBandeja(); pollStats(); } });

  bRede.onclick = () => abrirPainel(bRede, (n) => n.append(
    titulo('Rede e privacidade'),
    linha(tor ? 'Navegação da Avalon pela rede Tor (verificada).' : 'Navegação direta, sem Tor.', ''),
    linha(`${bloqueados} rastreadores bloqueados nesta sessão.`),
    el('button', { class: 'btn mb-p-ajustes', text: 'Abrir Segurança', onclick: () => { fecharPainel(); wm.open('privacy'); } })));

  bSom.onclick = () => abrirPainel(bSom, (n) => {
    const v = estado?.volume || { nivel: 0, mudo: false };
    const pct = el('span', { class: 'pct', text: `${v.nivel}%` });
    let espera = null;
    const faixa = el('input', { type: 'range', min: '0', max: '100', value: String(v.nivel), 'aria-label': 'Volume de saída', class: 'grow',
      oninput: (e) => {
        const nivel = Number(e.target.value); pct.textContent = `${nivel}%`;
        clearTimeout(espera);
        espera = setTimeout(async () => {
          try { await invoke('tray_set_volume', { nivel }); if (estado?.volume?.mudo) await invoke('tray_set_muted', { mudo: false }); await lerBandeja(); } catch (err) { toast(errMsg(err), true); }
        }, 120);
      } });
    const mudo = el('button', { class: 'mb-ib', 'aria-pressed': String(v.mudo), title: v.mudo ? 'Ligar o som' : 'Sem som', onclick: async () => {
      try { await invoke('tray_set_muted', { mudo: !estado?.volume?.mudo }); await lerBandeja(); mudo.setAttribute('aria-pressed', String(!!estado?.volume?.mudo)); mudo.innerHTML = estado?.volume?.mudo ? IC.mudo : IC.som; } catch (err) { toast(errMsg(err), true); }
    } });
    mudo.innerHTML = v.mudo ? IC.mudo : IC.som;
    n.append(titulo('Volume do som'), el('div', { class: 'mb-p-faixa' }, mudo, faixa, pct), ajustes('som', 'Ajustes de Som…'));
  });

  bBt.onclick = async () => { if (!painelAberto) await lerBandeja(true); abrirPainel(bBt, (n) => n.append(
    titulo('Bluetooth', el('span', { class: 'muted', text: estado?.bluetooth ? 'Ligado' : 'Desligado' })),
    linha('Ligar, desligar e parear aparelhos é feito nos Ajustes do Sistema do macOS.'),
    ajustes('bluetooth', 'Ajustes de Bluetooth…'))); };
  bWifi.onclick = () => abrirPainel(bWifi, (n) => {
    const w = estado?.wifi || {};
    const chave = el('input', { type: 'checkbox', checked: !!w.ligado, 'aria-label': 'Wi‑Fi ligado', onchange: async (e) => {
      chave.disabled = true;
      try { await invoke('tray_wifi_power', { ligar: e.target.checked }); await new Promise((r) => setTimeout(r, 1500)); await lerBandeja(); } catch (err) { toast(errMsg(err), true); e.target.checked = !e.target.checked; }
      chave.disabled = false; fecharPainel();
    } });
    n.append(
      titulo('Wi‑Fi', el('label', { class: 'switch' }, chave, el('span', { text: '' }))),
      linha(!w.ligado ? 'Desligado.' : w.conectado ? `Conectado${w.rede ? ` a ${w.rede}` : ''}${w.ip ? ` · ${w.ip}` : ''}` : 'Ligado, sem rede.', ''),
      w.ligado && w.conectado && !w.rede ? linha('O macOS só mostra o nome da rede para apps com permissão de Localização.') : '',
      ajustes('wifi', 'Ajustes de Wi‑Fi…'));
  });

  bBat.onclick = () => abrirPainel(bBat, (n) => {
    const b = estado?.bateria;
    if (!b) return;
    n.append(
      titulo('Bateria', el('span', { class: 'muted', text: `${b.percentual}%` })),
      el('div', { class: 'mb-p-medidor', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(b.percentual), 'aria-label': 'Carga da bateria' },
        el('span', { style: `width:${b.percentual}%` })),
      linha(b.carregando ? 'Carregando.' : b.na_tomada ? 'Na tomada.' : b.restante ? `Na bateria · ${b.restante} restantes.` : 'Na bateria · calculando o tempo restante.', ''),
      ajustes('bateria', 'Ajustes de Bateria…'));
  });
}
