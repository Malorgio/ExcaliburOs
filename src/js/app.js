// Ponto de entrada: monta o desktop (menubar, janelas, dock, busca) e conecta eventos nativos.
// Nada pesado inicia aqui: cada app é carregado só quando aberto.
import { invoke, listen } from './api.js';
import { applyWallpaper } from './desktop/wallpapers.js';
import { temaEfetivo } from './desktop/tema-core.js';
import { toast, errMsg, usarCss } from './util.js';
import * as wm from './windows/wm.js';
import { retirar } from './windows/registry.js';
import * as dock from './dock/dock.js';
import * as menubar from './desktop/menubar.js';
import * as spotlight from './desktop/spotlight.js';
import * as missao from './desktop/missao.js';
import * as modo from './desktop/modo.js';
import * as deskMenu from './desktop/context.js';
import * as lockScreen from './desktop/lock.js';
import { lembrar } from './files/recentes.js';
import { usarBuscador } from './navigation/buscadores.js';

let settings = {};

const call = async (cmd, args) => {
  try { return await invoke(cmd, args); } catch (e) { toast(errMsg(e), true); throw e; }
};

/** Tinta legível sobre a cor de destaque escolhida (luminância relativa simples). */
function inkFor(hex) {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L > 0.4 ? '#101418' : '#ffffff';
}

