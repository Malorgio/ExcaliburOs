// Leitura e gravação de .psd (formato público descrito na documentação de arquivos do formato). 8 bits RGB na escrita;
// na leitura também 16 bits, tons de cinza e CMYK (convertidos). O que o PSD comum não guarda do nosso jeito (texto
// editável, formas, estilos) vai num recurso próprio (id 4321), que outros programas ignoram.
import { Plano, dePixels } from './plano.js';
import { camada, compor, novoDoc } from './doc.js';
import { cmyk2rgb } from '../cor.js';

const MODO = { normal: 'norm', dissolver: 'diss', escurecer: 'dark', multiplicacao: 'mul ', superexposicaoCor: 'idiv', superexposicaoLinear: 'lbrn', corEscura: 'dkCl', clarear: 'lite', divisao: 'scrn', subexposicaoCor: 'div ', subexposicaoLinear: 'lddg', corClara: 'lgCl', sobrepor: 'over', luzIndireta: 'sLit', luzDireta: 'hLit', luzBrilhante: 'vLit', luzLinear: 'lLit', luzPontual: 'pLit', misturaSolida: 'hMix', diferenca: 'diff', exclusao: 'smud', subtrair: 'fsub', dividir: 'fdiv', matiz: 'hue ', saturacao: 'sat ', cor: 'colr', luminosidade: 'lum ', passar: 'pass' };
const DEMODO = Object.fromEntries(Object.entries(MODO).map(([a, b]) => [b, a]));

class Esc {
  constructor() { this.b = new Uint8Array(1 << 20); this.n = 0; }
  cabe(k) { if (this.n + k > this.b.length) { const q = new Uint8Array(Math.max(this.b.length * 2, this.n + k)); q.set(this.b.subarray(0, this.n)); this.b = q; } }
  u8(v) { this.cabe(1); this.b[this.n++] = v; } u16(v) { this.cabe(2); this.b[this.n++] = v >> 8; this.b[this.n++] = v; } u32(v) { this.u16(v >>> 16); this.u16(v & 65535); }
  s(t) { for (let i = 0; i < t.length; i++) this.u8(t.charCodeAt(i)); } bytes(a) { this.cabe(a.length); this.b.set(a, this.n); this.n += a.length; }
  /** Bloco com tamanho de 4 bytes na frente. */
  bloco(f, pad = 2) { const p = this.n; this.u32(0); f(); while ((this.n - p) % pad) this.u8(0); const t = this.n - p - 4; this.b[p] = t >>> 24; this.b[p + 1] = t >>> 16; this.b[p + 2] = t >>> 8; this.b[p + 3] = t; }
  uni(t) { this.u32(t.length); for (let i = 0; i < t.length; i++) this.u16(t.charCodeAt(i)); }
  fim() { return this.b.subarray(0, this.n); }
}
/** PackBits de uma linha. */
export function empacotar(l) { const o = []; let i = 0; while (i < l.length) { let r = 1; while (r < 128 && i + r < l.length && l[i + r] === l[i]) r++; if (r > 2) { o.push(257 - r, l[i]); i += r; continue; } const s = i; i += r; while (i < l.length && i - s < 128 && !(l[i] === l[i + 1] && l[i] === l[i + 2])) i++; if (i - s > 128) i = s + 128; o.push(i - s - 1); for (let k = s; k < i; k++) o.push(l[k]); } return o; }
export function desempacotar(b, p, fim, out, o, n) { const f = o + n; while (p < fim && o < f) { const c = b[p++]; if (c < 128) { for (let k = 0; k <= c && o < f; k++) out[o++] = b[p++]; } else if (c > 128) { const v = b[p++]; for (let k = 0; k < 257 - c && o < f; k++) out[o++] = v; } } return p; }
function canalRLE(d, w, h, n, c) { const l = [], lin = new Uint8Array(w); let t = 0; for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) lin[x] = d[(y * w + x) * n + c]; const q = empacotar(lin); l.push(q); t += q.length; } return { l, tam: 2 + 2 * h + t }; }

