// Comum aos três editores: atalhos editáveis, espaços de trabalho do usuário e preferências.
import { el, clear, confirmBox } from '../util.js';
import { janela, dialogo, formulario } from './ui.js';
import { achatar } from './shell-core.js';
import { kbdDe } from './commands.js';

const ler = (k, p) => { try { return JSON.parse(localStorage.getItem(k)) ?? p; } catch { return p; } };
const gravar = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// ---------------------------------------------------------------- atalhos
export const chave = (i) => i.id + (i.args ? JSON.stringify(i.args) : '');
/** Põe os atalhos do usuário nos itens de menu e nas ferramentas (o original fica em kbd0/tecla0). */
export function porAtalhos(menus, grupos, mapa) {
  const andar = (l) => { for (const i of l) { if (i === 'sep' || i.dinamico) continue; if (i.items) { andar(i.items); continue; } if (!('kbd0' in i)) i.kbd0 = i.kbd; const m = mapa[chave(i)]; i.kbd = m ?? i.kbd0; i.proprio = m != null; } };
  for (const m of menus) andar(m.items);
  for (const t of grupos.flat()) { if (!t?.id) continue; if (!('tecla0' in t)) t.tecla0 = t.tecla; t.tecla = mapa['t:' + t.id] ?? t.tecla0; }
}
function editarAtalhos(A, id) {
  const { menus: MENUS, grupos: GRUPOS } = A.casca, K = `studio-${id}-atalhos`, mapa = { ...ler(K, {}) }, vistos = new Set();
  let modo = 'menus', sel = null, msg = '';
  const itens = () => (modo === 'menus' ? achatar(MENUS).filter((i) => { const k = chave(i); if (vistos.has(k)) return false; vistos.add(k); return true; }).map((i) => ({ k: chave(i), t: [...i.caminho, i.label].join(' › '), a: () => i.kbd || '' })) : GRUPOS.flat().filter((t) => t?.id).map((t) => ({ k: 't:' + t.id, t: t.nome, a: () => t.tecla || '' })));
  const q = el('input', { class: 'es-busca', placeholder: 'Buscar comando', 'aria-label': 'Buscar comando', oninput: () => pintar() }), li = el('div', { class: 'es-lista', style: 'height:320px' }), nota = el('p', { class: 'muted es-nota' });
  const por = (k, v) => { mapa[k] = v; porAtalhos(MENUS, GRUPOS, mapa); pintar(); };
  const pintar = () => {
    vistos.clear(); clear(li); const p = norm(q.value).split(/\s+/).filter(Boolean);
    for (const x of itens()) { if (!p.every((w) => norm(x.t).includes(w))) continue; li.append(el('div', { class: 'es-li' + (x.k === sel ? ' on' : ''), tabindex: '-1', onclick: () => { sel = x.k; msg = ''; li.focus(); pintar(); } }, el('span', { class: 'nm', text: x.t }), el('span', { class: 'muted', text: x.k === sel && !x.a() ? 'pressione as teclas' : x.a() }))); }
    nota.textContent = msg || (sel ? 'Pressione o novo atalho. Delete tira o atalho.' : 'Escolha um comando na lista.');
  };
  const antes = ler(K, {}), fechar = (ok) => { removeEventListener('keydown', tecla, true); if (ok) gravar(K, mapa); else porAtalhos(MENUS, GRUPOS, antes); j.fechar(); A.casca.reatalhos(); A.casca.focar(); };
  const tecla = (e) => {
    if (e.target === q && e.key !== 'Escape') return; e.preventDefault(); e.stopImmediatePropagation();
    if (e.key === 'Escape') return fechar(false); if (!sel) return; if (/^(Backspace|Delete)$/.test(e.key) && !e.metaKey && !e.altKey && !e.ctrlKey) { msg = ''; return por(sel, ''); }
    const k = kbdDe(e); if (!k) return; const ferr = sel.startsWith('t:'), ok = ferr ? /^⇧?[A-Z]$/.test(k) : /^F\d/.test(k) || /[⌃⌘]/.test(k) || /^[⌥⇧]+F\d/.test(k);
    if (!ok) { msg = ferr ? 'Ferramentas usam uma letra, com ou sem ⇧.' : 'Use ⌘, ⌃ ou uma tecla F.'; return pintar(); }
    if (['⌘Q', '⌘⇥', '⌘H'].includes(k)) { msg = `${k} é do sistema.`; return pintar(); }
    msg = ''; if (!ferr) { vistos.clear(); const u = itens().find((x) => x.k !== sel && x.a().split(' / ').includes(k)); if (u) { msg = `${k} era de “${u.t}”, que ficou sem atalho.`; mapa[u.k] = ''; } } por(sel, k);
  };
  li.tabIndex = -1; const aba = (m, r) => el('button', { class: 'btn', text: r, onclick: () => { modo = m; sel = null; msg = ''; pintar(); } });
  const j = janela(A.host, 'Atalhos de teclado', el('div', {}, el('div', { class: 'row', style: 'gap:6px;margin-bottom:6px' }, aba('menus', 'Menus'), aba('ferr', 'Ferramentas'), q), li, nota), { larg: 520, botoes: [el('button', { class: 'btn', text: 'Restaurar padrão', onclick: () => { for (const k of Object.keys(mapa)) delete mapa[k]; porAtalhos(MENUS, GRUPOS, mapa); msg = 'Atalhos originais de volta.'; pintar(); } }), el('span', { class: 'grow' }), el('button', { class: 'btn', text: 'Cancelar', onclick: () => fechar(false) }), el('button', { class: 'btn primary', text: 'OK', onclick: () => fechar(true) })] });
  addEventListener('keydown', tecla, true); pintar(); q.focus();
}

