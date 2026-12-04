// Navegação do palco, comum aos três editores: zoom, rolagem, rotação, réguas e conversão tela ↔ documento.
import { el } from '../util.js';
export const ZOOMS = [0.01, 0.02, 0.03, 0.05, 0.0667, 0.1, 0.125, 0.1667, 0.25, 0.3333, 0.5, 0.6667, 1, 1.5, 2, 3, 4, 5, 6, 8, 12, 16, 24, 32, 64];
export const novaVista = () => ({ z: 1, x: 0, y: 0, rot: 0, esp: false, pronta: false });

export class Palco {
  /** cfg: { v() → vista atual, tam() → {w,h}, pintar(ctx, p), sobre(ctx, p) } ; duas telas: conteúdo e sobreposição. */
  constructor(no, cfg) {
    this.no = no; this.cfg = cfg; this.a = el('canvas'); this.b = el('canvas'); this.b.style.pointerEvents = 'none'; no.append(this.a, this.b); this.regua = false; this.mouse = null; this.q = 0; this.medir();
  }
  medir() { const d = (this.dpr = devicePixelRatio || 1), w = (this.w = this.no.clientWidth), h = (this.h = this.no.clientHeight); for (const c of [this.a, this.b]) { c.width = Math.max(1, Math.round(w * d)); c.height = Math.max(1, Math.round(h * d)); c.style.width = w + 'px'; c.style.height = h + 'px'; } this.pedir(); }
  /** documento → tela em px de CSS: [a, b, c, d, e, f] */
  m() { const v = this.cfg.v(), r = (v.rot * Math.PI) / 180, c = Math.cos(r) * v.z, s = Math.sin(r) * v.z, k = v.esp ? -1 : 1, o = this.regua ? 9 : 0; return [c * k, s * k, -s, c, this.w / 2 + o - (c * k * v.x - s * v.y), this.h / 2 + o - (s * k * v.x + c * v.y)]; }
  paraTela(x, y, m = this.m()) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
  paraDoc(x, y) { const m = this.m(), d = m[0] * m[3] - m[1] * m[2], a = x - m[4], b = y - m[5]; return [(m[3] * a - m[2] * b) / d, (m[0] * b - m[1] * a) / d]; }
  ponto(e) { const r = this.no.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top, [x, y] = this.paraDoc(sx, sy); return { x, y, sx, sy, e }; }
  /** Retângulo do documento que aparece na tela. */
  visivel() { const p = [[0, 0], [this.w, 0], [0, this.h], [this.w, this.h]].map(([x, y]) => this.paraDoc(x, y)), xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }; }
  zoom(z, sx = this.w / 2, sy = this.h / 2) { const v = this.cfg.v(), [x, y] = this.paraDoc(sx, sy); v.z = Math.min(64, Math.max(0.01, z)); const [x2, y2] = this.paraDoc(sx, sy); v.x += x - x2; v.y += y - y2; this.pedir(); this.cfg.zoomMudou?.(); }
  passoZoom(d, sx, sy) { const z = this.cfg.v().z, l = d > 0 ? ZOOMS.find((q) => q > z * 1.01) : [...ZOOMS].reverse().find((q) => q < z * 0.99); if (l) this.zoom(l, sx, sy); }
  rolar(dx, dy) { const v = this.cfg.v(), r = (v.rot * Math.PI) / 180, k = v.esp ? -1 : 1; v.x += ((dx * Math.cos(r) + dy * Math.sin(r)) / v.z) * k; v.y += (-dx * Math.sin(r) + dy * Math.cos(r)) / v.z; this.pedir(); }
  ajustar(r, margem = 30, teto = 64) { const v = this.cfg.v(), t = r || { x: 0, y: 0, ...this.cfg.tam() }; v.z = Math.min(teto, Math.max(0.01, Math.min((this.w - margem * 2) / t.w, (this.h - margem * 2) / t.h))); v.x = t.x + t.w / 2; v.y = t.y + t.h / 2; v.pronta = true; this.pedir(); this.cfg.zoomMudou?.(); }
  pedir() { if (!this.q) this.q = requestAnimationFrame(() => { this.q = 0; this.desenhar(); }); }
  desenhar() {
    if (!this.no.isConnected || !this.w) return; const g = this.a.getContext('2d'), d = this.dpr; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, this.w, this.h); if (this.cfg.tem()) this.cfg.pintar(g, this); this.sobrepor(true);
  }
  sobrepor(ja) { if (!ja) { if (!this.q2) this.q2 = requestAnimationFrame(() => { this.q2 = 0; this.sobrepor(true); }); return; } const g = this.b.getContext('2d'), d = this.dpr; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, this.w, this.h); if (!this.cfg.tem()) return; this.cfg.sobre(g, this); if (this.regua) this.reguas(g); }
  reguas(g) {
    const R = 18, cs = getComputedStyle(this.no), v = this.cfg.v(), [ox, oy] = this.paraTela(...(this.cfg.origem?.() || [0, 0])), u = this.cfg.unidade?.() || { f: 1 }, z = v.z * u.f, alvo = 62 / z, b = 10 ** Math.floor(Math.log10(alvo)), p = [1, 2, 5, 10].map((k) => k * b).find((k) => k >= alvo) || b * 10;
    g.save(); g.fillStyle = cs.getPropertyValue('--s1') || '#fff'; g.fillRect(0, 0, this.w, R); g.fillRect(0, 0, R, this.h); g.strokeStyle = g.fillStyle = cs.color; g.globalAlpha = 0.55; g.lineWidth = 1; g.font = '9px -apple-system, sans-serif'; g.beginPath(); g.moveTo(0, R - 0.5); g.lineTo(this.w, R - 0.5); g.moveTo(R - 0.5, 0); g.lineTo(R - 0.5, this.h);
    const sub = p / 10; for (let t = Math.floor((R - ox) / z / sub), x; (x = ox + t * sub * z) < this.w; t++) { if (x < R) continue; const gr = t % 10 === 0; g.moveTo(x + 0.5, gr ? 2 : t % 5 ? R - 4 : R - 7); g.lineTo(x + 0.5, R); if (gr) g.fillText(String(+Math.abs(t * sub).toFixed(3)), x + 3, 9); }
    for (let t = Math.floor((R - oy) / z / sub), y; (y = oy + t * sub * z) < this.h; t++) { if (y < R) continue; const gr = t % 10 === 0; g.moveTo(gr ? 2 : t % 5 ? R - 4 : R - 7, y + 0.5); g.lineTo(R, y + 0.5); if (gr) { g.save(); g.translate(9, y + 3); g.rotate(-Math.PI / 2); g.textAlign = 'right'; g.fillText(String(+Math.abs(t * sub).toFixed(3)), 0, 0); g.restore(); } }
    if (this.mouse) { g.moveTo(this.mouse[0], 0); g.lineTo(this.mouse[0], R); g.moveTo(0, this.mouse[1]); g.lineTo(R, this.mouse[1]); } g.stroke(); g.restore();
  }
}
/** Roda do mouse: ⌥/⌘/pinça = zoom; senão rola. */
export function ligarRoda(palco) { palco.no.addEventListener('wheel', (e) => { if (!palco.cfg.tem()) return; e.preventDefault(); const r = palco.no.getBoundingClientRect(); if (e.ctrlKey || e.metaKey || e.altKey !== !!palco.zoomRoda) palco.zoom(palco.cfg.v().z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.004)), e.clientX - r.left, e.clientY - r.top); else palco.rolar(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX, e.shiftKey && !e.deltaX ? 0 : e.deltaY); }, { passive: false }); }
/** Guia arrastada da régua ou já existente: distância em px de tela. */
export const guiaPerto = (guias, palco, x, y) => { const z = palco.cfg.v().z; return guias.findIndex((g) => Math.abs((g.v ? x : y) - g.p) * z < 4); };
export function desenharGuias(g, palco, guias, cor = palco.corGuia || '#15c7ff') { g.save(); g.strokeStyle = cor; g.lineWidth = 1; g.beginPath(); const L = 1e5; for (const q of guias) { const a = palco.paraTela(...(q.v ? [q.p, -L] : [-L, q.p])), b = palco.paraTela(...(q.v ? [q.p, L] : [L, q.p])); if (q.v && Math.abs(a[0] - b[0]) < 1) { const x = Math.round(a[0]) + 0.5; g.moveTo(x, 0); g.lineTo(x, palco.h); } else if (!q.v && Math.abs(a[1] - b[1]) < 1) { const y = Math.round(a[1]) + 0.5; g.moveTo(0, y); g.lineTo(palco.w, y); } else { g.moveTo(...a); g.lineTo(...b); } } g.stroke(); g.restore(); }
