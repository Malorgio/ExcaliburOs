// Comandos da Foto, terceira parte: composições de camadas, lote e prévia de padrão.
import { pickFolder, pickFiles, pickSave } from '../../api.js';
import { dialogo } from '../ui.js';
import * as D from './doc.js';
import { lerAcoes, tocar } from '../acoes.js';
import { paraTela, gravarBytes, bytesDe } from './foto.js';

const X = {}, doc = (A) => !!A.s, base = (p) => p.split('/').pop().replace(/\.\w+$/, ''), arq = (s) => s.replace(/[^\p{L}\p{N} _-]/gu, '');

// ---------- composições de camadas: visibilidade, posição e aparência guardadas com nome
const foto = (d) => [...D.todas(d.camadas)].map((c) => ({ id: c.id, vis: c.vis, x: c.x, y: c.y, op: c.op, fill: c.fill, modo: c.modo, est: c.est ? JSON.parse(JSON.stringify(c.est)) : null }));
/** Aplica uma composição no documento. Camadas novas ficam como estão; as apagadas são ignoradas. */
export function aplicarComp(d, q) {
  for (const e of q.c) { const c = D.achar(d, e.id)?.c; if (!c) continue; if (q.vis) c.vis = e.vis; if (q.pos) { const dx = e.x - c.x, dy = e.y - c.y; c.x += dx; c.y += dy; if (c.maskLig !== false) { c.mx += dx; c.my += dy; } } if (q.apar && !c.fundo) Object.assign(c, { op: e.op, fill: e.fill, modo: e.modo, est: e.est ? JSON.parse(JSON.stringify(e.est)) : null }); }
}
const camposComp = (q = {}, n = 1) => [{ k: 'nome', tipo: 'texto', rotulo: 'Nome', padrao: q.nome || `Composição de camadas ${n}` }, { k: 'vis', tipo: 'caixa', rotulo: 'Visibilidade', padrao: q.vis ?? true }, { k: 'pos', tipo: 'caixa', rotulo: 'Posição', padrao: q.pos ?? true }, { k: 'apar', tipo: 'caixa', rotulo: 'Aparência (estilo, opacidade e modo)', padrao: q.apar ?? true }, { k: 'nota', tipo: 'area', rotulo: 'Comentário', padrao: q.nota || '' }];
export const COMP = {
  async nova(A) { const l = A.d.comps || [], v = await dialogo(A.host, { titulo: 'Nova composição de camadas', campos: camposComp({}, l.length + 1) }); if (!v) return; A.d.comps = [...l, { id: D.novoId(), ...v, c: foto(A.d) }]; A.d.compAt = A.d.comps[l.length].id; A.registrar('Nova composição de camadas'); },
  async opcoes(A, q) { const v = await dialogo(A.host, { titulo: 'Opções da composição', campos: camposComp(q) }); if (!v) return; A.d.comps = A.d.comps.map((x) => (x.id === q.id ? { ...x, ...v } : x)); A.registrar('Opções da composição'); },
  aplicar(A, q) { aplicarComp(A.d, q); A.d.compAt = q.id; A.mudou(); A.registrar('Aplicar composição de camadas'); },
  atualizar(A, q) { A.d.comps = A.d.comps.map((x) => (x.id === q.id ? { ...x, c: foto(A.d) } : x)); A.d.compAt = q.id; A.registrar('Atualizar composição de camadas'); },
  excluir(A, q) { A.d.comps = A.d.comps.filter((x) => x.id !== q.id); A.registrar('Excluir composição de camadas'); },
  passo(A, k) { const l = A.d.comps || [], i = l.findIndex((x) => x.id === A.d.compAt); if (l.length) COMP.aplicar(A, l[(i + k + l.length) % l.length]); },
};
X['file.export.layerCompsToFiles'] = { on: (A) => doc(A) && A.d.comps?.length > 0, run: async (A) => {
  const p = await pickSave(base(A.d.nome) + '.png', [{ name: 'PNG', extensions: ['png'] }]); if (!p) return;
  try { let n = 0; for (const q of A.d.comps) { const d = D.clonar(A.d); aplicarComp(d, q); await gravarBytes(p.replace(/\.png$/i, '') + `_${String(n++).padStart(4, '0')}_${arq(q.nome)}.png`, await bytesDe(paraTela(D.compor(d), d.w, d.h), 'image/png')); } A.aviso(`${n} arquivos exportados.`); } catch (e) { A.erro(e); }
} };

