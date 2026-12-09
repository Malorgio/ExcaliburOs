// Hub › Marketing: campanhas (com teste A/B), segmentos (E/OU com contagem ao vivo), e-mails em blocos (arrastar e soltar),
// descadastros, registro e ajustes. Carregado só quando a seção abre. Dados e envio em marketing.rs (decisão #115).
// Texto do banco entra por textContent (el()); a prévia do e-mail vai num <iframe sandbox> sem scripts, com HTML já escapado no Rust.
import { invoke, listen, pickSave } from '../../../api.js';
import { el, clear, toast, errMsg, confirmBox } from '../../../util.js';
import { printHtml } from '../../../export.js';
import { fmtMoney } from '../../../workspace/controle-core.js';
import {
  FIELDS, FIELD, CMPS, MAX_NIVEL, novaCond, novoGrupo, ehGrupo, trocarCampo, alterar, adicionar, remover, problemaRegra, descrever, precisaValor,
  BLOCK_TYPES, BLOCK_LABEL, MERGE_TAGS, novoBloco, moverBloco, inserirBloco, resumoBloco, inserirTag,
  STATUS, pct, fmtNum, fmtQuando, kpis, quandoDe, parseEmails, relatorioHtml, toCsv, PROVEDORES, provedorDe, problemaProvedor,
} from './marketing-core.js';

const ABAS = [['campanhas', 'Campanhas'], ['segmentos', 'Segmentos'], ['emails', 'E-mails'], ['descadastros', 'Descadastros'], ['registro', 'Registro'], ['ajustes', 'Ajustes']];
const M = { aba: 'campanhas', d: null, vista: null, prog: {} };
let host = null;
let H = null;
let desl = [];
let tContagem = 0;
let tPrevia = 0;

const call = async (cmd, args) => { try { return await invoke(cmd, args); } catch (e) { toast(errMsg(e), true); throw e; } };
const editando = () => M.vista && M.vista.tipo !== 'campanha';
const byId = (lista, id) => (id ? (M.d?.[lista] || []).find((x) => x.id === id) : null);
const btn = (text, onclick, extra = {}) => el('button', { class: 'btn' + (extra.primary ? ' primary' : '') + (extra.danger ? ' danger' : ''), text, onclick, disabled: extra.disabled || null, 'aria-label': extra.label || null });

async function carregar() { try { M.d = await invoke('mk_all'); } catch (e) { toast(errMsg(e), true); M.d = M.d || { segments: [], emails: [], campaigns: [], sender: {}, has_key: null, unsubs: 0 }; } }

async function salvarCsv(nome, texto) {
  let p = await pickSave(`${nome}.csv`, [{ name: 'CSV', extensions: ['csv'] }]).catch(() => null);
  if (!p) return;
  if (!p.toLowerCase().endsWith('.csv')) p += '.csv';
  await call('fs_write_text', { path: p, content: texto });
  toast(`Exportado: ${p.split('/').pop()}`);
}

/** Entrada do Hub: monta a seção dentro de `alvo`. `helpers` vem do hub.js (formDialog, head, table, chip, tabs). */
export async function render(alvo, helpers) {
  host = alvo; H = helpers;
  if (!desl.length) {
    desl.push(await listen('mk-progresso', (e) => { M.prog[e.payload.campaign] = e.payload; progresso(); }));
    desl.push(await listen('mk-mudou', async () => { await carregar(); if (!editando()) pintar(); }));
  }
  await carregar();
  pintar();
}
export function desligar() { desl.forEach((f) => f()); desl = []; clearTimeout(tContagem); clearTimeout(tPrevia); host = null; M.vista = null; }

function pintar() {
  if (!host || !M.d) return;
  const corpo = M.vista?.tipo === 'campanha' ? vistaCampanha() : M.vista?.tipo === 'segmento' ? editorSegmento() : M.vista?.tipo === 'email' ? editorEmail()
    : { campanhas: abaCampanhas, segmentos: abaSegmentos, emails: abaEmails, descadastros: abaDescadastros, registro: abaRegistro, ajustes: abaAjustes }[M.aba]();
  clear(host).append(
    el('div', { class: 'mk-abas' }, H.tabs(M.aba, ABAS, async (k) => { M.aba = k; M.vista = null; await carregar(); pintar(); })),
    ...[].concat(corpo).filter(Boolean));
  if (M.aba === 'campanhas' && !M.vista) insights();
}
const abrir = (vista) => { M.vista = vista; pintar(); host?.parentElement?.parentElement?.scrollTo?.(0, 0); };
const voltar = () => el('button', { class: 'btn', text: '‹ Voltar', onclick: () => { M.vista = null; pintar(); } });

// ================================================================ campanhas

function abaCampanhas() {
  const lista = M.d.campaigns;
  const semChave = M.d.has_key === false;
  const prov = provedorDe(M.d);
  return [
    H.head('Campanhas', btn('Exportar registro .csv', async () => salvarCsv('Marketing - registro', await call('mk_report_csv', { what: 'registro' }))), btn('Nova campanha', () => editarCampanha(), { primary: true })),
    semChave ? el('div', { class: 'mk-aviso', role: 'note', text: `Para enviar, guarde a chave do ${prov.nome} em Ajustes (ela fica no Cofre).` }) : null,
    H.table([{ label: 'Campanha' }, { label: 'Situação' }, { label: 'Segmento' }, { label: 'E-mail' }, { label: 'Quando' }],
      lista.map((c) => ({
        cells: [c.name, H.chip(STATUS[c.status] || c.status, 'mk-' + c.status), byId('segments', c.segment)?.name || '—', [byId('emails', c.email_a)?.name, byId('emails', c.email_b)?.name].filter(Boolean).join(' × ') || '—',
          c.status === 'agendada' ? fmtQuando(c.scheduled) : fmtQuando(c.finished || c.started || c.created)],
        onclick: () => abrir({ tipo: 'campanha', id: c.id }),
        menu: [{ label: 'Abrir', action: () => abrir({ tipo: 'campanha', id: c.id }) }, { label: 'Apagar…', action: () => apagar('campanha', c.id, c.name) }],
      })), 'Nenhuma campanha. Crie um segmento e um e-mail, depois a campanha.'),
    el('div', { class: 'mk-insights' }),
  ];
}

