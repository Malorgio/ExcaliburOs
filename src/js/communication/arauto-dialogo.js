// Caixa de diálogo do Arauto (convite, perfil, servidor, canais) e o campo com rótulo.
import { el, abrirModal, fecharModal } from '../util.js';

/** Caixa de diálogo do Arauto (mesmo visual do confirmBox). `corpo` são nós; `ok()` devolve true para fechar. */
export function dialogo(titulo, corpo, { ok = 'Salvar', aoOk, extra = null, classe = '', aoFechar = null } = {}) {
  const fechar = () => { if (overlay.isConnected) aoFechar?.(); fecharModal(overlay); };
  const confirmar = async () => { if (await aoOk()) fechar(); };
  const overlay = el('div', { class: 'share-overlay', onclick: (e) => { if (e.target === overlay) fechar(); } },
    el('div', { class: `card col ar-dialogo ${classe}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo },
      el('h3', { style: 'margin:0', text: titulo }), ...corpo,
      el('div', { class: 'row', style: 'justify-content:flex-end' }, extra, el('div', { class: 'grow' }),
        el('button', { class: 'btn', text: aoOk ? 'Cancelar' : 'Fechar', onclick: fechar }), aoOk ? el('button', { class: 'btn primary', text: ok, onclick: confirmar }) : null)));
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') fechar();
    if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox' && aoOk) confirmar();
  });
  abrirModal(overlay);
  overlay.querySelector('input, textarea, button')?.focus();
  return fechar;
}
export const campo = (rotulo, input, dica) => el('label', { class: 'col', style: 'gap:4px' }, el('span', { class: 'muted', text: rotulo }), input, dica || null);
