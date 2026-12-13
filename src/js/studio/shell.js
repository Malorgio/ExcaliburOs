// Casca dos editores do Estúdio: barra de menus dentro da janela, barra de opções, barra de ferramentas com grupos,
// abas de documento, painéis encaixáveis e atalhos. Cada editor só fornece dados e funções.
import { invoke } from '../api.js';
import { el, clear } from '../util.js';
import { popMenu, closeMenu } from '../desktop/menu.js';
import { icone, btnIcone } from './ui.js';
import { porAtalhos, atalhosDe } from './comum.js';
import { executar, itensMenu, tabelaAtalhos, acharAtalho, ferramentaDaTecla, moverPainel } from './shell-core.js';

const EM_CAMPO = (t) => !!t?.closest?.('input:not([type=range]):not([type=checkbox]), textarea:not(.es-foco), select, [contenteditable=true]');
const SETA = '<path d="M9 6l6 6-6 6"/>';

/**
 * cfg: { id, menus, comandos, dinamicos, atalhos: [[kbd, id, args]], grupos: [[{id,nome,tecla,icone,pronta}]], paineis: {id:{titulo,icone,montar(el)}},
 *        layout: { icones: [[ids]], grupos: [{abas,ativa}] }, opcoes(ferramenta) → nós, rodape: nó, aoTrocar(ferramenta), abas() → [{nome,ativa,sujo}],
 *        trocarAba(i), fecharAba(i), teclas(e, emCampo) → true se tratou, colar(e) }
 */
