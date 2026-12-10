// Escritório › PDF (decisão #171): ler (visualizador nativo do sistema), reorganizar páginas, anotar, assinar e juntar.
// As contas ficam em pdf-core.js; a gravação é do Rust (pdf_edit.rs). Toda alteração sai num arquivo novo, escolhido
// pelo usuário: o original nunca é sobrescrito. A assinatura é VISUAL (o traço desenhado vira imagem na página):
// não é assinatura digital com certificado, e a tela diz isso.
import { invoke, arquivoSrc, pickFile, pickFiles, pickSave } from '../api.js';
import { el, clear, toast, errMsg } from '../util.js';
import { icon } from '../icons.js';
import { POSICOES, TAMANHOS, areaDe, nomeSaida, pastaDe, mover, paginasDe, planoPaginas, paginasMudaram, girar, tamanhoCm, formato, notaDe, resumoNota, ROTULO_TIPO } from './pdf-core.js';

const ABAS = [['paginas', 'Páginas'], ['anotar', 'Anotar'], ['assinar', 'Assinar'], ['juntar', 'Juntar']];
const CORES = [['#FFD23F', 'Amarelo'], ['#7ED957', 'Verde'], ['#5CC8FF', 'Azul'], ['#FF8FA3', 'Rosa'], ['#111111', 'Preto']];
const nomeDe = (p) => String(p || '').split(/[\\/]/).pop();

