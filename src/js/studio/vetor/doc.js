// Documento do Vetor: camadas, grupos, caminhos, textos e imagens. Pontos (pt), y para baixo. Puro, sem DOM.
// `subs` nunca é mudado no lugar depois de gravado no histórico: quem edita põe uma lista nova.
import * as C from '../caminho.js';
import { aplicarEfeitos } from './efeitos.js';
import { viva, visual } from './visual.js';
import * as MA from './malha.js';
import { familiaCss } from '../foto/opentype.js';
let N = 1; export const novoId = () => 'o' + (N++).toString(36) + Math.random().toString(36).slice(2, 6);
export const CORES = ['#4f80ff', '#ff4f4f', '#4fff4f', '#4f4fff', '#ffff4f', '#ff4fff', '#4fffff', '#808080'];
export const AP = { fill: '#ffffff', stroke: '#000000', sw: 1, cap: 'butt', join: 'miter', mit: 10, dash: [], al: 'c' };
export const TXT = { t: '', fonte: 'Helvetica Neue', peso: '400', it: false, tam: 12, ent: null, trk: 0, eh: 100, ev: 100, base: 0, al: 'left', sub: false, tac: false };
export const camada = (n, o = {}) => ({ id: novoId(), tipo: 'camada', nome: `Camada ${n}`, cor: CORES[(n - 1) % CORES.length], vis: true, trava: false, aberto: true, filhos: [], ...o });
export const obj = (o) => ({ id: novoId(), nome: '', vis: true, trava: false, op: 1, modo: 'normal', ef: [], ...o });
export const novoDoc = ({ w = 595.28, h = 841.89, nome = 'Sem título-1', pranchas = 1, unid = 'pt' } = {}) => { const c = camada(1); return { nome, unid, pr: Array.from({ length: pranchas }, (_, i) => ({ id: novoId(), nome: `Prancheta ${i + 1}`, x: i * (w + 20), y: 0, w, h })), pa: 0, camadas: [c], ca: c.id, sel: [], guias: [], am: null, sv: [] }; };

// ---------- árvore
export function* todos(l) { for (const o of l) { yield o; if (o.filhos) yield* todos(o.filhos); } }
export function achar(d, id, l = d.camadas, pai = null) { for (let i = 0; i < l.length; i++) { const o = l[i]; if (o.id === id) return { o, l, i, pai }; if (o.filhos) { const r = achar(d, id, o.filhos, o); if (r) return r; } } return null; }
export const camadaDe = (d, id) => d.camadas.find((c) => c.id === id || achar(d, id, c.filhos)) || null;
export const ativa = (d) => achar(d, d.ca)?.o || d.camadas[d.camadas.length - 1];
/** Objetos selecionados, de baixo para cima, sem filhos de grupos já selecionados. */
export function selecionados(d) { const s = new Set(d.sel), o = [], an = (l) => l.forEach((x) => { if (s.has(x.id) && x.tipo !== 'camada') o.push(x); else if (x.filhos) an(x.filhos); }); an(d.camadas); return o; }
export const editavel = (d, o) => { let r = achar(d, o.id); while (r) { if (r.o.trava || !r.o.vis) return false; r = r.pai && achar(d, r.pai.id); } return true; };
export function remover(d, ids) { const s = new Set(ids), an = (l) => l.filter((o) => !s.has(o.id) || o.tipo === 'camada').map((o) => { if (o.filhos) o.filhos = an(o.filhos); return o; }).filter((o) => o.tipo !== 'grupo' || o.filhos.length); d.camadas = an(d.camadas); d.sel = d.sel.filter((i) => !s.has(i)); }
const clonaO = (o) => ({ ...o, ...(o.filhos ? { filhos: o.filhos.map(clonaO) } : {}) });
export const clonar = (d) => ({ ...d, pr: d.pr.map((p) => ({ ...p })), camadas: d.camadas.map(clonaO), sel: [...d.sel], guias: d.guias.map((g) => ({ ...g })), sv: [...d.sv] });
export function duplicar(o) { const c = clonaO(o); for (const x of todos([c])) x.id = novoId(); return c; }

