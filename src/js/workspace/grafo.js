// Grafo (decisão #245): o mapa de tudo o que se liga no Excalibur — notas, pessoas, compromissos, lembretes, cartões,
// arquivos citados e etiquetas em comum — e a lista do que está solto. O Rust calcula na hora; nada é guardado.
// O desenho (canvas) para quando assenta e só volta com o ponteiro; a coluna da esquerda traz os mesmos itens como
// botões de verdade, para o teclado e o leitor de tela. Sem timer.
import { invoke } from '../api.js';
import { el, clear, toast, errMsg, encolhivel } from '../util.js';
import { iconSvg } from '../windows/registry.js';
import { detalhe } from '../notes/grafo-core.js';
import { TIPOS, vizinhanca, contar, listar, espiral, passo, enquadrar, zoom, raio } from './grafo-core.js';

const APP = { nota: 'notes', evento: 'agenda', lembrete: 'agenda', cartao: 'fluxo', arquivo: 'files' };
const PESSOA = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.6"/><path d="M5 19.5c.8-3.6 3.5-5.5 7-5.5s6.2 1.9 7 5.5"/></svg>';
const ETIQUETA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 5l-2 14M16.5 5l-2 14M5 9.5h14.5M4.5 14.5H19"/></svg>';
const svgDe = (s) => { const t = document.createElement('template'); t.innerHTML = s; return t.content.firstElementChild; }; // SVG estático
const ico = (tipo) => el('span', { class: 'gm-ico', 'data-tipo': tipo, 'aria-hidden': 'true' }, svgDe(tipo === 'pessoa' ? PESSOA : tipo === 'etiqueta' ? ETIQUETA : iconSvg(APP[tipo])));
const ICO = {
  mais: '<path d="M12 6v12M6 12h12"/>', menos: '<path d="M6 12h12"/>', caber: '<path d="M5 9V6.5A1.5 1.5 0 0 1 6.5 5H9M15 5h2.5A1.5 1.5 0 0 1 19 6.5V9M19 15v2.5a1.5 1.5 0 0 1-1.5 1.5H15M9 19H6.5A1.5 1.5 0 0 1 5 17.5V15"/>',
  atualizar: '<path d="M19 12a7 7 0 1 1-2.2-5.1M19 4.5V8h-3.5"/>', fechar: '<path d="M7 7l10 10M17 7L7 17"/>',
};
const btn = (d, nome, f) => el('button', { type: 'button', class: 'gm-bt', title: nome, 'aria-label': nome, onclick: f }, svgDe(`<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`));
const nomeTipo = (t) => TIPOS.find((x) => x[0] === t)[2];
const POR_VEZ = 150;

let inst = null;

