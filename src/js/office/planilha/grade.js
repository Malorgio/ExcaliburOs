// Grade da Planilha: desenha as células que o motor manda, rola, redimensiona, seleciona, arrasta e mostra objetos.
// Tudo em pixels da planilha (96 dpi); o zoom entra só na transformação. Todo texto entra por textContent.
import { el, clear } from '../../util.js';
import { icon } from '../../icons.js';
import { colName } from '../sheet-core.js';

const CAB_L = 46, CAB_A = 22, MARGEM = 260;
export const a1 = (l, c) => colName(c) + (l + 1);
export const faixaA1 = (a, b) => { const [l0, l1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])], [c0, c1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])]; return l0 === l1 && c0 === c1 ? a1(l0, c0) : `${a1(l0, c0)}:${a1(l1, c1)}`; };
const px = (n, x, y, w, h) => { n.style.left = x + 'px'; n.style.top = y + 'px'; if (w != null) { n.style.width = w + 'px'; n.style.height = h + 'px'; } return n; };
const img = (svg, alt) => el('img', { src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), alt: alt || '', draggable: 'false' });
const ICONES = { Arrows: ['↓', '→', '↑'], Flags: ['⚑', '⚑', '⚑'], Symbols: ['✕', '!', '✓'], Triangles: ['▼', '▬', '▲'], Stars: ['☆', '⯨', '★'] };
const CORES = ['#d14b4b', '#d9a02b', '#3f9a5c'];

