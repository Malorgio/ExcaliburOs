// Escritório › Documento: a tela completa (faixa, páginas, régua, painéis, barra de status) sobre o motor isolado.
// O motor diagrama e desenha cada página; aqui chegam só os retângulos que mudaram, pintados num canvas por página.
// Cursor, seleção e alças de objeto são camadas por cima, a partir do `estado`.
import { pickFile, pickSave } from '../../api.js';
import { el, clear, toast, errMsg, confirmBox, usarCss } from '../../util.js';
import { icon, iconBtn } from '../../icons.js';
import { popMenu } from '../../desktop/menu.js';
import { getAccount } from '../../desktop/lock.js';
import { abrirMotor } from '../motor.js';
import { criarFaixa, abrirCaixa, flutuante, paleta, janela } from '../faixa-ui.js';
import { FAIXA } from './faixa.js';
import { MENUS, CAIXAS, parametros, estiloPt, REALCES, SIMBOLOS, SIMBOLOS_MAT, cm } from './menus.js';
import { lembrar } from '../../files/recentes.js';

export const ABRE = ['docx', 'docm', 'dotx', 'doc', 'odt', 'rtf', 'txt', 'md', 'html'];
export const telas = new WeakMap(); // o autoteste lê o estado por aqui
const PX = 96 / 72; // pontos da página → pixels CSS a 100%
const MAX_ESCALA = 5;
const TEMAS = { Craft: 'Padrão', Studio: 'Estúdio', Gallery: 'Galeria', Atelier: 'Ateliê', Darkroom: 'Câmara Escura', Sketchbook: 'Caderno' };
const FONTES_TEMA = [['Aptos', 'Aptos'], ['Calibri Light', 'Calibri'], ['Georgia', 'Georgia'], ['Helvetica Neue', 'Helvetica Neue'], ['Times New Roman', 'Times New Roman'], ['Arial', 'Arial'], ['Avenir Next', 'Avenir Next']];
const ESTILOS_TABELA = ['Table Grid', 'Plain Table 1', 'Plain Table 2', 'Plain Table 3', 'Grid Table 1 Light', 'Grid Table 4 - Accent 1', 'Grid Table 4 - Accent 2', 'Grid Table 5 Dark - Accent 1', 'List Table 3 - Accent 1', 'List Table 4 - Accent 5'];
const TAMANHOS = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];
const LINGUA_PT = { 'pt-BR': 'Português (Brasil)', 'pt-PT': 'Português (Portugal)', 'en-US': 'Inglês (EUA)', 'en-GB': 'Inglês (Reino Unido)', 'es-ES': 'Espanhol', 'fr-FR': 'Francês', 'de-DE': 'Alemão', 'it-IT': 'Italiano' };
// teclas do navegador → nome no registro do motor ("Mod+Shift+K")
const CODIGO = { Equal: '=', Minus: '-', Period: '.', Comma: ',', BracketLeft: '[', BracketRight: ']', Slash: '/', Semicolon: ';', Quote: "'", Backquote: '`', Backslash: '\\', Space: 'Space' };
const TECLA = { ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', ' ': 'Space', Esc: 'Escape' };
const MAC = /Mac/.test(navigator.platform);
// atalhos desta tela, antes dos do motor: abrem caixas ou fazem o que só a tela sabe fazer
const LOCAIS = { 'Mod+S': 'salvar', 'Mod+Shift+S': 'salvarComo', 'Mod+O': 'abrir', 'Mod+N': 'novo', 'Mod+P': 'imprimir', 'Mod+F': 'd:localizar', 'Mod+H': 'd:substituir', 'Ctrl+H': 'd:substituir', 'Mod+K': 'd:link', 'Mod+D': 'd:fonte', 'Mod+Alt+G': 'd:irpara', F5: 'd:irpara', F7: 'd:ortografia', 'Shift+F7': 'd:sinonimos', 'Mod+Shift+F5': 'd:indicador', 'Mod+Alt+M': 'd:comentario', 'Mod+=': 'format.subscript', 'Mod+Shift+=': 'format.superscript', 'Mod+Shift+F': 'focoFonte', 'Mod+Shift+P': 'focoTamanho', 'Mod+Alt+=': 'zoomMais', 'Mod+Alt+-': 'zoomMenos' };

export async function criarDocumento(root, opts = {}) {
  await usarCss('apps/escritorio');
  const m = await abrirMotor('documento');
  m.chamar('usuario', { nome: getAccount()?.name || '' }).catch(() => {});
  const S = { e: null, zoom: 1, caminho: null, folhas: [], atalhos: new Map(), arrasto: null, ligados: {}, estilos: [], fontes: [], painel: null, nav: false, leitura: false, foco: false };

  // ---------- motor
  let atualizando = null, pedido = false;
  /** Lê o estado depois do que já está na fila e redesenha. Pedidos seguidos viram um só. */
  function atualizar(mostrarCursor) {
    if (mostrarCursor) S.mostrar = true;
    if (atualizando) { pedido = true; return atualizando; }
    atualizando = (async () => {
      do {
        pedido = false;
        try { S.e = await m.chamar('estado'); } catch (e) { toast(errMsg(e), true); break; }
        desenhar();
      } while (pedido);
      atualizando = null;
      pintar();
    })();
    return atualizando;
  }
  /** Um comando do motor; erros viram aviso. */
  async function agir(cmd, p = {}, { calado } = {}) {
    if (ESPECIAIS[cmd] && !p._cru) return ESPECIAIS[cmd](p);
    delete p._cru;
    try {
      const r = await m.chamar(cmd, p);
      const lig = r?.on ?? r?.value ?? r?.recording;
      if (typeof lig === 'boolean') S.ligados[cmd] = lig;
      await atualizar(true);
      return r === undefined ? null : r;
    } catch (e) { if (!calado) toast(errMsg(e), true); await atualizar(); return undefined; }
  }
  /** Digitação: não espera a resposta para não travar a próxima tecla. */
  function digitar(cmd, p = {}) { m.chamar(cmd, p).catch((e) => toast(errMsg(e), true)); atualizar(true); }

  // ---------- páginas
  const folhas = el('div', { class: 'dc-folhas' });
  const rolagem = el('div', { class: 'dc-rolagem', tabindex: '-1' }, folhas);
  const cursor = el('div', { class: 'dc-cursor', 'aria-hidden': 'true' });
  const moldura = el('div', { class: 'dc-moldura', hidden: true, 'aria-hidden': 'true' });
  const entrada = el('textarea', { class: 'dc-entrada', 'aria-label': 'Texto do documento', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', rows: 1 });
  const k = () => S.zoom * PX;
  const escala = () => Math.min(MAX_ESCALA, k() * (devicePixelRatio || 1));

  function montarFolhas() {
    const ps = S.e.paginas;
    while (S.folhas.length > ps.length) S.folhas.pop().no.remove();
    while (S.folhas.length < ps.length) {
      const i = S.folhas.length, canvas = el('canvas', { class: 'dc-canvas' }), sel = el('div', { class: 'dc-sel' });
      const no = el('div', { class: 'dc-pg', 'data-pg': i }, canvas, sel);
      no.addEventListener('pointerdown', (e) => apertar(e, i));
      no.addEventListener('contextmenu', (e) => contexto(e, i));
      folhas.append(no);
      S.folhas.push({ no, canvas, sel, w: 0, h: 0, pronto: false, escala: 0 });
    }
    ps.forEach(([w, h], i) => {
      const f = S.folhas[i];
      if (f.w !== w || f.h !== h || f.z !== S.zoom) { f.w = w; f.h = h; f.z = S.zoom; f.no.style.width = w * k() + 'px'; f.no.style.height = h * k() + 'px'; }
    });
  }
  /** As páginas que estão na tela (e uma de cada lado). */
  function visiveis() {
    const r = rolagem.getBoundingClientRect(), v = [];
    S.folhas.forEach((f, i) => { const b = f.no.getBoundingClientRect(); if (b.bottom > r.top - r.height * 0.5 && b.top < r.bottom + r.height * 0.5) v.push(i); });
    return v;
  }
  let pintando = false, repintar = false;
  async function pintar() {
    if (pintando) { repintar = true; return; }
    pintando = true;
    try {
      do {
        repintar = false;
        const vis = visiveis(), e = escala();
        // longe da tela o canvas é esvaziado: memória baixa em documentos longos
        S.folhas.forEach((f, i) => { if (f.pronto && !vis.some((j) => Math.abs(j - i) <= 2)) { f.canvas.width = f.canvas.height = 0; f.pronto = false; } });
        for (const i of vis) {
          const f = S.folhas[i]; if (!f) continue;
          const r = await m.chamar('pagina', { i, escala: e, tudo: !f.pronto || f.escala !== e }).catch(() => null);
          if (!r) continue;
          if (f.canvas.width !== r.w || f.canvas.height !== r.h) { f.canvas.width = r.w; f.canvas.height = r.h; }
          const img = new Image(); img.src = 'data:image/png;base64,' + r.png;
          await img.decode().catch(() => {});
          f.canvas.getContext('2d').drawImage(img, r.x, r.y);
          f.pronto = true; f.escala = e;
          if (repintar) break;
        }
      } while (repintar);
    } finally { pintando = false; }
  }
  let rolando = 0;
  rolagem.addEventListener('scroll', () => { if (!rolando) rolando = requestAnimationFrame(() => { rolando = 0; pintar(); paginaAtual(); }); }, { passive: true });
  rolagem.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoom(S.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); }, { passive: false });

  /** Cursor, seleção e moldura do objeto a partir do estado. */
  function desenhar() {
    const e = S.e; if (!e) return;
    montarFolhas();
    for (const f of S.folhas) clear(f.sel);
    if (!e.objeto?.rect) for (const [pg, x, y, w, h] of e.faixas) S.folhas[pg]?.sel.append(el('div', { class: 'dc-faixa', style: `left:${x * k()}px;top:${y * k()}px;width:${Math.max(2, w * k())}px;height:${h * k()}px` }));
    const c = e.cursor, o = e.objeto;
    cursor.hidden = !c || !e.vazia || !!o?.rect;
    if (c) {
      const f = S.folhas[c[0]];
      if (f) {
        f.sel.append(cursor);
        cursor.style.cssText = `left:${c[1] * k()}px;top:${c[2] * k()}px;height:${Math.max(8, c[3] * k())}px`;
        f.sel.append(entrada);
        entrada.style.left = c[1] * k() + 'px'; entrada.style.top = c[2] * k() + 'px'; entrada.style.fontSize = Math.max(10, (e.fmt?.size || 12) * k()) + 'px';
        cursor.classList.remove('pisca'); void cursor.offsetWidth; cursor.classList.add('pisca');
        if (S.mostrar) { S.mostrar = false; mostrarCursor(f, c); }
      }
    }
    moldura.hidden = !o?.rect;
    if (o?.rect) { const f = S.folhas[o.pagina]; const [x, y, w, h] = o.rect; f?.sel.append(moldura); moldura.style.cssText = `left:${x * k()}px;top:${y * k()}px;width:${w * k()}px;height:${h * k()}px`; moldura.dataset.tipo = o.tipo; }
    if (document.activeElement === document.body || no.contains(document.activeElement) && document.activeElement !== entrada && !document.activeElement.closest('.esc-faixa,.dc-lado,.dc-nav,.dc-pe,.esc-topo')) foco();
    faixa.mostrar(contextos());
    status(); titulo();
    if (S.nav) navegacao(true);
    if (S.painel) S.painel.refaz?.();
  }
  function mostrarCursor(f, c) {
    const r = rolagem.getBoundingClientRect(), b = f.no.getBoundingClientRect();
    const y = b.top + c[2] * k(), h = c[3] * k(), x = b.left + c[1] * k();
    if (y < r.top + 20) rolagem.scrollTop -= r.top + 20 - y; else if (y + h > r.bottom - 20) rolagem.scrollTop += y + h - r.bottom + 20;
    if (x < r.left + 10) rolagem.scrollLeft -= r.left + 10 - x; else if (x > r.right - 10) rolagem.scrollLeft += x - r.right + 10;
  }
  const foco = () => entrada.focus({ preventScroll: true });

  // ---------- mouse
  const ponto = (e, i) => { const b = S.folhas[i].no.getBoundingClientRect(); return { pagina: i, x: (e.clientX - b.left) / k(), y: (e.clientY - b.top) / k() }; };
  function dentroDoObjeto(p) { const o = S.e?.objeto; if (!o?.rect || o.pagina !== p.pagina) return false; const [x, y, w, h] = o.rect; return p.x >= x - 4 && p.x <= x + w + 4 && p.y >= y - 4 && p.y <= y + h + 4; }
  async function apertar(e, i) {
    if (e.button !== 0) return;
    e.preventDefault(); foco();
    const p = ponto(e, i), alca = e.target.closest('.dc-alca');
    // o pointerdown não traz a contagem de cliques (detail = 0): conta aqui, como o sistema
    const agora = performance.now(), ult = S.ultClique;
    const n = ult && agora - ult.t < 500 && Math.hypot(e.clientX - ult.x, e.clientY - ult.y) < 5 ? Math.min(3, ult.n + 1) : 1;
    S.ultClique = { t: agora, x: e.clientX, y: e.clientY, n };
    if (alca || (dentroDoObjeto(p) && n === 1)) return arrastarObjeto(e, i, p, alca?.dataset.lado);
    if (S.ferramenta) return desenharTinta(e, i, p);
    // os ouvintes entram já, antes da resposta do motor: o botão pode subir antes dela
    const no = S.folhas[i].no; let ultimo = null, indo = false, solto = false;
    const mover = async (ev) => {
      if (!(ev.buttons & 1) || solto) return;
      ultimo = ponto(ev, i);
      if (indo) return; indo = true;
      await clicou;
      while (ultimo) { const q = ultimo; ultimo = null; await m.chamar('arrasta', q).catch(() => {}); await atualizar(true); }
      indo = false;
    };
    const soltar = async () => { solto = true; no.removeEventListener('pointermove', mover); no.removeEventListener('pointerup', soltar); no.removeEventListener('pointercancel', soltar); await clicou; if (S.pincelArmado) aplicarPincel(); };
    no.setPointerCapture(e.pointerId);
    no.addEventListener('pointermove', mover); no.addEventListener('pointerup', soltar); no.addEventListener('pointercancel', soltar);
    const clicou = m.chamar('clique', { ...p, n, shift: e.shiftKey }).catch((er) => toast(errMsg(er), true));
    await clicou; await atualizar();
  }
  /** Arrastar um objeto (só os flutuantes se movem) ou uma alça (muda o tamanho). */
  function arrastarObjeto(e, i, p0, lado) {
    const o = S.e.objeto, [x, y, w, h] = o.rect, no = S.folhas[i].no;
    if (!lado && !o.flutuante) { toast('Para mover, escolha uma quebra de texto que não seja "Alinhado com o texto".'); }
    const fantasma = el('div', { class: 'dc-fantasma', style: moldura.style.cssText }); S.folhas[i].sel.append(fantasma);
    let dx = 0, dy = 0, nw = w, nh = h;
    const mover = (ev) => {
      const p = ponto(ev, i); dx = p.x - p0.x; dy = p.y - p0.y;
      if (lado) {
        nw = Math.max(8, w + (/e/.test(lado) ? dx : /w/.test(lado) ? -dx : 0)); nh = Math.max(8, h + (/s/.test(lado) ? dy : /n/.test(lado) ? -dy : 0));
        if (lado.length === 2 && !ev.shiftKey) { const q = Math.max(nw / w, nh / h); nw = w * q; nh = h * q; }
        fantasma.style.left = (/w/.test(lado) ? x + w - nw : x) * k() + 'px'; fantasma.style.top = (/n/.test(lado) ? y + h - nh : y) * k() + 'px'; fantasma.style.width = nw * k() + 'px'; fantasma.style.height = nh * k() + 'px';
      } else if (o.flutuante) { fantasma.style.left = (x + dx) * k() + 'px'; fantasma.style.top = (y + dy) * k() + 'px'; }
    };
    const soltar = async () => {
      no.removeEventListener('pointermove', mover); no.removeEventListener('pointerup', soltar); fantasma.remove();
      if (lado && (Math.abs(nw - w) > 1 || Math.abs(nh - h) > 1)) await agir(o.tipo === 'imagem' ? 'picture.size' : 'shape.size', { width: Math.round(nw * 10) / 10, height: Math.round(nh * 10) / 10, lockAspect: lado.length === 2 });
      else if (!lado && o.flutuante && (Math.abs(dx) > 1 || Math.abs(dy) > 1)) await agir('arrange.nudge', { dx: Math.round(dx * 10) / 10, dy: Math.round(dy * 10) / 10 });
      foco();
    };
    no.setPointerCapture(e.pointerId);
    no.addEventListener('pointermove', mover); no.addEventListener('pointerup', soltar);
  }
  moldura.append(...['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((l) => el('span', { class: 'dc-alca ' + l, 'data-lado': l })));
  /** Caneta, lápis e marca-texto: o traço vai para o motor quando o botão solta. */
  function desenharTinta(e, i, p0) {
    const no = S.folhas[i].no, pts = [[p0.x, p0.y]], svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), linha = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    svg.setAttribute('class', 'dc-tinta'); svg.append(linha); S.folhas[i].sel.append(svg);
    const t = S.ferramenta, cor = t === 'highlighter' ? '#FFFF00' : S.corTinta || '#1F3A93', larg = t === 'highlighter' ? 10 : t === 'pencil' ? 1 : 2;
    linha.setAttribute('style', `fill:none;stroke:${cor};stroke-width:${larg * k()};stroke-linecap:round;stroke-linejoin:round;opacity:${t === 'highlighter' ? 0.4 : 1}`);
    const pinta = () => linha.setAttribute('points', pts.map(([x, y]) => `${x * k()},${y * k()}`).join(' '));
    const mover = (ev) => { const p = ponto(ev, i); pts.push([p.x, p.y]); if (pts.length < 5000) pinta(); };
    const soltar = async () => {
      no.removeEventListener('pointermove', mover); no.removeEventListener('pointerup', soltar);
      if (pts.length > 1) await agir('draw.stroke', { page: i, points: pts.slice(0, 5000), tool: t, color: cor.slice(1), width: larg });
      svg.remove();
    };
    no.setPointerCapture(e.pointerId);
    no.addEventListener('pointermove', mover); no.addEventListener('pointerup', soltar);
  }

  // ---------- teclado
  function acorde(e) {
    let t = TECLA[e.key] || e.key;
    if (/^Key[A-Z]$/.test(e.code)) t = e.code.slice(3); else if (/^Digit\d$/.test(e.code)) t = e.code.slice(5); else if (/^Numpad\d$/.test(e.code)) t = e.code.slice(6); else if (CODIGO[e.code]) t = CODIGO[e.code];
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(t)) return null;
    const mods = [];
    if (MAC ? e.metaKey : e.ctrlKey) mods.push('Mod');
    if (MAC && e.ctrlKey) mods.push('Ctrl');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');
    return [...mods, t.length === 1 ? t.toUpperCase() : t].join('+');
  }
  const normal = (s) => { const p = s.split('+'), t = p.pop(); return [...['Mod', 'Ctrl', 'Alt', 'Shift'].filter((x) => p.includes(x)), t.length === 1 ? t.toUpperCase() : t].join('+'); };
  entrada.addEventListener('keydown', async (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') { if (S.leitura || S.foco) { e.preventDefault(); return modoTela(null); } if (S.ferramenta) { S.ferramenta = null; faixa.marcar(); return; } if (S.pincel) { S.pincel = S.pincelArmado = false; no.classList.remove('pincel'); faixa.marcar(); return; } if (S.e?.equacao) return agir('equation.exit'); if (S.e?.cabecalho) return agir('insert.closeHeader'); return; }
    const a = acorde(e); if (!a) return;
    const local = LOCAIS[a];
    if (local) { e.preventDefault(); e.stopPropagation(); return acaoLocal(local); }
    if (a === 'Mod+C' || a === 'Mod+X') { e.preventDefault(); e.stopPropagation(); return copiar(a === 'Mod+X'); }
    if (a === 'Mod+V' || a === 'Mod+Shift+Alt+V') { e.stopPropagation(); S.colarTexto = a !== 'Mod+V'; return; } // o evento "paste" traz o conteúdo
    let cmd = S.atalhos.get(a), p = {};
    if (!cmd && e.shiftKey) { const base = S.atalhos.get(a.replace('Shift+', '')); if (base?.startsWith('caret.')) { cmd = base; p = { extend: true }; } }
    if (!cmd) { if (e.metaKey || e.ctrlKey) e.stopPropagation(); return; }
    e.preventDefault(); e.stopPropagation();
    if (CAIXA_DE[cmd]) return caixa(CAIXA_DE[cmd]);
    if (ESPECIAIS[cmd]) return ESPECIAIS[cmd](p);
    if (/^(text\.|caret\.)/.test(cmd)) return digitar(cmd, p);
    agir(cmd, p);
  });
  entrada.addEventListener('beforeinput', (e) => {
    if (e.isComposing) return;
    if (e.inputType === 'insertText' && e.data) { e.preventDefault(); digitar('text.insert', { text: e.data }); }
    else if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') { e.preventDefault(); digitar('text.newParagraph'); }
  });
  entrada.addEventListener('compositionstart', () => entrada.classList.add('compondo'));
  entrada.addEventListener('compositionend', (e) => { entrada.classList.remove('compondo'); entrada.value = ''; if (e.data) digitar('text.insert', { text: e.data }); });
  entrada.addEventListener('input', () => { if (!entrada.classList.contains('compondo')) entrada.value = ''; });
  entrada.addEventListener('paste', (e) => {
    e.preventDefault();
    const d = e.clipboardData, text = d?.getData('text/plain') || '', html = d?.getData('text/html') || '';
    const img = [...(d?.items || [])].find((x) => x.type.startsWith('image/'))?.getAsFile();
    if (img && !text) return colarImagem(img);
    if (!text && !html) return agir('edit.paste', { privateClipboard: true });
    agir(S.colarTexto ? 'edit.pasteText' : 'edit.paste', S.colarTexto ? { text } : { text, ...(html ? { html } : {}) }); S.colarTexto = false;
  });
  async function colarImagem(f) { const b = new Uint8Array(await f.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); agir('insert.picture', { data: btoa(s) }); }
  async function copiar(cortar) {
    try { const r = await m.chamar('copiar', { cortar }); await m.copiar(r.text || '', r.html || null); if (cortar) await atualizar(true); } catch (e) { toast(errMsg(e), true); }
  }
  async function colar() { try { const t = await (await import('../../api.js')).invoke('office_paste'); await agir('edit.paste', { text: t }); } catch { await agir('edit.paste', { privateClipboard: true }); } }
  function acaoLocal(a) {
    if (a.startsWith('d:')) return caixa(a.slice(2));
    const f = { salvar: () => salvar(), salvarComo: () => salvar(true), abrir: escolherArquivo, novo: () => abrir(null), imprimir, focoFonte: () => fontes.focus(), focoTamanho: () => tamanho.focus(), zoomMais: () => zoom(S.zoom * 1.1), zoomMenos: () => zoom(S.zoom / 1.1) }[a];
    return f ? f() : agir(a);
  }

  // ---------- comandos que a tela faz
  const CAIXA_DE = { 'edit.find': 'localizar', 'edit.findReplace': 'substituir', 'edit.replace': 'substituir', 'insert.link': 'link', 'format.fontDialog': 'fonte', 'para.dialog': 'paragrafo', 'edit.goto': 'irpara', 'review.newComment': 'comentario', 'insert.bookmark': 'indicador', 'review.thesaurus': 'sinonimos', 'review.spelling': 'ortografia', 'review.wordCount': 'contagem', 'layout.pageSetup': 'pagina', 'edit.pasteSpecial': 'colarespecial', 'file.properties': 'propriedades', 'tools.macros': 'macros' };
  const lookAlterna = (k2) => async () => { const v = !(S.ligados[`look.${k2}`] ?? ['headerRow', 'firstColumn', 'bandedRows'].includes(k2)); S.ligados[`look.${k2}`] = v; await agir('table.look', { [k2]: v }); };
  const ESPECIAIS = {
    'edit.copy': () => copiar(false), 'edit.cut': () => copiar(true), 'edit.paste': (p) => (p.text || p.html ? agir('edit.paste', { ...p, _cru: 1 }) : colar()),
    'edit.formatPainter': () => { S.pincel = !S.pincel; S.pincelArmado = false; no.classList.toggle('pincel', S.pincel); if (S.pincel) m.chamar('edit.copyFormat').then(() => { S.pincelArmado = true; }).catch((e) => { toast(errMsg(e), true); S.pincel = false; }); faixa.marcar(); },
    'insert.picture': async () => { const p = await pickFile([{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg', 'tif', 'tiff'] }]).catch(() => null); if (p) { try { await agir('insert.picture', { path: await m.importar(p), _cru: 1 }); } catch (e) { toast(errMsg(e), true); } } },
    'insert.textBox': () => agir('insert.textBox', { text: '', width: 180, height: 72, _cru: 1 }),
    'insert.table': () => agir('insert.table', { rows: 3, cols: 3, _cru: 1 }),
    'view.zoom100': () => zoom(1), 'view.zoomIn': () => zoom(S.zoom * 1.1), 'view.zoomOut': () => zoom(S.zoom / 1.1),
    'view.pageWidth': () => ajustar('largura'), 'view.onePage': () => ajustar('pagina'), 'view.multiplePages': () => ajustar('varias'),
    'view.readMode': () => modoTela(S.leitura ? null : 'leitura'), 'view.focus': () => modoTela(S.foco ? null : 'foco'),
    'view.navigationPane': () => navegacao(), 'view.commentsPane': () => painel('comentarios'), 'view.stylesPane': () => painel('estilos'), 'review.changes': () => painel('alteracoes'), 'arrange.selectionPane': () => painel('selecao'),
    'view.ruler': () => { no.classList.toggle('regua'); regua(); faixa.marcar(); }, 'view.gridlines': () => { no.classList.toggle('grade'); faixa.marcar(); },
    'view.split': () => toast('A divisão da janela ainda não está disponível no Documento.'), 'view.sideBySide': () => toast('Abra outro documento em outra janela e use o magnetismo para pô-las lado a lado.'),
    'draw.pen': () => ferramenta('pen'), 'draw.pencil': () => ferramenta('pencil'), 'draw.highlighter': () => ferramenta('highlighter'), 'draw.select': () => ferramenta(null), 'draw.lasso': () => ferramenta(null), 'draw.eraser': () => agir('draw.erase', {}),
    'table.select': () => agir('table.selectTable'),
    'look.headerRow': lookAlterna('headerRow'), 'look.totalRow': lookAlterna('totalRow'), 'look.bandedRows': lookAlterna('bandedRows'), 'look.firstColumn': lookAlterna('firstColumn'), 'look.lastColumn': lookAlterna('lastColumn'), 'look.bandedColumns': lookAlterna('bandedColumns'),
    'review.readAloud': () => lerEmVozAlta(),
    'review.deleteComment': () => agir('review.deleteComment', { _cru: 1 }),
  };
  function ferramenta(t) { S.ferramenta = S.ferramenta === t ? null : t; no.classList.toggle('tinta', !!S.ferramenta); faixa.marcar(); foco(); }
  async function aplicarPincel() { S.pincelArmado = false; await agir('edit.pasteFormat'); S.pincel = false; no.classList.remove('pincel'); faixa.marcar(); }
  function lerEmVozAlta() {
    if (speechSynthesis.speaking) { speechSynthesis.cancel(); S.ligados['review.readAloud'] = false; return faixa.marcar(); }
    const t = S.e?.selecionado || ''; const ler = t ? Promise.resolve(t) : m.chamar('document.text').then((r) => (typeof r === 'string' ? r : r?.text || ''));
    ler.then((txt) => { if (!txt.trim()) return toast('Nada para ler.'); const u = new SpeechSynthesisUtterance(txt.slice(0, 20000)); u.lang = S.e?.fmt?.lang || 'pt-BR'; u.onend = () => { S.ligados['review.readAloud'] = false; faixa.marcar(); }; speechSynthesis.speak(u); S.ligados['review.readAloud'] = true; faixa.marcar(); }).catch((e) => toast(errMsg(e), true));
  }

  // ---------- zoom e modos de tela
  function zoom(z, manter = true) {
    z = Math.min(5, Math.max(0.1, z));
    const r = rolagem.getBoundingClientRect(), meio = (rolagem.scrollTop + r.height / 2) / Math.max(1, folhas.scrollHeight);
    S.zoom = z; pct.textContent = Math.round(z * 100) + '%'; barra.value = String(Math.round(z * 100));
    for (const f of S.folhas) f.z = 0;
    if (S.e) desenhar();
    if (manter) rolagem.scrollTop = meio * folhas.scrollHeight - r.height / 2;
    pintar(); regua();
  }
  function ajustar(como) {
    const ps = S.e?.paginas?.[0]; if (!ps) return;
    const r = rolagem.getBoundingClientRect(), [w, h] = ps;
    folhas.classList.toggle('varias', como === 'varias');
    if (como === 'largura') zoom((r.width - 48) / (w * PX));
    else if (como === 'pagina') zoom(Math.min((r.width - 48) / (w * PX), (r.height - 32) / (h * PX)));
    else zoom(Math.min((r.width - 72) / (2 * w * PX), (r.height - 32) / (h * PX)));
  }
  function modoTela(modo) {
    S.leitura = modo === 'leitura'; S.foco = modo === 'foco';
    no.classList.toggle('leitura', S.leitura); no.classList.toggle('foco', S.foco);
    folhas.classList.toggle('varias', S.leitura);
    if (S.leitura) ajustar('varias'); else if (!modo) { folhas.classList.remove('varias'); zoom(S.zoomAntes || 1); }
    if (modo) S.zoomAntes ??= S.zoom; else S.zoomAntes = null;
    if (modo) toast('Pressione Esc para voltar.');
    faixa.marcar(); foco();
  }

  // ---------- régua
  const reguaH = el('canvas', { class: 'dc-regua', 'aria-hidden': 'true' });
  function regua() {
    if (!no.classList.contains('regua') || !S.e) return;
    const f = S.folhas[S.e.cursor?.[0] ?? 0]; if (!f) return;
    const r = rolagem.getBoundingClientRect(), b = f.no.getBoundingClientRect(), d = devicePixelRatio || 1;
    reguaH.width = r.width * d; reguaH.height = 22 * d; reguaH.style.width = r.width + 'px';
    const c = reguaH.getContext('2d'); c.scale(d, d);
    const cs = getComputedStyle(no), fg = cs.getPropertyValue('--dim') || '#888', x0 = b.left - r.left, mg = S.e.margens || [72, 72];
    c.fillStyle = cs.getPropertyValue('--s1') || '#eee'; c.fillRect(0, 0, r.width, 22);
    c.fillStyle = cs.getPropertyValue('--bg') || '#fff'; c.fillRect(x0 + mg[0] * k(), 3, (f.w - mg[0] - mg[1]) * k(), 16);
    c.fillStyle = fg; c.font = '9px system-ui'; c.textAlign = 'center';
    const passo = 72 / 2.54 / 2;
    for (let i = 0, x = 0; x <= f.w; i++, x = i * passo) {
      const px = x0 + x * k(); if (px < 0 || px > r.width) continue;
      if (i % 2 === 0 && i > 0) c.fillText(String(i / 2), px, 15); else c.fillRect(px, 9, 1, i % 2 ? 4 : 6);
    }
  }

  // ---------- caixas
  const ctxCaixa = { chamar: (cmd, p) => (cmd === '_zoom' ? Promise.resolve(zoom((p.value || 100) / 100)) : cmd === '_tamanho' ? m.chamar(S.e?.objeto?.tipo === 'imagem' ? 'picture.size' : 'shape.size', p) : m.chamar(cmd, p)), depois: () => atualizar(true), foco, importar: m.importar, parametros };
  function caixa(nomeC, p) {
    if (nomeC === 'fonte') return caixaFonte();
    if (nomeC === 'paragrafo') return caixaParagrafo();
    if (nomeC === 'bordas') return caixaBordas();
    if (nomeC === 'estilos') return painel('estilos');
    if (nomeC === 'area') return painel('area');
    if (nomeC === 'ortografia') return painel('ortografia');
    if (nomeC === 'sinonimos') return sinonimos();
    const d = CAIXAS[nomeC];
    if (!d) return toast('Ainda não disponível.');
    if (nomeC === 'localizar' || nomeC === 'substituir') return localizar(nomeC === 'substituir');
    return abrirCaixa(d, ctxCaixa, p);
  }
  function localizar(trocar) {
    const busca = el('input', { type: 'search', 'aria-label': 'Localizar', value: S.e?.selecionado && !S.e.selecionado.includes('\n') ? S.e.selecionado : S.busca || '' });
    const troca = el('input', { type: 'text', 'aria-label': 'Substituir por', value: S.troca || '' });
    const caixas = [['matchCase', 'Diferenciar maiúsculas e minúsculas'], ['wholeWord', 'Somente palavras inteiras'], ['wildcards', 'Usar caracteres curinga']].map(([k2, t]) => [k2, el('input', { type: 'checkbox' }), t]);
    const saida = el('p', { class: 'muted', 'aria-live': 'polite' });
    const op = () => ({ text: busca.value, ...Object.fromEntries(caixas.map(([k2, i]) => [k2, i.checked])) });
    const vai = async (cmd, extra = {}) => {
      if (!busca.value) return; S.busca = busca.value; S.troca = troca.value;
      try { const r = await m.chamar(cmd, { ...op(), ...extra }); await atualizar(true); saida.textContent = r?.replaced != null ? `${r.replaced} substituição(ões); faltam ${r.remaining ?? 0}.` : r?.count != null ? `${r.count} encontrado(s).` : r === null || r?.found === false ? 'Não encontrado.' : ''; } catch (e) { saida.textContent = errMsg(e); }
    };
    const corpo = [el('label', { class: 'esc-campo' }, el('span', { text: 'Localizar' }), busca), trocar ? el('label', { class: 'esc-campo' }, el('span', { text: 'Substituir por' }), troca) : null, ...caixas.map(([, i, t]) => el('label', { class: 'esc-sim' }, i, t)), saida];
    janela(trocar ? 'Localizar e Substituir' : 'Localizar', corpo, [
      { t: 'Localizar Anterior', f: () => vai('edit.findPrevious') },
      ...(trocar ? [{ t: 'Substituir', f: () => vai('edit.replace', { with: troca.value }) }, { t: 'Substituir Tudo', f: () => vai('edit.replaceAll', { with: troca.value }) }] : []),
      { t: 'Localizar Próxima', principal: true, f: () => vai('edit.findNext') },
    ], { aoFechar: foco });
  }
  /** Fonte (⌘D): só o que mudou vai para o motor, numa única etapa de desfazer. */
  function caixaFonte() {
    const f = S.e?.fmt || {};
    const nome = el('input', { list: 'dc-fontes', value: f.font || '', 'aria-label': 'Fonte' }), tam = el('input', { list: 'dc-tamanhos', value: f.size ? String(f.size).replace('.', ',') : '', inputmode: 'decimal', 'aria-label': 'Tamanho' });
    const estilo = el('select', { 'aria-label': 'Estilo da fonte' }, [['0', 'Normal'], ['i', 'Itálico'], ['b', 'Negrito'], ['bi', 'Negrito Itálico']].map(([v, t]) => el('option', { value: v, text: t, selected: v === (f.bold ? 'b' : '') + (f.italic ? 'i' : '') || (v === '0' && !f.bold && !f.italic) })));
    const sub = el('select', { 'aria-label': 'Estilo de sublinhado' }, [['none', '(nenhum)'], ['single', 'Simples'], ['words', 'Somente palavras'], ['double', 'Duplo'], ['thick', 'Espesso'], ['dotted', 'Pontilhado'], ['dash', 'Tracejado'], ['wave', 'Ondulado']].map(([v, t]) => el('option', { value: v, text: t, selected: v === (f.underline ? String(f.underline).replace(/^true$/, 'single') : 'none') })));
    const cor = el('input', { type: 'color', value: /^[0-9A-F]{6}$/i.test(f.color || '') ? '#' + f.color : '#000000', 'aria-label': 'Cor da fonte' });
    const marcas = [['strike', 'Tachado', f.strike], ['doubleStrike', 'Tachado duplo', false], ['superscript', 'Sobrescrito', f.superscript], ['subscript', 'Subscrito', f.subscript], ['smallCaps', 'Versalete', f.smallCaps], ['caps', 'Todas em maiúsculas', f.caps], ['hidden', 'Oculto', f.hidden]].map(([k2, t, v]) => [k2, el('input', { type: 'checkbox', checked: !!v }), t, !!v]);
    const esp = el('input', { inputmode: 'decimal', value: String(f.spacing || 0).replace('.', ','), 'aria-label': 'Espaçamento (pt)' });
    const antes = { nome: nome.value, tam: tam.value, estilo: estilo.value, sub: sub.value, cor: cor.value, esp: esp.value };
    let corMudou = false; cor.oninput = () => { corMudou = true; };
    janela('Fonte', el('div', { class: 'dc-fonte' },
      el('div', { class: 'row' }, el('label', { class: 'esc-campo' }, el('span', { text: 'Fonte' }), nome), el('label', { class: 'esc-campo' }, el('span', { text: 'Estilo' }), estilo), el('label', { class: 'esc-campo' }, el('span', { text: 'Tamanho' }), tam)),
      el('div', { class: 'row' }, el('label', { class: 'esc-campo' }, el('span', { text: 'Cor da fonte' }), cor), el('label', { class: 'esc-campo' }, el('span', { text: 'Estilo de sublinhado' }), sub), el('label', { class: 'esc-campo' }, el('span', { text: 'Espaçamento (pt)' }), esp)),
      el('fieldset', {}, el('legend', { text: 'Efeitos' }), marcas.map(([, i, t]) => el('label', { class: 'esc-sim' }, i, t))),
      el('p', { class: 'muted', text: 'Só o que você mudar é aplicado.' })), [
      { t: 'Definir como Padrão', f: async (fe) => { const props = ler(); if (!Object.keys(props).length) return fe(); await agir('styles.modify', { style: 'Normal', chr: props }); fe(); } },
      { t: 'OK', principal: true, f: async (fe) => { const props = ler(); if (Object.keys(props).length) await agir('format.set', { props }); fe(); } },
    ], { aoFechar: foco });
    function ler() {
      const p = {};
      if (nome.value !== antes.nome && nome.value.trim()) p.font = nome.value.trim();
      if (tam.value !== antes.tam) { const n = Number(tam.value.replace(',', '.')); if (n > 0) p.size = n; }
      if (estilo.value !== antes.estilo) { p.bold = estilo.value.includes('b'); p.italic = estilo.value.includes('i'); }
      if (sub.value !== antes.sub) p.underline = sub.value;
      if (corMudou) p.color = { Rgb: cor.value.slice(1).toUpperCase() };
      if (esp.value !== antes.esp) { const n = Number(esp.value.replace(',', '.')); if (Number.isFinite(n)) p.spacing = n; }
      for (const [k2, i, , v] of marcas) if (i.checked !== v) { if (k2 === 'superscript' || k2 === 'subscript') p.vertAlign = i.checked ? k2 : 'baseline'; else p[k2] = i.checked; }
      return p;
    }
  }
  function caixaParagrafo() {
    const d = S.e?.par || {};
    const al = el('select', {}, [['left', 'À esquerda'], ['center', 'Centralizado'], ['right', 'À direita'], ['justify', 'Justificado'], ['distribute', 'Distribuído']].map(([v, t]) => el('option', { value: v, text: t, selected: v === String(S.e?.alinhamento || 'Left').toLowerCase() })));
    const n = (v) => { const i = el('input', { inputmode: 'decimal', value: v == null || v === '' ? '' : String(Math.round(v * 100) / 100).replace('.', ',') }); i._antes = i.value; return i; };
    const esq = n(d.esquerda != null ? cm(d.esquerda) : ''), dir = n(d.direita != null ? cm(d.direita) : ''), pri = n(d.primeira != null ? cm(d.primeira) : ''), antes = n(d.antes ?? ''), depois = n(d.depois ?? '');
    const ent = el('select', {}, [['multiple', 'Múltiplos'], ['atLeast', 'Pelo menos (pt)'], ['exactly', 'Exatamente (pt)']].map(([v, t]) => el('option', { value: v, text: t, selected: v === (d.tipoLinha || 'multiple') })));
    const lin = n(d.linha ?? ''); al._antes = al.value; ent._antes = ent.value;
    const marcas = [['keepNext', 'Manter com o próximo', d.keepNext], ['keepLines', 'Manter linhas juntas', d.keepLines], ['pageBreakBefore', 'Quebrar página antes', d.pageBreakBefore], ['widowControl', 'Controle de linhas órfãs/viúvas', d.widowControl ?? true]].map(([k2, t, v]) => [k2, el('input', { type: 'checkbox', checked: !!v }), t, !!v]);
    const campo = (t, i) => el('label', { class: 'esc-campo' }, el('span', { text: t }), i);
    janela('Parágrafo', el('div', { class: 'dc-fonte' },
      el('fieldset', {}, el('legend', { text: 'Geral' }), campo('Alinhamento', al)),
      el('fieldset', {}, el('legend', { text: 'Recuo (cm)' }), el('div', { class: 'row' }, campo('Esquerda', esq), campo('Direita', dir), campo('Primeira linha (negativo = deslocamento)', pri))),
      el('fieldset', {}, el('legend', { text: 'Espaçamento' }), el('div', { class: 'row' }, campo('Antes (pt)', antes), campo('Depois (pt)', depois), campo('Entre linhas', ent), campo('Em', lin))),
      el('fieldset', {}, el('legend', { text: 'Quebras de linha e de página' }), marcas.map(([, i, t]) => el('label', { class: 'esc-sim' }, i, t)))), [
      { t: 'Tabulação…', f: () => abrirCaixa({ t: 'Tabulação', c: 'para.tabs', f: [['pos', 'Posição da parada (cm)', 'cm'], ['align', 'Alinhamento', 'op', 'left', [['left', 'Esquerdo'], ['center', 'Centralizado'], ['right', 'Direito'], ['decimal', 'Decimal'], ['bar', 'Barra']]], ['leader', 'Preenchimento', 'op', 'none', [['none', 'Nenhum'], ['dot', '.......'], ['hyphen', '-------'], ['underscore', '_______']]], ['clearAll', 'Limpar todas antes', 'sim']], arruma: (p) => ({ ...(p.clearAll ? { clearAll: true } : {}), ...(p.pos != null ? { set: [{ pos: p.pos, align: p.align, leader: p.leader }] } : {}) }) }, ctxCaixa) },
      { t: 'OK', principal: true, f: async (fe) => {
        const num = (i) => (i.value.trim() === '' ? null : Number(i.value.replace(',', '.'))), props = {}, pt = (v) => Math.round(v * 72 / 2.54 * 100) / 100;
        const mudou = (i) => i.value !== i._antes && num(i) != null;
        if (al.value !== al._antes) props.align = al.value;
        if (mudou(esq)) props.indentLeft = pt(num(esq)); if (mudou(dir)) props.indentRight = pt(num(dir)); if (mudou(pri)) props.indentFirst = pt(num(pri));
        if (mudou(antes)) props.spaceBefore = num(antes); if (mudou(depois)) props.spaceAfter = num(depois);
        if (mudou(lin) || ent.value !== ent._antes) props.lineSpacing = { rule: ent.value, value: num(lin) ?? 1 };
        if (!Object.keys(props).length && marcas.every(([, i, , v]) => i.checked === v)) return fe();
        for (const [k2, i, , v] of marcas) if (i.checked !== v) props[k2] = i.checked;
        await agir('para.set', { props }); fe();
      } },
    ], { aoFechar: foco });
  }
  function caixaBordas() {
    abrirCaixa({ t: 'Bordas e Sombreamento', c: 'para.borders', f: [['kind', 'Definição', 'op', 'outside', [['outside', 'Caixa'], ['all', 'Todas'], ['bottom', 'Inferior'], ['top', 'Superior'], ['left', 'Esquerda'], ['right', 'Direita'], ['none', 'Nenhuma']]], ['style', 'Estilo', 'op', 'single', [['single', 'Simples'], ['double', 'Dupla'], ['dotted', 'Pontilhada'], ['dashed', 'Tracejada'], ['thick', 'Espessa'], ['triple', 'Tripla'], ['wave', 'Ondulada']]], ['color', 'Cor', 'cor', '#000000'], ['width', 'Largura (pt)', 'num', 0.5]] }, ctxCaixa);
  }
  async function sinonimos() {
    const r = await m.chamar('review.thesaurus').catch((e) => ({ erro: errMsg(e) }));
    const l = Array.isArray(r) ? r : r?.synonyms || r?.meanings?.flatMap((x) => x.synonyms || []) || [];
    if (!l.length) return toast(r?.erro || 'Nenhum sinônimo encontrado para a palavra selecionada. O dicionário de sinônimos incluído é em inglês.');
    const fechar = janela('Sinônimos', el('div', { class: 'dc-lista' }, l.slice(0, 60).map((s) => el('button', { type: 'button', class: 'it', text: String(s), onclick: () => { fechar(); agir('text.insert', { text: String(s) }); } }))), [], { aoFechar: foco });
  }

  // ---------- painéis
  const nav = el('aside', { class: 'dc-nav', hidden: true, 'aria-label': 'Painel de navegação' });
  const lado = el('aside', { class: 'dc-lado', hidden: true });
  async function navegacao(so) {
    if (!so) { S.nav = !S.nav; nav.hidden = !S.nav; faixa.marcar(); if (!S.nav) return foco(); }
    if (!S.nav) return;
    const rev = S.e?.rev; if (so && S.navRev === rev) return; S.navRev = rev;
    const r = await m.chamar('link.targets').catch(() => null); if (!r) return;
    clear(nav).append(el('header', {}, el('strong', { text: 'Navegação' }), iconBtn('close', 'Fechar painel', () => navegacao(), { size: 15 })),
      r.headings.length ? el('nav', {}, r.headings.map((h) => el('button', { type: 'button', class: 'it', style: `padding-left:${8 + (h.level - 1) * 14}px`, text: h.text || '(título vazio)', onclick: async () => { await agir('caret.set', { pos: { story: 'body', path: [h.block], off: 0 } }); foco(); } }))) : el('p', { class: 'muted', text: 'Crie um navegador interativo para o documento usando os estilos de Título.' }));
  }
  function painel(tipo) {
    if (S.painel?.tipo === tipo) { S.painel = null; lado.hidden = true; faixa.marcar(); return foco(); }
    const corpo = el('div', { class: 'dc-painel' });
    const T = { comentarios: 'Comentários', estilos: 'Estilos', alteracoes: 'Revisões', selecao: 'Seleção', area: 'Área de Transferência', ortografia: 'Editor' };
    S.painel = { tipo, corpo, refaz: () => preencher(tipo, corpo) };
    lado.hidden = false;
    clear(lado).append(el('header', {}, el('strong', { text: T[tipo] }), iconBtn('close', 'Fechar painel', () => painel(tipo), { size: 15 })), corpo);
    preencher(tipo, corpo, true); faixa.marcar();
  }
  async function preencher(tipo, corpo, sempre) {
    const rev = S.e?.rev; if (!sempre && S.painel?.rev === rev) return; S.painel.rev = rev;
    if (tipo === 'comentarios') {
      const l = await m.chamar('review.comments').catch(() => []);
      const raiz = l.filter((c) => c.parent == null);
      return clear(corpo).append(...(raiz.length ? raiz.map((c) => el('article', { class: 'dc-coment' + (c.resolved ? ' ok' : '') },
        el('header', {}, el('strong', { text: c.author }), el('small', { text: new Date(c.date).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) })),
        el('p', { text: c.text, onclick: () => agir('caret.set', { pos: c.anchor }) }), l.filter((r) => r.parent === c.id).map((r) => el('p', { class: 'resp' }, el('strong', { text: r.author + ': ' }), r.text)),
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn', text: 'Responder', onclick: () => abrirCaixa({ t: 'Responder', c: 'review.reply', f: [['text', 'Resposta', 'longo']] }, ctxCaixa, { id: c.id }) }), el('button', { type: 'button', class: 'btn', text: c.resolved ? 'Reabrir' : 'Resolver', onclick: () => agir('review.resolveComment', { id: c.id }) }), el('button', { type: 'button', class: 'btn', text: 'Excluir', onclick: () => agir('review.deleteComment', { id: c.id, _cru: 1 }) })))) : [el('p', { class: 'muted', text: 'Nenhum comentário. Selecione um texto e use Revisão › Novo Comentário.' })]));
    }
    if (tipo === 'estilos') {
      if (!S.estilos.length) S.estilos = await m.chamar('styles.list').catch(() => []);
      return clear(corpo).append(el('div', { class: 'dc-lista' }, S.estilos.filter((s) => s.kind === 'paragraph' || s.kind === 'character').map((s) => el('button', { type: 'button', class: 'it' + (s.id === S.e?.estilo || s.name === S.e?.fmt?.styleName ? ' on' : ''), text: estiloPt(s.name) + (s.kind === 'character' ? ' a' : ' ¶'), onclick: () => agir(s.kind === 'character' ? 'format.charStyle' : 'para.style', { style: s.id }) }))),
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn', text: 'Novo estilo…', onclick: () => abrirCaixa({ t: 'Criar Estilo', c: 'styles.create', f: [['name', 'Nome', 'txt'], ['fromSelection', 'Baseado na formatação da seleção', 'sim', true]] }, { ...ctxCaixa, depois: async () => { S.estilos = []; await atualizar(); preencher(tipo, corpo, true); } }) }), el('button', { type: 'button', class: 'btn', text: 'Atualizar para corresponder à seleção', onclick: () => agir('styles.updateToMatch', { style: S.e?.estilo || 'Normal' }) })));
    }
    if (tipo === 'alteracoes') {
      const l = await m.chamar('review.changes').catch(() => []);
      return clear(corpo).append(el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn', text: 'Anterior', onclick: () => agir('review.previousChange') }), el('button', { type: 'button', class: 'btn', text: 'Próxima', onclick: () => agir('review.nextChange') })), el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn', text: 'Aceitar todas', onclick: () => agir('review.acceptAll') }), el('button', { type: 'button', class: 'btn', text: 'Rejeitar todas', onclick: () => agir('review.rejectAll') })), ...(l.length ? l.slice(0, 200).map((c) => el('article', { class: 'dc-coment' },
        el('header', {}, el('strong', { text: c.author }), el('small', { text: { insert: 'Inserção', delete: 'Exclusão', format: 'Formatação' }[c.kind] || 'Alteração' })),
        el('p', { text: c.text || '', onclick: async () => { await m.chamar('select.range', { anchor: c.start, focus: c.end }); await atualizar(true); } }),
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn', text: 'Aceitar', onclick: async () => { await m.chamar('select.range', { anchor: c.start, focus: c.end }); await agir('review.accept'); } }), el('button', { type: 'button', class: 'btn', text: 'Rejeitar', onclick: async () => { await m.chamar('select.range', { anchor: c.start, focus: c.end }); await agir('review.reject'); } })))) : [el('p', { class: 'muted', text: 'Nenhuma alteração controlada no documento.' })]));
    }
    if (tipo === 'ortografia') {
      const l = await m.chamar('review.issues').catch(() => []);
      const pt = /^pt/i.test(S.e?.fmt?.lang || 'pt');
      return clear(corpo).append(
        ...(pt ? [el('p', { class: 'muted', text: 'A verificação de ortografia em português ainda não está incluída: o Excalibur só traz o dicionário de inglês por enquanto. Textos marcados como inglês (Revisão › Idioma) são verificados.' })] : []),
        ...(l.length ? l.slice(0, 200).map((x) => el('article', { class: 'dc-coment' }, el('strong', { text: x.text }), el('small', { text: x.kind === 'spelling' ? 'Ortografia' : 'Gramática' }),
          el('div', { class: 'row' }, (x.suggestions || []).slice(0, 5).map((s) => el('button', { type: 'button', class: 'btn', text: s, onclick: async () => { await m.chamar('select.range', { anchor: x.start, focus: x.end }); await agir('review.applySuggestion', { text: s }); } })),
            el('button', { type: 'button', class: 'btn', text: 'Ignorar tudo', onclick: async () => { await m.chamar('select.range', { anchor: x.start, focus: x.end }); await agir('review.ignoreAll'); } }),
            el('button', { type: 'button', class: 'btn', text: 'Adicionar ao dicionário', onclick: () => agir('review.addToDictionary', { word: x.text }) })))) : [el('p', { class: 'muted', text: pt ? '' : 'Nenhum problema encontrado.' })]));
    }
    if (tipo === 'area') return clear(corpo).append(el('p', { class: 'muted', text: 'Use ⌘C e ⌘X para copiar e recortar; ⌘V cola o que estiver na área de transferência do sistema.' }));
    if (tipo === 'selecao') return clear(corpo).append(el('p', { class: 'muted', text: 'Clique numa imagem, forma ou caixa de texto na página para selecioná-la.' }));
  }

  // ---------- menu de contexto
  async function contexto(e, i) {
    e.preventDefault();
    const p = ponto(e, i), { clientX: x, clientY: y } = e;
    const fora = !(S.e && !S.e.vazia) || !S.e.faixas.some(([pg, fx, fy, fw, fh]) => pg === i && p.x >= fx && p.x <= fx + fw && p.y >= fy && p.y <= fy + fh);
    if (fora && !dentroDoObjeto(p)) { await m.chamar('clique', { ...p, n: 1 }).catch(() => {}); await atualizar(); }
    const l = [];
    const sug = !S.e.objeto && S.e.vazia ? await m.chamar('review.suggestions', {}).catch(() => null) : null;
    const ss = Array.isArray(sug) ? sug : sug?.suggestions;
    if (ss?.length) l.push(...ss.slice(0, 6).map((s) => [s, 'review.applySuggestion', { text: s }]), ['Ignorar Tudo', 'review.ignoreAll'], ['Adicionar ao Dicionário', 'review.addToDictionary'], 'sep');
    l.push(['Recortar', 'edit.cut'], ['Copiar', 'edit.copy'], ['Colar', 'edit.paste'], ['Manter Somente Texto', 'edit.pasteText'], 'sep');
    if (S.e.objeto) l.push(['Quebra de Texto Automática', MENUS.quebratexto], ['Posição', MENUS.posicao], ['Trazer para a Frente', 'arrange.bringForward'], ['Enviar para Trás', 'arrange.sendBackward'], ['Tamanho…', 'd:tamanhoobj'], ['Editar Texto Alt…', 'd:textoalt'], 'sep', ['Excluir', 'text.delete']);
    else if (S.e.tabela) l.push(['Inserir', [['Linha Acima', 'table.insertRowAbove'], ['Linha Abaixo', 'table.insertRowBelow'], ['Coluna à Esquerda', 'table.insertColumnLeft'], ['Coluna à Direita', 'table.insertColumnRight']]], ['Excluir', MENUS.exctabela], ['Mesclar Células', 'table.merge'], ['Dividir Células…', 'd:dividircelulas'], ['Bordas', MENUS.bordastabela], ['Alinhamento da Célula', MENUS.alinhacelula], 'sep', ['Propriedades da Tabela…', 'd:proptabela']);
    else l.push(['Fonte…', 'd:fonte'], ['Parágrafo…', 'd:paragrafo'], ['Marcadores', MENUS.marcadores], ['Numeração', MENUS.numeracao], ['Estilos', S.estilos.filter((s) => s.quick).map((s) => [estiloPt(s.name), 'para.style', { style: s.id }])], 'sep', ['Link…', 'd:link'], ['Novo Comentário…', 'd:comentario'], ['Sinônimos', () => sinonimos()]);
    popMenu(x, y, faixa.itensMenu(l), { onClose: foco });
  }

  // ---------- faixa
  const contextos = () => { const e = S.e || {}, o = e.objeto?.tipo; return [e.tabela && 'tabela', o === 'imagem' && 'imagem', (o === 'forma' || o === 'caixa' || o === 'grupo') && 'forma', o === 'grafico' && 'grafico', e.equacao && 'equacao', e.cabecalho && 'cabecalho'].filter(Boolean); };
  const fm = () => S.e?.fmt || {}, vw = () => S.e?.ver || {}, alin = () => String(S.e?.alinhamento || 'Left');
  const LIGA = {
    'format.bold': () => fm().bold, 'format.italic': () => fm().italic, 'format.underline': () => !!fm().underline, 'format.strikethrough': () => fm().strike, 'format.subscript': () => fm().subscript, 'format.superscript': () => fm().superscript,
    'para.alignLeft': () => alin() === 'Left', 'para.alignCenter': () => alin() === 'Center', 'para.alignRight': () => alin() === 'Right', 'para.justify': () => alin() === 'Justify',
    'para.bullets': () => S.e?.lista === 'bullet', 'para.numbering': () => S.e?.lista === 'number',
    'view.marks': () => S.e?.marcas, 'view.ruler': () => no.classList.contains('regua'), 'view.gridlines': () => no.classList.contains('grade'), 'view.navigationPane': () => S.nav,
    'view.commentsPane': () => S.painel?.tipo === 'comentarios', 'view.stylesPane': () => S.painel?.tipo === 'estilos',
    'view.printLayout': () => S.e?.modo === 'Print' && !S.leitura, 'view.webLayout': () => S.e?.modo === 'Web', 'view.outline': () => S.e?.modo === 'Outline', 'view.draft': () => S.e?.modo === 'Draft', 'view.readMode': () => S.leitura, 'view.focus': () => S.foco,
    'review.trackChanges': () => vw().trackChanges ?? S.ligados['review.trackChanges'], 'review.showMarkup': () => vw().showMarkup,
    'edit.formatPainter': () => S.pincel, 'draw.pen': () => S.ferramenta === 'pen', 'draw.pencil': () => S.ferramenta === 'pencil', 'draw.highlighter': () => S.ferramenta === 'highlighter', 'draw.select': () => !S.ferramenta,
    'equation.normalText': () => S.ligados['equation.normalText'], 'layout.differentFirstPage': () => S.ligados['layout.differentFirstPage'], 'layout.differentOddEven': () => S.ligados['layout.differentOddEven'], 'layout.linkToPrevious': () => S.ligados['layout.linkToPrevious'],
    'look.headerRow': () => S.ligados['look.headerRow'] ?? true, 'look.firstColumn': () => S.ligados['look.firstColumn'] ?? true, 'look.bandedRows': () => S.ligados['look.bandedRows'] ?? true,
  };
  const fontes = el('input', { class: 'esc-sel fonte', list: 'dc-fontes', 'aria-label': 'Fonte', title: 'Fonte (⇧⌘F)', spellcheck: 'false', onfocus: (e) => e.target.select(), onkeydown: (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); if (fontes.value.trim()) agir('format.font', { name: fontes.value.trim() }); foco(); } if (e.key === 'Escape') foco(); }, onchange: () => { if (fontes.value.trim() && fontes.value !== fm().font) agir('format.font', { name: fontes.value.trim() }); } });
  const tamanho = el('input', { class: 'esc-sel tam', list: 'dc-tamanhos', 'aria-label': 'Tamanho da fonte', title: 'Tamanho da fonte (⇧⌘P)', inputmode: 'decimal', onfocus: (e) => e.target.select(), onkeydown: (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); mudaTam(); foco(); } if (e.key === 'Escape') foco(); }, onchange: () => mudaTam() });
  function mudaTam() { const n = Number(tamanho.value.replace(',', '.')); if (n >= 1 && n <= 1638 && n !== fm().size) agir('format.size', { size: n }); }
  const listaFontes = el('datalist', { id: 'dc-fontes' }), listaTam = el('datalist', { id: 'dc-tamanhos' }, TAMANHOS.map((n) => el('option', { value: String(n).replace('.', ',') })));
  m.chamar('font.list', { all: true }).then((r) => { S.fontes = (r?.families || []).filter((f) => !f.startsWith('.')); listaFontes.append(...S.fontes.map((f) => el('option', { value: f }))); }).catch(() => {});
  m.chamar('styles.list').then((l) => { S.estilos = l || []; }).catch(() => {});
  function grelha(b, itens, cls) { const f = flutuante(b, el('div', { class: 'esc-galeria ' + (cls || '') }, itens.map(([t, estilo, acao, tit]) => el('button', { type: 'button', style: estilo, text: t, title: tit || t, onclick: () => { f(); acao(); foco(); } })))); }
  function especial(n, i, b) {
    const cor = (cmd, vazio, chave = 'color', conv = (c) => (c.startsWith('#') ? c.slice(1).toUpperCase() : c)) => paleta(b, vazio, (c) => { agir(cmd, { [chave]: conv(c) }); foco(); });
    if (n === 'cor') return cor('format.color', ['Automática', 'auto']);
    if (n === 'realce') return grelha(b, [...REALCES.map(([v, h, t]) => ['', `background:${h}`, () => agir('format.highlight', { color: v }), t]), ['Sem cor', '', () => agir('format.highlight', { color: 'none' })]], 'cores');
    if (n === 'sombra') return cor('para.shading', ['Sem cor', null], 'color', (c) => (c ? c.slice(1).toUpperCase() : null));
    if (n === 'corpagina') return cor('design.pageColor', ['Sem cor', null], 'color', (c) => (c ? c.slice(1).toUpperCase() : null));
    if (n === 'sombratabela') return cor('table.shading', ['Sem cor', null], 'color', (c) => (c ? c.slice(1).toUpperCase() : null));
    if (n === 'preenchimento') return cor('shape.fill', ['Sem preenchimento', null], 'color', (c) => (c ? c.slice(1).toUpperCase() : null));
    if (n === 'contorno') return cor('shape.outline', ['Sem contorno', null], 'color', (c) => (c ? c.slice(1).toUpperCase() : null));
    if (n === 'corwordart') return cor('wordArt.textFill', ['Sem preenchimento', 'none'], 'fill');
    if (n === 'bordaimagem') return cor('picture.border', null);
    if (n === 'simbolo') return grelha(b, SIMBOLOS.map((s) => [s, '', () => agir('insert.symbol', { char: s })]), 'simb');
    if (n === 'simbolomat') return grelha(b, SIMBOLOS_MAT.map((s) => [s, '', () => agir('equation.insertSymbol', { char: s })]), 'simb');
    if (n === 'estilos') return grelha(b, (S.estilos.length ? S.estilos.filter((s) => s.quick) : [{ id: 'Normal', name: 'Normal' }]).map((s) => [estiloPt(s.name), /Heading 1|^Title$/.test(s.name) ? 'font-size:15px;color:var(--accent)' : /Heading/.test(s.name) ? 'font-weight:600;color:var(--accent)' : /Quote|Emphasis/.test(s.name) ? 'font-style:italic' : /Strong/.test(s.name) ? 'font-weight:700' : '', () => agir(s.type === 'character' || s.kind === 'character' ? 'format.charStyle' : 'para.style', { style: s.id })]), 'estilos');
    if (n === 'estilotabela') return grelha(b, ESTILOS_TABELA.map((s) => [s.replace('Table Grid', 'Grade da Tabela').replace('Plain Table', 'Tabela Simples').replace('Grid Table', 'Tabela de Grade').replace('List Table', 'Tabela de Lista').replace('Light', 'Clara').replace('Dark', 'Escura').replace('Accent', 'Ênfase'), '', () => agir('table.style', { style: s })]), 'estilos');
    if (n === 'tabela') return seletorTabela(b);
  }
  function seletorTabela(b) {
    const info = el('p', { class: 'muted', text: 'Inserir Tabela' }), grade = el('div', { class: 'dc-gradetab' });
    const marca = (l, c) => { for (const x of grade.children) x.classList.toggle('on', +x.dataset.l <= l && +x.dataset.c <= c); info.textContent = l ? `Tabela ${c}×${l}` : 'Inserir Tabela'; };
    for (let l = 1; l <= 8; l++) for (let c = 1; c <= 10; c++) grade.append(el('button', { type: 'button', 'data-l': l, 'data-c': c, 'aria-label': `${c} colunas por ${l} linhas`, onmouseenter: () => marca(l, c), onfocus: () => marca(l, c), onclick: () => { f(); agir('insert.table', { rows: l, cols: c, _cru: 1 }); } }));
    const f = flutuante(b, el('div', { class: 'dc-tabela' }, info, grade, el('button', { type: 'button', class: 'it', text: 'Inserir Tabela…', onclick: () => { f(); abrirCaixa({ t: 'Inserir Tabela', c: 'insert.table', f: [['cols', 'Número de colunas', 'num', 5], ['rows', 'Número de linhas', 'num', 2]] }, ctxCaixa); } }), el('button', { type: 'button', class: 'it', text: 'Converter Texto em Tabela', onclick: () => { f(); agir('table.fromText', {}); } }), el('button', { type: 'button', class: 'it', text: 'Tabelas Rápidas', onclick: () => { f(); agir('table.quick', { kind: 'tabular' }); } })));
  }
  async function menu(nome) {
    if (nome === 'temas') { const l = await m.chamar('design.themes').catch(() => []); return (Array.isArray(l) ? l : l?.themes || []).map((t) => [TEMAS[t] || t, 'design.theme', { name: t }]); }
    if (nome === 'corestema') { const l = await m.chamar('design.themes').catch(() => []); return (Array.isArray(l) ? l : []).map((t) => [TEMAS[t] || t, 'design.themeColors', { name: t }]); }
    if (nome === 'fontestema') return FONTES_TEMA.map(([h, c]) => [h === c ? h : `${h} / ${c}`, 'design.themeFonts', { heading: h, body: c }]);
    if (nome === 'campomala') { const r = await m.chamar('mailings.editRecipients').catch(() => null); const h = r?.headers || []; return h.length ? h.map((field) => [field, 'mailings.insertField', { field }]) : [['Selecione os destinatários primeiro…', 'd:destinatarios']]; }
    return MENUS[nome];
  }
  const faixa = criarFaixa(FAIXA, {
    agir: async (c, p) => { await agir(c, p); foco(); }, caixa, especial, ligado: (id) => (LIGA[id] ? LIGA[id]() : S.ligados[id]),
    menu,
    campo: (n) => ({ fonte: fontes, tamanho })[n] || null,
    depoisDeMarcar: () => { const f = fm(); if (document.activeElement !== fontes) fontes.value = f.font || ''; if (document.activeElement !== tamanho) tamanho.value = f.size ? String(f.size).replace('.', ',') : ''; },
  }, () => [['Novo Documento', () => abrir(null)], ['Abrir…', escolherArquivo], 'sep', ['Salvar', () => salvar()], ['Salvar como…', () => salvar(true)], 'sep', ['Exportar', [['PDF…', () => exportar('pdf', 'file.exportPdf')], ['OpenDocument (.odt)…', () => exportar('odt', 'file.saveAs', { copy: true })], ['Rich Text (.rtf)…', () => exportar('rtf', 'file.saveAs', { copy: true })], ['Texto sem formatação (.txt)…', () => exportar('txt', 'file.saveAs', { copy: true })], ['Markdown (.md)…', () => exportar('md', 'file.saveAs', { copy: true })], ['Página da Web (.html)…', () => exportar('html', 'file.saveAs', { copy: true })], ['Página atual como imagem (.png)…', () => exportar('png', 'file.exportPng', { page: S.e?.cursor?.[0] ?? 0 })]]], ['Imprimir…', imprimir], 'sep', ['Informações', [['Propriedades…', 'd:propriedades'], ['Proteger com Senha…', 'd:senha'], ['Verificar Acessibilidade…', 'd:acessibilidade'], ['Contar Palavras…', 'd:contagem']]], 'sep', ['Fechar', () => opts.sair?.()]]);

  // ---------- barra de status
  const pgInfo = el('button', { type: 'button', class: 'dc-st', title: 'Ir para (F5)', onclick: () => caixa('irpara') }), palavras = el('button', { type: 'button', class: 'dc-st', title: 'Contar palavras', onclick: () => caixa('contagem') }), lingua = el('button', { type: 'button', class: 'dc-st', title: 'Idioma', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); popMenu(r.left, r.top - 4, faixa.itensMenu(MENUS.idioma), { anchor: 'bottom', onClose: foco }); } }), controle = el('span', { class: 'dc-st', hidden: true, text: 'Controlar alterações: ativado' });
  const pct = el('button', { type: 'button', class: 'dc-st pct', text: '100%', title: 'Zoom', onclick: () => caixa('zoom') });
  const barra = el('input', { type: 'range', min: '10', max: '500', step: '1', value: '100', 'aria-label': 'Zoom', oninput: (e) => zoom(+e.target.value / 100) });
  const modoBtn = (ic, t, f) => iconBtn(ic, t, f, { size: 15 });
  const pe = el('div', { class: 'dc-pe' }, pgInfo, palavras, lingua, controle, el('span', { class: 'esp' }),
    modoBtn('eye', 'Modo de Leitura', () => modoTela('leitura')), modoBtn('license', 'Layout de Impressão', () => { modoTela(null); if (S.e?.modo !== 'Print') agir('view.printLayout'); }), modoBtn('globe', 'Layout da Web', () => agir('view.webLayout')),
    iconBtn('minus', 'Diminuir zoom', () => zoom(S.zoom / 1.1), { size: 14 }), barra, iconBtn('plus', 'Aumentar zoom', () => zoom(S.zoom * 1.1), { size: 14 }), pct);
  function paginaAtual() {
    if (!S.e) return;
    const r = rolagem.getBoundingClientRect(), meio = r.top + r.height / 3;
    const i = S.folhas.findIndex((f) => { const b = f.no.getBoundingClientRect(); return b.bottom >= meio; });
    pgInfo.textContent = `Página ${Math.max(0, i) + 1} de ${S.e.paginas.length}`;
  }
  function status() {
    const e = S.e; paginaAtual();
    palavras.textContent = `${(e.palavras || 0).toLocaleString('pt-BR')} ${e.palavras === 1 ? 'palavra' : 'palavras'}`;
    lingua.textContent = LINGUA_PT[e.fmt?.lang] || e.fmt?.lang || 'Português (Brasil)';
    controle.hidden = !LIGA['review.trackChanges']();
    des.disabled = !e.desfazer; ref.disabled = !e.refazer;
  }
  const titulo = () => opts.onTitle?.(`${S.caminho ? S.caminho.split('/').pop() : 'Documento sem título'}${S.e?.alterado ? ' •' : ''}`);

  // ---------- arquivos
  async function abrir(path) {
    if (S.e?.alterado && !(await confirmBox('Abrir outro documento sem salvar as alterações?', { ok: 'Abrir sem salvar' }))) return false;
    try {
      if (path) {
        const p = await m.importar(path); let r, senha;
        for (;;) { try { r = await m.chamar('file.open', { path: p, ...(senha ? { password: senha } : {}) }); break; } catch (e) { if (!/senha|password/i.test(errMsg(e))) throw e; senha = await pedirSenha(path); if (!senha) return false; } }
        if (r?.warnings?.length) toast('O documento abriu, mas alguns recursos não são mantidos.');
      } else await m.chamar('novo');
      S.caminho = path; lembrar(path, 'office'); S.navRev = null; S.estilos = await m.chamar('styles.list').catch(() => []);
      for (const f of S.folhas) f.pronto = false;
      rolagem.scrollTop = 0;
      await atualizar(); foco();
      return true;
    } catch (e) { toast(errMsg(e), true); await atualizar(); return false; }
  }
  const pedirSenha = (path) => new Promise((ok) => { let v = null; const i = el('input', { type: 'password', 'aria-label': 'Senha' }); janela(`Senha de ${path.split('/').pop()}`, i, [{ t: 'Abrir', principal: true, f: (f) => { v = i.value; f(); } }], { aoFechar: () => ok(v) }); });
  async function escolherArquivo() { const p = await pickFile([{ name: 'Documentos', extensions: ABRE }]).catch(() => null); if (p) abrir(p); }
  const base = () => (S.caminho ? S.caminho.replace(/\.[^./]+$/, '') : 'Documento');
  async function salvar(como) {
    let p = S.caminho;
    if (como || !p || !/\.(docx|odt|rtf|txt|md|html)$/i.test(p)) {
      p = await pickSave(base() + '.docx', [{ name: 'Documento do Word', extensions: ['docx'] }, { name: 'OpenDocument', extensions: ['odt'] }, { name: 'Rich Text', extensions: ['rtf'] }, { name: 'Texto', extensions: ['txt'] }]).catch(() => null);
      if (!p) return false; if (!/\.(docx|odt|rtf|txt|md|html)$/i.test(p)) p += '.docx';
    }
    try { const r = await m.exportar('file.saveAs', {}, p); S.caminho = p; lembrar(p, 'office'); await atualizar(); toast(r?.warnings?.length ? 'Documento salvo. Este formato não guarda tudo: prefira .docx.' : 'Documento salvo.'); return true; } catch (e) { toast(errMsg(e), true); return false; }
  }
  async function exportar(ext, cmd, extra = {}) { const p = await pickSave(`${base()}.${ext}`, [{ name: ext.toUpperCase(), extensions: [ext] }]).catch(() => null); if (!p) return; try { await m.exportar(cmd, extra, p); toast('Arquivo exportado.'); } catch (e) { toast(errMsg(e), true); } }
  async function imprimir() { try { await m.imprimir('file.exportPdf', {}); } catch (e) { toast(errMsg(e), true); } }

  // ---------- montagem
  const des = iconBtn('undo', 'Desfazer (⌘Z)', () => agir('edit.undo'), { size: 16 }), ref = iconBtn('redo', 'Refazer (⇧⌘Z)', () => agir('edit.redo'), { size: 16 });
  for (const b of [des, ref]) b.addEventListener('mousedown', (e) => e.preventDefault());
  const acoes = el('div', { class: 'esc-rapidas' }, iconBtn('save', 'Salvar (⌘S)', () => salvar(), { size: 16 }), des, ref);
  const no = el('div', { class: 'esc documento' }, el('div', { class: 'esc-topo' }, faixa.abas, acoes), faixa.painel, reguaH,
    el('div', { class: 'dc-meio' }, nav, rolagem, lado), pe, listaFontes, listaTam);
  clear(root).append(no);
  no.addEventListener('keydown', (e) => { if (e.target === entrada) return; const a = acorde(e); if (a && LOCAIS[a] && !e.target.closest('input,textarea,select,[contenteditable]')) { e.preventDefault(); acaoLocal(LOCAIS[a]); } });
  rolagem.addEventListener('pointerdown', (e) => { if (e.target === rolagem || e.target === folhas) { e.preventDefault(); foco(); } });
  let rq = 0; const obs = new ResizeObserver(() => { cancelAnimationFrame(rq); rq = requestAnimationFrame(() => { pintar(); regua(); }); }); obs.observe(rolagem);
  // atalhos do motor (registro): "Mod+B / Ctrl+B" → comando
  m.chamar('comandos').then((l) => { for (const c of l || []) for (const s of String(c.shortcut || '').split(' / ').filter(Boolean)) { const a = normal(s); if (!S.atalhos.has(a)) S.atalhos.set(a, c.id); } }).catch(() => {});
  await abrir(opts.path || null);

  const api = {
    open: abrir, save: salvar, isDirty: () => !!S.e?.alterado, focus: foco, estado: S, agir, motor: m,
    fechar: () => { obs.disconnect(); speechSynthesis.cancel(); m.fechar(); },
    getText: () => S.e?.selecionado || '',
  };
  telas.set(root, api);
  return api;
}
