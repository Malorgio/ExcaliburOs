// Elo › Espelho — funções puras (testadas em tests/js/elo-espelho-core.test.mjs).

/** Ponto na imagem mostrada → pixel do celular. `caixa` = getBoundingClientRect da imagem; `nat` = tamanho real. */
export function paraCelular(cx, cy, caixa, nat) {
  if (!caixa.width || !caixa.height || !nat.w || !nat.h) return null;
  const x = Math.round(((cx - caixa.left) / caixa.width) * nat.w), y = Math.round(((cy - caixa.top) / caixa.height) * nat.h);
  if (x < 0 || y < 0 || x > nat.w || y > nat.h) return null;
  return { x, y };
}

/** Do apertar ao soltar: toque, toque longo ou arrasto (o arrasto guarda a duração, para rolar com a mesma força).
 * `limiar`: quanto o ponteiro pode tremer, em pixels do celular (8 px da tela convertidos pela escala da imagem). */
export function gesto(a, b, ms, limiar = 12) {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  if (d < limiar) return ms >= 500 ? { tipo: 'longo', x: a.x, y: a.y, ms: Math.min(ms, 3000) } : { tipo: 'toque', x: a.x, y: a.y };
  return { tipo: 'arrasto', x: a.x, y: a.y, x2: b.x, y2: b.y, ms: Math.max(80, Math.min(ms, 1500)) };
}

/** Rodinha do mouse → arrasto vertical no meio da tela (rolar para baixo = dedo sobe). */
export function rolagem(delta, nat) {
  const meio = { x: Math.round(nat.w / 2), y: Math.round(nat.h / 2) };
  const passo = Math.max(-nat.h * 0.4, Math.min(nat.h * 0.4, -delta * 2));
  return { x: meio.x, y: meio.y, x2: meio.x, y2: Math.round(meio.y + passo), ms: 220 };
}

const TECLAS = { Backspace: 'apagar', Enter: 'enter', Escape: 'voltar', Tab: 'tab', ArrowLeft: 'esquerda', ArrowRight: 'direita', ArrowUp: 'cima', ArrowDown: 'baixo' };

/** Tecla do Mac → { tecla } (tecla do Android), { texto } (caractere para digitar) ou null (deixa passar). */
export function teclaDoMac(e) {
  if (e.metaKey || e.ctrlKey || e.altKey) return null;
  if (TECLAS[e.key]) return { tecla: TECLAS[e.key] };
  if (e.key.length === 1) return { texto: e.key };
  return null;
}

/** Caminho → migalhas a partir de /sdcard. */
export function migalhas(caminho) {
  const raiz = '/sdcard';
  const resto = caminho.startsWith(raiz) ? caminho.slice(raiz.length) : '';
  const v = [{ nome: 'Armazenamento interno', caminho: raiz }];
  let atual = raiz;
  for (const p of resto.split('/').filter(Boolean)) { atual += '/' + p; v.push({ nome: p, caminho: atual }); }
  return v;
}

export function tamanho(b) {
  if (b < 1024) return `${b} B`;
  const u = ['KB', 'MB', 'GB', 'TB'];
  let v = b / 1024, i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v < 10 ? v.toFixed(1).replace('.', ',') : Math.round(v)} ${u[i]}`;
}

/** Filtra os apps pela busca (sem acento, sem caixa) e, se pedido, esconde os de sistema. */
export function filtrarApps(apps, busca, sistema) {
  const n = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const q = n(busca.trim());
  return apps.filter((a) => (sistema || !a.sistema) && (!q || n(a.nome).includes(q) || a.pacote.includes(q)));
}

/** Nome de cada aparelho na lista: modelo e ligação; se dois ficarem iguais, o fim da série desempata. */
export function rotulosAparelhos(aps) {
  const base = aps.map((a) => `${a.modelo || 'Android'} · ${a.wifi ? 'Wi‑Fi' : 'cabo'}`);
  return base.map((r, i) => (base.indexOf(r) === base.lastIndexOf(r) ? r : `${r} (${aps[i].wifi ? aps[i].serie.replace(/\._adb-tls.*$/, '') : '…' + aps[i].serie.slice(-4)})`));
}

/** O que a interface deixa mandar para a lixeira (o Rust confere de novo): tudo, menos a pasta Android da raiz. */
export const podeApagar = (pasta, nome) => !(pasta === '/sdcard' && nome.toLowerCase() === 'android');