export function b64(u) { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); }
export const deB64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
/** Objeto inteligente no recurso próprio: o conteúdo vai como outro .psd dentro deste. */
function guardaSo(so) { const { doc, fm, pend, rodando, ...r } = so, l = fm?.limites(); void pend; void rodando; return { ...r, psd: b64(gravarPsd(doc)), ...(fm ? { fmB: { f: fm.fundo, ...(l || {}), b: l ? b64(fm.ler(l.x, l.y, l.w, l.h)) : '' } } : {}) }; }
const CAMPOS = ['vars', 'txt', 'forma', 'cheia', 'aj', 'est', 'estVis', 'cor', 'fundo', 'aberto', 'maskLig', 'trava', 'caminho', 'visParc', 'elo', 'quadro'];
export function gravarPsd(doc) {
  const e = new Esc(); e.s('8BPS'); e.u16(1); e.bytes(new Uint8Array(6)); e.u16(4); e.u32(doc.h); e.u32(doc.w); e.u16(8); e.u16(3); e.u32(0);
  const plano = [], an = (l) => l.forEach((c) => { if (c.filhos) { plano.push({ fim: true, c }); an(c.filhos); } plano.push({ c }); }); an(doc.camadas);
  const extra = { versao: 1, doc: { ...(doc.modo ? { modo: doc.modo, pal: doc.pal } : {}), ...(doc.escala ? { escala: doc.escala } : {}), ...(doc.conjuntos?.length ? { conjuntos: doc.conjuntos } : {}), ...(doc.recursos ? { recursos: true } : {}), ...(doc.registroHist?.length ? { registroHist: doc.registroHist } : {}), guias: doc.guias, caminhos: doc.caminhos, contagem: doc.contagem, notas: doc.notas, estTx: doc.estTx || [], comps: (doc.comps || []).map((c) => ({ ...c, c: c.c.map((x) => ({ ...x, id: plano.findIndex((p) => !p.fim && p.c.id === x.id) })) })) }, camadas: plano.map((p) => (p.fim ? null : { ...Object.fromEntries(CAMPOS.filter((k) => p.c[k] !== undefined && p.c[k] !== null).map((k) => [k, p.c[k]])), ...(p.c.so ? { so: guardaSo(p.c.so) } : {}), ...(p.c.vm ? { vm: { ...p.c.vm, p: undefined } } : {}), ...(p.c.pb ? { pb: { ...p.c.pb, x: p.c.pb.x + p.c.x, y: p.c.pb.y + p.c.y } } : {}) })) }; // prancheta (#176): absoluta, o grupo volta com x = y = 0
  e.bloco(() => {
    const rec = (id, f) => { e.s('8BIM'); e.u16(id); e.u16(0); const p = e.n; e.u32(0); f(); const t = e.n - p - 4; e.b.set([t >>> 24, t >>> 16, t >>> 8, t], p); if (t % 2) e.u8(0); };
    rec(1005, () => { for (let i = 0; i < 2; i++) { e.u16(Math.floor(doc.res)); e.u16(Math.round((doc.res % 1) * 65536)); e.u16(1); e.u16(1); } });
    rec(1032, () => { e.u32(1); e.u32(576); e.u32(576); e.u32(doc.guias.length); for (const g of doc.guias) { e.u32(Math.round(g.p * 32)); e.u8(g.v ? 0 : 1); } });
    rec(4321, () => e.bytes(new TextEncoder().encode(JSON.stringify(extra))));
  }, 1);
  e.bloco(() => {
    e.bloco(() => {
      const R = plano.map((p) => {
        const c = p.c, l = (!p.fim && c.px?.limites()) || { x: 0, y: 0, w: 0, h: 0 }, d = l.w ? c.px.ler(l.x, l.y, l.w, l.h) : null;
        const canais = [3, 0, 1, 2].map((k) => ({ id: k === 3 ? -1 : k, ...(d ? canalRLE(d, l.w, l.h, 4, k) : { l: null, tam: 2 }) })); let m = null;
        if (!p.fim && c.mask) { const q = c.mask.limites(); m = q ? { ...q, f: c.mask.fundo } : { x: 0, y: 0, w: 0, h: 0, f: c.mask.fundo }; canais.push({ id: -2, ...(m.w ? canalRLE(c.mask.ler(m.x, m.y, m.w, m.h), m.w, m.h, 1, 0) : { l: null, tam: 2 }) }); }
        return { ...p, l: { ...l, x: l.x + c.x, y: l.y + c.y }, canais, m };
      });
      e.u16(R.length);
      for (const r of R) {
        const c = r.c; e.u32(r.l.y); e.u32(r.l.x); e.u32(r.l.y + r.l.h); e.u32(r.l.x + r.l.w); e.u16(r.canais.length); for (const k of r.canais) { e.u16(k.id & 65535); e.u32(k.tam); }
        e.s('8BIM'); e.s(r.fim ? 'norm' : MODO[c.modo] === 'pass' ? 'pass' : MODO[c.modo] || 'norm'); e.u8(Math.round((r.fim ? 1 : c.op) * 255)); e.u8(c.clip && !r.fim ? 1 : 0); e.u8((c.vis || r.fim ? 0 : 2) | (c.trava?.t ? 1 : 0) | 8 | (c.aj || r.fim || c.filhos ? 16 : 0)); e.u8(0);
        e.bloco(() => {
          if (r.m) { e.u32(20); const m = r.m; e.u32(m.y + c.my); e.u32(m.x + c.mx); e.u32(m.y + c.my + m.h); e.u32(m.x + c.mx + m.w); e.u8(m.f); e.u8(c.maskOn ? 0 : 2); e.u16(0); } else e.u32(0);
          e.u32(0); const nome = r.fim ? '</Layer group>' : c.nome, a = nome.replace(/[^\x20-\x7e]/g, '_').slice(0, 250); e.u8(a.length); e.s(a); for (let i = a.length + 1; i % 4; i++) e.u8(0);
          const info = (k, f) => { e.s('8BIM'); e.s(k); e.bloco(f, 2); };
          info('luni', () => e.uni(nome)); if (!r.fim) info('iOpa', () => { e.u8(Math.round(c.fill * 255)); e.u8(0); e.u16(0); });
          if (r.fim) info('lsct', () => e.u32(3)); else if (c.filhos) info('lsct', () => { e.u32(c.aberto ? 1 : 2); e.s('8BIM'); e.s(MODO[c.modo] || 'pass'); });
          if (!r.fim && c.vm?.subs.length) info('vmsk', () => { const fx = (n) => { const q = Math.round(n * 16777216); e.u32(q >>> 0); }, ox = c.x + (c.vm.x || 0), oy = c.y + (c.vm.y || 0), z = (n) => e.bytes(new Uint8Array(n)); e.u32(3); e.u32(c.vm.on === false ? 4 : 0); e.u16(6); z(24); e.u16(8); z(24); for (const s of c.vm.subs) { e.u16(s.f ? 0 : 3); e.u16(s.p.length); e.u16(0); z(20); for (const q of s.p) { e.u16(s.f ? 2 : 5); for (const [x, y] of [[q.ix, q.iy], [q.x, q.y], [q.ox, q.oy]]) { fx((y + oy) / doc.h); fx((x + ox) / doc.w); } } } });
          const v = c.aj?.v; if (!r.fim && c.aj) ({ invert: () => info('nvrt', () => {}), posterize: () => info('post', () => { e.u16(v.n); e.u16(0); }), threshold: () => info('thrs', () => { e.u16(v.n); e.u16(0); }), brightnessContrast: () => info('brit', () => { e.u16(v.brilho & 65535); e.u16(v.contraste & 65535); e.u16(127); e.u8(0); e.u8(0); }),
            levels: () => info('levl', () => { e.u16(2); for (let i = 0; i < 29; i++) { const q = v[['rgb', 'r', 'g', 'b'][i]] || [0, 1, 255, 0, 255]; e.u16(q[0]); e.u16(q[2]); e.u16(q[3]); e.u16(q[4]); e.u16(Math.round(q[1] * 100)); } }) }[c.aj.id] || (() => {}))();
        }, 2);
      }
      for (const r of R) for (const k of r.canais) { if (!k.l) { e.u16(0); continue; } e.u16(1); for (const q of k.l) e.u16(q.length); for (const q of k.l) e.bytes(q); }
    }, 2);
    e.u32(0);
  }, 1);
  const f = compor(doc), C = [0, 1, 2, 3].map((k) => canalRLE(f, doc.w, doc.h, 4, k)); e.u16(1); for (const c of C) for (const q of c.l) e.u16(q.length); for (const c of C) for (const q of c.l) e.bytes(q);
  return e.fim();
}

