// Composição do texto: matéria → linhas dentro dos quadros encadeados. Colunas, recuos, justificação, hifenização,
// capitulares, listas, tabulações, texto em contorno, grade de linha de base e tabelas. A medida do texto vem de fora.
import * as T from './texto.js';
import { X } from './texto.js';
const QUEBRAS = { [X.coluna]: 'coluna', [X.quadro]: 'quadro', [X.novaPagina]: 'pagina', [X.impar]: 'impar', [X.par]: 'par' };
export const cssDe = (c, k = 1) => `${c.it ? 'italic ' : ''}${c.peso} ${+(c.tam * k).toFixed(3)}px "${c.fonte}", sans-serif`;
export const TAV = { supT: 58.3, supP: 33.3, subT: 58.3, subP: 33.3, vers: 70 };
const tav = (d) => ({ ...TAV, ...d?.tav }), escala = (c, d) => (c.pos === 'normal' ? 1 : (c.pos === 'sub' ? tav(d).subT : tav(d).supT) / 100);

export const ON = { ini: 1, est: '1', pref: '', suf: '', esp: 8, ent: 2, regua: true, esq: 0.5, cor: '#000000', larg: 72 };
const ROM = [[10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
export const rotN = (d, n) => { const o = { ...ON, ...d.optN }; n += o.ini - 1; let t = String(n); if (o.est === '*') t = '*'.repeat(n); else if (o.est === 'a') { t = ''; for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) t = String.fromCharCode(97 + ((k - 1) % 26)) + t; } else if (o.est === 'i') { t = ''; let k = n; for (const [v, s] of ROM) while (k >= v) { t += s; k -= v; } } return o.pref + t + o.suf; };
/** Parágrafo → peças. Uma palavra pode ter várias peças (estilos diferentes); `fim` diz se a linha pode quebrar depois. */
function pecas(d, p, env, ctx) { // ctx.n0: notas de rodapé antes deste parágrafo
  const o = []; let pos = 0, nn = ctx.n0 || 0; for (const r of p.r) {
    const c = T.atrC(d, p, r), k = escala(c, d), st = { ...(r.alt ? { alt: r.alt } : {}), ...(r.cond ? { cond: r.cond } : {}), c, css: cssDe(c, k), k, ent: c.ent || c.tam * 1.2, dy: c.pos === 'sup' ? (-c.tam * tav(d).supP) / 100 : c.pos === 'sub' ? (c.tam * tav(d).subP) / 100 : -c.base };
    const põe = (t, tipo, x = {}) => { let v = t, s = x.st || st; if (tipo === 'p') { if (c.caixa !== 'normal') { const u = t.toUpperCase(); v = u.length === t.length ? u : t; if (c.caixa === 'versaletes' && /\p{Ll}/u.test(t)) s = { ...st, css: cssDe(c, (k * tav(d).vers) / 100), k: (k * tav(d).vers) / 100 }; } } const w = tipo === 'n' || tipo === 'q' ? 0 : (env.medir(s.css, v) * c.eh) / 100 + (v.length * c.trk * c.tam) / 1000; o.push({ t: v, w, pos, n: x.n ?? t.length, tipo, ...x, st: s }); pos += x.n ?? t.length; };
    const oc = r.alt === 'd' || (r.cond && d.cond?.some((z) => z.id === r.cond && !z.vis)); if (oc) { if (r.t) o.push({ t: '', w: 0, st, pos, n: r.t.length, tipo: 'p' }); pos += r.t.length; continue; }
    for (const m of r.t.matchAll(/ +|\t|\n|[-]||[-]|[-]|[^ \t\n---]+/g)) {
      const t = m[0], f = t[0]; if (f === ' ') for (let i = 0; i < t.length; i++) põe(' ', 'e'); else if (f === '\t' || f === X.tabD) põe('', 't', { n: 1, dir: f === X.tabD }); else if (f === '\n') põe('', 'n', { n: 1 }); else if (QUEBRAS[f]) põe('', 'q', { n: 1, q: QUEBRAS[f] }); else if (f >= X.pagina && f <= X.secao) põe(ctx.marca?.(f) ?? '#', 'p', { n: 1, mk: true });
      else if (f === X.nota) { const k2 = escala({ pos: 'sup' }, d); põe(ctx.semN ? '*' : rotN(d, ++nn), 'p', { n: 1, mk: true, nota: r.x, num: nn, st: { ...st, css: cssDe(c, k2), k: k2, dy: (-c.tam * tav(d).supP) / 100 } }); }
      else if (f === X.ancora) { const b = ctx.ancora?.(r.x); põe('', 'p', { n: 1, mk: true, anc: r.x, alt: b?.h || 0, st: b ? { ...st, ent: Math.max(st.ent, b.h + c.tam * 0.25) } : st, fim: true }); o[o.length - 1].w = b?.w || 0; }
      else if (f === X.variavel) põe(ctx.marca?.(f, r.x) ?? '', 'p', { n: 1, mk: true }); else if (f === X.marca || f === X.recuo) põe('', 'p', { n: 1, mk: true, ...(f === X.recuo ? { recuo: true } : { marca: r.x }) });
      else for (const s of t.match(c.caixa === 'versaletes' ? /[\p{Ll}]+(?:[-–—­])?|[^\p{Ll}\-–—­]+(?:[-–—­])?|[-–—­]/gu : /[^\-–—­]*[-–—­]|[^\-–—­]+/g) || []) { const su = s.endsWith('­'); põe(su ? s.slice(0, -1) : s, 'p', { n: s.length, fim: /[-–—­]$/.test(s), suave: su }); }
    }
  } return o;
}
const larg = (env, q, t) => (env.medir(q.st.css, t) * q.st.c.eh) / 100 + (t.length * q.st.c.trk * q.st.c.tam) / 1000;
const parte = (env, q, i, hif) => { const a = q.t.slice(0, i) + (hif ? '-' : ''), b = q.t.slice(i); return [{ ...q, t: a, w: larg(env, q, a), n: i, fim: true }, { ...q, t: b, w: larg(env, q, b), pos: q.pos + i, n: q.n - i }]; };

/** Enche uma linha de largura W a partir de l[i]. Devolve { pc: peças, i, hif }. */
function encher(env, l, i, W, at, ult) {
  const pc = []; let w = 0, esp = 0; const just = /^just/.test(at.al);
  while (i < l.length) {
    const q = l[i]; if (q.tipo === 'n' || q.tipo === 'q') { pc.push(q); return { pc, w, i: i + 1, forca: q.tipo }; } if (q.tipo === 'e') { pc.push(q); w += q.w; esp++; i++; continue; }
    if (q.tipo === 't') { const x = w + at._x0, seg = (() => { let s = 0, k = i + 1; for (; k < l.length && !'tnq'.includes(l[k].tipo); k++) s += l[k].w; return s; })(), dec = () => { let s = 0; for (let k = i + 1; k < l.length && !'tnq'.includes(l[k].tipo); k++) { const u = l[k].t.search(/[,.]/); if (u >= 0) return s + larg(env, l[k], l[k].t.slice(0, u)); s += l[k].w; } return s; }; let s = q.dir ? { p: W + at._x0, t: 'right' } : at.tabs.find((z) => z.p > x + 0.1) || { p: (Math.floor(x / 36 + 1e-6) + 1) * 36, t: 'left' }, v = s.p - x; if (s.t === 'right') v -= seg; else if (s.t === 'center') v -= seg / 2; else if (s.t === 'dec') v -= dec(); v = Math.max(0, v); if (w + v > W + 0.01 && pc.length) { return { pc, w, i }; } pc.push({ ...q, w: v, guia: s.l || '' }); w += v; i++; continue; }
    let j = i, g = 0; for (; j < l.length && l[j].tipo === 'p'; j++) { g += l[j].w; if (l[j].fim) { j++; break; } } const folga = just && esp ? esp * l[i].st.c.tam * 0.05 : 0;
    if (w + g <= W + folga + 0.01) { for (; i < j; i++) { pc.push(l[i]); w += l[i].w; } continue; }
    const suave = l.slice(i, j).find((z) => z.suave); void suave; if (at.hif && !q.mk && j === i + 1 && ult < 3) { const m = /^([^\p{L}]*)(\p{L}+)/u.exec(q.t); if (m) for (const s of T.silabas(m[2]).reverse()) { const [a, b] = parte(env, q, m[1].length + s, true); if (w + a.w <= W + folga) { pc.push(a); l.splice(i, 1, a, b); return { pc, w: w + a.w, i: i + 1, hif: true }; } } }
    if (pc.some((z) => z.tipo !== 'e')) return { pc, w, i }; if (g <= W) return { pc, w, i }; // palavra maior que a linha: corta nas letras
    if (q.mk) { pc.push(q); return { pc, w: w + q.w, i: i + 1 }; } let k = q.t.length; while (k > 1 && larg(env, q, q.t.slice(0, k)) > W) k--; if (k >= q.t.length) { pc.push(q); return { pc, w: w + q.w, i: i + 1 }; } if (larg(env, q, q.t.slice(0, k)) > W) return { pc: [], w: 0, i, nada: true }; const [a, b] = parte(env, q, k); l.splice(i, 1, a, b); return { pc: [a], w: a.w, i: i + 1 };
  } return { pc, w, i };
}

/**
 * areas: [{ q: id do quadro, c: coluna, x, y, w, h, vagas?(y0, y1) → [[x0, x1]], pag }]. Devolve linhas por área:
 * { x, y (linha de base), w, asc, desc, a, b, pi, pc: [{ t, x, w, st, pos, n }] } e as tabelas.
 */
export function fluxo(d, ps, areas, env, ctx = {}) {
  const vazia = () => ({ l: [], t: [], usado: 0, n: [], nh: 0 }), R = areas.map(vazia), opN = { ...ON, ...d.optN }, n0 = []; if (d.notas) { let k = 0; for (const p of ps) { n0.push(k); for (const r of p.r) if (r.x) k += r.t.split(X.nota).length - 1; } } let A = 0, y = null, ant = 0, num = 0, nl = {}, pos0 = 0; const puladas = new Set(), chk = [];
  const proxima = (tipo = 'coluna') => { const a = areas[A]; let k = A + 1; if (tipo !== 'coluna') while (k < areas.length && (areas[k].q === a.q || (tipo !== 'quadro' && areas[k].pag === a.pag) || (tipo === 'impar' && areas[k].pag % 2 === 1) || (tipo === 'par' && areas[k].pag % 2 === 0))) k++; A = k; y = null; };
  const sobra = (pi, pos) => { notas(); return { areas: R, sobra: true, pos, pi }; };
  /** Notas de rodapé: o bloco de cada uma é composto na largura da coluna; no fim, todos descem para o pé da área. */
  const bloco = (z, w) => { const r = fluxo(d, d.notas[z.nota], [{ x: 0, y: 0, w, h: 1e6 }], env, { ...ctx, n0: 0, semN: true, pre: rotN(d, z.num) + '\u2002' }); return { id: z.nota, l: r.areas[0].l, h: r.areas[0].usado + opN.ent }; };
  const notas = () => R.forEach((r, i) => { if (!r.n.length) return; const a = areas[i]; let Y = a.y + a.h - r.nh; r.regua = opN.regua ? { x: a.x, y: Y + opN.esp / 2, w: Math.min(a.w, opN.larg), e: opN.esq, c: opN.cor } : null; Y += opN.esp; for (const b of r.n) { b.x = a.x; b.y = Y; b.w = a.w; Y += b.h; } });
  for (let pi = 0; pi < ps.length; pi++) {
    const p = ps[pi], at = T.atrP(d, p), tp = T.tamP(p); if (A >= areas.length) return sobra(pi, pos0); if (at.quebra && y != null && !(chk[pi] && chk[pi].q)) { const t = at.quebra; chk[pi] = { q: true }; if (R[A].l.length || R[A].t.length) proxima(t); if (A >= areas.length) return sobra(pi, pos0); }
    const ck = { A, y, ant, num, nl: { ...nl }, n: R[A].l.length, pos0, topo: y == null }; chk[pi] = { ...chk[pi], ...ck };
    const volta = (i) => { const c = chk[i]; for (let k = c.A + 1; k < R.length; k++) R[k] = vazia(); R[c.A].n = R[c.A].n.filter((x) => x.pi < i); R[c.A].nh = R[c.A].n.reduce((s, x) => s + x.h, R[c.A].n.length ? opN.esp : 0); R[c.A].l.length = c.n; R[c.A].t = R[c.A].t.filter((x) => x.pi < i); num = c.num; nl = { ...c.nl }; ant = 0; pos0 = c.pos0; A = c.A; proxima(); puladas.add(i); };
    const li = at.lista === 'num' && at.lid ? d.listas?.find((z) => z.id === at.lid) : null;
    if (li) nl[li.id] = at.ini || nl[li.id] == null ? li.ini ?? 1 : nl[li.id] + 1; else if (at.lista === 'num') num = at.ini ? 1 : num + 1;
    if (p.tab) { const r = tabela(d, p, pi, pos0, areas, R, () => ({ A, y }), (a, b) => { A = a; y = b; }, env, ctx, at); if (!r) return sobra(pi, pos0); pos0 += tp + 1; ant = 0; continue; }
    if (tp && d.cond && p.r.every((r) => !r.t || (r.cond && d.cond.some((z) => z.id === r.cond && !z.vis)))) { pos0 += tp + 1; continue; }
    const l = pecas(d, p, env, { ...ctx, n0: n0[pi], marca: (f, id) => ctx.marca?.(f, areas[A], id) }), pre = ctx.pre && !pi ? ctx.pre : ''; let alto = 0, aqui = 0, i = 0, n = 0, hif = 0, refaz = null; if (!l.length) { const c = T.atrC(d, p, p.r[0]); l.push({ t: '', w: 0, st: { c, css: cssDe(c), k: 1, ent: c.ent || c.tam * 1.2, dy: 0 }, pos: 0, n: 0, tipo: 'p' }); }
    let cap = null; if (at.cap > 1 && tp) { const q = l.find((z) => z.tipo === 'p'); if (q && l[0] === q) { const N = Math.min(at.capN || 1, q.t.length), c = q.st.c, t = ((at.cap - 1) * q.st.ent + c.tam * 0.7) / 0.7, st = { ...q.st, css: cssDe({ ...c, tam: t }), c: { ...c, tam: t, trk: 0 }, k: 1 }, s = q.t.slice(0, N); cap = { t: s, w: env.medir(st.css, s) + c.tam * 0.12, st, pos: 0, n: N, tipo: 'p' }; if (N < q.t.length) l[0] = { ...q, t: q.t.slice(N), w: larg(env, q, q.t.slice(N)), pos: N, n: q.n - N }; else l.shift(); } }
    let vz = [], vy = 0;
    while (i < l.length || (!n && !l.length)) {
      if (A >= areas.length) return sobra(pi, pos0 + (l[i]?.pos || 0)); const a = areas[A], pri = n === 0, q0 = l[i] || cap, ent = Math.max(q0.st.ent, refaz || 0), topo = y == null; let yb;
      if (!vz.length) { const asc = env.asc(q0.st.css, q0.st.c.tam); yb = topo ? a.y + Math.max(alto, a.asc0 || asc) : y + ent + (pri ? at.ea + ant : 0); if (at.grade && d.grade?.inc) { const g = d.grade, o = a.gy ?? 0; yb = o + g.ini + Math.ceil((yb - o - g.ini) / g.inc - 1e-4) * g.inc; }
        const de = env.desc(q0.st.css, q0.st.c.tam); if (yb + de * 0.6 > a.y + a.h - R[A].nh + 0.01) { if (pri && topo) { proxima(); continue; } if (at.manter && !pri && !ck.topo && !puladas.has(pi)) { volta(pi); i = -1; break; } if (pri && pi && T.atrP(d, ps[pi - 1]).cp && !chk[pi - 1].topo && !puladas.has(pi - 1) && chk[pi - 1].A === A) { volta(pi - 1); i = -2; break; } proxima(); continue; }
        vz = a.vagas ? a.vagas(yb - asc, yb + de).filter((v) => v[1] - v[0] > Math.min(a.w - 0.1, 2 * q0.st.c.tam)) : [[a.x, a.x + a.w]]; vy = yb; if (!vz.length) { const s = a.saltar?.(yb - asc, yb + de); if (s === Infinity) { proxima(); continue; } y = topo ? yb : yb - (pri ? at.ea + ant : 0); if (topo) { y = yb + 2 - ent; ant = 0; } else y = yb - ent + 2 - (pri ? at.ea + ant : 0); if (y > a.y + a.h) proxima(); continue; } }
      yb = vy; const v = vz[0], dentro = v[0] <= a.x + 0.01, ult = vz.length === 1; const ce = cap && n < at.cap ? cap.w : 0, lp = pri && pre ? larg(env, l[0], pre) : 0, rec = dentro ? at.re + (pri && !ce ? at.r1 : 0) + ce + lp + (pri ? 0 : aqui) : 0, x0 = v[0] + Math.max(rec, at.lista && pri && dentro ? at.re : -1e9), W = v[1] - x0 - (v[1] >= a.x + a.w - 0.01 ? at.rd : 0);
      const copia = l.slice(), r = W > 4 ? encher(env, l, i, W, { ...at, _x0: x0 - a.x }, hif) : { pc: [], i, w: 0 }; if (r.i === i) { vz.shift(); if (vz.length) continue; if (r.nada || (!a.vagas && !r.pc.length)) { const q = l[i]; l[i] = { ...q, w: 0 }; if (W <= 4 || r.nada) { R[A].l.push(linha([{ ...l[i], x: x0 }], x0, yb, a, env, pos0, pi, W)); i++; n++; y = yb; continue; } } y = yb - ent + 2; if (pri) y -= at.ea + ant; if (y > a.y + a.h) proxima(); continue; }
      const em = Math.max(...r.pc.map((z) => z.st.ent)); if (em > ent + 0.01 && !refaz && !topo) { l.splice(0, l.length, ...copia); refaz = em; vz = []; continue; } refaz = null;
      const al2 = Math.max(0, ...r.pc.map((z) => z.alt || 0)); if (topo && al2 > alto && al2 > env.asc(q0.st.css, q0.st.c.tam)) { l.splice(0, l.length, ...copia); alto = al2; vz = []; continue; } alto = 0;
      const ns = d.notas && !ctx.semN ? r.pc.filter((z) => z.nota && d.notas[z.nota]) : []; if (ns.length) { const bl = ns.map((z) => ({ ...bloco(z, a.w), pi })), h = bl.reduce((s, b) => s + b.h, R[A].n.length ? 0 : opN.esp); if (yb + env.desc(q0.st.css, q0.st.c.tam) > a.y + a.h - R[A].nh - h && !topo) { l.splice(0, l.length, ...copia); proxima(); vz = []; continue; } R[A].n.push(...bl); R[A].nh += h; }
      const pc = r.pc; let fimE = pc.length; while (fimE && pc[fimE - 1].tipo === 'e') fimE--; const wl = pc.slice(0, fimE).reduce((s, z) => s + z.w, 0), ultima = r.i >= l.length || !!r.forca, jst = at.al === 'justT' || (/^just/.test(at.al) && !ultima), tb = pc.map((z) => z.tipo).lastIndexOf('t'), esp = pc.slice(0, fimE).filter((z, k) => z.tipo === 'e' && k > tb).length, sob = W - wl, ex = jst && esp ? sob / esp : 0, al = jst && esp ? 'left' : { justify: 'left', justC: 'center', justD: 'right', justT: 'left' }[at.al] || at.al; let x = x0 + (al === 'center' ? sob / 2 : al === 'right' ? sob : 0);
      const out = pc.map((z, k) => { const q = { ...z, x }; if (z.tipo === 'e' && k < fimE && k > tb) q.w = z.w + ex; x += q.w; return q; }); if (pri && cap) { out.unshift({ ...cap, x: v[0] + at.re, dy: (at.cap - 1) * q0.st.ent }); }
      const zr = out.find((z) => z.recuo); if (zr) aqui = zr.x - v[0] - at.re; if (lp) out.unshift({ ...pc[0], t: pre, w: lp, x: x0 - lp, pos: 0, n: 0, tipo: 'm', mk: true, nota: null });
      if (pri && at.lista) { const q = pc[0], t = at.lista === 'num' ? (li ? T.rotuloLista(li, nl[li.id]) : `${num}.`) : at.marca || '•', w = larg(env, q, t); out.unshift({ ...q, t, w, x: x0 + Math.min(at.r1, -w - 3), pos: 0, n: 0, tipo: 'm' }); }
      const L = linha(out, x0, yb, a, env, pos0, pi, W); L.hif = !!r.hif; R[A].l.push(L); i = r.i; n++; hif = r.hif ? hif + 1 : 0; vz.shift(); if (!vz.length || r.forca) { y = yb; vz = []; if (r.forca === 'q') proxima(pc[pc.length - 1].q); } R[Math.min(A, R.length - 1)].usado = yb + L.desc; void ult; if (!l.length) break;
    }
    if (i === -1) { pi -= 1; if (at.lista === 'num') { num = chk[pi + 1].num; nl = { ...chk[pi + 1].nl }; } continue; } if (i === -2) { pi -= 2; continue; }
    if (l.length && l[l.length - 1].tipo === 'n' && y != null) { const c = l[l.length - 1]; y += c.st.ent; R[A]?.l.push(linha([{ ...c, t: '', x: areas[A].x + at.re, pos: tp, n: 0, tipo: 'p' }], areas[A].x + at.re, y, areas[A], env, pos0, pi, 0)); }
    if (cap && n < at.cap && y != null) y += (at.cap - n) * l[0]?.st.ent || 0; pos0 += tp + 1; ant = at.ed;
  } notas(); return { areas: R, sobra: false, pos: pos0 - 1 };
}
function linha(pc, x, y, a, env, pos0, pi, w) { const r = pc.filter((z) => z.tipo !== 'm' && !z.dy), f = (r.length ? r : pc), b = Math.max(...f.map((z) => z.pos + z.n)); let asc = 0, desc = 0; for (const z of f) { asc = Math.max(asc, env.asc(z.st.css, z.st.c.tam)); desc = Math.max(desc, env.desc(z.st.css, z.st.c.tam)); } return { x, y, w, asc, desc, pi, a: pos0 + Math.min(...pc.filter((z) => z.tipo !== 'm').map((z) => z.pos)), b: pos0 + b, p0: pos0, pc }; }

// ---------- tabelas: { cols: [largura], lin: [{ h, t: 'cabecalho'|'corpo'|'rodape', cel: [{ ps, fill, cs, rs, va, ocu }] }], borda, cor, rec }
export const CEL = (d = {}) => ({ ps: [T.P()], fill: null, cs: 1, rs: 1, va: 'topo', ...d });
export const TAB = (l, c, w, x = {}) => ({ cols: Array(c).fill(w / c), lin: Array.from({ length: l }, () => ({ h: 14, t: 'corpo', cel: Array.from({ length: c }, () => CEL()) })), borda: 1, cor: '#000000', rec: 4, ...x });
export function medirTabela(d, t, env, ctx) {
  const lin = t.lin.map((r) => ({ h: r.h, cel: r.cel.map((c, j) => { if (c.ocu) return null; const w = t.cols.slice(j, j + c.cs).reduce((a, b) => a + b, 0), f = fluxo(d, c.ps, [{ x: 0, y: 0, w: Math.max(4, w - 2 * t.rec), h: 1e6 }], env, { ...ctx, semN: true }); return { w, f: f.areas[0], h: f.areas[0].usado + 2 * t.rec }; }) }));
  lin.forEach((r, i) => r.cel.forEach((c, j) => { if (c && t.lin[i].cel[j].rs === 1) r.h = Math.max(r.h, c.h); })); lin.forEach((r, i) => r.cel.forEach((c, j) => { const rs = t.lin[i].cel[j].rs; if (c && rs > 1) { const u = lin.slice(i, i + rs), s = u.reduce((a, b) => a + b.h, 0); if (c.h > s) u[u.length - 1].h += c.h - s; } })); return lin;
}
function tabela(d, p, pi, pos0, areas, R, est, por, env, ctx, at) {
  const t = p.tab, m = medirTabela(d, t, env, ctx), cab = t.lin.map((r, i) => i).filter((i) => t.lin[i].t === 'cabecalho'), rod = t.lin.map((r, i) => i).filter((i) => t.lin[i].t === 'rodape'), corpo = t.lin.map((r, i) => i).filter((i) => t.lin[i].t === 'corpo'), hr = rod.reduce((s, i) => s + m[i].h, 0); let { A, y } = est(), k = 0;
  const W = t.cols.reduce((a, b) => a + b, 0); while (k < corpo.length || !corpo.length) {
    if (A >= areas.length) return false; const a = areas[A]; let Y = y == null ? a.y : y + (k ? 0 : at.ea + 6); const x = a.x + (at.al === 'center' ? (a.w - W) / 2 : at.al === 'right' ? a.w - W : at.re), T0 = { pi, pos0, x, y: Y, w: W, cel: [] }, põe = (i, rep) => { m[i].cel.forEach((c, j) => { if (!c) return; const ce = t.lin[i].cel[j], h = m.slice(i, i + ce.rs).reduce((s, r) => s + r.h, 0), sob = h - 2 * t.rec - c.f.usado; T0.cel.push({ i, j, rep, x: x + t.cols.slice(0, j).reduce((s, q) => s + q, 0), y: Y, w: c.w, h, l: c.f.l, dy: t.rec + (ce.va === 'centro' ? Math.max(0, sob / 2) : ce.va === 'base' ? Math.max(0, sob) : 0), dx: t.rec, fill: ce.fill, b: ce.b, dg: ce.dg }); }); Y += m[i].h; };
    const k0 = k, hc = cab.reduce((s, i) => s + m[i].h, 0), cabe = (h) => Y + h + hr <= a.y + a.h + 0.5; if (!cabe(hc + (corpo.length ? m[corpo[k]].h : 0)) && y != null) { A++; y = null; continue; } cab.forEach((i) => põe(i, k0 > 0)); while (k < corpo.length && (cabe(m[corpo[k]].h) || (k === k0 && y == null))) põe(corpo[k++]); rod.forEach((i) => põe(i, k < corpo.length)); T0.h = Y - T0.y; R[A].t.push(T0); R[A].usado = Y; if (k < corpo.length) { A++; y = null; } else { y = Y; break; } if (!corpo.length) break;
  } por(A, y); return true;
}

/** Traçados de uma tabela composta: cada lado da célula pode ter o seu; sem ele, vale o da tabela. [{ a, b, w, c }] */
export function tracosTab(T0, t) {
  const o = [], poe = (a, b, s) => { const w = s ? s.w : t.borda; if (w > 0) o.push({ a, b, w, c: s?.c || t.cor }); };
  for (const c of T0.cel) { const q = [[c.x, c.y], [c.x + c.w, c.y], [c.x + c.w, c.y + c.h], [c.x, c.y + c.h]]; for (let k = 0; k < 4; k++) poe(q[k], q[(k + 1) % 4], c.b?.[k]); if (c.dg) { if (c.dg.t !== '/') poe(q[0], q[2], c.dg); if (c.dg.t !== '\\') poe(q[3], q[1], c.dg); } } return o;
}

// ---------- posição ↔ ponto (em coordenadas locais do quadro)
/** Caractere mais perto de x na linha. */
export function posEmLinha(env, L, x) { let m = L.a, dm = Infinity; const ver = (p, X) => { const q = Math.abs(X - x); if (q < dm) { dm = q; m = p; } }; for (const z of L.pc) { if (z.tipo === 'm' || 'nq'.includes(z.tipo)) continue; ver(L.p0 + z.pos, z.x); if (z.tipo === 'p') for (let i = 1; i < Math.min(z.n, z.t.length); i++) ver(L.p0 + z.pos + i, z.x + larg(env, z, z.t.slice(0, i))); ver(L.p0 + z.pos + z.n, z.x + z.w); } const u = L.pc[L.pc.length - 1]; if (u && 'nq'.includes(u.tipo) && m > L.p0 + u.pos) m = L.p0 + u.pos; return m; }
export function xEmLinha(env, L, pos) { let x = L.x; for (const z of L.pc) { if (z.tipo === 'm') continue; const a = L.p0 + z.pos; if (pos >= a && pos <= a + z.n) { x = pos === a || z.tipo !== 'p' ? z.x + (pos > a && !'nq'.includes(z.tipo) ? z.w : 0) : z.x + (pos - a >= z.n ? z.w : larg(env, z, z.t.slice(0, pos - a))); if (pos < a + z.n) break; } } return x; }

/** Régua de profundidade do Editor de matérias: para cada parágrafo, a profundidade (em pt) do alto da sua primeira
 * linha medida ao longo da matéria composta — as áreas (quadros, colunas) entram uma depois da outra. */
export function profundidades(areas) {
  const r = new Map(); let base = 0;
  for (const a of areas || []) { if (!a.l?.length) continue; const t0 = Math.min(...a.l.map((l) => l.y - (l.asc || 0))); let fim = 0; for (const l of a.l) { const z = l.y - (l.asc || 0) - t0; if (!r.has(l.pi)) r.set(l.pi, base + z); fim = Math.max(fim, l.y + (l.desc || 0) - t0); } base += fim; }
  return r;
}
