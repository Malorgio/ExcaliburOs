// Escritório › Planilha: grade com fórmulas que abre e salva .xlsx (núcleo em sheet-core.js,
// arquivo em src-tauri/src/planilha.rs). Linhas e colunas são virtualizadas: só o que aparece na
// tela vira DOM. Todo texto entra por textContent.
import { invoke, pickFile, pickSave } from '../api.js';
import { el, toast, errMsg, confirmBox, ask } from '../util.js';
import { lembrar } from '../files/recentes.js';
import {
  key, unkey, colName, addr, parseAddr, recalc, parseInput, formatValue, editText, parseTSV, toTSV,
  shiftFormula, renameSheetRefs, FORMATS, MAX_ROWS, MAX_COLS,
} from './sheet-core.js';

const ROW_H = 24, HEAD_W = 46, HEAD_H = 24, DEF_W = 8.43;
const pxOf = (chars) => Math.max(12, Math.round(chars * 7 + 5));
const charsOf = (px) => Math.max(0.5, Math.round(((px - 5) / 7) * 100) / 100);
const FMT_OPTS = [['general', 'Geral'], ['number', 'Número'], ['money', 'Moeda (R$)'], ['percent', 'Porcentagem'], ['date', 'Data'], ['text', 'Texto']];
export const SHEET_EXT = ['xlsx', 'xlsm', 'xls', 'ods'];
/** Planilhas abertas, pelo elemento onde foram montadas (o autoteste lê o modelo por aqui). */
export const instances = new WeakMap();

const clone = (c) => (c ? { ...c, st: c.st ? { ...c.st } : undefined } : null);
const emptyStyle = (st) => !st || Object.values(st).every((x) => !x);

function fromModel(book) {
  return (book.sheets.length ? book.sheets : [{ name: 'Planilha1', cells: [], cols: [] }]).map((s) => {
    const cells = new Map();
    for (const c of s.cells || []) {
      if (c.r >= MAX_ROWS || c.c >= MAX_COLS) continue;
      const cell = { v: c.v ?? null };
      if (c.f) cell.f = c.f;
      if (c.st && !emptyStyle(c.st)) cell.st = { ...c.st };
      cells.set(key(c.r, c.c), cell);
    }
    return { name: s.name, cells, cols: new Map((s.cols || []).map((x) => [x.c, x.width])) };
  });
}
function toModel(sheets) {
  return {
    sheets: sheets.map((s) => ({
      name: s.name,
      cells: [...s.cells.entries()].sort((a, b) => a[0] - b[0]).flatMap(([k, c]) => {
        const [r, col] = unkey(k);
        if ((c.v === null || c.v === undefined || c.v === '') && !c.f && emptyStyle(c.st)) return [];
        return [{ r, c: col, v: c.v ?? null, f: c.f || null, st: emptyStyle(c.st) ? null : c.st }];
      }),
      cols: [...s.cols.entries()].map(([c, width]) => ({ c, width })),
    })),
  };
}

