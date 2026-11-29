// Escritório › Planilha: núcleo puro (sem DOM) — endereços, entrada pt-BR, fórmulas e formatos.
// Testado com `node --test tests/js`. As fórmulas são guardadas como no arquivo .xlsx: nomes de
// função em inglês e "," como separador (SUM(A1,B2)); na tela aparecem em pt-BR (SOMA(A1;B2)).

// ---------------------------------------------------------------- endereços

export const MAX_ROWS = 1048576;
export const MAX_COLS = 16384;
export const key = (r, c) => r * MAX_COLS + c;
export const unkey = (k) => [Math.floor(k / MAX_COLS), k % MAX_COLS];

/** 0 → "A", 26 → "AA". */
export function colName(c) {
  let s = '';
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
/** "AA" → 26. */
export function colIndex(name) {
  let n = 0;
  for (const ch of name.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
export const addr = (r, c) => colName(c) + (r + 1);
/** "$B$3" → { r: 2, c: 1 }; inválido → null. */
export function parseAddr(s) {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/.exec(s || '');
  if (!m) return null;
  const r = Number(m[2]) - 1, c = colIndex(m[1]);
  return r >= 0 && r < MAX_ROWS && c < MAX_COLS ? { r, c } : null;
}

// ---------------------------------------------------------------- erros e datas

export class XErr { constructor(code) { this.code = code; } }
const E = { div: '#DIV/0!', value: '#VALUE!', ref: '#REF!', name: '#NAME?', na: '#N/A', num: '#NUM!' };
const ERR_PT = { '#VALUE!': '#VALOR!', '#NAME?': '#NOME?', '#N/A': '#N/D', '#NUM!': '#NÚM!' };
export const errPt = (code) => ERR_PT[code] || code;
const isErrCode = (s) => typeof s === 'string' && /^#(DIV\/0!|VALUE!|REF!|NAME\?|N\/A|NUM!|NULL!)$/.test(s);

const DAY = 86400000, EPOCH = Date.UTC(1899, 11, 30);
export const toSerial = (y, m, d) => (Date.UTC(y, m - 1, d) - EPOCH) / DAY;
export function fromSerial(n) { const d = new Date(EPOCH + Math.round(n * DAY)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() }; }
export function todaySerial(now = new Date()) { return toSerial(now.getFullYear(), now.getMonth() + 1, now.getDate()); }

// ---------------------------------------------------------------- nomes de função pt-BR ↔ inglês

const PT_EN = {
  'SOMA': 'SUM', 'MÉDIA': 'AVERAGE', 'MEDIA': 'AVERAGE', 'MÍNIMO': 'MIN', 'MINIMO': 'MIN', 'MÁXIMO': 'MAX', 'MAXIMO': 'MAX',
  'CONT.NÚM': 'COUNT', 'CONT.NUM': 'COUNT', 'CONT.VALORES': 'COUNTA', 'SE': 'IF', 'E': 'AND', 'OU': 'OR', 'NÃO': 'NOT', 'NAO': 'NOT',
  'ARRED': 'ROUND', 'CONCATENAR': 'CONCATENATE', 'NÚM.CARACT': 'LEN', 'NUM.CARACT': 'LEN', 'MAIÚSCULA': 'UPPER', 'MAIUSCULA': 'UPPER',
  'MINÚSCULA': 'LOWER', 'MINUSCULA': 'LOWER', 'SOMASE': 'SUMIF', 'CONT.SE': 'COUNTIF', 'PROCV': 'VLOOKUP', 'HOJE': 'TODAY', 'SEERRO': 'IFERROR',
};
const EN_PT = { SUM: 'SOMA', AVERAGE: 'MÉDIA', MIN: 'MÍNIMO', MAX: 'MÁXIMO', COUNT: 'CONT.NÚM', COUNTA: 'CONT.VALORES', IF: 'SE', AND: 'E', OR: 'OU', NOT: 'NÃO',
  ROUND: 'ARRED', CONCATENATE: 'CONCATENAR', LEN: 'NÚM.CARACT', UPPER: 'MAIÚSCULA', LOWER: 'MINÚSCULA', SUMIF: 'SOMASE', COUNTIF: 'CONT.SE', VLOOKUP: 'PROCV', TODAY: 'HOJE', IFERROR: 'SEERRO' };

// ---------------------------------------------------------------- léxico

const ID_START = /[A-Za-z_$À-ÿ]/, ID_PART = /[A-Za-z0-9_.$À-ÿ]/;

/**
 * Quebra a fórmula (sem "=") em tokens. `pt` = digitação em pt-BR: "," entre dígitos é decimal e ";" separa argumentos.
 * Tipos: ws, str, num, id, sheet, op, lp, rp, sep, colon, err.
 */
export function lex(src, pt = false) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { let j = i; while (j < src.length && /\s/.test(src[j])) j++; out.push({ t: 'ws', s: src.slice(i, j) }); i = j; continue; }
    if (ch === '"') {
      let j = i + 1, s = '';
      for (;;) {
        if (j >= src.length) throw new XErr(E.value);
        if (src[j] === '"') { if (src[j + 1] === '"') { s += '"'; j += 2; continue; } j++; break; }
        s += src[j++];
      }
      out.push({ t: 'str', v: s }); i = j; continue;
    }
    if (ch === "'") { // 'Nome da aba'!A1
      let j = i + 1, s = '';
      for (;;) {
        if (j >= src.length) throw new XErr(E.ref);
        if (src[j] === "'") { if (src[j + 1] === "'") { s += "'"; j += 2; continue; } j++; break; }
        s += src[j++];
      }
      if (src[j] !== '!') throw new XErr(E.ref);
      out.push({ t: 'sheet', v: s }); i = j + 1; continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      let j = i, s = '';
      while (j < src.length && /[0-9]/.test(src[j])) s += src[j++];
      if ((src[j] === '.' || (pt && src[j] === ',')) && /[0-9]/.test(src[j + 1] || '')) { s += '.'; j++; while (j < src.length && /[0-9]/.test(src[j])) s += src[j++]; }
      if (/[eE]/.test(src[j] || '') && /[0-9+-]/.test(src[j + 1] || '')) {
        let k = j + 1, e = 'e';
        if (/[+-]/.test(src[k])) e += src[k++];
        if (/[0-9]/.test(src[k] || '')) { while (k < src.length && /[0-9]/.test(src[k])) e += src[k++]; s += e; j = k; }
      }
      out.push({ t: 'num', v: Number(s) }); i = j; continue;
    }
    if (ch === '#') { // erro literal
      const m = /^#(DIV\/0!|VALUE!|VALOR!|REF!|NAME\?|NOME\?|N\/A|N\/D|NUM!|NÚM!|NULL!)/i.exec(src.slice(i));
      if (!m) throw new XErr(E.name);
      const pt2en = { '#VALOR!': E.value, '#NOME?': E.name, '#N/D': E.na, '#NÚM!': E.num };
      out.push({ t: 'err', v: pt2en[m[0].toUpperCase()] || m[0].toUpperCase() }); i += m[0].length; continue;
    }
    if (ID_START.test(ch)) {
      let j = i + 1;
      while (j < src.length && ID_PART.test(src[j])) j++;
      const s = src.slice(i, j);
      if (src[j] === '!') { out.push({ t: 'sheet', v: s }); i = j + 1; continue; }
      out.push({ t: 'id', v: s }); i = j; continue;
    }
    if (ch === '(') { out.push({ t: 'lp' }); i++; continue; }
    if (ch === ')') { out.push({ t: 'rp' }); i++; continue; }
    if (ch === ';' || ch === ',') { out.push({ t: 'sep' }); i++; continue; }
    if (ch === ':') { out.push({ t: 'colon' }); i++; continue; }
    const two = src.slice(i, i + 2);
    if (two === '<>' || two === '<=' || two === '>=') { out.push({ t: 'op', v: two }); i += 2; continue; }
    if ('+-*/^&=<>%'.includes(ch)) { out.push({ t: 'op', v: ch }); i++; continue; }
    throw new XErr(E.name);
  }
  return out;
}

const quoteSheet = (n) => (/^[A-Za-z_À-ÿ][A-Za-z0-9_.À-ÿ]*$/.test(n) && !parseAddr(n) ? n : `'${n.replace(/'/g, "''")}'`) + '!';
const numEn = (n) => (Number.isFinite(n) ? String(n).replace('e+', 'E+').replace('e-', 'E-') : '0');
const isFnAt = (toks, i) => { for (let j = i + 1; j < toks.length; j++) { if (toks[j].t === 'ws') continue; return toks[j].t === 'lp'; } return false; };

/** Texto digitado (com ou sem "=", pt-BR ou inglês) → fórmula guardada (inglês, ","). */
export function toStored(text) {
  const src = text.replace(/^=/, '');
  const toks = lex(src, true);
  return toks.map((t, i) => {
    switch (t.t) {
      case 'ws': return t.s;
      case 'str': return '"' + t.v.replace(/"/g, '""') + '"';
      case 'num': return numEn(t.v);
      case 'sheet': return quoteSheet(t.v);
      case 'sep': return ',';
      case 'colon': return ':';
      case 'lp': return '(';
      case 'rp': return ')';
      case 'err': return t.v;
      case 'op': return t.v;
      case 'id': {
        const up = t.v.toUpperCase();
        if (isFnAt(toks, i)) return PT_EN[up] || up;
        if (up === 'VERDADEIRO') return 'TRUE';
        if (up === 'FALSO') return 'FALSE';
        return parseAddr(t.v) || /^\$?[A-Z]{1,3}$/i.test(t.v) ? up : t.v;
      }
      default: return '';
    }
  }).join('');
}

/** Fórmula guardada → como aparece na barra de fórmulas (pt-BR, ";", vírgula decimal), sem "=". */
export function toDisplay(stored) {
  let toks;
  try { toks = lex(stored, false); } catch { return stored; }
  return toks.map((t, i) => {
    switch (t.t) {
      case 'ws': return t.s;
      case 'str': return '"' + t.v.replace(/"/g, '""') + '"';
      case 'num': return numEn(t.v).replace('.', ',');
      case 'sheet': return quoteSheet(t.v);
      case 'sep': return ';';
      case 'colon': return ':';
      case 'lp': return '(';
      case 'rp': return ')';
      case 'err': return errPt(t.v);
      case 'op': return t.v;
      case 'id': {
        const up = t.v.toUpperCase();
        if (isFnAt(toks, i)) return EN_PT[up] || up;
        if (up === 'TRUE') return 'VERDADEIRO';
        if (up === 'FALSE') return 'FALSO';
        return t.v;
      }
      default: return '';
    }
  }).join('');
}

// ---------------------------------------------------------------- análise sintática

const PREC = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 };

/** Fórmula guardada → árvore. Lança XErr em erro de sintaxe. */
export function parse(stored) {
  const toks = lex(stored.replace(/^=/, ''), false).filter((t) => t.t !== 'ws');
  let i = 0;
  const peek = () => toks[i];
  const next = () => toks[i++];
  const expect = (t) => { if (peek()?.t !== t) throw new XErr(E.name); return next(); };

  function refOrRange(sheet) {
    const t = next();
    if (!t || t.t !== 'id') throw new XErr(E.ref);
    const a = parseAddr(t.v);
    const colOnly = !a && /^\$?[A-Za-z]{1,3}$/.test(t.v);
    if (peek()?.t === 'colon') {
      next();
      if (peek()?.t === 'sheet') next(); // Aba!A1:Aba!B2
      const u = next();
      if (!u || u.t !== 'id') throw new XErr(E.ref);
      if (colOnly) {
        if (!/^\$?[A-Za-z]{1,3}$/.test(u.v)) throw new XErr(E.ref);
        const c1 = colIndex(t.v.replace(/\$/g, '')), c2 = colIndex(u.v.replace(/\$/g, ''));
        return { k: 'range', sheet, r1: 0, c1: Math.min(c1, c2), r2: null, c2: Math.max(c1, c2) };
      }
      const b = parseAddr(u.v);
      if (!a || !b) throw new XErr(E.ref);
      return { k: 'range', sheet, r1: Math.min(a.r, b.r), c1: Math.min(a.c, b.c), r2: Math.max(a.r, b.r), c2: Math.max(a.c, b.c) };
    }
    if (!a) return null;
    return { k: 'ref', sheet, r: a.r, c: a.c };
  }

  function primary() {
    const t = peek();
    if (!t) throw new XErr(E.name);
    if (t.t === 'num') { next(); return { k: 'lit', v: t.v }; }
    if (t.t === 'str') { next(); return { k: 'lit', v: t.v }; }
    if (t.t === 'err') { next(); return { k: 'lit', v: new XErr(t.v) }; }
    if (t.t === 'lp') { next(); const e = expr(0); expect('rp'); return e; }
    if (t.t === 'op' && (t.v === '-' || t.v === '+')) { next(); const e = unary(); return t.v === '-' ? { k: 'neg', a: e } : e; }
    if (t.t === 'sheet') { next(); const r = refOrRange(t.v); if (!r) throw new XErr(E.ref); return r; }
    if (t.t === 'id') {
      if (toks[i + 1]?.t === 'lp') {
        next(); next();
        const args = [];
        if (peek()?.t !== 'rp') {
          for (;;) {
            if (peek()?.t === 'sep' || peek()?.t === 'rp') args.push({ k: 'lit', v: null }); else args.push(expr(0));
            if (peek()?.t === 'sep') { next(); continue; }
            break;
          }
        }
        expect('rp');
        return { k: 'fn', name: t.v.toUpperCase(), args };
      }
      const up = t.v.toUpperCase();
      if (up === 'TRUE' || up === 'FALSE') { next(); return { k: 'lit', v: up === 'TRUE' }; }
      const save = i;
      const r = refOrRange(null);
      if (r) return r;
      i = save + 1;
      return { k: 'lit', v: new XErr(E.name) };
    }
    throw new XErr(E.name);
  }
  function unary() {
    let e = primary();
    while (peek()?.t === 'op' && peek().v === '%') { next(); e = { k: 'pct', a: e }; }
    return e;
  }
  function expr(min) {
    let left = unary();
    for (;;) {
      const t = peek();
      if (!t || t.t !== 'op' || !(t.v in PREC) || PREC[t.v] < min) break;
      next();
      const p = PREC[t.v];
      const right = expr(t.v === '^' ? p : p + 1);
      left = { k: 'bin', op: t.v, a: left, b: right };
    }
    return left;
  }
  const tree = expr(0);
  if (i < toks.length) throw new XErr(E.name);
  return tree;
}

// ---------------------------------------------------------------- avaliação

const isRange = (x) => x && x.k === 'rangeval';
const first = (x) => (isRange(x) ? (x.rows[0]?.[0] ?? null) : x);

function num(x) {
  x = first(x);
  if (x instanceof XErr) throw x;
  if (x === null || x === undefined || x === '') return 0;
  if (typeof x === 'number') return x;
  if (typeof x === 'boolean') return x ? 1 : 0;
  const n = parseNumberText(String(x));
  if (n === null) throw new XErr(E.value);
  return n;
}
function str(x) {
  x = first(x);
  if (x instanceof XErr) throw x;
  if (x === null || x === undefined) return '';
  if (typeof x === 'boolean') return x ? 'TRUE' : 'FALSE';
  if (typeof x === 'number') return String(Math.round(x * 1e10) / 1e10);
  return String(x);
}
function bool(x) {
  x = first(x);
  if (x instanceof XErr) throw x;
  if (typeof x === 'boolean') return x;
  if (typeof x === 'number') return x !== 0;
  if (x === null || x === '') return false;
  const u = String(x).toUpperCase();
  if (u === 'TRUE' || u === 'VERDADEIRO') return true;
  if (u === 'FALSE' || u === 'FALSO') return false;
  throw new XErr(E.value);
}
/** Todos os valores dos argumentos, achatados (intervalos viram listas). */
function flat(args) {
  const out = [];
  for (const a of args) {
    if (isRange(a)) for (const row of a.rows) for (const v of row) out.push({ v, fromRange: true });
    else out.push({ v: a, fromRange: false });
  }
  return out;
}
/** Números dos argumentos: em intervalos só conta número (como o Excel); valores diretos são convertidos. */
function nums(args) {
  const out = [];
  for (const { v, fromRange } of flat(args)) {
    if (v instanceof XErr) throw v;
    if (fromRange) { if (typeof v === 'number') out.push(v); } else out.push(num(v));
  }
  return out;
}

function cmp(a, b) {
  // ordem do Excel: números < textos < booleanos; texto sem diferenciar maiúsculas
  const rank = (x) => (typeof x === 'number' || x === null ? 0 : typeof x === 'string' ? 1 : 2);
  if (a === null && typeof b === 'string') a = '';
  if (b === null && typeof a === 'string') b = '';
  if (a === null) a = typeof b === 'boolean' ? false : 0;
  if (b === null) b = typeof a === 'boolean' ? false : 0;
  const ra = rank(a), rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (typeof a === 'string') { const x = a.toLowerCase(), y = b.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; }
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Critério de SOMASE/CONT.SE (">10", "<>x", "ab*", 5) → função de teste. */
export function criteria(c) {
  c = first(c);
  if (typeof c === 'number' || typeof c === 'boolean') return (v) => cmp(v, c) === 0 && typeof v === typeof c;
  const s = String(c ?? '');
  const m = /^(<=|>=|<>|=|<|>)?(.*)$/.exec(s);
  const op = m[1] || '=';
  const raw = m[2];
  const n = parseNumberText(raw);
  if (n !== null) {
    return (v) => {
      if (typeof v !== 'number') return op === '<>';
      return { '=': v === n, '<>': v !== n, '<': v < n, '>': v > n, '<=': v <= n, '>=': v >= n }[op];
    };
  }
  const re = new RegExp('^' + raw.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/~\*/g, '\u0001').replace(/~\?/g, '\u0002').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\u0001/g, '\\*').replace(/\u0002/g, '\\?') + '$', 'i');
  if (op === '=') return (v) => (raw === '' ? v === null || v === '' : typeof v === 'string' && re.test(v));
  if (op === '<>') return (v) => !(raw === '' ? v === null || v === '' : typeof v === 'string' && re.test(v));
  return (v) => typeof v === 'string' && { '<': cmp(v, raw) < 0, '>': cmp(v, raw) > 0, '<=': cmp(v, raw) <= 0, '>=': cmp(v, raw) >= 0 }[op];
}

const round = (x, d) => { const f = 10 ** d; const y = Math.abs(x) * f; const r = Math.round(y + 1e-9 * y) / f; return x < 0 ? -r : r; };

const FN = {
  SUM: (a) => nums(a).reduce((s, x) => s + x, 0),
  AVERAGE: (a) => { const n = nums(a); if (!n.length) throw new XErr(E.div); return n.reduce((s, x) => s + x, 0) / n.length; },
  MIN: (a) => { const n = nums(a); return n.length ? Math.min(...n) : 0; },
  MAX: (a) => { const n = nums(a); return n.length ? Math.max(...n) : 0; },
  COUNT: (a) => flat(a).filter(({ v, fromRange }) => typeof v === 'number' || (!fromRange && parseNumberText(String(v ?? '')) !== null && v !== null)).length,
  COUNTA: (a) => flat(a).filter(({ v }) => v !== null && v !== undefined && v !== '').length,
  AND: (a) => flat(a).filter(({ v, fromRange }) => !(fromRange && (v === null || typeof v === 'string'))).every(({ v }) => bool(v)),
  OR: (a) => flat(a).filter(({ v, fromRange }) => !(fromRange && (v === null || typeof v === 'string'))).some(({ v }) => bool(v)),
  NOT: ([x]) => !bool(x),
  ROUND: ([x, d]) => round(num(x), Math.trunc(num(d))),
  ABS: ([x]) => Math.abs(num(x)),
  CONCAT: (a) => flat(a).map(({ v }) => str(v)).join(''),
  CONCATENATE: (a) => a.map((x) => str(x)).join(''),
  LEN: ([x]) => str(x).length,
  UPPER: ([x]) => str(x).toUpperCase(),
  LOWER: ([x]) => str(x).toLowerCase(),
  TODAY: () => todaySerial(),
  SUMIF: ([range, crit, sum]) => {
    if (!isRange(range)) throw new XErr(E.value);
    const test = criteria(crit);
    const src = sum && isRange(sum) ? sum : range;
    let s = 0;
    range.rows.forEach((row, i) => row.forEach((v, j) => { if (test(v)) { const x = src.rows[i]?.[j]; if (typeof x === 'number') s += x; } }));
    return s;
  },
  COUNTIF: ([range, crit]) => {
    if (!isRange(range)) throw new XErr(E.value);
    const test = criteria(crit);
    let n = 0;
    for (const row of range.rows) for (const v of row) if (test(v)) n++;
    return n;
  },
  VLOOKUP: ([look, table, col, approx]) => {
    const v = first(look);
    if (v instanceof XErr) throw v;
    if (!isRange(table)) throw new XErr(E.value);
    const ci = Math.trunc(num(col)) - 1;
    if (ci < 0) throw new XErr(E.value);
    if (table.rows.length && ci >= table.rows[0].length) throw new XErr(E.ref);
    const exact = approx !== undefined && approx !== null && !bool(approx);
    if (exact) {
      const test = typeof v === 'string' ? criteria('=' + v) : (x) => cmp(x, v) === 0;
      const row = table.rows.find((r) => test(r[0]));
      if (!row) throw new XErr(E.na);
      return row[ci] ?? null;
    }
    // aproximado (tabela ordenada): maior valor <= procurado
    let best = null;
    for (const r of table.rows) { if (r[0] === null) continue; if (cmp(r[0], v) <= 0) best = r; else break; }
    if (!best) throw new XErr(E.na);
    return best[ci] ?? null;
  },
};
const LAZY = {
  IF: (args, ev) => {
    const c = bool(ev(args[0]));
    const b = c ? args[1] : args[2];
    if (b === undefined) return c ? true : false;
    return ev(b);
  },
  IFERROR: (args, ev) => { try { const v = first(ev(args[0])); if (v instanceof XErr) throw v; return v; } catch (e) { if (e instanceof XErr) return first(ev(args[1])); throw e; } },
};
export const FUNCTIONS = [...Object.keys(FN), ...Object.keys(LAZY)].sort();

/**
 * Recalcula todas as fórmulas da pasta. `sheets` = [{ name, cells: Map<key, {v, f, e?}> }].
 * Grava o resultado em `cell.v` (e `cell.e = true` quando é erro). Devolve o número de fórmulas.
 */
export function recalc(sheets) {
  const byName = new Map(sheets.map((s) => [s.name.toLowerCase(), s]));
  const state = new Map(); // célula → 1 calculando, 2 pronta
  const trees = new Map();
  const tree = (f) => { if (!trees.has(f)) { try { trees.set(f, parse(f)); } catch (e) { trees.set(f, { k: 'lit', v: e instanceof XErr ? e : new XErr(E.name) }); } } return trees.get(f); };
  const lastRow = new Map();
  const bottom = (sheet) => { if (!lastRow.has(sheet)) { let m = -1; for (const k of sheet.cells.keys()) m = Math.max(m, Math.floor(k / MAX_COLS)); lastRow.set(sheet, m); } return lastRow.get(sheet); };

  function valueAt(sheet, r, c) {
    const cell = sheet.cells.get(key(r, c));
    if (!cell) return null;
    if (cell.f) compute(sheet, cell);
    if (cell.e) return new XErr(cell.v);
    return cell.v ?? null;
  }
  function compute(sheet, cell) {
    const s = state.get(cell);
    if (s === 2) return;
    if (s === 1) { cell.v = E.ref; cell.e = true; return; } // referência circular
    state.set(cell, 1);
    let v;
    try { v = first(evaluate(tree(cell.f), sheet)); } catch (e) { v = e instanceof XErr ? e : new XErr(E.value); }
    if (typeof v === 'number' && !Number.isFinite(v)) v = new XErr(E.num);
    if (state.get(cell) === 2) return; // um ciclo já marcou esta célula
    if (v instanceof XErr) { cell.v = v.code; cell.e = true; } else { cell.v = v ?? 0; delete cell.e; }
    state.set(cell, 2);
  }
  function sheetOf(name, here) {
    if (!name) return here;
    const s = byName.get(name.toLowerCase());
    if (!s) throw new XErr(E.ref);
    return s;
  }
  function evaluate(n, sheet) {
    switch (n.k) {
      case 'lit': return n.v;
      case 'ref': return valueAt(sheetOf(n.sheet, sheet), n.r, n.c);
      case 'range': {
        const s = sheetOf(n.sheet, sheet);
        const r2 = n.r2 ?? bottom(s);
        if ((r2 - n.r1 + 1) * (n.c2 - n.c1 + 1) > 5_000_000) throw new XErr(E.num);
        const rows = [];
        for (let r = n.r1; r <= r2; r++) { const row = []; for (let c = n.c1; c <= n.c2; c++) row.push(valueAt(s, r, c)); rows.push(row); }
        return { k: 'rangeval', rows };
      }
      case 'neg': return -num(evaluate(n.a, sheet));
      case 'pct': return num(evaluate(n.a, sheet)) / 100;
      case 'bin': {
        const a = first(evaluate(n.a, sheet)), b = first(evaluate(n.b, sheet));
        if (a instanceof XErr) throw a;
        if (b instanceof XErr) throw b;
        switch (n.op) {
          case '+': return num(a) + num(b);
          case '-': return num(a) - num(b);
          case '*': return num(a) * num(b);
          case '/': { const d = num(b); if (d === 0) throw new XErr(E.div); return num(a) / d; }
          case '^': return num(a) ** num(b);
          case '&': return str(a) + str(b);
          case '=': return cmp(a, b) === 0;
          case '<>': return cmp(a, b) !== 0;
          case '<': return cmp(a, b) < 0;
          case '>': return cmp(a, b) > 0;
          case '<=': return cmp(a, b) <= 0;
          case '>=': return cmp(a, b) >= 0;
        }
        throw new XErr(E.value);
      }
      case 'fn': {
        if (LAZY[n.name]) return LAZY[n.name](n.args, (x) => evaluate(x, sheet));
        const fn = FN[n.name];
        if (!fn) throw new XErr(E.name);
        return fn(n.args.map((x) => evaluate(x, sheet)));
      }
    }
    throw new XErr(E.value);
  }

  let count = 0;
  for (const sheet of sheets) {
    // ordem de linhas: quem depende de linhas de cima encontra o valor pronto (evita recursão funda)
    const ks = [...sheet.cells.keys()].sort((a, b) => a - b);
    for (const k of ks) { const cell = sheet.cells.get(k); if (cell.f) { compute(sheet, cell); count++; } }
  }
  return count;
}

/** Valor de uma fórmula isolada (para testes e prévia). */
export function evalFormula(stored, sheets = [{ name: 'Planilha1', cells: new Map() }]) {
  const cell = { f: stored };
  const s = sheets[0];
  const k = key(MAX_ROWS - 1, MAX_COLS - 1);
  s.cells.set(k, cell);
  try { recalc(sheets); } finally { s.cells.delete(k); }
  return cell.e ? new XErr(cell.v) : cell.v;
}

// ---------------------------------------------------------------- entrada pt-BR

/** "1.234,5" | "1234.5" | "-3" | "1,5E3" → número; não é número → null. */
export function parseNumberText(s) {
  s = String(s).trim().replace(/\u00a0/g, '');
  if (!s) return null;
  let m;
  if ((m = /^([+-]?)(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?(?:[eE]([+-]?\d+))?$/.exec(s))) {
    return Number(`${m[1]}${m[2].replace(/\./g, '')}.${m[3] || '0'}e${m[4] || 0}`);
  }
  if ((m = /^([+-]?)(\d{1,3}(?:,\d{3})+|\d*)\.(\d+)(?:[eE]([+-]?\d+))?$/.exec(s)) && (m[2] || m[3])) {
    return Number(`${m[1]}${(m[2] || '0').replace(/,/g, '')}.${m[3]}e${m[4] || 0}`);
  }
  return null;
}

/**
 * Texto digitado numa célula → { v, f, fmt }. "=..." vira fórmula guardada; "10%" vira 0,1 com formato %;
 * "R$ 1.234,50" vira número com formato de moeda; "31/12/2026" vira data; "'123" força texto.
 */
export function parseInput(text) {
  const s = String(text ?? '');
  const t = s.trim();
  if (t === '') return { v: null, f: null };
  if (s.startsWith("'")) return { v: s.slice(1), f: null, fmt: '@' };
  if (t.startsWith('=') && t.length > 1) return { v: null, f: toStored(t) };
  const up = t.toUpperCase();
  if (up === 'VERDADEIRO' || up === 'TRUE') return { v: true, f: null };
  if (up === 'FALSO' || up === 'FALSE') return { v: false, f: null };
  let m;
  if ((m = /^(.+)%$/.exec(t))) {
    const n = parseNumberText(m[1]);
    if (n !== null) return { v: n / 100, f: null, fmt: /[.,]\d/.test(m[1]) ? '0.00%' : '0%' };
  }
  if ((m = /^(-?)\s*R\$\s*(.+)$/i.exec(t))) {
    const n = parseNumberText(m[2]);
    if (n !== null) return { v: m[1] ? -n : n, f: null, fmt: FORMATS.money };
  }
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(t))) {
    const d = +m[1], mo = +m[2];
    let y = +m[3];
    if (m[3].length === 2) y += y < 30 ? 2000 : 1900;
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate()) return { v: toSerial(y, mo, d), f: null, fmt: FORMATS.date };
  }
  const n = parseNumberText(t);
  if (n !== null) return { v: n, f: null };
  return { v: s, f: null };
}

