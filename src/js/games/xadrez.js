// Xadrez do Excalibur (decisões #56 e #230; até 0.1 chamava-se Gambito). Regras, PGN, banco, Stockfish (UCI) e Lichess ficam no Rust (xadrez/);
// a tela só desenha e pede: a partida é "posição inicial + lances" e cada mudança passa por xz_estado.
// Modos, na coluna da esquerda: contra o computador (Stockfish local, níveis 1–20, relógio com incremento), análise (motor com 3 linhas),
// problemas (puzzle diário do Lichess, sob pedido), online (Board API do Lichess, token no Cofre) e partidas salvas/PGN.
// Peças desenhadas aqui (SVG próprio). Sem rede até o usuário pedir algo do Lichess.
import { invoke, listen, pickFile, pickSave } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, fmtDate, encolhivel } from '../util.js';
import { icon } from '../icons.js';
import {
  FEN_INICIAL, lerFen, corDe, material, pares, fmtRelogio, novoRelogio, iniciar, apertar, conferir, restante,
  barraAvaliacao, textoAvaliacao, seta, casaNoPonto, formaPossivel, ehPromocao, tempoMotor, conferirProblema, nomeCasa, nomeNivel,
} from './xadrez-core.js';
import { FORMA } from './xadrez-pecas.js';

const PREFS = 'excalibur.gambito'; // chave de antes do nome novo: quem já jogava mantém as escolhas
const NOMES = { p: 'peão', n: 'cavalo', b: 'bispo', r: 'torre', q: 'dama', k: 'rei' };
const SV = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const IC = {
  ini: SV('<path d="M6 6v12M18 6l-8 6 8 6z"/>'), ant: SV('<path d="M15 6l-6 6 6 6"/>'),
  prox: SV('<path d="M9 6l6 6-6 6"/>'), fim: SV('<path d="M18 6v12M6 6l8 6-8 6z"/>'),
  virar: SV('<path d="M7 4v16M4 7l3-3 3 3M17 20V4M14 17l3 3 3-3"/>'),
  estrela: SV('<path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z"/>'),
  lixo: SV('<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>'),
};
const svgPeca = (p) => `<svg viewBox="0 0 40 40" class="gb-pc ${corDe(p)}" aria-hidden="true">${FORMA[p.toLowerCase()]}</svg>`;
const ico = (k) => { const s = el('span', { class: 'gb-ic', 'aria-hidden': 'true' }); s.innerHTML = IC[k]; return s; }; // SVG estático acima
const prefs = () => { try { return { nivel: 6, minutos: 10, inc: 5, cor: 'w', ...JSON.parse(localStorage.getItem(PREFS) || '{}') }; } catch { return { nivel: 6, minutos: 10, inc: 5, cor: 'w' }; } };
const salvarPrefs = (p) => { try { localStorage.setItem(PREFS, JSON.stringify(p)); } catch { /* ok */ } };
const outra = (c) => (c === 'w' ? 'b' : 'w');

let inst = null;

