// Escritório › PDF (decisões #171 e #229): ler com miniaturas, sumário, busca e zoom; anotar e assinar direto na página;
// reordenar, girar e excluir pelas miniaturas; juntar. As contas ficam em pdf-core.js, as páginas na tela em pdf-vista.js e a
// gravação é do Rust (pdf_edit.rs). Toda alteração sai num arquivo novo, escolhido pela pessoa: o original nunca é
// sobrescrito. A assinatura é VISUAL (o traço desenhado vira imagem na página): não é assinatura digital com certificado, e a
// tela diz isso. Onde o sistema não desenha páginas (pdf_visor = false), a leitura fica com o visualizador do WebView.
import { invoke, pdfBlobSrc, pickFile, pickFiles, pickSave } from '../api.js';
import { el, clear, toast, errMsg, debounce } from '../util.js';
import { icon, iconBtn } from '../icons.js';
import { popMenu } from '../desktop/menu.js';
import { TAMANHOS, POSICOES, areaDe, areaEm, areaEntre, semGiro, naTela, nomeSaida, pastaDe, mover, moverPara, paginasDe, planoPaginas, paginasMudaram, girar, tamanhoCm, formato, notaDe, degrau, paginaDigitada, ROTULO_TIPO } from './pdf-core.js';
import { criarVista, criarMiniaturas } from './pdf-vista.js';
import { lembrar } from '../files/recentes.js';

const CORES = [['#FFD23F', 'Amarelo'], ['#7ED957', 'Verde'], ['#5CC8FF', 'Azul'], ['#FF8FA3', 'Rosa'], ['#111111', 'Preto']];
const FERRAMENTAS = [['anotar', 'Anotar', 'edit'], ['assinar', 'Assinar', 'assinar'], ['juntar', 'Juntar', 'juntar']];
const ABAS = [['paginas', 'Miniaturas', 'grid'], ['sumario', 'Sumário', 'list'], ['busca', 'Resultados da busca', 'search']];
const nomeDe = (p) => String(p || '').split(/[\\/]/).pop();
const LIDAS = 'exc.pdf.pagina'; // última página vista de cada arquivo (só o caminho e o número)
const lidas = () => { try { return JSON.parse(localStorage.getItem(LIDAS) || '[]'); } catch { return []; } };
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

