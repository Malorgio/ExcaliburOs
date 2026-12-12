// Texto da Página: parágrafos com estilo e trechos (runs) com atributos. Puro, sem DOM.
// Nada é mudado no lugar: toda edição devolve uma lista nova (o histórico guarda referências).
// Posição: 1 por unidade UTF-16 e 1 por fim de parágrafo.
export const CAR = { fonte: 'Helvetica Neue', peso: '400', it: false, tam: 12, ent: null, trk: 0, eh: 100, ev: 100, base: 0, cor: '#000000', caixa: 'normal', pos: 'normal', sub: false, tac: false, link: '' };
export const PAR = { al: 'left', re: 0, rd: 0, r1: 0, ea: 0, ed: 0, cap: 0, capN: 1, hif: false, grade: false, lista: '', marca: '•', ini: false, tabs: [], manter: false, cp: false, quebra: '' };
export const RUN = (t = '', a = {}, e = null) => ({ t, e, a });
export const P = (t = '', e = 'basico', a = {}, ra = {}) => ({ e, a, r: [RUN(t, ra)] });
/** Caracteres especiais (área de uso privado): marcadores e quebras. */
export const X = { pagina: '', proxima: '', anterior: '', secao: '', tabD: '', coluna: '', quadro: '', nota: '\ue020', ancora: '\ue021', variavel: '\ue022', marca: '\ue023', recuo: '\ue024', novaPagina: '', impar: '', par: '' };
export const tamP = (p) => p.r.reduce((n, r) => n + r.t.length, 0);
export const tam = (ps) => ps.reduce((n, p) => n + tamP(p) + 1, 0) - 1;
export const txtP = (p) => p.r.map((r) => r.t).join('');
export const deTexto = (t, e, a, ra) => t.replace(/\r\n?/g, '\n').split('\n').map((l) => P(l, e, a, ra));
export function achar(ps, pos) { let i = 0; pos = Math.max(0, pos); for (; i < ps.length - 1; i++) { const n = tamP(ps[i]); if (pos <= n) break; pos -= n + 1; } return { i, o: Math.min(pos, tamP(ps[i])) }; }
export const inicio = (ps, i) => { let n = 0; for (let k = 0; k < i; k++) n += tamP(ps[k]) + 1; return n; };
const igual = (a, b) => a.e === b.e && a.x === b.x && a.cond === b.cond && a.alt === b.alt && JSON.stringify(a.a) === JSON.stringify(b.a);
const junta = (r) => { const o = []; for (const x of r) { if (!x.t && r.length > 1) continue; const u = o[o.length - 1]; if (u && igual(u, x)) o[o.length - 1] = { ...u, t: u.t + x.t }; else o.push(x); } return o.length ? o : [r[0] ? { ...r[0], t: '' } : RUN()]; };
/** Trechos de um parágrafo entre a e b. */
export function fatia(p, a, b = Infinity) { const o = []; let n = 0; for (const r of p.r) { const x = Math.max(0, a - n), y = Math.min(r.t.length, b - n); if (y > x) o.push({ ...r, t: r.t.slice(x, y) }); n += r.t.length; } if (o.length) return o; const q = runEm(p, a); return [{ ...q, t: '' }]; }
const runEm = (p, o) => { let n = 0; for (const r of p.r) { n += r.t.length; if (o <= n && (r.t || p.r.length === 1)) return r; } return p.r[p.r.length - 1]; };
/** Formatação na posição (a do caractere anterior, como ao digitar). */
export function estiloEm(ps, pos) { const { i, o } = achar(ps, pos), r = runEm(ps[i], o); return { p: ps[i], r }; }
export function trecho(ps, a, b) { const x = achar(ps, a), y = achar(ps, b), o = []; for (let i = x.i; i <= y.i; i++) o.push({ ...ps[i], r: fatia(ps[i], i === x.i ? x.o : 0, i === y.i ? y.o : Infinity) }); return o; }
export const texto = (ps, a = 0, b = Infinity) => trecho(ps, a, Math.min(b, tam(ps))).map(txtP).join('\n');
/** Troca o intervalo a–b por `novo` (lista de parágrafos; vazio apaga). */
export function substituir(ps, a, b, novo = []) {
  const x = achar(ps, a), y = achar(ps, b), A = ps[x.i], B = ps[y.i], ini = fatia(A, 0, x.o), fim = fatia(B, y.o);
  if (!novo.length) { if (A.tab && x.i !== y.i && a === inicio(ps, x.i)) return [...ps.slice(0, x.i), ...(y.o >= tamP(B) && ps.length > y.i - x.i + 1 && B.tab ? [] : [{ ...B, r: fim }]), ...ps.slice(y.i + 1)]; return [...ps.slice(0, x.i), { ...A, r: junta([...ini, ...fim]) }, ...ps.slice(y.i + 1)]; }
  if (A.tab && x.i === y.i && !novo[0].tab) return [...ps.slice(0, x.i + 1), ...novo, ...ps.slice(x.i + 1)]; // ao lado de uma tabela: parágrafo próprio
  if (novo.length === 1 && !novo[0].tab) return [...ps.slice(0, x.i), { ...A, r: junta([...ini, ...novo[0].r, ...fim]) }, ...ps.slice(y.i + 1)];
  const u = novo[novo.length - 1], pri = novo[0].tab ? [...(x.o ? [{ ...A, r: ini }] : []), novo[0]] : [{ ...A, r: junta([...ini, ...novo[0].r]) }];
  return [...ps.slice(0, x.i), ...pri, ...novo.slice(1, -1), ...(novo.length > 1 ? [u.tab ? u : { ...u, r: junta([...u.r, ...fim]) }] : []), ...(u.tab ? [{ ...B, r: fim }] : []), ...ps.slice(y.i + 1)];
}
/** Trecho sem o que só vale para um caractere especial ou uma alteração rastreada. */
export const limpoR = ({ x, alt, quem, ...r }) => r;
/** Todos os caracteres especiais `c` de uma matéria: { pos, x, pi }. */
export function especiais(ps, c) { const o = []; let n = 0; ps.forEach((p, pi) => { for (const r of p.r) { if (r.x) for (let i = r.t.indexOf(c); i >= 0; i = r.t.indexOf(c, i + 1)) o.push({ pos: n + i, x: r.x, pi }); n += r.t.length; } n++; }); return o; }
/** Insere texto com a formação de quem já está ali (`a`: atributos pendentes). Enter cria parágrafo com o próximo estilo. */
export function digitar(ps, a, b, t, ra, prox) { const { p, r } = estiloEm(ps, a < b ? a + 1 : a), l = t.split('\n'); return substituir(ps, a, b, l.map((x, i) => ({ ...p, ...(i && prox ? { e: prox(p.e), a: prox(p.e) === p.e ? p.a : {} } : {}), tab: undefined, r: [{ ...limpoR(r), a: { ...r.a, ...ra }, t: x }] })).map(({ tab, ...q }) => (tab ? { ...q, tab } : q))); }
export function formatar(ps, a, b, f) { if (a === b) return ps; const x = achar(ps, a), y = achar(ps, b); return ps.map((p, i) => { if (i < x.i || i > y.i) return p; const de = i === x.i ? x.o : 0, ate = i === y.i ? y.o : tamP(p); if (de === ate && tamP(p)) return p; return { ...p, r: junta([...(de ? fatia(p, 0, de) : []), ...fatia(p, de, ate).map(f), ...(ate < tamP(p) ? fatia(p, ate) : [])]) }; }); }
export function formatarPar(ps, a, b, f) { const x = achar(ps, a), y = achar(ps, b); return ps.map((p, i) => (i < x.i || i > y.i ? p : f(p, i))); }
const LETRA = /[\p{L}\p{N}_’']/u;
export function palavra(ps, pos) { const { i, o } = achar(ps, pos), t = txtP(ps[i]), s = inicio(ps, i); let a = o, b = o; while (a > 0 && LETRA.test(t[a - 1])) a--; while (b < t.length && LETRA.test(t[b])) b++; return [s + a, s + (a === b ? Math.min(t.length, b + 1) : b)]; }

// ---------- estilos
/** Estilos de parágrafo: { id, nome, base, prox, p: atributos de parágrafo, c: de caractere }. */
export const ESTILOS = () => [{ id: 'basico', nome: '[Parágrafo básico]', base: null, prox: 'basico', p: {}, c: {} }];
const cache = new WeakMap();
function cadeia(l, id) { let m = cache.get(l); if (!m) cache.set(l, (m = new Map())); if (m.has(id)) return m.get(id); const o = { p: {}, c: {} }, v = new Set(), k = []; let e = l.find((x) => x.id === id) || l[0]; while (e && !v.has(e.id)) { v.add(e.id); k.unshift(e); e = l.find((x) => x.id === e.base); } for (const x of k) { Object.assign(o.p, x.p); Object.assign(o.c, x.c); } m.set(id, o); return o; }
/** Numerais de lista: '1' arábicos, 'a'/'A' letras, 'i'/'I' romanos, '01' com zero à esquerda. */
export function numeroLista(n, fmt = '1') {
  if (fmt === '01') return String(n).padStart(2, '0');
  if (fmt === 'a' || fmt === 'A') { let s = '', k = Math.max(1, n); while (k > 0) { k--; s = String.fromCharCode(97 + (k % 26)) + s; k = Math.floor(k / 26); } return fmt === 'A' ? s.toUpperCase() : s; }
  if (fmt === 'i' || fmt === 'I') { let s = '', k = Math.max(1, Math.min(3999, n)); for (const [v, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) while (k >= v) { s += r; k -= v; } return fmt === 'I' ? s.toUpperCase() : s; }
  return String(n);
}
/** Rótulo de um item de lista definida: prefixo + número no formato + separador. */
export const rotuloLista = (li, n) => `${li.pre || ''}${numeroLista(n, li.fmt)}${li.sep ?? '.'}`;
export const atrP = (d, p) => ({ ...PAR, ...cadeia(d.ep, p.e).p, ...p.a });
export const atrC = (d, p, r) => ({ ...CAR, ...cadeia(d.ep, p.e).c, ...(r.e ? cadeia(d.ec, r.e).c : null), ...r.a });
export const estP = (d, id) => cadeia(d.ep, id); export const estC = (d, id) => (id ? cadeia(d.ec, id).c : {});

// ---------- hifenização do português (regras de divisão silábica)
const V = 'aeiouáéíóúâêôãõàü', cons = (c) => /[a-zç]/.test(c) && !V.includes(c), INS = /^(?:[bcdfgptv][rl]|[lnc]h|[gq]u)$/;
/** Índices em que a palavra pode ser dividida (no mínimo 2 letras antes e 3 depois). */
export function silabas(w) {
  const s = w.toLowerCase(), o = []; if (s.length < 5 || !/^[a-zà-ü]+$/.test(s)) return o; const vg = (i) => V.includes(s[i]) && !(s[i] === 'u' && i && /[gq]/.test(s[i - 1]) && /[aeiou]/.test(s[i + 1] || ''));
  for (let i = 1; i < s.length; i++) {
    let j = null; if (!vg(i)) continue; // vogal que inicia sílaba nova depois de consoante(s): o corte fica antes da consoante de apoio
    let a = i - 1; while (a >= 0 && !vg(a)) a--; if (a < 0) continue; const n = i - a - 1; if (n === 0) { const d = s[a] + s[i]; if (!/^(?:[aeo][iu]|[áéíóúâêôãõ][iueo]|ui|iu|i[ao]|[uq]a|u[eio])$/.test(d) && !/^[íú]$/.test(s[a])) j = /[aeo][aeoíú]/.test(d) ? i : null; } else if (n === 1) j = i - 1; else j = INS.test(s.slice(i - 2, i)) ? i - 2 : i - 1;
    if (j != null && j >= 2 && s.length - j >= 3 && !o.includes(j) && (cons(s[j]) || vg(j))) o.push(j);
  } return o;
}
// ---------- controle de alterações
export function alteracoes(ps) { const o = []; let n = 0; for (const p of ps) { for (const r of p.r) { if (r.alt && r.t) { const u = o[o.length - 1]; if (u && u.alt === r.alt && u.b === n) { u.b += r.t.length; u.t += r.t; } else o.push({ a: n, b: n + r.t.length, alt: r.alt, quem: r.quem, t: r.t }); } n += r.t.length; } n++; } return o; }
export const resolver = (ps, a, b, sim) => formatar(ps, a, b, (r) => { const { alt, quem, ...q } = r; void quem; return !alt ? r : (alt === 'i') === sim ? q : { ...q, t: '' }; });
