// Painel da notch (decisão #73): o que antes ficava espalhado pela barra, em cinco abas com ícones.
// Tudo lê ou muda algo de verdade: Agenda e lembretes, menus do app em foco, controles do Mac, estante, downloads e
// histórico de cópias. Abre ao parar o mouse na notch e fecha ao sair; com um clique, fica aberto até clicar fora ou Esc.
import { invoke } from '../api.js';
import { el, clear, toast, errMsg } from '../util.js';
import * as wm from '../windows/wm.js';
import { APPS, iconSvg } from '../windows/registry.js';
import { closeMenu } from './menu.js';
import { gradeMes, somarMeses, ymd, diaSemana, MESES, DIAS_SEMANA } from './calendario-core.js';

const ico = (d) => { const s = el('span', { class: 'nt-ic', 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 24 24">${d}</svg>`; return s; }; // SVG estático deste arquivo
const IC = {
  hoje: '<rect x="4" y="5.5" width="16" height="14.5" rx="3"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
  menus: '<path d="M4.5 7h15M4.5 12h15M4.5 17h9"/>',
  controles: '<path d="M4 8h9M17 8h3M4 16h3M11 16h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>',
  arquivos: '<path d="M12 4v9M8.5 9.5L12 13l3.5-3.5M4 13.5V17a2.5 2.5 0 0 0 2.5 2.5h11A2.5 2.5 0 0 0 20 17v-3.5"/>',
  copiados: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.5"/><path d="M15.5 8.5v-2A2.5 2.5 0 0 0 13 4H6.5A2.5 2.5 0 0 0 4 6.5V13a2.5 2.5 0 0 0 2.5 2.5h2"/>',
  busca: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
  ajustes: '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3M6 6l2.1 2.1M15.9 15.9L18 18M18 6l-2.1 2.1M8.1 15.9L6 18"/>',
  cadeado: '<rect x="5.5" y="11" width="13" height="9" rx="2.5"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>',
  wifi: '<path d="M3 9.5a13.5 13.5 0 0 1 18 0M6 13a9 9 0 0 1 12 0M9 16.2a4.6 4.6 0 0 1 6 0M12 19.5h.01"/>',
  bt: '<path d="M7 7.5l10 9-5 4.5V3l5 4.5-10 9"/>',
  cafe: '<path d="M5 9.5h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 11h1.5a2.5 2.5 0 0 1 0 5H16M8.5 4v2.5M12.5 4v2.5"/>',
  tema: '<path d="M19.5 14A8 8 0 0 1 10 4.5 8 8 0 1 0 19.5 14z"/>',
  escudo: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  captura: '<path d="M4 8.5V6a2 2 0 0 1 2-2h2.5M15.5 4H18a2 2 0 0 1 2 2v2.5M20 15.5V18a2 2 0 0 1-2 2h-2.5M8.5 20H6a2 2 0 0 1-2-2v-2.5"/><circle cx="12" cy="12" r="3"/>',
  som: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  mudo: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4zM16 9.5l5 5M21 9.5l-5 5"/>',
  bateria: '<rect x="2.5" y="7.5" width="17" height="9" rx="2"/><path d="M21.5 10.5v3"/>',
  pasta: '<path d="M4 7.5A2 2 0 0 1 6 5.5h3.5l2 2.5H18a2 2 0 0 1 2 2v6.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/>',
  arquivo: '<path d="M7 3.5h6.5L18 8v10.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2zM13 3.5V8.5h5"/>',
  tocar: '<path d="M8 5.5v13l10.5-6.5z"/>', pausar: '<path d="M9 6v12M15 6v12"/>',
};

let aberto = null, aba = 'hoje';
const tentar = (f) => async (...a) => { try { return await f(...a); } catch (e) { toast(errMsg(e), true); return undefined; } };
const vazio = (t) => el('p', { class: 'nt-vazio', text: t });
const cab = (t, ...extra) => el('div', { class: 'nt-cab' }, el('h3', { text: t }), ...extra);
const ib = (icone, nome, onclick) => el('button', { class: 'nt-ib', title: nome, 'aria-label': nome, onclick }, ico(icone));
const ir = (f) => () => { fechar(); f(); };

export const estaAberta = () => !!aberto;
export function alternar(api) {
  if (!aberto) return abrir(api, true);
  if (!aberto.preso) { aberto.preso = true; aberto.node.querySelector('.nt-aba.on')?.focus(); } else fechar(true);
}

export function fechar(devolverFoco = false) {
  if (!aberto) return;
  const a = aberto; aberto = null;
  clearTimeout(a.saida);
  document.removeEventListener('mousedown', a.fora, true); document.removeEventListener('keydown', a.tecla, true); removeEventListener('blur', a.perdeu);
  a.api.clock.setAttribute('aria-expanded', 'false');
  a.node.remove(); wm.popOverlay();
  if (devolverFoco) a.api.clock.focus();
}

export function abrir(api, preso = false) {
  if (aberto || document.body.classList.contains('locked')) return;
  closeMenu();
  const abas = el('div', { class: 'nt-abas', role: 'tablist', 'aria-label': 'Painel' });
  const corpo = el('div', { class: 'nt-corpo', role: 'tabpanel' });
  const hora = el('button', { class: 'nt-hora', 'aria-label': 'Fechar o painel', onclick: () => alternar(api) });
  hora.append(...[...api.clock.childNodes].map((n) => n.cloneNode(true)));
  const node = el('div', { id: 'notch', role: 'dialog', 'aria-label': 'Painel do Excalibur' },
    el('div', { class: 'nt-topo' }, abas, hora, el('div', { class: 'nt-acoes' },
      ib(IC.busca, 'Buscar (⌘K)', ir(api.openSearch)),
      (() => { const b = el('button', { class: 'nt-ib', title: 'Nova (⌥Espaço)', 'aria-label': 'Nova', onclick: ir(() => document.dispatchEvent(new Event('nova-quick'))) }, el('span', { class: 'nt-ic' })); b.firstChild.innerHTML = iconSvg('ai'); return b; })(), // SVG estático do registro
      ib(IC.ajustes, 'Ajustes (⌘,)', ir(api.openSettings)), ib(IC.cadeado, 'Bloquear (⌃⇧L)', ir(api.lock)))),
    corpo);
  const digitando = () => { const a = document.activeElement; return node.contains(a) && a.matches('input:not([type=range]):not([type=checkbox])') && !!a.value; };
  const fora = (e) => { if (!node.contains(e.target)) fechar(); };
  const tecla = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(true); } };
  const perdeu = () => { if (!aberto?.preso) fechar(); };
  aberto = { node, corpo, abas, api, preso, fora, tecla, perdeu, saida: 0 };
  node.addEventListener('pointerleave', () => { clearTimeout(aberto?.saida); if (aberto && !aberto.preso) aberto.saida = setTimeout(() => { if (aberto && !digitando()) fechar(); }, 280); });
  node.addEventListener('pointerenter', () => clearTimeout(aberto?.saida));
  document.addEventListener('mousedown', fora, true); document.addEventListener('keydown', tecla, true); addEventListener('blur', perdeu);
  api.clock.setAttribute('aria-expanded', 'true');
  wm.pushOverlay();
  document.body.append(node);
  mostrar(aba);
  if (preso) abas.querySelector('.on')?.focus();
}

function mostrar(id) {
  aba = id;
  const { abas, corpo, api } = aberto;
  const f = wm.focusedWin();
  const lista = [['hoje', 'Hoje'], ['menus', f ? `Menus: ${APPS[f.appId].title}` : 'Menus'], ['controles', 'Controles'], ['arquivos', 'Arquivos'], ['copiados', 'Copiados']];
  if (!abas.childElementCount) {
    abas.append(...lista.map(([k, n]) => el('button', { class: 'nt-aba', role: 'tab', 'data-aba': k, title: n, 'aria-label': n, onclick: () => mostrar(k) }, ico(IC[k]))));
    abas.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      const i = (lista.findIndex(([k]) => k === aba) + d + lista.length) % lista.length;
      mostrar(lista[i][0]); abas.children[i].focus();
    });
  }
  for (const b of abas.children) { const on = b.dataset.aba === id; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
  corpo.setAttribute('aria-label', lista.find(([k]) => k === id)[1]);
  corpo.className = 'nt-corpo ' + id;
  clear(corpo);
  ABAS[id](corpo, api);
}

