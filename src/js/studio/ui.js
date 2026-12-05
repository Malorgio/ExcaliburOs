// Controles dos editores do Estúdio: campo numérico com arraste no rótulo, lista, caixa, cor, diálogo com prévia e
// seletor de cores. DOM só por el(); nada de texto externo em innerHTML.
import { el, clear } from '../util.js';
import { hex2rgb, rgb2hex, rgb2hsb, hsb2rgb, rgb2cmyk, cmyk2rgb, rgb2lab, lab2rgb, cssDegrade } from './cor.js';

const NS = 'http://www.w3.org/2000/svg';
export const svgEl = (tag, a = {}, ...f) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) if (v != null && v !== false) e.setAttribute(k, v); e.append(...f); return e; };
/** Ícone de traço (grade 24). `d` é SVG estático do código, nunca texto externo. */
export const icone = (d, cls = '') => { const s = svgEl('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', class: 'es-ic ' + cls }); s.innerHTML = d; return s; };
export const btnIcone = (d, rotulo, on, extra = {}) => { const { class: c = '', ...r } = extra; return el('button', { type: 'button', class: 'es-ib ' + c, title: rotulo, 'aria-label': rotulo, onclick: on, ...r }, icone(d)); };
const lim = (v, a, b) => Math.min(b ?? Infinity, Math.max(a ?? -Infinity, v));
const casas = (passo) => (String(passo).split('.')[1] || '').length;

