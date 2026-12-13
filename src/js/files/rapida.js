// Visualização rápida (decisões #220 e #247): a barra de espaço mostra o arquivo sem abrir o app, como no Finder. Imagem,
// vídeo, áudio, texto e Markdown saem da própria interface; PDF, do PDFKit, página a página; Word, Excel, PowerPoint, PSD
// e o que mais o macOS souber mostrar, da prévia do sistema (olhar.rs). Nos outros sistemas, o que faltar vira ficha.
import { invoke, arquivoSrc, midiaSrc } from '../api.js';
import { el, errMsg, fmtBytes, usarCss, abrirModal, fecharModal } from '../util.js';
import { renderMarkdown } from '../md.js';
import { fileCategory, fileTypeLabel, iconeGrande } from './icons.js';
import { textoDe } from './arquivos.js';

/** Páginas do PDF em rolagem: só as que estão perto da vista têm imagem; as outras devolvem a memória. */
async function paginas(it, rolo) {
  const info = await invoke('pdf_info', { path: it.path }), no = el('div', { class: 'rq-pdf' });
  const largura = Math.round(820 * Math.min(devicePixelRatio || 1, 2));
  const solta = (f) => { f._vez = (f._vez || 0) + 1; const i = f.firstChild; if (i) { URL.revokeObjectURL(i.src); i.remove(); } };
  const obs = new IntersectionObserver((l) => l.forEach(async ({ target: f, isIntersecting }) => {
    solta(f);
    if (!isIntersecting) return;
    const eu = f._vez;
    try {
      const b = await invoke('pdf_pagina', { path: it.path, pagina: +f.dataset.n, largura });
      if (eu === f._vez && f.isConnected) f.append(el('img', { alt: '', src: URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })) }));
    } catch (e) { if (eu === f._vez) f.setAttribute('title', errMsg(e)); }
  }), { root: rolo, rootMargin: '600px 0px' });
  info.paginas.forEach((p, i) => {
    const d = p.rotacao % 180 !== 0, f = el('div', { class: 'rq-folha', role: 'img', 'aria-label': `Página ${i + 1} de ${info.paginas.length}`, 'data-n': String(i + 1), style: `aspect-ratio:${d ? p.altura : p.largura} / ${d ? p.largura : p.altura}` });
    no.append(f); obs.observe(f);
  });
  return { no, nota: info.paginas.length === 1 ? '1 página' : `${info.paginas.length} páginas`, soltar: () => { obs.disconnect(); no.childNodes.forEach(solta); } };
}

/** A prévia do sistema: uma imagem da primeira página. */
async function doSistema(it) {
  const url = URL.createObjectURL(new Blob([await invoke('olhar_imagem', { path: it.path })], { type: 'image/png' }));
  return { no: el('img', { alt: it.name, src: url }), nota: ['documento', 'planilha', 'apresentacao'].includes(fileCategory(it)) ? 'Começo do arquivo' : '', soltar: () => URL.revokeObjectURL(url) };
}

/** O que mostrar de um arquivo: { no, nota?, soltar? }, ou null quando só cabe a ficha. */
async function conteudo(it, ficha, rolo) {
  const c = fileCategory(it);
  if (it.is_dir) {
    const l = await invoke('fs_list', { path: it.path, showHidden: false });
    return { no: el('div', { class: 'rq-pasta' }, ...(l.length ? l.slice(0, 200).map((x) => el('div', { text: x.name + (x.is_dir ? '/' : '') })) : [el('div', { class: 'muted', text: 'Pasta vazia' })])), nota: l.length === 1 ? '1 item' : `${l.length} itens` };
  }
  if (c === 'imagem') {
    const g = el('img', { alt: it.name }), src = await arquivoSrc(it.path);
    const abriu = await new Promise((r) => { g.onload = () => r(true); g.onerror = () => r(false); g.src = src; });
    return abriu ? { no: g, nota: g.naturalWidth ? `${g.naturalWidth} × ${g.naturalHeight}` : '' } : doSistema(it); // HEIC, TIFF, RAW
  }
  if (c === 'video' || c === 'audio') {
    const r = await invoke('tl_asset', { path: it.path }), m = el(c, { controls: true, autoplay: true, src: midiaSrc(typeof r === 'string' ? r : it.path) });
    m.onerror = () => m.isConnected && m.replaceWith(ficha('Abra no Taliesin para reproduzir.'));
    return { no: m };
  }
  if (c === 'pdf' && await invoke('pdf_visor')) return paginas(it, rolo);
  const t = await textoDe(it, 200000);
  if (t == null) return doSistema(it);
  if (c !== 'markdown' || !t) return { no: el('pre', { text: t.slice(0, 200000) || 'Arquivo vazio' }) };
  const no = el('div', { class: 'rq-md', onclick: (e) => e.preventDefault() }); // só olhar: ligações não navegam daqui
  no.innerHTML = renderMarkdown(t, null, { img: () => null }); // o renderizador escapa o HTML; imagens ficam de fora
  return { no };
}

