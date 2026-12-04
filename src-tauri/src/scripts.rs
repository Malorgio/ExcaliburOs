//! Scripts injetados nos WebViews das abas (initialization scripts).

use crate::adblock;

/// Anti-rastreio: limpa a URL, bloqueia requisições a hosts de rastreio,
/// desliga autoplay e nega permissões de câmera/microfone por padrão.
pub fn privacy_script(token: &str) -> String {
    let hosts = [
        "doubleclick.net", "googlesyndication.com", "google-analytics.com",
        "googletagmanager.com", "facebook.net", "hotjar.com", "mixpanel.com",
        "criteo.com", "taboola.com", "outbrain.com", "scorecardresearch.com",
        "adnxs.com", "amazon-adsystem.com", "clarity.ms", "segment.io",
    ];
    let hosts_json = serde_json::to_string(&hosts).unwrap_or_else(|_| "[]".into());
    let _ = adblock::is_blocked_host; // lista nativa completa vive em adblock.rs
    let token_json = serde_json::to_string(token).unwrap_or_else(|_| "\"\"".into());
    format!(
        r#"(function() {{
  if (window.__excaliburPrivacy) return; window.__excaliburPrivacy = true;
  var BLOCKED = {hosts_json};
  var TOKEN = {token_json};
  // informa ao app se há mídia tocando (impede hibernação da aba)
  var lastPlaying = false;
  function reportMedia() {{
    var p = Array.from(document.querySelectorAll('video,audio')).some(function(m) {{ return !m.paused && !m.ended; }});
    if (p !== lastPlaying) {{ lastPlaying = p;
      try {{ location.href = 'excalibur-bridge://media/' + TOKEN + '#' + (p ? '1' : '0'); }} catch (e) {{}} }}
  }}
  ['play', 'pause', 'ended'].forEach(function(ev) {{ document.addEventListener(ev, function() {{ setTimeout(reportMedia, 50); }}, true); }});
  var PARAMS = /^(utm_.*|fbclid|gclid|gclsrc|dclid|msclkid|yclid|twclid|igshid|mc_cid|mc_eid|_hsenc|_hsmi|mkt_tok)$/i;
  function blocked(u) {{
    try {{ var h = new URL(u, location.href).hostname;
      return BLOCKED.some(function(b) {{ return h === b || h.endsWith('.' + b); }});
    }} catch (e) {{ return false; }}
  }}
  function clean(u) {{
    try {{ var x = new URL(u, location.href), ch = false;
      Array.from(x.searchParams.keys()).forEach(function(k) {{
        if (PARAMS.test(k)) {{ x.searchParams.delete(k); ch = true; }} }});
      return ch ? x.toString() : u;
    }} catch (e) {{ return u; }}
  }}
  // URL atual sem parâmetros de rastreio
  var cur = clean(location.href);
  if (cur !== location.href) {{ try {{ history.replaceState(null, '', cur); }} catch (e) {{}} }}
  // fetch / XHR / beacon
  var _fetch = window.fetch;
  if (_fetch) window.fetch = function(i, o) {{
    var u = typeof i === 'string' ? i : (i && i.url);
    if (u && blocked(u)) return Promise.reject(new TypeError('blocked'));
    return _fetch.apply(this, arguments);
  }};
  var _open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(m, u) {{
    if (blocked(u)) {{ this.send = function() {{}}; }}
    return _open.apply(this, arguments);
  }};
  if (navigator.sendBeacon) {{
    var _sb = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function(u, d) {{ return blocked(u) ? true : _sb(u, d); }};
  }}
  // Remove nós de rastreio, desliga autoplay e limpa links
  function sweep(root) {{
    root.querySelectorAll('script[src],img[src],iframe[src],link[href]').forEach(function(n) {{
      var u = n.src || n.href; if (u && blocked(u)) n.remove();
    }});
    root.querySelectorAll('video[autoplay]').forEach(function(v) {{
      v.removeAttribute('autoplay'); v.autoplay = false; try {{ v.pause(); }} catch (e) {{}}
    }});
    root.querySelectorAll('a[href]').forEach(function(a) {{
      var c = clean(a.href); if (c !== a.href) a.href = c;
    }});
    // pixels 1x1 (rastreadores de e-mail/web)
    root.querySelectorAll('img').forEach(function(i) {{
      if ((i.width === 1 && i.height === 1) || (i.getAttribute('width') === '1' && i.getAttribute('height') === '1')) i.remove();
    }});
  }}
  new MutationObserver(function(ms) {{
    ms.forEach(function(m) {{ m.addedNodes.forEach(function(n) {{
      if (n.nodeType === 1) {{
        if (n.matches && n.matches('video[autoplay]')) {{ n.removeAttribute('autoplay'); n.autoplay = false; }}
        sweep(n);
      }}
    }}); }});
  }}).observe(document.documentElement, {{ childList: true, subtree: true }});
  document.addEventListener('DOMContentLoaded', function() {{ sweep(document); }});
  document.addEventListener('play', function(e) {{
    var v = e.target; if (v && v.tagName === 'VIDEO' && !v.__userPlayed && !navigator.userActivation.hasBeenActive) v.pause();
  }}, true);
}})();"#
    )
}

