// Mesa (decisão #220): os arquivos da pasta Mesa da conta no fundo da tela, com as funções de qualquer sistema — criar
// pastas, arrastar, organizar, renomear no lugar, copiar e colar, visualização rápida, Lixeira com desfazer e atalhos de
// apps. Carregada depois que a Dock aparece; sem timer: o disco avisa quando algo muda (mesa_vigiar).
import { invoke, listen } from '../api.js';
import { el, clear, toast, errMsg, usarCss } from '../util.js';
import { APPS, iconSvg } from '../windows/registry.js';
import * as wm from '../windows/wm.js';
import { popMenu } from './menu.js';
import { DRAG_TYPE } from '../dock/dock.js';
import { TILE_COLORS, TILE_FALLBACK } from '../dock/dock-core.js';
import { fileCategory, fileTypeLabel, iconeGrande } from '../files/icons.js';
import * as A from '../files/arquivos.js';
import * as E from '../files/entregar.js';
import * as M from './mesa-core.js';
import { imagemDaMesa, tintaEm } from './tinta.js';

const MAC = /Mac/i.test(navigator.platform);
const fundo = document.getElementById('desktop');
let prefs = M.lerPrefs(null), pasta = '', erro = '', itens = [], pos = new Map(), sel = new Set(), ancora = null, foco = null;
let no = null, editando = null, pendente = false, esperando = null, medida = { cols: 1, lins: 1, W: 0, H: 0, x: 0, y: 0 };

const gravar = () => { try { localStorage.setItem(M.CHAVE, JSON.stringify(prefs)); } catch { /* sem armazenamento */ } document.dispatchEvent(new CustomEvent('exc-mesa')); };
export const preferencias = () => prefs;
export function preferir(patch) { prefs = { ...prefs, ...patch }; gravar(); pintar(); }

const deChave = (k) => itens.find((i) => i.k === k);
const escolhidos = () => M.leitura(pos).filter((k) => sel.has(k)).map(deChave).filter(Boolean);
const arquivos = (l = escolhidos()) => l.filter((i) => !i.app);
const nomes = () => itens.filter((i) => !i.app).map((i) => i.name);

// ---------- dados
async function carregar() {
  // não troca os ícones debaixo do ponteiro nem apaga o nome que está sendo digitado
  if (editando || A.arrastando()?.origem === 'mesa') { pendente = true; return; }
  pendente = false;
  const lugar = (await invoke('fs_places').catch(() => [])).find((p) => p.id === 'mesa');
  pasta = lugar?.path || ''; erro = '';
  let l = [];
  if (pasta && lugar.exists !== false) { try { l = await invoke('fs_list', { path: pasta, showHidden: false }); } catch (e) { erro = errMsg(e); } }
  itens = [
    ...prefs.apps.filter((id) => APPS[id]).map((id) => ({ k: 'app:' + id, app: id, nome: APPS[id].title, name: APPS[id].title })),
    ...l.map((e) => ({ ...e, k: e.name, nome: e.name, tipo: fileTypeLabel(e) })),
  ];
  if (esperando) { const n = esperando; esperando = null; for (const { nome, p } of n) if (p && deChave(nome)) prefs.pos[nome] = p; }
  // o que saiu da pasta deixa de ocupar lugar (só quando a leitura deu certo)
  if (!erro) for (const k of Object.keys(prefs.pos)) if (!deChave(k)) delete prefs.pos[k];
  sel = new Set([...sel].filter(deChave));
  pintar();
}

// ---------- desenho
function medir() {
  const t = M.TAMANHOS[prefs.tamanho], topo = document.getElementById('menubar')?.offsetHeight || 28, f = 8;
  const d = document.getElementById('dock'), r = d?.getBoundingClientRect(), b = document.body.classList, oculta = b.contains('dock-auto');
  const lado = b.contains('dock-left') ? 'e' : b.contains('dock-right') ? 'd' : 'b', vao = oculta || !r ? 0 : (lado === 'b' ? r.height : r.width) + 14;
  const x = f + (lado === 'e' ? vao : 0), y = topo + f, W = innerWidth - x - f - (lado === 'd' ? vao : 0), H = innerHeight - y - f - (lado === 'b' ? vao : 0);
  medida = { ...M.medidas(W, H, t), W, H, x, y, t };
}
// a Mesa ocupa a tela toda (a seleção em área começa em qualquer ponto); os ícones ficam fora da faixa do topo e da Dock
const tela = (p) => ({ x: medida.x + medida.W - (p.c + 1) * medida.t.w, y: medida.y + p.l * medida.t.h });

