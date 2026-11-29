// Documento: conversão entre a página editável (DOM) e o modelo que o Rust grava em .docx
// (ver src-tauri/src/documento.rs). Só cria nós com createElement/textContent: nenhum texto do
// documento passa por innerHTML.

const BLOCK_TAG = { p: 'p', h1: 'h1', h2: 'h2', h3: 'h3', quote: 'blockquote' };
const TAG_STYLE = { P: 'p', DIV: 'p', H1: 'h1', H2: 'h2', H3: 'h3', H4: 'h3', H5: 'h3', H6: 'h3', BLOCKQUOTE: 'quote' };

// ---------------------------------------------------------------- funções puras (testadas com node --test)

/** "rgb(192, 0, 0)" | "#c00000" | "#c00" → "C00000"; preto/inválido → null. */
export function toHex(c) {
  if (!c) return null;
  let m = /^#([0-9a-f]{3})$/i.exec(c);
  if (m) return m[1].split('').map((x) => x + x).join('').toUpperCase().replace(/^000000$/, '') || null;
  m = /^#([0-9a-f]{6})$/i.exec(c);
  if (m) return m[1].toUpperCase() === '000000' ? null : m[1].toUpperCase();
  m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/i.exec(c);
  if (m) { const h = m.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase(); return h === '000000' ? null : h; }
  return null;
}

/** "14pt" | "18.6667px" | "x-large" → pontos (arredondado a 0,5). */
export function toPt(s) {
  if (!s) return null;
  const KW = { 'xx-small': 7.5, 'x-small': 7.5, small: 10, medium: 12, large: 13.5, 'x-large': 18, 'xx-large': 24, 'xxx-large': 36 };
  if (KW[s]) return KW[s];
  const m = /^([\d.]+)(pt|px)$/.exec(s.trim());
  if (!m) return null;
  const pt = m[2] === 'pt' ? Number(m[1]) : Number(m[1]) * 0.75;
  return Math.round(pt * 2) / 2;
}

