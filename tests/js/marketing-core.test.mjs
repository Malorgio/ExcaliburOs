import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FIELD, CMPS, novaCond, novoGrupo, trocarCampo, noEm, alterar, adicionar, remover, contarConds, problemaRegra, descrever, precisaValor,
  novoBloco, moverBloco, inserirBloco, resumoBloco, inserirTag, pct, kpis, quandoDe, parseEmails, relatorioHtml, toCsv,
  PROVEDORES, provedorDe, problemaProvedor,
} from '../../src/js/camelot/modulos/crm/marketing-core.js';

test('árvore da regra: adicionar, alterar e remover sem mexer no original', () => {
  const r0 = novoGrupo('e');
  const r1 = adicionar(r0, [], novaCond('origem'));
  const r2 = adicionar(r1, [], novoGrupo('ou', [novaCond('abriu')]));
  const r3 = adicionar(r2, [1], novaCond('nome'));
  assert.equal(r0.itens.length, 0);
  assert.equal(contarConds(r3), 3);
  assert.equal(noEm(r3, [1, 1]).campo, 'nome');
  assert.equal(noEm(r3, [5]), null);
  const r4 = alterar(r3, [1, 1], (c) => ({ ...c, cmp: 'igual', valor: 'Ana' }));
  assert.equal(noEm(r4, [1, 1]).valor, 'Ana');
  assert.equal(noEm(r3, [1, 1]).valor, '', 'original intacto');
  const r5 = remover(r4, [1, 0]);
  assert.equal(noEm(r5, [1]).itens.length, 1);
  assert.deepEqual(remover(r5, []), novoGrupo('e'), 'remover a raiz zera a regra');
});

test('campos, comparações e validação', () => {
  assert.deepEqual(novaCond('origem'), { campo: 'origem', cmp: 'igual', valor: 'site' });
  assert.deepEqual(novaCond('criado'), { campo: 'criado', cmp: 'ultimos_dias', valor: '30' });
  assert.equal(trocarCampo({ campo: 'nome', cmp: 'comeca', valor: 'A' }, 'empresa').cmp, 'comeca', 'mesmo tipo mantém a comparação');
  assert.equal(trocarCampo({ campo: 'nome', cmp: 'comeca', valor: 'A' }, 'abriu').cmp, 'sim');
  assert.equal(precisaValor({ campo: 'nome', cmp: 'vazio' }), false);
  assert.equal(precisaValor({ campo: 'abriu', cmp: 'sim' }), false);
  assert.equal(precisaValor({ campo: 'abriu_campanha', cmp: 'sim' }), true);
  for (const f of Object.values(FIELD)) assert.ok(CMPS[f.type]?.length, f.k);
  assert.equal(problemaRegra(novoGrupo('e', [novaCond('origem')])), null);
  assert.match(problemaRegra({ campo: 'nome', cmp: 'contem', valor: ' ' }), /preencha/);
  assert.match(problemaRegra({ campo: 'criado', cmp: 'antes', valor: '05/12/2026' }), /data/);
  assert.match(problemaRegra({ campo: 'criado', cmp: 'ultimos_dias', valor: '0' }), /dias/);
  assert.match(problemaRegra({ campo: 'abriu_campanha', cmp: 'sim', valor: '9' }, [{ id: 1 }]), /campanha/);
  assert.match(problemaRegra({ op: 'talvez', itens: [] }), /E ou OU/);
  assert.match(problemaRegra({ campo: 'senha', cmp: 'igual' }), /desconhecido/);
});

test('regra em português', () => {
  const r = novoGrupo('e', [novaCond('origem'), novoGrupo('ou', [{ campo: 'abriu', cmp: 'sim' }, { campo: 'nome', cmp: 'contem', valor: 'ana' }])]);
  assert.equal(descrever(r), 'Origem do lead é Site E (Abriu algum e-mail: sim OU Nome contém “ana”)');
  assert.equal(descrever(novoGrupo('e')), 'Toda a base com e-mail');
  assert.equal(descrever({ campo: 'clicou_campanha', cmp: 'nao', valor: '3' }, [{ id: 3, name: 'Natal' }]), 'Clicou na campanha “Natal”: não');
});