export async function mount(root, ctx) {
  if (!document.getElementById('gb-css')) document.head.append(el('link', { id: 'gb-css', rel: 'stylesheet', href: 'styles/xadrez.css' }));
  const P = prefs();
  const S = {
    fen0: FEN_INICIAL, lances: [], est: null, ply: 0, orient: 'w', aba: 'jogar',
    jogo: 'livre', // livre | computador | lichess | problema
    sel: -1, premove: null, setas: [], marcas: [], setaMotor: null,
    cpu: { cor: 'b', nivel: P.nivel, pensando: false }, rel: null, fimTempo: null,
    motor: { ligado: false, linhas: [], info: null }, prob: null, li: null, partidaId: null, titulo: '',
    pgnLista: null, seq: 0,
  };
  let vivo = true;
  const box = el('div', { class: 'gb', tabindex: '-1' });
  root.append(box);

  // ------------------------------------------------------------ tabuleiro
  const casasEl = el('div', { class: 'gb-casas' });
  const setasSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  setasSvg.setAttribute('viewBox', '0 0 8 8'); setasSvg.setAttribute('class', 'gb-setas'); setasSvg.setAttribute('aria-hidden', 'true');
  const fantasma = el('div', { class: 'gb-fantasma', hidden: true });
  const promo = el('div', { class: 'gb-promo', hidden: true, role: 'dialog', 'aria-label': 'Promover peão a' });
  const tab = el('div', { class: 'gb-tab', role: 'application', 'aria-label': 'Tabuleiro. Setas ← → navegam pelos lances; F vira o tabuleiro.' }, casasEl, setasSvg, promo);
  const avalBranca = el('div', { class: 'gb-aval-b' });
  const avalTxt = el('span', { class: 'gb-aval-t' });
  const aval = el('div', { class: 'gb-aval', title: 'Avaliação do motor', hidden: true }, avalBranca, avalTxt);
  const jogador = (lado) => {
    const nome = el('span', { class: 'gb-nome' }), mat = el('span', { class: 'gb-mat' }), rel = el('span', { class: 'gb-rel', hidden: true });
    return { nome, mat, rel, el: el('div', { class: 'gb-jog ' + lado }, el('div', { class: 'gb-jog-t' }, nome, mat), rel) };
  };
  const jTopo = jogador('topo'), jBase = jogador('base');
  const area = el('div', { class: 'gb-area' }, aval, tab);
  const esq = el('div', { class: 'gb-esq' }, jTopo.el, area, jBase.el);
  for (let i = 0; i < 64; i++) casasEl.append(el('div', { class: 'gb-c' }));
  document.body.append(fantasma);

  // ------------------------------------------------------------ painel
  const abas = [['jogar', 'Jogar', 'cavalo'], ['analise', 'Analisar', 'lupaGraf'], ['problemas', 'Problemas', 'quebra'], ['online', 'Online', 'globo'], ['partidas', 'Partidas', 'pilha']];
  const abaBtns = abas.map(([id, t, i]) => el('button', { type: 'button', class: 'gb-aba', 'data-aba': id, onclick: () => trocarAba(id) }, icon(i), el('span', { class: 'lado-texto', text: t })));
  const lado = encolhivel(el('nav', { class: 'gb-lado', 'aria-label': 'Modos' }, ...abaBtns), 'xadrez', 'os modos', { icones: true });
  const config = el('div', { class: 'gb-config' });
  const status = el('div', { class: 'gb-status', role: 'status', 'aria-live': 'polite' });
  const linhasMotor = el('div', { class: 'gb-linhas', hidden: true });
  const listaLances = el('div', { class: 'gb-lances', role: 'list', 'aria-label': 'Lances' });
  const digitar = el('input', { class: 'gb-digitar', placeholder: 'Digite um lance (e4, Nf3, O-O)…', 'aria-label': 'Digitar lance', spellcheck: 'false', autocomplete: 'off' });
  const navBtn = (k, rot, f) => { const b = el('button', { class: 'gb-b', 'aria-label': rot, title: rot, onclick: f }); b.append(ico(k)); return b; };
  const nav = el('div', { class: 'gb-nav' },
    navBtn('ini', 'Início (↑)', () => irPara(0)), navBtn('ant', 'Lance anterior (←)', () => irPara(S.ply - 1)),
    navBtn('prox', 'Próximo lance (→)', () => irPara(S.ply + 1)), navBtn('fim', 'Último lance (↓)', () => irPara(Infinity)),
    navBtn('virar', 'Virar tabuleiro (F)', () => { S.orient = outra(S.orient); render(); }));
  const acoes = el('div', { class: 'gb-acoes' });
  const partida = el('section', { class: 'gb-partida', 'aria-label': 'Partida' }, status, linhasMotor, listaLances, nav, digitar, acoes);
  const painel = el('aside', { class: 'gb-painel', 'aria-label': 'Partida e opções' }, config, partida);
  box.append(lado, esq, painel);

  // ------------------------------------------------------------ estado da partida
  const fenAtual = () => S.est?.fens[S.ply] || S.fen0;
  const noFim = () => !S.est || S.ply === S.est.uci.length;
  const vez = () => lerFen(S.est?.fens.at(-1) || S.fen0)?.vez || 'w';
  const minhaCor = () => (S.jogo === 'computador' ? outra(S.cpu.cor) : S.jogo === 'lichess' ? S.li?.minhaCor : S.jogo === 'problema' ? S.prob?.cor : null);
  const ativo = () => !S.est?.fim && !S.fimTempo && !(S.jogo === 'lichess' && !S.li?.ativo) && !(S.jogo === 'problema' && S.prob?.feito);

  async function atualizar({ manterPly = false } = {}) {
    const meu = ++S.seq;
    try {
      const est = await invoke('xz_estado', { fenInicial: S.fen0, lances: S.lances });
      if (!vivo || meu !== S.seq) return;
      S.est = est; S.lances = est.uci.slice();
      if (!manterPly || S.ply > est.uci.length) S.ply = est.uci.length;
    } catch (e) { toast(errMsg(e), true, { app: 'chess' }); }
    render();
    if (S.est?.fim) aoTerminar(S.est.fim.resultado, S.est.fim.texto);
    agendarAnalise();
    tentarPremove();
  }

  function novaPosicao(fen0 = FEN_INICIAL, lances = [], extra = {}) {
    S.fen0 = fen0; S.lances = lances; S.est = null; S.ply = 0; S.sel = -1; S.premove = null; S.setas = []; S.marcas = []; S.setaMotor = null;
    S.fimTempo = null; S.partidaId = extra.partidaId ?? null; S.titulo = extra.titulo || ''; S.salva = false;
    if (S.jogo !== 'computador') { S.rel = null; }
    return atualizar();
  }

  function irPara(n) {
    if (!S.est) return;
    S.ply = Math.max(0, Math.min(S.est.uci.length, n)); S.sel = -1; render(); agendarAnalise();
  }

  // ------------------------------------------------------------ desenho
  function render() {
    if (!vivo) return;
    const f = lerFen(fenAtual());
    if (!f) return;
    const ult = S.ply > 0 ? S.est.uci[S.ply - 1] : S.jogo === 'problema' && S.ply === 0 ? S.prob?.ultimo : null;
    const [uDe, uPara] = ult ? [ult.slice(0, 2), ult.slice(2, 4)] : [];
    const xeque = S.est && S.ply === S.est.uci.length && S.est.xeque;
    const alvos = new Map();
    if (S.sel >= 0 && noFim()) for (const m of S.est?.legais || []) if (m.startsWith(nomeCasa(S.sel))) alvos.set(m.slice(2, 4), true);
    const pm = S.premove ? [nomeCasa(S.premove.de), nomeCasa(S.premove.para)] : [];
    [...casasEl.children].forEach((c, i) => {
      const r = Math.floor(i / 8), col = i % 8;
      const s = S.orient === 'w' ? (7 - r) * 8 + col : r * 8 + (7 - col);
      const nome = nomeCasa(s), p = f.casas[s];
      c.className = 'gb-c ' + ((Math.floor(s / 8) + (s % 8)) % 2 ? 'cl' : 'es');
      if (nome === uDe || nome === uPara) c.classList.add('ult');
      if (s === S.sel) c.classList.add('sel');
      if (alvos.has(nome)) c.classList.add(p ? 'cap' : 'alvo');
      if (pm.includes(nome)) c.classList.add('pre');
      if (S.marcas.includes(s)) c.classList.add('marca');
      if (xeque && p && p.toLowerCase() === 'k' && corDe(p) === f.vez) c.classList.add('xeque');
      c.dataset.s = s;
      c.setAttribute('aria-label', p ? `${nome}: ${NOMES[p.toLowerCase()]} ${corDe(p) === 'w' ? 'branco' : 'preto'}` : nome);
      c.innerHTML = p ? svgPeca(p) : ''; // SVG estático de FORMA; nenhuma entrada externa
      if (col === 0) c.append(el('span', { class: 'gb-coord l', text: nome[1] }));
      if (r === 7) c.append(el('span', { class: 'gb-coord a', text: nome[0] }));
    });
    desenharSetas();
    renderJogadores(f);
    renderLances();
    renderStatus();
    renderAval();
    renderAcoes();
    ctx.win?.setTitle(S.titulo || '');
  }

  function desenharSetas() {
    const ns = 'http://www.w3.org/2000/svg';
    setasSvg.replaceChildren();
    const defs = document.createElementNS(ns, 'defs');
    for (const [id, cls] of [['gb-pt-u', 'u'], ['gb-pt-m', 'm']]) {
      const mk = document.createElementNS(ns, 'marker');
      Object.entries({ id, viewBox: '0 0 10 10', refX: '5', refY: '5', markerWidth: '3', markerHeight: '3', orient: 'auto-start-reverse' }).forEach(([k, v]) => mk.setAttribute(k, v));
      const p = document.createElementNS(ns, 'path'); p.setAttribute('d', 'M0 0L10 5L0 10z'); p.setAttribute('class', 'gb-ponta ' + cls);
      mk.append(p); defs.append(mk);
    }
    setasSvg.append(defs);
    const linha = (de, para, cls) => {
      const g = seta(de, para, S.orient), l = document.createElementNS(ns, 'line');
      Object.entries({ x1: g.x1, y1: g.y1, x2: g.x2, y2: g.y2, class: 'gb-seta ' + cls, 'marker-end': `url(#gb-pt-${cls})` }).forEach(([k, v]) => l.setAttribute(k, v));
      setasSvg.append(l);
    };
    if (S.setaMotor) linha(S.setaMotor.de, S.setaMotor.para, 'm');
    for (const a of S.setas) linha(a.de, a.para, 'u');
  }

  function renderJogadores(f) {
    const m = material(f.casas);
    const nomes = S.jogo === 'computador' ? { [S.cpu.cor]: `Stockfish · nível ${S.cpu.nivel}`, [outra(S.cpu.cor)]: 'Você' }
      : S.jogo === 'lichess' && S.li ? { w: S.li.brancas || 'Brancas', b: S.li.pretas || 'Pretas' }
        : { w: 'Brancas', b: 'Pretas' };
    const lado = (j, cor) => {
      j.nome.textContent = nomes[cor];
      const caps = cor === 'w' ? m.capturadasPorBrancas : m.capturadasPorPretas;
      const dif = (cor === 'w' ? m.brancas - m.pretas : m.pretas - m.brancas);
      j.mat.innerHTML = caps.map((t) => svgPeca(cor === 'w' ? t : t.toUpperCase())).join(''); // SVG estático
      if (dif > 0) j.mat.append(el('span', { class: 'gb-dif', text: '+' + dif }));
      j.el.classList.toggle('vez', !!(S.est && !S.est.fim && vez() === cor && S.jogo !== 'livre'));
      j.rel.hidden = !S.rel;
      if (S.rel) { j.rel.textContent = fmtRelogio(restante(S.rel, cor)); j.rel.classList.toggle('corre', S.rel.desde != null && S.rel.vez === cor); j.rel.classList.toggle('pouco', restante(S.rel, cor) < 20000); }
    };
    lado(jTopo, outra(S.orient)); lado(jBase, S.orient);
  }

  function renderLances() {
    clear(listaLances);
    if (!S.est) return;
    const f0 = lerFen(S.fen0);
    for (const p of pares(S.est.san, f0?.lance || 1, f0?.vez === 'b')) {
      const cel = (x) => x ? el('button', { class: 'gb-l' + (x.ply === S.ply ? ' at' : ''), text: x.san, 'aria-label': `Lance ${p.n}: ${x.san}`, onclick: () => irPara(x.ply) }) : el('span', { class: 'gb-l vazio', text: '…' });
      listaLances.append(el('div', { class: 'gb-par', role: 'listitem' }, el('span', { class: 'gb-n', text: p.n + '.' }), cel(p.w), cel(p.b)));
    }
    listaLances.querySelector('.at')?.scrollIntoView({ block: 'nearest' });
    if (!S.est.san.length) listaLances.append(el('p', { class: 'gb-vazio', text: S.jogo === 'problema' ? 'Encontre o melhor lance.' : 'Nenhum lance ainda.' }));
  }

  function renderStatus() {
    let t = '';
    if (S.fimTempo) t = S.fimTempo;
    else if (S.est?.fim) t = S.est.fim.texto;
    else if (S.jogo === 'lichess' && S.li && !S.li.ativo && S.li.texto) t = S.li.texto;
    else if (S.cpu.pensando) t = 'O computador está pensando…';
    else if (S.jogo === 'problema' && S.prob) t = S.prob.feito ? 'Problema resolvido.' : `${S.prob.cor === 'w' ? 'Brancas' : 'Pretas'} jogam. Encontre o melhor lance.`;
    else if (S.est) t = (vez() === 'w' ? 'Brancas' : 'Pretas') + ' jogam' + (S.est.xeque ? ' — xeque!' : '.');
    if (!noFim()) t += ` (vendo o lance ${S.ply} de ${S.est.uci.length})`;
    if (S.premove) t += ' · Pré-lance marcado (Esc cancela)';
    status.textContent = t;
  }

  function renderAval() {
    const l = S.motor.linhas[0];
    aval.hidden = !(S.motor.ligado && l);
    if (!l) return;
    const pct = barraAvaliacao(l.cp, l.mate);
    avalBranca.style.height = (S.orient === 'w' ? pct : 100 - pct) + '%';
    aval.classList.toggle('virado', S.orient === 'b');
    avalTxt.textContent = textoAvaliacao(l.cp, l.mate);
  }

  // ------------------------------------------------------------ interação no tabuleiro
  let arrasto = null; // { de, x, y, movendo, botao }
  const pontoCasa = (e) => { const r = casasEl.getBoundingClientRect(); return casaNoPonto((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, S.orient); };
  const podeMover = (cor) => !!S.est && !S.cpu.pensando && ativo() && noFim() && cor === minhaCor();

  casasEl.addEventListener('contextmenu', (e) => e.preventDefault());
  casasEl.addEventListener('pointerdown', (e) => {
    const s = pontoCasa(e);
    if (s < 0) return;
    if (e.button === 2) { arrasto = { de: s, botao: 2 }; return; }
    if (e.button !== 0) return;
    if (S.setas.length || S.marcas.length) { S.setas = []; S.marcas = []; desenharSetas(); render(); }
    const f = lerFen(fenAtual());
    const p = f.casas[s];
    if (S.sel >= 0 && S.sel !== s && (!p || corDe(p) !== corDe(f.casas[S.sel]))) { tentar(S.sel, s); return; }
    const cor = corDe(p);
    // livre: move quem tem a vez na posição vista; partida: só as minhas peças (fora da vez = pré-lance)
    const pode = p && (S.jogo === 'livre'
      ? !!S.est && cor === f.vez
      : ativo() && noFim() && cor === minhaCor() && (vez() === cor ? podeMover(cor) : ['computador', 'lichess'].includes(S.jogo)));
    if (!pode) { S.premove = null; S.sel = -1; render(); return; }
    S.sel = s; render();
    arrasto = { de: s, x: e.clientX, y: e.clientY, movendo: false, botao: 0 };
    try { casasEl.setPointerCapture(e.pointerId); } catch { /* ponteiro sintético */ }
  });
  casasEl.addEventListener('pointermove', (e) => {
    if (!arrasto || arrasto.botao !== 0) return;
    if (!arrasto.movendo && Math.hypot(e.clientX - arrasto.x, e.clientY - arrasto.y) > 4) {
      arrasto.movendo = true;
      const tam = casasEl.getBoundingClientRect().width / 8;
      fantasma.innerHTML = svgPeca(lerFen(fenAtual()).casas[arrasto.de]); // SVG estático
      fantasma.style.width = fantasma.style.height = tam + 'px';
      fantasma.hidden = false;
      casasEl.querySelector(`[data-s="${arrasto.de}"] .gb-pc`)?.classList.add('origem');
    }
    if (arrasto.movendo) { const t = parseFloat(fantasma.style.width) / 2; fantasma.style.transform = `translate(${e.clientX - t}px, ${e.clientY - t}px)`; }
  });
  casasEl.addEventListener('pointerup', (e) => {
    const a = arrasto; arrasto = null;
    if (!a) return;
    const s = pontoCasa(e);
    if (a.botao === 2) {
      if (s < 0) return;
      if (s === a.de) { S.marcas = S.marcas.includes(s) ? S.marcas.filter((x) => x !== s) : [...S.marcas, s]; }
      else {
        const i = S.setas.findIndex((x) => x.de === a.de && x.para === s);
        if (i >= 0) S.setas.splice(i, 1); else S.setas.push({ de: a.de, para: s });
      }
      render(); return;
    }
    fantasma.hidden = true;
    if (a.movendo) { if (s >= 0 && s !== a.de) tentar(a.de, s); else render(); }
  });

  async function escolherPromocao(para, cor) {
    return new Promise((res) => {
      clear(promo);
      for (const t of ['q', 'r', 'b', 'n']) {
        const b = el('button', { class: 'gb-promo-b', 'aria-label': NOMES[t], onclick: () => { promo.hidden = true; res(t); } });
        b.innerHTML = svgPeca(cor === 'w' ? t.toUpperCase() : t); // SVG estático
        promo.append(b);
      }
      promo.append(el('button', { class: 'gb-b', text: 'Cancelar', onclick: () => { promo.hidden = true; res(null); } }));
      promo.hidden = false; promo.querySelector('button')?.focus();
    });
  }

  /** Lance do usuário (clique ou arrasto). Fora da vez, vira pré-lance. */
  async function tentar(de, para) {
    S.sel = -1;
    const f = lerFen(fenAtual());
    const p = f.casas[de];
    if (['computador', 'lichess'].includes(S.jogo) && ativo() && corDe(p) === minhaCor() && vez() !== minhaCor()) {
      if (formaPossivel(p, de, para)) S.premove = { de, para };
      render(); return;
    }
    if (!noFim() && S.jogo !== 'livre') { irPara(Infinity); return; }
    const prefixo = nomeCasa(de) + nomeCasa(para);
    const legais = (S.jogo === 'livre' && !noFim() ? await legaisEm(S.ply) : S.est.legais).filter((m) => m.startsWith(prefixo));
    if (!legais.length) { render(); return; }
    let uci = legais[0];
    if (ehPromocao(p, para) && legais.length > 1) {
      const t = await escolherPromocao(para, corDe(p));
      if (!t) { render(); return; }
      uci = prefixo + t;
    }
    jogar(uci);
  }

  async function legaisEm(ply) {
    const e = await invoke('xz_estado', { fenInicial: S.fen0, lances: S.lances.slice(0, ply) }).catch(() => null);
    return e?.legais || [];
  }

  async function jogar(uci) {
    if (S.jogo === 'problema') return lanceProblema(uci);
    if (S.jogo === 'livre') { S.lances = S.lances.slice(0, S.ply); S.lances.push(uci); S.salva = false; return atualizar(); }
    if (S.jogo === 'lichess') {
      S.lances.push(uci); await atualizar();
      try { await invoke('xz_lichess_lance', { jogo: S.li.jogo, lance: uci }); }
      catch (e) { toast(errMsg(e), true, { app: 'chess' }); S.lances.pop(); atualizar(); }
      return;
    }
    // computador
    const cor = vez();
    if (S.rel) { S.rel = S.lances.length === 0 && !S.rel.desde ? apertar(iniciar(S.rel, cor), cor) : apertar(S.rel, cor); if (S.rel.acabou) return bandeira(S.rel.acabou); }
    S.lances.push(uci);
    await atualizar();
    if (!S.est?.fim) vezDoComputador();
  }

  function tentarPremove() {
    if (!S.premove || !S.est || !ativo() || vez() !== minhaCor() || S.cpu.pensando) return;
    const pre = nomeCasa(S.premove.de) + nomeCasa(S.premove.para);
    S.premove = null;
    const m = S.est.legais.find((x) => x === pre || x === pre + 'q');
    if (m) jogar(m); else render();
  }

  // ------------------------------------------------------------ contra o computador
  let motorDisponivel = null;
  async function temMotor() {
    if (motorDisponivel == null) motorDisponivel = (await invoke('xz_motor_info').catch(() => ({ disponivel: false }))).disponivel;
    return motorDisponivel;
  }

  async function novaContraComputador() {
    if (!(await temMotor())) { toast('Stockfish não encontrado. Instale com: brew install stockfish', true, { app: 'chess' }); return; }
    const cor = P.cor === 'aleatorio' ? (Math.random() < 0.5 ? 'w' : 'b') : P.cor;
    S.jogo = 'computador'; S.cpu = { cor: outra(cor), nivel: P.nivel, pensando: false };
    S.orient = cor; S.motor.ligado = false; S.motor.linhas = []; linhasMotor.hidden = true;
    S.rel = P.minutos > 0 ? novoRelogio(P.minutos, P.inc) : null;
    await novaPosicao(FEN_INICIAL, [], { titulo: `Você × Stockfish (nível ${P.nivel})` });
    renderConfig();
    if (S.cpu.cor === 'w') vezDoComputador();
  }

  async function vezDoComputador() {
    if (S.jogo !== 'computador' || !ativo() || vez() !== S.cpu.cor) return;
    const meu = S.seq;
    S.cpu.pensando = true; render();
    try {
      const a = await invoke('xz_motor_analisar', { fen: S.est.fens.at(-1), ms: tempoMotor(S.cpu.nivel), nivel: S.cpu.nivel, multipv: 1 });
      S.cpu.pensando = false;
      if (!vivo || meu !== S.seq || S.jogo !== 'computador' || !a.melhor) { render(); return; }
      const cor = vez();
      if (S.rel) { S.rel = apertar(S.rel.desde ? S.rel : iniciar(S.rel, cor), cor); if (S.rel.acabou) return bandeira(S.rel.acabou); }
      S.lances.push(a.melhor);
      await atualizar();
    } catch (e) { S.cpu.pensando = false; render(); toast(errMsg(e), true, { app: 'chess' }); }
  }

  function bandeira(cor) {
    S.fimTempo = `Tempo esgotado. ${cor === 'w' ? 'As pretas' : 'As brancas'} vencem.`;
    render(); aoTerminar(cor === 'w' ? '0-1' : '1-0', S.fimTempo);
  }

  let relogioT = setInterval(() => {
    if (!S.rel || S.rel.desde == null || S.rel.acabou) return;
    if (S.jogo === 'computador') { const r = conferir(S.rel); if (r.acabou) { S.rel = r; bandeira(r.acabou); return; } }
    const f = lerFen(fenAtual()); if (f) renderJogadores(f);
  }, 200);

  async function abandonar() {
    if (S.jogo === 'lichess' && S.li?.ativo) {
      if (!(await confirmBox('Abandonar a partida no Lichess?', { ok: 'Abandonar' }))) return;
      return invoke('xz_lichess_acao', { jogo: S.li.jogo, acao: 'abandonar' }).catch((e) => toast(errMsg(e), true, { app: 'chess' }));
    }
    if (S.jogo === 'computador' && ativo()) {
      S.fimTempo = 'Você abandonou. ' + (S.cpu.cor === 'w' ? 'As brancas' : 'As pretas') + ' vencem.';
      if (S.rel) S.rel = { ...S.rel, desde: null };
      render(); aoTerminar(S.cpu.cor === 'w' ? '1-0' : '0-1', S.fimTempo);
    }
  }

  /** Fim de partida: para o relógio e guarda a partida (computador e Lichess). */
  async function aoTerminar(resultado) {
    if (S.rel) S.rel = { ...S.rel, desde: null };
    if (S.aba === 'jogar') renderConfig();
    if (S.salva || !['computador', 'lichess'].includes(S.jogo) || !S.lances.length) return;
    S.salva = true;
    await salvar({ resultado, silencioso: true });
  }

  async function salvar({ resultado = '', silencioso = false } = {}) {
    if (!S.est) return;
    const nomes = S.jogo === 'computador' ? { w: S.cpu.cor === 'w' ? 'Stockfish' : 'Você', b: S.cpu.cor === 'b' ? 'Stockfish' : 'Você' } : S.jogo === 'lichess' ? { w: S.li?.brancas || '', b: S.li?.pretas || '' } : { w: '', b: '' };
    const partida = {
      id: S.partidaId, titulo: S.titulo || `Partida de ${new Date().toLocaleDateString('pt-BR')}`, brancas: nomes.w, pretas: nomes.b,
      resultado, fen_inicial: S.fen0, lances: S.lances.join(' '), modo: S.jogo === 'livre' ? 'analise' : S.jogo === 'problema' ? 'livre' : S.jogo,
      origem: S.jogo === 'lichess' && S.li ? `https://lichess.org/${S.li.jogo}` : '',
    };
    try {
      S.partidaId = await invoke('xz_partida_salvar', { partida });
      if (!silencioso) toast('Partida salva em Partidas.', false, { app: 'chess' }); else toast('Partida guardada em Partidas.', false, { app: 'chess' });
      if (S.aba === 'partidas') renderConfig();
    } catch (e) { toast(errMsg(e), true, { app: 'chess' }); }
  }

  // ------------------------------------------------------------ análise
  let analiseT = 0;
  function agendarAnalise() {
    clearTimeout(analiseT);
    if (!S.motor.ligado || !S.est) return;
    analiseT = setTimeout(analisar, 250);
  }
  async function analisar() {
    if (!vivo || !S.motor.ligado || ['computador', 'lichess'].includes(S.jogo) && ativo()) return;
    const fen = fenAtual(), meu = ++S.analiseSeq;
    S.motor.linhas = []; S.setaMotor = null;
    linhasMotor.hidden = false; clear(linhasMotor).append(el('p', { class: 'gb-vazio', text: 'Analisando…' }));
    try {
      const a = await invoke('xz_motor_analisar', { fen, ms: 1200, multipv: 3 });
      if (!vivo || meu !== S.analiseSeq) return;
      S.motor.linhas = a.linhas;
      const m = a.melhor;
      S.setaMotor = m ? { de: (m.charCodeAt(1) - 49) * 8 + (m.charCodeAt(0) - 97), para: (m.charCodeAt(3) - 49) * 8 + (m.charCodeAt(2) - 97) } : null;
      clear(linhasMotor);
      linhasMotor.append(el('div', { class: 'gb-linhas-cab', text: a.motor || 'Stockfish' }));
      for (const l of a.linhas) {
        const e = await invoke('xz_estado', { fenInicial: fen, lances: l.pv.slice(0, 10) }).catch(() => null);
        if (meu !== S.analiseSeq) return;
        linhasMotor.append(el('button', { class: 'gb-linha', title: 'Jogar este lance', onclick: () => { if (l.pv[0]) { S.jogo = 'livre'; jogar(l.pv[0]); } } },
          el('strong', { text: textoAvaliacao(l.cp, l.mate) }), el('span', { text: (e?.san || l.pv).join(' ') })));
      }
      if (!a.linhas.length) linhasMotor.append(el('p', { class: 'gb-vazio', text: 'Sem lances: fim de partida.' }));
      render();
    } catch (e) {
      clear(linhasMotor).append(el('p', { class: 'gb-vazio', text: errMsg(e) }));
      S.motor.ligado = false; renderConfig();
    }
  }
  S.analiseSeq = 0;

  // ------------------------------------------------------------ problemas
  async function abrirProblema(p) {
    S.jogo = 'problema'; S.rel = null; S.motor.ligado = false; linhasMotor.hidden = true;
    const cor = lerFen(p.fen)?.vez || 'w';
    S.prob = { ...p, feitos: [], cor, feito: false };
    S.orient = cor;
    await novaPosicao(p.fen, [], { titulo: `Problema ${p.id}${p.rating ? ' · ' + p.rating : ''}` });
  }
  async function lanceProblema(uci) {
    const pr = S.prob;
    if (!pr || pr.feito) return;
    const teste = await invoke('xz_estado', { fenInicial: S.fen0, lances: [...S.lances, uci] }).catch(() => null);
    const r = conferirProblema(pr.solucao, pr.feitos, uci, teste?.fim?.tipo === 'mate');
    if (!r.ok) { toast('Não é esse lance. Tente de novo.', false, { app: 'chess' }); render(); return; }
    pr.feitos.push(uci); S.lances.push(uci); await atualizar();
    if (r.resposta && !r.fim) {
      setTimeout(async () => { if (!vivo || S.prob !== pr) return; pr.feitos.push(r.resposta); S.lances.push(r.resposta); await atualizar(); }, 450);
    } else if (r.fim) {
      pr.feito = true; render(); toast('Resolvido!', false, { app: 'chess' });
      invoke('xz_problema_resolvido', { id: pr.id }).catch(() => {});
      if (S.aba === 'problemas') renderConfig();
    }
  }
  async function verSolucao() {
    const pr = S.prob; if (!pr) return;
    pr.feito = true;
    S.lances = [...pr.solucao]; await atualizar();
    if (S.aba === 'problemas') renderConfig();
  }

  // ------------------------------------------------------------ Lichess
  const unl = await listen('xadrez-lichess', (e) => onLichess(e.payload));
  async function onLichess(ev) {
    if (!vivo) return;
    if (ev.tipo === 'erro') { if (S.li) S.li.buscando = false; toast(ev.texto, true, { app: 'chess' }); renderConfig(); return; }
    if (ev.tipo === 'inicio') {
      if (S.li) S.li.buscando = false;
      try { await invoke('xz_lichess_seguir', { jogo: ev.jogo }); } catch (e) { toast(errMsg(e), true, { app: 'chess' }); }
      return;
    }
    if (ev.tipo === 'oponente') { toast(ev.texto, false, { app: 'chess' }); return; }
    if (S.li && S.li.jogo && S.li.jogo !== ev.jogo && ev.tipo !== 'partida') return;
    if (ev.tipo === 'partida') {
      S.jogo = 'lichess'; S.motor.ligado = false; linhasMotor.hidden = true;
      S.li = { ...(S.li || {}), jogo: ev.jogo, minhaCor: ev.minha_cor, brancas: ev.brancas, pretas: ev.pretas, ativo: true, buscando: false, texto: '' };
      S.orient = ev.minha_cor || 'w';
      S.fen0 = ev.fen_inicial || FEN_INICIAL; S.partidaId = null; S.salva = false; S.fimTempo = null;
      S.titulo = `${ev.brancas} × ${ev.pretas} (Lichess)`;
    }
    const lances = ev.lances ? ev.lances.split(' ') : [];
    const n = lances.length;
    S.rel = { w: ev.wtime, b: ev.btime, inc: 0, vez: n % 2 === (lerFen(S.fen0)?.vez === 'w' ? 0 : 1) ? 'w' : 'b', desde: n >= 2 && ev.tipo !== 'fim' ? Date.now() : null, acabou: null };
    if (ev.tipo === 'fim') {
      S.li.ativo = false;
      S.li.texto = ev.vencedor ? `${ev.vencedor === 'white' ? 'As brancas' : 'As pretas'} vencem (${ev.status}).` : `Partida encerrada (${ev.status}).`;
    }
    S.lances = lances;
    await atualizar();
    if (ev.tipo === 'fim') aoTerminar(ev.vencedor === 'white' ? '1-0' : ev.vencedor === 'black' ? '0-1' : ['draw', 'stalemate'].includes(ev.status) ? '1/2-1/2' : '');
    if (S.aba === 'online') renderConfig();
  }

  // ------------------------------------------------------------ painel por aba
  function trocarAba(id) {
    S.aba = id; S.montando = false;
    abaBtns.forEach((b) => { const on = b.dataset.aba === id; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    renderConfig();
  }

  const campo = (rot, ctl) => el('label', { class: 'gb-campo' }, el('span', { text: rot }), ctl);
  const sel = (opcoes, valor, onchange) => {
    const s = el('select', { onchange: (e) => onchange(e.target.value) });
    for (const [v, t] of opcoes) s.append(el('option', { value: String(v), text: t, ...(String(v) === String(valor) ? { selected: '' } : {}) }));
    return s;
  };

  /** Escolha única em botões: [valor, rótulo, svg?]. */
  const escolha = (rot, itens, atual, mudar, classe) => {
    const g = el('div', { class: 'gb-esc ' + classe, role: 'radiogroup', 'aria-label': rot });
    const pintar = () => [...g.children].forEach((b) => { const on = b.dataset.v === String(atual()); b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
    for (const [v, t, svg] of itens) {
      const b = el('button', { type: 'button', role: 'radio', 'data-v': v, onclick: () => { mudar(v); pintar(); } });
      if (svg) { const i = el('span', { class: 'gb-esc-i' }); i.innerHTML = svg; b.append(i); } // SVG estático de FORMA
      else if (classe === 'gb-pecas') { const i = el('span', { class: 'gb-esc-i meio' }); i.innerHTML = svgPeca('K') + svgPeca('k'); b.append(i); } // SVG estático
      b.append(el('span', { text: t })); g.append(b);
    }
    g.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); const l = [...g.children], k = (l.indexOf(document.activeElement) + d + l.length) % l.length; l[k].click(); l[k].focus(); });
    pintar(); return g;
  };

  // monta numa caixa nova e só troca no fim: chamadas sobrepostas (cada uma com await) não duplicam conteúdo
  let cfgSeq = 0;
  async function renderConfig() {
    if (!vivo) return;
    const meu = ++cfgSeq;
    // listas (partidas guardadas, conta do Lichess) usam o painel inteiro; numa partida, quem manda são os lances
    painel.classList.toggle('so-opcoes', S.aba === 'partidas' || (S.aba === 'online' && S.jogo !== 'lichess'));
    const alvo = el('div', { class: 'gb-config-in' });
    await preencher(alvo);
    if (vivo && meu === cfgSeq) config.replaceChildren(alvo);
  }
  async function preencher(config) {
    const a = S.aba;
    if (a === 'jogar') {
      const ok = await temMotor();
      // com a partida em curso, as opções saem da frente: sobram o resumo e a porta para começar outra
      if (S.jogo === 'computador' && ativo() && !S.montando) {
        config.append(el('div', { class: 'gb-cab' }, el('div', {}, el('h3', { text: 'Contra o computador' }),
          el('p', { class: 'gb-nota', text: `Nível ${S.cpu.nivel}, ${nomeNivel(S.cpu.nivel).toLowerCase()} · ${P.minutos ? `${P.minutos} min + ${P.inc} s` : 'sem relógio'}` })),
        el('button', { class: 'btn', text: 'Nova…', 'aria-label': 'Nova partida, escolher opções', onclick: () => { S.montando = true; renderConfig(); } })));
        return;
      }
      const nivelT = el('output', { class: 'gb-nivel-t' }), mostrarNivel = () => { nivelT.textContent = `${P.nivel} · ${nomeNivel(P.nivel)}`; };
      const nivel = el('input', { type: 'range', min: '1', max: '20', step: '1', value: String(P.nivel), 'aria-label': 'Nível do computador', oninput: (e) => { P.nivel = +e.target.value; mostrarNivel(); e.target.setAttribute('aria-valuetext', nivelT.textContent); }, onchange: () => salvarPrefs(P) });
      mostrarNivel();
      const pecas = [['w', 'Brancas', 'K'], ['aleatorio', 'Sorteio', null], ['b', 'Pretas', 'k']];
      const tempos = [['0|0', 'Livre'], ['3|2', '3 + 2'], ['5|3', '5 + 3'], ['10|5', '10 + 5'], ['15|10', '15 + 10'], ['30|0', '30']];
      config.append(
        el('h3', { text: 'Contra o computador' }),
        el('div', { class: 'gb-grupo' }, el('div', { class: 'gb-rot' }, el('span', { text: 'Nível' }), nivelT), nivel),
        el('div', { class: 'gb-grupo' }, el('div', { class: 'gb-rot' }, el('span', { text: 'Suas peças' })), escolha('Suas peças', pecas.map(([v, t, p]) => [v, t, p && svgPeca(p)]), () => P.cor, (v) => { P.cor = v; salvarPrefs(P); }, 'gb-pecas')),
        el('div', { class: 'gb-grupo' }, el('div', { class: 'gb-rot' }, el('span', { text: 'Relógio' }), el('span', { text: 'minutos + segundos' })), escolha('Relógio', tempos, () => `${P.minutos}|${P.inc}`, (v) => { const [m, i] = v.split('|').map(Number); P.minutos = m; P.inc = i; salvarPrefs(P); }, 'gb-tempos')),
        el('button', { class: 'btn primary', text: 'Nova partida', disabled: !ok, onclick: () => { S.montando = false; novaContraComputador(); } }),
      );
      if (!ok) config.append(el('p', { class: 'gb-nota', text: 'Para jogar contra o computador, instale o Stockfish: no Terminal, brew install stockfish. Depois reabra o Xadrez.' }));
      config.append(el('button', { class: 'btn ghost', text: 'Tabuleiro livre, para duas pessoas', onclick: () => { S.jogo = 'livre'; S.rel = null; S.orient = 'w'; S.montando = false; novaPosicao(); } }));
    } else if (a === 'analise') {
      const ok = await temMotor();
      const emJogo = ['computador', 'lichess'].includes(S.jogo) && ativo();
      config.append(el('h3', { text: 'Análise' }));
      if (emJogo) config.append(el('p', { class: 'gb-nota', text: 'O motor fica desligado durante uma partida em andamento.' }));
      const chk = el('input', { type: 'checkbox', ...(S.motor.ligado ? { checked: '' } : {}), disabled: !ok || emJogo, onchange: (e) => { S.motor.ligado = e.target.checked; if (S.motor.ligado) { if (S.jogo !== 'livre') S.jogo = 'livre'; agendarAnalise(); } else { linhasMotor.hidden = true; S.motor.linhas = []; S.setaMotor = null; render(); } } });
      config.append(el('label', { class: 'gb-chk' }, chk, el('span', { text: 'Motor (3 melhores linhas)' })));
      if (!ok) config.append(el('p', { class: 'gb-nota', text: 'Para analisar, instale o Stockfish: brew install stockfish' }));
      const fen = el('input', { class: 'gb-fen', value: fenAtual(), 'aria-label': 'FEN da posição', spellcheck: 'false' });
      config.append(campo('FEN', fen), el('div', { class: 'gb-linha-btns' },
        el('button', { class: 'btn', text: 'Carregar FEN', onclick: () => { S.jogo = 'livre'; S.rel = null; novaPosicao(fen.value.trim()); } }),
        el('button', { class: 'btn', text: 'Copiar FEN', onclick: () => navigator.clipboard.writeText(fenAtual()).then(() => toast('FEN copiado.', false, { app: 'chess' })) })));
    } else if (a === 'problemas') {
      config.append(el('h3', { text: 'Problemas' }),
        el('button', { class: 'btn primary', text: 'Problema do dia (Lichess)', onclick: async (e) => {
          e.target.disabled = true;
          try { await abrirProblema(await invoke('xz_lichess_diario')); renderConfig(); } catch (er) { toast(errMsg(er), true, { app: 'chess' }); e.target.disabled = false; }
        } }),
        el('p', { class: 'gb-nota', text: 'Baixa o problema do dia de lichess.org só quando você pede. Os problemas ficam guardados aqui.' }));
      if (S.prob && !S.prob.feito) config.append(el('button', { class: 'btn', text: 'Ver solução', onclick: verSolucao }));
      const lista = await invoke('xz_problemas').catch(() => []);
      if (lista.length) {
        const ul = el('div', { class: 'gb-lista' });
        for (const p of lista) ul.append(el('button', { class: 'gb-item', onclick: () => abrirProblema(p) },
          el('strong', { text: `${p.resolvido ? '✓ ' : ''}${p.id}` }), el('span', { class: 'muted', text: `${p.rating || '—'} · ${p.temas.slice(0, 3).join(', ')}` })));
        config.append(el('h4', { text: 'Guardados' }), ul);
      }
    } else if (a === 'online') {
      config.append(el('h3', { text: 'Lichess' }));
      const conta = await invoke('xz_lichess_conta').catch((e) => ({ erro: errMsg(e) }));
      if (conta.erro) { config.append(el('p', { class: 'gb-nota', text: conta.erro })); return; }
      if (conta.cofre_bloqueado) {
        config.append(el('p', { class: 'gb-nota', text: 'Seu token do Lichess está guardado no Cofre. Desbloqueie o Cofre para jogar online.' }),
          el('button', { class: 'btn', text: 'Abrir o Cofre', onclick: () => ctx.openApp?.('vault') }));
        return;
      }
      if (!conta.conectado) {
        const tk = el('input', { type: 'password', placeholder: 'lip_…', 'aria-label': 'Token pessoal do Lichess', autocomplete: 'off' });
        config.append(
          el('p', { class: 'gb-nota', text: 'Crie um token pessoal em lichess.org › Preferências › Tokens de API, com a permissão “Jogar partidas com a API do tabuleiro” (board:play). Ele fica só no Cofre.' }),
          campo('Token', tk),
          el('button', { class: 'btn primary', text: 'Conectar', onclick: async () => {
            try { const u = await invoke('xz_lichess_entrar', { token: tk.value }); tk.value = ''; toast(`Conectado como ${u}.`, false, { app: 'chess' }); renderConfig(); } catch (e) { toast(errMsg(e), true, { app: 'chess' }); }
          } }));
      } else {
        const li = S.li || {};
        config.append(el('p', { class: 'gb-nota', text: `Conectado${conta.usuario ? ' como ' + conta.usuario : ''}.` }));
        if (S.jogo === 'lichess' && li.ativo) {
          config.append(el('div', { class: 'gb-linha-btns' },
            el('button', { class: 'btn', text: 'Propor empate', onclick: () => invoke('xz_lichess_acao', { jogo: li.jogo, acao: 'empate-sim' }).then(() => toast('Empate proposto.', false, { app: 'chess' })).catch((e) => toast(errMsg(e), true, { app: 'chess' })) }),
            el('button', { class: 'btn danger', text: 'Abandonar', onclick: abandonar })));
        } else if (li.buscando) {
          config.append(el('p', { class: 'gb-nota', text: 'Procurando oponente…' }), el('button', { class: 'btn', text: 'Cancelar busca', onclick: () => { invoke('xz_lichess_cancelar_busca'); S.li.buscando = false; renderConfig(); } }));
        } else {
          const nivel = sel(Array.from({ length: 8 }, (_, i) => [i + 1, `Nível ${i + 1}`]), 3, () => {});
          const tempo = sel([['10|0', '10 + 0'], ['10|5', '10 + 5'], ['15|10', '15 + 10'], ['30|0', '30 + 0']], '10|5', () => {});
          const cor = sel([['random', 'Sorteio'], ['white', 'Brancas'], ['black', 'Pretas']], 'random', () => {});
          const mi = () => tempo.value.split('|').map(Number);
          config.append(campo('Ritmo', tempo),
            el('button', { class: 'btn primary', text: 'Buscar oponente (casual)', onclick: async () => {
              const [m, i] = mi();
              try { S.li = { buscando: true }; await invoke('xz_lichess_buscar', { minutos: m, incremento: i }); renderConfig(); } catch (e) { S.li = null; toast(errMsg(e), true, { app: 'chess' }); renderConfig(); }
            } }),
            el('h4', { text: 'Contra o Stockfish do Lichess' }), campo('Nível', nivel), campo('Suas peças', cor),
            el('button', { class: 'btn', text: 'Desafiar', onclick: async () => {
              const [m, i] = mi();
              try { const id = await invoke('xz_lichess_desafiar_ia', { nivel: +nivel.value, minutos: m, incremento: i, cor: cor.value }); await invoke('xz_lichess_seguir', { jogo: id }); } catch (e) { toast(errMsg(e), true, { app: 'chess' }); }
            } }));
        }
        if (conta.usuario) config.append(el('button', { class: 'btn', text: 'Importar minhas últimas partidas', onclick: async () => {
          try { mostrarPgn(await invoke('xz_lichess_partidas', { usuario: conta.usuario, max: 10 })); } catch (e) { toast(errMsg(e), true, { app: 'chess' }); }
        } }));
        config.append(el('button', { class: 'gb-link', text: 'Desconectar conta', onclick: async () => { await invoke('xz_lichess_sair').catch(() => {}); renderConfig(); } }));
      }
    } else if (a === 'partidas') {
      config.append(el('h3', { text: 'Partidas' }), el('div', { class: 'gb-linha-btns' },
        el('button', { class: 'btn', text: 'Abrir PGN…', onclick: abrirPgn }),
        el('button', { class: 'btn', text: 'Salvar partida', disabled: !S.lances.length, onclick: () => salvar() })));
      const colar = el('textarea', { class: 'gb-colar', rows: '3', placeholder: 'Cole aqui um PGN ou um FEN', 'aria-label': 'Colar PGN ou FEN', spellcheck: 'false' });
      config.append(colar, el('button', { class: 'btn', text: 'Carregar', onclick: async () => {
        const t = colar.value.trim(); if (!t) return;
        if (!t.includes('[') && !/\d\./.test(t) && t.split('/').length === 8) { S.jogo = 'livre'; S.rel = null; await novaPosicao(t); trocarAba('analise'); return; }
        try { mostrarPgn(await invoke('xz_pgn_ler', { texto: t })); } catch (e) { toast(errMsg(e), true, { app: 'chess' }); }
      } }));
      if (S.pgnLista) {
        const l = S.pgnLista;
        const ul = el('div', { class: 'gb-lista' });
        l.forEach((p) => ul.append(el('button', { class: 'gb-item', onclick: () => carregarPgn(p) },
          el('strong', { text: `${tag(p, 'White') || '?'} × ${tag(p, 'Black') || '?'}` }),
          el('span', { class: 'muted', text: `${p.resultado} · ${p.san.length} lances${p.erro ? ' · ' + p.erro : ''}` }))));
        config.append(el('h4', { text: `No PGN (${l.length})` }), ul, el('div', { class: 'gb-linha-btns' },
          el('button', { class: 'btn', text: 'Guardar todas', onclick: async () => {
            let n = 0;
            for (const p of l) { try { await invoke('xz_partida_salvar', { partida: { titulo: tituloPgn(p), brancas: tag(p, 'White'), pretas: tag(p, 'Black'), resultado: p.resultado, fen_inicial: p.fen_inicial || '', lances: p.uci.join(' '), modo: 'importada', origem: tag(p, 'Site') } }); n++; } catch { /* segue */ } }
            toast(`${n} partida(s) guardada(s).`, false, { app: 'chess' }); S.pgnLista = null; renderConfig();
          } }),
          el('button', { class: 'gb-link', text: 'Fechar lista', onclick: () => { S.pgnLista = null; renderConfig(); } })));
      }
      const fav = !!S.soFav;
      const filtro = el('label', { class: 'gb-chk' }, el('input', { type: 'checkbox', ...(fav ? { checked: '' } : {}), onchange: (e) => { S.soFav = e.target.checked; renderConfig(); } }), el('span', { text: 'Só favoritas' }));
      const lista = await invoke('xz_partidas', { soFavoritas: fav }).catch(() => []);
      config.append(el('h4', { text: 'Guardadas' }), filtro);
      if (!lista.length) config.append(el('p', { class: 'gb-vazio', text: fav ? 'Nenhuma favorita.' : 'Nenhuma partida guardada. Partidas contra o computador e no Lichess entram aqui sozinhas.' }));
      const ul = el('div', { class: 'gb-lista' });
      for (const p of lista) {
        const est = el('button', { class: 'gb-b peq' + (p.favorita ? ' on' : ''), 'aria-label': p.favorita ? 'Remover dos favoritos' : 'Favoritar', 'aria-pressed': String(p.favorita), onclick: async () => { await invoke('xz_partida_favoritar', { id: p.id, favorita: !p.favorita }).catch(() => {}); renderConfig(); } });
        est.append(ico('estrela'));
        const lx = el('button', { class: 'gb-b peq', 'aria-label': 'Apagar partida', onclick: async () => { if (await confirmBox(`Apagar “${p.titulo}”?`, { ok: 'Apagar' })) { await invoke('xz_partida_apagar', { id: p.id }).catch(() => {}); renderConfig(); } } });
        lx.append(ico('lixo'));
        ul.append(el('div', { class: 'gb-item-l' }, est,
          el('button', { class: 'gb-item', onclick: () => abrirPartida(p) }, el('strong', { text: p.titulo }), el('span', { class: 'muted', text: `${p.resultado} · ${p.lances ? p.lances.split(' ').length : 0} meios-lances · ${fmtDate(p.atualizada)}` })),
          lx));
      }
      config.append(ul);
    }
  }

  const tag = (p, k) => (p.tags.find(([a]) => a === k) || [])[1] || '';
  const tituloPgn = (p) => [tag(p, 'White'), tag(p, 'Black')].filter(Boolean).join(' × ') || tag(p, 'Event') || 'Partida importada';
  function mostrarPgn(lista) {
    if (!lista.length) { toast('Nenhuma partida encontrada.', false, { app: 'chess' }); return; }
    if (lista.length === 1) { carregarPgn(lista[0]); return; }
    S.pgnLista = lista; trocarAba('partidas');
  }
  async function carregarPgn(p) {
    if (p.erro) toast(p.erro, true, { app: 'chess' });
    S.jogo = 'livre'; S.rel = null; S.orient = 'w';
    await novaPosicao(p.fen_inicial || FEN_INICIAL, p.uci, { titulo: tituloPgn(p) });
    trocarAba('analise');
  }
  async function abrirPartida(p) {
    S.jogo = 'livre'; S.rel = null; S.orient = 'w';
    await novaPosicao(p.fen_inicial, p.lances ? p.lances.split(' ') : [], { partidaId: p.id, titulo: p.titulo });
    S.salva = true; trocarAba('analise');
  }
  async function abrirPgn(caminho) {
    const c = typeof caminho === 'string' ? caminho : await pickFile([{ name: 'PGN', extensions: ['pgn'] }]).catch(() => null);
    if (!c) return;
    try { mostrarPgn(await invoke('xz_pgn_abrir', { caminho: c })); } catch (e) { toast(errMsg(e), true, { app: 'chess' }); }
  }
  async function exportarPgn() {
    if (!S.est) return;
    const c = await pickSave('partida.pgn', [{ name: 'PGN', extensions: ['pgn'] }]).catch(() => null);
    if (!c) return;
    try {
      const texto = await invoke('xz_pgn_gerar', { fenInicial: S.fen0, lances: S.lances, cab: { evento: S.titulo, brancas: '', pretas: '', data: new Date().toISOString().slice(0, 10).replace(/-/g, '.'), resultado: '' } });
      await invoke('xz_pgn_salvar', { caminho: c, texto });
      toast('PGN salvo.', false, { app: 'chess' });
    } catch (e) { toast(errMsg(e), true, { app: 'chess' }); }
  }
  async function copiarPgn() {
    try {
      const texto = await invoke('xz_pgn_gerar', { fenInicial: S.fen0, lances: S.lances, cab: { evento: S.titulo } });
      await navigator.clipboard.writeText(texto); toast('PGN copiado.', false, { app: 'chess' });
    } catch (e) { toast(errMsg(e), true, { app: 'chess' }); }
  }

  function renderAcoes() {
    clear(acoes);
    if (['computador', 'lichess'].includes(S.jogo) && ativo()) acoes.append(el('button', { class: 'btn', text: 'Abandonar', onclick: abandonar }));
    else if (S.est?.uci.length && S.jogo !== 'livre') acoes.append(el('button', { class: 'btn', text: 'Analisar esta partida', onclick: () => { S.jogo = 'livre'; S.rel = null; trocarAba('analise'); render(); } }));
    if (S.jogo === 'livre' && S.ply > 0) acoes.append(el('button', { class: 'gb-link', text: 'Desfazer lance', onclick: () => { S.lances = S.lances.slice(0, S.ply - 1); atualizar(); } }));
  }

  // ------------------------------------------------------------ teclado e digitação
  digitar.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    const t = digitar.value.trim(); if (!t) return;
    const minhaVez = S.jogo === 'livre' || (ativo() && vez() === minhaCor());
    if (!minhaVez || !noFim() && S.jogo !== 'livre') { toast('Não é a sua vez.', false, { app: 'chess' }); return; }
    const base = S.jogo === 'livre' ? S.lances.slice(0, S.ply) : S.lances;
    try {
      const e2 = await invoke('xz_estado', { fenInicial: S.fen0, lances: [...base, t] });
      digitar.value = '';
      jogar(e2.uci.at(-1));
    } catch { toast(`“${t}” não é um lance legal aqui.`, false, { app: 'chess' }); }
  });
  box.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select')) return;
    if (e.key === 'ArrowLeft') { irPara(S.ply - 1); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { irPara(S.ply + 1); e.preventDefault(); }
    else if (e.key === 'ArrowUp' || e.key === 'Home') { irPara(0); e.preventDefault(); }
    else if (e.key === 'ArrowDown' || e.key === 'End') { irPara(Infinity); e.preventDefault(); }
    else if (e.key === 'f' && !e.metaKey) { S.orient = outra(S.orient); render(); }
    else if (e.key === 'Escape') { S.premove = null; S.sel = -1; S.setas = []; S.marcas = []; render(); }
  });

  // tamanho do tabuleiro: maior quadrado que cabe
  const ro = new ResizeObserver(() => requestAnimationFrame(() => {
    const r = esq.getBoundingClientRect();
    const t = Math.max(200, Math.floor(Math.min(r.width - 32, r.height - 2 * 44 - 8) / 8) * 8);
    esq.style.setProperty('--tam', t + 'px');
  }));
  ro.observe(esq);

  // ------------------------------------------------------------ menus da barra superior (um menu próprio)
  ctx.menus = () => [{ label: 'Partida', items: [
    { label: 'Nova partida contra o computador', action: () => { trocarAba('jogar'); novaContraComputador(); } },
    { label: 'Tabuleiro livre', action: () => { S.jogo = 'livre'; S.rel = null; novaPosicao(); } },
    'sep',
    { label: 'Abrir PGN…', kbd: '⌘O', action: () => abrirPgn() },
    { label: 'Salvar PGN…', disabled: !S.lances.length, action: exportarPgn },
    { label: 'Copiar PGN', disabled: !S.lances.length, action: copiarPgn },
    { label: 'Copiar FEN', action: () => navigator.clipboard.writeText(fenAtual()) },
    { label: 'Guardar em Partidas', disabled: !S.lances.length, action: () => salvar() },
    'sep',
    { label: 'Virar tabuleiro', kbd: 'F', action: () => { S.orient = outra(S.orient); render(); } },
    { label: 'Abandonar', disabled: !(['computador', 'lichess'].includes(S.jogo) && ativo()), action: abandonar },
  ] }];

  function parar() {
    vivo = false;
    clearInterval(relogioT); relogioT = 0; clearTimeout(analiseT);
    ro.disconnect(); unl?.(); fantasma.remove();
    if (S.li?.jogo) invoke('xz_lichess_parar', { jogo: S.li.jogo }).catch(() => {});
    if (S.li?.buscando) invoke('xz_lichess_cancelar_busca').catch(() => {});
  }
  inst = { parar, abrirPgn };

  trocarAba('jogar');
  await novaPosicao();
  const c = ctx.payload?.path;
  if (c) abrirPgn(c);
}

export function onOpen(opts) { if (opts?.payload?.path) inst?.abrirPgn(opts.payload.path); }
export function unmount() { inst?.parar(); inst = null; }
