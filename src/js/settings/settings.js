// Configurações: valores validados no Rust (settings_set). Segredos (chave de API) NÃO ficam aqui.
import * as MC from '../desktop/mesa-core.js';
import { invoke } from '../api.js';
import { el, clear, toast, errMsg, fmtBytes, ask, confirmBox, encolhivel } from '../util.js';
import { APPS } from '../windows/registry.js';
import { setAccount, initials, lock, getSessao, recarregarContas } from '../desktop/lock.js';
import { avatarConteudo, escolherAvatar, nomeAvatar } from '../desktop/avatar.js';
import { WALLPAPERS, wallpaperUrl } from '../desktop/wallpapers.js';
import { TEMAS } from '../desktop/tema-core.js';
import * as modo from '../desktop/modo.js';
import { normalizar, filtrarSecoes } from './settings-core.js';
import { BUSCADORES } from '../navigation/buscadores.js';

const MAC = /Mac/.test(navigator.platform || navigator.userAgent);

/** Grade de miniaturas de papel de parede; `lock_wallpaper` ganha "Igual à mesa". */
function wpPicker(label, key, cur, save) {
  const opts = [...(key === 'lock_wallpaper' ? [{ id: '', name: 'Igual à Mesa' }] : []), ...WALLPAPERS];
  const grid = el('div', { class: 'wp-pick', role: 'radiogroup', 'aria-label': label },
    ...opts.map((w) => el('button', {
      type: 'button', role: 'radio', 'aria-checked': String(cur === w.id), class: 'wp-opt' + (cur === w.id ? ' on' : ''),
      title: w.name, onclick: () => save({ [key]: w.id }),
    }, el('span', { class: 'wp-thumb t-' + (w.id || 'same'), style: w.img ? `background-image:url("${wallpaperUrl(w.id)}")` : '' }), el('span', { class: 'wp-name', text: w.name }))));
  return el('div', { class: 'col' }, el('span', { text: label }), grid);
}

const SECTIONS = [
  ['geral', 'Geral', '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>'],
  ['aparencia', 'Aparência', '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 0 0 17z" fill="currentColor"/>'],
  ['mesa', 'Mesa e Dock', '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M7 20.5h10"/><path d="M8 13.5h8"/>'],
  ['albion', 'Albion', '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M8.5 5v2.5a1.5 1.5 0 0 0 1.5 1.5h4a1.5 1.5 0 0 0 1.5-1.5V5"/>'],
  ['notificacoes', 'Notificações', '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/>'],
  ['privacidade', 'Privacidade', '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>'],
  ['arquivos', 'Arquivos', '<path d="M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4l2 2h8A1.5 1.5 0 0 1 20.5 9v8a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17z"/>'],
  ['conta', 'Conta', '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>'],
  ['rede', 'Rede', '<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.6 16a5 5 0 0 1 6.8 0"/><path d="M12 19.5h.01"/>'],
  ['sobre', 'Sobre', '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.5h.01"/>'],
];
// palavras que a busca rápida encontra em cada seção (além do nome), para achar um ajuste sem abrir seção por seção
const PALAVRAS = {
  geral: 'buscador motor de busca pesquisa google duckduckgo bing brave ecosia startpage qwant yahoo modo excalibur tela cheia navegador hibernar abas atalho global modo limpo rastreio uso de recursos memória',
  aparencia: 'tema claro escuro híbrido cor de destaque papel de parede cor do fundo tela de bloqueio dock escura albion',
  mesa: 'dock posição ocultar automaticamente ícones caixas coloridas contorno barra translúcida sólida tamanho mesa papel de parede itens arquivos organizar grade',
  albion: 'painel hora data abrir aba hoje controles arquivos copiados calculadora',
  notificacoes: 'notificações avisos teste centro de notificações agenda',
  privacidade: 'telemetria histórico downloads apagar limpar escudo cofre tor proteções',
  arquivos: 'pastas árvore acesso compartilhar ocultar mac documentos downloads entrada mesa só leitura mudança organizar',
  conta: 'nome e-mail telefone senha bloqueio bloquear agora parado avatar contas usuário nova conta',
  rede: 'nova ia modelos api távola stun chamadas previsão do tempo cidade tor',
  sobre: 'versão atualização software verificar compromissos',
};
const achar = (q) => filtrarSecoes(q, SECTIONS, PALAVRAS);
let current = null;
const openApp = (id, opts) => import('../windows/wm.js').then((wm) => { if (APPS[id]) wm.open(id, opts); });

