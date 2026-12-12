// Foto: editor de imagens em camadas. Este arquivo junta documento, vista, ferramentas, painéis e arquivos.
import { invoke, pickFile, pickSave } from '../../api.js';
import { el, toast, confirmBox } from '../../util.js';
import { popMenu } from '../../desktop/menu.js';
import { criarCasca } from '../shell.js';
import { dialogo, seletorCor } from '../ui.js';
import { I } from '../icones.js';
import { icone, btnIcone } from '../ui.js';
import { Palco, ligarRoda, novaVista, desenharGuias, guiaPerto } from '../vista.js';
import { MENUS } from './menus.js';
import * as D from './doc.js';
import { dePixels, Plano } from './plano.js';
import * as S from './selecao.js';
import { GRUPOS, criarFerramentas, opcoesPadrao } from './ferramentas.js';
import { ligarAcoes } from '../acoes.js';
import { achatar, menuContexto } from '../shell-core.js';
import { MODOS } from './mistura.js';
import { celulas, quais } from './janela.js';
import { aoCarregar, apelido } from './opentype.js';
import { redesenhar } from './texto.js';
import { lerPrefs, aplicarPrefs } from '../comum.js';
import { COMANDOS, ATALHOS, DINAMICOS } from './comandos.js';
import { criarPaineis, LAYOUT } from './paineis.js';
import { lerPsd, gravarPsd } from './psd.js';
import { refazer, restaurar, devolver } from './inteligente.js';
import { desenharPranchetas } from './prancheta.js';
import { instalar5 } from './comandos5.js';
import { desenharGuiasPb, desenharPreviaPincel } from './comandos6.js';
import { lembrar } from '../../files/recentes.js';

const B = 256, MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' };
export const ext = (p) => (/\.([a-z0-9]+)$/i.exec(p || '')?.[1] || '').toLowerCase();
const base = (p) => p.split('/').pop();
export const tela = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; };
export const deTela = (c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
export function paraTela(d, w, h) { const c = tela(w, h); c.getContext('2d').putImageData(new ImageData(d instanceof Uint8ClampedArray ? d : new Uint8ClampedArray(d), w, h), 0, 0); return c; }
export async function lerBytes(path) { const b = await invoke('studio_ler', { path }); return new Uint8Array(b); }
export const gravarBytes = (path, bytes) => window.__TAURI__.core.invoke('studio_gravar', bytes, { headers: { caminho: encodeURIComponent(path) } });
export async function imagemDe(bytes, mime) { const u = URL.createObjectURL(new Blob([bytes], { type: mime })); try { const i = new Image(); i.src = u; await i.decode(); const c = tela(i.naturalWidth, i.naturalHeight); c.getContext('2d').drawImage(i, 0, 0); return c; } finally { URL.revokeObjectURL(u); } }
export const bytesDe = (c, mime, q) => new Promise((ok, no) => c.toBlob((b) => (b ? b.arrayBuffer().then((a) => ok(new Uint8Array(a))) : no(new Error('Não foi possível gerar a imagem.'))), mime, q));

const lerLista = (k, p) => { try { return JSON.parse(localStorage.getItem('studio-foto-' + k)) || [...p]; } catch { return [...p]; } };
const AMOSTRAS = '#000000 #404040 #808080 #bfbfbf #ffffff #e5262a #f26a1b #f7a51c #fbe122 #a6ce39 #3bb54a #00a99d #27aae1 #1c75bc #2b3990 #662d91 #92278f #ec1c8c #f7adaf #fdd5a6 #fff6a5 #c4df9b #9ad8d5 #8fb8e2 #a796c8 #f49ac1 #7a0c10 #7b3d00 #7a6a00 #1f5f25 #00504b #12365f #3b1458 #5b3a1e #8c6239 #c69c6d'.split(' ');
/** Padrões de fábrica, desenhados aqui: pontos, linhas, xadrez e trama. */
function padroesIniciais() { const P = (id, nome, n, f) => { const d = new Uint8ClampedArray(n * n * 4); for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i += 4) { const v = f(x, y, n) ? 60 : 225; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; } return { id, nome, w: n, h: n, d }; }; return [P('pontos', 'Pontos', 16, (x, y) => Math.hypot(x - 7.5, y - 7.5) < 4), P('linhas', 'Linhas diagonais', 12, (x, y, n) => (x + y) % n < 3), P('xadrez', 'Xadrez', 16, (x, y) => (x < 8) !== (y < 8)), P('trama', 'Trama', 12, (x, y) => x < 2 || y < 2), P('tijolos', 'Tijolos', 32, (x, y) => y % 16 < 2 || (x + (y < 16 ? 0 : 16)) % 32 < 2)]; }

