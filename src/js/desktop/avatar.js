// Avatar das contas (decisão #116): um dos robôs que vêm com o Excalibur (assets/avatares, arquivos locais) ou as
// iniciais na cor da conta. O valor é validado também no Rust (contas::avatar_valido).
import { el, overlayHooks, abrirModal, fecharModal, usarCss } from '../util.js';
import { iniciaisDe } from './lock-core.js';

export const AVATARES = Array.from({ length: 9 }, (_, i) => `robo-${i}`);
export const avatarValido = (a) => AVATARES.includes(a);
export const avatarUrl = (a) => `assets/avatares/${a}.svg`;
const NOMES = ['Robô azul', 'Robô rosa', 'Robô verde', 'Robô astronauta', 'Robô menta', 'Robô lilás', 'Robô capacete', 'Robô lâmpada', 'Robô noturno'];
export const nomeAvatar = (a) => NOMES[AVATARES.indexOf(a)] || 'Iniciais';

/** Conteúdo do círculo do avatar: <img> do robô ou as iniciais (ou nada, se não houver nome). */
export function avatarConteudo(conta) {
  if (avatarValido(conta?.avatar)) return el('img', { class: 'av-robo', src: avatarUrl(conta.avatar), alt: '', draggable: 'false' });
  const ini = iniciaisDe(conta?.nome ?? conta?.name);
  return ini ? el('span', { text: ini }) : null;
}

/** Matiz estável para quem não escolheu cor (contatos, versões antigas do Arauto): o mesmo nome dá sempre a mesma. */
export const matizDe = (t) => [...String(t || '')].reduce((h, c) => (h * 31 + c.codePointAt(0)) % 360, 7);

/** Círculo da pessoa nos apps de equipe (Arauto, Fluxo): o robô da conta ou as iniciais na cor dela. `p`: {name, avatar, color}. */
export function avatarPessoa(p, { classe = '', dica = null } = {}) {
  return el('span', { class: `fx-avatar ${classe}`.trim(), style: `--av-cor:${p?.color || matizDe(p?.name)}`, title: dica, role: dica ? 'img' : null, 'aria-label': dica, 'aria-hidden': dica ? null : 'true' },
    avatarConteudo(p) || '?');
}

/** Diálogo com os 9 robôs e "Iniciais". Resolve com o avatar escolhido ('' = iniciais) ou null (cancelado). */
export function escolherAvatar(conta, titulo = 'Escolha o avatar') {
  return new Promise((resolve) => {
    const done = (v) => { fecharModal(overlay); document.removeEventListener('keydown', esc, true); resolve(v); };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    const opcao = (a) => el('button', {
      class: 'av-op' + ((conta?.avatar || '') === a ? ' on' : ''), type: 'button', role: 'radio', 'aria-checked': String((conta?.avatar || '') === a), 'aria-label': nomeAvatar(a),
      title: nomeAvatar(a), onclick: () => done(a),
    }, el('span', { class: 'av-circ', style: `--av-cor:${conta?.cor ?? 210}` }, avatarConteudo({ ...conta, avatar: a }) || el('span', { text: '•' })));
    const overlay = el('div', { class: 'share-overlay', onclick: (e) => { if (e.target === overlay) done(null); } },
      el('div', { class: 'card col', style: 'width:min(440px, calc(100vw - 32px))', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo },
        el('h3', { style: 'margin:0', text: titulo }),
        el('div', { class: 'av-grade', role: 'radiogroup', 'aria-label': 'Avatares' }, ...AVATARES.map(opcao), opcao('')),
        el('div', { class: 'row', style: 'justify-content:flex-end' }, el('button', { class: 'btn', text: 'Cancelar', onclick: () => done(null) }))));
    document.addEventListener('keydown', esc, true);
    usarCss('sob-demanda/avatar').then(() => abrirModal(overlay, { foco: overlay.querySelector('.av-op.on') || overlay.querySelector('.av-op') }));
  });
}
