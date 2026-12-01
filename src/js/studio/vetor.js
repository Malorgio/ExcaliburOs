// Estúdio › Vetor: ilustração vetorial. Prancheta SVG com ferramentas de forma, caneta, lápis, texto e imagem;
// propriedades, camadas, desfazer, salvar .svg (com o modelo embutido) e exportar PNG.
import { invoke, pickFile, pickSave } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, ask } from '../util.js';
import { libraryFonts, embeddedCss } from '../fonts/fonts-load.js';
import {
  PRESETS, TYPE_NAME, newId, newDoc, safeColor, safeD, bbox, moveItem, fitItem, boxFrom, simplify,
  svgAttrs, toSvg, modelFromSvgText, sanitizeDoc, fontList, usedFonts,
} from './vetor-core.js';

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const ICON = {
  select: '<path d="M5 3l14 8-6 1.5L10 19z"/>',
  rect: '<rect x="4" y="6" width="16" height="12" rx="1.5"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="8" ry="6"/>',
  line: '<path d="M5 19L19 5"/>',
  pen: '<path d="M12 20l-5.5-9.5L9 4h6l2.5 6.5z"/><circle cx="12" cy="11" r="1.4"/><path d="M12 12.5V20"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
  image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-9 8"/>',
  hand: '<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V6a1.5 1.5 0 0 1 3 0v8a6 6 0 0 1-6 6h-1a5 5 0 0 1-4-2l-3-4a1.5 1.5 0 0 1 2.3-2L8 14"/>',
};
const TOOLS = [['select', 'Seleção (V)', 'v'], ['rect', 'Retângulo (R)', 'r'], ['ellipse', 'Elipse (E)', 'e'], ['line', 'Linha (L)', 'l'],
  ['pen', 'Caneta (P): clique para pontos, duplo clique ou Enter termina', 'p'], ['pencil', 'Lápis (B)', 'b'], ['text', 'Texto (T)', 't'],
  ['image', 'Imagem (I)', 'i'], ['hand', 'Mão (H ou espaço)', 'h']];
