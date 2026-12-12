// Escritório › PDF: as páginas na tela (decisão #229). Folhas do tamanho certo para o documento inteiro, mas só as que estão
// perto da vista têm imagem e texto; as outras soltam a memória. Também desenha as miniaturas. Não sabe de ferramentas: avisa
// quem usa do clique, do arraste e da seleção de texto em frações da página.
import { invoke } from '../api.js';
import { el, clear } from '../util.js';
import { escalaDe, emPx, paginaEm, naTela, medida } from './pdf-core.js';

const DPR = () => Math.min(window.devicePixelRatio || 1, 2);
const comGiro = (p) => ({ ...p, rotacao: (p.rotacao || 0) + (p.giro || 0) });

/** Fila de imagens: duas por vez, sempre a mais perto do que está na tela; pedido que saiu de vista é esquecido. */
function fila(caminho, aqui) {
  const espera = new Map(); let ativos = 0, morta = false;
  const puxar = () => {
    while (ativos < 2 && espera.size && !morta) {
      const [k, p] = [...espera].sort((a, b) => Math.abs(a[1].i - aqui()) - Math.abs(b[1].i - aqui()))[0];
      espera.delete(k); ativos++;
      invoke('pdf_pagina', { path: caminho, pagina: p.n, largura: p.largura })
        .then((b) => { if (!morta) p.pronto(URL.createObjectURL(new Blob([b], { type: 'image/jpeg' }))); }, (e) => { if (!morta) p.falhou?.(e); })
        .finally(() => { ativos--; puxar(); });
    }
  };
  return { pedir: (k, p) => { espera.set(k, p); puxar(); }, esquecer: (k) => espera.delete(k), fim: () => { morta = true; espera.clear(); } };
}

/**
 * Páginas em rolagem contínua. `cfg`: { aoMudar(i), aoZoom(escala), aoPonto(n, area|ponto), aoTexto(n, caixas), aoLink(elo), aoMarca(tipo, k), cursor }
 */
