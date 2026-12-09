// Camelot: gestão da empresa (ERP + CRM) num app só, no padrão do Escritório (decisão #144). Abre na grade de módulos;
// escolher um módulo troca o conteúdo da mesma janela e o botão "Camelot" da coluna volta à grade. Várias janelas ao
// mesmo tempo: todo estado fica no `mount` (por janela), nunca no módulo.
// Os módulos CRM e Marketing montam a tela do antigo Hub (modulos/crm/hub.js); Vendas, Financeiro, RH e Configurações,
// a do antigo Operador (modulos/gestao/operador.js), cada um com só as suas seções. Os dados e os comandos Rust são os
// mesmos. As pastas mudaram para dentro do Camelot na decisão #150; os nomes dos arquivos ficaram.
import { el, clear, toast, errMsg } from '../util.js';
import * as wm from '../windows/wm.js';
import { prontos, modulo, moduloDe, destino } from './camelot-core.js';

const TELAS = {
  hub: () => import('./modulos/crm/hub.js'),
  ops: () => import('./modulos/gestao/operador.js'),
  contatos: () => import('./modulos/contatos/contatos.js'),
  estoque: () => import('./modulos/estoque/estoque.js'),
  compras: () => import('./modulos/compras/compras.js'),
  faturamento: () => import('./modulos/faturamento/faturamento.js'),
  pdv: () => import('./modulos/pdv/pdv.js'),
};
/** Módulo aberto em cada janela (id da janela → id do módulo), para os módulos `unico`. */
const ABERTOS = new Map();

const svg = (d) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = d; // SVG estático de camelot-core.js, nunca texto externo
  return s;
};

export async function mount(root, ctx) {
  const box = el('div', { class: 'camelot' });
  root.append(box);
  const janela = ctx.win.id;
  let atual = null; // { id, ctrl }
  let fechada = false, vez = 0;

  // pedidos dos módulos para os ids antigos ('hub', 'ops') ficam nesta janela; o resto segue para o sistema
  const ctxModulo = (payload) => ({
    ...ctx, payload,
    openApp: (id, o = {}) => ((id === 'hub' || id === 'ops') ? abrir(moduloDe(id, o.payload?.section || 'inicio'), o.payload || {}) : ctx.openApp?.(id, o)),
  });
  const desligar = () => { try { atual?.ctrl?.off?.(); } catch { /* já solto */ } atual = null; ABERTOS.delete(janela); };

  async function abrir(id, payload = {}) {
    const m = modulo(id);
    if (!m) return home();
    if (m.unico) {
      const outra = [...ABERTOS].find(([w, mod]) => mod === m.id && w !== janela)?.[0];
      if (outra && wm.get(outra)) { toast(`${m.nome} já está aberto em outra janela do Camelot.`); wm.focus(outra); return; }
    }
    // já aberto aqui: só navega (mantém busca, filtros e a ficha em edição das outras seções)
    if (atual?.id === m.id && payload.section && Object.keys(payload).every((k) => k === 'section')) return void atual.ctrl?.go?.(payload.section);
    const minha = ++vez;
    desligar();
    ctx.win.setTitle(m.nome);
    const host = el('div', { class: 'cm-modulo', 'data-modulo': m.id });
    clear(box).append(host);
    ABERTOS.set(janela, m.id);
    const opcoes = {
      secoes: m.secoes, titulo: m.nome, rotulos: m.rotulos, lado: 'camelot', voltar: () => home(),
      fora: (base, secao, p = {}) => abrir(moduloDe(base, secao), { section: secao, ...p }),
    };
    let ctrl = null;
    try { ctrl = await (await TELAS[m.base]()).montar(host, ctxModulo(payload), opcoes); }
    catch (e) { toast(`${m.nome} não abriu: ${errMsg(e)}`, true); if (minha === vez) home(); return; }
    // fechou a janela ou trocou de módulo enquanto este carregava
    if (fechada || minha !== vez) { try { ctrl?.off?.(); } catch { /* nada */ } return; }
    atual = { id: m.id, ctrl };
  }

  function home() {
    vez++;
    desligar();
    ctx.win.setTitle('');
    clear(box).append(el('div', { class: 'office-home cm-home' },
      el('h2', { text: 'Camelot' }),
      el('p', { class: 'muted', text: 'A gestão da empresa num lugar só: clientes, vendas, caixa, faturas, compras, estoque, financeiro, pessoas e marketing. Tudo fica neste computador.' }),
      el('div', { class: 'office-grid' }, ...prontos().map((m) => el('button', {
        class: 'office-tile', 'aria-label': `Abrir ${m.nome}`, onclick: () => abrir(m.id),
      }, svg(m.icone), el('strong', { text: m.nome }), el('span', { class: 'muted', text: m.desc }))))));
  }

  // menu da janela (maximizada) e da Dock: trocar de módulo sem voltar à grade
  ctx.menus = () => [{ label: 'Módulos', items: [{ label: 'Todos os módulos', action: () => home() }, 'sep',
    ...prontos().map((m) => ({ label: m.nome, checked: atual?.id === m.id, action: () => abrir(m.id) }))] }];
  ctx.camelot = {
    abrir: (payload) => { const d = destino(payload); return d.modulo ? abrir(d.modulo, d.payload) : home(); },
    fechar: () => { fechada = true; desligar(); },
  };
  return ctx.camelot.abrir(ctx.payload);
}

/** Janela já aberta recebendo um pedido (os ids antigos 'hub' e 'ops' reaproveitam a janela; ver wm.js). */
export function onOpen(opts, ctx) { if (opts?.payload) ctx?.camelot?.abrir(opts.payload); }
export function unmount(ctx) { ctx?.camelot?.fechar(); }
