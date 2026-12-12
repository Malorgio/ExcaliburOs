// Operações de arquivo comuns à Mesa e ao Acervo (decisão #220): arrastar, área de transferência, desfazer, Lixeira,
// receber arquivos de fora, informações e visualização rápida. Item = { path, name, is_dir, size, modified }.
import { invoke, arquivoSrc, midiaSrc } from '../api.js';
import { el, toast, errMsg, confirmBox, fmtBytes, usarCss, abrirModal, fecharModal } from '../util.js';
import { fileCategory, fileTypeLabel, iconeGrande } from './icons.js';

export const MIME = 'application/x-excalibur-arquivos';
export const pai = (p) => p.replace(/\/[^/]+\/?$/, '') || '/';
export const nomeDe = (p) => p.split('/').filter(Boolean).pop() || '/';
const plural = (n, um, varios) => (n === 1 ? um : `${n} ${varios}`);
export const contar = (itens) => (itens.length === 1 ? `“${itens[0].name}”` : `${itens.length} itens`);

/** Avisa quem mostra pastas (Mesa, Acervo, Lixeira) de que o disco mudou. */
export const avisar = () => document.dispatchEvent(new CustomEvent('exc-arquivos'));

// ---------- arrastar
// Durante o dragover o navegador não deixa ler os dados; o arraste nasce e morre nesta página, então fica guardado aqui.
let emArraste = null;
export const arrastando = () => emArraste;
export function iniciarArraste(e, itens, origem = '') {
  emArraste = { itens, origem };
  e.dataTransfer.setData(MIME, JSON.stringify(itens.map((i) => i.path)));
  e.dataTransfer.setData('text/plain', itens.map((i) => i.path).join('\n'));
  e.dataTransfer.effectAllowed = 'copyMove';
}
export const fimArraste = () => { emArraste = null; };
export const deFora = (e) => !emArraste && [...(e.dataTransfer?.types || [])].includes('Files');

// ---------- área de transferência de arquivos, uma só para a Mesa e o Acervo
let area = null; // { op: 'copiar' | 'mover', itens }
export const naArea = () => area;
export function porNaArea(op, itens) {
  area = itens.length ? { op, itens } : null;
  document.dispatchEvent(new CustomEvent('exc-area'));
}
export async function colar(dir) {
  if (!area) return [];
  const { op, itens } = area;
  if (op === 'mover') porNaArea('mover', []);
  return op === 'mover' ? mover(itens, dir) : copiar(itens, dir);
}

// ---------- desfazer (os últimos 20 passos desta sessão)
const passos = [];
const guardar = (rotulo, voltar) => { passos.push({ rotulo, voltar }); if (passos.length > 20) passos.shift(); };
export const desfazivel = () => passos.at(-1)?.rotulo || '';
export async function desfazer() {
  const p = passos.pop();
  if (!p) return false;
  try { await p.voltar(); toast(`Desfeito: ${p.rotulo}.`); } catch (e) { toast(`Não foi possível desfazer: ${errMsg(e)}`, true); }
  avisar();
  return true;
}

/** Executa `fn` em cada item; um erro não interrompe os outros, e todos os erros aparecem. Devolve os que deram certo. */
async function cada(itens, fn) {
  const ok = [], erros = [];
  for (const i of itens) { try { ok.push({ item: i, r: await fn(i) }); } catch (e) { erros.push(`${i.name}: ${errMsg(e)}`); } }
  if (erros.length) toast(erros.slice(0, 3).join('\n') + (erros.length > 3 ? `\ne mais ${erros.length - 3}.` : ''), true);
  return ok;
}

export async function mover(itens, dir) {
  const fora = itens.filter((i) => pai(i.path) !== dir && i.path !== dir);
  const ok = await cada(fora, (i) => invoke('fs_move', { path: i.path, toDir: dir }));
  if (ok.length) {
    guardar(`mover ${contar(ok.map((x) => x.item))}`, async () => {
      for (const { item, r } of ok) {
        const volta = await invoke('fs_move', { path: r, toDir: pai(item.path) });
        if (nomeDe(volta) !== item.name) await invoke('fs_rename', { path: volta, newName: item.name }).catch(() => {});
      }
    });
    avisar();
  }
  return ok.map((x) => x.r);
}

export async function copiar(itens, dir) {
  const ok = await cada(itens, (i) => invoke('fs_copy', { path: i.path, toDir: dir }));
  if (ok.length) {
    guardar(`copiar ${contar(ok.map((x) => x.item))}`, async () => { for (const { r } of ok) await invoke('fs_trash', { path: r }); });
    avisar();
  }
  return ok.map((x) => x.r);
}

export async function renomear(item, novo) {
  const r = await invoke('fs_rename', { path: item.path, newName: novo });
  guardar(`renomear “${item.name}”`, () => invoke('fs_rename', { path: r, newName: item.name }));
  avisar();
  return r;
}

export async function criarPasta(dir, nome) {
  const r = await invoke('fs_mkdir', { parent: dir, name: nome });
  guardar(`criar “${nome}”`, () => invoke('fs_trash', { path: r }));
  avisar();
  return r;
}

