import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tamanho, uso, rotuloConfirmacao, rotuloNovo, csv, relatorio, inicioPeriodo, nomeAparelho, resumo, alertas } from '../../src/js/settings/usb-core.js';

test('tamanho, uso e nome', () => {
  assert.equal(tamanho(31_900_000_000), '32 GB');
  assert.equal(tamanho(1_500_000_000), '1,5 GB');
  assert.equal(tamanho(512), '512 B');
  assert.equal(uso({ volumes: [{ tamanho: 100, livre: 25 }] }), 0.75);
  assert.equal(uso({ volumes: [{ tamanho: 100, livre: null }] }), null);
  assert.equal(nomeAparelho({ vid: '0781', pid: '5581', fabricante: 'SanDisk' }), 'Aparelho SanDisk');
});

test('confirmação e nome novo espelham o Rust', () => {
  assert.equal(rotuloConfirmacao({ id: 'disk4', volumes: [{ nome: '' }, { nome: 'PEN' }] }), 'PEN');
  assert.equal(rotuloConfirmacao({ id: 'disk4', volumes: [] }), 'disk4');
  assert.deepEqual(rotuloNovo('fat32', 'meu pen'), { rotulo: 'MEU PEN' });
  assert.ok(rotuloNovo('fat32', 'ção').erro);
  assert.ok(rotuloNovo('fat32', 'pendrive-grande').erro);
  assert.deepEqual(rotuloNovo('exfat', 'Fotos/2026'), { rotulo: 'Fotos2026' });
  assert.ok(rotuloNovo('exfat', '   ').erro);
});

test('CSV e relatório', () => {
  const l = [[1_765_000_000, 'sistema', 'conectado', '0781:5581:X', 'Ultra; 32 GB', 'SanDisk · não homologado'], [1_765_000_100, 'voce', 'formatado', '0781:5581:X', 'Ultra', 'disk4 → exFAT “PEN”, GPT']];
  const c = csv(l);
  assert.ok(c.startsWith('﻿Quando;Quem;'));
  assert.ok(c.includes('"Ultra; 32 GB"') && c.includes(';Sistema;conectado;'));
  const r = relatorio({ linhas: l, homologados: [['0781:5581', 'Pen | da Ana']], inventario: { aparelhos: [] } });
  assert.ok(r.includes('- Conexões: 1') && r.includes('- Não homologados conectados: 1') && r.includes('- Formatações: 1'));
  assert.ok(r.includes('Pen \\| da Ana'));
  assert.equal(inicioPeriodo('dia', 100000), 13600);
  assert.equal(inicioPeriodo('tudo'), 0);
});

test('resumo e alertas agrupados por aparelho', () => {
  const l = [
    [300, 'sistema', 'ejetado automaticamente', '0781:5581:X', 'Ultra', 'disk4'],
    [200, 'sistema', 'conectado', '0781:5581:X', 'Ultra', 'SanDisk · não homologado'],
    [150, 'sistema', 'conectado', '05ac:12a8', '', 'Apple · não homologado'],
    [100, 'sistema', 'conectado', '0781:5581:X', '', 'SanDisk · não homologado'],
    [90, 'sistema', 'conectado', '046d:c52b', 'Receptor', 'Logitech'],
    [80, 'voce', 'falha ao formatar', '0781:5581:X', 'Ultra', 'disk4: ocupado'],
    [70, 'voce', 'formatado', '0781:5581:X', 'Ultra', 'disk4 → exFAT'],
  ];
  assert.deepEqual(resumo(l), { conexoes: 4, naoHomologados: 3, ejetadosAuto: 1, formatacoes: 1, apagamentos: 0, falhas: 1 });
  const a = alertas(l);
  assert.deepEqual(a.map((x) => [x.chave, x.vezes, x.ultima, x.ejetado, x.nome]), [['0781:5581:X', 2, 300, true, 'Ultra'], ['05ac:12a8', 1, 150, false, '']]);
  assert.deepEqual(alertas([]), []);
  assert.deepEqual(resumo([]), { conexoes: 0, naoHomologados: 0, ejetadosAuto: 0, formatacoes: 0, apagamentos: 0, falhas: 0 });
});
