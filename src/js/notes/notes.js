// Obsidian Notes: vault de .md puros em ~/Documents/ExcaliburVault (compatível com Obsidian).
import { invoke } from '../api.js';
import { el, clear, debounce, toast, errMsg, ask, confirmBox, encolhivel } from '../util.js';
import { renderMarkdown } from '../md.js';
import { exportMenuItems } from '../export.js';
import { share } from '../share.js';
import { popMenu } from '../desktop/menu.js';
import { icon, iconBtn } from '../icons.js';

let inst = null;

export async function mount(root, ctx) {
  const S = { notes: [], names: new Set(), current: null, folder: null, tag: null, fav: false, mode: 'edit', dirty: false };
  const favs = () => { try { return JSON.parse(localStorage.getItem('exc.noteFavs') || '[]'); } catch { return []; } };
  const setFavs = (v) => { try { localStorage.setItem('exc.noteFavs', JSON.stringify(v)); } catch { /* sem armazenamento */ } };

  const folders = el('div'), tags = el('div'), list = el('div');
  const search = el('input', { placeholder: 'Buscar nas notas…', style: 'width:100%;margin-bottom:8px', 'aria-label': 'Buscar nas notas' });
  const titleEl = el('span', { class: 'grow muted', text: 'Nenhuma nota aberta' });
  const area = el('textarea', { spellcheck: 'false', 'aria-label': 'Texto da nota', placeholder: 'Escreva em Markdown. Use [[Nome]] para ligar notas e #tags.' });
  const preview = el('div', { class: 'preview', hidden: true });
  const back = el('div', { class: 'backlinks', hidden: true });
  const graphBox = el('div', { class: 'graph', hidden: true });
  const ac = el('div', { class: 'ac', hidden: true });
  const btnMode = iconBtn('eye', 'Visualizar', () => setMode(S.mode === 'edit' ? 'view' : 'edit'));
  const btnFav = iconBtn('star', 'Favoritar', toggleFav);

  const pintarFav = (on) => { btnFav.replaceChildren(icon('star', { filled: on })); btnFav.classList.toggle('on', on); btnFav.setAttribute('aria-pressed', String(on)); };
  const bar = el('div', { class: 'ed-bar' }, titleEl, btnFav, btnMode,
    iconBtn('graph', 'Grafo: ligações entre as notas', toggleGraph),
    iconBtn('download', 'Exportar como Word, PDF, Markdown ou HTML', (e) => {
      if (!S.current) return toast('Abra uma nota primeiro.', true);
      const r = e.currentTarget.getBoundingClientRect();
      popMenu(r.left, r.bottom + 2, exportMenuItems(() => ({ md: area.value, title: titleEl.textContent })));
    }),
    iconBtn('share', 'Enviar para Morse, Courier, Fluxo…', () => {
      if (!S.current) return toast('Abra uma nota primeiro.', true);
      share({ from: 'notes', title: titleEl.textContent, text: area.value });
    }),
    iconBtn('nova', 'Perguntar à Nova sobre esta nota', () => S.current ? ctx.openApp('ai', { payload: { context: { label: 'Nota: ' + titleEl.textContent, text: area.value } } }) : toast('Abra uma nota primeiro.', true)),
    iconBtn('trash', 'Excluir nota', removeNote));

  // itens da coluna com ícone (decisão #132): encolhida, ela fica só com os ícones; Enter e Espaço também abrem
  const ICO_LADO = {
    nova: '<path d="M12 5v14M5 12h14"/>',
    fav: '<path d="m12 4 2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z"/>',
    todas: '<path d="M6 4.5h9l3 3v12H6z"/><path d="M9 11h6M9 14.5h6"/>',
    pasta: '<path d="M3.5 6.5a1 1 0 0 1 1-1h5l2 2h8a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z"/>',
    tag: '<path d="M9 4 7 20M17 4l-2 16M4.5 9h16M3.5 15h16"/>',
  };
  const icoLado = (k) => { const s = el('span', { class: 'nt-ico', 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 24 24">${ICO_LADO[k]}</svg>`; return s; }; // SVG estático
  const itemLado = (k, texto, ativo, onclick, extra = null) => el('div', { class: 'list-item nt-item' + (ativo ? ' active' : ''), role: 'button', tabindex: '0', 'aria-current': ativo ? 'true' : null, onclick,
    onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onclick(); } } }, icoLado(k), el('span', { class: 'lado-texto', text: texto }), extra);

  root.append(el('div', { class: 'notes' },
    encolhivel(el('div', { class: 'side' },
      el('button', { class: 'btn primary nt-nova', 'aria-label': 'Nova nota', onclick: newNote }, icoLado('nova'), el('span', { class: 'lado-texto', 'aria-hidden': 'true', text: 'Nova nota' })),
      itemLado('fav', 'Favoritas', false, () => { S.fav = !S.fav; S.folder = null; S.tag = null; paintList(); }),
      el('div', { class: 'muted lado-some', style: 'margin-top:8px', text: 'PASTAS' }), folders,
      el('div', { class: 'muted lado-some', style: 'margin-top:12px', text: 'TAGS' }), tags), 'notas', 'as pastas', { icones: true }),
    el('div', {}, search, list),
    el('div', { class: 'editor' }, bar, el('div', { class: 'ed-main' }, area, preview, graphBox, ac), back)));

  ctx.getText = () => area.value;
  ctx.barraMax?.(bar, 'dir'); // maximizado, a barra da nota sobe para a barra da janela (decisão #117)

  async function refresh() {
    const [ns, fs, ts, names] = await Promise.all([invoke('notes_list'), invoke('notes_folders'), invoke('notes_tags'), invoke('notes_names')]);
    S.notes = ns; S.names = new Set(names.map((n) => n.toLowerCase()));
    clear(folders).append(itemLado('todas', 'Todas', S.folder == null && !S.fav, () => { S.folder = null; S.tag = null; S.fav = false; paintList(); }));
    fs.forEach((f) => folders.append(itemLado('pasta', f, S.folder === f, () => { S.folder = f; S.tag = null; S.fav = false; paintList(); })));
    clear(tags);
    ts.slice(0, 30).forEach(([t, n]) => tags.append(itemLado('tag', t, S.tag === t, () => { S.tag = S.tag === t ? null : t; S.folder = null; S.fav = false; paintList(); }, el('span', { class: 'muted lado-texto nt-n', text: String(n) }))));
    paintList();
  }

  function paintList() {
    clear(list);
    let ns = S.notes;
    if (S.fav) ns = ns.filter((n) => favs().includes(n.path));
    if (S.folder != null) ns = ns.filter((n) => n.folder === S.folder);
    if (S.tag) ns = ns.filter((n) => n.tags.includes(S.tag));
    if (!ns.length) list.append(el('div', { class: 'empty', text: 'Nada aqui.' }));
    ns.forEach((n) => list.append(el('div', { class: 'list-item' + (S.current === n.path ? ' active' : ''), onclick: () => open(n.path) },
      el('div', { text: (favs().includes(n.path) ? '★ ' : '') + n.name }), n.folder ? el('div', { class: 'muted', text: n.folder }) : null)));
  }

  const doSearch = debounce(async () => {
    const q = search.value.trim();
    if (!q) return paintList();
    const hits = await invoke('notes_search', { query: q });
    clear(list);
    if (!hits.length) list.append(el('div', { class: 'empty', text: 'Sem resultados.' }));
    hits.forEach((h) => list.append(el('div', { class: 'list-item', onclick: () => open(h.path) }, el('div', { text: h.name }), el('div', { class: 'muted', text: h.snippet }))));
  }, 120);
  search.addEventListener('input', doSearch);

  async function open(path) {
    await save();
    S.current = path;
    area.value = await invoke('notes_read', { path });
    titleEl.textContent = path.replace(/\.md$/, ''); titleEl.classList.remove('muted');
    pintarFav(favs().includes(path));
    graphBox.hidden = true; setMode('edit'); paintList(); loadBacklinks();
    ctx.win.setTitle(titleEl.textContent);
  }

  async function save() {
    if (!S.current || !S.dirty) return;
    S.dirty = false;
    try { await invoke('notes_write', { path: S.current, content: area.value }); } catch (e) { S.dirty = true; toast('Falha ao salvar: ' + errMsg(e), true); }
  }
  const autosave = debounce(async () => { await save(); refresh(); loadBacklinks(); }, 700);

  async function newNote() {
    const name = await ask('Nome da nova nota');
    if (!name) return;
    try { const path = await invoke('notes_create', { name, folder: S.folder }); await refresh(); await open(path); } catch (e) { toast(errMsg(e), true); }
  }
  async function removeNote() {
    if (!S.current) return;
    if (!(await confirmBox(`Mover a nota “${titleEl.textContent}” para a Lixeira? Você pode restaurá-la depois.`, { ok: 'Mover para a Lixeira' }))) return;
    try { await invoke('notes_delete', { path: S.current }); S.current = null; S.dirty = false; area.value = ''; titleEl.textContent = 'Nenhuma nota aberta'; await refresh(); toast('Nota movida para a Lixeira.'); } catch (e) { toast(errMsg(e), true); }
  }
  function toggleFav() {
    if (!S.current) return;
    const f = favs(); const i = f.indexOf(S.current);
    if (i >= 0) f.splice(i, 1); else f.push(S.current);
    setFavs(f); pintarFav(i < 0); paintList();
  }

  async function loadBacklinks() {
    if (!S.current) { back.hidden = true; return; }
    const hits = await invoke('notes_backlinks', { name: S.current.split('/').pop().replace(/\.md$/, '') });
    clear(back).append(el('div', { class: 'muted', text: `BACKLINKS (${hits.length})` }));
    hits.forEach((h) => back.append(el('div', { class: 'list-item', onclick: () => open(h.path) }, el('b', { text: h.name }), ' ', el('span', { class: 'muted', text: h.snippet }))));
    back.hidden = false;
  }

  function setMode(m) {
    S.mode = m; area.hidden = m !== 'edit'; preview.hidden = m === 'edit';
    btnMode.replaceChildren(icon(m === 'edit' ? 'eye' : 'edit')); btnMode.title = m === 'edit' ? 'Visualizar' : 'Editar'; btnMode.setAttribute('aria-label', btnMode.title);
    if (m === 'view') preview.innerHTML = renderMarkdown(area.value, S.names); // renderizador escapa o HTML
  }

  preview.addEventListener('click', (e) => {
    const a = e.target.closest('a'); if (!a) return;
    e.preventDefault();
    if (a.dataset.note) return openByName(a.dataset.note);
    if (a.dataset.ext) ctx.navigate(a.getAttribute('href'));
  });
  async function openByName(name) {
    const hit = S.notes.find((n) => n.name.toLowerCase() === name.toLowerCase());
    if (hit) return open(hit.path);
    const path = await invoke('notes_create', { name, folder: null });
    await refresh(); open(path);
  }

  // ---------- autocompletar [[ ]]
  let acItems = [], acSel = 0, acStart = -1;
  const closeAc = () => { ac.hidden = true; acStart = -1; };
  function updateAc() {
    const pos = area.selectionStart, before = area.value.slice(0, pos), i = before.lastIndexOf('[[');
    if (i < 0 || before.slice(i).includes(']]') || before.slice(i).includes('\n')) return closeAc();
    const q = before.slice(i + 2).toLowerCase();
    invoke('notes_names').then((names) => {
      acItems = names.filter((n) => n.toLowerCase().includes(q)).slice(0, 8); acStart = i; acSel = 0;
      if (!acItems.length) return closeAc();
      clear(ac);
      acItems.forEach((n, k) => ac.append(el('div', { class: k === acSel ? 'sel' : '', text: n, onmousedown: (ev) => { ev.preventDefault(); pick(k); } })));
      ac.style.left = '40px'; ac.style.top = '48px'; ac.hidden = false;
    });
  }
  function pick(k) {
    const name = acItems[k], pos = area.selectionStart, after = area.value.slice(pos);
    area.value = area.value.slice(0, acStart) + '[[' + name + (after.startsWith(']]') ? '' : ']]') + after;
    const caret = acStart + 2 + name.length + 2; area.setSelectionRange(caret, caret);
    closeAc(); S.dirty = true; autosave();
  }
  area.addEventListener('input', () => { S.dirty = true; autosave(); updateAc(); });
  area.addEventListener('keydown', (e) => {
    if (ac.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); acSel = (acSel + (e.key === 'ArrowDown' ? 1 : -1) + acItems.length) % acItems.length; [...ac.children].forEach((c, k) => c.classList.toggle('sel', k === acSel)); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(acSel); }
    else if (e.key === 'Escape') closeAc();
  });
  area.addEventListener('blur', () => setTimeout(closeAc, 150));

  // ---------- grafo em <canvas>
  let raf = 0;
  async function toggleGraph() {
    if (!graphBox.hidden) { graphBox.hidden = true; cancelAnimationFrame(raf); return; }
    const g = await invoke('notes_graph');
    clear(graphBox); graphBox.hidden = false;
    const canvas = el('canvas'); graphBox.append(canvas);
    drawGraph(canvas, g);
  }
  function drawGraph(canvas, g) {
    const dpr = devicePixelRatio || 1, W = graphBox.clientWidth, H = graphBox.clientHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    const c = canvas.getContext('2d'); c.scale(dpr, dpr);
    const N = g.nodes.map((n, i) => ({ ...n, x: W / 2 + Math.cos(i) * 120 * Math.random(), y: H / 2 + Math.sin(i) * 120 * Math.random(), vx: 0, vy: 0 }));
    let hover = -1, drag = -1, ticks = 0;
    const step = () => {
      for (let i = 0; i < N.length; i++) for (let j = i + 1; j < N.length; j++) {
        let dx = N[i].x - N[j].x, dy = N[i].y - N[j].y; const d2 = dx * dx + dy * dy + 0.01, d = Math.sqrt(d2), f = 1800 / d2; dx /= d; dy /= d;
        N[i].vx += dx * f; N[i].vy += dy * f; N[j].vx -= dx * f; N[j].vy -= dy * f;
      }
      for (const [a, b] of g.edges) {
        const dx = N[b].x - N[a].x, dy = N[b].y - N[a].y, d = Math.sqrt(dx * dx + dy * dy) || 1, f = (d - 90) * 0.01;
        N[a].vx += dx / d * f; N[a].vy += dy / d * f; N[b].vx -= dx / d * f; N[b].vy -= dy / d * f;
      }
      N.forEach((n, i) => { if (i === drag) return; n.vx += (W / 2 - n.x) * 0.002; n.vy += (H / 2 - n.y) * 0.002; n.vx *= 0.85; n.vy *= 0.85; n.x += n.vx; n.y += n.vy; });
    };
    const draw = () => {
      c.clearRect(0, 0, W, H); c.strokeStyle = '#2a2a2a'; c.lineWidth = 1;
      for (const [a, b] of g.edges) { c.beginPath(); c.moveTo(N[a].x, N[a].y); c.lineTo(N[b].x, N[b].y); c.stroke(); }
      N.forEach((n, i) => {
        const r = 4 + Math.min(10, n.links * 1.5);
        c.beginPath(); c.arc(n.x, n.y, r, 0, 7); c.fillStyle = n.path ? (i === hover ? '#34d399' : '#10b981') : '#525252'; c.fill();
        if (i === hover || N.length < 40) { c.fillStyle = '#e5e5e5'; c.font = '11px system-ui'; c.fillText(n.id, n.x + r + 3, n.y + 3); }
      });
    };
    const loop = () => { if (graphBox.hidden) return; if (ticks++ < 400 || drag >= 0) step(); draw(); raf = requestAnimationFrame(loop); };
    const at = (e) => { const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; return N.findIndex((n) => (n.x - x) ** 2 + (n.y - y) ** 2 < 100); };
    canvas.onmousemove = (e) => { hover = at(e); if (drag >= 0) { const r = canvas.getBoundingClientRect(); N[drag].x = e.clientX - r.left; N[drag].y = e.clientY - r.top; } };
    canvas.onmousedown = (e) => { drag = at(e); ticks = 0; };
    canvas.onmouseup = () => { drag = -1; };
    canvas.ondblclick = (e) => { const i = at(e); if (i >= 0) { graphBox.hidden = true; N[i].path ? open(N[i].path) : openByName(N[i].id); } };
    loop();
  }

  inst = { open, save, stop: () => cancelAnimationFrame(raf) };
  await refresh();
  const want = ctx.query.get('open');
  if (want) open(want);
}

export function onOpen(opts) { const w = new URLSearchParams(opts?.query || '').get('open'); if (w) inst?.open(w); }
export async function unmount() { const i = inst; inst = null; i?.stop(); await i?.save(); }