/** Cria um arquivo de texto; quem chama já escolheu um nome livre. */
export async function criarTexto(dir, nome, content = '') {
  const path = `${dir}/${nome}`;
  await invoke('fs_write_text', { path, content });
  guardar(`criar “${nome}”`, () => invoke('fs_trash', { path }));
  avisar();
  return path;
}

/** Confirma e manda para a Lixeira do Excalibur; ⌘Z traz de volta. */
export async function paraLixeira(itens) {
  if (!itens.length) return false;
  if (!(await confirmBox(`Mover ${contar(itens)} para a Lixeira?`, { ok: 'Mover para a Lixeira', texto: 'Dá para restaurar pelo app Lixeira.' }))) return false;
  const ok = await cada(itens, (i) => invoke('fs_trash', { path: i.path }));
  if (!ok.length) return false;
  guardar(`apagar ${contar(ok.map((x) => x.item))}`, async () => { for (const { r } of ok) await invoke('trash_restore', { id: r }); });
  avisar();
  return true;
}

export async function compactar(itens) {
  toast(`Compactando ${contar(itens)}…`);
  try {
    const r = await invoke('fs_compactar', { paths: itens.map((i) => i.path) });
    guardar(`compactar ${contar(itens)}`, () => invoke('fs_trash', { path: r }));
    toast(`Pronto: ${nomeDe(r)}.`); avisar(); return r;
  } catch (e) { toast(errMsg(e), true); return null; }
}
export async function extrair(item) {
  try {
    const r = await invoke('fs_extrair', { path: item.path });
    guardar(`extrair “${item.name}”`, () => invoke('fs_trash', { path: r }));
    toast(`Extraído em “${nomeDe(r)}”.`); avisar(); return r;
  } catch (e) { toast(errMsg(e), true); return null; }
}

/** Arquivos soltos por outro programa (Finder, Explorador): o WebView entrega o conteúdo, que vira uma cópia em `dir`. */
export async function receber(files, dir, jaTem = []) {
  const novos = [], iguais = [], erros = [];
  for (const f of files) {
    // o mesmo arquivo arrastado do Finder para a pasta onde ele já está: não duplica
    if (jaTem.some((e) => e.name === f.name && e.size === f.size && Math.abs(e.modified * 1000 - f.lastModified) < 2000)) { iguais.push(f.name); continue; }
    try {
      if (f.size > 500 * 1024 * 1024) throw new Error('passa de 500 MB; mova pelo Finder');
      novos.push(await invoke('fs_receber', new Uint8Array(await f.arrayBuffer()), { headers: { pasta: encodeURIComponent(dir), nome: encodeURIComponent(f.name) } }));
    } catch (e) { erros.push(`${f.name}: ${/Uint8Array|read|NotFound/i.test(errMsg(e)) ? 'pastas não podem ser arrastadas de fora; mova pelo Finder' : errMsg(e)}`); }
  }
  if (erros.length) toast(erros.slice(0, 3).join('\n'), true);
  if (novos.length) {
    guardar(`receber ${plural(novos.length, 'um arquivo', 'arquivos')}`, async () => { for (const path of novos) await invoke('fs_trash', { path }); });
    toast(`${plural(novos.length, `“${nomeDe(novos[0])}” copiado`, 'arquivos copiados')}.`); avisar();
  } else if (iguais.length) toast(`${plural(iguais.length, `“${iguais[0]}” já está`, 'arquivos já estão')} nesta pasta.`);
  return novos;
}

/** Texto de um arquivo para a Nova e para "Enviar para…" (PDF: o texto extraído). Null se não é um arquivo de texto. */
export async function textoDe(item, max = 400000) {
  const c = fileCategory(item);
  if (c === 'pdf') return invoke('pdf_text', { path: (await invoke('pdf_prepare', { source: item.path, tor: false })).path });
  if (['texto', 'markdown', 'codigo', 'html'].includes(c) || /\.(csv|tsv)$/i.test(item.name)) return invoke('fs_read_text', { path: item.path, maxBytes: max });
  return null;
}

// ---------- miniaturas: uma imagem por vez, reduzida a um canvas pequeno; a original sai da memória em seguida
const minis = new Map();
let filaMini = Promise.resolve();
export function miniatura(item, lado = 160) {
  const k = `${item.path}|${item.modified}`;
  if (!minis.has(k)) {
    if (minis.size > 200) minis.delete(minis.keys().next().value);
    const p = filaMini.then(async () => {
      if (item.size > 40 * 1024 * 1024) return null;
      const img = new Image();
      img.src = await arquivoSrc(item.path);
      await img.decode();
      const z = Math.min(1, lado / Math.max(img.naturalWidth, img.naturalHeight, 1));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * z)); c.height = Math.max(1, Math.round(img.naturalHeight * z));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      img.src = '';
      return c;
    }).catch(() => null);
    minis.set(k, p); filaMini = p;
  }
  return minis.get(k);
}