function pintar() {
  if (!no) return;
  no.hidden = !prefs.mostrar;
  medir();
  no.dataset.tamanho = prefs.tamanho;
  const { cols, lins } = medida;
  // com mais itens do que cabem, a última célula leva ao resto em vez de esconder arquivos sem avisar
  const cabe = cols * lins, ordem = prefs.ordem ? M.ordenar(itens, prefs.ordem) : itens, mais = ordem.length > cabe;
  const visiveis = (mais ? ordem.slice(0, cabe - 1) : ordem).map((i) => i.k);
  pos = M.dispor(visiveis, prefs.ordem ? {} : prefs.pos, cols, lins).pos;
  if (mais) { // a célula do "mais" é a última; quem estiver nela troca com a que sobrou livre
    const livre = M.celulaLivre(new Set([...pos.values()].map((p) => `${Math.round(p.c)},${Math.round(p.l)}`)), cols, lins);
    const dono = [...pos].find(([, p]) => Math.round(p.c) === cols - 1 && Math.round(p.l) === lins - 1);
    if (dono && livre) pos.set(dono[0], livre);
  }
  // posição da primeira aparição fica salva: um arquivo novo não faz os outros mudarem de lugar
  if (!prefs.ordem && !mais) { let novo = false; for (const [k, p] of pos) if (!prefs.pos[k]) { prefs.pos[k] = p; novo = true; } if (novo) gravar(); }
  if (!pos.has(foco)) foco = null;
  const seq = M.leitura(pos);
  clear(no).append(...seq.map((k) => icone(deChave(k), k === (foco || seq[0]))));
  if (mais) no.append(colocar(el('button', { class: 'ms-it ms-mais', type: 'button', onclick: abrirPasta }, el('b', { text: `+${itens.length - cabe + 1}` }), el('span', { class: 'ms-nome', text: 'Ver no Acervo' })), { c: cols - 1, l: lins - 1 }));
  if (erro) no.append(el('div', { class: 'ms-erro', role: 'status' }, el('strong', { text: 'O Excalibur não conseguiu ler a pasta Mesa.' }),
    el('span', { text: MAC ? 'Libere em Ajustes do Sistema › Privacidade e Segurança › Arquivos e Pastas › Excalibur › Pasta Mesa.' : erro }),
    el('button', { class: 'btn', text: 'Tentar de novo', onclick: carregar })));
  minis(); tintas();
}

/** Nome escuro ou branco conforme a imagem atrás dele; em cor lisa e pontos quem decide é o CSS. */
async function tintas() {
  const im = await imagemDaMesa();
  if (!no) return;
  for (const n of no.querySelectorAll('.ms-it')) {
    const r = im && n.querySelector('.ms-nome')?.getBoundingClientRect();
    if (r?.width) n.dataset.tinta = tintaEm(im, r); else delete n.dataset.tinta;
  }
}

function colocar(n, p) { const t = tela(p); Object.assign(n.style, { left: t.x + 'px', top: t.y + 'px', width: medida.t.w + 'px', height: medida.t.h + 'px' }); return n; }

function icone(i, tab) {
  let cara;
  if (i.app) { cara = el('span', { class: 'ms-app', 'aria-hidden': 'true' }); cara.innerHTML = iconSvg(i.app); /* SVG estático do registro */ cara.style.setProperty('--tile', TILE_COLORS[i.app] || TILE_FALLBACK); } else cara = iconeGrande(i, el);
  const n = el('div', { class: 'ms-it' + (sel.has(i.k) ? ' on' : '') + (A.naArea()?.op === 'mover' && A.naArea().itens.some((x) => x.path === i.path) ? ' cortado' : ''), role: 'option', id: 'ms-' + [...i.k].map((c) => c.codePointAt(0).toString(36)).join('-'),
    tabindex: tab ? '0' : '-1', 'aria-selected': String(sel.has(i.k)), 'aria-label': i.app ? `${i.nome}, app` : `${i.nome}, ${i.tipo}`, draggable: 'true', title: i.nome, 'data-k': i.k }, cara, el('span', { class: 'ms-nome', text: i.nome }));
  return colocar(n, pos.get(i.k));
}
const noDe = (k) => [...no.children].find((n) => n.dataset.k === k);

