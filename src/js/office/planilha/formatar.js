// Planilha › Formatar células (⌘1): Número, Alinhamento, Fonte, Borda, Preenchimento e Proteção. Só vai para o motor o que a pessoa mudou.
import { el, clear, toast, errMsg } from '../../util.js';
import { janela, paleta } from '../faixa-ui.js';

const DATAS = ['dd/mm/yyyy', 'dd/mm/yy', 'dd/mmm/yy', 'd" de "mmmm" de "yyyy', 'dddd, d" de "mmmm" de "yyyy', 'mmm/yy', 'mmmm" de "yyyy', 'yyyy-mm-dd', 'dd/mm/yyyy hh:mm'];
const HORAS = ['hh:mm', 'hh:mm:ss', 'h:mm AM/PM', '[h]:mm:ss', 'mm:ss'];
const FRACOES = ['# ?/?', '# ??/??', '# ?/2', '# ?/4', '# ?/8', '# ??/100'];
const ESPECIAIS = [['00000-000', 'CEP'], ['000"."000"."000-00', 'CPF'], ['00"."000"."000"/"0000-00', 'CNPJ'], ['(00) 00000-0000', 'Telefone']];
const casas = (n) => (n ? '.' + '0'.repeat(n) : '');
const NEG = [['', '-1.234,10'], ['v', '1.234,10 em vermelho'], ['p', '(1.234,10)'], ['pv', '(1.234,10) em vermelho']];
const comNeg = (c, neg) => (!neg ? c : neg === 'v' ? `${c};[Red]${c}` : neg === 'p' ? `${c}_);(${c})` : `${c}_);[Red](${c})`);
// categoria → [rótulo, campos, código]
const CATS = {
  geral: ['Geral', [], () => 'General'],
  numero: ['Número', ['dec', 'mil', 'neg'], (o) => comNeg((o.mil ? '#,##0' : '0') + casas(o.dec), o.neg)],
  moeda: ['Moeda', ['dec', 'sim', 'neg'], (o) => comNeg(`${o.sim ? `"${o.sim}" ` : ''}#,##0${casas(o.dec)}`, o.neg)],
  contabil: ['Contábil', ['dec', 'sim'], (o) => { const s = `"${o.sim}"`, n = '#,##0' + casas(o.dec); return `_-${s}* ${n}_-;-${s}* ${n}_-;_-${s}* "-"??_-;_-@_-`; }],
  data: ['Data', ['tipo'], (o) => o.tipo, DATAS],
  hora: ['Hora', ['tipo'], (o) => o.tipo, HORAS],
  porc: ['Porcentagem', ['dec'], (o) => `0${casas(o.dec)}%`],
  fracao: ['Fração', ['tipo'], (o) => o.tipo, FRACOES],
  cient: ['Científico', ['dec'], (o) => `0${casas(o.dec)}E+00`],
  texto: ['Texto', [], () => '@'],
  especial: ['Especial', ['tipo'], (o) => o.tipo, ESPECIAIS.map((x) => x[0])],
  pers: ['Personalizado', ['cod'], (o) => o.cod || 'General'],
};
const LINHAS = [['thin', 'Fina'], ['hair', 'Muito fina'], ['dotted', 'Pontilhada'], ['dashed', 'Tracejada'], ['dashDot', 'Traço e ponto'], ['medium', 'Média'], ['mediumDashed', 'Média tracejada'], ['thick', 'Grossa'], ['double', 'Dupla']];
const PADROES = [['Solid', 'Sólido'], ['Gray75', 'Cinza 75%'], ['Gray50', 'Cinza 50%'], ['Gray25', 'Cinza 25%'], ['Gray125', 'Cinza 12,5%'], ['Gray0625', 'Cinza 6,25%'], ['DarkHorizontal', 'Faixas horizontais'], ['DarkVertical', 'Faixas verticais'], ['DarkDown', 'Diagonal para baixo'], ['DarkUp', 'Diagonal para cima'], ['DarkGrid', 'Xadrez'], ['DarkTrellis', 'Treliça'], ['LightHorizontal', 'Linhas horizontais'], ['LightVertical', 'Linhas verticais'], ['LightDown', 'Linhas diagonais'], ['LightGrid', 'Grade fina'], ['LightTrellis', 'Treliça fina']];
const cor = (c) => ({ Rgb: parseInt(c.slice(1), 16) });

