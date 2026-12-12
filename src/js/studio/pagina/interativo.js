// Página › Interativo (decisão #205): botões e transições de página que saem no PDF. Um botão é qualquer objeto com
// `o.botao = { nome, acao, alvo?, ord? }` — vira uma área clicável do PDF (ir para página, endereço, próxima, anterior,
// primeira ou última). A transição fica na página (`p.trans`) e vai para o /Trans do PDF.
import { el } from '../../util.js';
import { janela } from '../ui.js';
import { I } from '../icones.js';
import { refaz } from '../vetor/paineis.js';
import * as V from '../vetor/doc.js';
import { TRANSICOES } from '../pdf.js';
import { botoes } from './io.js';

const fim = (A, n) => { if (A.host?.contains(document.activeElement) && /SELECT|INPUT/.test(document.activeElement.tagName)) document.activeElement.blur(); A.mudou(); A.registrar(n); A.mudouSel(); }, nota = (t) => el('p', { class: 'muted es-nota', text: t });
const ACOES = [['proxima', 'Ir para a próxima página'], ['anterior', 'Ir para a página anterior'], ['primeira', 'Ir para a primeira página'], ['ultima', 'Ir para a última página'], ['pagina', 'Ir para a página…'], ['url', 'Ir para o endereço (URL)…']];
const sel = (A) => (A.s ? V.selecionados(A.d) : []), bts = (A) => sel(A).filter((o) => o.botao);
const rotPag = (A, p) => `Página ${A.d.pr.indexOf(p) + 1}`;

export const COMANDOS_INT = {
  'object.interactive.button': {
    on: (A) => sel(A).length > 0, ck: (A) => bts(A).length > 0 && bts(A).length === sel(A).length,
    run: (A) => { const l = sel(A); if (l.every((o) => o.botao)) { for (const o of l) delete o.botao; return fim(A, 'Converter em objeto'); } let n = botoes(A.d).length; for (const o of l) if (!o.botao) o.botao = { nome: `Botão ${++n}`, acao: 'proxima' }; fim(A, 'Converter em botão'); A.casca.mostrarPainel?.('buttons', false); },
  },
  'object.interactive.tabOrder': {
    on: (A) => !!A.s && botoes(A.d).length > 1,
    run: (A) => new Promise((ok) => {
      const l = botoes(A.d); let i = 0; const lista = el('div', { class: 'es-lista', role: 'listbox', 'aria-label': 'Ordem de tabulação' });
      const pinta = () => lista.replaceChildren(...l.map((o, k) => el('div', { class: 'es-li' + (k === i ? ' on' : ''), role: 'option', 'aria-selected': String(k === i), tabindex: '0', onclick: () => { i = k; pinta(); } }, el('span', { class: 'nm', text: `${k + 1}. ${o.botao.nome}` }))));
      const mv = (d) => { const j = i + d; if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; i = j; pinta(); };
      const B = (t, f, x = {}) => el('button', { type: 'button', class: 'btn', text: t, onclick: f, ...x });
      const j = janela(A.host, 'Ordem de tabulação', el('div', {}, nota('A ordem em que a tecla Tab passa pelos botões no PDF.'), lista), { larg: 320, botoes: [B('Subir', () => mv(-1)), B('Descer', () => mv(1)), el('span', { class: 'grow' }), B('Cancelar', () => { j.fechar(); ok(false); }), B('OK', () => { l.forEach((o, k) => { o.botao = { ...o.botao, ord: k }; }); fim(A, 'Ordem de tabulação'); j.fechar(); ok(true); }, { class: 'btn primary' })] });
      pinta(); A.tabOrdem = { l, mv, ok: () => { l.forEach((o, k) => { o.botao = { ...o.botao, ord: k }; }); fim(A, 'Ordem de tabulação'); j.fechar(); ok(true); } };
    }),
  },
};

