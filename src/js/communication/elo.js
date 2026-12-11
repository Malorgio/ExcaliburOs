// Elo — o celular no Excalibur (decisão #58): notificações, mensagens com resposta rápida, chamadas recentes e área de
// transferência do celular, direto pela rede local (sem servidor na internet). Pareamento por QR de uso único.
// Espelho do Android (tela, toque, apps, arquivos) em elo-espelho.js, carregado só quando aberto (decisão #196).
// Porta do projeto Elo (React) para JS puro; o servidor do celular está em src-tauri/src/elo.rs e conversa com esta tela
// por comandos e pelo evento `elo` (sem WebSocket local exposto a sites).
import { invoke, listen } from '../api.js';
import { el, clear, toast, errMsg, confirmBox } from '../util.js';
import { quando, duracao, iniciais, contagem, conversas } from './elo-core.js';

const SV = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const IC = {
  celular: SV('<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.5 18.5h3"/>'),
  sino: SV('<path d="M6.5 9.5a5.5 5.5 0 0 1 11 0c0 3.6.9 5.6 1.9 6.8.3.4 0 .9-.4.9H5c-.5 0-.7-.5-.4-.9 1-1.2 1.9-3.2 1.9-6.8Z"/><path d="M10 20.2a2.2 2.2 0 0 0 4 0"/>'),
  balao: SV('<path d="M4 5.5h16v10H9l-5 4z"/>'),
  fone: SV('<path d="M6 3.5h3l1.5 4.5-2 1.5a11 11 0 0 0 6 6l1.5-2 4.5 1.5v3a2 2 0 0 1-2 2C10.5 20 4 13.5 4 5.5a2 2 0 0 1 2-2z"/>'),
  voltar: SV('<path d="M15 6l-6 6 6 6"/>'),
  enviar: SV('<path d="M4 12l16-8-6 16-2.5-6.5z"/>'),
  copiar: SV('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>'),
  entrada: SV('<path d="M17 7L7 17M7 9v8h8"/>'), saida: SV('<path d="M7 17L17 7M9 7h8v8"/>'), perdida: SV('<path d="M4 8l6 6 4-4 6 6M15 16h5v-5"/>'),
  wifi: SV('<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.8 16a5 5 0 0 1 6.4 0"/><circle cx="12" cy="19" r="1" fill="currentColor"/>'),
};
const ico = (k) => { const s = el('span', { class: 'elo-ic', 'aria-hidden': 'true' }); s.innerHTML = IC[k]; return s; }; // SVG estático acima

let inst = null;

