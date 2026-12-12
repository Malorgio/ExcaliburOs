// Escritório › Apresentação: a tela completa (faixa, miniaturas, slide, anotações, barra de status, apresentação de slides)
// sobre o motor isolado. O motor desenha o slide (PNG) e decide o que cada clique e cada tecla fazem; aqui ficam só a
// moldura da seleção, as alças, o cursor de texto e os painéis, a partir do `estado`.
import { pickFile, pickSave } from '../../api.js';
import { el, clear, toast, errMsg, confirmBox, usarCss } from '../../util.js';
import { iconBtn } from '../../icons.js';
import { popMenu } from '../../desktop/menu.js';
import { getAccount } from '../../desktop/lock.js';
import { abrirMotor } from '../motor.js';
import { criarFaixa, abrirCaixa, flutuante, paleta, janela } from '../faixa-ui.js';
import { FAIXA } from './faixa.js';
import { MENUS, CAIXAS, parametros, temaPt, LAYOUT_PT, FORMAS, TRANSICOES, CATEGORIA_TR, ANIMACOES, CLASSE_AN, opcaoPt, SIMBOLOS } from './menus.js';
import { lembrar } from '../../files/recentes.js';

export const ABRE = ['pptx', 'potx', 'ppt'];
export const telas = new WeakMap(); // o autoteste lê o estado por aqui
const PX = 96 / 72; // pontos do slide → pixels CSS a 100%
const MAX_ESCALA = 4;
const TAMANHOS = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96];
const IMAGENS = ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg', 'tif', 'tiff'];
const MAC = /Mac/.test(navigator.platform);
// teclas que vão ao motor pelo nome; o resto chega como texto digitado
const NOMEADAS = new Set(['Enter', 'Escape', 'Backspace', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', 'F2', 'F3', 'F5', 'F7']);
const ALIN = { l: 'format.alignLeft', ctr: 'format.alignCenter', r: 'format.alignRight', just: 'format.justify' };

export async function criarApresentacao(root, opts = {}) {
  await usarCss('apps/escritorio');
  const m = await abrirMotor('apresentacao');
  m.chamar('usuario', { nome: getAccount()?.name || '' }).catch(() => {});
  const S = { e: null, zoom: null, caminho: null, miniaturas: [], ligados: {}, modo: 'normal', painel: null, copiado: null, show: null };

  // ---------- motor
  let atualizando = null, pedido = false;
  /** Lê o estado depois do que já está na fila e redesenha. Pedidos seguidos viram um só. */
  function atualizar() {
    if (atualizando) { pedido = true; return atualizando; }
    atualizando = (async () => {
      do {
        pedido = false;
        try { S.e = await m.chamar('estado'); } catch (e) { toast(errMsg(e), true); break; }
        desenhar();
      } while (pedido);
      atualizando = null;
      await pintar();
    })();
    return atualizando;
  }
  /** Um comando do motor; erros viram aviso. */
  async function agir(cmd, p = {}, { calado } = {}) {
    if (ESPECIAIS[cmd] && !p._cru) return ESPECIAIS[cmd](p);
    delete p._cru;
    try {
      const r = await m.chamar(cmd, p);
      const lig = r?.on ?? r?.hidden ?? r?.value;
      if (typeof lig === 'boolean') S.ligados[cmd] = lig;
      await atualizar();
      return r === undefined ? null : r;
    } catch (e) { if (!calado) toast(errMsg(e), true); await atualizar(); return undefined; }
  }
  function digitar(cmd, p = {}) { m.chamar(cmd, p).catch((e) => toast(errMsg(e), true)); atualizar(); }

  // ---------- o slide
  const canvas = el('canvas', { class: 'ap-canvas' });
  const sobre = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  sobre.setAttribute('class', 'ap-sobre'); sobre.setAttribute('aria-hidden', 'true');
  const entrada = el('textarea', { class: 'dc-entrada', 'aria-label': 'Slide', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', rows: 1 });
  const folha = el('div', { class: 'ap-folha' }, canvas, sobre, entrada);
  const palco = el('div', { class: 'ap-palco', tabindex: '-1' }, folha);
  const tam = () => S.e?.tamanho || [960, 540];
  /** Zoom que cabe na área do palco (o "Ajustar à Janela" do PowerPoint). */
  function zoomAjustado() {
    const r = palco.getBoundingClientRect(), [w, h] = tam();
    return Math.max(0.1, Math.min((r.width - 48) / (w * PX), (r.height - 40) / (h * PX)));
  }
  const z = () => S.zoom ?? zoomAjustado();
  const k = () => z() * PX;
  const escala = () => Math.min(MAX_ESCALA, k() * (devicePixelRatio || 1));

  let pintando = false, repintar = false, escalaFeita = 0;
  /** Desenha o slide atual e as miniaturas que mudaram (o motor responde `null` quando nada mudou). */
  async function pintar() {
    if (pintando) { repintar = true; return; }
    pintando = true;
    try {
      do {
        repintar = false;
        if (!S.e) break;
        const i = S.e.atual, e = escala();
        if (S.modo !== 'sorter') {
          const r = await m.chamar('slide', { i, escala: e, tudo: escalaFeita !== e || S.slidePintado !== i }).catch(() => null);
          if (r) { await desenharPng(canvas, r); escalaFeita = e; S.slidePintado = i; }
        }
        await pintarMiniaturas();
      } while (repintar);
    } finally { pintando = false; }
  }
  async function desenharPng(cv, r) {
    const img = new Image(); img.src = 'data:image/png;base64,' + r.png;
    await img.decode().catch(() => {});
    if (cv.width !== r.w || cv.height !== r.h) { cv.width = r.w; cv.height = r.h; }
    const c = cv.getContext('2d'); c.clearRect(0, 0, r.w, r.h); c.drawImage(img, 0, 0);
  }

  /** Moldura da seleção, alças, cursor, faixas de texto selecionado, retângulo de seleção e guias. */
  function desenhar() {
    const e = S.e; if (!e) return;
    const [w, h] = tam(), kk = k();
    folha.style.width = w * kk + 'px'; folha.style.height = h * kk + 'px';
    sobre.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const ns = 'http://www.w3.org/2000/svg', no = (t, a) => { const n = document.createElementNS(ns, t); for (const [x, v] of Object.entries(a)) n.setAttribute(x, v); return n; };
    const px = 1 / kk; // 1 pixel de tela em pontos do slide
    const partes = [];
    for (const f of e.formas) {
      const c = [f.x + f.w / 2, f.y + f.h / 2];
      const g = no('g', { transform: `rotate(${f.rot || 0} ${c[0]} ${c[1]})` });
      g.append(no('rect', { x: f.x, y: f.y, width: Math.max(f.w, px), height: Math.max(f.h, px), class: 'ap-moldura' + (e.editando === f.id ? ' texto' : ''), 'stroke-width': px * 1.2 }));
      partes.push(g);
      if (f.travada) continue;
      if (!f.linha) partes.push(no('circle', { cx: f.giro[0], cy: f.giro[1], r: px * 5, class: 'ap-giro', 'stroke-width': px * 1.2 }));
      for (const [x, y] of f.alcas) partes.push(no('circle', { cx: x, cy: y, r: px * 4.5, class: 'ap-alca', 'stroke-width': px * 1.2 }));
      for (const [x, y] of f.ajustes) partes.push(no('rect', { x: x - px * 4, y: y - px * 4, width: px * 8, height: px * 8, class: 'ap-ajuste', 'stroke-width': px }));
    }
    for (const q of e.faixas) partes.unshift(no('polygon', { points: q.map((p) => p.join(',')).join(' '), class: 'ap-faixa' }));
    if (e.cursor && !e.faixas.length) partes.push(no('line', { x1: e.cursor[0], y1: e.cursor[1], x2: e.cursor[2], y2: e.cursor[3], class: 'ap-cursor', 'stroke-width': px * 1.5 }));
    const d = e.desenho || {};
    if (d.marquee) partes.push(no('rect', { x: d.marquee[0], y: d.marquee[1], width: d.marquee[2], height: d.marquee[3], class: 'ap-marquee', 'stroke-width': px }));
    if (d.previa) partes.push(no('rect', { x: d.previa[0], y: d.previa[1], width: d.previa[2], height: d.previa[3], class: 'ap-previa', 'stroke-width': px }));
    for (const [vert, pos, de, ate] of d.guias || []) partes.push(no('line', vert ? { x1: pos, y1: de, x2: pos, y2: ate, class: 'ap-guia', 'stroke-width': px } : { x1: de, y1: pos, x2: ate, y2: pos, class: 'ap-guia', 'stroke-width': px }));
    if (d.tinta?.length > 1) partes.push(no('polyline', { points: d.tinta.map((p) => p.join(',')).join(' '), class: 'ap-tinta', 'stroke-width': px * 2 }));
    sobre.replaceChildren(...partes);
    if (e.cursor) { entrada.style.left = e.cursor[0] * kk + 'px'; entrada.style.top = e.cursor[1] * kk + 'px'; entrada.style.fontSize = Math.max(10, (e.fmt?.size || 18) * kk) + 'px'; }
    folha.classList.toggle('desenhando', e.ferramenta?.kind && e.ferramenta.kind !== 'select');
    montarMiniaturas(); notasDoSlide(); status(); titulo();
    faixa.mostrar(contextos());
    if (S.painel) S.painel.refaz?.();
    if (S.modo === 'sorter') classificacao();
    if (document.activeElement === document.body || (no2.contains(document.activeElement) && !document.activeElement.closest('.esc-faixa,.esc-topo,.ap-notas,.dc-lado,.dc-pe,.ap-minis'))) foco();
  }
  const foco = () => entrada.focus({ preventScroll: true });

  // ---------- mouse no slide
  const ponto = (ev) => { const b = folha.getBoundingClientRect(); return { x: (ev.clientX - b.left) / k(), y: (ev.clientY - b.top) / k() }; };
  const mods = (ev) => ({ shift: ev.shiftKey, alt: ev.altKey, cmd: MAC ? ev.metaKey : ev.ctrlKey });
  folha.addEventListener('pointerdown', async (ev) => {
    if (ev.button === 2) return;
    if (ev.button !== 0) return;
    ev.preventDefault(); foco();
    // o pointerdown não traz a contagem de cliques: conta aqui, como o sistema
    const agora = performance.now(), ult = S.ultClique;
    const n = ult && agora - ult.t < 500 && Math.hypot(ev.clientX - ult.x, ev.clientY - ult.y) < 5 ? Math.min(3, ult.n + 1) : 1;
    S.ultClique = { t: agora, x: ev.clientX, y: ev.clientY, n };
    const tol = 6 / k();
    // a digitação espera o clique terminar: a primeira letra vai para a caixa clicada
    let fim; S.clique = new Promise((ok) => { fim = ok; });
    let ultimo = null, indo = null, solto = false, arrastou = false;
    const mover = (e2) => {
      if (!(e2.buttons & 1) || solto) return;
      ultimo = { ...ponto(e2), ...mods(e2) }; arrastou = true;
      if (indo) return;
      indo = (async () => {
        await desceu;
        while (ultimo && !solto) { const q = ultimo; ultimo = null; await m.chamar('ponteiro', { tipo: 'drag', ...q, tol }).catch(() => {}); await atualizar(); }
        indo = null;
      })();
    };
    const soltar = async (e2) => {
      solto = true;
      folha.removeEventListener('pointermove', mover); folha.removeEventListener('pointerup', soltar); folha.removeEventListener('pointercancel', soltar);
      await desceu; await indo;
      // o motor mede a forma pelo último arrasto: o ponto onde o botão subiu também conta
      if (arrastou) await m.chamar('ponteiro', { tipo: 'drag', ...ponto(e2), ...mods(e2), tol }).catch(() => {});
      await m.chamar('ponteiro', { tipo: 'up', ...ponto(e2), ...mods(e2), tol }).catch((er) => toast(errMsg(er), true));
      if (n >= 2) await m.chamar('ponteiro', { tipo: n === 2 ? 'duplo' : 'triplo', ...ponto(e2), ...mods(e2), tol }).catch(() => {});
      if (S.pincel) await aplicarPincel();
      await atualizar(); fim();
    };
    folha.setPointerCapture(ev.pointerId);
    folha.addEventListener('pointermove', mover); folha.addEventListener('pointerup', soltar); folha.addEventListener('pointercancel', soltar);
    const desceu = m.chamar('ponteiro', { tipo: 'down', ...ponto(ev), ...mods(ev), tol }).catch((er) => toast(errMsg(er), true));
    await desceu; await atualizar();
  });
  folha.addEventListener('contextmenu', async (ev) => {
    ev.preventDefault();
    await m.chamar('ponteiro', { tipo: 'direito', ...ponto(ev), ...mods(ev), tol: 6 / k() }).catch(() => {});
    await atualizar();
    const e = S.e, l = [['Recortar', 'edit.cut'], ['Copiar', 'edit.copy'], ['Colar', 'edit.paste'], 'sep'];
    if (e.editando) l.push(['Fonte…', 'd:fonte'], ['Marcadores', MENUS.marcadores], ['Numeração', MENUS.numeracao], 'sep', ['Link…', 'd:link'], ['Sinônimos', 'd:sinonimos']);
    else if (e.formas.length) l.push(['Agrupar', MENUS.agrupar], ['Trazer para a Frente', MENUS.avancar], ['Enviar para Trás', MENUS.recuar], 'sep', ['Editar Texto', 'text.edit'], ['Tamanho e Posição…', 'd:tamanho'], ['Editar Texto Alt…', 'd:textoalt'], ['Novo Comentário…', 'd:comentario'], 'sep', ['Excluir', 'edit.delete']);
    else l.push(['Layout', MENUS.layouts], ['Redefinir Slide', 'slide.reset'], ['Formatar Plano de Fundo…', 'd:fundo'], 'sep', ['Novo Slide', 'slide.new'], ['Ocultar Slide', 'slide.hide'], ['Novo Comentário…', 'd:comentario']);
    popMenu(ev.clientX, ev.clientY, faixa.itensMenu(l), { onClose: foco });
  });
  palco.addEventListener('pointerdown', (ev) => { if (ev.target === palco) { ev.preventDefault(); agir('edit.deselect', {}, { calado: true }); foco(); } });
  palco.addEventListener('wheel', (ev) => {
    if (ev.ctrlKey || ev.metaKey) { ev.preventDefault(); zoom(z() * (ev.deltaY < 0 ? 1.1 : 1 / 1.1)); return; }
    // fora do zoom, a roda passa de slide quando o slide inteiro cabe na tela
    if (S.zoom == null && Math.abs(ev.deltaY) > 30 && !S.rodando) { S.rodando = true; setTimeout(() => { S.rodando = false; }, 250); agir(ev.deltaY > 0 ? 'slide.next' : 'slide.previous', {}, { calado: true }); }
  }, { passive: false });

  // ---------- teclado
  entrada.addEventListener('keydown', async (ev) => {
    if (ev.isComposing || ev.keyCode === 229) return;
    const cmd = MAC ? ev.metaKey : ev.ctrlKey, t = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
    const local = cmd && LOCAIS[(ev.shiftKey ? 'S+' : '') + t];
    if (local) { ev.preventDefault(); ev.stopPropagation(); return local(); }
    if (cmd && (t === 'c' || t === 'x') && !ev.shiftKey && !ev.altKey) { ev.preventDefault(); ev.stopPropagation(); return copiar(t === 'x'); }
    if (cmd && t === 'v') { ev.stopPropagation(); S.colarTexto = ev.shiftKey; return; } // o evento "paste" traz o conteúdo
    if (ev.key === 'Escape' && S.pincel) { S.pincel = false; folha.classList.remove('pincel'); return faixa.marcar(); }
    if (!NOMEADAS.has(ev.key) && !cmd) return; // texto: chega pelo beforeinput
    if (ev.key === 'F5') { ev.preventDefault(); return apresentar(ev.shiftKey ? S.e?.atual : 0); }
    ev.preventDefault(); ev.stopPropagation();
    if (ev.key === 'Tab' && !S.e?.editando && !S.e?.formas.length) return;
    const r = await m.chamar('tecla', { key: ev.key, ...mods(ev) }).catch((er) => { toast(errMsg(er), true); return null; });
    if (r?.command && CAIXA_DE[r.command]) return caixa(CAIXA_DE[r.command]);
    await atualizar();
  });
  entrada.addEventListener('beforeinput', async (ev) => {
    if (ev.isComposing) return;
    if (ev.inputType !== 'insertText' || !ev.data) return;
    ev.preventDefault();
    const texto = ev.data;
    S.digitos = (S.digitos || Promise.resolve()).then(async () => {
      await S.clique;
      // com uma forma selecionada, digitar começa a escrever nela (como no PowerPoint)
      const entrar = async () => { await m.chamar('text.edit', { end: true }); S.e.editando = S.e.formas[0].id; };
      if (!S.e?.editando && S.e?.formas.length === 1) await entrar().catch(() => {});
      if (!S.e?.editando) return;
      // o estado local pode estar um passo atrás do motor: sem ponto de inserção, entra na caixa e tenta de novo
      await m.chamar('text.insert', { text: texto })
        .catch(async (er) => { if (S.e?.formas.length !== 1) throw er; await entrar(); await m.chamar('text.insert', { text: texto }); })
        .catch((er) => toast(errMsg(er), true));
      atualizar();
    });
  });
  entrada.addEventListener('compositionstart', () => entrada.classList.add('compondo'));
  entrada.addEventListener('compositionend', (ev) => { entrada.classList.remove('compondo'); entrada.value = ''; if (ev.data) digitar('text.insert', { text: ev.data }); });
  entrada.addEventListener('input', () => { if (!entrada.classList.contains('compondo')) entrada.value = ''; });
  entrada.addEventListener('paste', (ev) => {
    ev.preventDefault();
    const d = ev.clipboardData, text = d?.getData('text/plain') || '', html = d?.getData('text/html') || '';
    const img = [...(d?.items || [])].find((x) => x.type.startsWith('image/'))?.getAsFile();
    if (img && !text) return colarImagem(img);
    // o que foi copiado daqui volta inteiro (formas, slides), pela área de transferência do motor
    if (!text || text === S.copiado) return agir('edit.paste', { _cru: 1 });
    agir(S.colarTexto ? 'edit.pasteText' : 'edit.paste', { text, ...(html && !S.colarTexto ? { html } : {}), _cru: 1 }); S.colarTexto = false;
  });
  async function colarImagem(f) { const b = new Uint8Array(await f.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); agir('insert.picture', { data: btoa(s), _cru: 1 }); }
  async function copiar(cortar, slides) {
    try {
      const r = await m.chamar(cortar ? 'edit.cut' : 'edit.copy', slides ? { scope: 'slides' } : {});
      S.copiado = r?.text || '';
      await m.copiar(S.copiado, r?.html || null);
      if (cortar) await atualizar();
    } catch (e) { toast(errMsg(e), true); }
  }
  async function colar() { try { const t = await (await import('../../api.js')).invoke('office_paste'); await agir('edit.paste', t && t !== S.copiado ? { text: t, _cru: 1 } : { _cru: 1 }); } catch { await agir('edit.paste', { _cru: 1 }); } }
  const LOCAIS = { s: () => salvar(), 'S+s': () => salvar(true), o: () => escolherArquivo(), n: () => abrir(null), p: () => imprimir(), f: () => caixa('localizar'), k: () => caixa('link'), t: () => caixa('fonte'), 'S+n': () => agir('slide.new'), Enter: () => apresentar(S.e?.atual), 'S+Enter': () => apresentar(0) };

  // ---------- comandos que a tela faz
  const CAIXA_DE = { 'format.fontDialog': 'fonte', 'text.find': 'localizar', 'text.replace': 'substituir', 'comment.add': 'comentario', 'insert.hyperlink': 'link', 'review.spelling': 'ortografia' };
  const tabelaOpcao = (k2) => async () => { const v = !(S.ligados[`look.${k2}`] ?? ['headerRow', 'bandedRows'].includes(k2)); S.ligados[`look.${k2}`] = v; await agir('table.options', { [k2]: v }); };
  const ESPECIAIS = {
    'edit.copy': () => copiar(false), 'edit.cut': () => copiar(true), 'edit.paste': () => colar(),
    'format.painter': async () => { if (S.pincel) { S.pincel = false; folha.classList.remove('pincel'); return faixa.marcar(); } const r = await m.chamar('format.painter', {}).catch((e) => { toast(errMsg(e), true); return null; }); if (r !== null) { S.pincel = true; folha.classList.add('pincel'); faixa.marcar(); } },
    'insert.picture': () => inserirArquivo('insert.picture', 'Imagens', IMAGENS),
    'insert.video': () => inserirArquivo('insert.video', 'Vídeos', ['mp4', 'mov', 'm4v']),
    'insert.audio': () => inserirArquivo('insert.audio', 'Áudios', ['mp3', 'm4a', 'wav']),
    'picture.change': () => inserirArquivo('picture.change', 'Imagens', IMAGENS),
    'insert.textBox': () => ferramenta('texto'),
    'tool.select': () => ferramenta('select'), 'tool.pen': () => ferramenta('tinta', { modo: 'pen', cor: '1F3A93', largura: 2 }), 'tool.highlighter': () => ferramenta('tinta', { modo: 'highlighter', cor: 'FFE500', largura: 10 }), 'tool.eraser': () => ferramenta('tinta', { modo: 'eraser' }),
    'show.fromStart': () => apresentar(0), 'show.fromCurrent': () => apresentar(S.e?.atual ?? 0),
    'transition.preview': () => apresentar(S.e?.atual ?? 0, { janela: true, umSlide: true }), 'animation.preview': () => apresentar(S.e?.atual ?? 0, { janela: true, umSlide: true }),
    'transition.onClick': async () => { const v = !(S.ligados['transition.onClick'] ?? true); S.ligados['transition.onClick'] = v; await agir('transition.timing', { onClick: v }); },
    'slide.hide': () => agir('slide.hide', { hidden: !S.e?.ocultos.includes(S.e.atual), _cru: 1 }),
    'design.hideBackgroundGraphics': async () => { const v = !S.ligados['design.hideBackgroundGraphics']; S.ligados['design.hideBackgroundGraphics'] = v; await agir('design.hideBackgroundGraphics', { hide: v, _cru: 1 }); },
    'view.normal': () => modo('normal'), 'view.sorter': () => modo('sorter'), 'view.notesPage': () => modo('notas'), 'view.reading': () => apresentar(S.e?.atual ?? 0, { janela: true }),
    'view.notes': () => { no2.classList.toggle('sem-notas'); faixa.marcar(); requestAnimationFrame(() => zoom(S.zoom)); },
    'view.gridlines': () => { folha.classList.toggle('grade'); faixa.marcar(); },
    'view.comments': () => painel('comentarios'), 'selection.pane': () => painel('selecao'), 'animation.pane': () => painel('animacoes'),
    'view.zoom': () => caixa('zoom'), 'view.fit': () => zoom(null),
    'look.headerRow': tabelaOpcao('headerRow'), 'look.firstColumn': tabelaOpcao('firstColumn'), 'look.totalRow': tabelaOpcao('totalRow'), 'look.lastColumn': tabelaOpcao('lastColumn'), 'look.bandedRows': tabelaOpcao('bandedRows'), 'look.bandedColumns': tabelaOpcao('bandedColumns'),
    'table.alignLeft': () => agir('table.cellAlign', { align: 'left' }), 'table.alignCenter': () => agir('table.cellAlign', { align: 'center' }), 'table.alignRight': () => agir('table.cellAlign', { align: 'right' }),
    'table.alignTop': () => agir('table.cellAlign', { anchor: 'top' }), 'table.alignMiddle': () => agir('table.cellAlign', { anchor: 'middle' }), 'table.alignBottom': () => agir('table.cellAlign', { anchor: 'bottom' }),
    'shape.editPoints': () => agir('shape.editPoints', { _cru: 1 }),
  };
  async function ferramenta(tipo, extra = {}) {
    try { await m.chamar('ferramenta', { tipo, ...extra }); } catch (e) { toast(errMsg(e), true); }
    await atualizar(); foco();
    if (tipo !== 'select') toast(tipo === 'texto' ? 'Arraste no slide para criar a caixa de texto.' : tipo === 'forma' ? 'Arraste no slide para desenhar a forma.' : 'Desenhe no slide. Esc volta ao ponteiro.');
  }
  async function aplicarPincel() { S.pincel = false; folha.classList.remove('pincel'); await agir('format.painterApply', {}, { calado: true }); faixa.marcar(); }
  async function inserirArquivo(cmd, nome, exts) {
    const p = await pickFile([{ name: nome, extensions: exts }]).catch(() => null);
    if (!p) return;
    try { await agir(cmd, { path: await m.importar(p), _cru: 1 }); } catch (e) { toast(errMsg(e), true); }
  }

  // ---------- zoom e modos
  function zoom(v) {
    S.zoom = v == null ? null : Math.min(4, Math.max(0.1, v));
    const pctN = Math.round(z() * 100); pct.textContent = pctN + '%'; barra.value = String(pctN);
    escalaFeita = 0;
    if (S.e) desenhar();
    pintar();
  }
  function modo(mo) {
    S.modo = mo;
    no2.dataset.modo = mo;
    if (mo !== 'sorter') clear(grade);
    if (mo === 'sorter') classificacao();
    faixa.marcar(); escalaFeita = 0;
    requestAnimationFrame(() => { zoom(S.zoom); foco(); });
  }

  // ---------- miniaturas (coluna da esquerda) e classificação de slides
  const minis = el('nav', { class: 'ap-minis', 'aria-label': 'Slides' });
  const grade = el('div', { class: 'ap-grade' });
  function montarMiniaturas() {
    const n = S.e.slides, secoes = S.e.secoes || [];
    while (S.miniaturas.length > n) S.miniaturas.pop().no.remove();
    while (S.miniaturas.length < n) {
      const i = S.miniaturas.length, cv = el('canvas', { class: 'ap-mini-cv' });
      const no = el('button', { class: 'ap-mini', type: 'button', draggable: 'true', 'data-i': i }, el('span', { class: 'n' }), cv);
      no.addEventListener('click', (ev) => irPara(+no.dataset.i, ev));
      no.addEventListener('contextmenu', (ev) => menuMiniatura(ev, +no.dataset.i));
      no.addEventListener('dragstart', (ev) => { ev.dataTransfer.setData('text/x-slide', no.dataset.i); ev.dataTransfer.effectAllowed = 'move'; });
      no.addEventListener('dragover', (ev) => { if (ev.dataTransfer.types.includes('text/x-slide')) { ev.preventDefault(); no.classList.add('alvo'); } });
      no.addEventListener('dragleave', () => no.classList.remove('alvo'));
      no.addEventListener('drop', (ev) => { ev.preventDefault(); no.classList.remove('alvo'); const de = +ev.dataTransfer.getData('text/x-slide'), para = +no.dataset.i; if (de !== para) agir('slide.move', { from: de, to: para }); });
      no.addEventListener('keydown', (ev) => {
        if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); excluirSlides(); }
        else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); const j = Math.min(S.e.slides - 1, Math.max(0, +no.dataset.i + (ev.key === 'ArrowDown' ? 1 : -1))); irPara(j).then(() => S.miniaturas[j]?.no.focus()); }
        else if (ev.key === 'Enter') { ev.preventDefault(); agir('slide.new', { at: +no.dataset.i + 1 }); }
      });
      minis.append(no);
      S.miniaturas.push({ no, cv, pronto: false });
    }
    // seções: um título antes do primeiro slide de cada uma
    minis.querySelectorAll('.ap-secao').forEach((x) => x.remove());
    for (const s of secoes) if (s.inicio != null && S.miniaturas[s.inicio]) minis.insertBefore(el('div', { class: 'ap-secao', text: s.nome || 'Seção sem Título' }), S.miniaturas[s.inicio].no);
    const [w, h] = tam();
    S.miniaturas.forEach((t, i) => {
      t.no.dataset.i = i;
      t.no.firstChild.textContent = String(i + 1);
      const marcado = i === S.e.atual || S.e.marcados.includes(i);
      t.no.classList.toggle('on', i === S.e.atual); t.no.classList.toggle('marcado', marcado);
      t.no.classList.toggle('oculto', S.e.ocultos.includes(i));
      t.no.setAttribute('aria-current', i === S.e.atual ? 'true' : 'false');
      t.no.setAttribute('aria-label', `Slide ${i + 1}${S.e.ocultos.includes(i) ? ' (oculto)' : ''}`);
      t.cv.style.aspectRatio = `${w} / ${h}`;
    });
  }
  async function pintarMiniaturas() {
    const [w] = tam(), e = Math.min(1, (156 * (devicePixelRatio || 1)) / w);
    for (const [i, t] of S.miniaturas.entries()) {
      const r = await m.chamar('slide', { i, escala: e, edit: false, tudo: !t.pronto || t.escala !== e }).catch(() => null);
      if (r) { await desenharPng(t.cv, r); t.pronto = true; t.escala = e; }
      if (repintar) return;
    }
    if (S.modo === 'sorter') await pintarGrade();
  }
  async function irPara(i, ev) {
    if (ev?.shiftKey) await m.chamar('slide.selectRange', { to: i }).catch(() => {});
    else if (ev && (MAC ? ev.metaKey : ev.ctrlKey)) await m.chamar('slide.selectSlides', { indices: [i], add: true }).catch(() => {});
    else await m.chamar('slide.go', { index: i }).catch((e) => toast(errMsg(e), true));
    await atualizar();
  }
  async function excluirSlides() {
    const l = S.e.marcados.length ? S.e.marcados : [S.e.atual];
    if (S.e.slides - l.length < 1) return toast('A apresentação precisa ter pelo menos um slide.');
    await agir('edit.delete', { scope: 'slides' });
  }
  function menuMiniatura(ev, i) {
    ev.preventDefault();
    const vai = S.e.marcados.includes(i) ? Promise.resolve() : irPara(i);
    vai.then(() => popMenu(ev.clientX, ev.clientY, faixa.itensMenu([
      ['Recortar', () => copiar(true, true)], ['Copiar', () => copiar(false, true)], ['Colar', () => agir('edit.paste', { scope: 'slides', _cru: 1 })], 'sep',
      ['Novo Slide', 'slide.new', { at: i + 1 }], ['Duplicar Slide', 'slide.duplicate', { index: i }], ['Excluir Slide', () => excluirSlides()], 'sep',
      ['Adicionar Seção', 'd:novasecao'], ['Layout', MENUS.layouts], ['Redefinir Slide', 'slide.reset'], ['Formatar Plano de Fundo…', 'd:fundo'], 'sep',
      [S.e.ocultos.includes(i) ? 'Mostrar Slide' : 'Ocultar Slide', 'slide.hide', { index: i, hidden: !S.e.ocultos.includes(i), _cru: 1 }],
    ]), { onClose: foco }));
  }
  const gradeCv = [];
  function classificacao() {
    const n = S.e?.slides || 0;
    while (gradeCv.length > n) gradeCv.pop().no.remove();
    while (gradeCv.length < n) {
      const i = gradeCv.length, cv = el('canvas', { class: 'ap-mini-cv' });
      const no = el('button', { type: 'button', class: 'ap-cartao', 'data-i': i, ondblclick: () => { irPara(+no.dataset.i).then(() => modo('normal')); }, onclick: (ev) => irPara(+no.dataset.i, ev), oncontextmenu: (ev) => menuMiniatura(ev, +no.dataset.i) }, cv, el('span', { class: 'n' }));
      grade.append(no); gradeCv.push({ no, cv, pronto: false });
    }
    if (!grade.isConnected) palco.append(grade);
    const [w, h] = tam();
    gradeCv.forEach((t, i) => { t.no.dataset.i = i; t.no.lastChild.textContent = String(i + 1); t.no.classList.toggle('on', i === S.e.atual || S.e.marcados.includes(i)); t.cv.style.aspectRatio = `${w} / ${h}`; });
  }
  async function pintarGrade() {
    const [w] = tam(), e = Math.min(1.5, (240 * (devicePixelRatio || 1)) / w);
    for (const [i, t] of gradeCv.entries()) {
      // a grade usa outra escala que as miniaturas: sempre pede a imagem inteira
      const r = await m.chamar('slide', { i, escala: e, edit: false, tudo: true }).catch(() => null);
      if (r) { await desenharPng(t.cv, r); t.pronto = true; }
      if (repintar) return;
    }
    S.miniaturas.forEach((t) => { t.pronto = false; }); // a escala do motor mudou: as miniaturas pedem de novo
  }

  // ---------- anotações
  const notas = el('textarea', { class: 'ap-notas-t', 'aria-label': 'Anotações do slide', placeholder: 'Clique para adicionar anotações', spellcheck: 'true' });
  let notasTimer = 0, notasDe = -1;
  notas.addEventListener('input', () => {
    clearTimeout(notasTimer);
    const i = S.e?.atual, t = notas.value;
    notasTimer = setTimeout(() => m.chamar('slide.notes', { text: t, index: i, coalesce: true }).then(() => atualizar()).catch((e) => toast(errMsg(e), true)), 400);
  });
  notas.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Escape') foco(); });
  function notasDoSlide() {
    if (document.activeElement === notas && notasDe === S.e.atual) return;
    notasDe = S.e.atual;
    if (notas.value !== S.e.notas) notas.value = S.e.notas || '';
  }

  // ---------- painéis da direita
  const lado = el('aside', { class: 'dc-lado', hidden: true });
  function painel(tipo) {
    if (S.painel?.tipo === tipo) { S.painel = null; lado.hidden = true; faixa.marcar(); return foco(); }
    const corpo = el('div', { class: 'dc-painel' }), T = { comentarios: 'Comentários', selecao: 'Seleção', animacoes: 'Painel de Animação' };
    S.painel = { tipo, corpo, refaz: () => preencher(tipo, corpo) };
    lado.hidden = false;
    clear(lado).append(el('header', {}, el('strong', { text: T[tipo] }), iconBtn('close', 'Fechar painel', () => painel(tipo), { size: 15 })), corpo);
    preencher(tipo, corpo, true); faixa.marcar();
  }
  async function preencher(tipo, corpo, sempre) {
    const rev = `${S.e?.rev}:${S.e?.atual}:${S.e?.formas.map((f) => f.id).join()}`; if (!sempre && S.painel?.rev === rev) return; S.painel.rev = rev;
    if (tipo === 'comentarios') {
      const l = await m.chamar('comment.list').catch(() => []);
      return clear(corpo).append(...((l || []).length ? l.map((c, i) => el('article', { class: 'dc-coment' + (c.resolved ? ' ok' : '') },
        el('header', {}, el('strong', { text: c.author || 'Você' }), el('small', { text: c.date ? new Date(c.date).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '' })), el('p', { text: c.text }),
        (c.replies || []).map((r) => el('p', { class: 'resp' }, el('strong', { text: (r.author || 'Você') + ': ' }), r.text)),
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn', text: 'Responder', onclick: () => abrirCaixa({ t: 'Responder', c: 'comment.reply', f: [['text', 'Resposta', 'longo']] }, ctxCaixa, { index: c.index ?? i }) }), el('button', { type: 'button', class: 'btn', text: c.resolved ? 'Reabrir' : 'Resolver', onclick: () => agir('comment.resolve', { index: c.index ?? i, resolved: !c.resolved }) }), el('button', { type: 'button', class: 'btn', text: 'Excluir', onclick: () => agir('comment.delete', { index: c.index ?? i }) })))) : [el('p', { class: 'muted', text: 'Nenhum comentário neste slide. Use Revisão › Novo Comentário.' })]));
    }
    if (tipo === 'selecao') {
      const r = await m.chamar('slide.inspect', { index: S.e.atual }).catch(() => null), l = (r?.shapes || []).slice().reverse();
      const sel = new Set(S.e.formas.map((f) => f.id));
      return clear(corpo).append(el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn', text: 'Mostrar Tudo', onclick: () => agir('selection.showAll') }), el('button', { type: 'button', class: 'btn', text: 'Ocultar Tudo', onclick: () => agir('selection.hideAll') })),
        el('div', { class: 'dc-lista' }, l.map((s) => el('div', { class: 'ap-sel-it' + (sel.has(s.id) ? ' on' : '') },
          el('button', { type: 'button', class: 'it', text: s.name || `Objeto ${s.id}`, onclick: (ev) => agir('selection.select', { id: s.id, toggle: MAC ? ev.metaKey : ev.ctrlKey }) }),
          iconBtn(s.hidden ? 'eyeOff' : 'eye', s.hidden ? `Mostrar ${s.name}` : `Ocultar ${s.name}`, () => agir('shape.visible', { ids: [s.id], visible: !!s.hidden }), { size: 14 })))));
    }
    if (tipo === 'animacoes') {
      const l = await m.chamar('animation.get').catch(() => []);
      return clear(corpo).append(...((l || []).length ? l.map((a, i) => el('div', { class: 'ap-an' },
        el('span', { class: 'n', text: String(i + 1) }), el('span', { class: 't', text: `${ANIMACOES[a.effect] || a.effect || 'Efeito'}${a.target != null ? ` · objeto ${a.target}` : ''}` }), el('small', { text: { onClick: 'Ao clicar', withPrevious: 'Com o anterior', afterPrevious: 'Após o anterior' }[a.start] || '' }),
        iconBtn('back', 'Mover antes', () => agir('animation.move', { index: i, to: Math.max(0, i - 1) }), { size: 13 }), iconBtn('forward', 'Mover depois', () => agir('animation.move', { index: i, to: i + 1 }), { size: 13 }), iconBtn('close', 'Remover', () => agir('animation.remove', { index: i }), { size: 13 }))) : [el('p', { class: 'muted', text: 'Nenhuma animação neste slide. Selecione um objeto e escolha um efeito em Animações.' })]),
        el('button', { type: 'button', class: 'btn', text: 'Reproduzir a Partir do Slide', onclick: () => apresentar(S.e.atual, { janela: true, umSlide: true }) }));
    }
  }

  // ---------- caixas
  const ctxCaixa = { chamar: (cmd, p) => (cmd === '_zoom' ? Promise.resolve(zoom((p.value || 100) / 100)) : m.chamar(cmd, p)), depois: () => atualizar(), foco, importar: m.importar, parametros };
  function caixa(nome, p) {
    if (nome === 'fonte') return caixaFonte();
    if (nome === 'paragrafo') return abrirCaixa(CAIXAS.espacamentolinhas, ctxCaixa);
    if (nome === 'localizar' || nome === 'substituir') return localizar(nome === 'substituir');
    const d = CAIXAS[nome];
    if (!d) return toast('Ainda não disponível.');
    return abrirCaixa(d, ctxCaixa, p);
  }
  function localizar(trocar) {
    const busca = el('input', { type: 'search', 'aria-label': 'Localizar', value: S.busca || '' }), troca = el('input', { type: 'text', 'aria-label': 'Substituir por', value: S.troca || '' });
    const mc = el('input', { type: 'checkbox' }), ww = el('input', { type: 'checkbox' }), saida = el('p', { class: 'muted', 'aria-live': 'polite' });
    let achados = [], pos = -1;
    const op = () => ({ text: busca.value, matchCase: mc.checked, wholeWords: ww.checked });
    const proxima = async () => {
      if (!busca.value) return; S.busca = busca.value;
      try {
        achados = (await m.chamar('text.find', op())) || [];
        if (!achados.length) { saida.textContent = 'Não encontrado.'; return; }
        pos = (pos + 1) % achados.length; const a = achados[pos];
        await m.chamar('slide.go', { index: a.slide });
        if (a.shape != null) { await m.chamar('text.edit', { id: a.shape, ...(a.cell ? { cell: a.cell } : {}) }); await m.chamar('text.select', { anchor: [a.para, a.start], caret: [a.para, a.end] }); }
        saida.textContent = `${pos + 1} de ${achados.length}${a.shape == null ? ' (nas anotações)' : ''}`;
        await atualizar();
      } catch (e) { saida.textContent = errMsg(e); }
    };
    const substituir = async (tudo) => {
      if (!busca.value) return; S.troca = troca.value;
      try { const r = await m.chamar('text.replace', { ...op(), with: troca.value, ...(tudo || !achados[pos] ? {} : { at: achados[pos] }) }); saida.textContent = `${r?.replaced ?? 0} substituição(ões).`; achados = []; pos = -1; await atualizar(); } catch (e) { saida.textContent = errMsg(e); }
    };
    janela(trocar ? 'Substituir' : 'Localizar', [el('label', { class: 'esc-campo' }, el('span', { text: 'Localizar' }), busca), trocar ? el('label', { class: 'esc-campo' }, el('span', { text: 'Substituir por' }), troca) : null, el('label', { class: 'esc-sim' }, mc, 'Diferenciar maiúsculas e minúsculas'), el('label', { class: 'esc-sim' }, ww, 'Localizar apenas palavras inteiras'), saida], [
      ...(trocar ? [{ t: 'Substituir', f: () => substituir(false) }, { t: 'Substituir Tudo', f: () => substituir(true) }] : []),
      { t: 'Localizar Próxima', principal: true, f: () => proxima() },
    ], { aoFechar: foco });
  }
  /** Fonte (⌘T): só o que mudou vai para o motor. */
  function caixaFonte() {
    const f = S.e?.fmt || {};
    const nome = el('input', { list: 'ap-fontes', value: f.font || '' }), tm = el('input', { list: 'ap-tamanhos', inputmode: 'decimal', value: f.size ? String(f.size).replace('.', ',') : '' });
    const estilo = el('select', {}, [['', 'Normal'], ['i', 'Itálico'], ['b', 'Negrito'], ['bi', 'Negrito Itálico']].map(([v, t]) => el('option', { value: v, text: t, selected: v === (f.bold ? 'b' : '') + (f.italic ? 'i' : '') })));
    const sub = el('select', {}, [['none', '(nenhum)'], ['sng', 'Simples'], ['dbl', 'Duplo'], ['heavy', 'Espesso'], ['dotted', 'Pontilhado'], ['dash', 'Tracejado'], ['wavy', 'Ondulado']].map(([v, t]) => el('option', { value: v, text: t, selected: v === (f.underline ? 'sng' : 'none') })));
    const cor = el('input', { type: 'color', value: '#000000' }); let corMudou = false; cor.oninput = () => { corMudou = true; };
    const marcas = [['strike', 'Tachado', f.strike], ['superscript', 'Sobrescrito', f.superscript], ['subscript', 'Subscrito', f.subscript]].map(([k2, t, v]) => [k2, el('input', { type: 'checkbox', checked: !!v }), t, !!v]);
    const antes = { nome: nome.value, tm: tm.value, estilo: estilo.value, sub: sub.value };
    const campo = (t, i) => el('label', { class: 'esc-campo' }, el('span', { text: t }), i);
    janela('Fonte', el('div', { class: 'dc-fonte' }, el('div', { class: 'row' }, campo('Fonte', nome), campo('Estilo', estilo), campo('Tamanho', tm)), el('div', { class: 'row' }, campo('Cor da fonte', cor), campo('Estilo de sublinhado', sub)),
      el('fieldset', {}, el('legend', { text: 'Efeitos' }), marcas.map(([, i, t]) => el('label', { class: 'esc-sim' }, i, t))), el('p', { class: 'muted', text: 'Só o que você mudar é aplicado.' })), [
      { t: 'OK', principal: true, f: async (fe) => {
        const p = {};
        if (nome.value.trim() && nome.value !== antes.nome) p.family = nome.value.trim();
        if (tm.value !== antes.tm) { const n = Number(tm.value.replace(',', '.')); if (n > 0) p.size = n; }
        if (estilo.value !== antes.estilo) { p.bold = estilo.value.includes('b'); p.italic = estilo.value.includes('i'); }
        if (sub.value !== antes.sub) p.underline = sub.value;
        if (corMudou) p.color = cor.value.toUpperCase();
        for (const [k2, i, , v] of marcas) if (i.checked !== v) { if (k2 === 'strike') p.strike = i.checked ? 'sng' : 'none'; else p.baseline = i.checked ? (k2 === 'superscript' ? 'super' : 'sub') : 'none'; }
        if (Object.keys(p).length) await agir('format.fontDialog', { ...p, _cru: 1 });
        fe();
      } },
    ], { aoFechar: foco });
  }

  // ---------- faixa
  const contextos = () => {
    const e = S.e || {}, l = [];
    if (e.tabela) l.push('tabela');
    if (e.formas?.length && !e.tabela) l.push(S.tipoSel === 'imagem' ? 'imagem' : S.tipoSel === 'grafico' ? 'grafico' : S.tipoSel === 'diagrama' ? 'diagrama' : 'forma');
    if (/Master/i.test(e.alvo || '')) l.push('mestre');
    return l;
  };
  // o tipo do objeto selecionado (imagem, gráfico, diagrama) decide a guia de contexto
  let tipoDe = '';
  async function lerTipo() {
    const ids = (S.e?.formas || []).map((f) => f.id).join();
    if (ids === tipoDe) return; tipoDe = ids;
    if (!ids) { S.tipoSel = null; return; }
    const r = await m.chamar('shape.inspect', { id: S.e.formas[0].id }).catch(() => null);
    const k2 = String(r?.kind || '');
    S.tipoSel = /picture|image/i.test(k2) ? 'imagem' : /chart/i.test(k2) ? 'grafico' : /smartArt|diagram/i.test(k2) ? 'diagrama' : 'forma';
    faixa.mostrar(contextos());
  }
  const fm = () => S.e?.fmt || {}, ferr = () => S.e?.ferramenta?.kind;
  const LIGA = {
    'format.bold': () => fm().bold, 'format.italic': () => fm().italic, 'format.underline': () => !!fm().underline, 'format.strikethrough': () => !!fm().strike,
    'format.bullets': () => fm().bullets, 'format.numbering': () => fm().numbering, 'format.painter': () => S.pincel || fm().painter,
    'format.alignLeft': () => fm().align === 'l', 'format.alignCenter': () => fm().align === 'ctr', 'format.alignRight': () => fm().align === 'r', 'format.justify': () => fm().align === 'just',
    'tool.select': () => !ferr() || ferr() === 'select', 'tool.pen': () => S.tinta === 'pen' && ferr() === 'ink', 'tool.highlighter': () => S.tinta === 'highlighter' && ferr() === 'ink', 'tool.eraser': () => S.tinta === 'eraser' && ferr() === 'ink',
    'slide.hide': () => S.e?.ocultos.includes(S.e.atual), 'view.normal': () => S.modo === 'normal', 'view.sorter': () => S.modo === 'sorter', 'view.notesPage': () => S.modo === 'notas',
    'view.notes': () => !no2.classList.contains('sem-notas'), 'view.gridlines': () => folha.classList.contains('grade'),
    'view.comments': () => S.painel?.tipo === 'comentarios', 'selection.pane': () => S.painel?.tipo === 'selecao', 'animation.pane': () => S.painel?.tipo === 'animacoes',
    'transition.onClick': () => S.ligados['transition.onClick'] ?? true, 'design.hideBackgroundGraphics': () => S.ligados['design.hideBackgroundGraphics'],
    'look.headerRow': () => S.ligados['look.headerRow'] ?? true, 'look.bandedRows': () => S.ligados['look.bandedRows'] ?? true,
  };
  const fontes = el('input', { class: 'esc-sel fonte', list: 'ap-fontes', 'aria-label': 'Fonte', spellcheck: 'false', onfocus: (ev) => ev.target.select(), onkeydown: (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') { ev.preventDefault(); if (fontes.value.trim()) agir('format.font', { family: fontes.value.trim() }); foco(); } if (ev.key === 'Escape') foco(); }, onchange: () => { if (fontes.value.trim() && fontes.value !== fm().font) agir('format.font', { family: fontes.value.trim() }); } });
  const tamanho = el('input', { class: 'esc-sel tam', list: 'ap-tamanhos', 'aria-label': 'Tamanho da fonte', inputmode: 'decimal', onfocus: (ev) => ev.target.select(), onkeydown: (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') { ev.preventDefault(); mudaTam(); foco(); } if (ev.key === 'Escape') foco(); }, onchange: () => mudaTam() });
  function mudaTam() { const n = Number(tamanho.value.replace(',', '.')); if (n >= 1 && n <= 4000 && n !== fm().size) agir('format.size', { size: n }); }
  const listaFontes = el('datalist', { id: 'ap-fontes' }), listaTam = el('datalist', { id: 'ap-tamanhos' }, TAMANHOS.map((n) => el('option', { value: String(n).replace('.', ',') })));
  for (const f of ['Inter', 'Aptos', 'Calibri', 'Arial', 'Helvetica Neue', 'Georgia', 'Times New Roman', 'Avenir Next', 'Montserrat', 'Lato', 'Merriweather', 'Open Sans', 'Playfair Display', 'Poppins', 'Roboto']) listaFontes.append(el('option', { value: f }));
  function grelha(b, itens, cls) { const f = flutuante(b, el('div', { class: 'esc-galeria ' + (cls || '') }, itens.map(([t, estilo, acao, tit]) => el('button', { type: 'button', style: estilo, text: t, title: tit || t, onclick: () => { f(); acao(); foco(); } })))); }
  function especial(n, i, b) {
    const cor = (cmd, vazio, chave = 'color', extra = {}) => paleta(b, vazio, (c) => { agir(cmd, c == null || c === 'none' ? { none: true, ...extra } : { [chave]: c, ...extra }); foco(); });
    if (n === 'cor') return cor('format.color', null);
    if (n === 'realce') return paleta(b, ['Sem Cor', null], (c) => { agir('format.highlight', c ? { color: c } : {}); foco(); });
    if (n === 'preenchimento') return cor('shape.fill', ['Sem Preenchimento', 'none']);
    if (n === 'contorno') return cor('shape.line', ['Sem Contorno', 'none']);
    if (n === 'sombratabela') return cor('table.cellFill', ['Sem Preenchimento', 'none']);
    if (n === 'contornotexto') return paleta(b, ['Sem Contorno', null], (c) => { agir('format.textOutline', c ? { color: c, width: 0.75 } : {}); foco(); });
    if (n === 'simbolo') return grelha(b, SIMBOLOS.map((s) => [s, '', () => agir('insert.symbol', { text: s })]), 'simb');
    if (n === 'estilosrapidos') return grelha(b, Array.from({ length: 42 }, (_, j) => [`Estilo ${j + 1}`, `border-left:4px solid var(--accent)`, () => agir('shape.quickStyle', { index: j })]), 'estilos');
    if (n === 'estilotabela') return grelha(b, [['Sem Estilo', 'none'], ['Grade', 'grid'], ...[1, 2, 3, 4, 5, 6].flatMap((a) => [[`Claro ${a}`, `light1-accent${a}`], [`Médio ${a}`, `medium2-accent${a}`], [`Escuro ${a}`, `dark1-accent${a}`]])].map(([t, s]) => [t, '', () => agir('table.style', { style: s })]), 'estilos');
    if (n === 'tabela') return seletorTabela(b);
  }
  function seletorTabela(b) {
    const info = el('p', { class: 'muted', text: 'Inserir Tabela' }), g = el('div', { class: 'dc-gradetab' });
    const marca = (l, c) => { for (const x of g.children) x.classList.toggle('on', +x.dataset.l <= l && +x.dataset.c <= c); info.textContent = l ? `Tabela ${c}×${l}` : 'Inserir Tabela'; };
    for (let l = 1; l <= 8; l++) for (let c = 1; c <= 10; c++) g.append(el('button', { type: 'button', 'data-l': l, 'data-c': c, 'aria-label': `${c} colunas por ${l} linhas`, onmouseenter: () => marca(l, c), onfocus: () => marca(l, c), onclick: () => { f(); agir('insert.table', { rows: l, cols: c }); } }));
    const f = flutuante(b, el('div', { class: 'dc-tabela' }, info, g, el('button', { type: 'button', class: 'it', text: 'Inserir Tabela…', onclick: () => { f(); abrirCaixa({ t: 'Inserir Tabela', c: 'insert.table', f: [['cols', 'Número de colunas', 'num', 5], ['rows', 'Número de linhas', 'num', 2]] }, ctxCaixa); } })));
  }
  async function menu(nome) {
    if (nome === 'formas') return FORMAS.map(([g, l]) => [g, l.map(([r, preset]) => [r, () => ferramenta('forma', { preset })])]);
    if (nome === 'trocaforma') return FORMAS.filter(([g]) => g !== 'Linhas').map(([g, l]) => [g, l.map(([r, preset]) => [r, 'shape.change', { preset }])]);
    if (['temas', 'cores', 'fontestema', 'efeitostema'].includes(nome)) {
      const t = await m.chamar('design.themes').catch(() => ({}));
      if (nome === 'temas') return (t.themes || []).map((x) => [temaPt(x), 'design.theme', { name: x }]);
      if (nome === 'cores') return [...(t.colorSchemes || []).map((x) => [temaPt(x), 'design.colors', { name: x }])];
      if (nome === 'fontestema') return (t.fontSchemes || []).map((x) => [`${temaPt(x.name)} (${x.major} / ${x.minor})`, 'design.fonts', { name: x.name }]);
      return (t.effectSchemes || []).map((x) => [temaPt(x), 'design.effects', { name: x }]);
    }
    if (nome === 'variantes') { const r = await m.chamar('design.variants').catch(() => null); const l = Array.isArray(r) ? r : r?.variants || [0, 1, 2, 3]; return l.map((_, j) => [`Variante ${j + 1}`, 'design.variant', { index: j }]); }
    if (nome === 'transicoes') {
      const l = await m.chamar('transition.list').catch(() => []), cats = [...new Set(l.map((t) => t.category))];
      return [['Nenhuma', 'transition.set', { kind: 'none' }], ...cats.map((c) => [CATEGORIA_TR[c] || c, l.filter((t) => t.category === c && t.id !== 'none').map((t) => [TRANSICOES[t.id] || t.label, 'transition.set', { kind: t.id }])])];
    }
    if (nome === 'opcoestransicao') {
      const l = await m.chamar('transition.list').catch(() => []), ins = await m.chamar('slide.inspect', { index: S.e.atual }).catch(() => null);
      const kind = ins?.transition?.kind || ins?.transition?.type, t = l.find((x) => x.id === kind);
      return t?.options?.length ? t.options.map((o) => [opcaoPt(o), 'transition.options', { option: o }]) : [['Esta transição não tem opções', () => {}]];
    }
    if (nome === 'animacoes' || nome === 'adicionaranimacao') {
      if (!S.e?.formas.length) return [['Selecione um objeto no slide primeiro', () => {}]];
      const l = await m.chamar('animation.list').catch(() => []), cmd = nome === 'animacoes' ? 'animation.set' : 'animation.add';
      return [...(nome === 'animacoes' ? [['Nenhuma', 'animation.remove', {}]] : []), ...['entr', 'emph', 'exit', 'path'].map((c) => [CLASSE_AN[c], l.filter((a) => a.class === c).map((a) => [ANIMACOES[a.id] || a.label, cmd, { effect: a.id }])])];
    }
    if (nome === 'opcoesanimacao') {
      const l = await m.chamar('animation.list').catch(() => []), an = await m.chamar('animation.get').catch(() => []);
      const ids = new Set(S.e.formas.map((f) => f.id)), a = (an || []).find((x) => ids.has(x.target)) || (an || [])[0], d = l.find((x) => x.id === a?.effect);
      const ops = (d?.options || []).map((o) => [opcaoPt(o), 'animation.options', { option: o }]);
      return [...ops, ...(ops.length ? ['sep'] : []), ['Sequência', [['Como Um Objeto', 'animation.options', { textBuild: 'asOne' }], ['Por Parágrafo', 'animation.options', { textBuild: 'byParagraph' }], ['Por Palavra', 'animation.options', { textBuild: 'byWord' }], ['Por Letra', 'animation.options', { textBuild: 'byLetter' }]]]];
    }
    return MENUS[nome];
  }
  const faixa = criarFaixa(FAIXA, {
    agir: async (c, p) => { await agir(c, p); foco(); }, caixa, especial, ligado: (id) => (LIGA[id] ? LIGA[id]() : S.ligados[id]), menu,
    campo: (n) => ({ fonte: fontes, tamanho })[n] || null,
    depoisDeMarcar: () => { const f = fm(); if (document.activeElement !== fontes) fontes.value = f.font || ''; if (document.activeElement !== tamanho) tamanho.value = f.size ? String(f.size).replace('.', ',') : ''; },
  }, () => [['Nova Apresentação', () => abrir(null)], ['Abrir…', escolherArquivo], 'sep', ['Salvar', () => salvar()], ['Salvar como…', () => salvar(true)], 'sep',
    ['Exportar', [['PDF…', () => exportar('pdf', { format: 'pdf', all: true })], ['Anotações em PDF…', () => exportar('pdf', { format: 'pdf', layout: 'notes' })], ['Slide atual como imagem (.png)…', () => exportar('png', { format: 'png', slide: S.e?.atual ?? 0, scale: 2 })], ['GIF animado…', () => exportar('gif', { format: 'gif' })]]],
    ['Imprimir…', imprimir], 'sep', ['Propriedades…', 'd:propriedades'], ['Verificar Acessibilidade…', 'd:acessibilidade'], 'sep', ['Fechar', () => opts.sair?.()]]);

  // ---------- barra de status
  const slideInfo = el('span', { class: 'dc-st' }), layoutInfo = el('span', { class: 'dc-st' });
  const pct = el('button', { type: 'button', class: 'dc-st pct', text: '100%', title: 'Zoom', onclick: () => caixa('zoom') });
  const barra = el('input', { type: 'range', min: '10', max: '400', step: '1', value: '100', 'aria-label': 'Zoom', oninput: (ev) => zoom(+ev.target.value / 100) });
  const pe = el('div', { class: 'dc-pe' }, slideInfo, layoutInfo, el('span', { class: 'esp' }),
    iconBtn('edit', 'Anotações', () => ESPECIAIS['view.notes'](), { size: 15 }), iconBtn('license', 'Normal', () => modo('normal'), { size: 15 }), iconBtn('grid', 'Classificação de Slides', () => modo('sorter'), { size: 15 }), iconBtn('eye', 'Modo de Exibição de Leitura', () => ESPECIAIS['view.reading'](), { size: 15 }),
    iconBtn('minus', 'Diminuir zoom', () => zoom(z() / 1.1), { size: 14 }), barra, iconBtn('plus', 'Aumentar zoom', () => zoom(z() * 1.1), { size: 14 }), pct,
    iconBtn('compare', 'Ajustar o slide à janela', () => zoom(null), { size: 14 }));
  let layoutDe = -1;
  function status() {
    const e = S.e;
    slideInfo.textContent = `Slide ${e.atual + 1} de ${e.slides}`;
    if (layoutDe !== `${e.rev}:${e.atual}`) { layoutDe = `${e.rev}:${e.atual}`; m.chamar('slide.inspect', { index: e.atual }).then((r) => { layoutInfo.textContent = r?.layout ? LAYOUT_PT[r.layout] || r.layout : ''; S.ligados['transition.onClick'] = r?.transition?.onClick ?? r?.transition?.advanceOnClick ?? true; }).catch(() => {}); }
    des.disabled = !e.desfazer; ref.disabled = !e.refazer;
    const pctN = Math.round(z() * 100); pct.textContent = pctN + '%'; if (document.activeElement !== barra) barra.value = String(pctN);
    lerTipo();
  }
  const titulo = () => opts.onTitle?.(`${S.caminho ? S.caminho.split('/').pop() : 'Apresentação sem título'}${S.e?.alterado ? ' •' : ''}`);

  // ---------- apresentação de slides
  /** Tela cheia (ou janela, no modo de leitura): o motor desenha cada quadro, com transições e animações. */
  async function apresentar(de = 0, { janela: naJanela = false, umSlide = false } = {}) {
    if (S.show) return;
    let info;
    try { info = await m.chamar('show.comecar', { de }); } catch (e) { return toast(errMsg(e), true); }
    const cv = el('canvas', { class: 'ap-show-cv' }), dica = el('div', { class: 'ap-show-dica', text: 'Clique ou → avança · ← volta · Esc sai' });
    const tela = el('div', { class: 'ap-show' + (naJanela ? ' janela' : ''), tabindex: '0', role: 'dialog', 'aria-label': 'Apresentação de slides' }, cv, dica);
    document.body.append(tela);
    if (!naJanela) tela.requestFullscreen?.().catch(() => {});
    tela.focus();
    const sh = (S.show = { tela, vivo: true, timer: 0, quadro: 0, inicio: info.slide });
    const largura = () => Math.round(Math.min(3840, tela.clientWidth * (devicePixelRatio || 1)));
    const quadro = async (p) => { const r = await m.chamar('show.quadro', { w: largura(), ...p }).catch(() => null); if (!sh.vivo || !r) return r; if (!r.fim) await desenharPng(cv, r); return r; };
    const tela_fim = () => { const c = cv.getContext('2d'); c.fillStyle = '#000'; c.fillRect(0, 0, cv.width, cv.height); c.fillStyle = '#ccc'; c.font = `${Math.round(cv.width / 60)}px system-ui`; c.textAlign = 'center'; c.fillText('Fim da apresentação de slides. Clique para sair.', cv.width / 2, cv.height / 2); };
    /** Toca uma transição (ms) ou um passo de animação (s), quadro a quadro, até o fim. */
    const tocar = async (i) => {
      clearTimeout(sh.timer);
      const id = ++sh.quadro;
      if (i.fim || i.acao === 'fim') { tela_fim(); return; }
      if (umSlide && i.slide !== sh.inicio) return sair();
      const reduz = matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (i.trans && !reduz) {
        const t0 = performance.now();
        for (;;) { const t = (performance.now() - t0) / i.trans; if (t >= 1 || id !== sh.quadro || !sh.vivo) break; await quadro({ trans: t }); }
      }
      if (i.tocando && i.dur && !reduz) {
        const t0 = performance.now();
        for (;;) { const t = (performance.now() - t0) / 1000; if (t >= i.dur || id !== sh.quadro || !sh.vivo) break; await quadro({ t }); }
        if (id === sh.quadro && sh.vivo) i = await m.chamar('show.passo', { dir: 'feito' }).catch(() => i);
      }
      if (id !== sh.quadro || !sh.vivo) return;
      await quadro({ t: 0 });
      // avanço automático (Transições › Após) ou passo seguinte que começa sozinho
      if (i.depois != null) sh.timer = setTimeout(() => passo('frente'), i.depois * 1000);
    };
    const passo = async (dir, extra = {}) => { if (!sh.vivo) return; try { const i = await m.chamar('show.passo', { dir, ...extra }); if (i?.fim && dir === 'frente' && sh.acabou) return sair(); sh.acabou = !!i?.fim; await tocar(i); } catch (e) { toast(errMsg(e), true); } };
    const sair = async () => {
      if (!sh.vivo) return; sh.vivo = false; clearTimeout(sh.timer);
      if (document.fullscreenElement === tela) await document.exitFullscreen().catch(() => {});
      document.removeEventListener('fullscreenchange', saiuTela); obsTela.disconnect();
      tela.remove(); S.show = null; m.chamar('show.sair').catch(() => {}); foco();
    };
    tela.addEventListener('click', () => passo('frente'));
    tela.addEventListener('contextmenu', (ev) => { ev.preventDefault(); passo('tras'); });
    tela.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Escape') { ev.preventDefault(); return sair(); }
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n'].includes(ev.key)) { ev.preventDefault(); return passo('frente'); }
      if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p'].includes(ev.key)) { ev.preventDefault(); return passo('tras'); }
      if (ev.key === 'Home') return passo('ir', { i: 0 });
      if (ev.key === 'End') return passo('ir', { i: S.e.slides - 1 });
    });
    function saiuTela() { if (!document.fullscreenElement && sh.vivo && !naJanela) sair(); }
    document.addEventListener('fullscreenchange', saiuTela);
    const obsTela = new ResizeObserver(() => requestAnimationFrame(() => { if (sh.vivo) quadro({ t: 0 }); })); obsTela.observe(tela);
    await tocar(info);
  }

  // ---------- arquivos
  async function abrir(path) {
    if (S.e?.alterado && !(await confirmBox('Abrir outra apresentação sem salvar as alterações?', { ok: 'Abrir sem salvar' }))) return false;
    try {
      await m.chamar('novo');
      if (path) await m.chamar('file.open', { path: await m.importar(path) });
      S.caminho = path; lembrar(path, 'office'); escalaFeita = 0; S.slidePintado = -1;
      for (const t of S.miniaturas) t.pronto = false;
      await atualizar(); foco();
      return true;
    } catch (e) { toast(errMsg(e), true); await atualizar(); return false; }
  }
  async function escolherArquivo() { const p = await pickFile([{ name: 'Apresentações', extensions: ABRE }]).catch(() => null); if (p) abrir(p); }
  const base = () => (S.caminho ? S.caminho.replace(/\.[^./]+$/, '') : 'Apresentação');
  async function salvar(como) {
    let p = S.caminho;
    if (como || !p || !/\.pptx$/i.test(p)) {
      p = await pickSave(base() + '.pptx', [{ name: 'Apresentação do PowerPoint', extensions: ['pptx'] }]).catch(() => null);
      if (!p) return false; if (!/\.pptx$/i.test(p)) p += '.pptx';
    }
    try { await m.exportar('file.saveAs', { format: 'pptx' }, p); S.caminho = p; lembrar(p, 'office'); await atualizar(); toast('Apresentação salva.'); return true; } catch (e) { toast(errMsg(e), true); return false; }
  }
  async function exportar(ext, p) { const d = await pickSave(`${base()}.${ext}`, [{ name: ext.toUpperCase(), extensions: [ext] }]).catch(() => null); if (!d) return; try { await m.exportar('file.export', p, d); toast('Arquivo exportado.'); } catch (e) { toast(errMsg(e), true); } }
  async function imprimir() { try { await m.imprimir('file.export', { format: 'pdf', all: true }); } catch (e) { toast(errMsg(e), true); } }

  // ---------- montagem
  const des = iconBtn('undo', 'Desfazer (⌘Z)', () => agir('edit.undo'), { size: 16 }), ref = iconBtn('redo', 'Refazer (⇧⌘Z)', () => agir('edit.redo'), { size: 16 });
  for (const b of [des, ref]) b.addEventListener('mousedown', (ev) => ev.preventDefault());
  const acoes = el('div', { class: 'esc-rapidas' }, iconBtn('save', 'Salvar (⌘S)', () => salvar(), { size: 16 }), des, ref,
    el('button', { type: 'button', class: 'btn primary ap-apresentar', text: 'Apresentar', title: 'Apresentar do slide atual (⌘↩)', onclick: () => apresentar(S.e?.atual ?? 0) }));
  const no2 = el('div', { class: 'esc apresentacao', 'data-modo': 'normal' }, el('div', { class: 'esc-topo' }, faixa.abas, acoes), faixa.painel,
    el('div', { class: 'ap-meio' }, minis, el('div', { class: 'ap-centro' }, palco, el('div', { class: 'ap-notas' }, notas)), lado), pe, listaFontes, listaTam);
  clear(root).append(no2);
  no2.addEventListener('keydown', (ev) => {
    if (ev.target === entrada || ev.target.closest('input,textarea,select,[contenteditable]')) return;
    const cmd = MAC ? ev.metaKey : ev.ctrlKey, t = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key, f = cmd && LOCAIS[(ev.shiftKey ? 'S+' : '') + t];
    if (f) { ev.preventDefault(); f(); }
  });
  // redesenha no quadro seguinte: mudar o tamanho dentro do aviso do ResizeObserver gera o erro de laço
  let rq = 0; const obs = new ResizeObserver(() => { cancelAnimationFrame(rq); rq = requestAnimationFrame(() => { if (S.zoom == null && S.e) { escalaFeita = 0; desenhar(); pintar(); } }); }); obs.observe(palco);
  await abrir(opts.path || null);

  const api = {
    open: abrir, save: salvar, isDirty: () => !!S.e?.alterado, focus: foco, estado: S, agir, motor: m, apresentar,
    fechar: () => { obs.disconnect(); if (S.show) S.show.vivo = false; S.show?.tela.remove(); m.fechar(); },
    getText: () => S.e?.notas || '',
  };
  telas.set(root, api);
  return api;
}
