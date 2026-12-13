// Moldura das suítes (Estúdio e Escritório, decisão #222): coluna à esquerda, no padrão do Camelot, para passar de um
// aplicativo a outro sem fechar nada. Cada documento aberto tem a própria área, que continua montada e só sai de vista:
// seleção, rolagem, zoom e desfazer ficam como estavam. Os editores só são carregados quando escolhidos.
import { el, clear, confirmBox, encolhivel, usarCss } from './util.js';
import { popMenu } from './desktop/menu.js';

const svg = (d) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = d; // SVG estático dos módulos, nunca texto externo
  return s;
};
const CASA = '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>';
const FECHAR = '<path d="M7 7l10 10M17 7L7 17"/>';

/**
 * cfg: { app, nome, ctx, modulos: [{ id, name, icon, desligado?: motivo, novo?: rótulo do menu }], varios?: vários documentos por
 *        aplicativo, abrir(id, path, area) → editor { isDirty, fechar?|destruir?, focus?, ativar? }, inicio(no) }
 * `area`: { host, titulo(t), sair(), viva() } do documento que está abrindo.
 */
export function criarSuite(box, cfg) {
  usarCss('sob-demanda/suite');
  box.classList.add('su');
  const { ctx } = cfg, L = []; // documentos abertos, na ordem em que nasceram
  let atual = null, usos = 0, fechada = false;
  const lado = el('nav', { class: 'st-nav su-lado', 'aria-label': `Aplicativos do ${cfg.nome}` });
  const palco = el('div', { class: 'su-palco' });
  box.append(lado, palco);
  encolhivel(lado, cfg.app, 'os aplicativos', { icones: true });

  // com um documento aberto quem precisa do espaço é ele: a coluna fica só com os ícones na janela estreita (#244)
  const medir = () => { const w = box.clientWidth; if (w) lado.apertar(w < (atual ? 900 : 640)); };
  const ro = new ResizeObserver(() => requestAnimationFrame(medir)); ro.observe(box);

  const de = (id) => L.filter((x) => x.modulo === id);
  const ultimo = (id) => de(id).sort((a, b) => b.uso - a.uso)[0] || null;
  const sujo = (x) => { try { return !!x.editor?.isDirty?.(); } catch { return false; } };
  const nomeDe = (x) => x.titulo.replace(/^• | •$/g, '') || (x.editor ? 'Sem documento' : 'Abrindo…');

  function pintar() {
    if (fechada) return;
    const foco = lado.contains(document.activeElement) ? document.activeElement.dataset.alvo : null;
    const item = (m) => {
      const ab = de(m.id), aqui = atual?.modulo === m.id;
      const b = el('button', {
        type: 'button', class: 'st-nav-btn' + (aqui ? ' on' : ''), 'data-alvo': m.id, 'data-modulo': m.id, disabled: !!m.desligado, title: m.desligado || null,
        'aria-current': aqui ? 'page' : null, 'aria-label': ab.length ? `${m.name}, ${ab.length === 1 ? 'aberto' : `${ab.length} abertos`}` : m.name,
        onclick: () => ir(m.id), oncontextmenu: (e) => { e.preventDefault(); e.stopPropagation(); menuDe(m, e); },
      }, svg(m.icon), el('span', { text: m.name }), ab.length ? el('i', { class: 'su-ponto', 'aria-hidden': 'true' }) : null);
      return [b, ...ab.map((x) => el('div', { class: 'su-doc' + (x === atual ? ' on' : '') },
        el('button', { type: 'button', class: 'su-nome lado-so-aberta', 'data-alvo': 'd' + x.id, title: nomeDe(x), 'aria-current': x === atual ? 'true' : null,
          'aria-label': `${nomeDe(x)}${sujo(x) ? ', não salvo' : ''}`, onclick: () => mostrar(x) }, el('span', { text: nomeDe(x) }), sujo(x) ? el('i', { class: 'su-sujo', 'aria-hidden': 'true' }) : null),
        el('button', { type: 'button', class: 'su-x lado-so-aberta', 'data-alvo': 'x' + x.id, 'aria-label': `Fechar ${nomeDe(x)}`, title: 'Fechar', onclick: () => fechar(x) }, svg(FECHAR))))];
    };
    clear(lado).append(lado.botaoEncolher,
      el('button', { type: 'button', class: 'st-nav-btn' + (atual ? '' : ' on'), 'data-alvo': 'inicio', 'aria-current': atual ? null : 'page', onclick: () => inicio() }, svg(CASA), el('span', { text: 'Início' })),
      el('div', { class: 'st-nav-title', text: 'Aplicativos' }), ...cfg.modulos.flatMap(item));
    if (foco) [...lado.querySelectorAll('[data-alvo]')].find((b) => b.dataset.alvo === foco)?.focus();
  }
  function menuDe(m, e) {
    const ab = de(m.id);
    popMenu(e.clientX, e.clientY, [
      ...(cfg.varios && !m.desligado ? [{ label: m.novo || `Novo ${m.name}`, action: () => novo(m.id) }, ab.length ? 'sep' : null] : []),
      ...ab.map((x) => ({ label: `Fechar ${nomeDe(x)}`, action: () => fechar(x) })),
    ].filter(Boolean));
  }

  /** Traz um documento para a frente (ou nenhum: a tela inicial). */
  function trocar(x) {
    atual = x;
    for (const y of L) { y.host.inert = y !== x; y.host.classList.toggle('su-fora', y !== x); }
    for (const y of L) if (y !== x) y.editor?.ativar?.(false); // quem sai devolve o menu antes de quem entra pegar
    x?.editor?.ativar?.(true);
    box.excEditor = x?.editor || null;
    palco.querySelector(':scope > .office-home')?.remove();
    if (x) { x.uso = ++usos; ctx.win.setTitle(x.titulo); } else ctx.win.setTitle('');
    pintar(); medir();
  }
  function mostrar(x) { trocar(x); x.editor?.focus?.(); }
  function inicio() { trocar(null); const no = el('div', { class: 'office-home' }); palco.append(no); cfg.inicio(no); }
  /** O aplicativo: volta ao documento usado por último nele ou abre um novo. */
  const ir = (id) => { const x = ultimo(id); return x ? mostrar(x) : novo(id); };

  async function novo(id, path = null) {
    const antes = atual, x = { id: ++usos, modulo: id, titulo: '', editor: null, uso: 0, host: el('div', { class: 'su-area', 'data-modulo': id }) };
    x.host.append(el('p', { class: 'muted su-espera', role: 'status', text: 'Abrindo…' }));
    palco.append(x.host); L.push(x); trocar(x);
    const viva = () => !fechada && L.includes(x);
    let ed = null;
    try {
      ed = await cfg.abrir(id, path, { host: x.host, sair: () => fechar(x), viva,
        titulo: (t) => { x.titulo = t || ''; if (!viva()) return; if (atual === x) ctx.win.setTitle(x.titulo); pintar(); } });
    } catch (e) { cfg.falhou?.(id, e); }
    if (!ed || !viva()) { // não abriu, ou foi fechado enquanto carregava
      (ed?.fechar || ed?.destruir)?.call(ed);
      if (viva()) { tirar(x); if (antes && L.includes(antes)) mostrar(antes); else inicio(); }
      return null;
    }
    x.editor = ed;
    if (atual === x) { box.excEditor = ed; ed.focus?.(); } else ed.ativar?.(false); // trocou de aplicativo enquanto abria
    pintar();
    return x;
  }
  const tirar = (x) => { const i = L.indexOf(x); if (i >= 0) L.splice(i, 1); x.host.remove(); };
  async function fechar(x) {
    if (sujo(x)) { if (atual !== x) mostrar(x); if (!(await confirmBox(`Fechar “${nomeDe(x)}” sem salvar as alterações?`, { ok: 'Fechar sem salvar', danger: true }))) return false; }
    if (!L.includes(x)) return true;
    (x.editor?.fechar || x.editor?.destruir)?.call(x.editor);
    const aqui = atual === x;
    tirar(x);
    if (!aqui) pintar();
    else { const y = ultimo(x.modulo) || [...L].sort((a, b) => b.uso - a.uso)[0]; if (y) mostrar(y); else inicio(); }
    return true;
  }

  // ao salvar ou editar, a marca de "não salvo" acompanha sem timer: confere quando o ponteiro ou o foco chega à coluna
  lado.addEventListener('pointerenter', pintar);

  ctx.beforeClose = async () => {
    const s = L.filter(sujo);
    if (!s.length) return true;
    return confirmBox(s.length === 1 ? `Fechar sem salvar as alterações de “${nomeDe(s[0])}”?` : `${s.length} documentos têm alterações não salvas: ${s.map(nomeDe).join(', ')}. Fechar sem salvar?`, { ok: 'Fechar sem salvar', danger: true });
  };
  ctx.menus = () => [{ label: 'Aplicativos', items: [{ label: 'Início', checked: !atual, action: inicio }, 'sep',
    ...cfg.modulos.filter((m) => !m.desligado).map((m) => ({ label: m.name, checked: atual?.modulo === m.id, action: () => ir(m.id) })),
    ...(L.length > 1 ? ['sep', ...L.map((x) => ({ label: nomeDe(x), checked: x === atual, action: () => mostrar(x) }))] : [])] }];

  const suite = {
    novo, ir, inicio, fechar, abertos: () => L.slice(), atual: () => atual,
    /** ⌘W: fecha o documento da frente quando há outros abertos; com um só, quem fecha é a janela. */
    fecharAtual: () => (atual && L.length > 1 ? (fechar(atual), true) : false),
    destruir() { fechada = true; ro.disconnect(); for (const x of L.splice(0)) (x.editor?.fechar || x.editor?.destruir)?.call(x.editor); },
  };
  box.excSuite = suite;
  return suite;
}
