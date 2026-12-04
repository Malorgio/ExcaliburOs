// Painel da Albion, a notch (decisões #73, #75 e #76): seis abas feitas para bater o olho. Ícones, anéis e miniaturas no lugar de
// textos; o nome de cada coisa aparece na linha de baixo ao passar o mouse (data-dica) e sempre no aria-label.
// Tudo lê ou muda algo de verdade. Abre ao parar o mouse na notch e fecha ao sair; com um clique, fica aberto até
// clicar fora ou Esc. Dois dedos para os lados trocam de aba; para cima e para baixo, no topo, mudam o volume.
import { invoke, arquivoSrc } from '../api.js';
import { el, clear, toast, errMsg } from '../util.js';
import * as wm from '../windows/wm.js';
import { APPS, iconSvg } from '../windows/registry.js';
import { icon } from '../icons.js';
import { fileIconSvg, fileCategory } from '../files/icons.js';
import { siteDe } from '../workspace/sites.js';
import { closeMenu, popMenu } from './menu.js';
import { gradeMes, somarMeses, ymd, diaSemana, MESES, DIAS_SEMANA } from './calendario-core.js';
import { calcular, formatar } from './calculo.js';
import { proximo, falta, blocos, posicao, semana, linkDe, tipoCopia, acoes, anel } from './notch-core.js';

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
  calculadora: '<rect x="5" y="3.5" width="14" height="17" rx="3"/><path d="M8.5 8h7M9 12.5h.01M12 12.5h.01M15 12.5h.01M9 16.5h.01M12 16.5h.01M15 16.5h.01"/>',
  tocar: '<path d="M8 5.5v13l10.5-6.5z"/>', pausar: '<path d="M9 6v12M15 6v12"/>',
};

let aberto = null, aba = 'hoje';
let conta = ''; const feitas = []; // calculadora: conta em andamento e as últimas feitas (só na memória)
const NOMES = { hoje: 'Hoje', menus: 'Menus', controles: 'Controles', arquivos: 'Arquivos', copiados: 'Copiados', calculadora: 'Calculadora' };
const ORDEM = Object.keys(NOMES);
const tentar = (f) => async (...a) => { try { return await f(...a); } catch (e) { toast(errMsg(e), true); return undefined; } };
const svg = (txt, cls = '') => { const s = el('span', { class: cls, 'aria-hidden': 'true' }); s.innerHTML = txt; return s; }; // só SVG estático ou de notch-core
const ib = (icone, nome, onclick, cls = '') => el('button', { class: 'nt-ib ' + cls, 'data-dica': nome, 'aria-label': nome, onclick }, typeof icone === 'string' ? ico(icone) : icone);
const ir = (f) => () => { fechar(); f(); };
const hm = (s) => String(s).slice(11, 16);

export const estaAberta = () => !!aberto;
export function alternar(api, qual) {
  if (!aberto) return abrir(api, true, qual);
  if (!aberto.preso) { aberto.preso = true; aberto.node.querySelector('.nt-aba.on')?.focus(); } else fechar(true);
}

export function fechar(devolverFoco = false) {
  if (!aberto) return;
  const a = aberto; aberto = null;
  clearTimeout(a.saida);
  document.removeEventListener('mousedown', a.fora, true); document.removeEventListener('keydown', a.tecla, true); removeEventListener('blur', a.perdeu);
  document.removeEventListener('exc-downloads', a.baixou);
  a.api.clock.setAttribute('aria-expanded', 'false');
  a.api.fechada = performance.now();
  a.node.remove(); wm.popOverlay();
  a.api.reler?.();
  if (devolverFoco) a.api.clock.focus();
}

/** Muda o volume por gesto (dy da roda). Lê o nível atual uma vez por gesto. */
const vol = { nivel: null, envio: 0, fim: 0 };
export async function volume(e) {
  const passo = (e.webkitDirectionInvertedFromDevice === false ? -e.deltaY : e.deltaY) * 0.2;
  clearTimeout(vol.fim); vol.fim = setTimeout(() => { vol.nivel = null; }, 1200);
  if (vol.nivel === null) {
    vol.nivel = -1;
    const v = (await invoke('tray_status', { completo: false }).catch(() => null))?.volume;
    vol.nivel = v ? v.nivel : null;
  }
  if (vol.nivel === null || vol.nivel < 0) return;
  vol.nivel = Math.min(100, Math.max(0, vol.nivel + passo));
  const n = Math.round(vol.nivel);
  dica(`Volume ${n}%`);
  const barra = aberto?.node.querySelector('.nt-vol input');
  if (barra) { barra.value = n; barra.style.setProperty('--v', n + '%'); }
  clearTimeout(vol.envio); vol.envio = setTimeout(() => invoke('tray_set_volume', { nivel: n }).catch(() => {}), 80);
}

