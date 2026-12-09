// Marketing do Hub — funções puras (sem DOM, sem invoke): regra do segmento como árvore, blocos do e-mail,
// taxas, rótulos e o HTML (escapado) do relatório. Testadas em tests/js/marketing-core.test.mjs.
import { LEAD_SOURCES, LEAD_STATUS } from './hub-core.js';

/** Campos do segmento (mesmas chaves do `marketing.rs`). */
export const FIELDS = [
  { k: 'tipo', label: 'Tipo', type: 'lista', options: [['lead', 'Lead'], ['contato', 'Contato']] },
  { k: 'nome', label: 'Nome', type: 'texto' },
  { k: 'email', label: 'E-mail', type: 'texto' },
  { k: 'dominio', label: 'Domínio do e-mail', type: 'texto' },
  { k: 'empresa', label: 'Empresa', type: 'texto' },
  { k: 'cidade', label: 'Cidade (da conta)', type: 'texto' },
  { k: 'origem', label: 'Origem do lead', type: 'lista', options: Object.entries(LEAD_SOURCES) },
  { k: 'status', label: 'Status do lead', type: 'lista', options: Object.entries(LEAD_STATUS).filter(([k]) => k !== 'convertido' && k !== 'descartado') },
  { k: 'criado', label: 'Cadastrado', type: 'data' },
  { k: 'oportunidade', label: 'Tem oportunidade', type: 'simnao' },
  { k: 'recebeu', label: 'Já recebeu campanha', type: 'simnao' },
  { k: 'abriu', label: 'Abriu algum e-mail', type: 'simnao' },
  { k: 'clicou', label: 'Clicou em algum e-mail', type: 'simnao' },
  { k: 'abriu_campanha', label: 'Abriu a campanha', type: 'campanha' },
  { k: 'clicou_campanha', label: 'Clicou na campanha', type: 'campanha' },
];
export const FIELD = Object.fromEntries(FIELDS.map((f) => [f.k, f]));

export const CMPS = {
  texto: [['contem', 'contém'], ['nao_contem', 'não contém'], ['igual', 'é'], ['diferente', 'não é'], ['comeca', 'começa com'], ['termina', 'termina com'], ['vazio', 'está vazio'], ['nao_vazio', 'está preenchido']],
  lista: [['igual', 'é'], ['diferente', 'não é']],
  data: [['ultimos_dias', 'nos últimos (dias)'], ['depois', 'depois de'], ['antes', 'antes de']],
  simnao: [['sim', 'sim'], ['nao', 'não']],
  campanha: [['sim', 'sim'], ['nao', 'não']],
};
/** Comparações que não pedem valor. */
export const SEM_VALOR = new Set(['vazio', 'nao_vazio']);
export const precisaValor = (c) => {
  const t = FIELD[c.campo]?.type;
  if (t === 'simnao') return false;
  if (t === 'campanha') return true;
  return !SEM_VALOR.has(c.cmp);
};

export const MAX_NIVEL = 3; // grupos dentro de grupos (o Rust aceita até 4)

export const novaCond = (campo = 'origem') => {
  const f = FIELD[campo];
  const cmp = CMPS[f.type][0][0];
  return { campo, cmp, valor: f.type === 'lista' ? f.options[0][0] : f.type === 'data' && cmp === 'ultimos_dias' ? '30' : '' };
};
export const novoGrupo = (op = 'e', itens = []) => ({ op, itens });
export const ehGrupo = (n) => !!n && Array.isArray(n.itens);

/** Troca o campo mantendo a regra válida (comparação e valor voltam ao padrão do tipo novo). */
export function trocarCampo(cond, campo) {
  if (!FIELD[campo]) return cond;
  if (FIELD[cond.campo]?.type === FIELD[campo].type && FIELD[campo].type !== 'lista') return { ...cond, campo };
  return novaCond(campo);
}

/** Nó no caminho (lista de índices a partir da raiz). */
export function noEm(raiz, caminho) {
  let n = raiz;
  for (const i of caminho) { if (!ehGrupo(n) || !n.itens[i]) return null; n = n.itens[i]; }
  return n;
}

