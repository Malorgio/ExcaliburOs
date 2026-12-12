// Foto, quarta leva (decisão #199): Empacotar, Definir predefinição de pincel, Gerenciador de predefinições, Padrões RAW,
// Tamanho da visualização de fontes, guias de prancheta (mostrar e limpar) e Visualização do pincel.
import { pickFolder, invoke } from '../../api.js';
import { el, clear } from '../../util.js';
import { dialogo, janela } from '../ui.js';
import * as D from './doc.js';
import { gravarPsd } from './psd.js';
import { gravarBytes } from './foto.js';
import { pbAtiva } from './prancheta.js';
import { PERS } from './ferramentas.js';
import { FILTROS } from './filtros.js';
import * as C from '../caminho.js';
import { distorcaoPerspectiva } from './perspwarp.js';
import { Plano } from './plano.js';
import { TAMANHOS_PREVIA, tamanhoPrevia, definirTamanhoPrevia } from '../seletor-fonte.js';
import { mexer, layoutGuias } from './modos.js';

const X = {}, doc = (A) => !!A.s, u8 = (s) => new TextEncoder().encode(s);
const lerL = (k) => { try { const v = JSON.parse(localStorage.getItem('studio-foto-' + k)); return Array.isArray(v) ? v : []; } catch { return []; } };
const gravarL = (k, v) => localStorage.setItem('studio-foto-' + k, JSON.stringify(v));

// ---------- Empacotar: o .psd, os arquivos vinculados e um relatório com as fontes
/** Fontes e vínculos usados no documento (camadas de texto e objetos inteligentes vinculados, também dentro de grupos). */
export function usados(d) {
  const fontes = new Set(), links = new Set(); for (const c of D.todas(d.camadas)) { if (c.txt?.fonte) fontes.add(c.txt.fonte); if (c.so?.link) links.add(c.so.link); } return { fontes: [...fontes].sort(), links: [...links] };
}
X['file.package'] = { on: doc, nota: 'As fontes entram só na lista do relatório; os arquivos delas não são copiados.', run: async (A, a = {}) => {
  const pasta = a.pasta || await pickFolder(); if (!pasta) return; const b = A.d.nome.replace(/\.\w+$/, ''), nome = `${b} (pacote)`, P = `${pasta}/${nome}`;
  try {
    for (const [p, n] of [[pasta, nome], [P, 'Vínculos']]) try { await invoke('fs_mkdir', { parent: p, name: n }); } catch { /* já existe */ }
    await gravarBytes(`${P}/${b}.psd`, gravarPsd(A.d)); const { fontes, links } = usados(A.d), ok = [], falhou = [];
    for (const l of links) try { await invoke('fs_copy', { path: l, toDir: `${P}/Vínculos` }); ok.push(l.split('/').pop()); } catch { falhou.push(l); }
    const rel = [`Documento: ${A.d.nome}`, `Tamanho: ${A.d.w} × ${A.d.h} px, ${A.d.res || 72} ppp`, `Camadas: ${[...D.todas(A.d.camadas)].length}`, '', 'Fontes usadas:', ...(fontes.length ? fontes.map((f) => `- ${f}${A.fontes?.length && !A.fontes.includes(f) ? ' (ausente neste computador)' : ''}`) : ['- nenhuma']), '', 'Arquivos vinculados copiados:', ...(ok.length ? ok.map((x) => `- ${x}`) : ['- nenhum']), ...(falhou.length ? ['', 'Vínculos não encontrados:', ...falhou.map((x) => `- ${x}`)] : []), ''];
    await gravarBytes(`${P}/Relatório.txt`, u8(rel.join('\n'))); A.aviso(`Pacote gravado em “${nome}”.`); return P;
  } catch (e) { A.erro(e); }
} };

// ---------- predefinições de pincel do usuário (painel Pincéis)
const CAMPOS_P = ['r', 'dur', 'esp', 'red', 'ang', 'disp', 'tamRand', 'suav'];
export const pinceisMeus = () => lerL('pinceis');
const alvoP = (A) => { const t = A.casca.ferramenta(); return A.op[t]?.r != null && A.op[t].dur != null ? A.op[t] : A.op.brush; };
X['edit.defineBrushPreset'] = { on: () => true, nota: 'Guarda a ponta e as opções do pincel atual; a ponta não é tirada da imagem.', run: async (A, a = {}) => {
  const o = alvoP(A), v = a.nome ? { n: a.nome } : await dialogo(A.host, { titulo: 'Nome do pincel', campos: [{ k: 'n', tipo: 'texto', rotulo: 'Nome' }], valores: { n: `Pincel ${Math.round(o.r * 2)} px` } }); if (!v?.n?.trim()) return;
  const l = pinceisMeus(); l.push({ n: v.n.trim().slice(0, 60), ...Object.fromEntries(CAMPOS_P.filter((k) => o[k] != null).map((k) => [k, o[k]])) }); gravarL('pinceis', l); A.casca.atualizar(); A.aviso('Pincel guardado no painel Pincéis.');
} };

