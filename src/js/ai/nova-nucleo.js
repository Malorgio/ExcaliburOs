// Núcleo da Nova (decisão #197): o que ela cruza e calcula sozinha, direto nos dados do Excalibur, sem abrir janela.
// Funções puras (testadas em tests/js/nova-nucleo.test.mjs): busca unificada (Agenda, lembretes, Notas, contatos e
// arquivos numa chamada só, com as pessoas ligadas a cada item), conflitos de agenda, horários livres e padrões das
// últimas semanas para propor a semana seguinte. A Nova propõe; criar em lote pede um "sim" (ferramenta "ask").

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
const minutos = (s) => { const m = /T(\d{2}):(\d{2})/.exec(s || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const dia = (s) => String(s || '').slice(0, 10);
export const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/** Termos da consulta (sem palavras vazias, sem acento). */
export function termos(q) {
  const vazias = new Set(['de', 'da', 'do', 'das', 'dos', 'a', 'o', 'as', 'os', 'e', 'em', 'no', 'na', 'nos', 'nas', 'com', 'para', 'pra', 'por', 'um', 'uma', 'que', 'meu', 'minha', 'meus', 'minhas', 'sobre', 'tudo']);
  return fold(q).split(/[^a-z0-9@.+-]+/).filter((t) => t.length > 1 && !vazias.has(t));
}

const pontos = (texto, ts) => { const f = fold(texto); return ts.reduce((n, t) => n + (f.includes(t) ? 1 : 0), 0); };

/**
 * Busca unificada. `fontes`: { eventos (ocorrências), lembretes, notas ({name, path, snippet}), pessoas, arquivos ({path}) }.
 * Devolve { itens: [{ tipo, titulo, quando?, ref, pessoas: [nomes], pontos }], pessoas: [{ nome, itens }] } — os itens
 * mais relevantes primeiro, e cada pessoa da agenda de contatos citada em algum item, com quantos itens a citam.
 */
export function cruzar(q, fontes, { max = 30 } = {}) {
  const ts = termos(q);
  const pessoas = (fontes.pessoas || []).filter((p) => p.name && p.name.trim().length > 1);
  const citadas = (texto) => { const f = fold(texto); return pessoas.filter((p) => fold(p.name).split(' ').filter((x) => x.length > 2).some((x) => new RegExp(`\\b${x}\\b`).test(f))).map((p) => p.name); };
  const itens = [];
  const pega = (tipo, titulo, texto, ref, quando = '') => {
    const p = ts.length ? pontos(`${titulo} ${texto}`, ts) : 1;
    if (p) itens.push({ tipo, titulo, quando, ref, pessoas: citadas(`${titulo} ${texto}`), pontos: p });
  };
  for (const e of fontes.eventos || []) pega('compromisso', e.title, `${e.location || ''} ${e.notes || ''}`, `agenda:${e.id}`, e.occ_start);
  for (const r of fontes.lembretes || []) pega('lembrete', r.title, r.notes || '', `lembrete:${r.id}`, r.at || '');
  for (const n of fontes.notas || []) pega('nota', n.name, n.snippet || '', n.path);
  for (const p of pessoas) { const x = pontos(`${p.name} ${p.email || ''} ${p.phone || ''} ${p.notes || ''}`, ts); if (x) itens.push({ tipo: 'contato', titulo: p.name, quando: '', ref: `contato:${p.id}`, pessoas: [p.name], pontos: x + 0.5 }); }
  for (const a of fontes.arquivos || []) pega('arquivo', a.path.split('/').pop(), a.path, a.path);
  itens.sort((a, b) => b.pontos - a.pontos || String(b.quando).localeCompare(String(a.quando)));
  const top = itens.slice(0, max);
  const conta = new Map();
  for (const i of top) for (const n of i.pessoas) conta.set(n, (conta.get(n) || 0) + 1);
  return { itens: top, pessoas: [...conta].map(([nome, n]) => ({ nome, itens: n })).sort((a, b) => b.itens - a.itens) };
}

/** Texto curto da busca unificada para o modelo. */
export function textoCruzado(r) {
  if (!r.itens.length) return 'Nada encontrado na Agenda, nos lembretes, nas Notas, nos contatos nem nos arquivos.';
  const linhas = r.itens.map((i) => `- [${i.tipo}] ${i.titulo}${i.quando ? ' — ' + i.quando.replace('T', ' ') : ''}${i.pessoas.length ? ' · pessoas: ' + i.pessoas.join(', ') : ''} (${i.ref})`);
  if (r.pessoas.length) linhas.push(`Pessoas ligadas: ${r.pessoas.map((p) => `${p.nome} (${p.itens})`).join(', ')}`);
  return linhas.join('\n');
}

/** Compromissos com hora que se sobrepõem: [{ a, b, dia }]. Dia todo não conta. */
export function conflitos(occs) {
  const v = occs.filter((o) => !o.all_day && minutos(o.occ_start) != null).map((o) => ({ o, d: dia(o.occ_start), i: minutos(o.occ_start), f: dia(o.occ_end) === dia(o.occ_start) ? minutos(o.occ_end) : 24 * 60 }))
    .sort((x, y) => x.d.localeCompare(y.d) || x.i - y.i);
  const r = [];
  for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length && v[j].d === v[i].d && v[j].i < v[i].f; j++) r.push({ a: v[i].o, b: v[j].o, dia: v[i].d });
  return r;
}

/** Horários livres num dia (AAAA-MM-DD), dentro do expediente; [{ inicio: 'HH:MM', fim: 'HH:MM', min }]. */
export function livres(occs, d, { de = 9 * 60, ate = 18 * 60, minimo = 30 } = {}) {
  const ocup = occs.filter((o) => !o.all_day && dia(o.occ_start) === d).map((o) => [minutos(o.occ_start), dia(o.occ_end) === d ? minutos(o.occ_end) : 24 * 60]).sort((a, b) => a[0] - b[0]);
  const r = [];
  let t = de;
  for (const [i, f] of ocup) { if (i - t >= minimo) r.push([t, Math.min(i, ate)]); t = Math.max(t, f); if (t >= ate) break; }
  if (ate - t >= minimo) r.push([t, ate]);
  return r.filter(([i, f]) => f - i >= minimo).map(([i, f]) => ({ inicio: hm(i), fim: hm(f), min: f - i }));
}

/** Sugestão para um conflito: o próximo horário livre do mesmo dia com a duração do segundo compromisso. */
export function sugerir(occs, c) {
  const dur = Math.max(15, (minutos(c.b.occ_end) ?? 0) - (minutos(c.b.occ_start) ?? 0)) || 60;
  const vago = livres(occs, c.dia, { minimo: dur }).find((l) => minutos(`T${l.inicio}`) >= minutos(c.a.occ_start));
  return vago ? { id: c.b.id, titulo: c.b.title, novoInicio: `${c.dia}T${vago.inicio}`, novoFim: `${c.dia}T${hm(minutos(`T${vago.inicio}`) + dur)}` } : null;
}

/**
 * Padrões das últimas semanas: compromisso com o mesmo título (sem acento/caixa), no mesmo dia da semana e na mesma
 * hora, visto em pelo menos `minSemanas` semanas diferentes. Ignora os que já repetem sozinhos (freq).
 */
export function padroes(occs, { minSemanas = 3 } = {}) {
  const g = new Map();
  for (const o of occs) {
    if (o.all_day || o.freq || minutos(o.occ_start) == null) continue;
    const d = new Date(dia(o.occ_start) + 'T12:00');
    const k = `${fold(o.title)}|${d.getDay()}|${minutos(o.occ_start)}`;
    const semana = Math.floor((d.getTime() / 864e5 + 4) / 7); // semanas a partir de uma quinta, só para contar distintas
    const x = g.get(k) || { titulo: o.title, diaSemana: d.getDay(), inicio: minutos(o.occ_start), dur: Math.max(15, (minutos(o.occ_end) ?? 0) - minutos(o.occ_start)) || 60, semanas: new Set(), local: o.location || '' };
    x.semanas.add(semana); g.set(k, x);
  }
  return [...g.values()].filter((x) => x.semanas.size >= minSemanas)
    .map((x) => ({ titulo: x.titulo, diaSemana: x.diaSemana, nomeDia: DIAS[x.diaSemana], inicio: hm(x.inicio), dur: x.dur, vezes: x.semanas.size, local: x.local }))
    .sort((a, b) => a.diaSemana - b.diaSemana || a.inicio.localeCompare(b.inicio));
}

/** Segunda-feira da semana seguinte a `agora`. */
export function proximaSegunda(agora = new Date()) {
  const d = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  return d;
}

/**
 * Plano da semana: para cada padrão, um compromisso proposto na semana que começa em `segunda` — no horário de
 * costume se estiver livre; senão, no primeiro horário livre do mesmo dia; se já existe um igual, nada.
 * Devolve { propostas: [{ titulo, inicio, fim, local, motivo }], ignorados: [{ titulo, motivo }] }.
 */
export function planejarSemana(pads, ocupados, segunda) {
  const propostas = [], ignorados = [];
  const todos = [...ocupados];
  for (const p of pads) {
    const d = new Date(segunda); d.setDate(d.getDate() + ((p.diaSemana + 6) % 7));
    const dd = ymd(d);
    if (todos.some((o) => dia(o.occ_start) === dd && fold(o.title) === fold(p.titulo))) { ignorados.push({ titulo: p.titulo, motivo: `já está na agenda de ${p.nomeDia}` }); continue; }
    const ini = minutos(`T${p.inicio}`);
    const bate = todos.some((o) => !o.all_day && dia(o.occ_start) === dd && minutos(o.occ_start) < ini + p.dur && (dia(o.occ_end) === dd ? minutos(o.occ_end) : 1440) > ini);
    let inicio = ini, motivo = `costuma ser ${p.nomeDia} às ${p.inicio} (${p.vezes} semanas)`;
    if (bate) {
      const l = livres(todos, dd, { de: 8 * 60, ate: 20 * 60, minimo: p.dur })[0];
      if (!l) { ignorados.push({ titulo: p.titulo, motivo: `${p.nomeDia} está sem horário livre` }); continue; }
      inicio = minutos(`T${l.inicio}`); motivo += `; o horário de costume está ocupado, movi para ${l.inicio}`;
    }
    const prop = { titulo: p.titulo, inicio: `${dd}T${hm(inicio)}`, fim: `${dd}T${hm(Math.min(inicio + p.dur, 1439))}`, local: p.local, motivo };
    propostas.push(prop);
    todos.push({ title: prop.titulo, occ_start: prop.inicio, occ_end: prop.fim, all_day: false });
  }
  return { propostas, ignorados };
}
