// Gestor de USB (decisão #119): aparelhos conectados, unidades removíveis (formatar, apagar, ejetar), homologação,
// histórico e relatórios. Discos internos e do sistema nunca aparecem como formatáveis; formatar e apagar pedem que
// você digite o nome da unidade. Sem extensão de segurança do sistema, bloquear e "somente leitura" ficam desligados.
import { invoke, listen, pickSave } from '../api.js';
import * as wm from '../windows/wm.js';
import { el, clear, toast, errMsg, confirmBox, ask, overlayHooks } from '../util.js';
import { exportMarkdown } from '../export.js';
import { tamanho, uso, rotuloConfirmacao, rotuloNovo, csv, relatorio, inicioPeriodo, nomeAparelho, resumo, alertas, TIPOS, DICA_FS } from './usb-core.js';

const SV = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const IC = {
  armazenamento: SV('<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M10 6h4v3h-4z"/>'),
  hub: SV('<rect x="3" y="9" width="18" height="7" rx="2"/><path d="M7 12.5h.01M11 12.5h.01M15 12.5h.01"/>'),
  entrada: SV('<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 11h.01M10 11h.01M13 11h.01M16 11h.01M8 14h8"/>'),
  audio: SV('<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>'),
  camera: SV('<circle cx="12" cy="10" r="6"/><circle cx="12" cy="10" r="2"/><path d="M8 20h8"/>'),
  rede: SV('<path d="M5 12.5a10 10 0 0 1 14 0M8 15.5a5.5 5.5 0 0 1 8 0"/><circle cx="12" cy="18.5" r="1"/>'),
  outro: SV('<path d="M12 3v14.5"/><circle cx="12" cy="19" r="2"/><path d="M12 13l-4.5-3V7.5M12 11l4.5-2.5V6"/>'),
};
const ico = (k) => { const s = el('span', { class: 'ub-ic', 'aria-hidden': 'true' }); s.innerHTML = IC[k] || IC.outro; return s; }; // SVG estático acima
const quando = (ts) => new Date(ts * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
const ATOR = { voce: 'Você', nova: 'Nova', sistema: 'Sistema' };
const T = (e) => toast(errMsg(e), true, { app: 'usb' });

let inst = null;

export async function mount(root) {
  const S = { aba: 'conectados', estado: null, inv: null, lendo: false, homol: [], eventos: [], periodo: 'semana', prog: null };
  let vivo = true;
  const timers = [];
  const box = el('div', { class: 'ub' });
  root.append(box);

  async function ler(pintar = true) {
    if (S.lendo) return;
    S.lendo = true;
    if (pintar) render();
    try { S.inv = await invoke('usb_inventario'); } catch (e) { T(e); }
    S.lendo = false;
    render();
  }
  const lerHomol = async () => { try { S.homol = await invoke('usb_homologados'); } catch (e) { T(e); } };
  const lerEventos = async () => { try { S.eventos = await invoke('usb_eventos', { desde: inicioPeriodo(S.periodo) }); } catch (e) { T(e); } };

  // ------------------------------------------------------------------ telas
  function render() {
    if (!vivo) return;
    clear(box);
    const abas = [['conectados', 'Conectados'], ['unidades', 'Unidades'], ['homologados', 'Homologados'], ['historico', 'Histórico'], ['ajustes', 'Ajustes']];
    box.append(el('div', { class: 'ub-topo' },
      el('div', { class: 'ub-abas', role: 'tablist', 'aria-label': 'Seções do USB' },
        ...abas.map(([k, t]) => el('button', { class: 'ub-aba' + (S.aba === k ? ' on' : ''), role: 'tab', 'aria-selected': String(S.aba === k), text: t, onclick: () => trocar(k) }))),
      el('span', { class: 'grow' }),
      S.estado?.vigiar ? el('span', { class: 'ub-vig', text: S.estado.ejetar ? 'Vigiando · ejeta não homologados' : 'Vigiando' }) : '',
      el('button', { class: 'btn', text: S.lendo ? 'Lendo…' : 'Atualizar', disabled: S.lendo, onclick: () => ler() })));
    if (S.prog) box.append(barraProgresso());
    const corpo = el('div', { class: 'ub-corpo' });
    box.append(corpo);
    if (S.inv?.avisos?.length) corpo.append(...S.inv.avisos.map((a) => el('p', { class: 'ub-aviso', text: a })));
    ({ conectados, unidades, homologados, historico, ajustes })[S.aba](corpo);
  }

  async function trocar(k) {
    S.aba = k;
    if (k === 'homologados') await lerHomol();
    if (k === 'historico') await Promise.all([lerEventos(), lerHomol()]);
    render();
  }

  function barraProgresso() {
    const p = S.prog;
    const nomeOp = { formatar: 'Formatando', apagar: 'Apagando', ejetar: 'Ejetando' }[p.op] || p.op;
    return el('div', { class: 'ub-prog', role: 'status', 'aria-live': 'polite' },
      el('strong', { text: `${nomeOp} ${p.disco}` }), el('span', { class: 'muted', text: p.erro ? `Falhou: ${p.erro}` : p.etapa }),
      el('progress', { max: '100', value: p.pct != null ? String(p.pct) : null, 'aria-label': 'Progresso' }),
      p.pct != null ? el('span', { text: `${p.pct}%` }) : '');
  }

  function conectados(corpo) {
    const a = S.inv?.aparelhos || [];
    if (!S.inv) return corpo.append(el('div', { class: 'empty', text: 'Lendo as portas USB…' }));
    if (!a.length) return corpo.append(el('div', { class: 'empty', text: 'Nada conectado às portas USB.' }));
    corpo.append(el('ul', { class: 'ub-lista', 'aria-label': 'Aparelhos USB' }, ...a.map((x) => el('li', { class: 'ub-item' },
      ico(x.tipo),
      el('div', { class: 'grow ub-txt' },
        el('strong', { text: nomeAparelho(x) }),
        el('span', { class: 'muted', text: [x.fabricante, TIPOS[x.tipo] || x.tipo, x.velocidade].filter(Boolean).join(' · ') }),
        el('span', { class: 'muted ub-mono', text: `VID:PID ${x.vid}:${x.pid}${x.serie ? ` · série ${x.serie}` : ' · sem número de série'}` })),
      el('span', { class: 'ub-tag' + (x.homologado ? ' ok' : ''), text: x.homologado ? 'Homologado' : 'Não homologado' }),
      el('button', { class: 'btn', text: x.homologado ? 'Retirar' : 'Homologar', onclick: () => homologar(x, !x.homologado) })))));
  }

  async function homologar(x, valor) {
    let chave = x.chave;
    if (valor && x.serie) {
      const m = await escolher(`Homologar ${nomeAparelho(x)}`, [['este', 'Só este aparelho (pelo número de série)'], ['modelo', `Todos do mesmo modelo (${x.vid}:${x.pid})`]]);
      if (!m) return;
      if (m === 'modelo') chave = `${x.vid}:${x.pid}`;
    }
    if (!valor) chave = [x.chave, `${x.vid}:${x.pid}`].find((k) => S.homol.some(([h]) => h === k)) || x.chave; // pode ter sido homologado pelo modelo
    try { await invoke('usb_homologar', { chave, nome: nomeAparelho(x), valor }); await Promise.all([ler(false), lerHomol()]); } catch (e) { T(e); }
  }

  function unidades(corpo) {
    const ds = S.inv?.discos || [];
    if (!S.inv) return corpo.append(el('div', { class: 'empty', text: 'Lendo as unidades…' }));
    if (!ds.length) return corpo.append(el('div', { class: 'empty', text: 'Nenhuma unidade removível conectada. Discos internos não aparecem aqui.' }));
    corpo.append(...ds.map((d) => {
      const u = uso(d);
      const ocupado = !!S.prog && !S.prog.fim;
      return el('section', { class: 'ub-disco', 'aria-label': `Unidade ${d.nome || d.id}` },
        el('div', { class: 'ub-disco-cab' }, ico('armazenamento'),
          el('div', { class: 'grow' }, el('h3', { text: d.volumes.map((v) => v.nome).filter(Boolean).join(', ') || d.nome || d.id }),
            el('div', { class: 'muted', text: [d.nome, d.protocolo, tamanho(d.tamanho), d.esquema, d.saude ? `saúde ${d.saude}` : ''].filter(Boolean).join(' · ') + ` · ${d.id}` })),
          el('button', { class: 'btn', text: 'Ejetar', disabled: ocupado, onclick: () => ejetar(d) })),
        u != null ? el('div', { class: 'ub-uso', role: 'img', 'aria-label': `${Math.round(u * 100)}% usado` }, el('i', { style: `width:${Math.round(u * 100)}%` })) : '',
        d.volumes.length ? el('ul', { class: 'ub-vols' }, ...d.volumes.map((v) => el('li', {},
          el('strong', { text: v.nome || '(sem nome)' }), el('span', { class: 'muted', text: [v.fs, tamanho(v.tamanho), v.livre != null ? `${tamanho(v.livre)} livres` : '', v.montagem || 'não montado'].filter(Boolean).join(' · ') }))))
          : el('p', { class: 'muted', text: 'Sem volume (não formatada).' }),
        d.protegido ? el('p', { class: 'ub-protegido', text: `Protegido: ${d.protegido}` })
          : el('div', { class: 'row ub-acoes' },
            el('button', { class: 'btn', text: 'Formatar…', disabled: ocupado, onclick: () => formatar(d) }),
            el('button', { class: 'btn danger', text: 'Apagar com sobrescrita…', disabled: ocupado, onclick: () => apagar(d) })));
    }));
  }

  async function ejetar(d) {
    try { await invoke('usb_ejetar', { disco: d.id }); toast(`${d.volumes[0]?.nome || d.id} ejetada. Pode desconectar.`, false, { app: 'usb' }); } catch (e) { T(e); }
    ler(false);
  }

  /** Diálogo de formatar/apagar: a confirmação só libera com o nome digitado (nunca preenchido). */
  function dialogo(d, modo) {
    return new Promise((resolve) => {
      const alvo = rotuloConfirmacao(d);
      const disp = (S.estado?.sistemas || []).filter(([, , ok]) => ok);
      const fs = el('select', { 'aria-label': 'Sistema de arquivos' }, ...(S.estado?.sistemas || []).map(([k, n, ok]) => el('option', { value: k, disabled: !ok, text: ok ? n : `${n} (este sistema não cria)` })));
      fs.value = disp[0]?.[0] || 'exfat';
      const esq = el('select', { 'aria-label': 'Esquema de partição' }, el('option', { value: 'gpt', text: 'GPT (recomendado)' }), el('option', { value: 'mbr', text: 'MBR (aparelhos antigos)' }));
      const nome = el('input', { type: 'text', value: 'SEM NOME', 'aria-label': 'Nome da unidade', maxlength: '64' });
      const modoApagar = el('select', { 'aria-label': 'Como sobrescrever' }, el('option', { value: 'zeros', text: 'Zeros (mais rápido)' }), el('option', { value: 'aleatorio', text: 'Dados aleatórios' }));
      const conf = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-label': `Digite ${alvo} para confirmar` });
      const dica = el('p', { class: 'muted ub-dica' });
      const erroNome = el('p', { class: 'ub-aviso' });
      const ok = el('button', { class: 'btn danger', text: modo === 'formatar' ? 'Formatar' : 'Apagar tudo', disabled: true });
      const conferir = () => {
        dica.textContent = DICA_FS[fs.value] || '';
        const r = modo === 'formatar' ? rotuloNovo(fs.value, nome.value) : { rotulo: '' };
        erroNome.textContent = r.erro || '';
        ok.disabled = conf.value.trim() !== alvo || !!r.erro;
      };
      [fs, nome, conf].forEach((n) => n.addEventListener('input', conferir));
      fs.addEventListener('change', conferir);
      const done = (v) => { overlay.remove(); overlayHooks.pop(); document.removeEventListener('keydown', esc, true); resolve(v); };
      const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
      ok.addEventListener('click', () => done(modo === 'formatar' ? { fs: fs.value, esquema: esq.value, rotulo: rotuloNovo(fs.value, nome.value).rotulo, confirmacao: conf.value } : { aleatorio: modoApagar.value === 'aleatorio', confirmacao: conf.value }));
      const titulo = modo === 'formatar' ? `Formatar ${d.nome || d.id}` : `Apagar ${d.nome || d.id} com sobrescrita`;
      const overlay = el('div', { class: 'share-overlay', onclick: (e) => { if (e.target === overlay) done(null); } },
        el('div', { class: 'card col ub-dlg', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo },
          el('h3', { text: titulo }),
          el('p', { class: 'ub-aviso', text: `Tudo o que está em ${alvo} (${tamanho(d.tamanho)}) será perdido. Não dá para desfazer.` }),
          modo === 'formatar'
            ? el('div', { class: 'ub-campos' }, el('label', {}, 'Sistema de arquivos', fs), dica, el('label', {}, 'Esquema de partição', esq), el('label', {}, 'Nome novo', nome), erroNome)
            : el('div', { class: 'ub-campos' }, el('label', {}, 'Sobrescrever com', modoApagar),
              el('p', { class: 'muted ub-dica', text: 'Uma passada pela unidade inteira. Em pendrives e SSDs, o controlador pode guardar cópias que nenhuma sobrescrita alcança; para dados muito sensíveis, destrua a unidade. Depois, formate para usar de novo.' })),
          el('label', {}, el('span', {}, 'Para confirmar, digite ', el('strong', { class: 'ub-mono', text: alvo })), conf),
          el('div', { class: 'row', style: 'justify-content:flex-end' }, el('button', { class: 'btn', text: 'Cancelar', onclick: () => done(null) }), ok)));
      overlayHooks.push();
      document.addEventListener('keydown', esc, true);
      document.body.append(overlay);
      conferir();
      (modo === 'formatar' ? fs : modoApagar).focus();
    });
  }

  async function formatar(d) {
    const r = await dialogo(d, 'formatar');
    if (!r) return;
    try { await invoke('usb_formatar', { disco: d.id, ...r }); toast(`Unidade formatada: ${r.rotulo}.`, false, { app: 'usb' }); } catch (e) { T(e); }
    ler(false);
  }
  async function apagar(d) {
    const r = await dialogo(d, 'apagar');
    if (!r) return;
    try { await invoke('usb_apagar', { disco: d.id, ...r }); toast('Unidade apagada. Formate para usar de novo.', false, { app: 'usb' }); } catch (e) { T(e); }
    ler(false);
  }

  function homologados(corpo) {
    corpo.append(el('p', { class: 'muted', text: 'Aparelhos que você aprovou. Com a vigilância ligada, o que não estiver aqui gera um aviso e, se você quiser, é ejetado.' }),
      el('div', { class: 'row' }, el('button', { class: 'btn', text: 'Adicionar pela chave…', onclick: async () => {
        const k = await ask('Chave do aparelho (VID:PID ou VID:PID:série, ex.: 0781:5581)', { ok: 'Adicionar' });
        if (!k) return;
        try { await invoke('usb_homologar', { chave: k, nome: '', valor: true }); await lerHomol(); render(); } catch (e) { T(e); }
      } })),
      S.homol.length ? el('table', { class: 'ub-tab' }, el('thead', {}, el('tr', {}, el('th', { text: 'Aparelho' }), el('th', { text: 'Chave' }), el('th', { text: 'Desde' }), el('th', {}))),
        el('tbody', {}, ...S.homol.map(([k, n, at]) => el('tr', {}, el('td', { text: n || '—' }), el('td', { class: 'ub-mono', text: k + (k.split(':').length === 2 ? ' (modelo inteiro)' : '') }), el('td', { text: quando(at) }),
          el('td', {}, el('button', { class: 'btn', text: 'Retirar', 'aria-label': `Retirar ${n || k}`, onclick: async () => {
            if (!(await confirmBox(`Retirar “${n || k}” dos homologados?`, { ok: 'Retirar' }))) return;
            try { await invoke('usb_homologar', { chave: k, nome: n, valor: false }); await lerHomol(); render(); } catch (e) { T(e); }
          } }))))))
        : el('div', { class: 'empty', text: 'Nenhum aparelho homologado.' }));
  }

  function historico(corpo) {
    const per = el('select', { 'aria-label': 'Período', onchange: async (e) => { S.periodo = e.target.value; await lerEventos(); render(); } },
      ...[['dia', 'Últimas 24 horas'], ['semana', 'Últimos 7 dias'], ['mes', 'Últimos 30 dias'], ['tudo', 'Tudo']].map(([v, t]) => el('option', { value: v, text: t, selected: S.periodo === v })));
    corpo.append(el('div', { class: 'row' }, per, el('span', { class: 'grow' }),
      el('button', { class: 'btn', text: 'Exportar CSV', onclick: async () => {
        let p = await pickSave('historico-usb.csv', [{ name: 'CSV', extensions: ['csv'] }]).catch(() => null);
        if (!p) return;
        if (!p.toLowerCase().endsWith('.csv')) p += '.csv';
        try { await invoke('fs_write_text', { path: p, content: csv(S.eventos) }); toast(`Exportado: ${p.split('/').pop()}`, false, { app: 'usb' }); } catch (e) { T(e); }
      } }),
      el('button', { class: 'btn', text: 'Relatório em PDF', onclick: () => exportMarkdown('pdf', { md: relatorio({ linhas: S.eventos, homologados: S.homol, inventario: S.inv }), title: 'Relatório de USB' }) })),
    resumoHist(),
    S.eventos.length ? el('table', { class: 'ub-tab' }, el('thead', {}, el('tr', {}, ...['Quando', 'Quem', 'Evento', 'Aparelho', 'Detalhe'].map((t) => el('th', { text: t })))),
      el('tbody', {}, ...S.eventos.map(([at, a, t, k, n, d]) => el('tr', { class: /não homologado|falha|automaticamente/.test(t + d) ? 'ub-alerta' : '' },
        el('td', { text: quando(at) }), el('td', { text: ATOR[a] || a }), el('td', { text: t }), el('td', { text: n || k || '—' }), el('td', { text: d })))))
      : el('div', { class: 'empty', text: 'Nada registrado neste período.' }));
  }

  /** Números do período e aparelhos fora da lista (usb-core.resumo/alertas), acima da tabela. */
  function resumoHist() {
    if (!S.eventos.length) return '';
    const r = resumo(S.eventos), al = alertas(S.eventos);
    const num = (n, t) => el('div', { class: 'ub-num' }, el('strong', { text: String(n) }), el('span', { class: 'muted', text: t }));
    return el('div', { class: 'ub-resumo col' },
      el('div', { class: 'ub-nums', role: 'group', 'aria-label': 'Resumo do período' },
        num(r.conexoes, 'conexões'), num(r.naoHomologados, 'não homologados'), num(r.ejetadosAuto, 'ejetados sozinhos'),
        num(r.formatacoes, 'formatações'), num(r.apagamentos, 'apagamentos'), num(r.falhas, 'falhas')),
      al.length ? el('div', { class: 'ub-fora' }, el('span', { class: 'ub-rot', text: 'Fora da lista' }),
        ...al.slice(0, 6).map((a) => el('span', { class: 'ub-chip', title: a.chave, text: `${a.nome || a.chave} · ${a.vezes}×${a.ejetado ? ' · ejetado' : ''}` }))) : '');
  }

  function ajustes(corpo) {
    const e = S.estado || {};
    const linha = (titulo, desc, ctl) => el('div', { class: 'list-item row' }, el('div', { class: 'grow' }, el('div', { text: titulo }), el('div', { class: 'muted', text: desc })), ctl);
    const chave = (k, v) => el('button', { class: 'btn' + (v ? ' primary' : ''), text: v ? 'Ligado' : 'Desligado', 'aria-pressed': String(!!v), onclick: async () => {
      if (k === 'ejetar' && !v && !(await confirmBox('Ejetar sozinho toda unidade que não estiver homologada? Arquivos sendo copiados nela podem ficar incompletos.', { ok: 'Ligar', danger: false }))) return;
      try { await invoke('usb_configurar', { [k]: !v }); S.estado = await invoke('usb_estado'); render(); } catch (er) { T(er); }
    } });
    corpo.append(el('div', { class: 'ub-aj col' },
      linha('Vigiar as portas USB', 'Registra cada conexão e desconexão e avisa quando chega algo não homologado, mesmo com esta janela fechada. Observa a pasta de volumes e confere a lista a cada 60 segundos.', chave('vigiar', e.vigiar)),
      linha('Ejetar o que não estiver homologado', 'Com a vigilância ligada, unidades de armazenamento fora da lista são ejetadas assim que montam. Teclados, mouses e outros aparelhos só geram aviso.', chave('ejetar', e.ejetar)),
      el('h3', { text: 'Bloqueio de verdade' }),
      linha('Bloquear aparelhos', 'Impedir que um aparelho funcione exige uma extensão de segurança do sistema assinada pela Apple ou pela Microsoft. O Excalibur detecta, avisa e ejeta, mas não bloqueia.', el('button', { class: 'btn', disabled: true, text: 'Indisponível' })),
      linha('Somente leitura', 'Montar unidades sem gravação também depende dessa extensão.', el('button', { class: 'btn', disabled: true, text: 'Indisponível' })),
      el('p', { class: 'muted', text: e.plataforma === 'macos' ? 'No macOS, formatar e apagar unidades externas não pede senha. No Linux e no Windows, o sistema pede a senha de administrador a cada operação.' : 'O sistema pede a senha de administrador a cada formatação ou apagamento.' })));
  }

  function escolher(titulo, opcoes) {
    return new Promise((resolve) => {
      const done = (v) => { overlay.remove(); overlayHooks.pop(); resolve(v); };
      const overlay = el('div', { class: 'share-overlay', onclick: (e) => { if (e.target === overlay) done(null); } },
        el('div', { class: 'card col', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo, style: 'width:min(420px, calc(100vw - 32px))' },
          el('h3', { text: titulo }), ...opcoes.map(([v, t]) => el('button', { class: 'btn', text: t, onclick: () => done(v) })),
          el('button', { class: 'btn', text: 'Cancelar', onclick: () => done(null) })));
      overlayHooks.push();
      document.body.append(overlay);
      overlay.querySelector('.btn')?.focus();
    });
  }

  const unl = [
    await listen('usb-progresso', (e) => { if (!vivo) return; S.prog = e.payload; if (S.prog.fim && !S.prog.erro) setTimeout(() => { if (S.prog?.fim) { S.prog = null; render(); } }, 2500); render(); }),
    await listen('usb-mudou', () => { if (vivo) { ler(false); if (S.aba === 'historico') lerEventos().then(render); } }),
  ];
  inst = { parar: () => { vivo = false; timers.forEach(clearInterval); unl.forEach((f) => f?.()); } };
  try { S.estado = await invoke('usb_estado'); } catch (e) { T(e); }
  render();
  await Promise.all([ler(false), lerHomol()]);
  // com a janela à vista, relê a cada 60 s (processo do sistema nunca em laço menor)
  timers.push(setInterval(wm.soVisivel(root, () => ler(false)), 60_000));
}

export function unmount() { inst?.parar(); inst = null; }
