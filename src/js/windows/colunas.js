// Colunas dos apps com largura arrastável (decisão #235): segurar a borda e arrastar muda, dois cliques na borda voltam
// ao tamanho original. Tudo sai desta tabela e de um ouvinte só; o app não precisa de código próprio. A largura vive
// numa variável CSS da janela (`--col-<chave>`), que as folhas leem com o tamanho original de reserva, e fica lembrada
// por app. Pelo teclado: com o foco no botão de encolher, ← e → mudam a coluna da esquerda.
const CHAVE = 'excalibur.colunas';
const PEGA = 4, PASSO = 16;

// [chave, seletor, mínimo, borda que se arrasta]
const TABELA = [
  ['lado', '.st-nav, .ac-lado, .notes > .side, .mail-folders, .ai-side, .ar-side, .ag-side, .bn-side, .lv-lado, .mz-side, .tl-lado, .gf-drawer, .gb-lado, .mu-nav, .cd-side, .fxq-lado, .gm-lado', 130, 'direita'],
  ['lista', '.notes > .side + div, .mail-cols > :nth-child(2), .bn-list, .tm > .tm-rail + *, .rp-left', 200, 'direita'],
  ['paginas', '.pdf-lado, .ap-minis', 140, 'direita'],
  ['navegacao', '.dc-nav', 160, 'direita'],
  ['painel', '.es-dock, .gb-painel, .gf-bag, .pl-lado, .dc-lado, .pdf-painel, .ar-fio, .gm-det', 220, 'esquerda'],
];
const TODAS = TABELA.map((t) => t[1]).join(', ');

/** Largura nova: entre o mínimo e metade do espaço (nunca mais de 560 px), sem passar do que cabe. Pura, com teste. */
export function largura(inicial, dx, { min, borda, total }) {
  const max = Math.max(min, Math.min(560, total * 0.5));
  return Math.round(Math.max(min, Math.min(max, inicial + (borda === 'direita' ? dx : -dx))));
}

/** Só números razoáveis entram na página: o armazenamento pode ter sido editado. Pura, com teste. */
export function lerLarguras(json) {
  let v; try { v = JSON.parse(json || '{}'); } catch { v = {}; }
  const out = {};
  for (const [app, cols] of Object.entries(v && typeof v === 'object' ? v : {})) {
    for (const [k] of TABELA) if (Number.isFinite(cols?.[k]) && cols[k] >= 100 && cols[k] <= 560) (out[app] ||= {})[k] = cols[k];
  }
  return out;
}
const ler = () => { try { return lerLarguras(localStorage.getItem(CHAVE)); } catch { return {}; } };
const guardar = (app, k, px) => {
  const v = ler(); v[app] ||= {};
  if (px == null) delete v[app][k]; else v[app][k] = px;
  try { localStorage.setItem(CHAVE, JSON.stringify(v)); } catch { /* sem armazenamento */ }
};

let ligado = false, alvo = null, arrasto = null, ultimo = { t: 0, col: null };

function achar(e) {
  const win = e.target.closest?.('.win');
  if (!win) return null;
  for (const col of win.querySelectorAll(TODAS)) {
    if (col.classList.contains('lado-encolhido')) continue;
    const r = col.getBoundingClientRect();
    if (!r.width || e.clientY < r.top || e.clientY > r.bottom) continue;
    const def = TABELA.find((t) => col.matches(t[1])), x = def[3] === 'direita' ? r.right : r.left;
    if (Math.abs(e.clientX - x) <= PEGA) return { win, col, k: def[0], min: def[2], borda: def[3] };
  }
  return null;
}
function marcar(a) {
  if (a?.col === alvo?.col) return;
  alvo?.col.classList.remove('col-borda', 'col-borda-esq');
  alvo = a;
  document.documentElement.classList.toggle('col-cursor', !!a);
  a?.col.classList.add('col-borda'); if (a?.borda === 'esquerda') a.col.classList.add('col-borda-esq');
}
/** Largura que a variável representa: a da trilha, numa grade; a do `width`, nas outras. */
const medida = (col) => (getComputedStyle(col.parentElement).display === 'grid' ? col.getBoundingClientRect().width : parseFloat(getComputedStyle(col).width));
const por = (a, px) => { if (px == null) a.win.style.removeProperty(`--col-${a.k}`); else a.win.style.setProperty(`--col-${a.k}`, `${px}px`); };

function baixar(e) {
  if (e.button !== 0) return;
  const a = achar(e);
  if (!a) return;
  e.preventDefault(); e.stopPropagation();
  marcar(a);
  if (e.timeStamp - ultimo.t < 400 && ultimo.col === a.k) { por(a, null); guardar(a.win.dataset.app, a.k, null); ultimo = { t: 0, col: null }; return; }
  ultimo = { t: e.timeStamp, col: a.k };
  arrasto = { ...a, x: e.clientX, w: medida(a.col), total: a.col.parentElement.clientWidth, px: null };
  document.documentElement.classList.add('col-arrasta'); // iframes não engolem o ponteiro e o texto não é selecionado
}
function mover(e) {
  if (!arrasto) { if (!e.buttons) marcar(achar(e)); return; }
  const dx = e.clientX - arrasto.x;
  if (arrasto.px == null && Math.abs(dx) < 2) return;
  arrasto.px = largura(arrasto.w, dx, arrasto);
  por(arrasto, arrasto.px);
}
function soltar() {
  if (!arrasto) return;
  const a = arrasto; arrasto = null;
  document.documentElement.classList.remove('col-arrasta');
  if (a.px != null) {
    guardar(a.win.dataset.app, a.k, a.px); ultimo = { t: 0, col: null };
    // o clique que nasce ao soltar cairia no item debaixo do ponteiro
    const engole = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    addEventListener('click', engole, { capture: true, once: true }); setTimeout(() => removeEventListener('click', engole, true), 0);
  }
}
function tecla(e) {
  if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.metaKey || e.ctrlKey || e.altKey || !e.target.classList?.contains('lado-encolher')) return;
  const col = e.target.closest(TABELA[0][1]), win = col?.closest('.win');
  if (!win || col.classList.contains('lado-encolhido')) return;
  e.preventDefault(); e.stopPropagation();
  const a = { win, col, k: 'lado' }, px = largura(medida(col), e.key === 'ArrowRight' ? PASSO : -PASSO, { min: TABELA[0][2], borda: 'direita', total: col.parentElement.clientWidth });
  por(a, px); guardar(win.dataset.app, 'lado', px);
}

/** Chamado pelo gerenciador ao criar a janela: aplica as larguras lembradas antes de o app montar. */
export function preparar(node, app) {
  for (const [k, px] of Object.entries(ler()[app] || {})) node.style.setProperty(`--col-${k}`, `${px}px`);
  if (ligado) return;
  ligado = true;
  addEventListener('pointerdown', baixar, true);
  addEventListener('pointermove', mover, { passive: true });
  addEventListener('pointerup', soltar, true); addEventListener('pointercancel', soltar, true);
  addEventListener('keydown', tecla, true);
}