/** Primeira família de uma lista CSS de fontes, sem aspas. */
export const firstFont = (f) => (f ? f.split(',')[0].trim().replace(/^["']|["']$/g, '') || null : null);

const sameFmt = (a, b) => ['b', 'i', 'u', 's', 'color', 'size', 'font', 'link'].every((k) => (a[k] ?? null) === (b[k] ?? null));

/** Junta runs vizinhos com a mesma formatação e remove os vazios. */
export function mergeRuns(runs) {
  const out = [];
  for (const r of runs) {
    if (!r.text) continue;
    const last = out[out.length - 1];
    if (last && sameFmt(last, r)) last.text += r.text; else out.push({ ...r });
  }
  return out;
}

// ---------------------------------------------------------------- modelo → DOM

function runEl(r) {
  let node = document.createTextNode(r.text);
  const wrap = (tag) => { const e = document.createElement(tag); e.append(node); node = e; };
  // quebras de linha viram <br>
  if (r.text.includes('\n')) {
    const frag = document.createElement('span');
    r.text.split('\n').forEach((part, i) => { if (i) frag.append(document.createElement('br')); frag.append(document.createTextNode(part)); });
    node = frag;
  }
  if (r.b) wrap('b');
  if (r.i) wrap('i');
  if (r.u) wrap('u');
  if (r.s) wrap('s');
  if (r.color || r.size || r.font) {
    const s = document.createElement('span');
    if (r.color) s.style.color = '#' + r.color;
    if (r.size) s.style.fontSize = r.size + 'pt';
    if (r.font) s.style.fontFamily = `"${r.font}"`;
    s.append(node); node = s;
  }
  if (r.link && /^(https?:|mailto:)/.test(r.link)) { const a = document.createElement('a'); a.href = r.link; a.dataset.ext = '1'; a.append(node); node = a; }
  return node;
}

function paraEl(p) {
  const e = document.createElement(BLOCK_TAG[p.style] || 'p');
  if (p.align && p.align !== 'left') e.style.textAlign = p.align;
  if (!p.runs?.length) e.append(document.createElement('br'));
  for (const r of p.runs || []) e.append(runEl(r));
  return e;
}

function imageEl(img) {
  const wrap = document.createElement('p');
  wrap.className = 'doc-img';
  const i = document.createElement('img');
  i.src = 'data:image/png;base64,' + img.data;
  i.width = img.width; i.height = img.height;
  i.alt = '';
  wrap.append(i);
  return wrap;
}

function pageBreakEl() {
  const hr = document.createElement('hr');
  hr.className = 'page-break';
  hr.contentEditable = 'false';
  hr.title = 'Quebra de página';
  return hr;
}

function tableEl(t) {
  const table = document.createElement('table');
  const tb = document.createElement('tbody');
  for (const row of t.rows) {
    const tr = document.createElement('tr');
    for (const c of row) {
      const td = document.createElement('td');
      (c.paras.length ? c.paras : [{ style: 'p', align: 'left', runs: [] }]).forEach((p) => td.append(paraEl(p)));
      tr.append(td);
    }
    tb.append(tr);
  }
  table.append(tb);
  return table;
}

/** Preenche `root` (a folha editável) com o documento. */
export function renderDoc(root, doc) {
  root.replaceChildren();
  const stack = []; // listas abertas: [{ el, ordered, level }]
  const closeLists = (toLevel = -1) => { while (stack.length && stack[stack.length - 1].level > toLevel) stack.pop(); };
  for (const b of doc.blocks || []) {
    if (b.type === 'p' && b.list) {
      const { ordered, level } = b.list;
      closeLists(level);
      const top = stack[stack.length - 1];
      if (!top || top.level < level || top.ordered !== ordered) {
        if (top && top.level === level) stack.pop();
        const list = document.createElement(ordered ? 'ol' : 'ul');
        const parent = stack[stack.length - 1];
        (parent ? (parent.el.lastElementChild || parent.el) : root).append(list);
        stack.push({ el: list, ordered, level });
      }
      const li = document.createElement('li');
      if (b.align && b.align !== 'left') li.style.textAlign = b.align;
      (b.runs.length ? b.runs : []).forEach((r) => li.append(runEl(r)));
      if (!b.runs.length) li.append(document.createElement('br'));
      stack[stack.length - 1].el.append(li);
      continue;
    }
    closeLists();
    if (b.type === 'p') root.append(paraEl(b));
    else if (b.type === 'table') root.append(tableEl(b));
    else if (b.type === 'image') root.append(imageEl(b));
    else if (b.type === 'pagebreak') root.append(pageBreakEl());
  }
  if (!root.firstChild) root.append(paraEl({ style: 'p', align: 'left', runs: [] }));
}

// ---------------------------------------------------------------- DOM → modelo

function inlineRuns(node, fmt, out) {
  if (node.nodeType === 3) { out.push({ ...fmt, text: node.nodeValue.replace(/\u2028/g, '\n').replace(/\u00a0/g, ' ') }); return; }
  if (node.nodeType !== 1) return;
  const t = node.tagName;
  if (t === 'BR') { out.push({ ...fmt, text: '\n' }); return; }
  if (t === 'IMG' || t === 'UL' || t === 'OL') return; // tratados como blocos
  const f = { ...fmt };
  if (t === 'B' || t === 'STRONG') f.b = true;
  if (t === 'I' || t === 'EM') f.i = true;
  if (t === 'U') f.u = true;
  if (t === 'S' || t === 'STRIKE' || t === 'DEL') f.s = true;
  if (t === 'A' && /^(https?:|mailto:)/.test(node.getAttribute('href') || '')) f.link = node.getAttribute('href');
  const st = node.style;
  if (st) {
    if (st.fontWeight === 'bold' || Number(st.fontWeight) >= 600) f.b = true;
    if (st.fontStyle === 'italic') f.i = true;
    const deco = st.textDecorationLine || st.textDecoration || '';
    if (deco.includes('underline')) f.u = true;
    if (deco.includes('line-through')) f.s = true;
    const c = toHex(st.color); if (c) f.color = c;
    const sz = toPt(st.fontSize); if (sz) f.size = sz;
    const ff = firstFont(st.fontFamily); if (ff) f.font = ff;
  }
  if (t === 'FONT') {
    const c = toHex(node.getAttribute('color')); if (c) f.color = c;
    const ff = firstFont(node.getAttribute('face')); if (ff) f.font = ff;
  }
  for (const ch of node.childNodes) inlineRuns(ch, f, out);
}

function paraOf(el, style, list) {
  const runs = [];
  for (const ch of el.childNodes) inlineRuns(ch, {}, runs);
  // o <br> final que o editor põe em parágrafo vazio não é conteúdo
  while (runs.length && runs[runs.length - 1].text === '\n') runs.pop();
  return { type: 'p', style, align: ['center', 'right', 'justify'].includes(el.style.textAlign) ? el.style.textAlign : 'left', list: list || null, runs: mergeRuns(runs) };
}

function imagesIn(el) {
  return [...el.querySelectorAll('img')].filter((i) => i.src.startsWith('data:image/')).map((i) => ({
    type: 'image', data: i.src.split(',')[1], width: Math.round(i.width || i.naturalWidth || 100), height: Math.round(i.height || i.naturalHeight || 100),
  }));
}

function listBlocks(listEl, level, out) {
  const ordered = listEl.tagName === 'OL';
  for (const li of listEl.children) {
    if (li.tagName !== 'LI') continue;
    const clone = li.cloneNode(true);
    clone.querySelectorAll('ul,ol').forEach((n) => n.remove());
    out.push(paraOf(clone, 'p', { ordered, level: Math.min(level, 8) }));
    for (const sub of li.children) if (sub.tagName === 'UL' || sub.tagName === 'OL') listBlocks(sub, level + 1, out);
  }
}

/** Lê a folha editável e devolve o modelo { blocks } que o Rust grava em .docx. */
export function readDoc(root) {
  const blocks = [];
  for (const el of root.children) {
    const t = el.tagName;
    if (t === 'HR') { blocks.push({ type: 'pagebreak' }); continue; }
    if (t === 'UL' || t === 'OL') { listBlocks(el, 0, blocks); continue; }
    if (t === 'TABLE') {
      blocks.push({ type: 'table', rows: [...el.querySelectorAll(':scope > tbody > tr, :scope > tr')].map((tr) => [...tr.children].map((td) => {
        const kids = [...td.children].filter((k) => TAG_STYLE[k.tagName]);
        return { paras: (kids.length ? kids : [td]).map((k) => { const { type, list, ...p } = paraOf(k, TAG_STYLE[k.tagName] || 'p'); return { ...p, list: null }; }) };
      })) });
      continue;
    }
    const imgs = imagesIn(el);
    const lists = [...el.children].filter((k) => k.tagName === 'UL' || k.tagName === 'OL');
    if (lists.length) {
      // o WebKit cria lista dentro do parágrafo (<p><ol>…</ol></p>): texto antes, lista, texto depois
      let seg = el.cloneNode(false);
      const flush = () => { const p = paraOf(seg, TAG_STYLE[t] || 'p'); if (p.runs.length) blocks.push(p); seg = el.cloneNode(false); };
      for (const ch of el.childNodes) {
        if (ch.nodeType === 1 && (ch.tagName === 'UL' || ch.tagName === 'OL')) { flush(); listBlocks(ch, 0, blocks); } else seg.append(ch.cloneNode(true));
      }
      flush();
      blocks.push(...imgs);
      continue;
    }
    const p = paraOf(el, TAG_STYLE[t] || 'p');
    if (p.runs.length || !imgs.length) blocks.push(p);
    blocks.push(...imgs);
  }
  return { blocks };
}
