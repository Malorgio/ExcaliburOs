// Configurações: valores validados no Rust (settings_set). Segredos (chave de API) NÃO ficam aqui.
import { invoke } from '../api.js';
import { el, clear, toast, errMsg, fmtBytes, ask } from '../util.js';
import { setAccount, initials, lock } from '../desktop/lock.js';
import { WALLPAPERS, wallpaperUrl } from '../desktop/wallpapers.js';

/** Grade de miniaturas de papel de parede; `lock_wallpaper` ganha "Igual à mesa". */
function wpPicker(label, key, cur, save) {
  const opts = [...(key === 'lock_wallpaper' ? [{ id: '', name: 'Igual à mesa' }] : []), ...WALLPAPERS];
  const grid = el('div', { class: 'wp-pick', role: 'radiogroup', 'aria-label': label },
    ...opts.map((w) => el('button', {
      type: 'button', role: 'radio', 'aria-checked': String(cur === w.id), class: 'wp-opt' + (cur === w.id ? ' on' : ''),
      title: w.name, onclick: () => save({ [key]: w.id }),
    }, el('span', { class: 'wp-thumb t-' + (w.id || 'same'), style: w.img ? `background-image:url("${wallpaperUrl(w.id)}")` : '' }), el('span', { class: 'wp-name', text: w.name }))));
  return el('div', { class: 'col' }, el('span', { text: label }), grid);
}

