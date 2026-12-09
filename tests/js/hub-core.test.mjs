import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STAGES, stageProbability, neighborStage, forecast, wonIn, byStage, activityState, fmtDue, search, toCsv, contactsCsv, initials, isOpenLead, fmtDoc, agendaMirror, emailDraft, parseCsv, guessMapping, sourceKey, buildImportRows } from '../../src/js/camelot/modulos/crm/hub-core.js';

test('etapas e previsão ponderada (mesmo arredondamento do Rust)', () => {
  assert.deepEqual(STAGES.map((s) => s[0]), ['prospeccao', 'qualificacao', 'proposta', 'negociacao', 'ganha', 'perdida']);
  assert.equal(stageProbability('proposta'), 65);
  assert.equal(stageProbability('x'), null);
  assert.equal(neighborStage('prospeccao', -1), null);
  assert.equal(neighborStage('prospeccao', 1), 'qualificacao');
  assert.equal(neighborStage('perdida', 1), null);
  const opps = [
    { amount: 1_000_000, probability: 10, stage: 'prospeccao' },
    { amount: 500_000, probability: 65, stage: 'proposta' },
    { amount: 900_000, probability: 100, stage: 'ganha' },
    { amount: 1, probability: 0, stage: 'perdida' },
  ];
  assert.deepEqual(forecast(opps), { count: 2, total: 1_500_000, weighted: 100_000 + 325_000 });
  assert.equal(forecast([{ amount: 333, probability: 15, stage: 'prospeccao' }]).weighted, 50, '49,95 → 50');
  const b = byStage(opps);
  assert.equal(b.ganha.total, 900_000);
  assert.equal(b.prospeccao.items.length, 1);
});

test('ganhas no mês pela data de fechamento', () => {
  const dez = Math.floor(new Date(2026, 11, 15, 12).getTime() / 1000);
  const nov = Math.floor(new Date(2026, 10, 30, 12).getTime() / 1000);
  const opps = [{ stage: 'ganha', closed: dez, amount: 100 }, { stage: 'ganha', closed: nov, amount: 50 }, { stage: 'perdida', closed: dez, amount: 70 }, { stage: 'ganha', closed: 0, amount: 1 }];
  assert.deepEqual(wonIn(opps, '2026-12'), { count: 1, total: 100 });
});

test('situação das atividades', () => {
  const now = new Date(2026, 11, 1, 10, 0);
  assert.equal(activityState({ done: true, due: '2020-01-01' }, now), 'feita');
  assert.equal(activityState({ done: false, due: '' }, now), 'sem-prazo');
  assert.equal(activityState({ done: false, due: '2026-11-30' }, now), 'atrasada');
  assert.equal(activityState({ done: false, due: '2026-12-01' }, now), 'hoje');
  assert.equal(activityState({ done: false, due: '2026-12-01T09:30' }, now), 'atrasada', 'horário já passou');
  assert.equal(activityState({ done: false, due: '2026-12-01T15:00' }, now), 'hoje');
  assert.equal(activityState({ done: false, due: '2026-12-02' }, now), 'proxima');
  assert.equal(fmtDue('2026-12-01T09:30'), '01/12/2026 09:30');
  assert.equal(fmtDue('2026-12-01'), '01/12/2026');
  assert.ok(isOpenLead({ status: 'contato' }) && !isOpenLead({ status: 'convertido' }));
});

test('busca sem acento e com vários termos', () => {
  const list = [{ name: 'José Antônio', email: 'jose@acme.com' }, { name: 'Maria', email: 'maria@loja.com' }];
  assert.equal(search(list, 'jose', ['name']).length, 1);
  assert.equal(search(list, 'ANTONIO acme', ['name', 'email']).length, 1);
  assert.equal(search(list, '', ['name']).length, 2);
  assert.equal(search(list, 'loja', [(x) => x.email]).length, 1);
  assert.equal(initials('Ana Beatriz Souza'), 'AS');
  assert.equal(initials(''), '?');
  assert.equal(fmtDoc('11222333000181'), '11.222.333/0001-81');
  assert.equal(fmtDoc('52998224725'), '529.982.247-25');
});

