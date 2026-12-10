// Busca de comandos dos menus (comum aos editores do Estúdio).
import { el, clear } from '../util.js';
import { janela } from './ui.js';
import { achatar, podeRodar, semFora } from './shell-core.js';
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export function buscarComandos(A, menus, cmds) {
  const l = achatar(menus.map((m) => ({ ...m, items: semFora(m.items, cmds) }))).map((i) => ({ i, t: [...i.caminho, i.label].join(' › '), n: norm([...i.caminho, i.label].join(' ')) })), li = el('div', { class: 'es-lista', style: 'height:320px' }), q = el('input', { class: 'es-busca', placeholder: 'Digite o nome de um comando', 'aria-label': 'Pesquisar comandos', oninput: () => { k = 0; pinta(); } }); let k = 0, r = [];
  const vai = (x) => { if (!podeRodar(x.i, cmds, A)) return; j.fechar(); A.casca.focar(); cmds[x.i.id].run(A, x.i.args); };
  const pinta = () => { const p = norm(q.value).split(/\s+/).filter(Boolean); r = l.filter((x) => p.every((w) => x.n.includes(w))).slice(0, 60); clear(li); r.forEach((x, i) => { const ok = podeRodar(x.i, cmds, A); li.append(el('div', { class: 'es-li' + (i === k ? ' on' : ''), style: ok ? null : 'opacity:.45', onclick: () => vai(x) }, el('span', { class: 'nm', text: x.t }), x.i.kbd ? el('span', { class: 'muted', text: x.i.kbd }) : null)); }); };
  q.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); k = Math.max(0, Math.min(r.length - 1, k + (e.key === 'ArrowDown' ? 1 : -1))); pinta(); li.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); } else if (e.key === 'Enter' && r[k]) { e.preventDefault(); vai(r[k]); } else if (e.key === 'Escape') { e.preventDefault(); j.fechar(); A.casca.focar(); } e.stopPropagation(); });
  const j = janela(A.host, 'Pesquisar comandos', el('div', {}, q, li), { larg: 480 }); pinta(); q.focus();
}
