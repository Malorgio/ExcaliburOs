// Comandos do Vetor, quinta parte (decisão #199): Empacotar, Predefinições de PDF (usadas no Salvar como PDF), Predefinições
// de vetorização, Dimensionar atributos de texto, Anotador de gradiente, Widget de canto (canto.js), Opções de ajuste ao
// pixel e o painel Mesclar.
import { pickFolder, pickSave, invoke } from '../../api.js';
import { el } from '../../util.js';
import { dialogo, janela, num } from '../ui.js';
import * as D from './doc.js';
import { EF } from './efeitos.js';
import { CPAD } from './bibs.js';
import { montar, ehEntre } from './entrelacar.js';
import { paraSvg, paraPdf, efeitosProntos } from './io.js';
import { RAS0 } from './comandos3.js';
import { faixaPranchetas, assarEscala, curvaDinamica, temaCor, REGRAS_TEMA, EVENTOS_SVG, capturarVariaveis, aplicarVariaveis } from './aocaminho.js';
import { alternar, numerais, modoNumerais, NUMERAIS, PADRAO } from '../foto/opentype.js';

const lerJ = (k, p) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? p; } catch { return p; } };
const base = (n) => n.replace(/\.\w+$/, ''), u8 = (s) => new TextEncoder().encode(s);
const vivo = (chave, f) => (no, A) => { let k = null; return { atualizar() { const q = chave(A); if (q === k || no.contains(document.activeElement)) return; k = q; no.replaceChildren(...f(A, () => { k = null; this.atualizar(); }).filter(Boolean)); } }; };

// ---------- Predefinições de PDF
const PPDF = 'studio-vetor-pdfPre';
export const PDF_FABRICA = [{ n: '[Padrão]', pr: 'todas', s: 0 }, { n: '[Gráfica: sangria de 3 mm]', pr: 'todas', s: 8.5 }, { n: '[Só a prancheta ativa]', pr: 'ativa', s: 0 }];
export const presetsPdf = () => [...PDF_FABRICA.map((p) => ({ ...p, fixo: true })), ...lerJ(PPDF, [])];
const camposPdf = () => [{ k: 'pr', tipo: 'lista', rotulo: 'Pranchetas', opcoes: [['todas', 'Todas'], ['ativa', 'Só a ativa'], ['faixa', 'Intervalo']] }, { k: 'f', tipo: 'texto', rotulo: 'Intervalo (ex.: 1-3, 5)', se: (v) => v.pr === 'faixa' }, { k: 's', tipo: 'num', rotulo: 'Sangria', min: 0, max: 72, passo: 0.5, sufixo: 'pt' }];
const lista1 = (A, v) => (v.pr === 'ativa' ? [A.d.pr[A.d.pa]] : v.pr === 'faixa' ? faixaPranchetas(v.f, A.d.pr.length).map((i) => A.d.pr[i]) : A.d.pr).filter(Boolean);
async function salvarPdf(A, a = {}) {
  const P = presetsPdf(), v = a.v || await dialogo(A.host, { titulo: 'Salvar como PDF', ok: 'Salvar', campos: [{ k: 'p', tipo: 'lista', rotulo: 'Predefinição', opcoes: P.map((x, i) => [String(i), x.n]), mudou(v2, nos) { const x = P[+v2.p]; if (!x) return; for (const k of ['pr', 's', 'f']) { v2[k] = x[k] ?? ''; nos[k]?.definir?.(v2[k]); } } }, ...camposPdf()], valores: { p: '0', pr: 'todas', s: 0, f: '' } }); if (!v) return;
  const p = a.path || await pickSave(base(A.d.nome) + '.pdf', [{ name: 'PDF', extensions: ['pdf'] }]); if (!p) return;
  try { await A.gravar(p, await paraPdf(A.d, { pranchetas: lista1(A, v), sangria: +v.s || 0 })); A.aviso('PDF gravado.'); return p; } catch (e) { A.erro(e); }
}
function gerirPdf(A) {
  let sel = 0; const li = el('div', { class: 'es-lista es-gerente', role: 'listbox', 'aria-label': 'Predefinições de PDF' }), info = el('p', { class: 'muted es-nota' }), pe = el('div', { class: 'es-pe' });
  const meus = () => lerJ(PPDF, []), grava = (l) => localStorage.setItem(PPDF, JSON.stringify(l));
  const editar = async (x, novo) => { const v = await dialogo(A.host, { titulo: novo ? 'Nova predefinição de PDF' : 'Editar predefinição de PDF', campos: [{ k: 'n', tipo: 'texto', rotulo: 'Nome' }, ...camposPdf()], valores: { n: novo ? `${x.n.replace(/[[\]]/g, '')} (cópia)` : x.n, pr: x.pr, s: x.s, f: x.f || '' } }); if (!v?.n?.trim()) return null; return { n: v.n.trim().slice(0, 60), pr: v.pr, s: +v.s || 0, f: v.f || '' }; };
  const pinta = () => { const P = presetsPdf(); sel = Math.min(sel, P.length - 1); li.replaceChildren(...P.map((x, i) => el('div', { class: 'es-li' + (i === sel ? ' on' : ''), role: 'option', 'aria-selected': String(i === sel), tabindex: '0', onclick: () => { sel = i; pinta(); } }, el('span', { class: 'nm', text: x.n })))); const x = P[sel]; info.textContent = `Pranchetas: ${{ todas: 'todas', ativa: 'só a ativa', faixa: `intervalo ${x.f || '(todas)'}` }[x.pr]}. Sangria: ${x.s || 0} pt.${x.fixo ? ' De fábrica: não se edita.' : ''}`;
    const B = (text, f, off) => el('button', { type: 'button', class: 'btn', text, disabled: off || null, onclick: f }); pe.replaceChildren(B('Novo…', async () => { const n = await editar(x, true); if (n) { const l = meus(); l.push(n); grava(l); sel = PDF_FABRICA.length + l.length - 1; pinta(); } }), B('Editar…', async () => { const n = await editar(x); if (n) { const l = meus(); l[sel - PDF_FABRICA.length] = n; grava(l); pinta(); } }, x.fixo), el('span', { class: 'grow' }), B('Excluir', () => { const l = meus(); l.splice(sel - PDF_FABRICA.length, 1); grava(l); sel--; pinta(); }, x.fixo)); };
  pinta(); let j = null; j = janela(A.host, 'Predefinições de PDF', el('div', { class: 'es-gerente-corpo' }, li, info, pe), { larg: 380, botoes: [el('button', { type: 'button', class: 'btn', text: 'Fechar', onclick: () => j?.fechar() })] }); return j;
}