test('CSV com escape e sem injeção de fórmula', () => {
  const csv = toCsv([['a;b', 'diz "oi"', '=HYPERLINK("http://x")', '+1', '-2', '@SUM(A1)', 'normal']]);
  assert.ok(csv.startsWith('﻿'), 'BOM para o Excel reconhecer UTF-8');
  assert.match(csv, /"a;b"/);
  assert.match(csv, /"diz ""oi"""/);
  assert.match(csv, /"'=HYPERLINK\(""http:\/\/x""\)"/);
  assert.match(csv, /;'\+1;'-2;'@SUM\(A1\);normal\r\n$/);
  const c = contactsCsv([{ name: 'Bia', role: 'CEO', account: 1, email: 'b@x.com', phone: '', notes: 'linha1\nlinha2' }], [{ id: 1, name: 'ACME' }]);
  assert.match(c, /^﻿Nome;Cargo;Conta;E-mail;Telefone;Observações\r\nBia;CEO;ACME;b@x\.com;;"linha1\nlinha2"\r\n$/);
});

test('o que vai para a Agenda e rascunho de e-mail', () => {
  assert.equal(agendaMirror({ kind: 'reuniao', due: '2026-12-10T14:00' }), 'evento');
  assert.equal(agendaMirror({ kind: 'ligacao', due: '2026-12-10' }), 'lembrete');
  assert.equal(agendaMirror({ kind: 'tarefa', due: '2026-12-10T09:00' }), 'lembrete');
  assert.equal(agendaMirror({ kind: 'nota', due: '2026-12-10' }), null);
  assert.equal(agendaMirror({ kind: 'reuniao', due: '2026-12-10T14:00', in_agenda: false }), null);
  assert.equal(agendaMirror({ kind: 'tarefa', due: '' }), null);
  assert.deepEqual(emailDraft({ to: ' bia@x.com ', name: 'Beatriz Souza', kind: 'contato', id: 7 }), { to: 'bia@x.com', subject: '', body: 'Olá, Beatriz,\n\n', hub: { kind: 'contato', id: 7 } });
  assert.equal(emailDraft({ to: 'a@b.com', kind: 'conta', id: 1 }).body, '');
});

test('CSV: separador, aspas, quebra de linha dentro de aspas e linhas físicas', () => {
  const p = parseCsv('﻿Nome;E-mail;Obs\r\nAna;ana@x.com;"tem ; e ""aspas"""\r\n\r\nBia;bia@x.com;"linha1\nlinha2"\nCaio;;fim\n');
  assert.equal(p.sep, ';');
  assert.deepEqual(p.rows[1], ['Ana', 'ana@x.com', 'tem ; e "aspas"']);
  assert.deepEqual(p.rows[2], ['Bia', 'bia@x.com', 'linha1\nlinha2']);
  assert.deepEqual(p.rows[3], ['Caio', '', 'fim']);
  assert.deepEqual(p.lines, [1, 2, 4, 6], 'linha vazia some; registro com quebra conta 2 linhas');
  assert.equal(parseCsv('name,email\nx,y').sep, ',');
  assert.equal(parseCsv('a\tb\n1\t2').rows[1][1], '2');
});

test('CSV: mapeamento de colunas e linhas para importar', () => {
  const p = parseCsv('Nome completo,Empresa,E-mail,Celular,Cargo,Origem\nAna,ACME,ana@x.com,119,CEO,Indicação\nBeto,,\'=cmd,,,Instagram\n');
  const m = guessMapping(p.rows[0], 'contatos');
  assert.deepEqual(m, { name: 0, company: 1, role: 4, email: 2, phone: 3, notes: -1 });
  const rows = buildImportRows(p, m, 'contatos');
  assert.deepEqual(rows[0], { line: 2, name: 'Ana', company: 'ACME', role: 'CEO', email: 'ana@x.com', phone: '119', notes: '', source: '' });
  assert.equal(rows[1].email, '=cmd', 'tira o apóstrofo que o próprio Hub põe ao exportar');
  const lm = guessMapping(p.rows[0], 'leads');
  assert.equal(lm.source, 5);
  const leads = buildImportRows(p, lm, 'leads');
  assert.deepEqual(leads.map((l) => l.source), ['indicacao', 'redes']);
  assert.equal(sourceKey('E-mail'), 'email');
  assert.equal(sourceKey('Panfleto'), 'outro');
  assert.equal(sourceKey(''), 'outro');
});
