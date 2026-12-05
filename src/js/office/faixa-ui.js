// Faixa de opções, menus, caixas de diálogo e paleta de cores do Escritório (Planilha, Documento e Apresentação usam a mesma peça).
import { pickFile } from '../api.js';
import { el, clear, overlayHooks, toast, errMsg } from '../util.js';
import { popMenu } from '../desktop/menu.js';
import { iconeDe } from './icones.js';

const CORES = ['#000000', '#FFFFFF', '#44546A', '#536F96', '#C0504D', '#E08A3C', '#E3B341', '#6A9E5B', '#4C9AA8', '#7C5FA0'];
const PADRAO = ['#C00000', '#FF0000', '#FFC000', '#FFFF00', '#92D050', '#00B050', '#00B0F0', '#0070C0', '#002060', '#7030A0'];
const mistura = (h, alvo, q) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) * (1 - q) + alvo * q).toString(16).padStart(2, '0')).join('');
const TONS = [0, ['c', 0.8], ['c', 0.6], ['c', 0.4], ['e', 0.25], ['e', 0.5]].map((t) => (c) => (t ? mistura(c, t[0] === 'c' ? 255 : 0, t[1]) : c));

/** Painel preso a um botão; fecha ao clicar fora ou com Esc. */
export function flutuante(alvo, conteudo, aoFechar) {
  const r = alvo.getBoundingClientRect ? alvo.getBoundingClientRect() : { left: alvo.x, bottom: alvo.y, top: alvo.y };
  const n = el('div', { class: 'menu esc-flutua', role: 'dialog' }, conteudo);
  const fechar = () => { if (!n.isConnected) return; n.remove(); document.removeEventListener('pointerdown', fora, true); document.removeEventListener('keydown', tecla, true); overlayHooks.pop(); aoFechar?.(); };
  const fora = (e) => { if (!n.contains(e.target)) fechar(); };
  const tecla = (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); fechar(); } };
  overlayHooks.push();
  document.body.append(n);
  const b = n.getBoundingClientRect();
  n.style.left = Math.max(6, Math.min(r.left, innerWidth - b.width - 6)) + 'px';
  n.style.top = (r.bottom + b.height + 4 > innerHeight ? Math.max(6, r.top - b.height - 4) : r.bottom + 4) + 'px';
  setTimeout(() => document.addEventListener('pointerdown', fora, true));
  document.addEventListener('keydown', tecla, true);
  return fechar;
}

/** Paleta de cores. `vazio`: [rótulo, valor] da primeira opção ("Sem preenchimento", "Automática"). */
export function paleta(alvo, vazio, escolher) {
  const b = (c) => el('button', { class: 'esc-cor', style: `background:${c}`, title: c, 'aria-label': `Cor ${c}`, onclick: () => { fechar(); escolher(c); } });
  const outra = el('input', { type: 'color', value: '#536f96', onchange: (e) => { fechar(); escolher(e.target.value.toUpperCase()); } });
  const fechar = flutuante(alvo, el('div', { class: 'esc-paleta' },
    vazio && el('button', { class: 'it', text: vazio[0], onclick: () => { fechar(); escolher(vazio[1]); } }),
    el('small', { text: 'Cores do tema' }), el('div', { class: 'esc-cores' }, TONS.flatMap((t) => CORES.map((c) => b(t(c))))),
    el('small', { text: 'Cores padrão' }), el('div', { class: 'esc-cores' }, PADRAO.map(b)),
    el('label', { class: 'it' }, 'Mais cores… ', outra)));
}