async function insights() {
  const alvo = host?.querySelector('.mk-insights');
  if (!alvo) return;
  let l = [];
  try { l = await invoke('mk_insights'); } catch { return; }
  if (!l.length || !alvo.isConnected) return;
  clear(alvo).append(el('h3', { text: 'Do clique à venda' }), el('p', { class: 'muted', text: 'De quem clicou em cada campanha, quantos têm oportunidade no Funil e quanto já foi ganho.' }),
    H.table([{ label: 'Campanha' }, { label: 'Enviados', num: true }, { label: 'Clicaram', num: true }, { label: 'Com oportunidade', num: true }, { label: 'Ganho', num: true }],
      l.map((i) => ({ cells: [i.name, fmtNum(i.enviados), `${fmtNum(i.clicaram)} (${pct(i.clicaram, i.enviados)})`, fmtNum(i.com_oportunidade), fmtMoney(i.ganho)], onclick: () => abrir({ tipo: 'campanha', id: i.campaign }) })), ''));
}

async function editarCampanha(c = { id: 0, ab_pct: 10 }) {
  if (!M.d.segments.length || !M.d.emails.length) { toast('Crie antes um segmento e um e-mail.', true); return; }
  const v = await H.formDialog(c.id ? 'Editar campanha' : 'Nova campanha', [
    { key: 'name', label: 'Nome', value: c.name || '', required: true },
    { key: 'segment', label: 'Segmento', type: 'select', value: c.segment ?? M.d.segments[0].id, options: M.d.segments.map((s) => [s.id, `${s.name} (${s.count < 0 ? '?' : fmtNum(s.count)})`]) },
    { key: 'email_a', label: 'E-mail (versão A)', type: 'select', value: c.email_a ?? M.d.emails[0].id, options: M.d.emails.map((e) => [e.id, e.name]) },
    { key: 'email_b', label: 'Versão B (teste A/B)', type: 'select', value: c.email_b ?? '', options: [['', 'Sem teste A/B'], ...M.d.emails.map((e) => [e.id, e.name])] },
    { key: 'ab_pct', label: 'Público de cada versão no teste (%)', type: 'number', value: c.ab_pct || 10, min: 5, max: 50, hint: 'Com versão B: A e B vão cada uma para essa fatia; você escolhe a vencedora e ela segue para o restante.' },
  ]);
  if (!v) return;
  const campaign = { id: c.id, name: v.name, segment: Number(v.segment) || null, email_a: Number(v.email_a) || null, email_b: Number(v.email_b) || null, ab_pct: v.email_b ? v.ab_pct : 0 };
  const id = await call('mk_campaign_save', { campaign });
  await carregar();
  abrir({ tipo: 'campanha', id });
}

async function apagar(tipo, id, nome) {
  const o = { campanha: 'a campanha', segmento: 'o segmento', email: 'o e-mail' }[tipo];
  if (!(await confirmBox(`Apagar ${o} “${nome}”? ${tipo === 'campanha' ? 'Os resultados guardados dela também saem.' : 'Campanhas que o usam ficam sem ele.'}`, { ok: 'Apagar' }))) return;
  await call('mk_delete', { kind: tipo, id });
  M.vista = null;
  await carregar();
  pintar();
}

function vistaCampanha() {
  const c = byId('campaigns', M.vista.id);
  if (!c) { M.vista = null; return abaCampanhas(); }
  const seg = byId('segments', c.segment);
  const [ea, eb] = [byId('emails', c.email_a), byId('emails', c.email_b)];
  const ab = !!c.email_b;
  const acoes = [];
  if (c.status === 'rascunho') acoes.push(btn('Editar', () => editarCampanha(c)), btn('Agendar…', () => agendar(c)), btn('Enviar agora…', () => enviar(c, seg), { primary: true }));
  if (c.status === 'agendada') acoes.push(btn('Desfazer agendamento', async () => { await call('mk_schedule', { id: c.id, at: null }); await carregar(); pintar(); }));
  if (c.status === 'enviando' || c.status === 'teste_ab') acoes.push(btn('Pausar', async () => { await call('mk_pause', { id: c.id, resume: false }); await carregar(); pintar(); }));
  if (c.status === 'pausada') acoes.push(btn('Retomar envio', async () => { await call('mk_pause', { id: c.id, resume: true }); await carregar(); pintar(); }, { primary: true }));
  if (c.started && provedorDe(M.d).resultados) acoes.push(btn('Atualizar resultados', () => sincronizar(c)));
  if (!['enviando', 'teste_ab'].includes(c.status)) acoes.push(btn('Apagar', () => apagar('campanha', c.id, c.name), { danger: true }));
  const nums = el('div', { class: 'mk-nums', 'aria-live': 'polite' }, el('div', { class: 'muted', text: c.started ? 'Carregando números…' : 'Ainda não enviada.' }));
  if (c.started) numerosCampanha(c, nums, { seg, ea, eb });
  return [
    el('div', { class: 'op-head' }, voltar(), el('h2', { text: c.name }), H.chip(STATUS[c.status] || c.status, 'mk-' + c.status), el('div', { class: 'grow' }), ...acoes),
    el('div', { class: 'hub-fields' },
      campo('Segmento', seg ? `${seg.name} — ${seg.count < 0 ? '?' : fmtNum(seg.count)} pessoa(s) hoje` : '—'),
      campo(ab ? 'Versão A' : 'E-mail', ea ? `${ea.name} — “${ea.subject}”` : '—'),
      ab ? campo('Versão B', eb ? `${eb.name} — “${eb.subject}”` : '—') : null,
      ab ? campo('Teste A/B', `${c.ab_pct}% do público para cada versão${c.winner ? ` · vencedora: ${c.winner.toUpperCase()}` : ''}`) : null,
      c.scheduled ? campo('Agendada para', `${fmtQuando(c.scheduled)} (dispara com o Excalibur aberto e o Cofre desbloqueado)`) : null,
      c.started ? campo('Início', fmtQuando(c.started)) : null,
      c.finished ? campo('Fim', fmtQuando(c.finished)) : null,
      c.synced ? campo('Resultados de', fmtQuando(c.synced)) : null),
    c.last_error ? el('div', { class: 'mk-aviso erro', role: 'alert', text: c.last_error }) : null,
    el('div', { class: 'mk-prog', hidden: true }, el('div', { class: 'mk-barra' }, el('span')), el('span', { class: 'muted' })),
    nums,
  ];
}
const campo = (rotulo, valor) => el('div', { class: 'hub-field' }, el('span', { class: 'muted', text: rotulo }), el('span', { text: valor }));

