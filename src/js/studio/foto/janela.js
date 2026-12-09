// Estúdio › Foto › Janela › Organizar (PhotoCraft, foto-spec §2 Janela): documentos lado a lado no palco.
// `celulas` é pura (testada com node --test); os comandos chamam A.organizar / A.corresponder (foto.js).

/** Modos de Organizar: [id do comando, mínimo de documentos, quantos cabem (0 = todos)] */
export const MODOS = {
  tileAllVertically: { min: 2, cabe: 0 },
  tileAllHorizontally: { min: 2, cabe: 0 },
  tile: { min: 2, cabe: 0 },
  twoUpHorizontal: { min: 2, cabe: 2 },
  twoUpVertical: { min: 2, cabe: 2 },
  threeUpHorizontal: { min: 3, cabe: 3 },
  threeUpVertical: { min: 3, cabe: 3 },
  threeUpStacked: { min: 3, cabe: 3 },
  fourUp: { min: 4, cabe: 4 },
  sixUp: { min: 6, cabe: 6 },
};

const grade = (cols, rows, n) => Array.from({ length: n }, (_, i) => ({ x: (i % cols) / cols, y: Math.floor(i / cols) / rows, w: 1 / cols, h: 1 / rows }));

/**
 * Áreas (frações 0–1 do palco) para `n` documentos no modo dado. Devolve [] quando o modo não serve para `n`.
 * Vertical = colunas lado a lado; horizontal = linhas uma sobre a outra (nomes do Photoshop/PhotoCraft).
 */
export function celulas(modo, n) {
  const m = MODOS[modo];
  if (!m || n < m.min) return [];
  switch (modo) {
    case 'tileAllVertically': return grade(n, 1, n);
    case 'tileAllHorizontally': return grade(1, n, n);
    case 'tile': { const c = Math.ceil(Math.sqrt(n)), r = Math.ceil(n / c); return grade(c, r, n); }
    case 'twoUpVertical': return grade(2, 1, 2);
    case 'twoUpHorizontal': return grade(1, 2, 2);
    case 'threeUpVertical': return grade(3, 1, 3);
    case 'threeUpHorizontal': return grade(1, 3, 3);
    case 'threeUpStacked': return [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }];
    case 'fourUp': return grade(2, 2, 4);
    case 'sixUp': return grade(3, 2, 6);
    default: return [];
  }
}

/** Quais documentos (índices) vão nas `k` células: em ordem, e o ativo sempre entra (no lugar do último, se preciso). */
export function quais(n, k, ativo) {
  const l = Array.from({ length: Math.min(n, k) }, (_, i) => i);
  if (ativo >= 0 && !l.includes(ativo)) l[l.length - 1] = ativo;
  return l;
}

const organiza = (modo) => ({ run: (A) => A.organizar(modo), on: (A) => A.docs.length >= MODOS[modo].min, ck: (A) => A.lado?.modo === modo });
const corresponde = (o_que) => ({ run: (A) => A.corresponder(o_que), on: (A) => !!A.lado && A.docs.length > 1 });

export const COMANDOS_JANELA = {
  ...Object.fromEntries(Object.keys(MODOS).map((m) => [`window.arrange.${m}`, organiza(m)])),
  'window.arrange.consolidateAllToTabs': { run: (A) => A.organizar(null), on: (A) => !!A.lado, ck: (A) => !A.lado },
  'window.arrange.matchZoom': corresponde(['z']),
  'window.arrange.matchLocation': corresponde(['x', 'y']),
  'window.arrange.matchRotation': corresponde(['rot']),
  'window.arrange.matchAll': corresponde(['z', 'x', 'y', 'rot']),
};
