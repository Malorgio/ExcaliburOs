// Ajustes de imagem: cada um vira uma função (buffer RGBA) → altera no lugar. Os mesmos servem ao menu Ajustes
// (aplicado à camada) e às camadas de ajuste. `campos` descreve o diálogo e o painel Propriedades.
import { rgb2hsl, hsl2rgb, rgb2lab, lab2rgb, hex2rgb, rampa } from '../cor.js';
const cl = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
const F = (k, rotulo, min, max, padrao = 0, x = {}) => ({ k, tipo: 'faixa', rotulo, min, max, padrao, ...x });
const porLut = (r, g = r, b = r) => (d) => { for (let i = 0; i < d.length; i += 4) { d[i] = r[d[i]]; d[i + 1] = g[d[i + 1]]; d[i + 2] = b[d[i + 2]]; } };
const lut = (f) => { const t = new Uint8ClampedArray(256); for (let i = 0; i < 256; i++) t[i] = f(i); return t; };
const px = (f) => (d) => { const c = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { if (!d[i + 3]) continue; f(d[i], d[i + 1], d[i + 2], c); d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; } };
const CANAIS = [['rgb', 'RGB'], ['r', 'Vermelho'], ['g', 'Verde'], ['b', 'Azul']];

/** Curva suave (cúbica monótona, Fritsch–Carlson) pelos pontos [[x, y]…] de 0 a 255. */
export function curva(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0]), n = p.length;
  if (n < 2) return lut((i) => (n ? p[0][1] : i));
  const dx = [], m = [], t = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = p[i + 1][0] - p[i][0] || 1e-6; m[i] = (p[i + 1][1] - p[i][1]) / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) { if (!m[i]) { t[i] = t[i + 1] = 0; continue; } const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b; if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; } }
  return lut((x) => {
    if (x <= p[0][0]) return p[0][1]; if (x >= p[n - 1][0]) return p[n - 1][1];
    let i = 0; while (x > p[i + 1][0]) i++;
    const h = dx[i], s = (x - p[i][0]) / h, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * p[i][1] + (s3 - 2 * s2 + s) * h * t[i] + (3 * s2 - 2 * s3) * p[i + 1][1] + (s3 - s2) * h * t[i + 1];
  });
}
const nivel = ([a, g, b, c, d]) => lut((i) => c + (d - c) * Math.min(1, Math.max(0, (i - a) / Math.max(1, b - a))) ** (1 / g));
const compoe = (a, b) => lut((i) => b[a[i]]);
const NIV = [0, 1, 255, 0, 255], CUR = [[0, 0], [255, 255]];
const FAIXAS = [['mestre', 'Mestre'], ['r', 'Vermelhos'], ['y', 'Amarelos'], ['g', 'Verdes'], ['c', 'Cianos'], ['b', 'Azuis'], ['m', 'Magentas']];
const CENTRO = { r: 0, y: 60, g: 120, c: 180, b: 240, m: 300 };
const pesoMatiz = (h, c) => { const d = Math.abs(((h - c + 540) % 360) - 180); return d <= 15 ? 1 : d >= 45 ? 0 : (45 - d) / 30; };
const CORSEL = [['r', 'Vermelhos'], ['y', 'Amarelos'], ['g', 'Verdes'], ['c', 'Cianos'], ['b', 'Azuis'], ['m', 'Magentas'], ['w', 'Brancos'], ['n', 'Neutros'], ['k', 'Pretos']];

