// Ferramentas da Nova: o que ela pode ler e fazer em cada app do Excalibur.
// Cada ferramenta tem um nível:
//   read — só consulta (roda direto);
//   act  — cria ou muda algo reversível (roda direto e deixa "Desfazer");
//   ask  — liga, apaga, grava arquivo ou mexe em algo sensível (só roda depois de você confirmar).
// Nada aqui envia mensagem sozinho: o e-mail abre o rascunho para você revisar e enviar; a Távola, que envia de verdade,
// pede confirmação com o texto na tela (`pergunta`).
// O Cofre nunca é lido pela Nova.
import { invoke } from '../api.js';
import * as wm from '../windows/wm.js';
import { APPS } from '../windows/registry.js';
import { checkDateTime, matchPeople, clip } from './nova-core.js';
import { itemFila, fmtTempo, fmtLonga } from '../media/taliesin-core.js';
import { cruzar, textoCruzado, conflitos, sugerir, livres, padroes, proximaSegunda, planejarSemana } from './nova-nucleo.js';

const S = (type, description, extra = {}) => ({ type, description, ...extra });
const tool = (name, level, description, properties, required, run, extra = {}) => ({ name, level, description, properties, required, run, ...extra });
const home = async () => (await invoke('fs_places'))[0]?.path || '';
const dataLocal = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const somaDias = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const periodo = (de, ate) => invoke('agenda_range', { from: de + 'T00:00', to: ate + 'T00:00' });
const occ = (o) => `${o.all_day ? o.occ_start.slice(0, 10) + ' (dia todo)' : o.occ_start.replace('T', ' ')} — ${o.title}${o.location ? ' @ ' + o.location : ''} [id ${o.id}]`;

async function findPerson(who) {
  const people = await invoke('people_list');
  const hit = matchPeople(people, who);
  if (!hit.length) throw new Error(`Não achei “${who}” na agenda do Arauto.`);
  if (hit.length > 1 && hit[0].name.toLowerCase() !== String(who).toLowerCase()) throw new Error(`Mais de um contato combina com “${who}”: ${hit.slice(0, 5).map((p) => p.name).join(', ')}. Diga qual.`);
  return hit[0];
}