// ---------- Predefinições de vetorização
const PRAS = 'studio-vetor-rastreio';
export const RAS_FABRICA = [['Padrão', {}], ['Alta fidelidade', { n: 24, t: 0.6, r: 2 }], ['Baixa fidelidade', { n: 6, t: 3, r: 30 }], ['3 cores', { n: 3, t: 1.5, r: 12 }], ['6 cores', { n: 6 }], ['16 cores', { n: 16, r: 6 }], ['Tons de cinza', { m: 'g', n: 8 }], ['Preto e branco', { m: 'p', n: 2 }], ['Silhuetas', { m: 'p', n: 2, t: 2, r: 20, b: true }], ['Logotipo', { n: 4, t: 1.2, r: 10, b: true }]].map(([n, v]) => ({ n: `[${n}]`, v: { ...RAS0, ...v }, fixo: true }));
export const presetsRastreio = () => [...RAS_FABRICA, ...lerJ(PRAS, [])];
const resumoRas = (v) => `${{ c: 'Cor', g: 'Tons de cinza', p: 'Preto e branco' }[v.m]}, ${v.n} cores, suavidade ${v.t}, manchas até ${v.r} px${v.b ? ', sem o branco' : ''}.`;
function gerirRastreio(A) {
  let sel = 0; const li = el('div', { class: 'es-lista es-gerente', role: 'listbox', 'aria-label': 'Predefinições de vetorização' }), info = el('p', { class: 'muted es-nota' }), pe = el('div', { class: 'es-pe' });
  const meus = () => lerJ(PRAS, []), grava = (l) => localStorage.setItem(PRAS, JSON.stringify(l)), atual = () => { const g = A.s ? D.selecionados(A.d).find((o) => o.rast) : null; return { ...RAS0, ...(g ? g.rast.v : A.rasV) }; };
  const pinta = () => { const P = presetsRastreio(); sel = Math.min(sel, P.length - 1); li.replaceChildren(...P.map((x, i) => el('div', { class: 'es-li' + (i === sel ? ' on' : ''), role: 'option', 'aria-selected': String(i === sel), tabindex: '0', onclick: () => { sel = i; pinta(); }, ondblclick: () => usar(x) }, el('span', { class: 'nm', text: x.n })))); const x = P[sel]; info.textContent = resumoRas(x.v) + (x.fixo ? ' De fábrica: não se edita.' : '');
    const B = (text, f, off) => el('button', { type: 'button', class: 'btn', text, disabled: off || null, onclick: f }); pe.replaceChildren(B('Usar', () => usar(x)), B('Novo dos valores atuais…', async () => { const v = await dialogo(A.host, { titulo: 'Nova predefinição de vetorização', campos: [{ k: 'n', tipo: 'texto', rotulo: 'Nome' }, { tipo: 'nota', rotulo: resumoRas(atual()) }], valores: { n: 'Minha vetorização' } }); if (!v?.n?.trim()) return; const l = meus(); l.push({ n: v.n.trim().slice(0, 60), v: atual() }); grava(l); sel = RAS_FABRICA.length + l.length - 1; pinta(); }), el('span', { class: 'grow' }), B('Excluir', () => { const l = meus(); l.splice(sel - RAS_FABRICA.length, 1); grava(l); sel--; pinta(); }, x.fixo)); };
  const usar = (x) => { A.rasV = { ...x.v }; A.rasProx = { ...x.v }; A.casca.atualizar(); A.aviso(`“${x.n}” vale para o próximo rastreamento (painel Rastreamento de imagem).`); };
  pinta(); let j = null; j = janela(A.host, 'Predefinições de vetorização', el('div', { class: 'es-gerente-corpo' }, li, info, pe), { larg: 400, botoes: [el('button', { type: 'button', class: 'btn', text: 'Fechar', onclick: () => j?.fechar() })] }); return j;
}

// ---------- Dimensionar atributos de texto: leva a escala da transformação para o corpo, entrelinha e deslocamento
// ---------- Ajuste ao pixel: em que edições ele vale
const PSNAP = 'studio-vetor-pixelSnap';
export const pixelSnap = () => ({ desenho: true, mover: true, ...lerJ(PSNAP, {}) });

