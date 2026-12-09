// Biblioteca do Taliesin, parte 2 (decisão #114): Início (continuar), listas de reprodução, estatísticas, pastas da
// biblioteca e miniaturas dos filmes (quadro desenhado pelo <video>, enviado ao Rust por corpo binário).
import { invoke, fileSrc, midiaSrc } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, ask } from '../util.js';
import { icon } from '../icons.js';
import { fmtTempo, fmtLonga, itemFila } from './taliesin-core.js';

const T = window.__TAURI__;

export function partes(c) {
  const { V, corpo, acoes, titulo, estado, p, ir, vazio } = c;

  // ---------------------------------------------------------------- início
  async function vInicio() {
    titulo.textContent = 'Início';
    const hist = await p.historico();
    const pastas = await invoke('tl_folders').catch(() => []);
    acoes.append(el('button', { class: 'btn primary', text: 'Abrir arquivo…', onclick: p.abrirArquivo }), el('button', { class: 'btn', text: 'Abrir pasta…', onclick: p.abrirPasta }));
    const lista = hist.slice(0, 12).map((h) => el('li', {},
      el('button', { class: 'tl-hist', onclick: () => p.tocar([itemFila({ path: h.path, title: h.name.replace(/\.[^.]+$/, ''), kind: h.kind, dur: h.dur })], 0) },
        el('span', { class: 'tl-hist-ic', 'aria-hidden': 'true' }, icon(h.kind === 'audio' ? 'musica' : 'filme', { size: 18 })),
        el('span', { class: 'tl-hist-t' }, el('strong', { text: h.name }),
          el('span', { class: 'muted', text: h.pos > 0 ? `Parou em ${fmtTempo(h.pos)} de ${fmtTempo(h.dur)}` : h.dur ? `${fmtTempo(h.dur)} · visto` : '' }),
          h.pos > 0 && h.dur ? el('span', { class: 'tl-hist-prog' }, el('i', { style: `width:${Math.round((h.pos / h.dur) * 100)}%` })) : null)),
      el('button', { class: 'tl-b peq', 'aria-label': `Tirar ${h.name} do histórico`, text: '×', onclick: async () => { await invoke('tl_history_remove', { path: h.path }).catch(() => {}); ir('inicio'); } })));
    const total = pastas.reduce((s, x) => s + x.n, 0);
    clear(corpo).append(el('div', { class: 'tl-inicio-cartao' },
      el('p', { class: 'muted', text: total ? `${total} arquivos em ${pastas.length} ${pastas.length === 1 ? 'pasta' : 'pastas'}. Nada é enviado para a internet.` : 'Áudio e vídeo deste computador. Nada é enviado para a internet.' }),
      hist.length ? el('div', { class: 'tl-hist-cab' }, el('strong', { text: 'Continuar' }),
        el('button', { class: 'tl-link', text: 'Limpar histórico', onclick: async () => { if (await confirmBox('Limpar o histórico de reprodução? (os arquivos não são apagados)', { ok: 'Limpar' })) { await invoke('tl_history_clear').catch(() => {}); ir('inicio'); } } })) : null,
      hist.length ? el('ol', { class: 'tl-hist-lista' }, ...lista)
        : el('p', { class: 'muted tl-dica-inicio', text: 'Dica: arraste faixas e filmes da biblioteca para a fila à direita. Espaço pausa, ← → avança 5 s, ↑ ↓ ajusta o volume, [ ] muda a velocidade.' })));
  }

  // ---------------------------------------------------------------- listas
  async function vListas() {
    titulo.textContent = 'Listas';
    const ls = await invoke('tl_playlists').catch(() => []);
    acoes.append(el('button', { class: 'btn', text: 'Abrir .m3u…', onclick: async () => {
      const f = await T.dialog.open({ filters: [{ name: 'Listas', extensions: ['m3u', 'm3u8'] }] }).catch(() => null);
      if (!f) return;
      try { const paths = await invoke('tl_m3u_load', { path: f }); if (!paths.length) return toast('Nenhum arquivo de mídia encontrado na lista.', true); p.tocar(paths.map(itemFila), 0); } catch (e) { toast(errMsg(e), true); }
    } }));
    if (!ls.length) return vazio('Nenhuma lista ainda. Monte a fila e use “Salvar como lista” no menu da fila, ou clique com o botão direito em faixas.');
    clear(corpo).append(el('div', { class: 'tl-listas', role: 'list' }, ...ls.map((l) => el('div', { class: 'tl-grupo-i', role: 'listitem' },
      el('button', { class: 't tl-link-forte', text: l.name, onclick: () => ir('listas', { playlist: l }) }),
      el('span', { class: 'muted n', text: `${l.n} ${l.n === 1 ? 'item' : 'itens'} · ${fmtLonga(l.dur)}` }),
      el('button', { class: 'tl-b texto', text: 'Tocar', onclick: async () => p.tocar((await invoke('tl_playlist_get', { id: l.id })).map((x) => ({ ...itemFila(x.path), title: x.title || itemFila(x.path).title, dur: x.dur })), 0) }),
      el('button', { class: 'tl-b peq', 'aria-label': `Apagar a lista ${l.name}`, text: '×', onclick: async () => { if (await confirmBox(`Apagar a lista “${l.name}”? Os arquivos continuam onde estão.`, { ok: 'Apagar' })) { await invoke('tl_playlist_delete', { id: l.id }); ir('listas'); } } })))));
  }

  async function vPlaylist() {
    const l = V.playlist;
    titulo.textContent = l.name;
    const its = await invoke('tl_playlist_get', { id: l.id }).catch(() => []);
    const fila = its.map((x) => ({ ...itemFila(x.path), title: x.title || itemFila(x.path).title, dur: x.dur }));
    acoes.append(el('button', { class: 'tl-b texto', text: '‹ Listas', onclick: () => ir('listas') }),
      el('button', { class: 'tl-b texto', text: 'Tocar', onclick: () => p.tocar(fila, 0) }),
      el('button', { class: 'tl-b texto', text: 'Na fila', onclick: () => p.enfileirar(fila, false) }),
      el('button', { class: 'tl-b texto', text: 'Renomear…', onclick: async () => { const n = await ask('Novo nome da lista', { value: l.name, ok: 'Renomear' }); if (n?.trim()) { await invoke('tl_playlist_save', { id: l.id, name: n, itens: its }); l.name = n.trim(); ir('listas', { playlist: l }); } } }));
    estado.textContent = `${its.length} itens · ${fmtLonga(its.reduce((s, x) => s + x.dur, 0))}`;
    if (!its.length) return vazio('Lista vazia.');
    clear(corpo).append(el('ol', { class: 'tl-pl' }, ...fila.map((x, k) => el('li', { draggable: 'true',
      ondragstart: (e) => { e.dataTransfer.setData('application/x-taliesin', JSON.stringify([x])); e.dataTransfer.setData('text/plain', x.path); } },
    el('button', { class: 'tl-faixa-b', ondblclick: () => p.tocar(fila, k), onkeydown: (e) => { if (e.key === 'Enter') p.tocar(fila, k); } },
      el('span', { class: 'n', text: String(k + 1) }), el('span', { class: 't', text: x.title }), el('span', { class: 'd', text: x.dur ? fmtTempo(x.dur) : '' })),
    el('button', { class: 'tl-b peq', 'aria-label': `Tirar ${x.title} da lista`, text: '×', onclick: async () => { its.splice(k, 1); await invoke('tl_playlist_save', { id: l.id, name: l.name, itens: its }); ir('listas', { playlist: l }); } })))));
  }

  // ---------------------------------------------------------------- estatísticas
  async function vStats(dias = 30) {
    titulo.textContent = 'Estatísticas';
    const sel = el('select', { 'aria-label': 'Período', onchange: (e) => { clear(acoes); vStats(Number(e.target.value)); } },
      ...[[7, '7 dias'], [30, '30 dias'], [365, '12 meses'], [3650, 'Tudo']].map(([v, n]) => el('option', { value: String(v), text: n, selected: v === dias ? '' : null })));
    acoes.append(sel);
    let s;
    try { s = await invoke('tl_stats', { dias }); } catch (e) { return vazio(errMsg(e)); }
    const max = (v) => Math.max(1, ...v.map((x) => x[1]));
    const barras = (rot, v, fmt) => el('section', { class: 'tl-st-bloco' }, el('h3', { text: rot }),
      v.length ? el('ol', { class: 'tl-st-barras' }, ...v.map((x) => el('li', {}, el('span', { class: 't', text: x[0], title: x[0] }), el('span', { class: 'b' }, el('i', { style: `width:${Math.round((x[1] / max(v)) * 100)}%` })), el('span', { class: 'v', text: fmt(x) }))))
        : el('p', { class: 'muted', text: 'Nada no período.' }));
    const mDia = max(s.dias);
    clear(corpo).append(el('div', { class: 'tl-st' },
      el('div', { class: 'tl-st-cartoes' },
        el('div', { class: 'tl-st-cartao' }, el('span', { class: 'muted', text: 'Música ouvida' }), el('strong', { text: fmtLonga(s.audio_secs) })),
        el('div', { class: 'tl-st-cartao' }, el('span', { class: 'muted', text: 'Vídeo assistido' }), el('strong', { text: fmtLonga(s.video_secs) }))),
      el('section', { class: 'tl-st-bloco' }, el('h3', { text: 'Por dia' }),
        s.dias.length ? el('div', { class: 'tl-st-dias', role: 'img', 'aria-label': `Tempo por dia nos últimos ${dias} dias` }, ...s.dias.map(([d, v]) => el('i', { title: `${d.split('-').reverse().join('/')}: ${fmtLonga(v)}`, style: `height:${Math.max(4, Math.round((v / mDia) * 100))}%` })))
          : el('p', { class: 'muted', text: 'Nada no período.' })),
      barras('Artistas mais ouvidos', s.artistas, (x) => `${fmtLonga(x[1])} · ${x[2]}×`),
      barras('Faixas mais ouvidas', s.faixas.map((x) => [`${x[0]}${x[1] ? ' — ' + x[1] : ''}`, x[2], x[3]]), (x) => `${x[2]}×`),
      barras('Gêneros', s.generos, (x) => fmtLonga(x[1])),
      barras('Vídeos recentes', s.filmes, (x) => fmtLonga(x[1]))));
  }

  // ---------------------------------------------------------------- pastas
  async function vPastas() {
    titulo.textContent = 'Pastas da biblioteca';
    const adicionar = (kind) => async () => {
      try { const r = await invoke('tl_folder_pick', { kind }); if (r) { toast('Pasta adicionada. Lendo os arquivos…'); await invoke('tl_watch', { on: true }); await invoke('tl_lib_scan'); vPastasDe(); } } catch (e) { toast(errMsg(e), true); }
    };
    acoes.append(el('button', { class: 'btn', text: 'Adicionar pasta de música…', onclick: adicionar('musica') }), el('button', { class: 'btn', text: 'Adicionar pasta de filmes…', onclick: adicionar('filmes') }),
      el('button', { class: 'btn', text: 'Atualizar agora', onclick: async () => { if (!(await invoke('tl_lib_scan'))) toast('Já está atualizando.'); } }));
    vPastasDe();
  }
  async function vPastasDe() {
    const ps = await invoke('tl_folders').catch((e) => { toast(errMsg(e), true); return []; });
    clear(corpo).append(el('div', { class: 'tl-pastas' },
      el('p', { class: 'muted', text: 'Pastas da sua pasta pessoal entram direto. Discos externos e pastas de rede (NAS) só entram quando você os escolhe aqui, no seletor do sistema; gravar etiquetas neles sempre pede confirmação.' }),
      ps.length ? el('ul', { class: 'tl-pastas-l' }, ...ps.map((x) => el('li', {},
        el('span', { class: 'tl-selo ' + (x.kind === 'filmes' ? 'info' : 'ok'), text: x.kind === 'filmes' ? 'Filmes' : 'Música' }),
        el('span', { class: 't', text: x.path, title: x.path }),
        el('span', { class: 'muted', text: `${x.n} arquivos${x.externa ? ' · externa' : ''}${x.existe ? '' : ' · desconectada (o índice fica guardado)'}` }),
        el('button', { class: 'tl-b peq', 'aria-label': `Tirar ${x.path} da biblioteca`, text: '×', onclick: async () => {
          if (!(await confirmBox(`Tirar “${x.path.split('/').pop()}” da biblioteca? Os arquivos continuam no disco.`, { ok: 'Tirar' }))) return;
          await invoke('tl_folder_remove', { path: x.path }).catch((e) => toast(errMsg(e), true)); await invoke('tl_watch', { on: true }).catch(() => {}); vPastasDe();
        } }))))
        : el('p', { class: 'muted', text: 'Nenhuma pasta. Adicione uma acima.' })));
  }

  // ---------------------------------------------------------------- miniaturas dos filmes (uma de cada vez, só com a vista aberta)
  function gerarMiniaturas(fila, pronto) {
    let parar = false;
    const v = document.createElement('video');
    v.muted = true; v.preload = 'auto';
    (async () => {
      for (const x of fila.slice(0, 200)) {
        if (parar) break;
        try {
          v.src = midiaSrc(await invoke('tl_asset', { path: x.path }));
          await new Promise((ok, erro) => { v.onloadedmetadata = ok; v.onerror = erro; setTimeout(erro, 8000); });
          v.currentTime = Math.min(60, (v.duration || 10) * 0.1);
          await new Promise((ok, erro) => { v.onseeked = ok; setTimeout(erro, 8000); });
          const cv = document.createElement('canvas'); cv.width = 320; cv.height = Math.round((320 * (v.videoHeight || 9)) / (v.videoWidth || 16));
          cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
          const b = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.8));
          if (!b || parar) continue;
          x.thumb = await T.core.invoke('tl_thumb_save', new Uint8Array(await b.arrayBuffer()), { headers: { 'x-id': String(x.id) } });
          pronto();
        } catch { /* arquivo que o WebKit não abre: fica sem miniatura */ }
      }
      v.removeAttribute('src'); v.load();
    })();
    return { parar() { parar = true; v.removeAttribute('src'); v.load(); } };
  }

  return { vInicio, vListas, vPlaylist, vStats, vPastas, gerarMiniaturas };
}
