// Fila do Taliesin (decisão #114): painel à direita que recebe faixas e filmes arrastados da biblioteca, reordena por
// arrastar (ou ⌥↑/⌥↓ pelo teclado), mostra a duração total, repete um/todos, embaralha, salva como lista interna ou .m3u,
// limpa e tem modo compacto. O estado (S.fila, S.i, S.ordem…) é do player; aqui só se mexe nele pelas funções abaixo.
import { invoke, pickSave } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, ask } from '../util.js';
import { icon } from '../icons.js';
import { popMenu } from '../desktop/menu.js';
import { fmtTempo, fmtLonga, duracaoFila, embaralhar, mover, inserir, itemFila, tipoMidia } from './taliesin-core.js';
import { MIME } from './taliesin-bib.js';

/** `h` = { S, ico(nome), carregar(i), parar(), salvarPrefs() } */
export function criarFila(h) {
  const { S } = h;
  const node = el('aside', { class: 'tl-fila', 'aria-label': 'Fila' });
  let alvo = -1; // posição de soltura

  const reembaralhar = () => { S.ordem = S.aleatorio ? embaralhar(S.fila.length, Math.max(0, S.i)) : null; };
  function aplicar({ lista, atual }) { S.fila = lista; S.i = atual; reembaralhar(); pintar(); }

  /** Põe itens na fila: `seguir` = logo depois do que está tocando; senão no fim. */
  function adicionar(itens, seguir = false, em = null) {
    if (!itens.length) return;
    const pos = em ?? (seguir && S.i >= 0 ? S.i + 1 : S.fila.length);
    aplicar(inserir(S.fila, itens, pos, S.i));
    if (S.i < 0) h.carregar(0);
    else h.aviso?.(seguir ? `A seguir: ${itens[0].title}${itens.length > 1 ? ` e mais ${itens.length - 1}` : ''}` : `${itens.length} na fila`);
  }

  function tirar(k) {
    const tocando = k === S.i;
    S.fila.splice(k, 1);
    if (k < S.i) S.i--;
    if (tocando) { if (S.fila[S.i]) h.carregar(S.i); else { S.i = -1; h.parar(); } }
    reembaralhar(); pintar();
  }

  async function limpar() {
    if (S.fila.length > 1 && !(await confirmBox(`Tirar os ${S.fila.length} itens da fila? (os arquivos não são apagados)`, { ok: 'Limpar' }))) return;
    S.fila = []; S.i = -1; S.ordem = null; h.parar(); pintar();
  }

  async function salvarLista() {
    if (!S.fila.length) return toast('A fila está vazia.', true);
    const n = await ask('Nome da lista', { ok: 'Salvar' });
    if (!n?.trim()) return;
    try { await invoke('tl_playlist_save', { id: null, name: n, itens: S.fila.map((x) => ({ path: x.path, title: x.title, dur: x.dur || 0 })) }); toast(`Lista “${n.trim()}” salva.`); } catch (e) { toast(errMsg(e), true); }
  }
  async function exportarM3u() {
    if (!S.fila.length) return toast('A fila está vazia.', true);
    const p = await pickSave('Fila.m3u8', [{ name: 'Lista M3U', extensions: ['m3u8', 'm3u'] }]).catch(() => null);
    if (!p) return;
    try { const f = await invoke('tl_m3u_save', { path: p, itens: S.fila.map((x) => ({ path: x.path, title: x.title, dur: x.dur || 0 })) }); toast(`Lista salva em ${f.split('/').pop()}.`); } catch (e) { toast(errMsg(e), true); }
  }

  function pintar() {
    node.hidden = !S.filaAberta;
    node.classList.toggle('compacta', !!S.compacto);
    h.aoMudar?.();
    if (!S.filaAberta) return;
    const { secs, faltam } = duracaoFila(S.fila);
    const rep = el('button', { class: 'tl-b' + (S.repetir !== 'nao' ? ' on' : ''), 'aria-label': `Repetir: ${{ nao: 'desligado', todos: 'toda a fila', um: 'este item' }[S.repetir]}`, title: { nao: 'Repetir: desligado', todos: 'Repetir a fila', um: 'Repetir este' }[S.repetir],
      onclick: () => { S.repetir = { nao: 'todos', todos: 'um', um: 'nao' }[S.repetir]; pintar(); } }, h.ico('repetir'), S.repetir === 'um' ? el('sup', { text: '1' }) : null);
    const ale = el('button', { class: 'tl-b' + (S.aleatorio ? ' on' : ''), 'aria-label': 'Aleatório', 'aria-pressed': String(S.aleatorio), onclick: () => { S.aleatorio = !S.aleatorio; reembaralhar(); pintar(); } }, h.ico('aleatorio'));
    const mais = el('button', { class: 'tl-b', 'aria-label': 'Mais opções da fila', text: '⋯', onclick: (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      popMenu(r.right - 220, r.bottom + 4, [
        { label: 'Salvar como lista…', disabled: !S.fila.length, action: salvarLista },
        { label: 'Exportar .m3u…', disabled: !S.fila.length, action: exportarM3u },
        { label: 'Adicionar arquivos…', action: async () => {
          const p = await window.__TAURI__.dialog.open({ multiple: true }).catch(() => null);
          const v = (Array.isArray(p) ? p : p ? [p] : []).filter((x) => tipoMidia(x).kind);
          adicionar(v.map(itemFila));
        } },
        'sep',
        { label: 'Modo compacto', checked: !!S.compacto, action: () => { S.compacto = !S.compacto; h.salvarPrefs(); pintar(); } },
        { label: 'Limpar a fila', disabled: !S.fila.length, action: limpar },
      ]);
    } });
    const lista = el('ol', { class: 'tl-fila-lista', 'aria-label': 'Itens da fila' });
    S.fila.forEach((x, k) => lista.append(linha(x, k)));
    if (!S.fila.length) lista.append(el('li', { class: 'tl-fila-vazia muted', text: 'Arraste faixas ou filmes da biblioteca para cá.' }));
    clear(node).append(
      el('div', { class: 'tl-fila-cab' }, el('strong', { text: 'Fila' }), rep, ale, mais),
      el('div', { class: 'tl-fila-total muted', text: S.fila.length ? `${S.fila.length} ${S.fila.length === 1 ? 'item' : 'itens'} · ${fmtLonga(secs)}${faltam ? ` + ${faltam} sem duração` : ''}` : 'Vazia' }),
      lista);
    lista.querySelector('li.atual')?.scrollIntoView({ block: 'nearest' });
  }

  function linha(x, k) {
    const li = el('li', { class: (k === S.i ? 'atual' : ''), draggable: 'true', 'data-k': String(k) },
      el('button', { class: 'tl-fila-item', 'aria-current': k === S.i ? 'true' : null, title: x.title, onclick: () => h.carregar(k),
        onkeydown: (e) => {
          if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
            e.preventDefault(); e.stopPropagation();
            const para = e.key === 'ArrowUp' ? k - 1 : k + 2;
            if (para < 0 || para > S.fila.length) return;
            aplicar(mover(S.fila, k, para, S.i));
            node.querySelector(`li[data-k="${e.key === 'ArrowUp' ? k - 1 : k + 1}"] .tl-fila-item`)?.focus();
          } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); tirar(k); node.querySelector(`li[data-k="${Math.min(k, S.fila.length - 1)}"] .tl-fila-item`)?.focus(); }
        } },
      S.compacto ? null : (x.cover ? el('img', { class: 'tl-fila-capa', src: window.__TAURI__.core.convertFileSrc(x.cover), alt: '', draggable: 'false' }) : el('span', { class: 'tl-fila-capa vazia', 'aria-hidden': 'true' }, icon(x.kind === 'audio' ? 'musica' : 'filme', { size: 16 }))),
      el('span', { class: 'tx' }, el('span', { class: 't', text: x.title }), S.compacto || !x.sub ? null : el('span', { class: 's muted', text: x.sub })),
      el('span', { class: 'd muted', text: x.dur ? fmtTempo(x.dur) : '' }),
      x.playable === 0 || (!tipoMidia(x.path).toca && !/\.mkv$/i.test(x.path)) ? el('span', { class: 'x', title: 'Formato sem suporte', text: '!' }) : null),
      el('button', { class: 'tl-b peq', 'aria-label': `Tirar ${x.title} da fila`, title: 'Tirar da fila (Delete)', text: '×', onclick: () => tirar(k) }));
    li.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-taliesin-fila', String(k)); e.dataTransfer.effectAllowed = 'move'; li.classList.add('arrastando'); });
    li.addEventListener('dragend', () => li.classList.remove('arrastando'));
    return li;
  }

  // soltar: reordenar (de dentro) ou inserir (da biblioteca, do Acervo)
  const posDe = (e) => {
    const lis = [...node.querySelectorAll('.tl-fila-lista li[data-k]')];
    for (const li of lis) { const r = li.getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) return +li.dataset.k; }
    return S.fila.length;
  };
  node.addEventListener('dragover', (e) => {
    const t = e.dataTransfer.types;
    if (!t.includes('text/x-taliesin-fila') && !t.includes(MIME) && !t.includes('text/plain')) return;
    e.preventDefault(); e.stopPropagation();
    e.dataTransfer.dropEffect = t.includes('text/x-taliesin-fila') ? 'move' : 'copy';
    const k = posDe(e);
    if (k !== alvo) { alvo = k; node.querySelectorAll('.tl-fila-lista li').forEach((li) => li.classList.toggle('antes', +li.dataset.k === k)); node.classList.toggle('fim', k === S.fila.length); }
  });
  node.addEventListener('dragleave', (e) => { if (!node.contains(e.relatedTarget)) limparAlvo(); });
  const limparAlvo = () => { alvo = -1; node.querySelectorAll('li.antes').forEach((li) => li.classList.remove('antes')); node.classList.remove('fim'); };
  node.addEventListener('drop', (e) => {
    e.preventDefault(); e.stopPropagation();
    const k = posDe(e); limparAlvo();
    const de = e.dataTransfer.getData('text/x-taliesin-fila');
    if (de !== '') return aplicar(mover(S.fila, +de, k, S.i));
    let itens = [];
    try { itens = JSON.parse(e.dataTransfer.getData(MIME) || '[]'); } catch { itens = []; }
    if (!itens.length) itens = e.dataTransfer.getData('text/plain').split('\n').map((s) => s.trim()).filter((s) => s.startsWith('/') && tipoMidia(s).kind).map(itemFila);
    if (itens.length) adicionar(itens, false, k);
  });

  return { node, pintar, adicionar, limpar };
}
