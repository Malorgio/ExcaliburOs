// Merlim: catálogo dos apps instalados (o registro real), com busca, abrir, fixar na Dock
// (botão ou arrastar até a Dock) e consumo medido de verdade (`system_stats`).
// Exibição (decisão #49, como o menu Iniciar do Windows 11): Categoria (blocos 2×2 por categoria que abrem a lista
// completa), Grade (todos os cartões) ou Lista (A–Z com letras); rodapé com a conta e o botão de energia.
// Aba Utilidades (merlim-utils.js): área de transferência, trechos, monitor, captura com OCR, desinstalador…
import { avatarConteudo } from '../desktop/avatar.js';
import { invoke } from '../api.js';
import { el, clear, toast, confirmBox, errMsg } from '../util.js';
import { popMenu } from '../desktop/menu.js';
import { TILE_COLORS, TILE_FALLBACK } from '../dock/dock-core.js';
import { agrupar, porLetra, EXIBICOES } from './merlim-categorias.js';
import * as lockScreen from '../desktop/lock.js';
import { APPS, iconSvg } from '../windows/registry.js';
import * as wm from '../windows/wm.js';
import * as dock from '../dock/dock.js';

let timer = null, offChange = null, utils = null, setTab = null;
const EXIB = 'excalibur.merlim.exibicao'; // só a preferência de exibição (conveniência)

