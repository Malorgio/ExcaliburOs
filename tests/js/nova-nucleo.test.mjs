import test from 'node:test';
import assert from 'node:assert/strict';
import { ferramentas } from '../../src/js/ai/nova-modelos.js';
import { termos, cruzar, textoCruzado, conflitos, livres, sugerir, padroes, proximaSegunda, planejarSemana } from '../../src/js/ai/nova-nucleo.js';

const ev = (id, title, s, e, extra = {}) => ({ id, title, occ_start: s, occ_end: e, all_day: false, location: '', notes: '', ...extra });

test('termos sem palavras vazias nem acento', () => {
  assert.deepEqual(termos('Projetos em andamento com a Ana'), ['projetos', 'andamento', 'ana']);
});

test('busca unificada cruza agenda, notas, contatos e arquivos e liga as pessoas', () => {
  const r = cruzar('projeto atlas', {
    eventos: [ev(1, 'Reunião projeto Atlas com Ana Souza', '2026-12-14T10:00', '2026-12-14T11:00'), ev(2, 'Dentista', '2026-12-15T09:00', '2026-12-15T10:00')],
    lembretes: [{ id: 3, title: 'Mandar orçamento do Atlas', at: '2026-12-12T09:00' }],
    notas: [{ name: 'Atlas — escopo', path: '/n/atlas.md', snippet: 'Bruno cuida do backend do projeto' }],
    pessoas: [{ id: 7, name: 'Ana Souza' }, { id: 8, name: 'Bruno Lima' }, { id: 9, name: 'Carla' }],
    arquivos: [{ path: '/home/Documents/atlas-proposta.pdf' }, { path: '/home/x.txt' }],
  });
  const tipos = r.itens.map((i) => i.tipo);
  assert.ok(['compromisso', 'lembrete', 'nota', 'arquivo'].every((t) => tipos.includes(t)), tipos.join());
  assert.ok(!r.itens.some((i) => i.titulo === 'Dentista'));
  assert.deepEqual(r.pessoas.map((p) => p.nome).sort(), ['Ana Souza', 'Bruno Lima']);
  assert.equal(r.itens[0].titulo, 'Reunião projeto Atlas com Ana Souza'); // dois termos
  assert.match(textoCruzado(r), /pessoas: Ana Souza/);
  assert.match(textoCruzado(cruzar('nada', {})), /Nada encontrado/);
});

test('conflitos, horários livres e sugestão', () => {
  const occs = [ev(1, 'A', '2026-12-14T10:00', '2026-12-14T11:00'), ev(2, 'B', '2026-12-14T10:30', '2026-12-14T11:30'), ev(3, 'C', '2026-12-14T11:30', '2026-12-14T12:00'), ev(4, 'Feriado', '2026-12-14', '2026-12-14', { all_day: true })];
  const c = conflitos(occs);
  assert.equal(c.length, 1); assert.equal(c[0].b.title, 'B');
  assert.deepEqual(livres(occs, '2026-12-14').map((l) => `${l.inicio}-${l.fim}`), ['09:00-10:00', '12:00-18:00']);
  assert.deepEqual(sugerir(occs, c[0]), { id: 2, titulo: 'B', novoInicio: '2026-12-14T12:00', novoFim: '2026-12-14T13:00' });
});

test('padrões das últimas semanas viram o plano da semana seguinte', () => {
  const hist = [];
  for (const d of ['2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07']) hist.push(ev(0, 'Daily do time', `${d}T09:30`, `${d}T10:00`)); // segundas
  for (const d of ['2026-11-20', '2026-12-04']) hist.push(ev(0, 'Academia', `${d}T18:00`, `${d}T19:00`)); // só 2 sextas
  for (const d of ['2026-11-18', '2026-11-25', '2026-12-02']) hist.push(ev(0, '1:1 com Ana', `${d}T14:00`, `${d}T14:30`)); // quartas
  const p = padroes(hist);
  assert.deepEqual(p.map((x) => `${x.nomeDia} ${x.inicio} ${x.titulo}`), ['segunda 09:30 Daily do time', 'quarta 14:00 1:1 com Ana']);
  const seg = proximaSegunda(new Date(2026, 11, 11)); // quinta, 11/12
  assert.equal(seg.getDate(), 14);
  const ocup = [ev(9, 'Cliente', '2026-12-16T14:00', '2026-12-16T15:00'), ev(10, 'Daily do time', '2026-12-14T09:30', '2026-12-14T10:00')];
  const plano = planejarSemana(p, ocup, seg);
  assert.deepEqual(plano.ignorados.map((i) => i.titulo), ['Daily do time']);
  assert.equal(plano.propostas.length, 1);
  assert.equal(plano.propostas[0].inicio, '2026-12-16T08:00'); // 14h ocupado → primeiro livre do dia
  assert.match(plano.propostas[0].motivo, /ocupado/);
});

test('pedidos amplos, de planejamento e de automação levam as ferramentas do núcleo', () => {
  assert.ok(ferramentas('quais projetos estão em andamento?').has('contexto_unificado'));
  const p = ferramentas('planeja minha próxima semana');
  assert.ok(p.has('planejar_semana') && p.has('criar_varios'));
  assert.ok(ferramentas('tem conflito na agenda de quinta?').has('agenda_conflitos'));
  assert.ok(ferramentas('automatiza isso com um script').has('executar_script'));
  assert.ok(!ferramentas('oi').has('executar_script'));
});
