// Camelot: partes puras (testadas em tests/js/camelot-core.test.mjs). Decisão #144.
// Cada módulo é um manifesto. `base` diz qual tela monta o módulo: 'hub' (CRM e Marketing), 'ops' (Vendas, Financeiro,
// RH e Configurações) ou um módulo próprio do Camelot. `secoes` são as seções daquela tela que o módulo mostra.
// Módulo com `pronto: false` não aparece na grade (sem fingir que existe; regra do prompt definitivo §19.8).
// Estoque, Compras, Faturamento e PDV (decisões #145 a #147) são módulos próprios, em modulos/<id>/.
import { papeis } from './modulos/gestao/operador-core.js';

export const MODULOS = [
  { id: 'crm', nome: 'CRM', base: 'hub', secoes: ['inicio', 'funil', 'leads', 'contas', 'contatos', 'atividades'], pronto: true,
    desc: 'Leads, funil de oportunidades, contas, contatos e atividades na Agenda.',
    icone: '<path d="M4 5h16l-6 7.5V19l-4 1.5v-8z"/>' },
  { id: 'vendas', nome: 'Vendas', base: 'ops', secoes: ['propostas', 'pessoas', 'itens'], pronto: true,
    desc: 'Propostas com itens e desconto, clientes, fornecedores e catálogo.',
    icone: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h7M9 8h3"/>' },
  { id: 'financeiro', nome: 'Financeiro', base: 'ops', secoes: ['inicio', 'financeiro'], rotulos: { inicio: 'Visão geral' }, pronto: true,
    desc: 'Visão geral da empresa, contas a receber e a pagar.',
    icone: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h3"/>' },
  { id: 'rh', nome: 'RH e Folha', base: 'ops', secoes: ['folha'], pronto: true,
    desc: 'Folha de pagamento, holerites, férias, 13º e rescisão.',
    icone: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>' },
  // o Marketing guarda estado no próprio módulo (marketing.js): uma janela de cada vez
  { id: 'marketing', nome: 'Marketing', base: 'hub', secoes: ['marketing'], pronto: true, unico: true,
    desc: 'Segmentos, e-mails por blocos e campanhas com teste A/B.',
    icone: '<path d="M4 10v4h3l6 4V6l-6 4z"/><path d="M16.5 9.5a3.5 3.5 0 0 1 0 5"/><path d="M7 14l1 5h2.5l-1-4.4"/>' },
  { id: 'contatos', nome: 'Contatos', base: 'contatos', pronto: true,
    desc: 'Cadastro único de clientes, fornecedores e contas do CRM, com possíveis duplicados.',
    icone: '<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="10" r="2.6"/><path d="M8 17c.6-2 2.1-3 4-3s3.4 1 4 3"/>' },
  { id: 'configuracoes', nome: 'Configurações', base: 'ops', secoes: ['empresa'], pronto: true,
    desc: 'Dados da empresa e tabelas da folha.',
    icone: '<path d="M4 21V5l8-2v18M12 9h8v12H4"/><path d="M8 8v.01M8 12v.01M8 16v.01M16 13v.01M16 17v.01"/>' },
  // Etapa B (decisão #145): módulos próprios do Camelot, sobre os produtos e fornecedores de Vendas
  { id: 'estoque', nome: 'Estoque', base: 'estoque', secoes: ['saldos', 'movimentos'], pronto: true,
    desc: 'Saldos, entradas, saídas, inventário e estoque mínimo por produto.',
    icone: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>' },
  { id: 'compras', nome: 'Compras', base: 'compras', secoes: ['pedidos'], pronto: true,
    desc: 'Pedidos a fornecedores; ao receber, entra no estoque e em A pagar.',
    icone: '<path d="M4 5h2l2 11h10l2-8H7"/><circle cx="9" cy="19.5" r="1.3"/><circle cx="17" cy="19.5" r="1.3"/>' },
  { id: 'faturamento', nome: 'Faturamento', base: 'faturamento', secoes: ['faturas'], pronto: true,
    desc: 'Faturas de cobrança (sem valor fiscal) a partir das vendas, com parcelas e baixa no estoque.', icone: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>' },
  { id: 'pdv', nome: 'PDV', base: 'pdv', secoes: ['caixa', 'vendas', 'sessao'], pronto: true,
    desc: 'Venda de balcão com leitor de código de barras, troco, cupom não fiscal e fechamento de caixa.', icone: '<rect x="4" y="4" width="16" height="11" rx="2"/><path d="M8 19h8M12 15v4"/>' },
];

export const prontos = () => MODULOS.filter((m) => m.pronto);
export const modulo = (id) => MODULOS.find((m) => m.id === id && m.pronto) || null;

/** Módulo que mostra a seção `secao` da tela `base`; sem dono, o módulo principal da tela. */
export function moduloDe(base, secao) {
  const dono = prontos().find((m) => m.base === base && m.secoes?.includes(secao));
  if (dono) return dono.id;
  return base === 'hub' ? 'crm' : base === 'ops' ? 'financeiro' : base;
}

/**
 * Pedido de abertura → { modulo, payload } (modulo null = grade de módulos).
 * Aceita { modulo } (novo) e os ids antigos que o wm.js marca em `de` ('hub' ou 'ops', com `section`, `proposal`…).
 */
export function destino(payload) {
  const p = payload || {};
  if (p.modulo && modulo(p.modulo)) return { modulo: p.modulo, payload: semRota(p) };
  if (p.de === 'hub' || p.de === 'ops') return { modulo: moduloDe(p.de, p.section || 'inicio'), payload: semRota(p) };
  return { modulo: null, payload: semRota(p) };
}
const semRota = (p) => { const { modulo: _m, de: _d, ...resto } = p; return resto; };

// ---------- Contatos: cadastro único de parceiros (decisão #149). Conta do CRM e parceiro de Vendas são o mesmo
// cadastro (`op_party`); contatos do CRM são as pessoas das contas.
const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Nome para comparar: sem acento, pontuação nem sufixo de empresa (Ltda, ME, EPP, EIRELI, S/A, SA). */
export function chaveNome(nome) {
  return semAcento(nome).replace(/[^a-z0-9 ]+/g, ' ').replace(/\b(ltda|me|epp|eireli|s ?a|cia)\b/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Possíveis duplicados: parceiros com o mesmo nome (chaveNome). Mesmo CPF/CNPJ não aparece aqui porque o Rust junta
 * sozinho; documentos diferentes também não, porque são parceiros diferentes. Devolve [[parceiro, …], …] com 2 ou mais.
 */
export function possiveisDuplicados(parties = []) {
  const grupos = new Map();
  for (const p of parties) {
    const k = chaveNome(p.name);
    if (!k) continue;
    grupos.set(k, [...(grupos.get(k) || []), p]);
  }
  const out = [];
  for (const g of grupos.values()) {
    if (g.length < 2) continue;
    const docs = new Set(g.map((p) => String(p.doc || '').replace(/\D/g, '')).filter(Boolean));
    if (docs.size > 1) continue;
    out.push(g);
  }
  return out.sort((a, b) => String(a[0].name).localeCompare(String(b[0].name), 'pt-BR', { sensitivity: 'base' }));
}

/**
 * Junta os cadastros sem duplicar: a conta do CRM e o parceiro dela (`op_party`) viram uma linha só.
 * Devolve [{ chave, tipo: 'empresa'|'pessoa', nome, email, telefone, doc, onde: { crm?, vendas? }, papeis: [] }] por nome.
 */
export function unificar({ accounts = [], contacts = [] } = {}, parties = []) {
  const porParte = new Map(parties.map((p) => [p.id, p]));
  const usadas = new Set();
  const linhas = [];
  for (const a of accounts) {
    const parte = a.op_party ? porParte.get(a.op_party) : null;
    if (parte) usadas.add(parte.id);
    linhas.push({
      chave: `conta-${a.id}`, tipo: 'empresa', nome: a.name, email: a.email || parte?.email || '', telefone: a.phone || parte?.phone || '',
      doc: a.doc || parte?.doc || '', onde: { crm: { kind: 'conta', id: a.id }, ...(parte ? { vendas: { id: parte.id } } : {}) },
      papeis: [...(parte ? papeis(parte) : []), a.kind].filter((x, i, l) => x && l.indexOf(x) === i),
    });
  }
  for (const c of contacts) {
    linhas.push({ chave: `contato-${c.id}`, tipo: 'pessoa', nome: c.name, email: c.email || '', telefone: c.phone || '', doc: '', empresa: c.account || null,
      onde: { crm: { kind: 'contato', id: c.id } }, papeis: ['contato'] });
  }
  for (const p of parties) {
    if (usadas.has(p.id)) continue;
    const digitos = String(p.doc || '').replace(/\D/g, '');
    linhas.push({ chave: `parte-${p.id}`, tipo: digitos.length === 11 ? 'pessoa' : 'empresa', nome: p.name, email: p.email || '', telefone: p.phone || '', doc: p.doc || '',
      onde: { vendas: { id: p.id } }, papeis: papeis(p).length ? papeis(p) : ['contato'] });
  }
  return linhas.sort((x, y) => String(x.nome).localeCompare(String(y.nome), 'pt-BR', { sensitivity: 'base' }));
}

/** Filtro da lista de Contatos: termo sem acento em nome, e-mail, telefone e documento; aba por tipo ou papel. */
export function filtrarContatos(linhas, termo = '', aba = 'todos') {
  const t = semAcento(termo.trim());
  const naAba = {
    todos: () => true, empresas: (l) => l.tipo === 'empresa', pessoas: (l) => l.tipo === 'pessoa',
    clientes: (l) => l.papeis.includes('cliente'), fornecedores: (l) => l.papeis.includes('fornecedor'),
  }[aba] || (() => true);
  return linhas.filter((l) => naAba(l) && (!t || [l.nome, l.email, l.telefone, l.doc].some((v) => semAcento(v).includes(t))));
}
