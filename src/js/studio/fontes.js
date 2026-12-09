// Fontes dos editores: lista de famílias e acesso aos contornos da face usada (para PDF e "Criar contornos").
import { invoke } from '../api.js';
import { Fonte } from './ttf.js';
let indice = null;
const faces = (novo) => (indice = indice || Promise.all([import('../fonts/fonts-load.js').then((m) => m.libraryFonts(novo)).catch(() => []), invoke('font_faces', { refresh: false }).catch(() => [])]).then(([l, f]) => ({ lib: l || [], f: f || [] })));
/** Índice das faces (sistema, pastas, biblioteca) — o mesmo do app Fonte. */
export const indiceFaces = () => faces();
export const PADROES = ['Helvetica Neue', 'Arial', 'Georgia', 'Times New Roman', 'Menlo'];
/** Nomes de família disponíveis no sistema e na biblioteca. */
export const familias = async (novo = false) => { if (novo) indice = null; const { lib, f } = await faces(novo); return [...new Set([...PADROES, ...lib.map((x) => x.family), ...f.map((x) => x.family)])].filter((x) => x && !x.startsWith('.')).sort((a, b) => a.localeCompare(b)); };
const abertas = new Map();
/** Fonte aberta para (família, peso, itálico). Cai numa família próxima; null se nada abrir. */
export async function abrirFonte(familia, peso = 400, it = false) {
  const k = `${familia}|${peso}|${!!it}`; if (abertas.has(k)) return abertas.get(k);
  const p = (async () => {
    const { f } = await faces(), nota = (x) => Math.abs((x.weight || 400) - peso) + (x.italic !== !!it ? 1000 : 0) + (x.width && x.width !== 5 ? 300 * Math.abs(x.width - 5) : 0);
    for (const fam of [familia, 'Helvetica Neue', 'Arial', 'Helvetica']) for (const x of f.filter((q) => q.family === fam).sort((a, b) => nota(a) - nota(b)).slice(0, 2)) { try { const F = new Fonte(new Uint8Array(await invoke('font_face_bytes', { id: x.id })), x.postscript); F.troca = fam !== familia; return F; } catch { /* tenta a próxima */ } }
    return null;
  })(); abertas.set(k, p); return p;
}