export function criarCasca(root, cfg, app) {
  const K = `studio-${cfg.id}-paineis`;
  const padrao = () => JSON.parse(JSON.stringify(cfg.layout));
  let lay = padrao();
  try { const s = JSON.parse(localStorage.getItem(K)); if (s?.grupos && s?.icones) lay = { icones: s.icones.map((g) => g.filter((p) => cfg.paineis[p])).filter((g) => g.length), grupos: s.grupos.map((g) => ({ ...g, abas: g.abas.filter((p) => cfg.paineis[p]) })).filter((g) => g.abas.length) }; } catch { /* layout padrão */ }
  const travado = () => localStorage.getItem(K + '-trava') === '1';
  const guardar = () => localStorage.setItem(K, JSON.stringify(lay));
  let ferramenta = cfg.inicial, opcoesDe = null;
  const visivel = {};

  const menus = el('div', { class: 'es-menus', role: 'menubar', 'aria-label': 'Menus do editor' });
  const opcoes = el('div', { class: 'es-opcoes', role: 'toolbar', 'aria-label': 'Opções da ferramenta' });
  const ferr = el('div', { class: 'es-ferr', role: 'toolbar', 'aria-label': 'Ferramentas', 'aria-orientation': 'vertical' });
  const abas = el('div', { class: 'es-abas', role: 'tablist', 'aria-label': 'Documentos abertos' });
  const palco = el('div', { class: 'es-palco' });
  const foco = el('textarea', { class: 'es-foco', 'aria-label': 'Área de trabalho', tabindex: '0', autocomplete: 'off', spellcheck: 'false' });
  const status = el('div', { class: 'es-status' });
  const colIcones = el('div', { class: 'es-icones' }), dock = el('div', { class: 'es-dock' });
  const no = el('div', { class: `es es-${cfg.id}` }, menus, opcoes, el('div', { class: 'es-corpo' }, ferr, el('div', { class: 'es-centro' }, abas, palco, status), colIcones, dock), foco);
  root.append(no);

  // ---------- menus
  let aberto = null, fechouEm = 0, fechou = null;
  function abrirMenu(b, m) {
    aberto = b; b.classList.add('on');
    const r = b.getBoundingClientRect();
    popMenu(r.left, r.bottom + 2, itensMenu(m.items, cfg.comandos, app, cfg.dinamicos), { onClose: () => { b.classList.remove('on'); if (aberto === b) aberto = null; fechou = b; fechouEm = performance.now(); focar(); } });
  }
  cfg.menus.forEach((m) => {
    const b = el('button', { type: 'button', role: 'menuitem', 'aria-haspopup': 'menu', text: m.label });
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); if (fechou === b && performance.now() - fechouEm < 60) return; abrirMenu(b, m); });
    b.addEventListener('keydown', (e) => { if (['Enter', ' ', 'ArrowDown'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); abrirMenu(b, m); } });
    b.addEventListener('mouseenter', () => { if (aberto && aberto !== b) { closeMenu(); aberto.classList.remove('on'); abrirMenu(b, m); } });
    menus.append(b);
  });

  // ---------- ferramentas
  const achar = (id) => id && cfg.grupos.flat().find((t) => t.id === id);
  function pintarFerramentas() {
    clear(ferr);
    cfg.grupos.forEach((g, i) => {
      if (!g.length) return;
      if (g[0] === 'sep') { ferr.append(el('hr')); return; }
      const t = g.find((x) => x.id === ferramenta) || achar(visivel[i]) || g.find((x) => x.pronta !== false) || g[0];
      const b = btnIcone(t.icone, t.nome + (t.tecla ? ` (${t.tecla})` : ''), null, { class: (t.id === ferramenta ? 'on' : '') + (g.length > 1 ? ' grupo' : ''), 'data-tool': t.id, 'aria-pressed': String(t.id === ferramenta) });
      if (t.pronta === false) b.setAttribute('aria-disabled', 'true');
      const lista = () => { const r = b.getBoundingClientRect(); popMenu(r.right + 2, r.top, g.map((x) => ({ label: x.nome, kbd: x.tecla, checked: x.id === t.id, disabled: x.pronta === false, action: () => usar(x.id) })), { onClose: focar }); };
      let tempo;
      b.addEventListener('pointerdown', (e) => { if (e.button === 2) return; e.preventDefault(); if (g.length > 1) tempo = setTimeout(() => { tempo = null; lista(); }, 320); });
      b.addEventListener('pointerup', () => { clearTimeout(tempo); });
      b.addEventListener('click', (e) => { if (g.length > 1 && tempo === null) { tempo = undefined; return; } if (e.altKey) { const p = g.filter((x) => x.pronta !== false), k = p.findIndex((x) => x.id === t.id); usar(p[(k + 1) % p.length].id); } else if (t.pronta !== false) usar(t.id); else if (g.length > 1) lista(); });
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); if (g.length > 1) lista(); });
      b.addEventListener('dblclick', () => cfg.duplo?.(t.id));
      ferr.append(b);
    });
    if (cfg.rodape) ferr.append(cfg.rodape);
  }
  function usar(id) {
    const t = achar(id);
    if (!t || t.pronta === false) return;
    const antes = ferramenta;
    ferramenta = id;
    cfg.grupos.forEach((g, i) => { if (g.some((x) => x.id === id)) visivel[i] = id; });
    pintarFerramentas(); cfg.aoTrocar?.(id, antes); pintarOpcoes(); focar();
  }
  function pintarOpcoes() { opcoesDe = ferramenta; clear(opcoes); const t = achar(ferramenta); if (t) opcoes.append(el('span', { class: 'es-op-ic', title: t.nome }, icone(t.icone))); for (const n of cfg.opcoes?.(ferramenta) || []) if (n) opcoes.append(n); }

  // ---------- abas
  function pintarAbas() {
    const l = cfg.abas?.() || [];
    clear(abas); abas.hidden = !l.length;
    l.forEach((d, i) => abas.append(el('div', { class: 'es-aba' + (d.ativa ? ' on' : ''), role: 'tab', 'aria-selected': String(!!d.ativa), title: d.nome, onpointerdown: (e) => { if (!e.target.closest('button')) cfg.trocarAba(i); } },
      el('span', { text: d.nome + (d.sujo ? ' *' : '') }), btnIcone('<path d="M7 7l10 10M17 7L7 17"/>', 'Fechar ' + d.nome, () => cfg.fecharAba(i)))));
  }

  // ---------- painéis
  const vivos = new Map(); // id → { no, atualizar }
  const painel = (id) => {
    if (!vivos.has(id)) { const n = el('div', { class: 'es-painel', 'data-painel': id }); const r = cfg.paineis[id].montar(n, app) || {}; vivos.set(id, { no: n, ...r }); }
    return vivos.get(id);
  };
  let flut = null;
  function fecharFlut() { flut?.veu.remove(); flut = null; colIcones.querySelectorAll('.on').forEach((b) => b.classList.remove('on')); }
  function abrirFlut(id, botao) {
    const eraEste = flut?.id === id; fecharFlut(); if (eraEste) return;
    const p = painel(id), r = botao?.getBoundingClientRect(), h = no.getBoundingClientRect();
    const veu = el('div', { class: 'es-flut', style: `top:${r ? Math.min(r.top - h.top, h.height - 320) : 80}px;right:${r ? h.right - r.left + 4 : 300}px` }, cabPainel({ abas: [id], ativa: id }, -1), p.no);
    no.append(veu); flut = { id, veu }; botao?.classList.add('on'); p.atualizar?.();
  }
  let arrasto = null;
  function cabPainel(g, gi) {
    const cab = el('div', { class: 'es-pn-cab', role: 'tablist' });
    for (const id of g.abas) {
      const t = el('button', { type: 'button', role: 'tab', class: id === g.ativa ? 'on' : '', 'aria-selected': String(id === g.ativa), text: cfg.paineis[id].titulo, draggable: String(!travado()) });
      t.addEventListener('click', () => { if (gi < 0) return; if (g.ativa === id && g.fechado) g.fechado = false; g.ativa = id; guardar(); pintarDock(); });
      t.addEventListener('dblclick', () => { if (gi < 0) return; g.fechado = !g.fechado; guardar(); pintarDock(); });
      t.addEventListener('dragstart', (e) => { arrasto = id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); });
      t.addEventListener('dragend', () => { arrasto = null; dock.querySelectorAll('.alvo,.alvo-novo').forEach((x) => x.classList.remove('alvo', 'alvo-novo')); });
      cab.append(t);
    }
    cab.append(el('span', { class: 'grow' }), btnIcone('<path d="M5 7h14M5 12h14M5 17h14"/>', 'Menu do painel', (e) => {
      const r = e.currentTarget.getBoundingClientRect(), extra = cfg.paineis[g.ativa].menu?.(app) || [];
      popMenu(r.left, r.bottom + 2, [...extra, ...(extra.length ? ['sep'] : []), { label: gi < 0 ? 'Encaixar na lateral' : 'Recolher em ícone', action: () => { const id = g.ativa; tirar(id); if (gi < 0) lay.grupos.push({ abas: [id], ativa: id }); else lay.icones.push([id]); fecharFlut(); guardar(); pintarDock(); } }, { label: 'Fechar painel', action: () => { tirar(g.ativa); fecharFlut(); guardar(); pintarDock(); } }]);
    }));
    return cab;
  }
  const tirar = (id) => { lay.grupos = lay.grupos.map((x) => ({ ...x, abas: x.abas.filter((a) => a !== id) })).filter((x) => x.abas.length).map((x) => ({ ...x, ativa: x.abas.includes(x.ativa) ? x.ativa : x.abas[0] })); lay.icones = lay.icones.map((x) => x.filter((a) => a !== id)).filter((x) => x.length); };
  function soltarEm(n, gi) {
    const novo = (e) => { const r = n.getBoundingClientRect(); return e.clientY > r.bottom - Math.min(24, r.height / 3); };
    n.addEventListener('dragover', (e) => { if (!arrasto) return; e.preventDefault(); n.classList.toggle('alvo-novo', novo(e)); n.classList.toggle('alvo', !novo(e)); });
    n.addEventListener('dragleave', () => n.classList.remove('alvo', 'alvo-novo'));
    n.addEventListener('drop', (e) => {
      if (!arrasto) return; e.preventDefault(); const id = arrasto, nv = novo(e), alvo = lay.grupos[gi];
      fecharFlut(); lay.icones = lay.icones.map((x) => x.filter((a) => a !== id)).filter((x) => x.length);
      if (alvo.abas.length === 1 && alvo.abas[0] === id) return;
      lay.grupos = moverPainel(lay.grupos, id, nv ? gi + 1 : gi, nv); guardar(); pintarDock();
    });
  }
  // Pouca largura (#244): os painéis viram ícones e abrem por cima, para sobrar tela de desenho. Não muda o espaço de
  // trabalho guardado: com a janela larga, voltam como estavam.
  let estreito = false;
  function pintarDock() {
    clear(dock); clear(colIcones);
    const icones = estreito ? [...lay.grupos.map((g) => g.abas), ...lay.icones] : lay.icones;
    colIcones.hidden = !icones.length; dock.hidden = estreito || !lay.grupos.length;
    icones.forEach((g, i) => { if (i) colIcones.append(el('hr')); for (const id of g) { const b = btnIcone(cfg.paineis[id].icone, cfg.paineis[id].titulo, () => abrirFlut(id, b)); colIcones.append(b); } });
    if (!estreito) lay.grupos.forEach((g, gi) => {
      const n = el('section', { class: 'es-pn' + (g.fechado ? ' fechado' : '') + (cfg.paineis[g.ativa].cresce ? ' cresce' : ''), 'aria-label': cfg.paineis[g.ativa].titulo }, cabPainel(g, gi));
      if (!g.fechado) { const p = painel(g.ativa); n.append(p.no); p.atualizar?.(); }
      soltarEm(n, gi); dock.append(n);
    });
  }
  const painelVisivel = (id) => (!estreito && lay.grupos.some((g) => g.ativa === id && !g.fechado)) || flut?.id === id;
  function mostrarPainel(id, alternar = true) {
    if (!cfg.paineis[id]) return;
    if (estreito) { if (flut?.id !== id || alternar) abrirFlut(id, [...colIcones.querySelectorAll('button')].find((x) => x.title === cfg.paineis[id].titulo)); return; }
    const g = lay.grupos.find((x) => x.abas.includes(id));
    if (g) { if (alternar && g.ativa === id && !g.fechado) { tirar(id); } else { g.ativa = id; g.fechado = false; } }
    else if (lay.icones.some((x) => x.includes(id))) { const b = [...colIcones.querySelectorAll('button')].find((x) => x.title === cfg.paineis[id].titulo); abrirFlut(id, b); return; }
    else lay.grupos.splice(Math.max(0, lay.grupos.length - 1), 0, { abas: [id], ativa: id });
    guardar(); pintarDock();
  }
  let pend = 0;
  /** Atualiza os painéis visíveis (um quadro por vez). */
  function atualizar() { if (pend) return; pend = requestAnimationFrame(() => { pend = 0; for (const [id, p] of vivos) if (p.no.isConnected) p.atualizar?.(id); }); }

  // ---------- teclado e foco
  const janelaApp = root.closest('.win');
  // dentro do Estúdio, o editor fora de vista fica `inert` (suite.js) e não escuta teclado, colar nem o menu do macOS
  const ativa = () => (janelaApp ? janelaApp.classList.contains('focused') : true) && no.isConnected && !no.closest('[inert]');
  function focar() { if (!no.querySelector('.es-veu:not(.livre)') && !no.querySelector('[data-editando]')) foco.focus({ preventScroll: true }); }
  porAtalhos(cfg.menus, cfg.grupos, atalhosDe(cfg.id)); let tabela = tabelaAtalhos(cfg.menus, cfg.atalhos);
  function tecla(e) {
    if (!ativa() || document.querySelector('.menu')) return;
    const campo = EM_CAMPO(e.target), dlg = !!no.querySelector('.es-veu:not(.livre)');
    if (campo && e.metaKey && !e.ctrlKey && !e.altKey) { // o menu nativo do Estúdio não tem estes; o campo continua com eles
      const c = { KeyZ: e.shiftKey ? 'redo' : 'undo', KeyA: 'selectAll', KeyC: 'copy', KeyX: 'cut' }[e.code];
      if (c) { if (!(e.target.closest('[data-editando]') && cfg.teclas?.(e, true))) document.execCommand(c); e.preventDefault(); e.stopImmediatePropagation(); return; }
    }
    if (dlg) return;
    if (cfg.teclas?.(e, campo)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (campo && !e.metaKey && !e.ctrlKey && !/^F\d/.test(e.key)) return;
    if (e.metaKey && e.code === 'KeyV' && !e.shiftKey && !e.altKey) return; // chega como evento "paste" (com o conteúdo do sistema)
    const i = acharAtalho(tabela, e, cfg.comandos, app);
    if (i) { e.preventDefault(); e.stopImmediatePropagation(); executar(app, cfg.comandos, i); return; }
    if (i === false) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (campo || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Tab') { e.preventDefault(); e.stopImmediatePropagation(); no.classList.toggle(e.shiftKey ? 'sem-dock' : 'sem-paineis'); cfg.redimensionou?.(); return; }
    const t = ferramentaDaTecla(cfg.grupos, e.key === '\\' ? '\\' : e.key, ferramenta, visivel, e.shiftKey || app.pref?.shiftFerr === false);
    if (t && e.key.length === 1) { e.preventDefault(); e.stopImmediatePropagation(); usar(t); }
  }
  const solta = (e) => { if (ativa()) cfg.soltou?.(e); };
  const colou = (e) => { if (!ativa() || EM_CAMPO(e.target) || no.querySelector('.es-veu:not(.livre)')) return; e.preventDefault(); cfg.colar?.(e); foco.value = ''; };
  addEventListener('keydown', tecla, true); addEventListener('keyup', solta, true); addEventListener('paste', colou, true);
  foco.addEventListener('input', () => { foco.value = ''; });
  palco.addEventListener('pointerdown', () => setTimeout(focar, 0));
  no.addEventListener('pointerdown', (e) => { if (flut && app.pref?.recolher !== false && !e.target.closest('.es-flut,.es-icones,.es-veu')) fecharFlut(); });

  // menu nativo do macOS só enquanto esta janela está em foco (decisão #100)
  let nativo = null;
  const ajustarNativo = () => { const a = ativa() && document.hasFocus(); if (a === nativo) return; nativo = a; invoke('studio_menu', { ativo: a }).catch(() => {}); };
  const obs = new MutationObserver(() => { ajustarNativo(); if (ativa()) focar(); });
  if (janelaApp) obs.observe(janelaApp, { attributes: true, attributeFilter: ['class'] });
  addEventListener('focus', ajustarNativo); addEventListener('blur', ajustarNativo);
  const colunas = () => { ferr.classList.remove('duas'); ferr.classList.toggle('duas', ferr.scrollHeight > ferr.clientHeight + 1); }; // sem altura para uma coluna, usa duas
  const ro = new ResizeObserver(() => {
    const w = no.clientWidth, e = w > 0 && w < 700;
    if (e !== estreito) requestAnimationFrame(() => { estreito = e; fecharFlut(); pintarDock(); }); // fora do aviso, para não reentrar nele
    requestAnimationFrame(colunas); cfg.redimensionou?.();
  });
  ro.observe(palco);

  pintarFerramentas(); pintarDock(); pintarAbas(); ajustarNativo(); setTimeout(focar, 60);

  return {
    menus: cfg.menus, grupos: cfg.grupos, no, palco, status, foco, focar, usar, atualizar, pintarAbas, pintarFerramentas, pintarOpcoes, mostrarPainel, painelVisivel,
    ferramenta: () => ferramenta, opcoesDe: () => opcoesDe, abrirFlut,
    temPainel: (id) => lay.grupos.some((g) => g.abas.includes(id)) || lay.icones.some((g) => g.includes(id)),
    layout(novo) { if (novo) { lay = JSON.parse(JSON.stringify(novo)); guardar(); fecharFlut(); pintarDock(); } return lay; },
    redefinir() { lay = padrao(); guardar(); fecharFlut(); pintarDock(); },
    reatalhos() { tabela = tabelaAtalhos(cfg.menus, cfg.atalhos); pintarFerramentas(); },
    travar(v) { if (v !== undefined) { localStorage.setItem(K + '-trava', v ? '1' : ''); pintarDock(); } return travado(); },
    ativar() { ajustarNativo(); if (ativa()) { atualizar(); focar(); } },
    destruir() {
      removeEventListener('keydown', tecla, true); removeEventListener('keyup', solta, true); removeEventListener('paste', colou, true);
      removeEventListener('focus', ajustarNativo); removeEventListener('blur', ajustarNativo); obs.disconnect(); ro.disconnect();
      if (nativo) invoke('studio_menu', { ativo: false }).catch(() => {});
      cfg.aoDestruir?.(); no.remove();
    },
  };
}
export { SETA };
