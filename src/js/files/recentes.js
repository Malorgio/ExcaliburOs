// Histórico dos arquivos abertos pelos apps (decisão #226): só o caminho, o app e a hora, neste computador. Quem abre ou
// salva um arquivo chama `lembrar`; Estúdio, Escritório, Albion e o seletor do Acervo leem daqui.
export const CHAVE = 'exc.recentes';
const ANTIGA = 'exc.recentFiles'; // lista de caminhos de antes da #226
export const MAXIMO = 80;

/** Lista com o arquivo no começo, sem repetir e no limite. Sem `app`, mantém o que já se sabia do arquivo. */
export function juntar(lista, path, app, quando) {
  const antes = lista.find((x) => x.p === path);
  return [{ p: path, a: app || antes?.a || null, t: quando }, ...lista.filter((x) => x.p !== path)].slice(0, MAXIMO);
}
/** Só os do app (`app`) e/ou das extensões dadas, no máximo `n`. */
export function escolher(lista, { app = null, exts = null, n = MAXIMO } = {}) {
  const e = exts?.length ? new Set(exts.map((x) => x.toLowerCase())) : null;
  return lista.filter((x) => (!app || x.a === app) && (!e || e.has(extDe(x.p)))).slice(0, n);
}
export const extDe = (p) => { const n = p.split('/').pop(), i = n.lastIndexOf('.'); return i > 0 ? n.slice(i + 1).toLowerCase() : ''; };
/** “Hoje, 14:05”, “Ontem, 09:10”, “3 de dez.”; com o ano quando não é este. */
export function quando(t, agora = Date.now()) {
  const d = new Date(t), h = new Date(agora), dia = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dif = Math.round((dia(h) - dia(d)) / 864e5), hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (dif === 0) return `Hoje, ${hora}`;
  if (dif === 1) return `Ontem, ${hora}`;
  return d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', ...(d.getFullYear() === h.getFullYear() ? {} : { year: 'numeric' }) });
}

function ler() {
  try {
    const l = JSON.parse(localStorage.getItem(CHAVE) || 'null');
    if (Array.isArray(l)) return l.filter((x) => typeof x?.p === 'string');
    return JSON.parse(localStorage.getItem(ANTIGA) || '[]').filter((p) => typeof p === 'string').map((p) => ({ p, a: null, t: 0 }));
  } catch { return []; }
}
function gravar(l) {
  try { localStorage.setItem(CHAVE, JSON.stringify(l)); localStorage.removeItem(ANTIGA); } catch { /* sem armazenamento */ }
  document.dispatchEvent(new CustomEvent('exc-recentes'));
}
export const recentes = (filtro) => escolher(ler(), filtro);
export function lembrar(path, app = null) { if (typeof path === 'string' && path) gravar(juntar(ler(), path, app, Date.now())); }
export const esquecer = (...paths) => gravar(ler().filter((x) => !paths.includes(x.p)));
