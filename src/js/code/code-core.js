// Funções puras do Código (testadas com node --test).

const LANG = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', mts: 'typescript',
  json: 'json', jsonc: 'json', html: 'html', htm: 'html', css: 'css', scss: 'scss', less: 'less', md: 'markdown', markdown: 'markdown',
  rs: 'rust', py: 'python', rb: 'ruby', go: 'go', java: 'java', kt: 'kotlin', kts: 'kotlin', swift: 'swift', c: 'cpp', h: 'cpp',
  cpp: 'cpp', cc: 'cpp', hpp: 'cpp', m: 'objective-c', mm: 'objective-c', cs: 'csharp', php: 'php', pl: 'perl', lua: 'lua', r: 'r',
  sh: 'shell', bash: 'shell', zsh: 'shell', ps1: 'powershell', bat: 'bat', cmd: 'bat', sql: 'sql', yml: 'yaml', yaml: 'yaml', toml: 'ini',
  ini: 'ini', cfg: 'ini', conf: 'ini', xml: 'xml', svg: 'xml', plist: 'xml', graphql: 'graphql', gql: 'graphql', dart: 'dart', scala: 'scala',
};
const NAMES = { dockerfile: 'dockerfile', makefile: 'shell', '.zshrc': 'shell', '.bashrc': 'shell', '.env': 'ini', '.gitignore': 'ini', '.editorconfig': 'ini' };
const PRETTY = {
  javascript: 'JavaScript', typescript: 'TypeScript', json: 'JSON', html: 'HTML', css: 'CSS', scss: 'SCSS', less: 'Less', markdown: 'Markdown',
  rust: 'Rust', python: 'Python', ruby: 'Ruby', go: 'Go', java: 'Java', kotlin: 'Kotlin', swift: 'Swift', cpp: 'C++', 'objective-c': 'Objective-C',
  csharp: 'C#', php: 'PHP', perl: 'Perl', lua: 'Lua', r: 'R', shell: 'Shell Script', powershell: 'PowerShell', bat: 'Batch', sql: 'SQL',
  yaml: 'YAML', ini: 'Ini', xml: 'XML', graphql: 'GraphQL', dart: 'Dart', scala: 'Scala', dockerfile: 'Dockerfile', plaintext: 'Texto sem formatação',
};

/** Idioma do Monaco pelo nome do arquivo. */
export function languageOf(path) {
  const name = String(path).split('/').pop().toLowerCase();
  if (NAMES[name]) return NAMES[name];
  const ext = name.includes('.') ? name.split('.').pop() : '';
  return LANG[ext] || 'plaintext';
}
export const languageName = (id) => PRETTY[id] || id;

/**
 * Busca aproximada do "Ir para arquivo" (⌘P): as letras precisam aparecer em ordem; vale mais
 * quando casam no nome do arquivo, no começo de palavras e em sequência. Devolve null se não casa.
 */
export function fuzzyScore(query, path) {
  const q = String(query).toLowerCase().replace(/\s+/g, '');
  if (!q) return 0;
  const p = String(path).toLowerCase();
  const base = p.lastIndexOf('/') + 1;
  let score = 0, pi = 0, prev = -2;
  for (const ch of q) {
    const i = p.indexOf(ch, pi);
    if (i < 0) return null;
    score += 1;
    if (i === prev + 1) score += 3;
    if (i >= base) score += 2;
    if (i === 0 || '/_-. '.includes(p[i - 1])) score += 4;
    prev = i; pi = i + 1;
  }
  if (p.slice(base).startsWith(q)) score += 10;
  return score - p.length * 0.01;
}

/** Os N melhores arquivos para a consulta. */
export function quickOpen(query, files, n = 40) {
  if (!String(query).trim()) return files.slice(0, n);
  return files.map((f) => [fuzzyScore(query, f), f]).filter(([s]) => s !== null).sort((a, b) => b[0] - a[0]).slice(0, n).map(([, f]) => f);
}

/** Filtra comandos da paleta (⇧⌘P) pelo rótulo. */
export function filterCommands(query, cmds) {
  const q = String(query).trim();
  if (!q) return cmds;
  return cmds.map((c) => [fuzzyScore(q, c.label), c]).filter(([s]) => s !== null).sort((a, b) => b[0] - a[0]).map(([, c]) => c);
}

/** Caminho relativo à pasta aberta. */
export function relPath(root, path) {
  const r = String(root).replace(/\/+$/, '');
  return path === r ? '' : path.startsWith(r + '/') ? path.slice(r.length + 1) : path;
}

/** Nome de arquivo/pasta aceito ao criar ou renomear. */
export function validName(n) {
  const s = String(n).trim();
  return !!s && s !== '.' && s !== '..' && !/[\\:\0]/.test(s) && !s.startsWith('/') && !s.split('/').includes('..');
}

/** Agrupa as ocorrências do "Localizar nos arquivos" por arquivo, na ordem em que chegaram. */
export function groupHits(hits) {
  const m = new Map();
  for (const h of hits) { if (!m.has(h.file)) m.set(h.file, []); m.get(h.file).push(h); }
  return [...m.entries()].map(([file, items]) => ({ file, items }));
}
