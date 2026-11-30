// Funções puras do Repositórios (testadas com node --test).

/** Diferença unificada → linhas com número antigo/novo e tipo (add | del | hunk | meta | ctx). */
export function parseDiff(text) {
  const out = [];
  let o = 0, n = 0, inHunk = false;
  for (const line of String(text || '').split('\n')) {
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(line);
    if (h) { o = +h[1]; n = +h[2]; inHunk = true; out.push({ kind: 'hunk', text: line }); continue; }
    if (line.startsWith('diff --git')) { inHunk = false; out.push({ kind: 'file', text: line.replace(/^diff --git a\/(.*) b\/.*$/, '$1') }); continue; }
    if (!inHunk) {
      if (/^(index |--- |\+\+\+ |new file|deleted file|similarity|rename |old mode|new mode)/.test(line) || line === '') continue;
      out.push({ kind: 'meta', text: line }); // --stat do git show, "Binary files…"
      continue;
    }
    if (line.startsWith('+')) out.push({ kind: 'add', new: n++, text: line.slice(1) });
    else if (line.startsWith('-')) out.push({ kind: 'del', old: o++, text: line.slice(1) });
    else if (line.startsWith('\\')) out.push({ kind: 'meta', text: line });
    else if (line !== '' || o || n) out.push({ kind: 'ctx', old: o++, new: n++, text: line.slice(1) });
  }
  while (out.length && out[out.length - 1].kind === 'ctx' && out[out.length - 1].text === '') out.pop();
  return out;
}

/** Selo de cada arquivo (como no GitHub Desktop): novo, modificado, apagado, renomeado, conflito. */
export function statusLabel(f) {
  const x = f.index, y = f.worktree;
  if (x === 'U' || y === 'U') return { short: '!', cls: 'conf', title: 'Conflito' };
  if (y === '?' || x === 'A') return { short: '+', cls: 'add', title: 'Novo' };
  if (x === 'D' || y === 'D') return { short: '−', cls: 'del', title: 'Apagado' };
  if (x === 'R' || x === 'C') return { short: '→', cls: 'ren', title: `Renomeado de ${f.orig}` };
  return { short: '•', cls: 'mod', title: 'Modificado' };
}

/** Botão de sincronizar do topo: o que ele faz agora. */
export function syncLabel(st) {
  if (!st.remote) return { label: 'Publicar repositório', title: 'Ainda não está em nenhum serviço', icon: 'up' };
  if (st.behind > 0) return { label: `Receber ${st.behind}`, title: 'Pull de origin', icon: 'down' };
  if (!st.upstream) return { label: 'Publicar branch', title: 'Enviar esta branch para origin', icon: 'up' };
  if (st.ahead > 0) return { label: `Enviar ${st.ahead}`, title: 'Push para origin', icon: 'up' };
  return { label: 'Buscar origin', title: 'Fetch de origin', icon: 'sync' };
}
