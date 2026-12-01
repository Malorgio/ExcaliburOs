// Funções puras da Bainha (sem DOM, sem Tauri): testadas com `node --test tests/js`.

export const CATEGORIAS = [
  { id: 'login', nome: 'Login', plural: 'Logins' },
  { id: 'senha', nome: 'Senha', plural: 'Senhas' },
  { id: 'nota', nome: 'Nota segura', plural: 'Notas seguras' },
  { id: 'cartao', nome: 'Cartão de crédito', plural: 'Cartões de crédito' },
  { id: 'identidade', nome: 'Identidade', plural: 'Identidades' },
  { id: 'banco', nome: 'Conta bancária', plural: 'Contas bancárias' },
  { id: 'api', nome: 'Credencial de API', plural: 'Credenciais de API' },
  { id: 'wifi', nome: 'Rede Wi‑Fi', plural: 'Redes Wi‑Fi' },
  { id: 'licenca', nome: 'Licença de software', plural: 'Licenças de software' },
];
export const nomeCategoria = (id) => CATEGORIAS.find((c) => c.id === id)?.nome || id;

export const TIPOS_CAMPO = [
  { id: 'texto', nome: 'Texto' }, { id: 'oculto', nome: 'Senha / oculto' }, { id: 'email', nome: 'E-mail' },
  { id: 'url', nome: 'Endereço' }, { id: 'telefone', nome: 'Telefone' }, { id: 'data', nome: 'Data' },
  { id: 'mesano', nome: 'Mês/ano' }, { id: 'totp', nome: 'Senha de uso único' }, { id: 'numero', nome: 'Número' },
];
export const secreto = (tipo) => tipo === 'oculto' || tipo === 'totp';

/** Senha mestra: normalização Unicode antes de ir ao Argon2 (é → mesma sequência em qualquer teclado). */
export const normalizarMestra = (s) => String(s ?? '').normalize('NFKC');

// ---------- força: espelho de src-tauri/src/bainha/gen.rs (forca) — mesmos casos de teste ----------

const COMUNS = new Set([
  '123456', '1234567', '12345678', '123456789', '1234567890', '111111', '000000', '123123', '654321', '102030',
  'password', 'senha', 'senha123', 'qwerty', 'qwertyuiop', 'asdfgh', 'abc123', 'abcdef', 'iloveyou', 'teamo',
  'admin', 'root', 'welcome', 'bemvindo', 'letmein', 'dragon', 'monkey', 'master', 'login', 'princesa',
  'brasil', 'flamengo', 'corinthians', 'palmeiras', 'saopaulo', 'vasco', 'gremio', 'cruzeiro', 'santos', 'botafogo',
  'fluminense', 'internacional', 'atletico', 'amor', 'jesus', 'deus', 'familia', 'mudar', 'trocar', 'mudar123',
  'felicidade', 'futebol', 'gabriel', 'lucas', 'mateus', 'maria', 'julia', 'batman', 'superman', 'pokemon',
]);
export const ROTULOS_FORCA = ['Terrível', 'Fraca', 'Razoável', 'Boa', 'Muito boa', 'Fantástica'];
const PONT = /^[!-/:-@[-`{-~]$/; // pontuação ASCII (igual a char::is_ascii_punctuation)

function classe(c) {
  if (c >= 'a' && c <= 'z') return 0;
  if (c >= 'A' && c <= 'Z') return 1;
  if (c >= '0' && c <= '9') return 2;
  if (PONT.test(c) || c === ' ') return 3;
  return 4;
}

export function nivelPorBits(b) {
  return b < 28 ? 0 : b < 36 ? 1 : b < 50 ? 2 : b < 64 ? 3 : b < 80 ? 4 : 5;
}

/** { bits, nivel, rotulo } — estimativa conservadora (comprimento efetivo × log2 do alfabeto). */
export function forca(senha) {
  const cs = Array.from(String(senha ?? ''));
  if (!cs.length) return { bits: 0, nivel: 0, rotulo: ROTULOS_FORCA[0] };
  const usadas = new Set();
  let ef = 0;
  cs.forEach((c, i) => {
    const k = classe(c);
    usadas.add(k);
    if (i === 0) { ef += 1; return; }
    const p = cs[i - 1];
    if (p === c) ef += 0.25;
    else if (k !== 4 && classe(p) === k && Math.abs(c.codePointAt(0) - p.codePointAt(0)) === 1) ef += 0.5;
    else ef += 1;
  });
  const alfabeto = [...usadas].reduce((s, k) => s + [26, 26, 10, 33, 100][k], 0);
  let bits = ef * Math.log2(alfabeto);
  const baixa = String(senha).toLowerCase();
  const miolo = baixa.replace(/[0-9!-/:-@[-`{-~]+$/, '');
  if (COMUNS.has(baixa) || (Array.from(miolo).length >= 3 && COMUNS.has(miolo))) bits = Math.min(bits, 10);
  bits = Math.round(bits * 10) / 10;
  const nivel = nivelPorBits(bits);
  return { bits, nivel, rotulo: ROTULOS_FORCA[nivel] };
}

// ---------- lista, filtros e barra lateral ----------

/**
 * Filtro da barra lateral: { tipo: 'todos'|'favoritos'|'categoria'|'cofre'|'tag'|'arquivo'|'excluidos', valor? }
 * Arquivados e excluídos só aparecem nas próprias seções.
 */
