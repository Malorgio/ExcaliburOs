// Taliesin — player de áudio e vídeo do Excalibur (decisão #48). Nome: o bardo da corte arturiana.
// Recursos inspirados no IINA (GPL-3.0; nenhum código copiado): tela inicial com "continuar assistindo", controle
// flutuante (OSC) que some sozinho, miniatura do quadro ao passar na barra, legendas (.srt/.vtt/.ass da mesma pasta,
// atraso e tamanho), velocidade, ajustes de imagem, repetição A-B, avanço quadro a quadro, captura de quadro,
// fila com repetir/aleatório, modo música, imagem sobre imagem e os atalhos do IINA.
// Motor: <video>/<audio> do WebKit (sem mpv). MKV com H.264/HEVC é convertido para MP4 no cache sem recodificar (decisão
// #114); o que ele não decodifica (XviD, DTS…) aparece com o nome do codec, nunca "tocando".
// Biblioteca, fila arrastável e editor de etiquetas: taliesin-bib.js, taliesin-fila.js, taliesin-editor.js (decisão #114).
// Arquivos chegam pelo protocolo asset; o disco só é lido no Rust via files::scoped (ou pasta externa escolhida).
import { invoke, fileSrc, midiaSrc, pickFile, listen, pickFiles, pickFolder } from '../api.js';
import { el, clear, toast, errMsg } from '../util.js';
import { icon } from '../icons.js';
import { popMenu } from '../desktop/menu.js';
import * as wm from '../windows/wm.js';
import { tipoMidia, fmtTempo, paraVtt, legendasPara, proximo, embaralhar, limitarVelocidade, filtroVideo, extensao, nomeArquivo, VELOCIDADES, itemFila, caminhoDeToque } from './taliesin-core.js';
import { criarBiblioteca, MIME } from './taliesin-bib.js';
import { criarFila } from './taliesin-fila.js';
import { criarMini } from './taliesin-mini.js';

