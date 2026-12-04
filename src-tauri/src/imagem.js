// Avalon: botões discretos (baixar / fixar no Mosaico) ao passar o mouse numa imagem da página.
// Injetado em toda aba (scripts.rs). Sem innerHTML nem <style>: funciona com a CSP e os Trusted Types dos sites.
// A página não fica sabendo das coleções: a lista abre num menu nativo, do lado do app (mosaico.rs).
(function (TOKEN, TESTE) {
  if (window.top !== window || window.__excImagem) return;
  window.__excImagem = true;
  var MIN_W = 120, MIN_H = 90, host = null, atual = null;

  function botao(nome, traco, acao) {
    var b = document.createElement('button');
    b.type = 'button'; b.title = nome; b.setAttribute('aria-label', nome); b.tabIndex = -1;
    b.style.cssText = 'all:unset;box-sizing:border-box;width:28px;height:28px;display:grid;place-items:center;border-radius:8px;cursor:pointer;color:#fff;background:rgba(20,21,24,.62);transition:background .12s';
    b.onmouseenter = function () { b.style.background = 'rgba(20,21,24,.9)'; };
    b.onmouseleave = function () { b.style.background = 'rgba(20,21,24,.62)'; };
    var ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
    s.setAttribute('viewBox', '0 0 24 24'); p.setAttribute('d', traco);
    s.style.cssText = 'width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;pointer-events:none';
    s.appendChild(p); b.appendChild(s);
    b.onclick = function (e) { e.preventDefault(); e.stopPropagation(); if ((e.isTrusted || TESTE) && atual) enviar(acao, atual); };
    return b;
  }

  function criar() {
    host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;display:none';
    var raiz = host.attachShadow({ mode: TESTE ? 'open' : 'closed' }), linha = document.createElement('div');
    linha.style.cssText = 'display:flex;gap:4px';
    linha.appendChild(botao('Baixar imagem', 'M12 4v11M7 10.5l5 5 5-5M5 19.5h14', 'baixar'));
    linha.appendChild(botao('Fixar no Mosaico', 'M9 4h6l-.8 5.5L17.5 13h-11l3.3-3.5zM12 13v7', 'fixar'));
    raiz.appendChild(linha);
    if (TESTE) window.__excImagemHost = host;
  }

  // imagem blob: só existe dentro da página; vira dados para o app conseguir ler
  function emDados(i) {
    var c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight;
    c.getContext('2d').drawImage(i, 0, 0);
    return c.toDataURL('image/png');
  }

  function enviar(acao, i) {
    var src = i.currentSrc || i.src;
    if (src.slice(0, 5) === 'blob:') { try { src = emDados(i); } catch (e) { /* o app avisa que não deu */ } }
    var d = { acao: acao, src: src, reserva: i.src !== src && /^https?:/.test(i.src) ? i.src : '', page: location.href, title: i.alt || i.title || document.title };
    location.href = 'excalibur-bridge://img/' + TOKEN + '#' + encodeURIComponent(JSON.stringify(d));
  }

  // muitos sites cobrem a imagem com um link ou uma camada transparente: procura embaixo do ponteiro,
  // mas só através de camadas do tamanho da imagem (uma janela por cima da página não conta)
  function achar(x, y, alvo) {
    if (alvo && alvo.tagName === 'IMG') { var a = alvo.getBoundingClientRect(); return a.width >= MIN_W && a.height >= MIN_H ? alvo : null; }
    var pilha = document.elementsFromPoint(x, y), w = 0, h = 0;
    for (var n = 0; n < pilha.length && n < 12; n++) {
      var r = pilha[n].getBoundingClientRect();
      if (pilha[n].tagName === 'IMG') return r.width >= MIN_W && r.height >= MIN_H && w <= r.width * 1.3 && h <= r.height * 1.3 ? pilha[n] : null;
      w = Math.max(w, r.width); h = Math.max(h, r.height);
    }
    return null;
  }

  function esconder() { atual = null; if (host) host.style.display = 'none'; }

  function sobre(e) {
    if (host && e.target === host) return;
    var i = window.__excPick ? null : achar(e.clientX, e.clientY, e.target); // no modo "clique para fixar" os botões saem da frente
    if (!i) return esconder();
    if (i === atual) return;
    if (!host) criar();
    if (!host.isConnected) document.documentElement.appendChild(host);
    var r = i.getBoundingClientRect();
    atual = i;
    host.style.left = Math.max(r.left, 0) + 8 + 'px';
    host.style.top = Math.max(r.top, 0) + 8 + 'px';
    host.style.display = 'block';
  }

  document.addEventListener('mouseover', sobre, { capture: true, passive: true });
  document.addEventListener('scroll', esconder, { capture: true, passive: true });
  document.addEventListener('mouseleave', esconder);
})