let DEP = null;
const PRE_DIN = { circle: 'Círculo', arch: 'Abóbada', bow: 'Arco' };
/** Texto de ponto em forma dinâmica: o caminho é refeito da largura atual do texto (o.din guarda forma e curvatura). */
export function curvar(o, p, k) { const w = Math.max(...D.linhas({ ...o, cam: undefined }).map((q) => q.w), 1); o.cam = curvaDinamica(p, w, k); o.din = { p, k }; o.al = 'left'; }
export function instalar5(X, dep) {
  DEP = { X, ...dep }; const { reg, doc, ed, fim } = dep;
  // Entrelaçar: criar (a frente alterna zona sim, zona não), editar zona a zona com prévia, liberar
  const entreSel = (A) => (A.s ? ed(A).filter(ehEntre) : []), troca = (A, velhos, novos) => { const t = velhos[velhos.length - 1], r = D.achar(A.d, t.id); r.l.splice(r.i + 1, 0, ...novos); D.remover(A.d, velhos.map((o) => o.id)); A.d.sel = novos.map((o) => o.id); };
  reg({ 'type.opticalMarginAlignment': { on: (A) => textos(A).some((o) => o.larg), ck: (A) => { const l = textos(A).filter((o) => o.larg); return l.length > 0 && l.every((o) => o.oma); }, run: (A) => { const l = textos(A).filter((o) => o.larg), on = !l.every((o) => o.oma); for (const o of l) { if (on) o.oma = true; else delete o.oma; } fim(A, 'Alinhamento de margem óptica'); }, nota: 'Pontuação do início e do fim da linha fica para fora da margem; sem ajuste fino das letras (A, V, W).' } });
  reg({
    'object.intertwine.make': { on: (A) => ed(A).length === 2 && ed(A).every((o) => o.tipo === 'cam'), run: (A) => {
      const [a, b] = ed(A), z0 = montar(a, b, []); if (!z0.n) return A.aviso('Os dois objetos precisam se cruzar.');
      const fr = Array.from({ length: z0.n }, (_, k) => k % 2 === 0), m = montar(D.duplicar(a), D.duplicar(b), fr), g = D.obj({ tipo: 'grupo', nome: 'Entrelaçado', entre: { z: fr }, filhos: m.filhos });
      troca(A, [a, b], [g]); fim(A, 'Criar entrelaçado'); return m.n;
    } },
    'object.intertwine.edit': { on: (A) => entreSel(A).length === 1, run: async (A) => {
      const g = entreSel(A)[0], [a, b] = g.filhos, n = montar(a, b, []).n, z0 = [...(g.entre.z || [])], f0 = g.filhos;
      if (!n) return A.aviso('Os dois objetos não se cruzam mais.');
      const aplica = (z) => { const m = montar(a, b, z); g.filhos = m.filhos; g.entre = { z: Array.from({ length: n }, (_, k) => !!z[k]) }; };
      const campos = [{ tipo: 'nota', rotulo: `${n} ${n === 1 ? 'zona' : 'zonas'} de cruzamento, da esquerda para a direita. Marcada: “${a.nome || 'o objeto de trás'}” passa para a frente.` }, ...Array.from({ length: n }, (_, k) => ({ k: 'z' + k, tipo: 'caixa', rotulo: `Zona ${k + 1}: de trás na frente`, padrao: !!z0[k] }))];
      const vz = (v) => Array.from({ length: n }, (_, k) => !!v['z' + k]);
      const v = await dialogo(A.host, { titulo: 'Editar entrelaçado', campos, valores: Object.fromEntries(z0.map((x, k) => ['z' + k, !!x])), vivo: (x) => { if (x) aplica(vz(x)); else { g.filhos = f0; g.entre = { z: z0 }; } A.mudou(); } });
      if (!v) { g.filhos = f0; g.entre = { z: z0 }; return A.mudou(); } aplica(vz(v)); fim(A, 'Editar entrelaçado');
    } },
    'object.intertwine.release': { on: (A) => entreSel(A).length > 0, run: (A) => { const l = entreSel(A), nv = l.flatMap((g) => g.filhos.slice(0, 2)); for (const g of l) { const r = D.achar(A.d, g.id); r.l.splice(r.i, 1, ...g.filhos.slice(0, 2)); } A.d.sel = nv.map((o) => o.id); fim(A, 'Liberar entrelaçado'); } },
  });
  const textos = (A) => [...D.todos(ed(A))].filter((o) => o.tipo === 'texto' && !o.vert), pontos = (A) => textos(A).filter((o) => !o.larg && (!o.cam || o.din));
  reg({
    'ui.packageDialog': { on: doc, nota: 'As fontes entram só na lista do relatório; os arquivos delas não são copiados.', run: async (A, a = {}) => {
      const pasta = a.pasta || await pickFolder(); if (!pasta) return; const b = base(A.d.nome), nome = `${b} (pacote)`, P = `${pasta}/${nome}`;
      try {
        for (const [p, n] of [[pasta, nome], [P, 'Vínculos']]) try { await invoke('fs_mkdir', { parent: p, name: n }); } catch { /* já existe */ }
        await efeitosProntos(A.d.camadas); await A.gravar(`${P}/${b}.svg`, paraSvg(A.d)); const us = new Set(), im = [];
        for (const o of D.todos(A.d.camadas)) { if (o.tipo === 'texto' && o.fonte) us.add(o.fonte); const m = o.tipo === 'img' && /^data:image\/([\w+.-]+);base64,/.exec(o.src || ''); if (!m || im.some((x) => x.s === o.src)) continue; const e = m[1].replace('jpeg', 'jpg').replace('svg+xml', 'svg'); let n = (o.nome || 'Imagem').replace(/\.\w+$/, '').replace(/[/\\:]/g, '-').slice(0, 80), k = 1; while (im.some((x) => x.n === `${n}.${e}`)) n = `${n.replace(/ \d+$/, '')} ${++k}`; im.push({ n: `${n}.${e}`, s: o.src }); await A.gravar(`${P}/Vínculos/${n}.${e}`, Uint8Array.from(atob(o.src.slice(m[0].length)), (c) => c.charCodeAt(0))); }
        await A.gravar(`${P}/Relatório.txt`, u8([`Documento: ${A.d.nome}`, `Pranchetas: ${A.d.pr.length}`, '', 'Fontes usadas:', ...(us.size ? [...us].sort().map((f) => `- ${f}`) : ['- nenhuma']), '', 'Imagens:', ...(im.length ? im.map((x) => `- ${x.n}`) : ['- nenhuma']), ''].join('\n'))); A.aviso(`Pacote gravado em “${nome}”.`); return P;
      } catch (e) { A.erro(e); }
    } },
    'ui.pdfPresetsDialog': { on: () => true, run: (A) => gerirPdf(A) },
    'ui.tracingPresetsDialog': { on: () => true, run: (A) => gerirRastreio(A) },
    'type.dynamicTextPreset': { on: (A) => pontos(A).length > 0, aceita: (a) => !!PRE_DIN[a?.preset], run: (A, a) => { for (const o of pontos(A)) curvar(o, a.preset, o.din?.k ?? 0.5); fim(A, PRE_DIN[a.preset]); } },
    'type.dynamicText': { on: (A) => pontos(A).length > 0, ck: (A) => pontos(A).some((o) => o.din), run: async (A) => {
      const l = pontos(A), o0 = l.find((o) => o.din) || l[0], g = l.map((o) => [o, o.cam, o.din]), volta = () => { for (const [o, c, d] of g) { if (c) o.cam = c; else delete o.cam; if (d) o.din = d; else delete o.din; } };
      const ap = (v) => { for (const o of l) if (v.p === 'nenhum') { delete o.cam; delete o.din; } else curvar(o, v.p, v.k / 100); };
      const v = await dialogo(A.host, { titulo: 'Texto dinâmico', campos: [{ k: 'p', tipo: 'lista', rotulo: 'Forma', opcoes: [['nenhum', 'Nenhuma (texto reto)'], ...Object.entries(PRE_DIN)] }, { k: 'k', tipo: 'faixa', rotulo: 'Curvatura', min: 5, max: 100, sufixo: '%' }, { tipo: 'nota', rotulo: 'O texto continua editável; a forma acompanha a largura do texto.' }], valores: { p: o0.din?.p || 'arch', k: Math.round((o0.din?.k ?? 0.5) * 100) }, vivo: (x) => { volta(); if (x) ap(x); A.mudou(); } });
      volta(); if (!v) return A.mudou(); ap(v); fim(A, 'Texto dinâmico');
    } },
    'type.scaleTextAttributes': { on: (A) => textos(A).some((o) => o.m && (Math.abs(Math.hypot(o.m[0], o.m[1]) - 1) > 1e-4 || Math.abs(Math.hypot(o.m[2], o.m[3]) - 1) > 1e-4)), run: (A) => { let n = 0; for (const o of textos(A)) if (assarEscala(o)) n++; if (n) fim(A, 'Dimensionar atributos de texto'); A.aviso(n ? `${n} ${n === 1 ? 'texto ajustado' : 'textos ajustados'}: o corpo agora inclui a escala.` : 'Nenhum texto com escala.'); } },
    'view.gradientAnnotator': { on: () => true, run: (A) => { A.ver.anotador = A.ver.anotador === false; A.palco.pedir(); }, rotulo: (A) => (A.ver?.anotador === false ? 'Mostrar Anotador de Gradiente' : 'Ocultar Anotador de Gradiente') },
    'view.cornerWidget': { on: () => true, run: (A) => { A.ver.cantoWidget = A.ver.cantoWidget === false; A.palco.pedir(); }, rotulo: (A) => (A.ver?.cantoWidget === false ? 'Mostrar Widget de Canto' : 'Ocultar Widget de Canto') },
    'view.snapToPixel.options': { on: () => true, run: async (A) => { const v = await dialogo(A.host, { titulo: 'Opções de ajuste ao pixel', campos: [{ tipo: 'nota', rotulo: 'Com Exibir › Ajustar ao pixel ligado, as edições marcadas caem em pixels inteiros.' }, { k: 'desenho', tipo: 'caixa', rotulo: 'Ao desenhar (pontos das ferramentas de desenho)' }, { k: 'mover', tipo: 'caixa', rotulo: 'Ao mover e transformar' }], valores: pixelSnap() }); if (v) localStorage.setItem(PSNAP, JSON.stringify({ desenho: !!v.desenho, mover: !!v.mover })); } },
    'file.export.pdf': { on: doc, run: (A, a) => salvarPdf(A, a) },
  });
}
/** Painel Mesclar: etapas da mistura selecionada e os comandos de mistura. */
const painelMesclar = vivo((A) => JSON.stringify([A.i, A.d?.sel, A.s?.hist?.i]), (A) => {
    const { X, ed, fim, marcar, passos } = DEP, mist = () => ed(A).filter((g) => g.mist != null), l = A.s ? mist() : [], B = (text, id) => el('button', { type: 'button', class: 'btn', text, disabled: !(A.s && (X[id]?.on ? X[id].on(A) : true)) || null, onclick: () => A.rodar(id) });
    return [l.length ? el('div', { class: 'es-form' }, num({ rotulo: 'Etapas', valor: l[0].mist, min: 1, max: 1000, larg: 70, on: (n) => { for (const g of mist()) passos(g, Math.round(n)); marcar(A, mist()); fim(A, 'Opções de mesclagem'); } })) : el('p', { class: 'muted es-nota', text: 'Selecione dois caminhos para criar uma mistura, ou uma mistura para mudá-la.' }),
      el('div', { class: 'es-pe es-quebra' }, B('Criar', 'object.blend.make'), B('Liberar', 'object.blend.release'), B('Expandir', 'object.blend.expand'), B('Substituir coluna', 'object.blend.replaceSpine'), B('Inverter coluna', 'object.blend.reverseSpine'))];
});
/** Painel OpenType: recursos por texto selecionado (o.ot), desenhados pela variante FontFace (foto/opentype.js). */
const OT = [['liga', 'Ligaduras padrão', 'fi'], ['calt', 'Alternativas contextuais', 'ct'], ['dlig', 'Ligaduras discricionárias', 'st'], ['swsh', 'Floreio', 'A'], ['salt', 'Alternativas estilísticas', 'a'], ['titl', 'Alternativas de titulação', 'T'], ['ordn', 'Ordinais', '1º'], ['frac', 'Frações', '½'], ['ornm', 'Ornamentos', '❦']];
const NUM_PT = { default: 'Padrão', lining: 'Alinhados', oldstyle: 'Estilo antigo', proportional: 'Proporcionais', tabular: 'Tabulares', proportionalLining: 'Alinhados proporcionais', tabularLining: 'Alinhados tabulares', proportionalOldstyle: 'Estilo antigo proporcionais', tabularOldstyle: 'Estilo antigo tabulares' };
const painelOT = vivo((A) => JSON.stringify([A.i, A.d?.sel, A.s?.hist?.i]), (A) => {
  const { ed, fim } = DEP, tx = A.s ? [...D.todos(ed(A))].filter((o) => o.tipo === 'texto') : []; if (!tx.length) return [el('p', { class: 'muted es-nota', text: 'Selecione um texto.' })];
  const t0 = tx[0], muda = (f, n) => { for (const o of tx) { const r = f(o.ot || {}); if (Object.keys(r).length) o.ot = r; else delete o.ot; } fim(A, n); };
  const on = (tag) => (t0.ot?.[tag] ?? PADRAO[tag] ?? 0) === 1, sel = el('select', { 'aria-label': 'Numerais', onchange: () => muda((ot) => numerais(ot, sel.value), 'Numerais') }, ...Object.keys(NUMERAIS).map((k) => el('option', { value: k, text: NUM_PT[k] || k })));
  sel.value = modoNumerais(t0.ot);
  return [el('div', { class: 'es-ot' }, ...OT.map(([tag, n, amostra]) => el('button', { type: 'button', class: 'es-ot-b', title: n, 'aria-label': n, 'aria-pressed': String(on(tag)), onclick: () => muda((ot) => alternar(ot, tag), n) }, el('span', { text: amostra })))), el('label', { class: 'es-campo' }, el('span', { class: 'es-lb', text: 'Numerais' }), sel), el('p', { class: 'muted es-nota', text: 'Na tela e no .svg. O PDF sai com os desenhos padrão da fonte.' })];
});
// Temas de cores: 5 cores por regra de harmonia, a partir da cor do preenchimento (ou do traçado) ativo.
const nota5 = (t) => el('p', { class: 'muted es-nota', text: t });
// o painel só se refaz sem foco dentro dele: tira o foco do botão antes de registrar
const fimP = (A, n) => { document.activeElement?.blur?.(); DEP.fim(A, n); };
const painelTemas = vivo((A) => JSON.stringify([A.i, A.d?.sel, A.s?.hist?.i, A.foco, A.temaRegra, A.temaBase]), (A, re0) => {
  const re = () => { document.activeElement?.blur?.(); re0(); };
  const ap = A.s ? A.aparencia()[A.foco] : null, base = A.temaBase || (typeof ap === 'string' ? ap : '#3366cc'), regra = A.temaRegra || 'analoga', l = temaCor(base, regra);
  const sel = el('select', { 'aria-label': 'Regra de harmonia', onchange: () => { A.temaRegra = sel.value; re(); } }, ...Object.entries(REGRAS_TEMA).map(([k, n]) => el('option', { value: k, text: n }))); sel.value = regra;
  const cor = el('input', { type: 'color', value: base, 'aria-label': 'Cor de base', onchange: () => { A.temaBase = cor.value; re(); } });
  const grade = el('div', { class: 'es-grade' }, ...l.map((c) => el('button', { type: 'button', class: 'es-cor', title: c, 'aria-label': `Aplicar ${c}`, style: `background:${c}`, onclick: () => A.s && A.pintar({ [A.foco]: c }, 'Cor do tema') })));
  return [el('label', { class: 'es-campo' }, el('span', { class: 'es-lb', text: 'Base' }), cor), el('label', { class: 'es-campo' }, el('span', { class: 'es-lb', text: 'Regra' }), sel), grade,
    el('div', { class: 'es-pe' }, el('span', { style: 'margin-right:auto' }), el('button', { class: 'btn', text: 'Usar a cor da seleção', disabled: typeof ap !== 'string', onclick: () => { A.temaBase = ap; re(); } }), el('button', { class: 'btn', text: 'Adicionar às amostras', onclick: () => { A.amostras = [...A.amostras, ...l.filter((c) => !A.amostras.includes(c))]; A.guardaAm(); A.casca.atualizar(); } })), nota5('Clique numa cor para pintar a seleção.')];
});