// ---------- informações e visualização rápida
const data = (s) => (s ? new Date(s * 1000).toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' }) : '—');
export async function informacoes(item) {
  await usarCss('sob-demanda/rapida');
  usarCss('sob-demanda/icones-grandes');
  const linha = (t, v) => [el('dt', { text: t }), v.nodeType ? v : el('dd', { text: v })];
  const tam = el('dd', { text: item.is_dir ? 'Calculando…' : fmtBytes(item.size) }), criado = el('dd', { text: '—' });
  const fechar = () => fecharModal(veu);
  const veu = el('div', { class: 'veu', onclick: (e) => { if (e.target === veu) fechar(); } },
    el('div', { class: 'alerta rq-info', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Informações de ${item.name}` },
      el('div', { class: 'rq-cab' }, iconeGrande(item, el), el('div', { class: 'alerta-titulo', text: item.name })),
      el('dl', {}, ...linha('Tipo', fileTypeLabel(item)), ...linha('Tamanho', tam), ...linha('Onde', pai(item.path)), ...linha('Criado', criado), ...linha('Modificado', data(item.modified))),
      el('div', { class: 'alerta-acoes' }, el('button', { class: 'btn primary', text: 'Fechar', onclick: fechar }))));
  abrirModal(veu, { aoEsc: fechar });
  try {
    const i = await invoke('fs_info', { path: item.path });
    tam.textContent = item.is_dir ? `${fmtBytes(i.tamanho)} em ${plural(i.itens, '1 item', 'itens')}` : `${fmtBytes(i.tamanho)} (${i.tamanho.toLocaleString('pt-BR')} bytes)`;
    criado.textContent = data(i.criado);
  } catch (e) { tam.textContent = errMsg(e); }
}

/** Visualização rápida, como a do Finder: Espaço ou Esc fecha, setas passam pelos itens. */
export async function rapida(itens, i = 0, { abrir } = {}) {
  if (!itens.length) return;
  await usarCss('sob-demanda/rapida');
  usarCss('sob-demanda/icones-grandes');
  const titulo = el('strong', { class: 'rq-nome' }), palco = el('div', { class: 'rq-palco' });
  let vez = 0, soltar = null;
  const limpar = () => { palco.querySelectorAll('video, audio').forEach((m) => { m.pause(); m.removeAttribute('src'); m.load(); }); soltar?.(); soltar = null; palco.replaceChildren(); };
  const fechar = () => { vez++; limpar(); fecharModal(veu); };
  const mostrar = async () => {
    const it = itens[i], eu = ++vez, c = fileCategory(it);
    limpar(); titulo.textContent = it.name;
    const por = (n) => { if (eu === vez) palco.replaceChildren(n); };
    const ficha = (nota) => el('div', { class: 'rq-ficha' }, iconeGrande(it, el), el('span', { text: fileTypeLabel(it) + (it.is_dir ? '' : ` · ${fmtBytes(it.size)}`) }), nota ? el('span', { class: 'muted', text: nota }) : null);
    por(ficha());
    try {
      if (c === 'imagem') { const g = el('img', { alt: it.name, src: await arquivoSrc(it.path), onload: () => por(g), onerror: () => por(ficha('Esta imagem não abre aqui.')) }); }
      else if (c === 'video' || c === 'audio') {
        const r = await invoke('tl_asset', { path: it.path });
        por(el(c, { controls: true, autoplay: true, src: midiaSrc(typeof r === 'string' ? r : it.path), onerror: () => por(ficha('Abra no Taliesin para reproduzir.')) }));
      } else if (it.is_dir) {
        const l = await invoke('fs_list', { path: it.path, showHidden: false });
        por(el('div', { class: 'rq-pasta' }, ...(l.length ? l.slice(0, 200).map((x) => el('div', { text: x.name + (x.is_dir ? '/' : '') })) : [el('div', { class: 'muted', text: 'Pasta vazia' })])));
      } else { const t = await textoDe(it, 200000); if (t != null) por(el('pre', { text: t.slice(0, 200000) || 'Arquivo vazio' })); }
    } catch (e) { por(ficha(errMsg(e))); }
  };
  const passar = (d) => { if (itens.length > 1) { i = (i + d + itens.length) % itens.length; mostrar(); } };
  const veu = el('div', { class: 'veu rq-veu', onclick: (e) => { if (e.target === veu) fechar(); } },
    el('div', { class: 'rq-caixa', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Visualização rápida' },
      el('div', { class: 'rq-barra' }, el('button', { class: 'btn', text: 'Fechar', onclick: fechar }), titulo,
        abrir ? el('button', { class: 'btn primary', text: 'Abrir', onclick: () => { const it = itens[i]; fechar(); abrir(it); } }) : null), palco));
  veu.addEventListener('keydown', (e) => {
    if (e.key === ' ' && !e.target.closest('video, audio')) { e.preventDefault(); e.stopPropagation(); fechar(); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { if (itens.length > 1) { e.preventDefault(); passar(1); } }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { if (itens.length > 1) { e.preventDefault(); passar(-1); } }
  });
  abrirModal(veu, { aoEsc: fechar });
  mostrar();
}