// ---------------------------------------------------------------- formatos de exibição

export const FORMATS = { general: null, number: '#,##0.00', money: '"R$" #,##0.00', percent: '0.00%', date: 'dd/mm/yyyy', text: '@' };
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const nf = (dec, group) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: group });
const pad = (n, w = 2) => String(n).padStart(w, '0');

function fmtDate(n, code) {
  const d = fromSerial(n);
  const hasTime = /h/i.test(code);
  let out = '';
  const re = /yyyy|yy|mmmm|mmm|mm|m|dd|d|hh|h|ss|s|AM\/PM|"[^"]*"|\\.|./gi;
  let lastWasHour = false;
  for (const tok of code.match(re) || []) {
    const t = tok.toLowerCase();
    if (t === 'yyyy') out += d.y; else if (t === 'yy') out += pad(d.y % 100);
    else if (t === 'mmmm' || t === 'mmm') out += MESES[d.m - 1];
    else if (t === 'mm' || t === 'm') { out += lastWasHour ? pad(d.mi) : (t === 'mm' ? pad(d.m) : d.m); }
    else if (t === 'dd') out += pad(d.d); else if (t === 'd') out += d.d;
    else if (t === 'hh') out += pad(d.h); else if (t === 'h') out += d.h;
    else if (t === 'ss') out += pad(d.s); else if (t === 's') out += d.s;
    else if (t === 'am/pm') out += '';
    else if (tok.startsWith('"')) out += tok.slice(1, -1);
    else if (tok.startsWith('\\')) out += tok.slice(1);
    else out += tok;
    if (/^(hh|h)$/.test(t)) lastWasHour = true; else if (!/^[:\s]$/.test(tok)) lastWasHour = false;
  }
  return hasTime || out ? out : String(n);
}

