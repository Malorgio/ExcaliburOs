// Verifica contraste WCAG dos tokens de tema (manter em sincronia com src/styles/tokens.css). Uso: node tools/contrast.mjs
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const L = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const mix = (a, b, t) => a.map((v, i) => Math.round(v * t + b[i] * (1 - t)));
const themes = {
  escuro: { bg: '#17191D', s1: '#202329', s2: '#2A2E36', fg: '#E8EAF0', dim: '#A0A6B2', ac: '#8BA4C7', acInk: '#101418', dock: [10, 11, 13], dockTr: [18, 20, 24], dangerFg: '#fca5a5', dangerBg: '#3b1518', warnFg: '#fcd34d', warnBg: '#2a2110' },
  claro: { bg: '#F3F4F6', s1: '#FFFFFF', s2: '#E9EBEF', fg: '#20242B', dim: '#5F6773', ac: '#536F96', acInk: '#ffffff', dock: [255, 255, 255], dockTr: [250, 250, 252], dangerFg: '#b42318', dangerBg: '#fdecec', warnFg: '#7a4b00', warnBg: '#fff7e0' },
};
for (const [name, t] of Object.entries(themes)) {
  const c = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, typeof v === 'string' ? hex(v) : v]));
  const rows = [
    ['texto / fundo', c.fg, c.bg, 4.5], ['texto / janela (s1)', c.fg, c.s1, 4.5],
    ['texto secundário / fundo', c.dim, c.bg, 4.5], ['texto secundário / janela', c.dim, c.s1, 4.5], ['texto secundário / s2 (hover)', c.dim, c.s2, 4.5],
    ['destaque como texto / janela', c.ac, c.s1, 4.5], ['tinta sobre destaque (botão)', c.acInk, c.ac, 4.5],
    ['ícone do Dock / placa (UI 3:1)', mix(c.fg, c.dock, 0.8), c.dock, 3],
    // Dock translúcida (alfa .74): pior caso com papel de parede branco e preto atrás
    ...[[255, 255, 255], [0, 0, 0]].map((wp) => { const bar = mix(c.dockTr, wp, 0.74); return [`ícone do Dock / placa translúcida sobre ${wp[0] ? 'branco' : 'preto'} (UI 3:1)`, mix(c.fg, bar, 0.8), bar, 3]; }), ['perigo', c.dangerFg, c.dangerBg, 4.5], ['aviso', c.warnFg, c.warnBg, 4.5],
  ];
  console.log(`\n${name}`);
  for (const [lbl, a, b, min] of rows) { const r = ratio(a, b); console.log(`${r >= min ? 'OK  ' : 'FALHA'} ${r.toFixed(2)}:1 (mín ${min}) ${lbl}`); }
}

// Dock, Albion e colunas da esquerda escuras no tema claro (barras-escuras.css e tema-hibrido.css, decisões #122 e #124):
// tokens do escuro com o destaque do escuro (#8BA4C7). O destaque do claro (#536F96) não passaria ali, por isso é trocado.
{
  const t = themes.escuro, c = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, typeof v === 'string' ? hex(v) : v]));
  const soft = mix(c.ac, c.s1, 0.14);
  const rows = [
    ['destaque como texto / coluna (bg)', c.ac, c.bg, 4.5], ['destaque como texto / coluna (s1)', c.ac, c.s1, 4.5], ['destaque como texto / hover (s2)', c.ac, c.s2, 4.5],
    ['destaque como texto / Dock e Albion', c.ac, c.dock, 4.5], ['texto / item escolhido (accent-soft)', c.fg, soft, 4.5], ['texto secundário / item escolhido', c.dim, soft, 4.5],
    ['tinta sobre destaque (item ativo)', c.acInk, c.ac, 4.5],
  ];
  console.log('\nbarras e colunas escuras no tema claro');
  for (const [lbl, a, b, min] of rows) { const r = ratio(a, b); console.log(`${r >= min ? 'OK  ' : 'FALHA'} ${r.toFixed(2)}:1 (mín ${min}) ${lbl}`); }
  const claro = ratio(hex(themes.claro.ac), c.s1);
  console.log(`(o destaque do claro sobre a coluna escura daria ${claro.toFixed(2)}:1: por isso as barras usam o do escuro)`);
}
