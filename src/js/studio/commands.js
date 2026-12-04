// Registro de comandos dos módulos do Estúdio: o item de menu e o atalho chamam o MESMO comando,
// com o mesmo teste de "habilitado". Atalhos na notação do macOS (⌃⌥⇧⌘ + tecla), como nos originais.

const MOD = { '⌃': 'ctrl', '⌥': 'alt', '⇧': 'shift', '⌘': 'meta' };
const NAMED = {
  '⌫': ['Backspace'], '⌦': ['Delete'], '↩': ['Enter'], '⏎': ['Enter'], '⎋': ['Escape'], '⇥': ['Tab'], '␣': ['Space'],
  '←': ['ArrowLeft'], '→': ['ArrowRight'], '↑': ['ArrowUp'], '↓': ['ArrowDown'],
  'Delete': ['Delete', 'Backspace'], 'Backspace': ['Backspace'], 'Enter': ['Enter'], 'Esc': ['Escape'], 'Escape': ['Escape'],
  'Tab': ['Tab'], 'Space': ['Space'], 'Home': ['Home'], 'End': ['End'], 'PageUp': ['PageUp'], 'PageDown': ['PageDown'],
};
const PUNCT = { '[': 'BracketLeft', ']': 'BracketRight', '=': 'Equal', '+': 'Equal', '-': 'Minus', ',': 'Comma', '.': 'Period', '/': 'Slash', ';': 'Semicolon', "'": 'Quote', '\\': 'Backslash', '`': 'Backquote' };

/** "⌥⌘G" → { mods: {alt, meta…}, codes: ['KeyG'] }; null se vazio. */
export function parseKbd(kbd) {
  if (!kbd) return null;
  const mods = { ctrl: false, alt: false, shift: false, meta: false };
  let i = 0;
  while (i < kbd.length && MOD[kbd[i]]) { mods[MOD[kbd[i]]] = true; i++; }
  const key = kbd.slice(i);
  if (!key) return null;
  let codes;
  if (NAMED[key]) codes = NAMED[key].map((k) => (k === 'Space' ? 'Space' : k));
  else if (/^F\d{1,2}$/.test(key)) codes = [key];
  else if (/^[A-Za-z]$/.test(key)) codes = ['Key' + key.toUpperCase()];
  else if (/^\d$/.test(key)) codes = ['Digit' + key, 'Numpad' + key];
  else if (PUNCT[key]) codes = [PUNCT[key]];
  else return null;
  return { mods, codes, any: key === '+' }; // ⌘+ aceita com ou sem Shift (é a tecla =)
}

/** O evento de teclado corresponde ao atalho? Usa `code` (tecla física), então ⌥ não atrapalha. */
const SHIFTADO = { '{': '[', '}': ']', '<': ',', '>': '.', '?': '/', ':': ';', '"': "'", _: '-', '|': '\\', '~': '`', '+': '=' };
export function matches(kbd, e) {
  const k = typeof kbd === 'string' ? parseKbd(kbd) : kbd;
  if (!k) return false;
  const code = e.code || '';
  const keyName = e.key === ' ' ? 'Space' : e.key;
  // pontuação: vale o caractere digitado (no teclado ABNT o "[" não fica na tecla BracketLeft); com ⌥, a tecla física
  const pont = e.altKey ? null : PUNCT[keyName] || PUNCT[SHIFTADO[keyName]];
  if (pont ? !k.codes.includes(pont) : !k.codes.includes(code) && !k.codes.includes(keyName)) return false;
  const m = { ctrl: !!e.ctrlKey, alt: !!e.altKey, shift: !!e.shiftKey, meta: !!e.metaKey };
  for (const name of ['ctrl', 'alt', 'meta']) if (m[name] !== k.mods[name]) return false;
  return k.any ? true : m.shift === k.mods.shift;
}

/** Evento de teclado → "⌥⇧⌘K" (null se for só modificador ou tecla sem nome na notação). */
const NOME = { Backspace: '⌫', Delete: '⌦', Enter: '↩', Tab: '⇥', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', ' ': 'Space' };
export function kbdDe(e) {
  const c = e.code || '', p = e.altKey ? Object.keys(PUNCT).find((k) => PUNCT[k] === c) : PUNCT[e.key] ? e.key : SHIFTADO[e.key];
  const t = /^Key[A-Z]$/.test(c) ? c.slice(3) : /^(Digit|Numpad)\d$/.test(c) ? c.slice(-1) : /^F\d{1,2}$/.test(e.key) ? e.key : NOME[e.key] || p;
  return t ? (e.ctrlKey ? '⌃' : '') + (e.altKey ? '⌥' : '') + (e.shiftKey ? '⇧' : '') + (e.metaKey ? '⌘' : '') + t : null;
}

/**
 * Cria o registro. `defs`: { id: { label, kbd?, run(e), enabled?(), checked?() } }.
 * `item(id)` devolve o item de menu; `handle(e)` executa o comando do atalho (true se tratou).
 */
export function createCommands(defs) {
  const list = Object.entries(defs).map(([id, d]) => ({ id, ...d, parsed: [].concat(d.kbd || []).map(parseKbd).filter(Boolean) }));
  const byId = new Map(list.map((c) => [c.id, c]));
  const isOn = (c) => (c.enabled ? !!c.enabled() : true);
  return {
    get: (id) => byId.get(id),
    run(id, e) { const c = byId.get(id); if (c && isOn(c)) { c.run(e); return true; } return false; },
    item(id, extra = {}) {
      const c = byId.get(id);
      if (!c) throw new Error('comando desconhecido: ' + id);
      return { label: c.label, kbd: [].concat(c.kbd || [])[0], disabled: !isOn(c), checked: c.checked ? !!c.checked() : undefined, action: () => c.run(), ...extra };
    },
    /** Trata o atalho; ignora quando o foco está num campo de texto (exceto atalhos com ⌘). */
    handle(e, { inField = false } = {}) {
      for (const c of list) {
        if (!c.parsed.length || !c.parsed.some((p) => matches(p, e))) continue;
        if (inField && !(e.metaKey || e.ctrlKey)) return false;
        e.preventDefault();
        if (isOn(c)) c.run(e);
        return true;
      }
      return false;
    },
    all: () => list.map(({ id, label, kbd }) => ({ id, label, kbd })),
  };
}
