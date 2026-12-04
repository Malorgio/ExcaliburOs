// Barra superior (decisão #73): uma notch no centro com data e hora. Passar o mouse (ou clicar) abre o painel com as
// abas Hoje, Menus, Controles, Arquivos e Copiados, que só carrega no primeiro uso (notch.js). Aqui ficam a notch
// fechada, os menus do sistema e do app em foco (como dados) e os atalhos de janela.
import { invoke, listen } from '../api.js';
import * as missao from './missao.js';
import { el, confirmBox, toast, errMsg, usarCss } from '../util.js';
import { APPS } from '../windows/registry.js';
import * as wm from '../windows/wm.js';
import * as dock from '../dock/dock.js';
import { rotuloBarra } from './calendario-core.js';

const bar = document.getElementById('menubar');

// sinais ao lado do relógio (SVG estático, grade 24): só aparecem quando há algo a dizer
const SVG = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const SINAIS = {
  tor: ['Navegação pela rede Tor', SVG('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>')],
  baixando: ['Baixando arquivos', SVG('<path d="M12 4.5v10M7.5 10.5l4.5 4.5 4.5-4.5M5.5 19.5h13"/>')],
  bateria: ['Bateria fraca', SVG('<rect x="2.5" y="7.5" width="17" height="9" rx="2"/><path d="M21.5 10.5v3M6 10.5v3"/>')],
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
  const clock = el('button', { class: 'mb-clock', 'aria-label': 'Data e hora: abrir o painel', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' });
  const sinais = el('span', { class: 'mb-sinais' });
  const toca = el('div', { class: 'mb-notch' }, sinais, clock);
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
  const tick = () => { const t = rotuloBarra(new Date()); clock.replaceChildren(t.slice(0, -5), el('b', { text: t.slice(-5) })); }; // só a hora em negrito
  tick();
  setTimeout(() => { tick(); setInterval(tick, 60000); }, (60 - new Date().getSeconds()) * 1000);

  const vivos = new Map();
  const sinal = (k, on, texto = '') => {
    if (!!vivos.get(k) === !!on) return;
    vivos.set(k, on);
    sinais.replaceChildren(...[...vivos].filter(([, v]) => v).map(([n]) => { const s = el('span', { class: 'mb-sinal ' + n, role: 'img', 'aria-label': texto || SINAIS[n][0], title: SINAIS[n][0] }); s.innerHTML = SINAIS[n][1]; return s; })); // SVG estático
  };
  listen('tabs-changed', (e) => sinal('tor', e.payload.tor));
  listen('downloads-changed', (e) => sinal('baixando', e.payload.some((d) => d.status === 'baixando')));
  invoke('get_stats').then((s) => sinal('tor', s?.tor)).catch(() => {});
  // Baixo consumo: com a notch fechada só interessa saber se a bateria está acabando (uma leitura a cada 5 min, com foco)
  const bateria = async () => { if (document.hidden || !document.hasFocus()) return; try { const b = (await invoke('tray_status', { completo: false }))?.bateria; sinal('bateria', b && b.percentual <= 15 && !b.na_tomada); } catch { /* sem leitura */ } };
  setTimeout(bateria, 8000); setInterval(bateria, 300000);

  const api = { toca, clock, menus, cfg, aplicar, abrirArquivo, openSettings, openSearch, lock };
  const painel = () => Promise.all([import('./notch.js'), usarCss('sob-demanda/notch')]).then(([m]) => m);
  let espera = 0;
  toca.addEventListener('pointerenter', (e) => {
    if (e.buttons) return; // arrastando uma janela por baixo
    clearTimeout(espera);
    const m = painel(); // já vai carregando; abre só se o ponteiro parar aqui
    espera = setTimeout(() => m.then((x) => { if (toca.matches(':hover')) x.abrir(api); }), 160);
  });
  toca.addEventListener('pointerleave', () => clearTimeout(espera));
  clock.onclick = () => { clearTimeout(espera); painel().then((m) => m.alternar(api)); };
}