/**
 * Espaço ou Esc fecha, setas passam pelos itens, Enter abre. `aoPassar(item)` deixa quem chamou mover a seleção junto.
 */
export async function rapida(itens, i = 0, { abrir, aoPassar } = {}) {
  if (!itens.length || document.querySelector('.rq-veu')) return;
  await Promise.all([usarCss('sob-demanda/rapida'), usarCss('sob-demanda/icones-grandes')]);
  const titulo = el('strong', { class: 'rq-nome' }), dado = el('span', { class: 'rq-dado' }), palco = el('div', { class: 'rq-palco', tabindex: '0' });
  let vez = 0, soltar = null;
  const limpar = () => { palco.querySelectorAll('video, audio').forEach((m) => { m.onerror = null; m.pause(); m.removeAttribute('src'); m.load(); }); soltar?.(); soltar = null; palco.replaceChildren(); palco.scrollTop = 0; };
  const fechar = () => { vez++; limpar(); fecharModal(veu); };
  const abrirEste = () => { const it = itens[i]; fechar(); abrir(it); };
  const mostrar = async () => {
    const it = itens[i], eu = ++vez;
    const ficha = (nota) => el('div', { class: 'rq-ficha' }, iconeGrande(it, el), el('span', { text: fileTypeLabel(it) + (it.is_dir ? '' : ` · ${fmtBytes(it.size)}`) }), nota ? el('span', { class: 'muted', text: nota }) : null);
    limpar(); titulo.textContent = it.name; palco.setAttribute('aria-label', it.name);
    const conta = itens.length > 1 ? `${i + 1} de ${itens.length}` : '';
    dado.textContent = conta; palco.append(ficha());
    try {
      const r = await conteudo(it, ficha, palco);
      if (eu !== vez) return r?.soltar?.();
      soltar = r.soltar || null; palco.replaceChildren(r.no); dado.textContent = [r.nota, conta].filter(Boolean).join(' · ');
    } catch (e) { if (eu === vez) palco.replaceChildren(ficha(errMsg(e))); }
  };
  const passar = (d) => { i = (i + d + itens.length) % itens.length; aoPassar?.(itens[i]); mostrar(); };
  const seta = (d, nome, p) => { const b = el('button', { type: 'button', class: 'rq-seta', 'aria-label': nome, title: nome, onclick: () => passar(d) }); b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${p}"/></svg>`; return b; }; // SVG estático
  const veu = el('div', { class: 'veu rq-veu', onclick: (e) => { if (e.target === veu) fechar(); } },
    el('div', { class: 'rq-caixa', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Visualização rápida' },
      el('div', { class: 'rq-barra' }, el('button', { class: 'btn', text: 'Fechar', onclick: fechar }),
        ...(itens.length > 1 ? [el('div', { class: 'rq-setas' }, seta(-1, 'Anterior', 'M14.5 6l-6 6 6 6'), seta(1, 'Próximo', 'M9.5 6l6 6-6 6'))] : []),
        el('div', { class: 'rq-tit' }, titulo, dado), abrir ? el('button', { class: 'btn primary', text: 'Abrir', onclick: abrirEste }) : null), palco));
  veu.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const varios = itens.length > 1, midia = e.target.closest('video, audio'), d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (e.key === ' ' && !midia) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) fechar(); }
    else if (e.key === 'Enter' && abrir && !e.target.closest('button')) { e.preventDefault(); e.stopPropagation(); abrirEste(); }
    else if (d && varios && !midia) { e.preventDefault(); e.stopPropagation(); passar(d); }
  });
  abrirModal(veu, { aoEsc: fechar, foco: palco });
  await mostrar();
}

/** Barra de espaço num item com `data-olhar="<caminho>"` (recentes, anexos, Grafo): os vizinhos do grupo entram nas setas. */
export async function olhar(no, abrir) {
  const grupo = no.closest('[data-olhar-grupo]') || no, nos = new Map([...(grupo === no ? [no] : grupo.querySelectorAll('[data-olhar]'))].slice(0, 100).map((n) => [n.dataset.olhar, n]));
  const itens = (await invoke('fs_itens', { paths: [...nos.keys()] })).filter(Boolean), i = itens.findIndex((x) => x.path === no.dataset.olhar);
  if (i >= 0) await rapida(itens, i, { abrir: (it) => abrir(it.path), aoPassar: (it) => { const n = nos.get(it.path); const v = document.querySelector('.rq-veu'); if (v && n?.isConnected) v._antes = n; } });
}