export async function mount(root, ctx) {
  const S = { mapa: { nos: [], ligacoes: [], mais: {} }, viz: [], aba: 'ligados', termo: '', ocultos: new Set(), sel: -1, limite: POR_VEZ };
  const busca = el('input', { type: 'search', placeholder: 'Buscar no grafo', 'aria-label': 'Buscar no grafo', oninput: () => { S.termo = busca.value; S.limite = POR_VEZ; lista(); desenhar(); } });
  const filtros = el('div', { class: 'gm-filtros', role: 'group', 'aria-label': 'Tipos à vista' });
  const abas = el('div', { class: 'seg gm-abas', role: 'tablist', 'aria-label': 'O que listar' });
  const ul = el('div', { class: 'gm-lista' });
  const lado = el('nav', { class: 'gm-lado', 'aria-label': 'Itens do grafo' }, el('div', { class: 'gm-topo' }, busca, filtros, abas), ul);
  const tela = el('canvas', { class: 'gm-tela', role: 'img' });
  const vazio = el('div', { class: 'gm-vazio', hidden: true });
  const aviso = el('p', { class: 'gm-aviso', role: 'status', hidden: true });
  const palco = el('div', { class: 'gm-palco' }, tela, vazio, aviso, el('div', { class: 'gm-bts' },
    btn(ICO.mais, 'Aproximar', () => aproximar(1.3)), btn(ICO.menos, 'Afastar', () => aproximar(1 / 1.3)), btn(ICO.caber, 'Ver tudo', () => { solta = false; caberTudo(); desenhar(); }), btn(ICO.atualizar, 'Atualizar', () => carregar())));
  const det = el('aside', { class: 'gm-det', 'aria-label': 'Item escolhido', hidden: true });
  const box = el('div', { class: 'gm' }, lado, palco, det);
  root.append(box);
  encolhivel(lado, 'grafo', 'a lista');

  // ---------- desenho
  const c = tela.getContext('2d');
  let P = [], L = [], mapaI = [], ordem = new Map(), V = { k: 1, x: 0, y: 0 }, calor = 0, quadro = 0, sobre = -1, solta = false, W = 0, H = 0;
  const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Só o que tem ligação à vista entra no mapa; o resto fica em "Soltos". Quem já estava na tela mantém o lugar. */
  function montarMapa() {
    const antes = new Map(mapaI.map((i, k) => [chave(i, S.antes || S.mapa), P[k]]));
    mapaI = listar(S.mapa, S.viz, { ocultos: S.ocultos });
    ordem = new Map(mapaI.map((i, k) => [i, k]));
    P = espiral(mapaI.length).map((p, k) => { const a = antes.get(chave(mapaI[k], S.mapa)); return a ? { ...p, x: a.x, y: a.y } : p; });
    L = S.mapa.ligacoes.filter((l) => ordem.has(l.de) && ordem.has(l.para)).map((l) => [ordem.get(l.de), ordem.get(l.para)]);
    S.antes = null;
    const novos = P.length !== antes.size;
    if (calmo) { for (let i = 0, t = performance.now(); i < 260 && performance.now() - t < 400; i++) passo(P, L, Math.pow(0.985, i)); calor = 0; caberTudo(); } else calor = novos || !antes.size ? 1 : 0.4;
    vazio.hidden = !!P.length;
    tela.setAttribute('aria-label', `Mapa com ${P.length} itens e ${L.length} ligações. A lista ao lado tem os mesmos itens.`);
    if (!P.length) {
      const ha = S.mapa.nos.length;
      clear(vazio).append(el('strong', { text: ha ? 'Nada ligado à vista' : 'Ainda não há o que ligar' }),
        el('p', { text: ha ? (S.ocultos.size ? 'Mostre mais tipos na coluna ao lado.' : 'Escreva [[Nome]] numa nota para ligar outra, ou cite uma nota pelo nome num compromisso ou cartão. O que existe está em Soltos.') : 'Escreva uma nota, marque um compromisso ou crie um cartão no Fluxo: o mapa se forma sozinho.' }));
    }
    desenhar();
  }
  const chave = (i, m) => { const n = m.nos[i]; return n && `${n.tipo}|${n.id}|${n.path}|${n.titulo}`; };
  function caberTudo() { if (W) V = enquadrar(P, W, H); }
  function desenhar() { if (!quadro) quadro = requestAnimationFrame(pintar); }
  function pintar() {
    quadro = 0;
    if (!tela.isConnected || !W) return;
    if (calor > 0.02) { for (let i = 0, t = performance.now(); i < 3 && performance.now() - t < 9; i++) { passo(P, L, calor); calor *= 0.985; } if (!solta) caberTudo(); } else calor = 0;
    const cs = getComputedStyle(box), cor = (v) => cs.getPropertyValue(v).trim(), dpr = devicePixelRatio || 1;
    const cores = Object.fromEntries(TIPOS.map(([t]) => [t, cor('--tipo-' + t)])), texto = cor('--fg'), linha = cor('--dim'), fundo = cor('--s1'), destaque = cor('--ac');
    const foco = sobre >= 0 ? sobre : ordem.get(S.sel) ?? -1, perto = new Set();
    if (foco >= 0) { perto.add(foco); for (const [a, b] of L) { if (a === foco) perto.add(b); if (b === foco) perto.add(a); } }
    const achados = S.termo.trim() ? new Set(listar(S.mapa, S.viz, { ocultos: S.ocultos, termo: S.termo }).map((i) => ordem.get(i))) : null;
    const aceso = (k) => (foco >= 0 ? perto.has(k) : achados ? achados.has(k) : true);
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const X = (p) => p.x * V.k + V.x, Y = (p) => p.y * V.k + V.y;
    for (const viva of [false, true]) { // as ligações do item em foco por cima
      c.beginPath(); c.strokeStyle = viva ? destaque : linha; c.lineWidth = viva ? 1.8 : 1; c.globalAlpha = viva ? 1 : foco >= 0 || achados ? 0.14 : 0.38;
      for (const [a, b] of L) { if ((foco >= 0 && (a === foco || b === foco)) !== viva) continue; c.moveTo(X(P[a]), Y(P[a])); c.lineTo(X(P[b]), Y(P[b])); }
      c.stroke();
    }
    const escala = Math.max(0.6, Math.min(1.4, V.k)), rot = [];
    P.forEach((p, k) => {
      const n = S.mapa.nos[mapaI[k]], x = X(p), y = Y(p), g = S.viz[mapaI[k]].length, r = raio(g) * escala;
      if (x < -60 || y < -20 || x > W + 60 || y > H + 20) return;
      c.globalAlpha = aceso(k) ? 1 : 0.2; c.beginPath(); c.arc(x, y, r, 0, 7);
      if (n.tipo === 'nota' && !n.path) { c.fillStyle = fundo; c.fill(); c.strokeStyle = cores.nota; c.lineWidth = 1.5; c.setLineDash([3, 2]); c.stroke(); c.setLineDash([]); } else { c.fillStyle = cores[n.tipo]; c.fill(); }
      if (mapaI[k] === S.sel || k === sobre) { c.beginPath(); c.arc(x, y, r + 3, 0, 7); c.strokeStyle = texto; c.lineWidth = 1.5; c.stroke(); }
      if (aceso(k)) rot.push({ k, x, y, r, t: n.titulo.length > 34 ? n.titulo.slice(0, 33) + '…' : n.titulo, peso: k === foco ? 1e6 : perto.has(k) ? 1e4 + g : g });
    });
    // nomes: primeiro os mais ligados, e nenhum por cima de outro
    c.globalAlpha = 1; c.font = `12px ${cs.fontFamily}`; c.textBaseline = 'middle'; c.lineJoin = 'round';
    const usados = [];
    for (const q of rot.sort((a, b) => b.peso - a.peso).slice(0, 400)) {
      if (q.peso < 1e4 && V.k < 0.35 && q.peso < 4) break;
      const w = c.measureText(q.t).width, dir = q.x + q.r + 5 + w < W, x0 = dir ? q.x + q.r + 5 : q.x - q.r - 5 - w, cx = { x0, x1: x0 + w, y0: q.y - 8, y1: q.y + 8 };
      if (q.peso < 1e6 && usados.some((u) => cx.x0 < u.x1 && cx.x1 > u.x0 && cx.y0 < u.y1 && cx.y1 > u.y0)) continue;
      usados.push(cx); c.strokeStyle = fundo; c.lineWidth = 3; c.strokeText(q.t, x0, q.y); c.fillStyle = texto; c.fillText(q.t, x0, q.y);
    }
    if (calor > 0) desenhar();
  }
  const olho = new ResizeObserver(() => requestAnimationFrame(() => {
    const dpr = devicePixelRatio || 1; W = palco.clientWidth; H = palco.clientHeight;
    if (!W) return;
    tela.width = Math.round(W * dpr); tela.height = Math.round(H * dpr);
    if (!solta) caberTudo();
    pintar();
  }));
  olho.observe(palco);
  const tema = new MutationObserver(desenhar); tema.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-destaque', 'style'] });
  const esc = matchMedia('(prefers-color-scheme: dark)'); esc.addEventListener('change', desenhar);

  // ---------- ponteiro
  const pos = (e) => { const r = tela.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const achar = (x, y) => { let m = -1, d = 15 * 15; P.forEach((p, k) => { const q = (p.x * V.k + V.x - x) ** 2 + (p.y * V.k + V.y - y) ** 2; if (q < d) { d = q; m = k; } }); return m; };
  function aproximar(f, x = W / 2, y = H / 2) { solta = true; V = zoom(V, f, x, y); desenhar(); }
  let puxa = null;
  tela.addEventListener('pointerdown', (e) => { if (e.button) return; const [x, y] = pos(e), k = achar(x, y); puxa = { k, x, y, andou: false, v: { ...V } }; tela.setPointerCapture(e.pointerId); });
  tela.addEventListener('pointermove', (e) => {
    const [x, y] = pos(e);
    if (!puxa) { const k = achar(x, y); if (k !== sobre) { sobre = k; tela.style.cursor = k >= 0 ? 'pointer' : ''; desenhar(); } return; }
    if (!puxa.andou && Math.hypot(x - puxa.x, y - puxa.y) < 4) return;
    puxa.andou = true; solta = true;
    if (puxa.k >= 0) { const p = P[puxa.k]; if (p) { p.preso = true; p.x = (x - V.x) / V.k; p.y = (y - V.y) / V.k; } if (!calmo) calor = Math.max(calor, 0.3); } else V = { ...puxa.v, x: puxa.v.x + x - puxa.x, y: puxa.v.y + y - puxa.y };
    desenhar();
  });
  const soltar = () => { if (!puxa) return; const q = puxa; puxa = null; if (q.k >= 0 && P[q.k]) P[q.k].preso = false; if (!q.andou) escolher(q.k >= 0 ? mapaI[q.k] : -1); };
  tela.addEventListener('pointerup', soltar); tela.addEventListener('pointercancel', () => { puxa = null; });
  tela.addEventListener('pointerleave', () => { if (sobre >= 0) { sobre = -1; desenhar(); } });
  tela.addEventListener('dblclick', (e) => { const k = achar(...pos(e)); if (k >= 0) abrir(S.mapa.nos[mapaI[k]]); });
  tela.addEventListener('wheel', (e) => { // dois dedos andam pelo mapa; pinça ou ⌘ aproxima
    e.preventDefault(); const [x, y] = pos(e);
    if (e.ctrlKey || e.metaKey) return aproximar(Math.exp(-e.deltaY * 0.01), x, y);
    solta = true; V = { ...V, x: V.x - e.deltaX, y: V.y - e.deltaY }; desenhar();
  }, { passive: false });

  // ---------- coluna e detalhe
  function cabecalho() {
    clear(filtros).append(...contar(S.mapa).map((t) => el('button', { type: 'button', class: 'gm-filtro', 'data-tipo': t.tipo, 'aria-pressed': String(!S.ocultos.has(t.tipo)), title: S.ocultos.has(t.tipo) ? `Mostrar ${t.nome}` : `Ocultar ${t.nome}`,
      onclick: () => { S.ocultos.has(t.tipo) ? S.ocultos.delete(t.tipo) : S.ocultos.add(t.tipo); cabecalho(); filtros.querySelector(`[data-tipo="${t.tipo}"]`)?.focus(); lista(); montarMapa(); } },
    el('i', { 'aria-hidden': 'true' }), el('span', { text: t.nome }), el('small', { text: String(t.n + (S.mapa.mais[t.tipo] || 0)) }))));
    const conta = (soltos) => listar(S.mapa, S.viz, { soltos, ocultos: S.ocultos }).length;
    clear(abas).append(...[['ligados', 'Ligados', conta(false)], ['soltos', 'Soltos', conta(true)]].map(([id, nome, n]) => el('button', { type: 'button', role: 'tab', 'data-aba': id, class: S.aba === id ? 'on' : '', 'aria-selected': String(S.aba === id), text: `${nome} ${n}`,
      onclick: () => { S.aba = id; S.limite = POR_VEZ; cabecalho(); abas.querySelector('.on').focus(); lista(); } })));
  }
  function lista() {
    const l = listar(S.mapa, S.viz, { soltos: S.aba === 'soltos', ocultos: S.ocultos, termo: S.termo });
    clear(ul).append(...l.slice(0, S.limite).map((i) => linha(i)));
    if (l.length > S.limite) ul.append(el('button', { type: 'button', class: 'btn ghost gm-mais', text: `Mostrar mais ${Math.min(POR_VEZ, l.length - S.limite)}`, onclick: () => { S.limite += POR_VEZ; lista(); } }));
    if (!l.length) ul.append(el('p', { class: 'muted gm-nada', text: S.termo.trim() ? 'Nada com esse nome aqui.' : S.aba === 'soltos' ? 'Nada solto: tudo se liga a alguma coisa.' : 'Nada ligado ainda.' }));
  }
  function linha(i, motivo) {
    const n = S.mapa.nos[i], d = motivo || detalhe(n), g = S.viz[i].length;
    return el('button', { type: 'button', class: 'gm-i' + (i === S.sel ? ' on' : '') + (n.tipo === 'nota' && !n.path ? ' falta' : ''), 'data-i': String(i), 'data-olhar': n.tipo === 'arquivo' ? n.path : null, title: n.titulo, 'aria-label': `${n.titulo}, ${nomeTipo(n.tipo)}${d ? ', ' + d : ''}${motivo ? '' : g === 1 ? ', 1 ligação' : g ? `, ${g} ligações` : ''}`,
      onclick: () => escolher(i, true), ondblclick: () => abrir(n) }, ico(n.tipo), el('span', { class: 'gm-tx' }, el('b', { text: n.titulo || 'Sem título' }), d ? el('span', { text: d }) : null), !motivo && g ? el('small', { text: String(g) }) : null);
  }
  function escolher(i, centrar = false) {
    S.sel = i;
    for (const b of ul.querySelectorAll('.gm-i')) b.classList.toggle('on', +b.dataset.i === i);
    if (i < 0) { det.hidden = true; return desenhar(); }
    const n = S.mapa.nos[i], d = detalhe(n), v = S.viz[i], acao = rotulo(n), k = ordem.get(i);
    det.replaceChildren(...[
      el('header', { class: 'gm-cab' }, ico(n.tipo), el('div', { class: 'gm-tx' }, el('h3', { text: n.titulo || 'Sem título' }), el('span', { text: [nomeTipo(n.tipo), d].filter(Boolean).join(' · ') })), btn(ICO.fechar, 'Fechar', () => { escolher(-1); ul.querySelector(`[data-i="${i}"]`)?.focus(); })),
      acao ? el('button', { type: 'button', class: 'btn primary', text: acao, onclick: () => abrir(n) }) : null,
      ...(v.length ? TIPOS.map(([t, nome]) => { const l = v.filter((x) => S.mapa.nos[x.i].tipo === t); return l.length ? el('section', { 'aria-label': nome }, el('h4', { text: nome }), ...l.map((x) => linha(x.i, x.motivo))) : null; }).filter(Boolean) : [el('p', { class: 'muted', text: 'Nada cita este item ainda. Para ligar, escreva o nome dele entre [[ ]] numa nota.' })]),
    ].filter(Boolean));
    det.hidden = false; det.scrollTop = 0;
    if (centrar && k != null && P[k]) { const x = P[k].x * V.k + V.x, y = P[k].y * V.k + V.y; if (x < 40 || y < 40 || x > W - 40 || y > H - 40) { solta = true; V = { ...V, x: V.x + W / 2 - x, y: V.y + H / 2 - y }; } }
    desenhar();
  }

  // ---------- abrir no app de origem
  const rotulo = (n) => ({ nota: n.path ? 'Abrir nas Notas' : 'Criar esta nota', evento: 'Abrir na Agenda', lembrete: 'Abrir na Agenda', cartao: 'Abrir no Fluxo', arquivo: 'Abrir arquivo' })[n.tipo] || null;
  async function abrir(n) {
    try {
      if (n.tipo === 'nota') {
        const path = n.path || await invoke('notes_create', { name: n.titulo, folder: null });
        await ctx.openApp('notes', { query: 'open=' + encodeURIComponent(path) });
        if (!n.path) await carregar();
      } else if (n.tipo === 'evento') await ctx.openApp('agenda', { payload: { evento: n.id, quando: n.detalhe } });
      else if (n.tipo === 'lembrete') await ctx.openApp('agenda', { payload: { quando: n.detalhe } });
      else if (n.tipo === 'cartao') await ctx.openApp('fluxo', { payload: { quadro: n.quadro, cartao: n.id } });
      else if (n.tipo === 'arquivo') await ctx.openFile(n.path);
    } catch (e) { toast(errMsg(e), true); }
  }

  let vez = 0;
  async function carregar() {
    const minha = ++vez, era = S.sel >= 0 ? chave(S.sel, S.mapa) : null;
    box.setAttribute('aria-busy', 'true');
    let m;
    try { m = await invoke('grafo_mapa'); } catch (e) {
      if (minha === vez) { vazio.hidden = false; clear(vazio).append(el('strong', { text: 'O mapa não abriu' }), el('p', { role: 'alert', text: errMsg(e) }), el('button', { type: 'button', class: 'btn', text: 'Tentar de novo', onclick: () => carregar() })); }
      return;
    } finally { if (minha === vez) box.removeAttribute('aria-busy'); }
    if (minha !== vez) return;
    S.antes = S.mapa; S.mapa = m; S.viz = vizinhanca(m);
    const corte = Object.values(m.mais).reduce((a, b) => a + b, 0);
    aviso.hidden = !m.parcial && !corte;
    aviso.textContent = [corte ? `${corte} itens com menos ligações ficaram fora do mapa.` : '', m.parcial ? 'A busca de arquivos parou para não demorar: pode faltar algum.' : ''].filter(Boolean).join(' ');
    S.sel = -1; cabecalho(); lista(); montarMapa();
    escolher(era ? m.nos.findIndex((_, i) => chave(i, m) === era) : -1);
  }
  ctx.menus = () => [{ label: 'Grafo', items: [{ label: 'Atualizar', action: () => carregar() }, { label: 'Ver tudo', action: () => { solta = false; caberTudo(); desenhar(); } }, 'sep',
    { label: 'Ligados', checked: S.aba === 'ligados', action: () => abas.querySelector('[data-aba=ligados]').click() }, { label: 'Soltos', checked: S.aba === 'soltos', action: () => abas.querySelector('[data-aba=soltos]').click() }] }];
  inst = { carregar, fim: () => { vez++; cancelAnimationFrame(quadro); quadro = 1; olho.disconnect(); tema.disconnect(); esc.removeEventListener('change', desenhar); } };
  await carregar();
}

/** Chamado de novo pela Dock, pelo Merlim ou pelo ⌘K: o mapa se refaz com o que mudou. */
export function onOpen() { inst?.carregar(); }
export function unmount() { const i = inst; inst = null; i?.fim(); }
