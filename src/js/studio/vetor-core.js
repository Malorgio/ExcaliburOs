// Estúdio › Vetor: modelo do desenho e conversão para SVG. Funções puras (testadas com node --test).
// Modelo: { w, h, bg, items: [Item] }, coordenadas em px da prancheta.
// Item: { id, type: 'rect'|'ellipse'|'line'|'path'|'text'|'image', name, hidden, locked,
//         x, y, w, h (rect/ellipse/text/image) | x1, y1, x2, y2 (line) | pts: [[x,y]…], closed, smooth (path),
//         fill, stroke, sw, opacity, rx, text, size, font, weight, href (image: data:image/…),
//         shape: d (traçado SVG importado) + ox, oy, ow, oh (caixa original) e x, y, w, h (caixa atual) }

export const PRESETS = [
  ['Quadrado 1080 × 1080', 1080, 1080], ['Paisagem 1920 × 1080', 1920, 1080], ['Retrato 1080 × 1350', 1080, 1350],
  ['Story 1080 × 1920', 1080, 1920], ['A4 (210 × 297 mm)', 794, 1123], ['Ícone 512 × 512', 512, 512],
];
export const TYPE_NAME = { rect: 'Retângulo', ellipse: 'Elipse', line: 'Linha', path: 'Traçado', text: 'Texto', image: 'Imagem', shape: 'Forma' };
/** `d` de traçado SVG aceito: só comandos e números (nada de url(), script etc.). */
export const safeD = (d) => (typeof d === 'string' && d.length <= 500000 && /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]*$/.test(d) ? d : '');

let seq = 0;
export const newId = () => 'v' + Date.now().toString(36) + (seq++).toString(36);
export const newDoc = (w = 1080, h = 1080) => ({ w, h, bg: '#ffffff', items: [] });

