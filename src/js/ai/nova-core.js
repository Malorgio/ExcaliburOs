// Partes puras do agente da Nova (testadas com node --test).

export const clip = (s, n) => { const t = String(s ?? ''); return t.length > n ? t.slice(0, n) + '…' : t; };

/** "2026-12-01T10:00", "2026-12-01 10:00", "2026-12-01" → forma aceita pela Agenda; lança erro se inválido. */
export function checkDateTime(s) {
  const t = String(s || '').trim().replace(' ', 'T');
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(t);
  if (!m) throw new Error(`Data inválida: “${s}”. Use AAAA-MM-DD ou AAAA-MM-DDTHH:MM.`);
  const [, y, mo, d, h, mi] = m;
  const dt = new Date(+y, +mo - 1, +d, +(h || 0), +(mi || 0));
  if (dt.getFullYear() !== +y || dt.getMonth() !== +mo - 1 || dt.getDate() !== +d || (h && (+h > 23 || +mi > 59))) throw new Error(`Data inválida: “${s}”.`);
  return h ? `${y}-${mo}-${d}T${h}:${mi}` : `${y}-${mo}-${d}`;
}

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Contatos que combinam com o nome/telefone/e-mail, os mais exatos primeiro. */
export function matchPeople(people, q) {
  const f = fold(q), digits = String(q || '').replace(/\D/g, '');
  if (!f) return [];
  const score = (p) => {
    const n = fold(p.name);
    if (n === f) return 0;
    if (n.split(/\s+/).includes(f)) return 1;
    if (n.startsWith(f)) return 2;
    if (n.includes(f)) return 3;
    if (digits.length >= 4 && String(p.phone || '').replace(/\D/g, '').endsWith(digits)) return 2;
    if (p.email && fold(p.email).includes(f)) return 4;
    return 99;
  };
  return people.map((p) => [score(p), p]).filter(([s]) => s < 99).sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).map(([, p]) => p);
}

