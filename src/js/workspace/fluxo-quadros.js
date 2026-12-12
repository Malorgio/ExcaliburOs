// Fluxo › telas trazidas do trello-clone (knowankit/trello-clone, MIT; decisão #47), reescritas em JS puro:
//   tela inicial "Quadros" (grade de quadros com fundo + "Criar novo quadro"), janela de criação com fundo e modelo,
//   página "Modelos" e a gaveta "Alterar fundo". O Unsplash do original virou uma galeria local (nada sai da máquina);
//   login/JWT, MongoDB e convites por e-mail não existem aqui: o Fluxo é local (SQLite, fluxo.rs) e a equipe entra por
//   um servidor do Arauto na mesma rede (decisão #233).
// DOM só por el(); fundo por classe ou imagem da lista fechada (fundo() em fluxo-core.js; o Rust valida de novo).
import { usarCss, el, clear } from '../util.js';
usarCss('sob-demanda/lateral'); // trilha lateral no padrão comum (decisão #192)
import { fundo } from './fluxo-core.js';

const COR = { verde: 'Verde', amarelo: 'Amarelo', laranja: 'Laranja', vermelho: 'Vermelho', roxo: 'Roxo', azul: 'Azul', celeste: 'Celeste', lima: 'Lima', rosa: 'Rosa', preto: 'Cinza' };
const NOME_FUNDO = { brumas: 'Brumas', floresta: 'Floresta', mares: 'Marés', ondas: 'Ondas', poente: 'Poente' };

/** Aplica o fundo num elemento (classe da cor ou imagem da galeria). */
export function aplicarFundo(node, bg, base) {
  const f = fundo(bg);
  node.className = [base, f.cls].filter(Boolean).join(' ');
  node.style.backgroundImage = f.url ? `url("${f.url}")` : '';
}

const amostra = (bg, extra = {}) => { const n = el('span', extra); aplicarFundo(n, bg, 'fxq-amostra' + (extra.class ? ' ' + extra.class : '')); return n; };

/** Seletor de fundo (fotos da galeria + cores), usado na criação e na gaveta. */
function seletorFundo(galeria, atual, escolher) {
  const opcao = (bg, rotulo) => {
    const b = el('button', { class: 'fxq-opcao' + (bg === atual ? ' on' : ''), 'aria-label': rotulo, 'aria-pressed': String(bg === atual), title: rotulo, onclick: () => escolher(bg) });
    aplicarFundo(b, bg, 'fxq-opcao' + (bg === atual ? ' on' : ''));
    return b;
  };
  return el('div', { class: 'fxq-seletor' },
    el('div', { class: 'fx-sub', text: 'Fotos' }),
    el('div', { class: 'fxq-fotos' }, ...galeria.fundos.map((n) => opcao('img:' + n, NOME_FUNDO[n] || n))),
    el('div', { class: 'fx-sub', text: 'Cores' }),
    el('div', { class: 'fxq-cores' }, opcao('', 'Padrão'), ...galeria.cores.map((c) => opcao(c, COR[c] || c))));
}

/**
 * Tela inicial. `ops`: { boards, galeria, aba ('quadros'|'modelos'), abrir(id), criar({title, modelo, bg}), trocarAba(aba) }
 */
export function telaQuadros(main, ops) {
  const { boards, galeria } = ops;
  const tile = (b) => {
    const t = el('button', { class: 'fxq-tile', 'aria-label': `Abrir o quadro ${b.title}`, onclick: () => ops.abrir(b.id) }, el('span', { class: 'fxq-tile-t', text: b.title }),
      b.share ? el('span', { class: 'fxq-tile-s', title: b.share.mine ? 'Compartilhado por você' : `Compartilhado por ${b.share.owner_name}`, text: `Compartilhado · ${b.share.server_name}` }) : null);
    aplicarFundo(t, b.bg || 'azul', 'fxq-tile');
    return t;
  };
  const novo = el('button', { class: 'fxq-tile fxq-novo', onclick: () => janelaCriar(main, ops) }, el('span', { text: 'Criar novo quadro' }));
  const aba = (id, t) => el('button', { class: 'fxq-aba' + (ops.aba === id ? ' on' : ''), 'aria-current': ops.aba === id ? 'page' : null, text: t, onclick: () => ops.trocarAba(id) });
  const conteudo = ops.aba === 'modelos'
    ? el('section', { class: 'fxq-sec' },
      el('h2', { text: 'Modelos' }),
      el('p', { class: 'muted', text: 'Comece com listas prontas. Você pode renomear, mover e apagar tudo depois.' }),
      el('div', { class: 'fxq-modelos' }, ...galeria.modelos.map(([id, nome, listas], i) => {
        const bg = 'img:' + galeria.fundos[i % galeria.fundos.length];
        return el('article', { class: 'fxq-modelo' },
          amostra(bg, { class: 'fxq-modelo-capa' }),
          el('div', { class: 'fxq-modelo-corpo' }, el('strong', { text: nome }), el('span', { class: 'muted', text: listas.join(' · ') }),
            el('button', { class: 'btn', text: 'Usar este modelo', onclick: () => janelaCriar(main, ops, { modelo: id, bg, title: nome }) })));
      })))
    : el('section', { class: 'fxq-sec' },
      el('h2', { text: 'Seus quadros' }),
      el('div', { class: 'fxq-grade' }, ...boards.map(tile), novo),
      boards.length ? null : el('p', { class: 'muted', text: 'Organize tarefas em quadros com listas e cartões. Tudo fica neste computador até você compartilhar.' }));
  clear(main).append(el('div', { class: 'fxq' },
    el('nav', { class: 'fxq-lado', 'aria-label': 'Fluxo' }, aba('quadros', 'Quadros'), aba('modelos', 'Modelos')),
    conteudo));
}

