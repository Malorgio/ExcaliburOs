// Cor do nome dos ícones da Mesa (decisão #246): texto escuro sobre trecho claro da imagem, branco sobre trecho escuro,
// medido atrás de cada nome. Assim nenhum nome precisa de uma caixa no fundo. A imagem é lida uma vez, reduzida a 160 px.
const linear = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };

/** Trecho da imagem (iw × ih, em `cover` centrado numa tela w × h) que fica atrás do retângulo `r`. */
export function trecho(r, w, h, iw, ih) {
  const k = Math.max(w / iw, h / ih), ox = (w - iw * k) / 2, oy = (h - ih * k) / 2, lim = (v, m) => Math.max(0, Math.min(m, v));
  const x0 = lim(Math.floor((r.x - ox) / k), iw - 1), y0 = lim(Math.floor((r.y - oy) / k), ih - 1);
  return { x0, y0, x1: Math.max(x0 + 1, lim(Math.ceil((r.x + r.w - ox) / k), iw)), y1: Math.max(y0 + 1, lim(Math.ceil((r.y + r.h - oy) / k), ih)) };
}
/** 'escura' ou 'clara': a tinta de maior contraste com a luminância média do trecho (`px` em RGBA, linhas de `iw`). */
export function tintaDe(px, iw, t) {
  let s = 0, n = 0;
  for (let y = t.y0; y < t.y1; y++) for (let x = t.x0; x < t.x1; x++) { const i = (y * iw + x) * 4; s += 0.2126 * linear(px[i]) + 0.7152 * linear(px[i + 1]) + 0.0722 * linear(px[i + 2]); n++; }
  return s / Math.max(1, n) > 0.18 ? 'escura' : 'clara';
}

/** Lê a imagem da Mesa atual; null em cor lisa, pontos ou falha. */
export function imagemDaMesa() {
  const m = document.getElementById('desktop'), url = m?.classList.contains('wp-img') && getComputedStyle(m).backgroundImage.match(/url\("?(.+?)"?\)/)?.[1];
  return url ? lerImagem(url) : null;
}
/** Tinta para o que está à vista no retângulo `r` (de getBoundingClientRect). */
export const tintaEm = (im, r) => tintaDe(im.px, im.iw, trecho({ x: r.left, y: r.top, w: r.width, h: r.height }, innerWidth, innerHeight, im.iw, im.ih));

let lida = { url: '', p: null };
export function lerImagem(url) {
  if (lida.url !== url) {
    lida = { url, p: (async () => {
      const img = new Image(); img.src = url; await img.decode();
      const iw = 160, ih = Math.max(1, Math.round(160 * (img.naturalHeight || 100) / (img.naturalWidth || 160))), c = document.createElement('canvas');
      c.width = iw; c.height = ih; const g = c.getContext('2d'); g.drawImage(img, 0, 0, iw, ih);
      return { iw, ih, px: g.getImageData(0, 0, iw, ih).data };
    })().catch(() => null) };
  }
  return lida.p;
}
