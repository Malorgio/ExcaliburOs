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

let libCache = null;
/** Biblioteca do Fonte registrada no documento (uma vez por sessão; `fresh` relê). Nunca lança. */
export async function libraryFonts(fresh = false) {
  if (!libCache || fresh) libCache = loadLibrary().catch(() => []);
  return libCache;
}

const b64 = (buf) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };

/** @font-face com os arquivos embutidos (data:) para as famílias pedidas que estão na biblioteca — para
 *  desenhar SVG como imagem (PNG), onde as fontes do documento não valem. */
export async function embeddedCss(names) {
  const lib = await libraryFonts();
  const want = new Set(names);
  const out = [];
  for (const fam of lib.filter((f) => want.has(f.family))) {
    for (const f of fam.files) {
      const buf = await invoke('font_file', { family: fam.family, file: f.file });
      const d = faceDescriptors(f);
      const fmt = /\.otf$/i.test(f.file) ? 'opentype' : 'truetype';
      out.push(`@font-face{font-family:"${fam.family.replace(/["\\<>]/g, '')}";src:url(data:font/${fmt === 'opentype' ? 'otf' : 'ttf'};base64,${b64(buf)}) format("${fmt}");font-weight:${d.weight};font-style:${d.style}}`);
    }
  }
  return out.join('\n');
}

// ---------------------------------------------------------------- faces do índice (sistema, pastas, biblioteca)

const faceLoaded = new Map(); // id → Promise<string> (nome CSS para usar em font-family)

/**
 * Nome CSS para desenhar uma face. Fontes do sistema usam o nome PostScript (o WebKit encontra pelo nome);
 * as demais são registradas por bytes (FontFace) com um nome próprio "exc-<id>", sem colidir com o sistema.
 */
export function faceFamily(face) {
  if (face.source === 'sistema') return Promise.resolve(`"${face.postscript || face.family}", "${face.family}"`.replace(/[\\<>]/g, ''));
  if (faceLoaded.has(face.id)) return faceLoaded.get(face.id);
  const alias = 'exc-' + face.id;
  const p = invoke('font_face_bytes', { id: face.id })
    .then(async (buf) => {
      const w = face.axes?.find((a) => a.tag === 'wght');
      const ff = new FontFace(alias, buf, { weight: w ? `${Math.round(w.min)} ${Math.round(w.max)}` : String(face.weight), style: face.italic ? 'italic' : 'normal' });
      await ff.load();
      document.fonts.add(ff);
      return `"${alias}"`;
    })
    .catch((e) => { faceLoaded.delete(face.id); throw e; });
  faceLoaded.set(face.id, p);
  return p;
}