function minis() {
  for (const i of itens) {
    if (i.app || fileCategory(i) !== 'imagem') continue;
    A.miniatura(i).then((c) => {
      const cara = c && noDe(i.k)?.querySelector('.ig');
      if (!cara) return;
      const m = document.createElement('canvas'); m.width = c.width; m.height = c.height; m.getContext('2d').drawImage(c, 0, 0);
      cara.classList.add('com-mini'); cara.replaceChildren(m);
    });
  }
}

/** Atualiza só as marcas da seleção: redesenhar tudo perderia o clique duplo e o foco. */
function marcar(focar = false) {
  for (const n of no.querySelectorAll('.ms-it[data-k]')) {
    const on = sel.has(n.dataset.k);
    n.classList.toggle('on', on); n.setAttribute('aria-selected', String(on));
    if (foco) n.tabIndex = n.dataset.k === foco ? 0 : -1;
  }
  if (focar) (foco ? noDe(foco) : no)?.focus({ preventScroll: true });
}
const escolher = (ks, focar = true) => { sel = new Set(ks); foco = ks.at(-1) ?? foco; ancora = foco; marcar(focar); };

// ---------- ações
function abrir(i) {
  if (i.app) return wm.open(i.app);
  if (i.is_dir) return wm.open('files', { payload: { path: i.path } });
  if (/\.zip$/i.test(i.name)) return A.extrair(i);
  wm.ctxBase.openFile(i.path);
}
const abrirPasta = () => pasta && wm.open('files', { payload: { path: pasta } });

async function garantirPasta() {
  if (!pasta) throw new Error('A pasta Mesa não foi encontrada.');
  await invoke('fs_mkdir', { parent: A.pai(pasta), name: A.nomeDe(pasta) }).then(() => invoke('mesa_vigiar', { on: true })).catch(() => {}); // já existe: segue
}
/** Cria a pasta (ou o texto) na Mesa, no ponto clicado, com o nome já aberto para edição. */
export async function novaPasta(p = null) {
  try { await garantirPasta(); const n = M.nomeLivre(nomes(), 'Nova pasta'); await criado(n, p, () => A.criarPasta(pasta, n)); } catch (e) { toast(errMsg(e), true); }
}
async function novoTexto(p = null) {
  try { await garantirPasta(); const n = M.nomeLivre(nomes(), 'Novo texto', '.md'); await criado(n, p, () => A.criarTexto(pasta, n)); } catch (e) { toast(errMsg(e), true); }
}
async function criado(n, p, fazer) {
  esperando = [{ nome: n, p }];
  await fazer(); await carregar();
  if (!prefs.mostrar) { preferir({ mostrar: true }); }
  if (deChave(n)) { escolher([n]); renomear(n); }
}

function renomear(k) {
  const i = deChave(k), n = noDe(k), rot = n?.querySelector('.ms-nome');
  if (!i || i.app || !rot || editando) return;
  const campo = el('textarea', { class: 'ms-campo', rows: '1', spellcheck: 'false', 'aria-label': `Novo nome de ${i.nome}` });
  campo.value = i.name; editando = k; n.draggable = false; n.removeAttribute('title');
  rot.replaceWith(campo);
  const alt = () => { campo.style.height = 'auto'; campo.style.height = campo.scrollHeight + 'px'; };
  let fim = false;
  const sair = async (salvar) => {
    if (fim) return;
    const novo = campo.value.replace(/\s*\n\s*/g, ' ').trim();
    if (salvar && novo !== i.name) {
      const ruim = M.nomeRuim(novo);
      if (ruim) { toast(ruim, true); campo.focus(); return; }
      fim = true;
      try {
        const p = prefs.pos[k];
        await A.renomear(i, novo); // emite exc-arquivos, que espera por `editando`
        if (p) { prefs.pos[novo] = p; delete prefs.pos[k]; gravar(); }
        sel = new Set([novo]); foco = ancora = novo;
      } catch (e) { toast(errMsg(e), true); }
    }
    fim = true; editando = null;
    await carregar(); marcar(no.contains(document.activeElement) || document.activeElement === document.body);
  };
  campo.addEventListener('input', alt);
  campo.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); sair(true); } else if (e.key === 'Escape') { e.preventDefault(); sair(false); }
  });
  for (const ev of ['pointerdown', 'dblclick', 'contextmenu']) campo.addEventListener(ev, (e) => e.stopPropagation());
  campo.addEventListener('blur', () => sair(true));
  campo.focus(); campo.setSelectionRange(0, M.fimDoNome(i.name, i.is_dir)); alt();
}