// Interatividade SVG: atributos de evento (JavaScript) do objeto selecionado, gravados no .svg.
const EV_PT = { onclick: 'Ao clicar', onmouseover: 'Ao passar o mouse', onmouseout: 'Ao tirar o mouse', onmousedown: 'Ao apertar', onmouseup: 'Ao soltar', onmousemove: 'Ao mover o mouse', onfocusin: 'Ao ganhar foco', onfocusout: 'Ao perder foco', onload: 'Ao carregar' };
const painelInterSvg = vivo((A) => JSON.stringify([A.i, A.d?.sel, A.s?.hist?.i]), (A) => {
  const s = A.s ? D.selecionados(A.d) : []; if (s.length !== 1) return [nota5('Selecione um objeto.')];
  const o = s[0], ev = el('select', { 'aria-label': 'Evento' }, ...EVENTOS_SVG.map((k) => el('option', { value: k, text: EV_PT[k] }))), js = el('textarea', { rows: '3', 'aria-label': 'JavaScript', placeholder: "alert('Olá')", style: 'width:100%' });
  const lista = Object.entries(o.evt || {}).map(([k, v]) => el('div', { class: 'es-li' }, el('span', { class: 'nm', text: `${EV_PT[k] || k}: ${v.slice(0, 40)}` }), el('button', { class: 'btn', text: 'Remover', 'aria-label': `Remover ${EV_PT[k] || k}`, onclick: () => { const e = { ...o.evt }; delete e[k]; if (Object.keys(e).length) o.evt = e; else delete o.evt; fimP(A, 'Interatividade SVG'); } })));
  return [el('label', { class: 'es-campo' }, el('span', { class: 'es-lb', text: 'Evento' }), ev), js, el('div', { class: 'es-pe' }, el('span', { style: 'margin-right:auto' }), el('button', { class: 'btn', text: 'Adicionar', onclick: () => { if (!js.value.trim()) return; o.evt = { ...(o.evt || {}), [ev.value]: js.value.slice(0, 4000) }; fimP(A, 'Interatividade SVG'); } })), ...(lista.length ? [el('div', { class: 'es-lista' }, ...lista)] : [nota5('Nenhum evento neste objeto.')]), nota5('Vai para o .svg exportado; não roda dentro do Estúdio.')];
});

