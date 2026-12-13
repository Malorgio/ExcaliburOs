// Seletor de arquivos do Acervo (decisão #226): o "Abrir…" de qualquer app mostra os lugares e as pastas do Acervo dentro
// do Excalibur, no lugar da janela do Finder. Chamado por pickFile, pickFiles e pickFolder (src/js/api.js).
import { invoke, arquivoSrc, fileSrc } from '../api.js';
import { el, clear, debounce, toast, errMsg, ask, fmtBytes, usarCss, abrirModal, fecharModal } from '../util.js';
import { iconBtn } from '../icons.js';
import { fileIconSvg, iconeGrande, fileTypeLabel } from './icons.js';
import { recentes, quando } from './recentes.js';
import * as C from './escolher-core.js';
import { LUGAR } from './lugares.js';

const PASTA = 'excalibur.escolher.pasta', VISTA = 'excalibur.escolher.vista';
const guardado = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };
const svg = (d, cls) => { const s = el('span', { class: cls, 'aria-hidden': 'true' }); s.innerHTML = d; return s; }; // SVG estático
const RELOGIO = '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>';
let aberto = null; // um de cada vez

/** Devolve o caminho, a lista de caminhos (varios) ou null se a pessoa desistir. */
export async function escolherNoAcervo({ filtros = [], varios = false, pasta = false, titulo = null } = {}) {
  if (aberto) return null;
  await Promise.all(['sob-demanda/escolher', 'sob-demanda/lateral', 'sob-demanda/icones-grandes', 'apps/files'].map(usarCss));
  const exts = pasta ? null : C.extensoes(filtros), regra = { exts, pasta };
  const S = { path: null, itens: [], i: -1, marcados: new Set(), vista: guardado(VISTA) === 'grid' ? 'grid' : 'list', lugares: [], busca: false, vez: 0, letras: '', hora: 0 };

  return new Promise((pronto) => {
    const id = 'esc' + Math.random().toString(36).slice(2, 8);
    const lado = el('nav', { class: 'esa-lado', 'aria-label': 'Lugares' });
    const busca = el('input', { type: 'search', class: 'esa-busca', placeholder: 'Buscar', 'aria-label': 'Buscar nesta pasta e nas pastas dentro dela' });
    const lista = el('div', { class: 'esa-lista', role: 'listbox', tabindex: '0', 'aria-label': 'Arquivos', 'aria-multiselectable': varios ? 'true' : null });
    const caminho = el('nav', { class: 'esa-caminho', 'aria-label': 'Caminho da pasta' });
    const resumo = el('span', { class: 'esa-resumo', role: 'status' });
    const rotulo = pasta ? 'Escolher esta pasta' : 'Abrir';
    const ok = el('button', { type: 'button', class: 'btn primary', text: rotulo, onclick: confirmar });
    const bAcima = iconBtn('arrowUp', 'Pasta acima (⌘↑)', acima);
    const vista = (v, nome, d) => { const b = el('button', { type: 'button', class: 'seg-btn', title: nome, 'aria-label': nome, 'aria-pressed': String(S.vista === v), onclick: () => { S.vista = v; guardar(VISTA, v); bG.setAttribute('aria-pressed', String(v === 'grid')); bL.setAttribute('aria-pressed', String(v === 'list')); pintar(); lista.focus(); } });
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`; return b; }; // SVG estático
    const bG = vista('grid', 'Ver em grade', '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>');
    const bL = vista('list', 'Ver em lista', '<path d="M8.5 6.5h11M8.5 12h11M8.5 17.5h11"/><path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>');
    const tipos = pasta || !exts ? null : el('span', { class: 'esa-tipos', title: [...exts].map((e) => '.' + e).join(', '), text: filtros.map((f) => f.name).filter(Boolean).join(', ') });
    const caixa = el('div', { class: 'esa', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': id },
      lado,
      el('div', { class: 'esa-corpo' },
        el('header', { class: 'esa-barra' }, bAcima, el('h2', { id, text: titulo || (pasta ? 'Escolher uma pasta' : varios ? 'Escolher arquivos' : 'Escolher um arquivo') }), busca,
          ...(pasta ? [iconBtn('folderPlus', 'Nova pasta', novaPasta)] : []), el('div', { class: 'seg', role: 'group', 'aria-label': 'Visualização' }, bG, bL)),
        lista, caminho,
        el('footer', { class: 'esa-pe' }, ...(tipos ? [tipos] : []), resumo, el('button', { type: 'button', class: 'btn', text: 'Cancelar', onclick: () => fim(null) }), ok)));
    const veu = el('div', { class: 'veu esa-veu' }, caixa);
    aberto = veu;

    function fim(r) {
      if (aberto !== veu) return;
      aberto = null; S.vez++;
      if (r && S.path) guardar(PASTA, S.path);
      fecharModal(veu); pronto(r);
    }
    const escolhidos = () => S.itens.filter((x) => S.marcados.has(x.path) && C.serve(x, regra));
    function confirmar() {
      const e = escolhidos();
      if (pasta) return S.path || e[0] ? fim((e[0] || { path: S.path }).path) : undefined;
      if (e.length) return fim(varios ? e.map((x) => x.path) : e[0].path);
      const p = S.itens[S.i]; if (p?.is_dir) ir(p.path);
    }
    function abrir(x) {
      if (x.is_dir) return ir(x.path);
      if (C.serve(x, regra)) { S.marcados = new Set([x.path]); confirmar(); }
    }

    // ---------- pastas
    async function ir(path) {
      const vez = ++S.vez;
      let itens;
      try {
        if (path === 'recentes') {
          const l = recentes({ exts: exts && [...exts] }), info = await invoke('fs_itens', { paths: l.map((x) => x.p) });
          itens = l.map((x, k) => info[k] && { ...info[k], aberto: x.t }).filter(Boolean);
        } else itens = C.ordenar(await invoke('fs_list', { path, showHidden: false }));
      } catch (e) { if (vez === S.vez) toast(errMsg(e), true); return false; }
      if (vez !== S.vez) return true;
      S.path = path === 'recentes' ? null : path; S.recentes = path === 'recentes'; S.busca = false; busca.value = '';
      receber(itens);
      return true;
    }
    function receber(itens) { S.itens = itens; S.i = -1; S.marcados.clear(); S.letras = ''; lista.scrollTop = 0; pintarLado(); pintar(); pintarCaminho(); }
    const casa = () => S.lugares[0]?.path || '';
    function acima() { if (!S.path) return; const t = C.trilha(S.path, casa()); if (t.length > 1) ir(t.at(-2).path); }
    const buscar = debounce(async () => {
      const q = busca.value.trim(), raiz = S.path || casa();
      if (!q) return S.busca ? ir(S.recentes ? 'recentes' : raiz) : undefined;
      const vez = ++S.vez;
      try { const r = await invoke('fs_search', { root: raiz, query: q, limit: 200 }); if (vez === S.vez) { S.busca = true; receber(C.ordenar(r.filter((x) => x.is_dir || C.serve(x, regra)))); } } catch (e) { toast(errMsg(e), true); }
    }, 200);
    async function novaPasta() {
      if (!S.path) return;
      const n = await ask('Nome da nova pasta'); if (!n) return;
      try { await ir(await invoke('fs_mkdir', { parent: S.path, name: n })); document.dispatchEvent(new CustomEvent('exc-arquivos')); } catch (e) { toast(errMsg(e), true); }
    }

    // ---------- tela
    function pintarLado() {
      const dentro = S.path && S.lugares.filter((p) => S.path === p.path || S.path.startsWith(p.path + '/')).sort((a, b) => b.path.length - a.path.length)[0];
      const item = (ico, nome, on, onclick) => el('button', { type: 'button', class: 'ac-lugar' + (on ? ' on' : ''), 'aria-current': on ? 'location' : null, onclick }, svg(`<svg viewBox="0 0 24 24">${ico}</svg>`, 'ac-lico'), el('span', { text: nome }));
      clear(lado).append(
        ...(pasta ? [] : [item(RELOGIO, 'Recentes', !!S.recentes && !S.path, () => ir('recentes'))]),
        el('div', { class: 'ac-titulo', 'aria-hidden': 'true', text: 'Lugares' }),
        ...S.lugares.filter((p) => p.exists !== false).map((p) => item(LUGAR[p.id] || LUGAR.documentos, p.name, p === dentro, () => ir(p.path))),
        ...S.nuvens.map((c) => item(LUGAR.nuvem, c.name, !!S.path?.startsWith(c.path), () => ir(c.path))));
    }
    function pintarCaminho() {
      clear(caminho);
      bAcima.disabled = !S.path || C.trilha(S.path, casa()).length < 2;
      if (!S.path) return caminho.append(el('span', { class: 'esa-aqui', text: 'Arquivos abertos há pouco no Excalibur' }));
      C.trilha(S.path, casa()).forEach((p, k, t) => {
        if (k) caminho.append(el('span', { class: 'ac-sep', 'aria-hidden': 'true', text: '›' }));
        const nome = S.lugares.find((l) => l.path === p.path)?.name || p.nome;
        caminho.append(k === t.length - 1 ? el('span', { class: 'esa-aqui', 'aria-current': 'location', text: nome }) : el('button', { type: 'button', class: 'esa-pasta', text: nome, onclick: () => ir(p.path) }));
      });
    }
    function pintar() {
      clear(lista).className = 'esa-lista ' + (S.vista === 'grid' ? 'esa-grade' : 'esa-linhas');
      if (!S.itens.length) lista.append(el('p', { class: 'esa-vazio', text: S.busca ? 'Nada encontrado.' : S.path ? 'Pasta vazia.' : 'Nenhum arquivo aberto há pouco.' }));
      S.itens.forEach((x, k) => {
        const pode = x.is_dir || C.serve(x, regra);
        const ico = S.vista === 'grid' ? iconeGrande(x, el, 'ico') : svg(fileIconSvg(x), 'esa-ico');
        if (S.vista === 'grid' && ico.dataset.cat === 'imagem') ico.dataset.mini = x.path;
        lista.append(el('div', { class: 'esa-item' + (pode ? '' : ' nao'), role: 'option', id: `${id}-${k}`, 'data-path': x.path, 'aria-selected': 'false', 'aria-disabled': pode ? null : 'true', title: x.name,
          onclick: (e) => { if (pode) marcar(k, e); lista.focus({ preventScroll: true }); }, ondblclick: () => abrir(x) },
        ico, el('span', { class: 'esa-nome', text: x.name }),
        ...(S.vista === 'grid' ? [] : [el('span', { class: 'esa-dado', text: x.is_dir ? 'Pasta' : fileTypeLabel(x) }), el('span', { class: 'esa-dado esa-num', text: x.is_dir ? '' : fmtBytes(x.size) }),
          el('span', { class: 'esa-dado esa-num', text: x.aberto ? quando(x.aberto) : x.modified ? quando(x.modified * 1000) : '' })])));
      });
      estado(); miniaturas();
    }
    function marcar(k, e = {}) {
      const x = S.itens[k]; if (!x) return;
      const podeVarios = varios && C.serve(x, regra);
      if (podeVarios && e.shiftKey && S.i >= 0) { const [a, b] = [S.i, k].sort((m, n) => m - n); S.marcados = new Set(S.itens.slice(a, b + 1).filter((y) => C.serve(y, regra)).map((y) => y.path)); }
      else if (podeVarios && (e.metaKey || e.ctrlKey)) { if (!S.marcados.delete(x.path)) S.marcados.add(x.path); S.i = k; }
      else { S.marcados = new Set([x.path]); S.i = k; }
      estado();
    }
    function estado() {
      S.itens.forEach((x, k) => { const n = lista.children[k]; if (n?.dataset.path === x.path) { const m = S.marcados.has(x.path); n.classList.toggle('sel', m); n.setAttribute('aria-selected', String(m)); } });
      if (S.i >= 0) lista.setAttribute('aria-activedescendant', `${id}-${S.i}`); else lista.removeAttribute('aria-activedescendant');
      const e = escolhidos(), p = S.itens[S.i];
      ok.disabled = pasta ? !(S.path || e.length) : !e.length && !p?.is_dir;
      ok.textContent = pasta && e[0] ? `Escolher “${e[0].name.length > 24 ? e[0].name.slice(0, 23) + '…' : e[0].name}”` : rotulo;
      resumo.textContent = e.length > 1 ? `${e.length} escolhidos` : '';
    }
    async function miniaturas() {
      if (S.vista !== 'grid') return;
      const vez = S.vez, alvos = [...lista.querySelectorAll('[data-mini]')].slice(0, 120);
      if (!alvos.length) return;
      if (S.path && !S.busca) { try { await arquivoSrc(S.path, { pasta: true }); } catch { return; } }
      for (const a of alvos) {
        if (vez !== S.vez || !a.isConnected) return;
        let src; try { src = S.path && !S.busca ? fileSrc(a.dataset.mini) : await arquivoSrc(a.dataset.mini); } catch { continue; }
        const i = el('img', { alt: '', decoding: 'async', src, onload: () => { a.classList.add('com-mini'); a.replaceChildren(i); } });
      }
    }

    // ---------- teclado
    lista.addEventListener('keydown', (e) => {
      if (e.key.startsWith('Arrow') && e.metaKey) { e.preventDefault(); if (e.key === 'ArrowUp') acima(); else if (e.key === 'ArrowDown' && S.itens[S.i]) abrir(S.itens[S.i]); return; }
      if (/^(Arrow(Up|Down|Left|Right)|Home|End)$/.test(e.key)) {
        e.preventDefault();
        const l = lista.children, col = S.vista === 'grid' && l.length > 1 ? Math.max(1, [...l].findIndex((n) => n.offsetTop !== l[0].offsetTop) === -1 ? l.length : [...l].findIndex((n) => n.offsetTop !== l[0].offsetTop)) : 1;
        const k = C.andar(S.i, S.itens.length, e.key, col);
        if (k >= 0) { marcar(k); l[k].scrollIntoView({ block: 'nearest' }); }
      } else if (e.key === ' ' && S.itens[S.i] && !e.metaKey && !e.ctrlKey && !e.altKey) { // espiar antes de escolher
        e.preventDefault(); e.stopPropagation();
        if (!e.repeat) import('./rapida.js').then((m) => m.rapida(S.itens, S.i, { aoPassar: (x) => { const k = S.itens.indexOf(x); marcar(k); lista.children[k]?.scrollIntoView({ block: 'nearest' }); } }));
      } else if (e.key === 'Enter') { e.preventDefault(); const x = S.itens[S.i]; if (x?.is_dir && !pasta) ir(x.path); else confirmar(); }
      else if (e.key.length === 1 && e.key !== ' ' && !e.metaKey && !e.ctrlKey && !e.altKey) { // digitar o nome leva ao arquivo
        const agora = Date.now(); S.letras = agora - S.hora < 800 ? S.letras + e.key : e.key; S.hora = agora;
        const k = C.acharPorLetra(S.itens, S.letras, S.letras.length > 1 ? Math.max(0, S.i) : S.i + 1);
        if (k >= 0) { marcar(k); lista.children[k].scrollIntoView({ block: 'nearest' }); }
      }
    });
    busca.addEventListener('input', buscar);
    busca.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); lista.focus(); marcar(0); } else if (e.key === 'Escape' && busca.value) { e.preventDefault(); e.stopPropagation(); busca.value = ''; buscar(); } });
    veu.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); busca.focus(); } e.stopPropagation(); }); // os atalhos do app de trás não valem aqui
    abrirModal(veu, { aoEsc: () => fim(null), foco: lista });

    (async () => {
      S.nuvens = [];
      S.lugares = await invoke('fs_places').catch(() => []);
      S.nuvens = (await invoke('cloud_providers').catch(() => [])).filter((c) => c.mode !== 'ausente' && c.mode !== 'api' && c.path);
      const img = exts && [...exts].every((e) => /^(png|jpe?g|gif|webp|bmp|svg|tiff?|heic|psd)$/.test(e));
      const padrao = S.lugares.find((p) => p.id === (img ? 'imagens' : 'documentos') && p.exists !== false)?.path || casa();
      const ultima = guardado(PASTA);
      if (!(ultima && (await invoke('fs_itens', { paths: [ultima] }).catch(() => [null]))[0] && await ir(ultima)) && aberto === veu) await ir(padrao);
      lista.focus({ preventScroll: true });
    })();
  });
}
