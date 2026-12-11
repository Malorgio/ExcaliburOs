// Nova: quais modelos existem, qual responde cada pedido e quais ferramentas vão junto (partes puras, testadas).
// Medido em 2026-12-03 (decisão #71): com as ferramentas dos apps, o 4B acerta tanto quanto o 7B e responde mais rápido;
// o 0.5b erra metade, então só conversa.

/** Modelos grátis sugeridos em Configurar (Ollama). */
export const CATALOGO = [
  { id: 'qwen2.5:0.5b', nome: 'Qwen 2.5 · 0,5B', tam: '0,4 GB', para: 'respostas rápidas de conversa' },
  { id: 'qwen3.5:4b', nome: 'Qwen 3.5 · 4B', tam: '4 GB', para: 'recomendado: age nos apps e entende pedidos complexos' },
  { id: 'qwen2.5:7b', nome: 'Qwen 2.5 · 7B', tam: '4,7 GB', para: 'também age nos apps, mais lento' },
];

/** Provedores compatíveis com /v1/chat/completions. */
export const PROVEDORES = [
  { nome: 'OpenAI', url: 'https://api.openai.com/v1' },
  { nome: 'Anthropic (Claude)', url: 'https://api.anthropic.com/v1' },
  { nome: 'Google Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  { nome: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
  { nome: 'Groq', url: 'https://api.groq.com/openai/v1' },
];

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** "qwen2.5:0.5b" → 0.5; sem tamanho no nome → 0. */
export const bilhoes = (id) => Number(/(\d+(?:\.\d+)?)b\b/i.exec(String(id).split(':')[1] || '')?.[1] || 0);

// modelos que chamam ferramentas bem, do preferido para o reserva
const AGE = [/^qwen3\.5:4b/, /^qwen3:4b-instruct/, /^qwen2\.5:7b/, /^qwen3(\.\d)?:(8|9|14)b/, /^qwen2\.5:14b/, /^llama3\.[1-3]/, /^qwen/];

/**
 * Pedido simples: cumprimento, agradecimento, quem é você. O 0.5b não escreve nem explica bem, então o resto
 * vai para o modelo maior. Na dúvida, não é simples
 * (errar para cima custa segundos; errar para baixo é um lembrete que não foi criado).
 */
export function simples(texto) {
  const t = fold(texto).trim().replace(/[!.?…]+$/, '');
  if (!t || t.length > 80) return false;
  return /^(oi+|ola|opa|e ai|bom dia|boa tarde|boa noite|tudo bem|tudo bom|valeu|obrigad[oa]|muito obrigad[oa]|ok|legal|tchau|ate mais|quem e voce|qual (e )?(o )?seu nome|como voce se chama)([ ,!?.]+(nova|tudo bem|tudo bom|como vai|oi|ola))*$/.test(t);
}

/** Modelo para o pedido, entre os instalados. Conversa simples vai para o menor; o resto, para o que sabe agir. */
export function escolher(modelos, texto = '', { contexto = false } = {}) {
  const l = modelos.filter((m) => !/embed|whisper|vision-only/i.test(m));
  const age = AGE.map((r) => l.find((m) => r.test(m) && bilhoes(m) >= 3)).find(Boolean)
    || l.slice().sort((a, b) => bilhoes(b) - bilhoes(a))[0] || '';
  if (contexto || !simples(texto)) return age;
  return l.filter((m) => bilhoes(m) > 0 && bilhoes(m) < 3).sort((a, b) => bilhoes(a) - bilhoes(b))[0] || age;
}

// assunto do pedido → ferramentas. Mandar só as do assunto deixa a conversa caber no contexto do modelo.
const ASSUNTOS = [
  [/\b(agend\w*|compromiss\w*|reuni\w*|marc(a|ar|que|ou)|consulta|dentista|medic\w*|evento\w*|desmarc\w*|remarc\w*|adia\w*|horario|lembr\w*|avis(a|e|ar)|hoje|amanha|semana|segunda|terca|quarta|quinta|sexta|sabado|domingo|\d{1,2}h|as \d{1,2})\b/, ['list_agenda', 'create_event', 'update_event', 'delete_event', 'list_reminders', 'create_reminder']],
  [/\b(lig(a|ue|ar)|telefon\w*|contato\w*|whats\w*|zap|sms|mensage\w*|e-?mail|mand(a|e|ar)|envi(a|e|ar)|fal(a|e|ar) (com|pr[ao]|para)|diz|avis(a|e|ar)|numero d\w+)\b/, ['search_contacts', 'save_contact', 'message_contact']],
  [/\b(not(a|as)|anot\w*|escrev\w*|list(a|e|ar)|ideia\w*|rascunh\w*)\b/, ['search_notes', 'read_note', 'create_note', 'edit_note', 'create_reminder']],
  [/\b(arquiv\w*|past(a|as)|document\w*|pdf|codigo|planilh\w*|download\w*|grav(a|e|ar)|script)\b|\.\w{2,4}\b/, ['search_files', 'read_file', 'write_file', 'open_file']],
  [/\b(fluxo|quadro\w*|cart(ao|oes)|taref\w*|kanban)\b/, ['list_boards', 'create_card', 'move_card', 'create_reminder']],
  [/\b(gast\w*|pagu\w*|pag(o|ar)|receb\w*|despes\w*|receit\w*|reais|r\$|dinheiro|financ\w*|controle|compr(a|ei|ar)|sald\w*|custou|propost\w*|empresa|funcionari\w*|operador|camelot|contas?)\b|r\$/, ['add_transaction', 'finance_summary', 'business_overview', 'create_reminder']],
  [/\b(marketing|campanh\w*|segment\w*|newsletter|lead\w*|descadastr\w*|aberturas?|cliques?|taxa\w*|publico|e-?mail marketing|teste a\/?b)\b/, ['mk_metrics', 'mk_segment_count', 'mk_segment_create', 'mk_email_create', 'mk_insights']],
  [/\b(abr(a|e|ir)|janel\w*|site|pesquis\w*|busc\w*|naveg\w*|tema|escur\w*|clar(o|a)|papel de parede|fundo|bloque\w*|internet)\b|https?:/, ['open_app', 'list_windows', 'open_url', 'set_theme', 'set_wallpaper', 'lock_screen']],
];

// núcleo (decisão #197): visão de conjunto, conflitos, planejamento e automação
ASSUNTOS.push(
  [/\b(projet\w*|andamento|tudo sobre|resum\w*|panorama|visao geral|o que (tenho|ha|tem)|cliente\w*|quem (esta|participa))\b/, ['contexto_unificado']],
  [/\b(conflit\w*|choque\w*|sobrepos\w*|bat(e|em|endo)|livre\w*|vago\w*|disponiv\w*|encaix\w*)\b/, ['agenda_conflitos', 'horarios_livres', 'update_event']],
  [/\b(planej\w*|organiz\w*|semana que vem|proxima semana|rotina|padr(ao|oes)|habito\w*)\b/, ['planejar_semana', 'criar_varios', 'agenda_conflitos', 'horarios_livres']],
  [/\b(script\w*|automati\w*|rod(a|e|ar)|execut\w*|comando\w*|terminal|python|shell|renome\w* (os|todos|em massa)|em lote)\b/, ['executar_script', 'search_files']],
);

// procurar, abrir e anotar servem a quase todo pedido; é também o que vai quando nenhum assunto aparece
const SEMPRE = ['open_app', 'open_url', 'search_notes', 'search_contacts', 'search_files', 'list_agenda', 'create_note', 'create_reminder'];

/** Nomes das ferramentas que o pedido (com o que veio antes na conversa) pode usar. */
export function ferramentas(texto, anteriores = []) {
  const t = fold([...anteriores.slice(-2), texto].join('\n'));
  const nomes = new Set(SEMPRE);
  for (const [r, l] of ASSUNTOS) if (r.test(t)) l.forEach((n) => nomes.add(n));
  return nomes;
}
