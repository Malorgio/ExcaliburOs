// Plano de pixels em ladrilhos de 256 px, sem borda fixa e com cópia só do que muda: um estado do histórico
// custa apenas os ladrilhos tocados. `n` = canais (4 = RGBA reto, 1 = máscara/seleção); `fundo` = valor fora dos ladrilhos.
export const L = 256;
let VER = 0;
const chave = (tx, ty) => (ty + 4096) * 8192 + (tx + 4096);
export const daChave = (k) => [(k % 8192) - 4096, Math.floor(k / 8192) - 4096];

export class Plano {
  constructor(n = 4, fundo = 0) { this.n = n; this.fundo = fundo; this.t = new Map(); this.meus = new Set(); this.ver = ++VER; }
  clone() { const p = new Plano(this.n, this.fundo); p.ver = this.ver; p.t = new Map(this.t); this.meus.clear(); return p; }
  ladrilho(tx, ty) { return this.t.get(chave(tx, ty)); }
  /** Lê w×h pixels a partir de (x, y), pulando de `passo` em `passo`. */
  ler(x, y, w, h, passo = 1, out) {
    const { n, fundo } = this;
    out = out || new Uint8ClampedArray(w * h * n);
    if (fundo || out.usado) out.fill(fundo);
    const x1 = x + (w - 1) * passo, y1 = y + (h - 1) * passo;
    for (let ty = Math.floor(y / L); ty <= Math.floor(y1 / L); ty++) for (let tx = Math.floor(x / L); tx <= Math.floor(x1 / L); tx++) {
      const t = this.t.get(chave(tx, ty)); if (!t) continue;
      const i0 = Math.max(0, Math.ceil((tx * L - x) / passo)), i1 = Math.min(w, Math.floor((tx * L + L - 1 - x) / passo) + 1);
      const j0 = Math.max(0, Math.ceil((ty * L - y) / passo)), j1 = Math.min(h, Math.floor((ty * L + L - 1 - y) / passo) + 1);
      for (let j = j0; j < j1; j++) {
        const lin = (y + j * passo - ty * L) * L, sx = x - tx * L;
        if (passo === 1) { const a = (lin + sx + i0) * n; out.set(t.subarray(a, a + (i1 - i0) * n), (j * w + i0) * n); continue; }
        for (let i = i0, d = (j * w + i0) * n; i < i1; i++, d += n) { const s = (lin + sx + i * passo) * n; for (let c = 0; c < n; c++) out[d + c] = t[s + c]; }
      }
    }
    return out;
  }
  gravar(x, y, w, h, data) {
    this.ver = ++VER;
    const { n, fundo } = this;
    for (let ty = Math.floor(y / L); ty * L < y + h; ty++) for (let tx = Math.floor(x / L); tx * L < x + w; tx++) {
      const i0 = Math.max(x, tx * L), i1 = Math.min(x + w, tx * L + L), j0 = Math.max(y, ty * L), j1 = Math.min(y + h, ty * L + L);
      const k = chave(tx, ty), inteiro = i1 - i0 === L && j1 - j0 === L;
      let t = this.t.get(k);
      if (!t || inteiro) { t = new Uint8ClampedArray(L * L * n); if (fundo && !inteiro) t.fill(fundo); } else if (!this.meus.has(k)) t = t.slice();
      for (let j = j0; j < j1; j++) { const s = ((j - y) * w + (i0 - x)) * n; t.set(data.subarray(s, s + (i1 - i0) * n), ((j - ty * L) * L + (i0 - tx * L)) * n); }
      if (inteiro && this.vazio(t)) { this.t.delete(k); this.meus.delete(k); } else { this.t.set(k, t); this.meus.add(k); }
    }
    return this;
  }
  vazio(t) { const { n, fundo } = this; if (n === 4) { for (let i = 3; i < t.length; i += 4) if (t[i]) return false; return true; } for (let i = 0; i < t.length; i++) if (t[i] !== fundo) return false; return true; }
  px(x, y) { const tx = Math.floor(x / L), ty = Math.floor(y / L), t = this.t.get(chave(tx, ty)), i = ((y - ty * L) * L + x - tx * L) * this.n; return this.n === 1 ? (t ? t[i] : this.fundo) : t ? [t[i], t[i + 1], t[i + 2], t[i + 3]] : [0, 0, 0, 0]; }
  /** Menor retângulo com conteúdo (alfa > 0, ou diferente do fundo): { x, y, w, h } ou null. */
  limites() {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; const { n, fundo } = this;
    for (const [k, t] of this.t) {
      const [tx, ty] = daChave(k), X = tx * L, Y = ty * L;
      if (X >= a && Y >= b && X + L - 1 <= c && Y + L - 1 <= d) continue;
      for (let j = 0; j < L; j++) {
        let i = 0; const lin = j * L; while (i < L && (n === 4 ? !t[(lin + i) * 4 + 3] : t[lin + i] === fundo)) i++;
        if (i === L) continue;
        let f = L - 1; while (n === 4 ? !t[(lin + f) * 4 + 3] : t[lin + f] === fundo) f--;
        if (X + i < a) a = X + i; if (X + f > c) c = X + f; if (Y + j < b) b = Y + j; if (Y + j > d) d = Y + j;
      }
    }
    return a === Infinity ? null : { x: a, y: b, w: c - a + 1, h: d - b + 1 };
  }
  bytes() { return this.t.size * L * L * this.n; }
}
export const dePixels = (w, h, data, n = 4, x = 0, y = 0, fundo = 0) => new Plano(n, fundo).gravar(x, y, w, h, data);
