// Painéis da Foto, segunda parte: ações, composições, estilos, formas, predefinições, estilos de texto, glifos e origem da clonagem.
import { el, clear } from '../../util.js';
import { btnIcone, dialogo, num, caixa, svgEl } from '../ui.js';
import { I } from '../icones.js';
import * as D from './doc.js';
import { COMP } from './comandos3.js';
import { painelAcoes } from '../acoes.js';
import { PERS } from './ferramentas.js';
import { calcular } from './estilos.js';
import { paraTela } from './foto.js';

const cp = (o) => JSON.parse(JSON.stringify(o)), ler = (k) => { try { return JSON.parse(localStorage.getItem('studio-foto-' + k)) || []; } catch { return []; } }, gravar = (k, v) => localStorage.setItem('studio-foto-' + k, JSON.stringify(v));
const nota = (t) => el('p', { class: 'muted es-nota', text: t }), nome = (A, t, p) => dialogo(A.host, { titulo: t, campos: [{ k: 'n', tipo: 'texto', rotulo: 'Nome', padrao: p }] }).then((v) => v?.n.trim() || null), MAIS = '<path d="M12 5v14M5 12h14"/>';
/** Painel que se refaz quando a chave muda. */
const vivo = (chave, f) => (no, A) => { let k = null; const refaz = () => { k = null; at(); }, at = () => { if (!A.casca) return; const q = chave(A); if (q === k) return; k = q; clear(no); no.append(...f(A, refaz).filter(Boolean)); }; return { atualizar: at }; };
const pe = (...b) => el('div', { class: 'es-linha', style: 'justify-content:flex-end' }, ...b);

const comps = vivo((A) => JSON.stringify([A.i, A.d?.compAt, A.d?.comps?.map((q) => [q.id, q.nome])]), (A) => {
  const l = A.d?.comps || [], at = l.find((q) => q.id === A.d.compAt); return [el('div', { class: 'es-lista' }, ...(l.length ? l.map((q) => el('div', { class: 'es-li' + (q === at ? ' on' : ''), title: q.nota || null, onclick: () => COMP.aplicar(A, q), ondblclick: () => COMP.opcoes(A, q) }, el('span', { class: 'nm', text: q.nome }))) : [nota('Guarde aqui versões do mesmo documento: o que aparece, onde e com qual estilo.')])),
    pe(btnIcone('<path d="M15 6l-6 6 6 6"/>', 'Composição anterior', () => COMP.passo(A, -1), { disabled: !l.length || null }), btnIcone('<path d="M9 6l6 6-6 6"/>', 'Próxima composição', () => COMP.passo(A, 1), { disabled: !l.length || null }), btnIcone(I.girar, 'Atualizar composição', () => COMP.atualizar(A, at), { disabled: !at || null }), btnIcone(MAIS, 'Nova composição de camadas', () => A.s && COMP.nova(A), { disabled: !A.s || null }), btnIcone(I.lixo, 'Excluir composição', () => COMP.excluir(A, at), { disabled: !at || null }))];
});