async function apagar() {
  const l = escolhidos(), apps = l.filter((i) => i.app).map((i) => i.app), arq = arquivos(l);
  if (apps.length) { prefs.apps = prefs.apps.filter((a) => !apps.includes(a)); gravar(); if (!arq.length) return carregar(); }
  await A.paraLixeira(arq);
}
/** Põe ou tira o atalho de um app (Merlim, Dock e menu da Mesa). */
export function alternarApp(id, p = null) {
  const ja = prefs.apps.includes(id);
  prefs.apps = ja ? prefs.apps.filter((a) => a !== id) : [...prefs.apps, id];
  if (ja) delete prefs.pos['app:' + id]; else if (p) esperando = [{ nome: 'app:' + id, p }];
  if (!ja) prefs.mostrar = true;
  gravar(); toast(ja ? `${APPS[id].title} saiu da Mesa.` : `${APPS[id].title} está na Mesa.`);
  return carregar();
}
export const temApp = (id) => prefs.apps.includes(id);

const duplicar = () => A.copiar(arquivos(), pasta);
const info = () => { const i = arquivos()[0]; if (i) A.informacoes(i); };
const rapida = () => { const l = arquivos(); if (l.length) A.rapida(l, 0, { abrir }); };
async function enviar() {
  const i = arquivos()[0];
  if (!i) return;
  const { share } = await import('../share.js');
  share({ from: 'mesa', title: i.name, path: i.path, text: await A.textoDe(i).catch(() => null) });
}
export async function colar(p = null) {
  try {
    await garantirPasta();
    const l = A.naArea(), novos = await A.colar(pasta);
    if (p && l) esperando = novos.map((n, i) => ({ nome: A.nomeDe(n), p: i ? null : p }));
    await carregar(); if (novos.length) escolher(novos.map(A.nomeDe));
  } catch (e) { toast(errMsg(e), true); }
}

let minimizadas = [];
/** Mostra a Mesa; de novo, traz as janelas de volta. */
export function mostrarMesa() {
  const aqui = wm.espacos().atual, vis = wm.list().filter((w) => w.state !== 'min' && w.espaco === aqui).sort((a, b) => a.z - b.z);
  if (vis.length) { minimizadas = vis.map((w) => w.id); vis.forEach((w) => wm.minimize(w.id)); no?.focus({ preventScroll: true }); return; }
  const l = minimizadas.filter((id) => wm.get(id)?.state === 'min'); minimizadas = [];
  l.forEach((id) => wm.restore(id)); if (l.length) wm.focus(l.at(-1));
}