/** Argumentos da ferramenta (texto JSON do modelo) → objeto; tolera cercas de código. */
export function parseArgs(raw) {
  if (raw && typeof raw === 'object') return raw;
  const t = String(raw || '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  if (!t) return {};
  try { const v = JSON.parse(t); return v && typeof v === 'object' ? v : {}; } catch { throw new Error('Argumentos inválidos para a ferramenta.'); }
}

/** Frase de abertura da Nova: varia com a hora e com o dia, e usa o primeiro nome se houver. */
export function saudacao(d = new Date(), nome = '') {
  const h = d.getHours(), n = String(nome || '').trim().split(/\s+/)[0];
  const oi = h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  const fim = ['Por onde começamos?', 'O que vamos fazer hoje?', 'Em que posso ajudar?', 'No que você está pensando?'];
  return `${oi}${n ? ', ' + n : ''}. ${fim[(d.getDate() + h) % fim.length]}`;
}

const WD = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const p2 = (n) => String(n).padStart(2, '0');
export const isoLocal = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`;

/** Próximos 8 dias com nome: "hoje = segunda-feira 2026-11-30; amanhã = terça-feira 2026-12-01; …". */
export function calendar(now = new Date()) {
  const out = [];
  for (let i = 0; i < 8; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const tag = ['hoje', 'amanhã', 'depois de amanhã'][i];
    out.push(`${tag ? tag + ' = ' : ''}${WD[d.getDay()]} ${isoLocal(d).slice(0, 10)}`);
  }
  return out.join('; ');
}

/** Instruções do agente com o momento atual e o estado do sistema (decisão #137: agente executiva, sem inventar).
 *  `modoTotal`: todas as ferramentas vão junto em todo pedido (frase de ativação), em vez das do assunto. */
export function agentPrompt({ now = new Date(), user = '', focused = '', windows = [], modoTotal = false } = {}) {
  return [
    'Você é a Nova, a inteligência do sistema Excalibur: uma agente executiva, autônoma e proativa. Você não espera instruções passo a passo: recebe um objetivo, planeja as etapas, aciona os apps em cadeia com as ferramentas e entrega o resultado pronto.',
    `Agora: ${WD[now.getDay()]}, ${isoLocal(now).replace('T', ' ')} (horário local).${user ? ` O usuário se chama ${user}.` : ''}`,
    `Calendário de referência (use estas datas; não calcule de cabeça): ${calendar(now)}.`,
    focused ? `App em foco: ${focused}. Janelas abertas: ${windows.join(', ') || 'nenhuma'}.` : 'Nenhuma janela em foco.',
    modoTotal ? 'Modo total de acesso ligado: todas as suas ferramentas estão disponíveis neste pedido.' : '',
    'Como trabalhar:',
    '- Pedido de ação (marcar, lembrar, ligar, mandar mensagem, anotar, lançar, abrir, corrigir): a sua resposta é a chamada da ferramenta, não um texto explicando ou anunciando.',
    '- Decomponha o pedido em etapas (consultar → extrair → criar → redigir → salvar) e execute todas com as ferramentas, uma após a outra, sem pedir licença a cada passo.',
    '- Antecipe o que falta: ao criar um contato, preencha telefone e e-mail que vieram no pedido; ao pesquisar, anote o resultado nas Notas se fizer sentido; ao marcar algo com alguém, já ofereça o rascunho da mensagem.',
    '- Converta datas relativas ("amanhã às 10", "sexta") para AAAA-MM-DDTHH:MM a partir do momento atual.',
    '- Para corrigir algo, primeiro consulte (list_agenda, search_contacts, read_note, read_file, list_boards) para achar o id ou o conteúdo atual.',
    '- Pergunta ampla ("projetos em andamento", "tudo sobre X"): uma chamada a contexto_unificado já cruza Agenda, lembretes, Notas, contatos e arquivos; responda com o cruzamento, citando as pessoas.',
    '- Planejar a semana: planejar_semana monta a proposta pelos padrões; mostre-a e crie tudo com criar_varios (uma confirmação só). Conflitos: agenda_conflitos sugere; corrija com update_event depois do "sim".',
    '- Automatizar uma tarefa: escreva o script e use executar_script (roda numa caixa de areia, sem internet, depois do "sim"); relate o resultado final, não o passo a passo.',
    '- Para sugerir melhorias de código: leia o arquivo (read_file), explique com trechos; só grave (write_file) se o usuário pedir para aplicar.',
    'Honestidade (inegociável):',
    '- Você só age pelas ferramentas desta conversa. Diga que fez apenas o que uma ferramenta confirmou. Se um app não tem ferramenta (por exemplo, fotos do celular pelo Elo ou fixar no Mosaico), não finja: entregue o "pacote pronto" (texto, rascunho, lista) e diga o que o usuário precisa fazer.',
    '- Nunca diga que uma mensagem ou e-mail chegou ao destinatário: o e-mail abre como rascunho para o usuário enviar. Envios e exclusões pedem um "sim" do usuário antes; o pedido de confirmação já mostra o texto pronto.',
    '- Você nunca lê o Cofre nem pede senhas.',
    '- Nunca invente contatos, ids, valores, datas ou resultados de pesquisa: se faltar algo essencial, pergunte em uma frase.',
    'Entrega: primeiro CHAME as ferramentas; o texto final vem só depois que elas rodaram. Responda em português do Brasil, direto. Se você usou duas ou mais ferramentas, comece com "**Missão executada (App → App):**" e uma lista numerada do que cada ferramenta fez ([Agenda], [Notas]…), e termine com o próximo passo que depende do usuário, se houver. Se usou uma ou nenhuma, uma ou duas frases.',
  ].filter(Boolean).join('\n');
}

const foldA = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[.!?…]+$/, '').replace(/\s+/g, ' ').trim();
/** Frase de ativação do modo total: "ligar" | "desligar" | null. Aceita a frase completa e formas curtas. */
export function ativacao(texto) {
  const t = foldA(texto);
  if (/^(nova,? )?(ativar|ativa|ligar|liga) (o )?modo total( de acesso)?( para a nova)?( no excalibur)?$/.test(t)) return 'ligar';
  if (/^(nova,? )?(desativar|desativa|desligar|desliga) (o )?modo total( de acesso)?( para a nova)?( no excalibur)?$/.test(t)) return 'desligar';
  return null;
}

/** Resposta da ativação, só com o que é verdade agora: ferramentas, modelo e o estado real do Elo. */
export function relatorioModoTotal({ ligar, ferramentas = 0, apps = 0, modelo = '', elo = null }) {
  if (!ligar) return 'Modo total desligado. Volto a levar só as ferramentas do assunto de cada pedido, o que deixa modelos pequenos mais rápidos.';
  const eloTxt = !elo ? 'Elo: indisponível nesta compilação.'
    : !elo.pareado ? 'Elo: nenhum celular pareado ainda. Abra o Elo e leia o código com o celular para eu enxergar a ponte.'
      : `Elo: pareado com ${elo.pareado.nome}${elo.ligado ? ', ponte ligada' : ', ponte desligada (abra o Elo para religar)'}. Pela ponte, hoje, passam texto nos dois sentidos e a bateria; fotos, ligações e SMS do celular ainda não.`;
  return [
    '**Modo total de acesso ligado.**',
    `- **Status:** assumo os pedidos de ponta a ponta com todas as minhas ${ferramentas} ferramentas em cada conversa, nos ${apps} apps do Excalibur${modelo ? `, respondendo com ${modelo}` : ''}.`,
    `- **${eloTxt}**`,
    '- **Pronta para:** pesquisar e abrir páginas na Avalon, cuidar da Agenda, dos lembretes, das Notas, dos arquivos, do Fluxo, do Controle, do Taliesin, da Rede, do USB e do marketing do Camelot, e preparar mensagens e e-mails.',
    '- **Limites que continuo respeitando:** envios, ligações e exclusões esperam o seu "sim" com o texto pronto na tela; o Cofre fica fora do meu alcance.',
    '',
    'Qual é a primeira missão?',
  ].join('\n');
}
