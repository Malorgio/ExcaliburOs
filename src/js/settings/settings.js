// Configurações: valores validados no Rust (settings_set). Segredos (chave de API) NÃO ficam aqui.
import { invoke } from '../api.js';
import { el, clear, toast, errMsg, fmtBytes } from '../util.js';

export async function mount(root) {
  let s = await invoke('settings_get');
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

  function paint() {
    clear(box);
    box.append(el('h2', { text: 'Ajustes' }),
      el('h3', { text: 'Aparência' }),
      el('label', { class: 'col' }, el('span', { text: 'Tema' }),
        el('select', { 'aria-label': 'Tema', onchange: (e) => save({ theme: e.target.value }) },
          ...[['auto', 'Automático (segue o sistema)'], ['light', 'Claro'], ['dark', 'Escuro']].map(([v, n]) => el('option', { value: v, text: n, selected: s.theme === v })))),
      el('div', { class: 'col' }, el('span', { text: 'Cor de destaque' }),
        el('div', { class: 'row' },
          el('input', { type: 'color', value: /^#[0-9a-fA-F]{6}$/.test(s.accent) ? s.accent : '#536F96', 'aria-label': 'Cor de destaque', onchange: (e) => save({ accent: e.target.value }) }),
          el('button', { class: 'btn', text: 'Usar a cor do tema', disabled: !s.accent, onclick: () => save({ accent: '' }) }))),
      el('label', { class: 'col' }, el('span', { text: 'Papel de parede' }),
        el('select', { 'aria-label': 'Papel de parede', onchange: (e) => save({ wallpaper: e.target.value }) },
          ...[['grid', 'Pontos'], ['plain', 'Cor sólida']].map(([v, n]) => el('option', { value: v, text: n, selected: s.wallpaper === v })))),
      el('div', { class: 'col' }, el('span', { text: 'Cor do fundo' }),
        el('div', { class: 'row' },
          el('input', { type: 'color', value: /^#[0-9a-fA-F]{6}$/.test(s.desktop_color) ? s.desktop_color : getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#17191d', 'aria-label': 'Cor do fundo', onchange: (e) => save({ desktop_color: e.target.value }) }),
          el('button', { class: 'btn', text: 'Usar a cor do tema', disabled: !s.desktop_color, onclick: () => save({ desktop_color: '' }) })),
        el('span', { class: 'muted', style: 'font-size:11px', text: 'Vale para os dois papéis de parede; em Pontos, os pontos ficam por cima da cor.' })),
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
