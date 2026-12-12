// Painéis do Vetor, terceira parte: ações, atributos, vínculos, rastreamento de imagem e varinha mágica.
import { el } from '../../util.js';
import { btnIcone, num, caixa, lista } from '../ui.js';
import { I } from '../icones.js';
import * as C from '../caminho.js';
import * as D from './doc.js';
import { painelAcoes } from '../acoes.js';
import { RAS0, tracar, substituirImagem, exportarAtivos } from './comandos3.js';
import { presetsRastreio } from './comandos5.js';

const S = (A) => (A.s ? D.selecionados(A.d) : []), folhas = (A) => S(A).flatMap((o) => [...D.todos([o])]).filter((o) => !o.filhos), nota = (t) => el('p', { class: 'muted es-nota', text: t });
const pe = (...b) => el('div', { class: 'es-pe' }, ...b);
/** Painel que se refaz quando a chave muda e o foco não está dentro dele. */
const vivo = (chave, f) => (no, A) => { let k = null; return { atualizar() { const q = chave(A); if (q === k || no.contains(document.activeElement)) return; k = q; no.replaceChildren(...f(A, () => { k = null; this.atualizar(); }).filter(Boolean)); } }; };
const chSel = (A) => JSON.stringify([A.i, A.d?.sel, A.ger || 0, A.s?.hist?.i]);

// ---------- atributos: regra de preenchimento, direção do caminho e observação
const atributos = vivo(chSel, (A) => {
  const l = folhas(A), cams = l.filter((o) => o.tipo === 'cam'); if (!l.length) return [nota('Selecione um objeto.')];
  const regra = cams[0]?.regra || 'nonzero', mud = (f, n) => { f(); A.mudou(); A.registrar(n); };
  return [cams.length ? el('div', { class: 'es-linha' }, el('span', { class: 'muted', text: 'Regra' }), btnIcone('<path d="M4 4h16v16H4z"/><path d="M9 9h6v6H9z" fill="currentColor"/>', 'Regra de preenchimento diferente de zero', () => mud(() => cams.forEach((o) => { o.regra = 'nonzero'; }), 'Regra de preenchimento'), { class: regra === 'nonzero' ? 'on' : '' }), btnIcone('<path d="M4 4h16v16H4z"/><path d="M9 9h6v6H9z"/>', 'Regra de preenchimento par-ímpar', () => mud(() => cams.forEach((o) => { o.regra = 'evenodd'; }), 'Regra de preenchimento'), { class: regra === 'evenodd' ? 'on' : '' }), el('span', { class: 'grow' }), btnIcone('<path d="M4 9h13l-3-3M20 15H7l3 3"/>', 'Inverter direção do caminho', () => mud(() => cams.forEach((o) => { o.subs = o.subs.map(C.inverterSub); }), 'Inverter direção'))) : null,
    el('label', { class: 'es-campo', style: 'display:grid;gap:4px' }, el('span', { class: 'muted', text: 'Observação' }), el('textarea', { rows: 3, value: l.length === 1 ? l[0].nota || '' : '', placeholder: l.length > 1 ? 'Vale para todos os selecionados' : '', onchange: (e) => mud(() => l.forEach((o) => { if (e.target.value) o.nota = e.target.value; else delete o.nota; }), 'Observação') }))];
});

// ---------- vínculos: as imagens do documento
const vinculos = vivo((A) => JSON.stringify([A.i, A.d?.sel, A.s?.hist?.i, A.ger || 0]), (A) => {
  if (!A.s) return [nota('Sem documento.')]; const l = [...D.todos(A.d.camadas)].filter((o) => o.tipo === 'img'), s = new Set(A.d.sel), um = l.filter((o) => s.has(o.id));
  const ir = (o) => { A.d.sel = [o.id]; const b = D.caixa(o); A.v.x = b.x + b.w / 2; A.v.y = b.y + b.h / 2; A.mudouSel(); A.palco.pedir(); A.casca.atualizar(); };
  return [el('div', { class: 'es-lista' }, ...(l.length ? l.map((o) => { const t = el('img', { src: o.src, alt: '', style: 'width:28px;height:28px;object-fit:contain;background:var(--bg-2)' }), dim = el('span', { class: 'muted', text: '' }); const i = new Image(); i.onload = () => { const k = Math.hypot(o.m[0], o.m[1]) * o.w; dim.textContent = `${i.naturalWidth}×${i.naturalHeight} px · ${Math.round((i.naturalWidth / (k || 1)) * 72)} ppp`; }; i.src = o.src; return el('div', { class: 'es-li' + (s.has(o.id) ? ' on' : ''), onclick: () => ir(o), title: 'Incorporada no documento' }, t, el('span', { class: 'nm', text: o.nome || 'Imagem' }), dim); }) : [nota('Nenhuma imagem no documento. Use Arquivo › Inserir.')])),
    pe(btnIcone('<path d="M4 12a8 8 0 0 1 14-5l2-2v6h-6l2-2a5 5 0 1 0 1 6"/>', 'Substituir vínculo', async () => { try { if (await substituirImagem(A, um[0])) { A.mudou(); A.registrar('Substituir vínculo'); } } catch (e) { A.erro(e); } }, { disabled: um.length !== 1 || null }), btnIcone('<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>', 'Ir para o vínculo', () => ir(um[0]), { disabled: um.length !== 1 || null }))];
});