export async function mount(root, ctx) {
  if (!document.getElementById('elo-css')) document.head.append(el('link', { id: 'elo-css', rel: 'stylesheet', href: 'styles/elo.css' }));
  const S = { info: null, estado: null, tela: 'inicio', qr: null, aba: 'notificacoes', lidas: new Set(), conversa: null, area: null };
  let vivo = true, relogio = 0, espelho = null;
  const box = el('div', { class: 'elo' });
  root.append(box);

  async function carregar() {
    try {
      S.info = await invoke('elo_info');
      S.estado = S.info.estado;
      // já pareado: liga o servidor para o celular reconectar (o usuário abriu o Elo; nada roda antes disso)
      if (S.info.pareado && !S.info.ligado) { S.info = await invoke('elo_ligar'); S.estado = S.info.estado; }
      S.tela = S.info.pareado ? 'conectado' : 'inicio';
    } catch (e) { toast(errMsg(e), true, { app: 'elo' }); }
    render();
  }

  const unl = await listen('elo', (e) => {
    if (!vivo) return;
    const ev = e.payload;
    if (ev.tipo === 'estado') { S.estado = ev.estado; if (S.estado.aparelho) S.tela = 'conectado'; }
    else if (ev.tipo === 'pareado') { S.qr = null; S.tela = 'conectado'; toast('Celular pareado.', false, { app: 'elo' }); }
    else if (ev.tipo === 'qr-expirado') { if (S.qr) S.qr.expira = 0; }
    else if (ev.tipo === 'area') { S.area = ev.texto; toast('O celular enviou um texto para a área de transferência.', false, { app: 'elo' }); }
    render();
  });

  async function parear() {
    S.tela = 'pareamento'; S.qr = null; render();
    try { S.qr = await invoke('elo_parear'); } catch (e) { toast(errMsg(e), true, { app: 'elo' }); S.tela = 'inicio'; }
    render();
  }

  function render() {
    if (!vivo) return;
    clearInterval(relogio); relogio = 0;
    espelho?.parar(); espelho = null;
    clear(box);
    if (S.tela === 'espelho') return abrirEspelho();
    if (S.tela === 'pareamento') return telaPareamento();
    if (S.tela === 'conectado' && S.estado) return telaConectado();
    telaInicio();
  }

  async function abrirEspelho() {
    const { montarEspelho } = await import('./elo-espelho.js');
    if (!vivo || S.tela !== 'espelho') return;
    espelho = montarEspelho(box, { voltar: () => { espelho = null; S.tela = S.info?.pareado ? 'conectado' : 'inicio'; render(); } });
  }
  const irEspelho = () => { S.tela = 'espelho'; render(); };

  function telaInicio() {
    const fig = el('div', { class: 'elo-fig', 'aria-hidden': 'true' }); fig.append(ico('celular'));
    box.append(el('div', { class: 'elo-inicio' }, fig,
      el('h1', { text: 'Seu celular no Excalibur' }),
      el('p', { class: 'muted', text: 'Veja notificações, responda mensagens e acompanhe chamadas sem pegar o celular. A conexão é direta, na sua rede local.' }),
      el('div', { class: 'elo-linha' }, el('button', { class: 'btn primary', text: 'Espelhar o Android', onclick: irEspelho }), el('button', { class: 'btn', text: 'Parear pelo navegador', onclick: () => parear() })),
      el('p', { class: 'elo-nota', text: 'Espelhar: a tela do Android aqui, com toque, apps e arquivos, por cabo ou Wi‑Fi (Depuração USB). Pelo navegador: texto nos dois sentidos e bateria, no iPhone ou no Android, sem instalar nada.' })));
  }

  function telaPareamento() {
    const quadro = el('div', { class: 'elo-qr', role: 'img', 'aria-label': 'Código QR de pareamento' });
    const situacao = el('p', { class: 'muted elo-centro', 'aria-live': 'polite' });
    const pintar = () => {
      const exp = S.qr && Date.now() > S.qr.expira;
      quadro.classList.toggle('expirado', !!exp);
      situacao.textContent = !S.qr ? 'Gerando código…' : exp ? 'O código expirou.' : `Expira em ${contagem(S.qr.expira)}`;
      novo.hidden = !exp;
    };
    if (S.qr) quadro.innerHTML = S.qr.svg; // SVG gerado no Rust a partir do QR (só <rect>/<path>, sem texto externo)
    const novo = el('button', { class: 'btn primary elo-novo', text: 'Gerar novo código', hidden: true, onclick: () => parear() });
    box.append(el('div', { class: 'elo-par' },
      el('button', { class: 'elo-b', 'aria-label': 'Voltar', onclick: () => { invoke('elo_cancelar').catch(() => {}); S.tela = 'inicio'; render(); } }, ico('voltar')),
      el('h1', { text: 'Parear seu celular' }),
      el('p', { class: 'muted', text: 'Sem instalar nada: o Elo abre no navegador do celular.' }),
      el('div', { class: 'elo-qr-caixa' }, quadro, novo), situacao,
      el('ol', { class: 'elo-passos' }, ...['Celular e computador na mesma rede Wi‑Fi', 'Aponte a câmera do celular para o código', 'Toque no link que aparecer: o Elo abre no navegador e conecta sozinho'].map((t) => el('li', { text: t }))),
      el('p', { class: 'elo-nota', text: 'O código vale uma vez e por 2 minutos. Nada passa por servidores na internet.' })));
    pintar();
    relogio = setInterval(pintar, 1000);
  }

  function telaConectado() {
    const e = S.estado, ap = e.aparelho || S.info?.pareado;
    const st = e.status;
    const fig = el('div', { class: 'elo-av' }); fig.append(ico('celular'));
    const sub = el('div', { class: 'elo-sub' },
      el('span', { class: 'elo-ponto ' + (e.conectado ? 'on' : ''), text: e.conectado ? 'Conectado' : 'Aguardando o celular…' }),
      e.conectado && st ? el('span', { text: st.link === 'bluetooth' ? 'Bluetooth' : 'Wi‑Fi' }) : null,
      e.conectado && st?.bateria != null ? el('span', { text: `Bateria ${st.bateria}%${st.carregando ? ' (carregando)' : ''}` }) : null,
      e.conectado && st?.sinal != null ? el('span', { text: `Sinal ${st.sinal}/4${st.operadora ? ' · ' + st.operadora : ''}` }) : null);
    const cab = el('header', { class: 'elo-cab' }, fig, el('div', { class: 'elo-cab-t' }, el('strong', { text: ap?.nome || 'Celular' }), sub),
      el('button', { class: 'btn', text: 'Enviar área de transferência', disabled: !e.conectado, onclick: async () => {
        try { const t = await navigator.clipboard.readText(); if (!t) return toast('A área de transferência está vazia.', false, { app: 'elo' }); await invoke('elo_enviar_area', { texto: t }); toast('Enviado ao celular.', false, { app: 'elo' }); } catch (er) { toast(errMsg(er), true, { app: 'elo' }); }
      } }),
      el('button', { class: 'btn', text: 'Espelho', title: 'Tela, apps e arquivos do Android', onclick: irEspelho }),
      el('button', { class: 'btn danger', text: 'Desvincular', onclick: async () => {
        if (!(await confirmBox('Desvincular este celular? Para usar de novo, será preciso parear com um novo código.', { ok: 'Desvincular' }))) return;
        try { await invoke('elo_desvincular'); S.tela = 'inicio'; S.estado = null; S.info = await invoke('elo_info'); render(); } catch (er) { toast(errMsg(er), true, { app: 'elo' }); }
      } }));
    box.append(cab);
    if (S.area != null) {
      box.append(el('div', { class: 'elo-area' }, el('span', { text: 'Texto do celular: ' }), el('code', { text: S.area.slice(0, 200) }),
        el('button', { class: 'btn', text: 'Copiar', onclick: () => navigator.clipboard.writeText(S.area).then(() => { S.area = null; render(); }) }),
        el('button', { class: 'elo-link', text: 'Dispensar', onclick: () => { S.area = null; render(); } })));
    }
    if (ap?.navegador) {
      // pela página no navegador, o celular não entrega notificações, mensagens nem chamadas: não mostra abas vazias
      box.append(el('div', { class: 'elo-sec' }, el('p', { class: 'elo-nota', text: e.conectado
        ? 'Conectado pelo navegador do celular. Mande texto nos dois sentidos (no celular, a página do Elo; aqui, “Enviar área de transferência”); no Android, a bateria aparece acima. Notificações, mensagens e chamadas o celular não entrega a um site.'
        : 'Para reconectar, abra no celular a página do Elo (a mesma do código, ou o atalho na Tela de Início) com celular e computador no mesmo Wi‑Fi.' })));
      return;
    }
    const notifs = e.notificacoes.filter((n) => !S.lidas.has(n.id));
    const perdidas = e.chamadas.filter((c) => c.tipo === 'perdida').length;
    const abas = [['notificacoes', 'Notificações', notifs.length], ['mensagens', 'Mensagens', 0], ['chamadas', 'Chamadas', perdidas]];
    box.append(el('div', { class: 'elo-abas', role: 'tablist' }, ...abas.map(([id, t, n]) =>
      el('button', { class: 'elo-aba' + (S.aba === id ? ' on' : ''), role: 'tab', 'aria-selected': String(S.aba === id), onclick: () => { S.aba = id; S.conversa = null; render(); } },
        t, n ? el('span', { class: 'elo-n', text: String(n) }) : null))));
    const sec = el('section', { class: 'elo-sec', role: 'tabpanel' });
    box.append(sec);
    const vazio = (k, t) => { const v = el('div', { class: 'elo-vazio' }); v.append(ico(k), el('p', { text: t })); return v; };
    if (S.aba === 'notificacoes') {
      if (!notifs.length) sec.append(vazio('sino', e.conectado ? 'Nenhuma notificação nova.' : 'As notificações aparecem aqui quando o celular conectar.'));
      else {
        sec.append(el('div', { class: 'elo-dir' }, el('button', { class: 'elo-link', text: 'Limpar tudo', onclick: () => { notifs.forEach((n) => S.lidas.add(n.id)); render(); } })));
        for (const n of notifs) sec.append(el('article', { class: 'elo-cartao' },
          el('div', { class: 'elo-cartao-cab' }, el('span', { class: 'elo-ini', text: iniciais(n.app) }), el('span', { class: 'elo-app', text: n.app || 'App' }), el('time', { text: quando(n.ts) }),
            el('button', { class: 'elo-b peq', 'aria-label': 'Dispensar', text: '×', onclick: () => { S.lidas.add(n.id); render(); } })),
          el('strong', { text: n.titulo }), el('p', { text: n.corpo })));
      }
    } else if (S.aba === 'mensagens') {
      const cs = conversas(e.mensagens);
      const c = cs.find((x) => x.conversa === S.conversa);
      if (!cs.length) sec.append(vazio('balao', 'Nenhuma mensagem ainda.'));
      else if (!c) {
        const ul = el('ul', { class: 'elo-lista' });
        for (const x of cs) ul.append(el('li', {}, el('button', { class: 'elo-conv', onclick: () => { S.conversa = x.conversa; render(); } },
          el('span', { class: 'elo-ini g', text: iniciais(x.nome) }),
          el('span', { class: 'elo-conv-t' }, el('span', { class: 'elo-conv-l' }, el('strong', { text: x.nome }), el('time', { text: quando(x.ultima.ts) })),
            el('span', { class: 'muted', text: (x.ultima.saida ? 'Você: ' : '') + x.ultima.texto })))));
        sec.append(ul);
      } else {
        const fio = el('div', { class: 'elo-fio' });
        for (const m of c.msgs) fio.append(el('div', { class: 'elo-msg' + (m.saida ? ' saida' : '') }, el('p', { text: m.texto, title: new Date(m.ts).toLocaleString('pt-BR') })));
        const caixa = el('textarea', { rows: '1', maxlength: '2000', placeholder: e.conectado ? 'Resposta rápida…' : 'Celular desconectado', 'aria-label': 'Resposta rápida', disabled: !e.conectado });
        const enviar = async () => {
          const t = caixa.value.trim(); if (!t) return;
          try { await invoke('elo_responder', { conversa: c.conversa, texto: t }); caixa.value = ''; } catch (er) { toast(errMsg(er), true, { app: 'elo' }); }
        };
        caixa.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); enviar(); } });
        const bEnv = el('button', { class: 'btn primary elo-enviar', 'aria-label': 'Enviar', disabled: !e.conectado, onclick: enviar }); bEnv.append(ico('enviar'));
        sec.append(el('div', { class: 'elo-conversa' },
          el('div', { class: 'elo-conv-cab' }, el('button', { class: 'elo-b', 'aria-label': 'Voltar às conversas', onclick: () => { S.conversa = null; render(); } }, ico('voltar')), el('strong', { text: c.nome })),
          fio, el('div', { class: 'elo-resp' }, caixa, bEnv)));
        requestAnimationFrame(() => { fio.scrollTop = fio.scrollHeight; });
      }
    } else {
      if (!e.chamadas.length) sec.append(vazio('fone', 'Nenhuma chamada recente.'));
      const rot = { recebida: 'Recebida', feita: 'Feita', perdida: 'Perdida' };
      const ul = el('ul', { class: 'elo-lista' });
      for (const c of e.chamadas) {
        const cp = el('button', { class: 'elo-b', 'aria-label': `Copiar ${c.numero}`, title: 'Copiar número', onclick: () => navigator.clipboard.writeText(c.numero).then(() => toast('Número copiado.', false, { app: 'elo' })) }); cp.append(ico('copiar'));
        const tipo = el('span', { class: 'elo-ini ' + (c.tipo === 'perdida' ? 'p' : 'g') }); tipo.append(ico(c.tipo === 'perdida' ? 'perdida' : c.tipo === 'recebida' ? 'entrada' : 'saida'));
        ul.append(el('li', { class: 'elo-cham' + (c.tipo === 'perdida' ? ' perdida' : '') }, tipo,
          el('span', { class: 'elo-conv-t' }, el('strong', { text: c.nome || c.numero }), el('span', { class: 'muted', text: [rot[c.tipo], duracao(c.duracao), c.nome ? c.numero : ''].filter(Boolean).join(' · ') })),
          el('time', { text: quando(c.ts) }), cp));
      }
      sec.append(ul);
    }
  }

  ctx.menus = () => [{ label: 'Celular', items: [
    { label: 'Espelhar a tela do celular', action: irEspelho },
    { label: 'Parear outro celular…', action: () => parear() },
    { label: 'Desligar a conexão', disabled: !S.info?.ligado && !S.estado?.conectado, action: async () => { await invoke('elo_desligar').catch(() => {}); S.info = await invoke('elo_info'); toast('Conexão desligada. O celular continua pareado.', false, { app: 'elo' }); render(); } },
  ] }];

  inst = { parar: () => { vivo = false; clearInterval(relogio); espelho?.parar(); unl?.(); } };
  await carregar();
}

export function unmount() { inst?.parar(); inst = null; }