/** Copia a árvore trocando o nó no caminho pelo resultado de `fn(nó)` (null remove). */
export function alterar(raiz, caminho, fn) {
  if (!caminho.length) return fn(raiz);
  const [i, ...resto] = caminho;
  if (!ehGrupo(raiz) || i >= raiz.itens.length) return raiz;
  const itens = raiz.itens.slice();
  const novo = alterar(itens[i], resto, fn);
  if (novo == null) itens.splice(i, 1);
  else itens[i] = novo;
  return { ...raiz, itens };
}
export const adicionar = (raiz, caminho, no) => alterar(raiz, caminho, (g) => (ehGrupo(g) ? { ...g, itens: [...g.itens, no] } : g));
export const remover = (raiz, caminho) => alterar(raiz, caminho, () => null) ?? novoGrupo('e');

export function nivel(caminho) { return caminho.length; }
export function contarConds(n) { return ehGrupo(n) ? n.itens.reduce((s, i) => s + contarConds(i), 0) : 1; }

/** Problema da regra para mostrar antes de salvar (null = ok). */
export function problemaRegra(n, campanhas = []) {
  if (ehGrupo(n)) {
    if (n.op !== 'e' && n.op !== 'ou') return 'Grupo deve ser E ou OU.';
    for (const i of n.itens) { const p = problemaRegra(i, campanhas); if (p) return p; }
    return null;
  }
  const f = FIELD[n.campo];
  if (!f) return `Campo desconhecido: ${n.campo}.`;
  if (!CMPS[f.type].some(([k]) => k === n.cmp)) return `Comparação inválida em ${f.label}.`;
  if (f.type === 'data') {
    if (n.cmp === 'ultimos_dias') { const d = Number(n.valor); if (!Number.isInteger(d) || d < 1 || d > 3650) return `${f.label}: dias de 1 a 3650.`; }
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(n.valor || '')) return `${f.label}: escolha a data.`;
  }
  if (f.type === 'campanha' && !campanhas.some((c) => String(c.id) === String(n.valor))) return `${f.label}: escolha a campanha.`;
  if (f.type === 'texto' && precisaValor(n) && !String(n.valor || '').trim()) return `${f.label}: preencha o valor.`;
  return null;
}

/** Regra em português ("Origem do lead é Site E (Abriu algum e-mail: sim OU …)"). */
export function descrever(n, campanhas = [], raiz = true) {
  if (ehGrupo(n)) {
    if (!n.itens.length) return raiz ? 'Toda a base com e-mail' : '(vazio)';
    const s = n.itens.map((i) => descrever(i, campanhas, false)).join(n.op === 'ou' ? ' OU ' : ' E ');
    return raiz || n.itens.length === 1 ? s : `(${s})`;
  }
  const f = FIELD[n.campo];
  if (!f) return '?';
  const cmp = (CMPS[f.type].find(([k]) => k === n.cmp) || [, n.cmp])[1];
  if (f.type === 'simnao') return `${f.label}: ${cmp}`;
  if (f.type === 'campanha') { const c = campanhas.find((x) => String(x.id) === String(n.valor)); return `${f.label} “${c ? c.name : '?'}”: ${cmp}`; }
  if (!precisaValor(n)) return `${f.label} ${cmp}`;
  const v = f.type === 'lista' ? (f.options.find(([k]) => k === n.valor) || [, n.valor])[1] : n.valor;
  return `${f.label} ${cmp} ${f.type === 'texto' ? `“${v}”` : v}`;
}

// ---------------------------------------------------------------- e-mail em blocos

export const BLOCK_TYPES = [
  { t: 'titulo', label: 'Título', novo: () => ({ t: 'titulo', texto: 'Olá, {{primeiro_nome|tudo bem}}!' }) },
  { t: 'texto', label: 'Texto', novo: () => ({ t: 'texto', texto: 'Escreva aqui. Linha em branco separa parágrafos.' }) },
  { t: 'botao', label: 'Botão', novo: () => ({ t: 'botao', texto: 'Saiba mais', url: 'https://' }) },
  { t: 'imagem', label: 'Imagem', novo: () => ({ t: 'imagem', url: 'https://', alt: '' }) },
  { t: 'divisor', label: 'Divisor', novo: () => ({ t: 'divisor' }) },
  { t: 'espaco', label: 'Espaço', novo: () => ({ t: 'espaco' }) },
];
export const BLOCK_LABEL = Object.fromEntries(BLOCK_TYPES.map((b) => [b.t, b.label]));
export const MERGE_TAGS = [['{{primeiro_nome}}', 'Primeiro nome'], ['{{nome}}', 'Nome completo'], ['{{empresa}}', 'Empresa'], ['{{email}}', 'E-mail']];