export async function mount(root, ctx) {
  if (!document.getElementById('mu-css')) document.head.append(el('link', { id: 'mu-css', rel: 'stylesheet', href: 'styles/merlim.css' }));
  const q = el('input', { type: 'search', placeholder: 'Buscar apps…', 'aria-label': 'Buscar apps', spellcheck: 'false' });
  const grid = el('div', { class: 'merlim-grid', role: 'list' });
  const foot = el('div', { class: 'merlim-foot muted' });

  let exib = 'categoria', aberta = null;
  try { exib = localStorage.getItem(EXIB) || 'categoria'; } catch { /* sem armazenamento */ }
  if (!EXIBICOES.some(([v]) => v === exib)) exib = 'categoria';
  const ladrilho = (id, cls = 'merlim-mini') => {
    const n = el('span', { class: cls, style: `--tile:${TILE_COLORS[id] || 'var(--accent)'}`, 'aria-hidden': 'true' });
    n.innerHTML = iconSvg(id); // SVG estático do registro
    return n;
  };
  const menuApp = async (e, id) => {
    e.preventDefault();
    const { clientX: x, clientY: y } = e, mesa = await import('../desktop/mesa.js');
    popMenu(x, y, [{ label: 'Abrir', action: () => ctx.openApp(id) }, 'sep',
      { label: dock.isPinned(id) ? 'Remover da Dock' : 'Fixar na Dock', action: () => { dock.togglePin(id); paint(); } },
      { label: mesa.temApp(id) ? 'Tirar da Mesa' : 'Pôr na Mesa', action: () => mesa.alternarApp(id) }]);
  };
  const cartao = (id, running) => {
    const pinned = dock.isPinned(id);
    const icon = el('div', { class: 'merlim-ico' });
    icon.style.setProperty('--tile', TILE_COLORS[id] || TILE_FALLBACK);
    icon.innerHTML = iconSvg(id); // SVG estático do registro
    // Só o ícone/nome é arrastável: no WebKit, um botão dentro de um elemento `draggable` pode perder o
    // clique real do mouse (era o "Remover da Dock" que não respondia).
    return el('div', { class: 'merlim-app', role: 'listitem' },
      el('button', { class: 'merlim-open', 'aria-label': 'Abrir ' + APPS[id].title, title: 'Abrir, ou arraste para a Dock ou para a Mesa', draggable: 'true',
        onclick: () => ctx.openApp(id), oncontextmenu: (e) => menuApp(e, id),
        ondragstart: (e) => { e.dataTransfer.setData(dock.DRAG_TYPE, id); e.dataTransfer.effectAllowed = 'copy'; } },
      icon, el('span', { class: 'merlim-name', text: APPS[id].title })),
      el('span', { class: 'merlim-run', text: running.has(id) ? 'Aberto' : '' }),
      el('button', { class: 'btn merlim-pin', 'aria-pressed': String(pinned),
        text: pinned ? 'Remover da Dock' : 'Fixar na Dock',
        onclick: (e) => {
          e.stopPropagation();
          dock.togglePin(id);
          const nowPinned = dock.isPinned(id);
          if (!nowPinned && running.has(id)) toast(`${APPS[id].title} sai da Dock quando você fechar a janela (apps abertos sempre aparecem).`);
          else toast(nowPinned ? `${APPS[id].title} fixado na Dock.` : `${APPS[id].title} removido da Dock.`);
          paint();
        } }));
  };
  const exibBtn = el('button', { class: 'merlim-exib', 'aria-haspopup': 'menu', onclick: (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    popMenu(r.right - 180, r.bottom + 4, EXIBICOES.map(([v, t]) => ({ label: t, checked: exib === v, action: () => { exib = v; aberta = null; try { localStorage.setItem(EXIB, v); } catch { /* ok */ } paint(); } })));
  } });

  const paint = () => {
    clear(grid);
    const term = q.value.trim();
    const running = new Set(wm.list().map((w) => w.appId));
    exibBtn.textContent = `Exibição: ${EXIBICOES.find(([v]) => v === exib)[1]}`;
    exibBtn.append(el('span', { class: 'merlim-seta', 'aria-hidden': 'true', text: '⌄' }));
    grid.className = 'merlim-grid merlim-' + exib + (aberta ? ' merlim-aberta' : '');
    const grupos = agrupar(APPS, term);
    if (!grupos.length) { grid.append(el('div', { class: 'empty', text: 'Nenhum app encontrado.' })); return; }
    if (exib === 'grade' || (exib === 'categoria' && term)) {
      // com busca, a categoria mostra direto os cartões (como no Iniciar: o resultado importa mais que a pasta)
      // em ordem alfabética (pt-BR, "Á" junto de "A"), a mesma da Lista
      for (const { apps } of porLetra(APPS, term)) for (const id of apps) grid.append(cartao(id, running));
      return;
    }
    if (exib === 'lista') {
      for (const { letra, apps } of porLetra(APPS, term)) {
        grid.append(el('div', { class: 'merlim-letra', role: 'presentation', text: letra }),
          ...apps.map((id) => el('button', { class: 'merlim-linha', role: 'listitem', draggable: 'true', onclick: () => ctx.openApp(id), oncontextmenu: (e) => menuApp(e, id),
            ondragstart: (e) => { e.dataTransfer.setData(dock.DRAG_TYPE, id); e.dataTransfer.effectAllowed = 'copy'; } },
          ladrilho(id), el('span', { class: 'merlim-name', text: APPS[id].title }), running.has(id) ? el('span', { class: 'merlim-run', text: 'Aberto' }) : null)));
      }
      return;
    }
    const g = aberta && grupos.find((x) => x.id === aberta);
    if (g) {
      grid.append(el('div', { class: 'merlim-cat-cab' },
        el('button', { class: 'btn', text: '‹ Todos', onclick: () => { aberta = null; paint(); } }), el('h3', { text: g.nome }), el('span', { class: 'muted', text: `${g.apps.length} apps` })),
      ...g.apps.map((id) => cartao(id, running)));
      return;
    }
    for (const c of grupos) {
      grid.append(el('button', { class: 'merlim-cat', role: 'listitem', 'aria-label': `${c.nome}: ${c.apps.map((id) => APPS[id].title).join(', ')}`,
        title: c.apps.map((id) => APPS[id].title).join(', '), onclick: () => { aberta = c.id; paint(); } },
      el('span', { class: 'merlim-cat-grade' }, ...c.apps.slice(0, 4).map((id) => ladrilho(id)),
        c.apps.length > 4 ? el('span', { class: 'merlim-mais', text: `+${c.apps.length - 4}` }) : null),
      el('span', { class: 'merlim-cat-nome', text: c.nome })));
    }
  };

  // rodapé: conta e energia (como no Iniciar do Windows)
  const quem = el('button', { class: 'merlim-quem', title: 'Conta (Ajustes)' });
  const offConta = lockScreen.onAccount((a) => quem.replaceChildren(
    el('span', { class: 'merlim-avatar' }, avatarConteudo({ ...lockScreen.contaAtiva(), nome: a?.name }) || lockScreen.initials(a?.name)), el('span', { text: a?.name || 'Conta' })));
  if (!lockScreen.getAccount()) quem.replaceChildren(el('span', { class: 'merlim-avatar', text: '•' }), el('span', { text: 'Conta' }));
  quem.onclick = () => wm.open('settings', { payload: { section: 'conta' } });
  const energia = el('button', { class: 'merlim-energia', 'aria-label': 'Energia', title: 'Energia', onclick: (e) => {
    const power = async (action, msg, ok) => { if (msg && !(await confirmBox(msg, { ok, danger: false }))) return; try { await invoke('system_power', { action }); } catch (err) { toast(errMsg(err), true); } };
    const r = e.currentTarget.getBoundingClientRect();
    popMenu(r.right - 200, r.top - 8, [
      { label: 'Bloquear tela', kbd: '⌃⇧L', action: () => { if (!lockScreen.lock()) { toast('Defina uma senha em Ajustes › Conta para usar o bloqueio.'); wm.open('settings'); } } },
      { label: 'Suspender', action: () => power('sleep') },
      { label: 'Reiniciar…', action: () => power('restart', 'Reiniciar o Mac agora? O macOS pede para salvar o que estiver aberto nos outros apps.', 'Reiniciar') },
      { label: 'Desligar…', action: () => power('shutdown', 'Desligar o Mac agora? O macOS pede para salvar o que estiver aberto nos outros apps.', 'Desligar') },
    ], { anchor: 'bottom' });
  } });
  energia.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5v8"/><path d="M7 6.5a7.5 7.5 0 1 0 10 0"/></svg>'; // SVG estático

  const stats = async () => {
    try {
      const s = await invoke('system_stats');
      const mem = s.rss_kb ? `${(s.rss_kb / 1024).toFixed(0)} MB em uso pelo processo principal` : 'Memória do processo indisponível';
      foot.textContent = [mem, s.tabs_live != null ? `${s.tabs_live} abas ativas, ${s.tabs_hibernated ?? 0} hibernadas` : '', s.note].filter(Boolean).join(' · ');
    } catch { foot.textContent = 'Consumo indisponível.'; }
  };

  q.addEventListener('input', paint);
  const appsView = el('div', { class: 'merlim-apps' },
    el('div', { class: 'merlim-todos' }, el('strong', { text: 'Todos' }), exibBtn), grid,
    el('div', { class: 'merlim-rodape' }, quem, energia), foot);
  const utilsView = el('div', { class: 'merlim-utils-host', hidden: true });
  const tabBtn = (id, label) => el('button', { class: 'seg-btn merlim-tab', role: 'tab', 'aria-selected': 'false', 'data-tab': id, text: label, onclick: () => show(id) });
  const tabs = el('div', { class: 'seg merlim-tabs', role: 'tablist', 'aria-label': 'Merlim' }, tabBtn('apps', 'Apps'), tabBtn('utilidades', 'Utilidades'));
  async function show(id, tool) {
    tabs.querySelectorAll('.merlim-tab').forEach((b) => { const on = b.dataset.tab === id; b.setAttribute('aria-selected', String(on)); b.setAttribute('aria-pressed', String(on)); });
    appsView.hidden = id !== 'apps'; q.hidden = id !== 'apps';
    utilsView.hidden = id !== 'utilidades';
    if (id === 'utilidades') {
      if (!utils) { utils = await import('./merlim-utils.js'); await utils.mount(utilsView, ctx); }
      if (tool) utils.open(tool);
    }
  }
  setTab = show;
  root.append(el('div', { class: 'merlim' },
    el('div', { class: 'merlim-head' }, el('h2', { text: 'Merlim' }), tabs, q),
    appsView, utilsView));
  const p = ctx?.payload;
  show(p?.tab === 'utilidades' ? 'utilidades' : 'apps', p?.tool);
  paint(); stats();
  timer = setInterval(wm.soVisivel(root, stats), 5000);
  // redesenha só se a lista de apps abertos mudou (foco de janela não muda nada aqui)
  let abertos = '';
  const onChange = () => { const a = wm.list().map((w) => w.appId).sort().join(); if (a !== abertos) { abertos = a; paint(); } };
  wm.bus.addEventListener('change', onChange);
  offChange = () => { wm.bus.removeEventListener('change', onChange); offConta(); };
  q.focus();
}

export function onOpen(opts) { if (opts?.payload?.tab) setTab?.(opts.payload.tab, opts.payload.tool); }
export function unmount() { clearInterval(timer); timer = null; offChange?.(); offChange = null; utils?.unmount(); utils = null; setTab = null; }