function progresso() {
  const c = M.vista?.tipo === 'campanha' && byId('campaigns', M.vista.id);
  const p = c && M.prog[c.id];
  const caixa = host?.querySelector('.mk-prog');
  if (!p || !caixa) return;
  const feito = p.sent + p.errors;
  caixa.hidden = p.queued === 0;
  caixa.querySelector('.mk-barra span').style.width = `${p.total ? Math.round((feito / p.total) * 100) : 0}%`;
  caixa.querySelector('.muted').textContent = `${fmtNum(feito)} de ${fmtNum(p.total)} enviados${p.errors ? ` · ${fmtNum(p.errors)} com erro` : ''}`;
  if (p.queued === 0) carregar().then(() => { if (!editando()) pintar(); });
}

async function numerosCampanha(c, alvo, nomes) {
  let st;
  try { st = await invoke('mk_stats', { id: c.id }); } catch (e) { clear(alvo).append(el('div', { class: 'muted', text: errMsg(e) })); return; }
  if (!alvo.isConnected) return;
  if (st.total.fila) { M.prog[c.id] = { campaign: c.id, total: st.total.fila + st.total.enviados + st.total.erros, sent: st.total.enviados, errors: st.total.erros, queued: st.total.fila }; setTimeout(progresso); }
  const ab = !!c.email_b;
  const cards = (n) => el('div', { class: 'op-kpis' }, ...kpis(n).map(([k, v, sub]) => el('div', { class: 'op-kpi' }, el('span', { class: 'muted', text: k }), el('strong', { text: v }), sub ? el('span', { class: 'muted', style: 'font-size:11.5px', text: sub }) : null)));
  const partes = [cards(st.total)];
  if (ab) {
    partes.push(el('h3', { text: 'Teste A/B' }),
      H.table([{ label: 'Versão' }, { label: 'Enviados', num: true }, { label: 'Aberturas', num: true }, { label: 'Cliques', num: true }, { label: 'Descadastros', num: true }],
        [['A', st.a, nomes.ea], ['B', st.b, nomes.eb]].map(([v, n, e]) => ({ cells: [`${v} — ${e?.name || '?'}`, fmtNum(n.enviados), pct(n.aberturas, n.enviados), pct(n.cliques, n.enviados), pct(n.descadastros, n.enviados)] })), ''));
    if (c.status === 'teste_ab' && !st.total.fila) {
      const sug = st.sugestao;
      partes.push(el('div', { class: 'mk-vencedor', role: 'group', 'aria-label': 'Escolher a versão vencedora' },
        el('span', { text: sug ? `Sugestão: versão ${sug.toUpperCase()} (mais cliques${st.a.cliques === st.b.cliques ? ', desempate por aberturas' : ''}). Atualize os resultados antes de decidir.` : 'Sem diferença ainda. Atualize os resultados depois de algumas horas.' }),
        ...['a', 'b'].map((v) => btn(`Enviar ${v.toUpperCase()} ao restante…`, () => vencedor(c, v), { primary: v === sug }))));
    }
  }
  if (st.links.length) partes.push(el('h3', { text: 'Links mais clicados' }), H.table([{ label: 'Endereço' }, { label: 'Pessoas', num: true }], st.links.map(([u, n]) => ({ cells: [u, fmtNum(n)] })), ''));
  if (st.por_dia.length) partes.push(el('h3', { text: 'Por dia' }), H.table([{ label: 'Dia' }, { label: 'Aberturas', num: true }, { label: 'Cliques', num: true }], st.por_dia.map(([d, a, k]) => ({ cells: [d.split('-').reverse().join('/'), fmtNum(a), fmtNum(k)] })), ''));
  partes.push(el('div', { class: 'row', style: 'flex-wrap:wrap;gap:8px' },
    btn('Destinatários .csv', async () => salvarCsv(`${c.name} - destinatários`, await call('mk_report_csv', { what: 'destinatarios', id: c.id }))),
    btn('Relatório em PDF', () => printHtml(relatorioHtml(c, st, { segmento: nomes.seg?.name, emailA: nomes.ea?.name, emailB: nomes.eb?.name })))),
  el('p', { class: 'muted mk-nota', text: provedorDe(M.d).resultados
    ? `Os números vêm do ${provedorDe(M.d).nome} quando você toca em “Atualizar resultados”. Aberturas dependem de o leitor carregar imagens; a pré-carga do Mail do Apple não conta.`
    : 'Com o Amazon SES só os envios ficam registrados aqui: a Amazon entrega aberturas, cliques e bounces por SNS ou Firehose, que precisariam de um servidor. Números de campanhas enviadas antes por outro provedor continuam valendo.' }));
  clear(alvo).append(...partes);
}

async function enviar(c, seg) {
  const n = seg ? await invoke('mk_count', { rule: seg.rule }).catch(() => seg.count) : 0;
  const ab = c.email_b ? ` Teste A/B: ${c.ab_pct}% recebem a versão A e ${c.ab_pct}% a versão B; o restante espera a vencedora.` : '';
  if (!(await confirmBox(`Enviar “${c.name}” para ${fmtNum(n)} pessoa(s) agora, pelo ${provedorDe(M.d).nome}?${ab} Quem se descadastrou não recebe.`, { ok: 'Enviar', danger: false }))) return;
  const q = await call('mk_send', { id: c.id });
  toast(`Envio começou: ${fmtNum(q)} na fila.`);
  await carregar(); pintar();
}

async function vencedor(c, v) {
  if (!(await confirmBox(`Enviar a versão ${v.toUpperCase()} para o restante do segmento (quem ainda não recebeu)?`, { ok: 'Enviar', danger: false }))) return;
  const q = await call('mk_send_winner', { id: c.id, variant: v });
  toast(`Versão ${v.toUpperCase()}: ${fmtNum(q)} na fila.`);
  await carregar(); pintar();
}

