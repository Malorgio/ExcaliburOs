// Escritório › Planilha: a tela completa (faixa, barra de fórmulas, grade, abas) sobre o motor isolado.
import { invoke, pickFile, pickSave } from '../../api.js';
import { el, clear, toast, errMsg, confirmBox, usarCss } from '../../util.js';
import { icon, iconBtn } from '../../icons.js';
import { popMenu } from '../../desktop/menu.js';
import { getAccount } from '../../desktop/lock.js';
import { colName } from '../sheet-core.js';
import { abrirMotor } from '../motor.js';
import { criarFaixa, abrirCaixa, flutuante, paleta, janela, resposta } from '../faixa-ui.js';
import { FAIXA } from './faixa.js';
import { MENUS, CAIXAS, parametros } from './menus.js';
import { formatarCelulas } from './formatar.js';
import { criarGrade, a1, faixaA1 } from './grade.js';
import { paraPt, paraMotor, entrada, nomePt, erroPt } from './formula.js';
import { lembrar } from '../../files/recentes.js';

export const ABRE = ['xlsx', 'xlsm', 'xltx', 'xlsb', 'xls', 'ods', 'csv', 'tsv'];
export const telas = new WeakMap(); // o autoteste lê o estado por aqui
const FORMATOS = [['General', 'Geral'], ['0.00', 'Número'], ['"R$" #,##0.00', 'Moeda'], ['_-"R$" * #,##0.00_-;-"R$" * #,##0.00_-;_-"R$" * "-"??_-;_-@_-', 'Contábil'], ['dd/mm/yyyy', 'Data abreviada'], ['dddd, d" de "mmmm" de "yyyy', 'Data completa'], ['hh:mm:ss', 'Hora'], ['0.00%', 'Porcentagem'], ['# ?/?', 'Fração'], ['0.00E+00', 'Científico'], ['@', 'Texto']];
const ESTILOS = [['Normal', 'Normal'], ['Good', 'Bom'], ['Bad', 'Ruim'], ['Neutral', 'Neutro'], ['Calculation', 'Cálculo'], ['Check Cell', 'Célula de verificação'], ['Input', 'Entrada'], ['Output', 'Saída'], ['Note', 'Nota'], ['Warning Text', 'Texto de aviso'], ['Title', 'Título'], ['Heading 1', 'Título 1'], ['Heading 2', 'Título 2'], ['Heading 3', 'Título 3'], ['Heading 4', 'Título 4'], ['Total', 'Total'], ...[1, 2, 3, 4, 5, 6].map((n) => [`Accent${n}`, `Ênfase ${n}`])];
const CATS = { financial: ['Financial'], logical: ['Logical'], text: ['Text'], dateTime: ['DateTime', 'DateAndTime'], lookupReference: ['LookupReference', 'Lookup', 'LookupRef'], mathTrig: ['MathTrig'] };
const CAT_PT = { Financial: 'Financeira', Logical: 'Lógica', Text: 'Texto', MathTrig: 'Matemática e trigonometria', Statistical: 'Estatística', Engineering: 'Engenharia', Information: 'Informações', Database: 'Banco de dados', Cube: 'Cubo', Web: 'Web', Compatibility: 'Compatibilidade' };
const SIMBOLOS = '€£¥¢§©®™°±×÷≈≠≤≥√∞∑∏∫πµΩαβγδεθλσφ←↑→↓↔✓✗★☆●○■□▲▼◆•…–—“”«»½¼¾¹²³ªº'.split('');
const MODELOS = {
  orcamento: ['Orçamento', [['Orçamento do mês'], [], ['Item', 'Previsto', 'Gasto', 'Diferença'], ['Moradia', 1800, 1800, '=B4-C4'], ['Mercado', 900, 840, '=B5-C5'], ['Transporte', 350, 410, '=B6-C6'], ['Saúde', 300, 180, '=B7-C7'], ['Lazer', 250, 290, '=B8-C8'], ['Total', '=SUM(B4:B8)', '=SUM(C4:C8)', '=SUM(D4:D8)']], 'A3:D9', 'B4:D9', 'A3:C8'],
  vendas: ['Vendas', [['Vendas por mês'], [], ['Mês', 'Produtos', 'Serviços', 'Total'], ...['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho'].map((m, i) => [m, 4200 + i * 310, 2600 + ((i * 470) % 900), `=B${i + 4}+C${i + 4}`]), ['Total', '=SUM(B4:B9)', '=SUM(C4:C9)', '=SUM(D4:D9)']], 'A3:D10', 'B4:D10', 'A3:C9'],
};
const CORES_REF = ['#3b6fb5', '#c0504d', '#7c5fa0', '#3f9a5c', '#d08a2e', '#2f8f9d'];
const G = (c) => `${c.metaKey ? 'm' : ''}${c.ctrlKey ? 'c' : ''}${c.altKey ? 'a' : ''}${c.shiftKey ? 's' : ''}`;
// [modificadores, tecla, comando, parâmetros]: m ⌘, c Control, a Option, s Shift
const ATALHOS = [['m', 'b', 'home.bold'], ['m', 'i', 'home.italic'], ['m', 'u', 'home.underline'], ['ms', 'x', 'home.strikethrough'], ['m', '5', 'home.strikethrough'], ['m', 'z', 'edit.undo'], ['m', 'y', 'edit.redo'], ['ms', 'z', 'edit.redo'], ['m', 'a', 'edit.selectAll'], ['m', 'd', 'edit.fillDown'], ['c', 'd', 'edit.fillDown'], ['m', 'r', 'edit.fillRight'], ['c', 'r', 'edit.fillRight'], ['m', 'e', 'edit.flashFill'],
  ['m', '1', 'd:formatar'], ['ma', 'v', 'd:colar'], ['mc', 'v', 'd:colar'], ['m', 'f', 'd:localizar'], ['c', 'h', 'd:substituir'], ['ms', 'h', 'd:substituir'], ['', 'f5', 'd:irpara'], ['c', 'g', 'd:irpara'], ['m', 'k', 'd:link'], ['m', 't', 'd:tabela'], ['c', 't', 'd:tabela'], ['ms', 'l', 'data.filter'], ['cs', 'l', 'data.filter'], ['', 'f7', 'd:ortografia'], ['s', 'f2', 'd:comentario'], ['s', 'f3', 'd:funcao'], ['', 'f9', 'formulas.calculateNow'], ['s', 'f9', 'formulas.calculateSheet'], ['c', '`', 'formulas.showFormulas'], ['c', 'f3', 'd:nomes'],
  ['s', 'f11', 'home.insertSheet'], ['c', 'pagedown', 'sheet.next'], ['c', 'pageup', 'sheet.previous'], ['a', 'arrowright', 'sheet.next'], ['a', 'arrowleft', 'sheet.previous'], ['ms', '+', 'd:inserircelulas'], ['c', '+', 'd:inserircelulas'], ['cs', '+', 'd:inserircelulas'], ['m', '-', 'd:excluircelulas'], ['c', '-', 'd:excluircelulas'], ['c', ' ', 'selection.column'], ['s', ' ', 'selection.row'], ['cs', '*', 'selection.currentRegion'], ['c', '.', 'selection.nextCorner'], ['c', '[', 'formulas.selectPrecedents'], ['c', ']', 'formulas.selectDependents'], ['m', '9', 'home.hideRows'], ['c', '9', 'home.hideRows'], ['c', '0', 'home.hideColumns'], ['mas', 'arrowright', 'data.group'], ['mas', 'arrowleft', 'data.ungroup'],
  ['cs', '!', 'home.numberFormat', { format: '#,##0.00' }], ['cs', '$', 'home.numberFormat', { format: FORMATOS[2][0] }], ['cs', '%', 'home.percent'], ['cs', '#', 'home.numberFormat', { format: 'dd/mm/yyyy' }], ['cs', '~', 'home.numberFormat', { format: 'General' }], ['ma', '0', 'home.borders', { preset: 'outside' }], ['ma', '-', 'home.borders', { preset: 'none' }], ['ms', 't', 'formulas.autoSum'], ['a', '=', 'formulas.autoSum'], ['', 'f11', 'insert.chart', { type: 'column' }]];

