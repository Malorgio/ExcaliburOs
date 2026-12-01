import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  forca, filtrar, ordenar, contagens, agruparPorLetra, iniciais, quando, codigoTotp, mesAno, dataBr,
  urlSegura, dominio, secoes, lerTags, novoIdCampo, normalizarMestra, totalAchados, nomeCategoria,
} from '../../src/js/workspace/bainha/bainha-core.js';

test('força: mesmos casos do Rust (gen.rs › CASOS_FORCA)', () => {
  const casos = [
    ['', 0, 0], ['123456', 10, 0], ['Senha123!', 10, 0], ['aaaaaaaa', 12.9, 0], ['abcdefgh', 21.2, 0],
    ['correto', 29.4, 1], ['Tr0ub4dor&3', 72.3, 4], ['cavalo-bateria-grampo-correto', 160.3, 5], ['ação', 27.9, 0],
  ];
  for (const [s, bits, nivel] of casos) {
    const f = forca(s);
    assert.deepEqual([f.bits, f.nivel], [bits, nivel], s);
  }
  assert.equal(forca('Tr0ub4dor&3').rotulo, 'Muito boa');
});

const itens = [
  { id: 'a', titulo: 'Banco do Brasil', subtitulo: 'felipe', url: 'https://bb.com.br', tags: ['finanças'], favorito: true, estado: 'ativo', categoria: 'login', cofre: 'p', alterado: 10 },
  { id: 'b', titulo: 'ávila', subtitulo: '', url: '', tags: ['casa/obra'], favorito: false, estado: 'ativo', categoria: 'nota', cofre: 't', alterado: 30 },
  { id: 'c', titulo: 'Cartão', subtitulo: '•••• 1234', url: '', tags: [], favorito: true, estado: 'arquivado', categoria: 'cartao', cofre: 'p', alterado: 20 },
  { id: 'd', titulo: '2FA backup', subtitulo: '', url: '', tags: ['casa'], favorito: false, estado: 'excluido', categoria: 'nota', cofre: 'p', alterado: 5 },
];

test('filtros da barra lateral e busca sem acento', () => {
  const ids = (v) => v.map((i) => i.id);
  assert.deepEqual(ids(filtrar(itens)), ['a', 'b']);
  assert.deepEqual(ids(filtrar(itens, { tipo: 'favoritos' })), ['a'], 'arquivado não entra em favoritos');
  assert.deepEqual(ids(filtrar(itens, { tipo: 'arquivo' })), ['c']);
  assert.deepEqual(ids(filtrar(itens, { tipo: 'excluidos' })), ['d']);
  assert.deepEqual(ids(filtrar(itens, { tipo: 'cofre', valor: 't' })), ['b']);
  assert.deepEqual(ids(filtrar(itens, { tipo: 'categoria', valor: 'login' })), ['a']);
  assert.deepEqual(ids(filtrar(itens, { tipo: 'tag', valor: 'casa' })), ['b'], 'tag pai inclui as filhas');
  assert.deepEqual(ids(filtrar(itens, { tipo: 'todos' }, 'AVILA')), ['b']);
  assert.deepEqual(ids(filtrar(itens, { tipo: 'todos' }, 'financas')), ['a']);
  assert.deepEqual(ids(filtrar(itens, { tipo: 'todos' }, 'bb.com')), ['a']);
});

test('ordenação, contagens e grupos por letra', () => {
  assert.deepEqual(ordenar(itens).map((i) => i.id), ['d', 'b', 'a', 'c']);
  assert.deepEqual(ordenar(itens, 'alterado').map((i) => i.id), ['b', 'c', 'a', 'd']);
  const c = contagens(itens);
  assert.deepEqual([c.todos, c.favoritos, c.arquivo, c.excluidos], [2, 1, 1, 1]);
  assert.deepEqual(c.categoria, { login: 1, nota: 1 });
  assert.deepEqual(c.tag, { finanças: 1, 'casa/obra': 1 });
  assert.deepEqual(agruparPorLetra(ordenar(itens)).map((g) => [g.letra, g.itens.length]), [['#', 1], ['A', 1], ['B', 1], ['C', 1]]);
});

test('formatação', () => {
  assert.equal(iniciais('Banco do Brasil'), 'BD');
  assert.equal(iniciais(''), '?');
  const agora = 1_000_000;
  assert.equal(quando(agora - 10, agora), 'hoje');
  assert.equal(quando(agora - 86400, agora), 'ontem');
  assert.equal(quando(agora - 5 * 86400, agora), 'há 5 dias');
  assert.equal(quando(0, agora), '—');
  assert.equal(codigoTotp('123456'), '123 456');
  assert.equal(codigoTotp('12345678'), '12345678');
  assert.equal(mesAno('2027-03'), '03/2027');
  assert.equal(dataBr('2026-02-01'), '01/02/2026');
  assert.equal(nomeCategoria('cartao'), 'Cartão de crédito');
});

test('endereços: só http(s) vira link', () => {
  assert.equal(urlSegura('banco.com.br/login'), 'https://banco.com.br/login');
  assert.equal(urlSegura('http://x.com'), 'http://x.com/');
  assert.equal(urlSegura('javascript:alert(1)'), '');
  assert.equal(urlSegura('file:///etc/passwd'), '');
  assert.equal(dominio('https://www.exemplo.com/a'), 'exemplo.com');
  assert.equal(dominio('javascript:x'), '');
});

test('seções, tags, ids de campo, normalização e Sentinela', () => {
  const s = secoes([{ id: 'a', secao: '' }, { id: 'b', secao: 'Recuperação' }, { id: 'c', secao: '' }]);
  assert.deepEqual(s.map((x) => [x.nome, x.campos.map((c) => c.id)]), [['', ['a', 'c']], ['Recuperação', ['b']]]);
  assert.deepEqual(lerTags(' trabalho, #casa ,, trabalho, bancos/pj '), ['trabalho', 'casa', 'bancos/pj']);
  assert.equal(novoIdCampo([{ id: 'campo2' }, { id: 'x' }]), 'campo3');
  assert.equal(novoIdCampo([{ id: 'campo2' }]), 'campo3');
  assert.equal(normalizarMestra('é'), 'é');
  assert.equal(totalAchados({ fracas: [1], reutilizadas: [[1, 2], [3, 4, 5]], inseguras: [], antigas: [1], cartoes: [] }), 7);
  assert.equal(totalAchados(null), 0);
});
