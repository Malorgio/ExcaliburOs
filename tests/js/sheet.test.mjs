import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  colName, colIndex, parseAddr, key, toStored, toDisplay, parse, recalc, evalFormula, XErr,
  parseInput, parseNumberText, formatValue, editText, parseTSV, toTSV, shiftFormula, toSerial, criteria, renameSheetRefs,
} from '../../src/js/office/sheet-core.js';

const book = (cells, name = 'Planilha1') => {
  const m = new Map();
  for (const [a, v] of Object.entries(cells)) {
    const { r, c } = parseAddr(a);
    m.set(key(r, c), typeof v === 'string' && v.startsWith('=') ? { f: toStored(v), v: null } : { v });
  }
  return { name, cells: m };
};
const at = (s, a) => { const { r, c } = parseAddr(a); return s.cells.get(key(r, c)); };
const ev = (f, cells = {}) => { const v = evalFormula(toStored(f), [book(cells)]); return v instanceof XErr ? v.code : v; };

test('endereços', () => {
  assert.equal(colName(0), 'A'); assert.equal(colName(25), 'Z'); assert.equal(colName(26), 'AA'); assert.equal(colName(16383), 'XFD');
  assert.equal(colIndex('XFD'), 16383);
  assert.deepEqual(parseAddr('$B$3'), { r: 2, c: 1 });
  assert.equal(parseAddr('A0'), null); assert.equal(parseAddr('XFE1'), null);
});

test('digitação pt-BR vira fórmula do .xlsx e volta', () => {
  assert.equal(toStored('=SOMA(A1:A3;2,5)'), 'SUM(A1:A3,2.5)');
  assert.equal(toStored('=se(a1>=10;"ok";"não")'), 'IF(A1>=10,"ok","não")');
  assert.equal(toStored('=CONT.SE(B:B;">5")+MÉDIA(C1;C2)'), 'COUNTIF(B:B,">5")+AVERAGE(C1,C2)');
  assert.equal(toStored("=SOMA('Minha aba'!A1;Vendas!B2)"), "SUM('Minha aba'!A1,Vendas!B2)");
  assert.equal(toStored('=SUM(A1,B1)'), 'SUM(A1,B1)');
  assert.equal(toDisplay('SUM(A1:A3,2.5)'), 'SOMA(A1:A3;2,5)');
  assert.equal(toDisplay('IF(TRUE,VLOOKUP(A1,B:C,2,FALSE),0)'), 'SE(VERDADEIRO;PROCV(A1;B:C;2;FALSO);0)');
});

test('aritmética, precedência, texto e comparações', () => {
  assert.equal(ev('=1+2*3'), 7);
  assert.equal(ev('=(1+2)*3'), 9);
  assert.equal(ev('=2^3^2'), 512);
  assert.equal(ev('=-2^2'), 4);
  assert.equal(ev('=50%*10'), 5);
  assert.equal(ev('="a"&1&VERDADEIRO'), 'a1TRUE');
  assert.equal(ev('="abc"="ABC"'), true);
  assert.equal(ev('=1<"a"'), true);
  assert.equal(ev('=1/0'), '#DIV/0!');
  assert.equal(ev('=FOO(1)'), '#NAME?');
  assert.equal(ev('="x"+1'), '#VALUE!');
  assert.equal(ev('="2"+1'), 3);
});

test('funções', () => {
  const cells = { A1: 10, A2: 20, A3: 'texto', A4: true, B1: 'maçã', B2: 'pera', B3: 'maçã', C1: 1, C2: 2, C3: 3 };
  assert.equal(ev('=SOMA(A1:A4)', cells), 30);
  assert.equal(ev('=SOMA(A1;A2;5)', cells), 35);
  assert.equal(ev('=MÉDIA(A1:A3)', cells), 15);
  assert.equal(ev('=MÍNIMO(A1:A2)', cells), 10);
  assert.equal(ev('=MÁXIMO(A1:A2;99)', cells), 99);
  assert.equal(ev('=CONT.NÚM(A1:A4)', cells), 2);
  assert.equal(ev('=CONT.VALORES(A1:A5)', cells), 4);
  assert.equal(ev('=SE(A1>5;"alto";"baixo")', cells), 'alto');
  assert.equal(ev('=SE(A1>50;"alto")', cells), false);
  assert.equal(ev('=E(A1>5;A2>5)', cells), true);
  assert.equal(ev('=OU(A1>50;A2>50)', cells), false);
  assert.equal(ev('=NÃO(FALSO)', cells), true);
  assert.equal(ev('=ARRED(2,345;2)'), 2.35);
  assert.equal(ev('=ARRED(-2,5;0)'), -3);
  assert.equal(ev('=ABS(-3)'), 3);
  assert.equal(ev('=CONCAT(B1;"-";B2)', cells), 'maçã-pera');
  assert.equal(ev('=CONCATENAR("a";1)'), 'a1');
  assert.equal(ev('=NÚM.CARACT("maçã")'), 4);
  assert.equal(ev('=MAIÚSCULA("maçã")'), 'MAÇÃ');
  assert.equal(ev('=MINÚSCULA("ABC")'), 'abc');
  assert.equal(ev('=SOMASE(B1:B3;"maçã";C1:C3)', cells), 4);
  assert.equal(ev('=SOMASE(C1:C3;">1")', cells), 5);
  assert.equal(ev('=CONT.SE(B1:B3;"ma*")', cells), 2);
  assert.equal(ev('=CONT.SE(C1:C3;"<>2")', cells), 2);
  assert.equal(ev('=PROCV("pera";B1:C3;2;FALSO)', cells), 2);
  assert.equal(ev('=PROCV("uva";B1:C3;2;0)', cells), '#N/A');
  assert.equal(ev('=PROCV(2,5;C1:C3;1)', cells), 2);
  assert.equal(ev('=SEERRO(1/0;"x")'), 'x');
  assert.equal(typeof ev('=HOJE()'), 'number');
  assert.equal(ev('=SOMA(A:A)', cells), 30);
});