async function agendar(c) {
  const d = new Date(Date.now() + 3600e3); d.setMinutes(0, 0, 0);
  const iso = new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
  const v = await H.formDialog(`Agendar ${c.name}`, [{ key: 'at', label: 'Enviar em', type: 'datetime-local', value: iso, hint: 'O envio dispara na hora marcada se o Excalibur estiver aberto e o Cofre desbloqueado; senão, assim que estiverem.' }], { ok: 'Agendar' });
  if (!v) return;
  const at = quandoDe(v.at);
  if (!at) { toast('Data e hora inválidas.', true); return; }
  await call('mk_schedule', { id: c.id, at });
  toast(`Agendada para ${fmtQuando(at)}.`);
  await carregar(); pintar();
}

async function sincronizar(c) {
  try {
    const n = await invoke('mk_sync', { id: c.id });
    toast(n ? `${fmtNum(n)} evento(s) novo(s).` : `Nada novo no ${provedorDe(M.d).nome}.`);
  } catch (e) { toast(errMsg(e), true); }
  await carregar(); pintar();
}

// ================================================================ segmentos

function abaSegmentos() {
  const camps = M.d.campaigns;
  return [
    H.head('Segmentos',
      btn('Exportar .csv', () => salvarCsv('Segmentos', toCsv([['segmento', 'regra', 'pessoas'], ...M.d.segments.map((s) => [s.name, descrever(s.rule, camps), s.count])])), { disabled: !M.d.segments.length }),
      btn('Novo segmento', () => abrir({ tipo: 'segmento', s: { id: 0, name: '', rule: novoGrupo('e', [novaCond('origem')]) } }), { primary: true })),
    H.table([{ label: 'Segmento' }, { label: 'Regra', w: '3fr' }, { label: 'Pessoas', num: true }],
      M.d.segments.map((s) => ({ cells: [s.name, descrever(s.rule, camps), s.count < 0 ? '?' : fmtNum(s.count)], onclick: () => abrir({ tipo: 'segmento', s: structuredClone(s) }),
        menu: [{ label: 'Duplicar', action: () => abrir({ tipo: 'segmento', s: { ...structuredClone(s), id: 0, name: `${s.name} (cópia)` } }) }, { label: 'Apagar…', action: () => apagar('segmento', s.id, s.name) }] })),
      'Nenhum segmento. Um segmento escolhe quem recebe: por origem, status, empresa, data de cadastro ou o que a pessoa fez nas campanhas.'),
  ];
}

function editorSegmento() {
  const V = M.vista;
  const camps = M.d.campaigns.filter((c) => c.started);
  const nome = el('input', { type: 'text', value: V.s.name, placeholder: 'Ex.: Leads de eventos que abriram', 'aria-label': 'Nome do segmento', class: 'mk-nome' });
  nome.addEventListener('input', () => { V.s.name = nome.value; });
  const arvore = el('div', { class: 'mk-regra' });
  const desc = el('p', { class: 'mk-desc' });
  const conta = el('div', { class: 'mk-conta', 'aria-live': 'polite' });
  const previa = el('div', { class: 'mk-pessoas' });
  const mudou = (estrutura) => {
    if (estrutura) clear(arvore).append(grupoUI(V.s.rule, []));
    desc.textContent = descrever(V.s.rule, camps);
    clearTimeout(tContagem);
    tContagem = setTimeout(contar, 250);
  };
  const set = (caminho, fn, estrutura = true) => { V.s.rule = alterar(V.s.rule, caminho, fn); mudou(estrutura); };
  async function contar() {
    const p = problemaRegra(V.s.rule, camps);
    if (p) { conta.textContent = p; conta.className = 'mk-conta erro'; clear(previa); return; }
    try {
      const [n, pessoas] = await Promise.all([invoke('mk_count', { rule: V.s.rule }), invoke('mk_preview_people', { rule: V.s.rule })]);
      if (!conta.isConnected) return;
      conta.className = 'mk-conta';
      conta.textContent = `${fmtNum(n)} pessoa(s) com e-mail neste segmento`;
      clear(previa).append(...[...pessoas.map((x) => el('div', { class: 'mk-pessoa' }, el('span', { text: x.name || x.email }), el('span', { class: 'muted', text: `${x.email} · ${x.kind === 'lead' ? 'lead' : 'contato'}${x.company ? ' · ' + x.company : ''}` }))),
        n > pessoas.length ? el('div', { class: 'muted', text: `… e mais ${fmtNum(n - pessoas.length)}` }) : null].filter(Boolean));
    } catch (e) { conta.className = 'mk-conta erro'; conta.textContent = errMsg(e); }
  }

  function grupoUI(g, caminho) {
    const nivelOk = caminho.length < MAX_NIVEL;
    const opBtn = (op, rot) => el('button', { class: g.op === op ? 'on' : '', text: rot, 'aria-pressed': g.op === op ? 'true' : 'false', onclick: () => set(caminho, (x) => ({ ...x, op })) });
    return el('div', { class: 'mk-grupo', role: 'group', 'aria-label': caminho.length ? 'Grupo de condições' : 'Regra do segmento' },
      el('div', { class: 'mk-grupo-cab' },
        el('span', { class: 'muted', text: caminho.length ? 'Grupo: combinar com' : 'Quem atende a' }),
        el('div', { class: 'seg', role: 'group', 'aria-label': 'Combinar condições' }, opBtn('e', 'todas (E)'), opBtn('ou', 'qualquer uma (OU)')),
        el('div', { class: 'grow' }),
        btn('+ Condição', () => set(caminho, (x) => ({ ...x, itens: [...x.itens, novaCond('origem')] }))),
        nivelOk ? btn('+ Grupo', () => { V.s.rule = adicionar(V.s.rule, caminho, novoGrupo(g.op === 'e' ? 'ou' : 'e', [novaCond('abriu')])); mudou(true); }) : null,
        caminho.length ? el('button', { class: 'btn mk-x', text: '×', 'aria-label': 'Remover grupo', onclick: () => { V.s.rule = remover(V.s.rule, caminho); mudou(true); } }) : null),
      g.itens.length ? null : el('div', { class: 'muted mk-vazio', text: caminho.length ? 'Grupo vazio (não filtra nada).' : 'Sem condições: toda a base com e-mail.' }),
      ...g.itens.flatMap((it, i) => [i ? el('div', { class: 'mk-conector', text: g.op === 'ou' ? 'OU' : 'E' }) : null, ehGrupo(it) ? grupoUI(it, [...caminho, i]) : condUI(it, [...caminho, i])]));
  }

  function condUI(c, caminho) {
    const f = FIELD[c.campo] || FIELDS[0];
    const selCampo = el('select', { 'aria-label': 'Campo', onchange: (e) => set(caminho, (x) => trocarCampo(x, e.target.value)) },
      ...FIELDS.map((x) => el('option', { value: x.k, text: x.label, selected: x.k === c.campo })));
    const selCmp = el('select', { 'aria-label': 'Comparação', onchange: (e) => set(caminho, (x) => ({ ...x, cmp: e.target.value, valor: f.type === 'data' ? (e.target.value === 'ultimos_dias' ? '30' : '') : x.valor })) },
      ...CMPS[f.type].map(([k, n]) => el('option', { value: k, text: n, selected: k === c.cmp })));
    let valor = null;
    if (f.type === 'lista') valor = el('select', { 'aria-label': 'Valor', onchange: (e) => set(caminho, (x) => ({ ...x, valor: e.target.value }), false) }, ...f.options.map(([k, n]) => el('option', { value: k, text: n, selected: k === c.valor })));
    else if (f.type === 'campanha') valor = el('select', { 'aria-label': 'Campanha', onchange: (e) => set(caminho, (x) => ({ ...x, valor: e.target.value }), false) }, el('option', { value: '', text: camps.length ? 'Escolha…' : 'Nenhuma campanha enviada' }), ...camps.map((x) => el('option', { value: String(x.id), text: x.name, selected: String(x.id) === String(c.valor) })));
    else if (precisaValor(c)) {
      const tipo = f.type === 'data' ? (c.cmp === 'ultimos_dias' ? 'number' : 'date') : 'text';
      valor = el('input', { type: tipo, value: c.valor || '', 'aria-label': 'Valor', min: tipo === 'number' ? '1' : null, max: tipo === 'number' ? '3650' : null, class: 'mk-valor' });
      valor.addEventListener('input', () => set(caminho, (x) => ({ ...x, valor: valor.value }), false));
    }
    return el('div', { class: 'mk-cond' }, selCampo, selCmp, valor, el('div', { class: 'grow' }), el('button', { class: 'btn mk-x', text: '×', 'aria-label': `Remover condição ${f.label}`, onclick: () => { V.s.rule = remover(V.s.rule, caminho); mudou(true); } }));
  }

  async function salvar() {
    const p = problemaRegra(V.s.rule, camps);
    if (p) { toast(p, true); return; }
    if (!V.s.name.trim()) { toast('Dê um nome ao segmento.', true); nome.focus(); return; }
    V.s.id = await call('mk_segment_save', { segment: { id: V.s.id, name: V.s.name, rule: V.s.rule } });
    toast('Segmento salvo.');
    await carregar();
    M.vista = null; pintar();
  }
  setTimeout(() => mudou(true));
  return [
    el('div', { class: 'op-head' }, voltar(), el('h2', { text: V.s.id ? 'Editar segmento' : 'Novo segmento' }), el('div', { class: 'grow' }),
      V.s.id ? btn('Apagar', () => apagar('segmento', V.s.id, V.s.name), { danger: true }) : null, btn('Salvar', salvar, { primary: true })),
    nome, desc, arvore, conta, previa,
  ];
}