const dica = (t) => { if (aberto) aberto.dica.textContent = t || aberto.data; };

export function abrir(api, preso = false, qual = '') {
  if (aberto || document.body.classList.contains('locked')) return;
  closeMenu();
  const abas = el('div', { class: 'nt-abas', role: 'tablist', 'aria-label': 'Painel' });
  const corpo = el('div', { class: 'nt-corpo', role: 'tabpanel' });
  const hora = el('button', { class: 'nt-hora', 'aria-label': 'Fechar o painel', onclick: () => alternar(api) }, el('b', { text: api.clock.textContent.slice(-5) }));
  const linha = el('div', { class: 'nt-dica', 'aria-hidden': 'true' });
  const topo = el('div', { class: 'nt-topo' }, abas, hora, el('div', { class: 'nt-acoes' },
    ib(IC.busca, 'Buscar  ⌘K', ir(api.openSearch)),
    ib(svg(iconSvg('ai'), 'nt-ic'), 'Nova  ⌥Espaço', ir(() => document.dispatchEvent(new Event('nova-quick')))),
    ib(IC.ajustes, 'Ajustes da Albion', ir(api.openSettings)), ib(IC.cadeado, 'Bloquear  ⌃⇧L', ir(api.lock))));
  const node = el('div', { id: 'notch', role: 'dialog', 'aria-label': 'Albion' }, topo, corpo, linha);
  const digitando = () => { const a = document.activeElement; return node.contains(a) && a.matches('input:not([type=range]):not([type=checkbox])') && !!a.value; };
  const noMenu = (t) => t instanceof Element && !!t.closest('.menu');
  const fora = (e) => { if (!node.contains(e.target) && !noMenu(e.target)) fechar(); };
  const tecla = (e) => { if (e.key === 'Escape' && !document.querySelector('.menu')) { e.preventDefault(); e.stopPropagation(); fechar(true); return; }
    // com a Albion aberta, começar a digitar um número já abre a calculadora
    if (/^[\d(]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey && !(document.activeElement?.isContentEditable || document.activeElement?.matches('input, textarea, select, iframe'))) { e.preventDefault(); aberto.preso = true; conta += e.key; mostrar('calculadora'); } };
  const perdeu = () => { if (!aberto?.preso) fechar(); };
  const baixou = () => { if (aba === 'arquivos') aberto?.repintar?.(); };
  const d = new Date();
  aberto = { node, corpo, abas, api, preso, fora, tecla, perdeu, baixou, saida: 0, dica: linha, data: `${diaSemana(d)}, ${d.getDate()} de ${MESES[d.getMonth()]}` };
  dica('');
  node.addEventListener('pointerleave', () => { clearTimeout(aberto?.saida); if (aberto && !aberto.preso) aberto.saida = setTimeout(() => { if (aberto && !digitando()) fechar(); }, 280); });
  node.addEventListener('pointerenter', () => clearTimeout(aberto?.saida));
  for (const t of ['pointerover', 'focusin']) node.addEventListener(t, (e) => dica(e.target.closest?.('[data-dica]')?.dataset.dica));
  // gestos de dois dedos: um passo por gesto (a inércia do trackpad continua mandando eventos depois)
  let soma = 0, feito = false, quieto = 0;
  node.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) >= Math.abs(e.deltaX)) { if (topo.contains(e.target)) { e.preventDefault(); volume(e); } return; }
    e.preventDefault();
    clearTimeout(quieto); quieto = setTimeout(() => { soma = 0; feito = false; }, 160);
    soma += e.deltaX;
    if (feito || Math.abs(soma) < 50) return;
    feito = true;
    const i = ORDEM.indexOf(aba) + Math.sign(soma);
    if (ORDEM[i]) mostrar(ORDEM[i]);
  }, { passive: false });
  document.addEventListener('mousedown', fora, true); document.addEventListener('keydown', tecla, true); addEventListener('blur', perdeu);
  document.addEventListener('exc-downloads', baixou);
  api.clock.setAttribute('aria-expanded', 'true');
  wm.pushOverlay();
  document.body.append(node);
  mostrar(qual || api.cfg().albion_tab || aba);
  if (preso) abas.querySelector('.on')?.focus();
}