export async function mount(root, ctx) {
  let s = await invoke('settings_get');
  let acc = await invoke('account_get');
  let sys = null;
  try { sys = await invoke('system_stats'); } catch { /* opcional */ }
  let sec = ctx?.payload?.section && SECTIONS.some(([k]) => k === ctx.payload.section) ? ctx.payload.section : 'geral';
  let wantCheck = !!ctx?.payload?.check;
  const nav = el('nav', { class: 'st-nav', 'aria-label': 'Seções dos Ajustes' });
  encolhivel(nav, 'ajustes', 'as seções', { icones: true });
  // busca rápida: filtra as seções enquanto digita; Enter abre a primeira e marca o ajuste encontrado
  let busca = '';
  const lista = el('div', { class: 'st-nav-lista col', style: 'gap:2px' });
  const campoBusca = el('input', { type: 'search', class: 'campo-nu', placeholder: 'Buscar ajuste', 'aria-label': 'Buscar nos Ajustes', autocomplete: 'off', spellcheck: 'false' });
  campoBusca.addEventListener('input', () => { busca = campoBusca.value; pintarLista(); });
  campoBusca.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); const [p] = achar(busca); if (p) { sec = p[0]; paint(); } }
    else if (e.key === 'ArrowDown') { e.preventDefault(); lista.querySelector('button')?.focus(); }
    else if (e.key === 'Escape' && campoBusca.value) { e.preventDefault(); e.stopPropagation(); campoBusca.value = ''; busca = ''; pintarLista(); clear(box).append(...conteudo()); }
  });
  const icon = (d) => { const v = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); v.setAttribute('viewBox', '0 0 24 24'); v.setAttribute('aria-hidden', 'true'); v.innerHTML = d; return v; }; // SVG estático
  const buscaBox = el('label', { class: 'busca st-busca lado-some' }, icon('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>'), campoBusca);
  const box = el('div', { class: 'page col st-page' });
  root.append(el('div', { class: 'st' }, nav, el('div', { class: 'st-scroll' }, box)));
  current = { go: (k, check) => { if (SECTIONS.some(([x]) => x === k)) { sec = k; wantCheck = !!check; paint(); } }, modo: () => { if (sec === 'geral') paint(); } };

  const save = async (patch) => {
    try { s = await invoke('settings_set', { patch }); document.dispatchEvent(new CustomEvent('exc-apply', { detail: s })); toast('Salvo.'); } catch (e) { toast(errMsg(e), true); }
    paint();
  };
  const field = (label, key, type = 'text', hint) => {
    const i = el('input', { type, value: String(s[key] ?? ''), style: 'width:100%', 'aria-label': label });
    i.addEventListener('change', () => save({ [key]: type === 'number' ? Number(i.value) : i.value }));
    return el('label', { class: 'col' }, el('span', { text: label }), i, hint ? el('span', { class: 'muted st-ajuda', text: hint }) : null);
  };
  // chave deslizante (como no protótipo): o texto à esquerda, a chave à direita
  const toggle = (label, key, hint) => el('label', { class: 'st-row' },
    el('span', { class: 'col', style: 'gap:2px;flex:1;min-width:0' }, el('span', { text: label }), hint ? el('span', { class: 'muted st-ajuda', text: hint }) : null),
    el('input', { type: 'checkbox', class: 'sw', role: 'switch', checked: s[key] ? true : null, 'aria-label': label, onchange: (e) => save({ [key]: e.target.checked }) }));
  // lista de opções numa linha (rótulo à esquerda), como a Posição do Dock
  const choice = (label, key, def, opts) => el('label', { class: 'st-row' }, el('span', { style: 'flex:1', text: label }),
    el('select', { 'aria-label': label, 'data-key': key, onchange: (e) => save({ [key]: e.target.value }) },
      ...opts.map(([v, n]) => el('option', { value: v, text: n, selected: (s[key] || def) === v }))));
  // Mesa (#220): as preferências ficam com ela, no armazenamento local da conta
  const mesaPrefs = () => {
    let p = MC.lerPrefs(null);
    try { p = MC.lerPrefs(localStorage.getItem(MC.CHAVE)); } catch { /* sem armazenamento */ }
    const por = (patch) => import('../desktop/mesa.js').then((m) => m.preferir(patch));
    const liga = (t, k) => el('label', { class: 'st-row' }, el('span', { style: 'flex:1', text: t }), el('input', { type: 'checkbox', class: 'sw', role: 'switch', checked: p[k] || null, 'aria-label': t, 'data-mesa': k, onchange: (e) => por({ [k]: e.target.checked }) }));
    const lista = (t, k, ops) => el('label', { class: 'st-row' }, el('span', { style: 'flex:1', text: t }), el('select', { 'aria-label': t, 'data-mesa': k, onchange: (e) => por({ [k]: e.target.value }) }, ...ops.map(([v, n]) => el('option', { value: v, text: n, selected: p[k] === v }))));
    return [liga('Mostrar itens na Mesa', 'mostrar'), lista('Organizar por', 'ordem', MC.ORDENS), lista('Tamanho dos ícones', 'tamanho', [['pequeno', 'Pequeno'], ['medio', 'Médio'], ['grande', 'Grande']]), liga('Alinhar à grade', 'grade')];
  };
  const note = (t) => el('span', { class: 'muted st-ajuda', text: t });
  const group = (...kids) => el('div', { class: 'st-group' }, ...kids.filter(Boolean));

  // ---------- Conta (perfil local + senha). Os dados ficam no seu computador; a senha é guardada só como hash.
  const saveAcc = async (patch) => {
    try { acc = await invoke('account_set', { patch }); setAccount(acc); toast('Conta atualizada.'); } catch (e) { toast(errMsg(e), true); }
    paint();
  };
  const accField = (label, key, attrs = {}) => {
    const i = el('input', { value: acc[key] || '', style: 'width:100%', 'aria-label': label, ...attrs });
    i.addEventListener('change', () => saveAcc({ [key]: i.value }));
    return el('label', { class: 'col' }, el('span', { text: label }), i);
  };
  async function askPin(label) {
    const p = await ask(label, { type: 'password', ok: 'Continuar' });
    return p == null ? null : p;
  }
  async function setPin() {
    const current = acc.has_pin ? await askPin('Senha atual') : null;
    if (acc.has_pin && current == null) return;
    const p1 = await askPin('Nova senha (6 caracteres ou mais)'); if (p1 == null) return;
    const p2 = await askPin('Repita a nova senha'); if (p2 == null) return;
    if (p1 !== p2) { toast('As senhas não conferem.', true); return; }
    try { acc = await invoke('pin_set', { current, pin: p1 }); setAccount(acc); toast(current ? 'Senha trocada.' : 'Senha definida. O Excalibur vai pedir a senha ao abrir.'); } catch (e) { toast(errMsg(e), true); }
    paint();
  }
  async function clearPin() {
    const current = await askPin('Senha atual para remover o bloqueio'); if (current == null) return;
    try { acc = await invoke('pin_clear', { current }); setAccount(acc); toast('Bloqueio com senha removido.'); } catch (e) { toast(errMsg(e), true); }
    paint();
  }

  // ---------- Contas neste computador (decisão #113). A principal cria, renomeia e remove as outras.
  async function novaConta() {
    if (!acc.has_pin) { toast('Defina uma senha para a sua conta antes de criar outras.', true); return; }
    const nome = (await ask('Nome da nova conta', { ok: 'Continuar' }))?.trim(); if (!nome) return;
    const p1 = await askPin(`Senha de ${nome} (6 caracteres ou mais)`); if (p1 == null) return;
    const p2 = await askPin('Repita a senha'); if (p2 == null) return;
    if (p1 !== p2) { toast('As senhas não conferem.', true); return; }
    try { const c = await invoke('conta_criar', { nome, senha: p1 }); await recarregarContas(); toast(`Conta ${c.nome} criada. Pastas em ${c.pasta.replace(/^\/Users\/[^/]+/, '~')}.`); } catch (e) { toast(errMsg(e), true); }
    paint();
  }
  async function renomearConta(c) {
    const nome = (await ask('Novo nome da conta', { value: c.nome, ok: 'Renomear' }))?.trim(); if (!nome || nome === c.nome) return;
    try { await invoke('conta_renomear', { id: c.id, nome }); await recarregarContas(); toast('Conta renomeada.'); } catch (e) { toast(errMsg(e), true); }
    paint();
  }
  async function removerConta(c) {
    if (!await confirmBox(`Remover a conta ${c.nome}? As pastas, os dados e o Cofre dela vão para a Lixeira do Excalibur (dá para restaurar até esvaziar a Lixeira).`, { ok: 'Continuar' })) return;
    const digitado = await ask(`Para confirmar, digite o nome da conta: ${c.nome}`, { ok: 'Remover' }); if (digitado == null) return;
    try { await invoke('conta_remover', { id: c.id, confirmacao: digitado }); await recarregarContas(); toast(`Conta ${c.nome} removida.`); } catch (e) { toast(errMsg(e), true); }
    paint();
  }
  async function trocarAvatar(c) {
    const a = await escolherAvatar(c, `Avatar de ${c.nome || 'sua conta'}`); if (a == null || a === (c.avatar || '')) return;
    try { await invoke('conta_avatar', { id: c.id, avatar: a }); await recarregarContas(); toast(`Avatar: ${nomeAvatar(a)}.`); } catch (e) { toast(errMsg(e), true); }
    paint();
  }
  const contasSection = () => {
    const ses = getSessao();
    const casa = (p) => p.replace(/^\/Users\/[^/]+/, '~');
    return [
      el('h3', { text: 'Contas neste computador' }),
      el('ul', { class: 'st-contas', role: 'list' }, ...ses.contas.map((c) => el('li', { class: 'row', style: 'gap:10px;align-items:center;padding:6px 0' },
        el('div', { class: 'acc-avatar', style: 'width:34px;height:34px;font-size:13px', 'aria-hidden': 'true' }, avatarConteudo(c) || initials(c.nome)),
        el('div', { class: 'col', style: 'gap:1px;flex:1;min-width:0' },
          el('strong', { text: `${c.nome || 'Conta principal'}${c.id === ses.ativa ? ' (esta conta)' : ''}` }),
          el('span', { class: 'muted st-ajuda', text: `${c.principal ? 'Principal · ' : ''}${casa(c.pasta)}${c.tem_senha ? '' : ' · sem senha'}` })),
        ses.principal || c.id === ses.ativa ? el('button', { class: 'btn', text: 'Avatar…', 'aria-label': `Trocar o avatar de ${c.nome || 'conta principal'}`, onclick: () => trocarAvatar(c) }) : null,
        ses.principal && !c.principal ? el('button', { class: 'btn', text: 'Renomear', onclick: () => renomearConta(c) }) : null,
        ses.principal && !c.principal ? el('button', { class: 'btn', text: 'Remover…', onclick: () => removerConta(c) }) : null))),
      ses.principal ? el('div', { class: 'row' }, el('button', { class: 'btn primary', text: 'Nova conta…', onclick: novaConta })) : null,
      note('Cada conta tem os próprios ajustes, histórico, Cofre e pastas. Para trocar, use Mudar usuário na tela de bloqueio.'),
      el('details', { class: 'st-mais' }, el('summary', { text: 'Saiba mais' }),
        note('As pastas da conta (Mesa, Entrada, Documentos, Notas e outras) ficam em ~/Excalibur/Contas, e o Excalibur reinicia ao trocar de conta. As contas separam o Excalibur, não o sistema: quem usa o Finder com o mesmo usuário do computador vê os arquivos; só o que está no Cofre é cifrado.')),
    ];
  };
  const accountSection = () => {
    const ses = getSessao();
    const eu = ses.contas.find((c) => c.id === ses.ativa) || { id: ses.ativa, nome: acc.name, cor: 210, avatar: '' };
    return [
    el('div', { class: 'row', style: 'gap:12px;align-items:center' },
      el('button', { class: 'acc-avatar acc-avatar-b', type: 'button', title: 'Trocar avatar', 'aria-label': `Trocar avatar (agora: ${nomeAvatar(eu.avatar)})`, onclick: () => trocarAvatar({ ...eu, nome: eu.nome || acc.name }) },
        avatarConteudo({ ...eu, nome: eu.nome || acc.name }) || initials(acc.name)),
      el('div', { class: 'col', style: 'gap:2px' }, el('strong', { text: acc.name || 'Sem nome' }), el('span', { class: 'muted', style: 'font-size:12px', text: [acc.email, acc.phone].filter(Boolean).join(' · ') || 'Preencha abaixo' }))),
    accField('Nome', 'name', { maxlength: '80', autocomplete: 'name' }),
    accField('E-mail', 'email', { type: 'email', autocomplete: 'email' }),
    accField('Telefone (com DDD)', 'phone', { type: 'tel', autocomplete: 'tel', placeholder: '+55 11 98765-4321' }),
    el('span', { class: 'muted st-ajuda', text: 'O nome e o avatar aparecem para a equipe nos servidores do Arauto. E-mail e telefone servem ao Courier e aos documentos e ficam neste computador, a não ser que você os mostre em um servidor (Arauto › Meu perfil).' }),
    el('div', { class: 'col' }, el('span', { text: 'Tela de bloqueio' }),
      el('div', { class: 'row' },
        el('button', { class: 'btn' + (acc.has_pin ? '' : ' primary'), text: acc.has_pin ? 'Trocar senha' : 'Definir senha', onclick: setPin }),
        acc.has_pin && getSessao().contas.length < 2 ? el('button', { class: 'btn', text: 'Remover senha', onclick: clearPin }) : null,
        acc.has_pin ? el('button', { class: 'btn', text: 'Bloquear agora', onclick: () => lock() }) : null)),
    el('label', { class: 'col' }, el('span', { text: 'Bloquear depois de parado' }),
      el('select', { 'aria-label': 'Bloquear depois de parado', disabled: !acc.has_pin, onchange: (e) => saveAcc({ lockMin: Number(e.target.value) }) },
        ...[[0, 'Nunca (só ao abrir e pelo menu)'], [1, '1 minuto'], [5, '5 minutos'], [10, '10 minutos'], [15, '15 minutos'], [30, '30 minutos'], [60, '1 hora']]
          .map(([v, n]) => el('option', { value: String(v), text: n, selected: acc.lock_min === v })))),
    el('span', { class: 'muted st-ajuda', text: 'O bloqueio protege o acesso à interface. Para proteger os arquivos em disco, use o Cofre e o FileVault do macOS.' }),
  ];
  };

  async function checkUpdate(out) {
    clear(out).append(el('span', { class: 'muted', text: 'Consultando o GitHub…' }));
    try {
      const u = await invoke('update_check');
      clear(out);
      if (!u.latest) out.append(el('span', { text: `Você está na versão ${u.current}. Nenhuma versão foi publicada ainda.` }));
      else if (!u.newer) out.append(el('span', { text: `Tudo em dia: ${u.current} é a versão mais recente.` }));
      else out.append(el('strong', { text: `Nova versão disponível: ${u.latest} (você tem ${u.current}).` }),
        u.notes ? el('pre', { class: 'st-notes', text: u.notes }) : '',
        u.url ? el('button', { class: 'btn primary', text: 'Abrir a página da versão', onclick: () => ctx?.navigate?.(u.url) }) : '');
    } catch (e) { clear(out).append(el('span', { class: 'muted', text: errMsg(e) })); }
  }

  const PAGES = {
    geral: () => [
      // Modo Excalibur (decisão #134): a chave liga agora; a de baixo é a preferência de entrar nele ao abrir
      group(el('h3', { text: 'Modo Excalibur' }),
        el('label', { class: 'st-row' },
          el('span', { class: 'col', style: 'gap:2px;flex:1;min-width:0' }, el('span', { text: 'Modo Excalibur' }),
            el('span', { class: 'muted st-ajuda', text: MAC
              ? 'Tela cheia como sistema principal: a barra de menus e a Dock do macOS somem, e ⌘Tab mostra as janelas do Excalibur.'
              : 'Tela cheia como sistema principal; Alt+Tab mostra as janelas do Excalibur.' })),
          el('input', { type: 'checkbox', class: 'sw', role: 'switch', checked: modo.estaAtivo() ? true : null, 'aria-label': 'Modo Excalibur', onchange: (e) => modo.ligar(e.target.checked).then(paint) })),
        toggle('Entrar no Modo Excalibur ao abrir', 'modo_excalibur'),
        note(MAC ? 'Para voltar ao Mac: segure Esc por 2 s, use o menu Sistema da Albion ou ⌃⌘E. ⌥⌘Esc (Forçar Encerrar) continua valendo.'
          : 'Para sair: segure Esc por 2 s, use o menu Sistema da Albion ou F11. Ctrl+Alt+Del continua valendo.')),
      group(el('h3', { text: 'Navegador' }),
        choice('Buscador da Avalon', 'search_engine', 'duckduckgo', BUSCADORES),
        note('Vale para a barra de endereço, a tela inicial e a busca ⌘K. As sugestões enquanto você digita vêm do mesmo buscador; Bing, Startpage e Qwant ficam sem sugestões.'),
        field('Hibernar abas inativas após (segundos)', 'hibernate_secs', 'number', 'Abas ativas e com mídia tocando nunca hibernam.'),
        toggle('Atalho global ⌃⌥Espaço', 'global_shortcut', 'Traz o Excalibur para a frente com a busca aberta, mesmo quando você está em outro app.'),
        toggle('Iniciar com o Modo Limpo ligado', 'clean_mode_default', 'Remove parâmetros de rastreio dos endereços e esconde avisos de cookies.')),
      group(el('h3', { text: 'Uso de recursos (medido)' }),
        sys ? el('div', { class: 'col', style: 'gap:4px' },
          el('div', { text: `Memória do processo principal: ${sys.rss_kb ? fmtBytes(sys.rss_kb * 1024) : 'indisponível'}` }),
          sys.tabs_live != null ? el('div', { text: `Abas: ${sys.tabs_live} ativas, ${sys.tabs_hibernated ?? 0} hibernadas` }) : null,
          sys.note ? note(sys.note) : null) : note('Indisponível.')),
    ],
    aparencia: () => [
      group(
        el('label', { class: 'col' }, el('span', { text: 'Tema' }),
          el('select', { 'aria-label': 'Tema', onchange: (e) => save({ theme: e.target.value }) },
            ...TEMAS.map(([v, n]) => el('option', { value: v, text: n, selected: s.theme === v })))),
        el('div', { class: 'col' }, el('span', { text: 'Cor de destaque' }),
          el('div', { class: 'row' },
            el('input', { type: 'color', value: /^#[0-9a-fA-F]{6}$/.test(s.accent) ? s.accent : (getComputedStyle(document.documentElement).getPropertyValue('--ac').trim() || '#30BEBF'), 'aria-label': 'Cor de destaque', onchange: (e) => save({ accent: e.target.value }) }),
            el('button', { class: 'btn', text: 'Usar a cor do tema', disabled: !s.accent, onclick: () => save({ accent: '' }) }))),
        s.theme === 'hybrid' ? note('No Híbrido, a Dock, a Albion e as colunas da esquerda das janelas já ficam escuras.') : toggle('Dock e Albion escuras no tema claro', 'bars_dark', 'Com o tema claro (ou o automático durante o dia), a Dock e a Albion continuam escuras.')),
      group(wpPicker('Papel de parede da Mesa', 'wallpaper', s.wallpaper || 'grid', save),
        el('div', { class: 'col' }, el('span', { text: 'Cor do fundo' }),
          el('div', { class: 'row' },
            el('input', { type: 'color', value: /^#[0-9a-fA-F]{6}$/.test(s.desktop_color) ? s.desktop_color : getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#0f1115', 'aria-label': 'Cor do fundo', onchange: (e) => save({ desktop_color: e.target.value }) }),
            el('button', { class: 'btn', text: 'Usar a cor do tema', disabled: !s.desktop_color, onclick: () => save({ desktop_color: '' }) })),
          note('Vale para Pontos e Cor sólida; em Pontos, os pontos ficam por cima da cor.'))),
      group(wpPicker('Tela de bloqueio', 'lock_wallpaper', s.lock_wallpaper || '', save)),
    ],
    mesa: () => [
      group(el('h3', { text: 'Dock' }),
        el('label', { class: 'st-row' }, el('span', { style: 'flex:1', text: 'Posição na tela' }),
          el('select', { 'aria-label': 'Posição do Dock', onchange: (e) => save({ dock_position: e.target.value }) },
            ...[['bottom', 'Embaixo'], ['left', 'À esquerda'], ['right', 'À direita']].map(([v, n]) => el('option', { value: v, text: n, selected: (s.dock_position || 'bottom') === v })))),
        toggle('Ocultar e mostrar o Dock automaticamente', 'dock_autohide', 'O Dock aparece ao levar o mouse até a borda.'),
        note('Para fixar ou tirar um app do Dock, clique nele com o botão direito.')),
      group(el('h3', { text: 'Visual do Dock' }),
        choice('Ícones', 'dock_icons', 'plain', [['plain', 'Contorno'], ['tiles', 'Caixas coloridas']]),
        choice('Barra', 'dock_bar', 'solid', [['solid', 'Sólida'], ['translucent', 'Translúcida']]),
        choice('Tamanho dos ícones', 'dock_size', 'medium', [['small', 'Pequeno'], ['medium', 'Médio'], ['large', 'Grande']]),
        note('As mudanças aparecem no Dock na hora. Com “Reduzir transparência” ligado no macOS, a barra fica sólida.')),
      group(el('h3', { text: 'Mesa' }),
        note('Os arquivos da sua pasta Mesa aparecem no fundo da tela. Clique com o botão direito nela para criar pastas, organizar e pôr apps.'),
        ...mesaPrefs(),
        el('button', { class: 'btn', text: 'Escolher o papel de parede…', onclick: () => current.go('aparencia') })),
    ],
    albion: () => [
      group(note('O painel que desce da hora, no alto da tela.'),
        toggle('Abrir ao parar o mouse na hora', 'albion_hover', 'Desligado, a Albion abre só com um clique.'),
        toggle('Mostrar a data ao lado da hora', 'albion_date'),
        choice('Abrir em', 'albion_tab', '', [['', 'Última aba usada'], ['hoje', 'Hoje'], ['controles', 'Controles'], ['arquivos', 'Arquivos'], ['copiados', 'Copiados'], ['calculadora', 'Calculadora']])),
    ],
    notificacoes: () => [
      group(el('h3', { text: 'Notificações do sistema' }),
        note('A Agenda avisa compromissos e lembretes pelo Centro de Notificações do macOS. Para permitir, silenciar ou mudar o estilo, use Ajustes do Sistema › Notificações › Excalibur.'),
        el('div', { class: 'row' }, el('button', { class: 'btn', text: 'Enviar uma notificação de teste', onclick: () => invoke('notify_test').then(() => toast('Enviada. Se não apareceu, libere o Excalibur nos Ajustes do Sistema.')).catch((e) => toast(errMsg(e), true)) }))),
      group(el('h3', { text: 'Dentro do Excalibur' }),
        note('Avisos rápidos (salvo, copiado, download concluído) aparecem no canto da tela e somem sozinhos. Nenhum aviso sai do seu computador.')),
    ],
    privacidade: () => [
      group(el('h3', { text: 'Sem telemetria' }),
        note('O Excalibur não envia estatísticas, relatórios de erro nem identificadores. A rede só é usada quando você pede: abrir uma página, buscar a previsão, sincronizar e-mail ou mensagens.')),
      group(el('h3', { text: 'Histórico' }),
        el('div', { class: 'st-row' }, el('span', { style: 'flex:1', text: 'Histórico de navegação da Avalon' }),
          el('button', { class: 'btn', text: 'Apagar…', onclick: async () => { if (await confirmBox('Apagar todo o histórico de navegação? Isso não pode ser desfeito.', { ok: 'Apagar' })) invoke('history_clear').then(() => toast('Histórico apagado.')).catch((e) => toast(errMsg(e), true)); } })),
        el('div', { class: 'st-row' }, el('span', { style: 'flex:1', text: 'Lista de downloads (os arquivos ficam)' }),
          el('button', { class: 'btn', text: 'Limpar', onclick: () => invoke('downloads_clear').then(() => toast('Lista de downloads limpa.')).catch((e) => toast(errMsg(e), true)) }))),
      group(el('h3', { text: 'Proteções' }),
        el('div', { class: 'row', style: 'flex-wrap:wrap' },
          el('button', { class: 'btn', text: 'Abrir o Escudo (bloqueios e Tor)', onclick: () => openApp('privacy') }),
          el('button', { class: 'btn', text: 'Abrir o Cofre', onclick: () => openApp('vault') }))),
    ],
    arquivos: () => {
      const lugar = el('div', { class: 'col' });
      import('./arquivos.js').then((m) => lugar.append(m.arquivos(openApp))).catch((e) => toast(errMsg(e), true));
      return [lugar];
    },
    conta: () => [group(...accountSection()), group(...contasSection())],
    rede: () => [
      group(el('h3', { text: 'Nova (IA)' }),
        el('button', { class: 'btn', text: 'Modelos e APIs', onclick: () => openApp('ai', { payload: { configurar: true } }) })),
      group(el('h3', { text: 'Tavola' }),
        field('Servidor STUN das chamadas', 'call_stun', 'text', 'Opcional. Sem ele, as chamadas conectam só na mesma rede (ou com IPv6). O STUN vê apenas os endereços IP.')),
      group(el('h3', { text: 'Previsão do tempo (Avalon)' }),
        field('Cidade', 'weather_city', 'text', 'Vazio = previsão desligada. Só o nome da cidade é enviado ao Open-Meteo.')),
      group(el('h3', { text: 'Tor' }),
        note('O Tor é ligado e conferido no Escudo. Com ele ativo, a Avalon, a previsão e a verificação de atualização passam pela rede Tor.'),
        el('button', { class: 'btn', text: 'Abrir o Escudo', onclick: () => openApp('privacy') })),
    ],
    sobre: () => {
      const out = el('div', { class: 'col st-update', 'aria-live': 'polite' });
      const about = el('div', { class: 'col', style: 'gap:2px' });
      invoke('system_about').then((a) => about.append(
        el('span', { text: `Versão ${a.version} · ${a.os === 'macos' ? 'macOS' : a.os} (${a.arch === 'aarch64' ? 'Apple Silicon' : a.arch})` }),
        note('Módulos: ' + (a.features.join(', ') || 'básico')))).catch(() => {});
      if (wantCheck) { wantCheck = false; setTimeout(() => checkUpdate(out), 0); }
      return [
        group(el('div', { class: 'st-hero' }, el('img', { src: 'assets/excalibur-os.svg', alt: '', width: '72', height: '72' }),
          el('div', { class: 'col', style: 'gap:4px' }, el('strong', { style: 'font-size:18px', text: 'Excalibur OS' }), about))),
        group(el('h3', { text: 'Atualização de software' }),
          note('A verificação só acontece quando você pede: consulta a última versão publicada no GitHub.'),
          el('div', {}, el('button', { class: 'btn', text: 'Verificar agora', onclick: () => checkUpdate(out) })), out),
        group(el('h3', { text: 'Nossos compromissos' }), el('ul', { class: 'st-pledges' },
          el('li', {}, el('strong', { text: 'Gratuito de verdade' }), el('span', { text: 'Sem anúncios e sem assinatura.' })),
          el('li', {}, el('strong', { text: 'Seus dados são seus' }), el('span', { text: 'Tudo fica neste computador, e não há telemetria. Só sai daqui o que você mesmo pedir.' })),
          el('li', {}, el('strong', { text: 'Segredos bem guardados' }), el('span', { text: 'Senhas e chaves ficam no Cofre, protegidas com criptografia forte (Argon2id + AES-256-GCM).' })))),
      ];
    },
  };

  function pintarLista() {
    const achadas = achar(busca);
    clear(lista).append(...achadas.map(([k, n, d]) => el('button', { type: 'button', class: 'st-nav-btn' + (sec === k ? ' on' : ''), 'aria-current': sec === k ? 'page' : null,
      onclick: () => { sec = k; paint(); box.parentElement.scrollTop = 0; } }, icon(d), el('span', { text: n }))));
    if (!achadas.length) lista.append(el('div', { class: 'st-nav-vazio lado-some', role: 'status', text: 'Nenhum ajuste com esse nome.' }));
  }
  const conteudo = () => [el('h2', { text: SECTIONS.find(([k]) => k === sec)[1] }), ...PAGES[sec]()];
  /** Com busca, marca as linhas da seção que têm o termo e rola até a primeira. */
  let marcado = '';
  function marcarAchados() {
    const n = normalizar(busca); if (!n || marcado === sec + '\n' + n) return; // salvar um ajuste repinta: não rola de novo
    marcado = sec + '\n' + n;
    const linhas = [...box.querySelectorAll('.st-row, .st-group > label.col, .st-group > .col, .st-group > h3')].filter((x) => normalizar(x.textContent).includes(n));
    linhas.forEach((x) => x.classList.add('st-hit'));
    linhas[0]?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    setTimeout(() => linhas.forEach((x) => x.classList.remove('st-hit')), 1800);
  }
  function paint() {
    if (!nav.contains(buscaBox)) nav.append(nav.botaoEncolher, buscaBox, lista);
    pintarLista();
    clear(box).append(...conteudo());
    marcarAchados();
  }
  paint();
}
export function onOpen(opts) { if (opts?.payload?.section) current?.go(opts.payload.section, opts.payload.check); }
export function unmount() { current = null; }
document.addEventListener('exc-modo', () => current?.modo?.());
