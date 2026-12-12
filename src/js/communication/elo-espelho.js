// Elo › Espelho (decisão #196): o Android dentro do Excalibur pela Depuração USB, por cabo ou Wi‑Fi — tela ao vivo
// com toque, arrasto, rodinha e teclado; pastas e arquivos do armazenamento interno; apps instalados. O iPhone não
// permite isso a outros apps: para ele, o botão abre o Espelhamento do iPhone do próprio macOS.
// Os quadros só são pedidos com a aba Tela à vista e a janela visível (um pedido por vez, sem timer solto).
import { invoke, pickFile } from '../api.js';
import { el, clear, toast, errMsg } from '../util.js';
import { paraCelular, gesto, rolagem, teclaDoMac, migalhas, tamanho, filtrarApps } from './elo-espelho-core.js';
import { iniciais } from './elo-core.js';

const SV = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const IC = {
  voltar: SV('<path d="M15 6l-6 6 6 6"/>'),
  b_voltar: SV('<path d="M16 5L7 12l9 7z"/>'),
  b_inicio: SV('<circle cx="12" cy="12" r="6.5"/>'),
  b_recentes: SV('<rect x="6" y="6" width="12" height="12" rx="2"/>'),
  vol_mais: SV('<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M16 9v6M13 12h6"/>'),
  vol_menos: SV('<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M14 12h6"/>'),
  energia: SV('<path d="M12 3.5v8"/><path d="M7 6.5a7 7 0 1 0 10 0"/>'),
  pasta: SV('<path d="M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h4.2l2 2.2H19a1.5 1.5 0 0 1 1.5 1.5v8.8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z"/>'),
  arquivo: SV('<path d="M7 3.5h7l4 4v13H7z"/><path d="M14 3.5v4h4"/>'),
  baixar: SV('<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>'),
  enviar: SV('<path d="M12 20V9M7.5 13.5 12 9l4.5 4.5M5 4.5h14"/>'),
  janela: SV('<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M3.5 9h17"/>'),
};
const ico = (k) => { const s = el('span', { class: 'elo-ic', 'aria-hidden': 'true' }); s.innerHTML = IC[k]; return s; }; // SVG estático acima
const botaoIc = (k, rotulo, onclick, cls = 'elo-b') => { const b = el('button', { class: cls, 'aria-label': rotulo, title: rotulo, onclick }); b.append(ico(k)); return b; };