export const atalhosDe = (id) => ler(`studio-${id}-atalhos`, {});

// ---------------------------------------------------------------- espaços de trabalho
const espacos = (id) => ler(`studio-${id}-espacos`, {});
async function novoEspaco(A, id) { const v = await dialogo(A.host, { titulo: 'Novo espaço de trabalho', ok: 'Salvar', campos: [{ k: 'n', tipo: 'texto', rotulo: 'Nome', padrao: 'Meu espaço' }, { tipo: 'nota', rotulo: 'Guarda os painéis abertos e a posição deles.' }] }); if (!v?.n.trim()) return; gravar(`studio-${id}-espacos`, { ...espacos(id), [v.n.trim()]: A.casca.layout() }); A.espaco = 'u:' + v.n.trim(); }
async function tirarEspaco(A, id) { const l = espacos(id), v = await dialogo(A.host, { titulo: 'Excluir espaço de trabalho', ok: 'Excluir', campos: [{ k: 'n', tipo: 'lista', rotulo: 'Espaço', opcoes: Object.keys(l) }] }); if (!v || !(await confirmBox(`Excluir o espaço “${v.n}”?`, { ok: 'Excluir', danger: true }))) return; delete l[v.n]; gravar(`studio-${id}-espacos`, l); if (A.espaco === 'u:' + v.n) A.espaco = null; }
export const itensEspacos = (id) => (A) => { const n = Object.keys(espacos(id)); return n.length ? ['sep', ...n.map((x) => ({ label: x, checked: A.espaco === 'u:' + x, action: () => { A.espaco = 'u:' + x; A.casca.layout(espacos(id)[x]); A.casca.atualizar(); } }))] : []; };

