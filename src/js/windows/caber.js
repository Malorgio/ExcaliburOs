// A janela solta acompanha a tela que diminui (decisão #244). Sem DOM, testado em tests/js/caber.test.mjs.
const dentro = (r, t) => r.l >= 0 && r.t >= 0 && r.l + r.w <= t.w && r.t + r.h <= t.h;

/**
 * Novo retângulo { l, t, w, h } de uma janela que estava inteira em `antes` e não cabe mais em `agora` ({ w, h } livres).
 * Primeiro anda para dentro, só depois encolhe. `null`: não mexer (cabe, ou a pessoa já a deixava passando da borda).
 */
export function caber(r, antes, agora, min = { w: 360, h: 240 }) {
  if (!dentro(r, antes) || dentro(r, agora)) return null;
  const w = Math.max(Math.min(min.w, agora.w), Math.min(r.w, agora.w - 20)), h = Math.max(Math.min(min.h, agora.h), Math.min(r.h, agora.h - 10));
  return { l: Math.max(0, Math.min(r.l, agora.w - w)), t: Math.max(0, Math.min(r.t, agora.h - h)), w, h };
}
