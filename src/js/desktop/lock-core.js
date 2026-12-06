// Funções puras da tela de bloqueio (sem DOM): testadas em tests/js/lock-core.test.mjs.

/** Precisa bloquear? Com senha na conta ativa, ou com mais de uma conta no computador. */
export const precisaBloquear = (conta, contas = []) => !!conta?.has_pin || contas.length > 1;

/** "Mudar usuário" só aparece quando há outra conta para escolher. */
export const podeTrocar = (contas = []) => contas.length > 1;

/** Iniciais do nome ("Ana Lúcia Prado" → "AL"); vazio → "". */
export const iniciaisDe = (nome) => String(nome || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');

/** Hora e data no formato da tela ("10:43", "quarta-feira, 15 de outubro de 2025"). */
export function relogio(d = new Date()) {
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const data = d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return { hora, data: data.charAt(0).toUpperCase() + data.slice(1) };
}

const LETRAS = ['1234567890', 'qwertyuiop', 'asdfghjklç', 'zxcvbnm'];
const SIMBOLOS = ['1234567890', '!@#$%&*()-', '_=+[]{};:/', '.,?\'"<>'];

/** Linhas do teclado virtual. Teclas especiais: ⇧ (maiúsculas), ?123 / ABC (símbolos), ⌫, espaço, ↵. */
export function teclado({ maiuscula = false, simbolos = false } = {}) {
  const base = (simbolos ? SIMBOLOS : LETRAS).map((l) => [...l].map((c) => (maiuscula && !simbolos ? c.toUpperCase() : c)));
  base[3] = [simbolos ? '' : '⇧', ...base[3], '⌫'].filter(Boolean);
  base.push([simbolos ? 'ABC' : '?123', 'espaço', '↵']);
  return base;
}

/** Aplica uma tecla ao texto com seleção [ini, fim). Devolve { valor, cursor, enviar }. */
export function aplicarTecla(valor, tecla, ini = valor.length, fim = ini) {
  if (tecla === '↵') return { valor, cursor: fim, enviar: true };
  if (tecla === '⌫') {
    if (ini !== fim) return { valor: valor.slice(0, ini) + valor.slice(fim), cursor: ini, enviar: false };
    if (ini === 0) return { valor, cursor: 0, enviar: false };
    const antes = [...valor.slice(0, ini)]; antes.pop(); const a = antes.join('');
    return { valor: a + valor.slice(ini), cursor: a.length, enviar: false };
  }
  const t = tecla === 'espaço' ? ' ' : tecla;
  return { valor: valor.slice(0, ini) + t + valor.slice(fim), cursor: ini + t.length, enviar: false };
}
