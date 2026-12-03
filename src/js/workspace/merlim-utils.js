// Merlim › Utilidades: ferramentas do dia a dia inspiradas no Vorssaint (ideias, não código — ele é GPL-3.0).
// Tudo roda no Mac (utils.rs); nada usa rede sozinho. Ver docs/DECISIONS.md.
import { invoke, arquivoSrc } from '../api.js';
import * as wm from '../windows/wm.js';
import { el, clear, toast, errMsg, confirmBox, fmtBytes, overlayHooks } from '../util.js';
import { clipPreview, fmtUptime, sumSizes, filterPkgs } from './merlim-utils-core.js';

const T = window.__TAURI__;
const TOOLS = [
  ['clip', 'Área de transferência', '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4.5V3h6v1.5M9 10h6M9 14h6M9 18h3"/>'],
  ['snippets', 'Trechos', '<path d="M8 6l-5 6 5 6M16 6l5 6-5 6"/>'],
  ['capture', 'Captura e texto (OCR)', '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M8 10h8M8 14h5"/>'],
  ['url', 'Limpar endereço', '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'],
  ['monitor', 'Monitor do sistema', '<path d="M3 13h4l2-6 4 12 2-6h6"/>'],
  ['shelf', 'Estante', '<path d="M3 7h18M3 17h18"/><rect x="5" y="9" width="4" height="8" rx="1"/><rect x="11" y="11" width="4" height="6" rx="1"/>'],
  ['awake', 'Manter acordado', '<path d="M6 10h11v4a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M17 11h1.5a2 2 0 0 1 0 4H17M9 3c0 1.5 1 1.5 1 3M12.5 3c0 1.5 1 1.5 1 3"/>'],
  ['uninstall', 'Desinstalar apps', '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 12h6"/>'],
  ['clean', 'Limpar caches', '<path d="M4 20l7-7M12 4l8 8-5 5-8-8z"/><path d="M4 20h6"/>'],
  ['brew', 'Homebrew', '<path d="M7 9h10l-1 10a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2z"/><path d="M17 11h1.5a2 2 0 0 1 0 4H16.6M9 6c0-1 .7-2 1.5-2M13 6c0-1 .7-2 1.5-2"/>'],
  ['more', 'O que não está aqui', '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.01"/>'],
];
const svg = (d) => { const v = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); v.setAttribute('viewBox', '0 0 24 24'); v.setAttribute('aria-hidden', 'true'); v.innerHTML = d; return v; }; // SVG estático
const when = (s) => { const d = new Date(s * 1000), t = new Date(); return d.toDateString() === t.toDateString() ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }) + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };

let state = null;

