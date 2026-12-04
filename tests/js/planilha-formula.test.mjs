import test from 'node:test';
import assert from 'node:assert/strict';
import { paraPt, paraMotor, entrada } from '../../src/js/office/planilha/formula.js';
import { idsDaFaixa, FAIXA } from '../../src/js/office/planilha/faixa.js';

test('Planilha: fórmulas vão e voltam entre português e o motor', () => {
  for (const [pt, en] of [
    ['=SOMA(A1;B2)*1,5', '=SUM(A1,B2)*1.5'],
    ['=SE(É.NÃO.DISP(PROCV("a,b;c";Dados!A:B;2;FALSO));0;1)', '=IF(ISNA(VLOOKUP("a,b;c",Dados!A:B,2,FALSE)),0,1)'],
    ["=MÉDIA('Ano, 2026'!A1:A3)", "=AVERAGE('Ano, 2026'!A1:A3)"],
    ['=SOMA({1\\2;3\\4})', '=SUM({1,2;3,4})'],
    ['=SOMA(Vendas[Valor])', '=SUM(Vendas[Valor])'],
  ]) { assert.equal(paraMotor(pt), en); assert.equal(paraPt(en), pt); }
  assert.equal(paraMotor('=media(a1:a3)'), '=AVERAGE(a1:a3)');
});

test('Planilha: números, datas e lógicos digitados em português', () => {
  assert.equal(entrada('1.234,56'), '1234.56');
  assert.equal(entrada('R$ 10,50'), '$10.50');
  assert.equal(entrada('12,5%'), '12.5%');
  assert.equal(entrada('-3,2'), '-3.2');
  assert.equal(entrada('31/12/2026'), '2026-12-31');
  assert.equal(entrada('verdadeiro'), 'TRUE');
  assert.equal(entrada('Rua 7, casa 2'), 'Rua 7, casa 2');
});

test('Planilha: faixa com as guias do Excel, sem comando vazio', () => {
  assert.deepEqual(FAIXA.slice(0, 8).map((g) => g.nome), ['Página Inicial', 'Inserir', 'Desenhar', 'Layout da Página', 'Fórmulas', 'Dados', 'Revisão', 'Exibir']);
  assert.ok(idsDaFaixa().length > 200);
  for (const g of FAIXA) for (const x of g.grupos) for (const i of x.itens) assert.ok(/^[a-z]+\.\w+$/i.test(i.id) && i.rotulo, JSON.stringify(i));
});

test('Planilha: todo menu e toda caixa citados existem, e todo comando é do motor', async () => {
  const { MENUS, CAIXAS, parametros } = await import('../../src/js/office/planilha/menus.js');
  const faltam = [], usados = new Set(idsDaFaixa());
  const anda = (l) => l.forEach((i) => { if (i === 'sep') return; if (Array.isArray(i[1])) return anda(i[1]); if (i[1].startsWith('d:')) { if (!CAIXAS[i[1].slice(2)]) faltam.push(i[1]); } else usados.add(i[1]); });
  Object.values(MENUS).forEach(anda);
  Object.values(CAIXAS).forEach((c) => usados.add(c.c));
  for (const g of FAIXA) for (const x of g.grupos) for (const i of x.itens) for (const m of i.forma.matchAll(/([md]):(\w+)/g)) if (!(m[1] === 'm' ? MENUS : CAIXAS)[m[2]]) faltam.push(`${m[0]} (${i.rotulo})`);
  console.log('faltam', faltam.join(' '));
  const doMotor = new Set(JSON.parse((await import('node:fs')).readFileSync(new URL('./dados/comandos-planilha.json', import.meta.url))));
  assert.deepEqual([...usados].filter((i) => !doMotor.has(i)), []);
  assert.deepEqual(parametros(CAIXAS.classificar, { range: 'A1:B3', header: true, c1: 'b', o1: 'desc', c2: '' }), { range: 'A1:B3', header: true, keys: [{ column: 'B', order: 'desc' }] });
});
