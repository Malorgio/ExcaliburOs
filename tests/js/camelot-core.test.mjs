import { test } from 'node:test';
import assert from 'node:assert/strict';
import { papeis, rotuloPapeis } from '../../src/js/camelot/modulos/gestao/operador-core.js';
import { MODULOS, prontos, modulo, moduloDe, destino, unificar, filtrarContatos, chaveNome, possiveisDuplicados } from '../../src/js/camelot/camelot-core.js';

// seções que existiam no Hub e no Operador antes do Camelot (decisão #144): nenhuma pode ficar sem módulo
const HUB = ['inicio', 'funil', 'leads', 'contas', 'contatos', 'atividades', 'marketing'];
const OPS = ['inicio', 'propostas', 'pessoas', 'itens', 'financeiro', 'folha', 'empresa'];

test('toda seção do Hub e do Operador tem exatamente um módulo pronto', () => {
  for (const [base, secoes] of [['hub', HUB], ['ops', OPS]]) {
    for (const s of secoes) {
      const donos = prontos().filter((m) => m.base === base && m.secoes?.includes(s));
      assert.equal(donos.length, 1, `${base}/${s}: ${donos.map((m) => m.id)}`);
    }
  }
});

test('módulos sem tela ficam fora da grade; ids únicos e com ícone', () => {
  const ids = MODULOS.map((m) => m.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const m of MODULOS) assert.ok(m.icone && m.nome && m.desc, m.id);
  // módulo sem tela (pronto: false) nunca aparece; hoje todos têm tela (Etapa B concluída, decisões #145 a #147)
  assert.ok(MODULOS.filter((m) => !m.pronto).every((m) => !prontos().includes(m) && modulo(m.id) === null));
  assert.equal(prontos().length, MODULOS.length);
  assert.equal(moduloDe('faturamento', 'faturas'), 'faturamento', 'Faturamento (decisão #146)');
  assert.equal(moduloDe('pdv', 'vendas'), 'pdv', 'PDV (decisão #147)');
  assert.equal(modulo('nao-existe'), null);
  assert.equal(modulo('crm').nome, 'CRM');
  // Etapa B (decisão #145): Estoque e Compras têm tela própria
  assert.equal(modulo('estoque').base, 'estoque');
  assert.equal(moduloDe('estoque', 'movimentos'), 'estoque');
  assert.equal(moduloDe('compras', 'pedidos'), 'compras');
  assert.deepEqual(destino({ modulo: 'compras', section: 'pedidos', sugerir: true }), { modulo: 'compras', payload: { section: 'pedidos', sugerir: true } });
});

test('ids antigos e seções levam ao módulo certo', () => {
  assert.equal(moduloDe('hub', 'leads'), 'crm');
  assert.equal(moduloDe('hub', 'marketing'), 'marketing');
  assert.equal(moduloDe('ops', 'propostas'), 'vendas');
  assert.equal(moduloDe('ops', 'folha'), 'rh');
  assert.equal(moduloDe('ops', 'empresa'), 'configuracoes');
  assert.equal(moduloDe('ops', 'inicio'), 'financeiro');
  assert.equal(moduloDe('hub', 'nao-existe'), 'crm');
  assert.deepEqual(destino({ de: 'ops', section: 'propostas', proposal: 7 }), { modulo: 'vendas', payload: { section: 'propostas', proposal: 7 } });
  assert.deepEqual(destino({ de: 'hub' }), { modulo: 'crm', payload: {} });
  assert.deepEqual(destino({ modulo: 'rh' }), { modulo: 'rh', payload: {} });
  assert.deepEqual(destino({ modulo: 'pdv', section: 'sessao' }), { modulo: 'pdv', payload: { section: 'sessao' } });
  assert.deepEqual(destino({ modulo: 'nao-existe' }), { modulo: null, payload: {} });
  assert.deepEqual(destino(undefined), { modulo: null, payload: {} });
});

