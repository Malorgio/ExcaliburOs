// Medição da abertura dos apps para tools/perf.sh --apps (EXCALIBUR_PERF=apps). Nunca carregado fora desse modo.
// "frio" = primeira abertura (import() do módulo + CSS do app + mount); "quente" = fechar e abrir de novo (módulo e CSS em cache).
// Tempo = da chamada wm.open até o mount terminar e a janela ser desenhada (dois quadros).
import { invoke } from '../api.js';
import * as wm from '../windows/wm.js';

const APPS = ['notes', 'files', 'agenda', 'fluxo', 'expenses', 'office', 'library', 'mail', 'chat', 'chess', 'elo', 'camelot', 'settings', 'apps', 'player'];
const quadro = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function abrir(id) {
  const t0 = performance.now();
  const w = wm.open(id);
  await w.ready;
  await quadro();
  const ms = performance.now() - t0;
  await wm.close(w.id, { force: true });
  await pausa(250);
  return ms;
}

export async function medir() {
  await pausa(1500); // boot assentado
  for (const id of APPS) {
    try {
      const frio = await abrir(id);
      const quente = await abrir(id);
      await invoke('perf_valor', { name: `frio-${id}`, ms: frio });
      await invoke('perf_valor', { name: `quente-${id}`, ms: quente });
    } catch { /* app que falha ao abrir sem dados: segue */ }
  }
  await invoke('perf_mark', { name: 'apps-fim' });
}

/** tools/perf.sh --ram (EXCALIBUR_PERF=ram): todos os apps abertos, depois minimizados, depois fechados. Cada marca é seguida
 *  de uma pausa para o perf.sh ler a RAM. minimizados − fechados = o máximo que suspender apps parados poderia devolver. */
export async function medirRam() {
  const marca = async (name, antes = 5000) => { await pausa(antes); await invoke('perf_mark', { name }); await pausa(10000); };
  await marca('ram-base', 10000);
  const ws = [];
  for (const id of APPS) { const w = wm.open(id); if (!w) continue; await w.ready; await quadro(); ws.push(w); }
  await marca('ram-abertos');
  ws.forEach((w) => wm.minimize(w.id));
  await marca('ram-minimizados', 30000);
  for (const w of ws) await wm.close(w.id, { force: true });
  await marca('ram-fechados', 60000); // o WebKit devolve memória aos poucos
  await invoke('perf_mark', { name: 'ram-fim' });
}