/** Descobre a categoria do formato atual; o que não é dos padrões abre como Personalizado. */
export function categoria(cod) {
  const base = { dec: 2, mil: true, neg: '', sim: 'R$', tipo: '', cod };
  for (const [k, [, campos, f, lista]] of Object.entries(CATS)) {
    if (k === 'pers') break;
    if (lista) { if (lista.includes(cod)) return [k, { ...base, tipo: cod }]; continue; }
    for (const dec of campos.includes('dec') ? [0, 1, 2, 3, 4, 5, 6] : [2]) for (const mil of campos.includes('mil') ? [true, false] : [true]) for (const [neg] of campos.includes('neg') ? NEG : [['']]) for (const sim of campos.includes('sim') ? ['R$', 'US$', '€', '£'] : ['R$']) { const o = { ...base, dec, mil, neg, sim }; if (f(o) === cod) return [k, o]; }
  }
  return ['pers', base];
}

/** c: { estilo, area, chamar(cmd, p), depois(), foco(), fontes } */
export function formatarCelulas(c, abaInicial = 'Número') {
  const e = c.estilo, muda = {}, bordas = [];
  const por = (g, k, v) => { (muda[g] ||= {})[k] = v; };
  const campo = (r, n) => el('label', { class: 'esc-campo' }, el('span', { text: r }), n);
  const sel = (ops, v, f, at = {}) => el('select', { ...at, onchange: (x) => f(x.target.value) }, ops.map(([a, b]) => el('option', { value: a, text: b, selected: String(a) === String(v) })));
  const num = (v, f, min, max) => el('input', { type: 'number', value: v, min, max, oninput: (x) => { if (x.target.value !== '' && x.target.checkValidity()) f(+x.target.value); } });
  const sim = (r, v, f) => el('label', { class: 'esc-sim' }, el('input', { type: 'checkbox', checked: !!v, onchange: (x) => f(x.target.checked) }), r);
  const botaoCor = (r, f, vazio) => { const b = el('button', { type: 'button', class: 'btn esc-bcor', onclick: () => paleta(b, vazio, (x) => { amostra.style.background = /^#/.test(x) ? x : 'transparent'; f(x); }) }); const amostra = el('i'); b.append(amostra, r); return b; };

  // Número
  let [cat, o] = categoria(e.num_fmt === 'm/d/yyyy' ? 'dd/mm/yyyy' : String(e.num_fmt || 'General'));
  const exemplo = el('output', { class: 'pl-exemplo' }), opcoes = el('div', { class: 'esc-caixa-corpo' }), lista = el('div', { class: 'pl-cats', role: 'listbox', 'aria-label': 'Categoria' });
  let vez = 0;
  const mudou = async () => { muda.numFmt = CATS[cat][2](o); await mostra(muda.numFmt); };
  const mostra = async (codigo) => { const n = ++vez; const t = await c.chamar('amostra', { codigo }).catch((x) => errMsg(x)); if (n === vez) exemplo.textContent = t || ' '; };
  function pintaCat() {
    clear(lista).append(...Object.entries(CATS).map(([k, [r]]) => el('button', { type: 'button', role: 'option', 'aria-selected': String(k === cat), class: k === cat ? 'on' : '', text: r, onclick: () => { if (k === 'pers') o.cod = CATS[cat][2](o); cat = k; if (CATS[k][3] && !CATS[k][3].includes(o.tipo)) o.tipo = CATS[k][3][0]; pintaCat(); mudou(); } })));
    const f = { dec: () => campo('Casas decimais', num(o.dec, (v) => { o.dec = v; mudou(); }, 0, 30)), mil: () => sim('Usar separador de milhar (.)', o.mil, (v) => { o.mil = v; mudou(); }),
      neg: () => campo('Números negativos', sel(NEG, o.neg, (v) => { o.neg = v; mudou(); })), sim: () => campo('Símbolo', sel([['R$', 'R$'], ['US$', 'US$'], ['€', '€'], ['£', '£'], ['', 'Nenhum']], o.sim, (v) => { o.sim = v; mudou(); })),
      tipo: () => { const s = sel(CATS[cat][3].map((x) => [x, ESPECIAIS.find((p) => p[0] === x)?.[1] || x]), o.tipo, (v) => { o.tipo = v; mudou(); }, { size: 7 }); CATS[cat][3].forEach((x, i) => { if (cat !== 'especial') c.chamar('amostra', { codigo: x, valor: cat === 'fracao' ? 1.25 : 46371.6055 }).then((t) => { s.options[i].text = t; }).catch(() => {}); }); return campo('Tipo', s); },
      cod: () => campo('Código do formato', el('input', { type: 'text', value: o.cod, spellcheck: 'false', oninput: (x) => { o.cod = x.target.value; mudou(); } })) };
    clear(opcoes).append(campo('Exemplo', exemplo), ...CATS[cat][1].map((k) => f[k]()));
  }
  pintaCat(); mostra(e.num_fmt);

  // Borda: os botões se somam e são aplicados na ordem
  let traco = 'thin', corBorda = null;
  const feitas = el('p', { class: 'muted', 'aria-live': 'polite' }), NOMES = [['none', 'Nenhuma'], ['outside', 'Contorno'], ['inside', 'Interna'], ['top', 'Superior'], ['bottom', 'Inferior'], ['left', 'Esquerda'], ['right', 'Direita'], ['insideHorizontal', 'Entre linhas'], ['insideVertical', 'Entre colunas'], ['diagonalDown', 'Diagonal ↘'], ['diagonalUp', 'Diagonal ↗']];
  const borda = (p, r) => { if (p === 'none') bordas.length = 0; bordas.push([{ preset: p, ...(p === 'none' ? {} : { style: traco, ...(corBorda ? { color: corBorda } : {}) }) }, r]); feitas.textContent = 'Ao confirmar: ' + bordas.map((b) => b[1].toLowerCase()).join(', ') + '.'; };

  const A = e.align, F = e.font, P = e.protection, fundo = { ...e.fill };
  const abas = {
    'Número': () => el('div', { class: 'pl-numero' }, lista, opcoes),
    'Alinhamento': () => [campo('Horizontal', sel([['General', 'Geral'], ['Left', 'Esquerda (recuo)'], ['Center', 'Centro'], ['Right', 'Direita (recuo)'], ['Fill', 'Preencher'], ['Justify', 'Justificar'], ['CenterAcross', 'Centralizar seleção'], ['Distributed', 'Distribuído']], A.h, (v) => por('align', 'h', v))),
      campo('Vertical', sel([['Top', 'Superior'], ['Center', 'Centro'], ['Bottom', 'Inferior'], ['Justify', 'Justificar'], ['Distributed', 'Distribuído']], A.v, (v) => por('align', 'v', v))),
      campo('Recuo', num(A.indent, (v) => por('align', 'indent', v), 0, 250)), campo('Orientação (graus, de -90 a 90)', num(A.rotation, (v) => por('align', 'rotation', v), -90, 90)),
      sim('Quebrar texto automaticamente', A.wrap, (v) => por('align', 'wrap', v)), sim('Reduzir para caber', A.shrink, (v) => por('align', 'shrink', v))],
    'Fonte': () => [campo('Fonte', sel([...new Set([F.name, ...c.fontes])].map((f) => [f, f]), F.name, (v) => por('font', 'name', v))), campo('Tamanho', num(F.size, (v) => por('font', 'size', v), 1, 409)),
      sim('Negrito', F.bold, (v) => por('font', 'bold', v)), sim('Itálico', F.italic, (v) => por('font', 'italic', v)), sim('Tachado', F.strike, (v) => por('font', 'strike', v)),
      campo('Sublinhado', sel([['None', 'Nenhum'], ['Single', 'Simples'], ['Double', 'Duplo'], ['SingleAccounting', 'Contábil simples'], ['DoubleAccounting', 'Contábil duplo']], F.underline, (v) => por('font', 'underline', v))),
      campo('Posição', sel([['Baseline', 'Normal'], ['Superscript', 'Sobrescrito'], ['Subscript', 'Subscrito']], F.vert, (v) => por('font', 'vert', v))),
      botaoCor('Cor da fonte', (x) => por('font', 'color', /^#/.test(x) ? cor(x) : 'Auto'), ['Automática', 'auto'])],
    'Borda': () => [campo('Estilo da linha', sel(LINHAS, traco, (v) => { traco = v; })), botaoCor('Cor da linha', (x) => { corBorda = /^#/.test(x) ? x : null; }, ['Automática', 'auto']), el('div', { class: 'pl-bordas' }, NOMES.map(([p, r]) => el('button', { type: 'button', class: 'btn', text: r, onclick: () => borda(p, r) }))), feitas],
    'Preenchimento': () => [botaoCor('Cor do plano de fundo', (x) => { if (!/^#/.test(x)) { muda.fill = { pattern: 'None', fg: 'Auto', bg: 'Auto' }; return; } fundo.cor = x; pintaFundo(); }, ['Nenhuma cor', 'none']),
      campo('Estilo do padrão', sel(PADROES, fundo.pattern, (v) => { fundo.pattern = v; pintaFundo(); })), botaoCor('Cor do padrão', (x) => { fundo.tinta = /^#/.test(x) ? x : null; pintaFundo(); }, ['Automática', 'auto'])],
    'Proteção': () => [sim('Bloqueadas', P.locked, (v) => por('protection', 'locked', v)), sim('Ocultar fórmulas', P.hidden, (v) => por('protection', 'hidden', v)), el('p', { class: 'muted', text: 'Só vale depois que a planilha for protegida, em Revisão › Proteger Planilha.' })],
  };
  // num preenchimento sólido a cor fica em "fg"; num padrão, "fg" é o desenho e "bg" o fundo
  function pintaFundo() {
    const liso = !fundo.pattern || fundo.pattern === 'None' || fundo.pattern === 'Solid';
    const bg = fundo.cor ? cor(fundo.cor) : liso ? e.fill.fg : e.fill.pattern === 'Solid' ? e.fill.fg : e.fill.bg;
    muda.fill = liso ? { pattern: 'Solid', fg: bg, bg: 'Auto' } : { pattern: fundo.pattern, fg: fundo.tinta ? cor(fundo.tinta) : 'Auto', bg };
  }
  const paineis = Object.fromEntries(Object.entries(abas).map(([k, f]) => [k, el('div', { class: 'esc-caixa-corpo', role: 'tabpanel', 'aria-label': k }, f())]));
  const barra = el('div', { class: 'pl-abascx', role: 'tablist' }), vai = (k) => { clear(barra).append(...Object.keys(abas).map((x) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(x === k), class: x === k ? 'on' : '', text: x, onclick: () => vai(x) }))); for (const [x, n] of Object.entries(paineis)) n.hidden = x !== k; };
  vai(abaInicial);
  janela('Formatar células', [barra, el('div', { class: 'pl-fcorpo' }, Object.values(paineis))], [{ t: 'OK', principal: true, f: async (fechar) => {
    try {
      if (Object.keys(muda).length) await c.chamar('home.formatCells', { range: c.area, style: muda });
      for (const [p] of bordas) await c.chamar('home.borders', { range: c.area, ...p });
      fechar();
    } catch (x) { toast(errMsg(x), true); }
    await c.depois();
  } }], { aoFechar: c.foco, largo: true });
}