test('Contatos: conta já cadastrada em Vendas vira uma linha; o resto entra uma vez, por nome', () => {
  const hub = {
    accounts: [{ id: 1, name: 'Távola Ltda', kind: 'cliente', email: '', phone: '11 1111', doc: '', op_party: 10 }, { id: 2, name: 'Ávalon SA', kind: 'prospect', email: 'a@x.com', op_party: null }],
    contacts: [{ id: 5, name: 'Artur', account: 1, email: 'artur@tavola.com', phone: '' }],
  };
  const parties = [
    { id: 10, kind: 'cliente', name: 'Távola Ltda', doc: '11.222.333/0001-81', email: 'fin@tavola.com', phone: '' },
    { id: 11, kind: 'fornecedor', name: 'Bruno Silva', doc: '529.982.247-25', email: '', phone: '' },
  ];
  const l = unificar(hub, parties);
  assert.deepEqual(l.map((x) => x.nome), ['Artur', 'Ávalon SA', 'Bruno Silva', 'Távola Ltda']);
  const tavola = l.find((x) => x.nome === 'Távola Ltda');
  assert.deepEqual(tavola.onde, { crm: { kind: 'conta', id: 1 }, vendas: { id: 10 } });
  assert.equal(tavola.email, 'fin@tavola.com', 'e-mail de Vendas preenche o que falta no CRM');
  assert.equal(tavola.doc, '11.222.333/0001-81');
  assert.equal(l.find((x) => x.nome === 'Bruno Silva').tipo, 'pessoa', 'CPF = pessoa');
  assert.deepEqual(filtrarContatos(l, 'avalon').map((x) => x.nome), ['Ávalon SA']);
  assert.deepEqual(filtrarContatos(l, '', 'fornecedores').map((x) => x.nome), ['Bruno Silva']);
  assert.deepEqual(filtrarContatos(l, '', 'clientes').map((x) => x.nome), ['Távola Ltda']);
  assert.deepEqual(filtrarContatos(l, '', 'pessoas').map((x) => x.nome), ['Artur', 'Bruno Silva']);
  assert.deepEqual(unificar(), []);
});

test('cadastro único (#149): papéis do parceiro, nome para comparar e possíveis duplicados', () => {
  assert.deepEqual(papeis({ client: true, supplier: true }), ['cliente', 'fornecedor']);
  assert.deepEqual(papeis({ kind: 'fornecedor' }), ['fornecedor'], 'formato antigo');
  assert.deepEqual(papeis({ kind: 'contato', client: false, supplier: false }), []);
  assert.equal(rotuloPapeis({ client: true, supplier: true }), 'Cliente e fornecedor');
  assert.equal(rotuloPapeis({ client: false, supplier: false }), 'Contato (CRM)');
  assert.equal(chaveNome('Távola Comércio LTDA.'), 'tavola comercio');
  assert.equal(chaveNome('ÁVALON S/A'), 'avalon');
  const g = possiveisDuplicados([
    { id: 1, name: 'Távola Ltda', doc: '' },
    { id: 2, name: 'TAVOLA', doc: '11.222.333/0001-81' },
    { id: 3, name: 'Bruno Silva', doc: '529.982.247-25' },
    { id: 4, name: 'Bruno  Silva', doc: '111.444.777-35' },
    { id: 5, name: 'Merlin', doc: '' },
  ]);
  assert.deepEqual(g.map((x) => x.map((p) => p.id)), [[1, 2]], 'documentos diferentes não são duplicados');
  assert.deepEqual(possiveisDuplicados(), []);
  const l = unificar({ accounts: [{ id: 1, name: 'Loja', kind: 'prospect', op_party: 9 }] }, [{ id: 9, name: 'Loja', kind: 'fornecedor', client: false, supplier: true }]);
  assert.deepEqual(l[0].papeis, ['fornecedor', 'prospect']);
});
