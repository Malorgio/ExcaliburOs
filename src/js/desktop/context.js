// Menu de contexto da mesa (clique direito no papel de parede). Só ações reais.
import { invoke } from '../api.js';
import { APPS } from '../windows/registry.js';
import * as wm from '../windows/wm.js';
import { popMenu } from './menu.js';

const WALLPAPERS = [['waves', 'Ondas'], ['plain', 'Liso'], ['aurora', 'Aurora'], ['grid', 'Pontos']];

async function setWallpaper(wallpaper) {
  try {
    const s = await invoke('settings_set', { patch: { wallpaper } });
    document.dispatchEvent(new CustomEvent('exc-apply', { detail: s }));
  } catch { /* Ajustes mostra o erro ao abrir */ }
}

export function init({ settings }) {
  const desk = document.getElementById('desktop');
  desk.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const cur = settings().wallpaper;
    const open = (id) => () => wm.open(id);
    popMenu(e.clientX, e.clientY, [
      { label: 'Abrir Avalon', action: open('browser') },
      ...(APPS.apps ? [{ label: 'Abrir Merlim', action: open('apps') }] : []),
      { label: 'Abrir Acervo', action: open('files') },
      'sep',
      { label: 'Mostrar a mesa', disabled: !wm.list().some((w) => w.state !== 'min'), action: () => wm.list().forEach((w) => wm.minimize(w.id)) },
      'sep',
      ...WALLPAPERS.map(([v, n]) => ({ label: 'Papel de parede: ' + n, checked: cur === v, action: () => setWallpaper(v) })),
      'sep',
      { label: 'Ajustes…', action: open('settings') },
    ]);
  });
}
