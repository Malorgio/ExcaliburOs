// Guia (decisão #136): ajuda pesquisável dentro do app. Primeiros passos conferidos de verdade (senha e Cofre), janelas e
// mesas, atalhos, privacidade, o que cada app faz e os limites conhecidos. Conteúdo e busca em guia-core.js.
// Abre pelo Merlim, pela busca (⌘K), pelo menu Sistema da Albion e com ⌘? (⌘⇧/). Nada de rede; nenhum timer.
import { invoke } from '../api.js';
import { el, clear, encolhivel } from '../util.js';
import { APPS } from '../windows/registry.js';
import { TOPICOS, itensApps, buscar, progresso, CONFERIVEIS } from './guia-core.js';

let atual = null;

export async function mount(root, ctx) {
  let sec = topicoValido(ctx?.payload?.topico) || 'comecar';
  let termo = '';
  const feitos = new Set();
  const topicos = () => TOPICOS.map((tp) => (tp.id === 'apps' ? { ...tp, itens: itensApps(APPS) } : tp));

  const nav = el('nav', { class: 'st-nav gu-nav', 'aria-label': 'Tópicos do Guia' });
  encolhivel(nav, 'guia', 'os tópicos', { icones: true });
  const busca = el('input', { type: 'search', class: 'gu-busca', placeholder: 'Buscar no Guia', 'aria-label': 'Buscar no Guia', autocomplete: 'off' });
  const corpo = el('div', { class: 'gu-corpo', 'aria-live': 'polite' });
  const conteudo = el('div', { class: 'gu-conteudo' }, el('div', { class: 'gu-topo' }, busca), corpo);
  root.append(el('div', { class: 'gu' }, nav, conteudo));

  const svg = (d) => { const v = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); v.setAttribute('viewBox', '0 0 24 24'); v.setAttribute('aria-hidden', 'true'); v.innerHTML = d; return v; }; // SVG estático
  const abrir = (a) => ctx.openApp(a.app, a.payload ? { payload: a.payload } : undefined);

  function item(it, tp) {
    const conferivel = tp.id === 'comecar' && CONFERIVEIS.includes(it.id), feito = conferivel && feitos.has(it.id);
    const nomeApp = it.abrir ? (APPS[it.abrir.app]?.title || '') : '';
    return el('article', { class: 'gu-item' + (feito ? ' feito' : ''), 'data-id': it.id || null },
      el('div', { class: 'gu-item-cab' },
        conferivel ? el('span', { class: 'gu-marca', role: 'img', 'aria-label': feito ? 'Feito' : 'A fazer' }, feito ? svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>') : '') : null,
        el('h3', { text: it.t }),
        it.kbd ? el('kbd', { class: 'gu-kbd', text: it.kbd }) : null),
      it.texto ? el('p', { text: it.texto }) : null,
      it.abrir && !feito ? el('button', { class: 'btn', type: 'button', text: tp.id === 'apps' ? 'Abrir' : `Abrir ${nomeApp}`, 'aria-label': `Abrir ${nomeApp}: ${it.t}`, onclick: () => abrir(it.abrir) }) : null);
  }

  function secao(tp, comTitulo) {
    const p = tp.id === 'comecar' ? progresso(tp.itens, feitos) : null;
    return el('section', { class: 'gu-secao gu-' + tp.id, 'aria-labelledby': 'gu-t-' + tp.id },
      el('h2', { id: 'gu-t-' + tp.id, class: comTitulo ? '' : 'gu-titulo-sec', text: tp.titulo }),
      p ? el('p', { class: 'gu-prog muted', text: `${p.feitos} de ${p.total} conferidos neste computador` }) : null,
      el('div', { class: tp.id === 'atalhos' ? 'gu-lista gu-teclas' : 'gu-lista' }, ...tp.itens.map((it) => item(it, tp))));
  }

  function paint() {
    clear(nav).append(nav.botaoEncolher, ...TOPICOS.map((tp) => el('button', {
      type: 'button', class: 'st-nav-btn gu-nav-btn' + (sec === tp.id && !termo ? ' on' : ''), 'aria-current': sec === tp.id && !termo ? 'page' : null, 'aria-label': tp.titulo,
      onclick: () => { sec = tp.id; termo = ''; busca.value = ''; paint(); corpo.scrollTop = 0; },
    }, svg(tp.icone), el('span', { text: tp.titulo }))));
    const todos = topicos();
    if (termo.trim()) {
      const achados = buscar(todos, termo);
      clear(corpo).append(...(achados.length ? achados.map((tp) => secao(tp, true)) : [el('p', { class: 'gu-vazio muted', text: `Nada no Guia sobre "${termo.trim()}". Tente outra palavra, como "atalho", "senha" ou o nome de um app.` })]));
    } else clear(corpo).append(secao(todos.find((tp) => tp.id === sec), true));
  }

  busca.addEventListener('input', () => { termo = busca.value; paint(); });
  busca.addEventListener('keydown', (e) => { if (e.key === 'Escape' && busca.value) { e.stopPropagation(); busca.value = ''; termo = ''; paint(); } });

  // confere o que dá para conferir sem pedir nada: senha da sessão e Cofre criado
  const conferir = async () => {
    const [conta, cofre] = await Promise.allSettled([invoke('account_get'), invoke('bainha_status')]);
    feitos.clear();
    if (conta.value?.has_pin) feitos.add('senha');
    if (cofre.value?.existe) feitos.add('cofre');
    paint();
  };
  atual = { ir: (t) => { const v = topicoValido(t); if (v) { sec = v; termo = ''; busca.value = ''; } conferir(); }, conferir };
  paint();
  await conferir();
  if (!ctx?.payload?.topico) busca.focus({ preventScroll: true });
}

const topicoValido = (t) => (TOPICOS.some((tp) => tp.id === t) ? t : null);

// reaberto (já estava aberto): vai ao tópico pedido e confere de novo (o usuário pode ter acabado de criar a senha)
export function onOpen(opts) { atual?.ir(opts?.payload?.topico); }
export function unmount() { atual = null; }