export async function criarPdf(box, { path = null, onTitle = () => {}, sair = () => {} } = {}) {
  const S = {
    path: null, info: null, paginas: [], aba: 'paginas', notas: [],
    form: { tipo: 'nota', pagina: 1, pos: 'tr', texto: '', cor: CORES[0][0] },
    assin: { pagina: 1, pos: 'br', desenhou: false },
    juntar: [], ocupado: false,
  };
  let fechado = false;

  const titulo = el('strong', { class: 'pdf-nome', text: 'PDF' });
  const sub = el('span', { class: 'muted pdf-sub' });
  const vista = el('div', { class: 'pdf-vista' });
  const painel = el('div', { class: 'pdf-painel' });
  const abas = el('div', { class: 'seg pdf-abas', role: 'tablist', 'aria-label': 'Ações do PDF' });
  const lado = el('aside', { class: 'pdf-lado', 'aria-label': 'Ferramentas do PDF' }, abas, painel);
  const raiz = el('div', { class: 'pdf-ed' },
    el('header', { class: 'pdf-bar' },
      el('button', { class: 'btn ghost', type: 'button', 'aria-label': 'Voltar ao Escritório', title: 'Voltar ao Escritório', onclick: () => sair() }, icon('chevronLeft', { size: 18 })),
      el('div', { class: 'pdf-tit' }, titulo, sub),
      el('span', { class: 'grow' }),
      el('button', { class: 'btn', type: 'button', onclick: escolher }, icon('folder', { size: 16 }), el('span', { text: 'Abrir…' }))),
    el('div', { class: 'pdf-corpo' }, vista, lado));
  clear(box).append(raiz);

  // ---------------------------------------------------------------- abrir e mostrar
  async function escolher() {
    const p = await pickFile([{ name: 'PDF', extensions: ['pdf'] }]).catch(() => null);
    if (p) abrir(p);
  }

  async function abrir(p) {
    let info;
    try { info = await invoke('pdf_info', { path: p }); } catch (e) { toast(errMsg(e), true); return; }
    if (fechado) return;
    S.path = p; S.info = info; S.paginas = paginasDe(info); S.notas = []; S.assin.desenhou = false;
    S.form.pagina = Math.min(S.form.pagina, info.paginas.length) || 1;
    S.assin.pagina = info.paginas.length; // assinatura costuma ir na última página
    if (!S.juntar.length || !S.juntar.includes(p)) S.juntar = [p];
    titulo.textContent = nomeDe(p);
    const n = info.paginas.length, p1 = info.paginas[0];
    sub.textContent = `${n} ${n === 1 ? 'página' : 'páginas'}${p1 ? ` · ${formato(p1.largura, p1.altura) || tamanhoCm(p1.largura, p1.altura)}` : ''}`;
    onTitle(nomeDe(p));
    mostrar();
    pintar();
  }

  function mostrar() {
    clear(vista);
    if (!S.path) {
      vista.append(el('div', { class: 'pdf-vazio' },
        el('h3', { text: 'Abra um PDF' }),
        el('p', { class: 'muted', text: 'Leia, reorganize as páginas, anote, assine e junte PDFs. Cada alteração vai para um arquivo novo; o original fica como está.' }),
        el('button', { class: 'btn primary', type: 'button', text: 'Abrir PDF…', onclick: escolher })));
      return;
    }
    const e = el('embed', { type: 'application/pdf', class: 'pdf-embed', title: `Visualização de ${nomeDe(S.path)}` });
    arquivoSrc(S.path).then((s) => { e.src = s; }).catch((er) => toast(errMsg(er), true));
    vista.append(e);
  }

  /** Pede o destino e grava; depois abre o resultado. */
  async function salvar(sufixo, fazer, ok, base = S.path) {
    if (S.ocupado) return;
    const sugestao = `${pastaDe(base)}/${nomeSaida(base, sufixo)}`;
    const destino = await pickSave(sugestao, [{ name: 'PDF', extensions: ['pdf'] }]).catch(() => null);
    if (!destino) return;
    S.ocupado = true; pintar();
    try {
      const r = await fazer(/\.pdf$/i.test(destino) ? destino : `${destino}.pdf`);
      toast(`${ok}: ${nomeDe(r.path)} (${r.paginas} ${r.paginas === 1 ? 'página' : 'páginas'}).`);
      S.ocupado = false;
      await abrir(r.path);
    } catch (e) { S.ocupado = false; toast(errMsg(e), true); pintar(); }
  }

  // ---------------------------------------------------------------- abas
  function pintar() {
    abas.replaceChildren(...ABAS.map(([id, nome]) => el('button', {
      type: 'button', role: 'tab', class: S.aba === id ? 'on' : '', 'aria-selected': String(S.aba === id), text: nome,
      disabled: !S.path && id !== 'juntar' ? true : null,
      onclick: () => { S.aba = id; pintar(); },
    })));
    const f = { paginas: abaPaginas, anotar: abaAnotar, assinar: abaAssinar, juntar: abaJuntar }[S.aba];
    painel.replaceChildren(...[f()].flat().filter(Boolean));
    painel.setAttribute('aria-busy', String(S.ocupado));
  }

  const rodape = (rotulo, habilitado, onclick, dica) => el('div', { class: 'pdf-rodape' },
    dica ? el('p', { class: 'muted pdf-dica', text: dica }) : null,
    el('button', { class: 'btn primary', type: 'button', text: S.ocupado ? 'Salvando…' : rotulo, disabled: !habilitado || S.ocupado ? true : null, onclick }));

  const semPdf = () => el('p', { class: 'muted pdf-dica', text: 'Abra um PDF primeiro.' });

  // ---- Páginas: ordem, giro e exclusão
  function abaPaginas() {
    if (!S.path) return semPdf();
    const n = S.paginas.length;
    const linha = (p, i) => {
      const rot = girar(p.rotacao, p.giro);
      return el('li', { class: 'pdf-pag' + (p.sai ? ' sai' : '') },
        el('span', { class: 'pdf-miolo', style: `--r:${rot}deg;aspect-ratio:${p.largura} / ${p.altura}`, 'aria-hidden': 'true' }, el('span', { text: String(p.n) })),
        el('div', { class: 'col pdf-pag-txt' },
          el('strong', { text: `Página ${p.n}${p.sai ? '' : ((k) => (k !== p.n ? ` → ${k}` : ''))(S.paginas.slice(0, i + 1).filter((x) => !x.sai).length)}` }),
          el('span', { class: 'muted', text: p.sai ? 'Vai sair' : `${formato(p.largura, p.altura) || tamanhoCm(p.largura, p.altura)}${rot ? ` · girada ${rot}°` : ''}` })),
        el('div', { class: 'pdf-pag-acoes' },
          el('button', { class: 'btn ghost', type: 'button', text: '↑', 'aria-label': `Subir a página ${p.n}`, disabled: i === 0 ? true : null, onclick: () => { S.paginas = mover(S.paginas, i, -1); pintar(); } }),
          el('button', { class: 'btn ghost', type: 'button', text: '↓', 'aria-label': `Descer a página ${p.n}`, disabled: i === n - 1 ? true : null, onclick: () => { S.paginas = mover(S.paginas, i, 1); pintar(); } }),
          el('button', { class: 'btn ghost', type: 'button', text: '↺', 'aria-label': `Girar a página ${p.n} para a esquerda`, disabled: p.sai ? true : null, onclick: () => { p.giro = girar(p.giro, -90); pintar(); } }),
          el('button', { class: 'btn ghost', type: 'button', text: '↻', 'aria-label': `Girar a página ${p.n} para a direita`, disabled: p.sai ? true : null, onclick: () => { p.giro = girar(p.giro, 90); pintar(); } }),
          el('button', { class: 'btn ghost', type: 'button', 'aria-pressed': String(p.sai), 'aria-label': p.sai ? `Manter a página ${p.n}` : `Excluir a página ${p.n}`, title: p.sai ? 'Manter' : 'Excluir',
            onclick: () => { p.sai = !p.sai; pintar(); } }, icon(p.sai ? 'undo' : 'trash', { size: 15 }))));
    };
    const ficam = S.paginas.filter((p) => !p.sai).length;
    return [
      el('ol', { class: 'pdf-pags', 'aria-label': 'Páginas' }, ...S.paginas.map(linha)),
      rodape('Salvar como…', paginasMudaram(S.paginas) && ficam > 0, () => salvar('páginas', (saida) => invoke('pdf_paginas', { path: S.path, saida, ...planoPaginas(S.paginas) }), 'Páginas salvas'),
        ficam === 0 ? 'O PDF precisa ficar com pelo menos uma página.' : 'Mude a ordem, gire ou exclua; nada muda até salvar.'),
    ];
  }

  // ---- grade 3 × 3 sobre o desenho da página
  function grade(atual, tipo, pagina, escolher) {
    const p = S.paginas.find((x) => x.n === Number(pagina)) || S.paginas[0];
    const t = TAMANHOS[tipo];
    const marca = (pos) => { const a = areaDe(pos, tipo); return `left:${a.x * 100}%;top:${a.y * 100}%;width:${t.w * 100}%;height:${t.h * 100}%`; };
    return el('div', { class: 'pdf-folha', style: p ? `aspect-ratio:${p.largura} / ${p.altura}` : '', role: 'radiogroup', 'aria-label': 'Posição na página' },
      el('span', { class: 'pdf-marca', style: marca(atual), 'aria-hidden': 'true' }),
      ...POSICOES.map(([id, nome]) => el('button', {
        type: 'button', role: 'radio', class: 'pdf-celula' + (id === atual ? ' on' : ''), 'aria-checked': String(id === atual), 'aria-label': nome, title: nome,
        onclick: () => escolher(id),
      })));
  }

  const seletorPagina = (valor, aoMudar, rotulo = 'Página') => el('label', { class: 'col pdf-campo' }, el('span', { text: rotulo }),
    el('select', { 'aria-label': rotulo, onchange: (e) => aoMudar(Number(e.target.value)) },
      ...S.paginas.map((p) => el('option', { value: String(p.n), selected: p.n === valor ? true : null, text: `Página ${p.n}` }))));

  // ---- Anotar
  function abaAnotar() {
    if (!S.path) return semPdf();
    const F = S.form;
    const texto = el('textarea', { rows: 3, maxlength: '4000', placeholder: F.tipo === 'realce' ? 'Comentário (opcional)' : F.tipo === 'nota' ? 'Texto da nota' : 'Texto que vai na página', 'aria-label': 'Texto da anotação', value: F.texto,
      oninput: (e) => { F.texto = e.target.value; } });
    texto.value = F.texto;
    const adicionar = () => {
      try { S.notas.push(notaDe(F, S.paginas.length)); F.texto = ''; pintar(); } catch (e) { toast(e.message, true); }
    };
    return [
      el('div', { class: 'seg pdf-tipos', role: 'radiogroup', 'aria-label': 'Tipo de anotação' }, ...Object.entries(ROTULO_TIPO).map(([id, nome]) => el('button', {
        type: 'button', role: 'radio', class: F.tipo === id ? 'on' : '', 'aria-checked': String(F.tipo === id), text: nome,
        onclick: () => {
          // texto na página pede tinta escura; nota e realce, cor de marca-texto
          if (id === 'texto' && F.tipo !== 'texto') F.cor = '#111111';
          else if (id !== 'texto' && F.cor === '#111111') F.cor = CORES[0][0];
          F.tipo = id; pintar();
        } }))),
      el('p', { class: 'muted pdf-dica', text: F.tipo === 'nota' ? 'Ícone de comentário: o texto abre ao clicar, em qualquer leitor de PDF.' : F.tipo === 'texto' ? 'Texto escrito por cima da página.' : 'Faixa translúcida na cor escolhida, por cima do texto.' }),
      el('div', { class: 'pdf-duas' }, seletorPagina(F.pagina, (v) => { F.pagina = v; pintar(); }),
        el('div', { class: 'col pdf-campo' }, el('span', { text: 'Cor' }), el('div', { class: 'pdf-cores', role: 'radiogroup', 'aria-label': 'Cor' },
          ...CORES.map(([c, nome]) => el('button', { type: 'button', role: 'radio', class: 'pdf-cor' + (F.cor === c ? ' on' : ''), style: `--c:${c}`, 'aria-checked': String(F.cor === c), 'aria-label': nome, title: nome, onclick: () => { F.cor = c; pintar(); } }))))),
      grade(F.pos, F.tipo, F.pagina, (id) => { F.pos = id; pintar(); }),
      texto,
      el('button', { class: 'btn', type: 'button', onclick: adicionar }, icon('plus', { size: 16 }), el('span', { text: 'Adicionar à lista' })),
      S.notas.length ? el('ul', { class: 'pdf-lista', 'aria-label': 'Anotações a gravar' }, ...S.notas.map((n, i) => el('li', {},
        el('span', { text: resumoNota(n) }),
        el('button', { class: 'btn ghost', type: 'button', 'aria-label': `Tirar: ${resumoNota(n)}`, title: 'Tirar da lista', onclick: () => { S.notas.splice(i, 1); pintar(); } }, icon('close', { size: 14 }))))) : null,
      rodape(S.notas.length ? `Gravar ${S.notas.length} ${S.notas.length === 1 ? 'anotação' : 'anotações'} e salvar como…` : 'Gravar e salvar como…', S.notas.length > 0,
        () => salvar('anotado', (saida) => invoke('pdf_anotar', { path: S.path, saida, notas: S.notas }), 'Anotações gravadas')),
    ];
  }

  // ---- Assinar (visual)
  let tela = null;
  function abaAssinar() {
    if (!S.path) return semPdf();
    const A = S.assin;
    if (!tela) tela = quadroAssinatura(() => { A.desenhou = true; pintar(); });
    return [
      el('p', { class: 'pdf-aviso', role: 'note', text: 'Assinatura visual: o traço desenhado vira uma imagem na página. Não é assinatura digital com certificado (ICP-Brasil, gov.br) e não comprova autoria sozinha.' }),
      el('div', { class: 'pdf-quadro' }, tela.canvas, el('span', { class: 'pdf-linha', 'aria-hidden': 'true' })),
      el('div', { class: 'row pdf-quadro-acoes' }, el('span', { class: 'muted pdf-dica', text: A.desenhou ? 'Pronto. Escolha onde ela vai.' : 'Desenhe com o mouse, o trackpad ou a caneta.' }), el('span', { class: 'grow' }),
        el('button', { class: 'btn ghost', type: 'button', text: 'Limpar', disabled: A.desenhou ? null : true, onclick: () => { tela.limpar(); A.desenhou = false; pintar(); } })),
      seletorPagina(A.pagina, (v) => { A.pagina = v; pintar(); }),
      grade(A.pos, 'assinatura', A.pagina, (id) => { A.pos = id; pintar(); }),
      rodape('Assinar e salvar como…', A.desenhou, () => {
        const png = tela.png();
        if (!png) { toast('Desenhe a assinatura antes.', true); return; }
        salvar('assinado', (saida) => invoke('pdf_assinar', { path: S.path, saida, pagina: A.pagina, area: areaDe(A.pos, 'assinatura'), png }), 'Assinado');
      }),
    ];
  }

  // ---- Juntar
  function abaJuntar() {
    const L = S.juntar;
    const adicionar = async () => {
      const ps = await pickFiles([{ name: 'PDF', extensions: ['pdf'] }]).catch(() => null);
      if (!ps) return;
      S.juntar = [...L, ...ps.filter((p) => /\.pdf$/i.test(p))].slice(0, 100);
      pintar();
    };
    return [
      el('p', { class: 'muted pdf-dica', text: 'Os PDFs entram um depois do outro, nesta ordem.' }),
      L.length ? el('ol', { class: 'pdf-lista pdf-juntar', 'aria-label': 'PDFs para juntar' }, ...L.map((p, i) => el('li', {},
        el('span', { class: 'pdf-num', text: String(i + 1) }), el('span', { class: 'grow pdf-arq', text: nomeDe(p), title: p }),
        el('button', { class: 'btn ghost', type: 'button', text: '↑', 'aria-label': `Subir ${nomeDe(p)}`, disabled: i === 0 ? true : null, onclick: () => { S.juntar = mover(L, i, -1); pintar(); } }),
        el('button', { class: 'btn ghost', type: 'button', text: '↓', 'aria-label': `Descer ${nomeDe(p)}`, disabled: i === L.length - 1 ? true : null, onclick: () => { S.juntar = mover(L, i, 1); pintar(); } }),
        el('button', { class: 'btn ghost', type: 'button', 'aria-label': `Tirar ${nomeDe(p)} da lista`, title: 'Tirar da lista', onclick: () => { S.juntar = L.filter((_, j) => j !== i); pintar(); } }, icon('close', { size: 14 }))))) : null,
      el('button', { class: 'btn', type: 'button', onclick: adicionar }, icon('plus', { size: 16 }), el('span', { text: 'Adicionar PDFs…' })),
      rodape('Juntar e salvar como…', L.length >= 2, () => salvar('juntos', (saida) => invoke('pdf_juntar', { paths: L, saida }), 'PDFs juntos', S.path || L[0]),
        L.length < 2 ? 'Escolha pelo menos dois PDFs.' : null),
    ];
  }

  if (path) await abrir(path); else { mostrar(); pintar(); }

  return {
    isDirty: () => S.notas.length > 0 || paginasMudaram(S.paginas) || S.assin.desenhou,
    getText: () => '',
    focus: () => raiz.querySelector('.pdf-abas button:not([disabled])')?.focus(),
    fechar: () => { fechado = true; },
    abrir,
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
    if (!algo) { algo = true; aoDesenhar(); }
  });
  const solta = () => { if (ultimo && !algo) { algo = true; aoDesenhar(); } ultimo = null; };
  canvas.addEventListener('pointerup', solta); canvas.addEventListener('pointercancel', solta);
  return {
    canvas,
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
