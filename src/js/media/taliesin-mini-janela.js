// A janelinha do miniplayer (decisão #256). Roda sozinha numa janela sempre à frente: recebe o estado do Rust por
// `window.pintar` e devolve cliques por `tl_mini_acao`. Não toca nada e não conhece caminhos nem a biblioteca.
const raiz = document.querySelector('.mp');
const agir = (acao, valor = null) => window.__TAURI__.core.invoke('tl_mini_acao', { acao, valor }).catch(() => {});
const D = { // SVG estático
  ant: '<path class="cheio" d="M18.5 6v12L10 12z"/><path d="M6.5 6v12"/>', prox: '<path class="cheio" d="M5.5 6v12L14 12z"/><path d="M17.5 6v12"/>',
  play: '<path class="cheio" d="M8 5.5v13L18.5 12z"/>', pause: '<path d="M9 6v12M15 6v12" stroke-width="3"/>',
  nota: '<path d="M9 17.5V6l9-2v11.5"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="15.5" cy="15.5" r="2.5"/>', x: '<path d="M7 7l10 10M17 7L7 17"/>', abrir: '<path d="M14 5h5v5M19 5l-6.5 6.5M10 19H5v-5M5 19l6.5-6.5"/>',
};
const ico = (k) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = D[k]; return s; };
const no = (tag, cls, ...f) => { const n = document.createElement(tag); n.className = cls; n.append(...f); return n; };
const botao = (cls, rotulo, i, fn) => { const b = no('button', cls, ico(i)); b.type = 'button'; b.title = rotulo; b.setAttribute('aria-label', rotulo); b.addEventListener('click', fn); return b; };

const capa = no('button', 'mp-capa'), nome = no('strong', ''), sub = no('span', '');
capa.type = 'button'; capa.title = 'Voltar ao Taliesin'; capa.setAttribute('aria-label', 'Voltar ao Taliesin'); capa.addEventListener('click', () => agir('expandir'));
const ant = botao('mp-b', 'Anterior', 'ant', () => agir('anterior')), play = botao('mp-b ac', 'Reproduzir', 'play', () => agir('alternar')), prox = botao('mp-b', 'Próximo', 'prox', () => agir('proximo'));
const pos = no('div', 'mp-pos', document.createElement('i'));
raiz.append(capa, no('div', 'mp-tx', nome, sub), no('div', 'mp-acoes', ant, play, prox), botao('mp-x', 'Fechar o miniplayer (a música continua)', 'x', () => agir('fechar')), pos);

pos.addEventListener('click', (e) => { agir('posicao', e.clientX / innerWidth); });
// a placa inteira arrasta a janela, menos os botões e a linha do tempo
raiz.addEventListener('pointerdown', (e) => { if (e.button === 0 && !e.target.closest('button, .mp-pos')) agir('arrastar'); });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('keydown', (e) => { if (e.key === ' ' && !e.target.closest('button')) { e.preventDefault(); agir('alternar'); } });

let capaAtual = null;
window.pintar = (s) => {
  const r = document.documentElement;
  r.dataset.theme = s.tema === 'light' ? 'light' : 'dark';
  for (const [k, v] of Object.entries(s.cores || {})) r.style.setProperty(k, v);
  nome.textContent = s.titulo || 'Nada tocando'; sub.textContent = s.sub || ''; sub.hidden = !s.sub;
  if (s.capa !== capaAtual) {
    capaAtual = s.capa;
    const img = s.capa ? new Image() : null;
    if (img) { img.alt = ''; img.src = s.capa; img.onerror = () => img.replaceWith(ico('nota')); }
    const v = no('span', 'mp-abrir', ico('abrir'));
    capa.replaceChildren(img || ico('nota'), v);
  }
  play.replaceChildren(ico(s.pausado ? 'play' : 'pause'));
  const rot = s.pausado ? 'Reproduzir' : 'Pausar'; play.title = rot; play.setAttribute('aria-label', rot);
  ant.disabled = prox.disabled = !s.varios;
  pos.firstChild.style.width = s.dur ? `${Math.min(100, (s.t / s.dur) * 100)}%` : '0';
};
agir('pronto');