export function lerPsd(buf) {
  const b = new Uint8Array(buf.buffer ? buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) : buf); let p = 0;
  const u8 = () => b[p++], u16 = () => (b[p++] << 8) | b[p++], i16 = () => (u16() << 16) >> 16, i32 = () => (u16() << 16) | u16(), u32 = () => i32() >>> 0, s = (n) => { let t = ''; for (let i = 0; i < n; i++) t += String.fromCharCode(b[p++]); return t; };
  if (s(4) !== '8BPS' || u16() !== 1) throw new Error('Este arquivo não é um .psd que o Foto consiga ler.');
  p += 6; const nc = u16(), h = u32(), w = u32(), bits = u16(), modo = u16(); if (![8, 16].includes(bits)) throw new Error(`Imagem de ${bits} bits por canal ainda não é suportada.`); if (![1, 3, 4].includes(modo)) throw new Error('Modo de cor deste .psd ainda não é suportado.'); if (w * h > 120e6) throw new Error('Imagem grande demais para editar aqui (mais de 120 megapixels).');
  { const t = u32(); p += t; } const doc = { ...novoDoc({ w: 1, h: 1 }), w, h, camadas: [] }; let extra = null;
  { const fim = u32() + p; while (p < fim - 8) { if (s(4) !== '8BIM') break; const id = u16(), n = u8(); p += n + ((n + 1) % 2); const t = u32(), q = p; if (id === 1005) doc.res = u32() / 65536; else if (id === 4321) { try { extra = JSON.parse(new TextDecoder().decode(b.subarray(q, q + t))); } catch { extra = null; } } else if (id === 1032 && t > 16) { p += 12; const n2 = u32(); for (let i = 0; i < n2 && i < 999; i++) { const P = i32() / 32; doc.guias.push({ p: P, v: !u8() }); } } p = q + t + (t % 2); } p = fim; }
  const Bp = bits / 8;
  const canal = (cw, ch, comp, fim, tams) => { const o = new Uint8Array(cw * ch); if (comp === 0) { for (let i = 0; i < o.length; i++, p += Bp) o[i] = b[p]; } else if (comp === 1) { const lin = new Uint8Array(cw * Bp); for (let y = 0; y < ch; y++) { const f = p + tams[y]; if (Bp === 1) desempacotar(b, p, f, o, y * cw, cw); else { desempacotar(b, p, f, lin, 0, lin.length); for (let x = 0; x < cw; x++) o[y * cw + x] = lin[x * 2]; } p = f; } } else throw new Error('Compressão ZIP deste .psd ainda não é suportada.'); return o; };
  const juntar = (C, n, alfa) => { const o = new Uint8ClampedArray(n * 4); for (let i = 0; i < n; i++) { if (modo === 1) o[i * 4] = o[i * 4 + 1] = o[i * 4 + 2] = C[0]?.[i] ?? 0; else if (modo === 4) { const q = cmyk2rgb(...[0, 1, 2, 3].map((k) => 100 - (C[k]?.[i] ?? 255) / 2.55)); o[i * 4] = q[0]; o[i * 4 + 1] = q[1]; o[i * 4 + 2] = q[2]; } else { o[i * 4] = C[0]?.[i] ?? 0; o[i * 4 + 1] = C[1]?.[i] ?? 0; o[i * 4 + 2] = C[2]?.[i] ?? 0; } o[i * 4 + 3] = alfa ? alfa[i] : 255; } return o; };
  const fimLM = u32() + p; const recs = [];
  if (fimLM > p) { const fimL = u32() + p; if (fimL > p) {
    const n = Math.abs(i16());
    for (let i = 0; i < n; i++) {
      const y = i32(), x = i32(), y2 = i32(), x2 = i32(), r = { x, y, w: x2 - x, h: y2 - y, canais: [] }; const k = u16(); for (let j = 0; j < k; j++) r.canais.push({ id: i16(), tam: u32() });
      s(4); r.modo = DEMODO[s(4)] || 'normal'; r.op = u8() / 255; r.clip = !!u8(); const fl = u8(); r.vis = !(fl & 2); r.tt = !!(fl & 1); p++; const ex = u32() + p, mt = u32(), mq = p;
      if (mt) { const my = i32(), mx = i32(), my2 = i32(), mx2 = i32(); r.m = { x: mx, y: my, w: mx2 - mx, h: my2 - my, f: u8(), off: !!(u8() & 2) }; } p = mq + mt; const fx = u32(); p += fx; const nl = u8(); r.nome = s(nl); p += (4 - ((nl + 1) % 4)) % 4; r.fill = 1;
      while (p < ex - 11) { const sg = s(4); if (sg !== '8BIM' && sg !== '8B64') break; const key = s(4), t = u32(), q = p; if (key === 'luni') { const L = u32(); r.nome = ''; for (let j = 0; j < L; j++) r.nome += String.fromCharCode(u16()); r.nome = r.nome.replace(/\0+$/, ''); } else if (key === 'lsct') { r.sec = u32(); if (t >= 12) { s(4); r.modo = DEMODO[s(4)] || r.modo; } } else if (key === 'iOpa') r.fill = u8() / 255; else if (key === 'vmsk' || key === 'vsms') { u32(); const fl2 = u32(), subs = []; while (p + 26 <= q + t) { const z = p, tp = u16(); if (tp === 0 || tp === 3) subs.push({ f: tp === 0, p: [] }); else if ([1, 2, 4, 5].includes(tp) && subs.length) { const v = [0, 1, 2, 3, 4, 5].map(() => i32() / 16777216); subs[subs.length - 1].p.push({ x: v[3] * w, y: v[2] * h, ix: v[1] * w, iy: v[0] * h, ox: v[5] * w, oy: v[4] * h }); } p = z + 26; } if (subs.length) r.vm = { subs, on: !(fl2 & 4), lig: !(fl2 & 2) }; } else if (key === 'nvrt') r.aj = { id: 'invert', v: {} }; else if (key === 'post') r.aj = { id: 'posterize', v: { n: u16() } }; else if (key === 'thrs') r.aj = { id: 'threshold', v: { n: u16() } }; else if (key === 'brit' && t >= 4) { const a = i16(), c = i16(); r.aj = { id: 'brightnessContrast', v: { brilho: a, contraste: c, legado: false } }; } else if (key === 'levl') { u16(); const v = {}; for (const c of ['rgb', 'r', 'g', 'b']) { const a = u16(), z = u16(), c2 = u16(), d = u16(), g = u16(); v[c] = [a, g / 100, z, c2, d]; } r.aj = { id: 'levels', v }; } else if (/^(curv|hue2|expA|blnc|blwh|phfl|mixr|clrL|grdm|selc|vibA)$/.test(key)) r.naoLido = true; else if (key === 'TySh') r.texto = true; p = q + t + (t % 2); } p = ex; recs.push(r);
    }
    for (const r of recs) { const C = {}; let alfa = null, mk = null; for (const k of r.canais) { const ini = p, f = p + k.tam, m = k.id === -2 ? r.m : r; if (!m || m.w <= 0 || m.h <= 0 || k.tam <= 2) { p = f; continue; } const comp = u16(); let tams; if (comp === 1) { tams = []; for (let y = 0; y < m.h; y++) tams.push(u16()); } const d = canal(m.w, m.h, comp, f, tams); if (k.id === -1) alfa = d; else if (k.id === -2) mk = d; else if (k.id >= 0) C[k.id] = d; p = ini + k.tam; } if (r.w > 0 && r.h > 0) r.px = dePixels(r.w, r.h, juntar(C, r.w * r.h, alfa), 4, r.x, r.y); if (r.m) { r.mask = new Plano(1, r.m.f); if (mk) r.mask.gravar(r.m.x, r.m.y, r.m.w, r.m.h, mk); } }
  } }
  p = fimLM; const pilha = [doc.camadas]; const avisos = [];
  const feitas = [];
  recs.forEach((r, i) => {
    if (r.sec === 3) { pilha.push([]); return; }
    const x = extra?.camadas?.[i] || {}, base = { nome: r.nome || 'Camada', vis: r.vis, op: r.op, fill: r.fill, modo: r.modo, clip: r.clip, mask: r.mask || null, maskOn: !r.m?.off, ...(r.vm ? { vm: r.vm } : {}), trava: r.tt ? { t: true } : {}, ...x };
    let c; if (r.sec === 1 || r.sec === 2) c = camada({ tipo: 'grupo', aberto: r.sec === 1, ...base, filhos: pilha.length > 1 ? pilha.pop() : [] }); else if (x.aj || r.aj) c = camada({ tipo: 'ajuste', ...base, aj: x.aj || r.aj }); else if (x.cheia) c = camada({ tipo: 'cheia', ...base }); else c = camada({ tipo: x.txt ? 'texto' : x.forma ? 'forma' : 'px', ...base, px: r.px || new Plano(4) });
    if (r.naoLido && !x.aj) avisos.push(`Camada de ajuste “${c.nome}” não pôde ser lida e ficou vazia.`); else if (r.texto && !x.txt) avisos.push(`O texto “${c.nome}” veio como pixels.`);
    feitas[i] = c; pilha[pilha.length - 1].push(c);
  });
  while (pilha.length > 1) pilha[pilha.length - 2].push(...pilha.pop());
  if (!doc.camadas.length) { const comp = u16(), C = []; let t = null; if (comp === 1) { t = []; for (let i = 0; i < nc; i++) { t[i] = []; for (let y = 0; y < h; y++) t[i].push(u16()); } } for (let i = 0; i < nc; i++) C.push(canal(w, h, comp, 0, t?.[i])); const nb = modo === 1 ? 1 : modo === 4 ? 4 : 3; doc.camadas.push(camada({ nome: 'Plano de Fundo', fundo: nc === nb, px: dePixels(w, h, juntar(C, w * h, nc > nb ? C[nb] : null)) })); }
  if (extra?.doc) { Object.assign(doc, extra.doc); if (doc.comps) doc.comps = doc.comps.map((q) => ({ ...q, c: q.c.filter((z) => feitas[z.id]).map((z) => ({ ...z, id: feitas[z.id].id })) })); }
  doc.ativas = [doc.camadas[doc.camadas.length - 1].id]; doc.avisos = avisos; return doc;
}
