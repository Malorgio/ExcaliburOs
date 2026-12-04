// Conversa com o motor do Escritório (um processo isolado por janela, src-tauri/src/escritorio.rs).
import { invoke } from '../api.js';
import { errMsg } from '../util.js';
import { traduzErro } from './erros.js';

/** qual: planilha | documento | apresentacao. Os pedidos saem na ordem em que foram feitos. */
export async function abrirMotor(qual) {
  const id = await invoke('office_start', { qual });
  let fila = Promise.resolve(), pendentes = 0;
  const entra = (f) => {
    pendentes++;
    const r = fila.then(f).catch((e) => { throw new Error(traduzErro(errMsg(e))); }).finally(() => { pendentes--; });
    fila = r.catch(() => {});
    return r;
  };
  return {
    chamar: (metodo, p = {}) => entra(() => invoke('office_call', { id, metodo, p })),
    importar: (path) => entra(() => invoke('office_import', { id, path })),
    exportar: (metodo, p, path) => entra(() => invoke('office_export', { id, metodo, p, path })),
    imprimir: (metodo, p) => entra(() => invoke('office_print', { id, metodo, p })),
    copiar: (text, html) => invoke('office_copy', { text, html: html || null }),
    ocupado: () => pendentes > 0,
    fechar: () => invoke('office_close', { id }).catch(() => {}),
  };
}