export function criarFoto(root, { path, titulo, aoVazio } = {}) {
  const A = { pref: lerPrefs('foto'), docs: [], i: -1, fg: '#000000', bg: '#ffffff', op: opcoesPadrao(), alvo: 'px', rapida: null, extras: true, ver: { guias: true, sel: true, grade: false, pixel: true, smart: true, contagem: true, notas: true, bordas: false, demarc: true }, encaixar: true, enc: { guides: true, documentBounds: true, layers: true, grid: false }, ultimoFiltro: null, area: null, I, padroes: padroesIniciais(), amostras: lerLista('amostras', AMOSTRAS) };
  D.definirPadroes(A.padroes);
  Object.defineProperties(A, { s: { get: () => A.docs[A.i] }, d: { get: () => A.docs[A.i]?.doc }, v: { get: () => A.docs[A.i]?.vista || novaVista() }, c: { get: () => A.d && D.ativa(A.d) }, host: { get: () => A.casca.no } });
  const erro = (e) => toast(String(e?.message || e), 'error');
  A.cmd = (id) => COMANDOS[id]?.run(A);
  A.erro = erro; A.aviso = (t) => toast(t);

  // ---------- composição em cache
  const ctxComp = () => A.s.comp.getContext('2d');
  A.mudou = (r = null) => {
    const s = A.s; if (!s) return; const d = s.doc; if (s.comp.width !== d.w || s.comp.height !== d.h) { s.comp.width = d.w; s.comp.height = d.h; r = null; }
    if (r) { const q = D.inter({ x: Math.floor(r.x) - 1, y: Math.floor(r.y) - 1, w: Math.ceil(r.w) + 3, h: Math.ceil(r.h) + 3 }, { x: 0, y: 0, w: d.w, h: d.h }); if (!q) return; if (q.w * q.h <= 500000) { s.rets = D.uniao(s.rets, q); palco.pedir(); return; } r = q; }
    const R = r || { x: 0, y: 0, w: d.w, h: d.h }, W = Math.ceil(d.w / B); for (let y = Math.floor(R.y / B); y * B < R.y + R.h; y++) for (let x = Math.floor(R.x / B); x * B < R.x + R.w; x++) s.sujos.add(y * W + x);
    s.grosso = true; palco.pedir();
  };
  function atualizarComp(p) {
    const s = A.s, d = s.doc, g = ctxComp(), t0 = performance.now();
    if (s.rets) { const r = s.rets; s.rets = null; if (r.w * r.h > 900000) { A.mudou(r); } else g.putImageData(new ImageData(D.compor(d, r.x, r.y, r.w, r.h), r.w, r.h), r.x, r.y); }
    if (!s.sujos.size) return;
    const v = p.visivel(), R = D.inter({ x: Math.floor(v.x), y: Math.floor(v.y), w: Math.ceil(v.w) + 1, h: Math.ceil(v.h) + 1 }, { x: 0, y: 0, w: d.w, h: d.h }); if (!R) return;
    const W = Math.ceil(d.w / B), vis = [...s.sujos].filter((k) => D.inter({ x: (k % W) * B, y: Math.floor(k / W) * B, w: B, h: B }, R)); if (!vis.length) return;
    if (s.grosso && vis.length > 6) { const k = Math.max(2, Math.ceil(Math.sqrt((R.w * R.h) / 130000))), w = Math.ceil(R.w / k), h = Math.ceil(R.h / k), c = paraTela(D.compor(d, R.x, R.y, w, h, k), w, h); g.clearRect(R.x, R.y, R.w, R.h); g.imageSmoothingEnabled = true; g.drawImage(c, R.x, R.y, w * k, h * k); s.grosso = false; p.pedir(); return; }
    s.grosso = false;
    for (const k of vis) { s.sujos.delete(k); const x = (k % W) * B, y = Math.floor(k / W) * B, w = Math.min(B, d.w - x), h = Math.min(B, d.h - y); g.putImageData(new ImageData(D.compor(d, x, y, w, h), w, h), x, y); if (performance.now() - t0 > 14) break; }
    if (vis.length) p.pedir();
  }
  let traco = 0, relogio = 0;
  const palcoCfg = {
    tem: () => !!A.s, v: () => A.v, tam: () => ({ w: A.d.w, h: A.d.h }), zoomMudou: () => status(), unidade: () => ({ f: { cm: A.d.res / 2.54, mm: A.d.res / 25.4, pol: A.d.res, pt: A.d.res / 72 }[A.pref.unidade] || 1 }),
    pintar(g, p) {
      if (!A.v.pronta) { p.ajustar(null, 30, 1); }
      atualizarComp(p); const d = A.d, m = p.m(), D2 = p.dpr; g.save(); g.setTransform(D2 * m[0], D2 * m[1], D2 * m[2], D2 * m[3], D2 * m[4], D2 * m[5]);
      if (!A.xadrez) { const n = A.pref.xTam, c = tela(n * 2, n * 2), q = c.getContext('2d'); q.fillStyle = A.pref.xA; q.fillRect(0, 0, n * 2, n * 2); q.fillStyle = A.pref.xB; q.fillRect(0, 0, n, n); q.fillRect(n, n, n, n); A.xadrez = g.createPattern(c, 'repeat'); } const xadrez = A.xadrez;
      if (A.ver.padrao) { const v = p.visivel(), x0 = Math.max(-8, Math.floor(v.x / d.w)), x1 = Math.min(8, Math.floor((v.x + v.w) / d.w)), y0 = Math.max(-8, Math.floor(v.y / d.h)), y1 = Math.min(8, Math.floor((v.y + v.h) / d.h)); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (x || y) g.drawImage(A.s.comp, x * d.w, y * d.h); }
      g.beginPath(); { const pbs = D.pranchetas(d).filter((c) => c.vis); if (pbs.length) for (const c of pbs) { const b = D.retPb(c); g.rect(b.x, b.y, b.w, b.h); } else g.rect(0, 0, d.w, d.h); } g.clip(); /* pranchetas (#176): cinza entre elas */ xadrez.setTransform(new DOMMatrix([1 / A.v.z, 0, 0, 1 / A.v.z, 0, 0])); g.fillStyle = xadrez; g.fillRect(0, 0, d.w, d.h); g.imageSmoothingEnabled = A.v.z < 1.5; g.imageSmoothingQuality = 'high'; g.drawImage(A.s.comp, 0, 0);
      if (A.rapida) { const R = D.inter({ x: Math.floor(p.visivel().x), y: Math.floor(p.visivel().y), w: Math.ceil(p.visivel().w) + 1, h: Math.ceil(p.visivel().h) + 1 }, { x: 0, y: 0, w: d.w, h: d.h }); if (R) { const k = Math.max(1, Math.ceil(Math.sqrt((R.w * R.h) / 600000))), w = Math.ceil(R.w / k), h = Math.ceil(R.h / k), q = A.rapida.ler(R.x, R.y, w, h, k), o = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < q.length; i++) { o[i * 4] = 255; o[i * 4 + 3] = (255 - q[i]) / 2; } g.drawImage(paraTela(o, w, h), R.x, R.y, w * k, h * k); } }
      if (A.extras && A.ver.pixel && A.v.z >= 8) { const r = p.visivel(); g.beginPath(); for (let x = Math.max(0, Math.floor(r.x)); x < Math.min(d.w, r.x + r.w); x++) { g.moveTo(x, 0); g.lineTo(x, d.h); } for (let y = Math.max(0, Math.floor(r.y)); y < Math.min(d.h, r.y + r.h); y++) { g.moveTo(0, y); g.lineTo(d.w, y); } g.strokeStyle = 'rgba(128,128,128,.35)'; g.lineWidth = 1 / A.v.z; g.stroke(); }
      g.restore();
    },
    sobre(g, p) {
      const d = A.d, m = p.m(); if (A.extras) {
        if (A.ver.grade) { const S0 = A.pref.gradeSub; g.save(); g.strokeStyle = A.pref.gradeCor; for (const [st, al] of S0 > 1 && (A.pref.gradeEsp / S0) * A.v.z >= 5 ? [[A.pref.gradeEsp / S0, 0.25], [A.pref.gradeEsp, 0.45]] : [[A.pref.gradeEsp, 0.45]]) { if (st * A.v.z < 3) continue; g.globalAlpha = al; g.beginPath(); for (let x = 0; x <= d.w; x += st) { g.moveTo(...p.paraTela(x, 0, m)); g.lineTo(...p.paraTela(x, d.h, m)); } for (let y = 0; y <= d.h; y += st) { g.moveTo(...p.paraTela(0, y, m)); g.lineTo(...p.paraTela(d.w, y, m)); } g.stroke(); } g.restore(); }
        if (A.ver.guias) { desenharGuias(g, p, d.guias); const gs = (A.guiasSel || []).filter((x) => d.guias.includes(x)); if (gs.length) desenharGuias(g, p, gs, '#1f4fff'); }
        if (A.ver.guiasPb !== false) desenharGuiasPb(g, p, m, d, A.pref.corGuia || p.corGuia);
        desenharPranchetas(g, p, m, d);
        if (A.ver.sel && d.sel && !A.semFormigas) { const k = d.sel.ver; if (A.s.cs !== k) { A.s.cs = k; const q = Math.max(1, Math.ceil(Math.sqrt((d.w * d.h) / 3e6))), l = S.contorno(S.lerSel(d), d.w, d.h, q), P = new Path2D(); for (let i = 0; i < l.length; i += 4) { P.moveTo(l[i], l[i + 1]); P.lineTo(l[i + 2], l[i + 3]); } A.s.cp = P; } const P = new Path2D(); P.addPath(A.s.cp, new DOMMatrix(m)); g.save(); g.lineWidth = 1; g.strokeStyle = '#fff'; g.stroke(P); g.setLineDash([4, 4]); g.lineDashOffset = -traco; g.strokeStyle = '#000'; g.stroke(P); g.restore(); if (!relogio) relogio = setInterval(() => { if (!A.s?.doc.sel || !A.casca.no.isConnected) { clearInterval(relogio); relogio = 0; return; } traco = (traco + 1) % 8; if (A.casca.no.closest('.win.focused') && !document.hidden) p.sobrepor(); }, 110); }
      }
      F.sobrepor(g, p, m); desenharPreviaPincel(A, g, p);
    },
  };

  // ---------- documentos
  A.abrirDoc = (doc, arq = null) => {
    const s = { doc, hist: new D.Historico(doc, arq ? 'Abrir' : 'Novo', A.pref.historico || 50), vista: novaVista(), comp: tela(doc.w, doc.h), sujos: new Set(), path: arq, salvo: 0 };
    s.salvo = s.hist.l[0]; A.docs.push(s); A.i = A.docs.length - 1; A.rapida = null; A.mudou(); trocou(); return s;
  };
  // ---------- Janela › Organizar: documentos lado a lado (janela.js calcula as áreas)
  A.lado = null; let celulasVivas = [];
  const desenharPassivo = (s) => (g, p) => {
    const d = s.doc, m = p.m(), D2 = p.dpr; g.save(); g.setTransform(D2 * m[0], D2 * m[1], D2 * m[2], D2 * m[3], D2 * m[4], D2 * m[5]);
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, d.w, d.h); g.imageSmoothingEnabled = s.vista.z < 1.5 && !A.pixelArte; g.drawImage(s.comp, 0, 0); g.restore();
  };
  function arranjar() {
    for (const c of celulasVivas) c.no.remove();
    celulasVivas = [];
    const P = A.casca.palco, l = A.lado ? celulas(A.lado.modo, A.docs.length) : [];
    if (!l.length) { A.lado = null; principal.querySelectorAll('.fo-nome').forEach((x) => x.remove()); Object.assign(principal.style, { left: '0', top: '0', width: '100%', height: '100%' }); principal.classList.remove('fo-celula'); palco.medir(); palco.pedir(); return; }
    const idx = quais(A.docs.length, l.length, A.i);
    idx.forEach((di, k) => {
      const a = l[k], pos = { left: a.x * 100 + '%', top: a.y * 100 + '%', width: a.w * 100 + '%', height: a.h * 100 + '%' };
      if (di === A.i) { Object.assign(principal.style, pos); principal.classList.add('fo-celula'); return; }
      const s = A.docs[di], no = el('div', { class: 'fo-celula fo-passiva', title: `Clique para editar ${s.doc.nome}`, style: Object.entries(pos).map(([k2, v]) => `${k2}:${v}`).join(';') },
        el('span', { class: 'fo-nome', text: s.doc.nome }));
      // documento que nunca foi mostrado: compõe a imagem inteira uma vez
      if (s.sujos.size || s.rets) { s.comp.getContext('2d').putImageData(new ImageData(D.compor(s.doc, 0, 0, s.doc.w, s.doc.h), s.doc.w, s.doc.h), 0, 0); s.sujos.clear(); s.rets = null; }
      no.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); A.trocarAba(di); });
      P.append(no);
      const p = new Palco(no, { tem: () => true, v: () => s.vista, tam: () => ({ w: s.doc.w, h: s.doc.h }), pintar: desenharPassivo(s), sobre: () => {} });
      if (!s.vista.pronta) { p.ajustar(null, 20, 1); s.vista.pronta = true; }
      p.pedir(); celulasVivas.push({ no, p });
    });
    principal.append(el('span', { class: 'fo-nome', text: A.d?.nome || '' }));
    for (const x of principal.querySelectorAll('.fo-nome')) if (x !== principal.lastChild) x.remove();
    palco.medir(); palco.pedir();
  }
  // variante OpenType ficou pronta: redesenha os textos que a usam (o primeiro desenho saiu com a fonte normal)
  const tiraOt = aoCarregar((a) => {
    let algum = false;
    for (const s of A.docs) for (const c of D.todas(s.doc.camadas)) if (c.txt && apelido(c.txt) === a) { redesenhar(c); algum = true; }
    if (algum && A.s) A.mudou();
  });
  void tiraOt;
  A.organizar = (modo) => { A.lado = modo ? { modo } : null; arranjar(); A.casca.atualizar(); };
  A.corresponder = (campos) => { for (const s of A.docs) if (s !== A.s) for (const k of campos) s.vista[k] = A.v[k]; for (const c of celulasVivas) c.p.pedir(); };
  const trocou = () => { if (A.lado) arranjar(); A.casca.pintarAbas(); vazio.hidden = !!A.s; A.casca.pintarOpcoes(); A.casca.atualizar(); status(); palco.pedir(); titulo?.(A.d?.nome || ''); };
  A.sujo = (s = A.s) => !!s && s.hist.l[s.hist.i] !== s.salvo;
  /** Registra um passo do histórico. */
  A.registrar = (nome) => { A.s.hist.registrar(A.d, nome); refazer(A); A.casca.pintarAbas(); A.casca.atualizar(); };
  A.ir = (i) => { F.cancelar(); const d = A.s.hist.ir(i); if (!d) return; A.s.doc = d; if (A.c?.fundo == null && !A.c) d.ativas = []; A.rapida = null; A.mudou(); A.casca.pintarAbas(); A.casca.atualizar(); A.casca.pintarOpcoes(); };
  A.trocarAba = (i) => { if (i === A.i) return; F.cancelar(); A.i = i; A.rapida = null; trocou(); };
  A.fechar = async (i = A.i) => { const s = A.docs[i]; if (!s) return true; if (A.sujo(s)) { A.trocarAba(i); if (!(await confirmBox(`Fechar “${s.doc.nome}” sem salvar as alterações?`, { ok: 'Fechar sem salvar', danger: true }))) return false; } F.cancelar(); A.docs.splice(i, 1); A.i = Math.min(A.i > i ? A.i - 1 : A.i, A.docs.length - 1); trocou(); return true; };
  A.abrir = async (p) => {
    try { p = p || (await pickFile([{ name: 'Imagens', extensions: ['psd', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'] }])); if (!p) return; const ja = A.docs.findIndex((s) => s.path === p); if (ja >= 0) return A.trocarAba(ja);
      const e = ext(p), b = await lerBytes(p); let d; if (e === 'psd') { d = restaurar(lerPsd(b)); for (const a of (d.avisos || []).slice(0, 3)) toast(a); } else { const c = await imagemDe(b, MIME[e] || 'image/svg+xml'); d = D.novoDoc({ w: 1, h: 1 }); d.w = c.width; d.h = c.height; const px = deTela(c); let op = true; for (let i = 3; i < px.length; i += 4) if (px[i] < 255) { op = false; break; } d.camadas = [D.camada({ nome: op ? 'Plano de Fundo' : 'Camada 1', fundo: op, px: dePixels(c.width, c.height, px) })]; d.ativas = [d.camadas[0].id]; }
      d.nome = base(p); d.path = p; A.abrirDoc(d, p); lembrar(p, 'studio'); const rec = JSON.parse(localStorage.getItem('studio-foto-recentes') || '[]').filter((x) => x !== p); rec.unshift(p); localStorage.setItem('studio-foto-recentes', JSON.stringify(rec.slice(0, A.pref.recentes)));
    } catch (x) { erro(x); }
  };
  A.imagemFinal = (fundo) => { const d = A.d, c = paraTela(D.compor(d), d.w, d.h); if (!fundo) return c; const q = tela(d.w, d.h), g = q.getContext('2d'); g.fillStyle = fundo; g.fillRect(0, 0, d.w, d.h); g.drawImage(c, 0, 0); return q; };
  A.gravarEm = async (p, { qual = 0.92, escala = 1 } = {}) => { const e = ext(p); let b; if (e === 'psd') b = gravarPsd(A.d); else { let c = A.imagemFinal(e === 'jpg' || e === 'jpeg' ? '#ffffff' : null); if (escala !== 1) { const q = tela(Math.round(c.width * escala), Math.round(c.height * escala)), g = q.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, q.width, q.height); c = q; } b = await bytesDe(c, MIME[e] || 'image/png', qual); } await gravarBytes(p, b); return b.length; };
  A.salvar = async (como) => {
    if (A.s.pai && !como) return devolver(A);
    try { const s = A.s; let p = s.path; const simples = A.d.camadas.length === 1 && A.c?.tipo === 'px' && !A.c.mask; if (como || !p || (ext(p) !== 'psd' && !simples) || !['psd', 'png', 'jpg', 'jpeg', 'webp'].includes(ext(p))) { const home = p ? p.replace(/\/[^/]*$/, '/') : ''; p = await pickSave(home + A.d.nome.replace(/\.[a-z0-9]+$/i, '') + '.psd', [{ name: 'Documento em camadas', extensions: ['psd'] }, { name: 'PNG', extensions: ['png'] }, { name: 'JPEG', extensions: ['jpg'] }, { name: 'WebP', extensions: ['webp'] }]); if (!p) return false; if (!ext(p)) p += '.psd'; }
      await A.gravarEm(p); s.path = p; lembrar(p, 'studio'); A.d.nome = base(p); s.salvo = s.hist.l[s.hist.i]; A.casca.pintarAbas(); titulo?.(A.d.nome); toast('Salvo.'); return true;
    } catch (x) { erro(x); return false; }
  };

  // ---------- trabalho pesado fora da interface
  let W = null, seq = 0; const espera = new Map();
  A.processar = (tipo, id, d, w, h, v) => new Promise((ok, no) => {
    if (W === null) { try { W = new Worker(new URL('./trabalho.js', import.meta.url), { type: 'module' }); W.onmessage = ({ data }) => { const p = espera.get(data.n); espera.delete(data.n); data.erro ? p?.no(new Error(data.erro)) : p?.ok(data.d); }; W.onerror = () => { W = false; for (const p of espera.values()) p.local(); espera.clear(); }; } catch { W = false; } }
    const n = ++seq, local = async () => { try { ok((await import('./tarefas.js')).tarefa({ tipo, id, d, w, h, v })); } catch (e) { no(e); } };
    if (!W) return local(); espera.set(n, { ok, no, local }); W.postMessage({ n, tipo, id, d, w, h, v });
  });

  // ---------- cores
  const rodape = el('div', { class: 'es-rodape' }), fgB = el('button', { class: 'fg', title: 'Cor do primeiro plano', onclick: () => A.escolher('fg') }), bgB = el('button', { class: 'bg', title: 'Cor do plano de fundo', onclick: () => A.escolher('bg') });
  A.cor = (q, c) => { A[q] = c; (q === 'fg' ? fgB : bgB).style.setProperty('--c', c); A.casca?.atualizar(); A.aoCor?.(); };
  A.escolher = async (q) => { const c = await seletorCor({ host: A.host, titulo: q === 'fg' ? 'Cor do primeiro plano' : 'Cor do plano de fundo', valor: A[q] }); if (c) A.cor(q, c); };
  const bRap = btnIcone(I.mascara, 'Máscara rápida (Q)', () => COMANDOS['select.editInQuickMaskMode'].on(A) && COMANDOS['select.editInQuickMaskMode'].run(A));
  rodape.append(el('div', { class: 'es-linha', style: 'gap:0' }, btnIcone(I.xadrez, 'Cores padrão (D)', () => { A.cor('fg', '#000000'); A.cor('bg', '#ffffff'); }, { style: 'width:16px;height:16px' }), btnIcone(I.trocar, 'Alternar cores (X)', () => { const f = A.fg; A.cor('fg', A.bg); A.cor('bg', f); }, { style: 'width:16px;height:16px' })), el('div', { class: 'es-fgbg' }, fgB, bgB), bRap);

  ligarAcoes(A, 'foto', (id) => (A.rot = A.rot || new Map(achatar(MENUS).map((i) => [i.id, i.label]))).get(id) || COMANDOS[id]?.nome || id);
  // ---------- casca
  const F = (A.F = criarFerramentas(A));
  const vazio = el('div', { class: 'es-inicio' }, el('div', { class: 'es-vazio' }, icone(I.imagemI), el('span', { text: 'Nenhuma imagem aberta' }), el('div', { class: 'row', style: 'gap:8px' }, el('button', { class: 'btn primary', text: 'Nova imagem', onclick: () => COMANDOS['file.new'].run(A) }), el('button', { class: 'btn', text: 'Abrir…', onclick: () => A.abrir() }))));
  A.casca = criarCasca(root, {
    id: 'foto', menus: MENUS, comandos: COMANDOS, dinamicos: DINAMICOS, atalhos: ATALHOS, grupos: GRUPOS, paineis: criarPaineis(A), layout: LAYOUT, inicial: 'move', rodape,
    opcoes: (t) => (A.s ? F.opcoes(t) : []), aoTrocar: (id, antes) => { F.trocar(id, antes); palco?.sobrepor(); cursor(); },
    duplo: (id) => { if (id === 'zoom') palco.zoom(1); if (id === 'hand') palco.ajustar(); },
    abas: () => A.docs.map((s, i) => ({ nome: s.doc.nome, ativa: i === A.i, sujo: A.sujo(s) })), trocarAba: (i) => A.trocarAba(i), fecharAba: (i) => A.fechar(i),
    redimensionou: () => { palco?.medir(); for (const c of celulasVivas) { c.p.medir(); c.p.pedir(); } }, teclas: (e, campo) => !!A.s && F.tecla(e, campo), soltou: (e) => F.soltou(e), colar: (e) => colar(e), aoDestruir: () => { clearInterval(relogio); if (W) W.terminate(); },
  }, A);
  // o palco interativo mora numa área interna: em Janela › Organizar ela vira a célula do documento ativo
  const principal = el('div', { class: 'fo-principal' }); A.casca.palco.append(principal);
  const palco = (A.palco = new Palco(principal, palcoCfg)); A.casca.palco.append(vazio); ligarRoda(palco);
  const circ = el('div', { class: 'es-cursor', hidden: true }); principal.append(circ);
  const cursor = (A.cursor = () => { const r = A.s && A.pref.cursor === 'tamanho' && F.raio(); A.casca.palco.style.cursor = r ? 'none' : (A.s && F.cursor()) || 'default'; circ.hidden = !r || !palco.mouse; circ.classList.toggle('cruz', A.pref.cruz); if (r && palco.mouse) { const k = Math.max(3, r * 2 * A.v.z); circ.style.width = circ.style.height = k + 'px'; circ.style.transform = `translate(${palco.mouse[0] - k / 2 - 1}px, ${palco.mouse[1] - k / 2 - 1}px)`; } });
  const zi = el('input', { 'aria-label': 'Zoom', onchange: () => { const z = parseFloat(zi.value.replace(',', '.')); if (z) palco.zoom(z / 100); } }), info = el('span');
  A.casca.status.append(zi, info);
  function status() { const d = A.d; zi.value = d ? (A.v.z * 100).toFixed(A.v.z < 0.1 ? 2 : 1).replace(/\.?0+$/, '').replace('.', ',') + '%' : ''; info.textContent = d ? `${d.w} × ${d.h} px (${Math.round(d.res)} ppp)` : ''; cursor(); }

  // ---------- ponteiro
  let arrasto = null; const P = A.casca.palco;
  P.addEventListener('pointerdown', (e) => {
    if (!A.s || e.target.closest('textarea,button,input')) return; const p = palco.ponto(e); if (e.button === 2) return; P.setPointerCapture(e.pointerId);
    if (palco.regua && (p.sx < 18 || p.sy < 18)) { const g = { v: p.sx < 18 && p.sy >= 18, p: 0, nova: true }; A.d.guias.push(g); arrasto = { guia: g }; return; }
    if (A.F.atual() === 'move' && A.extras && A.ver.guias && !A.guiasTrav) { const i = guiaPerto(A.d.guias, palco, p.x, p.y); if (i >= 0) { arrasto = { guia: A.d.guias[i], soma: e.shiftKey }; return; } }
    if (e.button === 1) { arrasto = { mao: [e.clientX, e.clientY] }; return; } if (A.guiasSel?.length) { A.guiasSel = []; palco.pedir(); } arrasto = { f: true }; F.down(p);
  });
  P.addEventListener('pointermove', (e) => {
    if (!A.s) return; const p = palco.ponto(e); palco.mouse = [p.sx, p.sy]; A.mouseDoc = p; cursor(); if (palco.regua) palco.sobrepor();
    if (arrasto?.mao) { palco.rolar(arrasto.mao[0] - e.clientX, arrasto.mao[1] - e.clientY); arrasto.mao = [e.clientX, e.clientY]; return; }
    if (arrasto?.guia) { arrasto.guia.p = Math.round(arrasto.guia.v ? p.x : p.y); palco.sobrepor(); return; }
    if (arrasto) { const l = e.getCoalescedEvents?.() || []; for (const q of l.length ? l : [e]) F.move(palco.ponto(q)); } else F.hover(p); A.casca.painelVisivel('info') && A.casca.atualizar();
  });
  const solta = (e) => { if (!arrasto || !A.s) return; const a = arrasto, p = palco.ponto(e); arrasto = null; if (a.guia) { const g = a.guia, fora = g.v ? p.sx < 18 || p.sx > palco.w : p.sy < 18 || p.sy > palco.h; if (fora) A.d.guias = A.d.guias.filter((x) => x !== g); else if (!g.nova) A.guiasSel = a.soma ? [...new Set([...(A.guiasSel || []).filter((x) => A.d.guias.includes(x)), g])] : [g]; A.registrar(fora ? 'Excluir guia' : g.nova ? 'Nova guia' : 'Arrastar guia'); delete g.nova; palco.pedir(); } else if (a.f) F.up(p); };
  P.addEventListener('pointerup', solta); P.addEventListener('pointercancel', solta); P.addEventListener('pointerleave', () => { palco.mouse = null; circ.hidden = true; });
  P.addEventListener('dblclick', (e) => A.s && F.dbl(palco.ponto(e)));
  // ---------- clique direito no canvas: o menu depende da ferramenta (PhotoCraft, foto-spec §4.18)
  const SELECAO = new Set(['rectMarquee', 'ellipseMarquee', 'singleRowMarquee', 'singleColumnMarquee', 'lasso', 'polygonLasso', 'magneticLasso', 'objectSelection', 'quickSelection', 'magicWand']);
  const PINTURA = new Set(['brush', 'pencil', 'eraser', 'cloneStamp', 'patternStamp', 'historyBrush', 'blur', 'sharpen', 'smudge', 'dodge', 'burn', 'sponge', 'spotHealing', 'healing', 'colorReplacement', 'backgroundEraser', 'mixerBrush']);
  const CTX = {
    comSel: ['select.deselect', 'select.inverse', 'select.modify.feather', 'select.selectAndMask', 'sep', 'select.saveSelection', 'sep', 'layer.new.layerViaCopy', 'layer.new.layerViaCut', 'layer.new.layer', 'sep',
      'edit.freeTransform', 'select.transformSelection', 'edit.transform.distort', 'edit.transform.perspective', 'sep', 'edit.fill', 'edit.stroke', 'edit.contentAwareFill', 'sep', 'filter.lastFilter', 'edit.fade'],
    semSel: ['select.all', 'select.reselect', 'select.colorRange', 'sep', 'select.loadSelection'],
    zoom: ['view.fitOnScreen', 'view.actualPixels', 'view.twoHundredPercent', 'view.printSize', 'sep', 'view.zoomIn', 'view.zoomOut'],
    hand: ['view.fitOnScreen', 'view.actualPixels', 'view.twoHundredPercent', 'view.printSize'],
  };
  const TAM_GOTA = [[1, 'Amostra pontual'], [3, 'Média de 3 × 3'], [5, 'Média de 5 × 5'], [11, 'Média de 11 × 11'], [31, 'Média de 31 × 31'], [51, 'Média de 51 × 51'], [101, 'Média de 101 × 101']];
  const copiar = (t) => navigator.clipboard.writeText(t).then(() => toast('Copiado.'), () => toast('Não foi possível copiar.', true));
  function menuDaTela(p) {
    const ferr = F.atual(), ctx = (l) => menuContexto(l, MENUS, COMANDOS, A, DINAMICOS);
    if (SELECAO.has(ferr)) return ctx(A.d.sel ? CTX.comSel : CTX.semSel);
    if (ferr === 'zoom' || ferr === 'hand') return ctx(CTX[ferr]);
    if (ferr === 'eyedropper') {
      const o = A.op.eyedropper, cor = A.corEm(p);
      return [...TAM_GOTA.map(([n, label]) => ({ label, checked: o.tam === n, action: () => { o.tam = n; A.casca.pintarOpcoes(); } })), 'sep',
        { label: 'Copiar cor como HTML', disabled: !cor, action: () => copiar(`color="${cor}"`) },
        { label: 'Copiar código hexadecimal da cor', disabled: !cor, action: () => copiar(String(cor).replace('#', '')) }];
    }
    if (PINTURA.has(ferr) && A.op[ferr]?.modo !== undefined) {
      const o = A.op[ferr];
      return MODOS.map((x) => (x === 'sep' ? 'sep' : { label: x[1], checked: o.modo === x[0], action: () => { o.modo = x[0]; A.casca.pintarOpcoes(); } }));
    }
    return F.menu(p); // Mover e o resto: as camadas sob o cursor
  }
  P.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!A.s) return; const m = menuDaTela(palco.ponto(e)); if (m?.length) popMenu(e.clientX, e.clientY, m, { onClose: () => A.casca.focar() }); });
  P.addEventListener('dragover', (e) => e.preventDefault());
  P.addEventListener('drop', async (e) => { e.preventDefault(); for (const f of e.dataTransfer.files) if (/^image\//.test(f.type)) try { const c = await imagemDe(new Uint8Array(await f.arrayBuffer()), f.type); A.s ? A.colocar(c, f.name.replace(/\.\w+$/, '')) : novoDe(c, f.name); } catch (x) { erro(x); } });

  // ---------- área de transferência
  const novoDe = (c, nome) => { const d = D.novoDoc({ w: c.width, h: c.height, fundo: 'transparente', nome }); d.camadas[0].px = dePixels(c.width, c.height, deTela(c)); A.abrirDoc(d); };
  A.colocar = (c, nome = 'Camada') => { const v = palco.visivel(), d = A.d, kc = Math.min(1, d.w / c.width, d.h / c.height); if (A.pref.caber && kc < 1) { const q = tela(Math.round(c.width * kc), Math.round(c.height * kc)), g = q.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, q.width, q.height); c = q; } const vx = D.inter(v, { x: 0, y: 0, w: d.w, h: d.h }) || { x: 0, y: 0, w: d.w, h: d.h }, l = d.sel?.limites() || vx; const q = D.camada({ nome, px: dePixels(c.width, c.height, deTela(c)), x: Math.round(l.x + l.w / 2 - c.width / 2), y: Math.round(l.y + l.h / 2 - c.height / 2) }); D.inserir(d, q); d.sel = null; A.mudou(D.caixa(q)); A.registrar('Colar'); return q; };
  async function colar(e) {
    const f = [...(e.clipboardData?.items || [])].find((i) => /^image\//.test(i.type))?.getAsFile(), t = e.clipboardData?.getData('text/plain');
    if (A.area && (!f || t === A.area.marca)) return COMANDOS['edit.paste'].run(A);
    if (f) try { const c = await imagemDe(new Uint8Array(await f.arrayBuffer()), f.type); A.s ? A.colocar(c) : novoDe(c, 'Sem título-1'); } catch (x) { erro(x); }
  }

  aplicarPrefs(A); A.cor('fg', A.fg); A.cor('bg', A.bg); trocou();
  if (path) A.abrir(path); else A.docs.length || aoVazio?.(A);
  instalar5(A);
  return { A, ativar: () => A.casca.ativar(), isDirty: () => A.docs.some((s) => A.sujo(s)), destruir: () => A.casca.destruir(), fecharAba: () => (A.s ? (A.fechar(), true) : false) };
}
export { D, S, Plano, dialogo };
