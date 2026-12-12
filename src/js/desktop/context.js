// Menu do fundo da tela (clique direito fora das janelas): as funções da Mesa (mesa.js) e o papel de parede. Só ações reais.
import { invoke } from '../api.js';
import * as wm from '../windows/wm.js';
import { popMenu } from './menu.js';
import { WALLPAPERS } from './wallpapers.js';

async function setWallpaper(wallpaper) {
  try {
    const s = await invoke('settings_set', { patch: { wallpaper } });
    document.dispatchEvent(new CustomEvent('exc-apply', { detail: s }));
  } catch { /* Ajustes mostra o erro ao abrir */ }
}

export const mostrarMesa = () => import('./mesa.js').then((m) => m.mostrarMesa());

export function init({ settings }) {
  const desk = document.getElementById('desktop');
  desk.addEventListener('contextmenu', async (e) => {
    e.preventDefault();
    const { clientX: x, clientY: y } = e, cur = settings().wallpaper, mesa = await import('./mesa.js');
    popMenu(x, y, [
      ...mesa.menuFundo(mesa.ponto(x, y)),
      { label: wm.list().some((w) => w.state !== 'min' && w.espaco === wm.espacos().atual) ? 'Mostrar a Mesa' : 'Trazer as janelas de volta', kbd: /Mac/i.test(navigator.platform) ? '⌃⌥D' : null, disabled: !wm.list().length, action: mesa.mostrarMesa },
      'sep',
      { label: 'Papel de parede', items: WALLPAPERS.map((w) => ({ label: w.name, checked: cur === w.id, action: () => setWallpaper(w.id) })) },
      { label: 'Ajustes da Mesa…', action: () => wm.open('settings', { payload: { section: 'mesa' } }) },
    ]);
  });
}