// ---------- geometria
let vf = 0; /** Fontes novas no documento: as medidas em cache não valem mais. */ export const fontesMudaram = () => { vf++; };
const med = { g: null }; const ctx = () => (med.g = med.g || document.createElement('canvas').getContext('2d'));
/** Fonte do canvas; com recursos OpenType fora do padrão (o.ot), a variante registrada quando pronta (foto/opentype.js). */
export const css = (o) => `${o.it ? 'italic ' : ''}${o.peso} ${o.tam}px ${o.ot ? `"${familiaCss(o)}", ` : ''}"${o.fonte}", sans-serif`;
export const ent = (o) => o.ent || o.tam * 1.2;
const larg = (o, s) => (ctx().measureText(s).width * o.eh) / 100 + ([...s].length * o.trk * o.tam) / 1000;
/** Texto vertical: cada caractere é uma "linha"; as colunas vão da direita para a esquerda. */
function colunas(o, r, e) { const st = o.tam * (1 + o.trk / 1000), N = o.larg ? Math.max(1, Math.floor((o.alt || 1e9) / st)) : Infinity; let c = 0; for (const par of o.t.split('\n')) { const l = [...par]; for (let i = 0; i < Math.max(1, l.length); i += N) { const q = l.slice(i, i + N), H = q.length * st, y0 = o.larg ? o.tam * 0.85 + (o.al === 'center' ? (o.alt - H) / 2 : o.al === 'right' ? o.alt - H : 0) : (o.al === 'center' ? -H / 2 : o.al === 'right' ? -H : 0) + o.tam * 0.85; q.forEach((t, j) => { const w = larg(o, t); r.push({ t, w, just: 0, x: (o.larg ? o.larg - e / 2 : 0) - c * e - w / 2, y: y0 + j * st }); }); c++; } } if (!r.length) r.push({ t: '', w: 1, just: 0, x: 0, y: 0 }); }
/** Linhas do texto: [{ t, x, y, w }], com quebra automática no texto de área. */
const oculto = (o, k, v) => Object.defineProperty(o, k, { value: v, writable: true, configurable: true, enumerable: false });
/** Texto de área com quebra de texto ou encadeado: preenche cada linha nos trechos livres e devolve o que não coube. */
function fluxo(o, T) {
  const r = [], e = ent(o), L = o.larg, q = o._q || [], lim = o.prox || o.ant ? o.alt || Infinity : Infinity; let y = o.tam * 0.8;
  const livres = (y) => { let f = [[0, L]]; for (const b of q) if (y + o.tam * 0.25 > b.y && y - o.tam * 0.8 < b.y + b.h) f = f.flatMap(([a, z]) => [[a, Math.min(z, b.x)], [Math.max(a, b.x + b.w), z]].filter(([u, v]) => v - u > 0.5)); return f; };
  const pars = T.split('\n');
  for (let pi = 0; pi < pars.length; pi++) {
    const pal = pars[pi].split(/(?<=\s)/); let k = 0;
    if (!pars[pi]) { if (y > lim) return { r, resto: pars.slice(pi).join('\n') }; r.push({ t: '', w: 0, y, x: 0, just: 0 }); y += e; continue; }
    while (k < pal.length) {
      if (y > lim || y > 1e6) return { r, resto: [pal.slice(k).join(''), ...pars.slice(pi + 1)].join('\n') };
      const fs = livres(y);
      for (const [a, z] of fs) {
        const W = z - a; let at = '';
        while (k < pal.length) { const n = at + pal[k]; if (at && larg(o, n.trimEnd()) > W) break; if (!at && fs.length > 1 && larg(o, pal[k].trimEnd()) > W) break; at = n; k++; }
        if (!at) continue; const w = larg(o, at.trimEnd()), j = o.al === 'justify' && k < pal.length;
        r.push({ t: j ? at.trimEnd() : at, w, y, x: a + (o.al === 'center' ? (W - w) / 2 : o.al === 'right' ? W - w : 0), just: j ? (W - w) / Math.max(1, at.trimEnd().split(' ').length - 1) : 0 });
        if (k >= pal.length) break;
      }
      y += e;
    }
  }
  return { r, resto: '' };
}
/** Prepara quebras de texto e encadeamentos antes de desenhar ou exportar. */
export function fluir(d) {
  const l = [...todos(d.camadas)], por = new Map(l.map((o) => [o.id, o])), areas = l.filter((o) => o.tipo === 'texto' && o.larg && !o.vert && !o.cam), qs = l.filter((o) => o.quebra && o.vis !== false);
  for (const t of areas) {
    const i = l.indexOf(t), inv = C.inversa(t.m), q = [];
    for (const w of qs) { if (l.indexOf(w) < i || w === t) continue; const b = caixa(w), m = w.quebra.d || 0, p = [[b.x - m, b.y - m], [b.x + b.w + m, b.y - m], [b.x - m, b.y + b.h + m], [b.x + b.w + m, b.y + b.h + m]].map((z) => C.aplicar(inv, ...z)), X = p.map((z) => z[0]), Y = p.map((z) => z[1]); q.push({ x: Math.min(...X), y: Math.min(...Y), w: Math.max(...X) - Math.min(...X), h: Math.max(...Y) - Math.min(...Y), inv: !!w.quebra.inv }); }
    oculto(t, '_q', q.filter((b) => !b.inv)); if (t.ant && !por.has(t.ant)) delete t.ant; if (t.prox && !por.has(t.prox)) delete t.prox;
  }
  for (const h of areas.filter((o) => o.prox && !o.ant)) { let o = h, T = h.t; const vistos = new Set(); while (o && !vistos.has(o)) { vistos.add(o); oculto(o, '_t', T); linhas(o); T = o._resto; o = o.prox && por.get(o.prox); } }
}
/** Alinhamento de margem óptica: quanto a pontuação do início e do fim da linha fica para fora da margem (largura inteira de aspas, hífens, pontos e vírgulas). */
export const PEND = /["'“”‘’«»„‚\-–—.,:;]/;
export function margemOptica(o, t) { const a = t[0], b = t[t.length - 1]; return [a && PEND.test(a) ? larg(o, a) : 0, t.length > 1 && b && PEND.test(b) ? larg(o, b) : 0]; }
/** Paradas de tabulação do texto (o.tabs = [{ x, al }]) e, depois da última, uma a cada meia polegada. */
export function proximaTab(tabs, x) { const l = (tabs || []).filter((q) => q.x > x + 0.01).sort((a, b) => a.x - b.x); if (l.length) return l[0]; const u = Math.max(0, ...(tabs || []).map((q) => q.x)), d = 36; return { x: u + d * Math.max(1, Math.ceil((x - u + 0.01) / d)), al: 'left' }; }
/** Linha com tabulações: um pedaço por trecho, cada um no x da parada (esquerda, centro, direita ou decimal). */
export function pedacosTab(o, t, y) {
  const out = []; let cur = 0;
  t.split('\t').forEach((seg, k) => { const w = larg(o, seg); let x = cur; if (k) { const p = proximaTab(o.tabs, cur), dec = seg.search(/[.,]/); x = p.al === 'right' ? p.x - w : p.al === 'center' ? p.x - w / 2 : p.al === 'dec' ? p.x - larg(o, dec < 0 ? seg : seg.slice(0, dec)) : p.x; x = Math.max(cur, x); } if (seg) out.push({ t: seg, w, y, x, just: 0, tab: k > 0 }); cur = x + w; });
  return out.length ? out : [{ t: '', w: 0, y, x: 0, just: 0 }];
}
export function linhas(o) {
  if (o.larg && !o.vert && !o.cam && (o._q?.length || o.prox || o.ant)) { const T = o._t ?? o.t, k = ['f', vf, T, css(o), o.ent, o.trk, o.eh, o.al, o.larg, o.alt, !!(o.prox || o.ant), JSON.stringify(o._q)].join('|'); if (o._l?.k === k) return o._l.r; ctx().font = css(o); const { r, resto } = fluxo(o, T); oculto(o, '_resto', resto); oculto(o, '_l', { k, r }); return r; }
  const k = [vf, o.t, css(o), o.ent, o.trk, o.eh, o.al, o.larg, o.vert, o.alt, !!o.oma, JSON.stringify(o.tabs || null)].join('|'); if (o._l?.k === k) return o._l.r; ctx().font = css(o); const r = [], e = ent(o); if (o.vert) { colunas(o, r, e); Object.defineProperty(o, '_l', { value: { k, r }, writable: true, configurable: true, enumerable: false }); return r; } let y = o.larg ? o.tam * 0.8 : 0;
  for (const par of o.t.split('\n')) { const l = []; if (!o.larg) l.push(par); else { let at = ''; for (const p of par.split(/(?<=\s)/)) { if (at && larg(o, (at + p).trimEnd()) > o.larg) { l.push(at); at = p; } else at += p; } l.push(at); } l.forEach((t, i) => { const w = larg(o, t.trimEnd()), L = o.larg || 0, j = o.al === 'justify' && i < l.length - 1 && o.larg; if (t.includes('\t') && !j) { r.push(...pedacosTab(o, t.replace(/\s+$/, ''), y)); y += e; return; } const [h0, h1] = o.oma && o.larg ? margemOptica(o, t.trimEnd()) : [0, 0]; r.push({ t: j ? t.trimEnd() : t, w, y, x: (o.al === 'center' ? (L - w) / 2 : o.al === 'right' ? L - w + h1 : 0) - (o.al === 'left' || j || (o.al !== 'center' && o.al !== 'right') ? h0 : 0), just: j ? (L - w + h0 + h1) / Math.max(1, t.trimEnd().split(' ').length - 1) : 0 }); y += e; }); }
  Object.defineProperty(o, '_l', { value: { k, r }, writable: true, configurable: true, enumerable: false }); return r;
}
const cx = (b, m) => { const p = [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]].map((q) => C.aplicar(m, ...q)), X = p.map((q) => q[0]), Y = p.map((q) => q[1]), x = Math.min(...X), y = Math.min(...Y); return { x, y, w: Math.max(...X) - x, h: Math.max(...Y) - y }; };
export const uniao = (a, b) => { if (!a) return b; if (!b) return a; const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; };
export function caixaLocal(o) { if (o.tipo === 'img') return { x: 0, y: 0, w: o.w, h: o.h }; if (o.cam) { const b = C.limites(o.cam), t = o.tam * 0.8; return { x: b.x - t, y: b.y - t, w: b.w + 2 * t, h: b.h + 2 * t }; } const l = linhas(o), e = ent(o); if (o.vert && !o.larg) { const X = Math.min(...l.map((q) => q.x)), Y = Math.min(...l.map((q) => q.y)) - o.tam * 0.85; return { x: X, y: Y, w: Math.max(...l.map((q) => q.x + q.w)) - X, h: Math.max(...l.map((q) => q.y)) + o.tam * 0.2 - Y }; } const x = Math.min(...l.map((q) => q.x)), w = o.larg || Math.max(1, ...l.map((q) => q.w)); return o.larg ? { x: 0, y: 0, w: o.larg, h: Math.max(o.alt || 0, l.length * e) } : { x, y: -o.tam * 0.8, w, h: (l.length - 1) * e + o.tam }; }
/** Caminho com os efeitos ao vivo aplicados. */
export const geo = (o) => (o.ef?.some((e) => e.on !== false) ? aplicarEfeitos(o) : o.subs);
/** Caixa geométrica; com `vis` inclui a espessura do traçado. */
export function caixa(o, vis = false) {
  if (vis && viva(o)) return caixas(visual(o), true);
  if (o.filhos) { if (o.recorte && o.filhos.length) return caixa(o.filhos[o.filhos.length - 1]); return o.filhos.reduce((r, f) => uniao(r, caixa(f, vis)), null); }
  if (o.tipo !== 'cam') return cx(caixaLocal(o), o.m); const b = C.limites(vis ? geo(o) : o.subs); if (!b || !vis || !o.stroke) return b; const k = o.al === 'i' ? 0 : o.al === 'e' ? o.sw : o.sw / 2; return { x: b.x - k, y: b.y - k, w: b.w + 2 * k, h: b.h + 2 * k };
}
export const caixas = (l, vis) => l.reduce((r, o) => uniao(r, caixa(o, vis)), null);
/** Quadros da Página: redimensionar não estica o conteúdo; girar, espelhar e mover levam o conteúdo junto. */
export const quadros = { escala: false };
function moverQuadro(o, m, noGrupo) {
  const so = !m[1] && !m[2] && m[0] > 0 && m[3] > 0, mexe = !so || quadros.escala || noGrupo, desloca = m[0] === 1 && m[3] === 1; if (o.im && (mexe || desloca)) o.im = { ...o.im, m: C.mult(m, o.im.m) };
  if (o.q === 'texto' && mexe && !desloca) { const t = C.mult([...m.slice(0, 4), 0, 0], [...(o.t || [1, 0, 0, 1]), 0, 0]), a = Math.atan2(t[1], t[0]), s = t[0] * t[3] - t[1] * t[2] < 0 ? -1 : 1, k = quadros.escala || noGrupo ? Math.sqrt(Math.abs(t[0] * t[3] - t[1] * t[2])) : Math.hypot(...(o.t || [1, 0]).slice(0, 2)); o.t = [Math.cos(a) * k, Math.sin(a) * k, -Math.sin(a) * k * s, Math.cos(a) * k * s]; }
}
export const VARINHA = { fill: [true, 20], stroke: [false, 20], sw: [false, 5], op: [false, 5], modo: [false] };
const rgbDe = (c) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : null);
/** Varinha mágica: `b` parece com `a` nos atributos ligados em `v`, dentro da tolerância de cada um. */
export function parecido(a, b, v = VARINHA) {
  const cor = (x, y, t) => { const p = rgbDe(x), q = rgbDe(y); return p && q ? p.every((c, i) => Math.abs(c - q[i]) <= t) : JSON.stringify(x ?? null) === JSON.stringify(y ?? null); };
  if (!v.fill[0] && !v.stroke[0] && !v.sw[0] && !v.op[0] && !v.modo[0]) return false;
  return (!v.fill[0] || cor(a.fill, b.fill, v.fill[1])) && (!v.stroke[0] || cor(a.stroke, b.stroke, v.stroke[1])) && (!v.sw[0] || Math.abs((a.sw || 0) - (b.sw || 0)) <= v.sw[1]) && (!v.op[0] || Math.abs((a.op ?? 1) - (b.op ?? 1)) * 100 <= v.op[1]) && (!v.modo[0] || (a.modo || 'normal') === (b.modo || 'normal'));
}
export function transformar(o, m, escTraco = true) {
  for (const x of todos([o])) { if (x.rast) x.rast.img.m = C.mult(m, x.rast.img.m); if (x.envO) for (const q of [x.envO.topo, ...x.envO.resto]) transformar(q, m, escTraco); if (x.sim) x.sim = { ...x.sim, m: C.mult(m, x.sim.m) }; if (x.filhos) continue; if (x.q) moverQuadro(x, m, x !== o); if (x.tipo === 'cam') { x.subs = C.transformar(x.subs, m); if (x.malha) x.malha = MA.transformar(x.malha, m); if (escTraco) x.sw = x.sw * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || x.sw; } else x.m = C.mult(m, x.m); }
}
/** Degradê em coordenadas do documento (a, b são guardados de 0 a 1 na caixa do objeto). */
export const tinta = (p, b) => (p && typeof p === 'object' ? { ...p, a: [b.x + p.a[0] * b.w, b.y + p.a[1] * b.h], b: [b.x + p.b[0] * b.w, b.y + p.b[1] * b.h] } : p);
export const DEG = (ps, t = 'linear') => ({ t, ps: ps || [{ p: 0, c: '#ffffff' }, { p: 1, c: '#000000' }], a: t === 'radial' ? [0.5, 0.5] : [0, 0.5], b: t === 'radial' ? [1, 0.5] : [1, 0.5] });

