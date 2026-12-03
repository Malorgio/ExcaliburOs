// Medição da abertura dos apps para tools/perf.sh --apps (EXCALIBUR_PERF=apps). Nunca carregado fora desse modo.
// "frio" = primeira abertura (import() do módulo + CSS do app + mount); "quente" = fechar e abrir de novo (módulo e CSS em cache).
// Tempo = da chamada wm.open até o mount terminar e a janela ser desenhada (dois quadros).
import { invoke } from '../api.js';
import * as wm from '../windows/wm.js';

const APPS = ['notes', 'files', 'agenda', 'fluxo', 'expenses', 'office', 'library', 'mail', 'chat', 'chess', 'elo', 'hub', 'settings', 'apps', 'player'];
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