// ---------- rastreamento de imagem: ajusta e refaz o rastreamento escolhido
const rastreio = vivo((A) => JSON.stringify([A.i, A.d?.sel, A.s?.hist?.i]), (A, refaz) => {
  const l = S(A), g = l.find((o) => o.rast), im = folhas(A).find((o) => o.tipo === 'img'); if (!g && !im) return [nota('Selecione uma imagem ou um rastreamento.')];
  const v = { ...RAS0, ...(g ? g.rast.v : A.rasV), ...(A.rasProx || {}) }; A.rasProx = null; const P = presetsRastreio(), igual = P.findIndex((x) => ['m', 'n', 't', 'r', 'b'].every((k) => x.v[k] === v[k])), F = (k, rotulo, x) => num({ rotulo, valor: v[k], larg: 56, ...x, on: (q) => { v[k] = q; } });
  const vai = async () => { try { const f = await tracar(A, g ? g.rast.img : im, v); if (!f.length) return A.aviso('Nada para rastrear.'); A.rasV = { ...v }; if (g) { g.filhos = f; g.rast.v = { ...v }; A.mudou(); A.registrar('Rastreamento de imagem'); } else { A.rasV = { ...v }; await A.rodar('imageTrace.make'); } refaz(); } catch (e) { A.erro(e); } };
  return [el('div', { class: 'es-form' }, lista({ rotulo: 'Predefinição', valor: String(igual), opcoes: [['-1', 'Personalizada'], ...P.map((x, i) => [String(i), x.n])], on: (q) => { if (P[+q]) { A.rasProx = { ...P[+q].v }; refaz(); } } }), lista({ rotulo: 'Modo', valor: v.m, opcoes: [['c', 'Cor'], ['g', 'Tons de cinza'], ['p', 'Preto e branco']], on: (q) => { v.m = q; } }), F('n', 'Cores', { min: 2, max: 32 }), F('t', 'Suavidade', { min: 0.2, max: 10, passo: 0.2 }), F('r', 'Manchas', { min: 0, max: 1000, sufixo: 'px' }), caixa({ rotulo: 'Ignorar o branco', valor: v.b, on: (q) => { v.b = q; } })),
    g ? nota(`${g.filhos.length} áreas. Expanda para editar os caminhos um a um.`) : null,
    pe(...(g ? [btnIcone('<path d="M9 14l-5-5 5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>', 'Liberar (volta à imagem)', () => A.rodar('imageTrace.release')), btnIcone('<path d="M4 4h6v6H4zM14 14h6v6h-6zM10 7h4M7 10v4"/>', 'Expandir', () => A.rodar('imageTrace.expand'))] : []), el('button', { class: 'btn', type: 'button', text: g ? 'Refazer' : 'Rastrear', onclick: vai }))];
});

