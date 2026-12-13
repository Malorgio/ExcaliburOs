// Torrents P2P (librqbit). O Excalibur não indica conteúdo; use apenas material que você tem direito de baixar.
// Arquivos vão para ~/Downloads/Excalibur. Remover "com arquivos" manda os arquivos para a Lixeira do Excalibur.
import { invoke, pickFile } from '../api.js';
import * as wm from '../windows/wm.js';
import { el, clear, toast, errMsg, fmtBytes, confirmBox } from '../util.js';
import { iconBtn } from '../icons.js';

let timer = null;
let addFn = null;

const STATE = { initializing: 'Verificando', live: 'Baixando', paused: 'Pausado', error: 'Erro' };

export async function mount(root, ctx) {
  const box = el('div', { class: 'page col' });
  const list = el('div', { class: 'col' });
  const src = el('input', { placeholder: 'magnet:?xt=…, link de .torrent ou caminho de um .torrent', style: 'flex:1', 'aria-label': 'Origem do torrent' });
  const addSource = async (v) => {
    try { await invoke('torrent_add', { source: v }); toast('Torrent adicionado.'); refresh(); } catch (e) { toast(errMsg(e), true); }
  };
  const add = async () => {
    const v = src.value.trim();
    // magnet, link http(s) ou arquivo .torrent local (o Rust confere o caminho com files::scoped)
    if (!/^(magnet:|https?:\/\/)/i.test(v) && !/^(\/|~\/).+\.torrent$/i.test(v)) return toast('Use um link magnet:, um link http(s) ou o caminho de um arquivo .torrent.', true);
    src.value = '';
    addSource(v);
  };
  addFn = addSource;
  src.addEventListener('keydown', (e) => e.key === 'Enter' && add());
  box.append(el('h2', { text: 'Torrents' }), el('div', { class: 'row' }, src, el('button', { class: 'btn primary', text: 'Adicionar', onclick: add }),
    el('button', { class: 'btn', text: 'Abrir .torrent…', onclick: async () => { const p = await pickFile([{ name: 'Torrent', extensions: ['torrent'] }]).catch(() => null); if (p) addSource(p); } })), list,
    el('div', { class: 'muted', style: 'font-size:11px', text: 'Sem VPN/Tor neste módulo: seu IP fica visível aos pares do enxame. Os arquivos vão para a pasta de downloads do Excalibur. Baixe apenas conteúdo legal (ex.: distribuições Linux, Internet Archive).' }));
  root.append(box);

  const act = async (cmd, args, ok) => { try { await invoke(cmd, args); if (ok) toast(ok); refresh(); } catch (e) { toast(errMsg(e), true); } };

  async function remove(r) {
    if (!(await confirmBox(`Remover “${r.name}” da lista?`, { ok: 'Remover', danger: false }))) return;
    // a linha pode ter até 2 s de atraso: pergunta pelos arquivos com o progresso de agora
    const ja = (await invoke('torrent_list').catch(() => [])).find((x) => x.id === r.id) || r;
    const withFiles = ja.progress > 0 && await confirmBox(`Mover também os arquivos de “${r.name}” para a Lixeira do Excalibur? Você pode restaurá-los depois.`, { ok: 'Mover para a Lixeira' });
    try {
      const n = await invoke('torrent_remove', { id: r.id, trashFiles: !!withFiles });
      toast(withFiles ? (n ? 'Removido; arquivos na Lixeira.' : 'Removido (nenhum arquivo encontrado).') : 'Removido da lista; arquivos mantidos.');
      refresh();
    } catch (e) { toast(errMsg(e), true); }
  }

  async function refresh() {
    let rows = [];
    try { rows = await invoke('torrent_list'); } catch (e) { clear(list).append(el('div', { class: 'muted', text: errMsg(e) })); return; }
    clear(list);
    if (!rows.length) return list.append(el('div', { class: 'empty', style: 'padding:20px;text-align:center', text: 'Nenhum torrent.' }));
    rows.forEach((r) => {
      const state = r.finished ? 'Concluído' : (r.paused ? 'Pausado' : (STATE[r.state] || r.state));
      list.append(el('div', { class: 'list-item col' },
        el('div', { class: 'row', style: 'align-items:center' },
          el('div', { class: 'grow', text: r.name, style: 'font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }),
          r.paused
            ? iconBtn('play', `Retomar ${r.name}`, () => act('torrent_resume', { id: r.id }))
            : iconBtn('pause', `Pausar ${r.name}`, () => act('torrent_pause', { id: r.id }), { disabled: r.finished }),
          iconBtn('close', `Remover ${r.name}`, () => remove(r))),
        el('progress', { max: '100', value: String(Math.round(r.progress)), 'aria-label': 'Progresso' }),
        el('div', { class: 'muted', style: 'font-size:11px', text: `${state} · ${r.progress.toFixed(1)}% · ${fmtBytes(r.total_bytes)}${r.error ? ' · ' + r.error : ''}` })));
    });
  }
  await refresh();
  timer = setInterval(wm.soVisivel(root, refresh), 2000);
  // .torrent aberto pelo Acervo
  if (ctx?.payload?.source) addSource(ctx.payload.source);
}

export function onOpen(opts) { if (opts?.payload?.source && addFn) addFn(opts.payload.source); }
export function unmount() { clearInterval(timer); timer = null; addFn = null; }