// ---------- menus
const atalho = (m, o) => (MAC ? m : o);
function menuItem(i) {
  const l = escolhidos(), arq = arquivos(l), um = l.length === 1, varios = l.length > 1;
  if (um && i.app) return [{ label: 'Abrir', action: () => abrir(i) }, 'sep', { label: 'Tirar da Mesa', action: () => alternarApp(i.app) }];
  const zip = um && /\.zip$/i.test(i.name);
  return [
    { label: zip ? 'Extrair' : 'Abrir', kbd: atalho('⌘↓', 'Enter'), action: () => l.forEach(abrir) },
    ...(arq.length === l.length ? E.menusDeApps(arq) : []),
    { label: 'Visualização rápida', kbd: 'Espaço', disabled: !arq.length, action: rapida },
    ...(um ? [{ label: 'Enviar para…', action: enviar }] : []),
    'sep',
    { label: 'Obter informações', kbd: '⌘I', disabled: !um, action: info },
    { label: 'Renomear', kbd: atalho('↩', 'F2'), disabled: !um, action: () => renomear(i.k) },
    { label: 'Duplicar', kbd: '⌘D', disabled: !arq.length, action: duplicar },
    { label: varios ? `Compactar ${arq.length} itens` : 'Compactar', disabled: !arq.length, action: () => A.compactar(arq) },
    { label: 'Nova pasta com a seleção', disabled: !arq.length, action: pastaCom },
    'sep',
    { label: 'Copiar', kbd: '⌘C', disabled: !arq.length, action: () => A.porNaArea('copiar', arq) },
    { label: 'Recortar', kbd: '⌘X', disabled: !arq.length, action: () => A.porNaArea('mover', arq) },
    ...(um && i.is_dir ? [{ label: 'Colar dentro da pasta', disabled: !A.naArea(), action: () => A.colar(i.path) }] : []),
    { label: 'Copiar o caminho', disabled: !arq.length, action: () => navigator.clipboard.writeText(arq.map((x) => x.path).join('\n')).then(() => toast('Caminho copiado.'), () => toast('Não foi possível copiar.', true)) },
    'sep',
    { label: 'Mover para a Lixeira…', kbd: atalho('⌘⌫', 'Delete'), action: apagar },
  ];
}
async function pastaCom() {
  const l = arquivos();
  try { const n = M.nomeLivre(nomes(), 'Nova pasta'), p = pos.get(l[0].k); await criadoCom(n, p && { ...p }, l); } catch (e) { toast(errMsg(e), true); }
}
async function criadoCom(n, p, l) {
  const dir = await A.criarPasta(pasta, n); await A.mover(l, dir);
  esperando = [{ nome: n, p }]; await carregar(); escolher([n]); renomear(n);
}

/** Itens do menu do fundo; `p` é a célula clicada. Usado também por context.js enquanto a Mesa está oculta. */
export function menuFundo(p = null) {
  const marcada = (c) => ({ checked: c });
  return [
    { label: 'Nova pasta', kbd: atalho('⇧⌘N', 'Ctrl+Shift+N'), disabled: !pasta || !!erro, action: () => novaPasta(p) },
    { label: 'Novo arquivo de texto', disabled: !pasta || !!erro, action: () => novoTexto(p) },
    { label: A.naArea() ? `Colar ${A.contar(A.naArea().itens)}` : 'Colar', kbd: '⌘V', disabled: !A.naArea() || !pasta, action: () => colar(p) },
    { label: A.desfazivel() ? `Desfazer ${A.desfazivel()}` : 'Desfazer', kbd: '⌘Z', disabled: !A.desfazivel(), action: A.desfazer },
    'sep',
    { label: 'Organizar por', items: M.ORDENS.map(([id, t]) => ({ label: t, ...marcada(prefs.ordem === id), action: () => organizar(id) })) },
    { label: 'Tamanho dos ícones', items: [['pequeno', 'Pequeno'], ['medio', 'Médio'], ['grande', 'Grande']].map(([id, t]) => ({ label: t, ...marcada(prefs.tamanho === id), action: () => preferir({ tamanho: id }) })) },
    { label: 'Alinhar à grade', ...marcada(prefs.grade), action: () => preferir({ grade: !prefs.grade, ...(prefs.grade ? {} : { pos: { ...prefs.pos, ...M.arrumar(pos, medida.cols, medida.lins) } }) }) },
    { label: 'Mostrar itens na Mesa', ...marcada(prefs.mostrar), action: () => preferir({ mostrar: !prefs.mostrar }) },
    { label: 'Pôr um app na Mesa', items: () => Object.entries(APPS).sort((a, b) => a[1].title.localeCompare(b[1].title, 'pt-BR')).map(([id, a]) => ({ label: a.title, ...marcada(temApp(id)), action: () => alternarApp(id, temApp(id) ? null : p) })) },
    'sep',
    { label: 'Abrir a pasta no Acervo', disabled: !pasta, action: abrirPasta },
  ];
}
function organizar(id) {
  // ao voltar para "Livre", a ordem que estava na tela vira o ponto de partida
  if (!id && prefs.ordem) prefs.pos = { ...prefs.pos, ...Object.fromEntries(pos) };
  preferir({ ordem: id });
}