// ================================================================ e-mails

function abaEmails() {
  return [
    H.head('E-mails', btn('Novo e-mail', () => abrir({ tipo: 'email', e: { id: 0, name: '', subject: '', preheader: '', blocks: ['titulo', 'texto', 'botao'].map(novoBloco) }, sel: 0 }), { primary: true })),
    H.table([{ label: 'E-mail' }, { label: 'Assunto', w: '2fr' }, { label: 'Alterado' }],
      M.d.emails.map((e) => ({ cells: [e.name, e.subject, fmtQuando(e.updated)], onclick: () => abrir({ tipo: 'email', e: structuredClone(e), sel: 0 }),
        menu: [{ label: 'Duplicar', action: () => abrir({ tipo: 'email', e: { ...structuredClone(e), id: 0, name: `${e.name} (cópia)` }, sel: 0 }) }, { label: 'Apagar…', action: () => apagar('email', e.id, e.name) }] })),
      'Nenhum e-mail. Monte um arrastando blocos: título, texto, botão, imagem.'),
  ];
}

function editorEmail() {
  const V = M.vista;
  const E = V.e;
  let ultimo = null; // último campo de texto em foco (para as etiquetas)
  const entrada = (rot, chave, ph = '') => {
    const i = el('input', { type: 'text', value: E[chave] || '', placeholder: ph, 'aria-label': rot });
    i.addEventListener('input', () => { E[chave] = i.value; previa(); });
    i.addEventListener('focus', () => { ultimo = i; });
    return el('label', { class: 'col mk-rot' }, el('span', { class: 'muted', text: rot }), i);
  };
  const lista = el('div', { class: 'mk-blocos', role: 'list', 'aria-label': 'Blocos do e-mail (Alt+setas move; Delete remove)' });
  const props = el('div', { class: 'mk-props', 'aria-label': 'Propriedades do bloco' });
  const frame = el('iframe', { class: 'mk-frame', sandbox: '', title: 'Prévia do e-mail', referrerpolicy: 'no-referrer' });
  const aviso = el('div', { class: 'mk-aviso', role: 'status', hidden: true });

  function previa() {
    clearTimeout(tPrevia);
    tPrevia = setTimeout(async () => {
      try {
        const r = await invoke('mk_render', { email: { id: E.id, name: E.name || 'x', subject: E.subject, preheader: E.preheader, blocks: E.blocks } });
        if (!frame.isConnected) return;
        frame.setAttribute('srcdoc', r.html); // HTML escapado no Rust; iframe sandbox sem scripts
        aviso.hidden = !r.warning; aviso.textContent = r.warning || '';
      } catch (e) { aviso.hidden = false; aviso.textContent = errMsg(e); }
    }, 200);
  }
  const mexer = (nova, sel = V.sel) => { E.blocks = nova; V.sel = Math.max(0, Math.min(sel, E.blocks.length - 1)); pintarBlocos(); previa(); };
  const soltar = (ev, i) => {
    ev.preventDefault();
    lista.querySelectorAll('.alvo').forEach((n) => n.classList.remove('alvo', 'antes', 'depois'));
    const dado = ev.dataTransfer.getData('text/plain');
    if (dado.startsWith('mk-novo:')) { const b = novoBloco(dado.slice(8)); if (b) mexer(inserirBloco(E.blocks, i, b), i); }
    else if (dado.startsWith('mk-mover:')) { const de = Number(dado.slice(9)); mexer(moverBloco(E.blocks, de, de < i ? i - 1 : i), de < i ? i - 1 : i); }
  };
  function pintarBlocos() {
    clear(lista).append(...E.blocks.map((b, i) => {
      const card = el('div', { class: 'mk-bloco' + (i === V.sel ? ' sel' : ''), role: 'listitem', tabindex: '0', draggable: 'true', 'aria-label': `${BLOCK_LABEL[b.t]}: ${resumoBloco(b)}`, 'aria-current': i === V.sel ? 'true' : null },
        el('span', { class: 'mk-bloco-t', text: BLOCK_LABEL[b.t] }), el('span', { class: 'mk-bloco-r', text: resumoBloco(b) }),
        el('div', { class: 'mk-bloco-a' },
          el('button', { class: 'btn mk-x', text: '↑', 'aria-label': 'Subir bloco', disabled: i === 0 || null, onclick: (e) => { e.stopPropagation(); mexer(moverBloco(E.blocks, i, i - 1), i - 1); } }),
          el('button', { class: 'btn mk-x', text: '↓', 'aria-label': 'Descer bloco', disabled: i === E.blocks.length - 1 || null, onclick: (e) => { e.stopPropagation(); mexer(moverBloco(E.blocks, i, i + 1), i + 1); } }),
          el('button', { class: 'btn mk-x', text: '×', 'aria-label': 'Remover bloco', onclick: (e) => { e.stopPropagation(); mexer(E.blocks.filter((_, j) => j !== i), i); } })));
      card.addEventListener('click', () => { V.sel = i; pintarBlocos(); });
      card.addEventListener('keydown', (e) => {
        if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); const p = i + (e.key === 'ArrowUp' ? -1 : 1); if (p >= 0 && p < E.blocks.length) { mexer(moverBloco(E.blocks, i, p), p); lista.children[p]?.focus(); } }
        else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); mexer(E.blocks.filter((_, j) => j !== i), i); lista.children[Math.min(i, E.blocks.length - 1)]?.focus(); }
        else if (e.key === 'Enter') { V.sel = i; pintarBlocos(); props.querySelector('textarea, input')?.focus(); }
      });
      card.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', `mk-mover:${i}`); e.dataTransfer.effectAllowed = 'move'; });
      card.addEventListener('dragover', (e) => { e.preventDefault(); const r = card.getBoundingClientRect(); const antes = e.clientY < r.top + r.height / 2; card.classList.add('alvo'); card.classList.toggle('antes', antes); card.classList.toggle('depois', !antes); });
      card.addEventListener('dragleave', () => card.classList.remove('alvo', 'antes', 'depois'));
      card.addEventListener('drop', (e) => { const r = card.getBoundingClientRect(); soltar(e, e.clientY < r.top + r.height / 2 ? i : i + 1); });
      return card;
    }), el('div', { class: 'mk-fim', text: E.blocks.length ? 'Solte aqui para pôr no fim' : 'Arraste blocos para cá', ondragover: (e) => e.preventDefault(), ondrop: (e) => soltar(e, E.blocks.length) }));
    pintarProps();
  }
  function pintarProps() {
    const b = E.blocks[V.sel];
    clear(props);
    if (!b) { props.append(el('div', { class: 'muted', text: 'Escolha um bloco.' })); return; }
    const muda = (k, v) => { b[k] = v; const card = lista.children[V.sel]; if (card) card.querySelector('.mk-bloco-r').textContent = resumoBloco(b); previa(); };
    const caixa = (rot, k, area, ph = '') => {
      const i = area ? el('textarea', { rows: k === 'texto' && b.t === 'texto' ? '7' : '2', 'aria-label': rot, placeholder: ph }) : el('input', { type: k === 'url' ? 'url' : 'text', 'aria-label': rot, placeholder: ph, value: b[k] || '' });
      if (area) i.value = b[k] || '';
      i.addEventListener('input', () => muda(k, i.value));
      i.addEventListener('focus', () => { ultimo = i; });
      return el('label', { class: 'col mk-rot' }, el('span', { class: 'muted', text: rot }), i);
    };
    props.append(el('h4', { text: BLOCK_LABEL[b.t] }));
    if (b.t === 'titulo') props.append(caixa('Título', 'texto', true));
    else if (b.t === 'texto') props.append(caixa('Texto (linha em branco separa parágrafos)', 'texto', true));
    else if (b.t === 'botao') props.append(caixa('Texto do botão', 'texto', false), caixa('Endereço (https://)', 'url', false, 'https://'));
    else if (b.t === 'imagem') props.append(caixa('Endereço da imagem (https://, hospedada na web)', 'url', false, 'https://'), caixa('Descrição (para quem não vê a imagem)', 'alt', false));
    else props.append(el('p', { class: 'muted', text: b.t === 'divisor' ? 'Uma linha fina entre partes do e-mail.' : 'Um respiro vertical.' }));
  }
  const etiquetas = el('div', { class: 'mk-tags', role: 'group', 'aria-label': 'Inserir etiqueta no campo em foco' }, el('span', { class: 'muted', text: 'Etiquetas:' }),
    ...MERGE_TAGS.map(([tag, rot]) => el('button', { class: 'btn mk-tag', text: rot, title: `${tag} — use {{x|padrão}} para um texto quando faltar`, onmousedown: (e) => e.preventDefault(), onclick: () => {
      if (!ultimo || !ultimo.isConnected) { toast('Clique antes no campo onde a etiqueta entra.', true); return; }
      const r = inserirTag(ultimo.value, ultimo.selectionStart ?? ultimo.value.length, ultimo.selectionEnd ?? ultimo.value.length, tag);
      ultimo.value = r.valor; ultimo.setSelectionRange(r.cursor, r.cursor); ultimo.dispatchEvent(new Event('input')); ultimo.focus();
    } })));
  const paleta = el('div', { class: 'mk-paleta', role: 'list', 'aria-label': 'Blocos (arraste para o e-mail ou clique para adicionar)' },
    ...BLOCK_TYPES.map((t) => {
      const b = el('button', { class: 'mk-peca', role: 'listitem', draggable: 'true', text: t.label, 'aria-label': `Adicionar ${t.label}`, onclick: () => mexer(inserirBloco(E.blocks, E.blocks.length ? V.sel + 1 : 0, novoBloco(t.t)), E.blocks.length ? V.sel + 1 : 0) });
      b.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', `mk-novo:${t.t}`); e.dataTransfer.effectAllowed = 'copy'; });
      return b;
    }));
  const teste = el('input', { type: 'email', placeholder: 'seu@email.com', 'aria-label': 'E-mail para o teste', value: M.d.sender?.email || '' });

  async function salvar() {
    if (!E.name.trim()) { toast('Dê um nome ao e-mail.', true); return; }
    E.id = await call('mk_email_save', { email: { id: E.id, name: E.name, subject: E.subject, preheader: E.preheader, blocks: E.blocks } });
    toast('E-mail salvo.');
    await carregar();
  }
  setTimeout(() => { pintarBlocos(); previa(); });
  return [
    el('div', { class: 'op-head' }, voltar(), el('h2', { text: E.id ? 'Editar e-mail' : 'Novo e-mail' }), el('div', { class: 'grow' }),
      E.id ? btn('Apagar', () => apagar('email', E.id, E.name), { danger: true }) : null, btn('Salvar', salvar, { primary: true })),
    el('div', { class: 'mk-topo' }, entrada('Nome (só para você)', 'name', 'Ex.: Convite do evento'), entrada('Assunto', 'subject', 'Ex.: {{primeiro_nome}}, seu convite'), entrada('Pré-cabeçalho (aparece depois do assunto)', 'preheader')),
    etiquetas,
    el('div', { class: 'mk-editor' },
      el('div', { class: 'col' }, el('h4', { text: 'Blocos' }), paleta),
      el('div', { class: 'col' }, el('h4', { text: 'E-mail' }), lista, props),
      el('div', { class: 'col' }, el('h4', { text: 'Prévia' }), aviso, frame,
        el('p', { class: 'muted mk-nota', text: 'O rodapé com o descadastro é obrigatório e sai em todo e-mail. Imagens remotas não carregam na prévia.' }),
        el('div', { class: 'row' }, teste, btn('Enviar teste', async () => {
          if (!E.subject.trim()) { toast('Escreva o assunto.', true); return; }
          await call('mk_test_send', { email: { id: E.id, name: E.name || 'Sem nome', subject: E.subject, preheader: E.preheader, blocks: E.blocks }, to: teste.value });
          toast(`Teste enviado para ${teste.value}.`);
        })))),
  ];
}

