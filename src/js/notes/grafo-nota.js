// Grafo da nota aberta (decisão #239): a nota no centro e, dos lados, o que se liga a ela nas Notas, na Agenda, no Fluxo,
// nos contatos e nos arquivos, com o motivo de cada ligação. Calculado na hora pelo Rust; sem timer. Os itens são botões
// de verdade (teclado e leitor de tela); as linhas são um SVG decorativo. Estreito, vira uma lista.
import { invoke } from '../api.js';
import { el, clear, errMsg } from '../util.js';
import { iconSvg } from '../windows/registry.js';
import { agrupar, dividir, curva, detalhe } from './grafo-core.js';

const APP = { nota: 'notes', evento: 'agenda', lembrete: 'agenda', cartao: 'fluxo', arquivo: 'files' };
const PESSOA = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.6"/><path d="M5 19.5c.8-3.6 3.5-5.5 7-5.5s6.2 1.9 7 5.5"/></svg>';
const ico = (tipo) => { const s = el('span', { class: 'gn-ico', 'aria-hidden': 'true' }); s.innerHTML = tipo === 'pessoa' ? PESSOA : iconSvg(APP[tipo]); return s; }; // SVG estático

/** acoes: { nota(item), evento(item), lembrete(item), cartao(item), arquivo(item) }. `centro`: { path } ou { pessoa }. */
export function grafoNota(acoes) {
  const no = el('div', { class: 'gn' });
  let centro = null, pilha = [], vez = 0, meio = null;
  const olho = new ResizeObserver(() => linhas());
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'gn-linhas'); svg.setAttribute('aria-hidden', 'true');

  function linhas() {
    svg.replaceChildren();
    if (!meio?.isConnected || getComputedStyle(svg).display === 'none') return;
    const b = no.firstElementChild.getBoundingClientRect(), c = meio.getBoundingClientRect(), cy = c.top + c.height / 2 - b.top;
    for (const i of no.querySelectorAll('.gn-i')) {
      const r = i.getBoundingClientRect(), esq = r.right <= c.left, p = document.createElementNS(NS, 'path');
      p.setAttribute('d', curva((esq ? c.left : c.right) - b.left, cy, (esq ? r.right : r.left) - b.left, r.top + r.height / 2 - b.top));
      svg.append(p); i._linha = p;
    }
  }
  const acende = (b, on) => b._linha?.classList.toggle('on', on);

  function item(i) {
    const d = detalhe(i), falta = i.tipo === 'nota' && !i.path;
    const b = el('button', { type: 'button', class: 'gn-i' + (falta ? ' falta' : ''), title: `${i.titulo}\n${i.motivo}`, onclick: () => agir(i),
      onmouseenter: () => acende(b, true), onmouseleave: () => acende(b, false), onfocus: () => acende(b, true), onblur: () => acende(b, false) },
    ico(i.tipo), el('span', { class: 'gn-tx' }, el('b', { text: i.titulo }), d ? el('span', { text: d }) : null, el('span', { class: 'gn-pq', text: i.motivo })));
    return b;
  }
  function agir(i) {
    if (i.tipo === 'pessoa') return ir({ pessoa: i.titulo });
    if (i.tipo === 'nota' && i.path) return ir({ path: i.path });
    acoes[i.tipo]?.(i);
  }
  /** Troca o centro e guarda o anterior para o Voltar. */
  async function ir(novo) { if (centro) pilha.push(centro); await mostrar(novo); }
  async function voltar() { const p = pilha.pop(); if (p) await mostrar(p); }

  async function mostrar(novo, { zerar = false } = {}) {
    const minha = ++vez; centro = novo; if (zerar) pilha = [];
    if (novo.path) await acoes.centrar?.(novo.path);
    let v;
    try { v = await invoke('grafo_vizinhos', novo); } catch (e) { if (minha === vez) clear(no).append(el('p', { class: 'muted gn-vazio', role: 'alert', text: errMsg(e) })); return; }
    if (minha !== vez) return;
    const grupos = agrupar(v.itens, v.mais), [a, b] = dividir(grupos);
    const lado = (gs, k) => el('div', { class: 'gn-lado ' + k }, ...gs.map((g) => el('section', { 'aria-label': g.nome }, el('h4', { text: g.nome }), ...g.itens.map(item), g.mais ? el('p', { class: 'muted gn-mais', text: `e mais ${g.mais}` }) : null)));
    meio = el('div', { class: 'gn-meio' }, ico(novo.path ? 'nota' : 'pessoa'), el('b', { text: v.nome }), pilha.length ? el('button', { type: 'button', class: 'btn', text: 'Voltar', onclick: voltar }) : null);
    const palco = el('div', { class: 'gn-palco' + (grupos.length ? '' : ' so') }, svg, lado(a, 'esq'), meio, lado(b, 'dir'));
    clear(no).append(palco);
    if (!grupos.length) palco.append(el('p', { class: 'muted gn-vazio', text: novo.path ? 'Nada se liga a esta nota ainda. Escreva [[Nome]] para ligar outra nota, ou cite o nome dela num compromisso ou cartão.' : 'Nada cita esta pessoa ainda.' }));
    if (v.parcial) no.append(el('p', { class: 'muted gn-nota', text: 'A busca de arquivos parou para não demorar: pode faltar algum.' }));
    olho.disconnect(); olho.observe(palco); linhas();
  }
  return { no, mostrar, parar: () => { vez++; olho.disconnect(); } };
}