// ---------- ponteiro
const celula = (x, y) => { // célula sob o ponto da tela
  return { c: Math.max(0, Math.min(medida.cols - 1, Math.floor((medida.x + medida.W - x) / medida.t.w))), l: Math.max(0, Math.min(medida.lins - 1, Math.floor((y - medida.y) / medida.t.h))) };
};
const itemEm = (e) => { const k = e.target.closest?.('.ms-it[data-k]')?.dataset.k; return k == null ? null : deChave(k); };

function aoBaixar(e) {
  if (e.button !== 0 || e.target.closest('button, textarea')) return;
  wm.desfocar();
  const i = itemEm(e), somar = e.metaKey || (!MAC && e.ctrlKey);
  if (i) {
    // num item já escolhido, sem modificador, a troca espera o soltar: senão arrastar vários desfaria a seleção
    if (sel.has(i.k) && !somar && !e.shiftKey) { foco = i.k; marcar(true); return; }
    sel = M.selecionar(sel, i.k, M.leitura(pos), ancora, { somar, estender: e.shiftKey });
    foco = i.k; if (!e.shiftKey) ancora = i.k;
    marcar(true); return;
  }
  // seleção em área
  const base = somar || e.shiftKey ? new Set(sel) : new Set(), x0 = e.clientX, y0 = e.clientY;
  sel = new Set(base); marcar(); no.focus({ preventScroll: true });
  const laco = el('div', { class: 'ms-laco' });
  const mexe = (ev) => {
    const x = Math.min(x0, ev.clientX), y = Math.min(y0, ev.clientY), w = Math.abs(ev.clientX - x0), h = Math.abs(ev.clientY - y0);
    if (!laco.isConnected) { if (w + h < 6) return; no.append(laco); }
    Object.assign(laco.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
    sel = new Set(base);
    for (const n of no.querySelectorAll('.ms-it[data-k]')) { const r = n.getBoundingClientRect(); if (M.cruza({ x, y, w, h }, { x: r.left + 10, y: r.top + 4, w: r.width - 20, h: r.height - 12 })) sel.add(n.dataset.k); }
    marcar();
  };
  const fim = () => { laco.remove(); removeEventListener('pointermove', mexe); removeEventListener('pointerup', fim); removeEventListener('pointercancel', fim); };
  addEventListener('pointermove', mexe); addEventListener('pointerup', fim); addEventListener('pointercancel', fim);
}
function aoClicar(e) {
  const i = itemEm(e);
  if (i && !e.metaKey && !e.ctrlKey && !e.shiftKey && sel.size > 1) { sel = new Set([i.k]); ancora = i.k; marcar(); }
}

let pega = null; // ponto em que o arraste começou
function aoArrastar(e) {
  const i = itemEm(e);
  if (!i || editando) return e.preventDefault();
  if (!sel.has(i.k)) escolher([i.k]);
  const l = escolhidos();
  pega = { x: e.clientX, y: e.clientY };
  A.iniciarArraste(e, arquivos(l), 'mesa');
  if (l.length === 1 && i.app) { e.dataTransfer.setData(DRAG_TYPE, i.app); e.dataTransfer.setData('text/plain', i.nome); } // atalho de app: também fixa na Dock
  if (l.length > 1) { // imagem do arraste: a quantidade, como no Finder
    const g = el('div', { class: 'ms-fantasma' }, el('b', { text: String(l.length) }), el('span', { text: 'itens' }));
    document.body.append(g); e.dataTransfer.setDragImage(g, 20, 16); setTimeout(() => g.remove(), 0);
  }
  for (const n of no.querySelectorAll('.ms-it.on')) n.classList.add('arrastado');
}
let alvoPasta = null;
const marcarPasta = (n) => { if (alvoPasta !== n) { alvoPasta?.classList.remove('recebe-arq'); alvoPasta = n; n?.classList.add('recebe-arq'); } };
/** Pasta (ou atalho de app) sob o ponteiro que aceita o que está sendo arrastado. */
function destinoEm(e) {
  const i = itemEm(e), a = A.arrastando();
  if (!i || (a?.origem === 'mesa' && sel.has(i.k))) return null;
  if (i.app) return a && E.podeReceber(i.app, a.itens) ? i : null;
  return i.is_dir && (a?.itens.length || A.deFora(e)) ? i : null;
}
function aoPassar(e) {
  const t = [...e.dataTransfer.types], a = A.arrastando();
  if (!a && !A.deFora(e) && !t.includes(DRAG_TYPE)) return;
  e.preventDefault();
  const d = destinoEm(e); marcarPasta(d ? noDe(d.k) : null);
  e.dataTransfer.dropEffect = a && !e.altKey ? 'move' : 'copy';
}
async function aoSoltar(e) {
  const a = A.arrastando(), externos = A.deFora(e), app = e.dataTransfer.getData(DRAG_TYPE);
  if (!a && !externos && !app) return;
  e.preventDefault(); e.stopPropagation();
  const d = destinoEm(e), p = celula(e.clientX, e.clientY), alt = e.altKey, solto = { x: e.clientX, y: e.clientY };
  // lido agora: depois do primeiro await o navegador esvazia o dataTransfer
  const files = externos ? [...e.dataTransfer.files] : [];
  marcarPasta(null); A.fimArraste();
  try {
    if (externos) {
      if (!files.length) return;
      if (!d) await garantirPasta();
      const r = await A.receber(files, d ? d.path : pasta, d ? [] : itens);
      if (!d && r.length) { esperando = [{ nome: A.nomeDe(r[0]), p }]; await carregar(); escolher(r.map(A.nomeDe)); }
    } else if (!a) { if (APPS[app] && !temApp(app)) await alternarApp(app, p); } else if (d?.app) await E.entregar(d.app, a.itens);
    else if (d) await (alt ? A.copiar : A.mover)(a.itens, d.path);
    else if (a.origem === 'mesa' && !alt) reposicionar(solto);
    else {
      await garantirPasta();
      const r = await (alt ? A.copiar : A.mover)(a.itens, pasta);
      if (r.length) { esperando = [{ nome: A.nomeDe(r[0]), p }]; await carregar(); escolher(r.map(A.nomeDe)); }
    }
  } catch (er) { toast(errMsg(er), true); }
  if (pendente) carregar();
}
function reposicionar(solto) {
  if (!pega) return;
  // arrastar com uma ordem ligada passa para "Livre", partindo do que está na tela
  if (prefs.ordem) { prefs.pos = { ...prefs.pos, ...Object.fromEntries(pos) }; prefs.ordem = ''; }
  Object.assign(prefs.pos, M.mover(pos, [...sel], (pega.x - solto.x) / medida.t.w, (solto.y - pega.y) / medida.t.h, medida.cols, medida.lins, prefs.grade));
  gravar(); pintar(); marcar(true);
}

// ---------- teclado
let digitado = '', quando = 0;
function teclas(e) {
  if (editando || e.target.closest('button')) return;
  const mod = MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey, k = e.key, l = escolhidos(), um = l.length === 1 ? l[0] : null;
  const faz = (fn) => { e.preventDefault(); e.stopPropagation(); fn(); };
  if (mod && !e.altKey) {
    const c = k.toLowerCase();
    if (c === 'n' && e.shiftKey) return faz(() => novaPasta());
    if (e.shiftKey) return undefined;
    if (c === 'a') return faz(() => escolher(M.leitura(pos)));
    if (c === 'c' && arquivos().length) return faz(() => { A.porNaArea('copiar', arquivos()); toast(`${A.contar(arquivos())}: copiado. Cole na Mesa ou numa pasta.`); });
    if (c === 'x' && arquivos().length) return faz(() => A.porNaArea('mover', arquivos()));
    if (c === 'v' && A.naArea()) return faz(() => colar());
    if (c === 'd' && arquivos().length) return faz(duplicar);
    if (c === 'i' && um) return faz(info);
    if (c === 'z' && A.desfazivel()) return faz(A.desfazer);
    if ((c === 'o' || k === 'ArrowDown') && l.length) return faz(() => l.forEach(abrir));
    if (k === 'Backspace' && l.length) return faz(apagar);
    return undefined;
  }
  if (mod || e.ctrlKey || e.altKey || e.metaKey) return undefined;
  if (k.startsWith('Arrow')) return faz(() => {
    const v = foco && sel.size ? M.vizinho(pos, foco, k) : foco || M.leitura(pos)[0];
    if (v == null) return;
    if (e.shiftKey) { sel.add(v); foco = v; marcar(true); } else escolher([v]);
  });
  if (k === 'Enter' && um) return faz(() => (MAC && !um.app ? renomear(um.k) : abrir(um)));
  if (k === 'F2' && um) return faz(() => renomear(um.k));
  if (k === 'Delete' && l.length) return faz(apagar);
  if (k === ' ' && l.length) return faz(rapida);
  if (k === 'Escape') { if (A.naArea()?.op === 'mover') A.porNaArea('mover', []); sel.clear(); marcar(); return undefined; }
  if (k.length === 1) { // digitar o começo do nome escolhe o item
    digitado = e.timeStamp - quando > 900 ? k : digitado + k; quando = e.timeStamp;
    const plano = (s) => s.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{M}/gu, '');
    const a = M.leitura(pos).find((x) => plano(deChave(x).nome).startsWith(plano(digitado)));
    if (a) faz(() => escolher([a]));
  }
  return undefined;
}

