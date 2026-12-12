// Courier: reconhecer o provedor pelo endereço (puro, testado em tests/js/mail-core.test.mjs).
const DOMINIOS = {
  gmail: ['gmail.com', 'googlemail.com'],
  icloud: ['icloud.com', 'me.com', 'mac.com'],
  yahoo: ['yahoo.com', 'yahoo.com.br', 'ymail.com', 'rocketmail.com'],
  microsoft: ['outlook.com', 'outlook.com.br', 'hotmail.com', 'hotmail.com.br', 'live.com', 'msn.com', 'office365.com'],
};
/** 'gmail' | 'icloud' | 'yahoo' | 'microsoft' (não dá para conectar com senha) | null (domínio próprio: a pessoa escolhe). */
export function provedorDe(email) {
  const d = String(email || '').trim().toLowerCase().split('@')[1] || '';
  return Object.keys(DOMINIOS).find((k) => DOMINIOS[k].includes(d)) || null;
}
export const emailValido = (e) => /^[^\s@"\\]+@[^\s@"\\]+\.[^\s@"\\]{2,}$/.test(String(e || '').trim());
