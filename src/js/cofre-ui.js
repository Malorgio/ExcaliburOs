// Abrir o Cofre de dentro de qualquer app, sem trocar de janela (decisão #217): quem precisa de uma senha guardada pede
// a senha mestra ali mesmo e segue de onde parou. A senha mestra vai direto ao Rust e não fica em nenhuma variável viva.
import { invoke } from './api.js';
import { ask, confirmBox, errMsg } from './util.js';
import * as wm from './windows/wm.js';

export const bloqueado = (e) => errMsg(e) === 'Cofre bloqueado';

/** true quando o Cofre está aberto (já estava ou a pessoa abriu agora). `para`: o motivo, numa frase. */
export async function destravarCofre(para) {
  const st = await invoke('bainha_status');
  if (st.aberta) return true;
  if (!st.existe || st.pedeSecretKey) {
    const texto = st.existe ? 'Este computador ainda não tem a Secret Key da sua conta.' : 'É nele que o Excalibur guarda suas senhas, cifradas neste computador. Você cria uma vez.';
    if (await confirmBox(st.existe ? 'Abra o Cofre para continuar' : 'Crie seu Cofre para continuar', { ok: 'Abrir o Cofre', danger: false, texto })) wm.open('vault');
    return false;
  }
  let texto = para;
  for (;;) {
    const m = await ask('Desbloquear o Cofre', { type: 'password', ok: 'Desbloquear', texto });
    if (m == null) return false;
    if (!m) { texto = 'Digite a senha mestra do Cofre.'; continue; }
    try { await invoke('bainha_desbloquear', { mestra: m.normalize('NFKC'), secretKey: null }); return true; } catch (e) { texto = errMsg(e); }
  }
}

/** invoke que, com o Cofre fechado, pede a senha mestra e tenta mais uma vez. */
export async function comCofre(para, cmd, args) {
  try { return await invoke(cmd, args); } catch (e) {
    if (!bloqueado(e) || !(await destravarCofre(para))) throw e;
    return invoke(cmd, args);
  }
}