export const AJUSTES = {
  brightnessContrast: { nome: 'Brilho/Contraste', campos: [F('brilho', 'Brilho', -150, 150), F('contraste', 'Contraste', -100, 100), { k: 'legado', tipo: 'caixa', rotulo: 'Usar legado' }],
    fn: (v) => { const k = v.contraste / 100, inc = k >= 0 ? 1 + k * 1.2 : 1 + k * 0.75; return porLut(lut((i) => { if (v.legado) return (i + v.brilho - 128) * (k >= 0 ? 1 / Math.max(0.01, 1 - k) : 1 + k) + 128; const y = 255 * (i / 255) ** 2 ** (-v.brilho / 100); return 128 + (y - 128) * inc - (k > 0 ? k * 0.2 * (y - 128) * Math.abs(y - 128) / 128 : 0); })); } },
  levels: { nome: 'Níveis', editor: 'niveis', padrao: { rgb: NIV, r: NIV, g: NIV, b: NIV },
    fn: (v) => { const m = nivel(v.rgb || NIV); return porLut(...['r', 'g', 'b'].map((c) => compoe(nivel(v[c] || NIV), m))); } },
  curves: { nome: 'Curvas', editor: 'curvas', padrao: { rgb: CUR, r: CUR, g: CUR, b: CUR },
    fn: (v) => { const m = curva(v.rgb || CUR); return porLut(...['r', 'g', 'b'].map((c) => compoe(curva(v[c] || CUR), m))); } },
  exposure: { nome: 'Exposição', campos: [F('exposicao', 'Exposição', -20, 20, 0, { passo: 0.01 }), F('deslocamento', 'Deslocamento', -0.5, 0.5, 0, { passo: 0.0001 }), F('gama', 'Correção de gama', 0.01, 9.99, 1, { passo: 0.01 })],
    fn: (v) => porLut(lut((i) => { const l = Math.max(0, (i / 255) ** 2.2 * 2 ** v.exposicao + v.deslocamento); return 255 * l ** (1 / 2.2 / v.gama); })) },
  vibrance: { nome: 'Vibração', campos: [F('vibracao', 'Vibração', -100, 100), F('saturacao', 'Saturação', -100, 100)],
    fn: (v) => px((r, g, b, o) => { const mx = Math.max(r, g, b), s = mx ? (mx - Math.min(r, g, b)) / mx : 0, k = (1 + v.saturacao / 100) * (1 + (v.vibracao / 100) * (v.vibracao > 0 ? 1 - s : 0.75)), l = 0.299 * r + 0.587 * g + 0.114 * b; o[0] = l + (r - l) * k; o[1] = l + (g - l) * k; o[2] = l + (b - l) * k; }) },
  hueSaturation: { nome: 'Matiz/Saturação', campos: [{ k: 'faixa', tipo: 'lista', rotulo: 'Editar', opcoes: FAIXAS, padrao: 'mestre' }, F('h', 'Matiz', -180, 180, 0, { fundo: 'linear-gradient(90deg,#0ff,#00f,#f0f,red,#ff0,#0f0,#0ff)' }), F('s', 'Saturação', -100, 100), F('l', 'Luminosidade', -100, 100), { k: 'colorir', tipo: 'caixa', rotulo: 'Colorir' }],
    padrao: { faixas: {} },
    /** h, s, l do diálogo valem para a faixa escolhida; as outras ficam guardadas em `faixas`. */
    fn: (v) => {
      const fx = { ...(v.faixas || {}), [v.faixa || 'mestre']: [v.h, v.s, v.l] }, M = fx.mestre || [0, 0, 0], ou = Object.entries(fx).filter(([k, x]) => k !== 'mestre' && x.some(Boolean));
      return px((r, g, b, o) => {
        let [h, s, l] = rgb2hsl(r, g, b);
        if (v.colorir) { h = v.h; s = Math.max(0, v.s); l += v.l > 0 ? ((100 - l) * v.l) / 100 : (l * v.l) / 100; }
        else { let dh = M[0], ds = M[1], dl = M[2]; for (const [k, x] of ou) { const p = s > 0 ? pesoMatiz(h, CENTRO[k]) : 0; dh += x[0] * p; ds += x[1] * p; dl += x[2] * p; }
          h += dh; s = ds > 0 ? (ds >= 100 ? (s > 0 ? 100 : 0) : Math.min(100, s / (1 - ds / 100))) : s * Math.max(0, 1 + ds / 100); l += dl > 0 ? ((100 - l) * Math.min(100, dl)) / 100 : (l * Math.max(-100, dl)) / 100; }
        const c = hsl2rgb(h, Math.min(100, s), l); o[0] = c[0]; o[1] = c[1]; o[2] = c[2];
      });
    } },
  colorBalance: { nome: 'Equilíbrio de cores', campos: [{ k: 'tom', tipo: 'lista', rotulo: 'Tom', opcoes: [['s', 'Sombras'], ['m', 'Tons médios'], ['h', 'Realces']], padrao: 'm' }, F('cr', 'Ciano — Vermelho', -100, 100), F('mg', 'Magenta — Verde', -100, 100), F('yb', 'Amarelo — Azul', -100, 100), { k: 'lum', tipo: 'caixa', rotulo: 'Preservar luminosidade', padrao: true }],
    padrao: { tons: {} },
    fn: (v) => { const t = { ...(v.tons || {}), [v.tom || 'm']: [v.cr, v.mg, v.yb] }, z = [0, 0, 0];
      const L3 = [0, 1, 2].map((c) => lut((i) => { const x = i / 255, s = Math.max(0, 1 - x * 2.2), h = Math.max(0, x * 2.2 - 1.2), m = 1 - Math.abs(x * 2 - 1) ** 2; return i + ((t.s || z)[c] * s + (t.m || z)[c] * m * 0.8 + (t.h || z)[c] * h) * 0.6; }));
      return px((r, g, b, o) => { o[0] = L3[0][r]; o[1] = L3[1][g]; o[2] = L3[2][b]; if (v.lum) { const d = 0.299 * (r - o[0]) + 0.587 * (g - o[1]) + 0.114 * (b - o[2]); o[0] += d; o[1] += d; o[2] += d; } }); } },
  blackWhite: { nome: 'Preto e branco', campos: [F('r', 'Vermelhos', -200, 300, 40), F('y', 'Amarelos', -200, 300, 60), F('g', 'Verdes', -200, 300, 40), F('c', 'Cianos', -200, 300, 60), F('b', 'Azuis', -200, 300, 20), F('m', 'Magentas', -200, 300, 80), { k: 'tonalizar', tipo: 'caixa', rotulo: 'Tonalidade' }, { k: 'cor', tipo: 'cor', rotulo: 'Cor', padrao: '#e1d3b3', se: (v) => v.tonalizar }],
    fn: (v) => { const t = hex2rgb(v.cor || '#e1d3b3'), tl = 0.299 * t[0] + 0.587 * t[1] + 0.114 * t[2]; return px((r, g, b, o) => {
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), md = r + g + b - mx - mn;
      const p = mx === r ? v.r : mx === g ? v.g : v.b, s = mn === b ? v.y : mn === r ? v.c : v.m;
      const l = cl(mn + ((md - mn) * s + (mx - md) * p) / 100);
      if (v.tonalizar) { o[0] = l + (t[0] - tl); o[1] = l + (t[1] - tl); o[2] = l + (t[2] - tl); } else o[0] = o[1] = o[2] = l; }); } },
  photoFilter: { nome: 'Filtro de fotos', campos: [{ k: 'cor', tipo: 'cor', rotulo: 'Cor', padrao: '#ec8a00' }, F('d', 'Densidade', 1, 100, 25, { sufixo: '%' }), { k: 'lum', tipo: 'caixa', rotulo: 'Preservar luminosidade', padrao: true }],
    fn: (v) => { const c = hex2rgb(v.cor), d = v.d / 100; return px((r, g, b, o) => { o[0] = r * (1 - d) + ((r * c[0]) / 255) * d; o[1] = g * (1 - d) + ((g * c[1]) / 255) * d; o[2] = b * (1 - d) + ((b * c[2]) / 255) * d; if (v.lum) { const x = 0.299 * (r - o[0]) + 0.587 * (g - o[1]) + 0.114 * (b - o[2]); o[0] += x; o[1] += x; o[2] += x; } }); } },
  channelMixer: { nome: 'Misturador de canais', campos: [{ k: 'saida', tipo: 'lista', rotulo: 'Canal de saída', opcoes: CANAIS.slice(1), padrao: 'r' }, F('vr', 'Vermelho', -200, 200, 100, { sufixo: '%' }), F('vg', 'Verde', -200, 200, 0, { sufixo: '%' }), F('vb', 'Azul', -200, 200, 0, { sufixo: '%' }), F('k', 'Constante', -200, 200, 0, { sufixo: '%' }), { k: 'mono', tipo: 'caixa', rotulo: 'Monocromático' }],
    padrao: { saidas: { r: [100, 0, 0, 0], g: [0, 100, 0, 0], b: [0, 0, 100, 0] } },
    fn: (v) => { const s = { r: [100, 0, 0, 0], g: [0, 100, 0, 0], b: [0, 0, 100, 0], ...(v.saidas || {}), [v.saida || 'r']: [v.vr, v.vg, v.vb, v.k] }, A = v.mono ? [s[v.saida || 'r'], s[v.saida || 'r'], s[v.saida || 'r']] : [s.r, s.g, s.b]; return px((r, g, b, o) => { for (let i = 0; i < 3; i++) { const m = A[i]; o[i] = (r * m[0] + g * m[1] + b * m[2]) / 100 + 2.55 * m[3]; } }); } },
  colorLookup: { nome: 'Pesquisa de cores', campos: [{ k: 'cubo', tipo: 'custom', rotulo: 'Arquivo .cube' }], editor: 'cubo',
    fn: (v) => { const q = v.cubo; if (!q?.n) return () => {}; const n = q.n, T = q.t, at = (i, j, k, c) => T[(Math.min(n - 1, k) * n * n + Math.min(n - 1, j) * n + Math.min(n - 1, i)) * 3 + c];
      return px((r, g, b, o) => { const x = (r / 255) * (n - 1), y = (g / 255) * (n - 1), z = (b / 255) * (n - 1), i = x | 0, j = y | 0, k = z | 0, u = x - i, w = y - j, s = z - k;
        for (let c = 0; c < 3; c++) { const l = (K) => (at(i, j, K, c) * (1 - u) + at(i + 1, j, K, c) * u) * (1 - w) + (at(i, j + 1, K, c) * (1 - u) + at(i + 1, j + 1, K, c) * u) * w; o[c] = 255 * (l(k) * (1 - s) + l(k + 1) * s); } }); } },
  invert: { nome: 'Inverter', campos: [], fn: () => porLut(lut((i) => 255 - i)) },
  posterize: { nome: 'Posterizar', campos: [F('n', 'Níveis', 2, 255, 4)], fn: (v) => porLut(lut((i) => (Math.floor((i / 256) * v.n) / (v.n - 1)) * 255)) },
  threshold: { nome: 'Limiar', campos: [F('n', 'Nível do limiar', 1, 255, 128)], fn: (v) => px((r, g, b, o) => { o[0] = o[1] = o[2] = 0.299 * r + 0.587 * g + 0.114 * b + 1e-6 >= v.n ? 255 : 0; }) },
  gradientMap: { nome: 'Mapa de degradê', campos: [{ k: 'g', tipo: 'degrade', rotulo: 'Degradê', padrao: [{ p: 0, c: '#000000' }, { p: 1, c: '#ffffff' }] }, { k: 'inv', tipo: 'caixa', rotulo: 'Inverter' }],
    fn: (v) => { const t = rampa(v.g); return px((r, g, b, o) => { let l = Math.round(0.299 * r + 0.587 * g + 0.114 * b); if (v.inv) l = 255 - l; l *= 4; o[0] = t[l]; o[1] = t[l + 1]; o[2] = t[l + 2]; }); } },
  selectiveColor: { nome: 'Cor seletiva', campos: [{ k: 'cor', tipo: 'lista', rotulo: 'Cores', opcoes: CORSEL, padrao: 'r' }, F('c', 'Ciano', -100, 100, 0, { sufixo: '%' }), F('m', 'Magenta', -100, 100, 0, { sufixo: '%' }), F('y', 'Amarelo', -100, 100, 0, { sufixo: '%' }), F('k', 'Preto', -100, 100, 0, { sufixo: '%' }), { k: 'rel', tipo: 'lista', rotulo: 'Método', opcoes: [['r', 'Relativo'], ['a', 'Absoluto']], padrao: 'r' }],
    padrao: { cores: {} },
    fn: (v) => { const t = Object.entries({ ...(v.cores || {}), [v.cor || 'r']: [v.c, v.m, v.y, v.k] }).filter(([, x]) => x.some(Boolean)); return px((r, g, b, o) => {
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), md = r + g + b - mx - mn, S = [r, g, b], d = [0, 0, 0];
      for (const [k, x] of t) {
        const P = { r: mx === r, g: mx === g, b: mx === b, c: mn === r, m: mn === g, y: mn === b }[k];
        const w = k === 'w' ? (mn > 128 ? (mn - 128) * 2 : 0) : k === 'k' ? (mx < 128 ? (128 - mx) * 2 : 0) : k === 'n' ? 255 - (Math.abs(mx - 128) + Math.abs(mn - 128)) : P ? ('rgb'.includes(k) ? mx - md : md - mn) : 0;
        if (w <= 0) continue;
        for (let i = 0; i < 3; i++) { const a = (-1 - x[i] / 100) * (x[3] / 100) - x[i] / 100; d[i] += Math.min(S[i] / 255, Math.max(S[i] / 255 - 1, a * (v.rel === 'a' ? 1 : 1 - S[i] / 255))) * w; }
      }
      for (let i = 0; i < 3; i++) o[i] = S[i] + d[i]; }); } },
  shadowsHighlights: { nome: 'Sombras/Realces', soMenu: true, campos: [F('s', 'Sombras', 0, 100, 35, { sufixo: '%' }), F('h', 'Realces', 0, 100, 0, { sufixo: '%' }), F('c', 'Contraste de tons médios', -100, 100)],
    fn: (v) => porLut(lut((i) => { const x = i / 255, y = x + (v.s / 100) * 0.9 * x * (1 - x) ** 3 * 2 - (v.h / 100) * 0.9 * (1 - x) * x ** 3 * 2; return 255 * (y + (v.c / 100) * 0.8 * (y - 0.5) * (1 - Math.abs(2 * y - 1))); })) },
  desaturate: { nome: 'Remover saturação', soMenu: true, campos: [], fn: () => px((r, g, b, o) => { o[0] = o[1] = o[2] = (Math.max(r, g, b) + Math.min(r, g, b)) / 2; }) },
  hdrToning: { nome: 'Tons HDR', soMenu: true, campos: [F('g', 'Gama', 0.1, 3, 1, { passo: 0.01 }), F('e', 'Exposição', -4, 4, 0, { passo: 0.01 }), F('d', 'Detalhe', -100, 100, 30, { sufixo: '%' }), F('vib', 'Vibração', -100, 100), F('sat', 'Saturação', -100, 100, 20)],
    fn: (v) => { const a = AJUSTES.exposure.fn({ exposicao: v.e, deslocamento: 0, gama: v.g }), b = AJUSTES.shadowsHighlights.fn({ s: Math.max(0, v.d), h: Math.max(0, v.d), c: v.d }), c = AJUSTES.vibrance.fn({ vibracao: v.vib, saturacao: v.sat }); return (d) => { a(d); b(d); c(d); }; } },
  replaceColor: { nome: 'Substituir cor', soMenu: true, campos: [{ k: 'cor', tipo: 'cor', rotulo: 'Cor original', padrao: '#ff0000' }, F('t', 'Difusão', 0, 200, 40), F('h', 'Matiz', -180, 180), F('s', 'Saturação', -100, 100), F('l', 'Luminosidade', -100, 100)],
    fn: (v) => { const c = rgb2lab(...hex2rgb(v.cor)), f = AJUSTES.hueSaturation.fn({ faixa: 'mestre', h: v.h, s: v.s, l: v.l }), q = new Uint8ClampedArray(4); return px((r, g, b, o) => { const x = rgb2lab(r, g, b), d = Math.hypot(x[0] - c[0], x[1] - c[1], x[2] - c[2]), k = Math.max(0, Math.min(1, (v.t * 0.6 - d) / Math.max(1, v.t * 0.2))); o[0] = r; o[1] = g; o[2] = b; if (k > 0) { q[0] = r; q[1] = g; q[2] = b; q[3] = 255; f(q); for (let i = 0; i < 3; i++) o[i] += (q[i] - o[i]) * k; } }); } },
};
export const valoresPadrao = (id) => { const a = AJUSTES[id], v = JSON.parse(JSON.stringify(a.padrao || {})); for (const c of a.campos || []) if (c.k) v[c.k] = c.padrao ?? (c.tipo === 'caixa' ? false : 0); return v; };

