// Elo no navegador do celular (decisão #123): a câmera lê o QR do Excalibur e abre esta página, servida pelo próprio
// computador na rede local. Sem instalar nada. O segredo do QR vem depois do "#" (o navegador não o manda ao servidor);
// depois de pareado, guarda só o id e o token deste celular para reconectar.
'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const GUARDA = 'elo-aparelho';
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const nome = /iPad/.test(navigator.userAgent) ? 'iPad' : ios ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android' : 'Celular';
  const MOTIVOS = {
    expirada: 'O código expirou. No Excalibur, toque em “Gerar novo código” e escaneie de novo.',
    'ja-usada': 'Este código já foi usado. Gere um novo no Excalibur e escaneie de novo.',
    tentativas: 'Tentativas demais com este código. Gere um novo no Excalibur.',
    invalido: 'O código não confere. Gere um novo no Excalibur e escaneie de novo.',
    'sem-sessao': 'Não há pareamento aberto no Excalibur. Abra o Elo lá, toque em “Parear celular” e escaneie o código.',
    token: 'Este celular foi desvinculado no Excalibur. Para usar de novo, escaneie um código novo.',
  };

  let ws = null, pareado = false, espera = 0, tentativa = 0, bateria = null;
  let aparelho = null;
  try { aparelho = JSON.parse(localStorage.getItem(GUARDA) || 'null'); } catch { aparelho = null; }

  // o segredo sai da barra de endereço (e do histórico) logo ao abrir
  const h = new URLSearchParams(location.hash.slice(1));
  let convite = h.get('s') && h.get('k') ? { sid: h.get('s'), secret: h.get('k') } : null;
  if (location.hash) history.replaceState(null, '', location.pathname);

  function situacao(texto, ok = false) { $('situacao').textContent = texto; $('situacao').classList.toggle('ok', ok); }
  function aviso(texto, erro = false) {
    $('aviso').hidden = !texto; $('aviso').classList.toggle('erro', erro); $('aviso-texto').textContent = texto || '';
  }
  function mostrarConectado(on) { $('conectado').hidden = !on; $('enviar').disabled = !on; }

  function mandar(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
  function mandarBateria() {
    if (!bateria) return;
    mandar({ type: 'status', battery: { level: Math.round(bateria.level * 100), charging: bateria.charging }, link: 'wifi' });
  }

  function conectar() {
    clearTimeout(espera);
    if (ws && ws.readyState <= 1) return;
    if (!convite && !aparelho) {
      situacao('Não pareado');
      aviso('No computador, abra o Elo no Excalibur, toque em “Parear celular” e aponte a câmera deste celular para o código.');
      return;
    }
    situacao('Conectando…');
    ws = new WebSocket(`ws://${location.host}/phone`);
    ws.onopen = () => {
      if (convite) mandar({ type: 'hello', sid: convite.sid, secret: convite.secret, deviceName: nome, platform: ios ? 'ios' : 'android', client: 'web' });
      else mandar({ type: 'resume', deviceId: aparelho.id, token: aparelho.token });
      convite = null; // o código vale uma vez
    };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === 'paired') {
        if (m.token) { aparelho = { id: m.deviceId, token: m.token }; try { localStorage.setItem(GUARDA, JSON.stringify(aparelho)); } catch { /* sem armazenamento: vale só nesta aba */ } }
        pareado = true; tentativa = 0;
        situacao('Conectado ao computador', true); aviso(''); mostrarConectado(true); mandarBateria();
      } else if (m.type === 'error') {
        pareado = false;
        if (m.reason === 'token') { aparelho = null; try { localStorage.removeItem(GUARDA); } catch { /* nada */ } }
        situacao('Não conectado'); aviso(MOTIVOS[m.reason] || 'O computador recusou a conexão.', true); mostrarConectado(false);
      } else if (m.type === 'clipboard' && typeof m.text === 'string') {
        $('recebido-texto').textContent = m.text; $('recebido').hidden = false;
      }
    };
    ws.onclose = () => {
      ws = null;
      mostrarConectado(false);
      if (!aparelho) return; // recusado: a mensagem de erro já está na tela
      situacao('Desconectado. Tentando de novo…');
      // tenta de novo só com a página à vista (o celular fecha a conexão quando a tela apaga)
      if (document.visibilityState === 'visible') espera = setTimeout(conectar, Math.min(30000, 2000 * 2 ** tentativa++));
    };
  }

  $('enviar').addEventListener('click', () => {
    const t = $('texto').value;
    if (!t.trim()) return;
    mandar({ type: 'clipboard', text: t });
    $('texto').value = '';
    situacao('Texto enviado ao computador', true);
    setTimeout(() => { if (pareado && ws) situacao('Conectado ao computador', true); }, 2500);
  });
  $('copiar').addEventListener('click', async () => {
    const t = $('recebido-texto').textContent;
    let ok = false;
    try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(t); ok = true; } } catch { ok = false; }
    if (!ok) { // página em http na rede local: a API de área de transferência pode não existir
      const a = document.createElement('textarea'); a.value = t; a.setAttribute('readonly', ''); a.style.position = 'fixed'; a.style.opacity = '0';
      document.body.append(a); a.select(); a.setSelectionRange(0, t.length);
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      a.remove();
    }
    $('copiar').textContent = ok ? 'Copiado' : 'Selecione o texto e copie';
    setTimeout(() => { $('copiar').textContent = 'Copiar'; }, 2000);
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !ws) { tentativa = 0; conectar(); } });

  if (navigator.getBattery) {
    navigator.getBattery().then((b) => {
      bateria = b;
      const mostrar = () => { $('bateria').textContent = `Bateria: ${Math.round(b.level * 100)}%${b.charging ? ' (carregando)' : ''}, enviada ao computador.`; mandarBateria(); };
      b.addEventListener('levelchange', mostrar); b.addEventListener('chargingchange', mostrar); mostrar();
    }).catch(() => { $('bateria').textContent = 'Bateria: este navegador não informa.'; });
  } else $('bateria').textContent = 'Bateria: este navegador não informa (o Safari do iPhone não dá esse dado a sites).';

  // Android com convite: oferece o app antes de gastar o código (vale uma vez). O link leva o convite só para o pacote
  // do Elo (package=…); se o app não estiver instalado, o Chrome abre o download do APK servido por este computador.
  function oferecerApp() {
    const apk = `http://${location.host}/elo.apk`;
    const q = `h=${encodeURIComponent(location.host)}&s=${encodeURIComponent(convite.sid)}&k=${encodeURIComponent(convite.secret)}`;
    $('abrir-app').href = `intent://parear?${q}#Intent;scheme=excalibur-elo;package=org.excalibur.elo;S.browser_fallback_url=${encodeURIComponent(apk)};end`;
    $('escolha').hidden = false;
    situacao('Escolha como continuar');
    fetch('/elo.apk', { method: 'HEAD' }).then((r) => { if (r.ok) { $('baixar-app').hidden = false; $('baixar-ajuda').hidden = false; } }).catch(() => {});
    $('abrir-app').addEventListener('click', () => { convite = null; situacao('Abrindo o app Elo…'); });
    $('no-navegador').addEventListener('click', () => { $('escolha').hidden = true; conectar(); });
  }

  mostrarConectado(false);
  if (convite && nome === 'Android') oferecerApp();
  else conectar();
})();
