// Vetor: ilustração em camadas. Este arquivo junta documento, vista, ferramentas, painéis e arquivos.
import { desenharGrade } from './ferramentas-persp.js';
import { pickFile, pickSave } from '../../api.js';
import { el, toast, confirmBox } from '../../util.js';
import { popMenu } from '../../desktop/menu.js';
import { criarCasca } from '../shell.js';
import { seletorCor, icone, btnIcone } from '../ui.js';
import { I } from '../icones.js';
import { Palco, ligarRoda, novaVista, desenharGuias, guiaPerto } from '../vista.js';
import { cssDegrade } from '../cor.js';
import { familias } from '../fontes.js';
import { MENUS } from './menus.js';
import * as C from '../caminho.js';
import * as D from './doc.js';
import { paraSvg, deSvg, paraPdf, efeitosProntos } from './io.js';
import { px, cssPadrao } from './visual.js';
import { GRUPOS, criarFerramentas } from './ferramentas.js';
import { lerPrefs, aplicarPrefs } from '../comum.js';
import { ligarAcoes } from '../acoes.js';
import { achatar, menuContexto } from '../shell-core.js';
import { COMANDOS, ATALHOS, DINAMICOS, UN, colar } from './comandos.js';
import { criarPaineis, LAYOUT } from './paineis.js';
import { aoCarregar } from '../foto/opentype.js';
import { tela, lerBytes, gravarBytes, bytesDe, ext } from '../foto/foto.js';
import { lembrar } from '../../files/recentes.js';

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }, base = (p) => p.split('/').pop(), MAXH = 200;
const AM = ['#ffffff', '#000000', '#e5262a', '#f26a1b', '#f7a51c', '#fbe122', '#a6ce39', '#3bb54a', '#00a99d', '#27aae1', '#1c75bc', '#2b3990', '#662d91', '#92278f', '#ec1c8c', '#8c6239', '#c69c6d', '#404040', '#808080', '#bfbfbf', D.DEG(), D.DEG([{ p: 0, c: '#f7a51c' }, { p: 1, c: '#e5262a' }]), D.DEG([{ p: 0, c: '#27aae1' }, { p: 1, c: '#2b3990' }])];
const url64 = (b, mime) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(new Blob([b], { type: mime })); });

