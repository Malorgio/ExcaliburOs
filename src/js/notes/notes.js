// Obsidian Notes: vault de .md puros em ~/Documents/ExcaliburVault (compatível com Obsidian).
import { invoke, fileSrc } from '../api.js';
import { el, clear, debounce, toast, errMsg, ask, confirmBox, encolhivel } from '../util.js';
import { renderMarkdown } from '../md.js';
import { exportMenuItems } from '../export.js';
import { share } from '../share.js';
import { popMenu } from '../desktop/menu.js';
import { icon, iconBtn } from '../icons.js';
import { aplicar, barraFormatar, painelInfo, iconeBiu, iconeMais } from './barra.js';
import { colorir, alternarTarefa } from './formatar.js';
import { grafoNota } from './grafo-nota.js';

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
  const camada = el('div', { class: 'nt-camada', 'aria-hidden': 'true' }), folha = el('div', { class: 'ed-folha' }, camada, area);
  const fmt = barraFormatar(area);
  const info = painelInfo({
    dados: () => ({ texto: area.value, caminho: S.current, nome: nomeAtual() }), abrir: (p) => { info.fechar(); open(p); }, aoFechar: (foco) => { btnInfo.setAttribute('aria-expanded', 'false'); if (foco) btnInfo.focus(); },
    irPara: (pos) => { info.fechar(); setMode('edit'); const fim = area.value.indexOf('\n', pos); area.focus(); area.setSelectionRange(pos, fim < 0 ? area.value.length : fim); rolarAte(pos); },
  });
  const graphBox = el('div', { class: 'graph', hidden: true });
  const ac = el('div', { class: 'ac', hidden: true });
  const btnMode = iconBtn('eye', 'Visualizar', () => setMode(S.mode === 'edit' ? 'view' : 'edit'));
  const btnFav = iconBtn('star', 'Favoritar', toggleFav);

  const pintarFav = (on) => { btnFav.replaceChildren(icon('star', { filled: on })); btnFav.classList.toggle('on', on); btnFav.setAttribute('aria-pressed', String(on)); };
  const barraLigada = () => { try { return localStorage.getItem('exc.notas.barra') !== '0'; } catch { return true; } };
  const btnFmt = el('button', { class: 'icb', type: 'button', title: 'Barra de formatação', 'aria-label': 'Barra de formatação', onclick: () => {
    try { localStorage.setItem('exc.notas.barra', barraLigada() ? '0' : '1'); } catch { /* sem armazenamento */ } mostrarBarra();
  } }, iconeBiu());
  const btnInfo = iconBtn('info', 'Informações da nota', () => { if (!S.current) return toast('Abra uma nota primeiro.', true); info.alternar(); btnInfo.setAttribute('aria-expanded', String(!info.no.hidden)); });
  btnInfo.dataset.ntInfo = ''; btnInfo.setAttribute('aria-expanded', 'false');
  const btnMais = el('button', { class: 'icb', type: 'button', title: 'Mais opções', 'aria-label': 'Mais opções', 'aria-haspopup': 'menu', onclick: () => {
    const r = btnMais.getBoundingClientRect(), sem = !S.current;
    popMenu(r.right - 230, r.bottom + 4, [
      { label: 'Exportar como', disabled: sem, items: sem ? undefined : exportMenuItems(() => ({ md: area.value, title: titleEl.textContent })) },
      { label: 'Enviar para…', disabled: sem, action: () => share({ from: 'notes', title: titleEl.textContent, text: area.value }) },
      { label: 'Perguntar à Nova', disabled: sem, action: () => ctx.openApp('ai', { payload: { context: { label: 'Nota: ' + titleEl.textContent, text: area.value } } }) },
      'sep', { label: 'Grafo', action: toggleGraph }, 'sep', { label: 'Mover para a Lixeira…', disabled: sem, action: removeNote },
    ]);
  } }, iconeMais());
  const bar = el('div', { class: 'ed-bar' }, titleEl, btnFav, btnMode,
    btnFmt, btnInfo, btnMais);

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
      el('div', { class: 'meta lado-some notas-secao', text: 'Pastas' }), folders,
      el('div', { class: 'meta lado-some notas-secao', text: 'Tags' }), tags), 'notas', 'as pastas', { icones: true }),
    el('div', {}, search, list),
    el('div', { class: 'editor' }, bar, el('div', { class: 'ed-main' }, folha, preview, graphBox, ac), fmt, info.no)));

  const nomeAtual = () => (S.current || '').split('/').pop().replace(/\.md$/, '');
  function mostrarBarra() { const on = barraLigada(); btnFmt.setAttribute('aria-pressed', String(on)); btnFmt.classList.toggle('on', on); fmt.hidden = !on || S.mode !== 'edit' || !S.current || !graphBox.hidden; }
  // camada colorida: mesmos caracteres, mesma fonte; nota muito longa fica em texto simples, para digitar sem atraso
  let quadro = 0;
  function pintarTexto() {
    cancelAnimationFrame(quadro);
    quadro = requestAnimationFrame(() => {
      const on = area.value.length < 120000 && !!S.current; folha.classList.toggle('colorida', on);
      if (on) { camada.innerHTML = colorir(area.value); camada.style.right = area.offsetWidth - area.clientWidth + 'px'; camada.scrollTop = area.scrollTop; } // colorir escapa tudo
    });
  }
  area.addEventListener('scroll', () => { camada.scrollTop = area.scrollTop; }, { passive: true });
  function rolarAte(pos) { area.scrollTop = Math.max(0, (area.value.slice(0, pos).split('\n').length - 3) * 23); }
  mostrarBarra();

  ctx.getText = () => area.value;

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
    graphBox.hidden = true; setMode('edit'); paintList(); pintarTexto(); info.fechar();
    ctx.win.setTitle(titleEl.textContent);
  }

  async function save() {
    if (!S.current || !S.dirty) return;
    S.dirty = false;
    try { await invoke('notes_write', { path: S.current, content: area.value }); } catch (e) { S.dirty = true; toast('Falha ao salvar: ' + errMsg(e), true); }
  }
  const autosave = debounce(async () => { await save(); refresh(); info.lerDatas(); }, 700);

  async function newNote() {
    const name = await ask('Nome da nova nota');
    if (!name) return;
    try { const path = await invoke('notes_create', { name, folder: S.folder }); await refresh(); await open(path); } catch (e) { toast(errMsg(e), true); }
  }
  async function removeNote() {
    if (!S.current) return;
    if (!(await confirmBox(`Mover a nota “${titleEl.textContent}” para a Lixeira? Você pode restaurá-la depois.`, { ok: 'Mover para a Lixeira' }))) return;
    try { await invoke('notes_delete', { path: S.current }); S.current = null; S.dirty = false; area.value = ''; titleEl.textContent = 'Nenhuma nota aberta'; info.fechar(); pintarTexto(); mostrarBarra(); await refresh(); toast('Nota movida para a Lixeira.'); } catch (e) { toast(errMsg(e), true); }
  }
  function toggleFav() {
    if (!S.current) return;
    const f = favs(); const i = f.indexOf(S.current);
    if (i >= 0) f.splice(i, 1); else f.push(S.current);
    setFavs(f); pintarFav(i < 0); paintList();
  }

  // imagens da nota: só as do próprio cofre de notas, liberadas uma a uma (files::scoped); as da internet ficam bloqueadas
  const liberadas = new Map();
  function verNota() {
    const faltam = [];
    preview.innerHTML = renderMarkdown(area.value, S.names, { tarefas: true, img: (s) => { // renderizador escapa o HTML
      if (/^([a-z]+:|\/)/i.test(s) || s.split('/').includes('..')) return null;
      if (!liberadas.has(s)) { faltam.push(s); return null; }
      return liberadas.get(s);
    } });
    if (faltam.length) invoke('vault_path').then((v) => Promise.all(faltam.map((s) => invoke('asset_liberar', { path: `${v}/${decodeURI(s)}` }).then((p) => liberadas.set(s, fileSrc(p))).catch(() => liberadas.set(s, null))))).then(() => { if (S.mode === 'view') verNota(); });
  }
  preview.addEventListener('change', (e) => {
    const n = e.target.dataset?.linha; if (n == null) return;
    area.value = alternarTarefa(area.value, +n); S.dirty = true; pintarTexto(); autosave();
  });

  function setMode(m) {
    S.mode = m; folha.hidden = m !== 'edit'; mostrarBarra(); preview.hidden = m === 'edit';
    btnMode.replaceChildren(icon(m === 'edit' ? 'eye' : 'edit')); btnMode.title = m === 'edit' ? 'Visualizar' : 'Editar'; btnMode.setAttribute('aria-label', btnMode.title);
    if (m === 'view') verNota(); else pintarTexto();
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
    const caret = acStart + 2 + name.length + 2, t = area.value.slice(0, acStart) + '[[' + name + (after.startsWith(']]') ? '' : ']]') + after;
    aplicar(area, { t, a: caret, b: caret }); closeAc();
  }
  area.addEventListener('input', () => { S.dirty = true; autosave(); updateAc(); pintarTexto(); if (!info.no.hidden) info.pintar(); });
  area.addEventListener('keydown', (e) => {
    if (ac.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); acSel = (acSel + (e.key === 'ArrowDown' ? 1 : -1) + acItems.length) % acItems.length; [...ac.children].forEach((c, k) => c.classList.toggle('sel', k === acSel)); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(acSel); }
    else if (e.key === 'Escape') closeAc();
  }, true); // antes do Enter que continua listas
  area.addEventListener('blur', () => setTimeout(closeAc, 150));

  // ---------- grafo: o da nota aberta (#239) ou o de todas, em <canvas>
  let raf = 0, qual = 'nota';
  const grafo = grafoNota({
    centrar: async (p) => { if (p !== S.current) { await open(p); mostrarGrafo(); } else await save(); },
    nota: async (i) => { if (await confirmBox(`Criar a nota “${i.titulo}”?`, { ok: 'Criar' })) openByName(i.titulo); },
    evento: (i) => ctx.openApp('agenda', { payload: { evento: i.id, quando: i.detalhe } }), lembrete: (i) => ctx.openApp('agenda', { payload: { quando: i.detalhe } }),
    cartao: (i) => ctx.openApp('fluxo', { payload: { quadro: i.quadro, cartao: i.id } }), arquivo: (i) => ctx.openFile(i.path),
  });
  const abaGrafo = (k, nome) => el('button', { type: 'button', 'data-grafo': k, text: nome, onclick: () => pintarGrafo(k) });
  const abasGrafo = el('div', { class: 'seg gn-abas', role: 'group', 'aria-label': 'O que o grafo mostra' }, abaGrafo('nota', 'Esta nota'), abaGrafo('todas', 'Todas'));
  const telaGrafo = el('div', { class: 'gn-tela' });
  graphBox.append(el('div', { class: 'gn-topo' }, abasGrafo, el('button', { class: 'btn', type: 'button', text: 'Fechar', title: 'Fechar o grafo (Esc)', onclick: () => toggleGraph() })), telaGrafo);
  graphBox.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); toggleGraph(); } });
  function mostrarGrafo() { graphBox.hidden = false; mostrarBarra(); info.fechar(); }
  function toggleGraph() {
    if (!graphBox.hidden) { graphBox.hidden = true; cancelAnimationFrame(raf); grafo.parar(); mostrarBarra(); return undefined; }
    return pintarGrafo(S.current ? qual : 'todas');
  }
  async function pintarGrafo(k) {
    if (S.current) qual = k;
    cancelAnimationFrame(raf); grafo.parar();
    abasGrafo.querySelectorAll('button').forEach((b) => { b.setAttribute('aria-pressed', String(b.dataset.grafo === k)); b.disabled = b.dataset.grafo === 'nota' && !S.current; });
    mostrarGrafo(); abasGrafo.querySelector('[aria-pressed="true"]').focus();
    if (k === 'nota') { clear(telaGrafo).append(grafo.no); return grafo.mostrar({ path: S.current }, { zerar: true }); }
    await save();
    let g; try { g = await invoke('notes_graph'); } catch (e) { toast(errMsg(e), true); return undefined; }
    const canvas = el('canvas', { role: 'img', 'aria-label': `Grafo de ${g.nodes.length} notas e ${g.edges.length} ligações` }); clear(telaGrafo).append(canvas);
    return drawGraph(canvas, g);
  }
  function drawGraph(canvas, g) {
    const dpr = devicePixelRatio || 1, W = telaGrafo.clientWidth, H = telaGrafo.clientHeight;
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
    const cor = (v) => getComputedStyle(graphBox).getPropertyValue(v).trim(); // tema e destaque da pessoa
    const draw = () => {
      const [linha, texto, ponto, vago] = ['--dim', '--fg', '--ac', '--dim'].map(cor);
      c.clearRect(0, 0, W, H); c.strokeStyle = linha; c.lineWidth = 1;
      for (const [a, b] of g.edges) { c.beginPath(); c.moveTo(N[a].x, N[a].y); c.lineTo(N[b].x, N[b].y); c.stroke(); }
      N.forEach((n, i) => {
        const r = 4 + Math.min(10, n.links * 1.5);
        c.beginPath(); c.arc(n.x, n.y, r, 0, 7); c.fillStyle = n.path ? ponto : vago; c.fill();
        if (i === hover) { c.strokeStyle = texto; c.stroke(); c.strokeStyle = linha; }
        if (i === hover || N.length < 40) { c.fillStyle = texto; c.font = '12px system-ui'; const w = c.measureText(n.id).width; c.fillText(n.id, n.x + r + 4 + w > W ? n.x - r - 4 - w : n.x + r + 4, n.y + 4); }
      });
    };
    // para de desenhar quando assenta; o ponteiro acorda
    const loop = () => { if (graphBox.hidden || !canvas.isConnected) return; step(); draw(); if (ticks++ < 400 || drag >= 0) raf = requestAnimationFrame(loop); };
    const acordar = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(ticks < 400 || drag >= 0 ? loop : draw); };
    const at = (e) => { const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; return N.findIndex((n) => (n.x - x) ** 2 + (n.y - y) ** 2 < 100); };
    canvas.onmousemove = (e) => { hover = at(e); if (drag >= 0) { const r = canvas.getBoundingClientRect(); N[drag].x = e.clientX - r.left; N[drag].y = e.clientY - r.top; } acordar(); };
    canvas.onmousedown = (e) => { drag = at(e); if (drag >= 0) ticks = 0; acordar(); };
    canvas.onmouseup = () => { drag = -1; };
    canvas.ondblclick = (e) => { const i = at(e); if (i >= 0) { graphBox.hidden = true; N[i].path ? open(N[i].path) : openByName(N[i].id); } };
    loop();
  }

  inst = { open, save, stop: () => { cancelAnimationFrame(raf); cancelAnimationFrame(quadro); grafo.parar(); info.fechar(); } };
  await refresh();
  const want = ctx.query.get('open');
  if (want) open(want);
}

export function onOpen(opts) { const w = new URLSearchParams(opts?.query || '').get('open'); if (w) inst?.open(w); }
export async function unmount() { const i = inst; inst = null; i?.stop(); await i?.save(); }