// ================================================================ descadastros, registro, ajustes

function abaDescadastros() {
  const area = el('textarea', { rows: '4', placeholder: 'Cole endereços (um por linha, ou separados por vírgula)', 'aria-label': 'Endereços para descadastrar' });
  const lista = el('div', {}, el('div', { class: 'muted', text: 'Carregando…' }));
  const MOTIVO = { descadastro: 'Pediu para sair', spam: 'Marcou como spam', bounce: 'Endereço inexistente', manual: 'Adicionado por você', resposta: 'Respondeu “Descadastrar”' };
  (async () => {
    const l = await call('mk_unsubs_list').catch(() => []);
    clear(lista).append(H.table([{ label: 'E-mail' }, { label: 'Motivo' }, { label: 'Desde' }, { label: '', w: '90px' }],
      l.map(([e, m, at]) => ({ cells: [e, MOTIVO[m] || m, fmtQuando(at), (m === 'manual' || m === 'bounce') ? el('button', { class: 'btn', text: 'Liberar', 'aria-label': `Liberar ${e}`, onclick: async () => { await call('mk_unsub_remove', { email: e }); await carregar(); pintar(); } }) : el('span')] })),
      'Ninguém na lista de supressão.'));
  })();
  return [
    H.head('Descadastros', btn('Exportar .csv', async () => salvarCsv('Marketing - descadastros', await call('mk_report_csv', { what: 'supressao' })))),
    el('p', { class: 'muted', text: 'Quem está aqui nunca recebe campanha. Entram sozinhos: quem pediu para sair pelo provedor, marcou como spam ou tem endereço inexistente. Quem responder “Descadastrar” ao e-mail chega na sua caixa: cole o endereço aqui.' }),
    area,
    el('div', { class: 'row' }, el('div', { class: 'grow' }), btn('Adicionar à lista', async () => {
      const l = parseEmails(area.value);
      if (!l.length) { toast('Nenhum endereço válido.', true); return; }
      const n = await call('mk_unsubs_add', { emails: l, reason: 'resposta' });
      toast(`${fmtNum(n)} endereço(s) adicionado(s).`);
      await carregar(); pintar();
    }, { primary: true })),
    lista,
  ];
}