// Variáveis: liga textos (conteúdo) e objetos (visibilidade) a variáveis; conjuntos de dados guardam e trocam os valores.
const acharV = (A) => (id) => D.achar(A.d, id)?.o;
const painelVariaveis = vivo((A) => JSON.stringify([A.i, A.d?.sel, A.s?.hist?.i, A.d?.cj]), (A) => {
  if (!A.s) return [nota5('Sem documento.')];
  const d = A.d, vars = d.vars || [], conjs = d.conjs || [], s = D.selecionados(d), fim = (n) => fimP(A, n);
  const nova = (tipo) => { const o = s[0]; if (!o || vars.some((x) => x.obj === o.id && x.tipo === tipo)) return; d.vars = [...vars, { id: D.novoId(), nome: `Variável ${vars.length + 1}`, tipo, obj: o.id }]; fim('Nova variável'); };
  const lv = vars.map((x) => { const o = acharV(A)(x.obj); return el('div', { class: 'es-li' + (s.some((q) => q.id === x.obj) ? ' on' : ''), tabindex: '0', onclick: () => { if (o) { d.sel = [o.id]; A.mudouSel(); } } }, el('span', { class: 'nm', text: x.nome }), el('span', { class: 'muted', text: !o ? 'sem objeto' : x.tipo === 'texto' ? `“${String(o.t).slice(0, 24)}”` : o.vis ? 'visível' : 'oculto' }), el('button', { class: 'btn', text: 'Desligar', 'aria-label': `Desligar ${x.nome}`, onclick: (e) => { e.stopPropagation(); d.vars = vars.filter((v) => v !== x); fim('Desligar variável'); } })); });
  const cs = el('select', { 'aria-label': 'Conjunto de dados', onchange: () => { const c = conjs[+cs.value]; if (!c) return; d.cj = +cs.value; aplicarVariaveis(vars, c.val, acharV(A)); fim('Conjunto de dados'); } }, ...conjs.map((c, i) => el('option', { value: String(i), text: c.nome }))); cs.value = String(d.cj ?? 0);
  const sel1 = s.length === 1;
  return [el('div', { class: 'es-pe' }, el('button', { class: 'btn', text: 'Ligar texto', disabled: !(sel1 && s[0].tipo === 'texto'), onclick: () => nova('texto') }), el('button', { class: 'btn', text: 'Ligar visibilidade', disabled: !sel1, onclick: () => nova('vis') })),
    lv.length ? el('div', { class: 'es-lista' }, ...lv) : nota5('Selecione um objeto e ligue o texto ou a visibilidade dele.'),
    ...(vars.length ? [el('span', { class: 'es-lb', text: 'Conjuntos de dados' }), ...(conjs.length ? [cs] : []), el('div', { class: 'es-pe' }, el('button', { class: 'btn', text: 'Capturar conjunto', onclick: () => { d.conjs = [...conjs, { nome: `Conjunto ${conjs.length + 1}`, val: capturarVariaveis(vars, acharV(A)) }]; d.cj = d.conjs.length - 1; fim('Capturar conjunto'); } }), el('button', { class: 'btn', text: 'Atualizar', disabled: !conjs.length, onclick: () => { const i = d.cj ?? 0; d.conjs = conjs.map((c, k) => (k === i ? { ...c, val: capturarVariaveis(vars, acharV(A)) } : c)); fim('Atualizar conjunto'); } }), el('button', { class: 'btn', text: 'Excluir', disabled: !conjs.length, onclick: () => { const i = d.cj ?? 0; d.conjs = conjs.filter((_, k) => k !== i); d.cj = 0; fim('Excluir conjunto'); } }))] : [])];
});

