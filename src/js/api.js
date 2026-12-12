// Ponte fina para a API global do Tauri (withGlobalTauri = true).
const T = window.__TAURI__;

export const invoke = (cmd, args, opts) => T.core.invoke(cmd, args, opts); // opts: { headers } com corpo binário
export const listen = (evt, cb) => T.event.listen(evt, cb);
/** URL asset de um caminho JÁ liberado (cache do Excalibur, ou depois de `arquivoSrc`). */
export const fileSrc = (path) => T.core.convertFileSrc(path);
/** Libera um arquivo da home no protocolo asset (passa por files::scoped no Rust) e devolve a URL. Decisão #62. */
export const arquivoSrc = async (path, opts = {}) => T.core.convertFileSrc(await invoke('asset_liberar', { path, pasta: !!opts.pasta }));
/**
 * PDF do cache (pdf_prepare) como `blob:` para o <embed>. Nunca use asset:// para PDF: o visualizador do WebKit pede
 * pedaços e cancela pedidos, e a resposta do wry a um pedido já cancelado derruba o app (ver pdf_bytes em pdf.rs).
 * Quem chama libera com URL.revokeObjectURL quando o PDF sai da tela.
 */
export const pdfBlobSrc = async (path) => URL.createObjectURL(new Blob([await invoke('pdf_bytes', { path })], { type: 'application/pdf' }));
/** URL de áudio/vídeo já liberado (tl_asset ou tl_remux) no protocolo excmidia:// (midia.rs): sem a corrida do
 *  asset:// que derrubava o app ao avançar/voltar. Capas e miniaturas continuam em fileSrc. */
export const midiaSrc = (path) => T.core.convertFileSrc(path, 'excmidia');
export const pickFile = (filters) => T.dialog.open({ multiple: false, filters });
/** Vários arquivos de uma vez (lista de caminhos) e uma pasta. */
export const pickFiles = async (filters) => { const r = await T.dialog.open({ multiple: true, filters }); return r ? [].concat(r) : null; };
export const pickFolder = () => T.dialog.open({ directory: true });
export const pickSave = (defaultPath, filters) => T.dialog.save({ defaultPath, filters });
