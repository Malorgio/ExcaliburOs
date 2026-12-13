// Avalon (tela inicial): busca central, páginas favoritas, previsão do tempo da cidade escolhida,
// downloads do navegador e torrents (em andamento, pausados, concluídos) e status de segurança.
import * as wm from '../windows/wm.js';
import { invoke, listen } from '../api.js';
import { el, clear, debounce, fmtDate, fmtBytes, toast, errMsg } from '../util.js';
import { groupDownloads } from './home-core.js';
import { siteDe } from './sites.js';
import { icon as iconeSis } from '../icons.js';
import { buscador } from '../navigation/buscadores.js';

let timers = [], unlisten = null, aoMudar = null;

// Ícones estáticos (nada externo é interpolado aqui).
const SVG = {
  sol: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  parcial: '<path d="M8 3.5v1.2M3.5 8h1.2M4.8 4.8l.9.9M11.2 4.8l-.9.9"/><path d="M5.6 10.4A3 3 0 1 1 10.7 7"/><path d="M8.5 19h9a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.6 1.4A2.8 2.8 0 0 0 8.5 19z"/>',
  nuvem: '<path d="M7 18.5h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.5 9.6 4.5 4.5 0 0 0 7 18.5z"/>',
  neblina: '<path d="M7 13.5h10.5a3.5 3.5 0 0 0 .5-6.9A5.5 5.5 0 0 0 7.4 5.3 4 4 0 0 0 7 13.5z"/><path d="M4 17h16M6 20.5h12"/>',
  garoa: '<path d="M7 15h10.5a3.8 3.8 0 0 0 .5-7.5A5.8 5.8 0 0 0 6.9 6.5 4.3 4.3 0 0 0 7 15z"/><path d="M9 18.5v.5M12 18v.5M15 18.5v.5"/>',
  chuva: '<path d="M7 14.5h10.5a3.8 3.8 0 0 0 .5-7.5A5.8 5.8 0 0 0 6.9 6 4.3 4.3 0 0 0 7 14.5z"/><path d="M9 17l-1 3M13 17l-1 3M17 17l-1 3"/>',
  neve: '<path d="M7 14h10.5a3.8 3.8 0 0 0 .5-7.5A5.8 5.8 0 0 0 6.9 5.5 4.3 4.3 0 0 0 7 14z"/><path d="M9 18h.01M12 20h.01M15 18h.01M10.5 21.5h.01M13.5 21.5h.01"/>',
  trovoada: '<path d="M7 14h10.5a3.8 3.8 0 0 0 .5-7.5A5.8 5.8 0 0 0 6.9 5.5 4.3 4.3 0 0 0 7 14z"/><path d="M12.5 14l-2 4h3l-2 4"/>',
  web: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.6 3.5 5.4 3.5 8.5s-1.1 5.9-3.5 8.5c-2.4-2.6-3.5-5.4-3.5-8.5s1.1-5.9 3.5-8.5z"/>',
  p2p: '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M8.3 7.2l2.6 8.4M15.7 7.2l-2.6 8.4M8.5 6h7"/>',
  pausa: '<path d="M9 6v12M15 6v12"/>',
  play: '<path d="M8 5.5v13l10-6.5z"/>',
  pasta: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  x: '<path d="M7 7l10 10M17 7L7 17"/>',
  atualizar: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v3.8h-3.8"/>',
};
function icon(name, size = 18) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.6');
  s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = SVG[name] || SVG.nuvem; // constante local
  return s;
}

const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
// logo oficial do site em uma cor, na caixa da Dock; sem logo, a inicial
function selo(h) {
  const { logo, cor } = siteDe(h);
  const s = el('span', { class: 'hm-badge', style: `--tile:${cor}`, 'aria-hidden': 'true', text: logo ? '' : (h[0] || '•').toUpperCase() });
  if (logo) s.innerHTML = `<svg viewBox="0 0 24 24">${logo}</svg>`; // SVG estático de sites.js
  return s;
}
const WD = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const dayName = (iso, i) => (i === 0 ? 'Hoje' : WD[new Date(iso + 'T12:00:00').getDay()] || iso);