// ---------- montagem
export async function iniciar() {
  if (no) return;
  try { prefs = M.lerPrefs(localStorage.getItem(M.CHAVE)); } catch { /* sem armazenamento */ }
  await Promise.all([usarCss('sob-demanda/icones-grandes'), usarCss('sob-demanda/mesa')]);
  no = el('div', { id: 'mesa', role: 'listbox', 'aria-label': 'Mesa', 'aria-multiselectable': 'true', tabindex: '-1', 'data-solta': 'mesa' });
  fundo.append(no);
  E.instalar();
  no.addEventListener('pointerdown', aoBaixar);
  no.addEventListener('click', aoClicar);
  no.addEventListener('dblclick', (e) => { const i = itemEm(e); if (i) abrir(i); });
  no.addEventListener('keydown', teclas);
  no.addEventListener('focusin', (e) => { const k = e.target.dataset?.k; if (k) foco = k; });
  no.addEventListener('contextmenu', (e) => {
    const i = itemEm(e);
    if (!i || editando) return; // no fundo, o menu é o de context.js
    e.preventDefault(); e.stopPropagation();
    wm.desfocar();
    if (!sel.has(i.k)) escolher([i.k]);
    popMenu(e.clientX, e.clientY, menuItem(i));
  });
  no.addEventListener('dragstart', aoArrastar);
  no.addEventListener('dragend', () => { no.querySelectorAll('.arrastado').forEach((n) => n.classList.remove('arrastado')); marcarPasta(null); pega = null; A.fimArraste(); if (pendente) carregar(); });
  no.addEventListener('dragover', aoPassar);
  no.addEventListener('dragleave', (e) => { if (!no.contains(e.relatedTarget)) marcarPasta(null); });
  no.addEventListener('drop', aoSoltar);
  document.addEventListener('exc-arquivos', carregar);
  document.addEventListener('exc-area', () => marcarCortados());
  document.addEventListener('exc-settings', () => requestAnimationFrame(pintar)); // Dock mudou de lado ou de tamanho
  addEventListener('resize', () => { if (!editando) pintar(); });
  listen('mesa-mudou', carregar);
  // a pasta Mesa pode ter trocado entre a do Mac e a da árvore (#238): relê e passa a vigiar a certa
  listen('acesso-mudou', () => { carregar(); invoke('mesa_vigiar', { on: true }).catch(() => {}); });
  await carregar();
  invoke('mesa_vigiar', { on: true }).catch(() => addEventListener('focus', carregar)); // sem observador, relê ao voltar
}
function marcarCortados() {
  const c = A.naArea();
  for (const n of no.querySelectorAll('.ms-it[data-k]')) n.classList.toggle('cortado', c?.op === 'mover' && c.itens.some((x) => x.path === deChave(n.dataset.k)?.path));
}
/** Célula sob o ponto, para o menu do fundo criar a pasta onde a pessoa clicou. */
export const ponto = (x, y) => (no && !no.hidden ? celula(x, y) : null);
/** Estado para o autoteste. */
export const estado = () => ({ pasta, erro, itens: itens.map((i) => i.k), pos: Object.fromEntries(pos), sel: [...sel], medida, editando });