function mostrar(id) {
  aba = id;
  const { abas, corpo, api } = aberto;
  aberto.repintar = null;
  if (!abas.childElementCount) {
    abas.append(...ORDEM.map((k) => el('button', { class: 'nt-aba', role: 'tab', 'data-aba': k, 'data-dica': NOMES[k], 'aria-label': NOMES[k], onclick: () => mostrar(k) }, ico(IC[k]))));
    abas.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      const i = (ORDEM.indexOf(aba) + d + ORDEM.length) % ORDEM.length;
      mostrar(ORDEM[i]); abas.children[i].focus();
    });
  }
  for (const b of abas.children) { const on = b.dataset.aba === id; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
  corpo.setAttribute('aria-label', NOMES[id]);
  corpo.className = 'nt-corpo ' + id;
  clear(corpo);
  ABAS[id](corpo, api);
}

/** Clique faz; segurar ou clicar com o botão direito mostra os detalhes. */
function segurar(b, detalhes) {
  let t = 0, usou = false;
  const abre = (e) => { if (aberto) aberto.preso = true; detalhes(e); };
  b.addEventListener('pointerdown', (e) => { if (e.button) return; usou = false; t = setTimeout(() => { usou = true; abre(e); }, 350); });
  for (const k of ['pointerup', 'pointerleave']) b.addEventListener(k, () => clearTimeout(t));
  b.addEventListener('click', (e) => { if (usou) { usou = false; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  b.addEventListener('contextmenu', (e) => { e.preventDefault(); clearTimeout(t); abre(e); });
  return b;
}

const ABAS = {
  // ---------- próximo compromisso, linha do tempo, semana (o mês abre com um clique) e o que há no dia
  hoje(box) {
    const agora = new Date(), hoje = ymd(agora);
    let sel = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()), vis = { ano: sel.getFullYear(), mes: sel.getMonth() }, mes = false;
    const prox = el('div', { class: 'nt-prox' }), linha = el('div', { class: 'nt-tempo' }), dias = el('div', { class: 'nt-dias' }), lista = el('div', { class: 'nt-lista', 'aria-live': 'polite' });
    const campo = el('input', { placeholder: 'dentista sexta às 10h', 'aria-label': 'Novo compromisso ou lembrete', autocomplete: 'off' });
    const form = el('form', { class: 'nt-novo', hidden: true, onsubmit: async (e) => {
      e.preventDefault();
      const t = campo.value.trim();
      if (!t) return;
      const [{ parseIntent, isIntent }, { criarPedido }] = await Promise.all([import('../ai/nova-intent.js'), import('../ai/nova-criar.js')]);
      const p = parseIntent(t);
      if (!p.at) p.at = ymd(sel);
      else if (p.at.includes('T') && isIntent(t) === false) p.kind = 'event'; // "dentista sexta às 10h": tem hora, é compromisso
      await tentar(async () => {
        await criarPedido({ ...p, title: p.title || t });
        campo.value = ''; form.hidden = true;
        const [y, m, d] = p.at.slice(0, 10).split('-').map(Number);
        ver(new Date(y, m - 1, d)); cabeca();
      })();
    } }, campo);
    const ver = (d) => { sel = d; vis = { ano: d.getFullYear(), mes: d.getMonth() }; pintar(); encher(); };

    const cabeca = async () => {
      const amanha = ymd(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 2));
      const p = proximo(await invoke('agenda_range', { from: hoje + 'T00:00', to: amanha + 'T00:00' }).catch(() => []), new Date());
      const link = p && linkDe(p.ev);
      const num = el('span', { class: 'nt-falta', text: p ? falta(p.min) : '' });
      clear(prox).append(...[
        el('span', { class: 'nt-anel' + (p ? '' : ' vazio') }, svg(anel(p ? 1 - p.min / 60 : 0)), p ? num : ico(IC.hoje)),
        p ? el('button', { class: 'nt-titulo', 'data-dica': `${hm(p.ev.occ_start)}${p.min > 0 && p.min < 60 ? `, em ${p.min} min` : ''}`, onclick: ir(() => wm.open('agenda')), text: p.ev.title }) : el('span', { class: 'nt-titulo' }),
        link ? ib(icon('play', { filled: true }), 'Entrar: ' + new URL(link).hostname, ir(() => wm.ctxBase.navigate(link)), 'cheio') : null,
        ib(icon('plus'), 'Anotar', () => { form.hidden = !form.hidden; if (!form.hidden) { aberto.preso = true; campo.focus(); } }, 'nt-mais'),
      ].filter(Boolean));
    };
    const botaoDia = (d, cls, rotulo) => {
      const k = ymd(d);
      return el('button', { class: [cls, k === hoje && 'hoje', k === ymd(sel) && 'sel'].filter(Boolean).join(' '), 'data-dia': k, 'aria-current': k === hoje ? 'date' : null,
        'aria-label': d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), onclick: () => ver(d) }, rotulo ? el('small', { text: rotulo }) : null, el('span', { text: String(d.getDate()) }));
    };
    const pintar = async () => {
      const abre = ib(IC.hoje, mes ? 'Mostrar só a semana' : 'Mostrar o mês', () => { mes = !mes; pintar(); });
      abre.setAttribute('aria-expanded', String(mes));
      const nav = (n) => () => { vis = somarMeses(vis, n); pintar(); };
      const datas = mes ? gradeMes(vis.ano, vis.mes).map((c) => new Date(c.ano, c.mes, c.dia)) : semana(sel);
      clear(dias).append(...(mes
        ? [el('div', { class: 'nt-cab' }, ib(icon('back'), 'Mês anterior', nav(-1)), el('span', { text: `${MESES[vis.mes]} ${vis.ano}` }), ib(icon('forward'), 'Mês seguinte', nav(1)), abre),
          el('div', { class: 'nt-grade' }, ...datas.map((d) => botaoDia(d, d.getMonth() !== vis.mes ? 'fora' : '')))]
        : [el('div', { class: 'nt-semana' }, ...datas.map((d) => botaoDia(d, '', DIAS_SEMANA[d.getDay()][0])), abre)]));
      // pontinho nos dias com compromisso
      const occ = await invoke('agenda_range', { from: ymd(datas[0]) + 'T00:00', to: ymd(datas.at(-1)) + 'T23:59' }).catch(() => []);
      for (const o of occ || []) dias.querySelector(`[data-dia="${String(o.occ_start).slice(0, 10)}"]`)?.classList.add('tem');
    };
    const encher = async () => {
      const k = ymd(sel), seg = ymd(new Date(sel.getFullYear(), sel.getMonth(), sel.getDate() + 1));
      const [occ, rem] = await Promise.all([invoke('agenda_range', { from: k + 'T00:00', to: seg + 'T00:00' }).catch(() => []), invoke('reminders_list').catch(() => [])]);
      if (k !== ymd(sel)) return;
      const x = k === hoje ? posicao(new Date()) : null;
      clear(linha).append(...blocos(occ, k).map((b) => el('button', { class: `bl ag-c-${b.ev.color || 'azul'}`, style: `left:${b.x}%;width:${b.l}%`, 'data-dica': `${hm(b.ev.occ_start)}  ${b.ev.title}`, 'aria-label': `${hm(b.ev.occ_start)} ${b.ev.title}`, onclick: ir(() => wm.open('agenda')) })),
        ...(x === null ? [] : [el('span', { class: 'agora', style: `left:${x}%` })]));
      // em "hoje" entram também os lembretes atrasados e os sem data
      const meus = (rem || []).filter((r) => !r.done && (k === hoje ? !r.at || r.at.slice(0, 10) <= k : r.at?.slice(0, 10) === k));
      const linhas = [...(occ || []).map((o) => [o.all_day ? '' : hm(o.occ_start), el('button', { class: 'nt-item', onclick: ir(() => wm.open('agenda')) },
        el('span', { class: `cor ag-c-${o.color || 'azul'}` }), el('span', { class: 't', text: o.title }), el('span', { class: 'h', text: o.all_day ? '' : hm(o.occ_start) }))]),
      ...meus.map((r) => { const tarde = r.at && r.at.slice(0, 10) < hoje; return [r.at?.slice(11, 16) || '', el('label', { class: 'nt-item', 'data-dica': tarde ? 'Atrasado' : null },
        el('input', { type: 'checkbox', 'aria-label': `Concluir ${r.title}`, onchange: tentar(async () => { await invoke('reminder_save', { reminder: { ...r, done: true } }); encher(); }) }),
        el('span', { class: 't', text: r.title }), el('span', { class: 'h' + (tarde ? ' mal' : ''), text: tarde ? '!' : r.at?.slice(11, 16) || '' }))]; })]
        .sort((a, b) => a[0].localeCompare(b[0])).map((l) => l[1]);
      clear(lista).append(...linhas);
    };
    box.append(prox, form, linha, dias, lista);
    cabeca(); pintar(); encher();
  },

  // ---------- menus do sistema e do app em foco
  menus(box, api) {
    const todos = api.menus(), f = wm.focusedWin(), nomeApp = f && APPS[f.appId].title;
    const padrao = ['Arquivo', 'Editar', 'Visualizar', 'Janela'];
    const proprios = todos.filter((m) => ![...padrao, 'Excalibur OS', nomeApp, 'Ajuda'].includes(m.label));
    const tudo = el('div', { class: 'nt-menus', hidden: true });
    const mais = ib(icon('more', { size: 24 }), 'Todos os menus', () => { tudo.hidden = !tudo.hidden; mais.setAttribute('aria-expanded', String(!tudo.hidden)); }, 'nt-acao nt-todos');
    mais.setAttribute('aria-expanded', 'false');
    const rapidas = acoes([...proprios, ...padrao.map((n) => todos.find((m) => m.label === n)).filter(Boolean)]);
    box.append(el('div', { class: 'nt-fila' }, f ? el('span', { class: 'nt-app', role: 'img', 'aria-label': nomeApp, 'data-dica': nomeApp }, svg(iconSvg(f.appId))) : null,
      ...rapidas.map((a) => ib(icon(a.icone, { size: 24 }), a.label + (a.kbd ? `  ${a.kbd}` : ''), ir(() => a.action()), 'nt-acao')), mais), tudo);
    const nomes = el('div', { class: 'nt-nomes', role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': 'Menus' }), itens = el('div', { class: 'nt-itens', role: 'menu' });
    const linhas = (l, nivel = 0) => l.map((it) => {
      if (it === 'sep') return nivel ? null : el('div', { class: 'sep', role: 'separator' });
      const sub = Array.isArray(it.items) || typeof it.items === 'function';
      const b = el('button', { class: 'nt-mi', style: nivel ? `padding-left:${10 + nivel * 14}px` : null, disabled: !!it.disabled, role: typeof it.checked === 'boolean' ? 'menuitemcheckbox' : 'menuitem',
        'aria-checked': typeof it.checked === 'boolean' ? String(it.checked) : null, 'aria-expanded': sub ? 'false' : null },
      el('span', { class: 't', text: it.label }), it.kbd ? el('kbd', { text: it.kbd }) : null, it.checked ? el('span', { class: 'h', text: '✓' }) : null, sub ? el('span', { class: 'h seta', text: '›' }) : null);
      if (!sub) { b.onclick = ir(() => it.action?.()); return b; }
      // submenu abre no próprio lugar
      const dentro = el('div', { class: 'nt-sub', hidden: true }), grupo = el('div', {}, b, dentro);
      b.onclick = () => { const abre = dentro.hidden; if (abre) clear(dentro).append(...linhas(typeof it.items === 'function' ? it.items() : it.items, nivel + 1).filter(Boolean)); dentro.hidden = !abre; b.setAttribute('aria-expanded', String(abre)); };
      return grupo;
    });
    const ver = (m) => {
      for (const b of nomes.children) { const on = b.textContent === m.label; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
      clear(itens).append(...linhas(typeof m.items === 'function' ? m.items() : m.items).filter(Boolean)); itens.scrollTop = 0;
    };
    let espera = 0;
    nomes.append(...todos.map((m) => el('button', { role: 'tab', text: m.label, onclick: () => ver(m), onfocus: () => ver(m),
      onpointerenter: () => { clearTimeout(espera); espera = setTimeout(() => { if (nomes.isConnected) ver(m); }, 70); }, onpointerleave: () => clearTimeout(espera) })));
    tudo.append(nomes, itens);
    // começa pelo menu próprio do app, se ele tiver um; senão, por Arquivo
    ver(proprios[0] || todos.find((m) => m.label === 'Arquivo') || todos[0]);
  },

  // ---------- rede, som, bateria, energia, tema, privacidade e captura
  async controles(box, api) {
    const fila = el('div', { class: 'nt-fila' }), faixa = el('div', { class: 'nt-faixa' });
    box.append(fila, faixa);
    const bola = (k, nome, estado, on, onclick, extra) => el('button', { class: 'nt-bola' + (on ? ' on' : ''), 'aria-pressed': on == null ? null : String(!!on), 'data-dica': estado ? `${nome}: ${estado}` : nome, 'aria-label': estado ? `${nome}: ${estado}` : nome, onclick }, ico(IC[k]), extra);
    const sistema = (painel) => ir(() => invoke('tray_open', { painel }).catch((e) => toast(errMsg(e), true)));
    const opcoes = (itens) => (e) => popMenu(e.clientX, e.clientY, itens);
    const pintar = async (completo) => {
      const [b, st, acordado] = await Promise.all([invoke('tray_status', { completo }).catch(() => null), invoke('get_stats').catch(() => null), invoke('util_awake_state').catch(() => null)]);
      if (!fila.isConnected) return;
      const w = b?.wifi || {}, v = b?.volume, bat = b?.bateria;
      const mexer = (f) => tentar(async (e) => { if (e?.currentTarget) e.currentTarget.disabled = true; try { await f(); } finally { await pintar(false); } });
      const escuro = getComputedStyle(document.documentElement).colorScheme === 'dark';
      const bloqueados = Number(st?.blocked) || 0;
      const ate = acordado?.until ? new Date(acordado.until * 1000) : null;
      const acordar = (minutes) => mexer(() => invoke('util_awake', { minutes, on: true }));
      const video = document.querySelector('.tl-video');
      clear(fila).append(...[
        video?.currentSrc ? bola(video.paused ? 'tocar' : 'pausar', video.paused ? 'Tocar' : 'Pausar', wm.byApp('player')?.[0]?.titleEl.textContent, !video.paused, () => { if (video.paused) video.play(); else video.pause(); setTimeout(() => pintar(false), 60); }) : null,
        w.dispositivo ? segurar(bola('wifi', 'Wi‑Fi', !w.ligado ? 'desligado' : w.rede || (w.conectado ? 'conectado' : 'sem rede'), w.ligado, mexer(async () => { await invoke('tray_wifi_power', { ligar: !w.ligado }); await new Promise((r) => setTimeout(r, 1500)); })), sistema('wifi')) : null,
        typeof b?.bluetooth === 'boolean' ? bola('bt', 'Bluetooth', b.bluetooth ? 'ligado' : 'desligado', b.bluetooth, sistema('bluetooth')) : null,
        acordado ? segurar(bola('cafe', 'Não dormir', !acordado.on ? 'desligado' : ate ? 'até ' + ate.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'ligado', acordado.on, mexer(() => invoke('util_awake', { minutes: 0, on: !acordado.on })),
          ate ? svg(anel((ate - Date.now()) / 7200000)) : null), opcoes([['30 minutos', 30], ['1 hora', 60], ['2 horas', 120]].map(([label, m]) => ({ label, action: acordar(m) })))) : null,
        segurar(bola('tema', 'Tema escuro', escuro ? 'ligado' : 'desligado', escuro, mexer(() => api.aplicar({ theme: escuro ? 'light' : 'dark' }))),
          opcoes([['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Escuro']].map(([t, label]) => ({ label, checked: (api.cfg().theme || 'auto') === t, action: () => api.aplicar({ theme: t }) })))),
        bola('escudo', 'Escudo', st?.tor ? 'rede Tor' : `${bloqueados} bloqueados`, st?.tor, ir(() => wm.open('privacy')), bloqueados ? el('span', { class: 'nt-num', text: bloqueados > 999 ? '999+' : String(bloqueados) }) : null),
        bola('calculadora', 'Calculadora', '', null, () => mostrar('calculadora')),
        bola('captura', 'Capturar área', '', null, ir(tentar(async () => {
          const p = await invoke('util_screenshot', { mode: 'area' });
          if (p) toast('Captura salva em Imagens.', false, { app: 'files' });
        }))),
      ].filter(Boolean));
      clear(faixa);
      if (v) {
        let espera = 0;
        const pct = () => `Volume ${barra.value}%`;
        const barra = el('input', { type: 'range', min: '0', max: '100', value: String(v.nivel), 'aria-label': 'Volume', style: `--v:${v.mudo ? 0 : v.nivel}%`, 'data-dica': `Volume ${v.nivel}%`, oninput: () => {
          barra.style.setProperty('--v', barra.value + '%'); barra.dataset.dica = pct(); dica(pct());
          clearTimeout(espera);
          espera = setTimeout(tentar(async () => { await invoke('tray_set_volume', { nivel: Number(barra.value) }); if (v.mudo) { v.mudo = false; await invoke('tray_set_muted', { mudo: false }); pintar(false); } }), 120);
        } });
        faixa.append(el('div', { class: 'nt-vol' + (v.mudo ? ' mudo' : '') }, barra, segurar(ib(v.mudo ? IC.mudo : IC.som, v.mudo ? 'Ligar o som' : 'Sem som', mexer(() => invoke('tray_set_muted', { mudo: !v.mudo }))), sistema('som'))));
      }
      if (bat) {
        const t = `Bateria ${bat.percentual}%${bat.carregando ? ', carregando' : bat.na_tomada ? ', na tomada' : bat.restante ? `, ${bat.restante} restantes` : ''}`;
        faixa.append(el('button', { class: 'nt-anel nt-bat' + (bat.percentual <= 15 && !bat.na_tomada ? ' mal' : ''), 'data-dica': t, 'aria-label': t, onclick: sistema('bateria') }, svg(anel(bat.percentual / 100)), el('span', { class: 'nt-falta', text: String(bat.percentual) })));
      }
    };
    await pintar(false);
    if (fila.isConnected) pintar(true); // relê o Bluetooth, que é mais lento
  },

  // ---------- estante (arquivos à mão) e downloads recentes
  async arquivos(box, api) {
    api.visto?.();
    const cartao = (f, nome, onclick, { selo = null, tirar = null, estado = '' } = {}) => {
      const cara = svg(fileIconSvg(f), 'cara');
      if (fileCategory(f) === 'imagem' && f.path && f.exists !== false && !estado) arquivoSrc(f.path).then((u) => { const i = el('img', { src: u, alt: '', onload: () => cara.replaceChildren(i) }); }).catch(() => {});
      return el('div', { class: 'nt-cartao' }, el('button', { class: 'nt-abre', 'data-dica': estado ? `${nome}: ${estado}` : nome, 'aria-label': estado ? `${nome}: ${estado}` : nome, disabled: !onclick, onclick }, cara, selo, el('span', { class: 't', text: nome })), tirar);
    };
    const extra = (icone, nome, onclick) => el('div', { class: 'nt-cartao' }, el('button', { class: 'nt-abre extra', 'data-dica': nome, 'aria-label': nome, onclick }, icon(icone, { size: 22 })));
    const pintar = async () => {
      const [est, dl] = await Promise.all([invoke('util_shelf').catch(() => []), invoke('downloads_list').catch(() => [])]);
      if (!box.isConnected || aba !== 'arquivos') return;
      const juntar = tentar(async () => {
        aberto.preso = true; // o seletor de arquivos tira o mouse daqui
        const p = await window.__TAURI__?.dialog?.open({ multiple: true });
        const l = [p].flat().filter(Boolean);
        if (l.length) { await invoke('util_shelf_add', { paths: l }); pintar(); }
      });
      const abre = (f) => ir(() => (f.is_dir ? wm.open('files', { payload: { path: f.path } }) : wm.ctxBase.openFile(f.path)));
      const dls = (dl || []).slice().sort((a, b) => b.started - a.started).slice(0, 5);
      const SELO = { baixando: () => svg(anel(0.3, { gira: true }), 'selo'), 'concluído': () => el('span', { class: 'selo ok' }, icon('check', { size: 12 })), falhou: () => el('span', { class: 'selo mal', text: '!' }) };
      clear(box).append(
        el('section', { class: 'nt-cartoes', 'aria-label': 'Estante' }, ...(est || []).map((f) => cartao(f, f.name, f.exists ? abre(f) : null, { estado: f.exists ? '' : 'foi movido',
          tirar: el('button', { class: 'nt-tira', 'data-dica': 'Tirar da estante', 'aria-label': `Tirar ${f.name} da estante`, onclick: tentar(async () => { await invoke('util_shelf_remove', { path: f.path }); pintar(); }) }, icon('close', { size: 12 })) })),
        extra('plus', 'Pôr um arquivo na estante', juntar)),
        el('section', { class: 'nt-cartoes', 'aria-label': 'Downloads' }, ...dls.map((d) => cartao(d, d.name, d.status === 'concluído' ? abre(d) : null, { estado: d.status === 'concluído' ? '' : d.status, selo: SELO[d.status]?.() })),
          extra('folder', 'Pasta de downloads', ir(async () => { const l = await invoke('fs_places').catch(() => []); if (l[0]) wm.open('files', { payload: { path: l[0].path + '/Downloads/Excalibur' } }); }))));
    };
    aberto.repintar = pintar;
    await pintar();
  },

  // ---------- calculadora: teclado do computador ou botões; % como numa calculadora comum (200 + 10% = 220)
  calculadora(box) {
    const campo = el('input', { class: 'nt-conta', 'aria-label': 'Conta', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', placeholder: '0', value: conta });
    const res = el('button', { class: 'nt-res', 'data-dica': 'Copiar o resultado', 'aria-live': 'polite', onclick: () => { const t = res.textContent; if (t) navigator.clipboard?.writeText(t).then(() => dica('Copiado')); } });
    const antes = el('div', { class: 'nt-antes' });
    const ver = () => { conta = campo.value; const r = calcular(conta); res.textContent = r === null ? '' : formatar(r); res.disabled = r === null; };
    const por = (t) => { const a = campo.selectionStart ?? campo.value.length; campo.setRangeText(t, a, campo.selectionEnd ?? a, 'end'); ver(); };
    const listar = () => clear(antes).append(...feitas.slice(0, 5).map(([c, r]) => el('button', { 'data-dica': `${c} = ${formatar(r)}`, 'aria-label': `Usar ${formatar(r)}`, text: formatar(r), onclick: () => { por(formatar(r, false)); campo.focus(); } })));
    const igual = () => {
      const r = calcular(conta);
      if (r === null) return;
      if (feitas[0]?.[0] !== conta) feitas.unshift([conta, r]);
      feitas.length = Math.min(feitas.length, 5);
      campo.value = formatar(r, false); ver(); listar();
    };
    const FAZ = { C: () => { campo.value = ''; ver(); }, '⌫': () => { const f = campo.selectionEnd, i = campo.selectionStart; campo.setRangeText('', i === f ? Math.max(0, i - 1) : i, f, 'end'); ver(); }, '=': igual };
    const NOME = { C: 'Limpar', '⌫': 'Apagar', '=': 'Igual', '÷': 'Dividir', '×': 'Multiplicar', '−': 'Subtrair', '+': 'Somar', '%': 'Por cento', ',': 'Vírgula' };
    const teclas = [...'789÷C456×⌫123−(0,%+)='];
    box.append(el('div', { class: 'nt-visor' }, campo, res, antes),
      el('div', { class: 'nt-teclas' }, ...teclas.map((t) => el('button', { class: /\d|,/.test(t) ? '' : t === '=' ? 'igual' : 'op', text: t, 'data-t': t, 'aria-label': NOME[t] || t, onmousedown: (e) => e.preventDefault(), onclick: () => (FAZ[t] || (() => por(t)))() }))));
    campo.addEventListener('input', ver);
    campo.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === '=') { e.preventDefault(); igual(); } });
    ver(); listar();
    if (aberto.preso) { campo.focus(); campo.setSelectionRange(conta.length, conta.length); }
  },

  // ---------- histórico da área de transferência
  async copiados(box) {
    const prefs = await invoke('util_clip_prefs').catch(() => ({ on: false, days: 7 }));
    if (!box.isConnected || aba !== 'copiados') return;
    if (!prefs?.on) {
      box.append(el('div', { class: 'nt-convite' }, ico(IC.copiados), el('p', { text: 'Fica só neste computador. Senhas do Cofre não entram.' }),
        el('button', { class: 'btn primary', text: 'Guardar o que eu copiar', onclick: tentar(async () => { await invoke('util_clip_set_prefs', { prefs: { ...prefs, on: true } }); mostrar('copiados'); }) })));
      return;
    }
    const q = el('input', { type: 'search', placeholder: 'Buscar', 'aria-label': 'Buscar nos copiados', hidden: true }), lista = el('div', { class: 'nt-clipes' });
    const cartao = (c) => {
      const k = tipoCopia(c.text), curto = c.text.replace(/\s+/g, ' ').slice(0, 90);
      const site = k.tipo === 'site' ? siteDe(k.host) : null;
      const b = el('button', { class: 'nt-clipe ' + k.tipo, 'data-dica': curto, 'aria-label': `Copiar de novo: ${curto}`, onclick: tentar(async () => { await invoke('util_clip_copy', { id: c.id }); fechar(); toast('Copiado. Cole com ⌘V.'); }) },
        site ? el('span', { class: 'logo', style: `color:${site.cor}` }, site.logo ? svg(`<svg viewBox="0 0 24 24">${site.logo}</svg>`) : icon('link')) : null,
        k.tipo === 'cor' ? null : el('span', { class: 't', text: site ? k.host : k.inicio }), c.pinned ? el('span', { class: 'fixo' }, icon('bookmark', { size: 13, filled: true })) : null);
      if (k.tipo === 'cor') b.style.backgroundColor = k.cor;
      return b;
    };
    const encher = async () => {
      const l = (await invoke('util_clips', { query: q.value }).catch(() => [])) || [];
      if (l.length > 12) q.hidden = false;
      clear(lista).append(...(l.length ? l.slice(0, 40).map(cartao) : [el('div', { class: 'nt-vazio', role: 'img', 'aria-label': q.value ? 'Nada encontrado' : 'Nada copiado ainda' }, ico(q.value ? IC.busca : IC.copiados))]));
    };
    q.addEventListener('input', encher);
    box.append(q, lista);
    encher();
  },
};
