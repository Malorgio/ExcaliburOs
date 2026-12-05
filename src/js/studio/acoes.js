// Ações: grava comandos de menu e de atalho, com as respostas dos diálogos, e repete tudo depois.
import { el, clear, confirmBox } from '../util.js';
import { btnIcone, dialogo, gravador } from './ui.js';
import { I } from './icones.js';

const K = (id) => `studio-${id}-acoes`;
export const lerAcoes = (id) => { try { return JSON.parse(localStorage.getItem(K(id))) || []; } catch { return []; } };
const guardar = (id, l) => localStorage.setItem(K(id), JSON.stringify(l));
/** Comandos que não fazem sentido repetir (janelas, vista, desfazer, arquivos e as próprias ações). */
export const gravavel = (cid) => !/^(window|view|help|workspace|ui)\b|^edit\.(undo|redo|toggle|preferences|keyboard|menus|checkSpelling)|^file\.(?!place)|^x\.aba/.test(cid);

/** Liga a gravação ao editor: a casca chama A.aoExecutar antes de cada comando. */
export function ligarAcoes(A, id, rotulo) {
  A.acoes = { id, gravando: null };
  A.aoExecutar = (cid, args) => { const g = A.acoes.gravando; if (!g || !gravavel(cid)) { gravador.on = null; return; } const p = { id: cid, ...(args !== undefined ? { args } : {}), r: rotulo(cid, args), d: [] }; g.passos.push(p); gravador.on = p.d; A.casca.atualizar(); };
}
/** Repete os passos. Para no primeiro que não puder rodar e diz qual foi. */
export async function tocar(A, cmds, ac) {
  for (const p of ac.passos) {
    if (p.off) continue; const c = cmds[p.id]; if (!c || (c.on && !c.on(A, p.args))) throw new Error(`“${ac.nome}” parou em “${p.r}”: o comando não está disponível agora.`);
    gravador.fila = JSON.parse(JSON.stringify(p.d)); try { await c.run(A, p.args); } finally { gravador.fila = null; }
  }
}

/** Painel Ações. `cmds()` devolve os comandos do editor. */
export const painelAcoes = (id, cmds) => (no, A) => {
  let sel = 0, rodando = false; const li = el('div', { class: 'es-lista' }), pe = el('div', { class: 'es-linha', style: 'justify-content:flex-end' }); no.append(li, pe);
  const muda = (f) => { const l = lerAcoes(id); f(l); guardar(id, l); pintar(); };
  const gravar = () => { const g = A.acoes.gravando; if (g) { A.acoes.gravando = null; gravador.on = null; muda((l) => { if (l[g.i]) l[g.i].passos = g.passos; }); } else { const a = lerAcoes(id)[sel]; if (!a) return nova(); A.acoes.gravando = { i: sel, passos: [...a.passos] }; pintar(); } };
  const nova = async () => { const l = lerAcoes(id), v = await dialogo(A.host, { titulo: 'Nova ação', ok: 'Gravar', campos: [{ k: 'n', tipo: 'texto', rotulo: 'Nome', padrao: `Ação ${l.length + 1}` }] }); if (!v) return; muda((x) => x.push({ nome: v.n, passos: [], aberta: true })); sel = l.length; A.acoes.gravando = { i: sel, passos: [] }; pintar(); };
  const roda = async () => { const a = lerAcoes(id)[sel]; if (!a || rodando || !A.s) return; rodando = true; pintar(); try { await tocar(A, cmds(), a); } catch (e) { A.erro(e); } rodando = false; pintar(); };
  const pintar = () => {
    const g = A.acoes.gravando, l = lerAcoes(id); clear(li); clear(pe); if (!l.length) li.append(el('p', { class: 'muted es-nota', text: 'Nenhuma ação. Crie uma, grave os comandos e repita em outras imagens.' }));
    l.forEach((a, i) => {
      const ps = g?.i === i ? g.passos : a.passos; li.append(el('div', { class: 'es-li' + (i === sel ? ' on' : ''), onclick: () => { if (g) return; sel = i; pintar(); }, ondblclick: async () => { const v = await dialogo(A.host, { titulo: 'Renomear ação', campos: [{ k: 'n', tipo: 'texto', rotulo: 'Nome', padrao: a.nome }] }); if (v?.n) muda((x) => { x[i].nome = v.n; }); } }, btnIcone(a.aberta ? '<path d="M6 9l6 6 6-6"/>' : '<path d="M9 6l6 6-6 6"/>', a.aberta ? 'Recolher' : 'Mostrar passos', (e) => { e.stopPropagation(); muda((x) => { x[i].aberta = !x[i].aberta; }); }), el('span', { class: 'nm', text: a.nome }), el('span', { class: 'muted', text: g?.i === i ? 'gravando' : String(ps.length) })));
      if (a.aberta || g?.i === i) ps.forEach((p, j) => li.append(el('label', { class: 'es-li', style: 'padding-left:28px' }, el('input', { type: 'checkbox', checked: !p.off, disabled: !!g, 'aria-label': 'Executar este passo', onchange: (e) => muda((x) => { x[i].passos[j].off = !e.target.checked; }) }), el('span', { class: 'nm', text: p.r }), g ? null : btnIcone(I.lixo, 'Excluir passo', (e) => { e.preventDefault(); muda((x) => x[i].passos.splice(j, 1)); }))));
    });
    pe.append(btnIcone(g ? '<rect x="7" y="7" width="10" height="10"/>' : '<circle cx="12" cy="12" r="5" fill="currentColor"/>', g ? 'Parar gravação' : 'Gravar na ação escolhida', gravar, { class: g ? 'on' : '' }), btnIcone('<path d="M8 5l11 7-11 7z"/>', 'Executar ação', roda, { disabled: !!g || rodando || null }), btnIcone(I.novo || '<path d="M12 5v14M5 12h14"/>', 'Nova ação', nova, { disabled: !!g || null }), btnIcone(I.lixo, 'Excluir ação', async () => { const a = l[sel]; if (a && !g && (await confirmBox(`Excluir a ação “${a.nome}”?`, { ok: 'Excluir', danger: true }))) { muda((x) => x.splice(sel, 1)); sel = 0; } }, { disabled: !!g || null }));
  };
  return { atualizar: pintar };
};