// ---------- Gerenciador de predefinições: renomear, excluir e reordenar o que o usuário criou
function tipos(A) {
  const L = (k) => ({ ler: () => lerL(k), gravar: (v) => gravarL(k, v) });
  return {
    pinceis: { n: 'Pincéis', ...L('pinceis'), nome: (x) => x.n, ren: (x, n) => ({ ...x, n }) },
    amostras: { n: 'Amostras', ler: () => A.amostras, gravar: (v) => { A.amostras = v; localStorage.setItem('studio-foto-amostras', JSON.stringify(v)); }, nome: (x) => x, cor: (x) => x },
    estilos: { n: 'Estilos', ...L('estilos'), nome: (x) => x[0], ren: (x, n) => [n, x[1]] },
    ferramentas: { n: 'Predefinições de ferramentas', ...L('ferramentas'), nome: (x) => x.n, ren: (x, n) => ({ ...x, n }) },
    formas: { n: 'Formas personalizadas', ler: () => Object.entries(PERS).filter(([k]) => /^u\d/.test(k)), gravar: (v) => { for (const k of Object.keys(PERS)) if (/^u\d/.test(k)) delete PERS[k]; for (const [k, x] of v) PERS[k] = x; localStorage.setItem('studio-foto-formas', JSON.stringify(Object.fromEntries(v))); }, nome: (x) => x[1][0], ren: (x, n) => [x[0], [n, x[1][1]]] },
    padroes: { n: 'Padrões (até fechar o app)', ler: () => A.padroes, gravar: (v) => { A.padroes = v; D.definirPadroes(v); }, nome: (x) => x.nome, ren: (x, n) => ({ ...x, nome: n }) },
  };
}
X['edit.presets.presetManager'] = { on: () => true, run: (A) => {
  const T = tipos(A); let t = 'pinceis', sel = 0; const tipo = el('select', { 'aria-label': 'Tipo de predefinição' }, ...Object.entries(T).map(([k, x]) => el('option', { value: k, text: x.n }))), li = el('div', { class: 'es-lista es-gerente', role: 'listbox', 'aria-label': 'Predefinições' }), pe = el('div', { class: 'es-pe' });
  const faz = async (op) => { const x = T[t], l = x.ler(); if (!l[sel]) return; let n; if (op === 'renomear') { const v = await dialogo(A.host, { titulo: 'Renomear', campos: [{ k: 'n', tipo: 'texto', rotulo: 'Nome' }], valores: { n: x.nome(l[sel]) } }); n = v?.n?.trim(); if (!n) return; } x.gravar(mexer(l, sel, op, x.ren, n)); sel = Math.max(0, Math.min(sel + (op === 'cima' ? -1 : op === 'baixo' ? 1 : 0), x.ler().length - 1)); pinta(); A.casca.atualizar(); };
  const pinta = () => { const x = T[t], l = x.ler(); clear(li); clear(pe); if (!l.length) li.append(el('p', { class: 'muted es-nota', text: t === 'pinceis' ? 'Nenhum pincel guardado. Use Editar › Definir predefinição de pincel.' : 'Nada criado ainda. As predefinições de fábrica não se alteram.' })); l.forEach((it, i) => li.append(el('div', { class: 'es-li' + (i === sel ? ' on' : ''), role: 'option', 'aria-selected': String(i === sel), tabindex: '0', onclick: () => { sel = i; pinta(); }, onkeydown: (e) => { if (e.key === 'Delete' || e.key === 'Backspace') { sel = i; faz('excluir'); } } }, x.cor ? el('span', { class: 'es-cor', style: `--c:${x.cor(it)}`, 'aria-hidden': 'true' }) : null, el('span', { class: 'nm', text: x.nome(it) }))));
    const sem = !l.length; const B = (text, op, off) => el('button', { type: 'button', class: 'btn', text, disabled: off || null, onclick: () => faz(op) }); pe.append(B('Subir', 'cima', sem || sel === 0), B('Descer', 'baixo', sem || sel >= l.length - 1), ...(x.ren ? [B('Renomear…', 'renomear', sem)] : []), el('span', { class: 'grow' }), B('Excluir', 'excluir', sem)); };
  tipo.onchange = () => { t = tipo.value; sel = 0; pinta(); }; pinta();
  let j = null; const fim = el('button', { type: 'button', class: 'btn', text: 'Fechar', onclick: () => j?.fechar() }); j = janela(A.host, 'Gerenciador de predefinições', el('div', { class: 'es-gerente-corpo' }, el('label', { class: 'es-campo' }, el('span', { class: 'es-lb', text: 'Tipo' }), tipo), li, pe), { larg: 380, botoes: [fim] }); return j;
} };

