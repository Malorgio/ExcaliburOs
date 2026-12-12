// Biblioteca do Taliesin (decisão #114): barra lateral (Música, Filmes, Estatísticas, Pastas), busca ao vivo com filtros
// combinados, listas e grades virtuais, seleção múltipla, arrastar para a fila e menu de contexto. Os dados vêm do
// SQLite pelo Rust (tl_lib_list / tl_lib_groups); nada aqui lê o disco.
import { invoke, fileSrc, listen } from '../api.js';
import { el, clear, toast, errMsg, debounce, ask, encolhivel } from '../util.js';
import { icon, caminho } from '../icons.js';
import { popMenu } from '../desktop/menu.js';
import { fmtTempo, fmtLonga, itemFila } from './taliesin-core.js';
import { listaVirtual, gradeVirtual } from './taliesin-virtual.js';
import { editarEtiquetas } from './taliesin-editor.js';
import { partes } from './taliesin-bib2.js';

export const MIME = 'application/x-taliesin';

// Barra lateral curta (HIG: poucos destinos, com ícone); os recortes de cada um são abas no alto da vista (decisão #218).
const LADO = [
  ['', [['inicio', 'Início', '<path d="M4.5 11.5 12 5l7.5 6.5"/><path d="M6.5 10v9h11v-9M10 19v-5h4v5"/>'], ['faixas', 'Músicas', caminho('musica')], ['filmes', 'Vídeos', caminho('filme')], ['listas', 'Listas', '<path d="M4.5 7h10M4.5 12h10M4.5 17h6"/><path d="M18 8v8.5"/><circle cx="16.2" cy="16.8" r="1.8"/>']]],
  ['Biblioteca', [['pastas', 'Pastas', caminho('folder')], ['stats', 'Estatísticas', '<path d="M5.5 19v-6M12 19V5.5M18.5 19v-9"/>']]],
];
const ABAS = {
  faixas: [['faixas', 'Faixas'], ['albuns', 'Álbuns'], ['artistas', 'Artistas'], ['generos-a', 'Gêneros'], ['anos-a', 'Anos']],
  filmes: [['filmes', 'Todos'], ['continuar', 'Continuar'], ['naovistos', 'Não vistos'], ['vistos', 'Vistos'], ['generos-v', 'Gêneros'], ['anos-v', 'Anos'], ['diretores', 'Direção'], ['elenco', 'Elenco'], ['pastas-v', 'Pastas']],
};
const NOMES = { ...Object.fromEntries(LADO.flatMap((x) => x[1]).map(([id, n]) => [id, n])) };
const casa = (id) => Object.keys(ABAS).find((k) => ABAS[k].some((a) => a[0] === id)) || id; // item da barra a que a vista pertence
// vista → { kind, grupo (by), campo do filtro, estado }
const GRUPOS = {
  artistas: ['audio', 'artist', 'artist'], albuns: ['audio', 'album', 'album'], 'generos-a': ['audio', 'genre', 'genre'], 'anos-a': ['audio', 'year', 'year'],
  'generos-v': ['video', 'genre', 'genre'], 'anos-v': ['video', 'year', 'year'], diretores: ['video', 'director', 'director'], elenco: ['video', 'elenco', 'elenco'], 'pastas-v': ['video', 'folder', 'folder'],
};
const ROTULO_FILTRO = { artist: 'Artista', album: 'Álbum', genre: 'Gênero', year: 'Ano', director: 'Direção', elenco: 'Elenco', folder: 'Pasta' };

/**
 * Monta a biblioteca. `p` = { tocar(itens, k), enfileirar(itens, seguir), historico(), voltarPlayer(), abrirArquivo(), abrirPasta() }.
 * Devolve { node, ir(vista), recarregar(), destruir() }.
 */