// ---------- painel Botões: lista e edição do botão selecionado
const painelBotoes = refaz((A) => [A.i, A.ger, A.d?.sel], (A) => {
  if (!A.s) return [nota('Sem documento.')];
  const l = botoes(A.d), s = new Set(A.d.sel), um = l.filter((o) => s.has(o.id));
  const lista = el('div', { class: 'es-lista' }, ...(l.length ? l.map((o) => el('div', { class: 'es-li' + (s.has(o.id) ? ' on' : ''), tabindex: '0', onclick: () => { A.d.sel = [o.id]; A.mudouSel(); } }, el('span', { class: 'nm', text: o.botao.nome }), el('span', { class: 'muted', text: (ACOES.find((a) => a[0] === o.botao.acao) || ACOES[0])[1].replace('Ir para ', '').replace('…', '') }))) : [nota('Nenhum botão. Selecione um objeto e use Objeto › Interativo › Converter em botão.')]));
  if (um.length !== 1) return [lista];
  const o = um[0], b = o.botao, muda = (x, n) => { o.botao = { ...o.botao, ...x }; fim(A, n); };
  const nome = el('input', { value: b.nome, 'aria-label': 'Nome do botão', onchange: () => muda({ nome: nome.value.slice(0, 80) || 'Botão' }, 'Nome do botão') });
  const acao = el('select', { 'aria-label': 'Ação', onchange: () => muda({ acao: acao.value, alvo: acao.value === 'pagina' ? A.d.pr[0]?.id : acao.value === 'url' ? 'https://' : undefined }, 'Ação do botão') }, ...ACOES.map(([k, t]) => el('option', { value: k, text: t }))); acao.value = b.acao;
  const alvo = b.acao === 'pagina' ? (() => { const x = el('select', { 'aria-label': 'Página de destino', onchange: () => muda({ alvo: x.value }, 'Destino do botão') }, ...A.d.pr.map((p) => el('option', { value: p.id, text: rotPag(A, p) }))); x.value = b.alvo || A.d.pr[0]?.id; return x; })()
    : b.acao === 'url' ? (() => { const x = el('input', { value: b.alvo || 'https://', 'aria-label': 'Endereço', onchange: () => { if (!/^(https?:\/\/|mailto:)\S+$/i.test(x.value)) { A.aviso('Use um endereço que comece com http://, https:// ou mailto:.'); x.value = b.alvo || ''; return; } muda({ alvo: x.value }, 'Destino do botão'); } }); return x; })() : null;
  const campo = (r, n) => el('label', { class: 'es-campo' }, el('span', { class: 'es-lb', text: r }), n);
  return [lista, campo('Nome', nome), campo('Ao clicar', acao), ...(alvo ? [campo(b.acao === 'url' ? 'Endereço' : 'Página', alvo)] : []), el('div', { class: 'es-pe' }, el('span', { style: 'margin-right:auto' }), el('button', { class: 'btn', text: 'Converter em objeto', onclick: () => { delete o.botao; fim(A, 'Converter em objeto'); } })), nota('O botão funciona no PDF exportado.')];
});

// ---------- painel Transições de página
const painelTrans = refaz((A) => [A.i, A.ger, A.d?.pa], (A) => {
  if (!A.s || A.d.ed) return [nota(A.s ? 'Saia da página-mestre.' : 'Sem documento.')];
  const p = A.d.pr[A.d.pa] || A.d.pr[0], t = p.trans || {}, poe = (x, todas) => { const nv = x.s ? { s: x.s, d: +x.d || 1, di: +x.di || 0, dm: x.dm || 'H' } : null; for (const q of todas ? A.d.pr : [p]) { if (nv) q.trans = { ...nv }; else delete q.trans; } fim(A, todas ? 'Transição em todas as páginas' : 'Transição de página'); };
  const tipo = el('select', { 'aria-label': 'Transição', onchange: () => poe({ ...t, s: tipo.value }) }, el('option', { value: '', text: 'Nenhuma' }), ...Object.entries(TRANSICOES).map(([k, n]) => el('option', { value: k, text: n }))); tipo.value = t.s || '';
  const dur = el('input', { type: 'number', min: '0.1', max: '10', step: '0.1', value: String(t.d || 1), 'aria-label': 'Duração em segundos', onchange: () => t.s && poe({ ...t, d: Math.max(0.1, Math.min(10, +dur.value || 1)) }) });
  const dir = el('select', { 'aria-label': 'Direção', onchange: () => t.s && poe({ ...t, di: +dir.value }) }, ...[[0, 'Da esquerda'], [90, 'De baixo'], [180, 'Da direita'], [270, 'De cima']].map(([v, n]) => el('option', { value: String(v), text: n }))); dir.value = String(t.di || 0);
  const campo = (r, n) => el('label', { class: 'es-campo' }, el('span', { class: 'es-lb', text: r }), n);
  return [el('p', { class: 'es-nota', text: rotPag(A, p) }), campo('Transição', tipo), ...(t.s ? [campo('Duração (s)', dur), ...(['Wipe', 'Push', 'Cover', 'Uncover', 'Glitter', 'Fly'].includes(t.s) ? [campo('Direção', dir)] : [])] : []), el('div', { class: 'es-pe' }, el('span', { style: 'margin-right:auto' }), el('button', { class: 'btn', text: 'Aplicar a todas as páginas', onclick: () => poe(t, true) })), nota('Aparece ao apresentar o PDF em tela cheia.')];
});

export const PAINEIS_INT = { buttons: ['Botões', I.mao || I.propr, painelBotoes], transitions: ['Transições de página', I.paginas || I.propr, painelTrans] };