// ---------- lote: uma ação em vários arquivos
X['file.automate.batch'] = { on: () => true, run: async (A) => {
  const l = lerAcoes('foto').filter((a) => a.passos.length); if (!l.length) return A.aviso('Grave uma ação primeiro, no painel Ações.');
  const v = await dialogo(A.host, { titulo: 'Lote', ok: 'Escolher imagens…', campos: [{ k: 'a', tipo: 'lista', rotulo: 'Ação', opcoes: l.map((a, i) => [String(i), a.nome]) }, { k: 'f', tipo: 'lista', rotulo: 'Salvar como', opcoes: [['jpg', 'JPEG'], ['png', 'PNG'], ['webp', 'WebP'], ['psd', 'Documento em camadas']] }, { k: 'q', tipo: 'num', rotulo: 'Qualidade', min: 1, max: 100, padrao: 90, sufixo: '%', se: (x) => /jpg|webp/.test(x.f) }, { k: 's', tipo: 'texto', rotulo: 'Acrescentar ao nome', padrao: '' }, { tipo: 'nota', rotulo: 'Os originais não mudam. Arquivos com o mesmo nome na pasta de destino são substituídos.' }] }); if (!v) return;
  const ps = await pickFiles([{ name: 'Imagens', extensions: ['psd', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }]); if (!ps?.length) return; const dir = await pickFolder(); if (!dir) return; const erros = []; let n = 0;
  for (const p of ps) {
    const ja = A.docs.some((s) => s.path === p); if (ja) { erros.push(`${base(p)} (já está aberto)`); continue; } await A.abrir(p); if (A.s?.path !== p) { erros.push(base(p)); continue; } const s = A.s; let para = null;
    try { let d = `${dir}/${base(p)}${arq(v.s)}.${v.f}`; if (ps.includes(d)) d = `${dir}/${base(p)}${arq(v.s)} copiar.${v.f}`; await tocar(A, X._cmds(), l[+v.a]); await A.gravarEm(d, { qual: v.q / 100 }); n++; } catch (e) { erros.push(`${base(p)} (${e.message || e})`); if (/parou em/.test(e.message)) para = e; }
    s.salvo = s.hist.l[s.hist.i]; await A.fechar(A.docs.indexOf(s)); if (para && n === 0) break;
  }
  A.aviso(`${n} de ${ps.length} imagens prontas.` + (erros.length ? ` Com problema: ${erros.slice(0, 3).join('; ')}.` : ''));
} };

// ---------- visualização de padrão: a imagem se repete em volta para conferir as emendas
X['view.patternPreview'] = { on: doc, ck: (A) => !!A.ver.padrao, run: (A) => { A.ver.padrao = !A.ver.padrao; A.palco.pedir(); } };
const NOMES_EF = { dropShadow: 'Sombra projetada', outerGlow: 'Brilho externo', innerShadow: 'Sombra interna', innerGlow: 'Brilho interno', bevelEmboss: 'Chanfro e entalhe', satin: 'Acetinado', colorOverlay: 'Sobreposição de cores', gradientOverlay: 'Sobreposição de degradê', patternOverlay: 'Sobreposição de padrão', stroke: 'Traçado' };
/** Estilo de camada › Criar camada: cada efeito vira uma camada de pixels; os de dentro ficam recortados na camada. */
X['layer.layerStyle.createLayer'] = { on: (A) => !!A.c?.est && Object.values(A.c.est).some((e) => e?.on) && !A.c.fundo, run: (A) => {
  const c = A.c, r = D.efeitos(c), l = A.d.camadas, i = l.indexOf(c); if (i < 0) return A.aviso('Saia do grupo para criar as camadas do estilo.');
  const nova = (e, clip) => D.camada({ nome: `${c.nome}: ${NOMES_EF[e.n] || 'efeito'}`, px: e.p, x: c.x, y: c.y, modo: e.modo, op: e.op, clip });
  const sob = r.sob.map((e) => nova(e, false)), dentro = (e) => ['innerShadow', 'innerGlow', 'satin', 'colorOverlay', 'gradientOverlay', 'patternOverlay'].includes(e.n) || (e.n === 'stroke' && c.est.stroke?.pos === 'i'), sobre = r.sobre.map((e) => nova(e, dentro(e))); if (!sob.length && !sobre.length) return A.aviso('O estilo não desenha nada nesta camada.');
  c.est = null; l.splice(i, 1, ...sob, c, ...sobre); A.mudou(); A.registrar('Criar camadas do estilo');
} };
export const COMANDOS3 = X;