const ROT = { name: 'Nome', sheet: 'Planilha', range: 'Intervalo', ranges: 'Intervalos', cell: 'Célula', value: 'Valor', values: 'Valores', formula: 'Fórmula', refersTo: 'Refere-se a', scope: 'Escopo', comment: 'Comentário', message: 'Mensagem', error: 'Erro', word: 'Palavra', suggestions: 'Sugestões', text: 'Texto', type: 'Tipo', id: 'Número', kind: 'Tipo', label: 'Descrição', cells: 'Células', cellsWithData: 'Células com dados', charts: 'Gráficos', tables: 'Tabelas', comments: 'Comentários', formulas: 'Fórmulas', names: 'Nomes', sheets: 'Planilhas', workbook: 'Pasta de trabalho', endOfSheet: 'Fim da planilha', priority: 'Ordem', rule: 'Regra', rules: 'Regras', replaced: 'Substituições', count: 'Quantidade', removed: 'Removidas', remaining: 'Restantes', result: 'Resultado', steps: 'Etapas', step: 'Etapa', source: 'Origem', title: 'Título', author: 'Autor', words: 'Palavras', characters: 'Caracteres', paragraphs: 'Parágrafos', lines: 'Linhas', pages: 'Páginas', slides: 'Slides', charactersWithSpaces: 'Caracteres com espaços', scenarios: 'Cenários', issues: 'Problemas', severity: 'Importância', found: 'Encontrado', converged: 'Chegou ao resultado', objective: 'Objetivo', variables: 'Variáveis', synonyms: 'Sinônimos', date: 'Data', index: 'Número', status: 'Situação', description: 'Descrição' };
const rot = (k) => ROT[k] || k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
const simples = (v) => v === null || typeof v !== 'object';
const txt = (v) => (v === true ? 'Sim' : v === false ? 'Não' : v == null || v === '' ? '—' : typeof v === 'number' ? v.toLocaleString('pt-BR', { maximumFractionDigits: 6 }) : simples(v) ? String(v) : Array.isArray(v) && v.every(simples) ? v.map(txt).join(', ') || '—' : Object.entries(v).filter(([, x]) => simples(x) && x != null).map(([k, x]) => `${rot(k)}: ${txt(x)}`).join(' · ') || Object.keys(v).join(', '));

/** Resposta do motor em forma de tabela ou lista. `botao(item, i)` põe uma ação em cada linha. */
export function resposta(r, botao) {
  if (simples(r)) return el('p', { text: r == null ? 'Feito.' : txt(r) });
  if (!Array.isArray(r)) {
    const listas = Object.entries(r).filter(([, v]) => Array.isArray(v) && v.some((x) => !simples(x))), resto = Object.entries(r).filter(([, v]) => !(Array.isArray(v) && v.some((x) => !simples(x))));
    return el('div', { class: 'esc-resposta' }, resto.length ? el('dl', {}, resto.flatMap(([k, v]) => [el('dt', { text: rot(k) }), el('dd', {}, simples(v) || Array.isArray(v) ? txt(v) : resposta(v))])) : null, listas.map(([k, v]) => [el('strong', { text: rot(k) }), resposta(v, botao)]).flat());
  }
  if (!r.length) return el('p', { class: 'muted', text: 'Nada por aqui.' });
  if (r.every(simples)) return el('ul', {}, r.map((x) => el('li', { text: txt(x) })));
  const ks = [...new Set(r.flatMap((x) => Object.keys(x || {})))].slice(0, 6);
  return el('table', { class: 'esc-tabela' }, el('thead', {}, el('tr', {}, ks.map((k) => el('th', { text: rot(k) })), botao ? el('th') : null)),
    el('tbody', {}, r.slice(0, 500).map((x, i) => el('tr', {}, ks.map((k) => el('td', { text: txt(x?.[k]) })), botao ? el('td', {}, botao(x, i)) : null))));
}