export function filtrar(itens, filtro = { tipo: 'todos' }, busca = '') {
  const q = normalizarBusca(busca);
  return itens.filter((i) => {
    const naSecao = filtro.tipo === 'arquivo' ? i.estado === 'arquivado' : filtro.tipo === 'excluidos' ? i.estado === 'excluido' : i.estado === 'ativo';
    if (!naSecao) return false;
    if (filtro.tipo === 'favoritos' && !i.favorito) return false;
    if (filtro.tipo === 'categoria' && i.categoria !== filtro.valor) return false;
    if (filtro.tipo === 'cofre' && i.cofre !== filtro.valor) return false;
    if (filtro.tipo === 'tag' && !(i.tags || []).some((t) => t === filtro.valor || t.startsWith(filtro.valor + '/'))) return false;
    if (!q) return true;
    return normalizarBusca([i.titulo, i.subtitulo, i.url, ...(i.tags || [])].join(' ')).includes(q);
  });
}

export const normalizarBusca = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** ordem: 'titulo' (A–Z) | 'alterado' (mais recente) | 'criado' não existe no resumo → usa alterado. */
export function ordenar(itens, ordem = 'titulo') {
  const col = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
  const v = [...itens];
  if (ordem === 'alterado') v.sort((a, b) => b.alterado - a.alterado || col.compare(a.titulo, b.titulo));
  else v.sort((a, b) => col.compare(a.titulo, b.titulo) || b.alterado - a.alterado);
  return v;
}

/** Contagens para a barra lateral (só itens ativos, exceto arquivo/excluídos). */
export function contagens(itens) {
  const c = { todos: 0, favoritos: 0, arquivo: 0, excluidos: 0, categoria: {}, cofre: {}, tag: {} };
  for (const i of itens) {
    if (i.estado === 'arquivado') { c.arquivo++; continue; }
    if (i.estado === 'excluido') { c.excluidos++; continue; }
    c.todos++;
    if (i.favorito) c.favoritos++;
    c.categoria[i.categoria] = (c.categoria[i.categoria] || 0) + 1;
    c.cofre[i.cofre] = (c.cofre[i.cofre] || 0) + 1;
    for (const t of i.tags || []) c.tag[t] = (c.tag[t] || 0) + 1;
  }
  return c;
}

/** Agrupa a lista por letra inicial (A, B, …, # para o resto), como no 1Password. */
export function agruparPorLetra(itens) {
  const grupos = [];
  for (const i of itens) {
    const l = normalizarBusca(i.titulo).charAt(0).toUpperCase();
    const k = /[A-Z]/.test(l) ? l : '#';
    const g = grupos[grupos.length - 1];
    if (g && g.letra === k) g.itens.push(i); else grupos.push({ letra: k, itens: [i] });
  }
  return grupos;
}

// ---------- formatação ----------

export const iniciais = (titulo) => {
  const p = String(titulo || '?').trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] || '?') + (p.length > 1 ? p[1][0] : '')).toUpperCase();
};

/** "há 3 dias", "hoje", "em 12/03/2025" — `agora` em segundos para testar. */
export function quando(segundos, agora = Date.now() / 1000) {
  if (!segundos) return '—';
  const d = Math.floor((agora - segundos) / 86400);
  if (d < 1) return 'hoje';
  if (d === 1) return 'ontem';
  if (d < 30) return `há ${d} dias`;
  return new Date(segundos * 1000).toLocaleDateString('pt-BR');
}

export const codigoTotp = (c) => (String(c).length === 6 ? `${c.slice(0, 3)} ${c.slice(3)}` : String(c));

/** "2027-03" → "03/2027" */
export const mesAno = (v) => (/^\d{4}-\d{2}$/.test(v || '') ? `${v.slice(5)}/${v.slice(0, 4)}` : v || '');

/** "2026-02-01" → "01/02/2026" */
export const dataBr = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v.split('-').reverse().join('/') : v || '');

/** Só http(s) vira link clicável/abrível; o resto é texto. */
export function urlSegura(u) {
  const s = String(u || '').trim();
  if (!s) return '';
  const comEsquema = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`;
  try {
    const x = new URL(comEsquema);
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : '';
  } catch { return ''; }
}
export const dominio = (u) => { try { return new URL(urlSegura(u)).hostname.replace(/^www\./, ''); } catch { return ''; } };

/** Agrupa campos por seção, preservando a ordem de aparição. */
export function secoes(campos) {
  const m = new Map();
  for (const c of campos || []) {
    const k = (c.secao || '').trim();
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(c);
  }
  return [...m].map(([nome, cs]) => ({ nome, campos: cs }));
}

/** Etiquetas digitadas "trabalho, #casa ,  bancos/pj" → ["trabalho","casa","bancos/pj"] */
export const lerTags = (s) => [...new Set(String(s || '').split(',').map((t) => t.trim().replace(/^#/, '').trim()).filter(Boolean))];

/** Novo id local de campo (o backend garante unicidade final). */
export function novoIdCampo(campos) {
  let n = (campos || []).length + 1;
  while ((campos || []).some((c) => c.id === `campo${n}`)) n++;
  return `campo${n}`;
}

/** Total de achados da Sentinela (para o selo na barra lateral). */
export const totalAchados = (r) => (r ? r.fracas.length + r.reutilizadas.reduce((s, g) => s + g.length, 0) + r.inseguras.length + r.antigas.length + r.cartoes.length : 0);
