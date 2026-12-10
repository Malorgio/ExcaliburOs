// Rede (decisão #118): quem está na sua rede local, desde quando, e o tráfego deste Mac. O roteador de casa não tem
// API, então tudo vem do próprio Mac (tabela ARP, mDNS, contadores da interface; ver src-tauri/src/rede.rs). O que só
// um roteador com API faria (banda por aparelho, desconectar, bloquear, limites) aparece desligado e explicado.
import { invoke, listen } from '../api.js';
import * as wm from '../windows/wm.js';
import { el, clear, toast, errMsg, confirmBox, ask, fmtBytes } from '../util.js';
import { duracao, haQuanto, tipo, nomeDe, taxa, fmtTaxa, filtrar, anomalias, SEM_API } from './rede-core.js';

const SV = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const IC = {
  roteador: SV('<rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 16.5h.01M10 16.5h.01M8 13l-2-7M16 13l2-7"/>'),
  computador: SV('<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2.5 19.5h19"/>'),
  celular: SV('<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 17.5h2"/>'),
  tablet: SV('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M11 17.5h2"/>'),
  tv: SV('<rect x="3" y="5" width="18" height="12" rx="1.5"/><path d="M8 20.5h8"/>'),
  impressora: SV('<path d="M7 9V4h10v5"/><rect x="4" y="9" width="16" height="7" rx="1.5"/><path d="M7 14h10v6H7z"/>'),
  console: SV('<path d="M7 8h10a4 4 0 0 1 4 4v1a3 3 0 0 1-5.4 1.8L15 14H9l-.6.8A3 3 0 0 1 3 13v-1a4 4 0 0 1 4-4z"/><path d="M8 11v2M7 12h2"/>'),
  casa: SV('<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-5h4v5"/>'),
  desconhecido: SV('<circle cx="12" cy="12" r="8.5"/><path d="M9.8 9.6a2.3 2.3 0 1 1 3.2 2.1c-.6.3-1 .8-1 1.5v.4M12 16.8h.01"/>'),
};
const ico = (k) => { const s = el('span', { class: 'rd-ic', 'aria-hidden': 'true' }); s.innerHTML = IC[k] || IC.desconhecido; return s; }; // SVG estático acima
const agora = () => Math.floor(Date.now() / 1000);
const quando = (ts) => new Date(ts * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const ATOR = { voce: 'Você', nova: 'Nova', sistema: 'Sistema' };

let inst = null;

export async function mount(root) {
  const S = { aba: 'disp', estado: null, lista: [], sel: null, hist: null, q: '', soOnline: false, varrendo: false, leituras: [], apps: null, audit: [] };
  let vivo = true;
  const timers = [];
  const box = el('div', { class: 'rd' });
  root.append(box);

  async function carregar() {
    try { S.estado = await invoke('rede_estado'); } catch (e) { toast(errMsg(e), true, { app: 'rede' }); }
    if (S.estado?.ativo) {
      try { S.lista = await invoke('rede_lista'); } catch (e) { toast(errMsg(e), true, { app: 'rede' }); }
    }
    render();
  }

  async function varrer(auto = false) {
    if (S.varrendo || !S.estado?.ativo) return;
    S.varrendo = true; render();
    try {
      const r = await invoke('rede_varrer', {});
      S.erroVarredura = '';
      S.lista = await invoke('rede_lista');
      S.estado = await invoke('rede_estado');
      if (!auto) toast(`${r.online} aparelho${r.online === 1 ? '' : 's'} na rede${r.novos.length ? `, ${r.novos.length} novo${r.novos.length > 1 ? 's' : ''}` : ''}.`, false, { app: 'rede' });
    } catch (e) {
      S.erroVarredura = errMsg(e);
      if (!auto && !/Rede Local/.test(S.erroVarredura)) toast(S.erroVarredura, true, { app: 'rede' });
    }
    S.varrendo = false;
    if (S.sel) await abrir(S.sel, false);
    render();
  }

  async function abrir(mac, pintar = true) {
    S.sel = mac;
    try { S.hist = await invoke('rede_historico', { mac }); } catch { S.hist = null; }
    if (pintar) render();
  }

  async function ligar(ativo) {
    if (ativo && !(await confirmBox('Ligar a Rede? Para descobrir os aparelhos, o Excalibur manda um pacote vazio para cada endereço da sua rede local (nada sai para a internet) e lê a tabela de vizinhos do Mac. Com a janela aberta, isso se repete a cada 5 minutos.', { ok: 'Ligar', danger: false }))) return;
    try {
      await invoke('rede_configurar', { ativo });
      await carregar();
      if (ativo) varrer();
    } catch (e) { toast(errMsg(e), true, { app: 'rede' }); }
  }

  // ------------------------------------------------------------------ telas
  function render() {
    if (!vivo) return;
    clear(box);
    const e = S.estado;
    if (!e) return box.append(el('div', { class: 'empty', text: 'Carregando…' }));
    if (!e.ativo) return telaDesligada();
    const abas = [['disp', 'Aparelhos'], ['mac', 'Este Mac'], ['registro', 'Registro'], ['ajustes', 'Ajustes']];
    box.append(el('div', { class: 'rd-topo' },
      el('div', { class: 'rd-abas', role: 'tablist', 'aria-label': 'Seções da Rede' },
        ...abas.map(([k, t]) => el('button', { class: 'rd-aba' + (S.aba === k ? ' on' : ''), role: 'tab', 'aria-selected': String(S.aba === k), text: t, onclick: () => trocar(k) }))),
      el('span', { class: 'grow' }),
      el('span', { class: 'muted rd-quando', text: e.ultima ? `Última varredura ${haQuanto(e.ultima, agora())}` : 'Ainda não varrida' }),
      el('button', { class: 'btn primary', text: S.varrendo ? 'Varrendo…' : 'Varrer agora', disabled: S.varrendo, onclick: () => varrer() })));
    const corpo = el('div', { class: 'rd-corpo' });
    box.append(corpo);
    if (S.aba === 'disp') aparelhos(corpo);
    else if (S.aba === 'mac') esteMac(corpo);
    else if (S.aba === 'registro') registro(corpo);
    else ajustes(corpo);
  }

  async function trocar(k) {
    S.aba = k;
    if (k === 'registro') { try { S.audit = await invoke('rede_audit_list'); } catch (e) { toast(errMsg(e), true, { app: 'rede' }); } }
    if (k === 'mac') lerTrafego();
    render();
  }

  function telaDesligada() {
    const e = S.estado;
    box.append(el('div', { class: 'rd-vazio' }, ico('roteador'),
      el('h1', { text: 'Quem está na sua rede' }),
      el('p', { class: 'muted', text: 'Veja os aparelhos conectados ao seu Wi‑Fi, desde quando estão online, quem é novo, e quanto este Mac está usando da internet. Tudo fica neste computador.' }),
      e.erro ? el('p', { class: 'rd-aviso', text: e.erro }) : e.interface ? el('p', { class: 'muted', text: `Rede ${e.interface.cidr} pela interface ${e.interface.nome}, roteador ${e.interface.gateway}.` }) : null,
      el('button', { class: 'btn primary', text: 'Ligar a Rede', disabled: !!e.erro, onclick: () => ligar(true) }),
      el('p', { class: 'rd-nota', text: 'Seu roteador não tem uma interface que o Excalibur possa usar, então desconectar ou limitar aparelhos não está disponível. Roteadores MikroTik, UniFi e OpenWrt poderão ser ligados no futuro.' })));
  }

  function aparelhos(corpo) {
    const lista = filtrar(S.lista, { q: S.q, online: S.soOnline });
    const on = S.lista.filter((d) => d.online).length;
    const busca = el('input', { type: 'search', placeholder: 'Buscar por nome, IP, MAC ou fabricante', 'aria-label': 'Buscar aparelhos', value: S.q,
      oninput: (ev) => { S.q = ev.target.value; const p = ev.target.selectionStart; render(); const n = box.querySelector('.rd-busca input'); n?.focus(); n?.setSelectionRange(p, p); } });
    const esquerda = el('div', { class: 'rd-lista' },
      el('div', { class: 'rd-busca row' }, busca,
        el('label', { class: 'rd-chk' }, el('input', { type: 'checkbox', checked: S.soOnline, onchange: (ev) => { S.soOnline = ev.target.checked; render(); } }), 'Só online')),
      S.erroVarredura ? el('p', { class: 'rd-aviso', role: 'alert', text: S.erroVarredura }) : '',
      atencao(),
      el('div', { class: 'muted rd-cont', text: `${on} online de ${S.lista.length} conhecido${S.lista.length === 1 ? '' : 's'}` }),
      lista.length ? el('ul', { class: 'rd-itens', 'aria-label': 'Aparelhos' }, ...lista.map((d) => el('li', {},
        el('button', { class: 'rd-item' + (S.sel === d.mac ? ' on' : ''), 'aria-current': S.sel === d.mac ? 'true' : null, onclick: () => abrir(d.mac) },
          ico(tipo(d)),
          el('span', { class: 'rd-item-txt' }, el('strong', { text: nomeDe(d) }), el('span', { class: 'muted', text: [d.ip, d.fabricante].filter(Boolean).join(' · ') })),
          el('span', { class: 'rd-pt ' + (d.online ? 'on' : 'off'), title: d.online ? 'Online' : 'Offline', 'aria-label': d.online ? 'online' : 'offline' }),
          d.confiavel || d.papel ? null : el('span', { class: 'rd-novo', text: 'não confirmado' })))))
        : el('div', { class: 'empty', text: S.lista.length ? 'Nenhum aparelho com esse filtro.' : S.varrendo ? 'Procurando aparelhos…' : 'Nenhum aparelho ainda. Clique em “Varrer agora”.' }));
    corpo.append(el('div', { class: 'rd-dois' }, esquerda, detalhe()));
  }

  /** Pontos de atenção (rede-core.anomalias): recolhidos num resumo; cada um abre o aparelho. */
  function atencao() {
    const l = anomalias(S.lista, agora(), { gateway: S.estado?.interface?.gateway || '' });
    if (!l.length) return '';
    const N = { alta: 'Importante', media: 'Atenção', baixa: 'Leve' };
    return el('details', { class: 'rd-atencao' + (l.some((a) => a.nivel === 'alta') ? ' alta' : ''), open: S.atencaoAberta || null,
      ontoggle: (ev) => { S.atencaoAberta = ev.target.open; } },
      el('summary', { text: `${l.length} ponto${l.length > 1 ? 's' : ''} de atenção` }),
      el('ul', {}, ...l.map((a) => el('li', {},
        el('button', { class: 'rd-at-item', onclick: () => abrir(a.macs[0]), 'aria-label': `${N[a.nivel]}: ${a.titulo}. Abrir o aparelho.` },
          el('span', { class: 'rd-at-nivel ' + a.nivel, text: N[a.nivel] }),
          el('span', { class: 'rd-at-txt' }, el('strong', { text: a.titulo }), el('span', { class: 'muted', text: a.detalhe })))))),
      el('p', { class: 'rd-nota', text: 'Palpites a partir da tabela de vizinhos deste Mac, não uma certeza.' }));
  }

  function detalhe() {
    const d = S.lista.find((x) => x.mac === S.sel);
    if (!d) return el('div', { class: 'rd-det empty', text: 'Escolha um aparelho para ver o histórico.' });
    const h = S.hist;
    const max = Math.max(3600, ...(h?.dias || [0]));
    const dias = h ? el('div', { class: 'rd-dias', role: 'img', 'aria-label': `Tempo online nos últimos 14 dias: ${h.dias.map(duracao).join(', ')}` },
      ...h.dias.map((s, i) => el('span', { class: 'rd-dia', title: `${new Date((agora() - (13 - i) * 86400) * 1000).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit' })}: ${duracao(s)}` },
        el('i', { style: `height:${Math.round((s / max) * 100)}%` })))) : null;
    const marca = (campo, rotulo, valor) => el('label', { class: 'rd-chk' }, el('input', { type: 'checkbox', checked: valor,
      onchange: async (ev) => { try { await invoke('rede_marcar', { mac: d.mac, campo, valor: ev.target.checked }); S.lista = await invoke('rede_lista'); render(); } catch (e) { toast(errMsg(e), true, { app: 'rede' }); } } }), rotulo);
    return el('div', { class: 'rd-det' },
      el('div', { class: 'rd-det-cab' }, ico(tipo(d)), el('div', { class: 'grow' }, el('h2', { text: nomeDe(d) }),
        el('div', { class: 'muted', text: d.online ? `Online desde ${d.desde ? quando(d.desde) : '—'}` : `Visto pela última vez ${haQuanto(d.ultimo, agora())}` })),
        el('button', { class: 'btn', text: 'Renomear', onclick: async () => {
          const n = await ask('Apelido do aparelho', { value: d.apelido || d.nome, ok: 'Salvar' });
          if (n == null) return;
          try { await invoke('rede_apelidar', { mac: d.mac, apelido: n }); S.lista = await invoke('rede_lista'); render(); } catch (e) { toast(errMsg(e), true, { app: 'rede' }); }
        } })),
      el('dl', { class: 'rd-dl' },
        el('dt', { text: 'IP' }), el('dd', { text: d.ip || '—' }),
        el('dt', { text: 'MAC' }), el('dd', { text: d.mac + (d.privado ? ' (privado, muda por rede)' : '') }),
        el('dt', { text: 'Fabricante' }), el('dd', { text: d.fabricante || (d.privado ? 'oculto pelo endereço privado' : 'desconhecido') }),
        el('dt', { text: 'Nome na rede' }), el('dd', { text: d.nome || '—' }),
        el('dt', { text: 'Conhecido desde' }), el('dd', { text: quando(d.primeiro) }),
        el('dt', { text: 'Online hoje' }), el('dd', { text: duracao(d.hoje) })),
      el('h3', { text: 'Últimos 14 dias' }), dias,
      el('div', { class: 'rd-marcas' }, marca('confiavel', 'Conheço este aparelho', d.confiavel), d.papel ? null : marca('celular', 'É o celular do Elo', d.celular)),
      el('h3', { text: 'Pelo roteador' }),
      el('ul', { class: 'rd-semapi' }, ...SEM_API.map(([t, p]) => el('li', {}, el('button', { class: 'btn', disabled: true, text: t, 'aria-describedby': null }), el('span', { class: 'muted', text: `${p} Indisponível: seu roteador não tem API.` })))),
      d.papel ? null : el('div', { class: 'row', style: 'justify-content:flex-end' }, el('button', { class: 'btn danger', text: 'Esquecer aparelho', onclick: async () => {
        if (!(await confirmBox(`Esquecer “${nomeDe(d)}” e apagar o histórico dele? Se ele voltar à rede, aparece como novo.`, { ok: 'Esquecer' }))) return;
        try { await invoke('rede_esquecer', { mac: d.mac }); S.sel = null; S.lista = await invoke('rede_lista'); render(); } catch (e) { toast(errMsg(e), true, { app: 'rede' }); }
      } })));
  }

  async function lerTrafego() {
    try {
      const c = await invoke('rede_trafego');
      S.leituras = [...S.leituras.slice(-30), c];
      if (S.aba === 'mac') pintarTrafego();
    } catch (e) { S.erroTrafego = errMsg(e); if (S.aba === 'mac') pintarTrafego(); }
  }

  function pintarTrafego() {
    const alvo = box.querySelector('.rd-trafego');
    if (!alvo) return;
    const l = S.leituras;
    const t = taxa(l[l.length - 2], l[l.length - 1]);
    const taxas = l.slice(1).map((b, i) => taxa(l[i], b)).filter(Boolean);
    const max = Math.max(1, ...taxas.map((x) => Math.max(x.rx, x.tx)));
    clear(alvo).append(
      S.erroTrafego && !l.length ? el('p', { class: 'rd-aviso', text: S.erroTrafego }) : '',
      el('div', { class: 'rd-taxas' },
        el('div', { class: 'card' }, el('span', { class: 'muted', text: 'Recebendo' }), el('strong', { text: t ? fmtTaxa(t.rx) : '…' })),
        el('div', { class: 'card' }, el('span', { class: 'muted', text: 'Enviando' }), el('strong', { text: t ? fmtTaxa(t.tx) : '…' }))),
      el('div', { class: 'rd-graf', role: 'img', 'aria-label': 'Tráfego dos últimos minutos' },
        ...taxas.map((x) => el('span', { class: 'rd-barra' }, el('i', { class: 'rx', style: `height:${(x.rx / max) * 100}%` }), el('i', { class: 'tx', style: `height:${(x.tx / max) * 100}%` })))),
      el('div', { class: 'muted rd-leg', text: 'Azul: recebendo · Lilás: enviando · uma leitura a cada 2 s com a janela à vista' }));
  }

  function esteMac(corpo) {
    const i = S.estado.interface;
    corpo.append(el('div', { class: 'rd-mac' },
      i ? el('dl', { class: 'rd-dl' },
        el('dt', { text: 'Interface' }), el('dd', { text: i.nome }),
        el('dt', { text: 'IP' }), el('dd', { text: i.ip }),
        el('dt', { text: 'Rede' }), el('dd', { text: `${i.cidr} (máscara ${i.mascara})` }),
        el('dt', { text: 'Roteador' }), el('dd', { text: i.gateway }),
        el('dt', { text: 'MAC' }), el('dd', { text: i.mac || '—' })) : el('p', { class: 'rd-aviso', text: S.estado.erro || 'Sem rede.' }),
      el('h3', { text: 'Tráfego agora' }), el('div', { class: 'rd-trafego' }),
      el('div', { class: 'row' }, el('h3', { class: 'grow', text: 'Tráfego por app' }),
        el('button', { class: 'btn', text: S.apps === 'lendo' ? 'Lendo…' : 'Ler agora', disabled: S.apps === 'lendo', onclick: async () => {
          S.apps = 'lendo'; render();
          try { S.apps = await invoke('rede_trafego_apps'); } catch (e) { S.apps = null; toast(errMsg(e), true, { app: 'rede' }); }
          render();
        } })),
      Array.isArray(S.apps) ? (S.apps.length ? el('table', { class: 'rd-tab' }, el('thead', {}, el('tr', {}, el('th', { text: 'App' }), el('th', { text: 'Recebido' }), el('th', { text: 'Enviado' }))),
        el('tbody', {}, ...S.apps.map(([n, a, b]) => el('tr', {}, el('td', { text: n }), el('td', { text: fmtBytes(a) }), el('td', { text: fmtBytes(b) })))))
        : el('div', { class: 'empty', text: 'Nenhum app com tráfego.' }))
        : el('p', { class: 'muted', text: 'Quanto cada app deste Mac recebeu e enviou desde que abriu (uma leitura do nettop do macOS, só quando você pede).' })));
    pintarTrafego();
  }

  function registro(corpo) {
    corpo.append(el('p', { class: 'muted', text: 'Tudo o que você, a Nova e o próprio Excalibur fizeram na Rede.' }),
      S.audit.length ? el('table', { class: 'rd-tab' }, el('thead', {}, el('tr', {}, el('th', { text: 'Quando' }), el('th', { text: 'Quem' }), el('th', { text: 'O quê' }), el('th', { text: 'Detalhe' }))),
        el('tbody', {}, ...S.audit.map(([at, a, o, d]) => el('tr', {}, el('td', { text: quando(at) }), el('td', { text: ATOR[a] || a }), el('td', { text: o }), el('td', { text: d })))))
        : el('div', { class: 'empty', text: 'Nada registrado ainda.' }));
  }

  function ajustes(corpo) {
    const e = S.estado;
    corpo.append(el('div', { class: 'rd-aj col' },
      el('div', { class: 'list-item row' }, el('div', { class: 'grow' }, el('div', { text: 'Módulo Rede' }),
        el('div', { class: 'muted', text: 'Desligado, nada roda e a rede não é sondada. O histórico já gravado continua aqui até você esquecer os aparelhos.' })),
        el('button', { class: 'btn', text: 'Desligar', onclick: () => ligar(false) })),
      el('div', { class: 'list-item row' }, el('div', { class: 'grow' }, el('div', { text: 'Elo automático' }),
        el('div', { class: 'muted', text: 'Quando o celular pareado no Elo aparece na rede, o Excalibur liga o Elo para ele reconectar sozinho. Verifica só a tabela de vizinhos do Mac a cada 5 minutos (sem enviar nada); cada vez que liga, fica no Registro.' })),
        el('button', { class: 'btn' + (e.elo_auto ? ' primary' : ''), text: e.elo_auto ? 'Ligado' : 'Desligado', 'aria-pressed': String(!!e.elo_auto), onclick: async () => {
          try { await invoke('rede_configurar', { eloAuto: !e.elo_auto }); await carregar(); } catch (er) { toast(errMsg(er), true, { app: 'rede' }); }
        } })),
      el('p', { class: 'muted', text: 'O celular do Elo é marcado sozinho quando ele conecta ao Elo com a Rede ligada, ou à mão no aparelho.' }),
      el('h3', { text: 'Roteadores com API' }),
      el('p', { class: 'muted', text: 'Banda por aparelho, desconectar, bloquear, limites e regras exigem um roteador que aceite comandos (MikroTik, UniFi, OpenWrt). O suporte a eles está planejado; até lá, essas ações aparecem desligadas.' })));
  }

  const unl = await listen('rede-elo', () => { if (vivo) toast('O celular pareado apareceu na rede: Elo ligado.', false, { app: 'rede' }); });
  inst = { parar: () => { vivo = false; timers.forEach(clearInterval); unl?.(); } };
  await carregar();
  if (S.estado?.ativo && (!S.estado.ultima || agora() - S.estado.ultima > 300)) varrer(true);
  timers.push(setInterval(wm.soVisivel(root, () => varrer(true)), 300_000));
  timers.push(setInterval(wm.soVisivel(root, () => { if (S.aba === 'mac') lerTrafego(); }), 2000));
}

export function unmount() { inst?.parar(); inst = null; }