/** Cor aceita no arquivo: #rgb, #rrggbb, #rrggbbaa ou "none". Qualquer outra coisa vira o padrão. */
export function safeColor(c, fallback = 'none') {
  if (c === 'none') return 'none';
  return typeof c === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c) ? c.toLowerCase() : fallback;
}
const num = (n, d = 0) => (Number.isFinite(+n) ? +n : d);
const r2 = (n) => Math.round(num(n) * 100) / 100;
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Caixa {x, y, w, h} de qualquer item. */
export function bbox(it) {
  if (it.type === 'line') return { x: Math.min(it.x1, it.x2), y: Math.min(it.y1, it.y2), w: Math.abs(it.x2 - it.x1), h: Math.abs(it.y2 - it.y1) };
  if (it.type === 'path') {
    if (!it.pts?.length) return { x: 0, y: 0, w: 0, h: 0 };
    const xs = it.pts.map((p) => p[0]), ys = it.pts.map((p) => p[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  return { x: it.x, y: it.y, w: it.w, h: it.h };
}

/** Move um item (devolve cópia). */
export function moveItem(it, dx, dy) {
  const o = { ...it };
  if (it.type === 'line') Object.assign(o, { x1: it.x1 + dx, y1: it.y1 + dy, x2: it.x2 + dx, y2: it.y2 + dy });
  else if (it.type === 'path') o.pts = it.pts.map(([x, y]) => [x + dx, y + dy]);
  else Object.assign(o, { x: it.x + dx, y: it.y + dy });
  return o;
}

/** Leva um item da caixa atual para a caixa `to` (escala proporcional por eixo). */
export function fitItem(it, to) {
  const b = bbox(it);
  const sx = b.w ? to.w / b.w : 1, sy = b.h ? to.h / b.h : 1;
  const map = (x, y) => [to.x + (x - b.x) * sx, to.y + (y - b.y) * sy];
  const o = { ...it };
  if (it.type === 'line') { [o.x1, o.y1] = map(it.x1, it.y1); [o.x2, o.y2] = map(it.x2, it.y2); } else if (it.type === 'path') o.pts = it.pts.map(([x, y]) => map(x, y));
  else Object.assign(o, { x: to.x, y: to.y, w: Math.max(1, to.w), h: Math.max(1, to.h) });
  return o;
}

/** Caixa normalizada a partir de dois pontos (arrastar em qualquer direção). */
export const boxFrom = (a, b) => ({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) });

/** Simplifica um traço à mão livre (Ramer–Douglas–Peucker). */
export function simplify(pts, tol = 1.5) {
  if (pts.length < 3) return pts.slice();
  const dist = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
    if (!L) return Math.hypot(p[0] - a[0], p[1] - a[1]);
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  };
  let idx = 0, max = 0;
  for (let i = 1; i < pts.length - 1; i++) { const d = dist(pts[i], pts[0], pts[pts.length - 1]); if (d > max) { max = d; idx = i; } }
  if (max <= tol) return [pts[0], pts[pts.length - 1]];
  return [...simplify(pts.slice(0, idx + 1), tol).slice(0, -1), ...simplify(pts.slice(idx), tol)];
}

/** Atributo `d` de um traçado: retas, ou curva suave (Catmull-Rom → Bézier) passando pelos pontos. */
export function pathD(pts, closed = false, smooth = false) {
  if (!pts?.length) return '';
  const P = (p) => `${r2(p[0])} ${r2(p[1])}`;
  if (!smooth || pts.length < 3) return 'M' + pts.map(P).join(' L') + (closed ? ' Z' : '');
  const n = pts.length, at = (i) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  let d = 'M' + P(pts[0]);
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${P(c1)} ${P(c2)} ${P(p2)}`;
  }
  return d + (closed ? ' Z' : '');
}

const FONTS = ['Helvetica', 'Arial', 'Georgia', 'Times New Roman', 'Courier New', 'Verdana', 'Garamond'];
/** Fontes do seletor: as do sistema + as famílias baixadas no Fonte (nomes válidos, sem repetir). */
export const fontList = (extra = []) => [...new Set([...FONTS, ...extra.filter((f) => /^[\w \-]{1,40}$/.test(f))])];
const safeFont = (f) => (typeof f === 'string' && /^[\w \-]{1,40}$/.test(f) ? f : 'Helvetica');

/** Atributos SVG (nome → valor) de um item, já validados. */
export function svgAttrs(it) {
  const a = { 'data-name': it.name || TYPE_NAME[it.type] || '' };
  const paint = () => {
    a.fill = it.type === 'line' ? 'none' : safeColor(it.fill, 'none');
    a.stroke = safeColor(it.stroke, 'none');
    a['stroke-width'] = r2(Math.max(0, num(it.sw, 0)));
    if (num(it.opacity, 1) < 1) a.opacity = r2(Math.max(0, num(it.opacity, 1)));
    a['stroke-linecap'] = 'round'; a['stroke-linejoin'] = 'round';
  };
  switch (it.type) {
    case 'rect': Object.assign(a, { x: r2(it.x), y: r2(it.y), width: r2(it.w), height: r2(it.h) }); if (num(it.rx) > 0) a.rx = r2(it.rx); paint(); return ['rect', a];
    case 'ellipse': Object.assign(a, { cx: r2(it.x + it.w / 2), cy: r2(it.y + it.h / 2), rx: r2(it.w / 2), ry: r2(it.h / 2) }); paint(); return ['ellipse', a];
    case 'line': Object.assign(a, { x1: r2(it.x1), y1: r2(it.y1), x2: r2(it.x2), y2: r2(it.y2) }); paint(); return ['line', a];
    case 'path': a.d = pathD(it.pts, it.closed, it.smooth); paint(); return ['path', a];
    case 'text':
      Object.assign(a, { x: r2(it.x), y: r2(it.y + num(it.size, 48) * 0.8), 'font-family': safeFont(it.font), 'font-size': r2(num(it.size, 48)), 'font-weight': it.weight === 'bold' ? 'bold' : 'normal' });
      paint(); a.fill = safeColor(it.fill, '#111111');
      return ['text', a];
    case 'shape': {
      const sx = it.ow ? it.w / it.ow : 1, sy = it.oh ? it.h / it.oh : 1;
      Object.assign(a, { d: safeD(it.d), transform: `translate(${r2(it.x - it.ox * sx)} ${r2(it.y - it.oy * sy)}) scale(${Math.round(sx * 1e5) / 1e5} ${Math.round(sy * 1e5) / 1e5})`, 'vector-effect': 'non-scaling-stroke' });
      paint(); if (it.evenodd) a['fill-rule'] = 'evenodd';
      return ['path', a];
    }
    case 'image':
      Object.assign(a, { x: r2(it.x), y: r2(it.y), width: r2(it.w), height: r2(it.h), preserveAspectRatio: 'none', href: /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(it.href || '') ? it.href : '' });
      if (num(it.opacity, 1) < 1) a.opacity = r2(it.opacity);
      return ['image', a];
    default: return null;
  }
}

/** Documento → texto SVG. O modelo vai junto em <metadata> para reabrir com tudo editável. */
export function toSvg(doc, { meta = true, fontCss = '' } = {}) {
  const w = r2(doc.w), h = r2(doc.h);
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`];
  // CSS de @font-face gerado por nós (fonts-load.js: nomes da biblioteca + base64); `<` nunca aparece nele
  if (fontCss && !fontCss.includes('<')) out.push(`<defs><style>${fontCss}</style></defs>`);
  if (meta) out.push(`<metadata id="excalibur-vetor">${esc(JSON.stringify({ v: 1, ...doc }))}</metadata>`);
  if (safeColor(doc.bg) !== 'none') out.push(`<rect width="100%" height="100%" fill="${safeColor(doc.bg)}"/>`);
  for (const it of doc.items) {
    if (it.hidden) continue;
    const s = svgAttrs(it);
    if (!s) continue;
    const attrs = Object.entries(s[1]).map(([k, v]) => `${k}="${esc(v)}"`).join(' ');
    out.push(s[0] === 'text' ? `<text ${attrs}>${esc(it.text || '')}</text>` : `<${s[0]} ${attrs}/>`);
  }
  out.push('</svg>');
  return out.join('\n');
}