const ABAS = {
  // ---------- calendário, compromissos e lembretes do dia; campo para anotar em português
  hoje(box) {
    const agora = new Date(), hoje = ymd(agora);
    let sel = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()), vis = { ano: sel.getFullYear(), mes: sel.getMonth() };
    const cal = el('section', { class: 'nt-cal', 'aria-label': 'Calendário' }), dia = el('section', { class: 'nt-dia' });
    const lista = el('div', { class: 'nt-lista', 'aria-live': 'polite' }), titulo = el('h3');
    const campo = el('input', { placeholder: 'Anotar: dentista sexta às 10h', 'aria-label': 'Novo compromisso ou lembrete', autocomplete: 'off' });
    dia.append(el('div', { class: 'nt-cab' }, titulo, el('button', { class: 'nt-link', text: 'Abrir Agenda', onclick: ir(() => wm.open('agenda')) })), lista,
      el('form', { onsubmit: async (e) => {
        e.preventDefault();
        const t = campo.value.trim();
        if (!t) return;
        const [{ parseIntent, isIntent }, { criarPedido }] = await Promise.all([import('../ai/nova-intent.js'), import('../ai/nova-criar.js')]);
        const p = parseIntent(t);
        if (!p.at) p.at = ymd(sel);
        else if (p.at.includes('T') && isIntent(t) === false) p.kind = 'event'; // "dentista sexta às 10h": tem hora, é compromisso
        await tentar(async () => {
          await criarPedido({ ...p, title: p.title || t });
          campo.value = '';
          const [y, m, d] = p.at.slice(0, 10).split('-').map(Number);
          sel = new Date(y, m - 1, d); vis = { ano: y, mes: m - 1 }; pintar(); encher();
        })();
      } }, campo));

    const pintar = () => {
      const nav = (n) => () => { vis = somarMeses(vis, n); pintar(); };
      clear(cal).append(
        el('div', { class: 'nt-cab' }, el('h3', { text: `${MESES[vis.mes]} ${vis.ano}` }), el('span', {},
          el('button', { class: 'nt-ib', 'aria-label': 'Mês anterior', text: '‹', onclick: nav(-1) }), el('button', { class: 'nt-ib', 'aria-label': 'Mês seguinte', text: '›', onclick: nav(1) }))),
        el('div', { class: 'nt-grade', role: 'grid' }, ...DIAS_SEMANA.map((d) => el('span', { class: 'ds', text: d[0] })),
          ...gradeMes(vis.ano, vis.mes).map((c) => {
            const d = new Date(c.ano, c.mes, c.dia), k = ymd(d);
            return el('button', { class: [c.fora && 'fora', k === hoje && 'hoje', k === ymd(sel) && 'sel'].filter(Boolean).join(' '), text: String(c.dia), 'data-dia': k,
              'aria-label': d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), 'aria-current': k === hoje ? 'date' : null,
              onclick: () => { sel = d; if (c.fora) vis = { ano: c.ano, mes: c.mes }; pintar(); encher(); } });
          })));
      marcar();
    };
    // pontinho nos dias com compromisso
    const marcar = async () => {
      const m = vis, a = gradeMes(m.ano, m.mes), k = (c) => ymd(new Date(c.ano, c.mes, c.dia));
      const occ = await invoke('agenda_range', { from: k(a[0]) + 'T00:00', to: k(a[41]) + 'T23:59' }).catch(() => []);
      if (m !== vis) return;
      for (const o of occ || []) cal.querySelector(`[data-dia="${String(o.occ_start).slice(0, 10)}"]`)?.classList.add('tem');
    };
    const encher = async () => {
      const k = ymd(sel), prox = ymd(new Date(sel.getFullYear(), sel.getMonth(), sel.getDate() + 1));
      titulo.textContent = k === hoje ? 'Hoje' : `${diaSemana(sel)}, ${sel.getDate()}`;
      const [occ, rem] = await Promise.all([invoke('agenda_range', { from: k + 'T00:00', to: prox + 'T00:00' }).catch(() => []), invoke('reminders_list').catch(() => [])]);
      if (k !== ymd(sel)) return;
      // em "hoje" entram também os lembretes atrasados e os sem data
      const meus = (rem || []).filter((r) => !r.done && (k === hoje ? !r.at || r.at.slice(0, 10) <= k : r.at?.slice(0, 10) === k));
      const linhas = [...(occ || []).map((o) => [o.all_day ? '' : String(o.occ_start).slice(11, 16), el('button', { class: 'nt-item', onclick: ir(() => wm.open('agenda')) },
        el('span', { class: 'h', text: o.all_day ? 'Dia todo' : String(o.occ_start).slice(11, 16) }), el('span', { class: 't', text: o.title }))]),
      ...meus.map((r) => [r.at?.slice(11, 16) || '', el('label', { class: 'nt-item' },
        el('input', { type: 'checkbox', 'aria-label': `Concluir ${r.title}`, onchange: tentar(async () => { await invoke('reminder_save', { reminder: { ...r, done: true } }); encher(); }) }),
        el('span', { class: 't', text: r.title }), el('span', { class: 'h fim', text: r.at?.slice(0, 10) < k && r.at ? 'atrasado' : r.at?.slice(11, 16) || '' }))])]
        .sort((a, b) => a[0].localeCompare(b[0])).map((x) => x[1]);
      clear(lista).append(...(linhas.length ? linhas : [vazio('Nada marcado.')]));
    };
    box.append(cal, dia);
    pintar(); encher();
  },

  // ---------- menus do sistema e do app em foco
  menus(box, api) {
    const todos = api.menus(), f = wm.focusedWin(), nomeApp = f && APPS[f.appId].title;
    const nomes = el('div', { class: 'nt-nomes', role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': 'Menus' }), itens = el('div', { class: 'nt-itens', role: 'menu' });
    const linhas = (l, nivel = 0) => l.map((it) => {
      if (it === 'sep') return nivel ? null : el('div', { class: 'sep', role: 'separator' });
      const sub = Array.isArray(it.items) || typeof it.items === 'function';
      const b = el('button', { class: 'nt-mi', style: nivel ? `padding-left:${10 + nivel * 14}px` : null, disabled: !!it.disabled, role: typeof it.checked === 'boolean' ? 'menuitemcheckbox' : 'menuitem',
        'aria-checked': typeof it.checked === 'boolean' ? String(it.checked) : null, 'aria-expanded': sub ? 'false' : null },
      el('span', { class: 't', text: it.label }), it.kbd ? el('kbd', { text: it.kbd }) : null, it.checked ? el('span', { class: 'h', text: '✓' }) : null, sub ? el('span', { class: 'h seta', text: '›' }) : null);
      if (!sub) { b.onclick = ir(() => it.action?.()); return b; }
      // submenu abre no próprio lugar
      const dentro = el('div', { class: 'nt-sub', hidden: true }), tudo = el('div', {}, b, dentro);
      b.onclick = () => { const abre = dentro.hidden; if (abre) clear(dentro).append(...linhas(typeof it.items === 'function' ? it.items() : it.items, nivel + 1).filter(Boolean)); dentro.hidden = !abre; b.setAttribute('aria-expanded', String(abre)); };
      return tudo;
    });
    const ver = (m) => {
      for (const b of nomes.children) { const on = b.textContent === m.label; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
      clear(itens).append(...linhas(typeof m.items === 'function' ? m.items() : m.items).filter(Boolean)); itens.scrollTop = 0;
    };
    let espera = 0;
    nomes.append(...todos.map((m) => el('button', { role: 'tab', text: m.label, onclick: () => ver(m), onfocus: () => ver(m),
      onpointerenter: () => { clearTimeout(espera); espera = setTimeout(() => { if (nomes.isConnected) ver(m); }, 70); }, onpointerleave: () => clearTimeout(espera) })));
    box.append(nomes, itens);
    // começa pelo menu próprio do app, se ele tiver um; senão, por Arquivo
    ver(todos.find((m) => !['Excalibur OS', nomeApp, 'Arquivo', 'Editar', 'Visualizar', 'Janela', 'Ajuda'].includes(m.label)) || todos.find((m) => m.label === 'Arquivo') || todos[0]);
  },

  // ---------- rede, som, bateria, energia, tema, privacidade e captura
  async controles(box, api) {
    const grade = el('div', { class: 'nt-blocos' }), faixas = el('div', { class: 'nt-faixas' });
    box.append(grade, faixas);
    const bloco = (k, nome, txt, on, onclick, dica = '') => el('button', { class: 'nt-bloco' + (on ? ' on' : ''), 'aria-pressed': on == null ? null : String(!!on), title: dica || null, onclick }, ico(IC[k]), el('span', { class: 'n', text: nome }), el('span', { class: 'x', text: txt }));
    const ajustes = (painel) => ir(() => invoke('tray_open', { painel }).catch((e) => toast(errMsg(e), true)));
    const pintar = async (completo) => {
      const [b, st, acordado] = await Promise.all([invoke('tray_status', { completo }).catch(() => null), invoke('get_stats').catch(() => null), invoke('util_awake_state').catch(() => null)]);
      if (!grade.isConnected) return;
      const w = b?.wifi || {}, v = b?.volume, bat = b?.bateria;
      const mexer = (f) => tentar(async (e) => { e.currentTarget.disabled = true; await f(); await pintar(false); });
      const escuro = getComputedStyle(document.documentElement).colorScheme === 'dark';
      clear(grade).append(...[
        w.dispositivo ? bloco('wifi', 'Wi‑Fi', !w.ligado ? 'Desligado' : w.rede || (w.conectado ? 'Conectado' : 'Sem rede'), w.ligado, mexer(async () => { await invoke('tray_wifi_power', { ligar: !w.ligado }); await new Promise((r) => setTimeout(r, 1500)); })) : null,
        typeof b?.bluetooth === 'boolean' ? bloco('bt', 'Bluetooth', b.bluetooth ? 'Ligado' : 'Desligado', b.bluetooth, ajustes('bluetooth'), 'Abre os Ajustes de Bluetooth do macOS') : null,
        acordado ? bloco('cafe', 'Não dormir', acordado.on ? (acordado.until ? 'Até ' + new Date(acordado.until * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'Ligado') : 'Desligado', acordado.on, mexer(() => invoke('util_awake', { minutes: 0, on: !acordado.on })), 'O Mac fica acordado até você desligar aqui') : null,
        bloco('tema', 'Tema escuro', escuro ? 'Ligado' : 'Desligado', escuro, mexer(() => api.aplicar({ theme: escuro ? 'light' : 'dark' }))),
        bloco('escudo', 'Privacidade', st?.tor ? 'Rede Tor' : `${Number(st?.blocked) || 0} bloqueados`, st?.tor, ir(() => wm.open('privacy')), 'Abre o Escudo: bloqueios e Tor'),
        bloco('captura', 'Capturar', 'Escolher área', null, ir(tentar(async () => {
          const p = await invoke('util_screenshot', { mode: 'area' });
          if (p) toast('Captura salva em Imagens.', false, { app: 'files' });
        }))),
      ].filter(Boolean));
      clear(faixas);
      const video = document.querySelector('.tl-video');
      if (video?.currentSrc) {
        const bt = ib(video.paused ? IC.tocar : IC.pausar, video.paused ? 'Tocar' : 'Pausar', () => { if (video.paused) video.play(); else video.pause(); setTimeout(() => pintar(false), 60); });
        faixas.append(el('div', { class: 'nt-faixa' }, bt, el('button', { class: 'nt-link grow', text: wm.byApp('player')?.[0]?.titleEl.textContent || 'Taliesin', onclick: ir(() => { const w2 = wm.list().find((x) => x.el.contains(video)); if (w2) { wm.restore(w2.id); wm.focus(w2.id); } }) })));
      }
      if (v) {
        const pct = el('span', { class: 'h', text: `${v.nivel}%` });
        let espera = 0;
        faixas.append(el('div', { class: 'nt-faixa' },
          ib(v.mudo ? IC.mudo : IC.som, v.mudo ? 'Ligar o som' : 'Sem som', mexer(() => invoke('tray_set_muted', { mudo: !v.mudo }))),
          el('input', { type: 'range', min: '0', max: '100', value: String(v.nivel), 'aria-label': 'Volume', oninput: (e) => {
            const nivel = Number(e.target.value); pct.textContent = `${nivel}%`;
            clearTimeout(espera);
            espera = setTimeout(tentar(async () => { await invoke('tray_set_volume', { nivel }); if (v.mudo) { v.mudo = false; await invoke('tray_set_muted', { mudo: false }); pintar(false); } }), 120);
          } }), pct));
      }
      if (bat) {
        faixas.append(el('div', { class: 'nt-faixa' }, ib(IC.bateria, 'Ajustes de Bateria', ajustes('bateria')),
          el('div', { class: 'nt-medidor', role: 'meter', 'aria-label': 'Carga da bateria', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(bat.percentual) }, el('span', { style: `width:${bat.percentual}%` })),
          el('span', { class: 'h', title: bat.carregando ? 'Carregando' : bat.na_tomada ? 'Na tomada' : bat.restante ? `${bat.restante} restantes` : '', text: `${bat.percentual}%` })));
      }
    };
    await pintar(false);
    if (grade.isConnected) pintar(true); // relê o Bluetooth, que é mais lento
  },

  // ---------- estante (arquivos à mão) e downloads recentes
  async arquivos(box, api) {
    const abrirCaminho = (p) => ir(() => wm.ctxBase.openFile(p));
    const item = (nome, txt, pasta, onclick, ...fim) => el('div', { class: 'nt-arq' }, el('button', { class: 'nt-item', title: nome, onclick }, ico(pasta ? IC.pasta : IC.arquivo), el('span', { class: 't', text: nome }), txt ? el('span', { class: 'h fim', text: txt }) : null), ...fim);
    const pintar = async () => {
      const [est, dl] = await Promise.all([invoke('util_shelf').catch(() => []), invoke('downloads_list').catch(() => [])]);
      if (!box.isConnected || aba !== 'arquivos') return;
      const juntar = tentar(async () => {
        const dono = aberto; dono.preso = true; // o seletor de arquivos tira o mouse daqui
        const p = await window.__TAURI__?.dialog?.open({ multiple: true });
        const l = [p].flat().filter(Boolean);
        if (l.length) { await invoke('util_shelf_add', { paths: l }); pintar(); }
      });
      const dls = (dl || []).slice().sort((a, b) => b.started - a.started).slice(0, 12);
      clear(box).append(
        el('section', {}, cab('Estante', el('button', { class: 'nt-link', text: 'Adicionar', onclick: juntar })),
          el('div', { class: 'nt-lista' }, ...(est?.length ? est.map((f) => item(f.name, f.exists ? '' : 'movido', f.is_dir, f.is_dir ? ir(() => wm.open('files', { payload: { path: f.path } })) : abrirCaminho(f.path),
            el('button', { class: 'nt-ib', title: 'Tirar da estante', 'aria-label': `Tirar ${f.name} da estante`, text: '×', onclick: tentar(async () => { await invoke('util_shelf_remove', { path: f.path }); pintar(); }) }))) : [vazio('Deixe aqui os arquivos que está usando.')]))),
        el('section', {}, cab('Downloads', el('button', { class: 'nt-link', text: 'Abrir pasta', onclick: ir(async () => { const l = await invoke('fs_places').catch(() => []); if (l[0]) wm.open('files', { payload: { path: l[0].path + '/Downloads/Excalibur' } }); }) })),
          el('div', { class: 'nt-lista' }, ...(dls.length ? dls.map((d) => item(d.name, d.status === 'concluído' ? '' : d.status, false, d.status === 'concluído' ? abrirCaminho(d.path) : null)) : [vazio('Nenhum download ainda.')]))));
    };
    await pintar();
  },

  // ---------- histórico da área de transferência
  async copiados(box) {
    const prefs = await invoke('util_clip_prefs').catch(() => ({ on: false, days: 7 }));
    if (!box.isConnected || aba !== 'copiados') return;
    if (!prefs?.on) {
      box.append(el('div', { class: 'nt-convite' }, el('p', { text: 'Guarde o que você copia para colar de novo depois. Fica só neste computador, e senhas copiadas do Cofre não entram.' }),
        el('button', { class: 'btn primary', text: 'Ligar o histórico', onclick: tentar(async () => { await invoke('util_clip_set_prefs', { prefs: { ...prefs, on: true } }); mostrar('copiados'); }) })));
      return;
    }
    const q = el('input', { type: 'search', placeholder: 'Buscar no que você copiou', 'aria-label': 'Buscar nos copiados' }), lista = el('div', { class: 'nt-lista' });
    const encher = async () => {
      const l = await invoke('util_clips', { query: q.value }).catch(() => []);
      clear(lista).append(...(l?.length ? l.slice(0, 40).map((c) => el('button', { class: 'nt-item', title: 'Copiar de novo', onclick: tentar(async () => { await invoke('util_clip_copy', { id: c.id }); fechar(); toast('Copiado. Cole com ⌘V.'); }) }, el('span', { class: 't', text: c.text.replace(/\s+/g, ' ').slice(0, 160) }), c.pinned ? el('span', { class: 'h fim', text: 'fixo' }) : null)) : [vazio(q.value ? 'Nada encontrado.' : 'O que você copiar aparece aqui.')]));
    };
    q.addEventListener('input', encher);
    box.append(q, lista);
    encher();
  },
};