// 3D e Materiais: o efeito 3D do objeto (girar, extrusão, revolução ou inflar) com os controles no painel.
const TIPOS3D = [['', 'Nenhum'], ['r3d', 'Plano'], ['x3d', 'Extrusão'], ['v3d', 'Revolução'], ['i3d', 'Inflar']], E3D = new Set(['r3d', 'r3dc', 'x3d', 'x3dc', 'v3d', 'v3dc', 'i3d']);
const padrao3 = (id) => Object.fromEntries(EF[id].campos.filter((c) => c.k).map((c) => [c.k, c.padrao]));
const painel3D = vivo((A) => JSON.stringify([A.i, A.d?.sel, A.s?.hist?.i]), (A) => {
  const l = A.s ? D.selecionados(A.d).filter((o) => o.tipo === 'cam') : []; if (!l.length) return [nota5('Selecione um caminho.')];
  const o = l[0], i = (o.ef || []).findIndex((e) => E3D.has(e.id)), e = i >= 0 ? o.ef[i] : null, id = e ? e.id.replace(/c$/, '') : '';
  const poe = (nv, n, so) => { for (const q of l) { const ef = (q.ef || []).filter((x) => !E3D.has(x.id)); q.ef = nv ? [...ef, nv] : ef; } if (so) A.mudou(); else fimP(A, n); };
  const tipo = el('select', { 'aria-label': 'Tipo de objeto 3D', onchange: () => poe(tipo.value ? { id: tipo.value, v: { ...padrao3(tipo.value), ...(e && e.id.replace(/c$/, '') !== tipo.value ? {} : e?.v || {}) }, on: true } : null, '3D e Materiais') }, ...TIPOS3D.map(([k, n]) => el('option', { value: k, text: n }))); tipo.value = id;
  const out = [el('label', { class: 'es-campo' }, el('span', { class: 'es-lb', text: 'Tipo' }), tipo)]; if (!e) return [...out, nota5('Escolha um tipo para dar volume ao caminho.')];
  for (const c of EF[e.id].campos) {
    if (!c.k) continue; const val = e.v[c.k] ?? c.padrao, muda = (x, so) => poe({ ...e, v: { ...e.v, [c.k]: x } }, EF[e.id].nome, so);
    if (c.tipo === 'caixa') { out.push(el('label', { class: 'es-campo' }, el('input', { type: 'checkbox', checked: !!val, onchange: (ev) => muda(ev.target.checked) }), el('span', { text: c.rotulo }))); continue; }
    const mostra = el('span', { class: 'muted', text: `${val}${c.sufixo || ''}` }), r = el('input', { type: 'range', min: String(c.min), max: String(c.max), step: String(c.passo || 1), value: String(val), 'aria-label': c.rotulo, oninput: () => { mostra.textContent = `${r.value}${c.sufixo || ''}`; e.v = { ...e.v, [c.k]: +r.value }; muda(+r.value, true); }, onchange: () => muda(+r.value) });
    out.push(el('label', { class: 'es-campo' }, el('span', { class: 'es-lb', text: c.rotulo }), r, mostra));
  }
  return out;
});

