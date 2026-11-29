// Torrents P2P (librqbit). O Excalibur não indica conteúdo; use apenas material que você tem direito de baixar.
import { invoke } from '../api.js';
import { el, clear, toast, errMsg, fmtBytes } from '../util.js';

let timer = null;

export async function mount(root) {
  const box = el('div', { class: 'page col' });
  const list = el('div', { class: 'col' });
  const src = el('input', { placeholder: 'magnet:?xt=… ou URL .torrent', style: 'flex:1', 'aria-label': 'Origem do torrent' });
  const add = async () => {
    const v = src.value.trim();
    if (!/^(magnet:|https?:\/\/)/i.test(v)) return toast('Use um link magnet: ou http(s) para um .torrent.', true);
    try { await invoke('torrent_add', { source: v }); src.value = ''; refresh(); } catch (e) { toast(errMsg(e), true); }
  };
  src.addEventListener('keydown', (e) => e.key === 'Enter' && add());
  box.append(el('h2', { text: 'Torrents' }), el('div', { class: 'row' }, src, el('button', { class: 'btn primary', text: 'Adicionar', onclick: add })), list,
    el('div', { class: 'muted', style: 'font-size:11px', text: 'Sem VPN/Tor neste módulo: seu IP fica visível aos pares do enxame. Os arquivos vão para a pasta de downloads configurada na biblioteca. Baixe apenas conteúdo legal (ex.: distribuições Linux, Internet Archive).' }));
  root.append(box);

  async function refresh() {
    let rows = [];
    try { rows = await invoke('torrent_list'); } catch (e) { clear(list).append(el('div', { class: 'muted', text: errMsg(e) })); return; }
    clear(list);
    if (!rows.length) return list.append(el('div', { class: 'empty', style: 'padding:20px;text-align:center', text: 'Nenhum torrent.' }));
    rows.forEach((r) => list.append(el('div', { class: 'list-item col' },
      el('div', { text: r.name }),
      el('progress', { max: '100', value: String(Math.round(r.progress)), 'aria-label': 'Progresso' }),
      el('div', { class: 'muted', style: 'font-size:11px', text: `${r.finished ? 'Concluído' : r.state} · ${r.progress.toFixed(1)}% · ${fmtBytes(r.total_bytes)}` }))));
  }
  await refresh();
  timer = setInterval(refresh, 2000);
}
export function unmount() { clearInterval(timer); timer = null; }