// ---------- desenho no canvas
export const BL = { normal: 'source-over', multiplicacao: 'multiply', divisao: 'screen', sobrepor: 'overlay', escurecer: 'darken', clarear: 'lighten', subexposicaoCores: 'color-dodge', superexposicaoCores: 'color-burn', luzDireta: 'hard-light', luzIndireta: 'soft-light', diferenca: 'difference', exclusao: 'exclusion', matiz: 'hue', saturacao: 'saturation', cor: 'color', luminosidade: 'luminosity' };
const cam2d = new WeakMap(); export const caminho = (subs) => { let p = cam2d.get(subs); if (!p) { p = new Path2D(C.paraD(subs)); cam2d.set(subs, p); } return p; };
export function estilo(g, p, b) { if (!p || typeof p === 'string') return p; const q = tinta(p, b), r = Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]), d = q.t === 'radial' ? g.createRadialGradient(...q.a, 0, ...q.a, Math.max(r, 1e-6)) : g.createLinearGradient(...q.a, ...q.b); for (const s of q.ps) { const n = parseInt(s.c.slice(1), 16); d.addColorStop(Math.min(1, Math.max(0, s.p)), `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${s.a ?? 1})`); } return d; }
function traco(g, o) { g.lineWidth = o.sw; g.lineCap = o.cap; g.lineJoin = o.join; g.miterLimit = o.mit; g.setLineDash(o.dash || []); }
const imgs = new Map(); export function imagem(src, pronto) { let i = imgs.get(src); if (!i) { i = new Image(); i.src = src; imgs.set(src, i); } if (!i.complete) i.addEventListener('load', pronto, { once: true }); return i; }
/** Posição de um caractere no caminho, conforme o efeito do texto. */
export function noCaminho(o, x, y, t) { const c = Math.cos(t), s = Math.sin(t); switch (o.ec) { case 'skew': return [c, s, 0, 1, x, y]; case '3dRibbon': return [1, 0, -s, c, x, y]; case 'stairStep': return [1, 0, 0, 1, x, y]; case 'gravity': { const b = C.limites(o.cam), X = x - b.x - b.w / 2, Y = y - b.y - b.h / 2, L = Math.hypot(X, Y) || 1; return [c, s, -X / L, -Y / L, x, y]; } default: return [c, s, -s, c, x, y]; } }
/** Texto de toque (#173): o texto tem ajustes por caractere (o.toque = { índice em o.t: { dx, dy, r graus, s escala } }). */
export const temToque = (o) => o.tipo === 'texto' && !o.cam && !o.vert && o.toque && Object.keys(o.toque).length > 0;
/**
 * Cada caractere visível com sua matriz no espaço do texto: [{ c, i, w (largura sem escala), m }]. O caractere é desenhado
 * em (−w/2, alt) dentro de m; alt = 0,35 × tamanho põe o centro de giro no meio da altura de x.
 */
