// Grava um pedido já entendido (nova-intent.js) como compromisso da Agenda ou lembrete. Usado pela Nova e pela notch.
import { invoke } from '../api.js';

const p = (n) => String(n).padStart(2, '0');

/** { kind: 'event'|'reminder', title, at: 'AAAA-MM-DD[THH:MM]', freq } → grava e devolve como desfazer. */
export async function criarPedido({ kind, title, at, freq = '' }) {
  if (kind !== 'event') {
    const id = await invoke('reminder_save', { reminder: { id: 0, title, at: at ? at.slice(0, at.length === 10 ? 10 : 16) : '', done: false, notes: '' } });
    return () => invoke('reminder_delete', { id });
  }
  const dia = at.length === 10, start = dia ? at : at.slice(0, 16);
  let end = start;
  if (!dia) { const d = new Date(start); d.setHours(d.getHours() + 1); end = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; }
  const id = await invoke('agenda_event_save', { event: { id: 0, title, start, end, all_day: dia, location: '', notes: '', color: '', remind: dia ? -1 : 15, freq, until: '' } });
  return () => invoke('agenda_event_delete', { id });
}
