// Albion (decisões #73, #75, #76, #109 e #110): a notch do alto da tela, no centro, só com a hora. Passar o mouse (ou clicar) abre o painel
// com as abas Hoje, Controles, Arquivos, Copiados e Calculadora, que só carrega no primeiro uso (notch.js). Aqui ficam a notch fechada
// (lupa, hora e energia, com no máximo um sinal de cada lado da hora), o menu do sistema (botão de energia) e os atalhos de janela.
import { invoke, listen, pickFile } from '../api.js';
import * as missao from './missao.js';
import * as modo from './modo.js';
import { el, confirmBox, toast, errMsg, usarCss } from '../util.js';
import * as wm from '../windows/wm.js';
import { rotuloBarra, ymd } from './calendario-core.js';
import { proximo, anel } from './notch-core.js';
import { popMenu } from './menu.js';
import { recentes as recentesDe } from '../files/recentes.js';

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
  const power = async (action, msg, ok) => {
    if (msg && !(await confirmBox(msg, { ok, danger: false }))) return;
    try { await invoke('system_power', { action }); } catch (e) { toast(errMsg(e), true); }
  };
  const settingsAt = (section, check = false) => wm.open('settings', { payload: { section, check } });
  const clock = el('button', { class: 'mb-clock', 'aria-label': 'Abrir a Albion', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' });
  // notch fechada: lupa (⌘K) à esquerda, hora no centro, energia (menu do sistema) à direita; os sinais ficam junto da hora
  const acao = (nome, desenho) => { const b = el('button', { class: 'mb-acao', type: 'button', title: nome, 'aria-label': nome }); b.innerHTML = SVG(desenho); return b; }; // SVG estático
  const lupa = acao('Buscar (⌘K)', '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>');
  const energia = acao('Sistema: bloquear, suspender, desligar e ajustes', '<path d="M12 4v7.5"/><path d="M7.4 7a7 7 0 1 0 9.2 0"/>');
  energia.setAttribute('aria-haspopup', 'menu'); energia.setAttribute('aria-expanded', 'false');
  const esq = el('span', { class: 'mb-sinais' }), dir = el('span', { class: 'mb-sinais' });
  const toca = el('div', { class: 'mb-notch' }, el('span', { class: 'mb-lado' }, lupa, esq), clock, el('span', { class: 'mb-lado dir' }, dir, energia));
  bar.replaceChildren(toca);
  bar.setAttribute('data-tauri-drag-region', '');

  const aplicar = async (patch) => {
    try { const st = await invoke('settings_set', { patch }); document.dispatchEvent(new CustomEvent('exc-apply', { detail: st })); } catch (e) { toast(errMsg(e), true); }
  };
  const cfg = () => wm.ctxBase.settings?.() || {};
  const abrirArquivo = async () => {
    const p = await pickFile().catch(() => null);
    if (p) wm.ctxBase.openFile(p);
  };
  const recentes = () => recentesDe({ n: 12 }).map((x) => x.p);
  const atalhos = [['⌘K', 'Busca universal'], ['⌥Espaço', 'Nova rápida'], ['⌘T', 'Nova aba na Avalon'], ['⌘L', 'Barra de endereço'], ['⌘W', 'Fechar aba ou janela'],
    ['⌘O', 'Abrir arquivo'], ['⌘M', 'Minimizar janela'], ['⌃⌘↑', 'Maximizar / restaurar'], ['⌃⌘F', 'Modo foco'], ['⌃⌘E', 'Modo Excalibur'], ['Segure Esc', 'Sair do Modo Excalibur'], ['⇧⇧', 'Visão geral das janelas'], ['⌃⌥D', 'Mostrar a Mesa'], ['⌃⌘← / ⌃⌘→', 'Encaixar à esquerda / direita'], ['⌘,', 'Ajustes'], ['⌃⇧L', 'Bloquear tela'], ['⌘?', 'Guia']];

  // Menu do sistema, no botão de energia da Albion (decisão #110). Os menus de cada app ficam no clique direito do
  // ícone dele na Dock; Editar e Janela ficam nos atalhos de teclado, nos botões da janela e no menu nativo.
  const sistema = () => [
    { label: 'Bloquear a tela', kbd: '⌃⇧L', action: lock },
    { label: 'Suspender', action: () => power('sleep') },
    { label: 'Reiniciar…', action: () => power('restart', 'Reiniciar o Mac agora? O macOS pede para salvar o que estiver aberto nos outros apps.', 'Reiniciar') },
    { label: 'Desligar…', action: () => power('shutdown', 'Desligar o Mac agora? O macOS pede para salvar o que estiver aberto nos outros apps.', 'Desligar') },
    'sep',
    modo.itemMenu(),
    { label: 'Janelas e espaços', items: () => missao.itensMenu() },
    { label: 'Atalhos de teclado', items: atalhos.map(([k, t]) => ({ label: t, kbd: k, disabled: true })) },
    'sep',
    { label: 'Configurações do sistema…', kbd: '⌘,', action: openSettings },
    { label: 'Ajustes da Albion…', action: () => settingsAt('albion') },
    { label: 'Guia do Excalibur', kbd: '⌘?', action: () => wm.open('help') },
    { label: 'Sobre este Excalibur', action: () => import('./sobre.js').then((m) => m.abrir()) }, // janela própria, sob demanda (#156)
    { label: 'Atualização de software…', action: () => settingsAt('sobre', true) },
  ];
  // atalhos tratados aqui (o menu nativo já cuida de ⌘T, ⌘W, ⌘L, ⌘K, ⌃⌘↑ e ⌃⌘F, que valem também numa página da Avalon)
  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey) return;
    const w = wm.focusedWin();
    if (e.metaKey && !e.ctrlKey && e.key === '?') { e.preventDefault(); wm.open('help'); } // ⌘? (⌘⇧/): o Guia (decisão #136)
    else if (e.metaKey && !e.ctrlKey && !e.shiftKey && e.code === 'KeyO') { e.preventDefault(); abrirArquivo(); }
    else if (e.metaKey && !e.ctrlKey && !e.shiftKey && e.code === 'KeyM' && w) { e.preventDefault(); wm.minimize(w.id); }
    else if (e.metaKey && e.ctrlKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && w) { e.preventDefault(); wm.snap(w.id, e.key === 'ArrowLeft' ? 'w' : 'e'); }
  });

  // tinta da hora em repouso, conforme o papel de parede atrás dela (#248); depois da Dock pintada, sem pesar no boot
  const tingir = async () => {
    const { imagemDaMesa, tintaEm } = await import('./tinta.js'), im = await imagemDaMesa(), r = clock.getBoundingClientRect();
    // com uma janela maximizada, a hora fica sobre a barra dela: cor do tema
    const t = bar.classList.contains('cheia') ? '' : im && r.width ? tintaEm(im, r) : document.getElementById('desktop').dataset.tinta;
    if (t) bar.dataset.tinta = t; else delete bar.dataset.tinta;
  };
  let pedido = 0;
  const tingirLogo = () => { cancelAnimationFrame(pedido); pedido = requestAnimationFrame(() => tingir().catch(() => {})); };
  setTimeout(tingirLogo, 0); document.addEventListener('exc-settings', tingirLogo); addEventListener('resize', tingirLogo);

  // com uma janela maximizada na mesa, a barra dela ocupa a faixa do topo (decisão #117): a faixa deixa passar o clique
  // e só a notch continua dela; senão, a faixa mostra o papel de parede e arrasta a janela do Excalibur
  const faixa = () => {
    const antes = bar.classList.contains('cheia'), cheia = wm.list().some((w) => w.state === 'max' && w.espaco === wm.espacos().atual);
    if (antes !== cheia) { bar.classList.toggle('cheia', cheia); tingirLogo(); }
  };
  wm.bus.addEventListener('change', faixa); wm.bus.addEventListener('geometry', faixa); faixa();

  // ====================== notch ======================
  const comEstilo = (b) => { b.hidden = true; usarCss('sob-demanda/albion-sinais').then(() => { b.hidden = false; }); }; // o sinal só aparece já desenhado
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
      b.append(el('span', { text: String(p.min) })); comEstilo(b); esq.append(b);
    }
  };
  const agenda = async () => {
    const d = new Date(), k = (n) => ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
    eventos = (await invoke('agenda_range', { from: k(0) + 'T00:00', to: k(2) + 'T00:00' }).catch(() => [])) || [];
    tick();
  };
  tick();
  setTimeout(() => { tick(); setInterval(tick, 60000); }, (60 - new Date().getSeconds()) * 1000);

  let espera = 0;
  const vivos = new Set();
  let mostrado = '';
  const sinal = (k, on) => {
    if (on) vivos.add(k); else vivos.delete(k);
    const n = Object.keys(SINAIS).find((x) => vivos.has(x)) || '';
    if (n === mostrado) return;
    mostrado = n; dir.replaceChildren();
    if (!n) return;
    const [nome, vai, desenho] = SINAIS[n], b = el('button', { class: 'mb-sinal ' + n, 'data-vai': vai, title: nome, 'aria-label': nome });
    b.innerHTML = desenho; comEstilo(b); dir.append(b); // SVG estático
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

  lupa.addEventListener('click', (e) => { e.stopPropagation(); clearTimeout(espera); openSearch(); });
  energia.addEventListener('click', (e) => {
    e.stopPropagation(); clearTimeout(espera);
    const r = energia.getBoundingClientRect();
    energia.setAttribute('aria-expanded', 'true');
    popMenu(r.right - 230, r.bottom + 6, sistema(), { onClose: () => energia.setAttribute('aria-expanded', 'false') });
  });
  const api = { toca, clock, sistema, recentes, cfg, aplicar, abrirArquivo, openSettings: () => settingsAt('albion'), openSearch, lock, reler: agenda, visto: () => sinal('erro', false) };
  const painel = () => Promise.all([import('./notch.js'), usarCss('sob-demanda/notch')]).then(([m]) => m);
  const alvo = () => toca.querySelector('[data-vai]:hover, [data-vai]:focus')?.dataset.vai; // parar num sinal abre a aba dele
  // parar na hora (ou num sinal) abre o painel; parar na lupa ou na energia, não
  toca.addEventListener('pointerover', (e) => {
    if (e.target.closest('.mb-acao')) { clearTimeout(espera); return; }
    if (document.getElementById('notch') || document.querySelector('.menu')) return;
    if (e.buttons || cfg().albion_hover === false) return; // arrastando uma janela por baixo
    if (performance.now() - (api.fechada || -1e3) < 300) return; // a Albion fechou debaixo do mouse parado: não reabre sozinha
    clearTimeout(espera);
    const m = painel(); // já vai carregando; abre só se o ponteiro parar aqui
    espera = setTimeout(() => m.then((x) => { if (toca.matches(':hover') && !toca.querySelector('.mb-acao:hover')) x.abrir(api, false, alvo()); }), 90);
  });
  toca.addEventListener('pointerleave', () => clearTimeout(espera));
  toca.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); painel().then((m) => m.volume(e)); } }, { passive: false });
  toca.addEventListener('contextmenu', (e) => { e.preventDefault(); clearTimeout(espera); popMenu(e.clientX, e.clientY, [{ label: 'Calculadora', action: () => abrirEm('calculadora') }, 'sep', { label: 'Ajustes da Albion…', action: () => settingsAt('albion') }]); });
  const abrirEm = (aba) => painel().then((m) => m.abrir(api, true, aba));
  document.addEventListener('albion', (e) => abrirEm(e.detail));
  // Ctrl ou ⌘ duas vezes abre e fecha a Albion, como Shift duas vezes abre a visão geral (decisão #195)
  import('./missao-core.js').then(({ teclaDupla }) => {
    const duplo = teclaDupla(['Control', 'Meta']);
    addEventListener('keydown', (e) => { duplo('down', e.key, e.timeStamp, e.repeat); }, true);
    addEventListener('keyup', (e) => { if (duplo('up', e.key, e.timeStamp) && !document.body.matches('.locked, .visao')) painel().then((m) => m.alternar(api)); }, true);
    addEventListener('blur', () => duplo('down', '', 0));
  });
  document.addEventListener('exc-settings', tick);
  toca.addEventListener('click', (e) => { clearTimeout(espera); const vai = e.target.closest('[data-vai]')?.dataset.vai; painel().then((m) => m.alternar(api, vai)); });
}