/** `X`: o que outro editor troca (a Página usa o mesmo motor de objetos com páginas, matérias e estilos). */
export function criarVetor(root, { path, titulo, novo } = {}, X = {}) {
  const CM = X.comandos || COMANDOS, clonar = X.clonar || D.clonar, K = X.id || 'vetor';
  let am; try { am = JSON.parse(localStorage.getItem(`studio-${K}-amostras`)); } catch { /* padrão */ }
  const A = { pref: lerPrefs(K), docs: [], i: -1, escTraco: true, grade: 12, ver: { smart: true, guias: true, caixa: true, arestas: true, pranchetas: true, encPonto: K === 'vetor' }, amostras: am || AM, modo: 'normal' };
  A.cmds = CM; ligarAcoes(A, K, (id, a) => { const m = achatar(X.menus || MENUS).find((i) => i.id === id && JSON.stringify(i.args ?? null) === JSON.stringify(a ?? null)) || achatar(X.menus || MENUS).find((i) => i.id === id); return m?.label || id; });
  Object.defineProperties(A, { s: { get: () => A.docs[A.i] }, d: { get: () => A.docs[A.i]?.doc }, v: { get: () => A.docs[A.i]?.vista || novaVista() }, host: { get: () => A.casca.no } });
  const erro = (A.erro = (e) => toast(String(e?.message || e), 'error')); A.aviso = (t) => toast(t); A.rodar = (id, a) => { const c = CM[id]; if (c && (!c.on || c.on(A, a))) c.run(A, a); }; A.alinhar = (x) => COMANDOS['object.align'].run(A, x);
  A.guardaAm = () => localStorage.setItem(`studio-${K}-amostras`, JSON.stringify(A.amostras)); A.amostrasPadrao = () => { A.amostras = AM; A.guardaAm(); A.casca.atualizar(); };
  px.pede = (pronto) => { import('./pixel.js').then(() => { pronto?.(); A.casca?.atualizar(); }, A.erro); };
  A.fator = () => UN[A.d?.unid] || 1; A.un = (v) => `${+(v / A.fator()).toFixed(2)} ${A.d.unid}`.replace('.', ','); A.tudoPr = () => A.d.pr.reduce((r, p) => D.uniao(r, p), null) && (({ x, y, w, h }) => ({ x, y, w, h }))(A.d.pr.reduce((r, p) => D.uniao(r, { x: p.x, y: p.y, w: p.w, h: p.h }), null));
  A.mudou = () => { A.ger = (A.ger || 0) + 1; palco.pedir(); };
  const semOt = aoCarregar(() => A.mudou()); A.mudouSel = () => { A.casca.atualizar(); A.casca.pintarOpcoes(); A.rodape(); palco.sobrepor(); cursor(); };

  // ---------- histórico
  A.registrar = (nome) => { const h = A.s.hist; h.l.length = h.i + 1; A.antesRegistrar?.(); h.l.push({ nome, doc: clonar(A.d) }); while (h.l.length > (A.pref.historico || MAXH)) h.l.shift(); h.i = h.l.length - 1; A.casca.pintarAbas(); A.casca.atualizar(); };
  A.ir = (i) => { const h = A.s.hist; if (!h.l[i]) return; F.cancelar(); h.i = i; const sel = A.d.sel; A.s.doc = clonar(h.l[i].doc); A.d.sel = sel.filter((x) => D.achar(A.d, x)); A.pts = null; A.pena = null; A.mudou(); A.casca.pintarAbas(); A.mudouSel(); };
  A.sujo = (s = A.s) => !!s && s.hist.l[s.hist.i] !== s.salvo;
  A.abrirDoc = (doc, arq = null) => { const s = { doc, hist: { l: [{ nome: arq ? 'Abrir' : 'Novo', doc: clonar(doc) }], i: 0 }, vista: novaVista(), path: arq }; s.salvo = s.hist.l[0]; A.docs.push(s); A.i = A.docs.length - 1; trocou(); return s; };
  const trocou = () => { A.ger = (A.ger || 0) + 1; A.pts = A.pena = A.ori = A.med = null; A.casca.pintarAbas(); vazio.hidden = !!A.s; A.mudouSel(); status(); palco.pedir(); titulo?.(A.d?.nome || ''); };
  A.trocarAba = (i) => { if (i === A.i) return; F.cancelar(); A.i = i; trocou(); };
  A.fechar = async (i = A.i) => { const s = A.docs[i]; if (!s) return true; F.cancelar(); if (A.sujo(s)) { A.trocarAba(i); if (!(await confirmBox(`Fechar “${s.doc.nome}” sem salvar as alterações?`, { ok: 'Fechar sem salvar', danger: true }))) return false; } A.docs.splice(i, 1); A.i = Math.min(A.i > i ? A.i - 1 : A.i, A.docs.length - 1); trocou(); return true; };

  // ---------- arquivos
  const ler = async (p) => deSvg(new TextDecoder().decode(await lerBytes(p)));
  A.abrir = async (p) => { try { p = p || (await pickFile([{ name: 'SVG', extensions: ['svg'] }])); if (!p) return; const ja = A.docs.findIndex((s) => s.path === p); if (ja >= 0) return A.trocarAba(ja); const d = await ler(p); d.nome = base(p); A.abrirDoc(d, p); lembrar(p, 'studio'); const r = JSON.parse(localStorage.getItem('studio-vetor-recentes') || '[]').filter((x) => x !== p); r.unshift(p); localStorage.setItem('studio-vetor-recentes', JSON.stringify(r.slice(0, A.pref.recentes))); } catch (e) { erro(e); } };
  /** Modelo: abre um .svg como documento novo, sem caminho (Salvar pede nome e não sobrescreve o modelo). */
  A.abrirModelo = async (p) => { try { p = p || (await pickFile([{ name: 'Modelo SVG', extensions: ['svg'] }])); if (!p) return; const d = await ler(p); d.nome = `Sem título-${A.docs.length + 1}`; return A.abrirDoc(d); } catch (e) { erro(e); } };
  A.reverter = async () => { const p = A.s.path; if (!(await confirmBox('Voltar à última versão salva?', { ok: 'Reverter', danger: true }))) return; try { const d = await ler(p); d.nome = base(p); A.s.doc = d; A.registrar('Reverter'); A.s.salvo = A.s.hist.l[A.s.hist.i]; trocou(); } catch (e) { erro(e); } };
  A.gravar = (p, b) => gravarBytes(p, typeof b === 'string' ? new TextEncoder().encode(b) : b);
  A.salvar = async (como, copia) => { try { F.cancelar(); const s = A.s; let p = s.path; if (como || !p) { p = await pickSave((p ? p.replace(/[^/]*$/, '') : '') + A.d.nome.replace(/\.\w+$/, '') + (copia ? ' cópia' : '') + '.svg', [{ name: 'SVG', extensions: ['svg'] }, { name: 'PDF', extensions: ['pdf'] }]); if (!p) return false; if (!ext(p)) p += '.svg'; } if (ext(p) === 'pdf') { await A.gravar(p, await paraPdf(A.d)); toast('PDF gravado.'); return true; } await efeitosProntos(A.d.camadas); await A.gravar(p, paraSvg(A.d)); if (!copia) { s.path = p; lembrar(p, 'studio'); A.d.nome = base(p); s.salvo = s.hist.l[s.hist.i]; A.casca.pintarAbas(); titulo?.(A.d.nome); } toast('Salvo.'); return true; } catch (e) { erro(e); return false; } };
  A.imagemDe = async (src) => { const i = new Image(); i.src = src; await i.decode(); return i; };
  A.pixels = async (src, w, h) => { const c = tela(w, h), g = c.getContext('2d'); g.drawImage(await A.imagemDe(src), 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
  A.raster = async (a, k, f, fundo, itens = A.d.camadas) => { const w = Math.max(1, Math.round(a.w * k)), h = Math.max(1, Math.round(a.h * k)); if (w * h > 120e6) throw new Error('Limite de 120 megapixels.'); for (const o of D.todos(itens)) if (o.tipo === 'img') { D.imagem(o.src); await A.imagemDe(o.src); } await efeitosProntos(itens); const c = tela(w, h), g = c.getContext('2d'); if (fundo) { g.fillStyle = fundo; g.fillRect(0, 0, w, h); } g.setTransform(w / a.w, 0, 0, h / a.h, (-a.x * w) / a.w, (-a.y * h) / a.h); D.desenhar(g, itens, { z: k }); return f === 'url' ? c.toDataURL() : bytesDe(c, MIME[f], 0.92); };
  const porImagem = async (b, mime, nome, p) => { const u = await url64(b, mime), i = await A.imagemDe(u), v = palco.visivel(), P = A.d.pr[A.d.pa], k = Math.min(1, (P.w * 0.9) / i.naturalWidth, (P.h * 0.9) / i.naturalHeight), w = i.naturalWidth * k, h = i.naturalHeight * k; A.inserir(D.obj({ tipo: 'img', src: u, w, h, nome, m: [1, 0, 0, 1, (p?.x ?? v.x + v.w / 2) - w / 2, (p?.y ?? v.y + v.h / 2) - h / 2] }), 'Inserir imagem'); };
  const porSvg = (t, nome = '') => { const d = deSvg(t), f = d.camadas.flatMap((c) => c.filhos); if (!f.length) return; const g = f.length > 1 ? D.obj({ tipo: 'grupo', nome, filhos: f }) : f[0], b = D.caixa(g), v = palco.visivel(); if (b) D.transformar(g, [1, 0, 0, 1, v.x + v.w / 2 - b.x - b.w / 2, v.y + v.h / 2 - b.y - b.h / 2]); A.inserir(g, 'Inserir'); };
  A.inserirArquivo = async () => { try { const p = await pickFile([{ name: 'Imagens e SVG', extensions: ['svg', ...Object.keys(MIME)] }]); if (!p) return; const b = await lerBytes(p); ext(p) === 'svg' ? porSvg(new TextDecoder().decode(b), base(p)) : await porImagem(b, MIME[ext(p)], base(p)); } catch (e) { erro(e); } };
  A.colarTexto = (t) => { const v = palco.visivel(); A.inserir(D.obj({ ...D.AP, ...D.TXT, ...A.tx, tipo: 'texto', fill: '#000000', stroke: null, t, m: [1, 0, 0, 1, v.x + v.w / 2, v.y + v.h / 2] }), 'Colar'); };
  A.inserirChar = (g) => { const e = A.editandoTexto(); if (e) { e.a.setRangeText(g, e.a.selectionStart, e.a.selectionEnd, 'end'); e.a.dispatchEvent(new Event('input')); e.a.focus(); } else { const l = A.s ? D.selecionados(A.d).filter((o) => o.tipo === 'texto') : []; if (!l.length) return A.aviso('Selecione um texto.'); for (const o of l) o.t += g; A.mudou(); A.registrar('Inserir caractere'); } };

  // ---------- desenho
  /** Visualização em pixels: 1 ponto = 1 pixel, ampliado sem suavizar. */
  const pixels = (g, d, p) => { const v = p.visivel(), x = Math.floor(v.x), y = Math.floor(v.y), w = Math.ceil(v.w) + 2, h = Math.ceil(v.h) + 2, c = tela(w, h), q = c.getContext('2d'); q.translate(-x, -y); D.desenhar(q, d.camadas, { vis: v, z: 1, pronto: () => p.pedir() }); g.imageSmoothingEnabled = false; g.drawImage(c, x, y); g.imageSmoothingEnabled = true; };
  /** Caracteres ocultos: espaços e fins de parágrafo dos textos. */
  const ocultos = (g, p, m) => { g.fillStyle = '#27aae1'; g.textAlign = 'center'; for (const o of D.todos(A.d.camadas)) if (o.tipo === 'texto' && o.vis && !o.cam && !o.vert) { const q = document.createElement('canvas').getContext('2d'); q.font = D.css(o); g.font = `${Math.max(7, o.tam * A.v.z * 0.7)}px sans-serif`; const por = (t, x, y) => g.fillText(t, ...p.paraTela(...C.aplicar(o.m, x, y), m)); const L = D.linhas(o); L.forEach((l, i) => { let t = ''; for (const c of l.t) { if (c === ' ') por('·', l.x + q.measureText(t + ' ').width - q.measureText(' ').width / 2, l.y); t += c; } por(i === L.length - 1 ? '#' : '¶', l.x + q.measureText(l.t).width + o.tam * 0.3, l.y); }); } g.textAlign = 'left'; };
  let xadrez = null; const F = (A.F = criarFerramentas(A));
  const palcoCfg = {
    tem: () => !!A.s, v: () => A.v, tam: () => A.tudoPr(), zoomMudou: () => status(), unidade: () => ({ f: A.fator() }), origem: () => (A.ver.global ? [0, 0] : [A.d.pr[A.d.pa].x, A.d.pr[A.d.pa].y]),
    pintar(g, p) {
      D.fluir(A.d); if (!A.v.pronta) p.ajustar(A.d.pr[A.d.pa], 40, 4); const d = A.d, m = p.m(), k = p.dpr; px.res = d.efRes || 150; const z = A.v.z; g.save(); g.setTransform(k * m[0], k * m[1], k * m[2], k * m[3], k * m[4], k * m[5]);
      if (A.ver.pranchetas && !A.ver.contorno) for (const a of d.pr) { g.fillStyle = '#fff'; g.fillRect(a.x, a.y, a.w, a.h); if (A.ver.xadrez) { if (!xadrez) { const c = tela(16, 16), q = c.getContext('2d'); q.fillStyle = '#d4d4d4'; q.fillRect(0, 0, 8, 8); q.fillRect(8, 8, 8, 8); xadrez = g.createPattern(c, 'repeat'); } xadrez.setTransform(new DOMMatrix([1 / z, 0, 0, 1 / z, 0, 0])); g.fillStyle = xadrez; g.fillRect(a.x, a.y, a.w, a.h); } } else if (A.ver.contorno) { g.fillStyle = '#fff'; const v = p.visivel(); g.fillRect(v.x, v.y, v.w, v.h); }
      if (A.ver.aparar) { g.beginPath(); for (const a of d.pr) g.rect(a.x, a.y, a.w, a.h); g.clip(); } if (A.ver.pixel && z > 1 && !A.ver.contorno) pixels(g, d, p); else D.desenhar(g, d.camadas, { vis: p.visivel(), z, contorno: A.ver.contorno ? '#000' : null, pronto: () => p.pedir() }); g.restore();
      if (A.ver.pranchetas) { g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 1; d.pr.forEach((a, i) => { const q = [[a.x, a.y], [a.x + a.w, a.y], [a.x + a.w, a.y + a.h], [a.x, a.y + a.h]].map((x) => p.paraTela(...x, m)); g.globalAlpha = i === d.pa ? 1 : 0.5; g.beginPath(); q.forEach((x, j) => (j ? g.lineTo(...x) : g.moveTo(...x))); g.closePath(); g.stroke(); if (F.atual() === 'artboard') { g.fillStyle = getComputedStyle(p.no).color; g.font = '11px -apple-system, sans-serif'; g.fillText(`${i + 1} - ${a.nome}`, q[0][0], q[0][1] - 5); } }); g.globalAlpha = 1; }
    },
    sobre(g, p) { const m = p.m(); if (!A.ver.semFios) fios(g, m); if (A.ver.grade) { let s = A.grade; while (s * A.v.z < 6) s *= 4; const v = p.visivel(); g.save(); g.strokeStyle = A.pref.gradeCor; for (let t = 0; t < 2; t++) { g.globalAlpha = t ? 0.4 : 0.18; g.beginPath(); for (let x = Math.ceil(v.x / s); x * s < v.x + v.w; x++) if ((x % 6 === 0) === !!t) { g.moveTo(...p.paraTela(x * s, v.y, m)); g.lineTo(...p.paraTela(x * s, v.y + v.h, m)); } for (let y = Math.ceil(v.y / s); y * s < v.y + v.h; y++) if ((y % 6 === 0) === !!t) { g.moveTo(...p.paraTela(v.x, y * s, m)); g.lineTo(...p.paraTela(v.x + v.w, y * s, m)); } g.stroke(); } g.restore(); } if (A.ver.persp && A.d?.persp) desenharGrade(g, p, m, A.d.persp, p.visivel()); if (A.ver.ocultos) ocultos(g, p, m); if (A.ver.guias) if (!A.d.guiaLim || A.v.z * 100 >= A.d.guiaLim) desenharGuias(g, p, A.d.guias, A.d.guiaCor); F.sobre(g, p, m); },
  };

  /** Fios do texto encadeado e o sinal de texto que não coube, nos quadros escolhidos. */
  function fios(g, m) {
    const l = D.selecionados(A.d).flatMap((o) => [...D.todos([o])]).filter((o) => o.tipo === 'texto' && o.larg && (o.prox || o.ant || o._resto)), canto = (o, x, y) => C.aplicar(m, ...C.aplicar(o.m, x, y)); if (!l.length) return;
    g.save(); g.lineWidth = 1; g.strokeStyle = '#2b7de9';
    for (const o of l) { const q = o.prox && D.achar(A.d, o.prox)?.o; if (q) { const [x1, y1] = canto(o, o.larg, o.alt || 0), [x2, y2] = canto(q, 0, 0); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); } if (o._resto && !q) { const [x, y] = canto(o, o.larg, o.alt || 0); g.fillStyle = '#fff'; g.strokeStyle = '#e5262a'; g.fillRect(x - 4, y - 4, 8, 8); g.strokeRect(x - 4.5, y - 4.5, 9, 9); g.beginPath(); g.moveTo(x - 2.5, y); g.lineTo(x + 2.5, y); g.moveTo(x, y - 2.5); g.lineTo(x, y + 2.5); g.stroke(); g.strokeStyle = '#2b7de9'; } }
    g.restore();
  }
  X.preparar?.(A, palcoCfg, { ler: lerBytes, url64, status: () => status(), titulo });

  // ---------- rodapé da barra de ferramentas: preenchimento e traçado
  const rodape = el('div', { class: 'es-rodape' }), fb = el('button', { type: 'button', class: 'fg', 'aria-label': 'Preenchimento' }), sb = el('button', { type: 'button', class: 'bg', 'aria-label': 'Traçado' }), vaziaBg = 'linear-gradient(to top right,#fff 46%,#e5262a 46% 54%,#fff 54%)';
  for (const [b, k, r] of [[fb, 'fill', 'Preenchimento'], [sb, 'stroke', 'Traçado']]) { b.title = `${r} (X)`; b.addEventListener('click', () => { A.foco = k; A.rodape(); A.casca.atualizar(); palco.sobrepor(); }); b.addEventListener('dblclick', async () => { if (!A.s) return; const p = A.aparencia()[k], c = await seletorCor({ host: A.host, titulo: r, valor: (typeof p === 'string' ? p : p?.ps[0].c) || '#000000' }); if (c) A.pintar({ [k]: c }, r); }); }
  const mini = (ic, r, id) => btnIcone(ic, r, () => A.s && A.rodar(id), { style: 'width:18px;height:18px' }), bModo = btnIcone(I.camadas, 'Modo de desenho (⇧D)', () => A.rodar('x.modo'));
  rodape.append(el('div', { class: 'es-linha', style: 'gap:0' }, mini(I.xadrez, 'Preenchimento e traçado padrão (D)', 'x.padrao'), mini(I.trocar, 'Trocar preenchimento e traçado (⇧X)', 'x.troca')), el('div', { class: 'es-fgbg' }, fb, sb), el('div', { class: 'es-linha', style: 'gap:0' }, mini(I.cor, 'Cor (,)', 'x.cor'), mini(I.degrade, 'Gradiente (.)', 'x.deg'), mini(I.fechar, 'Nenhum (/)', 'x.nada')), bModo);
  A.rodape = () => { const a = A.aparencia(); for (const [b, k] of [[fb, 'fill'], [sb, 'stroke']]) { const p = a[k]; b.style.background = !p ? vaziaBg : typeof p === 'string' ? p : p.t === 'padrao' ? cssPadrao(p) : cssDegrade(p.ps); b.style.zIndex = A.foco === k ? 2 : 1; } bModo.classList.toggle('on', A.modo === 'atras'); bModo.title = A.modo === 'atras' ? 'Desenhar atrás (⇧D)' : 'Desenho normal (⇧D)'; };

  // ---------- casca
  const vazio = el('div', { class: 'es-inicio' }, el('div', { class: 'es-vazio' }, icone(X.icone || I.caneta), el('span', { text: X.vazio || 'Nenhuma ilustração aberta' }), el('div', { class: 'row', style: 'gap:8px' }, el('button', { class: 'btn primary', text: X.nova || 'Nova ilustração', onclick: () => A.rodar(X.cmdNovo || 'file.newDialog') }), el('button', { class: 'btn', text: 'Abrir…', onclick: () => A.abrir() }))));
  A.casca = criarCasca(root, {
    id: K, menus: X.menus || MENUS, comandos: CM, dinamicos: X.dinamicos || DINAMICOS, atalhos: X.atalhos || ATALHOS, grupos: X.grupos || GRUPOS, paineis: (X.paineis || criarPaineis)(A), layout: X.layout || LAYOUT, inicial: 'selection', rodape,
    opcoes: (t) => (A.s ? (X.opcoes || F.opcoes)(t, A) : []), aoTrocar: (id, antes) => { F.trocar(id, antes); if (palco) { palco.pedir(); cursor(); } }, duplo: (id) => { if (X.duplo?.(A, id)) return; const c = { zoom: () => palco.zoom(1), hand: () => palco.ajustar(A.d.pr[A.d.pa]), rotate: () => A.rodar('object.rotate'), scale: () => A.rodar('object.scale'), reflect: () => A.rodar('object.reflect'), shear: () => A.rodar('object.shear'), blend: () => A.rodar('object.blend.options'), selection: () => A.rodar('object.move'), rotateView: () => A.rodar('view.rotateReset') }[id]; if (A.s) c?.(); },
    abas: () => A.docs.map((s, i) => ({ nome: s.doc.nome, ativa: i === A.i, sujo: A.sujo(s) })), trocarAba: (i) => A.trocarAba(i), fecharAba: (i) => A.fechar(i), redimensionou: () => palco?.medir(), teclas: (e, campo) => !!A.s && (X.teclas?.(A, e, campo) || F.tecla(e, campo)), soltou: (e) => F.soltou(e), colar: (e) => aoColar(e), aoDestruir: () => { clearTimeout(A.tSeta); clearTimeout(A.tPainel); A.E?.limpar(); px.encerra?.(); },
  }, A);
  const P = A.casca.palco, palco = (A.palco = new Palco(P, palcoCfg)); P.append(vazio); ligarRoda(palco);
  const cursor = (A.cursor = () => { P.style.cursor = A.s ? F.cursor() : 'default'; });
  const zi = el('input', { 'aria-label': 'Zoom', onchange: () => { const z = parseFloat(zi.value.replace(',', '.')); if (z) palco.zoom(z / 100); } }), inf = el('span'); A.casca.status.append(zi, inf);
  function status() { zi.value = A.d ? (A.v.z * 100).toFixed(A.v.z < 0.1 ? 2 : 1).replace(/\.?0+$/, '').replace('.', ',') + '%' : ''; inf.textContent = A.d ? (X.status ? X.status(A) : A.d.pr[A.d.pa].nome) : ''; }

  // ---------- ponteiro
  let arr = null;
  P.addEventListener('pointerdown', (e) => {
    if (!A.s || e.button === 2 || e.target.closest('button,input')) return; if (e.target.closest('textarea')) return; const p = palco.ponto(e); P.setPointerCapture(e.pointerId); A.mouseDoc = p;
    if (palco.regua && (p.sx < 18 || p.sy < 18)) { const g = { v: p.sx < 18 && p.sy >= 18, p: 0, nova: true }; A.d.guias.push(g); arr = { guia: g }; return; }
    if (F.atual() === 'selection' && A.ver.guias && !A.ver.guiasTrav && !D.acertar(A.d, p.x, p.y, 3 / A.v.z)) { const i = guiaPerto(A.d.guias, palco, p.x, p.y); if (i >= 0) { arr = { guia: A.d.guias[i] }; return; } } if (e.button === 1) { arr = { mao: [e.clientX, e.clientY] }; return; } arr = { f: true }; F.down(p);
  });
  P.addEventListener('pointermove', (e) => { if (!A.s) return; const p = palco.ponto(e); palco.mouse = [p.sx, p.sy]; A.mouseDoc = p; if (palco.regua) palco.sobrepor(); if (arr?.mao) { palco.rolar(arr.mao[0] - e.clientX, arr.mao[1] - e.clientY); arr.mao = [e.clientX, e.clientY]; return; } if (arr?.guia) { arr.guia.p = +(arr.guia.v ? p.x : p.y).toFixed(1); palco.sobrepor(); return; } if (arr) F.move(p); else { F.hover(p); cursor(); } if (A.casca.painelVisivel('info')) A.casca.atualizar(); });
  const solta = (e) => { if (!arr || !A.s) return; const a = arr, p = palco.ponto(e); arr = null; if (a.guia) { const g = a.guia, fora = g.v ? p.sx < 18 || p.sx > palco.w : p.sy < 18 || p.sy > palco.h; if (fora) A.d.guias = A.d.guias.filter((x) => x !== g); const n = g.nova; delete g.nova; A.registrar(fora ? 'Excluir guia' : n ? 'Nova guia' : 'Mover guia'); palco.pedir(); } else if (a.f) F.up(p); cursor(); };
  P.addEventListener('pointerup', solta); P.addEventListener('pointercancel', solta); P.addEventListener('pointerleave', () => { palco.mouse = null; }); P.addEventListener('dblclick', (e) => A.s && F.dbl(palco.ponto(e)));
  // clique direito no canvas (VectorCraft, vetor-spec §5.5): sem seleção / com seleção, com Transformar ▸ e Organizar ▸
  const CTX = {
    sem: ['edit.undo', 'edit.redo', 'sep', 'edit.paste', 'sep', 'view.zoomIn', 'view.zoomOut', 'view.fitArtboard', 'sep', 'view.rulers', 'view.grid', 'view.guides', 'view.guides.lock', 'sep', 'select.all'],
    com: ['edit.undo', 'edit.redo', 'sep', 'edit.cut', 'edit.copy', 'edit.paste', 'sep', 'object.group', 'object.ungroup', 'path.join', 'path.average', 'object.path.outlineStroke', 'path.removeAnchors',
      'object.path.simplify', 'object.path.smooth', { id: 'object.clippingMask.make', label: 'Criar máscara de recorte' }, { id: 'object.clippingMask.release', label: 'Liberar máscara de recorte' },
      { id: 'object.compoundPath.make', label: 'Criar caminho composto' }, { id: 'object.compoundPath.release', label: 'Liberar caminho composto' }, 'view.guides.make', 'sep',
      { menu: ['Objeto', 'Transformar'] }, { menu: ['Objeto', 'Organizar'] }],
  };
  // listas antigas [rótulo, id, args] (a Página ainda passa assim pelo X.contexto) viram { id, label, args }
  const comoSpec = (l) => l.map((x) => (Array.isArray(x) ? { id: x[1], label: x[0], args: x[2] } : x));
  P.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!A.s) return; const p = palco.ponto(e), o = D.acertar(A.d, p.x, p.y, 4 / A.v.z); if (o && !A.d.sel.includes(o.id)) { A.d.sel = [o.id]; A.mudouSel(); } const spec = comoSpec(X.contexto?.(A, p) || (A.d.sel.length ? CTX.com : CTX.sem)), m = menuContexto(spec, X.menus || MENUS, CM, A, X.dinamicos || DINAMICOS); if (m.length) popMenu(e.clientX, e.clientY, m, { onClose: () => A.casca.focar() }); });
  P.addEventListener('dragover', (e) => e.preventDefault()); P.addEventListener('drop', async (e) => { e.preventDefault(); if (!A.s) return; const p = palco.ponto(e); for (const f of e.dataTransfer.files) try { const b = new Uint8Array(await f.arrayBuffer()); if (/svg/.test(f.type)) porSvg(new TextDecoder().decode(b), f.name); else if (/^image\/(png|jpeg|webp|gif)$/.test(f.type)) await porImagem(b, f.type, f.name, p); } catch (x) { erro(x); } });
  async function aoColar(e) { if (!A.s) return; const f = [...(e.clipboardData?.items || [])].find((i) => /^image\/(png|jpeg|webp|gif)$/.test(i.type))?.getAsFile(), t = e.clipboardData?.getData('text/plain') || ''; try { if (A.area && (!t || t.trim() === A.area.marca) && !f) return colar(A); if (/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/.test(t)) return porSvg(t); if (f) return await porImagem(new Uint8Array(await f.arrayBuffer()), f.type, 'Imagem'); if (t.trim()) A.colarTexto(t); } catch (x) { erro(x); } }

  familias().then((l) => { A.fontes = l; D.fontesMudaram(); palco.pedir(); A.casca.atualizar(); A.casca.pintarOpcoes(); }).catch(() => { A.fontes = []; });
  aplicarPrefs(A); trocou(); if (path) A.abrir(path); else if (novo) A.abrirDoc((X.novoDoc || D.novoDoc)());
  return { A, ativar: () => A.casca.ativar(), isDirty: () => A.docs.some((s) => A.sujo(s)), destruir: () => { semOt(); A.casca.destruir(); }, fecharAba: () => (A.s ? (A.fechar(), true) : false), getDoc: () => A.d };
}
