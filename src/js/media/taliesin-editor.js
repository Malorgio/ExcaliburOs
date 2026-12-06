// Editor de etiquetas do Taliesin (decisão #114): um item ou vários de uma vez. Em lote, só os campos que você mudou
// são gravados. "Salvar" grava na biblioteca; "Gravar nos arquivos" pede confirmação e escreve ID3/MP4/Vorbis (ou o .nfo
// ao lado de MKV/AVI). Capa e dados na internet só sob clique (MusicBrainz + Cover Art Archive; Wikidata para filmes),
// com prévia antes de salvar.
import { invoke, fileSrc, arquivoSrc, pickFile } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, overlayHooks } from '../util.js';
import { comum, alterados } from './taliesin-core.js';

const CAMPOS = {
  audio: [['title', 'Título'], ['artist', 'Artista'], ['album_artist', 'Artista do álbum'], ['album', 'Álbum'], ['year', 'Ano', 'num'], ['track', 'Faixa', 'num'], ['disc', 'Disco', 'num'], ['genre', 'Gênero'], ['composer', 'Compositor']],
  video: [['title', 'Título'], ['year', 'Ano', 'num'], ['genre', 'Gênero'], ['director', 'Direção'], ['elenco', 'Elenco'], ['rating', 'Nota (0–10)', 'nota'], ['synopsis', 'Sinopse', 'texto']],
};
const SO_UM = new Set(['title', 'track', 'synopsis']); // em lote não faz sentido dar o mesmo valor a todos