export async function criarPdf(box, { path = null, onTitle = () => {}, sair = () => {}, navigate = null } = {}) {
  const visor = await invoke('pdf_visor').catch(() => false);
  const S = { path: null, info: null, paginas: [], notas: [], assin: [], juntar: [], ocupado: false, atual: 0, sel: new Set(), ancora: 0,
    aba: 'paginas', ferramenta: null, tipo: 'realce', cor: CORES[0][0], corTexto: CORES[4][0], marca: null, sumario: null, achados: [], foco: -1, buscando: false,
    volta: [], refaz: [], pos: 'br', pagina: 1 };
  let fechado = false, mini = null, tela = null, vez = 0;

  // ---------------------------------------------------------------- moldura
  const b = (ico, nome, fn, extra = {}) => { const x = iconBtn(ico, nome, fn); for (const [k, v] of Object.entries(extra)) x.setAttribute(k, v); return x; };
  const titulo = el('strong', { class: 'pdf-nome', text: 'PDF' }), sub = el('span', { class: 'muted pdf-sub' });
  const campo = el('input', { class: 'pdf-campo-n', inputmode: 'numeric', 'aria-label': 'Página', value: '', onfocus: (e) => e.target.select(),
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); const n = paginaDigitada(campo.value, S.paginas.length); if (n) vista.ir(n - 1); pintarNav(); vista.focar(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); pintarNav(); vista.focar(); } }, onblur: () => pintarNav() });
  const total = el('span', { class: 'pdf-total' });
  const bAnt = b('chevronLeft', 'Página anterior', () => vista.ir(S.atual - passo())), bProx = b('chevronRight', 'Próxima página', () => vista.ir(S.atual + passo()));
  const bZoom = el('button', { type: 'button', class: 'btn ghost pdf-zoom', 'aria-haspopup': 'menu', title: 'Zoom', onclick: menuZoom });
  const bLado = b('ladoEsq', 'Mostrar ou ocultar a coluna', () => { raiz.classList.toggle('sem-lado'); pintarLado(); }, { class: 'icb pdf-blado' });
  const busca = el('input', { type: 'search', class: 'pdf-busca', placeholder: 'Buscar no PDF', 'aria-label': 'Buscar no PDF' });
  const bSalvar = el('button', { type: 'button', class: 'btn primary', text: 'Salvar como…', onclick: salvar });
  const nav = el('div', { class: 'pdf-nav', role: 'group', 'aria-label': 'Navegação' }, bAnt, campo, total, bProx);
  const zoomG = el('div', { class: 'pdf-nav', role: 'group', 'aria-label': 'Zoom' }, b('minus', 'Diminuir (⌘−)', () => vista.zoom(degrau(vista.escala, -1))), bZoom, b('plus', 'Aumentar (⌘+)', () => vista.zoom(degrau(vista.escala, 1))));
  const bFerr = FERRAMENTAS.map(([id, nome, ico]) => { const x = b(ico, nome, () => usar(S.ferramenta === id ? null : id)); x.dataset.f = id; return x; });
  const barra = el('header', { class: 'pdf-bar' }, ...(visor ? [bLado] : []), el('div', { class: 'pdf-tit' }, titulo, sub),
    ...(visor ? [nav, zoomG] : []), el('div', { class: 'pdf-dir' }, ...(visor ? [busca] : []), el('div', { class: 'pdf-ferr', role: 'group', 'aria-label': 'Ferramentas' }, ...bFerr), b('folder', 'Abrir outro PDF…', escolher), bSalvar));
  const abas = el('div', { class: 'seg pdf-abas', role: 'tablist', 'aria-label': 'Coluna' });
  const conteudo = el('div', { class: 'pdf-lado-c' }), pe = el('div', { class: 'pdf-lado-pe' });
  const lado = el('aside', { class: 'pdf-lado', 'aria-label': 'Navegação do PDF' }, abas, conteudo, pe);
  const palco = el('div', { class: 'pdf-vista' });
  const painel = el('aside', { class: 'pdf-painel', hidden: true });
  const raiz = el('div', { class: 'pdf-ed' + (visor ? '' : ' sem-visor') }, barra, el('div', { class: 'pdf-corpo' }, lado, palco, painel));
  clear(box).append(raiz);
  const passo = () => (vista.emDuas ? 2 : 1);

  const vista = visor ? criarVista(palco, {
    aoMudar: (i) => { S.atual = i; pintarNav(); mini?.marcar(i, S.sel); marcarSumario(); anotarLida(); },
    aoZoom: (e) => { bZoom.textContent = `${Math.round(e * 100)}%`; },
    aoLink: (e) => { if (e.pagina) irNaPagina(e.pagina); else if (navigate) navigate(e.url); },
    aoPonto: (p, de, ate) => porMarca(p, de, ate),
    aoTexto: (l) => mudar(() => { for (const [p, caixas] of l) for (const c of juntarLinhas(caixas)) S.notas.push({ pagina: p.n, tipo: 'realce', area: semGiro(c, p.rotacao + p.giro), texto: '', cor: S.cor }); }),
    aoMarca: (tipo, k) => { S.marca = { tipo: tipo === 'assinatura' ? 'assinatura' : 'nota', k }; usar(tipo === 'assinatura' ? 'assinar' : 'anotar', true); },
    aoMover: (tipo, k, p, d) => {
      const o = (tipo === 'assinatura' ? S.assin : S.notas)[k]; if (!o) return;
      if (S.movendo !== o) { guardar(); S.movendo = o; setTimeout(() => addEventListener('pointerup', () => { S.movendo = null; pintarBarra(); }, { once: true })); }
      const g = p.rotacao + p.giro, a = naTela(o.area, g);
      o.area = semGiro({ ...a, x: Math.min(1 - a.w, Math.max(0, a.x + d.x)), y: Math.min(1 - a.h, Math.max(0, a.y + d.y)) }, g); pintarMarcas();
    },
  }) : { ir() {}, zoom() {}, focar() {}, marcas() {}, achados() {}, ferramenta() {}, montar() {}, abrir() {}, fim() {}, duas() {}, escala: 1, emDuas: false };

  /** Pedaços da mesma linha (negrito no meio, por exemplo) viram um realce só. */
  function juntarLinhas(l) {
    const o = [];
    for (const c of l) { const u = o.at(-1); if (u && Math.abs(u.y - c.y) < c.h * 0.5 && c.x - (u.x + u.w) < 0.03 && c.x >= u.x) { const y2 = Math.max(u.y + u.h, c.y + c.h); u.w = c.x + c.w - u.x; u.y = Math.min(u.y, c.y); u.h = y2 - u.y; } else o.push({ ...c }); }
    return o;
  }

  // ---------------------------------------------------------------- abrir
  async function escolher() {
    const p = await pickFile([{ name: 'PDF', extensions: ['pdf'] }], 'Abrir um PDF').catch(() => null);
    if (p) abrir(p);
  }
  async function abrir(p) {
    const minha = ++vez;
    let info;
    try { info = await invoke('pdf_info', { path: p }); } catch (e) { toast(errMsg(e), true); return; }
    if (fechado || minha !== vez) return;
    lembrar(p, 'office');
    Object.assign(S, { path: p, info, paginas: paginasDe(info), notas: [], assin: [], atual: 0, sel: new Set(), ancora: 0, marca: null, sumario: null, achados: [], foco: -1, buscando: false, volta: [], refaz: [], pagina: 1 });
    if (!S.juntar.includes(p)) S.juntar = [p];
    busca.value = ''; titulo.textContent = nomeDe(p); titulo.title = p; onTitle(nomeDe(p));
    if (S.aba === 'busca') S.aba = 'paginas';
    mini?.fim(); mini = null; mostrar();
    vista.abrir(p, S.paginas);
    const lida = lidas().find((x) => x[0] === p)?.[1]; if (lida > 1 && lida <= S.paginas.length) vista.ir(lida - 1);
    pintar();
    if (visor) {
      S.sumario = await invoke('pdf_sumario', { path: p }).catch(() => []);
      if (minha === vez && !fechado) pintarLado();
    }
  }
  const anotarLida = debounce(() => { if (!S.path || fechado) return; const n = S.paginas[S.atual]?.n; if (n) try { localStorage.setItem(LIDAS, JSON.stringify([[S.path, n], ...lidas().filter((x) => x[0] !== S.path)].slice(0, 60))); } catch { /* sem armazenamento */ } }, 600);

  function mostrar() {
    palco.querySelector('.pdf-vazio')?.remove(); palco.querySelector('.pdf-embed')?.remove();
    raiz.classList.toggle('vazio', !S.path);
    if (!S.path) return palco.append(el('div', { class: 'pdf-vazio' }, el('h3', { text: 'Abra um PDF' }),
      el('p', { class: 'muted', text: 'Leia, anote, assine, reorganize as páginas e junte PDFs. O que você muda vai para um arquivo novo; o original fica como está.' }),
      el('button', { class: 'btn primary', type: 'button', text: 'Abrir PDF…', onclick: escolher })));
    if (visor) return;
    const e = el('embed', { type: 'application/pdf', class: 'pdf-embed', title: `Visualização de ${nomeDe(S.path)}` });
    invoke('pdf_prepare', { source: S.path, tor: false }).then((r) => pdfBlobSrc(r.path)).then((s) => { e.src = s; palco.append(e); }).catch((er) => toast(errMsg(er), true));
  }

  // ---------------------------------------------------------------- mudanças, desfazer e salvar
  const mudou = () => S.notas.length > 0 || S.assin.length > 0 || paginasMudaram(S.paginas) || S.paginas.length !== (S.info?.paginas.length || 0);
  const foto = () => ({ paginas: S.paginas.map((p) => ({ ...p })), notas: S.notas.map((n) => ({ ...n })), assin: S.assin.map((n) => ({ ...n })) });
  function guardar() { S.volta.push(foto()); if (S.volta.length > 50) S.volta.shift(); S.refaz = []; }
  function mudar(fn) { guardar(); fn(); depois(); }
  function depois() {
    const ordem = S.paginas.map((p) => `${p.n}:${p.giro}`).join();
    if (ordem !== S.ordem) { S.ordem = ordem; vista.montar(S.paginas); mini?.montar(S.paginas); }
    S.sel = new Set([...S.sel].filter((n) => S.paginas.some((p) => p.n === n)));
    S.marca = null; pintar();
  }
  function desfazer(de, para) { const x = de.pop(); if (!x) return; para.push(foto()); Object.assign(S, x); depois(); }

  async function salvar() {
    if (S.ocupado || !mudou()) return;
    const ruim = S.notas.findIndex((n) => n.tipo !== 'realce' && !n.texto.trim());
    if (ruim >= 0) { S.marca = { tipo: 'nota', k: ruim }; usar('anotar', true); irNaPagina(S.notas[ruim].pagina); return toast(S.notas[ruim].tipo === 'nota' ? 'Escreva o texto da nota ou remova-a.' : 'Escreva o texto ou remova-o.', true); }
    const sufixo = S.assin.length ? 'assinado' : S.notas.length ? 'anotado' : 'páginas';
    await gravarEm(sufixo, (saida) => invoke('pdf_gravar', { path: S.path, saida, notas: S.notas, assinaturas: S.assin, ...planoPaginas(S.paginas) }), 'Salvo');
  }
  /** Pede o destino e grava; depois abre o resultado. */
  async function gravarEm(sufixo, fazer, ok, base = S.path) {
    const destino = await pickSave(`${pastaDe(base)}/${nomeSaida(base, sufixo)}`, [{ name: 'PDF', extensions: ['pdf'] }]).catch(() => null);
    if (!destino) return;
    S.ocupado = true; pintarBarra(); pintarPainel();
    try {
      const r = await fazer(/\.pdf$/i.test(destino) ? destino : `${destino}.pdf`);
      toast(`${ok}: ${nomeDe(r.path)} (${plural(r.paginas, 'página', 'páginas')}).`);
      S.ocupado = false; await abrir(r.path);
    } catch (e) { S.ocupado = false; toast(errMsg(e), true); pintar(); }
  }

  // ---------------------------------------------------------------- pintura
  function pintar() { pintarBarra(); pintarNav(); pintarLado(); pintarMarcas(); pintarPainel(); }
  function pintarBarra() {
    const n = S.paginas.length, p1 = S.paginas[0];
    sub.textContent = S.path ? `${plural(n, 'página', 'páginas')}${p1 ? ` · ${formato(p1.largura, p1.altura) || tamanhoCm(p1.largura, p1.altura)}` : ''}${mudou() ? ' · Alterações não salvas' : ''}` : '';
    bSalvar.hidden = !S.path; bSalvar.disabled = !mudou() || S.ocupado; bSalvar.textContent = S.ocupado ? 'Salvando…' : 'Salvar como…';
    bFerr.forEach((x) => { x.disabled = !S.path && x.dataset.f !== 'juntar'; x.setAttribute('aria-pressed', String(S.ferramenta === x.dataset.f)); x.classList.toggle('on', S.ferramenta === x.dataset.f); });
    for (const x of [...nav.children, ...zoomG.children, busca]) if ('disabled' in x) x.disabled = !S.path;
    if (S.path) { bAnt.disabled = S.atual <= 0; bProx.disabled = S.atual >= n - 1; }
  }
  function pintarNav() {
    if (document.activeElement !== campo) campo.value = S.path ? String(S.atual + 1) : '';
    total.textContent = S.path ? `de ${S.paginas.length}` : '';
    campo.style.width = `${Math.max(2, String(S.paginas.length).length) + 2.4}ch`;
    if (S.path) { bAnt.disabled = S.atual <= 0; bProx.disabled = S.atual >= S.paginas.length - 1; }
  }
  function pintarMarcas() {
    const on = (t, k) => S.marca?.tipo === t && S.marca.k === k;
    vista.marcas([...S.notas.map((n, k) => ({ ...n, k, on: on('nota', k), nome: `${ROTULO_TIPO[n.tipo]}${n.texto ? `: ${n.texto}` : ''}` })), ...S.assin.map((a, k) => ({ ...a, tipo: 'assinatura', k, on: on('assinatura', k), nome: 'Assinatura' }))]);
  }
  function irNaPagina(n, area) { const i = S.paginas.findIndex((p) => p.n === n); if (i >= 0) vista.ir(i, area); else toast('Esta página foi excluída.', true); }

  // ---- coluna: miniaturas, sumário e resultados
  function pintarLado() {
    const abasVivas = ABAS.filter(([id]) => visor && (id === 'paginas' || (id === 'sumario' ? S.sumario?.length : busca.value.trim())));
    if (!abasVivas.some(([id]) => id === S.aba)) S.aba = 'paginas';
    bLado.setAttribute('aria-pressed', String(!raiz.classList.contains('sem-lado')));
    abas.hidden = abasVivas.length < 2;
    abas.replaceChildren(...abasVivas.map(([id, nome, ico]) => { const x = el('button', { type: 'button', role: 'tab', class: 'seg-btn', title: nome, 'aria-label': nome, 'aria-selected': String(S.aba === id), onclick: () => { S.aba = id; pintarLado(); } }); x.append(icon(ico, { size: 16 })); return x; }));
    const c = S.aba === 'paginas' ? abaMiniaturas : S.aba === 'sumario' ? abaSumario : abaBusca;
    if (conteudo.dataset.aba !== S.aba || S.aba !== 'paginas' || !mini) { conteudo.dataset.aba = S.aba; for (const x of [...conteudo.children]) if (x !== mini?.no) x.remove(); }
    if (mini) mini.no.hidden = S.aba !== 'paginas';
    c();
    pe.replaceChildren(...(S.aba === 'paginas' && S.path ? peMiniaturas() : [])); pe.hidden = !pe.children.length;
  }
  const escolhidas = () => (S.sel.size ? S.paginas.filter((p) => S.sel.has(p.n)) : S.paginas.slice(S.atual, S.atual + 1));
  function abaMiniaturas() {
    if (!S.path) return;
    if (!mini) {
      mini = criarMiniaturas(conteudo, visor ? S.path : null, {
        escolher: (i, e) => {
          const n = S.paginas[i].n;
          if (e.shiftKey) { const [a, z] = [S.ancora, i].sort((x, y) => x - y); S.sel = new Set(S.paginas.slice(a, z + 1).map((p) => p.n)); }
          else if (e.metaKey || e.ctrlKey) { if (!S.sel.delete(n)) S.sel.add(n); S.ancora = i; }
          else { S.sel = new Set([n]); S.ancora = i; vista.ir(i); if (!visor) { S.atual = i; S.pagina = n; } }
          mini.marcar(S.atual, S.sel, false); pe.replaceChildren(...peMiniaturas());
        },
        menu: (i, e) => { const n = S.paginas[i].n; if (!S.sel.has(n)) { S.sel = new Set([n]); S.ancora = i; mini.marcar(S.atual, S.sel, false); } popMenu(e.clientX, e.clientY, menuPaginas()); },
        arrastar: (i) => { if (!S.sel.has(S.paginas[i].n)) S.sel = new Set([S.paginas[i].n]); },
        soltar: (k) => { const l = moverPara(S.paginas, S.sel, k); if (l.some((p, i) => p !== S.paginas[i])) mudar(() => { S.paginas = l; }); },
      });
      mini.no.addEventListener('keydown', teclasMini);
      mini.montar(S.paginas);
    }
    mini.marcar(S.atual, S.sel);
  }
  function girarPaginas(g) { const ns = new Set(escolhidas().map((p) => p.n)); mudar(() => { S.paginas = S.paginas.map((p) => (ns.has(p.n) ? { ...p, giro: girar(p.giro, g) } : p)); }); }
  function excluirPaginas() {
    const l = escolhidas(), ns = new Set(l.map((p) => p.n));
    if (ns.size >= S.paginas.length) return toast('O PDF precisa ficar com pelo menos uma página.', true);
    const i = S.atual; mudar(() => { S.paginas = S.paginas.filter((p) => !ns.has(p.n)); S.notas = S.notas.filter((n) => !ns.has(n.pagina)); S.assin = S.assin.filter((n) => !ns.has(n.pagina)); S.sel = new Set(); });
    vista.ir(Math.min(i, S.paginas.length - 1));
    toast(`${l.length === 1 ? 'Página excluída' : `${l.length} páginas excluídas`}. ⌘Z desfaz.`);
  }
  function deslocar(d) {
    const ns = escolhidas().map((p) => p.n), pos = S.paginas.map((p, i) => (ns.includes(p.n) ? i : -1)).filter((i) => i >= 0);
    const para = d < 0 ? Math.max(0, pos[0] - 1) : Math.min(S.paginas.length, pos.at(-1) + 2);
    const l = moverPara(S.paginas, ns, para); if (l.some((p, i) => p !== S.paginas[i])) mudar(() => { S.paginas = l; });
  }
  const menuPaginas = () => { const q = escolhidas(), i0 = S.paginas.indexOf(q[0]), fim = S.paginas.indexOf(q.at(-1)); return [
    { label: 'Girar para a esquerda', kbd: '⌘L', action: () => girarPaginas(-90) }, { label: 'Girar para a direita', kbd: '⌘R', action: () => girarPaginas(90) }, 'sep',
    { label: 'Mover para cima', kbd: '⌥↑', disabled: i0 === 0, action: () => deslocar(-1) }, { label: 'Mover para baixo', kbd: '⌥↓', disabled: fim === S.paginas.length - 1, action: () => deslocar(1) }, 'sep',
    { label: q.length > 1 ? `Excluir ${q.length} páginas` : 'Excluir a página', kbd: '⌫', disabled: q.length >= S.paginas.length, action: excluirPaginas }]; };
  const peMiniaturas = () => [el('span', { class: 'pdf-pe-t', text: S.sel.size > 1 ? `${S.sel.size} páginas` : `Página ${S.paginas.indexOf(escolhidas()[0]) + 1}` }),
    b('girarE', 'Girar para a esquerda (⌘L)', () => girarPaginas(-90)), b('girarD', 'Girar para a direita (⌘R)', () => girarPaginas(90)), b('trash', 'Excluir (⌫)', excluirPaginas)];
  function teclasMini(e) {
    const cmd = e.metaKey || e.ctrlKey;
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopPropagation(); return deslocar(e.key === 'ArrowUp' ? -1 : 1); }
    if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); e.stopPropagation(); return excluirPaginas(); }
    if (cmd && /^[lr]$/i.test(e.key)) { e.preventDefault(); e.stopPropagation(); return girarPaginas(/l/i.test(e.key) ? -90 : 90); }
    if (cmd && /^a$/i.test(e.key)) { e.preventDefault(); e.stopPropagation(); S.sel = new Set(S.paginas.map((p) => p.n)); mini.marcar(S.atual, S.sel, false); pe.replaceChildren(...peMiniaturas()); return; }
    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!d || cmd) return;
    e.preventDefault(); e.stopPropagation();
    const i = Math.min(S.paginas.length - 1, Math.max(0, S.atual + d)); S.sel = e.shiftKey ? S.sel.add(S.paginas[i].n) : new Set([S.paginas[i].n]); if (!e.shiftKey) S.ancora = i;
    if (visor) vista.ir(i); else { S.atual = i; } mini.marcar(i, S.sel); pe.replaceChildren(...peMiniaturas());
  }
  function abaSumario() {
    conteudo.append(el('ul', { class: 'pdf-sum', 'aria-label': 'Sumário' }, ...S.sumario.map((x, k) => el('li', {}, el('button', { type: 'button', class: 'pdf-sum-i', 'data-k': String(k), style: `--nv:${x.nivel}`, title: x.titulo, disabled: !x.pagina, onclick: () => irNaPagina(x.pagina) },
      el('span', { text: x.titulo }), el('i', { text: x.pagina ? String(S.paginas.findIndex((p) => p.n === x.pagina) + 1 || '–') : '' }))))));
    marcarSumario(true);
  }
  function marcarSumario(rolar = false) {
    if (S.aba !== 'sumario' || !S.sumario?.length) return;
    let k = -1; const pos = new Map(S.paginas.map((p, i) => [p.n, i]));
    S.sumario.forEach((x, i) => { if (x.pagina && pos.get(x.pagina) <= S.atual) k = i; });
    conteudo.querySelectorAll('.pdf-sum-i').forEach((x) => { const on = Number(x.dataset.k) === k; x.classList.toggle('on', on); if (on) { x.setAttribute('aria-current', 'location'); if (rolar) x.scrollIntoView({ block: 'center' }); } else x.removeAttribute('aria-current'); });
  }
  function abaBusca() {
    const q = busca.value.trim();
    conteudo.append(el('p', { class: 'pdf-busca-n', role: 'status', text: S.buscando ? 'Buscando…' : q.length < 2 ? 'Digite pelo menos duas letras.' : S.achados.length ? `${S.achados.length >= 500 ? 'As primeiras 500 ocorrências' : plural(S.achados.length, 'ocorrência', 'ocorrências')}` : `Nada encontrado para “${q}”.` }),
      el('ul', { class: 'pdf-ach' }, ...S.achados.map((a, k) => el('li', {}, el('button', { type: 'button', class: 'pdf-ach-i' + (k === S.foco ? ' on' : ''), onclick: () => focarAchado(k) }, el('i', { text: `Página ${S.paginas.findIndex((p) => p.n === a.pagina) + 1 || '–'}` }), el('span', { text: a.trecho }))))));
    conteudo.querySelector('.pdf-ach-i.on')?.scrollIntoView({ block: 'nearest' });
  }
  function focarAchado(k) {
    if (!S.achados.length) return;
    S.foco = (k + S.achados.length) % S.achados.length; const a = S.achados[S.foco]; vista.achados(S.achados, S.foco); irNaPagina(a.pagina, a.caixas[0]);
    if (S.aba === 'busca') conteudo.querySelectorAll('.pdf-ach-i').forEach((x, i) => { x.classList.toggle('on', i === S.foco); if (i === S.foco) x.scrollIntoView({ block: 'nearest' }); });
  }
  let vezBusca = 0;
  const buscar = debounce(async () => {
    const q = busca.value.trim(), minha = ++vezBusca, arq = S.path;
    S.foco = -1; S.achados = [];
    if (q.length < 2) { S.buscando = false; vista.achados([]); if (S.aba === 'busca') pintarLado(); return; }
    S.buscando = true; S.aba = 'busca'; raiz.classList.remove('sem-lado'); pintarLado();
    try { const r = await invoke('pdf_buscar', { path: arq, texto: q }); if (minha !== vezBusca || arq !== S.path) return; S.achados = r.filter((a) => S.paginas.some((p) => p.n === a.pagina)); } catch (e) { toast(errMsg(e), true); }
    if (minha !== vezBusca) return;
    S.buscando = false; vista.achados(S.achados); pintarLado();
    const k = S.achados.findIndex((a) => S.paginas.findIndex((p) => p.n === a.pagina) >= S.atual); if (S.achados.length) focarAchado(Math.max(0, k));
  }, 300);
  busca.addEventListener('input', buscar);
  busca.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); focarAchado(S.foco + (e.shiftKey ? -1 : 1)); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); busca.value = ''; buscar(); vista.focar(); } });

  function menuZoom() {
    const r = bZoom.getBoundingClientRect();
    popMenu(r.left, r.bottom + 4, [
      { label: 'Ajustar à largura', kbd: '⌘0', checked: vista.modo === 'largura', action: () => vista.zoom('largura') }, { label: 'Página inteira', kbd: '⌘9', checked: vista.modo === 'pagina', action: () => vista.zoom('pagina') },
      { label: 'Duas páginas lado a lado', checked: vista.emDuas, action: () => vista.duas(!vista.emDuas) }, 'sep',
      ...[0.5, 0.75, 1, 1.25, 1.5, 2, 3].map((z) => ({ label: `${z * 100}%`, checked: vista.modo === z, action: () => vista.zoom(z) }))]);
  }

  // ---------------------------------------------------------------- ferramentas, no painel da direita
  function usar(f, manter = false) { S.ferramenta = f; if (!manter) S.marca = null; armar(); pintarBarra(); pintarMarcas(); pintarPainel(); }
  const armar = () => vista.ferramenta(S.ferramenta === 'anotar' ? S.tipo : S.ferramenta === 'assinar' && tela?.tem() ? 'assinatura' : null);
  function porMarca(p, de, ate) {
    const g = p.rotacao + p.giro, arr = areaEntre(de, ate);
    if (S.ferramenta === 'assinar') {
      const png = tela?.png(); if (!png) return;
      mudar(() => S.assin.push({ pagina: p.n, area: semGiro(areaEm(ate.x, ate.y, 'assinatura'), g), png })); S.marca = { tipo: 'assinatura', k: S.assin.length - 1 };
    } else {
      if (S.tipo === 'realce' && !arr) return;
      const area = S.tipo === 'nota' ? areaEm(de.x, de.y, 'nota') : arr && arr.w > 0.05 && S.tipo === 'texto' ? { ...arr, h: Math.max(arr.h, 0.03) } : S.tipo === 'realce' ? arr : areaEm(de.x + TAMANHOS.texto.w / 2, de.y + TAMANHOS.texto.h / 2, 'texto');
      mudar(() => S.notas.push({ pagina: p.n, tipo: S.tipo, area: semGiro(area, g), texto: '', cor: S.tipo === 'texto' ? S.corTexto : S.cor })); S.marca = { tipo: 'nota', k: S.notas.length - 1 };
    }
    pintarMarcas(); pintarPainel(); painel.querySelector('textarea')?.focus();
  }
  function tirarMarca() { const m = S.marca; if (!m) return; mudar(() => (m.tipo === 'assinatura' ? S.assin : S.notas).splice(m.k, 1)); }
  const cabeca = (t) => el('header', { class: 'pdf-painel-cab' }, el('h3', { text: t }), b('close', 'Fechar', () => { usar(null); vista.focar(); }));
  function pintarPainel() {
    painel.hidden = !S.ferramenta; if (!S.ferramenta) return clear(painel);
    const nome = FERRAMENTAS.find(([id]) => id === S.ferramenta)[1]; painel.setAttribute('aria-label', nome); painel.setAttribute('aria-busy', String(S.ocupado));
    painel.replaceChildren(cabeca(nome), ...({ anotar: painelAnotar, assinar: painelAssinar, juntar: painelJuntar }[S.ferramenta]()).flat().filter(Boolean));
  }
  const dica = (t) => el('p', { class: 'muted pdf-dica', text: t });
  // sem páginas desenhadas pelo Excalibur não há onde clicar: escolhe a página e a posição numa grade 3 × 3
  const naGrade = (tipo, rotulo, fn) => {
    const p = S.paginas.find((x) => x.n === S.pagina) || S.paginas[0], t = TAMANHOS[tipo], a = areaDe(S.pos, tipo);
    return [el('label', { class: 'col pdf-campo' }, el('span', { text: 'Página' }), el('select', { 'aria-label': 'Página', onchange: (e) => { S.pagina = Number(e.target.value); pintarPainel(); } }, ...S.paginas.map((x, i) => el('option', { value: String(x.n), selected: x === p ? true : null, text: `Página ${i + 1}` })))),
      el('div', { class: 'pdf-grade', style: `aspect-ratio:${p.largura} / ${p.altura}`, role: 'radiogroup', 'aria-label': 'Posição na página' }, el('span', { class: 'pdf-grade-m', style: `left:${a.x * 100}%;top:${a.y * 100}%;width:${t.w * 100}%;height:${t.h * 100}%` }),
        ...POSICOES.map(([id, n]) => el('button', { type: 'button', role: 'radio', class: 'pdf-celula' + (id === S.pos ? ' on' : ''), 'aria-checked': String(id === S.pos), 'aria-label': n, title: n, onclick: () => { S.pos = id; pintarPainel(); } }))),
      el('button', { class: 'btn', type: 'button', text: rotulo, onclick: () => fn(p.n, a) })];
  };
  function painelAnotar() {
    const m = S.marca?.tipo === 'nota' ? S.notas[S.marca.k] : null, tipo = m?.tipo || S.tipo, cor = m ? m.cor : tipo === 'texto' ? S.corTexto : S.cor;
    const area = el('textarea', { rows: 4, maxlength: '4000', placeholder: tipo === 'realce' ? 'Comentário (opcional)' : tipo === 'nota' ? 'Texto da nota' : 'Texto que vai na página', 'aria-label': 'Texto', oninput: (e) => { m.texto = e.target.value; pintarMarcas(); } });
    if (m) area.value = m.texto;
    const porCor = (c) => { if (m) mudarMarca(() => { m.cor = c; }); else if (tipo === 'texto') S.corTexto = c; else S.cor = c; pintarPainel(); };
    const mudarMarca = (fn) => { const k = S.marca; guardar(); fn(); S.marca = k; pintarMarcas(); pintarBarra(); };
    return [
      el('div', { class: 'seg pdf-tipos', role: 'radiogroup', 'aria-label': 'Tipo' }, ...['realce', 'nota', 'texto'].map((id) => el('button', { type: 'button', role: 'radio', class: tipo === id ? 'on' : '', 'aria-checked': String(tipo === id), text: ROTULO_TIPO[id], onclick: () => { S.tipo = id; S.marca = null; armar(); pintarMarcas(); pintarPainel(); } }))),
      el('div', { class: 'pdf-cores', role: 'radiogroup', 'aria-label': 'Cor' }, ...CORES.map(([c, n]) => el('button', { type: 'button', role: 'radio', class: 'pdf-cor' + (cor === c ? ' on' : ''), style: `--c:${c}`, 'aria-checked': String(cor === c), 'aria-label': n, title: n, onclick: () => porCor(c) }))),
      ...(m ? [area, el('button', { class: 'btn', type: 'button', text: 'Remover', onclick: tirarMarca })]
        : visor ? [dica({ realce: 'Selecione o texto na página, ou arraste sobre uma área.', nota: 'Clique na página onde a nota vai ficar.', texto: 'Clique na página onde o texto começa.' }[tipo])]
          : naGrade(tipo, 'Adicionar', (pagina, a) => { const semTexto = tipo === 'realce'; mudar(() => S.notas.push(semTexto ? notaDe({ tipo, pagina, area: a, cor }, S.info.paginas.length) : { tipo, pagina, area: a, texto: '', cor })); S.marca = { tipo: 'nota', k: S.notas.length - 1 }; pintarPainel(); painel.querySelector('textarea')?.focus(); })),
      S.notas.length ? el('section', { class: 'pdf-grupo' }, el('h4', { text: 'Nesta cópia' }), el('ul', { class: 'pdf-lista' }, ...S.notas.map((n, k) => el('li', {}, el('button', { type: 'button', class: 'pdf-lista-i' + (S.marca?.tipo === 'nota' && S.marca.k === k ? ' on' : ''), onclick: () => { S.marca = { tipo: 'nota', k }; irNaPagina(n.pagina, naTela(n.area, S.paginas.find((p) => p.n === n.pagina)?.rotacao || 0)); pintarMarcas(); pintarPainel(); } },
        el('i', { class: 'pdf-ponto', style: `--c:${n.cor}` }), el('span', { text: n.texto || ROTULO_TIPO[n.tipo] }), el('small', { text: `p. ${S.paginas.findIndex((p) => p.n === n.pagina) + 1}` })))))) : null,
    ];
  }
  function painelAssinar() {
    tela ||= quadroAssinatura(() => { armar(); pintarPainel(); });
    const m = S.marca?.tipo === 'assinatura';
    return [
      el('div', { class: 'pdf-quadro' }, tela.canvas, el('span', { class: 'pdf-linha', 'aria-hidden': 'true' })),
      el('div', { class: 'pdf-linha-b' }, dica(tela.tem() ? (visor ? 'Clique na página onde a assinatura vai. Depois arraste para ajustar.' : 'Escolha onde ela vai.') : 'Desenhe com o mouse, o trackpad ou a caneta.'), el('button', { class: 'btn ghost', type: 'button', text: 'Limpar', disabled: !tela.tem(), onclick: () => { tela.limpar(); armar(); pintarPainel(); } })),
      ...(!visor && tela.tem() ? naGrade('assinatura', 'Adicionar', (pagina, area) => { const png = tela.png(); if (png) mudar(() => S.assin.push({ pagina, area, png })); }) : []),
      m ? el('button', { class: 'btn', type: 'button', text: 'Remover esta assinatura', onclick: tirarMarca }) : null,
      S.assin.length ? el('p', { class: 'pdf-conta', role: 'status', text: `${plural(S.assin.length, 'assinatura', 'assinaturas')} nesta cópia.` }) : null,
      el('p', { class: 'pdf-aviso', role: 'note', text: 'Assinatura visual: o traço desenhado vira uma imagem na página. Não é assinatura digital com certificado (ICP-Brasil, gov.br) e não comprova autoria sozinha.' }),
    ];
  }
  function painelJuntar() {
    const L = S.juntar;
    const adicionar = async () => {
      const ps = await pickFiles([{ name: 'PDF', extensions: ['pdf'] }], 'Adicionar PDFs').catch(() => null); if (!ps) return;
      S.juntar = [...L, ...ps].slice(0, 100); pintarPainel();
    };
    return [dica('Os PDFs entram um depois do outro, nesta ordem.'),
      L.length ? el('ol', { class: 'pdf-lista pdf-juntar', 'aria-label': 'PDFs para juntar' }, ...L.map((p, i) => el('li', {}, el('span', { class: 'pdf-arq', text: nomeDe(p), title: p }),
        b('arrowUp', `Subir ${nomeDe(p)}`, () => { S.juntar = mover(L, i, -1); pintarPainel(); }, i === 0 ? { disabled: '' } : {}), b('close', `Tirar ${nomeDe(p)} da lista`, () => { S.juntar = L.filter((_, j) => j !== i); pintarPainel(); })))) : null,
      el('button', { class: 'btn', type: 'button', text: 'Adicionar PDFs…', onclick: adicionar }),
      el('button', { class: 'btn primary', type: 'button', text: S.ocupado ? 'Juntando…' : 'Juntar e salvar como…', disabled: L.length < 2 || S.ocupado, onclick: () => gravarEm('juntos', (saida) => invoke('pdf_juntar', { paths: L, saida }), 'PDFs juntos', S.path || L[0]) }),
      mudou() ? dica('As alterações ainda não salvas deste PDF não entram na junção.') : null];
  }

  // ---------------------------------------------------------------- teclado
  raiz.addEventListener('keydown', (e) => {
    const cmd = e.metaKey || e.ctrlKey, digitando = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    const faz = (fn) => { e.preventDefault(); e.stopPropagation(); fn(); };
    if (cmd && e.key.toLowerCase() === 'f' && visor && S.path) return faz(() => { busca.focus(); busca.select(); });
    if (cmd && e.key.toLowerCase() === 'g') return faz(() => focarAchado(S.foco + (e.shiftKey ? -1 : 1)));
    if (cmd && e.key.toLowerCase() === 's') return faz(salvar);
    if (cmd && e.key.toLowerCase() === 'z' && !digitando) return faz(() => (e.shiftKey ? desfazer(S.refaz, S.volta) : desfazer(S.volta, S.refaz)));
    if (cmd && (e.key === '+' || e.key === '=')) return faz(() => vista.zoom(degrau(vista.escala, 1)));
    if (cmd && e.key === '-') return faz(() => vista.zoom(degrau(vista.escala, -1)));
    if (cmd && e.key === '0') return faz(() => vista.zoom('largura'));
    if (cmd && e.key === '9') return faz(() => vista.zoom('pagina'));
    if (cmd && e.altKey && e.key.toLowerCase() === 'g') return faz(() => campo.focus());
    if (digitando || cmd || e.altKey || !S.path) return;
    if (e.key === 'Escape' && S.ferramenta) return faz(() => { if (S.marca) { S.marca = null; pintarMarcas(); pintarPainel(); } else usar(null); });
    if ((e.key === 'Backspace' || e.key === 'Delete') && S.marca) return faz(tirarMarca);
    const ir = { ArrowRight: S.atual + passo(), ArrowLeft: S.atual - passo(), PageDown: S.atual + passo(), PageUp: S.atual - passo(), Home: 0, End: S.paginas.length - 1 }[e.key];
    if (ir != null) faz(() => vista.ir(ir));
  });

  mostrar(); pintar();
  if (path) await abrir(path);

  return {
    isDirty: () => !!S.path && mudou(),
    getText: () => '',
    focus: () => (S.path && visor ? vista.focar() : raiz.querySelector('.pdf-vazio .btn')?.focus()),
    fechar: () => { fechado = true; mini?.fim(); vista.fim(); },
    abrir, estado: S, vista,
  };
}