/** Janela "Criar quadro" (como o modal do trello-clone): título, fundo e modelo, com prévia. */
export function janelaCriar(main, ops, inicial = {}) {
  const { galeria } = ops;
  let bg = inicial.bg ?? 'img:' + (galeria.fundos[0] || ''), modelo = inicial.modelo || 'kanban';
  const titulo = el('input', { value: inicial.title || '', placeholder: 'Ex.: Lançamento do site', 'aria-label': 'Título do quadro', maxlength: '120' });
  const previa = el('div', { class: 'fxq-previa' });
  const pintarPrevia = () => {
    const listas = galeria.modelos.find((m) => m[0] === modelo)?.[2] || [];
    aplicarFundo(previa, bg, 'fxq-previa');
    clear(previa).append(...listas.slice(0, 4).map(() => el('span', { class: 'fxq-previa-lista' })));
  };
  const seletor = el('div');
  const pintarSeletor = () => clear(seletor).append(seletorFundo(galeria, bg, (v) => { bg = v; pintarSeletor(); pintarPrevia(); }));
  const sel = el('select', { 'aria-label': 'Modelo', onchange: (e) => { modelo = e.target.value; pintarPrevia(); } },
    ...galeria.modelos.map(([id, nome]) => el('option', { value: id, text: nome, selected: id === modelo })));
  const criar = el('button', { class: 'btn primary wide', text: 'Criar', disabled: !titulo.value.trim() });
  titulo.oninput = () => { criar.disabled = !titulo.value.trim(); };
  const fechar = () => { veu.remove(); };
  criar.onclick = async () => { if (!titulo.value.trim()) return titulo.focus(); criar.disabled = true; try { await ops.criar({ title: titulo.value, modelo, bg }); fechar(); } catch { criar.disabled = false; } };
  titulo.onkeydown = (e) => { if (e.key === 'Enter' && titulo.value.trim()) criar.click(); };
  const veu = el('div', { class: 'fxq-veu', onpointerdown: (e) => { if (e.target === veu) fechar(); }, onkeydown: (e) => { if (e.key === 'Escape') { e.stopPropagation(); fechar(); } } },
    el('div', { class: 'fxq-janela', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Criar quadro' },
      el('div', { class: 'fx-pop-head' }, el('span', { text: 'Criar quadro' }), el('button', { class: 'ib', text: '×', 'aria-label': 'Fechar', onclick: fechar })),
      previa, seletor,
      el('label', { class: 'fx-field' }, el('span', { class: 'fx-sub', text: 'Título do quadro' }), titulo),
      el('label', { class: 'fx-field' }, el('span', { class: 'fx-sub', text: 'Modelo' }), sel),
      criar));
  pintarPrevia(); pintarSeletor();
  main.append(veu);
  titulo.focus();
}

/** Gaveta "Alterar fundo" do quadro (lado direito, como a do trello-clone). */
export function gavetaFundo(shell, galeria, atual, escolher) {
  shell.querySelector('.fxq-gaveta')?.remove();
  const fechar = () => g.remove();
  const g = el('aside', { class: 'fxq-gaveta', role: 'dialog', 'aria-label': 'Alterar fundo', onkeydown: (e) => { if (e.key === 'Escape') { e.stopPropagation(); fechar(); } } },
    el('div', { class: 'fx-pop-head' }, el('span', { text: 'Alterar fundo' }), el('button', { class: 'ib', text: '×', 'aria-label': 'Fechar', onclick: fechar })),
    seletorFundo(galeria, atual, async (bg) => { await escolher(bg); fechar(); }));
  shell.append(g);
  g.querySelector('button.fxq-opcao')?.focus();
}