function abaRegistro() {
  const lista = el('div', {}, el('div', { class: 'muted', text: 'Carregando…' }));
  (async () => {
    const l = await call('mk_audit_list').catch(() => []);
    clear(lista).append(H.table([{ label: 'Quando' }, { label: 'Quem' }, { label: 'Ação' }, { label: 'Detalhe', w: '3fr' }],
      l.map(([at, quem, acao, det]) => ({ cells: [fmtQuando(at), quem === 'nova' ? H.chip('Nova', 'mk-nova') : 'Você', acao, det] })), 'Nada registrado ainda.'));
  })();
  return [
    H.head('Registro', btn('Exportar .csv', async () => salvarCsv('Marketing - registro', await call('mk_report_csv', { what: 'registro' })))),
    el('p', { class: 'muted', text: 'Tudo o que muda no Marketing — por você ou pela Nova — e cada consulta que a Nova faz.' }),
    lista,
  ];
}

function abaAjustes() {
  const s = M.d.sender || {};
  const i = (rot, v, tipo = 'text', ph = '') => el('input', { type: tipo, value: v || '', 'aria-label': rot, placeholder: ph });
  const nome = i('Nome do remetente', s.nome, 'text', 'Ex.: Loja Avalon');
  const email = i('E-mail do remetente', s.email, 'email', 'contato@seudominio.com.br');
  const end = i('Endereço físico', s.endereco, 'text', 'Rua, número, cidade — UF');
  const prov = provedorDe(M.d);
  const P = M.d.provider || {};
  const chave = i(prov.chave, '', 'password', prov.ph);
  const rot = (t, x, dica) => el('label', { class: 'col mk-rot' }, el('span', { class: 'muted', text: t }), x, dica ? el('span', { class: 'muted', style: 'font-size:11.5px', text: dica }) : null);
  const estado = M.d.has_key == null ? 'O Cofre está bloqueado: desbloqueie para ver ou trocar a chave.' : M.d.has_key ? 'Chave guardada no Cofre.' : 'Nenhuma chave guardada.';
  return [
    H.head('Ajustes'),
    el('section', { class: 'card col mk-cartao' }, el('h3', { text: 'Remetente' }),
      rot('Nome', nome), rot('E-mail', email, prov.dominio), rot('Endereço', end, 'Obrigatório no rodapé (LGPD e regras dos provedores).'),
      el('div', { class: 'row' }, el('div', { class: 'grow' }), btn('Salvar remetente', async () => { await call('mk_settings_save', { sender: { nome: nome.value, email: email.value, endereco: end.value } }); toast('Remetente salvo.'); await carregar(); }, { primary: true }))),
    cartaoProvedor(prov, P),
    el('section', { class: 'card col mk-cartao' }, el('h3', { text: `Chave do ${prov.nome}` }),
      el('p', { class: 'mk-estado', role: 'status', text: estado }),
      rot('Nova chave', chave, `${prov.dica} Fica só no Cofre; o Excalibur nunca a mostra de volta.`),
      el('div', { class: 'row' }, el('div', { class: 'grow' }),
        M.d.has_key ? btn('Remover chave', async () => { if (!(await confirmBox(`Remover a chave do ${prov.nome} do Cofre? Envios${prov.resultados ? ' e resultados' : ''} param até você guardar outra.`, { ok: 'Remover' }))) return; await call('mk_key_set', { key: '', provider: prov.kind }); await carregar(); pintar(); }, { danger: true }) : null,
        btn('Guardar no Cofre', async () => { if (!chave.value.trim()) { toast('Cole a chave.', true); return; } await call('mk_key_set', { key: chave.value, provider: prov.kind }); chave.value = ''; toast('Chave guardada no Cofre.'); await carregar(); pintar(); }, { primary: true })),
      el('p', { class: 'muted mk-nota', text: prov.resultados
        ? `O Excalibur só fala com o ${prov.nome} quando você envia, manda um teste, uma campanha agendada dispara ou você toca em “Atualizar resultados”. Não há webhook nem servidor: aberturas e cliques chegam quando você pede.`
        : 'O Excalibur só fala com o Amazon SES quando você envia, manda um teste ou uma campanha agendada dispara. O SES não deixa consultar aberturas, cliques e bounces (só por SNS ou Firehose, que precisariam de um servidor): aqui ficam os envios e os erros. Descadastros pedidos por e-mail você registra em Descadastros.' })),
  ];
}