export const TOOLS = [
  // ---------------------------------------------------------------- sistema e janelas
  tool('open_app', 'act', 'Abre um app do Excalibur. Ids: ' + Object.entries(APPS).map(([id, a]) => `${id} (${a.title})`).join(', '),
    { app: S('string', 'id do app') }, ['app'],
    async ({ app }) => { if (!APPS[app]) throw new Error('App desconhecido: ' + app); wm.open(app); return { text: `Abri ${APPS[app].title}.`, say: `Abri ${APPS[app].title}` }; }),
  tool('list_windows', 'read', 'Lista as janelas abertas e qual está em foco.', {}, [],
    async () => { const f = wm.focusedWin(); return { text: wm.list().map((w) => `${w.titleEl.textContent}${w === f ? ' (em foco)' : ''}${w.state === 'min' ? ' (minimizada)' : ''}`).join('\n') || 'Nenhuma janela aberta.' }; }),
  tool('open_url', 'act', 'Abre um endereço ou faz uma busca na Avalon (navegador).', { url: S('string', 'endereço https ou termos de busca') }, ['url'],
    async ({ url }) => { wm.ctxBase.navigate(url); return { text: 'Aberto na Avalon.', say: `Abri na Avalon: ${clip(url, 60)}` }; }),
  tool('set_theme', 'act', 'Muda o tema do sistema.', { theme: S('string', 'light (claro), hybrid (claro com barras e colunas escuras) ou dark (escuro)', { enum: ['light', 'hybrid', 'dark'] }) }, ['theme'],
    async ({ theme }) => {
      const before = (await invoke('settings_get')).theme;
      const apply = async (t) => { const s = await invoke('settings_set', { patch: { theme: t } }); document.dispatchEvent(new CustomEvent('exc-apply', { detail: s })); };
      await apply(theme);
      return { text: 'Tema alterado.', say: `Tema: ${{ light: 'claro', hybrid: 'híbrido', dark: 'escuro' }[theme]}`, undo: () => apply(before) };
    }),
  tool('set_wallpaper', 'act', 'Muda o papel de parede da mesa.', { wallpaper: S('string', 'grid, plain, ondas, mares, poente, floresta ou brumas') }, ['wallpaper'],
    async ({ wallpaper }) => {
      const before = (await invoke('settings_get')).wallpaper;
      const apply = async (w) => { const s = await invoke('settings_set', { patch: { wallpaper: w } }); document.dispatchEvent(new CustomEvent('exc-apply', { detail: s })); };
      await apply(wallpaper);
      return { text: 'Papel de parede alterado.', say: `Papel de parede: ${wallpaper}`, undo: () => apply(before) };
    }),
  tool('lock_screen', 'ask', 'Bloqueia a tela do Excalibur (precisa de senha definida).', {}, [],
    async () => { const { lock } = await import('../desktop/lock.js'); if (!lock()) throw new Error('Defina uma senha em Ajustes › Conta primeiro.'); return { text: 'Tela bloqueada.' }; }),

  // ---------------------------------------------------------------- Núcleo (decisão #197): cruzar e planejar direto nos dados
  tool('contexto_unificado', 'read', 'Busca de uma vez na Agenda (90 dias para trás e 180 para frente), lembretes, Notas, contatos e arquivos, e diz quais pessoas aparecem em cada item. Use para perguntas amplas ("projetos em andamento", "tudo sobre o cliente X").', { query: S('string', 'assunto, nome ou termos') }, ['query'],
    async ({ query }) => {
      const hoje = new Date();
      const [eventos, lembretes, notas, pessoas, arquivos] = await Promise.all([
        periodo(dataLocal(somaDias(hoje, -90)), dataLocal(somaDias(hoje, 180))).catch(() => []),
        invoke('reminders_list').catch(() => []),
        invoke('notes_search', { query }).catch(() => []),
        invoke('people_list').catch(() => []),
        home().then((root) => invoke('fs_search', { root, query, limit: 20 })).catch(() => []),
      ]);
      const r = cruzar(query, { eventos, lembretes: lembretes.filter((x) => !x.done), notas, pessoas, arquivos });
      return { text: textoCruzado(r), say: `🔎 ${r.itens.length} item(ns) em Agenda, Notas, contatos e arquivos` };
    }),
  tool('agenda_conflitos', 'read', 'Acha compromissos que se sobrepõem num período e sugere o próximo horário livre para cada um (não muda nada: para corrigir, mostre a proposta e, com o "sim", use update_event).', { from: S('string', 'início AAAA-MM-DD'), to: S('string', 'fim AAAA-MM-DD (exclusivo)') }, ['from', 'to'],
    async ({ from, to }) => {
      const l = await periodo(from.slice(0, 10), to.slice(0, 10));
      const c = conflitos(l);
      if (!c.length) return { text: 'Nenhum conflito no período.', say: '📅 Sem conflitos' };
      return { text: c.map((x) => { const s = sugerir(l, x); return `- ${x.dia}: “${x.a.title}” (${x.a.occ_start.slice(11)}–${x.a.occ_end.slice(11)}) bate com “${x.b.title}” (${x.b.occ_start.slice(11)}–${x.b.occ_end.slice(11)}) [id ${x.b.id}]${s ? ` → sugestão: mover para ${s.novoInicio.replace('T', ' ')}–${s.novoFim.slice(11)}` : ' → sem horário livre no dia'}`; }).join('\n'), say: `📅 ${c.length} conflito(s) na agenda` };
    }),
  tool('horarios_livres', 'read', 'Horários livres de um dia (expediente 9h–18h, blocos de 30 min ou mais).', { day: S('string', 'dia AAAA-MM-DD') }, ['day'],
    async ({ day }) => {
      const d = day.slice(0, 10), l = livres(await periodo(d, dataLocal(somaDias(new Date(d + 'T12:00'), 1))), d);
      return { text: l.length ? l.map((x) => `${x.inicio}–${x.fim}`).join(', ') : 'Dia cheio no expediente.' };
    }),
  tool('planejar_semana', 'read', 'Olha as últimas 8 semanas da Agenda, acha o que se repete (mesmo compromisso, mesmo dia e hora em 3 semanas ou mais) e monta a proposta da próxima semana sem criar nada. Depois mostre a proposta e, com o "sim", crie tudo com criar_varios.', {}, [],
    async () => {
      const hoje = new Date(), seg = proximaSegunda(hoje);
      const hist = await periodo(dataLocal(somaDias(hoje, -56)), dataLocal(hoje));
      const pads = padroes(hist);
      if (!pads.length) return { text: 'Nas últimas 8 semanas nada se repetiu no mesmo dia e hora 3 vezes ou mais: não há padrão para propor.' };
      const ocup = await periodo(dataLocal(seg), dataLocal(somaDias(seg, 7)));
      const p = planejarSemana(pads, ocup, seg);
      const linhas = p.propostas.map((x) => `- ${x.titulo}: ${x.inicio.replace('T', ' ')}–${x.fim.slice(11)}${x.local ? ' @ ' + x.local : ''} (${x.motivo})`);
      if (p.ignorados.length) linhas.push('Fora da proposta: ' + p.ignorados.map((x) => `${x.titulo} (${x.motivo})`).join('; '));
      linhas.push('JSON para criar_varios: ' + JSON.stringify(p.propostas.map((x) => ({ title: x.titulo, start: x.inicio, end: x.fim, location: x.local }))));
      return { text: linhas.join('\n'), say: `🗓 Semana de ${dataLocal(seg).slice(8)}/${dataLocal(seg).slice(5, 7)}: ${p.propostas.length} proposta(s)` };
    }),
  tool('criar_varios', 'ask', 'Cria vários compromissos de uma vez (por exemplo, o plano de planejar_semana) com uma confirmação só; Desfazer apaga todos.', {
    events: S('array', 'lista de compromissos', { items: { type: 'object', properties: { title: S('string', 'título'), start: S('string', 'AAAA-MM-DDTHH:MM'), end: S('string', 'AAAA-MM-DDTHH:MM'), location: S('string', 'local') }, required: ['title', 'start'] } }),
  }, ['events'],
    async ({ events }) => {
      const lista = (Array.isArray(events) ? events : []).slice(0, 40);
      if (!lista.length) throw new Error('Nenhum compromisso na lista.');
      const ids = [];
      try {
        for (const e of lista) {
          const start = checkDateTime(e.start), end = e.end ? checkDateTime(e.end) : start;
          ids.push(await invoke('agenda_event_save', { event: { id: 0, title: String(e.title).slice(0, 200), start, end, all_day: start.length === 10, location: e.location || '', notes: 'Criado pela Nova (plano da semana)', color: '', remind: 15, freq: '', until: '' } }));
        }
      } catch (er) { await Promise.all(ids.map((id) => invoke('agenda_event_delete', { id }).catch(() => {}))); throw er; } // tudo ou nada
      return { text: `${ids.length} compromisso(s) criado(s) (ids ${ids.join(', ')}).`, say: `📅 ${ids.length} compromisso(s) na Agenda`, undo: () => Promise.all(ids.map((id) => invoke('agenda_event_delete', { id }))), open: () => wm.open('agenda') };
    }),
  tool('executar_script', 'ask', 'Roda um script (shell ou python) para automatizar uma tarefa, sem abrir o app Código, numa caixa de areia: sem internet, só grava na pasta da execução (Documentos › Nova › Scripts), não lê chaves nem dados do Excalibur e do Cofre, 60 s no máximo. Mostre o objetivo em uma frase.', {
    language: S('string', 'linguagem', { enum: ['shell', 'python'] }), code: S('string', 'o script completo'), goal: S('string', 'o que ele faz, em uma frase'),
  }, ['language', 'code', 'goal'],
    async ({ language, code }) => {
      const r = await invoke('nova_script', { linguagem: language, codigo: code });
      const ok = r.codigo === 0;
      return { text: `${ok ? 'Terminou bem' : r.estourou ? 'Parado por tempo' : `Terminou com erro (código ${r.codigo})`} em ${r.segundos.toFixed(1)} s. Pasta: ${r.pasta}\nSaída:\n${clip(r.saida, 8000) || '(vazia)'}${r.erros ? `\nErros:\n${clip(r.erros, 4000)}` : ''}`, say: `⚙️ Script ${ok ? 'rodou' : 'falhou'} (${r.segundos.toFixed(1)} s)`, open: () => wm.ctxBase.openFile?.(r.pasta) };
    }),

  // ---------------------------------------------------------------- Agenda
  tool('list_agenda', 'read', 'Compromissos da Agenda num período (datas AAAA-MM-DD).', { from: S('string', 'início AAAA-MM-DD'), to: S('string', 'fim AAAA-MM-DD (exclusivo)') }, ['from', 'to'],
    async ({ from, to }) => { const l = await invoke('agenda_range', { from: from.slice(0, 10) + 'T00:00', to: to.slice(0, 10) + 'T00:00' }); return { text: l.length ? l.map(occ).join('\n') : 'Nenhum compromisso no período.' }; }),
  tool('create_event', 'act', 'Cria um compromisso na Agenda.', {
    title: S('string', 'título'), start: S('string', 'início AAAA-MM-DDTHH:MM (ou AAAA-MM-DD para dia todo)'), end: S('string', 'fim (opcional; padrão 1 hora depois)'),
    location: S('string', 'local (opcional)'), notes: S('string', 'observações (opcional)'), remind_minutes: S('integer', 'aviso em minutos antes (padrão 15; -1 sem aviso)'),
    repeat: S('string', 'repetição opcional', { enum: ['', 'daily', 'weekly', 'monthly', 'yearly'] }),
  }, ['title', 'start'],
    async (a) => {
      const start = checkDateTime(a.start);
      const allDay = start.length === 10;
      let end = a.end ? checkDateTime(a.end) : '';
      if (!end) { if (allDay) end = start; else { const d = new Date(start); d.setHours(d.getHours() + 1); end = checkDateTime(new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16)); } }
      const id = await invoke('agenda_event_save', { event: { id: 0, title: a.title, start, end, all_day: allDay, location: a.location || '', notes: a.notes || '', color: '', remind: a.remind_minutes ?? (allDay ? -1 : 15), freq: a.repeat || '', until: '' } });
      return { text: `Compromisso criado (id ${id}).`, say: `📅 ${a.title} — ${start.replace('T', ' ')}`, undo: () => invoke('agenda_event_delete', { id }), open: () => wm.open('agenda') };
    }),
  tool('update_event', 'act', 'Corrige um compromisso existente (use list_agenda para achar o id).', {
    id: S('integer', 'id do compromisso'), title: S('string', 'novo título'), start: S('string', 'novo início'), end: S('string', 'novo fim'), location: S('string', 'novo local'), notes: S('string', 'novas observações'),
  }, ['id'],
    async (a) => {
      const y = new Date().getFullYear();
      const found = (await invoke('agenda_range', { from: `${y - 1}-01-01T00:00`, to: `${y + 3}-01-01T00:00` })).find((o) => o.id === a.id);
      if (!found) throw new Error('Compromisso não encontrado.');
      const { occ_start: _s, occ_end: _e, ...ev } = found; // eslint-disable-line no-unused-vars
      const before = { ...ev };
      const next = { ...ev, ...(a.title ? { title: a.title } : {}), ...(a.start ? { start: checkDateTime(a.start) } : {}), ...(a.end ? { end: checkDateTime(a.end) } : {}), ...(a.location != null ? { location: a.location } : {}), ...(a.notes != null ? { notes: a.notes } : {}) };
      await invoke('agenda_event_save', { event: next });
      return { text: 'Compromisso atualizado.', say: `📅 Atualizei “${next.title}”`, undo: () => invoke('agenda_event_save', { event: before }) };
    }),
  tool('delete_event', 'ask', 'Apaga um compromisso da Agenda.', { id: S('integer', 'id do compromisso'), title: S('string', 'título (para confirmar)') }, ['id'],
    async ({ id, title }) => { await invoke('agenda_event_delete', { id }); return { text: 'Compromisso apagado.', say: `🗑 Apaguei “${title || id}” da Agenda` }; }),
  tool('list_reminders', 'read', 'Lembretes pendentes.', {}, [],
    async () => { const l = (await invoke('reminders_list')).filter((r) => !r.done); return { text: l.length ? l.map((r) => `${r.title}${r.at ? ' — ' + r.at.replace('T', ' ') : ''} [id ${r.id}]`).join('\n') : 'Nenhum lembrete pendente.' }; }),
  tool('create_reminder', 'act', 'Cria um lembrete (com aviso na hora, se tiver data/hora).', { title: S('string', 'o que lembrar'), at: S('string', 'quando: AAAA-MM-DDTHH:MM (opcional)') }, ['title'],
    async ({ title, at }) => {
      const when = at ? checkDateTime(at) : '';
      const id = await invoke('reminder_save', { reminder: { id: 0, title, at: when, done: false, notes: '' } });
      return { text: `Lembrete criado (id ${id}).`, say: `⏰ ${title}${when ? ' — ' + when.replace('T', ' ') : ''}`, undo: () => invoke('reminder_delete', { id }) };
    }),

  // ---------------------------------------------------------------- Agenda de contatos do Arauto
  tool('search_contacts', 'read', 'Procura pessoas na agenda de contatos do Arauto (nome, telefone ou e-mail).', { query: S('string', 'nome, parte do nome, telefone ou e-mail') }, ['query'],
    async ({ query }) => { const l = matchPeople(await invoke('people_list'), query); return { text: l.length ? l.slice(0, 10).map((p) => `${p.name} [id ${p.id}] tel ${p.phone || '—'} e-mail ${p.email || '—'}${p.npub ? ' (tem npub da Távola)' : ''}`).join('\n') : 'Ninguém encontrado.' }; }),
  tool('save_contact', 'act', 'Cria ou corrige um contato na agenda do Arauto.', { id: S('integer', 'id para corrigir (0 = novo)'), name: S('string', 'nome'), phone: S('string', 'telefone com DDD'), email: S('string', 'e-mail'), notes: S('string', 'observações') }, ['name'],
    async (a) => {
      const people = await invoke('people_list');
      const old = a.id ? people.find((p) => p.id === a.id) : null;
      const person = { id: a.id || 0, name: a.name, phone: a.phone ?? old?.phone ?? '', email: a.email ?? old?.email ?? '', npub: old?.npub || '', notes: a.notes ?? old?.notes ?? '' };
      const id = await invoke('person_save', { person });
      return { text: `Contato salvo (id ${id}).`, say: `👤 ${a.name}`, undo: old ? () => invoke('person_save', { person: old }) : () => invoke('person_delete', { id }) };
    }),
  // sem mensageiros de terceiros (#152): e-mail abre rascunho no Courier; a Távola envia cifrado de verdade e pede o "sim"
  tool('message_contact', 'act', 'Manda uma mensagem a um contato. Serviços: email (abre o rascunho no Courier para revisar e enviar) ou tavola (mensagem cifrada pela Távola, para quem tem npub).', {
    who: S('string', 'nome do contato'), service: S('string', 'serviço', { enum: ['email', 'tavola'] }), text: S('string', 'mensagem'), subject: S('string', 'assunto (e-mail)'),
  }, ['who', 'service', 'text'],
    async ({ who, service, text, subject }) => {
      const p = await findPerson(who);
      if (service === 'email') {
        if (!p.email) throw new Error(`${p.name} não tem e-mail.`);
        wm.open('mail', { payload: { compose: { to: p.email, subject: subject || '', body: text } } });
        return { text: `Rascunho aberto no Courier para ${p.name}; o usuário revisa e envia.`, say: `✉️ Rascunho para ${p.name} no Courier (revise e envie)` };
      }
      if (service !== 'tavola') throw new Error('Serviço desconhecido: use email ou tavola.');
      if (!p.npub) throw new Error(`${p.name} não tem npub para a mensagem cifrada da Távola.`);
      await invoke('chat_send', { to: p.npub, text });
      return { text: 'Mensagem cifrada enviada pela Távola.', say: `✉️ Enviei pela Távola para ${p.name}` };
    }, { pergunta: (a) => a.service === 'tavola' }), // a Távola envia de verdade: pede o "sim" com o texto na tela (decisão #137)

  // ---------------------------------------------------------------- Notas
  tool('search_notes', 'read', 'Busca nas Notas.', { query: S('string', 'termos') }, ['query'],
    async ({ query }) => { const l = await invoke('notes_search', { query }); return { text: l.length ? l.slice(0, 12).map((h) => `${h.name} (${h.path}): ${clip(h.snippet, 120)}`).join('\n') : 'Nada encontrado nas Notas.' }; }),
  tool('read_note', 'read', 'Lê uma nota (caminho vindo de search_notes).', { path: S('string', 'caminho da nota') }, ['path'],
    async ({ path }) => ({ text: clip(await invoke('notes_read', { path }), 12000) })),
  tool('create_note', 'act', 'Cria uma nota em Markdown.', { title: S('string', 'título'), content: S('string', 'conteúdo em Markdown'), folder: S('string', 'pasta (opcional)') }, ['title', 'content'],
    async ({ title, content, folder }) => {
      const path = await invoke('notes_create', { name: title.slice(0, 80), folder: folder || null });
      await invoke('notes_write', { path, content: content.startsWith('#') ? content : `# ${title}\n\n${content}` });
      return { text: `Nota criada: ${path}`, say: `📝 ${title}`, undo: () => invoke('notes_delete', { path }), open: () => wm.open('notes', { query: 'open=' + encodeURIComponent(path) }) };
    }),
  tool('edit_note', 'act', 'Substitui o conteúdo de uma nota (corrigir, reescrever, acrescentar). Leia antes com read_note.', { path: S('string', 'caminho'), content: S('string', 'novo conteúdo completo') }, ['path', 'content'],
    async ({ path, content }) => {
      const before = await invoke('notes_read', { path });
      await invoke('notes_write', { path, content });
      return { text: 'Nota atualizada.', say: `📝 Atualizei ${path.split('/').pop()}`, undo: () => invoke('notes_write', { path, content: before }) };
    }),

  // ---------------------------------------------------------------- Arquivos e código
  tool('search_files', 'read', 'Procura arquivos pelo nome na pasta pessoal.', { query: S('string', 'parte do nome'), folder: S('string', 'pasta (opcional; padrão a pasta pessoal)') }, ['query'],
    async ({ query, folder }) => { const l = await invoke('fs_search', { root: folder || await home(), query, limit: 30 }); return { text: l.length ? l.map((e) => e.path).join('\n') : 'Nenhum arquivo encontrado.' }; }),
  tool('read_file', 'read', 'Lê um arquivo de texto ou código (para resumir, revisar ou sugerir melhorias).', { path: S('string', 'caminho completo') }, ['path'],
    async ({ path }) => ({ text: clip(await invoke('fs_read_text', { path, maxBytes: 120000 }), 60000) })),
  tool('write_file', 'ask', 'Grava um arquivo de texto ou código (corrigir código, aplicar melhoria). Leia antes com read_file e mande o conteúdo COMPLETO.', {
    path: S('string', 'caminho completo'), content: S('string', 'conteúdo completo novo'), summary: S('string', 'o que mudou, em uma frase'),
  }, ['path', 'content', 'summary'],
    async ({ path, content }) => {
      let before = null;
      try { before = await invoke('fs_read_text', { path, maxBytes: 2_000_000 }); } catch { /* arquivo novo */ }
      await invoke('fs_write_text', { path, content });
      return { text: 'Arquivo gravado.', say: `💾 ${path.split('/').pop()}`, undo: before != null ? () => invoke('fs_write_text', { path, content: before }) : null, open: () => wm.open('code', { payload: { path } }) };
    }),
  tool('open_file', 'act', 'Abre um arquivo no app certo (código vai para o Código).', { path: S('string', 'caminho completo'), line: S('integer', 'linha (opcional, para código)') }, ['path'],
    async ({ path, line }) => {
      if (/\.(js|mjs|ts|tsx|jsx|rs|py|go|java|c|cpp|h|css|scss|html|json|toml|ya?ml|sh|swift|kt|rb|php|sql)$/i.test(path)) wm.open('code', { payload: { path, line } });
      else wm.ctxBase.openFile(path);
      return { text: 'Aberto.', say: `📂 ${path.split('/').pop()}` };
    }),

  // ---------------------------------------------------------------- Fluxo
  tool('list_boards', 'read', 'Quadros do Fluxo com listas e cartões.', { board: S('integer', 'id de um quadro (opcional; sem ele lista os quadros)') }, [],
    async ({ board }) => {
      if (!board) { const b = await invoke('fluxo_boards'); return { text: b.length ? b.map((x) => `${x.title} [id ${x.id}]`).join('\n') : 'Nenhum quadro.' }; }
      const f = await invoke('fluxo_board_get', { id: board });
      return { text: f.lists.map((l) => `## ${l.title} [lista ${l.id}]\n` + l.cards.map((c) => `- ${c.title} [cartão ${c.id}]`).join('\n')).join('\n') };
    }),
  tool('create_card', 'act', 'Cria um cartão numa lista do Fluxo.', { list: S('integer', 'id da lista'), title: S('string', 'título'), description: S('string', 'descrição (opcional)') }, ['list', 'title'],
    async ({ list, title, description }) => {
      const id = await invoke('fluxo_card_create', { list, title });
      if (description) await invoke('fluxo_card_update', { id, patch: { description } }).catch(() => {});
      return { text: `Cartão criado (id ${id}).`, say: `🗂 ${title}`, undo: () => invoke('fluxo_card_delete', { id }), open: () => wm.open('fluxo') };
    }),
  tool('move_card', 'act', 'Move um cartão para outra lista do Fluxo.', { card: S('integer', 'id do cartão'), to_list: S('integer', 'id da lista de destino') }, ['card', 'to_list'],
    async ({ card, to_list }) => {
      const c = await invoke('fluxo_card_get', { id: card });
      await invoke('fluxo_card_move', { id: card, toList: to_list, index: 0 });
      return { text: 'Cartão movido.', say: `🗂 Movi “${c.title}”`, undo: c.list ? () => invoke('fluxo_card_move', { id: card, toList: c.list, index: 0 }) : null };
    }),

  // ---------------------------------------------------------------- Taliesin (músicas e filmes da biblioteca local)
  tool('media_search', 'read', 'Busca na biblioteca do Taliesin (músicas ou filmes já indexados). Devolve até 40 itens com id.', {
    kind: S('string', 'audio = músicas, video = filmes', { enum: ['audio', 'video'] }), q: S('string', 'texto livre (título, artista, álbum…)'),
    artist: S('string', 'artista exato (opcional)'), album: S('string', 'álbum exato (opcional)'), genre: S('string', 'gênero (opcional)'), year: S('integer', 'ano (opcional)'),
    estado: S('string', 'só para filmes', { enum: ['', 'continuar', 'naovistos', 'vistos'] }),
  }, ['kind'],
    async (a) => {
      const l = await invoke('tl_lib_list', { filtro: { kind: a.kind, q: a.q || '', artist: a.artist || '', album: a.album || '', genre: a.genre || '', year: a.year || null, estado: a.estado || '', ordem: '', limite: 40 } });
      return { text: l.length ? l.map((x) => `[id ${x.id}] ${x.title}${x.artist ? ' — ' + x.artist : ''}${x.album ? ' (' + x.album + ')' : ''}${x.year ? ' ' + x.year : ''}${x.dur ? ' · ' + fmtTempo(x.dur) : ''}${x.visto ? ' · visto' : ''}`).join('\n') : 'Nada na biblioteca com esse filtro.' };
    }),
  tool('media_groups', 'read', 'Lista artistas, álbuns, gêneros, anos, diretores ou elenco da biblioteca do Taliesin.', {
    kind: S('string', 'audio ou video', { enum: ['audio', 'video'] }), by: S('string', 'agrupamento', { enum: ['artist', 'album', 'genre', 'year', 'director', 'elenco'] }),
  }, ['kind', 'by'],
    async ({ kind, by }) => { const g = await invoke('tl_lib_groups', { kind, by }); return { text: g.slice(0, 80).map((x) => `${x.nome}${x.sub ? ' — ' + x.sub : ''} (${x.n})`).join('\n') || 'Nada ainda.' }; }),
  tool('media_play', 'act', 'Toca no Taliesin itens da biblioteca (ids de media_search), ou os põe na fila.', {
    ids: S('array', 'ids na ordem desejada', { items: { type: 'integer' } }), queue: S('boolean', 'true = adiciona à fila em vez de tocar já'), next: S('boolean', 'com queue: entra logo depois do que está tocando'),
  }, ['ids'],
    async ({ ids, queue, next }) => {
      const l = await invoke('tl_lib_list', { filtro: { ids: ids.map(Number), limite: 500 } });
      const porId = new Map(l.map((x) => [x.id, x]));
      const itens = ids.map((i) => porId.get(Number(i))).filter(Boolean).map(itemFila);
      if (!itens.length) throw new Error('Nenhum desses ids está na biblioteca.');
      wm.open('player', { payload: queue ? { itens, enfileirar: true, seguir: !!next } : { itens, k: 0 } });
      return { text: `${queue ? 'Na fila' : 'Tocando'}: ${itens.length} item(ns).`, say: `${queue ? '➕' : '▶'} ${clip(itens[0].title, 50)}${itens.length > 1 ? ` e mais ${itens.length - 1}` : ''}` };
    }),
  tool('media_playlist_create', 'act', 'Cria uma lista de reprodução no Taliesin com itens da biblioteca.', { name: S('string', 'nome da lista'), ids: S('array', 'ids na ordem', { items: { type: 'integer' } }) }, ['name', 'ids'],
    async ({ name, ids }) => {
      const l = await invoke('tl_lib_list', { filtro: { ids: ids.map(Number), limite: 500 } });
      const porId = new Map(l.map((x) => [x.id, x]));
      const itens = ids.map((i) => porId.get(Number(i))).filter(Boolean).map((x) => ({ path: x.path, title: x.title, dur: x.dur || 0 }));
      if (!itens.length) throw new Error('Nenhum desses ids está na biblioteca.');
      const id = await invoke('tl_playlist_save', { id: null, name, itens });
      return { text: `Lista criada (id ${id}, ${itens.length} itens).`, say: `🎵 Lista “${clip(name, 40)}”`, undo: () => invoke('tl_playlist_delete', { id }) };
    }),
  tool('media_fix_tags', 'ask', 'Corrige etiquetas (título, artista, álbum, ano, gênero…) de itens do Taliesin e grava nos próprios arquivos (ou num .nfo ao lado de MKV/AVI).', {
    ids: S('array', 'ids dos itens', { items: { type: 'integer' } }),
    fields: S('object', 'campos a gravar: title, artist, album_artist, album, year, track, disc, genre, composer, director, elenco, synopsis'),
  }, ['ids', 'fields'],
    async ({ ids, fields }) => {
      const ok = ['title', 'artist', 'album_artist', 'album', 'year', 'track', 'disc', 'genre', 'composer', 'director', 'elenco', 'synopsis'];
      const campos = Object.fromEntries(Object.entries(fields || {}).filter(([k]) => ok.includes(k)).map(([k, v]) => [k, String(v ?? '')]));
      if (!Object.keys(campos).length) throw new Error('Nenhum campo válido para gravar.');
      const r = await invoke('tl_tags_save', { ed: { ids: ids.map(Number), campos, capa: null, arquivo: true } });
      const falhas = r.filter((x) => !x.ok);
      return { text: `Gravado em ${r.length - falhas.length} de ${r.length}.${falhas.length ? ' Falhas: ' + falhas.map((x) => x.msg).slice(0, 3).join('; ') : ''}`, say: `🏷 Etiquetas em ${r.length - falhas.length} arquivo(s)` };
    }),
  tool('media_stats', 'read', 'Estatísticas de escuta e de filmes vistos no Taliesin (artistas, faixas e gêneros mais ouvidos, tempo total).', { days: S('integer', 'período em dias (padrão 30)') }, [],
    async ({ days }) => {
      const e = await invoke('tl_stats', { dias: days || 30 });
      return { text: [`Música: ${fmtLonga(e.audio_secs)} · Filmes: ${fmtLonga(e.video_secs)}`,
        `Artistas: ${e.artistas.slice(0, 8).map(([n, s]) => `${n} (${fmtLonga(s)})`).join('; ') || '—'}`,
        `Faixas: ${e.faixas.slice(0, 8).map(([t, a, , n]) => `${t}${a ? ' — ' + a : ''} (${n}×)`).join('; ') || '—'}`,
        `Gêneros: ${e.generos.slice(0, 6).map(([g, s]) => `${g} (${fmtLonga(s)})`).join('; ') || '—'}`,
        `Filmes: ${e.filmes.slice(0, 6).map(([f]) => f).join('; ') || '—'}`].join('\n') };
    }),

  // ---------------------------------------------------------------- Controle (finanças pessoais) e Operador (empresa)
  tool('add_transaction', 'act', 'Lança uma despesa ou receita no Controle (finanças pessoais).', {
    description: S('string', 'descrição'), amount: S('number', 'valor em reais'), kind: S('string', 'out = despesa, in = receita', { enum: ['out', 'in'] }), category: S('string', 'categoria'), date: S('string', 'AAAA-MM-DD (padrão hoje)'),
  }, ['description', 'amount', 'kind'],
    async (a) => {
      const date = a.date ? checkDateTime(a.date).slice(0, 10) : new Date().toISOString().slice(0, 10);
      const id = await invoke('controle_save', { tx: { id: 0, descr: a.description, cents: Math.round(Number(a.amount) * 100), kind: a.kind, cat: a.category || 'Outros', date } });
      return { text: `Lançado (id ${id}).`, say: `💰 ${a.kind === 'in' ? '+' : '−'} R$ ${Number(a.amount).toFixed(2).replace('.', ',')} ${a.description}`, undo: () => invoke('controle_delete', { id }) };
    }),
  tool('finance_summary', 'read', 'Resumo do mês no Controle (receitas, despesas, por categoria).', { month: S('string', 'AAAA-MM') }, ['month'],
    async ({ month }) => ({ text: JSON.stringify(await invoke('controle_summary', { month })) })),
  tool('business_overview', 'read', 'Visão da gestão da empresa no Camelot: propostas, contas a receber/pagar e funcionários.', {}, [],
    async () => {
      const [p, e, f] = await Promise.all([invoke('op_proposals'), invoke('op_entries'), invoke('op_employees')]);
      const brl = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
      return { text: [`Propostas: ${p.map((x) => `${x.number} ${x.title} (${x.status}, ${brl(x.total)})`).join('; ') || 'nenhuma'}`,
        `Em aberto: ${e.filter((x) => !x.paid).map((x) => `${x.kind} ${x.description} ${brl(x.amount)} vence ${x.due}`).join('; ') || 'nada'}`,
        `Funcionários ativos: ${f.filter((x) => x.active).length}`].join('\n') };
    }),

  // ---------------------------------------------------------------- Hub › Marketing (nada aqui envia campanha; tudo entra no Registro do Marketing)
  tool('mk_metrics', 'read', 'Resultados das campanhas de e-mail do Camelot › Marketing (enviados, aberturas, cliques, descadastros, teste A/B). Sem nome, lista as campanhas.', { campaign: S('string', 'nome ou id da campanha (opcional)') }, [],
    async ({ campaign }) => {
      const d = await invoke('mk_all');
      const q = String(campaign || '').trim().toLowerCase();
      const alvo = q ? d.campaigns.filter((c) => String(c.id) === q || c.name.toLowerCase().includes(q)) : d.campaigns.slice(0, 8);
      if (!alvo.length) return { text: q ? `Nenhuma campanha com “${campaign}”.` : 'Nenhuma campanha ainda.' };
      const pc = (a, b) => (b ? `${Math.round((a / b) * 1000) / 10}%` : '—');
      const linhas = [];
      for (const c of alvo.slice(0, 8)) {
        if (!c.started) { linhas.push(`${c.name} [id ${c.id}]: ${c.status}, ainda não enviada`); continue; }
        const st = await invoke('mk_stats', { id: c.id });
        const n = st.total;
        let l = `${c.name} [id ${c.id}]: ${c.status}; enviados ${n.enviados}, entregues ${pc(n.entregues, n.enviados)}, aberturas ${pc(n.aberturas, n.enviados)}, cliques ${pc(n.cliques, n.enviados)}, descadastros ${n.descadastros}, bounces ${n.bounces}`;
        if (c.email_b) l += `; A: aberturas ${pc(st.a.aberturas, st.a.enviados)}, cliques ${pc(st.a.cliques, st.a.enviados)} · B: aberturas ${pc(st.b.aberturas, st.b.enviados)}, cliques ${pc(st.b.cliques, st.b.enviados)}${st.sugestao ? ` · melhor: ${st.sugestao.toUpperCase()}` : ''}`;
        if (c.synced) l += `; resultados de ${new Date(c.synced * 1000).toLocaleString('pt-BR')}`;
        linhas.push(l);
      }
      await invoke('mk_audit_add', { action: 'consultou resultados', detail: alvo.map((c) => c.name).join(', ') }).catch(() => {});
      return { text: linhas.join('\n') + '\n(Números do provedor de e-mail até a última vez que você tocou em “Atualizar resultados”.)' };
    }),
  tool('mk_segment_count', 'read', 'Conta quantas pessoas (leads e contatos com e-mail, sem descadastrados) uma regra de segmento pega. Regra: {"op":"e"|"ou","itens":[...]} com condições {"campo","cmp","valor"}. Campos: tipo (lead|contato), nome, email, dominio, empresa, cidade, origem (site|indicacao|evento|telefone|email|redes|outro), status (novo|contato|qualificado), criado (cmp ultimos_dias com número, ou antes/depois com AAAA-MM-DD), oportunidade/recebeu/abriu/clicou (cmp sim|nao), abriu_campanha/clicou_campanha (cmp sim|nao, valor = id). Texto: contem, nao_contem, igual, diferente, comeca, termina, vazio, nao_vazio.', { rule: S('object', 'regra do segmento') }, ['rule'],
    async ({ rule }) => {
      const n = await invoke('mk_count', { rule });
      await invoke('mk_audit_add', { action: 'contou segmento', detail: JSON.stringify(rule).slice(0, 300) }).catch(() => {});
      return { text: `${n} pessoa(s).` };
    }),
  tool('mk_segment_create', 'act', 'Cria um segmento no Camelot › Marketing (mesma regra de mk_segment_count).', { name: S('string', 'nome do segmento'), rule: S('object', 'regra do segmento') }, ['name', 'rule'],
    async ({ name, rule }) => {
      const id = await invoke('mk_segment_save', { segment: { id: 0, name, rule }, actor: 'nova' });
      const n = await invoke('mk_count', { rule }).catch(() => null);
      return { text: `Segmento criado (id ${id}${n != null ? `, ${n} pessoa(s)` : ''}).`, say: `🎯 Segmento “${clip(name, 40)}”${n != null ? ` — ${n} pessoa(s)` : ''}`, undo: () => invoke('mk_delete', { kind: 'segmento', id, actor: 'nova' }), open: () => wm.open('hub', { payload: { section: 'marketing' } }) };
    }),
  tool('mk_email_create', 'act', 'Cria um rascunho de e-mail de marketing (não envia). Blocos: {"t":"titulo","texto"}, {"t":"texto","texto"} (linha em branco separa parágrafos), {"t":"botao","texto","url":"https://..."}, {"t":"imagem","url":"https://...","alt"}, {"t":"divisor"}, {"t":"espaco"}. Etiquetas: {{primeiro_nome}}, {{nome}}, {{empresa}}, {{email}}, com padrão {{primeiro_nome|cliente}}. O rodapé de descadastro entra sozinho.', {
    name: S('string', 'nome interno'), subject: S('string', 'assunto'), preheader: S('string', 'pré-cabeçalho (opcional)'), blocks: S('array', 'blocos na ordem', { items: { type: 'object' } }),
  }, ['name', 'subject', 'blocks'],
    async ({ name, subject, preheader, blocks }) => {
      const id = await invoke('mk_email_save', { email: { id: 0, name, subject, preheader: preheader || '', blocks }, actor: 'nova' });
      return { text: `Rascunho de e-mail criado (id ${id}). Revise e envie um teste no Camelot › Marketing › E-mails.`, say: `✉️ Rascunho “${clip(subject, 50)}”`, undo: () => invoke('mk_delete', { kind: 'email', id, actor: 'nova' }), open: () => wm.open('hub', { payload: { section: 'marketing' } }) };
    }),
  tool('mk_insights', 'read', 'Cruza campanhas com o Funil do CRM (Camelot): de quem clicou, quantos têm oportunidade e quanto foi ganho.', {}, [],
    async () => {
      const l = await invoke('mk_insights');
      await invoke('mk_audit_add', { action: 'consultou cruzamento com o Funil', detail: `${l.length} campanha(s)` }).catch(() => {});
      const brl = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
      return { text: l.length ? l.map((i) => `${i.name}: ${i.enviados} enviados, ${i.clicaram} clicaram, ${i.com_oportunidade} com oportunidade, ${brl(i.ganho)} ganho`).join('\n') : 'Nenhuma campanha enviada ainda.' };
    }),
  // ---------------------------------------------------------------- Rede (tudo entra no Registro da Rede; nada de desconectar/bloquear: o roteador não tem API)
  tool('rede_dispositivos', 'read', 'Lista os aparelhos que o módulo Rede conhece na rede local: nome, IP, fabricante, online ou não, desde quando, tempo online hoje.', { online: S('boolean', 'só os online (padrão: todos)') }, [],
    async ({ online }) => {
      const e = await invoke('rede_estado');
      if (!e.ativo) return { text: 'O módulo Rede está desligado. Peça ao usuário para ligá-lo no app Rede.' };
      const { nomeDe, duracao } = await import('../navigation/rede-core.js');
      const l = (await invoke('rede_lista')).filter((d) => !online || d.online);
      await invoke('rede_audit_add', { action: 'consultou aparelhos', detail: `${l.length} aparelho(s)` }).catch(() => {});
      if (!l.length) return { text: 'Nenhum aparelho conhecido ainda.' };
      return { text: l.slice(0, 60).map((d) => `${nomeDe(d)} — ${d.ip}, MAC ${d.mac}${d.fabricante ? `, ${d.fabricante}` : ''}${d.papel ? ` (${d.papel})` : ''}: ${d.online ? `online, ${duracao(d.hoje)} hoje` : `offline desde ${new Date(d.ultimo * 1000).toLocaleString('pt-BR')}`}`).join('\n')
        + (e.ultima ? `\n(Última varredura: ${new Date(e.ultima * 1000).toLocaleString('pt-BR')}.)` : '') };
    }),
  tool('rede_anomalias', 'read', 'Aponta o que merece atenção na rede local: IP duplicado, algo se passando pelo roteador, roteador trocado, aparelhos novos não confirmados, muitos novos de uma vez. São palpites a partir da tabela do Mac; apresente como tal, sem acusar.', {}, [],
    async () => {
      const e = await invoke('rede_estado');
      if (!e.ativo) return { text: 'O módulo Rede está desligado. Peça ao usuário para ligá-lo no app Rede.' };
      const { anomalias } = await import('../navigation/rede-core.js');
      const l = anomalias(await invoke('rede_lista'), Math.floor(Date.now() / 1000), { gateway: e.interface?.gateway || '' });
      await invoke('rede_audit_add', { action: 'procurou anomalias', detail: `${l.length} ponto(s) de atenção` }).catch(() => {});
      if (!l.length) return { text: `Nada fora do comum entre os aparelhos conhecidos.${e.ultima ? ` (Última varredura: ${new Date(e.ultima * 1000).toLocaleString('pt-BR')}.)` : ''}` };
      const N = { alta: 'Importante', media: 'Atenção', baixa: 'Leve' };
      return { text: l.map((a) => `[${N[a.nivel]}] ${a.titulo} — ${a.detalhe} (MAC ${a.macs.join(', ')})`).join('\n'), open: () => wm.open('rede') };
    }),
  tool('rede_apelidar', 'act', 'Dá um apelido a um aparelho da rede (pelo MAC, de rede_dispositivos).', { mac: S('string', 'MAC do aparelho'), apelido: S('string', 'novo apelido (vazio tira)') }, ['mac', 'apelido'],
    async ({ mac, apelido }) => {
      const antes = await invoke('rede_apelidar', { mac, apelido, actor: 'nova' });
      return { text: 'Apelido salvo.', say: `📶 ${apelido ? `“${clip(apelido, 40)}”` : 'Apelido removido'}`, undo: () => invoke('rede_apelidar', { mac, apelido: antes, actor: 'nova' }), open: () => wm.open('rede') };
    }),
  tool('rede_varrer', 'act', 'Varre a rede local agora para atualizar quem está online (só se o módulo Rede estiver ligado).', {}, [],
    async () => {
      const r = await invoke('rede_varrer', { actor: 'nova' });
      return { text: `${r.online} aparelho(s) online, ${r.novos.length} novo(s), ${r.sairam} saíram.`, say: `📶 ${r.online} na rede${r.novos.length ? `, ${r.novos.length} novo(s)` : ''}`, open: () => wm.open('rede') };
    }),
  // ---------------------------------------------------------------- USB (formatar e apagar ficam fora da Nova: só no app, com o nome digitado)
  tool('usb_listar', 'read', 'Lista os aparelhos ligados às portas USB (nome, fabricante, VID:PID, série, homologado ou não) e as unidades removíveis (volumes, sistema de arquivos, espaço, se podem ser formatadas).', {}, [],
    async () => {
      const inv = await invoke('usb_inventario');
      await invoke('usb_audit_add', { action: 'consultou USB', detail: `${inv.aparelhos.length} aparelho(s), ${inv.discos.length} unidade(s)` }).catch(() => {});
      const { tamanho, nomeAparelho } = await import('../settings/usb-core.js');
      const a = inv.aparelhos.map((x) => `${nomeAparelho(x)} — ${x.vid}:${x.pid}${x.serie ? ` série ${x.serie}` : ''}, ${x.tipo}, ${x.homologado ? 'homologado' : 'NÃO homologado'} [chave ${x.chave}]`);
      const d = inv.discos.map((x) => `Unidade ${x.id} (${x.nome}, ${tamanho(x.tamanho)}): ${x.volumes.map((v) => `${v.nome || 'sem nome'} ${v.fs} ${v.livre != null ? tamanho(v.livre) + ' livres' : ''}`).join('; ') || 'sem volume'}${x.protegido ? ` — protegida: ${x.protegido}` : ''}`);
      return { text: [...a, ...d].join('\n') || 'Nada conectado às portas USB.' };
    }),
  tool('usb_ejetar', 'ask', 'Ejeta uma unidade removível (pelo id, de usb_listar) para poder desconectar com segurança.', { disco: S('string', 'id da unidade, ex.: disk4') }, ['disco'],
    async ({ disco }) => { await invoke('usb_ejetar', { disco, actor: 'nova' }); return { text: 'Unidade ejetada.', say: `⏏︎ ${disco} ejetada`, open: () => wm.open('usb') }; }),
  tool('usb_homologar', 'act', 'Põe ou tira um aparelho USB da lista de homologados (chave de usb_listar; VID:PID homologa o modelo inteiro).', { chave: S('string', 'VID:PID ou VID:PID:série'), nome: S('string', 'nome para a lista'), homologar: S('boolean', 'true põe, false tira') }, ['chave', 'homologar'],
    async ({ chave, nome, homologar }) => {
      await invoke('usb_homologar', { chave, nome: nome || '', valor: !!homologar, actor: 'nova' });
      return { text: homologar ? 'Homologado.' : 'Retirado dos homologados.', say: `🔌 ${clip(nome || chave, 40)} ${homologar ? 'homologado' : 'fora da lista'}`, undo: () => invoke('usb_homologar', { chave, nome: nome || '', valor: !homologar, actor: 'nova' }), open: () => wm.open('usb') };
    }),
  tool('usb_historico', 'read', 'Histórico das portas USB num período: resumo (conexões, não homologados, ejeções automáticas, formatações, apagamentos, falhas), aparelhos fora da lista que apareceram e os eventos mais recentes.', { periodo: S('string', 'dia, semana, mes ou tudo (padrão: semana)') }, [],
    async ({ periodo }) => {
      const { inicioPeriodo, resumo, alertas, nomeAparelho } = await import('../settings/usb-core.js');
      const p = ['dia', 'semana', 'mes', 'tudo'].includes(periodo) ? periodo : 'semana';
      const l = await invoke('usb_eventos', { desde: inicioPeriodo(p) });
      await invoke('usb_audit_add', { action: 'consultou histórico', detail: `${p}: ${l.length} evento(s)` }).catch(() => {});
      if (!l.length) return { text: 'Nada registrado neste período. (A vigilância das portas está ligada? Sem ela, só ficam as ações feitas no app.)' };
      const r = resumo(l), al = alertas(l), q = (at) => new Date(at * 1000).toLocaleString('pt-BR');
      return { text: [`Resumo (${p}): ${r.conexoes} conexões, ${r.naoHomologados} de aparelhos não homologados, ${r.ejetadosAuto} ejeções automáticas, ${r.formatacoes} formatações, ${r.apagamentos} apagamentos, ${r.falhas} falhas.`,
        ...(al.length ? ['Fora da lista:', ...al.slice(0, 15).map((a) => `- ${a.nome || nomeAparelho({ vid: a.chave.split(':')[0], pid: a.chave.split(':')[1] })} [${a.chave}]: ${a.vezes} vez(es), última ${q(a.ultima)}${a.ejetado ? ', ejetado automaticamente' : ''}`)] : []),
        'Mais recentes:', ...l.slice(0, 25).map(([at, ator, t, k, n, d]) => `- ${q(at)} · ${ator} · ${t} · ${n || k || '—'}${d ? ` · ${d}` : ''}`)].join('\n'), open: () => wm.open('usb') };
    }),
  tool('usb_relatorio', 'ask', 'Gera o relatório de USB do período: CSV (o usuário escolhe onde salvar) ou PDF (abre a janela de impressão).', { formato: S('string', 'csv ou pdf'), periodo: S('string', 'dia, semana, mes ou tudo (padrão: semana)') }, ['formato'],
    async ({ formato, periodo }) => {
      const { inicioPeriodo, csv, relatorio } = await import('../settings/usb-core.js');
      const p = ['dia', 'semana', 'mes', 'tudo'].includes(periodo) ? periodo : 'semana';
      const l = await invoke('usb_eventos', { desde: inicioPeriodo(p) });
      if (String(formato).toLowerCase() === 'pdf') {
        const [homologados, inventario] = await Promise.all([invoke('usb_homologados'), invoke('usb_inventario').catch(() => null)]);
        await (await import('../export.js')).exportMarkdown('pdf', { md: relatorio({ linhas: l, homologados, inventario }), title: 'Relatório de USB' });
        await invoke('usb_audit_add', { action: 'gerou relatório', detail: `PDF, ${p}, ${l.length} evento(s)` }).catch(() => {});
        return { text: `Relatório em PDF do período (${p}) aberto para imprimir ou salvar.`, say: '📄 Relatório de USB' };
      }
      const { pickSave } = await import('../api.js');
      let path = await pickSave(`historico-usb-${p}.csv`, [{ name: 'CSV', extensions: ['csv'] }]).catch(() => null);
      if (!path) return { text: 'O usuário cancelou a escolha do arquivo; nada foi salvo.' };
      if (!path.toLowerCase().endsWith('.csv')) path += '.csv';
      await invoke('fs_write_text', { path, content: csv(l) });
      await invoke('usb_audit_add', { action: 'gerou relatório', detail: `CSV, ${p}, ${l.length} evento(s) → ${path.split(/[\\/]/).pop()}` }).catch(() => {});
      return { text: `CSV salvo (${l.length} evento(s)).`, say: `💾 ${path.split(/[\\/]/).pop()}` };
    }),
  tool('usb_vigilancia', 'ask', 'Liga ou desliga a vigilância das portas USB e a ejeção automática do que não está homologado.', { vigiar: S('boolean', 'vigiar as portas'), ejetar: S('boolean', 'ejetar sozinho o que não estiver homologado (só vale com a vigilância ligada)') }, [],
    async ({ vigiar, ejetar }) => {
      const antes = await invoke('usb_estado');
      const novo = { vigiar: vigiar ?? antes.vigiar, ejetar: ejetar ?? antes.ejetar };
      if (novo.ejetar && !novo.vigiar) return { text: 'A ejeção automática só funciona com a vigilância ligada. Peça para ligar as duas.' };
      await invoke('usb_configurar', novo);
      const t = `vigilância ${novo.vigiar ? 'ligada' : 'desligada'}, ejeção automática ${novo.ejetar ? 'ligada' : 'desligada'}`;
      await invoke('usb_audit_add', { action: 'mudou a vigilância', detail: t }).catch(() => {});
      return { text: `Feito: ${t}.`, say: `🔌 ${t}`, undo: () => invoke('usb_configurar', { vigiar: antes.vigiar, ejetar: antes.ejetar }), open: () => wm.open('usb') };
    }),
];

export const byName = new Map(TOOLS.map((t) => [t.name, t]));

/** Formato OpenAI de ferramentas (aceito pelo Ollama). */
export const toolSchemas = () => TOOLS.map((t) => ({
  type: 'function',
  function: { name: t.name, description: t.description, parameters: { type: 'object', properties: t.properties, required: t.required } },
}));
