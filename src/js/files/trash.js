// Lixeira: itens movidos pelo Explorer. Restaurar volta ao local original; esvaziar é permanente.
import { invoke } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, fmtDate } from '../util.js';
import { iconBtn } from '../icons.js';
import { avisar } from './arquivos.js';

export async function mount(root, ctx) {
  const list = el('div', { style: 'flex:1;overflow:auto;padding:8px' });
  const emptyBtn = el('button', { class: 'btn danger', text: 'Esvaziar Lixeira…', onclick: async () => {
    if (!(await confirmBox('Excluir PERMANENTEMENTE todos os itens da Lixeira? Isso não pode ser desfeito.', { ok: 'Esvaziar' }))) return;
    try { await invoke('trash_empty'); toast('Lixeira esvaziada.'); await load(); } catch (e) { toast(errMsg(e), true); }
  } });
  root.append(el('div', { style: 'display:flex;flex-direction:column;height:100%' }, el('div', { class: 'ed-bar' }, el('span', { class: 'grow muted', text: 'Itens excluídos pelo Excalibur' }), emptyBtn), list));

  async function load() {
    const items = await invoke('trash_list').catch(() => []);
    emptyBtn.disabled = !items.length;
    clear(list);
    if (!items.length) return list.append(el('div', { class: 'empty', style: 'padding:24px;text-align:center', text: 'A Lixeira está vazia.' }));
    items.forEach((it) => list.append(el('div', { class: 'list-item row' },
      el('div', { class: 'grow', style: 'overflow:hidden' }, el('div', { text: it.name + (it.is_dir ? '/' : '') }), el('div', { class: 'muted', style: 'font-size:11px', text: `${it.original} · ${fmtDate(it.deleted_at)}` })),
      iconBtn('undo', `Restaurar ${it.name}`, async () => { try { const p = await invoke('trash_restore', { id: it.id }); toast('Restaurado em ' + p); avisar(); } catch (e) { toast(errMsg(e), true); } }),
      iconBtn('trash', `Excluir ${it.name} de vez`, async () => { if (await confirmBox(`Excluir “${it.name}” permanentemente?`, { ok: 'Excluir' })) { try { await invoke('trash_delete', { id: it.id }); await load(); } catch (e) { toast(errMsg(e), true); } } }))));
  }
  ouvir = load;
  document.addEventListener('exc-arquivos', ouvir); // algo foi apagado ou restaurado na Mesa ou no Acervo
  await load();
}
let ouvir = null;
export function unmount() { document.removeEventListener('exc-arquivos', ouvir); ouvir = null; }