/** Janela de diálogo simples. `corpo` é um nó; devolve a função de fechar. */
export function janela(titulo, corpo, botoes = [], { aoFechar, largo } = {}) {
  const antes = document.activeElement;
  const fechar = () => { if (!fundo.isConnected) return; fundo.remove(); overlayHooks.pop(); aoFechar?.(); antes?.focus?.({ preventScroll: true }); };
  const caixa = el('form', { class: 'card esc-caixa' + (largo ? ' largo' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo, onsubmit: (e) => { e.preventDefault(); (botoes.find((b) => b.principal) || botoes[0])?.f(fechar); } },
    el('h3', { text: titulo }), el('div', { class: 'esc-caixa-corpo' }, corpo),
    el('div', { class: 'row esc-caixa-pe' }, el('button', { type: 'button', class: 'btn', text: botoes.length ? 'Cancelar' : 'Fechar', onclick: fechar }), botoes.map((b) => el('button', { type: b.principal ? 'submit' : 'button', class: 'btn' + (b.principal ? ' primary' : ''), text: b.t, onclick: b.principal ? null : () => b.f(fechar) }))));
  const fundo = el('div', { class: 'esc-fundo', onkeydown: (e) => { e.stopPropagation(); if (e.key === 'Escape') fechar(); } }, caixa);
  overlayHooks.push();
  document.body.append(fundo);
  (caixa.querySelector('input:not([type=checkbox]),select,textarea') || caixa.querySelector('button'))?.focus();
  return fechar;
}

/**
 * Abre uma caixa descrita como dados (ver planilha/menus.js).
 * c: { chamar(cmd, p), padrao(tipo, chave), depois(), importar(path), parametros(caixa, valores) }
 */
export async function abrirCaixa(d, c, extra = {}) {
  const campos = {}, saida = el('div', { class: 'esc-saida', 'aria-live': 'polite' });
  // d.acoes: [rótulo, (item, i) => [comando, parâmetros]]; a lista se atualiza depois de cada uma
  const acoes = (x, i) => el('div', { class: 'row' }, d.acoes.map(([t, f, fecha]) => el('button', { type: 'button', class: 'btn', text: t, onclick: async () => {
    try { await c.chamar(...f(x, i)); await c.depois(); if (fecha) fechar(); else if (!d.f) await manda({ ...extra, ...d.p }); } catch (e) { toast(errMsg(e), true); }
  } })));
  async function manda(p) {
    try {
      const r = await c.chamar(d.c, p);
      if (d.ver) clear(saida).append(resposta(d.mostra ? d.mostra(r) : r, d.acoes ? acoes : null));
      await c.depois(r);
      return true;
    } catch (e) { clear(saida).append(el('p', { class: 'esc-erro', text: errMsg(e) })); return false; }
  }
  const linhas = (d.f || []).map(([k, r, tipo, pad, ops]) => {
    const v = pad ?? c.padrao?.(tipo, k) ?? '';
    let i;
    if (tipo === 'op') i = el('select', {}, ops.map(([x, t]) => el('option', { value: x, text: t, selected: x === v })));
    else if (tipo === 'sim') i = el('input', { type: 'checkbox', checked: !!v });
    else if (tipo === 'longo') i = el('textarea', { rows: 5, value: v });
    else if (tipo === 'arq') i = el('input', { type: 'text', readonly: true, placeholder: 'Escolher arquivo…', onclick: async () => { const p = await pickFile([{ name: 'Arquivos', extensions: ops }]).catch(() => null); if (p) { i.value = p.split('/').pop(); i._path = p; } } });
    else i = el('input', { type: { cor: 'color', senha: 'password' }[tipo] || 'text', inputmode: tipo === 'num' ? 'decimal' : null, value: tipo === 'num' ? String(v).replace('.', ',') : v, autocomplete: 'off', spellcheck: 'false' });
    campos[k] = [i, tipo];
    return el('label', { class: tipo === 'sim' ? 'esc-sim' : 'esc-campo' }, tipo === 'sim' ? [i, r] : [el('span', { text: r }), i]);
  });
  const ler = async () => {
    const v = {};
    for (const [k, [i, tipo]] of Object.entries(campos)) v[k] = tipo === 'sim' ? i.checked : tipo === 'arq' ? (i._path ? await c.importar(i._path) : '') : i.value;
    return { ...extra, ...c.parametros(d, v) };
  };
  const fechar = janela(d.t, [linhas, d.dica ? el('p', { class: 'muted', text: d.dica }) : null, saida].flat(), d.f ? [{ t: d.ok || 'OK', principal: true, f: async (f) => {
    let p;
    try { p = await ler(); } catch (e) { clear(saida).append(el('p', { class: 'esc-erro', text: errMsg(e) })); return; }
    if (await manda(p) && !d.ver && !d.fica) f();
  } }] : [], { aoFechar: c.foco, largo: d.ver });
  if (!d.f) await manda({ ...extra, ...d.p });
}

/**
 * Faixa. guias: FAIXA; c: { agir(cmd, p), caixa(nome, p), menu(nome, item) → itens, especial(nome, item, botão), ligado(id), valor(item) }
 * Devolve { no, mostrar(contextos), marcar() }.
 */
export function criarFaixa(guias, c, arquivo) {
  const abas = el('div', { class: 'esc-abas', role: 'tablist' }), painel = el('div', { class: 'esc-faixa', role: 'tabpanel' });
  let atual = guias[0].id, visiveis = '', liga = [];
  const formas = (i) => Object.fromEntries(i.forma.split(/\s+/).filter(Boolean).map((f) => { const [k, v] = f.split(':'); return [k, v ?? true]; }));

  function itensMenu(lista) {
    return lista.map((m) => {
      if (m === 'sep') return m;
      const [label, cmd, p] = m;
      if (Array.isArray(cmd)) return { label, items: itensMenu(cmd) };
      return { label, action: () => (typeof cmd === 'function' ? cmd() : cmd.startsWith('d:') ? c.caixa(cmd.slice(2), p) : c.agir(cmd, p || {})) };
    });
  }
  const abreMenu = async (nome, i, b) => { const r = b.getBoundingClientRect(); const l = await c.menu(nome, i); if (l?.length) popMenu(r.left, r.bottom + 3, itensMenu(l)); else toast('Nada para mostrar aqui ainda.'); };

  // botões grandes partidos ao meio: a parte de cima age, a seta abre o menu
  const DIVIDIDO = /^(edit\.paste|slide\.new)$/;
  function botao(i, compacto) {
    const f = formas(i), grande = !!f.g;
    const so = compacto && !grande; // só o ícone
    const clique = () => (f.s ? c.especial(f.s, i, b) : f.d ? c.caixa(f.d) : f.m && (grande ? !DIVIDIDO.test(i.id) : !f.t && !/^(home\.mergeCenter|formulas\.autoSum|home\.accounting|home\.borders)$/.test(i.id)) ? abreMenu(f.m, i, b) : c.agir(i.id, {}));
    const campo = f.s && c.campo?.(f.s, i);
    if (campo) return campo;
    const seta = f.m && el('span', { class: 'esc-seta', 'aria-hidden': 'true', text: '⌄' });
    const b = el('button', { class: 'esc-b' + (grande ? ' g' : '') + (so ? ' so' : ''), type: 'button', title: i.falta ? `${i.rotulo}: ainda não disponível` : i.rotulo + (i.kbd ? ` (${i.kbd})` : ''), 'aria-label': i.rotulo, disabled: i.falta || null, 'data-cmd': i.id,
      onmousedown: (e) => e.preventDefault(), onclick: clique }, iconeDe(i.id, grande ? 24 : 17), so ? null : el('span', { class: 'lb', text: i.rotulo }), grande ? seta : null);
    if (f.t) liga.push([i.id, b]);
    if (!f.m || grande && !DIVIDIDO.test(i.id)) return b;
    const ab = el('button', { class: 'esc-mais', type: 'button', 'aria-label': `${i.rotulo}: mais opções`, title: 'Mais opções', onmousedown: (e) => e.preventDefault(), onclick: () => abreMenu(f.m, i, par) }, '⌄');
    if (grande) seta.remove();
    const par = el('span', { class: 'esc-par' + (grande ? ' g' : '') }, b, ab);
    return par;
  }
  function desenhar() {
    liga = [];
    const g = guias.find((x) => x.id === atual) || guias[0];
    clear(painel).append(...g.grupos.map((x) => {
      const compacto = /^(Fonte|Alinhamento|Número|Parágrafo)$/.test(x.nome);
      const grandes = x.itens.filter((i) => formas(i).g), pequenos = x.itens.filter((i) => !formas(i).g);
      return el('section', { class: 'esc-grupo', 'aria-label': x.nome }, el('div', { class: 'esc-itens' }, grandes.map((i) => botao(i)), pequenos.length ? el('div', { class: compacto ? 'esc-compacto' : 'esc-col' }, pequenos.map((i) => botao(i, compacto))) : null),
        el('footer', {}, x.nome, x.caixa ? el('button', { class: 'esc-caixinha', type: 'button', title: `Todas as opções: ${x.nome}`, 'aria-label': `Todas as opções: ${x.nome}`, onclick: () => c.caixa(x.caixa.split(':')[0]) }, '↘') : null));
    }));
    marcar();
  }
  function marcar() { for (const [id, b] of liga) { const on = !!c.ligado(id); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); } c.depoisDeMarcar?.(); }
  function mostrar(ctx = []) {
    const vis = guias.filter((g) => !g.quando || ctx.includes(g.quando)), ch = vis.map((g) => g.id).join() + atual;
    if (!vis.some((g) => g.id === atual)) atual = vis[0].id;
    if (ch !== visiveis) {
      visiveis = ch;
      clear(abas).append(el('button', { class: 'esc-aba arq', type: 'button', text: 'Arquivo', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); popMenu(r.left, r.bottom + 3, itensMenu(arquivo())); } }),
        ...vis.map((g) => el('button', { class: 'esc-aba' + (g.quando ? ' ctx' : '') + (g.id === atual ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(g.id === atual), text: g.nome, onmousedown: (e) => e.preventDefault(), onclick: () => { atual = g.id; visiveis = ''; mostrar(ctx); } })));
      desenhar();
    } else marcar();
  }
  return { abas, painel, mostrar, marcar, ir: (id, ctx) => { atual = id; visiveis = ''; mostrar(ctx); }, itensMenu };
}
