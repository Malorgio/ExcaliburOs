// Ponte fina para a API global do Tauri (withGlobalTauri = true).
const T = window.__TAURI__;

export const invoke = (cmd, args) => T.core.invoke(cmd, args);
export const listen = (evt, cb) => T.event.listen(evt, cb);
export const fileSrc = (path) => T.core.convertFileSrc(path);
export const pickFile = (filters) => T.dialog.open({ multiple: false, filters });
export const pickSave = (defaultPath, filters) => T.dialog.save({ defaultPath, filters });