// ---------- varinha mágica: o que conta como parecido
function varinha(no, A) {
  A.varinha = A.varinha || JSON.parse(localStorage.getItem('studio-vetor-varinha') || 'null') || JSON.parse(JSON.stringify(D.VARINHA)); const v = A.varinha, gr = () => localStorage.setItem('studio-vetor-varinha', JSON.stringify(v));
  const L = (k, rotulo, tol, x = {}) => el('div', { class: 'es-linha' }, caixa({ rotulo, valor: v[k][0], on: (q) => { v[k][0] = q; gr(); } }), tol ? num({ rotulo: 'Tolerância', valor: v[k][1], min: 0, max: x.max || 255, larg: 50, sufixo: x.suf, on: (q) => { v[k][1] = q; gr(); } }) : null);
  no.append(L('fill', 'Cor de preenchimento', true), L('stroke', 'Cor do traçado', true), L('sw', 'Espessura do traçado', true, { max: 1000, suf: 'pt' }), L('op', 'Opacidade', true, { max: 100, suf: '%' }), L('modo', 'Modo de mesclagem', false), nota('Com a Varinha mágica (Y): ⇧ clique soma à seleção e ⌥ clique tira.'));
  return {};
}

// ---------- exportação de ativos
const ativos = vivo((A) => JSON.stringify([A.i, A.d?.ativos, A.ger || 0]), (A, refaz) => {
  if (!A.s) return [nota('Sem documento.')]; const por = new Map([...D.todos(A.d.camadas)].map((o) => [o.id, o])), l = (A.d.ativos || []).filter((a) => a.ids.some((i) => por.has(i))), v = (A.atv = A.atv || { f: 'png', e1: true, e2: false, e3: false });
  const muda = (f, n) => { A.d.ativos = f(A.d.ativos || []); A.mudou(); A.registrar(n); refaz(); };
  const mini = (a) => { const c = el('canvas', { width: 56, height: 56, style: 'width:28px;height:28px;background:var(--bg-2)' }), it = a.ids.map((i) => por.get(i)).filter(Boolean), b = D.caixas(it, true); if (b) { const g = c.getContext('2d'), k = Math.min(52 / (b.w || 1), 52 / (b.h || 1)); g.setTransform(k, 0, 0, k, 2 - b.x * k + (52 - b.w * k) / 2, 2 - b.y * k + (52 - b.h * k) / 2); D.desenhar(g, it, { z: k }); } return c; };
  return [el('div', { class: 'es-lista' }, ...(l.length ? l.map((a) => el('div', { class: 'es-li', title: 'Clique seleciona. Duplo clique renomeia.', onclick: () => { A.d.sel = a.ids.filter((i) => por.has(i)); A.mudouSel(); A.palco.pedir(); }, ondblclick: (e) => { const s = e.currentTarget.querySelector('.nm'), i = el('input', { value: a.nome, 'aria-label': 'Nome do ativo', onkeydown: (k) => { if (k.key === 'Enter') i.blur(); }, onblur: () => muda((x) => x.map((q) => (q.id === a.id ? { ...q, nome: i.value.trim() || q.nome } : q)), 'Renomear ativo') }); s.replaceWith(i); i.focus(); i.select(); } }, mini(a), el('span', { class: 'nm', text: a.nome }), btnIcone(I.lixo, 'Remover ativo', (e) => { e.stopPropagation(); muda((x) => x.filter((q) => q.id !== a.id), 'Remover ativo'); }))) : [nota('Escolha objetos e use Objeto › Coletar para exportação, ou o botão +.')])),
    el('div', { class: 'es-linha' }, lista({ rotulo: 'Formato', valor: v.f, opcoes: [['png', 'PNG'], ['jpg', 'JPEG'], ['svg', 'SVG']], on: (q) => { v.f = q; } }), ...[1, 2, 3].map((e) => caixa({ rotulo: e + 'x', valor: v['e' + e], on: (q) => { v['e' + e] = q; } }))),
    pe(btnIcone('<path d="M12 5v14M5 12h14"/>', 'Coletar a seleção como ativos', () => A.rodar('assets.add', { multiple: true }), { disabled: !S(A).length || null }), el('button', { class: 'btn', type: 'button', text: 'Exportar…', disabled: !l.length || null, onclick: () => exportarAtivos(A, v) }))];
});
export const PAINEIS3 = { assetExport: ['Exportação de ativos', '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', ativos], actions: ['Ações', '<path d="M8 5l11 7-11 7z"/>', (no, A) => painelAcoes(A.acoes?.id || 'vetor', () => A.cmds)(no, A)], attributes: ['Atributos', I.info || I.propr, atributos], links: ['Vínculos', I.elosP || I.elo, vinculos], imageTrace: ['Rastreamento de imagem', I.pincel, rastreio], magicWand: ['Varinha mágica', I.varinha || I.estrela, varinha] };