/** Campo numérico: digitar (aceita contas simples como 10+5), setas (⇧ ×10) e arrastar o rótulo. */
export function num({ rotulo, valor = 0, min, max, passo = 1, sufixo = '', dica, icone: ic, on, vivo, larg }) {
  let v = valor;
  const fmt = (x) => (x == null || Number.isNaN(x) ? '' : String(+(+x).toFixed(Math.max(casas(passo), 0))).replace('.', ',')) + (sufixo && x != null ? (/^[%°]/.test(sufixo) ? '' : ' ') + sufixo : '');
  const inp = el('input', { type: 'text', inputmode: 'decimal', class: 'es-num', value: fmt(v), 'aria-label': rotulo || dica, style: larg ? `width:${larg}px` : null });
  const usar = (x, fim = true) => { if (!Number.isFinite(x)) { inp.value = fmt(v); return; } v = lim(+x.toFixed(6), min, max); inp.value = fmt(v); (fim ? on : vivo || on)?.(v); };
  const ler = () => { const t = inp.value.replace(/,/g, '.').replace(/[^\d.+\-*/()]/g, ''); const m = /^(-?[\d.]+)(?:([+\-*/])(-?[\d.]+))?/.exec(t); if (!m) return NaN; const a = +m[1], b = +m[3]; return m[2] ? { '+': a + b, '-': a - b, '*': a * b, '/': a / b }[m[2]] : a; };
  inp.addEventListener('change', () => usar(ler()));
  inp.addEventListener('focus', () => inp.select());
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { usar(ler()); if (!inp.closest('.es-dlg')) inp.blur(); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); usar((Number.isFinite(ler()) ? ler() : v) + (e.key === 'ArrowUp' ? 1 : -1) * passo * (e.shiftKey ? 10 : 1)); }
  });
  const lb = rotulo || ic ? el('span', { class: 'es-lb arrasta', title: dica || rotulo }, ic ? icone(ic) : rotulo) : null;
  lb?.addEventListener('pointerdown', (e) => {
    e.preventDefault(); lb.setPointerCapture(e.pointerId);
    const x0 = e.clientX, v0 = Number(v) || 0;
    const mv = (m) => usar(Math.round((v0 + (m.clientX - x0) * passo * (m.shiftKey ? 10 : 1)) / passo) * passo, false);
    const up = () => { lb.removeEventListener('pointermove', mv); on?.(v); };
    lb.addEventListener('pointermove', mv); lb.addEventListener('pointerup', up, { once: true });
  });
  const n = el('label', { class: 'es-campo', title: dica }, lb, inp);
  n.definir = (x) => { v = x; if (document.activeElement !== inp) inp.value = fmt(x); };
  n.valor = () => v;
  return n;
}
/** Régua deslizante com número ao lado. */
export function faixa({ rotulo, valor = 0, min = 0, max = 100, passo = 1, sufixo = '', on, vivo, fundo }) {
  const r = el('input', { type: 'range', min, max, step: passo, value: valor, 'aria-label': rotulo, style: fundo ? `background:${fundo}` : null, class: fundo ? 'com-fundo' : '' });
  const n = num({ rotulo, valor, min, max, passo, sufixo, on: (v) => { r.value = v; on?.(v); }, vivo: (v) => { r.value = v; (vivo || on)?.(v); } });
  r.addEventListener('input', () => { n.definir(+r.value); (vivo || on)?.(+r.value); });
  r.addEventListener('change', () => { n.definir(+r.value); on?.(+r.value); });
  const d = el('div', { class: 'es-faixa' }, n, r);
  d.definir = (v) => { n.definir(v); r.value = v; };
  return d;
}
export function lista({ rotulo, valor, opcoes, on, larg, dica }) {
  const s = el('select', { 'aria-label': rotulo || dica, title: dica, style: larg ? `width:${larg}px` : null, onchange: () => on?.(s.value) });
  for (const o of opcoes) s.append(o === 'sep' ? el('hr') : el('option', { value: String(Array.isArray(o) ? o[0] : o), text: Array.isArray(o) ? o[1] : o }));
  s.value = String(valor);
  const n = el('label', { class: 'es-campo' }, rotulo ? el('span', { class: 'es-lb', text: rotulo }) : null, s);
  n.definir = (v) => { s.value = String(v); };
  return n;
}
export function caixa({ rotulo, valor, on, dica }) {
  const c = el('input', { type: 'checkbox', checked: !!valor, onchange: () => on?.(c.checked) });
  const n = el('label', { class: 'es-caixa', title: dica }, c, el('span', { text: rotulo }));
  n.definir = (v) => { c.checked = !!v; };
  return n;
}
/** Botões segmentados só com ícone: opcoes = [[valor, desenho, rótulo]]. */
export function seg({ valor, opcoes, on, rotulo }) {
  const n = el('div', { class: 'es-seg', role: 'group', 'aria-label': rotulo });
  const bs = opcoes.map(([v, d, r]) => btnIcone(d, r, () => { pintar(v); on?.(v); }, { 'aria-pressed': 'false' }));
  const pintar = (v) => bs.forEach((b, i) => { b.classList.toggle('on', opcoes[i][0] === v); b.setAttribute('aria-pressed', String(opcoes[i][0] === v)); });
  n.append(...bs); pintar(valor); n.definir = pintar;
  return n;
}
/** Amostra de cor; clique abre o seletor. `nenhuma` permite "sem cor". */
export function amostra({ rotulo, valor, on, nenhuma = false, host }) {
  let v = valor;
  const b = el('button', { type: 'button', class: 'es-cor', title: rotulo, 'aria-label': rotulo, onclick: async () => {
    const c = await seletorCor({ host: host || b.closest('.es'), titulo: rotulo, valor: v === 'none' || !v ? '#000000' : v, nenhuma, vivo: (x) => { pintar(x); } });
    if (c != null) { pintar(c); v = c; on?.(c); } else pintar(v);
  } });
  const pintar = (c) => { b.classList.toggle('vazia', !c || c === 'none'); b.style.setProperty('--c', c && c !== 'none' ? c : 'transparent'); };
  pintar(v);
  const n = el('span', { class: 'es-campo' }, rotulo ? el('span', { class: 'es-lb', text: rotulo }) : null, b);
  n.definir = (c) => { v = c; pintar(c); };
  return n;
}

// ---------------------------------------------------------------- diálogos

/** Janela flutuante dentro do editor (o canvas continua visível e navegável). */
export function janela(host, titulo, corpo, { botoes = [], larg, aoFechar, modal = true } = {}) {
  const cab = el('div', { class: 'es-dlg-cab' }, el('strong', { text: titulo }));
  const dlg = el('div', { class: 'es-dlg', role: 'dialog', 'aria-label': titulo, style: larg ? `width:${larg}px` : null }, cab, el('div', { class: 'es-dlg-corpo' }, corpo), botoes.length ? el('div', { class: 'es-dlg-pe' }, ...botoes) : null);
  const veu = el('div', { class: 'es-veu' + (modal ? '' : ' livre') }, dlg);
  cab.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const r = dlg.getBoundingClientRect(), h = veu.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    cab.setPointerCapture(e.pointerId);
    const mv = (m) => Object.assign(dlg.style, { position: 'absolute', margin: 0, left: lim(m.clientX - h.left - dx, -r.width + 60, h.width - 60) + 'px', top: lim(m.clientY - h.top - dy, 0, h.height - 30) + 'px' });
    cab.addEventListener('pointermove', mv); cab.addEventListener('pointerup', () => cab.removeEventListener('pointermove', mv), { once: true });
  });
  host.append(veu);
  const fechar = () => { veu.remove(); aoFechar?.(); };
  return { dlg, veu, fechar };
}

