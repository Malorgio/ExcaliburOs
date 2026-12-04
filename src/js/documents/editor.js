// Document Editor: Markdown/texto com barra de formatação, preview, autosave, histórico e exportação em PDF.
import { invoke, fileSrc, pickFile } from '../api.js';
import { el, clear, debounce, toast, errMsg, ask } from '../util.js';
import { renderMarkdown } from '../md.js';
import { popMenu } from '../desktop/menu.js';
import { iconBtn } from '../icons.js';

export async function mount(root, ctx) {
  const S = { path: null, name: 'Sem título.md', dirty: false, preview: true };
  const area = el('textarea', { spellcheck: 'false', style: 'flex:1;border:0;border-radius:0;resize:none;padding:16px 20px;font:14px/1.6 var(--mono);background:var(--bg)', 'aria-label': 'Editor' });
  const prev = el('div', { class: 'preview', style: 'flex:1;overflow:auto;border-left:1px solid var(--border)' });
  const state = el('span', { class: 'muted', style: 'font-size:11px' });
  const btn = (t, title, fn) => el('button', { class: 'btn', title, text: t, onclick: fn, style: 'padding:3px 9px' });

  const wrap = (a, b = a) => { const s = area.selectionStart, e = area.selectionEnd, sel = area.value.slice(s, e); area.setRangeText(a + sel + b, s, e, 'end'); change(); area.focus(); };
  const prefix = (p) => { const s = area.selectionStart, ls = area.value.lastIndexOf('\n', s - 1) + 1; area.setRangeText(p, ls, ls, 'end'); change(); area.focus(); };
  const insert = (t) => { area.setRangeText(t, area.selectionStart, area.selectionEnd, 'end'); change(); area.focus(); };

  const fmt = el('div', { class: 'ed-bar', style: 'flex-wrap:wrap' },
    iconBtn('bold', 'Negrito', () => wrap('**')), iconBtn('italic', 'Itálico', () => wrap('*')), btn('H1', 'Título', () => prefix('# ')), btn('H2', 'Subtítulo', () => prefix('## ')),
    iconBtn('list', 'Lista', () => prefix('- ')), iconBtn('link', 'Link', async () => { const u = await ask('Endereço (https://…)'); if (u) wrap('[', `](${u})`); }),
    iconBtn('table', 'Tabela', () => insert('\n| Coluna 1 | Coluna 2 |\n| --- | --- |\n| a | b |\n')),
    iconBtn('image', 'Inserir imagem', async () => { const p = await pickFile([{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'] }]); if (p) insert(`![${p.split('/').pop()}](${p})`); }),
    el('div', { class: 'grow' }), state);
  const top = el('div', { class: 'ed-bar' },
    iconBtn('folder', 'Abrir arquivo', async () => { const p = await pickFile([{ name: 'Texto', extensions: ['md', 'markdown', 'txt', 'json', 'csv', 'html'] }]); if (p) openPath(p); }),
    iconBtn('note', 'Abrir das Notas', vaultMenu), iconBtn('save', 'Salvar como', saveAs), iconBtn('history', 'Versões anteriores', historyMenu),
    el('div', { class: 'grow' }), iconBtn('eye', 'Mostrar como fica', () => { S.preview = !S.preview; layout(); }), iconBtn('print', 'Exportar para PDF ou imprimir', exportPdf), iconBtn('nova', 'Perguntar à Nova sobre este documento', () => ctx.openApp('ai', { payload: { context: { label: 'Documento: ' + S.name, text: area.value } } })));
  const pane = el('div', { style: 'flex:1;display:flex;min-height:0' }, area, prev);
  root.append(el('div', { style: 'display:flex;flex-direction:column;height:100%' }, top, fmt, pane));

  const layout = () => { prev.style.display = S.preview ? 'block' : 'none'; renderPreview(); };
  const liberadas = new Set();
  const renderPreview = () => {
    if (!S.preview) return;
    const faltam = [];
    prev.innerHTML = renderMarkdown(area.value, null, { img: (s) => {
      if (/^https?:\/\//.test(s) || !s.startsWith('/')) return null; // imagens remotas bloqueadas
      if (liberadas.has(s)) return fileSrc(s);
      faltam.push(s); return null;
    } }); // HTML escapado
    // libera no protocolo asset (via files::scoped) e redesenha uma vez; o que for recusado fica sem imagem
    if (faltam.length) Promise.all(faltam.map((s) => invoke('asset_liberar', { path: s }).then(() => liberadas.add(s)).catch(() => {}))).then(() => { if (faltam.some((s) => liberadas.has(s))) renderPreview(); });
  };

  // ---------- salvar / histórico
  const histKey = () => 'exc.hist.' + (S.path || 'novo');
  function snapshot() {
    if (area.value.length > 200000) return;
    try {
      const h = JSON.parse(localStorage.getItem(histKey()) || '[]');
      if (h[0]?.text === area.value) return;
      h.unshift({ ts: Date.now(), text: area.value }); localStorage.setItem(histKey(), JSON.stringify(h.slice(0, 15)));
    } catch { /* sem espaço: segue sem histórico */ }
  }
  async function save() {
    if (!S.dirty || !S.path) return;
    try { await invoke('fs_write_text', { path: S.path, content: area.value }); S.dirty = false; snapshot(); state.textContent = 'Salvo ' + new Date().toLocaleTimeString('pt-BR'); }
    catch (e) { state.textContent = 'Falha ao salvar'; toast('Falha ao salvar: ' + errMsg(e), true); }
  }
  const autosave = debounce(save, 900);
  function change() { S.dirty = true; state.textContent = S.path ? 'Alterado…' : 'Não salvo (use Salvar como…)'; renderPreview(); autosave(); }
  area.addEventListener('input', change);

  async function saveAs() {
    const vault = await invoke('vault_path');
    const name = await ask('Salvar como (caminho absoluto ou nome dentro do Vault)', { value: S.path || S.name });
    if (!name) return;
    const path = name.startsWith('/') ? name : `${vault}/${name}`;
    try { await invoke('fs_write_text', { path, content: area.value }); S.path = path; S.name = path.split('/').pop(); S.dirty = false; snapshot(); title(); state.textContent = 'Salvo'; } catch (e) { toast(errMsg(e), true); }
  }
  async function openPath(p) {
    await save();
    try { area.value = await invoke('fs_read_text', { path: p }); S.path = p; S.name = p.split('/').pop(); S.dirty = false; title(); state.textContent = ''; renderPreview(); } catch (e) { toast(errMsg(e), true); }
  }
  async function vaultMenu(e) {
    const ns = await invoke('notes_list').catch(() => []); const vault = await invoke('vault_path');
    const r = e.currentTarget.getBoundingClientRect();
    popMenu(r.left, r.bottom + 2, ns.length ? ns.slice(0, 15).map((n) => ({ label: n.path, action: () => openPath(`${vault}/${n.path}`) })) : [{ label: 'Vault vazio', disabled: true }]);
  }
  function historyMenu(e) {
    let h = []; try { h = JSON.parse(localStorage.getItem(histKey()) || '[]'); } catch { /* vazio */ }
    const r = e.currentTarget.getBoundingClientRect();
    popMenu(r.left, r.bottom + 2, h.length ? h.map((v) => ({ label: new Date(v.ts).toLocaleString('pt-BR') + ` · ${v.text.length} car.`, action: () => { area.value = v.text; change(); toast('Versão restaurada (ainda não salva).'); } })) : [{ label: 'Sem versões anteriores', disabled: true }]);
  }
  function exportPdf() { S.preview = true; layout(); document.body.classList.add('print-editor'); prev.classList.add('print-target'); setTimeout(() => { window.print(); document.body.classList.remove('print-editor'); prev.classList.remove('print-target'); }, 100); }
  const title = () => ctx.win.setTitle(S.name);

  ctx.getText = () => area.value;
  layout();
  const p = ctx.payload;
  if (p?.path) await openPath(p.path);
  else if (p?.text) { area.value = p.text; S.name = p.name || S.name; S.dirty = false; title(); renderPreview(); state.textContent = 'Não salvo (use Salvar como…)'; }
  else title();
}

export async function unmount() { /* o autosave debounced já gravou; nada mais a liberar */ }