export function criarVista(no, cfg) {
  const rolo = el('div', { class: 'pv', tabindex: '0', role: 'document', 'aria-label': 'Páginas do PDF' });
  no.append(rolo);
  const V = { path: null, lista: [], folhas: [], modo: 'largura', escala: 1, duas: false, atual: 0, marcas: [], achados: [], foco: -1, ferramenta: null };
  let f = null, obs = null, camadas = new Map(), mexendo = false;

  function abrir(path, lista) { fechar(); V.path = path; camadas = new Map(); f = fila(path, () => V.atual); V.atual = 0; V.achados = []; V.foco = -1; montar(lista); rolo.scrollTop = 0; }
  /** Monta as folhas na ordem dada, sem perder a página em que a pessoa está. */
  function montar(lista) {
    const n = V.lista[V.atual]?.n;
    obs?.disconnect(); V.folhas.forEach(soltar);
    V.lista = lista;
    V.folhas = lista.map((p, i) => {
      const dentro = el('div', { class: 'pv-dentro' });
      const h = el('div', { class: 'pv-folha', 'data-n': String(p.n), 'aria-label': `Página ${i + 1}`, role: 'img' }, dentro);
      const x = { p, i, h, dentro, perto: false, img: null, larg: 0, url: null };
      h._x = x; return x;
    });
    clear(rolo).append(...V.folhas.map((x) => x.h));
    obs = new IntersectionObserver((l) => l.forEach((e) => { const x = e.target._x; x.perto = e.isIntersecting; if (x.perto) encher(x); else soltar(x); }), { root: rolo, rootMargin: '700px 0px' });
    medir(); V.folhas.forEach((x) => obs.observe(x.h));
    const k = lista.findIndex((p) => p.n === n); if (k > 0) ir(k); else avisar(true);
  }
  function medir() {
    const ref = V.lista[V.atual] || V.lista[0]; if (!ref || !rolo.clientWidth) return;
    const area = { w: rolo.clientWidth, h: rolo.clientHeight }, col = V.duas ? 2 : 1;
    V.escala = escalaDe(V.modo, comGiro(ref), area, col);
    rolo.classList.toggle('duas', V.duas);
    for (const x of V.folhas) {
      // ajustando, cada página cabe por si: uma folha deitada no meio não alarga a rolagem do documento inteiro
      const e = typeof V.modo === 'number' ? V.escala : Math.min(V.escala, escalaDe(V.modo, comGiro(x.p), area, col));
      const fora = emPx(comGiro(x.p), e), d = emPx(x.p, e);
      Object.assign(x.h.style, { width: fora.w + 'px', height: fora.h + 'px' });
      Object.assign(x.dentro.style, { width: d.w + 'px', height: d.h + 'px', transform: `translate(-50%, -50%) rotate(${x.p.giro || 0}deg)` });
      x.w = d.w; x.alt = d.h;
    }
    V.folhas.forEach((x) => x.perto && encher(x));
    cfg.aoZoom?.(V.escala);
  }
  function encher(x) {
    const larg = Math.min(3200, Math.ceil((x.w || 1) * DPR()));
    if (x.larg !== larg) {
      x.larg = larg;
      f.pedir(x, { n: x.p.n, i: x.i, largura: larg, pronto: (url) => {
        if (!x.perto) return URL.revokeObjectURL(url);
        const img = el('img', { alt: '', draggable: 'false' });
        img.onload = () => { x.img?.remove(); if (x.url) URL.revokeObjectURL(x.url); x.img = img; x.url = url; };
        img.src = url; x.dentro.prepend(img); x.h.classList.remove('erro');
      }, falhou: () => { x.larg = 0; x.h.classList.add('erro'); } });
    }
    texto(x); pintarMarcas(x);
  }
  function soltar(x) { f?.esquecer(x); x.larg = 0; if (x.url) URL.revokeObjectURL(x.url); x.url = null; x.img = null; clear(x.dentro); x.perto = false; }

  // ---------- texto por cima da imagem: transparente, para selecionar, copiar e clicar nas ligações
  const regua = document.createElement('canvas').getContext('2d');
  async function texto(x) {
    let c = camadas.get(x.p.n);
    if (!c) { try { c = await invoke('pdf_camada', { path: V.path, pagina: x.p.n }); } catch { c = { linhas: [], elos: [] }; } if (camadas.size > 60) camadas.delete(camadas.keys().next().value); camadas.set(x.p.n, c); }
    if (!x.perto || !x.h.isConnected) return;
    const t = el('div', { class: 'pv-texto' });
    for (const l of c.linhas) {
      const corpo = Math.max(4, l.h * x.alt * (l.h * x.alt > l.w * x.w && l.t.length > 2 ? 1 : 0.82)); regua.font = `${corpo}px sans-serif`;
      const k = (l.w * x.w) / (regua.measureText(l.t).width || 1);
      t.append(el('span', { text: l.t, style: `left:${l.x * 100}%;top:${l.y * 100}%;height:${l.h * 100}%;font-size:${corpo.toFixed(2)}px;line-height:${(l.h * x.alt).toFixed(2)}px;transform:scaleX(${k.toFixed(4)})` }), el('br'));
    }
    for (const e of c.elos) t.append(el('a', { class: 'pv-elo', href: e.url || '#', title: e.url || `Ir para a página ${e.pagina}`, style: caixa(e), draggable: 'false', onclick: (ev) => { ev.preventDefault(); if (!V.ferramenta) cfg.aoLink?.(e); } }));
    x.dentro.querySelector('.pv-texto')?.remove(); x.dentro.append(t); x.temTexto = c.linhas.length > 0;
  }
  const caixa = (a) => `left:${a.x * 100}%;top:${a.y * 100}%;width:${a.w * 100}%;height:${a.h * 100}%`;

  // ---------- marcas: anotações e assinaturas a gravar, e o que a busca achou
  function pintarMarcas(x) {
    x.dentro.querySelector('.pv-marcas')?.remove();
    const m = el('div', { class: 'pv-marcas' });
    V.achados.forEach((a, k) => { if (a.pagina === x.p.n) a.caixas.forEach((c) => m.append(el('span', { class: 'pv-achado' + (k === V.foco ? ' foco' : ''), style: caixa(c) }))); });
    for (const q of V.marcas) if (q.pagina === x.p.n) {
      const b = el('button', { type: 'button', class: `pv-marca ${q.tipo}` + (q.on ? ' on' : ''), 'aria-label': q.nome, 'aria-pressed': String(!!q.on), style: `${caixa(naTela(q.area, x.p.rotacao))}${q.cor ? `;--c:${q.cor}` : ''}`, 'data-tipo': q.tipo, 'data-k': String(q.k) });
      if (q.png) b.append(el('img', { alt: '', src: q.png, draggable: 'false' })); else if (q.tipo === 'texto') b.append(el('span', { text: q.texto || 'Texto', style: `font-size:${(16 * V.escala).toFixed(1)}px` }));
      m.append(b);
    }
    if (m.children.length) x.dentro.append(m);
  }
  const marcas = (l) => { V.marcas = l; V.folhas.forEach((x) => x.perto && pintarMarcas(x)); };
  const achados = (l, foco = -1) => { V.achados = l; V.foco = foco; V.folhas.forEach((x) => x.perto && pintarMarcas(x)); };

  // ---------- navegação
  const topos = () => V.folhas.map((x) => x.h.offsetTop);
  function avisar(sempre) {
    if (!V.folhas.length) return;
    const fim = rolo.scrollTop + rolo.clientHeight >= rolo.scrollHeight - 2 && rolo.scrollTop > 0;
    let i = fim ? V.folhas.length - 1 : paginaEm(topos(), rolo.scrollTop + rolo.clientHeight * 0.4);
    if (V.duas && !fim) i = Math.max(0, i - (V.folhas[i - 1]?.h.offsetTop === V.folhas[i].h.offsetTop ? 1 : 0));
    if (mexendo !== false) i = mexendo;
    if (i !== V.atual || sempre) { V.atual = i; cfg.aoMudar?.(i); }
  }
  /** Vai à página de índice `i`; com `area`, deixa esse pedaço à vista. */
  function ir(i, area = null) {
    i = Math.min(V.folhas.length - 1, Math.max(0, i)); const x = V.folhas[i]; if (!x) return;
    mexendo = i; // a página pedida é a atual, mesmo quando a última não chega ao alto da tela
    rolo.scrollTop = area ? x.h.offsetTop + area.y * x.h.offsetHeight - rolo.clientHeight / 3 : x.h.offsetTop - 12;
    if (V.modo !== 'largura') rolo.scrollLeft = Math.max(0, x.h.offsetLeft + (area ? area.x * x.h.offsetWidth : x.h.offsetWidth / 2) - rolo.clientWidth / 2);
    avisar();
    requestAnimationFrame(() => requestAnimationFrame(() => { mexendo = false; }));
  }
  function zoom(modo) {
    const x = V.folhas[V.atual], d = x ? (rolo.scrollTop - x.h.offsetTop) / (x.h.offsetHeight || 1) : 0;
    V.modo = modo; medir();
    if (x) { mexendo = V.atual; rolo.scrollTop = x.h.offsetTop + d * x.h.offsetHeight; requestAnimationFrame(() => requestAnimationFrame(() => { mexendo = false; })); }
  }
  let quadro = 0;
  rolo.addEventListener('scroll', () => { if (!quadro) quadro = requestAnimationFrame(() => { quadro = 0; avisar(); }); }, { passive: true });
  let rq = 0; // fora do observador: mudar o tamanho das folhas ali dentro o faria disparar de novo
  const ro = new ResizeObserver(() => { cancelAnimationFrame(rq); rq = requestAnimationFrame(() => { if (rolo.isConnected && V.folhas.length && typeof V.modo !== 'number') zoom(V.modo); }); });
  ro.observe(rolo);

  // ---------- ferramentas: clique, arraste de área, seleção de texto e mover uma marca
  const ponto = (x, e) => { const r = x.h.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
  let g = null; // gesto em curso
  rolo.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const h = e.target.closest?.('.pv-folha'); if (!h) return;
    const x = h._x, m = e.target.closest('.pv-marca');
    if (m) { e.preventDefault(); cfg.aoMarca?.(m.dataset.tipo, Number(m.dataset.k)); g = { x, de: ponto(x, e), marca: m.dataset, mexeu: false }; rolo.setPointerCapture(e.pointerId); return; }
    if (!V.ferramenta) return;
    if (V.ferramenta === 'realce' && e.target.closest('.pv-texto span')) return; // deixa selecionar o texto
    e.preventDefault(); g = { x, de: ponto(x, e), caixa: null };
    rolo.setPointerCapture(e.pointerId);
  });
  rolo.addEventListener('pointermove', (e) => {
    if (!g) return;
    const p = ponto(g.x, e);
    if (g.marca) { const d = { x: p.x - g.de.x, y: p.y - g.de.y }; if (!g.mexeu && Math.hypot(d.x * g.x.w, d.y * g.x.alt) < 4) return; g.mexeu = true; g.de = p; cfg.aoMover?.(g.marca.tipo, Number(g.marca.k), g.x.p, d); return; }
    if (V.ferramenta !== 'realce' && V.ferramenta !== 'texto') return;
    g.caixa ??= g.x.h.appendChild(el('span', { class: 'pv-caixa' }));
    g.caixa.style.cssText = caixa({ x: Math.min(p.x, g.de.x), y: Math.min(p.y, g.de.y), w: Math.abs(p.x - g.de.x), h: Math.abs(p.y - g.de.y) });
  });
  const solta = (e) => {
    if (g) { const q = g; g = null; q.caixa?.remove(); if (!q.marca && e.type === 'pointerup') cfg.aoPonto?.(q.x.p, q.de, ponto(q.x, e)); return; }
    if (V.ferramenta !== 'realce' || e.type !== 'pointerup') return;
    const s = getSelection(); if (!s || s.isCollapsed || !rolo.contains(s.anchorNode)) return;
    const por = new Map();
    for (const span of rolo.querySelectorAll('.pv-texto span')) if (s.containsNode(span, true)) {
      const h = span.closest('.pv-folha'), r = document.createRange(); r.selectNodeContents(span);
      if (span.contains(s.getRangeAt(0).startContainer)) r.setStart(s.getRangeAt(0).startContainer, s.getRangeAt(0).startOffset);
      if (span.contains(s.getRangeAt(0).endContainer)) r.setEnd(s.getRangeAt(0).endContainer, s.getRangeAt(0).endOffset);
      const c = r.getBoundingClientRect(), f0 = h.getBoundingClientRect(); if (c.width < 1) continue;
      (por.get(h._x.p) || por.set(h._x.p, []).get(h._x.p)).push({ x: (c.left - f0.left) / f0.width, y: (c.top - f0.top) / f0.height, w: c.width / f0.width, h: c.height / f0.height });
    }
    s.removeAllRanges();
    if (por.size) cfg.aoTexto?.([...por]);
  };
  rolo.addEventListener('pointerup', solta); rolo.addEventListener('pointercancel', solta);

  function fechar() { obs?.disconnect(); f?.fim(); V.folhas.forEach(soltar); V.folhas = []; V.lista = []; clear(rolo); }
  return {
    rolo, abrir, montar, ir, zoom, marcas, achados, focar: () => rolo.focus({ preventScroll: true }),
    ferramenta(t) { V.ferramenta = t; rolo.dataset.ferramenta = t || ''; },
    duas(on) { V.duas = on; zoom(V.modo); },
    get atual() { return V.atual; }, get escala() { return V.escala; }, get modo() { return V.modo; }, get emDuas() { return V.duas; },
    fim() { ro.disconnect(); fechar(); rolo.remove(); },
  };
}

