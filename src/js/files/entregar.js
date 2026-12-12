// Entrega arquivos da Mesa e do Acervo aos apps (decisão #220): soltar sobre o ícone na Dock ou sobre a janela, e os menus
// "Abrir com" e "Usar em". Um lugar só, para cada app não precisar do próprio código de arrastar.
import { invoke } from '../api.js';
import { toast, errMsg, confirmBox } from '../util.js';
import { APPS } from '../windows/registry.js';
import * as wm from '../windows/wm.js';
import { RECEBE, recebe, abrem, usam } from './entregar-core.js';
import { MIME, arrastando, fimArraste, contar, pai, paraLixeira, textoDe } from './arquivos.js';

const tem = (id) => !!APPS[id];
export const podeReceber = (id, itens) => tem(id) && recebe(id, itens);
const cadaUm = (id) => (itens) => itens.forEach((i) => wm.open(id, { payload: { path: i.path } }));

const FAZ = {
  reader: cadaUm('reader'), office: cadaUm('office'), studio: cadaUm('studio'), editor: cadaUm('editor'), chess: cadaUm('chess'),
  torrents: (l) => l.forEach((i) => wm.open('torrents', { payload: { source: i.path } })),
  player: (l) => wm.open('player', { payload: l.length > 1 ? { itens: l.map((i) => i.path) } : { path: l[0].path } }),
  async library(l) {
    const [n, erros] = await invoke('lv_add', { paths: l.map((i) => i.path) });
    toast(erros.length ? `${n} na biblioteca; ${erros.slice(0, 2).join('; ')}` : `${n} livro(s) na biblioteca.`, !n, { app: 'library' });
    wm.open('library');
  },
  async code(l) { for (const i of l) { wm.open('code', { payload: i.is_dir ? { folder: i.path } : { path: i.path } }); } },
  git: (l) => wm.open('git', { payload: { path: l[0].path } }),
  async ai(l) {
    for (const i of l.slice(0, 10)) wm.open('ai', { payload: { context: { label: 'Arquivo: ' + i.name, text: await textoDe(i) } } });
  },
  async notes(l) {
    let path = '';
    for (const i of l) {
      const content = await textoDe(i);
      path = await invoke('notes_create', { name: i.name.replace(/\.[^.]+$/, '').slice(0, 80), folder: null });
      await invoke('notes_write', { path, content });
    }
    wm.open('notes', { query: 'open=' + encodeURIComponent(path) });
    toast(l.length === 1 ? 'Nota criada; o arquivo continua onde estava.' : `${l.length} notas criadas; os arquivos continuam onde estavam.`, false, { app: 'notes' });
  },
  async agenda(l) {
    let n = 0;
    for (const i of l) n += await invoke('agenda_import', { path: i.path });
    toast(`${n} evento(s) importado(s).`, false, { app: 'agenda' }); wm.open('agenda');
  },
  async expenses(l) {
    let n = 0; const fora = [];
    for (const i of l) { const r = await invoke('controle_import', { path: i.path }); n += r.imported; fora.push(...r.skipped); }
    toast(`${n} movimentação(ões) importada(s)${fora.length ? `; ${fora.length} linha(s) ignorada(s): ${fora.slice(0, 3).join('; ')}` : ''}.`, fora.length > 0, { app: 'expenses' });
    wm.open('expenses');
  },
  async mosaic(l) {
    const col = (await invoke('mosaic_collections'))[0];
    if (!col) { wm.open('mosaic'); throw new Error('Crie uma coleção no Mosaico primeiro.'); }
    for (const i of l) await invoke('mosaic_add_file', { collection: col.id, path: i.path });
    toast(`${contar(l)} em “${col.name}”.`, false, { app: 'mosaic' }); wm.open('mosaic');
  },
  async typeface(l) { for (const i of l) await invoke('font_folder_add', { path: i.path }); wm.open('typeface'); toast('Pasta adicionada à biblioteca de fontes.', false, { app: 'typeface' }); },
  mail: (l) => wm.open('mail', { payload: { compose: { subject: l.length === 1 ? l[0].name.replace(/\.[^.]+$/, '') : '', body: '', files: l.map((i) => i.path) } } }),
  fluxo: async (l) => (await import('../share.js')).enviarPara('fluxo', { title: l[0].name.replace(/\.[^.]+$/, ''), paths: l.map((i) => i.path), path: l[0].path }),
  async cloud(l) {
    if (!(await invoke('dropbox_connected').catch(() => false))) { wm.open('cloud'); throw new Error('Conecte o Dropbox primeiro.'); }
    if (!(await confirmBox(`Enviar ${contar(l)} ao Dropbox?`, { ok: 'Enviar', danger: false, texto: 'Os arquivos saem deste computador e vão para a pasta raiz do seu Dropbox.' }))) return;
    for (const i of l) await invoke('dropbox_upload', { local: i.path, remoteDir: '/' });
    toast(`${contar(l)} no Dropbox.`, false, { app: 'cloud' });
  },
  files: (l) => wm.open('files', { payload: { path: l.length === 1 && l[0].is_dir ? l[0].path : pai(l[0].path) } }),
  trash: (l) => paraLixeira(l),
};