export async function criarPlanilha(root, opts = {}) {
  await usarCss('apps/escritorio');
  const m = await abrirMotor('planilha'); m.chamar('usuario', { nome: getAccount()?.name || '' }).catch(() => {});
  const S = { e: null, cel: null, paineis: [], ed: null, obj: null, caminho: null, refs: [], setas: [], funcoes: [], recentes: [], pos: null, tab: null };

  // ---------- motor
  /** Pede uma ação ao motor, mostra o erro e atualiza a tela. */
  async function agir(cmd, p = {}, { calado } = {}) {
    if (ESPECIAIS[cmd] && !p._cru) return ESPECIAIS[cmd](p);
    delete p._cru;
    if (p.cell === '@') p = { ...p, cell: a1(...S.e.selecao.ativa) };
    if (S.ed && !/^(selection|sheet\.(act|next|prev))/.test(cmd)) await confirmar(0, 0);
    if (S.obj) {
      const o = S.obj;
      if (/^chart\.|^shape\.|^wordArt\./.test(cmd)) p = o.tipo === 'chart' ? { chart: o.id, ...p } : { kind: 'shape', id: o.id, ...p };
      if (/^(arrange|control\.format)/.test(cmd)) p = { kind: o.tipo, id: o.id, ids: [o.id], ...p };
      if (/^slicer\./.test(cmd)) p = { slicer: o.id, ...p };
    }
    try { const r = await m.chamar(cmd, p); const lig = r?.on ?? r?.recording; if (typeof lig === 'boolean') (S.ligados ||= {})[cmd] = lig; await grade.atualizar(/^(selection|edit|sheet|formulas\.select|review\.(next|prev))/.test(cmd)); return r === undefined ? null : r; } catch (e) { if (!calado) toast(errMsg(e), true); await grade.atualizar(); return undefined; }
  }
  const selecionar = async (range, active) => {
    if (S.sel) { S.sel = [range, active]; return; } // arrasto rápido: manda só a última posição
    S.sel = [range, active];
    while (S.sel) { const [r, a] = S.sel; S.sel = null; S.ocupada = true; try { await m.chamar('selection.set', a ? { range: r, active: a } : { range: r }); } catch (e) { toast(errMsg(e), true); } S.ocupada = false; }
    await grade.atualizar();
  };

  // ---------- edição de célula
  const campo = el('textarea', { class: 'pl-campo', rows: 1, 'aria-label': 'Célula', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
  const fx = el('textarea', { class: 'pl-fx', rows: 1, 'aria-label': 'Barra de fórmulas', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
  const sug = el('div', { class: 'pl-sug', hidden: true }), bolha = el('div', { class: 'pl-bolha', hidden: true });
  const lista = el('button', { class: 'pl-lista', type: 'button', hidden: true, 'aria-label': 'Escolher da lista', title: 'Escolher da lista', onmousedown: (e) => e.preventDefault(), onclick: abrirLista }, icon('chevronDown', { size: 13 }));
  const nome = el('input', { class: 'pl-nome', 'aria-label': 'Caixa de nome', spellcheck: 'false', onfocus: (e) => e.target.select(), onkeydown: (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); irPara(nome.value); } if (e.key === 'Escape') foco(); } });
  const ativo = () => (document.activeElement === fx ? fx : campo);
  const foco = () => campo.focus({ preventScroll: true });

  function posCampo() {
    if (!S.e) return;
    const [x, y, w, h] = grade.naVista(S.ed?.caixa || S.e.caixaAtiva), k = grade.z(), s = campo.style, st = S.cel?.estilo;
    s.left = x + 'px'; s.top = y + 'px'; s.minWidth = w + 1 + 'px'; s.minHeight = h + 1 + 'px';
    if (S.ed) {
      s.fontSize = (st?.font.size || 11) * k + 'pt'; s.fontFamily = `'${String(st?.font.name || 'Calibri').replace(/[^\w\s-]/g, '')}',Carlito,sans-serif`; s.fontWeight = st?.font.bold ? 700 : 400;
      s.width = 'auto'; s.height = 'auto';
      s.width = Math.min(Math.max(w + 1, campo.scrollWidth + 10), grade.corpo.clientWidth - x - 6) + 'px'; s.height = Math.max(h + 1, campo.scrollHeight) + 'px';
    } else { s.width = w + 'px'; s.height = h + 'px'; }
    sug.style.left = x + 'px'; sug.style.top = y + campo.offsetHeight + 3 + 'px';
    lista.style.left = x + w + 1 + 'px'; lista.style.top = y + 'px';
    bolha.style.left = x + w + 22 + 'px'; bolha.style.top = y + 'px';
  }
  function editar(texto, modo, onde) {
    if (S.ed) return;
    if (S.e?.protegida && S.cel?.estilo?.protection?.locked) { toast('Esta célula está protegida.', true); return; }
    S.ed = { modo, cel: a1(...S.e.selecao.ativa), aba: S.e.aba, caixa: S.e.caixaAtiva, ref: null };
    campo.value = fx.value = texto;
    campo.classList.add('on');
    no.classList.add('editando');
    posCampo(); lista.hidden = true; bolha.hidden = true;
    const c = onde || campo; c.focus({ preventScroll: true }); c.setSelectionRange(texto.length, texto.length);
    digitou();
  }
  function encerrar() {
    S.ed = null; S.refs = []; campo.value = ''; campo.classList.remove('on'); no.classList.remove('editando'); sug.hidden = true;
    grade.selecao(); foco();
  }
  async function cancelar() { const ed = S.ed; encerrar(); fx.value = textoCel(); if (ed.aba !== S.e.aba) await agir('sheet.activate', { sheet: ed.aba }); posCampo(); }
  const textoCel = () => { const t = S.cel?.editar || ''; return t.startsWith('=') ? paraPt(t) : t; };
  /** Grava o que foi digitado. O passo seguinte entra na fila sem esperar, para a digitação rápida não se misturar. */
  async function confirmar(dr = 0, dc = 0, { todas, matriz } = {}) {
    const ed = S.ed; if (!ed) return true;
    let t = campo.value;
    if (/^=.*[^)]$/.test(t)) { const falta = (t.match(/\(/g) || []).length - (t.match(/\)/g) || []).length; if (falta > 0 && !/["]/.test(t)) t += ')'.repeat(falta); }
    const igual = ed.modo === 'edita' && t === ed.antes;
    encerrar();
    const outra = ed.aba !== S.e.aba;
    if (outra) m.chamar('sheet.activate', { sheet: ed.aba }).catch(() => {});
    const gravou = igual ? Promise.resolve() : todas ? m.chamar('range.fill', { input: entrada(t) }) : m.chamar('cell.set', { input: entrada(t), ...(matriz ? { array: true } : {}) });
    const andou = dr || dc ? passo(dr, dc) : null;
    try { await gravou; if (/^[=+-]/.test(t)) usou(t); } catch (e) {
      toast(errMsg(e), true);
      await andou; await m.chamar('selection.set', { range: ed.cel }).catch(() => {}); await grade.atualizar();
      editar(t, 'edita'); return false;
    }
    await andou; await grade.atualizar(true);
    return true;
  }
  const usou = (t) => { for (const [, f] of paraMotor(t).matchAll(/([A-Z][A-Z0-9.]+)\(/g)) S.recentes = [f, ...S.recentes.filter((x) => x !== f)].slice(0, 10); };
  /** Enter/Tab: dentro de uma seleção anda por ela; fora, desce ou vai para o lado. */
  function passo(dr, dc) {
    const uma = S.e.selecao.areas.length === 1 && S.e.caixas[0].join() === S.e.caixaAtiva.join();
    if (!uma) return m.chamar('selection.next', { forward: dr + dc > 0, byRow: !!dc }).catch(() => {});
    if (dc) { S.tab = (S.tab || 0) + dc; } else if (S.tab) { dc = -S.tab; S.tab = 0; }
    return m.chamar('selection.move', { dr, dc }).catch(() => {});
  }

  // ---------- fórmulas: sugestões, referências com o mouse, F4
  const ehForm = () => S.ed && /^[=+]/.test(campo.value);
  function digitou() {
    posCampo();
    if (!ehForm()) { sug.hidden = true; if (S.refs.length) { S.refs = []; grade.selecao(); } return; }
    const c = ativo(), antes = c.value.slice(0, c.selectionStart);
    const p = /(?:^|[=(;,+\-*/^&<>\s])([\p{L}][\p{L}\d.]*)$/u.exec(antes), dentro = /([\p{L}][\p{L}\d.]*)\(([^()]*)$/u.exec(antes);
    const semA = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
    const ach = p && !/^[A-Z]{1,3}\d+$/i.test(p[1]) ? S.funcoes.filter((f) => semA(f.pt).startsWith(semA(p[1]))).slice(0, 9) : [];
    clear(sug);
    if (ach.length) {
      S.sugI = 0;
      sug.append(...ach.map((f, i) => el('button', { type: 'button', class: i ? '' : 'on', onmousedown: (e) => { e.preventDefault(); usaSug(f); } }, el('strong', { text: f.pt }), el('small', { text: f.desc }))));
      sug._l = ach; sug._p = p[1]; sug.hidden = false;
    } else {
      sug._l = null;
      const f = dentro && S.funcoes.find((x) => x.pt === dentro[1].toUpperCase());
      if (f) { const n = dentro[2].split(';').length - 1, [cab, args] = f.ass.split('('); sug.append(el('p', {}, cab + '(', args.replace(/\)$/, '').split('; ').flatMap((a, i, l) => [el('span', { class: i === Math.min(n, l.length - 1) ? 'on' : '', text: a }), i < l.length - 1 ? '; ' : '']), ')')); }
      sug.hidden = !f;
    }
    clearTimeout(S.tRef); S.tRef = setTimeout(marcarRefs, 90);
  }
  function usaSug(f) { const c = ativo(), i = c.selectionStart; c.setRangeText(f.pt + '(', i - sug._p.length, i, 'end'); (c === fx ? campo : fx).value = c.value; digitou(); }
  async function marcarRefs() {
    if (!ehForm()) return;
    const rs = [...new Set([...campo.value.replace(/"[^"]*"/g, '').matchAll(/(?:^|[^!\w$'])(\$?[A-Z]{1,3}\$?\d{1,7}(?::\$?[A-Z]{1,3}\$?\d{1,7})?)(?![\w(])/gi)].map((x) => x[1].toUpperCase()))].slice(0, 12);
    const l = rs.length ? await m.chamar('lugar', { areas: rs }).catch(() => []) : [];
    if (!ehForm()) return;
    S.refs = l.map((b, i) => [b, CORES_REF[i % CORES_REF.length]]).filter(([b]) => b); grade.selecao();
  }
  const podeRef = () => { if (!ehForm()) return false; const c = ativo(), a = c.value.slice(0, c.selectionStart); return (S.ed.ref && S.ed.ref[1] === c.selectionStart) || /[=(;,+\-*/^&<>:{\\]\s*$/.test(a); };
  function porRef(t) {
    const c = ativo(), o = c === fx ? campo : fx, [i, f] = S.ed.ref && S.ed.ref[1] === c.selectionStart ? S.ed.ref : [c.selectionStart, c.selectionEnd];
    const aba = S.e.aba !== S.ed.aba ? `${/^[\p{L}_]\w*$/u.test(S.e.abas[S.e.aba].nome) ? S.e.abas[S.e.aba].nome : `'${S.e.abas[S.e.aba].nome.replace(/'/g, "''")}'`}!` : '';
    c.setRangeText(aba + t, i, f, 'end'); o.value = c.value; S.ed.ref = [i, i + aba.length + t.length]; digitou();
  }
  function f4() {
    const c = ativo(), i = c.selectionStart;
    for (const r of c.value.matchAll(/\$?[A-Z]{1,3}\$?\d+/gi)) if (i >= r.index && i <= r.index + r[0].length) {
      const [, a, b, d, e] = /(\$?)([A-Z]+)(\$?)(\d+)/i.exec(r[0]), n = a && d ? `${b}$${e}` : d ? `$${b}${e}` : a ? b + e : `$${b}$${e}`;
      c.setRangeText(n, r.index, r.index + r[0].length, 'end'); (c === fx ? campo : fx).value = c.value; digitou(); return;
    }
  }

  // ---------- mouse na grade
  const doGrade = {
    agir, selecionar, posCampo, foco, ocupado: () => m.ocupado(), buscar: (paineis) => m.chamar('tela', { paineis }).catch((e) => { toast(errMsg(e), true); return null; }), objetos: () => m.chamar('objetos').catch(() => []),
    camadas: () => [campo, lista, bolha, sug], pronto, mudouObjeto: () => faixa.mostrar(contextos()),
    refCabecalho: (r) => podeRef() && porRef(r), filtro: abrirFiltro,
    baixo(e, [l, c]) {
      if (S.ferramenta === 'caneta') return tracar(e);
      if (S.ed) {
        if (podeRef()) {
          const ini = [l, c]; let ult = '';
          const por = (x) => { const r = faixaA1(ini, x); if (r !== ult) porRef(ult = r); };
          por(ini); grade.arrastar(e, (v) => por(grade.em(v))); return;
        }
        e.preventDefault(); confirmar(0, 0).then((ok) => ok && doGrade.baixo(e, [l, c])); return;
      }
      e.preventDefault(); foco();
      if (e.button === 2) { if (!S.e.selecao.areas.some((r) => l >= r[0] && l <= r[2] && c >= r[1] && c <= r[3])) selecionar(a1(l, c)); return; }
      if (e.button) return;
      if (e.target.closest?.('.pl-alca')) return preencher(e);
      if (e.target.closest?.('.pl-marca')) { selecionar(a1(l, c)).then(() => agir('cell.toggleCheckbox')); return; }
      if (e.metaKey && e.target.closest?.('.link')) { selecionar(a1(l, c)).then(abrirLink); return; }
      if (naBorda(e)) return moverArea(e);
      const at = e.shiftKey ? S.e.selecao.ativa : [l, c], antes = e.metaKey ? S.e.selecao.nome + ',' : '';
      S.tab = 0; let ult = '';
      const sel = (x) => { const r = antes + faixaA1(at, x); if (r !== ult) selecionar(ult = r, a1(...at)); };
      sel([l, c]);
      grade.arrastar(e, (v) => sel(grade.em(v)), () => { if (S.pincel) aplicarPincel(); });
    },
    duplo() { if (!S.ferramenta) comecarEdicao(); },
    preencherAteFim: async () => { const [l0, c0, l1, c1] = S.e.selecao.areas[0], viz = S.paineis[0].celulas.filter((o) => o.c === c0 - 1 && o.t && o.l > l1).map((o) => o.l).sort((a, b) => a - b); let f = l1; for (const l of viz) { if (l === f + 1) f = l; else break; } if (f > l1) await agir('edit.autoFill', { source: faixaA1([l0, c0], [l1, c1]), target: faixaA1([l0, c0], [f, c1]) }); },
    contexto, abrirObjeto,
  };
  function naBorda(e) {
    if (S.e.caixas.length !== 1) return false;
    const [x, y] = grade.ponto(e), [a, b, w, h] = S.e.caixas[0], t = 3 / grade.z();
    return x > a - t && x < a + w + t && y > b - t && y < b + h + t && (Math.abs(x - a) < t || Math.abs(x - a - w) < t || Math.abs(y - b) < t || Math.abs(y - b - h) < t);
  }
  // a resposta pode chegar depois de soltar o mouse: sem isso, a moldura ficaria na tela
  async function puxar(area) {
    const n = (S.puxando = (S.puxando || 0) + 1), b = area && (await m.chamar('lugar', { areas: [area] }).catch(() => []))[0];
    if (n === S.puxando) { S.puxa = b || null; grade.selecao(); }
  }
  function preencher(e) {
    const [l0, c0, l1, c1] = S.e.selecao.areas[0]; let alvo = null;
    grade.arrastar(e, (v) => {
      const [l, c] = grade.em(v), dl = l > l1 ? l - l1 : l < l0 ? l - l0 : 0, dc = c > c1 ? c - c1 : c < c0 ? c - c0 : 0;
      alvo = !dl && !dc ? null : Math.abs(dl) >= Math.abs(dc) ? faixaA1([Math.min(l0, l), c0], [Math.max(l1, l), c1]) : faixaA1([l0, Math.min(c0, c)], [l1, Math.max(c1, c)]);
      puxar(alvo);
    }, async (v) => { puxar(null); if (alvo) { await agir('edit.autoFill', { source: faixaA1([l0, c0], [l1, c1]), target: alvo, mode: v.metaKey || v.altKey ? 'copy' : 'series' }); selecionar(alvo, a1(l0, c0)); } else grade.selecao(); });
  }
  function moverArea(e) {
    const [l0, c0, l1, c1] = S.e.selecao.areas[0], [li, ci] = grade.em(e); let para = null;
    grade.arrastar(e, (v) => {
      const [l, c] = grade.em(v), a = Math.max(0, l0 + l - li), b = Math.max(0, c0 + c - ci);
      para = a === l0 && b === c0 ? null : [a, b];
      puxar(para && faixaA1(para, [a + l1 - l0, b + c1 - c0]));
    }, async () => {
      puxar(null); if (!para) return grade.selecao();
      const p = { to: a1(...para) };
      try { await m.chamar('range.move', p); } catch (er) { if (/replac|overwrit|data/i.test(String(er.message)) || /recusou/.test(er.message)) { if (await confirmBox('Já há dados nesse lugar. Substituir?', { ok: 'Substituir' })) await m.chamar('range.move', { ...p, overwrite: true }).catch((x) => toast(errMsg(x), true)); } else toast(errMsg(er), true); }
      grade.atualizar();
    });
  }
  function tracar(e) { S.traco = [grade.ponto(e)]; grade.arrastar(e, (v) => { S.traco.push(grade.ponto(v)); grade.selecao(); }, () => { const points = S.traco; S.traco = null; if (points.length > 1) agir('draw.stroke', { points, color: S.corCaneta || '#20242B', width: 2 }); }); }

  // ---------- teclado
  function comecarEdicao(onde) { editar(textoCel(), 'edita', onde); if (S.ed) S.ed.antes = textoCel(); }
  campo.addEventListener('input', () => {
    if (!S.ed) { const t = campo.value; if (!t) return; campo.value = ''; if (campo._compondo) { campo.value = t; S.ed = { modo: 'digita', cel: a1(...S.e.selecao.ativa), aba: S.e.aba, caixa: S.e.caixaAtiva }; campo.classList.add('on'); no.classList.add('editando'); } else editar(t, 'digita'); }
    if (S.ed) { S.ed.ref = null; fx.value = campo.value; digitou(); }
  });
  campo.addEventListener('compositionstart', () => { campo._compondo = true; });
  campo.addEventListener('compositionend', () => { campo._compondo = false; });
  fx.addEventListener('input', () => { S.ed.ref = null; campo.value = fx.value; digitou(); });
  fx.addEventListener('focus', () => { if (!S.ed) { const i = fx.selectionStart; comecarEdicao(fx); fx.setSelectionRange(i, i); } });
  function tecla(e) {
    if (e.isComposing || e.keyCode === 229) return;
    const k = e.key.toLowerCase(), g = G(e), para = () => { e.preventDefault(); e.stopPropagation(); };
    if (S.ed) {
      if (!sug.hidden && sug._l) {
        if (k === 'arrowdown' || k === 'arrowup') { para(); S.sugI = (S.sugI + (k === 'arrowdown' ? 1 : -1) + sug._l.length) % sug._l.length; [...sug.children].forEach((b, i) => b.classList.toggle('on', i === S.sugI)); return; }
        if (k === 'tab') { para(); return usaSug(sug._l[S.sugI]); }
        if (k === 'escape') { para(); sug.hidden = true; sug._l = null; return; }
      }
      if (k === 'escape') { para(); return void cancelar(); }
      if (k === 'enter') {
        para();
        if (e.altKey || (e.ctrlKey && e.metaKey)) { const c = ativo(); c.setRangeText('\n', c.selectionStart, c.selectionEnd, 'end'); (c === fx ? campo : fx).value = c.value; return digitou(); }
        return void (g === 'ms' || g === 'cs' ? confirmar(0, 0, { matriz: true }) : g === 'c' || g === 'm' ? confirmar(0, 0, { todas: true }) : confirmar(e.shiftKey ? -1 : 1, 0));
      }
      if (k === 'tab') { para(); return void confirmar(0, e.shiftKey ? -1 : 1); }
      if (k === 'f4' || (g === 'm' && k === 't')) { para(); return f4(); }
      if (k === 'f2') { para(); S.ed.modo = 'edita'; return; }
      const seta = { arrowup: [-1, 0], arrowdown: [1, 0], arrowleft: [0, -1], arrowright: [0, 1] }[k];
      if (seta && S.ed.modo === 'digita' && !g && document.activeElement === campo) {
        para();
        if (podeRef()) { const b = S.ed.alvo && S.ed.ref ? S.ed.alvo : S.e.selecao.ativa; S.ed.alvo = [Math.max(0, b[0] + seta[0]), Math.max(0, b[1] + seta[1])]; return porRef(a1(...S.ed.alvo)); }
        return void confirmar(...seta);
      }
      e.stopPropagation();
      return;
    }
    if (document.activeElement !== campo) return;
    if (S.obj && (k === 'backspace' || k === 'delete')) { para(); const o = S.obj; S.obj = null; return void agir('object.delete', { kind: o.tipo, id: o.id }).then(() => faixa.mostrar(contextos())); }
    if (k === 'escape') { para(); S.copia = null; S.obj = null; S.pincel = false; S.ferramenta = null; no.classList.remove('lapis'); m.chamar('edit.clearClipboard').catch(() => {}); grade.selecao(); grade.desenharObjetos(); return faixa.mostrar(contextos()); }
    if (g === 'm' && k === 'c') { para(); return void agir('edit.copy'); }
    if (g === 'm' && k === 'x') { para(); return void agir('edit.cut'); }
    if (g === 'm' && k === 's') { para(); return void salvar(); }
    if (g === 'ms' && k === 's') { para(); return void salvar(true); }
    if (g === 'm' && k === 'o') { para(); return void escolherArquivo(); }
    if (g === 'm' && k === 'p') { para(); return void imprimir(); }
    if (g === 'c' && k === ';') { para(); return editar(new Date().toLocaleDateString('pt-BR'), 'digita'); }
    if (g === 'cs' && (k === ':' || k === ';')) { para(); return editar(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }), 'digita'); }
    if (k === 'f2' && !g || (g === 'c' && k === 'u')) { para(); return comecarEdicao(); }
    const at = ATALHOS.find(([x, t]) => x === g && t === k);
    if (at) { para(); return void (at[2].startsWith('d:') ? caixa(at[2].slice(2)) : agir(at[2], { ...at[3] })); }
    const seta = { arrowup: [-1, 0], arrowdown: [1, 0], arrowleft: [0, -1], arrowright: [0, 1] }[k];
    if (seta) { para(); S.tab = 0; return void agir('selection.move', { dr: seta[0], dc: seta[1], extend: e.shiftKey, jump: e.metaKey || e.ctrlKey }); }
    const s = e.shiftKey, anda = (p) => { para(); S.tab = 0; agir('selection.move', { dr: 0, dc: 0, extend: s, ...p }); };
    if (k === 'pagedown') return anda({ dr: grade.paginas() });
    if (k === 'pageup') return anda({ dr: -grade.paginas() });
    if (k === 'home') { para(); const [l] = S.e.selecao.ativa; return void (e.metaKey || e.ctrlKey ? selecionar('A1') : s ? selecionar(faixaA1(S.e.selecao.ativa, [l, 0]), a1(...S.e.selecao.ativa)) : selecionar(a1(l, 0))); }
    if (k === 'end') { para(); return void agir('edit.goToSpecial', { kind: 'lastCell' }); }
    if (k === 'enter' || k === 'tab') { para(); const d = s ? -1 : 1; return void passo(k === 'enter' ? d : 0, k === 'tab' ? d : 0).then(() => grade.atualizar(true)); }
    if (k === 'backspace' || k === 'delete') { para(); return void (k === 'backspace' ? editar('', 'digita') : agir('edit.clearContents')); }
    if (k === ' ' && !g && S.paineis.some((p) => p.celulas.some((o) => o.marca != null && o.l === S.e.selecao.ativa[0] && o.c === S.e.selecao.ativa[1]))) { para(); return void agir('cell.toggleCheckbox'); }
  }
  campo.addEventListener('keydown', tecla); fx.addEventListener('keydown', tecla);
  campo.addEventListener('paste', (e) => { if (S.ed) return; e.preventDefault(); colar(e.clipboardData.getData('text/plain'), e.clipboardData.getData('text/html')); });

  // ---------- área de transferência
  async function copiar(corta) {
    try {
      const r = await m.chamar(corta ? 'edit.cut' : 'edit.copy', { html: true });
      S.texto = r.text; await m.copiar(r.text, r.html);
      S.copia = (await m.chamar('lugar', { areas: [String(r.range).replace(/^.*!/, '')] }))[0]; grade.selecao();
    } catch (e) { toast(errMsg(e), true); }
  }
  const norma = (t) => String(t || '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
  async function colar(text, html) {
    const interno = S.texto != null && norma(text) === norma(S.texto);
    if (!interno && !text && !html) return toast('Não há nada para colar.');
    // fora do app, números e datas chegam no formato brasileiro
    const pt = (t) => t.split('\n').map((l) => l.split('\t').map((c) => (/^[=+]/.test(c) ? c : entrada(c))).join('\t')).join('\n');
    await agir('edit.paste', interno ? { _cru: 1 } : { text: pt(norma(text)), ...(html && /<table/i.test(html) && /x:num|sdval/i.test(html) ? { html } : {}), _cru: 1 });
    if (S.copia && !interno) S.copia = null;
  }
  async function aplicarPincel() { const fica = S.pincel === 'fixo'; if (!fica) S.pincel = false; await agir('edit.formatPainter', { apply: S.e.selecao.nome, _cru: 1 }); faixa.marcar(); }

  // ---------- comandos que a tela resolve
  const setas = (tipo) => async () => {
    const cel = a1(...S.e.selecao.ativa);
    try {
      const r = await m.chamar(tipo, {}), aba = S.e.abas[S.e.aba].nome, daqui = r.filter((x) => x.sheet === aba).map((x) => x.range || x.cell);
      if (!r.length) return toast(tipo.endsWith('Precedents') ? 'Esta célula não usa outras células.' : 'Nenhuma fórmula usa esta célula.');
      const [eu, ...l] = await m.chamar('lugar', { areas: [cel, ...daqui] });
      S.setas.push(...l.filter(Boolean).map((b) => (tipo.endsWith('Precedents') ? [b, eu] : [eu, b]))); grade.selecao();
      if (daqui.length < r.length) toast('Há referências em outras planilhas.');
    } catch (e) { toast(errMsg(e), true); }
  };
  const ferramenta = (f) => () => { S.ferramenta = S.ferramenta === f ? null : f; no.classList.toggle('lapis', !!S.ferramenta); faixa.marcar(); };
  const ESPECIAIS = {
    'edit.copy': () => copiar(false), 'edit.cut': () => copiar(true),
    'edit.paste': async () => (S.copia ? agir('edit.paste', { _cru: 1 }) : colar(await invoke('office_paste').catch(() => ''), '')),
    'edit.formatPainter': async () => { S.pincel = S.pincel ? false : 'uma'; if (S.pincel) await m.chamar('edit.formatPainter', {}).catch((e) => { S.pincel = false; toast(errMsg(e), true); }); faixa.marcar(); },
    'formulas.tracePrecedents': setas('formulas.tracePrecedents'), 'formulas.traceDependents': setas('formulas.traceDependents'), 'formulas.removeArrows': () => { S.setas = []; grade.selecao(); },
    'draw.pen': ferramenta('caneta'), 'draw.eraser': ferramenta('borracha'), 'draw.lasso': () => { S.ferramenta = null; no.classList.remove('lapis'); faixa.marcar(); toast('Clique num desenho para selecionar.'); },
    'review.showComments': painelNotas, 'review.showAllNotes': painelNotas, 'pivot.fieldList': painelDinamica,
    'insert.textBox': async () => { const r = await agir('insert.textBox', { text: 'Texto', _cru: 1 }); if (r !== undefined) toast('Clique duas vezes na caixa para escrever.'); },
    'home.accounting': (p) => agir('home.numberFormat', { format: `_-"${p.symbol || 'R$'}" * #,##0.00_-;-"${p.symbol || 'R$'}" * #,##0.00_-;_-"${p.symbol || 'R$'}" * "-"??_-;_-@_-` }),
    'view.ruler': () => { no.classList.toggle('regua'); faixa.marcar(); },
    'view.formulaBar': () => { no.classList.toggle('sem-fx'); faixa.marcar(); },
  };
  async function abrirLink() { const l = S.cel?.link; if (!l) return; if (/^(https?|mailto):/i.test(l)) { if (await confirmBox(`Abrir ${l}?`, { ok: 'Abrir', danger: false })) (opts.navigate || (() => toast('Abra o link pela janela do Navegador.')))(l); } else agir('link.open', {}); }
  async function irPara(t) { t = t.trim(); if (!t) return foco(); const r = await agir('edit.goTo', { reference: t.toUpperCase() }, { calado: true }); if (r === undefined && /^[\p{L}_][\p{L}\d_.]*$/u.test(t)) await agir('formulas.defineName', { name: t }); foco(); }

  // ---------- caixas de diálogo
  const ctxCaixa = {
    chamar: (cmd, p) => m.chamar(cmd, p), depois: () => grade.atualizar(true), foco, importar: m.importar, parametros,
    padrao: (tipo) => (tipo === 'area' ? S.e.selecao.nome : tipo === 'cel' ? a1(...S.e.selecao.ativa) : ''),
  };
  function caixa(nomeC, p) {
    if (nomeC === 'funcao') return caixaFuncao();
    if (nomeC === 'formatar') return S.cel && formatarCelulas({ ...ctxCaixa, estilo: S.cel.estilo, area: S.e.selecao.nome, fontes: [...NOMES_FONTES].sort((a, b) => a.localeCompare(b)) }, p?.aba);
    if (nomeC === 'grafico') return null;
    const d = CAIXAS[nomeC];
    if (!d) return toast('Ainda não disponível.');
    const o = S.obj, mais = o && /^(chart|shape)\./.test(d.c) ? { chart: o.id } : o && /^control\./.test(d.c) ? { id: o.id } : {};
    return abrirCaixa(d, nomeC === 'dinamica' ? { ...ctxCaixa, depois: async () => { await grade.atualizar(true); painelDinamica({ refaz: true }); } } : ctxCaixa, { ...mais, ...p });
  }
  function caixaFuncao(cat) {
    const busca = el('input', { type: 'search', placeholder: 'Procurar função ou o que ela faz', 'aria-label': 'Procurar função' }), sel = el('select', { 'aria-label': 'Categoria' }, el('option', { value: '', text: 'Todas' }), [...new Set(S.funcoes.map((f) => f.cat))].map((c) => el('option', { value: c, text: CAT_PT[c] || { DateTime: 'Data e hora', LookupReference: 'Pesquisa e referência' }[c] || c, selected: c === cat })));
    const l = el('div', { class: 'pl-funcoes' }), det = el('p', { class: 'muted' }); let esc = null;
    const pinta = () => { const q = busca.value.toLowerCase(); clear(l).append(...S.funcoes.filter((f) => (!sel.value || f.cat === sel.value) && (!q || f.pt.toLowerCase().includes(q) || f.en.toLowerCase().includes(q) || f.desc.toLowerCase().includes(q))).map((f) => el('button', { type: 'button', class: f === esc ? 'on' : '', text: f.pt, onclick: (e) => { esc = f; l.querySelector('.on')?.classList.remove('on'); e.currentTarget.classList.add('on'); det.textContent = `${f.ass} — ${f.desc}`; }, ondblclick: () => usar(fechar) }))); };
    const usar = (f) => { if (!esc) return; f(); porFuncao(esc); };
    busca.oninput = sel.onchange = pinta; pinta();
    const fechar = janela('Inserir função', el('div', { class: 'col' }, busca, sel, l, det), [{ t: 'Inserir', principal: true, f: usar }], { aoFechar: foco });
  }
  function porFuncao(f) { const t = f.pt + '('; if (S.ed) { const c = ativo(); c.setRangeText(t, c.selectionStart, c.selectionEnd, 'end'); (c === fx ? campo : fx).value = c.value; digitou(); } else editar('=' + t, 'digita'); }

  // ---------- menus que dependem do estado
  function menu(n, i) {
    if (n === 'fn') { const k = i.id.split('.')[1], l = k === 'recentlyUsed' ? S.recentes.map((x) => S.funcoes.find((f) => f.en === x)).filter(Boolean) : S.funcoes.filter((f) => (CATS[k] || []).includes(f.cat)); return l.map((f) => [f.pt, () => porFuncao(f)]).sort((a, b) => a[0].localeCompare(b[0])); }
    if (n === 'fnmais') return [...new Set(S.funcoes.map((f) => f.cat))].filter((c) => !Object.values(CATS).flat().includes(c)).map((c) => [CAT_PT[c] || c, S.funcoes.filter((f) => f.cat === c).map((f) => [f.pt, () => porFuncao(f)])]);
    if (n === 'usarnome') return S.nomes.map((x) => [x, () => (S.ed ? porRef(x) : editar('=' + x, 'digita'))]);
    if (n === 'janelas') return S.janelas.map((w) => [w.title, 'window.activate', { window: w.window }]);
    return MENUS[n];
  }
  async function contexto(e, onde, i) {
    const x = e.clientX, y = e.clientY, M = (l) => popMenu(x, y, faixa.itensMenu(l), { onClose: foco });
    if (onde === 'objeto') return M([['Excluir', 'object.delete', { kind: S.obj.tipo, id: S.obj.id }], 'sep', ['Trazer para a frente', 'arrange.bringForward', { toFront: true }], ['Enviar para trás', 'arrange.sendBackward', { toBack: true }], ['Mover e dimensionar com as células', 'object.setAnchorMode', { kind: S.obj.tipo, id: S.obj.id, mode: 'moveAndSize' }], ['Não mover nem dimensionar', 'object.setAnchorMode', { kind: S.obj.tipo, id: S.obj.id, mode: 'absolute' }], ...(S.obj.tipo === 'chart' ? ['sep', ['Alterar tipo de gráfico', MENUS.tipo], ['Selecionar dados…', 'd:fonte']] : S.obj.tipo === 'control' ? ['sep', ['Propriedades…', 'd:controle']] : [])]);
    const clip = [['Recortar', 'edit.cut'], ['Copiar', 'edit.copy'], ['Colar', 'edit.paste'], ['Colar especial…', 'd:colar'], 'sep'];
    if (onde === 'coluna' || onde === 'linha') {
      const col = onde === 'coluna', nm = col ? colName(i) : i + 1, dentro = S.e.selecao.areas.some((r) => i >= r[col ? 1 : 0] && i <= r[col ? 3 : 2] && (col ? r[2] > 1e6 : r[3] > 16e3));
      if (!dentro) await selecionar(`${nm}:${nm}`);
      return M([...clip, ...(col ? [['Inserir', 'home.insertColumns'], ['Excluir', 'home.deleteColumns'], ['Limpar conteúdo', 'edit.clearContents'], 'sep', ['Largura da coluna…', 'd:largura'], ['Ajustar ao conteúdo', 'home.autofitColumnWidth'], ['Ocultar', 'home.hideColumns'], ['Reexibir', 'home.unhideColumns']] : [['Inserir', 'home.insertRows'], ['Excluir', 'home.deleteRows'], ['Limpar conteúdo', 'edit.clearContents'], 'sep', ['Altura da linha…', 'd:altura'], ['Ajustar ao conteúdo', 'home.autofitRowHeight'], ['Ocultar', 'home.hideRows'], ['Reexibir', 'home.unhideRows']])]);
    }
    return M([...clip, ['Inserir…', 'd:inserircelulas'], ['Excluir…', 'd:excluircelulas'], ['Limpar conteúdo', 'edit.clearContents'], ['Inserir células copiadas', 'home.insertCopiedCells'], 'sep', ['Filtrar e classificar', MENUS.classificar], ['Novo comentário…', 'd:comentario'], ['Nova anotação…', 'd:anotacao'], ...(S.cel?.nota ? [['Excluir comentário', 'review.deleteComment']] : []), 'sep', ['Formatar células…', 'd:formatar'], ['Definir nome…', 'd:nome'], ['Link…', 'd:link'], ...(S.cel?.link ? [['Abrir link', abrirLink], ['Remover link', 'edit.clearHyperlinks']] : []), ...(S.e.dinamica ? ['sep', ['Atualizar tabela dinâmica', 'pivot.refresh'], ['Mostrar detalhes', 'pivot.showDetails']] : [])]);
  }
  function abrirObjeto(o) {
    if (!o) return;
    const t = (tit, v, cmd, p) => abrirCaixa({ t: tit, c: cmd, f: [[p, 'Texto', 'longo', v]] }, ctxCaixa, { id: o.id });
    if (o.tipo === 'equation') return t('Editar equação', o.texto, 'equation.edit', 'latex');
    if (o.forma === 'TextBox') return t('Caixa de texto', o.texto, 'shape.setText', 'text');
    if (o.forma === 'WordArt') return t('Texto decorativo', o.texto, 'wordArt.set', 'text');
    if (o.tipo === 'chart') return abrirCaixa({ t: 'Gráfico', c: 'chart.set', f: [['title', 'Título', 'txt'], ['legend', 'Legenda', 'op', 'bottom', [['none', 'Nenhuma'], ['bottom', 'Embaixo'], ['top', 'Em cima'], ['left', 'À esquerda'], ['right', 'À direita']]]] }, ctxCaixa, { chart: o.id });
    if (o.tipo === 'control') return caixa('controle');
    if (o.tipo === 'image') return abrirCaixa({ t: 'Excluir imagem?', c: 'object.delete', f: [] }, ctxCaixa, { kind: 'image', id: o.id });
  }
  async function abrirLista() {
    const r = await m.chamar('data.validationList', {}).catch((e) => { toast(errMsg(e), true); return null; });
    if (r) { const b = lista.getBoundingClientRect(); popMenu(b.left - 120, b.bottom + 2, r.items.slice(0, 300).map((x) => ({ label: String(x), action: () => agir('cell.set', { input: String(x) }) })), { onClose: foco }); }
  }
  async function abrirFiltro(l, c, alvo) {
    const r = await m.chamar('filtro', { l, c }).catch((e) => { toast(errMsg(e), true); return null; }); if (!r) return;
    const col = colName(c), vazio = (t) => t === '' || /^\(blanks?\)$/i.test(t), est = new Map(r), busca = el('input', { type: 'search', placeholder: 'Pesquisar', 'aria-label': 'Pesquisar valores' }), li = el('div', { class: 'pl-valores' });
    const pinta = () => { const q = busca.value.toLowerCase(), vis = r.filter(([t]) => t.toLowerCase().includes(q)); clear(li).append(el('label', {}, el('input', { type: 'checkbox', checked: vis.every(([t]) => est.get(t)), onchange: (e) => { vis.forEach(([t]) => est.set(t, e.target.checked)); pinta(); } }), '(Selecionar tudo)'), ...vis.slice(0, 1000).map(([t]) => el('label', {}, el('input', { type: 'checkbox', checked: est.get(t), onchange: (e) => est.set(t, e.target.checked) }), vazio(t) ? '(Vazias)' : t))); };
    const por = (p) => { fechar(); agir('data.filterBy', { column: col, ...p }); }, ord = (o) => async () => { fechar(); await selecionar(a1(l, c)); agir(o); };
    const op = el('select', { 'aria-label': 'Condição' }, [['=', 'é igual a'], ['<>', 'é diferente de'], ['>', 'é maior que'], ['>=', 'é maior ou igual a'], ['<', 'é menor que'], ['<=', 'é menor ou igual a'], ['contains', 'contém'], ['beginsWith', 'começa com'], ['endsWith', 'termina com']].map(([v, t]) => el('option', { value: v, text: t }))), val = el('input', { type: 'text', 'aria-label': 'Valor' });
    busca.oninput = pinta; pinta();
    const fechar = flutuante(alvo, el('div', { class: 'pl-menufiltro' }, el('button', { class: 'it', text: 'Classificar de A a Z', onclick: ord('data.sortAscending') }), el('button', { class: 'it', text: 'Classificar de Z a A', onclick: ord('data.sortDescending') }), el('button', { class: 'it', text: 'Limpar filtro desta coluna', onclick: () => por({ clear: true }) }), el('div', { class: 'row' }, op, val, el('button', { class: 'btn', text: 'Filtrar', onclick: () => { const t = op.value, v = entrada(val.value); por({ custom: t === 'contains' ? { op: '=', value: `*${v}*` } : t === 'beginsWith' ? { op: '=', value: `${v}*` } : t === 'endsWith' ? { op: '=', value: `*${v}` } : { op: t, value: v } }); } })), busca, li,
      el('div', { class: 'row', style: 'justify-content:flex-end' }, el('button', { class: 'btn', text: 'Cancelar', onclick: () => fechar() }), el('button', { class: 'btn primary', text: 'OK', onclick: async () => { fechar(); try { await m.chamar('filtro', { l, c, marcados: r.map(([x]) => est.get(x)) }); } catch (er) { toast(errMsg(er), true); } grade.atualizar(); } }))), foco);
  }

  // ---------- painel lateral
  const lado = el('aside', { class: 'pl-lado', hidden: true });
  const abrirLado = (tipo, titulo, corpo) => { lado.hidden = false; lado.dataset.tipo = tipo; clear(lado).append(el('header', {}, el('strong', { text: titulo }), iconBtn('close', 'Fechar painel', () => { lado.hidden = true; faixa.marcar(); foco(); }, { size: 15 })), corpo); faixa.marcar(); };
  async function painelNotas() {
    if (!lado.hidden && lado.dataset.tipo === 'notas') { lado.hidden = true; return faixa.marcar(); }
    const l = await m.chamar('notas').catch(() => []);
    abrirLado('notas', 'Comentários', el('div', {}, l.length ? l.map((n) => el('article', { class: n.resolvido ? 'ok' : '' }, el('button', { type: 'button', text: n.celula, onclick: () => selecionar(n.celula).then(() => grade.atualizar(true)) }), el('small', { text: n.autor }), el('p', { text: n.texto }), n.respostas.map(([a, t]) => el('p', { class: 'resp' }, el('small', { text: a }), ' ', t)),
      n.conversa ? el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn', text: 'Responder', onclick: () => abrirCaixa({ t: 'Responder', c: 'review.replyComment', f: [['text', 'Resposta', 'longo']] }, { ...ctxCaixa, depois: async () => { await grade.atualizar(); lado.hidden = true; painelNotas(); } }, { cell: n.celula }) }), el('button', { type: 'button', class: 'btn', text: n.resolvido ? 'Reabrir' : 'Resolver', onclick: async () => { await agir('review.resolveComment', { cell: n.celula, resolved: !n.resolvido }); lado.hidden = true; painelNotas(); } })) : null)) : el('p', { class: 'muted', text: 'Nenhum comentário nesta planilha.' })));
  }
  async function painelDinamica(p) {
    if (!p?.refaz && !lado.hidden && lado.dataset.tipo === 'pivot') { lado.hidden = true; return faixa.marcar(); }
    const r = await m.chamar('pivot.fields').catch((e) => { toast(errMsg(e), true); return null; }); if (!r) return;
    const AREAS = [['filters', 'Filtros'], ['columns', 'Colunas'], ['rows', 'Linhas'], ['values', 'Valores']], campo = (x) => x.field || x.name || x;
    const refaz = async (cmd, q) => { await agir(cmd, q); painelDinamica({ refaz: true }); };
    const solta = (area) => ({ ondragover: (e) => { e.preventDefault(); e.currentTarget.classList.add('alvo'); }, ondragleave: (e) => e.currentTarget.classList.remove('alvo'), ondrop: (e) => {
      e.preventDefault(); e.currentTarget.classList.remove('alvo'); const [field, from] = e.dataTransfer.getData('text/plain').split('\n');
      if (!field || from === area) return;
      if (from && area) refaz('pivot.moveField', { field, from, to: area }); else if (area) refaz('pivot.addField', { field, area }); else if (from) refaz('pivot.removeField', { field, area: from });
    } });
    const puxavel = (f, de = '') => ({ draggable: 'true', ondragstart: (e) => e.dataTransfer.setData('text/plain', `${f}\n${de}`) });
    const ficha = (x, a) => { const f = campo(x), n = (a === 'values' && x.name) || x.caption || f; return el('button', { type: 'button', class: 'pl-ficha', text: n, ...puxavel(a === 'values' ? n : f, a), onclick: (e) => popMenu(e.clientX, e.clientY, [...AREAS.filter(([v]) => v !== a).map(([v, t]) => ({ label: `Mover para ${t}`, action: () => refaz('pivot.moveField', { field: a === 'values' ? n : f, from: a, to: v }) })), { label: 'Remover campo', action: () => refaz('pivot.removeField', { field: a === 'values' ? n : f, area: a }) }, ...(a === 'values' ? [{ label: 'Configurações do campo de valor…', action: () => caixa('campo', { field: n }) }] : [])]) }); };
    abrirLado('pivot', 'Campos da tabela dinâmica', el('div', { class: 'pl-din' }, el('p', { class: 'muted', text: 'Marque os campos ou arraste-os para as áreas.' }),
      el('div', solta(''), r.fields.map((f) => el('label', { class: 'esc-sim', ...puxavel(f.name) }, el('input', { type: 'checkbox', checked: f.areas.length > 0, onchange: async (e) => { if (e.target.checked) refaz('pivot.addField', { field: f.name, area: f.numeric ? 'values' : 'rows' }); else { for (const a of f.areas) await agir('pivot.removeField', { field: f.name, area: a }); painelDinamica({ refaz: true }); } } }), f.name))),
      el('div', { class: 'pl-zonas' }, AREAS.map(([a, t]) => el('section', solta(a), el('strong', { text: t }), (r[a] || []).map((x) => ficha(x, a)))))));
  }

  // ---------- faixa
  const contextos = () => [S.e?.tabela && 'tabela', S.obj?.tipo === 'chart' && 'chart', S.e?.dinamica && 'pivot'].filter(Boolean);
  const st = () => S.cel?.estilo;
  const LIGA = {
    'home.bold': () => st()?.font.bold, 'home.italic': () => st()?.font.italic, 'home.underline': () => st() && st().font.underline !== 'None', 'home.wrapText': () => st()?.align.wrap,
    'home.alignTop': () => st()?.align.v === 'Top', 'home.alignMiddle': () => st()?.align.v === 'Center', 'home.alignBottom': () => st()?.align.v === 'Bottom', 'home.alignLeft': () => st()?.align.h === 'Left', 'home.alignCenter': () => st()?.align.h === 'Center', 'home.alignRight': () => st()?.align.h === 'Right',
    'edit.formatPainter': () => S.pincel, 'view.gridlines': () => S.e?.grade, 'view.headings': () => S.e?.titulos, 'view.formulaBar': () => !no.classList.contains('sem-fx'), 'view.ruler': () => no.classList.contains('regua'), 'formulas.showFormulas': () => S.e?.mostraFormulas, 'data.filter': () => S.e?.filtrada,
    'draw.pen': () => S.ferramenta === 'caneta', 'draw.eraser': () => S.ferramenta === 'borracha', 'review.showComments': () => !lado.hidden && lado.dataset.tipo === 'notas', 'review.showAllNotes': () => !lado.hidden && lado.dataset.tipo === 'notas', 'pivot.fieldList': () => !lado.hidden && lado.dataset.tipo === 'pivot',
    'view.normal': () => S.e?.modo === 'Normal', 'view.pageBreakPreview': () => S.e?.modo === 'PageBreakPreview', 'view.pageLayout': () => S.e?.modo === 'PageLayout',
  };
  const fontes = el('select', { class: 'esc-sel fonte', 'aria-label': 'Fonte', title: 'Fonte', onchange: (e) => { agir('home.fontName', { name: e.target.value }); foco(); } }), tamanho = el('input', { class: 'esc-sel tam', 'aria-label': 'Tamanho da fonte', title: 'Tamanho da fonte', inputmode: 'decimal', list: 'pl-tamanhos', onfocus: (e) => e.target.select(), onkeydown: (e) => { e.stopPropagation(); if (e.key === 'Enter') e.target.blur(); }, onchange: (e) => { const v = parseFloat(e.target.value.replace(',', '.')); if (v > 0) agir('home.fontSize', { size: v }); foco(); } });
  const formato = el('select', { class: 'esc-sel formato', 'aria-label': 'Formato de número', title: 'Formato de número', onchange: (e) => { if (e.target.value === '*') caixa('formatar'); else agir('home.numberFormat', { format: e.target.value }); foco(); } }, FORMATOS.map(([v, t]) => el('option', { value: v, text: t })), el('option', { value: '*', text: 'Mais formatos…' }));
  const NOMES_FONTES = new Set(['Calibri', 'Arial', 'Georgia', 'Helvetica Neue', 'Times New Roman', 'Courier New', 'Verdana', 'Menlo']);
  const pintaFontes = (at) => { if (at) NOMES_FONTES.add(at); if (fontes.options.length !== NOMES_FONTES.size) clear(fontes).append(...[...NOMES_FONTES].sort((a, b) => a.localeCompare(b)).map((n) => el('option', { value: n, text: n }))); fontes.value = at || 'Calibri'; };
  invoke('font_faces', { refresh: false }).then((l) => { (l || []).forEach((f) => f.family && NOMES_FONTES.add(f.family)); pintaFontes(st()?.font.name); }).catch(() => {});
  const ESTILO_T = (pre, ate) => Array.from({ length: ate }, (_, i) => `${pre}${i + 1}`);
  const COR_T = ['#8a8f98', '#536F96', '#C0504D', '#8a8f98', '#E3B341', '#4C9AA8', '#6A9E5B'];
  function especial(n, i, b) {
    if (n === 'cor') {
      const fundo = /fill/i.test(i.id);
      return paleta(b, fundo ? ['Sem preenchimento', 'none'] : ['Automática', 'auto'], (c) => { if (!fundo) S.corCaneta = /^#/.test(c) ? c : S.corCaneta; agir(i.id, { color: c }); foco(); });
    }
    const grelha = (itens, cls) => { const f = flutuante(b, el('div', { class: 'esc-galeria ' + (cls || '') }, itens.map(([t, estilo, acao]) => el('button', { type: 'button', style: estilo, text: t, title: t, onclick: () => { f(); acao(); foco(); } })))); };
    if (n === 'simbolo') return grelha(SIMBOLOS.map((s) => [s, '', () => (S.ed ? porRef(s) : agir('insert.symbol', { char: s }))]), 'simb');
    if (n === 'celula') return grelha(ESTILOS.map(([v, t]) => [t, { Good: 'background:#c6efce;color:#006100', Bad: 'background:#ffc7ce;color:#9c0006', Neutral: 'background:#ffeb9c;color:#9c5700', Total: 'font-weight:700;border-top:1px solid', Title: 'font-size:17px', 'Heading 1': 'font-weight:700;font-size:15px' }[v] || (v.startsWith('Accent') ? `background:${COR_T[+v.at(-1)]};color:#fff` : ''), () => agir('home.cellStyle', { name: v })]));
    if (n === 'tabela' || n === 'dinamica') { const P = n === 'tabela' ? 'TableStyle' : 'PivotStyle', cmd = n === 'dinamica' ? 'pivot.style' : i.id; return grelha([['Light', 'Clara', 21], ['Medium', 'Média', 28], ['Dark', 'Escura', 11]].flatMap(([e, t, q]) => ESTILO_T('', q).map((k) => [`${t} ${k}`, e === 'Light' ? `border-top:3px solid ${COR_T[(k - 1) % 7]}` : `background:${COR_T[(k - 1) % 7]};color:#fff;${e === 'Dark' ? 'filter:brightness(.7)' : ''}`, () => agir(cmd, { style: `${P}${e}${k}` })])), 'tab'); }
  }
  const faixa = criarFaixa(FAIXA, {
    agir: async (c, p) => { if (c === 'view.zoom100') p = {}; await agir(c, p); foco(); }, caixa, menu, especial, ligado: (id) => (LIGA[id] ? LIGA[id]() : S.ligados?.[id]),
    campo: (n, i) => ({ fonte: fontes, tamanho, formato: i.id === 'home.numberFormat' ? formato : null })[n] || null,
    depoisDeMarcar: () => { if (!st()) return; pintaFontes(st().font.name); tamanho.value = String(st().font.size).replace('.', ','); const f = String(st().num_fmt || 'General').replace('m/d/yyyy', 'dd/mm/yyyy'); formato.value = FORMATOS.some(([v]) => v === f) ? f : /[dy]/.test(f.replace(/"[^"]*"/g, '')) ? FORMATOS[4][0] : /%/.test(f) ? '0.00%' : f === 'General' ? f : '*'; },
  }, () => [['Nova planilha', () => abrir(null)], ['Modelos', [['Orçamento', () => abrir(null, 'orcamento')], ['Vendas', () => abrir(null, 'vendas')]]], ['Abrir…', escolherArquivo], 'sep', ['Salvar', () => salvar()], ['Salvar como…', () => salvar(true)], 'sep', ['Exportar', [['PDF…', () => exportar('pdf', 'file.exportPdf')], ['CSV…', () => exportar('csv', 'file.exportCsv')], ['Página da Web…', () => exportar('html', 'file.exportHtml')]]], ['Imprimir…', imprimir], 'sep', ['Propriedades…', () => abrirCaixa({ t: 'Propriedades', c: 'file.properties', f: [['title', 'Título', 'txt'], ['subject', 'Assunto', 'txt'], ['author', 'Autor', 'txt'], ['company', 'Empresa', 'txt'], ['keywords', 'Palavras-chave', 'txt'], ['description', 'Descrição', 'longo']] }, ctxCaixa)], ['Fechar', () => opts.sair?.()]]);

  // ---------- rodapé
  const abas = el('div', { class: 'pl-abas', role: 'tablist' }), resumo = el('div', { class: 'pl-resumo', 'aria-live': 'polite' }), zoom = el('input', { type: 'range', min: 40, max: 200, step: 10, 'aria-label': 'Zoom', onchange: (e) => agir('view.zoom', { percent: +e.target.value }) }), pct = el('button', { type: 'button', class: 'pl-pct', title: 'Zoom', onclick: () => caixa('zoom') });
  function pintarAbas() {
    clear(abas).append(...S.e.abas.flatMap((a, i) => (a.visivel ? [el('button', { type: 'button', role: 'tab', 'aria-selected': String(i === S.e.aba), class: i === S.e.aba ? 'on' : '', text: a.nome, style: a.cor ? `box-shadow:inset 0 -3px ${a.cor}` : null, draggable: 'true', onmousedown: (e) => S.ed && e.preventDefault(), onclick: () => i !== S.e.aba && agir('sheet.activate', { sheet: i }), ondblclick: () => caixa('renomear'),
      ondragstart: (e) => e.dataTransfer.setData('text/pl-aba', i), ondragover: (e) => e.preventDefault(), ondrop: (e) => { e.preventDefault(); const d = +e.dataTransfer.getData('text/pl-aba'); if (d !== i) agir('sheet.move', { sheet: d, to: i }); },
      oncontextmenu: async (e) => { e.preventDefault(); const { clientX: x, clientY: y } = e; if (i !== S.e.aba) await agir('sheet.activate', { sheet: i }); popMenu(x, y, faixa.itensMenu([['Inserir', 'home.insertSheet'], ['Excluir', 'home.deleteSheet'], ['Renomear…', 'd:renomear'], ['Mover ou copiar…', 'd:moverplanilha'], ['Proteger planilha…', 'd:proteger'], ['Cor da guia', [['Sem cor', 'none'], ['Azul', '#536F96'], ['Verde', '#6A9E5B'], ['Amarela', '#E3B341'], ['Vermelha', '#C0504D'], ['Roxa', '#7C5FA0']].map(([t, color]) => [t, 'sheet.tabColor', { color }])], 'sep', ['Ocultar', 'sheet.hide'], ['Reexibir…', 'd:reexibir']]), { anchor: 'bottom' }); } })] : [])),
    iconBtn('plus', 'Nova planilha', () => agir('home.insertSheet'), { size: 15 }));
  }
  const num = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 4 });
  /** Depois de cada atualização da grade. */
  function pronto() {
    const e = S.e, r = e.resumo;
    if (document.activeElement !== nome) nome.value = e.selecao.nome;
    if (!S.ed) fx.value = textoCel();
    else if (S.ed.aba === e.aba && S.ed.cel !== a1(...e.selecao.ativa)) { S.ed.cel = a1(...e.selecao.ativa); S.ed.caixa = e.caixaAtiva; } // quem digita rápido começa antes de a tela andar
    resumo.textContent = r.count > 1 ? [r.numeric ? `Média: ${num(r.average)}` : '', `Contagem: ${num(r.count)}`, r.numeric ? `Mín: ${num(r.min)}` : '', r.numeric ? `Máx: ${num(r.max)}` : '', r.numeric ? `Soma: ${num(r.sum)}` : ''].filter(Boolean).join('   ') : 'Pronto';
    zoom.value = e.zoom; pct.textContent = e.zoom + '%';
    lista.hidden = !!S.ed || !S.cel.validacao?.lista;
    const n = S.cel.nota, v = S.cel.validacao?.mensagem;
    bolha.hidden = !!S.ed || (!n && !v);
    if (!bolha.hidden) clear(bolha).append(...(n ? [el('strong', { text: n.autor }), el('p', { text: n.texto }), ...n.respostas.map(([a, t]) => el('p', { text: `${a}: ${t}` }))] : [el('strong', { text: S.cel.validacao.titulo }), el('p', { text: v })]));
    const ch = JSON.stringify([e.abas, e.aba]); if (ch !== S.chAbas) { S.chAbas = ch; pintarAbas(); S.setas = []; S.copia = null; }
    if (e.revisao !== S.rev) { S.rev = e.revisao; Promise.all([m.chamar('formulas.nameManager'), m.chamar('window.list')]).then(([a, b]) => { S.nomes = a.map((x) => x.name); S.janelas = b; }).catch(() => {}); }
    des.disabled = !e.desfazer; ref.disabled = !e.refazer; des.title = e.desfazer ? 'Desfazer (⌘Z)' : 'Nada para desfazer'; ref.title = e.refazer ? 'Refazer (⇧⌘Z)' : 'Nada para refazer';
    faixa.mostrar(contextos()); titulo();
  }
  S.nomes = []; S.janelas = [];
  const titulo = () => opts.onTitle?.(`${S.caminho ? S.caminho.split('/').pop() : 'Planilha sem título'}${S.e?.alterado ? ' •' : ''}`);

  // ---------- arquivos
  async function abrir(path, modelo) {
    if (S.ed) encerrar();
    if (S.e?.alterado && !(await confirmBox('Abrir outra planilha sem salvar as alterações?', { ok: 'Abrir sem salvar' }))) return false;
    try {
      if (path) {
        const p = await m.importar(path); let r, senha;
        for (;;) { try { r = await m.chamar('file.open', { path: p, ...(senha ? { password: senha } : {}) }); break; } catch (e) { if (!/senha/i.test(errMsg(e))) throw e; senha = await pedirSenha(path); if (!senha) return false; } }
        if (r?.warnings?.length) toast('O arquivo abriu, mas alguns recursos não são mantidos.');
      } else { await m.chamar('file.new'); await m.chamar('novo'); if (modelo) await montar(MODELOS[modelo]); }
      S.caminho = path; lembrar(path, 'office'); S.obj = null; S.copia = null; S.setas = []; S.chAbas = ''; grade.limpa();
      await grade.atualizar(true); foco();
      return true;
    } catch (e) { toast(errMsg(e), true); if (!S.e) { await m.chamar('file.new', {}); await grade.atualizar(); } return false; }
  }
  async function montar([nomeAba, values, corpo, valores, dados]) {
    for (const [c, p] of [['sheet.rename', { name: nomeAba }], ['range.setValues', { range: 'A1', values }], ['home.cellStyle', { range: 'A1', name: 'Title' }], ['home.formatAsTable', { range: corpo.replace(/\d+$/, (n) => n - 1), style: 'TableStyleMedium2' }], ['home.numberFormat', { range: valores, format: FORMATOS[2][0] }], ['home.cellStyle', { range: corpo.replace(/^A\d+/, 'A' + /\d+$/.exec(corpo)[0]), name: 'Total' }], ['home.columnWidth', { range: 'A:D', chars: 17 }], ['insert.chart', { range: dados, type: 'column', title: nomeAba, at: 'F3' }], ['selection.set', { range: 'A1' }]]) await m.chamar(c, p);
  }
  const pedirSenha = (path) => new Promise((ok) => { let v = null; const i = el('input', { type: 'password', 'aria-label': 'Senha' }); janela(`Senha de ${path.split('/').pop()}`, i, [{ t: 'Abrir', principal: true, f: (f) => { v = i.value; f(); } }], { aoFechar: () => ok(v) }); });
  async function escolherArquivo() { const p = await pickFile([{ name: 'Planilhas', extensions: ABRE }]).catch(() => null); if (p) abrir(p); }
  const base = () => (S.caminho ? S.caminho.replace(/\.[^./]+$/, '') : 'Planilha');
  async function salvar(como) {
    if (!(await confirmar(0, 0))) return false;
    let p = S.caminho;
    if (como || !p || !/\.(xlsx|csv|tsv)$/i.test(p)) { p = await pickSave(base() + '.xlsx', [{ name: 'Pasta de trabalho do Excel', extensions: ['xlsx'] }, { name: 'CSV', extensions: ['csv'] }]).catch(() => null); if (!p) return false; if (!/\.(xlsx|csv|tsv)$/i.test(p)) p += '.xlsx'; }
    try { const r = await m.exportar('file.saveAs', {}, p); S.caminho = p; lembrar(p, 'office'); await grade.atualizar(); toast(r?.warnings?.length ? 'Planilha salva. Este formato não guarda tudo: prefira .xlsx.' : 'Planilha salva.'); return true; } catch (e) { toast(errMsg(e), true); return false; }
  }
  async function exportar(ext, cmd) { const p = await pickSave(`${base()}.${ext}`, [{ name: ext.toUpperCase(), extensions: [ext] }]).catch(() => null); if (!p) return; try { await m.exportar(cmd, {}, p); toast('Arquivo exportado.'); } catch (e) { toast(errMsg(e), true); } }
  async function imprimir() { try { await m.imprimir('file.exportPdf', {}); } catch (e) { toast(errMsg(e), true); } }

  // ---------- montagem
  const grade = criarGrade(S, doGrade);
  const des = iconBtn('undo', 'Desfazer (⌘Z)', () => agir('edit.undo'), { size: 16 }), ref = iconBtn('redo', 'Refazer (⇧⌘Z)', () => agir('edit.redo'), { size: 16 });
  for (const b of [des, ref]) b.addEventListener('mousedown', (e) => e.preventDefault());
  const acoes = el('div', { class: 'esc-rapidas' }, iconBtn('save', 'Salvar (⌘S)', () => salvar(), { size: 16 }), des, ref);
  const no = el('div', { class: 'esc planilha' }, el('div', { class: 'esc-topo' }, faixa.abas, acoes), faixa.painel,
    el('div', { class: 'pl-barra-fx' }, nome, iconBtn('close', 'Cancelar edição', () => S.ed && cancelar(), { size: 14, cls: 'ed' }), iconBtn('check', 'Confirmar edição', () => confirmar(0, 0), { size: 14, cls: 'ed' }), el('button', { type: 'button', class: 'pl-fxb', title: 'Inserir função (⇧F3)', 'aria-label': 'Inserir função', text: 'ƒx', onmousedown: (e) => e.preventDefault(), onclick: () => caixaFuncao() }), fx),
    el('div', { class: 'pl-meio' }, grade.no, lado), el('div', { class: 'pl-pe' }, abas, resumo, zoom, pct), el('datalist', { id: 'pl-tamanhos' }, [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72].map((n) => el('option', { value: n }))));
  clear(root).append(no);
  grade.vista.append(...doGrade.camadas());
  m.chamar('funcoes').then((l) => { S.funcoes = l.map(([en, cat, ass, desc]) => { const pt = nomePt(en); return { en, pt, cat, desc, ass: ass.replace(en, pt) }; }); }).catch(() => {});
  await abrir(opts.path || null);

  const api = {
    open: abrir, save: salvar, isDirty: () => !!S.e?.alterado || !!S.ed, focus: foco, fechar: m.fechar, estado: S, agir, motor: m,
    getText: () => S.paineis.flatMap((p) => p.celulas.filter((o) => o.t).map((o) => `${a1(o.l, o.c)}\t${erroPt(o.t)}`)).join('\n'),
  };
  telas.set(root, api);
  return api;
}