/** Escolha do provedor de envio e os dados não secretos dele (domínio, região). As chaves ficam no Cofre, uma por provedor. */
function cartaoProvedor(prov, P) {
  const tipo = el('select', { 'aria-label': 'Provedor de envio' }, ...Object.entries(PROVEDORES).map(([k, p]) => el('option', { value: k, text: p.nome, selected: k === prov.kind || null })));
  const dominio = el('input', { type: 'text', value: P.mailgun_domain || '', 'aria-label': 'Domínio de envio do Mailgun', placeholder: 'mg.suaempresa.com.br' });
  const eu = el('input', { type: 'checkbox', checked: !!P.mailgun_eu || null, 'aria-label': 'Conta do Mailgun na região europeia' });
  const regiao = el('input', { type: 'text', value: P.ses_region || '', 'aria-label': 'Região do Amazon SES', placeholder: 'sa-east-1' });
  const rotulo = (t, x, dica) => el('label', { class: 'col mk-rot' }, el('span', { class: 'muted', text: t }), x, dica ? el('span', { class: 'muted', style: 'font-size:11.5px', text: dica }) : null);
  const mg = el('div', { class: 'col', style: 'gap:8px' }, rotulo('Domínio de envio', dominio, 'O domínio cadastrado no Mailgun (Sending › Domains).'),
    el('label', { class: 'row', style: 'gap:6px' }, eu, el('span', { text: 'Conta na região europeia (api.eu.mailgun.net)' })));
  const ses = rotulo('Região', regiao, 'Onde o SES está configurado na sua conta da AWS (por exemplo, sa-east-1 para São Paulo).');
  const mostrar = () => { mg.hidden = tipo.value !== 'mailgun'; ses.hidden = tipo.value !== 'ses'; };
  tipo.addEventListener('change', mostrar);
  mostrar();
  return el('section', { class: 'card col mk-cartao' }, el('h3', { text: 'Provedor de envio' }),
    rotulo('Enviar por', tipo, 'Cada provedor tem a sua chave no Cofre; trocar de provedor não apaga a chave do outro.'), mg, ses,
    el('div', { class: 'row' }, el('div', { class: 'grow' }), btn('Salvar provedor', async () => {
      const provider = { kind: tipo.value, mailgun_domain: dominio.value.trim(), mailgun_eu: eu.checked, ses_region: regiao.value.trim().toLowerCase() };
      const erro = problemaProvedor(provider);
      if (erro) { toast(erro, true); return; }
      await call('mk_provider_save', { provider });
      toast(`Envio pelo ${PROVEDORES[provider.kind].nome}.`);
      await carregar(); pintar();
    }, { primary: true })));
}