// Opções de padrão: o ladrilho do padrão do objeto selecionado (tipo, tamanho, escala e rotação), sem abrir diálogo.
const painelPadrao = vivo((A) => JSON.stringify([A.i, A.d?.sel, A.s?.hist?.i, A.foco]), (A) => {
  const l0 = A.s ? D.selecionados(A.d).filter((o) => o.tipo === 'cam') : [], k = l0.some((o) => o[A.foco]?.t === 'padrao') ? A.foco : 'fill', l = l0.filter((o) => o[k]?.t === 'padrao');
  if (!l.length) return [nota5('Selecione um objeto pintado com um padrão (Objeto › Padrão › Criar e as Amostras).')];
  const p = l[0][k], muda = (x) => { for (const q of l) q[k] = { ...q[k], ...x }; fimP(A, 'Opções de padrão'); };
  return [...CPAD.filter((c) => c.k !== 'nome').map((c) => {
    const n = c.tipo === 'lista' ? el('select', { 'aria-label': c.rotulo, onchange: (e) => muda({ [c.k]: e.target.value }) }, ...c.opcoes.map(([v, t]) => el('option', { value: v, text: t }))) : el('input', { type: 'number', min: String(c.min ?? -1e4), max: String(c.max ?? 1e4), step: String(c.passo || (c.k === 'esc' ? 0.05 : 1)), value: String(+(+(p[c.k] ?? c.padrao ?? 0)).toFixed(3)), 'aria-label': c.rotulo, onchange: (e) => { const v = Math.min(c.max ?? 1e4, Math.max(c.min ?? -1e4, +e.target.value || 0)); muda({ [c.k]: v }); } });
    if (c.tipo === 'lista') n.value = p[c.k] || 'grade'; return el('label', { class: 'es-campo' }, el('span', { class: 'es-lb', text: c.rotulo }), n);
  }), nota5(l.length > 1 ? `Muda o padrão de ${l.length} objetos.` : 'Muda o padrão deste objeto; a amostra continua como estava.')];
});