test('blocos do e-mail', () => {
  const l = [novoBloco('titulo'), novoBloco('texto'), novoBloco('botao')];
  assert.equal(novoBloco('x'), null);
  assert.deepEqual(moverBloco(l, 0, 2).map((b) => b.t), ['texto', 'botao', 'titulo']);
  assert.deepEqual(moverBloco(l, 2, 0).map((b) => b.t), ['botao', 'titulo', 'texto']);
  assert.equal(moverBloco(l, 9, 0), l);
  assert.deepEqual(inserirBloco(l, 1, novoBloco('divisor')).map((b) => b.t), ['titulo', 'divisor', 'texto', 'botao']);
  assert.equal(resumoBloco({ t: 'divisor' }), 'Divisor');
  assert.equal(resumoBloco({ t: 'texto', texto: 'x'.repeat(100) }).length, 70);
  assert.deepEqual(inserirTag('Oi !', 3, 3, '{{nome}}'), { valor: 'Oi {{nome}}!', cursor: 11 });
});

test('números, datas, e-mails colados, relatório e CSV', () => {
  assert.equal(pct(1, 3), '33,3%');
  assert.equal(pct(0, 0), '—');
  assert.equal(kpis({ enviados: 1200, fila: 3, entregues: 1100, aberturas: 300, cliques: 30, bounces: 0, descadastros: 1 })[0][1], '1.200');
  assert.equal(quandoDe('2026-12-24T09:30'), Math.floor(new Date(2026, 11, 24, 9, 30).getTime() / 1000));
  assert.equal(quandoDe('24/12/2026'), null);
  assert.deepEqual(parseEmails('Ana@A.com, <b@b.com>; lixo\nana@a.com c@c'), ['ana@a.com', 'b@b.com']);
  const n = { enviados: 10, fila: 0, entregues: 10, aberturas: 5, cliques: 1, bounces: 0, spam: 0, descadastros: 0 };
  const h = relatorioHtml({ name: '<Natal>', status: 'enviada', email_b: 2, ab_pct: 10, winner: 'b' }, { total: n, a: n, b: n, links: [['https://x.com/?a=<1>', 1]], por_dia: [['2026-12-05', 5, 1]] }, { segmento: 'Todos' });
  assert.ok(h.includes('&lt;Natal&gt;') && !h.includes('<Natal>'));
  assert.ok(h.includes('Versão B') && h.includes('05/12/2026') && h.includes('vencedor: B'));
  assert.equal(toCsv([['a', '=1+1', 'x,y']]), "a,'=1+1,\"x,y\"\n");
});

test('provedores de envio (#151): padrão Brevo, SES sem resultados, conferência de domínio e região', () => {
  assert.equal(provedorDe(undefined).kind, 'brevo', 'sem ajuste, como antes');
  assert.equal(provedorDe({ provider: { kind: 'outro' } }).kind, 'brevo');
  assert.equal(provedorDe({ provider: { kind: 'mailgun' } }).nome, 'Mailgun');
  assert.equal(provedorDe({ provider: { kind: 'ses' } }).resultados, false, 'SES não deixa consultar aberturas e cliques');
  assert.deepEqual(Object.keys(PROVEDORES), ['brevo', 'mailgun', 'ses']);
  assert.equal(problemaProvedor({ kind: 'brevo' }), '');
  assert.equal(problemaProvedor({ kind: 'mailgun', mailgun_domain: 'mg.tavola.com.br' }), '');
  assert.match(problemaProvedor({ kind: 'mailgun', mailgun_domain: 'tavola' }), /domínio/);
  assert.match(problemaProvedor({ kind: 'mailgun', mailgun_domain: 'x/../y.com' }), /domínio/);
  assert.equal(problemaProvedor({ kind: 'ses', ses_region: 'sa-east-1' }), '');
  assert.equal(problemaProvedor({ kind: 'ses', ses_region: 'us-gov-west-1' }), '');
  assert.match(problemaProvedor({ kind: 'ses', ses_region: 'sa-east' }), /região/);
  assert.match(problemaProvedor({ kind: 'x' }), /provedor/);
});