/** Valor → texto da célula na tela, conforme o código de formato do Excel. */
export function formatValue(v, fmt, isErr = false) {
  if (isErr) return errPt(String(v));
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'VERDADEIRO' : 'FALSO';
  if (typeof v === 'string') return isErrCode(v) ? errPt(v) : v;
  if (typeof v !== 'number' || !Number.isFinite(v)) return String(v);
  const code = (fmt || '').split(';')[0];
  if (!code || code === 'General' || code === '@') {
    if (Math.abs(v) >= 1e11 || (v !== 0 && Math.abs(v) < 1e-9)) return v.toExponential(5).replace('.', ',').replace('e', 'E');
    return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 10, useGrouping: false }).format(Math.round(v * 1e10) / 1e10);
  }
  const bare = code.replace(/"[^"]*"|\\./g, '');
  if (/[dy]/i.test(bare) || (/m/i.test(bare) && !/[0#]/.test(bare)) || /h/i.test(bare)) return fmtDate(v, code);
  const decimals = (/\.([0#]+)/.exec(bare)?.[1] || '').length;
  const group = /[#0],[#0]/.test(bare);
  if (bare.includes('%')) return nf(decimals, group).format(v * 100) + '%';
  if (/E\+/i.test(bare)) return v.toExponential(decimals).replace('.', ',').replace('e', 'E');
  const body = nf(decimals, group).format(Math.abs(v));
  const lit = /^"([^"]*)"\s?/.exec(code) || /^\[\$([^-\]]+)[^\]]*\]\s?/.exec(code);
  const prefix = lit ? lit[1] + (/"\s|\]\s/.test(code) ? ' ' : '') : (/R\$|\$/.test(code) ? 'R$ ' : '');
  return (v < 0 ? '-' : '') + prefix + body;
}

/** Texto que aparece no editor ao editar a célula (o que o usuário digitaria de volta). */
export function editText(cell) {
  if (!cell) return '';
  if (cell.f) return '=' + toDisplay(cell.f);
  const v = cell.v;
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'VERDADEIRO' : 'FALSO';
  if (typeof v === 'number') {
    const fmt = cell.st?.fmt || '';
    if (/%/.test(fmt)) return String(Math.round(v * 100 * 1e10) / 1e10).replace('.', ',') + '%';
    if (/^(dd\/mm\/yyyy|d\/m\/yy(yy)?)$/i.test(fmt)) return formatValue(v, 'dd/mm/yyyy');
    return String(Math.round(v * 1e10) / 1e10).replace('.', ',');
  }
  return String(v);
}

/** TSV da área de transferência → matriz de textos (aspas do Excel respeitadas). */
export function parseTSV(text) {
  const rows = [];
  let row = [], cur = '', q = false;
  const s = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; continue; }
    if (ch === '"' && cur === '') { q = true; continue; }
    if (ch === '\t') { row.push(cur); cur = ''; continue; }
    if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; continue; }
    cur += ch;
  }
  row.push(cur); rows.push(row);
  return rows;
}
export const toTSV = (rows) => rows.map((r) => r.map((x) => (/[\t\n"]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x)).join('\t')).join('\n');

/** Move as referências relativas de uma fórmula guardada (copiar/colar): A1 → B2 com dr=1, dc=1. */
export function shiftFormula(stored, dr, dc) {
  let toks;
  try { toks = lex(stored, false); } catch { return stored; }
  return toks.map((t) => {
    if (t.t === 'id') {
      const m = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/.exec(t.v);
      if (m) {
        const c = m[1] ? colIndex(m[2]) : colIndex(m[2]) + dc;
        const r = m[3] ? Number(m[4]) - 1 : Number(m[4]) - 1 + dr;
        if (c < 0 || r < 0 || c >= MAX_COLS || r >= MAX_ROWS) return '#REF!';
        return `${m[1]}${colName(c)}${m[3]}${r + 1}`;
      }
      return t.v;
    }
    switch (t.t) {
      case 'ws': return t.s;
      case 'str': return '"' + t.v.replace(/"/g, '""') + '"';
      case 'num': return numEn(t.v);
      case 'sheet': return quoteSheet(t.v);
      case 'sep': return ',';
      case 'colon': return ':';
      case 'lp': return '(';
      case 'rp': return ')';
      default: return t.v;
    }
  }).join('');
}

/** Renomear aba: troca `Velho!A1` por `Novo!A1` nas fórmulas guardadas. */
export function renameSheetRefs(stored, oldName, newName) {
  let toks;
  try { toks = lex(stored, false); } catch { return stored; }
  if (!toks.some((t) => t.t === 'sheet' && t.v.toLowerCase() === oldName.toLowerCase())) return stored;
  return toks.map((t) => {
    switch (t.t) {
      case 'sheet': return quoteSheet(t.v.toLowerCase() === oldName.toLowerCase() ? newName : t.v);
      case 'ws': return t.s;
      case 'str': return '"' + t.v.replace(/"/g, '""') + '"';
      case 'num': return numEn(t.v);
      case 'sep': return ',';
      case 'colon': return ':';
      case 'lp': return '(';
      case 'rp': return ')';
      default: return t.v;
    }
  }).join('');
}