export function glifos(o) {
  ctx().font = css(o); const out = [], alt = o.tam * 0.35, eh = o.eh / 100, ev = o.ev / 100; let p = 0;
  for (const l of linhas(o)) {
    const ini = o.t.indexOf(l.t, p); let i = ini < 0 ? p : ini, x = l.x; p = i + l.t.length;
    for (const c of l.t) {
      const wu = ctx().measureText(c).width, w = wu * eh, t = o.toque?.[i] || {}, s = t.s ?? 1, a = ((t.r || 0) * Math.PI) / 180, sx = s * eh, sy = s * ev, cx = x + w / 2 + (t.dx || 0), cy = l.y - o.base - alt * ev + (t.dy || 0);
      if (c.trim()) out.push({ c, i, w: wu, alt, m: [Math.cos(a) * sx, Math.sin(a) * sx, -Math.sin(a) * sy, Math.cos(a) * sy, cx, cy] });
      x += w + (o.trk * o.tam) / 1000 + (c === ' ' ? l.just : 0); i += c.length;
    }
  }
  return out;
}
function umTexto(g, o) {
  g.font = css(o); g.textBaseline = 'alphabetic'; const pinta = (s, x, y) => { if (o.fill) g.fillText(s, x, y); if (o.stroke) g.strokeText(s, x, y); }; const b = caixaLocal(o); if (o.fill) g.fillStyle = estilo(g, o.fill, b); if (o.stroke) { g.strokeStyle = estilo(g, o.stroke, b); traco(g, o); }
  if (temToque(o)) { for (const q of glifos(o)) { g.save(); g.transform(...q.m); pinta(q.c, -q.w / 2, q.alt); g.restore(); } return; }
  if (o.cam) { ctx().font = css(o); let d = 0; const P = []; for (const s of o.cam) C.achatar(s).forEach((q, i, l) => { if (i) d += Math.hypot(q[0] - l[i - 1][0], q[1] - l[i - 1][1]); P.push([q[0], q[1], d]); }); let x = o.al === 'center' ? (d - larg(o, o.t)) / 2 : o.al === 'right' ? d - larg(o, o.t) : 0; for (const c of o.t.replace(/\n/g, ' ')) { const w = larg(o, c), m = x + w / 2, i = P.findIndex((q) => q[2] >= m); if (i > 0) { const a = P[i - 1], q = P[i], k = (m - a[2]) / (q[2] - a[2] || 1); g.save(); g.transform(...noCaminho(o, a[0] + (q[0] - a[0]) * k, a[1] + (q[1] - a[1]) * k, Math.atan2(q[1] - a[1], q[0] - a[0]))); pinta(c, -w / 2, -o.base); g.restore(); } x += w; } return; }
  for (const l of linhas(o)) { g.save(); g.translate(l.x, l.y - o.base); g.scale(o.eh / 100, o.ev / 100); const k = o.eh / 100; if (o.trk || l.just) { let x = 0; for (const c of l.t) { pinta(c, x, 0); x += g.measureText(c).width + (o.trk * o.tam) / 1000 / k + (c === ' ' ? l.just / k : 0); } } else pinta(l.t, 0, 0); if ((o.sub || o.tac) && o.fill) { const e = o.tam * 0.06; if (o.sub) g.fillRect(0, o.tam * 0.1, l.w / k, e); if (o.tac) g.fillRect(0, -o.tam * 0.28, l.w / k, e); } g.restore(); }
}
/**
 * Malha de gradiente (#174): desenhada uma vez num bitmap na escala da tela (pedaços de cor chapada de ~2 px, com traço
 * da mesma cor para não aparecer emenda) e depois ampliada com suavização. O bitmap fica em cache por malha e escala.
 */