/** c: { buscar(paineis) → dados, pos(S) avisos de mouse, objeto... } — ver tela.js */
const escura = (c) => { const n = /^#[0-9a-f]{6}$/i.test(c || '') ? parseInt(c.slice(1), 16) : null; return n != null && (n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 < 140; };
export function criarGrade(S, c) {
  const telas = el('div'), vista = el('div', { class: 'pl-vista' }, telas), espaco = el('div', { class: 'pl-espaco' }, vista);
  const corpo = el('div', { class: 'pl-corpo', tabindex: '-1' }, espaco);
  const cols = el('div', { class: 'pl-cols' }), lins = el('div', { class: 'pl-lins' });
  const canto = el('button', { class: 'pl-canto', type: 'button', title: 'Selecionar tudo', 'aria-label': 'Selecionar tudo', onmousedown: (e) => e.preventDefault(), onclick: () => c.agir('edit.selectAll') });
  const guia = el('div', { class: 'pl-guia', hidden: true });
  const no = el('div', { class: 'pl-grade', style: `--cl:${CAB_L}px;--ca:${CAB_A}px` }, canto, cols, lins, corpo, guia);
  let paineis = [], buscando = null, denovo = false, rolarDepois = false, objetos = [], revObj = '', tObj = 0;
  const z = () => (S.e?.zoom || 100) / 100;
  const fy = () => S.e?.congeladoPx?.[0] || 0, fx = () => S.e?.congeladoPx?.[1] || 0;
  const sx = () => corpo.scrollLeft / z(), sy = () => corpo.scrollTop / z();
  const W = () => Math.max(60, corpo.clientWidth) / z(), H = () => Math.max(40, corpo.clientHeight) / z();

  // ---------- buscar e desenhar
  function pedidos() {
    const x = fx(), y = fy(), w = Math.max(20, W() - x), a = Math.max(20, H() - y);
    const rx = Math.max(x, x + sx() - MARGEM), ry = Math.max(y, y + sy() - MARGEM), rw = w + 2 * MARGEM, ra = a + 2 * MARGEM;
    const p = [{ x: rx, y: ry, w: rw, a: ra, f: '' }];
    if (x) p.push({ x: 0, y: ry, w: x - 1, a: ra, f: 'x' });
    if (y) p.push({ x: rx, y: 0, w: rw, a: y - 1, f: 'y' });
    if (x && y) p.push({ x: 0, y: 0, w: x - 1, a: y - 1, f: 'xy' });
    return p;
  }
  async function atualizar(rolar = false) {
    rolarDepois ||= rolar;
    if (buscando) { denovo = true; return buscando; }
    buscando = (async () => {
      do {
        denovo = false;
        const ped = pedidos(), antes = S.e && [fx(), fy(), z(), S.e.aba].join();
        const r = await c.buscar(ped.map(({ f, ...p }) => p));
        if (!r) return;
        S.e = r.estado; S.cel = r.celula; S.paineis = r.paineis;
        ped.forEach((p, i) => Object.assign(r.paineis[i], { f: p.f, pedido: p }));
        if (antes !== [fx(), fy(), z(), S.e.aba].join()) { denovo = true; if (antes && antes.split(',')[3] !== String(S.e.aba)) corpo.scrollTo(0, 0); ajustarEspaco(); continue; }
        ajustarEspaco();
        if (!c.ocupado()) c.pronto();
        desenhar();
        if (rolarDepois && !c.ocupado()) { rolarDepois = false; if (mostrarAtiva()) denovo = true; }
const ro = [S.e.aba, S.e.revisao, S.e.caminho].join();
        if (ro !== revObj) { revObj = ro; clearTimeout(tObj); tObj = setTimeout(async () => { objetos = await c.objetos(); desenharObjetos(); }, 40); }
        if (ro !== revObj && !c.ocupado()) { revObj = ro; objetos = await c.objetos(); desenharObjetos(); }
      } while (denovo);
    })().finally(() => { buscando = null; });
    return buscando;
  }
  function ajustarEspaco() {
    const k = z(), [h, w] = S.e.fim;
    espaco.style.width = Math.max(w, fx() + sx() + W() * 1.6) * k + 'px';
    espaco.style.height = Math.max(h, fy() + sy() + H() * 1.6) * k + 'px';
    vista.style.width = corpo.clientWidth + 'px'; vista.style.height = corpo.clientHeight + 'px';
  }
  function mostrarAtiva() {
    const [x, y, w, h] = S.alvo || S.e.caixaAtiva, k = z(), X = fx(), Y = fy();
    let l = corpo.scrollLeft, t = corpo.scrollTop;
    if (x >= X) { if (x - X < sx()) l = (x - X) * k; else if (x + Math.min(w, W() - X) > sx() + W()) l = (x + Math.min(w, W() - X) - W() + 4) * k; }
    if (y >= Y) { if (y - Y < sy()) t = (y - Y) * k; else if (y + Math.min(h, H() - Y) > sy() + H()) t = (y + Math.min(h, H() - Y) - H() + 4) * k; }
    if (Math.abs(l - corpo.scrollLeft) < 1 && Math.abs(t - corpo.scrollTop) < 1) return false;
    corpo.scrollTo(l, t);
    return true;
  }
  /** Canto da janela em pixels da planilha, para cada painel. */
  const origem = (f) => [f.includes('x') ? 0 : fx() + sx(), f.includes('y') ? 0 : fy() + sy()];
  function mover() {
    const k = z();
    for (const p of paineis) { const [ox, oy] = origem(p.f); p.folha.style.transform = `scale(${k}) translate(${p.bx - ox}px,${p.by - oy}px)`; }
    for (const h of [cols, lins]) for (const n of h.children) { const d = n._f.includes(h === cols ? 'x' : 'y') ? 0 : h === cols ? fx() + sx() : fy() + sy(); n.firstChild.style.transform = h === cols ? `translateX(${(n._b - d) * k}px)` : `translateY(${(n._b - d) * k}px)`; }
    c.posCampo();
  }

  function celula(p, o, textos) {
    const L = p.linhas, C = p.colunas, d = S.paineis[p.i];
    let x, y, w, h;
    if (o.m) [x, y, w, h] = o.m; else { const li = L.get(o.l), co = C.get(o.c); if (!li || !co) return null; x = co[1]; y = li[1]; w = co[2]; h = li[2]; }
    const n = el('div', { class: 'pl-c', style: d.estilos[o.e] });
    px(n, x - p.bx, y - p.by, w, h);
    if (o.cor) n.style.color = o.cor;
    if (o.al) n.style.textAlign = o.al;
    if (o.x?.barra) { const [f, cor, g] = o.x.barra; n.append(el('i', { class: 'pl-barra', style: `width:${Math.max(0, Math.min(1, f)) * 100}%;background:${g ? `linear-gradient(90deg,${cor},${cor}44)` : cor}` })); }
    if (o.x?.icone) { const [nome, i] = o.x.icone, q = +nome[0] || 3, t = Math.min(2, Math.floor((i * 3) / q)), g = Object.entries(ICONES).find(([r]) => nome.includes(r))?.[1]; n.append(el('i', { class: 'pl-icone', style: `color:${CORES[t]}`, text: g ? g[t] : '●' })); }
    if (o.img) n.append(el('img', { class: 'pl-cimg', src: `data:${/^image\/(png|jpeg|gif|webp|bmp)$/.test(o.img[0]) ? o.img[0] : 'image/png'};base64,${o.img[1]}`, alt: o.img[2] || '' }));
    if (o.mini) n.append(img(o.mini, 'Minigráfico'));
    if (o.marca != null) n.append(el('span', { class: 'pl-marca' + (o.marca ? ' on' : ''), role: 'checkbox', 'aria-checked': String(o.marca) }, o.marca ? icon('check', { size: 12 }) : null));
    else if (o.t) {
      const s = el('span', { class: 'pl-t', text: o.t });
      const solto = !o.m && !/white-space:pre/.test(d.estilos[o.e]) && !o.al && !/text-align:(center|right)/.test(d.estilos[o.e]);
      if (solto) { // texto comprido invade as vizinhas vazias, como no Excel
        let fim = x + w;
        for (const co of p.ordem) { if (co[0] <= o.c) continue; if (textos.has(o.l + ',' + co[0])) break; fim = co[1] + co[2]; if (fim - x > 1400) break; }
        s.style.maxWidth = fim - x - 4 + 'px'; n.classList.add('solto');
      }
      if (o.link) n.classList.add('link');
      n.append(s);
    }
    if (o.nota) n.append(el('b', { class: 'pl-nota ' + o.nota }));
    if (o.filtro) n.append(el('b', { class: 'pl-filtro', 'data-l': o.l, 'data-c': o.c }, icon('chevronDown', { size: 11 })));
    return n;
  }
  function desenhar() {
    const X = fx(), Y = fy(), k = z();
    paineis = S.paineis.map((d, i) => {
      const f = d.f, p = { i, f, bx: d.colunas[0]?.[1] || 0, by: d.linhas[0]?.[1] || 0, linhas: new Map(d.linhas.map((x) => [x[0], x])), colunas: new Map(d.colunas.map((x) => [x[0], x])), ordem: d.colunas };
      const fimX = d.colunas.length ? d.colunas.at(-1)[1] + d.colunas.at(-1)[2] - p.bx : 0, fimY = d.linhas.length ? d.linhas.at(-1)[1] + d.linhas.at(-1)[2] - p.by : 0;
      const folha = p.folha = el('div', { class: 'pl-folha' });
      if (S.e.grade) folha.append(...d.colunas.map((q) => px(el('i', { class: 'pl-gl' }), q[1] + q[2] - 1 - p.bx, 0, 1, fimY)), ...d.linhas.map((q) => px(el('i', { class: 'pl-gl' }), 0, q[1] + q[2] - 1 - p.by, fimX, 1)));
      const textos = new Set(d.celulas.filter((o) => o.t || o.mini || o.img).map((o) => o.l + ',' + o.c));
      for (const o of d.celulas) { const n = celula(p, o, textos); if (n) folha.append(n); }
      p.objs = el('div', { class: 'pl-objs' }); p.sel = el('div', { class: 'pl-sels' });
      folha.append(p.objs, p.sel);
      p.no = el('div', { class: 'pl-painel' + (f.includes('x') ? ' fx' : '') + (f.includes('y') ? ' fy' : '') }, folha);
      px(p.no, f.includes('x') ? 0 : X * k, f.includes('y') ? 0 : Y * k, (f.includes('x') ? X : W() - X) * k, (f.includes('y') ? Y : H() - Y) * k);
      return p;
    });
    telas.replaceChildren(...paineis.map((p) => p.no));
    cabecalhos(); selecao(); desenharObjetos(); mover();
  }
  function cabecalhos() {
    no.classList.toggle('sem-cab', !S.e.titulos);
    const k = z(), na = (i, e) => S.e.selecao.areas.some((r) => i >= r[e] && i <= r[e + 2]), toda = (i, e) => S.e.selecao.areas.some((r) => i >= r[e] && i <= r[e + 2] && (e ? r[0] === 0 && r[2] > 1e6 : r[1] === 0 && r[3] > 16e3));
    const faz = (col) => S.paineis.filter((d) => (col ? d.f === '' || d.f === 'x' : d.f === '' || d.f === 'y')).map((d) => {
      const l = col ? d.colunas : d.linhas, b = l[0]?.[1] || 0, e = col ? 1 : 0;
      const n = el('div', { class: 'pl-cab' }, el('div', { class: 'pl-cabf' }, l.map((q) => {
        const h = el('div', { class: 'pl-h' + (na(q[0], e) ? ' on' : '') + (toda(q[0], e) ? ' toda' : ''), 'data-i': q[0], text: col ? colName(q[0]) : q[0] + 1 });
        if (q[3]) h.classList.add('nivel');
        h.style.cssText = col ? `left:${(q[1] - b) * k}px;width:${q[2] * k}px` : `top:${(q[1] - b) * k}px;height:${q[2] * k}px;line-height:${q[2] * k}px`;
        return h;
      })));
      n._f = d.f; n._b = b;
      const X = fx() * k, Y = fy() * k;
      n.style.cssText = col ? (d.f ? `left:0;width:${X}px` : `left:${X}px;right:0`) : d.f ? `top:0;height:${Y}px` : `top:${Y}px;bottom:0`;
      return n;
    });
    cols.replaceChildren(...faz(true)); lins.replaceChildren(...faz(false));
  }
  /** Caixa em pixels da planilha, cortada para não criar elementos de milhões de pixels. */
  function caixa(p, [x, y, w, h], cls, mais) {
    const lim = (v, b, t) => Math.max(b - 40, Math.min(v, b + t + 40)), q = S.paineis[p.i].pedido;
    const x0 = lim(x, q.x, q.w), y0 = lim(y, q.y, q.a), x1 = lim(x + w, q.x, q.w), y1 = lim(y + h, q.y, q.a);
    if (x1 <= x0 || y1 <= y0) return null;
    return px(el('div', { class: cls }, mais), x0 - p.bx, y0 - p.by, x1 - x0, y1 - y0);
  }
  function selecao() {
    for (const p of paineis) {
      const cx = S.e.caixas, so = cx.length === 1;
      p.sel.replaceChildren(...[
        ...(S.obj ? [] : cx.map((b) => caixa(p, b, 'pl-sel' + (so ? ' borda' : '')))),
        S.obj ? null : caixa(p, S.e.caixaAtiva, 'pl-ativa'),
        so && !S.obj ? caixa(p, [cx[0][0] + cx[0][2] - 4, cx[0][1] + cx[0][3] - 4, 7, 7], 'pl-alca') : null,
        S.copia && caixa(p, S.copia, 'pl-formiga'),
        ...(S.refs || []).map(([b, cor]) => { const n = caixa(p, b, 'pl-ref'); if (n) n.style.setProperty('--c', cor); return n; }),
        S.puxa && caixa(p, S.puxa, 'pl-puxa'),
        S.setas?.length ? setas(p) : null,
        S.traco?.length ? tracoSvg(p) : null,
      ].filter(Boolean));
    }
  }
  const NS = 'http://www.w3.org/2000/svg';
  const svgEl = (t, a) => { const n = document.createElementNS(NS, t); for (const [k, v] of Object.entries(a)) n.setAttribute(k, v); return n; };
  function setas(p) {
    const s = svgEl('svg', { class: 'pl-setas' });
    for (const [a, b, erro] of S.setas) {
      const m = (q) => [q[0] + Math.min(q[2], 40) / 2 - p.bx, q[1] + q[3] / 2 - p.by], [x0, y0] = m(a), [x1, y1] = m(b), g = Math.atan2(y1 - y0, x1 - x0), cor = erro ? '#c0392b' : '#3b6fb5';
      s.append(svgEl('path', { d: `M${x0} ${y0}L${x1} ${y1}M${x1 - 9 * Math.cos(g - 0.4)} ${y1 - 9 * Math.sin(g - 0.4)}L${x1} ${y1}L${x1 - 9 * Math.cos(g + 0.4)} ${y1 - 9 * Math.sin(g + 0.4)}`, stroke: cor, fill: 'none', 'stroke-width': 1.5 }), svgEl('circle', { cx: x0, cy: y0, r: 3, fill: cor }));
    }
    return s;
  }
  function tracoSvg(p) { const s = svgEl('svg', { class: 'pl-setas' }); s.append(svgEl('polyline', { points: S.traco.map(([x, y]) => `${x - p.bx},${y - p.by}`).join(' '), fill: 'none', stroke: S.corCaneta || '#20242B', 'stroke-width': 2 })); return s; }

  // ---------- objetos
  function objeto(o) {
    const [, , w, h] = o.lugar, l = o.letra || {};
    let m;
    if (o.tipo === 'chart') m = img(o.svg, 'Gráfico');
    else if (o.tipo === 'equation') m = o.svg ? img(o.svg, o.texto) : el('span', { class: 'esc-erro', text: 'Equação inválida' });
    else if (o.tipo === 'image') m = el('img', { src: `data:${/^image\/(png|jpeg|gif|webp|bmp)$/.test(o.mime) ? o.mime : 'image/png'};base64,${o.dados}`, alt: o.alt || '', draggable: 'false' });
    else if (o.tipo === 'slicer') {
      m = el('div', { class: 'pl-seg' }, el('header', {}, o.titulo, el('button', { type: 'button', title: 'Limpar filtro', 'aria-label': 'Limpar filtro', disabled: !o.filtrado, onclick: () => c.agir('slicer.clear', { slicer: o.id }) }, icon('filterOff', { size: 14 }))),
        el('div', { style: `grid-template-columns:repeat(${o.colunas || 1},1fr)` }, o.itens.map(([v, on]) => el('button', { type: 'button', class: on ? 'on' : '', 'aria-pressed': String(on), text: v, onclick: (e) => c.agir('slicer.toggle', { slicer: o.id, value: v, multi: e.metaKey || e.shiftKey }) }))));
    } else if (o.tipo === 'control') {
      const muda = (v) => c.agir('control.setValue', { id: o.id, value: Math.max(o.min, Math.min(o.max, v)) });
      m = o.forma === 'Button' ? el('button', { type: 'button', class: 'pl-ctl', text: o.texto || 'Botão', onclick: () => c.agir('control.press', { id: o.id }) })
        : o.forma === 'Slider' ? el('input', { type: 'range', min: o.min, max: o.max, step: o.passo, value: o.valor, class: 'pl-ctl', 'aria-label': 'Barra de rolagem', onchange: (e) => muda(+e.target.value) })
          : el('span', { class: 'pl-gira' }, el('button', { type: 'button', 'aria-label': 'Aumentar', text: '▲', onclick: () => muda(o.valor + o.passo) }), el('button', { type: 'button', 'aria-label': 'Diminuir', text: '▼', onclick: () => muda(o.valor - o.passo) }));
    } else {
      const s = svgEl('svg', { width: w, height: h, viewBox: `0 0 ${w} ${h}` }), tinta = { fill: o.fundo || 'none', stroke: o.linha || 'none', 'stroke-width': 1.5 };
      const f = { Rectangle: () => svgEl('rect', { x: 1, y: 1, width: w - 2, height: h - 2, ...tinta }), RoundedRectangle: () => svgEl('rect', { x: 1, y: 1, width: w - 2, height: h - 2, rx: Math.min(w, h) / 6, ...tinta }), TextBox: () => svgEl('rect', { x: 0.5, y: 0.5, width: w - 1, height: h - 1, ...tinta, 'stroke-width': 1 }),
        Ellipse: () => svgEl('ellipse', { cx: w / 2, cy: h / 2, rx: w / 2 - 1, ry: h / 2 - 1, ...tinta }), Triangle: () => svgEl('path', { d: `M${w / 2} 1L${w - 1} ${h - 1}H1z`, ...tinta }),
        Line: () => svgEl('path', { d: `M0 0L${w} ${h}`, stroke: o.linha || '#536f96', 'stroke-width': 2 }), Arrow: () => { const g = Math.atan2(h, w), q = (d) => `${w - 11 * Math.cos(g + d)} ${h - 11 * Math.sin(g + d)}`; return svgEl('path', { d: `M0 0L${w} ${h}M${q(0.45)}L${w} ${h}L${q(-0.45)}`, fill: 'none', stroke: o.linha || '#536f96', 'stroke-width': 2 }); },
        Ink: () => svgEl('polyline', { points: (o.pontos || []).map((q) => q.join()).join(' '), fill: 'none', stroke: o.linha || '#20242b', 'stroke-width': o.grossura || 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }) }[o.forma];
      if (f) s.append(f());
      if (o.forma === 'Icon') { const i = icon({ lock: 'license', comment: 'note', picture: 'image', chart: 'graph', sum: 'plus', book: 'bookmark', calc: 'grid' }[o.texto] || o.texto, { size: Math.min(w, h) }); i.style.color = o.fundo || '#20242b'; m = i; }
      else {
        m = el('div', { class: 'pl-forma' }); m.append(s);
        if (o.texto && o.forma !== 'Ink') m.append(el('span', { class: (o.forma === 'TextBox' ? 'cx' : '') + (o.forma === 'WordArt' ? ' arte' : ''), text: o.texto, style: [l.tamanho && `font-size:${l.tamanho}pt`, l.negrito && 'font-weight:700', l.italico && 'font-style:italic', `color:${l.cor && l.cor !== '#000000' ? l.cor : escura(o.fundo) ? '#fff' : l.cor || 'inherit'}`, l.contorno && `-webkit-text-stroke:${l.contorno[1]}px ${l.contorno[0]}`, l.sombra && `text-shadow:2px 2px 3px ${l.sombra}`, l.h && `text-align:${l.h.toLowerCase()}`, l.v && `align-items:${{ Top: 'flex-start', Middle: 'center', Bottom: 'flex-end' }[l.v]}`].filter(Boolean).join(';') }));
      }
    }
    const n = el('div', { class: 'pl-obj ' + o.tipo, 'data-tipo': o.tipo, 'data-id': o.id }, m);
    if (o.giro) n.style.transform = `rotate(${o.giro}deg)`;
    return n;
  }
  function desenharObjetos() {
    for (const p of paineis) p.objs.replaceChildren(...objetos.map((o) => {
      const n = px(objeto(o), o.lugar[0] - p.bx, o.lugar[1] - p.by, o.lugar[2], o.lugar[3]);
      if (S.obj?.id === o.id && S.obj.tipo === o.tipo) { n.classList.add('sel'); n.append(...['nw', 'ne', 'sw', 'se'].map((d) => el('b', { class: 'alca ' + d, 'data-d': d }))); }
      return n;
    }));
  }

  // ---------- do mouse para a planilha
  function ponto(e) {
    const r = corpo.getBoundingClientRect(), k = z(), x = (e.clientX - r.left) / k, y = (e.clientY - r.top) / k;
    return [x < fx() ? x : x + sx(), y < fy() ? y : y + sy()];
  }
  const acha = (eixo, v) => { let m = null; for (const d of S.paineis) for (const q of d[eixo]) { if (v >= q[1] && v < q[1] + q[2]) return q; if (!m || Math.abs(v - q[1]) < Math.abs(v - m[1])) m = q; } return m; };
  const em = (e) => { const [x, y] = ponto(e); return [acha('linhas', y)?.[0] ?? 0, acha('colunas', x)?.[0] ?? 0]; };

  /** Arrasto com rolagem automática nas bordas. */
  function arrastar(ev, mexe, fim) {
    ev.preventDefault();
    let ult = ev, tempo = null;
    const auto = () => { const r = corpo.getBoundingClientRect(); const dx = ult.clientX > r.right - 18 ? 24 : ult.clientX < r.left + 4 + fx() * z() ? -24 : 0, dy = ult.clientY > r.bottom - 18 ? 20 : ult.clientY < r.top + 4 + fy() * z() ? -20 : 0; if (dx || dy) { corpo.scrollBy(dx, dy); mexe(ult); } };
    const m = (e) => { ult = e; tempo ||= setInterval(auto, 60); mexe(e); };
    const u = (e) => { removeEventListener('pointermove', m, true); removeEventListener('pointerup', u, true); removeEventListener('pointercancel', u, true); clearInterval(tempo); fim?.(e); };
    addEventListener('pointermove', m, true); addEventListener('pointerup', u, true); addEventListener('pointercancel', u, true);
  }
  vista.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.pl-campo, .pl-sug, .pl-lista')) return;
    const ob = e.target.closest('.pl-obj');
    if (ob && !S.ed) {
      if (e.target.closest('button,input') && !e.altKey && e.button === 0) return;
      const o = objetos.find((x) => String(x.id) === ob.dataset.id && x.tipo === ob.dataset.tipo);
      if (S.ferramenta === 'borracha') { e.preventDefault(); return void c.agir('object.delete', { kind: 'shape', id: o.id }); }
      if (!S.ferramenta) return pegarObjeto(e, o);
    }
    if (S.obj && !S.ferramenta) { S.obj = null; c.mudouObjeto(); desenharObjetos(); }
    const f = e.target.closest('.pl-filtro');
    if (f) { e.preventDefault(); return void c.filtro(+f.dataset.l, +f.dataset.c, f); }
    c.baixo(e, em(e));
  });
  vista.addEventListener('dblclick', (e) => { if (e.target.closest('.pl-campo')) return; const ob = e.target.closest('.pl-obj'); if (ob) { const o = objetos.find((x) => String(x.id) === ob.dataset.id && x.tipo === ob.dataset.tipo); c.abrirObjeto(o); } else if (e.target.closest('.pl-alca')) c.preencherAteFim(); else c.duplo(em(e)); });
  vista.addEventListener('contextmenu', (e) => { if (e.target.closest('.pl-campo')) return; e.preventDefault(); c.contexto(e, e.target.closest('.pl-obj') ? 'objeto' : 'celula', em(e)); });
  function pegarObjeto(e, o) {
    S.obj = { tipo: o.tipo, id: o.id, forma: o.forma, texto: o.texto }; c.mudouObjeto(); selecao(); desenharObjetos();
    if (e.button) return;
    const d = e.target.closest('.alca')?.dataset.d, [x0, y0] = ponto(e), [X, Y, W0, H0] = o.lugar;
    let r = null;
    arrastar(e, (m) => {
      const [x, y] = ponto(m), dx = x - x0, dy = y - y0;
      if (!r && Math.hypot(dx, dy) < 3) return;
      r = d ? [d.includes('w') ? X + dx : X, d.includes('n') ? Y + dy : Y, Math.max(8, W0 + (d.includes('w') ? -dx : dx)), Math.max(8, H0 + (d.includes('n') ? -dy : dy))] : [Math.max(0, X + dx), Math.max(0, Y + dy), W0, H0];
      o.lugar = r; desenharObjetos();
    }, () => {
      if (!r) return;
      const l = acha('linhas', r[1]), k = acha('colunas', r[0]);
      c.agir('object.move', { kind: o.tipo, id: o.id, at: a1(l[0], k[0]), dx: r[0] - k[1], dy: r[1] - l[1], width: r[2], height: r[3] });
    });
  }
  // cabeçalhos: selecionar, redimensionar (arraste ou duplo clique na divisa)
  for (const [h, col] of [[cols, true], [lins, false]]) {
    const divisa = (e) => { const t = e.target.closest('.pl-h'); if (!t) return null; const r = t.getBoundingClientRect(), i = +t.dataset.i; const a = col ? e.clientX - r.left : e.clientY - r.top, b = col ? r.right - e.clientX : r.bottom - e.clientY; return b < 5 ? i : a < 4 && i ? i - 1 : null; };
    const nome = (i) => (col ? colName(i) : i + 1), area = (a, b) => `${nome(Math.min(a, b))}:${nome(Math.max(a, b))}`;
    h.addEventListener('pointermove', (e) => { h.style.cursor = divisa(e) != null ? (col ? 'col-resize' : 'row-resize') : ''; });
    h.addEventListener('contextmenu', (e) => { e.preventDefault(); const i = +e.target.closest('.pl-h')?.dataset.i; c.contexto(e, col ? 'coluna' : 'linha', i); });
    h.addEventListener('dblclick', (e) => { const d = divisa(e); if (d != null) c.agir(col ? 'home.autofitColumnWidth' : 'home.autofitRowHeight', { range: area(d, d) }); });
    h.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      const d = divisa(e);
      if (d != null) {
        const eixo = col ? 'colunas' : 'linhas', q = S.paineis.flatMap((p) => p[eixo]).find((x) => x[0] === d), r0 = no.getBoundingClientRect();
        if (!q) return;
        const ini = col ? e.clientX : e.clientY; let tam = q[2];
        return arrastar(e, (m) => { tam = Math.max(0, q[2] + ((col ? m.clientX : m.clientY) - ini) / z()); guia.hidden = false; guia.className = 'pl-guia' + (col ? '' : ' h'); guia.style.cssText = col ? `left:${m.clientX - r0.left}px` : `top:${m.clientY - r0.top}px`; }, () => {
          guia.hidden = true;
          if (Math.abs(tam - q[2]) < 1) return;
          const sel = S.e.selecao.areas.find((a) => d >= a[col ? 1 : 0] && d <= a[col ? 3 : 2] && (col ? a[0] === 0 && a[2] > 1e6 : a[1] === 0 && a[3] > 16e3)), alvo = sel ? area(sel[col ? 1 : 0], sel[col ? 3 : 2]) : area(d, d);
          c.agir(col ? 'home.columnWidth' : 'home.rowHeight', { range: alvo, ...(col ? { chars: Math.max(0, (tam - 5) / 7) } : { points: tam * 0.75 }) });
        });
      }
      const t = e.target.closest('.pl-h'); if (!t) return;
      const i = +t.dataset.i, ini = e.shiftKey ? S.e.selecao.ativa[col ? 1 : 0] : i, antes = e.metaKey ? S.e.selecao.nome + ',' : '';
      if (S.ed) return void (e.preventDefault(), c.refCabecalho(area(i, i)));
      S.obj = null; c.mudouObjeto(); c.foco();
      const sel = (j) => c.selecionar(antes + area(ini, j), null);
      sel(i);
      arrastar(e, (m) => { const r = corpo.getBoundingClientRect(); const v = col ? { clientX: m.clientX, clientY: r.top } : { clientX: r.left, clientY: m.clientY }; const j = em(v)[col ? 1 : 0]; if (j !== t._j) sel(t._j = j); });
    });
  }
  let quadro = 0;
  corpo.addEventListener('scroll', () => { if (!S.e) return; mover(); quadro ||= requestAnimationFrame(() => { quadro = 0; atualizar(); }); });
  let rq = 0; new ResizeObserver(() => { cancelAnimationFrame(rq); rq = requestAnimationFrame(() => { if (S.e) { ajustarEspaco(); atualizar(); } }); }).observe(corpo);

  /** Onde fica uma caixa da planilha, em pixels da vista. */
  const naVista = ([x, y, w, h]) => { const k = z(); return [(x < fx() ? x : x - sx()) * k, (y < fy() ? y : y - sy()) * k, w * k, h * k]; };
  return { no, corpo, vista, atualizar, selecao, desenharObjetos, arrastar, em, ponto, acha, naVista, z, objetos: () => objetos, paginas: () => Math.max(1, Math.floor((H() - fy()) / 20) - 1), limpa: () => { revObj = ''; clear(telas); } };
}
