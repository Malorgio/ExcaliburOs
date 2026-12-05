// Albion (decisões #73, #75, #76 e #109): a notch do alto da tela, no centro, só com a hora. Passar o mouse (ou clicar) abre o painel com as
// abas Hoje, Controles, Arquivos, Copiados e Calculadora e os menus no rodapé, que só carrega no primeiro uso (notch.js). Aqui ficam a notch
// fechada com no máximo um sinal de cada lado, os menus do sistema e do app em foco (como dados) e os atalhos de janela.
import { invoke, listen } from '../api.js';
import * as missao from './missao.js';
import { el, confirmBox, toast, errMsg, usarCss } from '../util.js';
import { APPS } from '../windows/registry.js';
import * as wm from '../windows/wm.js';
import * as dock from '../dock/dock.js';
import { rotuloBarra, ymd } from './calendario-core.js';
import { proximo, anel } from './notch-core.js';
import { popMenu } from './menu.js';

const bar = document.getElementById('menubar');

// sinais ao lado do relógio (SVG estático, grade 24), por prioridade: só o primeiro aparece. [nome, aba que abre, desenho]
const SVG = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const SINAIS = {
  erro: ['Um download falhou', 'arquivos', SVG('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5.5M12 16.2v.1"/>')],
  baixando: ['Baixando arquivos', 'arquivos', SVG('<circle class="gira" cx="12" cy="12" r="8.5" pathLength="100" stroke-dasharray="30 70"/>')],
  pronto: ['Download concluído', 'arquivos', SVG('<path d="M5 12.5l4.5 4.5L19 7.5"/>')],
  bateria: ['Bateria fraca', 'controles', SVG('<rect x="2.5" y="7.5" width="17" height="9" rx="2"/><path d="M21.5 10.5v3M6 10.5v3"/>')],
  tor: ['Navegação pela rede Tor', 'controles', SVG('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>')],
};

