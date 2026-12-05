// Ponte fina para a API global do Tauri (withGlobalTauri = true).
const T = window.__TAURI__;

export const invoke = (cmd, args) => T.core.invoke(cmd, args);
export const listen = (evt, cb) => T.event.listen(evt, cb);
/** URL asset de um caminho JÁ liberado (cache do Excalibur, ou depois de `arquivoSrc`). */
export const fileSrc = (path) => T.core.convertFileSrc(path);
/** Libera um arquivo da home no protocolo asset (passa por files::scoped no Rust) e devolve a URL. Decisão #62. */
export const arquivoSrc = async (path, opts = {}) => T.core.convertFileSrc(await invoke('asset_liberar', { path, pasta: !!opts.pasta }));
export const pickFile = (filters) => T.dialog.open({ multiple: false, filters });
/** Vários arquivos de uma vez (lista de caminhos) e uma pasta. */
export const pickFiles = async (filters) => { const r = await T.dialog.open({ multiple: true, filters }); return r ? [].concat(r) : null; };
export const pickFolder = () => T.dialog.open({ directory: true });
export const pickSave = (defaultPath, filters) => T.dialog.save({ defaultPath, filters });