// ---------- estilos de camada prontos
const ESTILOS = [['Sombra suave', { dropShadow: { on: true, modo: 'multiplicacao', cor: '#000000', op: 35, ang: 90, dist: 6, esp: 0, tam: 14, vaza: true } }], ['Contorno', { stroke: { on: true, tam: 4, pos: 'e', modo: 'normal', op: 100, cor: '#000000' } }], ['Brilho', { outerGlow: { on: true, modo: 'divisao', op: 75, cor: '#ffd23f', esp: 10, tam: 18 } }], ['Botão', { bevelEmboss: { on: true, est: 'i', dir: 1, prof: 100, tam: 8, sua: 2, ang: 120, alt: 30, corR: '#ffffff', opR: 60, corS: '#000000', opS: 50 }, gradientOverlay: { on: true, modo: 'normal', op: 100, g: [{ p: 0, c: '#1c75bc' }, { p: 1, c: '#27aae1' }], tipo: 'linear', ang: 90 } }], ['Recortado', { innerShadow: { on: true, modo: 'multiplicacao', cor: '#000000', op: 55, ang: 120, dist: 5, esp: 0, tam: 8 } }]];
function amostraEst(est) { const n = 56, a = new Uint8ClampedArray(n * n), d = new Uint8ClampedArray(n * n * 4); for (let y = 12; y < 44; y++) for (let x = 12; x < 44; x++) { const i = y * n + x; a[i] = 255; d.set([150, 150, 150, 255], i * 4); } const c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'); try { const r = calcular(a, n, n, est, { x: 12, y: 12, w: 32, h: 32 }, D.padrao), p = (e) => { g.globalAlpha = e.op; g.globalCompositeOperation = { multiplicacao: 'multiply', divisao: 'screen' }[e.modo] || 'source-over'; g.drawImage(paraTela(e.d, n, n), 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }; r.sob.forEach(p); g.drawImage(paraTela(d, n, n), 0, 0); r.sobre.forEach(p); } catch { g.drawImage(paraTela(d, n, n), 0, 0); } return c; }
const estilos = vivo((A) => ler('estilos').length + '|' + !!A.c?.est, (A, refaz) => {
  const meus = ler('estilos'), por = (e) => { if (!A.c || A.c.fundo) return A.aviso('Escolha uma camada comum.'); for (const c of D.selecionadas(A.d)) if (!c.fundo) c.est = e && cp(e); A.mudou(); A.registrar(e ? 'Aplicar estilo' : 'Apagar estilo de camada'); };
  return [el('div', { class: 'es-grade es-estilos' }, ...[...ESTILOS, ...meus].map(([n, e], i) => { const b = el('button', { type: 'button', title: n + (i >= ESTILOS.length ? ' (⌥ clique exclui)' : ''), 'aria-label': n, onclick: (ev) => { if (ev.altKey && i >= ESTILOS.length) { meus.splice(i - ESTILOS.length, 1); gravar('estilos', meus); refaz(); } else por(e); } }); b.append(amostraEst(e)); return b; })), pe(btnIcone(I.fechar, 'Tirar estilo', () => por(null), { disabled: !A.c?.est || null }), btnIcone(MAIS, 'Novo estilo a partir da camada', async () => { const n = await nome(A, 'Novo estilo', 'Meu estilo'); if (n) { gravar('estilos', [...meus, [n, A.c.est]]); refaz(); } }, { disabled: !A.c?.est || null }))];
});
const formas = vivo((A) => Object.keys(PERS).join() + A.op.forma.pers, (A, refaz) => [el('div', { class: 'es-grade es-estilos' }, ...Object.entries(PERS).map(([k, [n, d]]) => el('button', { type: 'button', class: A.op.forma.pers === k ? 'on' : '', title: n, 'aria-label': n, onclick: () => { A.op.forma.pers = k; A.casca.usar('customShape'); refaz(); } }, svgEl('svg', { viewBox: '-4 -4 108 108', width: 26, height: 26, fill: 'currentColor', 'aria-hidden': 'true' }, svgEl('path', { d }))))) ]);

// ---------- predefinições de ferramentas
const ferrs = vivo((A) => ler('ferramentas').length + A.casca.ferramenta(), (A, refaz) => {
  const l = ler('ferramentas'), t = A.casca.ferramenta(), n = (id) => A.casca.grupos.flat().find((x) => x?.id === id)?.nome || id;
  return [el('div', { class: 'es-lista' }, ...(l.length ? l.map((p, i) => el('div', { class: 'es-li', onclick: () => { if (p.o) Object.assign(A.op[p.k], cp(p.o)); if (p.fg) A.cor('fg', p.fg); A.casca.usar(p.t); A.cursor(); } }, el('span', { class: 'nm', text: p.n }), btnIcone(I.lixo, 'Excluir predefinição', (e) => { e.stopPropagation(); l.splice(i, 1); gravar('ferramentas', l); refaz(); }))) : [nota('Guarde uma ferramenta com as opções atuais.')])), pe(btnIcone(MAIS, 'Nova predefinição', async () => { const k = A.op[t] ? t : { rectangle: 'forma', ellipseShape: 'forma', customShape: 'forma', horizontalType: 'type', type: 'type' }[t], v = await dialogo(A.host, { titulo: 'Nova predefinição de ferramenta', campos: [{ k: 'n', tipo: 'texto', rotulo: 'Nome', padrao: n(t) }, { k: 'c', tipo: 'caixa', rotulo: 'Incluir a cor' }] }); if (v?.n) { gravar('ferramentas', [...l, { n: v.n, t, k, o: k ? cp(A.op[k]) : null, fg: v.c ? A.fg : null }]); refaz(); } }))];
});

// ---------- estilos de texto do documento: caractere (fonte e cor) e parágrafo (também alinhamento e entrelinha)
const CC = ['fonte', 'peso', 'it', 'tam', 'trk', 'eh', 'ev', 'base', 'cor', 'sub', 'tach'], CPA = [...CC, 'al', 'ent'];
const estTx = (tipo) => vivo((A) => JSON.stringify([A.i, A.d?.estTx?.filter((e) => e.k === tipo), A.c?.txt && 1]), (A) => {
  const l = (A.d?.estTx || []).filter((e) => e.k === tipo), tira = (t) => Object.fromEntries((tipo === 'c' ? CC : CPA).map((k) => [k, t[k]])), muda = (f, n) => { A.d.estTx = f(A.d.estTx || []); A.registrar(n); };
  return [el('div', { class: 'es-lista' }, ...(l.length ? l.map((e) => el('div', { class: 'es-li', title: 'Clique aplica. Duplo clique renomeia.', onclick: () => A.c?.txt && A.mudarTexto(cp(e.v)), ondblclick: async () => { const n = await nome(A, 'Renomear estilo', e.n); if (n) muda((x) => x.map((q) => (q === e ? { ...q, n } : q)), 'Renomear estilo'); } }, el('span', { class: 'nm', text: e.n }), btnIcone(I.girar, 'Redefinir com o texto atual', (ev) => { ev.stopPropagation(); if (A.c?.txt) muda((x) => x.map((q) => (q === e ? { ...q, v: cp(tira(A.c.txt)) } : q)), 'Redefinir estilo'); }), btnIcone(I.lixo, 'Excluir estilo', (ev) => { ev.stopPropagation(); muda((x) => x.filter((q) => q !== e), 'Excluir estilo'); }))) : [nota('Escolha uma camada de texto e crie um estilo a partir dela.')])), pe(btnIcone(MAIS, 'Novo estilo', async () => { const n = await nome(A, tipo === 'c' ? 'Novo estilo de caractere' : 'Novo estilo de parágrafo', `Estilo ${l.length + 1}`); if (n) muda((x) => [...x, { k: tipo, n, v: cp(tira(A.c.txt)) }], 'Novo estilo'); }, { disabled: !A.c?.txt || null }))];
});

const GL = [...'àáâãäåçèéêëìíîïñòóôõöùúûüÿÀÁÂÃÇÉÊÍÓÔÕÚºª«»“”‘’…–—•·§¶©®™°±×÷¼½¾¹²³€£¥¢ƒ←↑→↓↔✓✕★☆♥■□●○▲△▼◆'];
function glifos(no, A) { no.append(el('div', { class: 'es-grade' }, ...GL.map((g) => el('button', { type: 'button', text: g, title: `Inserir ${g}`, onpointerdown: (e) => e.preventDefault(), onclick: () => { const a = A.host.querySelector('.es-editor-txt'); if (a) { a.setRangeText(g, a.selectionStart, a.selectionEnd, 'end'); a.dispatchEvent(new Event('input')); } else if (A.c?.txt) A.mudarTexto({ t: A.c.txt.t + g }); else A.aviso('Escolha uma camada de texto.'); } })))); return {}; }

/** Origem da clonagem: cinco origens, com deslocamento, escala, rotação e espelho. */
function clonagem(no, A) {
  A.orgs = A.orgs || [null, null, null, null, null]; A.orgI = A.orgI || 0; let k = null;
  return { atualizar() {
    A.orgs[A.orgI] = A.org || A.orgs[A.orgI]; const o = A.org, q = JSON.stringify([A.orgI, o]); if (q === k || no.contains(document.activeElement)) return; k = q; clear(no);
    const C = (rotulo, c, p, x = {}) => num({ rotulo, valor: o?.[c] ?? p, larg: 60, ...x, on: (v) => { if (A.org) A.org[c] = v; } });
    no.append(el('div', { class: 'es-linha' }, ...A.orgs.map((s, i) => btnIcone(I.carimbo, `Origem ${i + 1}`, () => { A.orgs[A.orgI] = A.org; A.orgI = i; A.org = A.orgs[i]; k = null; this.atualizar(); }, { class: i === A.orgI ? 'on' : '' }))));
    if (!o) return no.append(nota('Com o Carimbo, segure ⌥ e clique na imagem para definir a origem.'));
    no.append(el('div', { class: 'es-form col2' }, C('X', 'x', 0, { sufixo: 'px' }), C('Y', 'y', 0, { sufixo: 'px' }), C('Escala', 'esc', 100, { min: 10, max: 400, sufixo: '%' }), C('Rotação', 'rot', 0, { min: -180, max: 180, sufixo: '°' })), caixa({ rotulo: 'Espelhar na horizontal', valor: !!o.esp, on: (v) => { A.org.esp = v; } }));
  } };
}
export const paineis3 = (cmds) => ({ actions: { titulo: 'Ações', icone: '<path d="M8 5l11 7-11 7z"/>', montar: painelAcoes('foto', cmds) }, layerComps: { titulo: 'Composições de camadas', icone: I.paginas, montar: comps }, styles: { titulo: 'Estilos', icone: I.efeitos || I.aparen, montar: estilos }, shapes: { titulo: 'Formas', icone: I.estrela, montar: formas }, toolPresets: { titulo: 'Predefinições de ferramentas', icone: I.ajustes, montar: ferrs }, characterStyles: { titulo: 'Estilos de caractere', icone: I.estilosT, montar: estTx('c') }, paragraphStyles: { titulo: 'Estilos de parágrafo', icone: I.paragr, montar: estTx('p') }, glyphs: { titulo: 'Glifos', icone: I.glifos, montar: glifos }, cloneSource: { titulo: 'Origem da clonagem', icone: I.carimbo, montar: clonagem } });