test('recalc entre células e abas, ciclos e erros propagados', () => {
  const s1 = book({ A1: 2, A2: '=A1*10', A3: '=A2+Dados!B1', B1: '=B2', B2: '=B1', C1: '=1/0', C2: '=C1+1' });
  const s2 = book({ B1: 5 }, 'Dados');
  const n = recalc([s1, s2]);
  assert.equal(n, 6);
  assert.equal(at(s1, 'A2').v, 20);
  assert.equal(at(s1, 'A3').v, 25);
  assert.equal(at(s1, 'B1').v, '#REF!'); assert.equal(at(s1, 'B1').e, true);
  assert.equal(at(s1, 'C2').v, '#DIV/0!');
  // cadeia longa sem estourar a pilha
  const long = { A1: 1 };
  for (let i = 2; i <= 5000; i++) long['A' + i] = `=A${i - 1}+1`;
  const s3 = book(long);
  recalc([s3]);
  assert.equal(at(s3, 'A5000').v, 5000);
  assert.throws(() => parse('SUM(1,'), XErr);
});

test('entrada pt-BR', () => {
  assert.equal(parseNumberText('1.234,5'), 1234.5);
  assert.equal(parseNumberText('1234.5'), 1234.5);
  assert.equal(parseNumberText('1.500'), 1500);
  assert.equal(parseNumberText('-0,25'), -0.25);
  assert.equal(parseNumberText('1,5E3'), 1500);
  assert.equal(parseNumberText('12a'), null);
  assert.deepEqual(parseInput('10%'), { v: 0.1, f: null, fmt: '0%' });
  assert.deepEqual(parseInput('R$ 1.234,50'), { v: 1234.5, f: null, fmt: '"R$" #,##0.00' });
  assert.deepEqual(parseInput('31/12/2026'), { v: toSerial(2026, 12, 31), f: null, fmt: 'dd/mm/yyyy' });
  assert.deepEqual(parseInput('31/02/2026'), { v: '31/02/2026', f: null });
  assert.deepEqual(parseInput("'0123"), { v: '0123', f: null, fmt: '@' });
  assert.deepEqual(parseInput('=soma(a1;a2)'), { v: null, f: 'SUM(A1,A2)' });
  assert.deepEqual(parseInput('verdadeiro'), { v: true, f: null });
  assert.deepEqual(parseInput(' '), { v: null, f: null });
});

test('formatos de exibição', () => {
  const sp = (s) => s.replace(/\s/g, ' ');
  assert.equal(formatValue(1234.5, null), '1234,5');
  assert.equal(formatValue(0.1 + 0.2, null), '0,3');
  assert.equal(sp(formatValue(1234.5, '#,##0.00')), '1.234,50');
  assert.equal(sp(formatValue(-1234.5, '"R$" #,##0.00')), '-R$ 1.234,50');
  assert.equal(formatValue(0.256, '0.00%'), '25,60%');
  assert.equal(formatValue(0.5, '0%'), '50%');
  assert.equal(formatValue(toSerial(2026, 3, 7), 'dd/mm/yyyy'), '07/03/2026');
  assert.equal(formatValue(toSerial(2026, 3, 7) + 0.5, 'dd/mm/yyyy hh:mm'), '07/03/2026 12:00');
  assert.equal(formatValue(toSerial(2026, 3, 7), 'd-mmm-yy'), '7-mar-26');
  assert.equal(formatValue(true, null), 'VERDADEIRO');
  assert.equal(formatValue('#VALUE!', null, true), '#VALOR!');
  assert.equal(editText({ f: 'SUM(A1,2.5)' }), '=SOMA(A1;2,5)');
  assert.equal(editText({ v: 0.15, st: { fmt: '0%' } }), '15%');
  assert.equal(editText({ v: 2.5 }), '2,5');
});

test('área de transferência e cópia de fórmulas', () => {
  assert.deepEqual(parseTSV('a\tb\n"x\ty"\t"di ""z"""\n'), [['a', 'b'], ['x\ty', 'di "z"']]);
  assert.equal(toTSV([['a', 'b\tc']]), 'a\t"b\tc"');
  assert.equal(shiftFormula('SUM(A1:$B$2)+C$3', 1, 1), 'SUM(B2:$B$2)+D$3');
  assert.equal(shiftFormula('A1', -1, 0), '#REF!');
  assert.equal(criteria('>=5')(5), true);
  assert.equal(renameSheetRefs("SUM(Dados!A1,'dados'!B2,Outra!C3)", 'Dados', 'Meus dados'), "SUM('Meus dados'!A1,'Meus dados'!B2,Outra!C3)");
});