/** Miniaturas na coluna: mesma ideia, com imagens pequenas. `cfg`: { escolher(i, e), menu(i, e), soltar(ns, para), escolhidas() } */
export function criarMiniaturas(no, path, cfg) {
  const L = el('ol', { class: 'pm', role: 'listbox', tabindex: '0', 'aria-label': 'Miniaturas das páginas', 'aria-multiselectable': 'true' });
  no.append(L);
  let itens = [], aqui = 0; const urls = new Map(), f = path ? fila(path, () => aqui) : null; // a imagem é por página do arquivo: reordenar não pede de novo
  const obs = new IntersectionObserver((l) => l.forEach((e) => { const x = e.target._x; x.perto = e.isIntersecting; if (x.perto) por(x); else if (!urls.has(x.p.n)) f?.esquecer(x.p.n); }), { root: no, rootMargin: '300px 0px' });
  function por(x) {
    if (!f) return;
    const u = urls.get(x.p.n); if (u) { if (!x.folha.querySelector('img')) x.folha.prepend(el('img', { alt: '', src: u, draggable: 'false' })); return; }
    f.pedir(x.p.n, { n: x.p.n, i: x.i, largura: Math.round(112 * DPR()), pronto: (url) => { urls.set(x.p.n, url); const y = itens.find((z) => z.p.n === x.p.n); if (y) por(y); } });
  }
  function montar(lista) {
    obs.disconnect();
    itens = lista.map((p, i) => {
      const m = medida(p), maior = Math.max(m.w, m.h), folha = el('span', { class: 'pm-folha', style: `width:${Math.round((m.w / maior) * 128)}px;aspect-ratio:${m.w} / ${m.h};transform:rotate(${p.giro || 0}deg)` });
      const li = el('li', { class: 'pm-i', role: 'option', id: `pm-${p.n}`, draggable: 'true', 'data-i': String(i), 'aria-label': `Página ${i + 1}${p.giro ? `, girada ${p.giro} graus` : ''}`,
        onclick: (e) => { cfg.escolher(i, e); L.focus({ preventScroll: true }); }, oncontextmenu: (e) => { e.preventDefault(); e.stopPropagation(); cfg.menu(i, e); },
        ondragstart: (e) => { e.dataTransfer.setData('application/x-exc-paginas', '1'); e.dataTransfer.effectAllowed = 'move'; cfg.arrastar(i); } },
      el('span', { class: 'pm-caixa' }, folha), el('span', { class: 'pm-n', text: String(i + 1) }));
      const x = { p, i, li, folha, perto: false }; li._x = x; return x;
    });
    clear(L).append(...itens.map((x) => x.li)); itens.forEach((x) => obs.observe(x.li));
  }
  let linha = null;
  const onde = (e) => { const li = e.target.closest?.('.pm-i'); if (!li) return itens.length; const r = li.getBoundingClientRect(); return Number(li.dataset.i) + (e.clientY > r.top + r.height / 2 ? 1 : 0); };
  const nosso = (e) => [...(e.dataTransfer?.types || [])].includes('application/x-exc-paginas');
  const limpar = () => { linha?.classList.remove('antes', 'depois'); linha = null; };
  L.addEventListener('dragover', (e) => { if (!nosso(e)) return; e.preventDefault(); const k = onde(e); limpar(); linha = itens[Math.min(k, itens.length - 1)]?.li; linha?.classList.add(k >= itens.length ? 'depois' : 'antes'); });
  L.addEventListener('dragleave', (e) => { if (!L.contains(e.relatedTarget)) limpar(); });
  L.addEventListener('dragend', limpar);
  L.addEventListener('drop', (e) => { if (!nosso(e)) return; e.preventDefault(); const k = onde(e); limpar(); cfg.soltar(k); });
  return {
    no: L, montar,
    /** Página atual e escolhidas; rola a coluna só se a atual estiver fora da vista. */
    marcar(atual, escolhidas, rolar = true) {
      aqui = atual;
      itens.forEach((x) => { x.li.classList.toggle('on', x.i === atual); const s = escolhidas.has(x.p.n); x.li.classList.toggle('sel', s); x.li.setAttribute('aria-selected', String(s)); if (x.i === atual) x.li.setAttribute('aria-current', 'page'); else x.li.removeAttribute('aria-current'); });
      const li = itens[atual]?.li; if (!li) return; L.setAttribute('aria-activedescendant', li.id);
      if (rolar && no.clientHeight) { const t = li.offsetTop, b = t + li.offsetHeight; if (t < no.scrollTop || b > no.scrollTop + no.clientHeight) no.scrollTop = t - (no.clientHeight - li.offsetHeight) / 2; }
    },
    fim() { obs.disconnect(); f?.fim(); urls.forEach((u) => URL.revokeObjectURL(u)); urls.clear(); L.remove(); },
  };
}
