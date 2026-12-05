// Comandos da Página, terceira parte: estilos de sumário, guias de régua e objetos não imprimíveis. Instalados por comandos.js.
import { dialogo } from '../ui.js';

const SEP = [['pontos', 'Tabulação com pontos'], ['tab', 'Tabulação'], ['espaco', 'Espaço']], NUM = [['depois', 'Depois da entrada'], ['antes', 'Antes da entrada'], ['nenhum', 'Sem número']];
/** Campos de um estilo de sumário (também usados pelo diálogo Sumário). */
export const camposToc = (A, o = {}, { TX, CX, LI }) => [TX('t', 'Título', o.t ?? 'Sumário'), ...A.d.ep.filter((e) => e.id !== 'basico').map((e) => CX('e_' + e.id, `Incluir: ${e.nome}`, o.es ? o.es.includes(e.id) : /título/i.test(e.nome))), LI('num', 'Número da página', NUM, o.num || 'depois'), LI('sep', 'Entre a entrada e o número', SEP, o.sep || 'pontos')];
export const deCampos = (A, v) => ({ t: v.t, es: A.d.ep.filter((e) => v['e_' + e.id]).map((e) => e.id), num: v.num, sep: v.sep });
/** Uma linha do sumário conforme o estilo. */
export const linhaToc = (o, t, n) => (o.num === 'nenhum' ? t : o.num === 'antes' ? `${n}${o.sep === 'espaco' ? ' ' : '\t'}${t}` : `${t}${o.sep === 'espaco' ? ' ' : '\t'}${n}`);

export function instalar3(X, { reg, doc, fim, TX, CX, LI, N }) {
  const H = { TX, CX, LI };
  reg({
    'layout.tocStyles': async (A) => {
      const l = A.d.tocEst || [], v0 = await dialogo(A.host, { titulo: 'Estilos de sumário', ok: 'Continuar', campos: [LI('i', 'Estilo', [['novo', 'Novo estilo…'], ...l.map((e, i) => [String(i), e.nome])], 'novo'), LI('a', 'Ação', [['editar', 'Criar ou editar'], ['excluir', 'Excluir']], 'editar', { se: (x) => x.i !== 'novo' })] }); if (!v0) return;
      const i = v0.i === 'novo' ? -1 : +v0.i; if (i >= 0 && v0.a === 'excluir') { A.d.tocEst = l.filter((_, j) => j !== i); return fim(A, 'Excluir estilo de sumário'); }
      const e = l[i] || {}, v = await dialogo(A.host, { titulo: i < 0 ? 'Novo estilo de sumário' : 'Editar estilo de sumário', campos: [TX('nome', 'Nome', e.nome || `Estilo de sumário ${l.length + 1}`), ...camposToc(A, e, H)] }); if (!v) return;
      const n = { nome: v.nome || 'Sem nome', ...deCampos(A, v) }; if (!n.es.length) return A.aviso('Escolha pelo menos um estilo de parágrafo.'); A.d.tocEst = i < 0 ? [...l, n] : l.map((x, j) => (j === i ? n : x)); fim(A, 'Estilo de sumário');
    },
    'layout.rulerGuides': async (A) => { const v = await dialogo(A.host, { titulo: 'Guias de régua', campos: [N('lim', 'Limite de exibição', A.d.guiaLim || 5, { min: 5, max: 4000, sufixo: '%' }), { k: 'cor', tipo: 'cor', rotulo: 'Cor', padrao: A.d.guiaCor || '#15c7ff' }, { tipo: 'nota', rotulo: 'Abaixo do limite de zoom as guias de régua somem da tela.' }] }); if (!v) return; A.d.guiaLim = v.lim; A.d.guiaCor = v.cor; fim(A, 'Guias de régua'); },
  }, doc);
}