/** Abre o editor para `ids`; `depois()` roda quando algo foi salvo. */
export async function editarEtiquetas(ids, depois) {
  let itens;
  try { itens = await invoke('tl_media_get', { ids }); } catch (e) { return toast(errMsg(e), true); }
  if (!itens.length) return;
  const kind = itens[0].kind;
  if (itens.some((x) => x.kind !== kind)) return toast('Edite músicas e filmes separadamente.', true);
  const lote = itens.length > 1;
  const orig = {}; const inputs = {};
  let capa = null; // caminho da imagem nova (cache ou pasta pessoal)

  const fechar = () => { fundo.remove(); overlayHooks.pop(); document.removeEventListener('keydown', esc, true); };
  const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); fechar(); } };
  const form = el('div', { class: 'tl-ed-campos' });
  for (const [k, rot, tipo] of CAMPOS[kind]) {
    if (lote && SO_UM.has(k)) continue;
    const v = comum(itens.map((x) => x.campos), k);
    orig[k] = v ?? '';
    const atrib = { id: `tl-ed-${k}`, value: v == null ? '' : String(v), placeholder: v === undefined ? 'Vários valores' : '' };
    const inp = tipo === 'texto' ? el('textarea', { ...atrib, rows: '4' }) : el('input', { ...atrib, type: 'text', inputmode: tipo ? 'decimal' : null, autocomplete: 'off' });
    inputs[k] = inp;
    form.append(el('label', { class: 'tl-ed-campo' + (tipo === 'texto' ? ' largo' : ''), for: atrib.id }, el('span', { text: rot }), inp));
  }

  const capaImg = el('img', { alt: '', hidden: true });
  const capaVazia = el('span', { class: 'muted', text: kind === 'audio' ? 'Sem capa' : 'Sem pôster' });
  const mostrarCapa = async (p, local = false) => {
    if (!p) { capaImg.hidden = true; capaVazia.hidden = false; return; }
    try { capaImg.src = local ? await arquivoSrc(p) : fileSrc(p); capaImg.hidden = false; capaVazia.hidden = true; } catch (e) { toast(errMsg(e), true); }
  };
  const capaAtual = comum(itens, 'cover');
  if (capaAtual) mostrarCapa(capaAtual);
  const online = el('div', { class: 'tl-ed-online', hidden: true });

  async function buscarCapa() {
    const artist = inputs.album_artist?.value || inputs.artist?.value || comum(itens.map((x) => x.campos), 'artist') || '';
    const album = inputs.album?.value || '';
    online.hidden = false; clear(online).append(el('p', { class: 'muted', text: 'Consultando MusicBrainz e Cover Art Archive…' }));
    try {
      const r = await invoke('tl_online_capas', { artist, album });
      if (!r.length) return clear(online).append(el('p', { class: 'muted', text: 'Nada encontrado. Confira o álbum e o artista.' }));
      clear(online).append(el('p', { class: 'muted', text: 'Escolha uma capa (nada é gravado antes de você salvar):' }),
        el('div', { class: 'tl-ed-opcoes' }, ...r.map((x) => el('button', { class: 'tl-ed-opcao', type: 'button', title: `${x.title} — ${x.artist}${x.year ? ' (' + x.year + ')' : ''}${x.pais ? ' · ' + x.pais : ''}`,
          onclick: async () => {
            try { capa = await invoke('tl_online_capa', { id: x.id }); await mostrarCapa(capa); } catch (e) { return toast(errMsg(e), true); }
            if (inputs.year && !inputs.year.value && x.year) inputs.year.value = String(x.year);
            if (inputs.album && !inputs.album.value) inputs.album.value = x.title;
          } },
        x.thumb ? el('img', { src: fileSrc(x.thumb), alt: '' }) : el('span', { class: 'tl-ed-semcapa', text: 'sem capa' }),
        el('span', { text: x.title }), el('small', { class: 'muted', text: [x.artist, x.year].filter(Boolean).join(' · ') })))));
    } catch (e) { clear(online).append(el('p', { class: 'tl-erro', text: errMsg(e) })); }
  }

  async function buscarFilme() {
    const titulo = inputs.title?.value || itens[0].campos.title;
    online.hidden = false; clear(online).append(el('p', { class: 'muted', text: 'Consultando o Wikidata…' }));
    try {
      const r = await invoke('tl_online_filme', { titulo, ano: Number(inputs.year?.value) || null });
      if (!r.length) return clear(online).append(el('p', { class: 'muted', text: 'Nenhum filme encontrado com esse título.' }));
      clear(online).append(el('p', { class: 'muted', text: 'Escolha o filme para preencher os campos (você revisa antes de salvar):' }),
        el('div', { class: 'tl-ed-filmes' }, ...r.map((f) => el('button', { class: 'tl-ed-filme', type: 'button', onclick: () => {
          for (const [k, v] of [['title', f.title], ['year', f.year], ['genre', f.genre], ['director', f.director], ['elenco', f.elenco], ['synopsis', f.synopsis]]) if (inputs[k] && v) inputs[k].value = String(v);
          toast('Campos preenchidos. Revise e salve.');
        } }, el('strong', { text: `${f.title}${f.year ? ' (' + f.year + ')' : ''}` }), el('small', { class: 'muted', text: [f.director, f.synopsis].filter(Boolean).join(' · ') })))));
    } catch (e) { clear(online).append(el('p', { class: 'tl-erro', text: errMsg(e) })); }
  }

  async function salvar(arquivo) {
    const atual = Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value]));
    const campos = alterados(orig, atual);
    if (!Object.keys(campos).length && !capa && !arquivo) return fechar();
    if (arquivo) {
      const ext = itens.some((x) => x.externa);
      const nfo = itens.some((x) => x.grava === 'nfo');
      const ok = await confirmBox(`Gravar as etiquetas em ${itens.length} arquivo${itens.length > 1 ? 's' : ''}? Isso altera ${itens.length > 1 ? 'os arquivos' : 'o arquivo'}${ext ? ', inclusive em pasta de rede ou disco externo' : ''}.${nfo ? ' MKV e AVI recebem um .nfo ao lado.' : ''}`, { ok: 'Gravar', danger: false });
      if (!ok) return;
    }
    try {
      const r = await invoke('tl_tags_save', { ed: { ids: itens.map((x) => x.id), campos, capa, arquivo } });
      const falhas = r.filter((x) => !x.ok), avisos = [...new Set(r.filter((x) => x.ok && x.msg).map((x) => x.msg))];
      if (falhas.length) toast(`${falhas.length} não gravado${falhas.length > 1 ? 's' : ''}: ${falhas[0].msg}`, true);
      else toast(arquivo ? `Etiquetas gravadas em ${r.length} arquivo${r.length > 1 ? 's' : ''}.${avisos.length ? ' ' + avisos[0] : ''}` : 'Salvo na biblioteca.');
      fechar(); depois?.();
    } catch (e) { toast(errMsg(e), true); }
  }

  const onde = { arquivo: 'no próprio arquivo (ID3, MP4 ou Vorbis)', nfo: 'num .nfo ao lado do arquivo', biblioteca: 'só na biblioteca (o formato não aceita etiquetas)' };
  const tipos = [...new Set(itens.map((x) => x.grava))];
  const caixa = el('div', { class: 'tl-ed', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'tl-ed-tit' },
    el('div', { class: 'tl-ed-cab' }, el('strong', { id: 'tl-ed-tit', text: lote ? `Editar ${itens.length} ${kind === 'audio' ? 'faixas' : 'filmes'}` : `Editar: ${itens[0].campos.title || itens[0].path.split('/').pop()}` }),
      el('button', { class: 'tl-b peq', type: 'button', 'aria-label': 'Fechar', text: '×', onclick: fechar })),
    el('div', { class: 'tl-ed-corpo' },
      el('div', { class: 'tl-ed-capa' }, el('div', { class: 'tl-ed-quadro' + (kind === 'video' ? ' poster' : '') }, capaImg, capaVazia),
        el('button', { class: 'btn', type: 'button', text: 'Imagem do computador…', onclick: async () => {
          const p = await pickFile([{ name: 'Imagens', extensions: ['jpg', 'jpeg', 'png'] }]).catch(() => null);
          if (p) { capa = p; mostrarCapa(p, true); }
        } }),
        kind === 'audio'
          ? el('button', { class: 'btn', type: 'button', text: 'Buscar capa na internet', title: 'Consulta MusicBrainz e Cover Art Archive (serviços abertos), só agora', onclick: buscarCapa })
          : el('button', { class: 'btn', type: 'button', text: 'Buscar dados na internet', title: 'Consulta o Wikidata (aberto), só agora', onclick: buscarFilme })),
      el('div', { class: 'tl-ed-dir' }, form, online)),
    el('p', { class: 'tl-ed-nota muted', text: `Gravação nos arquivos: ${tipos.map((t) => onde[t]).join('; ')}.${lote ? ' Em lote, só os campos que você alterar mudam.' : ''}` }),
    el('div', { class: 'tl-ed-acoes' },
      el('button', { class: 'btn', type: 'button', text: 'Cancelar', onclick: fechar }),
      el('button', { class: 'btn', type: 'button', text: 'Salvar na biblioteca', onclick: () => salvar(false) }),
      el('button', { class: 'btn primary', type: 'button', text: 'Gravar nos arquivos…', onclick: () => salvar(true) })));
  const fundo = el('div', { class: 'tl-ed-fundo', onclick: (e) => { if (e.target === fundo) fechar(); } }, caixa);
  overlayHooks.push();
  document.body.append(fundo);
  document.addEventListener('keydown', esc, true);
  (Object.values(inputs)[0] || caixa).focus();
}