// ---------------------------------------------------------------- preferências
export const PREF = { fundo: 'tema', recolher: true, zoomRoda: false, shiftFerr: true, historico: 0, guia: '#15c7ff', gradeCor: '#808080', gradeEsp: 64, gradeSub: 4, unidade: 'px', xTam: 8, xA: '#ffffff', xB: '#d4d4d4', cursor: 'tamanho', cruz: false, expFmt: 'png', expQual: 92, caber: true, aspas: true, recentes: 12, idioma: 'pt_BR', ignMai: true, ignNum: true, dinamica: false, auto: false, trocas: 'qeu = que\nnao = não\nvoce = você\ntambem = também', corNota: '#f7a51c' };
export const lerPrefs = (id) => ({ ...PREF, ...ler(`studio-${id}-prefs`, {}) });
export const guardarPrefs = (id, p) => gravar(`studio-${id}-prefs`, Object.fromEntries(Object.entries(p).filter(([k, v]) => v !== PREF[k])));
const FUNDOS = { claro: '#d9d9d9', medio: '#7a7a7a', escuro: '#333333', preto: '#000000' };
export function aplicarPrefs(A) {
  const p = A.pref, P = A.casca.palco; P.style.background = FUNDOS[p.fundo] || ''; A.palco.zoomRoda = p.zoomRoda; A.palco.corGuia = p.guia; A.xadrez = null; for (const s of A.docs) if (p.historico) s.hist.max = p.historico; A.palco.pedir(); A.cursor?.();
}
const C = (k, rotulo, x = {}) => ({ k, tipo: 'caixa', rotulo, ...x }), N = (k, rotulo, min, max, x = {}) => ({ k, tipo: 'num', rotulo, min, max, ...x }), L = (k, rotulo, opcoes) => ({ k, tipo: 'lista', rotulo, opcoes }), COR = (k, rotulo) => ({ k, tipo: 'cor', rotulo });
export const SECOES = {
  interface: ['Interface', [L('fundo', 'Fundo da área de trabalho', [['tema', 'Do tema'], ['claro', 'Cinza-claro'], ['medio', 'Cinza médio'], ['escuro', 'Cinza-escuro'], ['preto', 'Preto']])]],
  espaco: ['Espaço de trabalho', [C('recolher', 'Recolher painéis em ícone ao clicar fora')]],
  ferramentas: ['Ferramentas', [C('shiftFerr', 'Usar ⇧ para alternar ferramentas do mesmo grupo'), C('zoomRoda', 'Zoom com a roda do mouse')]],
  arquivos: ['Manipulação de arquivos', [N('recentes', 'Arquivos na lista de recentes', 0, 30)]],
  exportacao: ['Exportação rápida', [L('expFmt', 'Formato', [['png', 'PNG'], ['jpg', 'JPEG'], ['webp', 'WebP']]), N('expQual', 'Qualidade', 1, 100, { sufixo: '%', se: (x) => x.expFmt !== 'png' })]],
  desempenho: ['Desempenho', [N('historico', 'Estados do histórico', 0, 1000), { tipo: 'nota', rotulo: '0 usa o padrão do editor. Cada estado ocupa memória.' }]],
  cursores: ['Cursores', [L('cursor', 'Cursores de pintura', [['tamanho', 'Tamanho do pincel'], ['preciso', 'Preciso (cruz)']]), C('cruz', 'Mostrar cruz no centro do pincel', { se: (x) => x.cursor === 'tamanho' })]],
  transparencia: ['Transparência', [L('xTam', 'Tamanho da grade', [[4, 'Pequeno'], [8, 'Médio'], [16, 'Grande']]), COR('xA', 'Cor 1'), COR('xB', 'Cor 2')]],
  unidades: ['Unidades e réguas', [L('unidade', 'Réguas', [['px', 'Pixels'], ['cm', 'Centímetros'], ['mm', 'Milímetros'], ['pol', 'Polegadas'], ['pt', 'Pontos']])]],
  guias: ['Guias e grade', [COR('guia', 'Cor das guias'), COR('gradeCor', 'Cor da grade'), N('gradeEsp', 'Linha a cada', 2, 5000, { sufixo: 'px' }), N('gradeSub', 'Subdivisões', 1, 20)]],
  guiasV: ['Guias e grade', [COR('guia', 'Cor das guias'), COR('gradeCor', 'Cor da grade')]],
  geral: ['Geral', [C('caber', 'Reduzir a imagem colocada para caber no documento')]],
  texto: ['Texto', [C('aspas', 'Usar aspas tipográficas')]],
  dicionario: ['Dicionário', [{ k: 'idioma', tipo: 'lista', rotulo: 'Idioma', opcoes: [['pt_BR', 'Português (Brasil)'], ['pt_PT', 'Português (Portugal)'], ['en', 'Inglês'], ['es', 'Espanhol'], ['fr', 'Francês'], ['de', 'Alemão'], ['it', 'Italiano']] }]],
  ortografia: ['Ortografia', [C('dinamica', 'Ortografia dinâmica: sublinhar palavras desconhecidas'), C('ignMai', 'Ignorar palavras em maiúsculas'), C('ignNum', 'Ignorar palavras com números')]],
  autocorrecao: ['Autocorreção', [C('auto', 'Corrigir ao digitar'), { k: 'trocas', tipo: 'area', rotulo: 'Trocas (errado = certo, uma por linha)' }]],
  notas: ['Notas', [COR('corNota', 'Cor da nota')]],
};
/** Janela de preferências com as seções à esquerda. Salva no OK e aplica na hora. */
export function abrirPrefs(A, { id, secoes }, qual) {
  const v = { ...A.pref }, lado = el('div', { class: 'es-lista', style: 'width:170px;height:280px;flex:none' }), corpo = el('div', { class: 'grow', style: 'min-width:0' }); let s = secoes.includes(qual) ? qual : secoes[0];
  const pintar = () => { clear(lado); clear(corpo); for (const k of secoes) lado.append(el('div', { class: 'es-li' + (k === s ? ' on' : ''), role: 'button', tabindex: '0', onclick: () => { s = k; pintar(); } }, el('span', { class: 'nm', text: SECOES[k][0] }))); corpo.append(formulario(A.host, SECOES[k0()][1], v, () => {}).no); }, k0 = () => s;
  const fim = (ok) => { removeEventListener('keydown', tecla, true); j.fechar(); if (ok) { A.pref = v; guardarPrefs(id, v); aplicarPrefs(A); A.aoPref?.(); } A.casca.focar(); };
  const tecla = (e) => { if (j.veu !== A.host.lastElementChild) return; if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); fim(false); } else if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') { e.preventDefault(); e.stopImmediatePropagation(); e.target.blur?.(); fim(true); } };
  const j = janela(A.host, 'Preferências', el('div', { class: 'row', style: 'gap:14px;align-items:flex-start' }, lado, corpo), { larg: 560, botoes: [el('span', { class: 'grow' }), el('button', { class: 'btn', text: 'Cancelar', onclick: () => fim(false) }), el('button', { class: 'btn primary', text: 'OK', onclick: () => fim(true) })] });
  addEventListener('keydown', tecla, true); pintar();
}

/** Registra os comandos comuns. `ids` diz como cada editor os chama. */
export function instalarComum(X, { id, ids, secoes }) {
  const sempre = (run, x) => ({ on: () => true, run, ...x });
  X[ids.atalhos] = sempre((A) => editarAtalhos(A, id)); X[ids.novo] = sempre((A) => novoEspaco(A, id)); X[ids.excluir] = { on: () => Object.keys(espacos(id)).length > 0, run: (A) => tirarEspaco(A, id) };
  return { prefs: (A, q) => abrirPrefs(A, { id, secoes }, q) };
}