/** Campos → controles. Muda `v` no lugar e chama `avisar(chave)`. Usado pelo diálogo e pelos painéis. */
export function formulario(host, campos, v, avisar, colunas) {
  for (const c of campos) if (c.k && v[c.k] === undefined) v[c.k] = c.padrao ?? (c.tipo === 'caixa' ? false : c.tipo === 'num' || c.tipo === 'faixa' ? c.min ?? 0 : c.tipo === 'lista' ? (Array.isArray(c.opcoes[0]) ? c.opcoes[0][0] : c.opcoes[0]) : '');
  const nos = {}, corpo = el('div', { class: 'es-form' + (colunas ? ' col2' : '') });
  const rever = () => { for (const n of corpo.children) if (n._c?.se) n.hidden = !n._c.se(v); };
  const por = (k, x) => { v[k] = x; campos.find((d) => d.k === k)?.mudou?.(v, nos); rever(); avisar(k); };
  const mk = (c) => {
    const b = { ...c, valor: v[c.k], host };
    if (c.tipo === 'sep') return el('hr');
    if (c.tipo === 'nota') return el('p', { class: 'muted es-nota', text: c.rotulo });
    if (c.tipo === 'faixa') return faixa({ ...b, on: (x) => por(c.k, x) });
    if (c.tipo === 'num') return num({ ...b, on: (x) => por(c.k, x) });
    if (c.tipo === 'lista') return lista({ ...b, on: (x) => por(c.k, typeof v[c.k] === 'number' ? +x : x) });
    if (c.tipo === 'caixa') return caixa({ ...b, on: (x) => por(c.k, x) });
    if (c.tipo === 'cor') return amostra({ ...b, on: (x) => por(c.k, x) });
    if (c.tipo === 'custom') return c.montar({ valor: v[c.k], por: (x) => por(c.k, x), valores: v, host });
    const i = el(c.tipo === 'area' ? 'textarea' : 'input', { value: v[c.k] ?? '', 'aria-label': c.rotulo, oninput: () => por(c.k, i.value), rows: c.tipo === 'area' ? 5 : null });
    const n = el('label', { class: 'es-campo largo' }, el('span', { class: 'es-lb', text: c.rotulo }), i);
    n.definir = (x) => { i.value = x; };
    return n;
  };
  for (const c of campos) { const n = mk(c); if (c.k) nos[c.k] = n; n._c = c; corpo.append(n); }
  rever();
  return { no: corpo, nos, rever };
}

/** Ações: `on` recebe a resposta de cada diálogo; `fila` responde no lugar do usuário. */
export const gravador = { on: null, fila: null };
/**
 * Diálogo por campos. campos: { k, tipo: num|faixa|lista|caixa|cor|texto|area|custom|nota|sep, rotulo, … }.
 * `vivo(valores)` roda a cada mudança (prévia); devolve os valores ou null se cancelar.
 */
export function dialogo(host, { titulo, campos, valores = {}, ok = 'OK', vivo, previa = !!vivo, extra = [], larg, colunas }) {
  if (gravador.fila?.length) return Promise.resolve({ ...valores, ...gravador.fila.shift() });
  const diario = gravador.on;
  return new Promise((resolve) => {
    const v = { ...valores };
    let ver = previa, agendado = 0;
    const avisar = () => { if (!vivo) return; cancelAnimationFrame(agendado); agendado = requestAnimationFrame(() => vivo(ver ? v : null)); };
    const { no: corpo, nos, rever } = formulario(host, campos, v, avisar, colunas);
    const fim = (r) => { cancelAnimationFrame(agendado); removeEventListener('keydown', tecla, true); j.fechar(); if (r === null && vivo) vivo(null); if (r && diario) diario.push(JSON.parse(JSON.stringify(r))); resolve(r); };
    const botoes = [
      vivo ? caixa({ rotulo: 'Visualizar', valor: ver, on: (x) => { ver = x; avisar(); } }) : null, el('span', { class: 'grow' }),
      ...extra.map((x) => el('button', { class: 'btn', text: x.rotulo, onclick: () => { x.run(v, (k, y) => { v[k] = y; nos[k]?.definir?.(y); rever(); avisar(); }, fim); } })),
      el('button', { class: 'btn', text: 'Cancelar', onclick: () => fim(null) }),
      el('button', { class: 'btn primary', text: ok, onclick: () => fim(v) })].filter(Boolean);
    const j = janela(host, titulo, corpo, { botoes, larg });
    const tecla = (e) => {
      if (j.veu !== host.lastElementChild) return; // há outro diálogo por cima
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); fim(null); }
      else if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') { e.preventDefault(); e.stopImmediatePropagation(); e.target.blur?.(); fim(v); }
    };
    addEventListener('keydown', tecla, true);
    requestAnimationFrame(() => (corpo.querySelector('input:not([type=checkbox]):not([type=range]),select,textarea') || j.dlg.querySelector('.btn.primary'))?.focus());
    if (vivo && ver) avisar();
  });
}