export async function mount(root, ctx) {
  const input = el('input', { type: 'text', class: 'campo-nu', placeholder: 'Pesquisar na web ou digitar endereço', spellcheck: 'false', 'aria-label': 'Pesquisar' });
  const box = el('div', { class: 'suggest', hidden: true });
  let items = [], sel = -1;
  const go = (q) => { if (q?.trim()) ctx.navigate(q); };
  const paint = () => {
    clear(box);
    items.forEach((s, i) => box.append(el('div', { class: i === sel ? 'sel' : '', text: s, onmousedown: (e) => { e.preventDefault(); go(s); } })));
    box.hidden = !items.length;
  };
  const fetchSuggest = debounce(async () => {
    const q = input.value.trim();
    try { items = q ? await invoke('suggest', { q }) : []; } catch { items = []; }
    sel = -1; paint();
  }, 150);
  input.addEventListener('input', fetchSuggest);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); input.value = items[sel] ?? input.value; paint(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(-1, sel - 1); paint(); e.preventDefault(); }
    else if (e.key === 'Enter') { e.preventDefault(); go(input.value); input.value = ''; items = []; paint(); }
    else if (e.key === 'Escape') { items = []; paint(); }
  });
  input.addEventListener('blur', () => { items = []; paint(); });

  const favCard = el('section', { class: 'card hm-fav', 'aria-label': 'Páginas favoritas' });
  const wxCard = el('section', { class: 'card hm-wx', 'aria-label': 'Previsão do tempo' });
  const dlCard = el('section', { class: 'card hm-dl', 'aria-label': 'Downloads e torrents' });
  const foot = el('div', { class: 'home-foot' });
  const head = (title, ...extra) => el('div', { class: 'hm-head' }, el('h2', { text: title }), ...extra);

  // o buscador é o dos Ajustes (decisão #234); trocar com a Avalon aberta muda os textos na hora
  const sub = el('p', { class: 'sub' });
  const seloBusca = el('button', { type: 'button', class: 'hm-busca-ddg', title: 'Trocar o buscador nos Ajustes', onclick: () => wm.open('settings', { payload: { section: 'geral' } }) });
  aoMudar = () => { sub.textContent = `A pesquisa vai para o ${buscador()}; endereços abrem direto.`; seloBusca.textContent = buscador(); seloBusca.setAttribute('aria-label', `Buscador: ${buscador()}. Trocar nos Ajustes`); };
  aoMudar(); document.addEventListener('exc-settings', aoMudar);

  root.append(el('div', { class: 'home' },
    el('div', { class: 'home-hero' },
      el('h1', { text: 'O que você quer encontrar?' }),
      sub,
      el('div', { class: 'search hm-busca' }, el('label', { class: 'hm-busca-campo' }, iconeSis('search', { size: 18 }), input, seloBusca), box)),
    el('div', { class: 'hm-grid' }, favCard, wxCard, dlCard), foot));

  // ---------- favoritos
  async function paintFav() {
    let bm = [];
    try { bm = await invoke('bookmarks_list'); } catch { /* sem banco */ }
    clear(favCard);
    favCard.append(head('Páginas favoritas', bm.length ? el('span', { class: 'muted hm-count', text: String(bm.length) }) : null));
    if (!bm.length) { favCard.append(el('div', { class: 'empty', text: 'Favorite uma página com ☆ na barra de endereço e ela aparece aqui.' })); return; }
    favCard.append(el('div', { class: 'hm-tiles' }, ...bm.slice(0, 12).map((b) => {
      const h = host(b.url);
      const tile = el('button', { class: 'hm-tile', type: 'button', title: b.url, onclick: () => ctx.navigate(b.url) },
        selo(h),
        el('span', { class: 'hm-tname', text: b.title || h }),
        el('span', { class: 'hm-thost', text: h }));
      tile.addEventListener('contextmenu', async (e) => {
        e.preventDefault();
        const { popMenu } = await import('../desktop/menu.js');
        popMenu(e.clientX, e.clientY, [
          { label: 'Abrir', action: () => ctx.navigate(b.url) },
          { label: 'Copiar endereço', action: () => navigator.clipboard?.writeText(b.url).then(() => toast('Endereço copiado.')) },
          'sep',
          { label: 'Remover dos favoritos', action: async () => { try { await invoke('bookmark_toggle', { url: b.url, title: b.title || '' }); paintFav(); } catch (er) { toast(errMsg(er), true); } } },
        ]);
      });
      return tile;
    })));
  }

  // ---------- previsão do tempo (só busca depois que o usuário escolhe a cidade)
  async function saveCity(city) {
    const s = await invoke('settings_set', { patch: { weather_city: city } });
    document.dispatchEvent(new CustomEvent('exc-apply', { detail: s }));
    return s.weather_city;
  }
  function askCity(prefill = '') {
    clear(wxCard);
    const city = el('input', { type: 'text', value: prefill, placeholder: 'Ex.: Belo Horizonte', 'aria-label': 'Cidade', maxlength: '80' });
    const submit = async () => {
      const c = city.value.trim(); if (!c) { city.focus(); return; }
      try { await saveCity(c); paintWx(true); } catch (e) { toast(errMsg(e), true); }
    };
    city.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    wxCard.append(head('Previsão do tempo'),
      el('p', { class: 'muted hm-note', text: 'Escolha a cidade. A previsão vem do Open-Meteo: só o nome da cidade sai do computador, e nada é buscado antes disso.' }),
      el('div', { class: 'row hm-city' }, city, el('button', { class: 'btn primary', text: 'Mostrar previsão', onclick: submit })));
  }
  async function paintWx(force = false) {
    let city = '';
    try { city = (await invoke('settings_get')).weather_city || ''; } catch { /* ignora */ }
    if (!city) return askCity();
    if (!wxCard.querySelector('.hm-wx-now')) { clear(wxCard); wxCard.append(head('Previsão do tempo'), el('div', { class: 'empty', text: 'Buscando a previsão…' })); }
    let w;
    try { w = await invoke('weather_get', { city, force }); }
    catch (e) {
      clear(wxCard);
      wxCard.append(head('Previsão do tempo'), el('div', { class: 'empty', text: errMsg(e) }),
        el('div', { class: 'row' }, el('button', { class: 'btn', text: 'Tentar de novo', onclick: () => paintWx(true) }), el('button', { class: 'btn', text: 'Trocar cidade', onclick: () => askCity(city) })));
      return;
    }
    clear(wxCard);
    const more = el('button', { class: 'ib', 'aria-label': 'Opções da previsão', title: 'Opções', text: '⋯', onclick: async (e) => {
      const { popMenu } = await import('../desktop/menu.js');
      const r = e.currentTarget.getBoundingClientRect();
      popMenu(r.right - 200, r.bottom + 4, [
        { label: 'Atualizar agora', action: () => paintWx(true) },
        { label: 'Trocar cidade…', action: () => askCity(city) },
        'sep',
        { label: 'Desligar a previsão', action: async () => { try { await saveCity(''); askCity(); } catch (er) { toast(errMsg(er), true); } } },
      ]);
    } });
    wxCard.append(head('Previsão do tempo', more),
      el('div', { class: 'hm-wx-now' },
        el('span', { class: 'hm-wx-ic ic-' + w.icon }, icon(w.icon, 44)),
        el('div', {},
          el('div', { class: 'hm-wx-t', text: `${Math.round(w.temp)}°` }),
          el('div', { class: 'hm-wx-d', text: w.desc })),
        el('div', { class: 'hm-wx-meta' },
          el('strong', { text: w.place }),
          el('span', { class: 'muted', text: w.region }),
          el('span', { class: 'muted', text: `Sensação ${Math.round(w.feels)}° · Umidade ${Math.round(w.humidity)}% · Vento ${Math.round(w.wind)} km/h` }))),
      el('div', { class: 'hm-wx-days' }, ...w.days.map((d, i) => el('div', { class: 'hm-day', title: d.desc + (d.rain ? ` · chuva ${Math.round(d.rain)}%` : '') },
        el('span', { class: 'muted', text: dayName(d.date, i) }),
        el('span', { class: 'hm-wx-ic ic-' + d.icon }, icon(d.icon, 22)),
        el('span', { text: `${Math.round(d.max)}°` }),
        el('span', { class: 'muted', text: `${Math.round(d.min)}°` })))),
      el('div', { class: 'muted hm-src', text: `Open-Meteo · atualizado ${new Date(w.fetched * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` }));
  }

  // ---------- downloads e torrents
  let tab = 'run', web = [], tors = [];
  const tabs = el('div', { class: 'hm-tabs', role: 'tablist', 'aria-label': 'Downloads' });
  const list = el('div', { class: 'hm-dl-list' });
  dlCard.append(head('Downloads', el('button', { class: 'ib', title: 'Abrir a pasta de downloads no Acervo', 'aria-label': 'Abrir a pasta de downloads', onclick: () => {
    const p = web.find((d) => d.path)?.path; ctx.openApp('files', p ? { payload: { path: p.replace(/\/[^/]*$/, '') } } : {});
  } }, icon('pasta', 16))), tabs, list);
  const act = (name, label, fn) => el('button', { class: 'ib', title: label, 'aria-label': label, onclick: (e) => { e.stopPropagation(); fn(); } }, icon(name, 15));
  async function torrentDo(cmd, id) { try { await invoke(cmd, { id }); await refreshTorrents(); } catch (e) { toast(errMsg(e), true); } }
  function paintDl() {
    const g = groupDownloads(web, tors);
    clear(tabs);
    for (const [k, n] of [['run', 'Em andamento'], ['paused', 'Pausados'], ['done', 'Concluídos']]) {
      tabs.append(el('button', { class: 'chip' + (tab === k ? ' on' : ''), role: 'tab', 'aria-selected': String(tab === k), type: 'button', onclick: () => { tab = k; paintDl(); } },
        n, g[k].length ? el('span', { class: 'hm-n', text: String(g[k].length) }) : null));
    }
    clear(list);
    const rows = g[tab];
    if (!rows.length) {
      list.append(el('div', { class: 'empty', text: tab === 'run' ? 'Nada baixando agora.' : tab === 'paused' ? 'Nenhum torrent pausado.' : 'Os downloads concluídos aparecem aqui.' }));
      return;
    }
    for (const r of rows.slice(0, 30)) {
      const sub = r.kind === 'p2p'
        ? (r.error ? r.error : `${(r.progress || 0).toFixed(0)}% · ${fmtBytes(r.total || 0)} · torrent`)
        : r.status === 'baixando' ? 'Baixando… · web' : `${r.status === 'concluído' ? fmtDate(r.ts) : r.status} · web`;
      const bar = r.kind === 'p2p' && !r.error && r.status !== 'concluído' ? el('div', { class: 'hm-bar' }, el('i', { style: `width:${Math.min(100, r.progress || 0)}%` })) : null;
      const actions = [];
      if (r.kind === 'p2p' && r.status === 'baixando') actions.push(act('pausa', 'Pausar', () => torrentDo('torrent_pause', r.id)));
      if (r.kind === 'p2p' && (r.status === 'pausado' || r.status === 'falhou')) actions.push(act('play', 'Retomar', () => torrentDo('torrent_resume', r.id)));
      if (r.kind === 'web' && r.status !== 'baixando') {
        if (r.status === 'concluído') actions.push(act('pasta', 'Mostrar no Acervo', () => ctx.openApp('files', { payload: { path: r.path.replace(/\/[^/]*$/, '') } })));
        actions.push(act('x', 'Tirar do histórico (o arquivo fica)', async () => { try { await invoke('downloads_forget', { id: r.id }); } catch (e) { toast(errMsg(e), true); } }));
      }
      const open = r.kind === 'web' ? (r.status === 'concluído' ? () => ctx.openFile?.(r.path) : null) : () => ctx.openApp('torrents');
      list.append(el('div', { class: 'hm-dl-row' + (r.status === 'falhou' || r.status === 'interrompido' ? ' bad' : ''), onclick: open || undefined, tabindex: open ? '0' : undefined,
        onkeydown: (e) => { if (open && e.key === 'Enter') open(); } },
        el('span', { class: 'hm-kind' }, icon(r.kind, 16)),
        el('div', { class: 'hm-dl-main' }, el('div', { class: 'hm-dl-name', text: r.name, title: r.name }), el('div', { class: 'muted hm-dl-sub', text: sub }), bar),
        el('div', { class: 'hm-dl-act' }, ...actions)));
    }
  }
  async function refreshTorrents() { try { tors = await invoke('torrent_list'); } catch { tors = []; } paintDl(); }
  try { web = await invoke('downloads_list'); } catch { web = []; }
  unlisten = await listen('downloads-changed', (e) => { web = e.payload || []; paintDl(); }).catch(() => null);
  refreshTorrents();
  timers.push(setInterval(wm.soVisivel(root, refreshTorrents), 3000));

  paintFav();
  paintWx();
  timers.push(setInterval(() => { if (wxCard.querySelector('.hm-wx-now')) paintWx(); }, 30 * 60 * 1000));

  const stats = async () => {
    try {
      const s = await invoke('get_stats');
      const n = Number(s.blocked) || 0;
      foot.textContent = [n ? `${n} ${n > 1 ? 'rastreadores bloqueados' : 'rastreador bloqueado'}` : 'Nenhum rastreador bloqueado ainda', s.tor ? 'Via Tor' : 'Conexão direta', 'Sem telemetria'].join(' · ');
    } catch { /* ignora */ }
  };
  stats();
  timers.push(setInterval(wm.soVisivel(root, stats), 8000));
  input.focus();
}

export function unmount() { document.removeEventListener('exc-settings', aoMudar); timers.forEach(clearInterval); timers = []; if (unlisten) { unlisten(); unlisten = null; } }