/** Famílias de fonte usadas nos textos visíveis. */
export const usedFonts = (doc) => [...new Set(doc.items.filter((it) => it.type === 'text' && !it.hidden).map((it) => safeFont(it.font)))];

/** Lê o modelo gravado por `toSvg` (metadata); null se o SVG não veio do Vetor. */
export function modelFromSvgText(text) {
  const m = /<metadata id="excalibur-vetor">([\s\S]*?)<\/metadata>/.exec(text);
  if (!m) return null;
  const raw = m[1].replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
  try { return sanitizeDoc(JSON.parse(raw)); } catch { return null; }
}

/** Valida um modelo vindo de arquivo: só campos e tipos conhecidos. */
export function sanitizeDoc(d) {
  const doc = newDoc(Math.min(20000, Math.max(1, num(d?.w, 1080))), Math.min(20000, Math.max(1, num(d?.h, 1080))));
  doc.bg = safeColor(d?.bg, '#ffffff');
  for (const it of (Array.isArray(d?.items) ? d.items : []).slice(0, 20000)) {
    if (!TYPE_NAME[it?.type]) continue;
    const o = { id: newId(), type: it.type, name: String(it.name || '').slice(0, 80), hidden: !!it.hidden, locked: !!it.locked,
      fill: safeColor(it.fill), stroke: safeColor(it.stroke), sw: num(it.sw), opacity: Math.min(1, Math.max(0, num(it.opacity, 1))) };
    if (it.type === 'line') Object.assign(o, { x1: num(it.x1), y1: num(it.y1), x2: num(it.x2), y2: num(it.y2) });
    else if (it.type === 'path') Object.assign(o, { pts: (Array.isArray(it.pts) ? it.pts : []).slice(0, 50000).map((p) => [num(p?.[0]), num(p?.[1])]), closed: !!it.closed, smooth: !!it.smooth });
    else Object.assign(o, { x: num(it.x), y: num(it.y), w: Math.max(0, num(it.w)), h: Math.max(0, num(it.h)) });
    if (it.type === 'rect') o.rx = Math.max(0, num(it.rx));
    if (it.type === 'text') Object.assign(o, { text: String(it.text || '').slice(0, 5000), size: Math.max(1, num(it.size, 48)), font: safeFont(it.font), weight: it.weight === 'bold' ? 'bold' : 'normal' });
    if (it.type === 'shape') Object.assign(o, { d: safeD(it.d), ox: num(it.ox), oy: num(it.oy), ow: num(it.ow), oh: num(it.oh), evenodd: !!it.evenodd });
    if (it.type === 'image') o.href = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(it.href || '') ? it.href : '';
    doc.items.push(o);
  }
  return doc;
}