export async function mount(root, ctx) {
  if (!document.getElementById('mu-css')) document.head.append(el('link', { id: 'mu-css', rel: 'stylesheet', href: 'styles/merlim.css' }));
  const S = { tool: 'clip', timers: [], unlisten: null };
  const nav = el('nav', { class: 'mu-nav', 'aria-label': 'Utilidades' });
  const page = el('div', { class: 'mu-page' });
  root.append(el('div', { class: 'mu' }, nav, page));
  const call = async (cmd, args) => { try { return await invoke(cmd, args); } catch (e) { toast(errMsg(e), true); throw e; } };
  const head = (title, sub, ...actions) => el('div', { class: 'mu-head' }, el('div', { class: 'col', style: 'gap:2px;flex:1;min-width:0' }, el('h3', { text: title }), sub ? el('span', { class: 'muted', text: sub }) : null), ...actions);
  const stopTimers = () => { S.timers.forEach(clearInterval); S.timers = []; };

  // ---------- área de transferência
  async function pageClip() {
    const prefs = await invoke('util_clip_prefs').catch(() => ({ on: false, days: 7 }));
    const list = el('div', { class: 'mu-list', role: 'list' });
    const q = el('input', { type: 'search', placeholder: 'Buscar no histórico', 'aria-label': 'Buscar no histórico' });
    const fill = async () => {
      let items = [];
      try { items = await invoke('util_clips', { query: q.value }); } catch { /* ignora */ }
      clear(list);
      if (!prefs.on && !items.length) { list.append(el('div', { class: 'empty mu-empty', text: 'O histórico está desligado. Ligue acima para guardar o que você copia (só texto, só neste Mac).' })); return; }
      if (!items.length) { list.append(el('div', { class: 'empty mu-empty', text: q.value ? 'Nada encontrado.' : 'Copie algo (⌘C) em qualquer app e ele aparece aqui.' })); return; }
      for (const c of items) {
        list.append(el('div', { class: 'mu-row' + (c.pinned ? ' pinned' : ''), role: 'listitem' },
          el('button', { class: 'mu-clip', title: 'Copiar (como texto simples)', onclick: async () => { await call('util_clip_copy', { id: c.id }); toast('Copiado. Cole com ⌘V.'); } },
            el('span', { class: 'mu-clip-text', text: clipPreview(c.text) }), el('span', { class: 'muted mu-clip-when', text: `${when(c.ts)} · ${c.text.length} caracteres` })),
          el('button', { class: 'ib', title: c.pinned ? 'Desafixar' : 'Fixar (não é apagado)', 'aria-label': c.pinned ? 'Desafixar' : 'Fixar', text: c.pinned ? '★' : '☆', onclick: async () => { await call('util_clip_pin', { id: c.id, pinned: !c.pinned }); fill(); } }),
          el('button', { class: 'ib', title: 'Apagar', 'aria-label': 'Apagar do histórico', text: '×', onclick: async () => { await call('util_clip_delete', { id: c.id }); fill(); } })));
      }
    };
    q.addEventListener('input', fill);
    const save = async (p) => { try { Object.assign(prefs, await invoke('util_clip_set_prefs', { prefs: { ...prefs, ...p } })); render(); } catch (e) { toast(errMsg(e), true); } };
    const on = el('input', { type: 'checkbox', class: 'sw', role: 'switch', checked: prefs.on ? true : null, 'aria-label': 'Guardar o que eu copio', onchange: (e) => save({ on: e.target.checked }) });
    const days = el('select', { 'aria-label': 'Guardar por', onchange: (e) => save({ days: Number(e.target.value) }) }, ...[[1, '1 dia'], [7, '7 dias'], [30, '30 dias']].map(([v, n]) => el('option', { value: String(v), text: n, selected: prefs.days === v })));
    const unl = await T.event.listen('clip-added', fill).catch(() => null);
    S.unlisten = unl;
    fill();
    return [head('Área de transferência', 'Histórico do que você copia, para colar de novo. Senhas do Cofre e de gerenciadores de senha nunca entram.',
      el('button', { class: 'btn', text: 'Colar sem formatação', title: 'Troca o que está copiado pela versão só texto', onclick: async () => { const n = await call('util_plain_text'); toast(`Formatação removida (${n} caracteres). Cole com ⌘V.`); } })),
    el('div', { class: 'mu-card' }, el('label', { class: 'st-row' }, el('span', { style: 'flex:1', text: 'Guardar o que eu copio' }), on),
      el('label', { class: 'st-row' }, el('span', { style: 'flex:1', text: 'Apagar automaticamente depois de' }), days)),
    el('div', { class: 'row' }, q, el('button', { class: 'btn', text: 'Limpar histórico', onclick: async () => { if (await confirmBox('Apagar o histórico da área de transferência? Os itens fixados ficam.', { ok: 'Apagar' })) { await call('util_clip_clear', { keepPinned: true }); fill(); } } })),
    list];
  }

  // ---------- trechos
  async function pageSnippets() {
    let items = [];
    try { items = await invoke('util_snippets'); } catch { /* ignora */ }
    const edit = async (s = { id: 0, name: '', text: '' }) => {
      const name = el('input', { value: s.name, 'aria-label': 'Nome', placeholder: 'Ex.: Assinatura do e-mail' });
      const text = el('textarea', { rows: '7', 'aria-label': 'Texto' }); text.value = s.text;
      const ok = await new Promise((resolve) => {
        const done = (v) => { ov.remove(); overlayHooks.pop(); resolve(v); };
        const ov = el('div', { class: 'share-overlay', onclick: (e) => { if (e.target === ov) done(false); } },
          el('div', { class: 'card col', style: 'width:min(520px, calc(100vw - 32px))', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Trecho' },
            el('h3', { style: 'margin:0', text: s.id ? 'Editar trecho' : 'Novo trecho' }), name, text,
            el('span', { class: 'muted', style: 'font-size:11.5px', text: 'Variáveis: {data} {hora} {data_extenso} {dia_semana} {area} (o que estiver copiado).' }),
            el('div', { class: 'row', style: 'justify-content:flex-end' }, el('button', { class: 'btn', text: 'Cancelar', onclick: () => done(false) }), el('button', { class: 'btn primary', text: 'Salvar', onclick: () => done(true) }))));
        ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(false); });
        overlayHooks.push(); document.body.append(ov); name.focus();
      });
      if (!ok) return;
      try { await call('util_snippet_save', { snippet: { id: s.id, name: name.value, text: text.value } }); render(); } catch { /* toast */ }
    };
    return [head('Trechos', 'Textos que você usa sempre. Clique para copiar já com data e hora preenchidas.', el('button', { class: 'btn primary', text: '+ Trecho', onclick: () => edit() })),
      items.length ? el('div', { class: 'mu-grid' }, ...items.map((s) => el('div', { class: 'mu-snip' },
        el('button', { class: 'mu-snip-main', onclick: async () => { await call('util_snippet_copy', { id: s.id }); toast(`“${s.name}” copiado. Cole com ⌘V.`); } }, el('strong', { text: s.name }), el('span', { class: 'muted', text: clipPreview(s.text, 140) })),
        el('div', { class: 'row', style: 'justify-content:flex-end;gap:2px' },
          el('button', { class: 'ib', text: '✎', title: 'Editar', 'aria-label': `Editar ${s.name}`, onclick: () => edit(s) }),
          el('button', { class: 'ib', text: '×', title: 'Apagar', 'aria-label': `Apagar ${s.name}`, onclick: async () => { if (await confirmBox(`Apagar o trecho “${s.name}”?`, { ok: 'Apagar' })) { await call('util_snippet_delete', { id: s.id }); render(); } } })))))
        : el('div', { class: 'empty mu-empty', text: 'Nenhum trecho ainda. Crie um para assinaturas, respostas prontas, endereços…' })];
  }

  // ---------- captura + OCR
  function pageCapture() {
    const out = el('textarea', { class: 'mu-ocr', rows: '10', 'aria-label': 'Texto reconhecido', placeholder: 'O texto reconhecido aparece aqui.' });
    const preview = el('div', { class: 'mu-shot' });
    const showShot = (path) => { clear(preview); if (!path) return; const img = el('img', { alt: 'Captura' }); arquivoSrc(path).then((s) => { img.src = s; }).catch(() => {});
      preview.append(img, el('div', { class: 'row' },
      el('code', { class: 'mu-path', text: path.split('/').pop() }),
      el('button', { class: 'btn', text: 'Mostrar no Acervo', onclick: () => ctx.openApp('files', { payload: { path: path.replace(/\/[^/]*$/, '') } }) }),
      el('button', { class: 'btn', text: 'Ler texto', onclick: () => ocr(path) }))); };
    const ocr = async (path) => {
      out.value = 'Reconhecendo texto… (a primeira vez pode levar alguns segundos)';
      try { const t = await invoke('util_ocr', { path }); out.value = t || '(nenhum texto encontrado)'; if (t) { await invoke('util_copy', { text: t }); toast('Texto copiado.'); } } catch (e) { out.value = ''; toast(errMsg(e), true); }
    };
    const shoot = async (mode, thenOcr) => {
      const w = document.querySelector('.win.focused'); // sai da frente para a captura
      try {
        const path = await invoke('util_screenshot', { mode });
        if (!path) return toast('Captura cancelada.');
        showShot(path);
        if (thenOcr) ocr(path);
      } catch (e) { toast(errMsg(e) + ' Libere em Ajustes do Sistema › Privacidade › Gravação de Tela.', true); }
      w?.focus?.();
    };
    const pick = async () => { const p = await T.dialog.open({ multiple: false, filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'heic', 'tiff', 'gif', 'bmp', 'webp'] }] }).catch(() => null); if (p) { showShot(p); ocr(p); } };
    return [head('Captura e texto', 'Capturas vão para Imagens › Capturas do Excalibur. O texto é lido pelo próprio macOS, sem internet.'),
      el('div', { class: 'row', style: 'flex-wrap:wrap' },
        el('button', { class: 'btn primary', text: 'Copiar texto de uma área', title: 'Selecione uma área: o texto dela vai para a área de transferência', onclick: () => shoot('area', true) }),
        el('button', { class: 'btn', text: 'Capturar área', onclick: () => shoot('area', false) }),
        el('button', { class: 'btn', text: 'Capturar janela', onclick: () => shoot('janela', false) }),
        el('button', { class: 'btn', text: 'Capturar tela inteira', onclick: () => shoot('tela', false) }),
        el('button', { class: 'btn', text: 'Ler texto de uma imagem…', onclick: pick })),
      preview, out,
      el('div', { class: 'row' }, el('button', { class: 'btn', text: 'Copiar texto', onclick: () => out.value && invoke('util_copy', { text: out.value }).then(() => toast('Copiado.')) }),
        el('button', { class: 'btn', text: 'Enviar para Notas', onclick: async () => { if (!out.value.trim()) return; try { const path = await invoke('notes_create', { name: `Texto capturado ${new Date().toLocaleString('pt-BR').replace(/[/:]/g, '-')}`, folder: null }); await invoke('notes_write', { path, content: out.value }); toast('Nota criada.'); } catch (e) { toast(errMsg(e), true); } } }))];
  }

  // ---------- limpar endereço
  function pageUrl() {
    const input = el('input', { placeholder: 'Cole um endereço com ?utm_source=…, fbclid=…', 'aria-label': 'Endereço', style: 'flex:1' });
    const res = el('div', { class: 'mu-card col', hidden: true });
    const go = async () => {
      if (!input.value.trim()) return;
      try {
        const c = await invoke('util_clean_url', { url: input.value });
        clear(res).append(el('code', { class: 'mu-url', text: c.url }),
          el('span', { class: 'muted', text: c.removed.length ? `Removidos: ${c.removed.join(', ')}` : 'Nenhum rastreador encontrado.' }),
          el('div', { class: 'row' }, el('button', { class: 'btn primary', text: 'Copiar', onclick: () => invoke('util_copy', { text: c.url }).then(() => toast('Endereço limpo copiado.')) }),
            el('button', { class: 'btn', text: 'Abrir na Avalon', onclick: () => ctx.navigate?.(c.url) })));
        res.hidden = false;
      } catch (e) { toast(errMsg(e), true); }
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    const fromClip = el('button', { class: 'btn', text: 'Usar o que está copiado', onclick: async () => { try { const t = await navigator.clipboard.readText(); input.value = t.trim(); go(); } catch { toast('Cole com ⌘V no campo.'); } } });
    return [head('Limpar endereço', 'Tira parâmetros de rastreio (utm_*, fbclid, gclid…) e desembrulha redirecionadores do Google e do Facebook.'),
      el('div', { class: 'row' }, input, el('button', { class: 'btn primary', text: 'Limpar', onclick: go }), fromClip), res];
  }

  // ---------- monitor
  function pageMonitor() {
    const box = el('div', { class: 'col', style: 'gap:12px' }, el('div', { class: 'muted', text: 'Medindo…' }));
    const bar = (label, used, total, text) => el('div', { class: 'mu-meter' }, el('div', { class: 'row', style: 'justify-content:space-between' }, el('strong', { text: label }), el('span', { class: 'muted', text })),
      el('div', { class: 'mu-bar', role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(total ? (used / total) * 100 : 0)) }, el('i', { style: `width:${total ? Math.min(100, (used / total) * 100) : 0}%` })));
    const tick = async () => {
      let s;
      try { s = await invoke('util_system'); } catch (e) { clear(box).append(el('div', { class: 'muted', text: errMsg(e) })); return; }
      const cpu = s.cpu_user + s.cpu_sys;
      const plist = (title, procs, fmt) => el('div', { class: 'mu-card col' }, el('strong', { text: title }),
        ...procs.map((p) => el('div', { class: 'row mu-proc' }, el('span', { style: 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap', text: p.name }), el('span', { class: 'muted', text: fmt(p) }))));
      clear(box).append(
        el('div', { class: 'mu-card col' },
          bar('Processador', cpu, 100, `${cpu.toFixed(0)}% (${s.cores} núcleos)`),
          bar('Memória', s.mem_used, s.mem_total, `${fmtBytes(s.mem_used)} de ${fmtBytes(s.mem_total)}`),
          bar('Disco', s.disk_total - s.disk_free, s.disk_total, `${fmtBytes(s.disk_free)} livres de ${fmtBytes(s.disk_total)}`),
          s.battery != null ? bar('Bateria', s.battery, 100, `${s.battery}% · ${s.power}${s.charging ? ' · carregando' : ''}`) : null,
          el('span', { class: 'muted', style: 'font-size:12px', text: `Ligado há ${fmtUptime(s.uptime_secs)}` })),
        el('div', { class: 'mu-grid2' }, plist('Mais processador', s.top_cpu, (p) => `${p.cpu.toFixed(1)}%`), plist('Mais memória', s.top_mem, (p) => fmtBytes(p.mem_kb * 1024))));
    };
    tick();
    S.timers.push(setInterval(wm.soVisivel(box, tick), 4000));
    return [head('Monitor do sistema', 'Atualiza a cada 4 segundos enquanto esta tela está aberta.', el('button', { class: 'btn', text: 'Monitor de Atividade', title: 'Abre o app do macOS', onclick: () => invoke('util_open_activity').catch(() => toast('Abra o Monitor de Atividade pelo Launchpad.')) })), box];
  }

  // ---------- estante
  async function pageShelf() {
    let items = [];
    try { items = await invoke('util_shelf'); } catch { /* ignora */ }
    const add = async () => { const p = await T.dialog.open({ multiple: true }).catch(() => null); const list = Array.isArray(p) ? p : p ? [p] : []; if (list.length) { await call('util_shelf_add', { paths: list }); render(); } };
    return [head('Estante', 'Um lugar para deixar arquivos à mão enquanto você trabalha. Nada é movido.', el('button', { class: 'btn primary', text: '+ Arquivos', onclick: add }),
      items.length ? el('button', { class: 'btn', text: 'Esvaziar', onclick: async () => { await call('util_shelf_remove', { path: null }); render(); } }) : null),
    items.length ? el('div', { class: 'mu-list' }, ...items.map((f) => el('div', { class: 'mu-row' + (f.exists ? '' : ' gone') },
      el('button', { class: 'mu-clip', title: f.path, onclick: () => (f.is_dir ? ctx.openApp('files', { payload: { path: f.path } }) : ctx.openFile?.(f.path)) },
        el('span', { class: 'mu-clip-text', text: f.name }), el('span', { class: 'muted mu-clip-when', text: f.exists ? (f.is_dir ? 'pasta' : fmtBytes(f.size)) : 'não está mais aí' })),
      el('button', { class: 'ib', title: 'Copiar caminho', 'aria-label': 'Copiar caminho', text: '⧉', onclick: () => invoke('util_copy', { text: f.path }).then(() => toast('Caminho copiado.')) }),
      el('button', { class: 'ib', title: 'Mostrar no Acervo', 'aria-label': 'Mostrar no Acervo', text: '↗', onclick: () => ctx.openApp('files', { payload: { path: f.is_dir ? f.path : f.path.replace(/\/[^/]*$/, '') } }) }),
      el('button', { class: 'ib', title: 'Tirar da estante', 'aria-label': 'Tirar da estante', text: '×', onclick: async () => { await call('util_shelf_remove', { path: f.path }); render(); } }))))
      : el('div', { class: 'empty mu-empty', text: 'Estante vazia.' })];
  }

  // ---------- manter acordado
  async function pageAwake() {
    const st = await invoke('util_awake_state').catch(() => ({ on: false, until: 0 }));
    const set = async (minutes, on = true) => { try { await call('util_awake', { minutes, on }); render(); } catch { /* toast */ } };
    const status = st.on ? (st.until ? `Acordado até ${new Date(st.until * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : 'Acordado até você desligar') : 'Desligado: o Mac dorme como de costume';
    return [head('Manter acordado', 'Impede o Mac e a tela de dormirem (útil em apresentações, downloads e chamadas).'),
      el('div', { class: 'mu-card col' }, el('strong', { class: st.on ? 'mu-on' : '', text: status }),
        el('div', { class: 'row', style: 'flex-wrap:wrap' }, ...[[30, '30 min'], [60, '1 hora'], [120, '2 horas'], [480, '8 horas'], [0, 'Sem prazo']].map(([m, n]) => el('button', { class: 'btn', text: n, onclick: () => set(m) })),
          st.on ? el('button', { class: 'btn danger', text: 'Desligar', onclick: () => set(0, false) }) : null))];
  }

  // ---------- desinstalar
  async function pageUninstall() {
    const apps = await invoke('util_apps').catch(() => []);
    const q = el('input', { type: 'search', placeholder: 'Buscar app', 'aria-label': 'Buscar app' });
    const list = el('div', { class: 'mu-list mu-apps' });
    const detail = el('div', { class: 'col', style: 'gap:10px' });
    const fill = () => {
      const t = q.value.trim().toLowerCase();
      clear(list).append(...apps.filter((a) => a.name.toLowerCase().includes(t)).map((a) => el('button', { class: 'mu-app', onclick: () => scan(a) }, el('span', { text: a.name }))));
    };
    const scan = async (a) => {
      clear(detail).append(el('div', { class: 'muted', text: `Procurando o que ${a.name} deixou…` }));
      let s;
      try { s = await invoke('util_app_scan', { path: a.path }); } catch (e) { clear(detail).append(el('div', { class: 'muted', text: errMsg(e) })); return; }
      const checks = s.leftovers.map((l) => ({ l, box: el('input', { type: 'checkbox', checked: true, 'aria-label': l.path }) }));
      const removeApp = el('input', { type: 'checkbox', checked: true, 'aria-label': 'Mover o app para a Lixeira' });
      const total = () => sumSizes(checks.filter((c) => c.box.checked).map((c) => c.l)) + (removeApp.checked ? s.size : 0);
      const totalEl = el('strong', { text: fmtBytes(total()) });
      [...checks.map((c) => c.box), removeApp].forEach((b) => b.addEventListener('change', () => { totalEl.textContent = fmtBytes(total()); }));
      clear(detail).append(el('div', { class: 'mu-card col' },
        el('div', { class: 'row' }, el('strong', { style: 'flex:1', text: s.name }), el('span', { class: 'muted', text: s.bundle })),
        s.running ? el('div', { class: 'mu-warn', text: 'O app está aberto. Feche-o antes de desinstalar.' }) : null,
        el('label', { class: 'row mu-file' }, removeApp, el('span', { style: 'flex:1', text: `${s.name}.app (vai para a Lixeira do macOS)` }), el('span', { class: 'muted', text: fmtBytes(s.size) })),
        ...checks.map((c) => el('label', { class: 'row mu-file' }, c.box, el('span', { style: 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis', title: c.l.path, text: c.l.path.replace(/^.*\/Library\//, '~/Library/') }), el('span', { class: 'muted', text: fmtBytes(c.l.size) }))),
        s.leftovers.length ? null : el('span', { class: 'muted', text: 'Nenhum resto encontrado em ~/Library.' }),
        el('div', { class: 'row' }, el('span', { class: 'muted', style: 'flex:1', text: 'Restos vão para a Lixeira do Excalibur (dá para restaurar).' }), el('span', {}, 'Total ', totalEl),
          el('button', { class: 'btn danger', text: 'Desinstalar…', disabled: s.running, onclick: async () => {
            const sel = checks.filter((c) => c.box.checked).map((c) => c.l.path);
            if (!removeApp.checked && !sel.length) return;
            if (!(await confirmBox(`Desinstalar ${s.name}? ${removeApp.checked ? 'O app vai para a Lixeira do macOS' : 'O app fica'}${sel.length ? ` e ${sel.length} item(ns) vão para a Lixeira do Excalibur` : ''}. Nada é apagado de vez.`, { ok: 'Desinstalar' }))) return;
            try { const n = await call('util_uninstall', { path: s.path, leftovers: sel, removeApp: removeApp.checked }); toast(`${n} item(ns) movidos para a Lixeira.`); render(); } catch { /* toast */ }
          } }))));
    };
    q.addEventListener('input', fill);
    fill();
    return [head('Desinstalar apps', 'Mostra os arquivos que o app deixou em ~/Library antes de remover. Apps da Apple ficam de fora.'),
      el('div', { class: 'mu-split' }, el('div', { class: 'col', style: 'gap:8px;min-width:0' }, q, list), detail)];
  }

  // ---------- limpar caches
  async function pageClean() {
    const box = el('div', { class: 'col', style: 'gap:8px' }, el('div', { class: 'muted', text: 'Medindo caches…' }));
    (async () => {
      let items = [];
      try { items = await invoke('util_caches'); } catch (e) { clear(box).append(el('div', { class: 'muted', text: errMsg(e) })); return; }
      if (!items.length) { clear(box).append(el('div', { class: 'empty mu-empty', text: 'Nada para limpar.' })); return; }
      const checks = items.map((c) => ({ c, box: el('input', { type: 'checkbox', checked: c.size > 50 * 1024 * 1024 ? true : null, 'aria-label': c.name }) }));
      const totalEl = el('strong');
      const upd = () => { totalEl.textContent = fmtBytes(sumSizes(checks.filter((x) => x.box.checked).map((x) => x.c))); };
      checks.forEach((x) => x.box.addEventListener('change', upd)); upd();
      clear(box).append(el('div', { class: 'mu-list' }, ...checks.map(({ c, box: b }) => el('label', { class: 'row mu-file' }, b, el('span', { style: 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis', text: c.name, title: c.path }), el('span', { class: 'mu-tag', text: c.kind }), el('span', { class: 'muted', text: fmtBytes(c.size) })))),
        el('div', { class: 'row' }, el('span', { class: 'muted', style: 'flex:1', text: 'Vai para a Lixeira do Excalibur; esvazie a Lixeira para liberar o espaço. Os apps recriam o que precisarem.' }), el('span', {}, 'Selecionado ', totalEl),
          el('button', { class: 'btn danger', text: 'Limpar…', onclick: async () => {
            const sel = checks.filter((x) => x.box.checked).map((x) => x.c.path);
            if (!sel.length) return;
            if (!(await confirmBox(`Mover ${sel.length} cache(s) para a Lixeira do Excalibur?`, { ok: 'Limpar' }))) return;
            try { const n = await call('util_clean', { paths: sel }); toast(`${n} item(ns) na Lixeira.`); render(); } catch { /* toast */ }
          } })));
    })();
    return [head('Limpar caches', 'Caches e registros dos seus apps (os do macOS ficam de fora). Já vêm marcados os maiores que 50 MB.'), box];
  }

  // ---------- Homebrew
  async function pageBrew() {
    const box = el('div', { class: 'col', style: 'gap:10px' }, el('div', { class: 'muted', text: 'Lendo o Homebrew…' }));
    const busy = el('div', { class: 'muted mu-busy', 'aria-live': 'polite' });
    const act = async (label, args, confirmMsg) => {
      if (confirmMsg && !(await confirmBox(confirmMsg, { ok: label, danger: args.action === 'uninstall' }))) return;
      busy.textContent = `${label}… (pode levar alguns minutos)`;
      try { const out = await invoke('util_brew', { action: args.action, name: args.name, cask: args.cask }); busy.textContent = ''; toast(`${label}: pronto.`); if (args.action === 'search') return out; load(); } catch (e) { busy.textContent = ''; toast(errMsg(e), true); }
      return '';
    };
    const load = async () => {
      let st;
      try { st = await invoke('util_brew_list'); } catch (e) { clear(box).append(el('div', { class: 'muted', text: errMsg(e) })); return; }
      if (!st.installed) { clear(box).append(el('div', { class: 'mu-card col' }, el('strong', { text: 'Homebrew não está instalado' }), el('span', { class: 'muted', text: 'O Homebrew instala ferramentas de linha de comando e apps. A instalação é feita no Terminal (brew.sh).' }), el('button', { class: 'btn', text: 'Abrir brew.sh na Avalon', onclick: () => ctx.navigate?.('https://brew.sh/pt-br/') }))); return; }
      const q = el('input', { type: 'search', placeholder: 'Filtrar instalados', 'aria-label': 'Filtrar pacotes' });
      const filter = el('select', { 'aria-label': 'Mostrar' }, el('option', { value: 'todos', text: 'Todos' }), el('option', { value: 'desatualizados', text: 'Com versão nova' }), el('option', { value: 'formulas', text: 'Fórmulas' }), el('option', { value: 'casks', text: 'Apps (casks)' }));
      const list = el('div', { class: 'mu-list' });
      const fill = () => clear(list).append(...filterPkgs(st.packages, q.value, filter.value).map((p) => el('div', { class: 'mu-row' },
        el('span', { class: 'mu-clip' }, el('span', { class: 'mu-clip-text', text: p.name }), el('span', { class: 'muted mu-clip-when', text: `${p.version}${p.latest ? ` → ${p.latest}` : ''}${p.cask ? ' · app' : ''}` })),
        p.latest ? el('button', { class: 'btn', text: 'Atualizar', onclick: () => act('Atualizar', { action: 'upgrade', name: p.name, cask: p.cask }) }) : null,
        el('button', { class: 'ib', text: '×', title: 'Desinstalar', 'aria-label': `Desinstalar ${p.name}`, onclick: () => act('Desinstalar', { action: 'uninstall', name: p.name, cask: p.cask }, `Desinstalar ${p.name}?`) }))));
      q.addEventListener('input', fill); filter.addEventListener('change', fill); fill();
      const outdated = st.packages.filter((p) => p.latest).length;
      const inst = el('input', { placeholder: 'nome do pacote (ex.: wget, --cask firefox)', 'aria-label': 'Pacote para instalar', style: 'flex:1' });
      const results = el('pre', { class: 'mu-pre', hidden: true });
      clear(box).append(el('div', { class: 'row', style: 'flex-wrap:wrap' }, el('span', { class: 'muted', style: 'flex:1', text: `${st.version} · ${st.packages.length} instalados · ${outdated} com versão nova` }),
        el('button', { class: 'btn', text: 'Atualizar índice', title: 'brew update (usa a internet)', onclick: () => act('Atualizar índice', { action: 'update', name: '', cask: false }) }),
        outdated ? el('button', { class: 'btn primary', text: `Atualizar tudo (${outdated})`, onclick: () => act('Atualizar tudo', { action: 'upgrade', name: '', cask: false }, `Atualizar ${outdated} pacote(s)? Usa a internet.`) }) : null),
      el('div', { class: 'row' }, inst,
        el('button', { class: 'btn', text: 'Buscar', onclick: async () => { const n = inst.value.replace('--cask', '').trim(); if (!n) return; const out = await act('Buscar', { action: 'search', name: n, cask: false }); results.textContent = out || 'Nada encontrado.'; results.hidden = false; } }),
        el('button', { class: 'btn primary', text: 'Instalar', onclick: () => { const cask = inst.value.includes('--cask'); const n = inst.value.replace('--cask', '').trim(); if (n) act('Instalar', { action: 'install', name: n, cask }, `Instalar ${n}${cask ? ' (app)' : ''} pelo Homebrew? Usa a internet.`); } })),
      results, el('div', { class: 'row' }, q, filter), list);
    };
    load();
    return [head('Homebrew', 'Gerencie os pacotes do Homebrew sem abrir o Terminal. Só usa a internet quando você atualiza, busca ou instala.'), busy, box];
  }

  function pageMore() {
    return [head('O que não está aqui', 'Algumas funções do Vorssaint mexem no hardware ou no sistema e exigem permissões de Acessibilidade ou um ajudante com privilégios. Para não fingir, elas não foram incluídas:'),
      el('ul', { class: 'mu-ul' }, ...['Controle de ventoinha e temperatura', 'Mixer de volume por app, mudo do microfone e prioridade de saída de áudio', 'Brilho e volume de monitores externos (DDC)', 'Alternador de janelas e encaixe de janelas pelo mouse (o Excalibur já tem magnetismo nas próprias janelas)', 'Dynamic Island, botões extras do mouse e Super Key', 'Gravação de tela em vídeo/GIF e captura com rolagem', 'Custos de agentes de IA'].map((t) => el('li', { text: t }))),
      el('p', { class: 'muted', text: 'As ideias vieram do Vorssaint (vorssaint-utils, GPL-3.0); nenhum código foi copiado.' })];
  }

  const PAGES = { clip: pageClip, snippets: pageSnippets, capture: pageCapture, url: pageUrl, monitor: pageMonitor, shelf: pageShelf, awake: pageAwake, uninstall: pageUninstall, clean: pageClean, brew: pageBrew, more: pageMore };
  async function render() {
    stopTimers(); S.unlisten?.(); S.unlisten = null;
    clear(nav).append(...TOOLS.map(([k, n, d]) => el('button', { class: 'mu-nav-btn' + (S.tool === k ? ' on' : ''), 'aria-current': S.tool === k ? 'page' : null, onclick: () => { S.tool = k; render(); } }, svg(d), el('span', { text: n }))));
    const tool = S.tool;
    const parts = await PAGES[tool]();
    if (tool !== S.tool) return; // trocou de ferramenta enquanto carregava
    clear(page).append(...parts.filter(Boolean));
  }
  state = { open: (tool) => { if (PAGES[tool]) { S.tool = tool; render(); } }, cleanup: () => { stopTimers(); S.unlisten?.(); } };
  render();
}

export function open(tool) { state?.open(tool); }
export function unmount() { state?.cleanup(); state = null; }