/** Seletor de cores: campo saturação × brilho, matiz, HSB, RGB, Lab, CMYK e hexadecimal. */
export function seletorCor({ host, titulo = 'Seletor de cores', valor = '#000000', nenhuma = false, vivo }) {
  return new Promise((resolve) => {
    let [h, s, b] = rgb2hsb(...hex2rgb(valor));
    const campo = el('div', { class: 'es-sb', tabindex: '-1' }, el('i')), matiz = el('div', { class: 'es-mz' }, el('i'));
    const novo = el('span', { class: 'es-nova' }), velho = el('span', { class: 'es-nova', style: `background:${valor}` });
    const rgb = () => hsb2rgb(h, s, b);
    const hex = el('input', { class: 'es-hex', 'aria-label': 'Hexadecimal', maxlength: 7 });
    const C = {}; const campoN = (k, r, max, set) => (C[k] = num({ rotulo: r, min: k === 'a' || k === 'lb' ? -128 : 0, max, larg: 48, on: set }));
    const deRgb = (r, g, l) => { const n = rgb2hsb(r, g, l); if (n[1]) h = n[0]; s = n[1]; b = n[2]; pintar(); };
    const cm = (i) => (v) => { const c = rgb2cmyk(...rgb()); c[i] = v; deRgb(...cmyk2rgb(...c)); };
    const lb = (i) => (v) => { const c = rgb2lab(...rgb()); c[i] = v; deRgb(...lab2rgb(...c)); };
    const rg = (i) => (v) => { const c = rgb(); c[i] = v; deRgb(...c); };
    const cols = el('div', { class: 'es-cor-cols' },
      el('div', {}, campoN('H', 'H', 360, (v) => { h = v; pintar(); }), campoN('S', 'S', 100, (v) => { s = v; pintar(); }), campoN('B', 'B', 100, (v) => { b = v; pintar(); }), campoN('R', 'R', 255, rg(0)), campoN('G', 'G', 255, rg(1)), campoN('l', 'B', 255, rg(2))),
      el('div', {}, campoN('L', 'L', 100, lb(0)), campoN('a', 'a', 127, lb(1)), campoN('lb', 'b', 127, lb(2)), campoN('C', 'C', 100, cm(0)), campoN('M', 'M', 100, cm(1)), campoN('Y', 'Y', 100, cm(2)), campoN('K', 'K', 100, cm(3))));
    const pintar = () => {
      const c = rgb(), x = rgb2hex(...c), l = rgb2lab(...c), k = rgb2cmyk(...c);
      campo.style.setProperty('--h', rgb2hex(...hsb2rgb(h, 100, 100)));
      Object.assign(campo.firstChild.style, { left: s + '%', top: 100 - b + '%' }); matiz.firstChild.style.top = 100 - (h / 360) * 100 + '%';
      novo.style.background = x; if (document.activeElement !== hex) hex.value = x;
      const vs = { H: h, S: s, B: b, R: c[0], G: c[1], l: c[2], L: l[0], a: l[1], lb: l[2], C: k[0], M: k[1], Y: k[2], K: k[3] };
      for (const q in vs) C[q].definir(Math.round(vs[q]));
      vivo?.(x);
    };
    const arrastar = (n, f) => n.addEventListener('pointerdown', (e) => { n.setPointerCapture(e.pointerId); const g = (m) => { const r = n.getBoundingClientRect(); f(lim((m.clientX - r.left) / r.width, 0, 1), lim((m.clientY - r.top) / r.height, 0, 1)); pintar(); }; g(e); n.addEventListener('pointermove', g); n.addEventListener('pointerup', () => n.removeEventListener('pointermove', g), { once: true }); });
    arrastar(campo, (x, y) => { s = x * 100; b = 100 - y * 100; }); arrastar(matiz, (x, y) => { h = (1 - y) * 360; });
    hex.addEventListener('input', () => { if (/^#?[0-9a-f]{6}$/i.test(hex.value)) deRgb(...hex2rgb(hex.value)); });
    const fim = (r) => { removeEventListener('keydown', tecla, true); j.fechar(); resolve(r); };
    const tecla = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); fim(null); } else if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); fim(rgb2hex(...rgb())); } };
    const j = janela(host, titulo, el('div', { class: 'es-seletor' }, campo, matiz, el('div', { class: 'es-cor-lado' }, el('div', { class: 'es-novas', title: 'Nova e atual' }, novo, velho), cols, hex)), {
      botoes: [nenhuma ? el('button', { class: 'btn', text: 'Sem cor', onclick: () => fim('none') }) : null, el('span', { class: 'grow' }), el('button', { class: 'btn', text: 'Cancelar', onclick: () => fim(null) }), el('button', { class: 'btn primary', text: 'OK', onclick: () => fim(rgb2hex(...rgb())) })].filter(Boolean) });
    addEventListener('keydown', tecla, true);
    pintar();
  });
}