const T = window.__TAURI__;
const PREFS = 'excalibur.taliesin'; // volume, velocidade padrão e tamanho da legenda (conveniência)
const SV = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const IC = {
  play: SV('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/>'),
  pause: SV('<path d="M8 5h3v14H8zM13 5h3v14h-3z" fill="currentColor" stroke="none"/>'),
  ant: SV('<path d="M6 6v12M19 6l-9 6 9 6z"/>'), prox: SV('<path d="M18 6v12M5 6l9 6-9 6z"/>'),
  som: SV('<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>'),
  mudo: SV('<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>'),
  leg: SV('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 15h4M13 15h4M7 11.5h7"/>'),
  fila: SV('<path d="M4 6h12M4 11h12M4 16h7M17 14v6l4-3z"/>'),
  mini: SV('<rect x="3" y="5" width="18" height="14" rx="2.5"/><rect x="11.5" y="12" width="7" height="4.5" rx="1" fill="currentColor" stroke="none"/>'),
  tela: SV('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  repetir: SV('<path d="M4 11V9a3 3 0 0 1 3-3h12l-3-3M20 13v2a3 3 0 0 1-3 3H5l3 3"/>'),
  aleatorio: SV('<path d="M3 7h3.5c4 0 6.5 10 11 10H21M3 17h3.5c1.6 0 2.8-1.6 3.9-3.6M14.6 9.6C15.7 8 16.6 7 18 7h3M18.5 4.5L21 7l-2.5 2.5M18.5 14.5L21 17l-2.5 2.5"/>'),
  nota: SV('<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>'),
  abrir: SV('<path d="M4 7h6l2 2h8v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/>'),
};
const ico = (k) => { const s = el('span', { class: 'tl-ic', 'aria-hidden': 'true' }); s.innerHTML = IC[k]; return s; }; // SVG estático acima
const prefs = () => { try { return { volume: 1, mudo: false, legTam: 100, filaVisivel: false, compacto: false, ...JSON.parse(localStorage.getItem(PREFS) || '{}') }; } catch { return { volume: 1, mudo: false, legTam: 100, filaVisivel: false, compacto: false }; } };
const salvarPrefs = (p) => { try { localStorage.setItem(PREFS, JSON.stringify(p)); } catch { /* ok */ } };

/** Últimas 20 paradas sozinhas, para diagnóstico. Fica neste computador e não guarda o nome do arquivo. */
function anotarParada(p) {
  try { const k = 'excalibur.taliesin.paradas', l = JSON.parse(localStorage.getItem(k) || '[]'); l.push({ ...p, em: new Date().toISOString().slice(0, 16) }); localStorage.setItem(k, JSON.stringify(l.slice(-20))); } catch { /* ok */ }
}

let inst = null;

export async function mount(root, ctx) {
  const P = prefs();
  const S = { fila: [], i: -1, repetir: 'nao', aleatorio: false, ordem: null, info: null, legendas: [], leg: null, atraso: 0, ab: null, ajustes: { brilho: 100, contraste: 100, saturacao: 100, matiz: 0 }, filaAberta: P.filaVisivel, compacto: P.compacto, historico: [], remux: null };
  const box = el('div', { class: 'tl', tabindex: '-1' });
  root.append(box);

  // ---------------- mídia
  const video = el('video', { class: 'tl-video', playsinline: '', preload: 'metadata' });
  video.volume = P.volume; video.muted = P.mudo;
  // miniaturas da barra: um segundo leitor do mesmo arquivo, criado só quando o ponteiro passa na barra (antes ele lia o
  // vídeo inteiro em paralelo desde o começo)
  const espiao = el('video', { muted: '', preload: 'metadata', 'aria-hidden': 'true' });
  const capa = el('div', { class: 'tl-musica', hidden: true });
  const palco = el('div', { class: 'tl-palco' }, video, capa,
    el('button', { class: 'tl-mini-x', 'aria-label': 'Parar o vídeo', title: 'Parar', onclick: (e) => { e.stopPropagation(); pararTudo(); } }, icon('close', { size: 16 })));
  const osd = el('div', { class: 'tl-osd', role: 'status', 'aria-live': 'polite' });
  let osdT = 0;
  const aviso = (t) => { osd.textContent = t; osd.classList.add('on'); clearTimeout(osdT); osdT = setTimeout(() => osd.classList.remove('on'), 1400); };

  // ---------------- controles (decisão #218): uma barra só, fixa embaixo, igual na biblioteca e no player.
  // Esquerda: o que toca. Centro: transporte e tempo. Direita: legenda, fila, som, mais opções e tela inteira.
  const tituloTxt = el('span');
  const titulo = el('div', { class: 'tl-titulo' }, el('button', { class: 'tl-voltar', 'aria-label': 'Voltar à biblioteca (q)', title: 'Biblioteca (q)', onclick: () => voltarInicio() }, icon('chevronDown', { size: 20 })), tituloTxt);
  const tAtual = el('span', { class: 'tl-tempo', text: '0:00' }), tTotal = el('span', { class: 'tl-tempo', text: '0:00' });
  const barra = el('div', { class: 'tl-barra', role: 'slider', tabindex: '0', 'aria-label': 'Posição', 'aria-valuemin': '0' },
    el('div', { class: 'tl-barra-buf' }), el('div', { class: 'tl-barra-ab' }), el('div', { class: 'tl-barra-pos' }));
  const dica = el('div', { class: 'tl-dica', hidden: true }, el('canvas', { width: '160', height: '90' }), el('span'));
  const bot = (rotulo, i, fn, cls = '') => el('button', { class: 'tl-b ' + cls, 'aria-label': rotulo, title: rotulo, onclick: (e) => fn(e.currentTarget) }, ico(i));
  const bPlay = bot('Reproduzir (Espaço)', 'play', () => alternar(), 'grande');
  const bAnt = bot('Anterior (⌘←)', 'ant', () => irPara(-1)), bProx = bot('Próximo (⌘→)', 'prox', () => irPara(1));
  const bAle = bot('Aleatório', 'aleatorio', () => F.alternarAleatorio(), 'extra'), bRep = bot('Repetir: desligado', 'repetir', () => F.alternarRepetir(), 'extra');
  const bMini = bot('Miniplayer, sempre à frente', 'mini', () => M.alternar());
  const bSom = bot('Sem som (m)', 'som', () => mudo());
  const vol = el('input', { type: 'range', min: '0', max: '100', value: String(Math.round(P.volume * 100)), class: 'tl-vol', 'aria-label': 'Volume', oninput: (e) => volume(Number(e.target.value) / 100, false) });
  const bVel = el('button', { class: 'tl-b texto', 'aria-label': 'Velocidade', title: 'Velocidade', text: '1×', hidden: true, onclick: (e) => menuVelocidade(e.currentTarget) }); // só aparece fora de 1×
  const bLeg = bot('Legendas', 'leg', (b) => menuLegendas(b), 'so-video');
  const bFila = bot('Fila', 'fila', () => alternarFila());
  const bMais = el('button', { class: 'tl-b', 'aria-label': 'Mais opções', title: 'Mais opções', onclick: (e) => menuMais(e.currentTarget) }, icon('more', { size: 18 }));
  const bTela = bot('Tela inteira (f)', 'tela', () => telaInteira(), 'so-video');
  const npCapa = el('span', { class: 'tl-np-capa', 'aria-hidden': 'true' }), npT = el('strong'), npS = el('span', { class: 'muted' });
  const bInfo = el('button', { class: 'tl-np', title: 'Abrir ou fechar o player', onclick: () => (box.classList.contains('tocando') ? voltarBiblioteca() : mostrarTela()) }, npCapa, el('span', { class: 'tl-np-tx' }, npT, npS));
  const osc = el('div', { class: 'tl-osc', role: 'group', 'aria-label': 'Controles de reprodução' },
    bInfo,
    el('div', { class: 'tl-centro' },
      el('div', { class: 'tl-transporte' }, bAle, bAnt, bPlay, bProx, bRep),
      el('div', { class: 'tl-linha' }, tAtual, el('div', { class: 'tl-barra-caixa' }, barra, dica), tTotal)),
    el('div', { class: 'tl-lateral' }, bVel, bLeg, bFila, bMini, bSom, vol, bMais, bTela));
  const tela = el('div', { class: 'tl-tela' }, palco, titulo, osd);
  function menuMais(a) {
    const r = a.getBoundingClientRect(), tem = !!video.getAttribute('src'), v = tem && !box.classList.contains('musica');
    popMenu(r.right - 240, r.top - 8, [
      { label: 'Velocidade', disabled: !tem, items: VELOCIDADES.map((x) => ({ label: `${String(x).replace('.', ',')}×`, checked: video.playbackRate === x, action: () => velocidade(x) })) },
      { label: S.ab ? 'Parar a repetição A-B' : 'Repetir um trecho (A-B)', kbd: 'L', disabled: !tem, action: loopAB },
      'sep', ...itensMini(),
      ...(v ? ['sep', { label: 'Ajustes de imagem…', action: () => { mostrarTela(); painelAjustes(); } }, { label: 'Capturar quadro', kbd: 'S', action: capturar }] : []),
      'sep',
      { label: 'Abrir arquivo…', kbd: '⌘O', action: escolher },
      { label: 'Parar', disabled: S.i < 0, action: pararTudo },
    ], { anchor: 'bottom' });
  }

  // fila (painel à direita) e biblioteca (barra lateral + conteúdo) com o mini player embaixo
  const F = criarFila({ S, ico, carregar: (k) => carregar(k), parar: () => pararTudo(), aviso, salvarPrefs: () => { P.filaVisivel = S.filaAberta; P.compacto = S.compacto; salvarPrefs(P); },
    aoMudar: () => { bFila.setAttribute('aria-pressed', String(S.filaAberta)); box.classList.toggle('com-fila', S.filaAberta); pintarMini(); } });
  const fila = F.node;
  const pintarFila = () => F.pintar();
  const alternarFila = () => { S.filaAberta = !S.filaAberta; P.filaVisivel = S.filaAberta; salvarPrefs(P); pintarFila(); };
  const B = criarBiblioteca({
    tocar: (itens, k = 0) => tocarItens(itens, k),
    enfileirar: (itens, seguir) => { F.adicionar(itens, seguir); if (!S.filaAberta) alternarFila(); },
    historico: async () => { try { S.historico = await invoke('tl_history'); } catch { S.historico = []; } return S.historico; },
    abrirArquivo: () => escolher(), abrirPasta: () => abrirPasta(),
    atual: () => S.fila[S.i]?.path || '', rodando: () => !video.paused, alternar: () => alternar(),
  });
  const biblio = el('div', { class: 'tl-biblio' }, B.node);
  clear(box).append(biblio, tela, fila, osc);
  function pintarMini() {
    const x = S.fila[S.i];
    osc.classList.toggle('parado', !x);
    for (const b of [bPlay, bAnt, bProx, bInfo, bMini, bMais]) if (b !== bMais) b.disabled = !x;
    bAnt.disabled = bProx.disabled = S.fila.length < 2;
    npT.textContent = x ? x.title : 'Nada tocando'; npS.textContent = x ? x.sub || '' : '';
    bInfo.setAttribute('aria-label', x ? `Tocando ${x.title}. Abrir ou fechar o player` : 'Nada tocando');
    npCapa.replaceChildren(x?.cover ? el('img', { src: fileSrc(x.cover), alt: '' }) : icon(x?.kind === 'video' ? 'filme' : 'musica', { size: 20 }));
    bAle.classList.toggle('on', S.aleatorio); bAle.setAttribute('aria-pressed', String(S.aleatorio));
    const rep = { nao: 'Repetir: desligado', todos: 'Repetir: toda a fila', um: 'Repetir: este item' }[S.repetir];
    bRep.classList.toggle('on', S.repetir !== 'nao'); bRep.title = rep; bRep.setAttribute('aria-label', rep);
    bRep.replaceChildren(ico('repetir'), ...(S.repetir === 'um' ? [el('sup', { text: '1' })] : []));
    B.marcar(); M.mandar();
  }
  // miniplayer sempre à frente (decisão #256)
  const M = criarMini({ video, janela: () => box.closest('.win'), varios: () => S.fila.length > 1, auto: () => P.miniAuto !== false,
    atual: () => { const x = S.fila[S.i]; return x && video.getAttribute('src') ? { titulo: x.title || nomeArquivo(x.path), sub: x.sub || '', capa: x.cover ? fileSrc(x.cover) : '', video: box.classList.contains('video') } : null; },
    acoes: { alternar: () => alternar(), irPara: (p) => irPara(p), mostrar: () => { wm.restore(ctx.win.id); wm.focus(ctx.win.id); } } });
  const itensMini = () => [
    { label: 'Miniplayer', checked: M.aberto(), disabled: !video.getAttribute('src'), action: M.alternar },
    { label: 'Abrir o miniplayer ao minimizar', checked: P.miniAuto !== false, action: () => { P.miniAuto = P.miniAuto === false; salvarPrefs(P); } },
  ];
  function mostrarTela() { if (S.i < 0) return; box.classList.add('tocando'); box.focus(); }

  // ---------------- abrir
  /** Substitui a fila e toca o item k. Aceita caminhos ou itens da biblioteca. */
  async function tocarItens(itens, k = 0) {
    itens = itens.map((x) => (typeof x === 'string' ? itemFila(x) : x)).filter((x) => tipoMidia(x.path).kind);
    if (!itens.length) return toast('Nenhum arquivo de áudio ou vídeo.', true);
    S.fila = itens; S.i = -1; S.ordem = S.aleatorio ? embaralhar(itens.length, k) : null;
    await carregar(k);
  }
  const abrirArquivos = (paths, k = 0) => tocarItens(paths, k);
  async function abrirPasta() {
    const d = await pickFolder().catch(() => null);
    if (!d) return;
    try { abrirArquivos(await invoke('tl_scan', { dir: d })); } catch (e) { toast(errMsg(e), true); }
  }
  async function escolher() {
    const p = await pickFiles([{ name: 'Áudio e vídeo', extensions: ['mp4', 'm4v', 'mov', 'webm', 'mp3', 'm4a', 'aac', 'wav', 'flac', 'aif', 'aiff', 'caf', 'mkv', 'avi'] }]).catch(() => null);
    if (p) abrirArquivos(Array.isArray(p) ? p : [p]);
  }

  async function carregar(i) {
    await guardar(); registrarTempo();
    const x = S.fila[i];
    if (!x) return;
    S.i = i; S.ab = null; S.atraso = 0; S.leg = null;
    const path = x.path, t = tipoMidia(path), via = caminhoDeToque(path, x.playable);
    const gen = (S.gen = (S.gen || 0) + 1); // um clique novo vence o carregamento anterior (remux longo, por exemplo)
    if (S.remux && via !== 'remux') invoke('tl_remux_cancel').catch(() => {});
    if (t.kind === 'video') box.classList.add('tocando');
    box.classList.toggle('musica', t.kind === 'audio'); box.classList.toggle('video', t.kind === 'video');
    tituloTxt.textContent = x.title || nomeArquivo(path);
    ctx.win.setTitle(x.title || nomeArquivo(path));
    pintarFila(); pintarMini();
    [...video.querySelectorAll('track')].forEach((n) => n.remove());
    const semSuporte = (msg) => {
      video.removeAttribute('src'); video.load(); espiao.removeAttribute('src');
      capa.hidden = false; box.classList.add('tocando');
      clear(capa).append(ico('nota'), el('strong', { text: x.title || nomeArquivo(path) }), el('p', { text: msg }),
        S.fila.length > 1 ? el('button', { class: 'btn', text: 'Pular para o próximo', onclick: () => irPara(1) }) : '');
    };
    if (via === 'nao') return semSuporte(`O formato .${extensao(path)} não é reproduzido pelo motor de vídeo do macOS (WebKit)${x.nota ? ` (${x.nota})` : ''}. Converta para MP4/M4A ou abra em outro player.`);
    let src = path, extras = [];
    if (via === 'avi' || via === 'remux') {
      // MKV: converte para MP4 no cache (sem recodificar), com progresso e cancelar; AVI: diz qual codec é
      capa.hidden = false; box.classList.add('tocando');
      const barra = el('progress', { max: '1', value: '0', 'aria-label': 'Convertendo' });
      const txt = el('p', { text: via === 'avi' ? 'Lendo o arquivo…' : 'Preparando o MKV para o motor do macOS (só troca o contêiner, sem recodificar)…' });
      clear(capa).append(ico('play'), el('strong', { text: x.title || nomeArquivo(path) }), txt, barra,
        el('button', { class: 'btn', text: 'Cancelar', onclick: () => { invoke('tl_remux_cancel').catch(() => {}); } }));
      const off = await listen('tl-remux', (ev) => { if (ev.payload?.path?.endsWith(nomeArquivo(path))) barra.value = ev.payload.p; });
      S.remux = path;
      try {
        const r = await invoke('tl_remux', { path });
        if (gen !== S.gen) return;
        src = r.mp4; extras = r.legendas || [];
        if (r.aviso) toast(r.aviso);
      } catch (e) {
        if (gen !== S.gen) return;
        const m = errMsg(e);
        return semSuporte(m === 'cancelado' ? 'Conversão cancelada.' : m);
      } finally { off(); S.remux = null; }
    }
    try { S.info = await invoke('tl_info', { path }); } catch (e) { toast(errMsg(e), true); return; }
    if (gen !== S.gen) return;
    capa.hidden = t.kind !== 'audio';
    if (t.kind === 'audio') clear(capa).append(...(x.cover ? [el('img', { class: 'tl-fundo', src: fileSrc(x.cover), alt: '' })] : []), x.cover ? el('img', { class: 'tl-disco', src: fileSrc(x.cover), alt: '' }) : el('div', { class: 'tl-disco' }, ico('nota')), el('strong', { text: x.title }), el('span', { class: 'muted', text: x.sub || `${i + 1} de ${S.fila.length}` }));
    let url;
    try { url = src === path ? midiaSrc(await invoke('tl_asset', { path })) : midiaSrc(src); } catch (e) { toast(errMsg(e), true); return; }
    S.url = url; V.zerar(); espiao.removeAttribute('src');
    video.src = url; video.playbackRate = 1; bVel.hidden = true;
    S.legendas = t.kind === 'video' ? [...extras, ...legendasPara(path, S.info.subs)] : [];
    if (S.legendas.length) await usarLegenda(S.legendas[0], true);
    const h = S.historico.find((z) => z.path === S.info.path);
    video.addEventListener('loadedmetadata', () => {
      if (h?.pos > 5 && h.pos < video.duration - 20) { video.currentTime = h.pos; aviso(`Retomando de ${fmtTempo(h.pos)} · tecla 0 volta ao início`); }
      video.play().catch(() => aviso('Clique em ▶ para tocar'));
    }, { once: true });
  }

  // ---------------- vigia (decisão #218): com o player à vista, se o relógio ou a imagem param por 4 s sem ninguém ter
  // pausado, recarrega o arquivo no mesmo ponto. Três tentativas seguidas sem avançar viram um aviso com saída.
  // O timer só existe enquanto algo toca. As paradas ficam anotadas neste computador (tipo de arquivo e estado, sem nome).
  const V = { t: 0, pos: -1, parado: 0, qs: 0, vistos: 0, semQ: 0, tent: 0, boa: 0,
    zerar() { V.pos = -1; V.parado = V.qs = V.vistos = V.semQ = V.tent = 0; V.boa = 0; },
    parar() { clearInterval(V.t); V.t = 0; V.pos = -1; V.parado = V.semQ = 0; },
    ligar() { if (!V.t) V.t = setInterval(V.olhar, 1000); },
    olhar() {
      const w = wm.topVisible?.();
      if (video.paused || video.ended || video.seeking || document.visibilityState !== 'visible' || w?.ctx !== ctx) { V.pos = -1; V.parado = V.semQ = 0; V.vistos = V.qs; return; }
      const t = video.currentTime, novos = V.qs - V.vistos; V.vistos = V.qs;
      V.parado = t === V.pos ? V.parado + 1 : 0;
      // imagem congelada com o som andando: só conta se este vídeo já vinha mostrando quadros em ritmo normal
      if (novos >= 10) { V.boa++; V.semQ = 0; } else V.semQ = V.boa >= 2 && novos === 0 && t !== V.pos ? V.semQ + 1 : 0;
      if (t > V.pos && V.pos >= 0 && V.boa >= 5) V.tent = 0;
      V.pos = t;
      if (V.parado >= 4 || V.semQ >= 4) V.retomar(V.parado >= 4 ? 'relogio' : 'imagem');
    },
    retomar(motivo) {
      const t = video.currentTime, x = S.fila[S.i];
      anotarParada({ motivo, tipo: extensao(x?.path || ''), t: Math.round(t), dur: Math.round(video.duration || 0), pronto: video.readyState, rede: video.networkState, erro: video.error?.code || 0 });
      V.parado = V.semQ = V.boa = 0; V.pos = -1;
      if (++V.tent > 3) {
        video.pause(); capa.hidden = false; box.classList.add('tocando');
        clear(capa).append(ico('nota'), el('strong', { text: 'A reprodução parou' }), el('p', { text: `O macOS parou de entregar este arquivo em ${fmtTempo(t)}.` }),
          el('button', { class: 'btn primary', text: 'Tentar de novo', onclick: () => carregar(S.i) }));
        return;
      }
      aviso('Retomando…');
      const vel = video.playbackRate;
      video.src = `${S.url}?r=${V.tent}`; // o endereço muda para o WebKit não reaproveitar o leitor parado
      video.addEventListener('loadedmetadata', () => { video.currentTime = Math.min(t + (V.tent > 1 ? 0.5 : 0), Math.max(0, video.duration - 0.2)); video.playbackRate = vel; video.play().catch(() => {}); }, { once: true });
    } };
  const contarQuadros = () => { V.qs++; video.requestVideoFrameCallback(contarQuadros); };
  if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(contarQuadros); else V.boa = -Infinity;
  video.addEventListener('playing', V.ligar);
  for (const e of ['pause', 'ended', 'emptied']) video.addEventListener(e, V.parar);
  // Com a janela coberta, o macOS pausa sozinho vídeo sem som (medido em 2026-12-12). Ao voltar, continua de onde parou.
  // Com som ele não pausa; se pausou, foi a tecla de mídia do teclado, e aí fica pausado.
  let pausaDoSistema = false;
  const semSom = () => video.muted || video.volume === 0 || video.audioTracks?.length === 0;
  video.addEventListener('pause', () => { pausaDoSistema = document.hidden && !video.ended && semSom(); });
  for (const e of ['play', 'emptied']) video.addEventListener(e, () => { pausaDoSistema = false; });
  const aoVoltar = () => { if (!document.hidden && pausaDoSistema) { pausaDoSistema = false; video.play().catch(() => {}); } };
  document.addEventListener('visibilitychange', aoVoltar);

  // tempo ouvido/assistido para as estatísticas (só com mídia tocando de fato)
  let tAnt = null, acumulado = 0;
  video.addEventListener('timeupdate', () => {
    const t = video.currentTime;
    if (!video.paused && tAnt != null) { const d = t - tAnt; if (d > 0 && d < 2) acumulado += d / (video.playbackRate || 1); }
    tAnt = t;
    if (acumulado >= 60) registrarTempo();
  });
  video.addEventListener('seeking', () => { tAnt = null; });
  function registrarTempo() {
    const x = S.fila[S.i];
    if (x && acumulado >= 5) invoke('tl_play_log', { path: x.path, secs: acumulado }).catch(() => {});
    acumulado = 0; tAnt = null;
  }

  video.addEventListener('error', () => {
    if (!video.getAttribute('src')) return;
    capa.hidden = false;
    clear(capa).append(ico('nota'), el('strong', { text: S.fila[S.i]?.title || '' }),
      el('p', { text: 'O macOS não conseguiu decodificar este arquivo (codec sem suporte no WebKit ou arquivo danificado).' }));
  });

  // ---------------- legendas
  async function usarLegenda(path, silencioso = false) {
    try {
      const txt = await invoke('tl_sub', { path });
      S.leg = { path, txt, ext: extensao(path) };
      aplicarLegenda();
      if (!silencioso) aviso(`Legenda: ${nomeArquivo(path)}`);
    } catch (e) { toast(errMsg(e), true); }
  }
  function aplicarLegenda() {
    [...video.querySelectorAll('track')].forEach((x) => { URL.revokeObjectURL(x.src); x.remove(); });
    if (!S.leg) return;
    const url = URL.createObjectURL(new Blob([paraVtt(S.leg.txt, S.leg.ext, S.atraso)], { type: 'text/vtt' }));
    const tr = el('track', { kind: 'subtitles', srclang: 'pt', label: nomeArquivo(S.leg.path), src: url, default: '' });
    video.append(tr);
    tr.track.mode = 'showing';
    box.style.setProperty('--tl-leg', String(P.legTam / 100));
  }
  const atrasoLeg = (d) => { if (!S.leg) return aviso('Sem legenda'); S.atraso = d === 0 ? 0 : Math.round((S.atraso + d) * 10) / 10; aplicarLegenda(); aviso(`Atraso da legenda: ${S.atraso > 0 ? '+' : ''}${S.atraso.toFixed(1)} s`); };
  const tamLeg = (d) => { P.legTam = Math.min(250, Math.max(50, P.legTam + d)); salvarPrefs(P); box.style.setProperty('--tl-leg', String(P.legTam / 100)); aviso(`Tamanho da legenda: ${P.legTam}%`); };
  const verLeg = () => { const tr = video.textTracks[0]; if (!tr) return aviso('Sem legenda'); tr.mode = tr.mode === 'showing' ? 'hidden' : 'showing'; aviso(tr.mode === 'showing' ? 'Legenda visível' : 'Legenda oculta'); };
  function menuLegendas(a) {
    const r = a.getBoundingClientRect();
    popMenu(r.right - 260, r.top - 8, [
      { label: 'Desligada', checked: !S.leg, action: () => { S.leg = null; aplicarLegenda(); aviso('Legenda desligada'); } },
      ...S.legendas.map((p) => ({ label: nomeArquivo(p), checked: S.leg?.path === p, action: () => usarLegenda(p) })),
      'sep',
      { label: 'Carregar arquivo de legenda…', action: async () => { const p = await pickFile([{ name: 'Legendas', extensions: ['srt', 'vtt', 'ass', 'ssa'] }]).catch(() => null); if (p) usarLegenda(p); } },
      { label: 'Atrasar 0,5 s', kbd: 'X', disabled: !S.leg, action: () => atrasoLeg(0.5) },
      { label: 'Adiantar 0,5 s', kbd: 'Z', disabled: !S.leg, action: () => atrasoLeg(-0.5) },
      { label: 'Zerar atraso', kbd: 'C', disabled: !S.leg, action: () => atrasoLeg(0) },
      { label: 'Aumentar', kbd: 'G', action: () => tamLeg(10) }, { label: 'Diminuir', kbd: 'F', action: () => tamLeg(-10) },
    ], { anchor: 'bottom' });
  }

  // ---------------- controles
  const alternar = () => { if (!video.getAttribute('src')) return; if (video.paused) video.play().catch(() => {}); else video.pause(); };
  const pular = (s) => { if (!video.duration) return; video.currentTime = Math.min(video.duration, Math.max(0, video.currentTime + s)); aviso(`${fmtTempo(video.currentTime)} / ${fmtTempo(video.duration)}`); };
  function volume(v, mostrar = true) {
    v = Math.min(1, Math.max(0, Math.round(v * 100) / 100));
    video.volume = v; video.muted = false; P.volume = v; P.mudo = false; salvarPrefs(P);
    vol.value = String(Math.round(v * 100)); pintarSom();
    if (mostrar) aviso(`Volume ${Math.round(v * 100)}%`);
  }
  const mudo = () => { video.muted = !video.muted; P.mudo = video.muted; salvarPrefs(P); pintarSom(); aviso(video.muted ? 'Sem som' : `Volume ${Math.round(video.volume * 100)}%`); };
  const pintarSom = () => { bSom.replaceChildren(ico(video.muted || video.volume === 0 ? 'mudo' : 'som')); vol.style.setProperty('--v', (video.muted ? 0 : Math.round(video.volume * 100)) + '%'); };
  const velocidade = (v) => { video.playbackRate = limitarVelocidade(v); bVel.textContent = `${String(video.playbackRate).replace('.', ',')}×`; bVel.hidden = video.playbackRate === 1; aviso(`Velocidade ${video.playbackRate}×`); };
  function menuVelocidade(a) {
    const r = a.getBoundingClientRect();
    popMenu(r.left, r.top - 8, VELOCIDADES.map((v) => ({ label: `${String(v).replace('.', ',')}×`, checked: video.playbackRate === v, action: () => velocidade(v) })), { anchor: 'bottom' });
  }
  const quadro = (d) => { if (!video.duration) return; video.pause(); video.currentTime = Math.max(0, video.currentTime + d / 30); aviso(d > 0 ? 'Próximo quadro' : 'Quadro anterior'); };
  function loopAB() {
    if (!S.ab) { S.ab = { a: video.currentTime, b: null }; aviso(`Repetição A-B: início em ${fmtTempo(S.ab.a)}`); }
    else if (S.ab.b == null && video.currentTime > S.ab.a) { S.ab.b = video.currentTime; aviso(`Repetindo ${fmtTempo(S.ab.a)} – ${fmtTempo(S.ab.b)}`); }
    else { S.ab = null; aviso('Repetição A-B desligada'); }
    pintarBarra();
  }
  const telaInteira = () => { const id = ctx.win?.id; if (id) wm.toggleMax(id); box.classList.toggle('cheia'); };
  async function capturar() {
    if (!video.videoWidth) return aviso('Nada para capturar');
    const c = el('canvas', { width: String(video.videoWidth), height: String(video.videoHeight) });
    c.getContext('2d').drawImage(video, 0, 0);
    let blob;
    try { blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('vazio'))), 'image/png')); }
    catch { return toast('O macOS não liberou a imagem deste vídeo para captura.', true); }
    const nome = `${(S.fila[S.i]?.title || 'quadro')} ${fmtTempo(video.currentTime).replace(/:/g, '.')}`;
    try { const p = await T.core.invoke('tl_snapshot', new Uint8Array(await blob.arrayBuffer()), { headers: { 'x-nome': encodeURIComponent(nome) } }); /* corpo binário */ toast(`Quadro salvo em ${p.replace(/^.*\/(Pictures|Imagens)\//, '$1/')}.`); }
    catch (e) { toast(errMsg(e), true); }
  }
  function painelAjustes() {
    box.querySelector('.tl-ajustes')?.remove();
    const A = S.ajustes;
    const faixa = (k, rot, min, max) => el('label', { class: 'tl-ajuste-l' }, el('span', { text: rot }),
      el('input', { type: 'range', min: String(min), max: String(max), value: String(A[k]), oninput: (e) => { A[k] = Number(e.target.value); video.style.filter = filtroVideo(A); } }));
    const p = el('div', { class: 'tl-ajustes', role: 'dialog', 'aria-label': 'Ajustes de imagem' },
      el('div', { class: 'tl-ajustes-cab' }, el('strong', { text: 'Ajustes de imagem' }), el('button', { class: 'tl-b', 'aria-label': 'Fechar', text: '×', onclick: () => p.remove() })),
      faixa('brilho', 'Brilho', 0, 200), faixa('contraste', 'Contraste', 0, 200), faixa('saturacao', 'Saturação', 0, 300), faixa('matiz', 'Matiz', -180, 180),
      el('button', { class: 'btn', text: 'Restaurar', onclick: () => { S.ajustes = { brilho: 100, contraste: 100, saturacao: 100, matiz: 0 }; video.style.filter = ''; p.remove(); } }));
    tela.append(p);
  }

  /** Volta para a biblioteca sem parar nada: a música segue na barra e o vídeo, numa miniatura no canto. */
  function voltarBiblioteca() {
    if (box.classList.contains('cheia')) telaInteira();
    box.classList.remove('tocando', 'oculto'); box.querySelector('.tl-ajustes')?.remove();
    pintarMini(); box.focus();
  }
  const voltarInicio = voltarBiblioteca;
  /** Para tudo e esvazia o player (a fila fica). */
  async function pararTudo() {
    await guardar(); registrarTempo();
    video.pause(); video.removeAttribute('src'); video.load(); espiao.removeAttribute('src');
    if (S.remux) invoke('tl_remux_cancel').catch(() => {});
    S.i = -1; S.gen = (S.gen || 0) + 1;
    box.classList.remove('tocando', 'musica', 'video', 'rodando', 'oculto'); capa.hidden = true;
    if (box.classList.contains('cheia')) telaInteira();
    ctx.win.setTitle(''); pintarFila(); pintarMini();
  }

  // ---------------- fila
  function irPara(passo) {
    if (!S.fila.length) return;
    const j = proximo(S.i, S.fila.length, { repetir: S.repetir, ordem: S.ordem, passo });
    if (j == null) { if (passo > 0) aviso('Fim da fila'); return; }
    carregar(j);
  }
  video.addEventListener('ended', () => {
    const j = proximo(S.i, S.fila.length, { repetir: S.repetir, ordem: S.ordem });
    if (j == null) { guardar(); return; }
    if (j === S.i) { video.currentTime = 0; video.play().catch(() => {}); } else carregar(j);
  });
  // ---------------- barra de tempo e miniatura
  function pintarBarra() {
    const d = video.duration || 0, t = video.currentTime || 0;
    barra.querySelector('.tl-barra-pos').style.width = d ? `${(t / d) * 100}%` : '0';
    const b = video.buffered; barra.querySelector('.tl-barra-buf').style.width = d && b.length ? `${(b.end(b.length - 1) / d) * 100}%` : '0';
    const ab = barra.querySelector('.tl-barra-ab');
    if (S.ab && d) { ab.hidden = false; ab.style.left = `${(S.ab.a / d) * 100}%`; ab.style.width = `${(((S.ab.b ?? t) - S.ab.a) / d) * 100}%`; } else ab.hidden = true;
    tAtual.textContent = fmtTempo(t); tTotal.textContent = fmtTempo(d);
    barra.setAttribute('aria-valuemax', String(Math.round(d))); barra.setAttribute('aria-valuenow', String(Math.round(t))); barra.setAttribute('aria-valuetext', `${fmtTempo(t)} de ${fmtTempo(d)}`);
  }
  video.addEventListener('timeupdate', () => { if (S.ab?.b != null && video.currentTime >= S.ab.b) video.currentTime = S.ab.a; pintarBarra(); });
  video.addEventListener('durationchange', pintarBarra);
  const pintarPlay = () => {
    const p = video.paused, rot = p ? 'Reproduzir (Espaço)' : 'Pausar (Espaço)';
    bPlay.replaceChildren(ico(p ? 'play' : 'pause')); bPlay.setAttribute('aria-label', rot); bPlay.title = rot; B.marcar();
  };
  video.addEventListener('play', () => { pintarPlay(); box.classList.add('rodando'); });
  video.addEventListener('pause', () => { pintarPlay(); registrarTempo(); box.classList.remove('rodando'); guardar(); mostrarOsc(); });
  const tempoDe = (e) => { const r = barra.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (video.duration || 0); };
  let arrastando = false, espiaT = 0;
  barra.addEventListener('pointerdown', (e) => { if (!video.duration) return; arrastando = true; barra.setPointerCapture(e.pointerId); video.currentTime = tempoDe(e); });
  barra.addEventListener('pointerup', () => { arrastando = false; });
  barra.addEventListener('pointermove', (e) => {
    if (!video.duration) return;
    if (box.classList.contains('video') && !espiao.getAttribute('src')) espiao.src = S.url;
    const t = tempoDe(e);
    if (arrastando) video.currentTime = t;
    const r = barra.getBoundingClientRect();
    dica.hidden = false; dica.style.left = `${Math.min(r.width - 80, Math.max(80, e.clientX - r.left))}px`;
    dica.querySelector('span').textContent = fmtTempo(t);
    dica.classList.toggle('so-tempo', !espiao.getAttribute('src'));
    clearTimeout(espiaT); espiaT = setTimeout(() => { if (espiao.getAttribute('src')) espiao.currentTime = t; }, 60);
  });
  barra.addEventListener('pointerleave', () => { dica.hidden = true; });
  espiao.addEventListener('seeked', () => { try { dica.querySelector('canvas').getContext('2d').drawImage(espiao, 0, 0, 160, 90); } catch { /* ok */ } });
  barra.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); pular(5); } if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); pular(-5); } });

  // o controle some depois de 2,5 s parado com o vídeo rodando (como no IINA)
  let oscT = 0;
  function mostrarOsc() { box.classList.remove('oculto'); clearTimeout(oscT); oscT = setTimeout(() => { if (!video.paused && !osc.matches(':hover') && !box.querySelector('.tl-ajustes')) box.classList.add('oculto'); }, 2500); }
  tela.addEventListener('pointermove', mostrarOsc); osc.addEventListener('pointermove', mostrarOsc);
  // na miniatura, o clique abre o player; no player, pausa
  palco.addEventListener('click', () => (box.classList.contains('tocando') ? alternar() : mostrarTela()));
  palco.addEventListener('dblclick', () => { if (box.classList.contains('tocando')) telaInteira(); });
  tela.addEventListener('wheel', (e) => { if (!video.getAttribute('src') || e.target.closest('.tl-ajustes')) return; e.preventDefault(); volume(video.volume - Math.sign(e.deltaY) * 0.05); }, { passive: false });

  // arrastar da biblioteca: a fila aparece para receber (o DOM só muda depois que o arrasto começou)
  biblio.addEventListener('dragstart', () => { if (!S.filaAberta) setTimeout(alternarFila, 0); });
  // arrastar arquivos do Acervo/Finder para tocar
  box.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes(MIME) || e.dataTransfer.types.includes('text/x-taliesin-fila')) return; e.preventDefault(); box.classList.add('soltar'); });
  box.addEventListener('dragleave', (e) => { if (!box.contains(e.relatedTarget)) box.classList.remove('soltar'); });
  box.addEventListener('drop', (e) => {
    e.preventDefault(); box.classList.remove('soltar');
    let itens = [];
    try { itens = JSON.parse(e.dataTransfer.getData(MIME) || '[]'); } catch { itens = []; }
    if (itens.length) return F.adicionar(itens, false);
    const txt = e.dataTransfer.getData('text/plain');
    const paths = txt.split('\n').map((s) => s.trim()).filter((s) => s.startsWith('/'));
    if (paths.length) abrirArquivos(paths); else toast('Arraste arquivos do Acervo ou use Abrir arquivo.');
  });

  // ---------------- atalhos (os do IINA)
  box.addEventListener('keydown', (e) => {
    if (e.target.closest('input[type=text], textarea, select')) return;
    const k = e.key, cmd = e.metaKey || e.ctrlKey;
    const feito = () => { e.preventDefault(); mostrarOsc(); };
    if (k === ' ' || k === 'p') { feito(); alternar(); }
    else if (cmd && k === 'ArrowRight') { feito(); irPara(1); }
    else if (cmd && k === 'ArrowLeft') { feito(); irPara(-1); }
    else if (e.altKey && k === 'ArrowRight') { feito(); quadro(1); }
    else if (e.altKey && k === 'ArrowLeft') { feito(); quadro(-1); }
    else if (k === 'ArrowRight') { feito(); pular(e.shiftKey ? 60 : 5); }
    else if (k === 'ArrowLeft') { feito(); pular(e.shiftKey ? -60 : -5); }
    else if (k === 'ArrowUp') { feito(); volume(video.volume + (e.altKey ? 0.01 : 0.05)); }
    else if (k === 'ArrowDown') { feito(); volume(video.volume - (e.altKey ? 0.01 : 0.05)); }
    else if (k === 'm' || (cmd && k === '/')) { feito(); mudo(); }
    else if (k === '.') { feito(); quadro(1); }
    else if (k === ',') { feito(); quadro(-1); }
    else if (k === ']') { feito(); velocidade(video.playbackRate * (cmd ? 2 : 1.1)); }
    else if (k === '[') { feito(); velocidade(video.playbackRate / (cmd ? 2 : 1.1)); }
    else if (k === '\\' || k === 'Backspace') { feito(); velocidade(1); }
    else if (k === 'x' || k === 'X') { feito(); atrasoLeg(0.5); }
    else if (k === 'z' || k === 'Z') { feito(); atrasoLeg(-0.5); }
    else if (k === 'c' || k === 'C') { feito(); atrasoLeg(0); }
    else if (k === 'v') { feito(); verLeg(); }
    else if (k === 'G') { feito(); tamLeg(10); }
    else if (k === 'F') { feito(); tamLeg(-10); }
    else if (k === 'l' || (cmd && k === 'l')) { feito(); loopAB(); }
    else if (k === 's' || (cmd && k === 's')) { feito(); capturar(); }
    else if (k === 'f' || k === 'Enter') { feito(); telaInteira(); }
    else if (k === 'Escape' && box.classList.contains('cheia')) { feito(); telaInteira(); }
    else if (k === '0') { feito(); if (video.duration) { video.currentTime = 0; aviso('Do início'); } }
    else if (k === 'q') { feito(); voltarInicio(); }
    else if (k === 'o' || k === 'P') { feito(); aviso(`${fmtTempo(video.currentTime)} / ${fmtTempo(video.duration)}`); }
  });

  // ---------------- histórico e tela inicial
  let guardarT = 0;
  async function guardar() {
    const p = S.fila[S.i]?.path;
    if (!p || !video.duration || !video.getAttribute('src')) return;
    try { await invoke('tl_history_save', { path: p, pos: video.currentTime, dur: video.duration }); } catch { /* ok */ }
  }
  video.addEventListener('timeupdate', () => { if (!guardarT) guardarT = setTimeout(() => { guardarT = 0; guardar(); }, 5000); });

  // menus da barra superior (Arquivo substitui o do sistema; Reprodução, Vídeo e Legendas entram antes de Janela)
  ctx.menus = () => {
    const tem = !!video.getAttribute('src');
    return [
      { label: 'Arquivo', items: [
        { label: 'Abrir arquivo…', kbd: '⌘O', action: escolher },
        { label: 'Abrir pasta…', action: abrirPasta },
        { label: 'Carregar legenda…', disabled: !tem, action: async () => { const p = await pickFile([{ name: 'Legendas', extensions: ['srt', 'vtt', 'ass', 'ssa'] }]).catch(() => null); if (p) usarLegenda(p); } },
        'sep',
        { label: 'Biblioteca', kbd: 'Q', action: voltarBiblioteca },
        { label: 'Parar', disabled: S.i < 0, action: pararTudo },
      ] },
      { label: 'Reprodução', items: [
        { label: video.paused ? 'Reproduzir' : 'Pausar', kbd: 'Espaço', disabled: !tem, action: alternar },
        { label: 'Avançar 5 s', kbd: '→', disabled: !tem, action: () => pular(5) },
        { label: 'Voltar 5 s', kbd: '←', disabled: !tem, action: () => pular(-5) },
        { label: 'Próximo quadro', kbd: '.', disabled: !tem, action: () => quadro(1) },
        'sep',
        { label: 'Próximo da fila', kbd: '⌘→', disabled: S.fila.length < 2, action: () => irPara(1) },
        { label: 'Anterior da fila', kbd: '⌘←', disabled: S.fila.length < 2, action: () => irPara(-1) },
        'sep',
        { label: 'Velocidade', disabled: !tem, items: VELOCIDADES.map((v) => ({ label: `${String(v).replace('.', ',')}×`, checked: video.playbackRate === v, action: () => velocidade(v) })) },
        { label: 'Repetir', items: [['nao', 'Desligado'], ['todos', 'Toda a fila'], ['um', 'Este item']].map(([v, n]) => ({ label: n, checked: S.repetir === v, action: () => { S.repetir = v; pintarFila(); } })) },
        { label: 'Aleatório', checked: S.aleatorio, action: () => F.alternarAleatorio() },
        { label: 'Repetição A-B', kbd: 'L', disabled: !tem, action: loopAB },
        'sep',
        { label: 'Sem som', kbd: 'M', checked: video.muted, action: mudo },
        'sep',
        ...itensMini(),
        'sep',
        { label: 'Vídeo', items: [
        { label: 'Tela inteira', kbd: 'F', disabled: !tem, action: telaInteira },
        { label: 'Ajustes de imagem…', disabled: !tem, action: painelAjustes },
        { label: 'Capturar quadro', kbd: 'S', disabled: !tem, action: capturar },
        'sep',
        { label: 'Mostrar fila', checked: S.filaAberta, action: alternarFila },
      ] },
        { label: 'Legendas', items: [
        { label: 'Desligada', checked: !S.leg, action: () => { S.leg = null; aplicarLegenda(); aviso('Legenda desligada'); } },
        ...S.legendas.map((p) => ({ label: nomeArquivo(p), checked: S.leg?.path === p, action: () => usarLegenda(p) })),
        'sep',
        { label: 'Atrasar 0,5 s', kbd: 'X', disabled: !S.leg, action: () => atrasoLeg(0.5) },
        { label: 'Adiantar 0,5 s', kbd: 'Z', disabled: !S.leg, action: () => atrasoLeg(-0.5) },
        { label: 'Zerar atraso', kbd: 'C', disabled: !S.leg, action: () => atrasoLeg(0) },
        { label: 'Aumentar', kbd: 'G', action: () => tamLeg(10) }, { label: 'Diminuir', kbd: 'F', action: () => tamLeg(-10) },
      ] },
      ] },
    ];
  };

  inst = {
    abrir: (paths) => abrirArquivos(paths),
    tocar: (itens, k = 0) => tocarItens(itens, k),
    enfileirar: (itens, seguir = false) => { F.adicionar(itens.map((x) => (typeof x === 'string' ? itemFila(x) : x)), seguir); if (!S.filaAberta) alternarFila(); },
    estado: () => ({ tocando: S.fila[S.i] || null, fila: S.fila.length, pausado: video.paused }),
    biblioteca: () => voltarBiblioteca(),
    mini: M, janela: ctx.win.id,
    desmontar: async () => { M.parar(); await guardar(); registrarTempo(); V.parar(); document.removeEventListener('visibilitychange', aoVoltar); video.pause(); video.removeAttribute('src'); video.load(); espiao.removeAttribute('src'); espiao.load(); B.destruir(); invoke('tl_watch', { on: false }).catch(() => {}); if (S.remux) invoke('tl_remux_cancel').catch(() => {}); },
  };
  B.ir('inicio');
  pintarSom(); pintarFila(); pintarMini();
  // biblioteca: observador só com o Taliesin aberto; varredura incremental em segundo plano
  invoke('tl_watch', { on: true }).catch(() => {});
  invoke('tl_lib_scan').catch(() => {});
  await abrirPayload(ctx.payload);
  box.focus();
}

async function abrirPayload(pl) {
  if (!pl || !inst) return;
  if (pl.itens?.length) { if (pl.enfileirar) inst.enfileirar(pl.itens, !!pl.seguir); else await inst.tocar(pl.itens, pl.k || 0); }
  else if (pl.path) await inst.abrir([pl.path]);
}

export function onOpen(opts) { abrirPayload(opts?.payload); }
export function unmount() { inst?.desmontar(); inst = null; }
/** Para a Nova e outras partes do sistema: o player aberto agora (ou null). */
export const player = () => inst;
