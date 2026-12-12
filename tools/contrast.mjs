// Verifica contraste WCAG dos tokens de tema (manter em sincronia com src/styles/tokens.css). Uso: node tools/contrast.mjs
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const L = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const mix = (a, b, t) => a.map((v, i) => Math.round(v * t + b[i] * (1 - t)));
const themes = {
  escuro: { bg: '#0F1115', s1: '#171A1F', s2: '#22252C', fg: '#F3F4F6', dim: '#9CA3AF', ac: '#38B09D', acInk: '#0B0D12', acHover: '#5CC9B6', acText: '#38B09D', acFill: '#38B09D', acFillInk: '#0B0D12', acFillHover: '#5CC9B6', toggleOff: '#6B7280', dock: [15, 17, 21], dockTr: [23, 26, 31], dangerFg: '#fca5a5', dangerBg: '#3b1518', warnFg: '#fcd34d', warnBg: '#2a2110' },
  claro: { bg: '#F8F9FA', s1: '#FFFFFF', s2: '#F3F4F6', fg: '#111827', dim: '#6B7280', ac: '#30BEBF', acInk: '#0B0D12', acHover: '#2AACAD', acText: '#177475', acFill: '#1A8283', acFillInk: '#ffffff', acFillHover: '#167071', toggleOff: '#828A97', dock: [255, 255, 255], dockTr: [250, 250, 251], dangerFg: '#b42318', dangerBg: '#fdecec', warnFg: '#7a4b00', warnBg: '#fff7e0' },
};
for (const [name, t] of Object.entries(themes)) {
  const c = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, typeof v === 'string' ? hex(v) : v]));
  const rows = [
    ['texto / fundo', c.fg, c.bg, 4.5], ['texto / janela (s1)', c.fg, c.s1, 4.5],
    ['texto secundário / fundo', c.dim, c.bg, 4.5], ['texto secundário / janela', c.dim, c.s1, 4.5],
    // decisão #154: no claro, texto de apoio não fica sobre --s2 (#6B7280 daria 4,39:1); linhas com hover passam o texto para --fg
    name === 'escuro' ? ['texto secundário / s2 (hover)', c.dim, c.s2, 4.5] : ['texto / s2 (hover)', c.fg, c.s2, 4.5],
    ['destaque como texto (--ac-text) / janela', c.acText, c.s1, 4.5], ['destaque como texto / fundo', c.acText, c.bg, 4.5], ['destaque como texto / s2', c.acText, c.s2, 4.5], ['botão de destaque (texto sobre o tom de 9%, #232) / janela', c.acText, mix(c.acText, c.s1, 0.09), 4.5], ['botão de destaque / fundo', c.acText, mix(c.acText, c.bg, 0.09), 4.5], ['botão de destaque no hover (tom de 14%)', c.acText, mix(c.acText, c.s1, 0.14), 4.5], ['foco e contorno (--ac-text) / fundo (UI 3:1)', c.acText, c.bg, 3], ['tinta sobre destaque (--ac)', c.acInk, c.ac, 4.5], ['texto sobre preenchimento (botão primário, --ac-fill)', c.acFillInk, c.acFill, 4.5], ['texto sobre preenchimento no hover', c.acFillInk, c.acFillHover, 4.5],
    ['toggle desligado / janela (UI 3:1)', c.toggleOff, c.s1, 3], ['toggle desligado / fundo (UI 3:1)', c.toggleOff, c.bg, 3], ['toggle desligado: botão / trilho s2 (UI 3:1)', c.toggleOff, c.s2, 3],
    ['ícone do Dock / placa (UI 3:1)', mix(c.fg, c.dock, 0.8), c.dock, 3],
    // Dock translúcida (alfa .74): pior caso com papel de parede branco e preto atrás
    ...[[255, 255, 255], [0, 0, 0]].map((wp) => { const bar = mix(c.dockTr, wp, 0.74); return [`ícone do Dock / placa translúcida sobre ${wp[0] ? 'branco' : 'preto'} (UI 3:1)`, mix(c.fg, bar, 0.8), bar, 3]; }), ['perigo', c.dangerFg, c.dangerBg, 4.5], ['aviso', c.warnFg, c.warnBg, 4.5],
  ];
  console.log(`\n${name}`);
  for (const [lbl, a, b, min] of rows) { const r = ratio(a, b); console.log(`${r >= min ? 'OK  ' : 'FALHA'} ${r.toFixed(2)}:1 (mín ${min}) ${lbl}`); }
}

// Dock, Albion e colunas da esquerda escuras no tema claro (barras-escuras.css e tema-hibrido.css, decisões #122 e #124):
// grafite suave com destaque próprio (#4FC2AE). O destaque do claro (#30BEBF, tinta escura; texto #177475) não passaria ali, por isso é trocado.
{
  // grafite mais suave que o escuro (2026-12-09) e destaque clareado #4FC2AE, só nessas superfícies
  const t = { ...themes.escuro, bg: '#2A2E35', s1: '#32363E', s2: '#3C4049', fg: '#EEF0F3', dim: '#B6BCC6', ac: '#4FC2AE', acInk: '#0B0D12', dock: [42, 46, 53] }, c = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, typeof v === 'string' ? hex(v) : v]));
  const soft = mix(c.ac, c.s1, 0.16);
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