export async function mount(root) {
  let s = await invoke('settings_get');
  let acc = await invoke('account_get');
  let sys = null;
  try { sys = await invoke('system_stats'); } catch { /* opcional */ }
  const box = el('div', { class: 'page col', style: 'max-width:560px' });
  root.append(box);

  const save = async (patch) => {
    try { s = await invoke('settings_set', { patch }); document.dispatchEvent(new CustomEvent('exc-apply', { detail: s })); toast('Salvo.'); } catch (e) { toast(errMsg(e), true); }
    paint();
  };
  const field = (label, key, type = 'text', hint) => {
    const i = el('input', { type, value: String(s[key] ?? ''), style: 'width:100%', 'aria-label': label });
    i.addEventListener('change', () => save({ [key]: type === 'number' ? Number(i.value) : i.value }));
    return el('label', { class: 'col' }, el('span', { text: label }), i, hint ? el('span', { class: 'muted', style: 'font-size:11px', text: hint }) : null);
  };
  const toggle = (label, key) => el('label', { class: 'row' }, el('input', { type: 'checkbox', checked: s[key] ? true : null, onchange: (e) => save({ [key]: e.target.checked }) }), el('span', { text: label }));

  // ---------- Conta (perfil local + PIN). Os dados ficam no seu computador; o PIN é guardado só como hash.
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
    return p == null ? null : p.trim();
  }
  async function setPin() {
    const current = acc.has_pin ? await askPin('PIN atual') : null;
    if (acc.has_pin && current == null) return;
    const p1 = await askPin('Novo PIN (4 a 8 números)'); if (p1 == null) return;
    const p2 = await askPin('Repita o novo PIN'); if (p2 == null) return;
    if (p1 !== p2) { toast('Os PINs não conferem.', true); return; }
    try { acc = await invoke('pin_set', { current, pin: p1 }); setAccount(acc); toast(current ? 'PIN trocado.' : 'PIN definido. O Excalibur vai pedir o PIN ao abrir.'); } catch (e) { toast(errMsg(e), true); }
    paint();
  }
  async function clearPin() {
    const current = await askPin('PIN atual para remover o bloqueio'); if (current == null) return;
    try { acc = await invoke('pin_clear', { current }); setAccount(acc); toast('Bloqueio com PIN removido.'); } catch (e) { toast(errMsg(e), true); }
    paint();
  }
  const accountSection = () => [
    el('h3', { text: 'Conta' }),
    el('div', { class: 'row', style: 'gap:12px;align-items:center' },
      el('div', { class: 'acc-avatar', 'aria-hidden': 'true', text: initials(acc.name) }),
      el('div', { class: 'col', style: 'gap:2px' }, el('strong', { text: acc.name || 'Sem nome' }), el('span', { class: 'muted', style: 'font-size:12px', text: [acc.email, acc.phone].filter(Boolean).join(' · ') || 'Preencha abaixo' }))),
    accField('Nome', 'name', { maxlength: '80', autocomplete: 'name' }),
    accField('E-mail', 'email', { type: 'email', autocomplete: 'email' }),
    accField('Telefone (com DDD)', 'phone', { type: 'tel', autocomplete: 'tel', placeholder: '+55 11 98765-4321' }),
    el('span', { class: 'muted', style: 'font-size:11px', text: 'Usados pelo Courier (remetente), pelo Morse (seu número) e nos documentos. Ficam só neste computador.' }),
    el('div', { class: 'col' }, el('span', { text: 'Tela de bloqueio' }),
      el('div', { class: 'row' },
        el('button', { class: 'btn' + (acc.has_pin ? '' : ' primary'), text: acc.has_pin ? 'Trocar PIN' : 'Definir PIN', onclick: setPin }),
        acc.has_pin ? el('button', { class: 'btn', text: 'Remover PIN', onclick: clearPin }) : null,
        acc.has_pin ? el('button', { class: 'btn', text: 'Bloquear agora', onclick: () => lock() }) : null)),
    el('label', { class: 'col' }, el('span', { text: 'Bloquear depois de parado' }),
      el('select', { 'aria-label': 'Bloquear depois de parado', disabled: !acc.has_pin, onchange: (e) => saveAcc({ lockMin: Number(e.target.value) }) },
        ...[[0, 'Nunca (só ao abrir e pelo menu)'], [1, '1 minuto'], [5, '5 minutos'], [10, '10 minutos'], [15, '15 minutos'], [30, '30 minutos'], [60, '1 hora']]
          .map(([v, n]) => el('option', { value: String(v), text: n, selected: acc.lock_min === v })))),
    el('span', { class: 'muted', style: 'font-size:11px', text: 'O bloqueio protege o acesso à interface. Para proteger os arquivos em disco, use o Cofre e o FileVault do macOS.' }),
  ];

  function paint() {
    clear(box);
    box.append(el('h2', { text: 'Ajustes' }),
      ...accountSection(),
      el('h3', { text: 'Aparência' }),
      el('label', { class: 'col' }, el('span', { text: 'Tema' }),
        el('select', { 'aria-label': 'Tema', onchange: (e) => save({ theme: e.target.value }) },
          ...[['auto', 'Automático (segue o sistema)'], ['light', 'Claro'], ['dark', 'Escuro']].map(([v, n]) => el('option', { value: v, text: n, selected: s.theme === v })))),
      el('div', { class: 'col' }, el('span', { text: 'Cor de destaque' }),
        el('div', { class: 'row' },
          el('input', { type: 'color', value: /^#[0-9a-fA-F]{6}$/.test(s.accent) ? s.accent : '#536F96', 'aria-label': 'Cor de destaque', onchange: (e) => save({ accent: e.target.value }) }),
          el('button', { class: 'btn', text: 'Usar a cor do tema', disabled: !s.accent, onclick: () => save({ accent: '' }) }))),
      wpPicker('Papel de parede da mesa', 'wallpaper', s.wallpaper || 'grid', save),
      wpPicker('Tela de bloqueio', 'lock_wallpaper', s.lock_wallpaper || '', save),
      el('div', { class: 'col' }, el('span', { text: 'Cor do fundo' }),
        el('div', { class: 'row' },
          el('input', { type: 'color', value: /^#[0-9a-fA-F]{6}$/.test(s.desktop_color) ? s.desktop_color : getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#17191d', 'aria-label': 'Cor do fundo', onchange: (e) => save({ desktop_color: e.target.value }) }),
          el('button', { class: 'btn', text: 'Usar a cor do tema', disabled: !s.desktop_color, onclick: () => save({ desktop_color: '' }) })),
        el('span', { class: 'muted', style: 'font-size:11px', text: 'Vale para Pontos e Cor sólida; em Pontos, os pontos ficam por cima da cor.' })),
      el('h3', { text: 'Dock' }),
      el('label', { class: 'col' }, el('span', { text: 'Posição' }),
        el('select', { 'aria-label': 'Posição do Dock', onchange: (e) => save({ dock_position: e.target.value }) },
          ...[['bottom', 'Embaixo (padrão)'], ['left', 'À esquerda'], ['right', 'À direita']].map(([v, n]) => el('option', { value: v, text: n, selected: (s.dock_position || 'bottom') === v })))),
      toggle('Ocultar o Dock automaticamente', 'dock_autohide'),
      el('h3', { text: 'Navegador' }),
      field('Hibernar abas inativas após (segundos)', 'hibernate_secs', 'number', 'Abas ativas e com mídia tocando nunca hibernam.'),
      toggle('Iniciar com o Modo Limpo ligado', 'clean_mode_default'),
      el('h3', { text: 'Nova' }),
      field('Endpoint compatível com OpenAI', 'ai_endpoint', 'text', 'Padrão: Ollama local. Endereços fora do seu computador são marcados como externos no chat.'),
      field('Modelo', 'ai_model'),
      el('h3', { text: 'Uso de recursos (medido)' }),
      sys ? el('div', { class: 'card col' },
        el('div', { text: `Memória do processo principal: ${sys.rss_kb ? fmtBytes(sys.rss_kb * 1024) : 'indisponível'}` }),
        el('div', { text: `Abas: ${sys.tabs_live} ativas, ${sys.tabs_hibernated} hibernadas` }),
        el('div', { class: 'muted', style: 'font-size:11px', text: sys.note })) : el('div', { class: 'muted', text: 'Indisponível.' }));
  }
  paint();
}
export function unmount() {}