/// Botões de baixar e fixar ao passar o mouse numa imagem (imagem.js).
pub fn image_script(token: &str) -> String {
    let t = serde_json::to_string(token).unwrap_or_else(|_| "\"\"".into());
    format!("{}({t}, {});", include_str!("imagem.js").trim_end(), cfg!(feature = "selftest"))
}

/// Modo Limpo: oculta feeds infinitos e aplica leitura escura.
pub fn clean_mode_script() -> &'static str {
    r#"(function() {
  if (window.__excaliburClean) return; window.__excaliburClean = true;
  var h = location.hostname;
  var css = 'html,body{background:#0d0d0d !important;color:#e5e5e5 !important}'
    + 'a{color:#10b981 !important}img,video{filter:brightness(.85)}';
  if (/youtube\.com$/.test(h)) {
    css += 'ytd-browse[page-subtype="home"] #contents,ytd-rich-grid-renderer,'
      + 'ytd-reel-shelf-renderer,ytd-rich-shelf-renderer[is-shorts],'
      + 'a[title="Shorts"],ytd-guide-entry-renderer:has(a[title="Shorts"]),'
      + '#secondary #related,ytd-merch-shelf-renderer,.ytp-endscreen-content,'
      + 'ytd-mini-guide-entry-renderer[aria-label="Shorts"]{display:none !important}';
    if (location.pathname.startsWith('/shorts')) location.replace('https://www.youtube.com/');
  }
  if (/(facebook|instagram|twitter|x|tiktok|linkedin|reddit)\.com$/.test(h)) {
    css += '[role="feed"],[data-pagelet*="Feed"],main section > div > div[style*="transform"],'
      + 'article,div[data-testid="primaryColumn"] section,shreddit-feed,.feed-shared-update-v2'
      + '{display:none !important}';
  }
  var s = document.createElement('style'); s.id = '__excalibur_clean'; s.textContent = css;
  (document.head || document.documentElement).appendChild(s);
})();"#
}

pub const CLEAN_MODE_OFF: &str = r#"(function(){var s=document.getElementById('__excalibur_clean');if(s)s.remove();window.__excaliburClean=false;})();"#;

/// Dark mode inteligente para PDFs/páginas: inverte mantendo imagens naturais.
pub const DARK_READER: &str = r#"(function(){
  var id='__excalibur_dark'; if(document.getElementById(id)) return;
  var s=document.createElement('style'); s.id=id;
  s.textContent='html{filter:invert(1) hue-rotate(180deg)}img,video,canvas,picture{filter:invert(1) hue-rotate(180deg)}';
  document.documentElement.appendChild(s);
})();"#;