export function applySettings(s) {
  settings = s;
  const root = document.documentElement;
  const t = temaEfetivo(s); // híbrido = claro com barras e colunas escuras (decisões #122 e #124)
  if (t.tema) root.dataset.theme = t.tema; else delete root.dataset.theme;
  if (t.barras) { usarCss('sob-demanda/barras-escuras'); root.dataset.barras = 'escuras'; } else delete root.dataset.barras;
  if (t.laterais) { usarCss('sob-demanda/tema-hibrido'); root.dataset.laterais = 'escuras'; } else delete root.dataset.laterais;
  if (/^#[0-9a-fA-F]{6}$/.test(s.accent || '')) { root.style.setProperty('--ac', s.accent); root.style.setProperty('--ac-ink', inkFor(s.accent)); root.dataset.destaque = 'proprio'; }
  else { root.style.removeProperty('--ac'); root.style.removeProperty('--ac-ink'); delete root.dataset.destaque; } // volta à cor do tema
  applyWallpaper(document.getElementById('desktop'), s.wallpaper, s.desktop_color);
  dock.setLook(s);
  dock.setAutohide(!!s.dock_autohide);
  dock.setPosition(s.dock_position);
  usarBuscador(s);
  document.dispatchEvent(new CustomEvent('exc-settings', { detail: s }));
}
// Ajustes (e qualquer app) pede para reaplicar sem depender de import circular.
document.addEventListener('exc-apply', (e) => applySettings(e.detail));

const TEXT_EXT = /\.(md|markdown|txt|log|json|toml|ya?ml|csv|js|css|rs)$/i;
function openFile(path) {
  lembrar(path);
  if (/\.(svg|psd|pagina)$/i.test(path)) return wm.open('studio', { payload: { path } });
  if (/\.epub$/i.test(path)) return wm.open('library', { payload: { path } });
  if (/\.(pdf|html?|png|jpe?g|gif|webp|bmp)$/i.test(path)) return wm.open('reader', { payload: { path } });
  if (/\.(docx|xlsx|xlsm|xls|ods|pptx|potx|ppt)$/i.test(path)) return wm.open('office', { payload: { path } });
  if (TEXT_EXT.test(path)) return wm.open('editor', { payload: { path } });
  if (/\.torrent$/i.test(path)) return wm.open('torrents', { payload: { source: path } });
  if (/\.pgn$/i.test(path)) return wm.open('chess', { payload: { path } });
  if (/\.(mp4|m4v|mov|webm|mkv|avi|wmv|flv|mpe?g|ts|m2ts|ogv|3gp|mp3|m4a|aac|wav|flac|aiff?|caf|ogg|oga|opus|wma)$/i.test(path)) return wm.open('player', { payload: { path } });
  toast('Sem aplicativo do Excalibur para este tipo de arquivo.');
}

Object.assign(wm.ctxBase, {
  call, toast,
  openApp: (id, opts) => wm.open(id, opts),
  openFile,
  navigate: (input) => wm.open('browser', { payload: { navigateTo: input } }),
  settings: () => settings,
  applySettings,
});

async function boot() {
  const [ausentes, salvas] = await Promise.allSettled([invoke('apps_ausentes'), invoke('settings_get')]);
  retirar(ausentes.value || []); // antes de a Dock ser desenhada
  try { if (salvas.reason) throw salvas.reason; applySettings(salvas.value); } catch { applySettings({ accent: '', theme: 'light', wallpaper: 'grid', dock_order: [], dock_autohide: false }); }
  dock.init(settings);
  missao.instalar();
  modo.iniciar(settings); // Modo Excalibur ao abrir, se a preferência estiver ligada (decisão #134)
  spotlight.init({ openApp: wm.open, navigate: wm.ctxBase.navigate, openFile });
  deskMenu.init({ settings: () => settings });
  // Nova rápida (estilo Siri): ⌥Espaço em qualquer lugar; o módulo só carrega no primeiro uso
  addEventListener('keydown', (e) => {
    if (e.altKey && !e.metaKey && !e.ctrlKey && e.code === 'Space') { e.preventDefault(); import('./ai/nova-quick.js').then((m) => m.toggle()); }
  }, true);
  // barra de espaço num arquivo listado em qualquer app: visualização rápida (decisão #247); antes do clique do botão
  addEventListener('keydown', (e) => {
    const n = e.key === ' ' && !e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.target.closest?.('[data-olhar]');
    if (!n || e.target.matches('input, textarea, select')) return;
    e.preventDefault(); e.stopPropagation();
    if (!e.repeat) import('./files/rapida.js').then((m) => m.olhar(n, openFile)).catch((er) => toast(er?.message || String(er), true));
  }, true);
  document.addEventListener('nova-quick', () => import('./ai/nova-quick.js').then((m) => m.toggle(true)));
  menubar.init({
    openSettings: () => wm.open('settings'),
    openSearch: spotlight.show,
    lock: () => { if (!lockScreen.lock()) { toast('Defina uma senha em Ajustes › Conta para usar o bloqueio.'); wm.open('settings'); } },
  });
  // ⌃⇧L bloqueia (⌃⌘Q é o bloqueio do próprio macOS)
  addEventListener('keydown', (e) => {
    if (lockScreen.isLocked()) return;
    if (e.ctrlKey && e.shiftKey && !e.metaKey && e.code === 'KeyL') { e.preventDefault(); lockScreen.lock(); }
    else if (e.metaKey && !e.shiftKey && !e.altKey && !e.ctrlKey && e.code === 'Comma') { e.preventDefault(); wm.open('settings'); }
  });
  await lockScreen.init(); // com PIN definido, o Excalibur abre bloqueado
  // marca de boot para tools/perf.sh (o Rust só imprime com EXCALIBUR_PERF=1): Dock e barra já desenhadas
  requestAnimationFrame(() => requestAnimationFrame(() => invoke('perf_mark', { name: 'dock' }).catch(() => {})));
  // tools/perf.sh --apps: mede a abertura de cada app (o módulo só é carregado nesse modo)
  invoke('perf_modo').then((m) => { if (m === 'apps' || m === 'ram') import('./dev/perf-apps.js').then((x) => (m === 'ram' ? x.medirRam() : x.medir())); }).catch(() => {});

  // avisos da Agenda (o Rust também manda a notificação do sistema)
  listen('agenda-alert', (e) => toast(`${e.payload.title} — ${e.payload.body}`, false, { app: 'agenda' }));
  // Mosaico: resultado de cada imagem fixada pela Avalon
  listen('mosaico-pinned', (e) => { const p = e.payload || {}; if (p.done) return; toast(p.ok ? `Fixado no Mosaico${p.title ? ': ' + p.title : ''}.` : `Não foi possível fixar: ${p.error}`, !p.ok, { app: 'mosaic' }); });

  // atalhos vindos do menu nativo (funcionam também com o foco numa aba web)
  listen('menu', (e) => {
    const id = e.payload;
    if (id === 'search') spotlight.show();
    else if (id === 'visao') missao.executar({ acao: 'visao' });
    else if (id === 'mesa-esq' || id === 'mesa-dir') missao.executar({ acao: 'ir', passo: id === 'mesa-esq' ? -1 : 1 });
    else if (id === 'mostrar-mesa') deskMenu.mostrarMesa();
    else if (id === 'modo-excalibur') modo.alternar();
    else if (id === 'janela-max' || id === 'janela-foco') { const f = wm.focusedWin(); if (f) (id === 'janela-max' ? wm.toggleMax : wm.alternarFoco)(f.id); }
    else if (id === 'new-tab') wm.open('browser', { payload: { newTab: true } });
    else if (id === 'focus-url') wm.open('browser', { payload: { focusUrl: true } });
    else if (id === 'close-tab') {
      const f = wm.focusedWin();
      if (f?.appId === 'browser' && f.mod?.closeActiveTab) f.mod.closeActiveTab();
      // apps com abas próprias (Código): fecha a aba; sem aba aberta, fecha a janela
      else if (f?.mod?.closeActiveTab) Promise.resolve(f.mod.closeActiveTab()).then((done) => { if (!done) wm.close(f.id); });
      else if (f) wm.close(f.id);
    }
  });

  wm.open('browser'); // Avalon
  // Mesa: depois da Dock e da Avalon na tela (decisão #220)
  requestAnimationFrame(() => setTimeout(() => import('./desktop/mesa.js').then((m) => m.iniciar()).catch((e) => toast(errMsg(e), true)), 0));
  // Autoteste de ponta a ponta: o flag só existe em builds com a feature `selftest`.
  if (window.__EXC_SELFTEST__) import('./dev/selftest.js');
}

boot();