export async function entregar(id, itens) {
  if (!podeReceber(id, itens)) { toast(`${APPS[id]?.title || 'Este app'} não recebe ${contar(itens)}.`, true); return false; }
  try { await FAZ[id](itens); return true; } catch (e) { toast(errMsg(e), true, { app: id }); return false; }
}

/** Itens do menu "Abrir com" e "Usar em" para a seleção. */
export function menusDeApps(itens) {
  const linha = (id) => ({ label: APPS[id].title, action: () => entregar(id, itens) });
  const a = abrem(itens, tem), u = usam(itens, tem);
  return [...(a.length ? [{ label: 'Abrir com', items: a.map(linha) }] : []), ...(u.length ? [{ label: 'Usar em', items: u.map((id) => ({ label: RECEBE[id].verbo, action: () => entregar(id, itens) })) }] : [])];
}

// ---------- soltar sobre a Dock e sobre as janelas
let marcado = null;
const marcar = (n) => { if (marcado === n) return; marcado?.classList.remove('recebe-arq'); marcado = n; n?.classList.add('recebe-arq'); };
const alvo = (e) => {
  // a Mesa e as listas do Acervo cuidam do próprio soltar
  if (!e.target.closest || e.target.closest('[data-solta]')) return null;
  return e.target.closest('#dock .dk[data-app], #windows .win[data-app]');
};
let pronto = false;
export function instalar() {
  if (pronto) return;
  pronto = true;
  // em captura: antes dos tratadores de cada app, que não conhecem este tipo de arraste
  document.addEventListener('dragover', (e) => {
    const a = arrastando();
    if (!a?.itens.length) return; // só atalhos de app: quem trata é a Dock
    const n = alvo(e);
    if (!n) { marcar(null); return; }
    e.stopPropagation();
    if (!podeReceber(n.dataset.app, a.itens)) { marcar(null); return; }
    e.preventDefault(); e.dataTransfer.dropEffect = n.dataset.app === 'trash' ? 'move' : 'copy'; marcar(n);
  }, true);
  document.addEventListener('drop', (e) => {
    const a = arrastando(), n = a?.itens.length ? alvo(e) : null;
    marcar(null);
    if (!n || ![...e.dataTransfer.types].includes(MIME)) return;
    e.preventDefault(); e.stopPropagation(); fimArraste();
    entregar(n.dataset.app, a.itens);
  }, true);
  document.addEventListener('dragend', () => { marcar(null); fimArraste(); }, true);
  // arquivo do Finder solto onde ninguém o recebe: sem isto, o WebView sairia do Excalibur para abrir o arquivo
  document.addEventListener('dragover', (e) => { if (!e.defaultPrevented && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'none'; } });
  document.addEventListener('drop', (e) => { if (!e.defaultPrevented && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
}
