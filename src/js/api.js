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
// Abrir é pelo Acervo, dentro do Excalibur (decisão #226); só o "Salvar como" continua no painel do sistema, aberto pelo
// Rust: o arquivo escolhido ali fica liberado mesmo fora das pastas compartilhadas (decisão #238).
const noAcervo = async (cfg) => (await import('./files/escolher.js')).escolherNoAcervo(cfg);
export const pickFile = (filtros, titulo) => noAcervo({ filtros, titulo });
/** Vários arquivos de uma vez (lista de caminhos) e uma pasta. */
export const pickFiles = (filtros, titulo) => noAcervo({ filtros, titulo, varios: true });
export const pickFolder = (titulo) => noAcervo({ pasta: true, titulo });
export const pickSave = (sugestao, filtros, titulo) => invoke('acesso_salvar', { sugestao, filtros, titulo });
