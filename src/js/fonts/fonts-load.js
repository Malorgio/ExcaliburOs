// Registra as famílias da biblioteca do Fonte no documento (FontFace com os bytes vindos do Rust).
// Qualquer app pode chamar `ensureFamily("Lora")` ou `loadLibrary()` e usar o nome em `font-family`.
import { invoke } from '../api.js';
import { faceDescriptors } from './fonte-core.js';

const loaded = new Map(); // família → Promise

/** Carrega (uma vez) todos os arquivos de uma família da biblioteca. */
export function ensureFamily(lib) {
  if (loaded.has(lib.family)) return loaded.get(lib.family);
  const p = Promise.all(lib.files.map(async (f) => {
    const buf = await invoke('font_file', { family: lib.family, file: f.file });
    const face = new FontFace(lib.family, buf, faceDescriptors(f));
    await face.load();
    document.fonts.add(face);
  })).catch((e) => { loaded.delete(lib.family); throw e; });
  loaded.set(lib.family, p);
  return p;
}

/** Esquece uma família (depois de remover da biblioteca). */
export function forgetFamily(name) {
  loaded.delete(name);
  for (const f of [...document.fonts]) if (f.family.replace(/"/g, '') === name) document.fonts.delete(f);
}

/** Todas as famílias baixadas, registradas; devolve a lista da biblioteca. */
export async function loadLibrary() {
  const lib = await invoke('font_library');
  await Promise.allSettled(lib.map(ensureFamily));
  return lib;
}