// Guias (tabulações): as paradas do texto selecionado; a tecla Tab na edição do texto pula para a próxima.
const AL_TAB = [['left', 'Esquerda'], ['center', 'Centro'], ['right', 'Direita'], ['dec', 'Decimal']];
const painelTabs = vivo((A) => JSON.stringify([A.i, A.d?.sel, A.s?.hist?.i]), (A) => {
  const l = A.s ? [...D.todos(D.selecionados(A.d))].filter((o) => o.tipo === 'texto' && !o.cam && !o.vert) : []; if (!l.length) return [nota5('Selecione um texto.')];
  const tabs = [...(l[0].tabs || [])].sort((a, b) => a.x - b.x), poe = (t, n) => { for (const o of l) { if (t.length) o.tabs = t.map((q) => ({ ...q })); else delete o.tabs; } fimP(A, n); };
  const x = el('input', { type: 'number', min: '0', step: '1', value: String(tabs.length ? Math.round(tabs[tabs.length - 1].x + 36) : 72), 'aria-label': 'Posição da nova parada (pt)' }), al = el('select', { 'aria-label': 'Alinhamento da nova parada' }, ...AL_TAB.map(([k, n]) => el('option', { value: k, text: n })));
  const lista = tabs.map((t, i) => el('div', { class: 'es-li' }, el('span', { class: 'nm', text: `${+t.x.toFixed(2)} pt` }), el('span', { class: 'muted', text: AL_TAB.find((q) => q[0] === t.al)?.[1] || 'Esquerda' }), el('button', { class: 'btn', text: 'Remover', 'aria-label': `Remover parada em ${+t.x.toFixed(2)} pt`, onclick: () => poe(tabs.filter((_, k) => k !== i), 'Remover tabulação') })));
  return [el('div', { class: 'es-pe' }, el('label', { class: 'es-campo' }, el('span', { class: 'es-lb', text: 'Posição' }), x), al, el('button', { class: 'btn', text: 'Adicionar', 'aria-label': 'Adicionar parada de tabulação', onclick: () => { const v = Math.max(0, +x.value || 0); poe([...tabs.filter((q) => Math.abs(q.x - v) > 0.01), { x: v, al: al.value }], 'Nova tabulação'); } })),
    lista.length ? el('div', { class: 'es-lista' }, ...lista) : nota5('Sem paradas: a tabulação pula de meia em meia polegada.'), ...(lista.length ? [el('div', { class: 'es-pe' }, el('span', { style: 'margin-right:auto' }), el('button', { class: 'btn', text: 'Limpar todas', onclick: () => poe([], 'Limpar tabulações') }))] : []), nota5('Na edição do texto, a tecla Tab insere a tabulação.')];
});

export const PAINEIS5 = { tabs: ['Guias', '<path d="M3 6h18M6 6v4M12 6v4l3-2M18 6v4M3 14h7m4 0h7M3 18h18"/>', painelTabs], threeD: ['3D e Materiais', '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>', painel3D], patternOptions: ['Opções de padrão', '<path d="M4 4h7v7H4zM13 13h7v7h-7zM13 4h7v7h-7zM4 13h7v7H4z"/>', painelPadrao], colorThemes: ['Temas de cores', '<circle cx="8" cy="9" r="4"/><circle cx="16" cy="9" r="4"/><circle cx="12" cy="16" r="4"/>', painelTemas], svgInteractivity: ['Interatividade SVG', '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14"/>', painelInterSvg], variables: ['Variáveis', '<path d="M7 4c-2 0-2 2-2 4s-1 4-2 4c1 0 2 2 2 4s0 4 2 4M17 4c2 0 2 2 2 4s1 4 2 4c-1 0-2 2-2 4s0 4-2 4M9 9l6 6M15 9l-6 6"/>', painelVariaveis], openType: ['OpenType', '<path d="M5 19L10 5l5 14M7 14h6M17 9v10M15 12h4"/>', painelOT], blend: ['Mesclar', '<path d="M6 6h5v5H6zM13 13h5v5h-5"/><path d="M9 14l5-5" stroke-dasharray="2 2"/>', painelMesclar] };