export function novoBloco(t) { const b = BLOCK_TYPES.find((x) => x.t === t); return b ? b.novo() : null; }
/** Move o bloco `de` para a posição `para` (índice na lista final). */
export function moverBloco(lista, de, para) {
  if (de < 0 || de >= lista.length) return lista;
  const l = lista.slice();
  const [b] = l.splice(de, 1);
  l.splice(Math.max(0, Math.min(para, l.length)), 0, b);
  return l;
}
export function inserirBloco(lista, i, bloco) { const l = lista.slice(); l.splice(Math.max(0, Math.min(i, l.length)), 0, bloco); return l; }
export function resumoBloco(b) {
  if (b.t === 'divisor' || b.t === 'espaco') return BLOCK_LABEL[b.t];
  const s = (b.t === 'imagem' ? b.alt || b.url : b.texto) || '';
  return s.length > 70 ? s.slice(0, 69) + '…' : s;
}
/** Insere `tag` no texto na posição do cursor. */
export function inserirTag(valor, ini, fim, tag) { return { valor: valor.slice(0, ini) + tag + valor.slice(fim), cursor: ini + tag.length }; }

// ---------------------------------------------------------------- provedores de envio (decisão #151)

/** Provedores de e-mail. `resultados: false` = o provedor não deixa consultar aberturas e cliques (SES só por SNS). */
export const PROVEDORES = {
  brevo: { nome: 'Brevo', resultados: true, chave: 'Chave da API do Brevo', ph: 'xkeysib-…',
    dica: 'Em app.brevo.com › SMTP e API › Chaves de API.', dominio: 'O domínio precisa estar verificado no Brevo (SPF e DKIM), senão os e-mails caem no spam.' },
  mailgun: { nome: 'Mailgun', resultados: true, chave: 'Chave da API do Mailgun', ph: 'chave privada da API',
    dica: 'Em app.mailgun.com › API Keys (ou uma chave de envio do domínio, com permissão de ler eventos).', dominio: 'O domínio precisa estar verificado no Mailgun (SPF e DKIM), senão os e-mails caem no spam.' },
  ses: { nome: 'Amazon SES', resultados: false, chave: 'Chave de acesso da AWS', ph: 'AKIA…:segredo',
    dica: 'ID da chave de acesso e o segredo, separados por dois-pontos. Use um usuário do IAM só com a permissão ses:SendEmail.',
    dominio: 'O endereço ou o domínio precisa estar verificado no Amazon SES (com DKIM), e a conta fora do sandbox para enviar a qualquer pessoa.' },
};

/** Provedor escolhido nos dados do mk_all (sem dado, o Brevo, como antes da #151). */
export function provedorDe(d) {
  const kind = PROVEDORES[d?.provider?.kind] ? d.provider.kind : 'brevo';
  return { kind, ...PROVEDORES[kind] };
}

/** Confere o formulário do provedor antes de salvar (o Rust confere de novo). Devolve a mensagem do problema ou ''. */
export function problemaProvedor({ kind, mailgun_domain = '', ses_region = '' } = {}) {
  if (!PROVEDORES[kind]) return 'Escolha o provedor.';
  if (kind === 'mailgun' && !/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/i.test(mailgun_domain.trim())) return 'Informe o domínio de envio do Mailgun (por exemplo, mg.suaempresa.com.br).';
  if (kind === 'ses' && !/^[a-z]{2}(-[a-z]+)+-\d+$/.test(ses_region.trim())) return 'Informe a região do Amazon SES (por exemplo, sa-east-1).';
  return '';
}

// ---------------------------------------------------------------- campanhas e números