export function init({ openSettings, openSearch, lock }) {
  // o menu rouba o foco: guardamos o último campo editável para Editar agir nele
  let lastEdit = null;
  document.addEventListener('focusin', (e) => {
    const t = e.target;
    if (t instanceof HTMLElement && !t.closest('#menubar, #notch, .menu') && (t.isContentEditable || t.matches('input, textarea'))) lastEdit = t;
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
  const clock = el('button', { class: 'mb-clock', 'aria-label': 'Abrir a Albion', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' });
  const esq = el('span', { class: 'mb-lado' }), dir = el('span', { class: 'mb-lado' });
  const toca = el('div', { class: 'mb-notch' }, esq, clock, dir);
  bar.replaceChildren(toca);
  bar.setAttribute('data-tauri-drag-region', '');

  const menuBtn = (label, items) => ({ label, items });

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
  const menus = () => {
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
    // no máximo UM menu próprio por app (o resto vai em submenus dele)
    const extras = (appMenus || []).filter((m) => !['Arquivo', 'Editar', 'Visualizar', 'Janela', 'Ajuda'].includes(m.label)).slice(0, 1);
    return [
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
      ]),
      // menu com o nome do app em foco, como no macOS
      app ? menuBtn(app.title, () => [
        { label: `Sobre o ${app.title}`, action: () => toast(`${app.title} — app do Excalibur OS. Atalhos e ajuda: menu Ajuda.`) },
        { label: dock.isPinned(f.appId) ? 'Remover da Dock' : 'Manter na Dock', action: () => dock.togglePin(f.appId) },
        'sep',
        { label: `Ocultar ${app.title}`, action: () => daApp(f).forEach((x) => wm.minimize(x.id)) },
        { label: `Fechar ${app.title}`, action: () => daApp(f).forEach((x) => wm.close(x.id)) },
      ]) : null,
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
    ].filter(Boolean);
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

  // com uma janela maximizada, a faixa do topo se junta a ela; senão, mostra o papel de parede
  const faixa = () => bar.classList.toggle('cheia', wm.topVisible()?.state === 'max');
  wm.bus.addEventListener('change', faixa); wm.bus.addEventListener('geometry', faixa); faixa();

  // ====================== notch ======================
  let eventos = []; // compromissos de hoje e amanhã, para o aviso dos últimos 30 minutos
  const tick = () => {
    const t = rotuloBarra(new Date()), hora = t.slice(-5);
    clock.replaceChildren(cfg().albion_date ? t.slice(0, -5) : '', el('b', { text: hora }));
    clock.title = t.slice(0, -8);
    clock.setAttribute('aria-label', `${t.slice(0, -8)}, ${hora}: abrir a Albion`);
    const p = proximo(eventos, new Date());
    esq.replaceChildren();
    if (p && p.min >= 0 && p.min <= 30) {
      const b = el('button', { class: 'mb-sinal evento', 'data-vai': 'hoje', title: p.ev.title, 'aria-label': `${p.ev.title}, em ${p.min} min` });
      b.innerHTML = anel(p.min / 30); // SVG estático
      b.append(el('span', { text: String(p.min) })); esq.append(b);
    }
  };
  const agenda = async () => {
    const d = new Date(), k = (n) => ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
    eventos = (await invoke('agenda_range', { from: k(0) + 'T00:00', to: k(2) + 'T00:00' }).catch(() => [])) || [];
    tick();
  };
  tick();
  setTimeout(() => { tick(); setInterval(tick, 60000); }, (60 - new Date().getSeconds()) * 1000);

  const vivos = new Set();
  let mostrado = '';
  const sinal = (k, on) => {
    if (on) vivos.add(k); else vivos.delete(k);
    const n = Object.keys(SINAIS).find((x) => vivos.has(x)) || '';
    if (n === mostrado) return;
    mostrado = n; dir.replaceChildren();
    if (!n) return;
    const [nome, vai, desenho] = SINAIS[n], b = el('button', { class: 'mb-sinal ' + n, 'data-vai': vai, title: nome, 'aria-label': nome });
    b.innerHTML = desenho; dir.append(b); // SVG estático
  };
  listen('tabs-changed', (e) => sinal('tor', e.payload.tor));
  // um download que estava em curso avisa quando acaba: "✓" por 2 s, ou "!" até a aba Arquivos ser vista
  let emCurso = new Set();
  listen('downloads-changed', (e) => {
    const fim = e.payload.filter((d) => emCurso.has(d.id) && d.status !== 'baixando');
    emCurso = new Set(e.payload.filter((d) => d.status === 'baixando').map((d) => d.id));
    sinal('baixando', emCurso.size);
    if (fim.some((d) => d.status === 'falhou')) sinal('erro', true);
    if (fim.some((d) => d.status === 'concluído')) { sinal('pronto', true); setTimeout(() => sinal('pronto', false), 2000); }
    document.dispatchEvent(new Event('exc-downloads'));
  });
  invoke('get_stats').then((s) => sinal('tor', s?.tor)).catch(() => {});
  // Baixo consumo: com a notch fechada, uma leitura da bateria e da Agenda a cada 5 min, e só com o Excalibur em foco
  const ler = async () => {
    if (document.hidden || !document.hasFocus()) return;
    agenda();
    try { const b = (await invoke('tray_status', { completo: false }))?.bateria; sinal('bateria', b && b.percentual <= 15 && !b.na_tomada); } catch { /* sem leitura */ }
  };
  setTimeout(ler, 8000); setInterval(ler, 300000);
  let ultima = 0;
  addEventListener('focus', () => { if (Date.now() - ultima > 60000) { ultima = Date.now(); agenda(); } });

  const api = { toca, clock, menus, cfg, aplicar, abrirArquivo, openSettings: () => settingsAt('albion'), openSearch, lock, reler: agenda, visto: () => sinal('erro', false) };
  const painel = () => Promise.all([import('./notch.js'), usarCss('sob-demanda/notch')]).then(([m]) => m);
  const alvo = () => toca.querySelector('[data-vai]:hover, [data-vai]:focus')?.dataset.vai; // parar num sinal abre a aba dele
  let espera = 0;
  toca.addEventListener('pointerenter', (e) => {
    if (e.buttons || cfg().albion_hover === false) return; // arrastando uma janela por baixo
    if (performance.now() - (api.fechada || -1e3) < 300) return; // a Albion fechou debaixo do mouse parado: não reabre sozinha
    clearTimeout(espera);
    const m = painel(); // já vai carregando; abre só se o ponteiro parar aqui
    espera = setTimeout(() => m.then((x) => { if (toca.matches(':hover')) x.abrir(api, false, alvo()); }), 90);
  });
  toca.addEventListener('pointerleave', () => clearTimeout(espera));
  toca.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); painel().then((m) => m.volume(e)); } }, { passive: false });
  toca.addEventListener('contextmenu', (e) => { e.preventDefault(); clearTimeout(espera); popMenu(e.clientX, e.clientY, [{ label: 'Calculadora', action: () => abrirEm('calculadora') }, 'sep', { label: 'Ajustes da Albion…', action: () => settingsAt('albion') }]); });
  const abrirEm = (aba) => painel().then((m) => m.abrir(api, true, aba));
  document.addEventListener('albion', (e) => abrirEm(e.detail));
  document.addEventListener('exc-settings', tick);
  toca.addEventListener('click', (e) => { clearTimeout(espera); const vai = e.target.closest('[data-vai]')?.dataset.vai; painel().then((m) => m.alternar(api, vai)); });
}