const bmpMalha = new WeakMap();
export function pintarMalha(g, M) {
  const t = g.getTransform(), z = Math.hypot(t.a, t.b) || 1, X = M.p.flat().map((q) => q.x), Y = M.p.flat().map((q) => q.y), b = { x: Math.min(...X), y: Math.min(...Y) }; b.w = Math.max(...X) - b.x || 1; b.h = Math.max(...Y) - b.y || 1;
  const e = Math.min(2 ** Math.ceil(Math.log2(z)), 1536 / Math.max(b.w, b.h)); let c = bmpMalha.get(M);
  if (!c || c.e !== e) {
    let lado = 0; for (let j = 0; j < M.p.length; j++) for (let i = 0; i < M.p[j].length; i++) { const q = M.p[j][i], r = M.p[j][i + 1], s = M.p[j + 1]?.[i]; if (r) lado = Math.max(lado, Math.hypot(r.x - q.x, r.y - q.y)); if (s) lado = Math.max(lado, Math.hypot(s.x - q.x, s.y - q.y)); }
    const k = Math.max(4, Math.min(48, Math.ceil((lado * e) / 2))), cv = document.createElement('canvas'); cv.width = Math.max(1, Math.ceil(b.w * e)); cv.height = Math.max(1, Math.ceil(b.h * e));
    const x = cv.getContext('2d'); x.setTransform(e, 0, 0, e, -b.x * e, -b.y * e); x.lineWidth = 1 / e; x.lineJoin = 'round';
    for (const { q, cor } of MA.pedacos(M, k)) { x.beginPath(); x.moveTo(...q[0]); x.lineTo(...q[1]); x.lineTo(...q[2]); x.lineTo(...q[3]); x.closePath(); x.fillStyle = cor; x.strokeStyle = cor; x.fill(); x.stroke(); }
    c = { e, cv }; bmpMalha.set(M, c);
  }
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(c.cv, b.x, b.y, b.w, b.h);
}
/** op: { vis: retângulo visível, z: escala, contorno: modo contorno, pronto(): pede novo desenho } */
export function desenhar(g, l, op) {
  for (const o of l) {
    if (!o.vis || (op.saida && o.naoImp)) continue; if (!op.contorno && viva(o)) { desenhar(g, visual(o, op), op); continue; } if (o.filhos) {
      if (op.contorno) { desenhar(g, o.filhos, op); continue; } const iso = (o.op ?? 1) < 1 || (o.modo && o.modo !== 'normal'), F = o.recorte ? o.filhos.slice(0, -1) : o.filhos, R = o.recorte && o.filhos[o.filhos.length - 1]; let G = g, c = null;
      if (iso) { c = document.createElement('canvas'); c.width = g.canvas.width; c.height = g.canvas.height; G = c.getContext('2d'); G.setTransform(g.getTransform()); } G.save(); if (R?.subs) G.clip(caminho(geo(R)), R.regra || 'nonzero'); desenhar(G, F, op); G.restore();
      if (R?.subs && (R.fill || R.stroke)) desenhar(G, [{ ...R, vis: true }], op); if (iso) { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = o.op ?? 1; g.globalCompositeOperation = BL[o.modo] || 'source-over'; g.drawImage(c, 0, 0); g.restore(); } continue;
    }
    const b = caixa(o, true), v = op.vis; if (!b) continue; if (v && (b.x > v.x + v.w || b.y > v.y + v.h || b.x + b.w < v.x || b.y + b.h < v.y) && !o.ef?.length && !o.cam) continue;
    g.save(); if (op.contorno) { g.lineWidth = 1 / op.z; g.strokeStyle = op.contorno; g.fillStyle = op.contorno; if (o.tipo === 'cam') g.stroke(caminho(o.subs)); else { g.transform(...o.m); if (o.tipo === 'texto') umTexto(g, { ...o, fill: op.contorno, stroke: null }); else g.strokeRect(0, 0, o.w, o.h); } g.restore(); continue; }
    g.globalAlpha = o.op; g.globalCompositeOperation = BL[o.modo] || 'source-over'; const so = o.ef?.find((e) => (e.id === 'sombra' || e.id === 'brilho') && e.on !== false); if (so) { const t = g.getTransform(), k = Math.hypot(t.a, t.b); const n = parseInt(so.v.cor.slice(1), 16); g.shadowColor = `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${so.v.op / 100})`; g.shadowBlur = so.v.desf * 2 * k; g.shadowOffsetX = (so.v.x || 0) * k; g.shadowOffsetY = (so.v.y || 0) * k; }
    if (o.tipo === 'img') { g.transform(...o.m); const i = o.bmp || imagem(o.src, op.pronto); if (o.bmp || (i.complete && i.naturalWidth)) g.drawImage(i, 0, 0, o.w, o.h); } else if (o.tipo === 'texto') { g.transform(...o.m); umTexto(g, o); }
    else { const s = geo(o), p = caminho(s), bb = C.limites(o.subs); if (o.malha) { g.save(); g.clip(p, o.regra || 'nonzero'); pintarMalha(g, o.malha); g.restore(); } else if (o.fill) { g.fillStyle = estilo(g, o.fill, bb); g.fill(p, o.regra || 'nonzero'); if (so && o.stroke) g.shadowColor = 'transparent'; }
      if (o.q) op.quadro?.(g, o, p);
      if (o.stroke && o.sw > 0) { traco(g, o); g.strokeStyle = estilo(g, o.stroke, bb); if (o.al === 'c' || !o.al || !o.subs.some((q) => q.f)) g.stroke(p); else { g.lineWidth = o.sw * 2; if (o.al === 'e') { const q = new Path2D(); q.rect(b.x - 1e4, b.y - 1e4, b.w + 2e4, b.h + 2e4); q.addPath(p); g.clip(q, 'evenodd'); } else g.clip(p, o.regra || 'nonzero'); g.stroke(p); } } }
    g.restore();
  }
}
/** Objeto sob o ponto. `fundo`: entra em grupos e devolve a folha. */
export function acertar(d, x, y, tol, fundo = false, l = d.camadas, contorno = false) {
  const g = ctx(); for (let i = l.length - 1; i >= 0; i--) {
    const o = l[i]; if (!o.vis || o.trava) continue;
    if (o.filhos) { if (o.recorte) { const R = o.filhos[o.filhos.length - 1]; if (R?.subs && !g.isPointInPath(caminho(R.subs), x, y, R.regra || 'nonzero')) continue; } const r = acertar(d, x, y, tol, fundo, o.filhos, contorno); if (r) return o.tipo === 'camada' || fundo ? r : o; continue; }
    if (o.tipo === 'cam') { const p = caminho(geo(o)); g.lineWidth = Math.max(tol * 2, o.stroke ? o.sw : 0); g.lineCap = 'butt'; g.lineJoin = 'miter'; g.setLineDash([]); if (((o.fill || o.q) && !contorno && g.isPointInPath(p, x, y, o.regra || 'nonzero')) || g.isPointInStroke(p, x, y)) return o; continue; }
    if (o.cam) { g.lineWidth = o.tam * 2; if (g.isPointInStroke(caminho(C.transformar(o.cam, o.m)), x, y)) return o; continue; }
    const [a, b] = C.aplicar(C.inversa(o.m), x, y), q = caixaLocal(o); if (a >= q.x - tol && a <= q.x + q.w + tol && b >= q.y - tol && b <= q.y + q.h + tol) return o;
  } return null;
}
/** Pontos de ancoragem dos caminhos visíveis (para “Ajustar ao ponto”), sem os de `fora` e seus filhos. Até 20 mil. */
export function ancoras(camadas, fora = []) { const sai = new Set([...todos(fora)].map((o) => o.id)), P = []; for (const c of camadas) if (c.vis) for (const o of todos(c.filhos)) { if (!o.vis || o.tipo !== 'cam' || sai.has(o.id)) continue; for (const s of o.subs) for (const q of s.p) { P.push([q.x, q.y]); if (P.length >= 20000) return P; } } return P; }