// ---------- Padrões RAW: valores com que a Revelação RAW abre
const RAW = 'studio-foto-rawPadrao';
export const padroesRaw = () => { try { return JSON.parse(localStorage.getItem(RAW) || '{}') || {}; } catch { return {}; } };
X['edit.preferences.rawDefaults'] = { on: () => true, run: async (A) => {
  const f = FILTROS.cameraRaw, v0 = { ...Object.fromEntries(f.campos.filter((c) => c.k).map((c) => [c.k, c.padrao])), ...padroesRaw() };
  const v = await dialogo(A.host, { titulo: 'Padrões RAW', larg: f.larg, campos: [{ tipo: 'nota', rotulo: 'Valores com que a Revelação RAW abre (Filtro › Revelação RAW).' }, ...f.campos], valores: v0, extra: [{ rotulo: 'Valores de fábrica', run: (_v, por) => { for (const c of f.campos) if (c.k) por(c.k, c.padrao); } }] }); if (!v) return;
  localStorage.setItem(RAW, JSON.stringify(Object.fromEntries(f.campos.filter((c) => c.k).map((c) => [c.k, v[c.k]])))); A.aviso('Padrões RAW guardados.');
} };

// ---------- Tamanho da visualização de fontes
for (const k of Object.keys(TAMANHOS_PREVIA)) X[`type.fontPreviewSize.${k}`] = { on: () => true, ck: () => tamanhoPrevia() === k, run: (A) => { definirTamanhoPrevia(k); A.casca.pintarOpcoes?.(); A.casca.atualizar(); } };

// ---------- guias de prancheta: guardadas na própria prancheta (pb.guias, relativas a ela), andam junto com ela
export function desenharGuiasPb(g, p, m, d, cor = '#15c7ff') {
  const l = D.pranchetas(d).filter((c) => c.vis && c.pb.guias?.length); if (!l.length) return; g.save(); g.strokeStyle = cor; g.lineWidth = 1; g.beginPath();
  for (const c of l) { const b = D.retPb(c); for (const q of c.pb.guias) { const a = q.v ? p.paraTela(b.x + q.p, b.y, m) : p.paraTela(b.x, b.y + q.p, m), z = q.v ? p.paraTela(b.x + q.p, b.y + b.h, m) : p.paraTela(b.x + b.w, b.y + q.p, m); g.moveTo(Math.round(a[0]) + 0.5, Math.round(a[1]) + 0.5); g.lineTo(Math.round(z[0]) + 0.5, Math.round(z[1]) + 0.5); } }
  g.stroke(); g.restore();
}
const pbSel = (A) => { if (!A.s) return []; const at = new Set(A.d.ativas), l = D.pranchetas(A.d).filter((c) => at.has(c.id)); const p = pbAtiva(A.d); return l.length ? l : p ? [p] : []; };
X['view.show.artboardGuides'] = { on: (A) => doc(A) && D.pranchetas(A.d).length > 0, ck: (A) => A.ver?.guiasPb !== false, run: (A) => { A.ver.guiasPb = A.ver.guiasPb === false; A.palco.pedir(); } };
X['view.clearSelectedArtboardGuides'] = { on: (A) => pbSel(A).some((c) => c.pb.guias?.length), run: (A) => { for (const c of pbSel(A)) c.pb = { ...c.pb, guias: [] }; A.palco.pedir(); A.registrar('Limpar guias da prancheta'); } };
/** Novo layout de guias numa prancheta: troca as guias dela (objeto novo, o histórico guarda o anterior). */
export function guiasNaPrancheta(A, v, todas) { for (const c of todas ? D.pranchetas(A.d) : pbSel(A)) c.pb = { ...c.pb, guias: [...(v.x ? [] : c.pb.guias || []), ...layoutGuias(c.pb.w, c.pb.h, v)] }; A.ver.guiasPb = true; }