/** Monta a planilha em `root`. `opts.path` abre um arquivo; `opts.onTitle(t)` atualiza o título da janela. */
export function createPlanilha(root, opts = {}) {
  const S = {
    path: null, dirty: false, sheets: fromModel({ sheets: [] }), active: 0,
    sel: { r: 0, c: 0, r2: 0, c2: 0 }, editing: null, undo: [], redo: [], clip: null, rows: 200, cols: 30,
  };
  const sheet = () => S.sheets[S.active];
  const cellAt = (r, c) => sheet().cells.get(key(r, c));
  const range = () => ({ r1: Math.min(S.sel.r, S.sel.r2), r2: Math.max(S.sel.r, S.sel.r2), c1: Math.min(S.sel.c, S.sel.c2), c2: Math.max(S.sel.c, S.sel.c2) });
  const colW = (c) => pxOf(sheet().cols.get(c) ?? DEF_W);

  // ---------- DOM
  const nameBox = el('input', { class: 'sh-name', 'aria-label': 'Célula selecionada', spellcheck: 'false' });
  const fx = el('input', { class: 'sh-fx', 'aria-label': 'Barra de fórmulas', spellcheck: 'false', placeholder: 'Valor ou =fórmula (ex.: =SOMA(A1:A10))' });
  const corner = el('div', { class: 'sh-corner', title: 'Selecionar tudo', onclick: () => { S.sel = { r: 0, c: 0, r2: S.rows - 1, c2: S.cols - 1 }; paint(); } });
  const colHead = el('div', { class: 'sh-colhead' });
  const colInner = el('div', { class: 'sh-inner' });
  colHead.append(colInner);
  const rowHead = el('div', { class: 'sh-rowhead' });
  const rowInner = el('div', { class: 'sh-inner' });
  rowHead.append(rowInner);
  const space = el('div', { class: 'sh-space' });
  const cellsLayer = el('div', { class: 'sh-cells' });
  const selBox = el('div', { class: 'sh-sel', 'aria-hidden': 'true' });
  const curBox = el('div', { class: 'sh-cur', 'aria-hidden': 'true' });
  // Campo sempre focado na célula atual: ocioso fica invisível; o primeiro caractere digitado (inclusive
  // acentos com tecla morta e IME) chega por `input` e transforma o campo em editor.
  const editor = el('input', { class: 'sh-edit idle', 'aria-label': 'Célula', spellcheck: 'false', autocomplete: 'off' });
  space.append(cellsLayer, selBox, curBox, editor);
  const body = el('div', { class: 'sh-body', role: 'grid', 'aria-label': 'Planilha' }, space);
  const tabs = el('div', { class: 'sh-tabs', role: 'tablist', 'aria-label': 'Abas' });
  const status = el('div', { class: 'sh-status muted' });
  const live = el('div', { class: 'visually-hidden', 'aria-live': 'polite' });

  // ---------- geometria
  let colX = [0];
  function layout() {
    colX = [0];
    for (let c = 0; c < S.cols; c++) colX.push(colX[c] + colW(c));
    space.style.width = colX[S.cols] + 'px';
    space.style.height = S.rows * ROW_H + 'px';
  }
  const colAtX = (x) => { let lo = 0, hi = S.cols - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (colX[m] <= x) lo = m; else hi = m - 1; } return lo; };
  function ensureSize(r, c) {
    let grow = false;
    if (r >= S.rows - 20) { S.rows = Math.min(MAX_ROWS, Math.max(S.rows + 200, r + 50)); grow = true; }
    if (c >= S.cols - 3) { S.cols = Math.min(MAX_COLS, Math.max(S.cols + 10, c + 5)); grow = true; }
    if (grow) layout();
  }
  function fitUsed() {
    let mr = 0, mc = 0;
    for (const k of sheet().cells.keys()) { const [r, c] = unkey(k); mr = Math.max(mr, r); mc = Math.max(mc, c); }
    for (const c of sheet().cols.keys()) mc = Math.max(mc, c);
    S.rows = Math.min(MAX_ROWS, Math.max(200, mr + 50));
    S.cols = Math.min(MAX_COLS, Math.max(30, mc + 5));
    layout();
  }

  // ---------- desenho
  let raf = 0;
  const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; drawWindow(); }); };
  function cellStyle(node, cell) {
    const st = cell?.st;
    const v = cell?.v;
    const isNum = typeof v === 'number' && !cell.e;
    node.style.textAlign = st?.align || (isNum ? 'right' : typeof v === 'boolean' || cell?.e ? 'center' : 'left');
    if (st?.b) node.style.fontWeight = '700';
    if (st?.i) node.style.fontStyle = 'italic';
    if (st?.u) node.style.textDecoration = 'underline';
    if (st?.color) node.style.color = '#' + st.color;
    if (st?.fill) node.style.background = '#' + st.fill;
    if (cell?.e) node.classList.add('err');
  }
  function drawWindow() {
    const top = body.scrollTop, left = body.scrollLeft, h = body.clientHeight, w = body.clientWidth;
    if (top + h > S.rows * ROW_H - ROW_H * 10 && S.rows < MAX_ROWS) { S.rows = Math.min(MAX_ROWS, S.rows + 200); layout(); }
    if (left + w > colX[S.cols] - 200 && S.cols < MAX_COLS) { S.cols = Math.min(MAX_COLS, S.cols + 10); layout(); }
    const r1 = Math.max(0, Math.floor(top / ROW_H) - 2), r2 = Math.min(S.rows - 1, Math.ceil((top + h) / ROW_H) + 2);
    const c1 = Math.max(0, colAtX(left) - 1), c2 = Math.min(S.cols - 1, colAtX(left + w) + 1);
    const rg = range();
    const frag = document.createDocumentFragment();
    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) {
        const cell = cellAt(r, c);
        if (!cell || (cell.v === null && !cell.st)) continue;
        const d = document.createElement('div');
        d.className = 'sh-c';
        d.style.cssText = `left:${colX[c]}px;top:${r * ROW_H}px;width:${colX[c + 1] - colX[c]}px`;
        d.textContent = formatValue(cell.v, cell.st?.fmt, cell.e);
        cellStyle(d, cell);
        frag.append(d);
      }
    }
    cellsLayer.replaceChildren(frag);
    // cabeçalhos
    const ch = document.createDocumentFragment();
    for (let c = c1; c <= c2; c++) {
      const hd = el('div', { class: 'sh-h' + (c >= rg.c1 && c <= rg.c2 ? ' on' : ''), style: `left:${colX[c]}px;width:${colX[c + 1] - colX[c]}px`, 'data-c': c, text: colName(c) });
      hd.append(el('span', { class: 'sh-rz', 'data-c': c, title: 'Arraste para mudar a largura; clique duplo ajusta ao conteúdo' }));
      ch.append(hd);
    }
    colInner.replaceChildren(ch);
    colInner.style.width = colX[S.cols] + 'px';
    colInner.style.transform = `translateX(${-left}px)`;
    const rh = document.createDocumentFragment();
    for (let r = r1; r <= r2; r++) rh.append(el('div', { class: 'sh-h' + (r >= rg.r1 && r <= rg.r2 ? ' on' : ''), style: `top:${r * ROW_H}px`, 'data-r': r, text: String(r + 1) }));
    rowInner.replaceChildren(rh);
    rowInner.style.transform = `translateY(${-top}px)`;
  }
  function paintSelection() {
    const rg = range();
    const box = (n, r1, c1, r2, c2) => { n.style.cssText = `left:${colX[c1]}px;top:${r1 * ROW_H}px;width:${colX[c2 + 1] - colX[c1]}px;height:${(r2 - r1 + 1) * ROW_H}px`; };
    box(selBox, rg.r1, rg.c1, Math.min(rg.r2, S.rows - 1), Math.min(rg.c2, S.cols - 1));
    selBox.hidden = rg.r1 === rg.r2 && rg.c1 === rg.c2;
    box(curBox, S.sel.r, S.sel.c, S.sel.r, S.sel.c);
    if (!S.editing) placeEditor(S.sel.r, S.sel.c);
    editor.setAttribute('aria-label', `${addr(S.sel.r, S.sel.c)} ${formatValue(cellAt(S.sel.r, S.sel.c)?.v, cellAt(S.sel.r, S.sel.c)?.st?.fmt, cellAt(S.sel.r, S.sel.c)?.e)}`.trim());
    nameBox.value = selBox.hidden ? addr(S.sel.r, S.sel.c) : `${addr(rg.r1, rg.c1)}:${addr(rg.r2, rg.c2)}`;
    if (S.editing?.from !== 'fx') fx.value = S.editing ? editor.value : editText(cellAt(S.sel.r, S.sel.c));
    fmtSel.value = Object.entries(FORMATS).find(([, v]) => v === (cellAt(S.sel.r, S.sel.c)?.st?.fmt || null))?.[0] || 'general';
    // resumo da seleção
    if (!selBox.hidden) {
      let n = 0, sum = 0, count = 0;
      const cl = clampRange(rg);
      for (const [k, cell] of sheet().cells) {
        const [r, c] = unkey(k);
        if (r < cl.r1 || r > cl.r2 || c < cl.c1 || c > cl.c2) continue;
        if (cell.v !== null && cell.v !== '') count++;
        if (typeof cell.v === 'number' && !cell.e) { n++; sum += cell.v; }
      }
      status.textContent = n ? `Soma: ${formatValue(sum)} · Média: ${formatValue(sum / n)} · Contagem: ${count}` : `Contagem: ${count}`;
    } else status.textContent = statusText();
  }
  const statusText = () => `${S.path ? S.path.split('/').pop() : 'ainda não salva'}${S.dirty ? ' · alterações não salvas' : ''}`;
  function paint() { drawWindow(); paintSelection(); paintTabs(); }

  function scrollIntoView(r, c) {
    const y = r * ROW_H, x = colX[c], w = colX[c + 1] - x;
    if (y < body.scrollTop) body.scrollTop = y;
    else if (y + ROW_H > body.scrollTop + body.clientHeight) body.scrollTop = y + ROW_H - body.clientHeight;
    if (x < body.scrollLeft) body.scrollLeft = x;
    else if (x + w > body.scrollLeft + body.clientWidth) body.scrollLeft = x + w - body.clientWidth;
  }

  // ---------- estado / histórico
  const name = () => (S.path ? S.path.split('/').pop() : 'Sem título.xlsx');
  const title = () => opts.onTitle?.((S.dirty ? '• ' : '') + name());
  function markDirty() { if (!S.dirty) { S.dirty = true; title(); } }
  /** Aplica mudanças { k: célula|null } na aba ativa, com desfazer. */
  function apply(changes, label = '') {
    const sh = sheet();
    const rec = { sheet: S.active, items: [] };
    for (const [k, after] of changes) {
      const before = clone(sh.cells.get(k));
      if (after === null || ((after.v === null || after.v === undefined || after.v === '') && !after.f && emptyStyle(after.st))) sh.cells.delete(k);
      else sh.cells.set(k, after);
      rec.items.push({ k, before, after: clone(sh.cells.get(k)) });
    }
    if (!rec.items.length) return;
    S.undo.push(rec); if (S.undo.length > 200) S.undo.shift();
    S.redo = [];
    recalc(S.sheets);
    markDirty();
    paint();
    if (label) live.textContent = label;
  }
  function history(from, to, which) {
    const rec = from.pop();
    if (!rec) return;
    S.active = rec.sheet;
    const sh = sheet();
    for (const it of rec.items) { const v = clone(it[which]); if (v) sh.cells.set(it.k, v); else sh.cells.delete(it.k); }
    to.push(rec);
    recalc(S.sheets);
    markDirty();
    paint();
  }
  const undo = () => history(S.undo, S.redo, 'before');
  const redo = () => history(S.redo, S.undo, 'after');

  // limita seleções enormes (linha/coluna inteira) à área usada
  function clampRange(rg) {
    let mr = 0, mc = 0;
    for (const k of sheet().cells.keys()) { const [r, c] = unkey(k); if (r > mr) mr = r; if (c > mc) mc = c; }
    return { r1: rg.r1, c1: rg.c1, r2: Math.min(rg.r2, Math.max(mr, rg.r1, S.sel.r)), c2: Math.min(rg.c2, Math.max(mc, rg.c1, S.sel.c)) };
  }
  function forRange(fn) {
    const rg = clampRange(range());
    const changes = [];
    for (let r = rg.r1; r <= rg.r2; r++) for (let c = rg.c1; c <= rg.c2; c++) { const k = key(r, c); const out = fn(clone(sheet().cells.get(k)) || { v: null }, r, c); if (out !== undefined) changes.push([k, out]); }
    return changes;
  }
  function setStyle(patch, label) {
    const cur = cellAt(S.sel.r, S.sel.c)?.st || {};
    const toggle = Object.keys(patch).length === 1 && typeof Object.values(patch)[0] === 'boolean';
    const p = toggle ? { [Object.keys(patch)[0]]: !cur[Object.keys(patch)[0]] } : patch;
    apply(forRange((cell) => { cell.st = { ...(cell.st || {}), ...p }; for (const k of Object.keys(cell.st)) if (!cell.st[k]) delete cell.st[k]; if (emptyStyle(cell.st)) delete cell.st; return cell; }), label);
  }
  function clearRange() { apply(forRange((cell) => (cell.v === null && !cell.f ? undefined : { ...cell, v: null, f: undefined, e: undefined })), 'Conteúdo apagado'); }

  // ---------- edição
  function placeEditor(r, c) {
    editor.style.left = colX[c] + 'px';
    editor.style.top = r * ROW_H + 'px';
    editor.style.minWidth = colX[c + 1] - colX[c] + 'px';
    editor.style.height = ROW_H + 'px';
  }
  /** Volta ao modo ocioso: campo invisível na célula atual, com um espaço selecionado (o próximo caractere o substitui). */
  function focusGrid() {
    editor.classList.add('idle');
    editor.value = ' ';
    placeEditor(S.sel.r, S.sel.c);
    editor.focus({ preventScroll: true });
    editor.select();
  }
  function showEditor(from) {
    const { r, c } = S.sel;
    scrollIntoView(r, c);
    S.editing = { r, c, from };
    placeEditor(r, c);
    const st = cellAt(r, c)?.st;
    editor.style.fontWeight = st?.b ? '700' : '';
    editor.style.fontStyle = st?.i ? 'italic' : '';
    if (from === 'cell') editor.classList.remove('idle');
  }
  function startEdit(initial, from = 'cell') {
    showEditor(from);
    editor.value = initial ?? editText(cellAt(S.sel.r, S.sel.c));
    if (from === 'cell') { editor.focus(); editor.setSelectionRange(editor.value.length, editor.value.length); }
    fx.value = editor.value;
  }
  function endEdit(commit, move) {
    if (!S.editing) return;
    const { r, c } = S.editing;
    const text = S.editing.from === 'fx' ? fx.value : editor.value;
    S.editing = null;
    editor.classList.add('idle');
    if (commit) {
      const before = cellAt(r, c);
      if (text !== editText(before)) {
        let parsed;
        try { parsed = parseInput(text); } catch { toast('Fórmula inválida.', true); return startEdit(text); }
        const cell = { ...(clone(before) || {}), v: parsed.v };
        delete cell.e;
        if (parsed.f) cell.f = parsed.f; else delete cell.f;
        if (parsed.fmt && !cell.st?.fmt) cell.st = { ...(cell.st || {}), fmt: parsed.fmt };
        S.sel = { r, c, r2: r, c2: c };
        apply([[key(r, c), cell]], `${addr(r, c)}: ${text}`);
      }
    }
    if (move) moveSel(move[0], move[1], false);
    else paint();
    focusGrid();
  }
  function moveSel(dr, dc, extend) {
    if (extend) { S.sel.r2 = clamp(S.sel.r2 + dr, 0, MAX_ROWS - 1); S.sel.c2 = clamp(S.sel.c2 + dc, 0, MAX_COLS - 1); ensureSize(S.sel.r2, S.sel.c2); scrollIntoView(S.sel.r2, S.sel.c2); }
    else { const r = clamp(S.sel.r + dr, 0, MAX_ROWS - 1), c = clamp(S.sel.c + dc, 0, MAX_COLS - 1); S.sel = { r, c, r2: r, c2: c }; ensureSize(r, c); scrollIntoView(r, c); }
    paint();
  }
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  // ---------- copiar / colar
  function copySel(e, cut) {
    const rg = clampRange(range());
    const rows = [], grid = [];
    for (let r = rg.r1; r <= rg.r2; r++) {
      const line = [], gl = [];
      for (let c = rg.c1; c <= rg.c2; c++) { const cell = cellAt(r, c); line.push(cell ? (cell.f ? formatValue(cell.v, cell.st?.fmt, cell.e) : editText(cell)) : ''); gl.push(clone(cell)); }
      rows.push(line); grid.push(gl);
    }
    const tsv = toTSV(rows);
    S.clip = { tsv, grid, r: rg.r1, c: rg.c1 };
    e.clipboardData.setData('text/plain', tsv);
    e.preventDefault();
    if (cut) clearRange();
  }
  function paste(e) {
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    const { r, c } = S.sel;
    const changes = [];
    if (S.clip && S.clip.tsv === text.replace(/\r\n?/g, '\n').replace(/\n$/, '')) {
      S.clip.grid.forEach((row, i) => row.forEach((cell, j) => {
        const k = key(r + i, c + j);
        if (!cell) { changes.push([k, null]); return; }
        const out = clone(cell);
        if (out.f) out.f = shiftFormula(out.f, r - S.clip.r, c - S.clip.c);
        changes.push([k, out]);
      }));
    } else {
      parseTSV(text).forEach((row, i) => row.forEach((txt, j) => {
        if (r + i >= MAX_ROWS || c + j >= MAX_COLS) return;
        const k = key(r + i, c + j);
        let p;
        try { p = parseInput(txt); } catch { p = { v: txt }; }
        const cell = { ...(clone(sheet().cells.get(k)) || {}), v: p.v };
        delete cell.e;
        if (p.f) cell.f = p.f; else delete cell.f;
        if (p.fmt && !cell.st?.fmt) cell.st = { ...(cell.st || {}), fmt: p.fmt };
        changes.push([k, cell]);
      }));
    }
    const rows = Math.max(...changes.map(([k]) => unkey(k)[0])), cols = Math.max(...changes.map(([k]) => unkey(k)[1]));
    ensureSize(rows, cols);
    S.sel = { r, c, r2: rows, c2: cols };
    apply(changes, 'Colado');
  }

  // ---------- teclado e mouse
  function gridKey(e) {
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key;
    if (mod && k.toLowerCase() === 'z') { e.preventDefault(); return e.shiftKey ? redo() : undo(); }
    if (mod && k.toLowerCase() === 'y') { e.preventDefault(); return redo(); }
    if (mod && k.toLowerCase() === 'b') { e.preventDefault(); return setStyle({ b: true }, 'Negrito'); }
    if (mod && k.toLowerCase() === 'i') { e.preventDefault(); return setStyle({ i: true }, 'Itálico'); }
    if (mod && k.toLowerCase() === 'u') { e.preventDefault(); return setStyle({ u: true }, 'Sublinhado'); }
    if (mod && k.toLowerCase() === 's') { e.preventDefault(); return save(e.shiftKey); }
    if (mod && k.toLowerCase() === 'a') { e.preventDefault(); S.sel = { r: 0, c: 0, r2: S.rows - 1, c2: S.cols - 1 }; return paint(); }
    const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (moves[k]) { e.preventDefault(); return moveSel(...moves[k], e.shiftKey); }
    if (k === 'Enter') { e.preventDefault(); return moveSel(e.shiftKey ? -1 : 1, 0, false); }
    if (k === 'Tab') { e.preventDefault(); return moveSel(0, e.shiftKey ? -1 : 1, false); }
    if (k === 'PageDown' || k === 'PageUp') { e.preventDefault(); return moveSel((k === 'PageDown' ? 1 : -1) * Math.floor(body.clientHeight / ROW_H), 0, e.shiftKey); }
    if (k === 'Home') { e.preventDefault(); S.sel = { r: S.sel.r, c: 0, r2: S.sel.r, c2: 0 }; scrollIntoView(S.sel.r, 0); return paint(); }
    if (k === 'F2') { e.preventDefault(); return startEdit(); }
    if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); return clearRange(); }
    if (k === 'Escape') e.preventDefault();
  }
  editor.addEventListener('copy', (e) => !S.editing && copySel(e, false));
  editor.addEventListener('cut', (e) => !S.editing && copySel(e, true));
  editor.addEventListener('paste', (e) => !S.editing && paste(e));
  body.addEventListener('scroll', schedule);
  editor.addEventListener('keydown', (e) => {
    if (!S.editing) return gridKey(e);
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); endEdit(true, [e.shiftKey ? -1 : 1, 0]); }
    else if (e.key === 'Tab') { e.preventDefault(); endEdit(true, [0, e.shiftKey ? -1 : 1]); }
    else if (e.key === 'Escape') { e.preventDefault(); endEdit(false); }
  });
  editor.addEventListener('input', () => {
    if (!S.editing) showEditor('cell'); // digitou numa célula selecionada: começa a editar com o que veio
    fx.value = editor.value;
  });
  editor.addEventListener('blur', () => { if (S.editing?.from === 'cell') endEdit(true); });
  fx.addEventListener('focus', () => { if (!S.editing) startEdit(undefined, 'fx'); });
  fx.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); endEdit(true, [1, 0]); }
    else if (e.key === 'Escape') { e.preventDefault(); endEdit(false); }
  });
  fx.addEventListener('blur', () => { if (S.editing?.from === 'fx') endEdit(true); });
  nameBox.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const [a, b] = nameBox.value.trim().split(':').map(parseAddr);
    if (!a) return toast('Endereço inválido (ex.: B12 ou A1:C10).', true);
    ensureSize((b || a).r, (b || a).c);
    S.sel = { r: a.r, c: a.c, r2: (b || a).r, c2: (b || a).c };
    scrollIntoView(a.r, a.c); paint(); focusGrid();
  });

  const hit = (e) => { const rect = space.getBoundingClientRect(); const x = e.clientX - rect.left, y = e.clientY - rect.top; return { r: clamp(Math.floor(y / ROW_H), 0, S.rows - 1), c: colAtX(Math.max(0, x)) }; };
  let dragging = false;
  space.addEventListener('pointerdown', (e) => {
    if (e.target === editor || e.button !== 0) return;
    if (S.editing) endEdit(true);
    const { r, c } = hit(e);
    if (e.shiftKey) { S.sel.r2 = r; S.sel.c2 = c; } else S.sel = { r, c, r2: r, c2: c };
    dragging = true;
    space.setPointerCapture(e.pointerId);
    e.preventDefault();
    paint();
    focusGrid();
  });
  space.addEventListener('pointermove', (e) => { if (!dragging) return; const { r, c } = hit(e); if (r !== S.sel.r2 || c !== S.sel.c2) { S.sel.r2 = r; S.sel.c2 = c; paint(); } });
  space.addEventListener('pointerup', () => { dragging = false; });
  space.addEventListener('dblclick', (e) => { if (e.target !== editor) startEdit(); });

  // cabeçalhos: selecionar coluna/linha e mudar largura
  colHead.addEventListener('pointerdown', (e) => {
    const rz = e.target.closest('.sh-rz');
    if (rz) {
      e.preventDefault();
      const c = Number(rz.dataset.c), x0 = e.clientX, w0 = colX[c + 1] - colX[c];
      const before = sheet().cols.get(c);
      const mv = (ev) => { sheet().cols.set(c, charsOf(Math.max(16, w0 + ev.clientX - x0))); layout(); paint(); };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); if (sheet().cols.get(c) !== before) markDirty(); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
      return;
    }
    const h = e.target.closest('.sh-h');
    if (!h) return;
    const c = Number(h.dataset.c);
    if (e.shiftKey) { S.sel.c2 = c; S.sel.r2 = S.rows - 1; S.sel.r = 0; } else S.sel = { r: 0, c, r2: S.rows - 1, c2: c };
    paint(); focusGrid();
  });
  colHead.addEventListener('dblclick', (e) => {
    const rz = e.target.closest('.sh-rz');
    if (!rz) return;
    const c = Number(rz.dataset.c);
    let max = 4;
    for (const [k, cell] of sheet().cells) if (unkey(k)[1] === c) max = Math.max(max, formatValue(cell.v, cell.st?.fmt, cell.e).length * (cell.st?.b ? 1.1 : 1));
    sheet().cols.set(c, Math.min(80, Math.round(max + 1)));
    layout(); paint(); markDirty();
  });
  rowHead.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('.sh-h');
    if (!h) return;
    const r = Number(h.dataset.r);
    if (e.shiftKey) { S.sel.r2 = r; S.sel.c2 = S.cols - 1; S.sel.c = 0; } else S.sel = { r, c: 0, r2: r, c2: S.cols - 1 };
    paint(); focusGrid();
  });

  // ---------- abas
  function paintTabs() {
    tabs.replaceChildren(...S.sheets.map((s, i) => el('button', {
      class: 'sh-tab' + (i === S.active ? ' on' : ''), role: 'tab', 'aria-selected': i === S.active ? 'true' : 'false', text: s.name,
      title: 'Clique duplo para renomear',
      onclick: () => { if (S.active !== i) { if (S.editing) endEdit(true); S.active = i; S.sel = { r: 0, c: 0, r2: 0, c2: 0 }; fitUsed(); body.scrollTop = 0; body.scrollLeft = 0; paint(); } },
      ondblclick: () => renameSheet(i),
    })),
    el('button', { class: 'sh-tab add', text: '+', title: 'Nova aba', 'aria-label': 'Nova aba', onclick: addSheet }),
    S.sheets.length > 1 ? el('button', { class: 'sh-tab del', text: 'Excluir aba', 'aria-label': `Excluir a aba ${sheet().name}`, onclick: deleteSheet }) : '');
  }
  const validName = (n, except) => {
    n = n.replace(/[[\]:*?/\\]/g, '').trim().replace(/^'+|'+$/g, '').slice(0, 31);
    if (!n) return null;
    if (S.sheets.some((s, i) => i !== except && s.name.toLowerCase() === n.toLowerCase())) { toast('Já existe uma aba com esse nome.', true); return null; }
    return n;
  };
  function addSheet() {
    let n = S.sheets.length + 1;
    while (S.sheets.some((s) => s.name.toLowerCase() === `planilha${n}`)) n++;
    S.sheets.push({ name: `Planilha${n}`, cells: new Map(), cols: new Map() });
    S.active = S.sheets.length - 1;
    S.sel = { r: 0, c: 0, r2: 0, c2: 0 };
    fitUsed(); markDirty(); paint();
  }
  async function renameSheet(i) {
    const old = S.sheets[i].name;
    const n = validName((await ask('Nome da aba (até 31 caracteres)', { value: old })) || '', i);
    if (!n || n === old) return;
    S.sheets[i].name = n;
    for (const s of S.sheets) for (const cell of s.cells.values()) if (cell.f) cell.f = renameSheetRefs(cell.f, old, n);
    recalc(S.sheets); markDirty(); paint();
  }
  async function deleteSheet() {
    if (S.sheets.length < 2) return;
    if (!(await confirmBox(`Excluir a aba “${sheet().name}” e todo o seu conteúdo? Isso não pode ser desfeito.`, { ok: 'Excluir aba' }))) return;
    S.sheets.splice(S.active, 1);
    S.active = Math.max(0, S.active - 1);
    S.undo = S.undo.filter((u) => u.sheet < S.sheets.length); S.redo = [];
    recalc(S.sheets); fitUsed(); markDirty(); paint();
  }

  // ---------- arquivo
  async function confirmDiscard() {
    return !S.dirty || confirmBox(`Descartar as alterações em “${name()}”?`, { ok: 'Descartar', danger: true });
  }
  function load(book, path) {
    S.sheets = fromModel(book);
    S.active = 0; S.path = path; S.dirty = false; lembrar(path, 'office'); S.undo = []; S.redo = [];
    S.sel = { r: 0, c: 0, r2: 0, c2: 0 };
    recalc(S.sheets);
    fitUsed(); body.scrollTop = 0; body.scrollLeft = 0;
    title(); paint();
  }
  async function newBook() { if (await confirmDiscard()) load({ sheets: [] }, null); }
  async function open(path) {
    if (!path) {
      if (!(await confirmDiscard())) return;
      path = await pickFile([{ name: 'Planilha', extensions: SHEET_EXT }]).catch(() => null);
      if (!path) return;
    }
    try {
      const book = await invoke('sheet_open', { path });
      // .xls/.ods abrem, mas são salvos como .xlsx ao lado
      load(book, /\.xlsx$/i.test(path) ? path : null);
      if (!/\.xlsx$/i.test(path)) { S.suggest = path.replace(/\.[^.\/]+$/, '.xlsx'); toast('Aberto. Ao salvar, vira um arquivo .xlsx.'); }
    } catch (e) { toast(errMsg(e), true); }
  }
  async function save(as = false) {
    if (S.editing) endEdit(true);
    let path = S.path;
    if (!path || as) {
      path = await pickSave(S.suggest?.split('/').pop() || name(), [{ name: 'Pasta de trabalho do Excel', extensions: ['xlsx'] }]).catch(() => null);
      if (!path) return false;
      if (!/\.xlsx$/i.test(path)) path += '.xlsx';
    }
    try {
      recalc(S.sheets); // resultados em cache no arquivo
      await invoke('sheet_save', { path, book: toModel(S.sheets) });
      S.path = path; S.dirty = false; lembrar(path, 'office'); S.suggest = null; title(); paint();
      toast(`Salvo: ${name()}`);
      return true;
    } catch (e) { toast(errMsg(e), true); return false; }
  }

  // ---------- barra
  const b = (text, label, fn, cls = '') => el('button', { class: 'ib ' + cls, text, title: label, 'aria-label': label, onmousedown: (e) => e.preventDefault(), onclick: fn });
  const fmtSel = el('select', { 'aria-label': 'Formato de número', onchange: (e) => { setStyle({ fmt: FORMATS[e.target.value] }, 'Formato'); focusGrid(); } }, ...FMT_OPTS.map(([v, t]) => el('option', { value: v, text: t })));
  const color = el('input', { type: 'color', value: '#c00000', title: 'Cor do texto', 'aria-label': 'Cor do texto', onchange: (e) => setStyle({ color: e.target.value.slice(1).toUpperCase() }, 'Cor') });
  const fill = el('input', { type: 'color', value: '#fff2cc', title: 'Cor de preenchimento', 'aria-label': 'Cor de preenchimento', onchange: (e) => setStyle({ fill: e.target.value.slice(1).toUpperCase() }, 'Preenchimento') });
  const bar = el('div', { class: 'doc-toolbar', role: 'toolbar', 'aria-label': 'Planilha' },
    el('div', { class: 'grp' },
      b('Novo', 'Nova planilha', newBook, 'txt'), b('Abrir', 'Abrir planilha (.xlsx, .xls, .ods)', () => open(), 'txt'),
      b('Salvar', 'Salvar (⌘S)', () => save(), 'txt'), b('Salvar como', 'Salvar como…', () => save(true), 'txt')),
    el('div', { class: 'grp' }, b('↶', 'Desfazer (⌘Z)', undo), b('↷', 'Refazer (⇧⌘Z)', redo)),
    el('div', { class: 'grp' },
      b('N', 'Negrito (⌘B)', () => setStyle({ b: true }, 'Negrito'), 'fb'), b('I', 'Itálico (⌘I)', () => setStyle({ i: true }, 'Itálico'), 'fi'),
      b('S', 'Sublinhado (⌘U)', () => setStyle({ u: true }, 'Sublinhado'), 'fu'), color, fill,
      b('⌫', 'Limpar formatação', () => apply(forRange((cell) => (cell.st ? { ...cell, st: undefined } : undefined)), 'Formatação limpa'))),
    el('div', { class: 'grp' },
      b('⟸', 'Alinhar à esquerda', () => setStyle({ align: 'left' })), b('⟺', 'Centralizar', () => setStyle({ align: 'center' })), b('⟹', 'Alinhar à direita', () => setStyle({ align: 'right' }))),
    el('div', { class: 'grp' }, fmtSel,
      b('Σ', 'Soma automática', autoSum)));
  function autoSum() {
    // soma os números logo acima (ou à esquerda) da célula atual
    const { r, c } = S.sel;
    let r0 = r - 1;
    while (r0 >= 0 && typeof cellAt(r0, c)?.v === 'number') r0--;
    if (r0 < r - 1) return apply([[key(r, c), { ...(clone(cellAt(r, c)) || {}), f: `SUM(${addr(r0 + 1, c)}:${addr(r - 1, c)})`, v: null }]], 'Soma');
    let c0 = c - 1;
    while (c0 >= 0 && typeof cellAt(r, c0)?.v === 'number') c0--;
    if (c0 < c - 1) return apply([[key(r, c), { ...(clone(cellAt(r, c)) || {}), f: `SUM(${addr(r, c0 + 1)}:${addr(r, c - 1)})`, v: null }]], 'Soma');
    startEdit('=SOMA()');
    editor.setSelectionRange(6, 6);
  }

  const gridBox = el('div', { class: 'sh-grid', style: `--head-w:${HEAD_W}px;--head-h:${HEAD_H}px;--row-h:${ROW_H}px` }, corner, colHead, rowHead, body);
  root.append(el('div', { class: 'sh-editor' }, bar, el('div', { class: 'sh-fxbar' }, nameBox, el('span', { class: 'sh-fxlabel', text: 'ƒx', 'aria-hidden': 'true' }), fx), gridBox, el('div', { class: 'sh-foot' }, tabs, status), live));
  new ResizeObserver(schedule).observe(body);
  load({ sheets: [] }, null);
  if (opts.path) open(opts.path);

  const api = {
    open, save, isDirty: () => S.dirty, focus: () => focusGrid(), body,
    getText: () => toTSV([...sheet().cells.entries()].slice(0, 5000).map(([k, c]) => [addr(...unkey(k)), formatValue(c.v, c.st?.fmt, c.e)])),
    /** Para o autoteste: estado do modelo atual. */
    model: () => toModel(S.sheets),
  };
  instances.set(root, api);
  return api;
}