/** Quadro de desenho da assinatura: traço escuro sobre fundo claro, exporta PNG recortado no que foi desenhado. */
function quadroAssinatura(aoDesenhar) {
  const W = 480, H = 160, dpr = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = el('canvas', { class: 'pdf-canvas', width: String(W * dpr), height: String(H * dpr), role: 'img', 'aria-label': 'Área para desenhar a assinatura' });
  const g = canvas.getContext('2d');
  g.scale(dpr, dpr); g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#111'; g.lineWidth = 2.4;
  let ultimo = null, algo = false;
  const ponto = (e) => { const r = canvas.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]; };
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); ultimo = ponto(e); g.beginPath(); g.arc(ultimo[0], ultimo[1], 1.1, 0, Math.PI * 2); g.fillStyle = '#111'; g.fill(); });
  canvas.addEventListener('pointermove', (e) => {
    if (!ultimo) return;
    const p = ponto(e);
    g.beginPath(); g.moveTo(ultimo[0], ultimo[1]); g.lineTo(p[0], p[1]); g.stroke();
    ultimo = p;
  });
  // avisa só ao soltar: redesenhar o painel no meio do traço tiraria o quadro da página e cortaria a linha
  const solta = () => { if (ultimo) { ultimo = null; algo = true; aoDesenhar(); } };
  canvas.addEventListener('pointerup', solta); canvas.addEventListener('pointercancel', solta);
  return {
    canvas,
    tem: () => algo,
    limpar: () => { g.clearRect(0, 0, W, H); algo = false; },
    /** PNG em data URL, recortado no traço (com 8 px de folga), ou null se vazio. */
    png: () => {
      const { width: w, height: h } = canvas;
      const d = g.getImageData(0, 0, w, h).data;
      let x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 < 0) return null;
      const f = 8 * dpr; x0 = Math.max(0, x0 - f); y0 = Math.max(0, y0 - f); x1 = Math.min(w - 1, x1 + f); y1 = Math.min(h - 1, y1 + f);
      const c = document.createElement('canvas'); c.width = x1 - x0 + 1; c.height = y1 - y0 + 1;
      c.getContext('2d').drawImage(canvas, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
      return c.toDataURL('image/png');
    },
  };
}
