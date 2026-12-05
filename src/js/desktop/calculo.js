// Contas da Albion e da busca universal, sem eval. Aceita o jeito brasileiro: 1.234,56 · 12 × 3 ÷ 2 · 200 + 10% (= 220).

const numero = (s) => Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s);

/** Resultado da conta, ou null se o texto não for uma conta completa. */
export function calcular(texto) {
  const t = String(texto || '').replace(/\s+/g, '').replace(/[×x]/gi, '*').replace(/÷/g, '/').replace(/[−–]/g, '-');
  if (!t || t.length > 200) return null;
  const p = t.match(/\d[\d.]*(?:,\d*)?|,\d+|[-+*/^%()√]/g) || [];
  if (p.join('') !== t) return null;
  let i = 0;
  const erro = () => { throw new Error('conta'); };
  // cada nível devolve { v, pct }: pct = porcentagem solta ("10%"), que em soma e subtração vale sobre o que veio antes
  const atomo = () => {
    const k = p[i++];
    if (k === undefined) erro();
    if (k === '(') { const r = soma(); if (p[i++] !== ')') erro(); return { v: r, pct: false }; }
    if (k === '√') return { v: Math.sqrt(atomo().v), pct: false };
    if (!/\d/.test(k)) erro();
    return { v: numero(k), pct: false };
  };
  const porcento = () => { const r = atomo(); while (p[i] === '%') { i++; r.v /= 100; r.pct = true; } return r; };
  const potencia = () => { const b = porcento(); if (p[i] !== '^') return b; i++; return { v: b.v ** sinal().v, pct: false }; };
  const sinal = () => { if (p[i] === '-') { i++; const r = sinal(); return { v: -r.v, pct: r.pct }; } if (p[i] === '+') { i++; return sinal(); } return potencia(); };
  const produto = () => {
    let a = sinal();
    while (p[i] === '*' || p[i] === '/') { const op = p[i++], b = sinal(); a = { v: op === '*' ? a.v * b.v : a.v / b.v, pct: false }; }
    return a;
  };
  const soma = () => {
    let a = produto().v;
    while (p[i] === '+' || p[i] === '-') { const op = p[i++], b = produto(), x = b.pct ? a * b.v : b.v; a = op === '+' ? a + x : a - x; }
    return a;
  };
  try {
    const r = soma();
    return i === p.length && Number.isFinite(r) ? Number(r.toPrecision(13)) : null;
  } catch { return null; }
}

/** Número no formato brasileiro; `grupos: false` para pôr de volta numa conta. */
export const formatar = (n, grupos = true) => (Math.abs(n) >= 1e15 || (n !== 0 && Math.abs(n) < 1e-9) ? String(n).replace('.', ',') : n.toLocaleString('pt-BR', { maximumFractionDigits: 10, useGrouping: grupos }));

/** O texto é uma conta de verdade (e não só um número ou uma data)? */
export const ehConta = (t) => /\d\s*[-+*/^%×÷x−]/i.test(t) && !/^\s*\d+([-/.]\d+){1,2}\s*$/.test(t) && calcular(t) !== null;
