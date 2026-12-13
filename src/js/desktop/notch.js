// Painel da Albion, a notch (decisões #73, #75, #76, #109 e #110). A notch mostra o que acontece agora e os controles rápidos;
// ir a um app (e os menus de cada app) é papel da Dock. No topo, busca, hora com a data e o menu do sistema (energia);
// embaixo, cinco abas com nome. Tudo lê ou muda algo de verdade. Abre ao parar o mouse na notch e fecha ao sair; com um
// clique, fica aberto até clicar fora ou Esc. Dois dedos para os lados trocam de aba; para cima e para baixo, no topo,
// mudam o volume.
import { invoke, arquivoSrc } from '../api.js';
import { el, clear, toast, errMsg, usarCss } from '../util.js';
import * as wm from '../windows/wm.js';
import { icon } from '../icons.js';
import { fileCategory, iconeGrande } from '../files/icons.js';
import { siteDe } from '../workspace/sites.js';
import { closeMenu, popMenu } from './menu.js';
import { gradeMes, somarMeses, ymd, diaSemana, MESES, DIAS_SEMANA } from './calendario-core.js';
import { calcular, formatar } from './calculo.js';
import { proximo, emQuanto, semana, linkDe, tipoCopia, anel } from './notch-core.js';

const ico = (d) => { const s = el('span', { class: 'nt-ic', 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 24 24">${d}</svg>`; return s; }; // SVG estático deste arquivo
const IC = {
  hoje: '<rect x="4" y="5.5" width="16" height="14.5" rx="3"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
  controles: '<path d="M4 8h9M17 8h3M4 16h3M11 16h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>',
  arquivos: '<path d="M12 4v9M8.5 9.5L12 13l3.5-3.5M4 13.5V17a2.5 2.5 0 0 0 2.5 2.5h11A2.5 2.5 0 0 0 20 17v-3.5"/>',
  copiados: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.5"/><path d="M15.5 8.5v-2A2.5 2.5 0 0 0 13 4H6.5A2.5 2.5 0 0 0 4 6.5V13a2.5 2.5 0 0 0 2.5 2.5h2"/>',
  energia: '<path d="M12 4v7.5"/><path d="M7.4 7a7 7 0 1 0 9.2 0"/>',
  sol: '<circle cx="12" cy="12" r="3.5"/><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6L18 18M18 6l-1.4 1.4M7.4 16.6L6 18"/>',
  busca: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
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
const NOMES = { hoje: 'Hoje', controles: 'Controles', arquivos: 'Arquivos', copiados: 'Copiados', calculadora: 'Calculadora' };
const ORDEM = Object.keys(NOMES);
const tentar = (f) => async (...a) => { try { return await f(...a); } catch (e) { toast(errMsg(e), true); return undefined; } };
const svg = (txt, cls = '') => { const s = el('span', { class: cls, 'aria-hidden': 'true' }); s.innerHTML = txt; return s; }; // só SVG estático ou de notch-core
const ib = (icone, nome, onclick, cls = '') => el('button', { class: 'nt-ib ' + cls, 'data-dica': nome, 'aria-label': nome, onclick }, typeof icone === 'string' ? ico(icone) : icone);
const ir = (f) => () => { fechar(); f(); };
const hm = (s) => String(s).slice(11, 16);

export const estaAberta = () => !!aberto;
export function alternar(api, qual) {
  if (!aberto) return abrir(api, true, qual);
  if (!aberto.preso) { aberto.preso = true; if (api.clock.matches(':focus-visible')) aberto.node.querySelector('.nt-aba.on')?.focus(); } else fechar(true);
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
  const d = new Date(), data = `${diaSemana(d)}, ${d.getDate()} de ${MESES[d.getMonth()]}`;
  const hora = el('button', { class: 'nt-hora', 'aria-label': `${data}, ${api.clock.textContent.slice(-5)}: fechar o painel`, onclick: () => alternar(api) },
    el('b', { text: api.clock.textContent.slice(-5) }), el('span', { text: data }));
  const linha = el('div', { class: 'nt-dica', 'aria-hidden': 'true' });
  // energia: bloquear, suspender, desligar, janelas e mesas, atalhos e ajustes (o menu do sistema; decisão #110)
  const energia = ib(IC.energia, 'Sistema: bloquear, desligar e ajustes', (e) => {
    aberto.preso = true;
    const r = e.currentTarget.getBoundingClientRect();
    energia.setAttribute('aria-expanded', 'true');
    popMenu(r.right - 230, r.bottom + 6, fechando(api.sistema()), { onClose: () => energia.setAttribute('aria-expanded', 'false') });
  }, 'nt-canto');
  energia.setAttribute('aria-haspopup', 'menu'); energia.setAttribute('aria-expanded', 'false');
  const topo = el('div', { class: 'nt-topo' }, ib(IC.busca, 'Buscar  ⌘K', ir(api.openSearch), 'nt-canto'), hora, energia);
  const node = el('div', { id: 'notch', role: 'dialog', 'aria-label': 'Albion' }, topo, abas, corpo, linha);
  const digitando = () => { const a = document.activeElement; return node.contains(a) && a.matches('input:not([type=range]):not([type=checkbox])') && !!a.value; };
  const noMenu = (t) => t instanceof Element && !!t.closest('.menu');
  const fora = (e) => { if (!node.contains(e.target) && !noMenu(e.target)) fechar(); };
  const tecla = (e) => { if (e.key === 'Escape' && !document.querySelector('.menu')) { e.preventDefault(); e.stopPropagation(); fechar(true); return; }
    // com a Albion aberta, começar a digitar um número já abre a calculadora
    if (/^[\d(]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey && !(document.activeElement?.isContentEditable || document.activeElement?.matches('input, textarea, select, iframe'))) { e.preventDefault(); aberto.preso = true; conta += e.key; mostrar('calculadora'); } };
  const perdeu = () => { if (!aberto?.preso) fechar(); };
  const baixou = () => { if (aba === 'arquivos') aberto?.repintar?.(); };
  aberto = { node, corpo, abas, api, preso, fora, tecla, perdeu, baixou, saida: 0, dica: linha, data: '' };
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
  const inicio = [qual, api.cfg().albion_tab, aba].find((k) => NOMES[k]) || 'hoje'; // "menus" virou o rodapé (decisão #109)
  mostrar(inicio);
  // o foco vai para as abas só quando a Albion foi aberta pelo teclado (pelo mouse, nenhum anel de foco aparece)
  if (preso && api.clock.matches(':focus-visible')) abas.querySelector('.on')?.focus();
}

function mostrar(id) {
  aba = id;
  const { abas, corpo, api } = aberto;
  aberto.repintar = null;
  if (!abas.childElementCount) {
    abas.append(...ORDEM.map((k) => el('button', { class: 'nt-aba', role: 'tab', 'data-aba': k, onclick: () => mostrar(k) }, ico(IC[k]), el('span', { text: NOMES[k] }))));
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

// cor de cada controle no visual de caixas da Dock (mesma família das cores das categorias do Merlim)
const COR = { wifi: '#3b82c4', bt: '#3f63b8', cafe: '#b7791f', tema: '#6a4fb0', escudo: '#2f7d4f', captura: '#5f6875', tocar: '#a83e6e', pausar: '#a83e6e' };

// escolher um item de menu fecha a Albion antes de agir (a janela ou o diálogo do item fica à vista)
const fechando = (l) => l.map((it) => (it === 'sep' ? it : { ...it, action: it.action && (() => { fechar(); it.action(); }),
  items: it.items && (() => fechando(typeof it.items === 'function' ? it.items() : it.items)) }));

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
  // ---------- o próximo compromisso numa linha de texto, a semana (o mês abre com um clique) e a lista do dia escolhido
  hoje(box) {
    const agora = new Date(), hoje = ymd(agora);
    let sel = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()), vis = { ano: sel.getFullYear(), mes: sel.getMonth() }, mes = false;
    const prox = el('div', { class: 'nt-prox' }), dias = el('div', { class: 'nt-dias' }), lista = el('div', { class: 'nt-lista', 'aria-live': 'polite' });
    const titulo = el('h3'), novo = el('button', { class: 'nt-link', type: 'button', 'aria-expanded': 'false', text: '+ Novo' });
    const campo = el('input', { placeholder: 'Ex.: dentista sexta às 10h', 'aria-label': 'Novo compromisso ou lembrete', autocomplete: 'off' });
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
        campo.value = ''; abrirNovo(false);
        const [y, m, d] = p.at.slice(0, 10).split('-').map(Number);
        ver(new Date(y, m - 1, d)); cabeca();
      })();
    } }, campo, el('small', { text: 'Com hora vira compromisso na Agenda; sem hora, lembrete.' }));
    const abrirNovo = (on) => { form.hidden = !on; novo.setAttribute('aria-expanded', String(on)); if (on) { aberto.preso = true; campo.focus(); } };
    novo.onclick = () => abrirNovo(form.hidden);
    const ver = (d) => { sel = d; vis = { ano: d.getFullYear(), mes: d.getMonth() }; pintar(); encher(); };

    const cabeca = async () => {
      const amanha = ymd(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 2));
      const p = proximo(await invoke('agenda_range', { from: hoje + 'T00:00', to: amanha + 'T00:00' }).catch(() => []), new Date());
      const link = p && linkDe(p.ev);
      clear(prox).append(...[
        p ? el('button', { class: 'nt-prox-ev', 'aria-label': `Próximo: ${p.ev.title}, ${emQuanto(p.min)}, às ${hm(p.ev.occ_start)}. Abrir a Agenda`, onclick: ir(() => wm.open('agenda')) },
          el('span', { class: 'nt-quando', text: emQuanto(p.min) }), el('span', { class: 'nt-titulo', text: p.ev.title }), el('span', { class: 'h', text: hm(p.ev.occ_start) }))
          : el('span', { class: 'nt-prox-vazio', text: 'Nenhum compromisso nas próximas horas' }),
        link ? el('button', { class: 'btn primary', type: 'button', text: 'Entrar', title: 'Entrar na reunião: ' + new URL(link).hostname, onclick: ir(() => wm.ctxBase.navigate(link)) }) : null,
      ].filter(Boolean));
    };
    const botaoDia = (d, cls, rotulo) => {
      const k = ymd(d);
      return el('button', { class: [cls, k === hoje && 'hoje', k === ymd(sel) && 'sel'].filter(Boolean).join(' '), 'data-dia': k, 'aria-current': k === hoje ? 'date' : null, 'aria-pressed': String(k === ymd(sel)),
        'aria-label': d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), onclick: () => ver(d) }, rotulo ? el('small', { text: rotulo }) : null, el('span', { text: String(d.getDate()) }));
    };
    const pintar = async () => {
      const troca = el('button', { class: 'nt-link', type: 'button', 'aria-expanded': String(mes), text: mes ? 'Semana' : 'Mês', onclick: () => { mes = !mes; pintar(); } });
      const nav = (n) => () => { vis = somarMeses(vis, n); pintar(); };
      const datas = mes ? gradeMes(vis.ano, vis.mes).map((c) => new Date(c.ano, c.mes, c.dia)) : semana(sel);
      clear(dias).append(...(mes
        ? [el('div', { class: 'nt-cab' }, ib(icon('back'), 'Mês anterior', nav(-1)), el('span', { text: `${MESES[vis.mes]} ${vis.ano}` }), ib(icon('forward'), 'Mês seguinte', nav(1)), troca),
          el('div', { class: 'nt-grade' }, ...datas.map((d) => botaoDia(d, d.getMonth() !== vis.mes ? 'fora' : '')))]
        : [el('div', { class: 'nt-semana' }, ...datas.map((d) => botaoDia(d, '', DIAS_SEMANA[d.getDay()].slice(0, 3))), troca)]));
      // pontinho nos dias com compromisso
      const occ = await invoke('agenda_range', { from: ymd(datas[0]) + 'T00:00', to: ymd(datas.at(-1)) + 'T23:59' }).catch(() => []);
      for (const o of occ || []) dias.querySelector(`[data-dia="${String(o.occ_start).slice(0, 10)}"]`)?.classList.add('tem');
    };
    const encher = async () => {
      const k = ymd(sel), seg = ymd(new Date(sel.getFullYear(), sel.getMonth(), sel.getDate() + 1));
      titulo.textContent = k === hoje ? 'Hoje' : sel.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
      const [occ, rem] = await Promise.all([invoke('agenda_range', { from: k + 'T00:00', to: seg + 'T00:00' }).catch(() => []), invoke('reminders_list').catch(() => [])]);
      if (k !== ymd(sel)) return;
      // em "hoje" entram também os lembretes atrasados e os sem data
      const meus = (rem || []).filter((r) => !r.done && (k === hoje ? !r.at || r.at.slice(0, 10) <= k : r.at?.slice(0, 10) === k));
      const linhas = [...(occ || []).map((o) => [o.all_day ? '' : hm(o.occ_start), el('button', { class: 'nt-item', type: 'button', onclick: ir(() => wm.open('agenda')) },
        el('span', { class: 'h', text: o.all_day ? 'dia todo' : hm(o.occ_start) }), el('span', { class: 't', text: o.title }))]),
      ...meus.map((r) => { const tarde = r.at && r.at.slice(0, 10) < hoje; return [r.at?.slice(11, 16) || '', el('label', { class: 'nt-item' },
        el('span', { class: 'h' + (tarde ? ' mal' : ''), text: tarde ? 'atrasado' : r.at?.slice(11, 16) || '' }),
        el('span', { class: 't', text: r.title }),
        el('input', { type: 'checkbox', 'aria-label': `Concluir ${r.title}`, onchange: tentar(async () => { await invoke('reminder_save', { reminder: { ...r, done: true } }); encher(); }) }))]; })]
        .sort((a, b) => a[0].localeCompare(b[0])).map((l) => l[1]);
      clear(lista).append(...(linhas.length ? linhas : [el('p', { class: 'nt-vazio-t', text: 'Nada marcado.' })]));
    };
    box.append(prox, dias, el('div', { class: 'nt-sec' }, titulo, novo), form, lista);
    cabeca(); pintar(); encher();
  },

  // ---------- rede, som, bateria, energia, tema, privacidade e captura
  async controles(box, api) {
    const fila = el('div', { class: 'nt-fila' }), faixa = el('div', { class: 'nt-faixa' });
    box.append(fila, faixa);
    // cada controle: caixa com o ícone (na cor do controle quando a Dock usa caixas), nome e estado escritos embaixo
    const bola = (k, nome, estado, on, onclick, extra) => el('button', { class: 'nt-bola' + (on ? ' on' : ''), style: `--tile:${COR[k] || COR.captura}`, 'aria-pressed': on == null ? null : String(!!on), 'aria-label': estado ? `${nome}: ${estado}` : nome, onclick },
      el('span', { class: 'nt-cara' }, ico(IC[k]), extra), el('span', { class: 'nt-rot', text: nome }), el('span', { class: 'nt-est', text: estado || ' ' }));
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
        acordado ? segurar(bola('cafe', 'Acordado', !acordado.on ? 'desligado' : ate ? 'até ' + ate.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'ligado', acordado.on, mexer(() => invoke('util_awake', { minutes: 0, on: !acordado.on })),
          ate ? svg(anel((ate - Date.now()) / 7200000)) : null), opcoes([['30 minutos', 30], ['1 hora', 60], ['2 horas', 120]].map(([label, m]) => ({ label, action: acordar(m) })))) : null,
        segurar(bola('tema', 'Tema', escuro ? 'escuro' : 'claro', escuro, mexer(() => api.aplicar({ theme: escuro ? 'light' : 'dark' }))),
          opcoes([['light', 'Claro'], ['hybrid', 'Híbrido'], ['dark', 'Escuro']].map(([t, label]) => ({ label, checked: (['hybrid', 'dark'].includes(api.cfg().theme) ? api.cfg().theme : 'light') === t, action: () => api.aplicar({ theme: t }) })))),
        bola('escudo', 'Escudo', st?.tor ? 'rede Tor' : bloqueados ? `${bloqueados > 999 ? '999+' : bloqueados} bloqueados` : 'ativo', st?.tor, ir(() => wm.open('privacy'))),
        bola('captura', 'Capturar', 'uma área', null, ir(tentar(async () => {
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
      if (typeof b?.brilho === 'number') {
        let espera = 0;
        const luz = el('input', { type: 'range', min: '0', max: '100', value: String(b.brilho), 'aria-label': 'Brilho da tela', style: `--v:${b.brilho}%`, oninput: () => {
          luz.style.setProperty('--v', luz.value + '%'); dica(`Brilho ${luz.value}%`);
          clearTimeout(espera); espera = setTimeout(tentar(() => invoke('tray_set_brightness', { nivel: Number(luz.value) })), 60);
        } });
        faixa.append(el('div', { class: 'nt-vol nt-luz' }, luz, el('span', { class: 'nt-ib' }, ico(IC.sol))));
      }
      if (bat) {
        const t = `Bateria ${bat.percentual}%${bat.carregando ? ', carregando' : bat.na_tomada ? ', na tomada' : bat.restante ? `, ${bat.restante} restantes` : ''}`;
        faixa.append(el('button', { class: 'nt-anel nt-bat' + (bat.percentual <= 15 && !bat.na_tomada ? ' mal' : ''), 'data-dica': t, 'aria-label': t, onclick: sistema('bateria') }, svg(anel(bat.percentual / 100)), el('span', { class: 'nt-falta', text: String(bat.percentual) })));
      }
    };
    await pintar(false);
    if (fila.isConnected) pintar(true); // relê o Bluetooth, que é mais lento
  },

  // ---------- estante (arquivos à mão), abertos há pouco e downloads, com os mesmos ícones da grade do Acervo
  async arquivos(box, api) {
    api.visto?.();
    usarCss('sob-demanda/icones-grandes');
    const cartao = (f, nome, onclick, { estado = '', tirar = null } = {}) => {
      const cara = iconeGrande(f, el);
      if (fileCategory(f) === 'imagem' && f.path && f.exists !== false && !estado) arquivoSrc(f.path).then((u) => { const i = el('img', { src: u, alt: '', onload: () => { cara.classList.add('com-mini'); cara.replaceChildren(i); } }); }).catch(() => {});
      return el('div', { class: 'nt-cartao' }, el('button', { class: 'nt-abre', type: 'button', title: nome, 'aria-label': estado ? `${nome}: ${estado}` : nome, disabled: !onclick, onclick },
        cara, el('span', { class: 't', text: nome }), el('span', { class: 'nt-estado' + (estado === 'falhou' ? ' mal' : ''), text: estado })), tirar);
    };
    const secao = (titulo, acao, itens, vazio) => el('section', { class: 'nt-bloco', 'aria-label': titulo }, el('div', { class: 'nt-sec' }, el('h3', { text: titulo }), acao),
      itens.length ? el('div', { class: 'nt-cartoes' }, ...itens) : el('p', { class: 'nt-vazio-t', text: vazio }));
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
      const rec = (api.recentes?.() || []).slice(0, 6).map((path) => ({ path, name: path.split('/').pop(), is_dir: false }));
      const dls = (dl || []).slice().sort((a, b) => b.started - a.started).slice(0, 6);
      const link = (texto, onclick) => el('button', { class: 'nt-link', type: 'button', text: texto, onclick });
      clear(box).append(
        secao('Estante', link('+ Adicionar', juntar), (est || []).map((f) => cartao(f, f.name, f.exists ? abre(f) : null, { estado: f.exists ? '' : 'foi movido',
          tirar: el('button', { class: 'nt-tira', type: 'button', title: 'Tirar da estante', 'aria-label': `Tirar ${f.name} da estante`, onclick: tentar(async () => { await invoke('util_shelf_remove', { path: f.path }); pintar(); }) }, icon('close', { size: 12 })) })),
        'Ponha aqui os arquivos que você usa sempre.'),
        ...(rec.length ? [secao('Abertos há pouco', null, rec.map((f) => cartao(f, f.name, abre(f))), '')] : []),
        secao('Downloads', link('Abrir a pasta', ir(async () => { const l = await invoke('fs_places').catch(() => []); const d = l.find((p) => p.id === 'downloads'); if (d) wm.open('files', { payload: { path: d.path + '/Excalibur' } }); })),
          dls.map((d) => cartao(d, d.name, d.status === 'concluído' ? abre(d) : null, { estado: d.status === 'concluído' ? '' : d.status })), 'Nenhum download ainda.'));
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
        k.tipo === 'cor' ? el('span', { class: 'amostra' }) : null, el('span', { class: 't', text: site ? k.host : k.tipo === 'cor' ? k.cor : k.inicio }), c.pinned ? el('span', { class: 'fixo' }, icon('bookmark', { size: 13, filled: true })) : null);
      if (k.tipo === 'cor') b.querySelector('.amostra').style.backgroundColor = k.cor; // cor validada por tipoCopia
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
