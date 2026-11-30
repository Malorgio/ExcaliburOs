// Funções puras da Avalon (testadas com node --test).

/** Agrupa downloads do navegador e torrents nas três abas da Avalon (função pura, testável). */
export function groupDownloads(web, torrents) {
  const out = { run: [], paused: [], done: [] };
  for (const d of web) {
    const item = { kind: 'web', id: d.id, name: d.name, path: d.path, status: d.status, ts: d.finished || d.started };
    if (d.status === 'baixando') out.run.push(item); else out.done.push(item);
  }
  for (const t of torrents) {
    const item = { kind: 'p2p', id: t.id, name: t.name, progress: t.progress, total: t.total_bytes, status: t.error ? 'falhou' : t.finished ? 'concluído' : t.paused ? 'pausado' : 'baixando', error: t.error };
    (t.finished ? out.done : t.paused || t.error ? out.paused : out.run).push(item);
  }
  out.done.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  return out;
}