export function montarEspelho(box, { voltar }) {
  const S = { estado: null, serie: null, aba: 'tela', caminho: '/sdcard', itens: null, apps: null, busca: '', sistema: false, ocupado: false, erro: '' };
  let vivo = true, pedindo = false, espera = 0, url = '', nat = { w: 0, h: 0 }, buffer = '', tBuffer = 0, rodaAcum = 0, tRoda = 0;
  const img = el('img', { class: 'elo-tela-img', alt: 'Tela do celular', draggable: 'false' });

  const avisar = (e) => toast(errMsg(e), true, { app: 'elo' });

  // Pareamento sem fio por QR (decisão #214): o mesmo QR do Android Studio. Os nós ficam fora do render para o código
  // continuar na tela se ela for redesenhada enquanto espera; o relógio pertence a esta tela e para em pararQr().
  const qrCaixa = el('div', { class: 'elo-qr-caixa', hidden: true });
  const qrSitu = el('p', { class: 'muted', role: 'status', 'aria-live': 'polite' });
  const qrBotao = el('button', { class: 'btn primary', text: 'Mostrar código QR', onclick: () => iniciarQr() });
  let qr = null, tQr = 0;
  async function pararQr(cancelar = true) {
    clearInterval(tQr); tQr = 0;
    const tinha = qr; qr = null;
    if (tinha && cancelar) await invoke('elo_android_qr_cancelar').catch(() => {});
  }
  async function iniciarQr() {
    await pararQr();
    let meu;
    try { const r = await invoke('elo_android_qr'); meu = qr = { ...r, ate: Date.now() + r.segundos * 1000 }; } catch (e) { avisar(e); return; }
    const q = el('div', { class: 'elo-qr', role: 'img', 'aria-label': 'Código QR de pareamento sem fio' });
    q.innerHTML = meu.svg; // SVG gerado no Rust a partir do QR (só <rect>/<path>); a senha não vai em texto
    clear(qrCaixa); qrCaixa.append(q); qrCaixa.hidden = false; qrBotao.textContent = 'Gerar outro código';
    const pintar = () => {
      const s = Math.max(0, Math.round((meu.ate - Date.now()) / 1000));
      qrSitu.textContent = s ? `Esperando o celular ler o código… ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'O código expirou.';
      if (!s) { q.classList.add('expirado'); clearInterval(tQr); }
    };
    pintar(); tQr = setInterval(pintar, 1000);
    try {
      const end = await invoke('elo_android_qr_aguardar');
      if (qr !== meu) return;
      await pararQr(false); qrCaixa.hidden = true; qrSitu.textContent = '';
      toast(`Conectado sem fio (${end}).`, false, { app: 'elo' }); carregar();
    } catch (e) {
      if (qr !== meu) return;
      await pararQr(false); q.classList.add('expirado'); qrSitu.textContent = errMsg(e);
    }
  }

  // Arquivos soltos do Finder na aba Arquivos vão para a pasta aberta no celular (decisão #214).
  async function soltar(arqs) {
    const pasta = S.caminho, serie = S.serie;
    let ok = 0;
    for (const f of arqs) {
      if (f.size > 500 * 1024 * 1024) { avisar(`${f.name}: grande demais para arrastar (limite de 500 MB); use “Enviar do Mac para cá”.`); continue; }
      let b;
      try { b = new Uint8Array(await f.arrayBuffer()); } catch { avisar(`${f.name}: pastas não podem ser arrastadas; arraste os arquivos de dentro dela.`); continue; }
      try {
        toast(`Enviando ${f.name}…`, false, { app: 'elo' });
        await invoke('elo_android_soltar', b, { headers: { serie: encodeURIComponent(serie), pasta: encodeURIComponent(pasta), nome: encodeURIComponent(f.name) } });
        ok++;
      } catch (e) { avisar(e); }
    }
    if (ok) { toast(ok === 1 ? 'Arquivo enviado ao celular.' : `${ok} arquivos enviados ao celular.`, false, { app: 'elo' }); if (S.caminho === pasta && S.serie === serie) abrirPasta(pasta); }
  }
  const visivel = () => vivo && S.aba === 'tela' && S.serie && !document.hidden && img.isConnected;

  async function quadro() {
    if (pedindo || !visivel()) return;
    pedindo = true;
    try {
      const b = await invoke('elo_android_tela', { serie: S.serie });
      const novo = URL.createObjectURL(new Blob([b], { type: 'image/png' }));
      img.src = novo;
      await img.decode().catch(() => {});
      if (url) URL.revokeObjectURL(url);
      url = novo; nat = { w: img.naturalWidth, h: img.naturalHeight };
      if (S.erro) { S.erro = ''; aviso.textContent = ''; }
      pedindo = false;
      requestAnimationFrame(quadro);
    } catch (e) {
      pedindo = false;
      S.erro = errMsg(e); aviso.textContent = S.erro;
      clearTimeout(espera); espera = setTimeout(quadro, 1500); // tenta de novo (ex.: o celular bloqueou)
    }
  }
  const aviso = el('p', { class: 'elo-nota elo-centro', role: 'status', 'aria-live': 'polite' });
  const aoVer = () => { if (!document.hidden) quadro(); };
  document.addEventListener('visibilitychange', aoVer);

  const toque = (g) => {
    const arrasto = g.tipo !== 'toque';
    return invoke('elo_android_toque', { serie: S.serie, x: g.x, y: g.y, x2: arrasto ? g.x2 ?? g.x : null, y2: arrasto ? g.y2 ?? g.y : null, ms: arrasto ? g.ms : null }).catch(avisar);
  };
  const tecla = (t) => invoke('elo_android_tecla', { serie: S.serie, tecla: t }).catch(avisar);
  const soltarTexto = () => { const t = buffer; buffer = ''; if (t) invoke('elo_android_texto', { serie: S.serie, texto: t }).catch(avisar); };

  async function carregar() {
    try { S.estado = await invoke('elo_android_estado'); } catch (e) { avisar(e); S.estado = { adb: false, aparelhos: [] }; }
    const prontos = S.estado.aparelhos.filter((a) => a.estado === 'device');
    if (!prontos.some((a) => a.serie === S.serie)) S.serie = prontos[0]?.serie || null;
    render();
  }

  function render() {
    if (!vivo) return;
    clear(box);
    const cab = el('div', { class: 'elo-esp-cab' }, botaoIc('voltar', 'Voltar ao Elo', () => { parar(); voltar(); }), el('strong', { text: 'Espelho do celular' }));
    box.append(cab);
    const E = S.estado;
    if (!E) { box.append(el('p', { class: 'muted elo-centro', text: 'Procurando o celular…' })); return; }
    if (!E.adb) return telaSemFerramentas();
    if (!S.serie) return telaConectar();
    const ap = E.aparelhos.find((a) => a.serie === S.serie);
    const outros = E.aparelhos.filter((a) => a.estado === 'device');
    cab.append(outros.length > 1
      ? el('select', { class: 'elo-esp-sel', 'aria-label': 'Celular', onchange: (e) => { S.serie = e.target.value; S.itens = S.apps = null; render(); } },
        ...outros.map((a) => el('option', { value: a.serie, text: a.modelo || a.serie, selected: a.serie === S.serie })))
      : el('span', { class: 'muted', text: `${ap?.modelo || 'Android'} · ${ap?.wifi ? 'Wi‑Fi' : 'cabo'}` }));
    if (E.fluido) cab.append(el('button', { class: 'btn', title: 'Abre a tela numa janela própria, a 60 quadros por segundo e com som', onclick: () => invoke('elo_android_fluido', { serie: S.serie }).catch(avisar) }, ico('janela'), 'Janela fluida'));
    const abas = [['tela', 'Tela'], ['arquivos', 'Arquivos'], ['apps', 'Apps']];
    box.append(el('div', { class: 'elo-abas', role: 'tablist' }, ...abas.map(([id, t]) => el('button', {
      class: 'elo-aba' + (S.aba === id ? ' on' : ''), role: 'tab', 'aria-selected': String(S.aba === id),
      onclick: () => { S.aba = id; render(); } }, t))));
    const sec = el('section', { class: 'elo-sec elo-esp', role: 'tabpanel' });
    box.append(sec);
    if (S.aba === 'tela') telaAoVivo(sec);
    else if (S.aba === 'arquivos') telaArquivos(sec);
    else telaApps(sec);
  }

  function telaAoVivo(sec) {
    const moldura = el('div', { class: 'elo-tela', tabindex: '0', 'aria-label': 'Tela do celular: clique para tocar, arraste para deslizar, digite para escrever, Esc volta' });
    moldura.append(img);
    let ini = null;
    moldura.addEventListener('pointerdown', (e) => {
      const p = paraCelular(e.clientX, e.clientY, img.getBoundingClientRect(), nat);
      if (!p) return;
      ini = { p, t: performance.now() }; moldura.setPointerCapture(e.pointerId); moldura.focus(); e.preventDefault();
    });
    moldura.addEventListener('pointerup', (e) => {
      if (!ini) return;
      const r = img.getBoundingClientRect();
      const fim = paraCelular(Math.min(Math.max(e.clientX, r.left), r.right), Math.min(Math.max(e.clientY, r.top), r.bottom), r, nat) || ini.p;
      toque(gesto(ini.p, fim, performance.now() - ini.t, Math.max(4, (8 * nat.w) / (r.width || 1)))); ini = null;
    });
    moldura.addEventListener('pointercancel', () => { ini = null; });
    moldura.addEventListener('wheel', (e) => {
      e.preventDefault(); rodaAcum += e.deltaY;
      clearTimeout(tRoda); tRoda = setTimeout(() => { const d = rodaAcum; rodaAcum = 0; if (nat.w) toque({ tipo: 'arrasto', ...rolagem(d, nat) }); }, 120);
    }, { passive: false });
    moldura.addEventListener('keydown', (e) => {
      const k = teclaDoMac(e);
      if (!k) return;
      e.preventDefault(); e.stopPropagation();
      if (k.texto) { buffer += k.texto; clearTimeout(tBuffer); tBuffer = setTimeout(soltarTexto, 160); return; }
      soltarTexto(); tecla(k.tecla);
    });
    const nav = el('div', { class: 'elo-nav', role: 'toolbar', 'aria-label': 'Botões do celular' },
      botaoIc('vol_menos', 'Diminuir volume', () => tecla('volume-')), botaoIc('vol_mais', 'Aumentar volume', () => tecla('volume+')),
      el('span', { class: 'elo-nav-meio' }, botaoIc('b_voltar', 'Voltar', () => tecla('voltar')), botaoIc('b_inicio', 'Início', () => tecla('inicio')), botaoIc('b_recentes', 'Apps recentes', () => tecla('recentes'))),
      botaoIc('energia', 'Botão liga/desliga (apaga ou acende a tela)', () => tecla('energia')));
    sec.append(moldura, aviso, nav,
      el('p', { class: 'elo-nota elo-centro', text: 'Clique para tocar, arraste para deslizar, use a rodinha para rolar e digite com a tela selecionada (Esc volta). Pelo cabo a imagem atualiza algumas vezes por segundo.' }));
    requestAnimationFrame(quadro);
  }

  async function abrirPasta(c) {
    S.caminho = c; S.itens = null; S.ocupado = true; render();
    try { S.itens = await invoke('elo_android_pasta', { serie: S.serie, caminho: c }); } catch (e) { avisar(e); S.itens = []; }
    S.ocupado = false; render();
  }

  function telaArquivos(sec) {
    if (!S.itens) { if (!S.ocupado) abrirPasta(S.caminho); sec.append(el('p', { class: 'muted elo-centro', text: 'Lendo a pasta…' })); return; }
    const trilha = el('nav', { class: 'elo-trilha', 'aria-label': 'Pasta atual' });
    migalhas(S.caminho).forEach((m, i, v) => {
      if (i) trilha.append(el('span', { class: 'muted', text: '›', 'aria-hidden': 'true' }));
      trilha.append(i === v.length - 1 ? el('strong', { text: m.nome }) : el('button', { class: 'elo-link', text: m.nome, onclick: () => abrirPasta(m.caminho) }));
    });
    const enviar = el('button', { class: 'btn', onclick: async () => {
      const f = await pickFile(); if (!f) return;
      try { await invoke('elo_android_enviar', { serie: S.serie, arquivo: f, pasta: S.caminho }); toast('Arquivo enviado ao celular.', false, { app: 'elo' }); abrirPasta(S.caminho); } catch (e) { avisar(e); }
    } }, ico('enviar'), 'Enviar do Mac para cá');
    sec.append(el('div', { class: 'elo-arq-barra' }, trilha, enviar));
    sec.classList.add('elo-soltavel');
    sec.addEventListener('dragover', (e) => { if (![...e.dataTransfer.types].includes('Files')) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; sec.classList.add('soltando'); });
    sec.addEventListener('dragleave', (e) => { if (!sec.contains(e.relatedTarget)) sec.classList.remove('soltando'); });
    sec.addEventListener('drop', (e) => {
      sec.classList.remove('soltando');
      if (!e.dataTransfer.files.length) return;
      e.preventDefault(); e.stopPropagation(); soltar([...e.dataTransfer.files]);
    });
    if (!S.itens.length) { sec.append(el('p', { class: 'muted elo-centro', text: 'Pasta vazia. Arraste arquivos do Finder para cá.' })); return; }
    const ul = el('ul', { class: 'elo-lista elo-arqs' });
    for (const it of S.itens) {
      const c = `${S.caminho}/${it.nome}`;
      const info = it.pasta ? 'Pasta' : `${tamanho(it.tamanho)} · ${new Date(it.data * 1000).toLocaleDateString('pt-BR')}`;
      const li = el('li', { class: 'elo-arq' },
        el('button', { class: 'elo-arq-nome', disabled: !it.pasta, onclick: () => it.pasta && abrirPasta(c) }, ico(it.pasta ? 'pasta' : 'arquivo'),
          el('span', { class: 'elo-conv-t' }, el('strong', { text: it.nome }), el('span', { class: 'muted', text: info }))));
      if (!it.pasta) li.append(botaoIc('baixar', `Baixar ${it.nome} para o Mac`, async () => {
        try { toast('Baixando…', false, { app: 'elo' }); const d = await invoke('elo_android_baixar', { serie: S.serie, caminho: c }); toast(`Salvo em Transferências › Elo › ${d.split('/').pop()}`, false, { app: 'elo' }); } catch (e) { avisar(e); }
      }));
      ul.append(li);
    }
    sec.append(ul, el('p', { class: 'elo-nota elo-centro', text: 'Arraste arquivos do Finder para esta lista para mandá-los a esta pasta do celular.' }));
  }

  function telaApps(sec) {
    if (!S.apps) {
      sec.append(el('p', { class: 'muted elo-centro', text: 'Lendo os apps instalados…' }));
      invoke('elo_android_apps', { serie: S.serie }).then((v) => { S.apps = v; }, (e) => { avisar(e); S.apps = []; }).then(render);
      return;
    }
    const lista = el('div', { class: 'elo-apps', role: 'list' });
    const pintar = () => {
      clear(lista);
      const v = filtrarApps(S.apps, S.busca, S.sistema);
      if (!v.length) lista.append(el('p', { class: 'muted elo-centro', text: 'Nenhum app encontrado.' }));
      for (const a of v) lista.append(el('button', { class: 'elo-app-b', role: 'listitem', title: a.pacote, onclick: async () => {
        try { await invoke('elo_android_abrir', { serie: S.serie, pacote: a.pacote }); S.aba = 'tela'; render(); } catch (e) { avisar(e); }
      } }, el('span', { class: 'elo-ini g', text: iniciais(a.nome) }), el('span', { text: a.nome })));
    };
    const busca = el('input', { type: 'search', class: 'elo-busca', placeholder: 'Buscar app', 'aria-label': 'Buscar app', value: S.busca, oninput: (e) => { S.busca = e.target.value; pintar(); } });
    const sis = el('label', { class: 'elo-chk' }, el('input', { type: 'checkbox', checked: S.sistema, onchange: (e) => { S.sistema = e.target.checked; pintar(); } }), 'Apps do sistema');
    sec.append(el('div', { class: 'elo-arq-barra' }, busca, sis), lista,
      el('p', { class: 'elo-nota elo-centro', text: 'Clique num app para abri-lo no celular; a tela aparece na aba Tela. Os nomes vêm do pacote (o Android não entrega o nome exibido pelo cabo).' }));
    pintar();
  }

  function telaSemFerramentas() {
    const E = S.estado;
    const instalar = async (b) => {
      b.disabled = true; b.textContent = 'Instalando… (pode levar alguns minutos)';
      try { await invoke('elo_android_instalar', { fluido: false }); toast('Ferramentas do Android instaladas.', false, { app: 'elo' }); carregar(); } catch (e) { avisar(e); b.disabled = false; b.textContent = 'Tentar de novo'; }
    };
    box.append(el('div', { class: 'elo-sec elo-esp-guia' },
      el('h2', { text: 'Espelhe o Android no Excalibur' }),
      el('p', { class: 'muted', text: 'Para ver a tela, tocar, abrir apps e mexer nos arquivos do celular, o Mac precisa das ferramentas oficiais do Android (gratuitas, do Google).' }),
      E.brew ? el('button', { class: 'btn primary', text: 'Instalar ferramentas do Android', onclick: (e) => instalar(e.currentTarget) })
        : el('p', { class: 'elo-nota', text: 'Instale o Homebrew (brew.sh) e volte aqui, ou baixe as “SDK Platform‑Tools” no site de desenvolvedores do Android.' }),
      blocoIphone()));
  }

  function telaConectar() {
    const E = S.estado;
    const pend = E.aparelhos.filter((a) => a.estado !== 'device');
    const end = el('input', { class: 'elo-busca', placeholder: '192.168.0.10:37000', 'aria-label': 'Endereço IP e porta' });
    const cod = el('input', { class: 'elo-busca', placeholder: 'código (6 dígitos)', inputmode: 'numeric', maxlength: '6', 'aria-label': 'Código de pareamento' });
    const ir = async () => {
      try {
        if (cod.value.trim()) await invoke('elo_android_parear', { endereco: end.value.trim(), codigo: cod.value.trim() });
        else await invoke('elo_android_conectar', { endereco: end.value.trim() });
        toast('Conectado.', false, { app: 'elo' }); carregar();
      } catch (e) { avisar(e); }
    };
    box.append(el('div', { class: 'elo-sec elo-esp-guia' },
      el('h2', { text: 'Conecte o celular Android' }),
      pend.length ? el('p', { class: 'elo-alerta', role: 'status', text: pend[0].estado === 'unauthorized' ? 'Celular encontrado: desbloqueie-o e toque em “Permitir” no aviso de depuração USB.' : `Celular encontrado, mas ${pend[0].estado}. Desconecte e conecte de novo.` }) : null,
      el('h3', { text: 'Pelo cabo' }),
      el('ol', { class: 'elo-passos' }, ...['No celular: Configurações › Sobre o telefone › toque 7 vezes em “Número da versão”', 'Volte e abra Opções do desenvolvedor › ative “Depuração USB”', 'Ligue o cabo e toque em “Permitir” no aviso do celular'].map((t) => el('li', { text: t }))),
      el('h3', { text: 'Pelo Wi‑Fi com código QR (Android 11 ou mais novo)' }),
      el('ol', { class: 'elo-passos' }, ...['Celular e Mac no mesmo Wi‑Fi', 'No celular: Opções do desenvolvedor › Depuração por Wi‑Fi › ative e toque em “Parear dispositivo com código QR”', 'Aponte o celular para o código abaixo: o Elo pareia e conecta sozinho'].map((t) => el('li', { text: t }))),
      qrBotao, qrCaixa, qrSitu,
      el('h3', { text: 'Pelo Wi‑Fi com endereço e código' }),
      el('p', { class: 'muted', text: 'Em Depuração por Wi‑Fi: na primeira vez, toque em “Parear com código” e digite aqui o endereço e o código; nas outras, só o endereço da tela principal.' }),
      el('div', { class: 'elo-arq-barra' }, end, cod, el('button', { class: 'btn primary', text: 'Conectar', onclick: ir })),
      el('div', { class: 'elo-linha' }, el('button', { class: 'btn', text: 'Procurar de novo', onclick: () => carregar() })),
      blocoIphone()));
  }

  function blocoIphone() {
    if (!S.estado?.iphone) return el('p', { class: 'elo-nota', text: 'iPhone: a Apple não deixa outros apps espelharem nem controlarem o iPhone.' });
    return el('div', { class: 'elo-iphone' },
      el('p', { class: 'elo-nota', text: 'iPhone: a Apple não deixa outros apps espelharem nem controlarem o iPhone; o macOS tem o próprio Espelhamento do iPhone.' }),
      el('button', { class: 'btn', text: 'Abrir o Espelhamento do iPhone', onclick: () => invoke('elo_iphone_espelho').catch(avisar) }));
  }

  function parar() {
    pararQr();
    vivo = false; clearTimeout(espera); clearTimeout(tBuffer); clearTimeout(tRoda);
    document.removeEventListener('visibilitychange', aoVer);
    if (url) URL.revokeObjectURL(url);
  }

  render();
  carregar();
  return { parar };
}