export const STATUS = {
  rascunho: 'Rascunho', agendada: 'Agendada', teste_ab: 'Teste A/B', enviando: 'Enviando', pausada: 'Pausada', enviada: 'Enviada',
};
/** Percentual em pt-BR com uma casa ("12,3%"); base zero → "—". */
export function pct(parte, base) {
  if (!base) return '—';
  return `${(Math.round((parte / base) * 1000) / 10).toFixed(1).replace('.', ',')}%`;
}
export const fmtNum = (n) => Number(n || 0).toLocaleString('pt-BR');
export function fmtQuando(ts) {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  return `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}
/** Indicadores de um conjunto de números (do `mk_stats`). */
export function kpis(n) {
  return [
    ['Enviados', fmtNum(n.enviados), n.fila ? `${fmtNum(n.fila)} na fila` : ''],
    ['Entregues', pct(n.entregues, n.enviados), fmtNum(n.entregues)],
    ['Aberturas', pct(n.aberturas, n.enviados), fmtNum(n.aberturas)],
    ['Cliques', pct(n.cliques, n.enviados), fmtNum(n.cliques)],
    ['Bounces', pct(n.bounces, n.enviados), fmtNum(n.bounces)],
    ['Descadastros', pct(n.descadastros, n.enviados), fmtNum(n.descadastros)],
  ];
}
/** datetime-local ("AAAA-MM-DDTHH:MM", hora local) → segundos; inválido → null. */
export function quandoDe(v) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v || '')) return null;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
}
/** Lista de e-mails colada (vírgula, ponto e vírgula, espaço ou linha). */
export function parseEmails(texto) {
  const out = [];
  for (const p of String(texto || '').split(/[\s,;]+/)) {
    const e = p.trim().replace(/^<|>$/g, '').toLowerCase();
    if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && !out.includes(e)) out.push(e);
  }
  return out;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const linha = (cels, th) => `<tr>${cels.map((c) => `<${th ? 'th' : 'td'}>${esc(c)}</${th ? 'th' : 'td'}>`).join('')}</tr>`;

/** Relatório da campanha em HTML escapado (para imprimir em PDF). */
export function relatorioHtml(c, st, { segmento = '', emailA = '', emailB = '' } = {}) {
  const ab = !!c.email_b;
  const partes = [
    `<h1>${esc(c.name)}</h1>`,
    `<p>${esc(STATUS[c.status] || c.status)}${c.started ? ` · início ${esc(fmtQuando(c.started))}` : ''}${c.finished ? ` · fim ${esc(fmtQuando(c.finished))}` : ''}${c.synced ? ` · resultados de ${esc(fmtQuando(c.synced))}` : ''}</p>`,
    `<p>Segmento: ${esc(segmento || '—')} · E-mail${ab ? ' A' : ''}: ${esc(emailA || '—')}${ab ? ` · E-mail B: ${esc(emailB || '—')} · ${esc(c.ab_pct)}% por versão no teste${c.winner ? ` · vencedor: ${esc(c.winner.toUpperCase())}` : ''}` : ''}</p>`,
    '<h2>Resultados</h2>',
    `<table>${linha(['', 'Total', ...(ab ? ['Versão A', 'Versão B'] : [])], true)}${kpis(st.total).map(([k], i) => linha([k, ...[st.total, ...(ab ? [st.a, st.b] : [])].map((n) => { const v = kpis(n)[i]; return i === 0 ? v[1] : `${v[1]} (${v[2]})`; })])).join('')}</table>`,
  ];
  if (st.links?.length) partes.push('<h2>Links mais clicados</h2>', `<table>${linha(['Endereço', 'Pessoas'], true)}${st.links.map(([u, n]) => linha([u, fmtNum(n)])).join('')}</table>`);
  if (st.por_dia?.length) partes.push('<h2>Por dia</h2>', `<table>${linha(['Dia', 'Aberturas', 'Cliques'], true)}${st.por_dia.map(([d, a, k]) => linha([d.split('-').reverse().join('/'), fmtNum(a), fmtNum(k)])).join('')}</table>`);
  partes.push('<p style="color:#666;font-size:11px">Aberturas dependem de imagens carregadas e podem ser subestimadas; pré-carga do Mail do Apple não conta como abertura. Números do provedor de e-mail, buscados sob pedido.</p>');
  return partes.join('\n');
}

/** CSV simples (vírgula, aspas quando precisa, fórmulas neutralizadas). */
export function toCsv(rows) {
  const cel = (v) => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return rows.map((r) => r.map(cel).join(',')).join('\n') + '\n';
}