/** Editor de degradê: paradas arrastáveis. Clique na barra cria; arrastar para baixo tira; duplo clique muda a cor. */
export function editorDegrade({ valor, por, host }) {
  let ps = valor.map((x) => ({ ...x })), sel = 0;
  const barra = el('div', { class: 'es-dg-barra' }), marc = el('div', { class: 'es-dg-marcas' });
  const edt = el('div', { class: 'row', style: 'gap:8px' });
  const ord = () => [...ps].sort((a, b) => a.p - b.p);
  const avisa = () => { barra.style.setProperty('--g', cssDegrade(ord())); por(ord()); };
  const pintar = () => {
    clear(marc); clear(edt);
    ps.forEach((p, i) => {
      const m = el('button', { type: 'button', class: i === sel ? 'on' : '', style: `left:${p.p * 100}%;--c:${p.c}`, 'aria-label': `Cor em ${Math.round(p.p * 100)}%` });
      m.addEventListener('pointerdown', (e) => {
        e.preventDefault(); sel = i; m.setPointerCapture(e.pointerId); const r = barra.getBoundingClientRect(); let fora = false;
        const mv = (q) => { p.p = lim((q.clientX - r.left) / r.width, 0, 1); fora = q.clientY > r.bottom + 45 && ps.length > 2; m.style.left = p.p * 100 + '%'; m.style.opacity = fora ? 0.2 : 1; avisa(); };
        m.addEventListener('pointermove', mv);
        m.addEventListener('pointerup', () => { m.removeEventListener('pointermove', mv); if (fora) { ps.splice(i, 1); sel = 0; } pintar(); avisa(); }, { once: true });
      });
      m.addEventListener('dblclick', async () => { const c = await seletorCor({ host, valor: p.c }); if (c) { p.c = c; pintar(); avisa(); } });
      marc.append(m);
    });
    const p = ps[sel] || ps[0];
    edt.append(amostra({ rotulo: 'Cor', valor: p.c, host, on: (c) => { p.c = c; pintar(); avisa(); } }), num({ rotulo: 'Opacidade', valor: Math.round((p.a ?? 1) * 100), min: 0, max: 100, sufixo: '%', larg: 56, on: (v) => { p.a = v / 100; avisa(); } }),
      num({ rotulo: 'Local', valor: Math.round(p.p * 100), min: 0, max: 100, sufixo: '%', larg: 56, on: (v) => { p.p = v / 100; pintar(); avisa(); } }));
  };
  marc.addEventListener('pointerdown', (e) => { if (e.target !== marc) return; const r = barra.getBoundingClientRect(); ps.push({ p: lim((e.clientX - r.left) / r.width, 0, 1), c: (ps[sel] || ps[0]).c, a: 1 }); sel = ps.length - 1; pintar(); avisa(); });
  const n = el('div', { class: 'es-dg' }, barra, marc, edt);
  barra.style.setProperty('--g', cssDegrade(ord())); pintar();
  n.definir = (v) => { ps = v.map((x) => ({ ...x })); sel = 0; barra.style.setProperty('--g', cssDegrade(ord())); pintar(); };
  return n;
}