export function criarBiblioteca(p) {
  const V = { id: 'inicio', filtro: {}, q: '', ordem: '', titulo: 'Início' };
  let itens = [], sel = new Set(), ancora = -1, cursor = 0, virt = null, desligar = [], miniaturas = null;
  const lado = encolhivel(el('nav', { class: 'tl-lado', 'aria-label': 'Biblioteca' }), 'taliesin', 'a biblioteca', { icones: true }); // decisões #132 e #218
  const titulo = el('h2', { class: 'tl-cab-t' });
  const busca = el('input', { type: 'search', class: 'tl-busca', placeholder: 'Buscar título, artista, álbum, direção…', 'aria-label': 'Buscar na biblioteca', autocomplete: 'off' });
  const chips = el('div', { class: 'tl-chips' });
  const abas = el('div', { class: 'tl-abas', role: 'tablist', 'aria-label': 'Ver por' });
  const heroi = el('div', { class: 'tl-heroi', hidden: true });
  const ordem = el('select', { class: 'tl-ordem', 'aria-label': 'Ordenar' });
  const acoes = el('div', { class: 'tl-cab-acoes' });
  const corpo = el('div', { class: 'tl-corpo', tabindex: '-1' });
  const estado = el('div', { class: 'tl-estado', role: 'status', 'aria-live': 'polite' });
  const cab = el('header', { class: 'tl-cab' }, el('div', { class: 'tl-cab-l1' }, titulo, busca, ordem, acoes), abas, heroi, chips);
  const node = el('div', { class: 'tl-bib' }, lado, el('section', { class: 'tl-conteudo' }, cab, corpo, estado));

  busca.addEventListener('input', debounce(() => { V.q = busca.value; if (!GRUPOS[V.id] || V.lista) pintarItens(); else pintarGrupos(); }, 160));
  busca.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); virt?.focar(0); } });
  ordem.addEventListener('change', () => { V.ordem = ordem.value; pintarItens(); });

  function pintarLado() {
    clear(lado).append(lado.botaoEncolher);
    const aqui = casa(V.raiz || V.id);
    for (const [sec, itensNav] of LADO) {
      if (sec) lado.append(el('div', { class: 'tl-lado-sec lado-some', text: sec }));
      for (const [id, nome, d] of itensNav) {
        const ic = el('span', { class: 'tl-lado-ic', 'aria-hidden': 'true' }); ic.innerHTML = `<svg viewBox="0 0 24 24">${d}</svg>`; // SVG estático
        lado.append(el('button', { class: 'tl-lado-i' + (aqui === id ? ' on' : ''), 'aria-current': aqui === id ? 'page' : null, onclick: () => ir(id) }, ic, el('span', { class: 'lado-texto', text: nome })));
      }
    }
  }
  function pintarAbas() {
    clear(abas);
    const l = V.album || V.playlist ? [] : ABAS[casa(V.id)] || [];
    abas.hidden = !l.length;
    abas.append(...l.map(([id, nome]) => el('button', { class: 'tl-aba', role: 'tab', 'aria-selected': String(V.id === id), text: nome, onclick: () => ir(id) })));
  }
  /** Cabeçalho grande de um álbum ou de uma lista: capa, nome, resumo e o botão de tocar. */
  function pintarHeroi(h) {
    heroi.hidden = !h; clear(heroi);
    if (!h) return;
    heroi.append(capaOu(h.cover, 'nota', 'grande'), el('div', { class: 'tl-heroi-tx' }, el('span', { class: 'muted', text: h.tipo }), el('h2', { text: h.nome }), el('p', { class: 'muted', text: h.sub }),
      el('div', { class: 'tl-heroi-ac' }, el('button', { class: 'btn primary', onclick: () => h.tocar() }, icon('play', { size: 16, filled: true }), 'Tocar'), ...(h.mais || []))));
  }

  /** Vai para uma vista (limpa filtros e busca). */
  function ir(id, extra = {}) {
    Object.assign(V, { id, raiz: extra.raiz || id, filtro: extra.filtro || {}, lista: !!extra.lista, q: '', ordem: '', album: extra.album || null, playlist: extra.playlist || null });
    busca.value = ''; sel.clear(); ancora = -1; cursor = 0;
    pintarLado(); pintar();
  }

  function pintar() {
    virt?.destruir(); virt = null; miniaturas?.parar(); miniaturas = null;
    pintarAbas(); pintarHeroi(null); estado.textContent = '';
    clear(acoes); clear(chips); clear(corpo);
    busca.hidden = ['inicio', 'stats', 'pastas', 'listas'].includes(V.id) && !V.playlist;
    ordem.hidden = true;
    if (V.id === 'inicio') return vInicio();
    if (V.id === 'stats') return vStats();
    if (V.id === 'pastas') return vPastas();
    if (V.id === 'listas') return V.playlist ? vPlaylist() : vListas();
    if (GRUPOS[V.id] && !V.lista) return pintarGrupos();
    return pintarItens();
  }

  // ---------------------------------------------------------------- grupos (artistas, álbuns, gêneros…)
  async function pintarGrupos() {
    const [kind, by, campo] = GRUPOS[V.id];
    titulo.textContent = NOMES[casa(V.id)] || '';
    let g;
    try { g = await invoke('tl_lib_groups', { kind, by }); } catch (e) { return vazio(errMsg(e)); }
    const q = V.q.trim().toLowerCase();
    if (q) g = g.filter((x) => `${x.nome} ${x.sub}`.toLowerCase().includes(q));
    if (!g.length) return vazio(q ? 'Nada com essa busca.' : kind === 'audio' ? 'Nenhuma música na biblioteca ainda.' : 'Nenhum filme na biblioteca ainda.');
    const abrir = (x) => {
      if (by === 'album') return ir('albuns', { raiz: 'albuns', lista: true, album: x, filtro: { album: x.nome, artist: x.sub } });
      const f = { [campo]: campo === 'year' ? Number(x.nome) : x.nome };
      ir(V.id, { raiz: V.raiz, lista: true, filtro: f });
    };
    if (by === 'album') {
      virt = gradeVirtual(corpo, { n: g.length, min: 150, proporcao: 1, extra: 46, rotulo: 'Álbuns', cartao: (i) => {
        const x = g[i];
        return el('div', { class: 'tl-cartao', role: 'option', tabindex: '0', title: `${x.nome} — ${x.sub}`, onclick: () => abrir(x),
          onkeydown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) { e.stopPropagation(); abrir(x); } },
          oncontextmenu: (e) => menuGrupo(e, { album: x.nome, artist: x.sub }, kind) },
        el('div', { class: 'tl-cartao-img' }, capaOu(x.cover, 'nota'), tocarSobre(x.nome, () => tocarGrupo({ album: x.nome, artist: x.sub }, kind))), el('strong', { text: x.nome }), el('span', { class: 'muted', text: [x.sub, x.ano].filter(Boolean).join(' · ') }));
      } });
      return;
    }
    virt = listaVirtual(corpo, { n: g.length, alt: 44, rotulo: titulo.textContent, linha: (i) => {
      const x = g[i];
      return el('button', { class: 'tl-grupo-i', role: 'option', onclick: () => abrir(x), oncontextmenu: (e) => menuGrupo(e, { [campo]: campo === 'year' ? Number(x.nome) : x.nome }, kind) },
        by === 'folder' ? null : capaOu(x.cover, kind === 'audio' ? 'nota' : 'play', 'mini'),
        el('span', { class: 't', text: by === 'folder' ? x.nome.replace(/^.*\/([^/]+\/[^/]+)$/, '…/$1') : x.nome, title: x.nome }),
        el('span', { class: 'muted n', text: `${x.n} ${kind === 'audio' ? (x.n === 1 ? 'faixa' : 'faixas') : (x.n === 1 ? 'vídeo' : 'vídeos')} · ${fmtLonga(x.dur)}` }));
    } });
  }

  const tocarGrupo = async (filtro, kind) => p.tocar((await invoke('tl_lib_list', { filtro: { kind, ...filtro, ordem: kind === 'audio' ? 'album' : 'titulo' } })).map(itemFila), 0);
  /** Botão redondo de tocar que aparece sobre a capa (ponteiro ou foco). */
  function tocarSobre(nome, fn) {
    return el('button', { class: 'tl-sobre', 'aria-label': `Tocar ${nome}`, title: 'Tocar', onclick: (e) => { e.stopPropagation(); fn(); }, ondblclick: (e) => e.stopPropagation() }, icon('play', { size: 18, filled: true }));
  }
  async function menuGrupo(e, filtro, kind) {
    e.preventDefault();
    const pegar = async () => invoke('tl_lib_list', { filtro: { kind, ...filtro, ordem: kind === 'audio' ? '' : 'titulo' } });
    popMenu(e.clientX, e.clientY, [
      { label: 'Tocar', action: async () => p.tocar((await pegar()).map(itemFila), 0) },
      { label: 'Tocar a seguir', action: async () => p.enfileirar((await pegar()).map(itemFila), true) },
      { label: 'Adicionar à fila', action: async () => p.enfileirar((await pegar()).map(itemFila), false) },
      'sep',
      { label: 'Editar etiquetas de todos…', action: async () => editarEtiquetas((await pegar()).map((x) => x.id), recarregar) },
    ]);
  }

  // ---------------------------------------------------------------- itens (faixas e filmes)
  const ehVideo = () => V.id in { filmes: 1, continuar: 1, naovistos: 1, vistos: 1 } || GRUPOS[V.id]?.[0] === 'video';

  async function pintarItens() {
    const video = ehVideo();
    const estadoF = { continuar: 'continuar', naovistos: 'naovistos', vistos: 'vistos' }[V.id] || '';
    const voltarDe = V.album ? 'Álbuns' : V.lista ? ABAS[casa(V.id)]?.find((a) => a[0] === V.id)?.[1] : '';
    titulo.textContent = V.album ? '' : NOMES[casa(V.id)] || '';
    clear(acoes);
    if (voltarDe) titulo.replaceChildren(el('button', { class: 'tl-voltar-lista', onclick: () => ir(V.id) }, icon('chevronLeft', { size: 16 }), voltarDe));
    ordem.hidden = !!V.album; busca.hidden = !!V.album;
    const opcoes = video ? [['titulo', 'Título'], ['ano', 'Ano'], ['recentes', 'Adicionados'], ['duracao', 'Duração']] : [['', 'Artista e álbum'], ['titulo', 'Título'], ['album', 'Álbum'], ['ano', 'Ano'], ['recentes', 'Adicionados']];
    if (estadoF === 'continuar') opcoes.unshift(['continuar', 'Mais recentes']);
    clear(ordem).append(...opcoes.map(([v, n]) => el('option', { value: v, text: `Ordem: ${n}`, selected: v === V.ordem ? '' : null })));
    if (!V.ordem && estadoF === 'continuar') V.ordem = 'continuar';
    pintarChips();
    if (!V.album && !video) acoes.append(el('button', { class: 'btn primary', onclick: () => itens.length && p.tocar(itens.map(itemFila), 0) }, icon('play', { size: 14, filled: true }), 'Tocar tudo'));
    const filtro = { kind: video ? 'video' : 'audio', q: V.q, ...V.filtro, estado: estadoF, ordem: V.ordem || (video ? 'titulo' : (V.album ? 'album' : '')) };
    try { itens = await invoke('tl_lib_list', { filtro }); } catch (e) { return vazio(errMsg(e)); }
    sel = new Set([...sel].filter((i) => i < itens.length));
    if (!itens.length) return vazio(V.q ? 'Nada com essa busca.' : video ? 'Nenhum filme aqui. Adicione pastas em Pastas da biblioteca.' : 'Nenhuma faixa aqui. Adicione pastas em Pastas da biblioteca.');
    estado.textContent = `${itens.length} ${video ? (itens.length === 1 ? 'vídeo' : 'vídeos') : (itens.length === 1 ? 'faixa' : 'faixas')} · ${fmtLonga(itens.reduce((s, x) => s + (x.dur || 0), 0))}`;
    if (V.album) pintarHeroi({ tipo: 'Álbum', nome: V.album.nome, cover: V.album.cover || itens[0]?.cover, sub: [V.album.sub, V.album.ano, estado.textContent].filter(Boolean).join(' · '), tocar: () => p.tocar(itens.map(itemFila), 0),
      mais: [el('button', { class: 'btn', text: 'Na fila', onclick: () => p.enfileirar(itens.map(itemFila), false) })] });
    if (video) {
      virt = gradeVirtual(corpo, { n: itens.length, min: 200, proporcao: 9 / 16, extra: 50, rotulo: 'Filmes', cartao: (i) => cartaoFilme(i) });
      miniaturas = gerarMiniaturas(itens.filter((x) => !x.thumb && !x.cover && x.playable === 1), () => virt && pintarSoCartoes());
    } else {
      virt = listaVirtual(corpo, { aoPintar: marcar, n: itens.length, alt: 48, rotulo: 'Faixas', linha: (i) => linhaFaixa(i) });
    }
  }
  const pintarSoCartoes = debounce(() => { for (const k of corpo.querySelectorAll('.tl-cartao[data-i]')) { const x = itens[+k.dataset.i]; const img = k.querySelector('img'); if (x?.thumb && !img) k.replaceWith(Object.assign(cartaoFilme(+k.dataset.i), { style: k.getAttribute('style') })); } }, 300);

  function pintarChips() {
    clear(chips);
    if (V.album) return; // o cabeçalho do álbum já diz o que é
    for (const [k, v] of Object.entries(V.filtro)) {
      if (v === '' || v == null) continue;
      chips.append(el('span', { class: 'tl-chip' }, `${ROTULO_FILTRO[k] || k}: ${k === 'folder' ? String(v).split('/').pop() : v}`,
        el('button', { type: 'button', 'aria-label': `Tirar o filtro ${ROTULO_FILTRO[k] || k}`, text: '×', onclick: () => { delete V.filtro[k]; if (k === 'album') V.album = null; if (!Object.keys(V.filtro).length && GRUPOS[V.id]) { ir(V.id); return; } pintarItens(); } })));
    }
    // filtros combinados: gênero e ano por cima do que já está escolhido
    if (V.id !== 'inicio') {
      const video = ehVideo();
      const add = (by, rot) => el('button', { class: 'tl-chip mais', type: 'button', text: `+ ${rot}`, onclick: async (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const g = await invoke('tl_lib_groups', { kind: video ? 'video' : 'audio', by }).catch(() => []);
        popMenu(r.left, r.bottom + 4, g.slice(0, 60).map((x) => ({ label: `${x.nome} (${x.n})`, action: () => { V.filtro[by] = by === 'year' ? Number(x.nome) : x.nome; pintarItens(); } })));
      } });
      if (!V.filtro.genre) chips.append(add('genre', 'Gênero'));
      if (!V.filtro.year) chips.append(add('year', 'Ano'));
      if (video && !V.filtro.director) chips.append(add('director', 'Direção'));
    }
  }

  function linhaFaixa(i) {
    const x = itens[i];
    const r = el('div', { class: 'tl-faixa' + (V.album ? ' de-album' : '') + (sel.has(i) ? ' sel' : '') + (x.playable ? '' : ' off'), role: 'option', tabindex: i === cursor ? '0' : '-1', 'aria-selected': String(sel.has(i)), draggable: 'true', 'data-path': x.path },
      el('span', { class: 'n' }, el('span', { class: 'num', text: V.album ? String(x.track || i + 1) : String(i + 1) }),
        el('button', { class: 'tl-linha-play', tabindex: '-1', 'aria-label': `Tocar ${x.title}`, onclick: (e) => { e.stopPropagation(); if (p.atual() === x.path) p.alternar(); else tocarDaqui(i); }, ondblclick: (e) => e.stopPropagation() }, icon('play', { size: 16, filled: true }))),
      V.album ? null : capaOu(x.cover, 'nota', 'mini'),
      el('span', { class: 'tx' }, el('span', { class: 't', text: x.title, title: x.title }), el('span', { class: 'a', text: x.artist })),
      V.album ? null : el('span', { class: 'b', text: x.album }),
      el('span', { class: 'y', text: x.year ? String(x.year) : '' }),
      el('span', { class: 'd' }, x.playable ? (x.dur ? fmtTempo(x.dur) : '') : el('span', { class: 'tl-selo', title: `Formato sem suporte: ${x.nota}`, text: x.nota || '!' })));
    ligarItem(r, i);
    return r;
  }

  function cartaoFilme(i) {
    const x = itens[i];
    const prog = x.pos > 0 && x.dur ? el('span', { class: 'tl-cartao-prog' }, el('i', { style: `width:${Math.min(100, Math.round((x.pos / x.dur) * 100))}%` })) : null;
    const selo = x.playable === 2 ? el('span', { class: 'tl-selo info', title: 'MKV: o Taliesin converte para MP4 ao tocar, sem recodificar', text: 'MKV' })
      : x.playable === 0 ? el('span', { class: 'tl-selo', title: `Não toca no macOS: ${x.nota}`, text: x.nota || 'sem suporte' })
        : x.visto ? el('span', { class: 'tl-selo ok', text: 'Visto' }) : null;
    const k = el('div', { class: 'tl-cartao filme' + (sel.has(i) ? ' sel' : ''), role: 'option', tabindex: i === cursor ? '0' : '-1', 'aria-selected': String(sel.has(i)), draggable: 'true', title: [x.title, x.year, x.director].filter(Boolean).join(' · ') },
      el('div', { class: 'tl-cartao-img' }, capaOu(x.thumb || x.cover, 'play', 'larga'), selo, prog, x.playable ? tocarSobre(x.title, () => tocarDaqui(i)) : null),
      el('strong', { text: x.title }), el('span', { class: 'muted', text: [x.year, x.dur ? fmtLonga(x.dur) : ''].filter(Boolean).join(' · ') }));
    ligarItem(k, i);
    return k;
  }

  function capaOu(path, ic, tam = '') {
    if (path) return el('img', { class: 'tl-capa ' + tam, src: fileSrc(path), alt: '', loading: 'lazy', draggable: 'false' });
    return el('span', { class: 'tl-capa vazia ' + tam, 'aria-hidden': 'true' }, icon(ic === 'nota' ? 'musica' : 'filme', { size: 18 }));
  }

  /** Destaca a faixa que está tocando nas linhas à vista (chamado pelo player). */
  function marcar() {
    const at = p.atual();
    for (const n of corpo.querySelectorAll('[data-path]')) { const eu = !!at && n.dataset.path === at; n.classList.toggle('atual', eu); n.classList.toggle('rodando', eu && p.rodando()); }
  }

  // seleção (clique, ⌘ e ⇧), duplo clique toca, Enter toca, arrastar para a fila, menu de contexto
  function ligarItem(nodo, i) {
    nodo.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey) { if (sel.has(i)) sel.delete(i); else sel.add(i); ancora = i; }
      else if (e.shiftKey && ancora >= 0) { sel.clear(); for (let k = Math.min(ancora, i); k <= Math.max(ancora, i); k++) sel.add(k); }
      else { sel = new Set([i]); ancora = i; }
      cursor = i; repintarSel();
    });
    nodo.addEventListener('dblclick', () => tocarDaqui(i));
    nodo.addEventListener('keydown', (e) => teclaItem(e, i));
    nodo.addEventListener('dragstart', (e) => {
      if (!sel.has(i)) { sel = new Set([i]); repintarSel(); }
      const escolhidos = [...sel].sort((a, b) => a - b).map((k) => itemFila(itens[k]));
      e.dataTransfer.setData(MIME, JSON.stringify(escolhidos));
      e.dataTransfer.setData('text/plain', escolhidos.map((x) => x.path).join('\n'));
      e.dataTransfer.effectAllowed = 'copy';
    });
    nodo.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!sel.has(i)) { sel = new Set([i]); ancora = i; repintarSel(); } menuItens(e.clientX, e.clientY); });
  }
  function repintarSel() {
    for (const n of corpo.querySelectorAll('[data-i]')) { const k = +n.dataset.i; n.classList.toggle('sel', sel.has(k)); n.setAttribute('aria-selected', String(sel.has(k))); n.tabIndex = k === cursor ? 0 : -1; }
  }
  function teclaItem(e, i) {
    const passo = ehVideo() ? (virt?.colunas?.() || 1) : 1;
    const mover = (j) => { e.preventDefault(); j = Math.max(0, Math.min(itens.length - 1, j)); cursor = j; if (!e.shiftKey) { sel = new Set([j]); ancora = j; } else sel.add(j); virt?.focar(j); repintarSel(); };
    if (e.key === 'ArrowDown') mover(i + passo);
    else if (e.key === 'ArrowUp') mover(i - passo);
    else if (e.key === 'ArrowRight' && passo > 1) mover(i + 1);
    else if (e.key === 'ArrowLeft' && passo > 1) mover(i - 1);
    else if (e.key === 'Home') mover(0);
    else if (e.key === 'End') mover(itens.length - 1);
    else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); tocarDaqui(i); }
    else if ((e.metaKey || e.ctrlKey) && e.key === 'a') { e.preventDefault(); sel = new Set(itens.map((_, k) => k)); repintarSel(); }
    else if ((e.metaKey || e.ctrlKey) && e.key === 'i') { e.preventDefault(); editarSel(); }
    else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); menuItens(r.left + 20, r.bottom); }
    else return;
    e.stopPropagation();
  }
  /** Faixa: toca a lista a partir dela. Filme: toca só ele. */
  function tocarDaqui(i) {
    if (ehVideo()) return p.tocar([itemFila(itens[i])], 0);
    p.tocar(itens.map(itemFila), i);
  }
  const escolhidos = () => [...sel].sort((a, b) => a - b).map((k) => itens[k]).filter(Boolean);
  const editarSel = () => { const e = escolhidos(); if (e.length) editarEtiquetas(e.map((x) => x.id), recarregar); };

  async function menuItens(x, y) {
    const e = escolhidos();
    if (!e.length) return;
    const listas = await invoke('tl_playlists').catch(() => []);
    const video = ehVideo();
    popMenu(x, y, [
      { label: e.length > 1 ? `Tocar ${e.length} itens` : 'Tocar', action: () => (e.length > 1 ? p.tocar(e.map(itemFila), 0) : tocarDaqui(itens.indexOf(e[0]))) },
      { label: 'Tocar a seguir', action: () => p.enfileirar(e.map(itemFila), true) },
      { label: 'Adicionar à fila', action: () => p.enfileirar(e.map(itemFila), false) },
      { label: 'Adicionar à lista', items: [
        ...listas.map((l) => ({ label: l.name, action: async () => {
          const atual = await invoke('tl_playlist_get', { id: l.id });
          await invoke('tl_playlist_save', { id: l.id, name: l.name, itens: [...atual, ...e.map((z) => ({ path: z.path, title: z.title, dur: z.dur }))] });
          toast(`Adicionado a “${l.name}”.`);
        } })),
        ...(listas.length ? ['sep'] : []),
        { label: 'Nova lista…', action: async () => {
          const n = await ask('Nome da nova lista', { ok: 'Criar' });
          if (n?.trim()) { await invoke('tl_playlist_save', { id: null, name: n, itens: e.map((z) => ({ path: z.path, title: z.title, dur: z.dur })) }).then(() => toast(`Lista “${n.trim()}” criada.`)).catch((er) => toast(errMsg(er), true)); }
        } },
      ] },
      'sep',
      { label: e.length > 1 ? `Editar etiquetas (${e.length})…` : 'Editar etiquetas…', kbd: '⌘I', action: editarSel },
      ...(video ? [
        { label: 'Marcar como visto', action: () => marcarVisto(e, true) },
        { label: 'Marcar como não visto', action: () => marcarVisto(e, false) },
      ] : []),
    ]);
  }
  async function marcarVisto(e, visto) {
    for (const x of e) await invoke('tl_mark', { path: x.path, visto }).catch((er) => toast(errMsg(er), true));
    pintarItens();
  }

  function vazio(t) { clear(corpo).append(el('p', { class: 'tl-vazio muted', text: t })); estado.textContent = ''; }

  // as vistas restantes (início, listas, estatísticas, pastas) e as miniaturas ficam na parte 2
  const ctx = { pintarHeroi, tocarSobre, tocarGrupo, marcar, V, corpo, acoes, titulo, estado, chips, p, ir, vazio, capaOu, recarregar: () => recarregar(), get itens() { return itens; } };
  const { vInicio, vListas, vPlaylist, vStats, vPastas, gerarMiniaturas } = partes(ctx);

  function recarregar() { if (!['stats'].includes(V.id)) pintar(); }

  // progresso da varredura (evento do Rust) e recarga ao terminar
  listen('tl-lib', (ev) => {
    const d = ev.payload || {};
    if (d.fase === 'varrendo') estado.textContent = `Atualizando a biblioteca… ${d.feitos} de ${d.total}`;
    else if (d.fase === 'fim') { estado.textContent = d.erro ? `Erro ao atualizar: ${d.erro}` : (d.novos || d.removidos ? `Biblioteca atualizada: ${d.novos} novos ou alterados, ${d.removidos} removidos.` : ''); if (d.novos || d.removidos) recarregar(); }
  }).then((u) => desligar.push(u));

  pintarLado();
  return { node, ir, recarregar, marcar, vista: () => V.id, destruir() { virt?.destruir(); miniaturas?.parar(); desligar.forEach((u) => u()); } };
}