/** Histogramas { r, g, b, l } de um buffer RGBA (pesado pela máscara, se houver). */
export function histograma(d, sel) { const h = { r: new Float64Array(256), g: new Float64Array(256), b: new Float64Array(256), l: new Float64Array(256), n: 0 }; for (let i = 0, p = 0; i < d.length; i += 4, p++) { if (!d[i + 3] || (sel && !sel[p])) continue; h.r[d[i]]++; h.g[d[i + 1]]++; h.b[d[i + 2]]++; h.l[(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] + 0.5) | 0]++; h.n++; } return h; }
const pontas = (h, n, corte = 0.001) => { const c = n * corte; let a = 0, b = 255, s = 0; while (a < 255 && (s += h[a]) <= c) a++; s = 0; while (b > a && (s += h[b]) <= c) b--; return [a, b]; };
/** Tom automático (por canal), Contraste automático (comum) e Cor automática (por canal + neutro) → valores de Níveis. */
export function automatico(d, tipo, sel) {
  const h = histograma(d, sel), v = valoresPadrao('levels'); if (!h.n) return v;
  if (tipo === 'contraste') { const p = ['r', 'g', 'b'].map((c) => pontas(h[c], h.n)); v.rgb = [Math.min(...p.map((x) => x[0])), 1, Math.max(...p.map((x) => x[1])), 0, 255]; return v; }
  for (const c of ['r', 'g', 'b']) { const [a, b] = pontas(h[c], h.n); let g = 1; if (tipo === 'cor') { let s = 0; for (let i = 0; i < 256; i++) s += h[c][i] * Math.min(1, Math.max(0, (i - a) / Math.max(1, b - a))); const m = s / h.n; if (m > 0.02 && m < 0.98) g = Math.min(2.5, Math.max(0.4, Math.log(m) / Math.log(0.5))); } v[c] = [a, g, b, 0, 255]; }
  return v;
}
export function equalizar(d, sel) { const h = histograma(d, sel), t = new Uint8ClampedArray(256); let s = 0; for (let i = 0; i < 256; i++) { s += h.l[i]; t[i] = (s / (h.n || 1)) * 255; } return porLut(t); }
/** Corresponder cor: média e desvio em Lab da origem. */
export function corresponder(dest, orig) {
  const est = (d) => { const m = [0, 0, 0], q = [0, 0, 0]; let n = 0; const st = Math.max(1, Math.floor(d.length / 4 / 40000)) * 4; for (let i = 0; i < d.length; i += st) { if (!d[i + 3]) continue; const l = rgb2lab(d[i], d[i + 1], d[i + 2]); for (let c = 0; c < 3; c++) { m[c] += l[c]; q[c] += l[c] ** 2; } n++; } n = n || 1; return m.map((x, c) => [x / n, Math.sqrt(Math.max(0, q[c] / n - (x / n) ** 2))]); };
  const a = est(dest), b = est(orig);
  return px((r, g, bl, o) => { const l = rgb2lab(r, g, bl).map((x, c) => (x - a[c][0]) * (b[c][1] / (a[c][1] || 1)) + b[c][0]), c = lab2rgb(...l); o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; });
}
export function lerCube(txt) { let n = 0; const t = []; for (const l of txt.split(/\r?\n/)) { const m = /^LUT_3D_SIZE\s+(\d+)/.exec(l); if (m) n = +m[1]; else if (/^[-\d.]/.test(l.trim())) t.push(...l.trim().split(/\s+/).slice(0, 3).map(Number)); } if (n < 2 || n > 65 || t.length < n ** 3 * 3) throw new Error('Arquivo .cube sem tabela 3D válida.'); return { n, t: t.slice(0, n ** 3 * 3) }; }