const icon = (d) => { const s = svgEl('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }); s.innerHTML = d; return s; }; // SVG estático deste arquivo

export function createVetor(root, opts = {}) {
  // famílias baixadas no Fonte: registradas no documento e oferecidas no seletor
  libraryFonts().then((l) => { S.libFonts = l.map((f) => f.family); if (S.libFonts.length) render(); });
  const S = { libFonts: [], doc: newDoc(), path: null, dirty: false, tool: 'select', sel: new Set(), zoom: 0.5, undo: [], redo: [], clip: null,
    fill: '#536f96', stroke: '#1f2937', sw: 0, draft: null };

  // ---------- estrutura
  const art = svgEl('svg', { class: 'vt-art', 'aria-label': 'Prancheta' });
  const bgRect = svgEl('rect', { x: 0, y: 0 });
  const layer = svgEl('g');
  const overlay = svgEl('g', { class: 'vt-overlay' });
  art.append(bgRect, layer, overlay);
  const stage = el('div', { class: 'vt-stage' }, art);
  const desk = el('div', { class: 'vt-desk', tabindex: '0', 'aria-label': 'Área de desenho' }, stage);
  const toolbar = el('div', { class: 'vt-tools', role: 'toolbar', 'aria-label': 'Ferramentas' });
  const props = el('div', { class: 'vt-props' });
  const layers = el('div', { class: 'vt-layers' });
  const zoomLbl = el('span', { class: 'vt-zoom muted' });
  const status = el('span', { class: 'muted' });

  const name = () => (S.path ? S.path.split('/').pop() : 'Sem título.svg');
  const title = () => opts.onTitle?.((S.dirty ? '• ' : '') + name());
  const byId = (id) => S.doc.items.find((i) => i.id === id);
  const selected = () => S.doc.items.filter((i) => S.sel.has(i.id));

  // ---------- histórico
  function commit() {
    S.undo.push(JSON.stringify(S.doc)); if (S.undo.length > 100) S.undo.shift();
    S.redo = []; if (!S.dirty) { S.dirty = true; title(); }
  }
  function undo() { if (!S.undo.length) return; S.redo.push(JSON.stringify(S.doc)); S.doc = JSON.parse(S.undo.pop()); prune(); S.dirty = true; title(); render(); }
  function redo() { if (!S.redo.length) return; S.undo.push(JSON.stringify(S.doc)); S.doc = JSON.parse(S.redo.pop()); prune(); S.dirty = true; title(); render(); }
  const prune = () => { for (const id of [...S.sel]) if (!byId(id)) S.sel.delete(id); };

  // ---------- desenho
  function nodeOf(it) {
    const a = svgAttrs(it);
    if (!a) return null;
    const [tag, attrs] = a;
    const n = svgEl(tag);
    for (const [k, v] of Object.entries(attrs)) if (k !== 'data-name' && v !== '') n.setAttribute(k, v);
    if (tag === 'text') n.textContent = it.text || '';
    n.dataset.id = it.id;
    if (it.hidden) n.style.display = 'none';
    return n;
  }
  function render() {
    const { w, h, bg } = S.doc;
    art.setAttribute('viewBox', `0 0 ${w} ${h}`);
    art.style.width = w * S.zoom + 'px'; art.style.height = h * S.zoom + 'px';
    bgRect.setAttribute('width', w); bgRect.setAttribute('height', h); bgRect.setAttribute('fill', bg === 'none' ? '#ffffff' : bg);
    bgRect.classList.toggle('transparent', bg === 'none');
    layer.replaceChildren(...S.doc.items.map(nodeOf).filter(Boolean));
    // texto: a caixa real só existe depois de desenhado
    for (const it of S.doc.items) if (it.type === 'text' && !it.hidden) {
      const n = layer.querySelector(`[data-id="${it.id}"]`);
      try { const b = n.getBBox(); if (b.width) { it.w = b.width; it.h = b.height; } } catch { /* fora da tela */ }
    }
    drawOverlay(); paintLayers(); paintProps();
    zoomLbl.textContent = Math.round(S.zoom * 100) + '%';
    status.textContent = `${S.doc.w} × ${S.doc.h} px · ${S.doc.items.length} objeto${S.doc.items.length === 1 ? '' : 's'}`;
  }
  const hs = () => 8 / S.zoom; // alças com 8 px de tela em qualquer zoom
  function drawOverlay() {
    overlay.replaceChildren();
    const sel = selected();
    for (const it of sel) {
      const b = bbox(it);
      overlay.append(svgEl('rect', { x: b.x, y: b.y, width: Math.max(b.w, 0.1), height: Math.max(b.h, 0.1), class: 'vt-selbox', 'vector-effect': 'non-scaling-stroke' }));
    }
    if (sel.length === 1 && !sel[0].locked) {
      const b = bbox(sel[0]), s = hs();
      for (const [k, x, y] of [['nw', b.x, b.y], ['ne', b.x + b.w, b.y], ['sw', b.x, b.y + b.h], ['se', b.x + b.w, b.y + b.h]])
        overlay.append(svgEl('rect', { x: x - s / 2, y: y - s / 2, width: s, height: s, class: 'vt-handle', 'data-h': k, 'vector-effect': 'non-scaling-stroke' }));
    }
    if (S.draft?.preview) overlay.append(S.draft.preview);
  }

  // ---------- coordenadas
  function pt(e) {
    const m = art.getScreenCTM();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10];
  }
  const snapAngle = (a, b) => { // Shift: múltiplos de 45°
    const dx = b[0] - a[0], dy = b[1] - a[1], ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), L = Math.hypot(dx, dy);
    return [a[0] + Math.cos(ang) * L, a[1] + Math.sin(ang) * L];
  };
  const square = (a, b) => { const s = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); return [a[0] + Math.sign(b[0] - a[0] || 1) * s, a[1] + Math.sign(b[1] - a[1] || 1) * s]; };

  // ---------- ferramentas
  function setTool(t) {
    if (S.draft?.kind === 'pen') finishPen();
    S.tool = t;
    toolbar.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
    desk.dataset.tool = t;
    if (t === 'image') { insertImage(); setTool('select'); }
  }
  function add(it) { commit(); S.doc.items.push(it); S.sel = new Set([it.id]); render(); }
  const style = () => ({ fill: S.fill, stroke: S.stroke, sw: S.sw, opacity: 1 });

  function onDown(e) {
    if (e.button !== 0) return;
    desk.focus({ preventScroll: true });
    const p = pt(e);
    if (S.tool === 'hand' || S.space) { S.draft = { kind: 'pan', x: e.clientX, y: e.clientY, sl: desk.scrollLeft, st: desk.scrollTop }; art.setPointerCapture(e.pointerId); return; }
    if (S.tool === 'select') {
      const h = e.target.dataset?.h;
      if (h) { const it = selected()[0]; S.draft = { kind: 'resize', h, id: it.id, start: p, box: bbox(it), orig: JSON.stringify(it), snap: JSON.stringify(S.doc) }; art.setPointerCapture(e.pointerId); return; }
      const id = e.target.closest?.('[data-id]')?.dataset.id;
      const it = id && byId(id);
      if (it && !it.locked) {
        if (e.shiftKey) { S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id); } else if (!S.sel.has(id)) S.sel = new Set([id]);
        S.draft = { kind: 'move', start: p, orig: new Map(selected().map((i) => [i.id, JSON.stringify(i)])), snap: JSON.stringify(S.doc), moved: false };
        art.setPointerCapture(e.pointerId);
      } else if (!e.shiftKey) S.sel.clear();
      render(); return;
    }
    if (S.tool === 'pen') {
      if (!S.draft || S.draft.kind !== 'pen') S.draft = { kind: 'pen', pts: [] };
      const first = S.draft.pts[0];
      if (first && S.draft.pts.length > 2 && Math.hypot(first[0] - p[0], first[1] - p[1]) < 10 / S.zoom) { finishPen(true); return; }
      S.draft.pts.push(e.shiftKey && S.draft.pts.length ? snapAngle(S.draft.pts[S.draft.pts.length - 1], p) : p);
      penPreview(p); return;
    }
    if (S.tool === 'text') { addText(p); return; }
    S.draft = { kind: S.tool, start: p, pts: [p] };
    art.setPointerCapture(e.pointerId);
  }
  function onMove(e) {
    const d = S.draft;
    if (!d) return;
    if (d.kind === 'pan') { desk.scrollLeft = d.sl - (e.clientX - d.x); desk.scrollTop = d.st - (e.clientY - d.y); return; }
    const p = pt(e);
    if (d.kind === 'pen') { penPreview(e.shiftKey && d.pts.length ? snapAngle(d.pts[d.pts.length - 1], p) : p); return; }
    if (d.kind === 'move') {
      let dx = p[0] - d.start[0], dy = p[1] - d.start[1];
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      d.moved = d.moved || Math.abs(dx) + Math.abs(dy) > 0;
      S.doc.items = S.doc.items.map((i) => (d.orig.has(i.id) ? moveItem(JSON.parse(d.orig.get(i.id)), dx, dy) : i));
      render(); return;
    }
    if (d.kind === 'resize') {
      const b = d.box, o = { nw: [b.x + b.w, b.y + b.h], ne: [b.x, b.y + b.h], sw: [b.x + b.w, b.y], se: [b.x, b.y] }[d.h];
      let q = p;
      if (e.shiftKey && b.w && b.h) { const k = Math.max(Math.abs(p[0] - o[0]) / b.w, Math.abs(p[1] - o[1]) / b.h); q = [o[0] + Math.sign(p[0] - o[0] || 1) * b.w * k, o[1] + Math.sign(p[1] - o[1] || 1) * b.h * k]; }
      const box = boxFrom(o, q);
      S.doc.items = S.doc.items.map((i) => (i.id === d.id ? fitItem(JSON.parse(d.orig), box) : i));
      render(); return;
    }
    if (d.kind === 'pencil') { d.pts.push(p); d.preview = svgEl('polyline', { points: d.pts.map((x) => x.join(',')).join(' '), class: 'vt-draft', 'vector-effect': 'non-scaling-stroke' }); drawOverlay(); return; }
    let q = p;
    if (e.shiftKey) q = d.kind === 'line' ? snapAngle(d.start, p) : square(d.start, p);
    d.end = q;
    const b = boxFrom(d.start, q);
    d.preview = d.kind === 'line' ? svgEl('line', { x1: d.start[0], y1: d.start[1], x2: q[0], y2: q[1], class: 'vt-draft', 'vector-effect': 'non-scaling-stroke' })
      : d.kind === 'ellipse' ? svgEl('ellipse', { cx: b.x + b.w / 2, cy: b.y + b.h / 2, rx: b.w / 2, ry: b.h / 2, class: 'vt-draft', 'vector-effect': 'non-scaling-stroke' })
        : svgEl('rect', { x: b.x, y: b.y, width: b.w, height: b.h, class: 'vt-draft', 'vector-effect': 'non-scaling-stroke' });
    drawOverlay();
  }
  function onUp() {
    const d = S.draft;
    if (!d || d.kind === 'pen') return;
    S.draft = null;
    if (d.kind === 'pan') return;
    if (d.kind === 'move' || d.kind === 'resize') {
      if (d.kind === 'resize' || d.moved) { S.undo.push(d.snap); S.redo = []; if (!S.dirty) { S.dirty = true; title(); } }
      render(); return;
    }
    if (d.kind === 'pencil') {
      const pts = simplify(d.pts, 1.2 / Math.max(S.zoom, 0.2));
      if (pts.length >= 2) add({ id: newId(), type: 'path', pts, closed: false, smooth: true, ...style(), fill: 'none', sw: Math.max(S.sw, 3), stroke: S.stroke === 'none' ? '#1f2937' : S.stroke });
      else drawOverlay();
      return;
    }
    const end = d.end || d.start, b = boxFrom(d.start, end);
    if (d.kind === 'line') {
      if (Math.hypot(end[0] - d.start[0], end[1] - d.start[1]) < 2) { drawOverlay(); return; }
      add({ id: newId(), type: 'line', x1: d.start[0], y1: d.start[1], x2: end[0], y2: end[1], ...style(), sw: Math.max(S.sw, 3), stroke: S.stroke === 'none' ? '#1f2937' : S.stroke });
      return;
    }
    // clique sem arrastar: forma de 100 × 100 no ponto
    const box = b.w < 2 && b.h < 2 ? { x: d.start[0] - 50, y: d.start[1] - 50, w: 100, h: 100 } : b;
    add({ id: newId(), type: d.kind, ...box, rx: 0, ...style() });
  }
  function penPreview(p) {
    const pts = [...S.draft.pts, p];
    S.draft.preview = svgEl('polyline', { points: pts.map((x) => x.join(',')).join(' '), class: 'vt-draft', 'vector-effect': 'non-scaling-stroke' });
    drawOverlay();
  }
  function finishPen(closed = false) {
    const d = S.draft;
    S.draft = null;
    if (d?.pts?.length >= 2) add({ id: newId(), type: 'path', pts: d.pts, closed, smooth: false, ...style(), fill: closed ? S.fill : 'none', sw: Math.max(S.sw, 2), stroke: S.stroke === 'none' ? '#1f2937' : S.stroke });
    else drawOverlay();
  }
  async function addText(p) {
    const t = await ask('Texto', { value: '' });
    if (!t) return;
    add({ id: newId(), type: 'text', x: p[0], y: p[1], w: t.length * 26, h: 58, text: t, size: 48, font: 'Helvetica', weight: 'normal', fill: S.fill === 'none' ? '#111111' : S.fill, stroke: 'none', sw: 0, opacity: 1 });
    setTool('select');
  }
  async function insertImage() {
    const p = await pickFile([{ name: 'Imagem', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }]).catch(() => null);
    if (!p) return;
    try {
      const m = await invoke('studio_read_bytes', { path: p });
      const href = `data:${m.mime};base64,${m.data}`;
      const img = new Image(); img.src = href; await img.decode();
      const k = Math.min(1, (S.doc.w * 0.6) / img.naturalWidth, (S.doc.h * 0.6) / img.naturalHeight);
      const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
      add({ id: newId(), type: 'image', name: m.name, x: Math.round((S.doc.w - w) / 2), y: Math.round((S.doc.h - h) / 2), w, h, href, opacity: 1 });
    } catch (e) { toast(errMsg(e), true); }
  }

  // ---------- edição
  function remove() { if (!S.sel.size) return; commit(); S.doc.items = S.doc.items.filter((i) => !S.sel.has(i.id)); S.sel.clear(); render(); }
  function duplicate() {
    if (!S.sel.size) return; commit();
    const copies = selected().map((i) => ({ ...moveItem(JSON.parse(JSON.stringify(i)), 20, 20), id: newId() }));
    S.doc.items.push(...copies); S.sel = new Set(copies.map((c) => c.id)); render();
  }
  function nudge(dx, dy) { if (!S.sel.size) return; commit(); S.doc.items = S.doc.items.map((i) => (S.sel.has(i.id) && !i.locked ? moveItem(i, dx, dy) : i)); render(); }
  function order(dir) { // 1 = para frente, -1 = para trás, 2 = topo, -2 = fundo
    if (!S.sel.size) return; commit();
    const items = S.doc.items, sel = items.filter((i) => S.sel.has(i.id)), rest = items.filter((i) => !S.sel.has(i.id));
    if (dir === 2) S.doc.items = [...rest, ...sel];
    else if (dir === -2) S.doc.items = [...sel, ...rest];
    else {
      const arr = items.slice(), idx = arr.map((i, k) => (S.sel.has(i.id) ? k : -1)).filter((k) => k >= 0);
      for (const k of dir > 0 ? idx.reverse() : idx) { const j = k + dir; if (j < 0 || j >= arr.length || S.sel.has(arr[j].id)) continue; [arr[k], arr[j]] = [arr[j], arr[k]]; }
      S.doc.items = arr;
    }
    render();
  }
  function align(how) {
    const sel = selected(); if (!sel.length) return; commit();
    const ref = sel.length === 1 ? { x: 0, y: 0, w: S.doc.w, h: S.doc.h } : (() => { const bs = sel.map(bbox), x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y)); return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y }; })();
    S.doc.items = S.doc.items.map((i) => {
      if (!S.sel.has(i.id) || i.locked) return i;
      const b = bbox(i);
      const dx = how === 'l' ? ref.x - b.x : how === 'c' ? ref.x + ref.w / 2 - (b.x + b.w / 2) : how === 'r' ? ref.x + ref.w - (b.x + b.w) : 0;
      const dy = how === 't' ? ref.y - b.y : how === 'm' ? ref.y + ref.h / 2 - (b.y + b.h / 2) : how === 'b' ? ref.y + ref.h - (b.y + b.h) : 0;
      return moveItem(i, dx, dy);
    });
    render();
  }
  function setProp(k, v, { live = false } = {}) {
    if (!live) commit();
    S.doc.items = S.doc.items.map((i) => (S.sel.has(i.id) ? { ...i, [k]: v } : i));
    if (['fill', 'stroke', 'sw'].includes(k)) S[k] = v; // a próxima forma herda
    render();
  }
  function setBox(k, v) {
    const it = selected()[0]; if (!it || !Number.isFinite(v)) return;
    commit();
    const b = bbox(it); b[k] = k === 'w' || k === 'h' ? Math.max(1, v) : v;
    S.doc.items = S.doc.items.map((i) => (i.id === it.id ? fitItem(i, b) : i));
    render();
  }

  // ---------- painéis
  const field = (label, input) => el('label', { class: 'vt-field' }, el('span', { text: label }), input);
  const numIn = (value, on, extra = {}) => el('input', { type: 'number', value: Math.round(value * 10) / 10, step: '1', ...extra, onchange: (e) => on(parseFloat(e.target.value)) });
  function colorIn(label, value, on) {
    const none = value === 'none';
    const c = el('input', { type: 'color', value: none ? '#000000' : value.slice(0, 7), 'aria-label': label, disabled: none, oninput: (e) => on(e.target.value, true), onchange: (e) => on(e.target.value) });
    const chk = el('input', { type: 'checkbox', checked: none, onchange: (e) => on(e.target.checked ? 'none' : (c.value || '#000000')) });
    return field(label, el('div', { class: 'row', style: 'gap:6px' }, c, el('label', { class: 'vt-none' }, chk, el('span', { text: 'nenhum' }))));
  }
  function paintProps() {
    clear(props);
    const sel = selected();
    if (!sel.length) {
      props.append(el('h4', { text: 'Prancheta' }),
        el('div', { class: 'vt-grid2' }, field('Largura', numIn(S.doc.w, (v) => { if (v >= 1) { commit(); S.doc.w = Math.min(20000, v); render(); } }, { min: 1 })),
          field('Altura', numIn(S.doc.h, (v) => { if (v >= 1) { commit(); S.doc.h = Math.min(20000, v); render(); } }, { min: 1 }))),
        colorIn('Fundo', S.doc.bg, (v, live) => { if (!live) commit(); S.doc.bg = safeColor(v, '#ffffff'); render(); }),
        el('p', { class: 'muted vt-hint', text: 'Escolha uma ferramenta à esquerda. Shift mantém proporção/ângulo; espaço arrasta a tela; ⌘ + roda do mouse dá zoom.' }));
      return;
    }
    const it = sel[0], b = bbox(it);
    props.append(el('h4', { text: sel.length > 1 ? `${sel.length} objetos` : (it.name || TYPE_NAME[it.type]) }));
    if (sel.length === 1) props.append(el('div', { class: 'vt-grid2' },
      field('X', numIn(b.x, (v) => setBox('x', v))), field('Y', numIn(b.y, (v) => setBox('y', v))),
      field('L', numIn(b.w, (v) => setBox('w', v), { min: 1 })), field('A', numIn(b.h, (v) => setBox('h', v), { min: 1 }))));
    if (it.type !== 'image') {
      if (it.type !== 'line') props.append(colorIn('Preenchimento', it.fill || 'none', (v, live) => setProp('fill', v, { live })));
      props.append(colorIn('Contorno', it.stroke || 'none', (v, live) => setProp('stroke', v, { live })),
        field('Espessura do contorno', numIn(it.sw || 0, (v) => setProp('sw', Math.max(0, v || 0)), { min: 0 })));
    }
    props.append(field('Opacidade', el('input', { type: 'range', min: 0, max: 100, value: Math.round((it.opacity ?? 1) * 100), oninput: (e) => setProp('opacity', e.target.value / 100, { live: true }), onchange: (e) => setProp('opacity', e.target.value / 100) })));
    if (it.type === 'rect' && sel.length === 1) props.append(field('Cantos arredondados', numIn(it.rx || 0, (v) => setProp('rx', Math.max(0, v || 0)), { min: 0 })));
    if (it.type === 'path' && sel.length === 1) props.append(el('label', { class: 'vt-none' }, el('input', { type: 'checkbox', checked: !!it.smooth, onchange: (e) => setProp('smooth', e.target.checked) }), el('span', { text: 'Curva suave' })),
      el('label', { class: 'vt-none' }, el('input', { type: 'checkbox', checked: !!it.closed, onchange: (e) => setProp('closed', e.target.checked) }), el('span', { text: 'Fechado' })));
    if (it.type === 'text' && sel.length === 1) {
      props.append(field('Texto', el('input', { value: it.text, onchange: (e) => setProp('text', e.target.value.slice(0, 5000)) })),
        el('div', { class: 'vt-grid2' }, field('Tamanho', numIn(it.size, (v) => setProp('size', Math.max(1, v || 1)), { min: 1 })),
          field('Peso', el('select', { onchange: (e) => setProp('weight', e.target.value) }, el('option', { value: 'normal', text: 'Normal', selected: it.weight !== 'bold' }), el('option', { value: 'bold', text: 'Negrito', selected: it.weight === 'bold' })))),
        field('Fonte', el('select', { 'aria-label': 'Fonte', onchange: (e) => setProp('font', e.target.value) }, ...fontList(S.libFonts).map((f) => el('option', { value: f, text: f, selected: it.font === f, style: `font-family:"${f}"` })))));
    }
    const ab = (t, l, fn) => el('button', { class: 'ib', text: t, title: l, 'aria-label': l, onclick: fn });
    props.append(el('h4', { text: sel.length > 1 ? 'Alinhar entre si' : 'Alinhar na prancheta' }),
      el('div', { class: 'vt-row' }, ab('⇤', 'Alinhar à esquerda', () => align('l')), ab('↔', 'Centralizar na horizontal', () => align('c')), ab('⇥', 'Alinhar à direita', () => align('r')),
        ab('⤒', 'Alinhar no topo', () => align('t')), ab('↕', 'Centralizar na vertical', () => align('m')), ab('⤓', 'Alinhar embaixo', () => align('b'))),
      el('h4', { text: 'Organizar' }),
      el('div', { class: 'vt-row' }, ab('⇈', 'Trazer para o topo', () => order(2)), ab('↑', 'Trazer para frente', () => order(1)), ab('↓', 'Enviar para trás', () => order(-1)), ab('⇊', 'Enviar para o fundo', () => order(-2)),
        ab('⧉', 'Duplicar (⌘D)', duplicate), ab('🗑', 'Excluir (Delete)', remove)));
  }
  function paintLayers() {
    clear(layers).append(el('h4', { text: 'Camadas' }));
    if (!S.doc.items.length) { layers.append(el('div', { class: 'muted vt-hint', text: 'Nada desenhado ainda.' })); return; }
    const list = el('ul', { class: 'vt-layer-list', role: 'listbox', 'aria-label': 'Camadas' });
    for (const it of [...S.doc.items].reverse()) {
      list.append(el('li', { class: S.sel.has(it.id) ? 'on' : '', role: 'option', 'aria-selected': String(S.sel.has(it.id)), onclick: (e) => { if (e.shiftKey) { S.sel.has(it.id) ? S.sel.delete(it.id) : S.sel.add(it.id); } else S.sel = new Set([it.id]); render(); } },
        el('span', { class: 'nm', text: it.name || TYPE_NAME[it.type], ondblclick: async () => { const n = await ask('Nome da camada', { value: it.name || TYPE_NAME[it.type] }); if (n != null) { commit(); it.name = n.slice(0, 80); render(); } } }),
        el('button', { class: 'ib', text: it.hidden ? '◌' : '◉', title: it.hidden ? 'Mostrar' : 'Ocultar', 'aria-label': `${it.hidden ? 'Mostrar' : 'Ocultar'} ${it.name || TYPE_NAME[it.type]}`, onclick: (e) => { e.stopPropagation(); commit(); it.hidden = !it.hidden; render(); } }),
        el('button', { class: 'ib', text: it.locked ? '🔒' : '🔓', title: it.locked ? 'Destravar' : 'Travar', 'aria-label': `${it.locked ? 'Destravar' : 'Travar'} ${it.name || TYPE_NAME[it.type]}`, onclick: (e) => { e.stopPropagation(); commit(); it.locked = !it.locked; if (it.locked) S.sel.delete(it.id); render(); } })));
    }
    layers.append(list);
  }

  // ---------- zoom
  function setZoom(z, cx, cy) {
    const old = S.zoom; S.zoom = Math.min(8, Math.max(0.05, z));
    const r = desk.getBoundingClientRect(), px = cx ?? r.width / 2, py = cy ?? r.height / 2;
    const ax = (desk.scrollLeft + px) / old, ay = (desk.scrollTop + py) / old;
    render();
    desk.scrollLeft = ax * S.zoom - px; desk.scrollTop = ay * S.zoom - py;
  }
  function fit() {
    const r = desk.getBoundingClientRect();
    S.zoom = Math.max(0.05, Math.min((r.width - 80) / S.doc.w, (r.height - 80) / S.doc.h, 2));
    render();
  }

  // ---------- arquivo
  async function confirmDiscard() { return !S.dirty || confirmBox(`Descartar as alterações em “${name()}”?`, { ok: 'Descartar', danger: true }); }
  function load(doc, path) { S.doc = doc; S.path = path; S.dirty = false; S.undo = []; S.redo = []; S.sel.clear(); title(); requestAnimationFrame(fit); render(); }
  async function newFile(w, h) { if (!(await confirmDiscard())) return; load(newDoc(w, h), null); }
  async function open(path) {
    if (!path) {
      if (!(await confirmDiscard())) return;
      path = await pickFile([{ name: 'SVG', extensions: ['svg'] }]).catch(() => null);
      if (!path) return;
    }
    try {
      const text = await invoke('fs_read_text', { path, maxBytes: 20 * 1024 * 1024 });
      const doc = modelFromSvgText(text) || importSvg(text);
      load(doc, path);
    } catch (e) { toast(errMsg(e), true); }
  }
  async function save(as = false) {
    let path = S.path;
    if (!path || as) {
      path = await pickSave(name(), [{ name: 'SVG', extensions: ['svg'] }]).catch(() => null);
      if (!path) return false;
      if (!/\.svg$/i.test(path)) path += '.svg';
    }
    try {
      await invoke('fs_write_text', { path, content: toSvg(S.doc) });
      S.path = path; S.dirty = false; title(); toast(`Salvo: ${name()}`); return true;
    } catch (e) { toast(errMsg(e), true); return false; }
  }
  async function exportPng() {
    let path = await pickSave(name().replace(/\.svg$/i, '') + '.png', [{ name: 'PNG', extensions: ['png'] }]).catch(() => null);
    if (!path) return;
    if (!/\.png$/i.test(path)) path += '.png';
    try {
      const data = await renderPng(S.doc, 1);
      await invoke('studio_write_bytes', { path, data });
      toast(`PNG exportado: ${path.split('/').pop()}`);
    } catch (e) { toast('Não foi possível exportar o PNG: ' + errMsg(e), true); }
  }

  /** SVG de outro programa → modelo: só formas conhecidas; o resto é contado e avisado. */
  function importSvg(text) {
    const xml = new DOMParser().parseFromString(text, 'image/svg+xml');
    const root = xml.documentElement;
    if (root.nodeName !== 'svg' || xml.querySelector('parsererror')) throw new Error('Arquivo SVG inválido.');
    const vb = (root.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
    const w = vb.length === 4 && vb[2] > 0 ? vb[2] : parseFloat(root.getAttribute('width')) || 1080;
    const h = vb.length === 4 && vb[3] > 0 ? vb[3] : parseFloat(root.getAttribute('height')) || 1080;
    const doc = newDoc(Math.round(w), Math.round(h)); doc.bg = 'none';
    const ox = vb.length === 4 ? vb[0] : 0, oy = vb.length === 4 ? vb[1] : 0;
    // medidor fora da tela para caixas de traçados
    const meter = svgEl('svg', { width: 0, height: 0, style: 'position:absolute;left:-99999px' }); document.body.append(meter);
    let skipped = 0;
    const paint = (n) => {
      const g = (k) => n.getAttribute(k) ?? n.style?.getPropertyValue(k) ?? '';
      const hex = (c, d) => { if (!c) return d; if (c === 'none') return 'none'; const cv = document.createElement('canvas').getContext('2d'); cv.fillStyle = '#000'; cv.fillStyle = c; return safeColor(cv.fillStyle, d); };
      return { fill: hex(g('fill'), '#000000'), stroke: hex(g('stroke'), 'none'), sw: parseFloat(g('stroke-width')) || (g('stroke') && g('stroke') !== 'none' ? 1 : 0), opacity: Math.min(1, parseFloat(g('opacity')) || 1) };
    };
    const walk = (node) => {
      for (const n of node.children) {
        const t = n.localName, f = (k) => parseFloat(n.getAttribute(k)) || 0;
        if (n.getAttribute('transform') && t !== 'g') { skipped++; continue; }
        const base = { id: newId(), ...paint(n) };
        if (t === 'g') { if (n.getAttribute('transform')) skipped++; else walk(n); }
        else if (t === 'rect') doc.items.push({ ...base, type: 'rect', x: f('x') - ox, y: f('y') - oy, w: f('width'), h: f('height'), rx: f('rx') });
        else if (t === 'circle') doc.items.push({ ...base, type: 'ellipse', x: f('cx') - f('r') - ox, y: f('cy') - f('r') - oy, w: 2 * f('r'), h: 2 * f('r') });
        else if (t === 'ellipse') doc.items.push({ ...base, type: 'ellipse', x: f('cx') - f('rx') - ox, y: f('cy') - f('ry') - oy, w: 2 * f('rx'), h: 2 * f('ry') });
        else if (t === 'line') doc.items.push({ ...base, type: 'line', x1: f('x1') - ox, y1: f('y1') - oy, x2: f('x2') - ox, y2: f('y2') - oy });
        else if (t === 'polyline' || t === 'polygon') {
          const nums = (n.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number);
          const pts = []; for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i] - ox, nums[i + 1] - oy]);
          if (pts.length > 1) doc.items.push({ ...base, type: 'path', pts, closed: t === 'polygon', smooth: false, fill: t === 'polyline' ? 'none' : base.fill });
        } else if (t === 'path') {
          const d = safeD(n.getAttribute('d') || '');
          if (!d) { skipped++; continue; }
          const pe = svgEl('path', { d }); meter.append(pe);
          let b; try { b = pe.getBBox(); } catch { b = null; }
          pe.remove();
          if (!b || (!b.width && !b.height)) { skipped++; continue; }
          doc.items.push({ ...base, type: 'shape', d, ox: b.x, oy: b.y, ow: b.width || 1, oh: b.height || 1, x: b.x - ox, y: b.y - oy, w: b.width || 1, h: b.height || 1, evenodd: n.getAttribute('fill-rule') === 'evenodd' });
        } else if (t === 'text') {
          const size = f('font-size') || 16;
          doc.items.push({ ...base, type: 'text', x: f('x') - ox, y: f('y') - oy - size * 0.8, w: 10, h: size, text: n.textContent.trim().slice(0, 5000), size, font: 'Helvetica', weight: /bold|[6-9]00/.test(n.getAttribute('font-weight') || '') ? 'bold' : 'normal', stroke: 'none' });
        } else if (!['defs', 'title', 'desc', 'metadata', 'style'].includes(t)) skipped++;
      }
    };
    walk(root);
    meter.remove();
    if (skipped) toast(`${skipped} elemento(s) do SVG não foram importados (transformações, gradientes, máscaras ou imagens externas).`, true);
    return sanitizeDoc(doc);
  }

  // ---------- barra superior e eventos
  const tb = (text, label, fn) => el('button', { class: 'btn', text, title: label, 'aria-label': label, onclick: fn });
  const presetSel = el('select', { 'aria-label': 'Novo com tamanho', onchange: (e) => { const p = PRESETS[+e.target.value]; e.target.selectedIndex = 0; if (p) newFile(p[1], p[2]); } },
    el('option', { value: '', text: 'Novo…' }), ...PRESETS.map((p, i) => el('option', { value: String(i), text: p[0] })));
  const top = el('div', { class: 'vt-top' }, presetSel, tb('Abrir', 'Abrir SVG', () => open()), tb('Salvar', 'Salvar (⌘S)', () => save()), tb('Salvar como', 'Salvar como…', () => save(true)), tb('Exportar PNG', 'Exportar PNG', exportPng),
    el('div', { class: 'grow' }), tb('↶', 'Desfazer (⌘Z)', undo), tb('↷', 'Refazer (⇧⌘Z)', redo),
    tb('−', 'Diminuir zoom', () => setZoom(S.zoom / 1.25)), zoomLbl, tb('+', 'Aumentar zoom', () => setZoom(S.zoom * 1.25)), tb('Ajustar', 'Ajustar à janela (⌘0)', fit));
  for (const [id, label] of TOOLS) toolbar.append(el('button', { class: 'ib', 'data-tool': id, title: label, 'aria-label': label, onclick: () => setTool(id) }, icon(ICON[id])));

  art.addEventListener('pointerdown', onDown);
  art.addEventListener('pointermove', onMove);
  art.addEventListener('pointerup', onUp);
  art.addEventListener('dblclick', () => { if (S.draft?.kind === 'pen') { S.draft.pts.pop(); finishPen(); } else if (S.tool === 'select') { const it = selected()[0]; if (it?.type === 'text') ask('Texto', { value: it.text }).then((t) => { if (t != null) setProp('text', t.slice(0, 5000)); }); } });
  desk.addEventListener('pointerdown', (e) => { if (e.target === desk || e.target === stage) { S.sel.clear(); render(); } });
  desk.addEventListener('wheel', (e) => { if (e.metaKey || e.ctrlKey) { e.preventDefault(); const r = desk.getBoundingClientRect(); setZoom(S.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX - r.left, e.clientY - r.top); } }, { passive: false });
  desk.addEventListener('keydown', (e) => {
    if (e.target.closest('input, select, textarea')) return;
    const k = e.key.toLowerCase(), mod = e.metaKey || e.ctrlKey;
    if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && k === 's') { e.preventDefault(); save(e.shiftKey); }
    else if (mod && k === 'd') { e.preventDefault(); duplicate(); }
    else if (mod && k === 'a') { e.preventDefault(); S.sel = new Set(S.doc.items.filter((i) => !i.locked && !i.hidden).map((i) => i.id)); render(); }
    else if (mod && k === 'c') { if (S.sel.size) S.clip = JSON.stringify(selected()); }
    else if (mod && k === 'x') { if (S.sel.size) { S.clip = JSON.stringify(selected()); remove(); } }
    else if (mod && k === 'v') { if (S.clip) { commit(); const c = JSON.parse(S.clip).map((i) => ({ ...moveItem(i, 20, 20), id: newId() })); S.doc.items.push(...c); S.sel = new Set(c.map((i) => i.id)); S.clip = JSON.stringify(c); render(); } }
    else if (mod && k === '0') { e.preventDefault(); fit(); }
    else if (mod && (k === '=' || k === '+')) { e.preventDefault(); setZoom(S.zoom * 1.25); }
    else if (mod && k === '-') { e.preventDefault(); setZoom(S.zoom / 1.25); }
    else if (k === 'delete' || k === 'backspace') { e.preventDefault(); remove(); }
    else if (k === 'escape') { if (S.draft?.kind === 'pen') finishPen(); else { S.draft = null; S.sel.clear(); render(); } }
    else if (k === 'enter' && S.draft?.kind === 'pen') finishPen();
    else if (k.startsWith('arrow')) { e.preventDefault(); const s = e.shiftKey ? 10 : 1; nudge(k === 'arrowleft' ? -s : k === 'arrowright' ? s : 0, k === 'arrowup' ? -s : k === 'arrowdown' ? s : 0); }
    else if (k === ' ') { e.preventDefault(); S.space = true; desk.dataset.tool = 'hand'; }
    else if (!mod) { const t = TOOLS.find((x) => x[2] === k); if (t) setTool(t[0]); }
  });
  desk.addEventListener('keyup', (e) => { if (e.key === ' ') { S.space = false; desk.dataset.tool = S.tool; } });

  root.append(el('div', { class: 'vt' }, top, el('div', { class: 'vt-main' }, toolbar, desk, el('aside', { class: 'vt-side' }, props, layers)), el('div', { class: 'vt-status' }, status)));
  setTool('select');
  load(newDoc(), null);
  if (opts.path) open(opts.path);

  return { open, save, isDirty: () => S.dirty, getDoc: () => S.doc, setTool, render, art, fit };
}

/** Desenha o documento num canvas e devolve o PNG em base64 (sem o prefixo data:). */
export async function renderPng(doc, scale = 1) {
  // SVG como imagem não enxerga as fontes do documento: as do Fonte vão embutidas
  const fontCss = await embeddedCss(usedFonts(doc)).catch(() => '');
  const svg = toSvg(doc, { meta: false, fontCss });
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  const c = document.createElement('canvas');
  c.width = Math.round(doc.w * scale); c.height = Math.round(doc.h * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/png').split(',')[1];
}