// ---------- Visualização do pincel: a ponta atual num quadro no canto da tela, enquanto uma ferramenta de pintura está ativa
export function desenharPreviaPincel(A, g, p) {
  if (!A.ver?.previaPincel) return; const t = A.casca.ferramenta(), o = A.op[t]; if (!o || o.r == null || o.dur == null) return;
  const S = 96, x0 = 12, y0 = p.h - S - 12, cx = x0 + S / 2, cy = y0 + S / 2, r = Math.min(S / 2 - 8, Math.max(2, o.r * Math.min(1, 40 / o.r))), ry = r * (o.red ?? 100) / 100;
  g.save(); g.fillStyle = 'rgba(30,30,30,.82)'; g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.beginPath(); g.roundRect?.(x0 + 0.5, y0 + 0.5, S, S, 6) ?? g.rect(x0 + 0.5, y0 + 0.5, S, S); g.fill(); g.stroke();
  g.save(); g.translate(cx, cy); g.rotate((-(o.ang || 0) * Math.PI) / 180); g.scale(1, Math.max(0.01, ry / r)); const gr = g.createRadialGradient(0, 0, r * Math.min(0.99, o.dur), 0, 0, r); gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill(); g.restore();
  g.fillStyle = 'rgba(255,255,255,.85)'; g.font = '10px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText(`${Math.round(o.r * 2)} px · ${Math.round(o.dur * 100)}%`, cx, y0 + S - 6); g.restore();
}
X['view.show.brushPreview'] = { on: doc, ck: (A) => !!A.ver?.previaPincel, run: (A) => { A.ver.previaPincel = !A.ver.previaPincel; A.palco.pedir(); } };

// ---------- Desfoque de demarcador: o filtro recebe as polilinhas do demarcador ativo
/** Polilinhas (coordenadas da imagem) do demarcador ativo; sem demarcador, uma linha horizontal pelo meio. */
export function linhasDemarcador(A) { const k = A.camAtivo?.() || A.d.caminhos?.[A.d.caminhos.length - 1], l = (k?.subs || []).filter((s) => s.p.length > 1).map((s) => { const q = C.achatar(s, 0.5).map((z) => [z[0], z[1]]); if (s.f && q.length) q.push([...q[0]]); return q; }); return l.length ? l : [[[0, A.d.h / 2], [A.d.w, A.d.h / 2]]]; }
FILTROS['blurGallery.pathBlur'].extra = (A) => ({ linhas: linhasDemarcador(A) });
FILTROS['render.flame'].extra = (A) => { const k = A.camAtivo?.() || A.d.caminhos?.[A.d.caminhos.length - 1]; return { linhas: k?.subs?.length ? linhasDemarcador(A) : [[[A.d.w * 0.1, A.d.h * 0.92], [A.d.w * 0.9, A.d.h * 0.92]]] }; };

// Camada › Mascarar todos os objetos: um grupo com uma cópia da camada por objeto achado, cada uma com a máscara dele.
X['layer.maskAllObjects'] = { on: (A) => !!A.c?.px && !A.c.filhos && !A.c.txt, nota: 'Por cor e contraste com o fundo, sem rede neural: acha até 12 objetos.', run: async (A) => {
  const c = A.c, d = A.d; let ms; try { ms = await A.processar('segmentar', '', D.comporCamada(d, c), d.w, d.h, { modo: 'objetos' }); } catch (e) { return A.erro(e); }
  if (A.d !== d) return; if (!ms?.length) return A.aviso('Não encontrei objetos nesta camada.');
  const g = D.camada({ tipo: 'grupo', nome: 'Objetos', filhos: [] }); ms.forEach((m, i) => { const q = D.duplicar(c, ''); q.nome = `Objeto ${i + 1}`; const p = new Plano(1, 0); p.gravar(0, 0, d.w, d.h, m); q.mask = p; q.mx = q.my = 0; q.maskOn = true; g.filhos.push(q); });
  D.inserir(d, g, c.id); d.ativas = [g.id]; A.mudou(); A.registrar('Mascarar todos os objetos'); return ms.length;
} };
X['edit.perspectiveWarp'] = { on: (A) => !!A.c?.px && !A.c.filhos && !A.c.txt && !A.c.trava?.t, nota: 'Um plano por vez: encaixe os cantos em Layout e arraste em Deformar.', run: (A) => distorcaoPerspectiva(A) };

export const COMANDOS6 = X;
