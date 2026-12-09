// Camelot › Contatos: o cadastro único de parceiros (decisão #149). Contas do CRM e clientes/fornecedores de Vendas
// são o mesmo cadastro (op_parties); aqui a ficha edita nome, papéis, CPF/CNPJ, e-mail e telefone uma vez só, e o
// Rust leva os campos comuns à conta do CRM. As pessoas das contas (contatos do CRM) abrem no CRM.
// Seção "Possíveis duplicados": mesmo nome, sem CPF/CNPJ diferente; juntar é decisão do usuário (op_party_merge).
import { invoke } from '../../../api.js';
import { el, clear, toast, errMsg, confirmBox, encolhivel, usarCss } from '../../../util.js';
import { unificar, filtrarContatos, possiveisDuplicados } from '../../camelot-core.js';
import { editarParceiro, formDialog } from '../gestao/operador.js';
import { fmtDoc, rotuloPapeis } from '../gestao/operador-core.js';
import { pintarNav, menuDaLinha } from '../comum.js';

const SECOES = [
  ['todos', 'Todos os contatos', '<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="10" r="2.6"/><path d="M8 17c.6-2 2.1-3 4-3s3.4 1 4 3"/>'],
  ['duplicados', 'Possíveis duplicados', '<rect x="3.5" y="6" width="11" height="13" rx="2"/><path d="M8 3.5h10.5a2 2 0 0 1 2 2V16"/>'],
];
const ABAS = [['todos', 'Todos'], ['empresas', 'Empresas'], ['pessoas', 'Pessoas'], ['clientes', 'Clientes'], ['fornecedores', 'Fornecedores']];
const PAPEL = { cliente: 'Cliente', prospect: 'Prospect', parceiro: 'Parceiro', fornecedor: 'Fornecedor', outro: 'Outro', contato: 'Contato' };
const MUDOU_HUB = 'exc-hub-changed';

/** opcoes: as mesmas do CRM e de Vendas ({ titulo, lado, voltar, fora }). `fora(base, secao, payload)` abre o dono. */
export async function montar(root, ctx, opcoes = {}) {
  await Promise.all([usarCss('operador'), usarCss('hub')]);
  const p0 = ctx?.payload || {};
  const S = { sec: p0.section === 'duplicados' ? 'duplicados' : 'todos', linhas: [], partes: new Map(), contas: new Map(), dups: [], q: '', aba: 'todos' };
  const nav = el('nav', { class: 'st-nav', 'aria-label': 'Seções de Contatos' });
  encolhivel(nav, opcoes.lado || 'camelot', 'as seções', { icones: true });
  const page = el('div', { class: 'page col st-page op-page hub-page' });
  root.append(el('div', { class: 'st op hub' }, nav, el('div', { class: 'st-scroll' }, page)));

  async function load() {
    try {
      const [hub, parties] = await Promise.all([invoke('hub_all'), invoke('op_parties')]);
      S.linhas = unificar(hub, parties);
      S.partes = new Map(parties.map((p) => [p.id, p]));
      S.contas = new Map((hub.accounts || []).map((a) => [a.id, a.name]));
      S.dups = possiveisDuplicados(parties);
    } catch (e) { toast(errMsg(e), true); }
  }
  const avisar = () => document.dispatchEvent(new CustomEvent(MUDOU_HUB));
  const go = (k) => { if (!SECOES.some(([x]) => x === k)) return; S.sec = k; paint(); };

  async function editar(l) {
    const p = l.onde.vendas && S.partes.get(l.onde.vendas.id);
    if (!p) return abrirCrm(l);
    if (await editarParceiro(p)) avisar(); // avisar recarrega esta tela, o CRM e Vendas abertos
  }
  const abrirCrm = (l) => opcoes.fora?.('hub', l.onde.crm?.kind === 'contato' ? 'contatos' : 'contas', { detail: l.onde.crm });
  const menu = (l) => [
    ...(l.onde.vendas ? [{ label: 'Editar cadastro…', action: () => editar(l) }] : []),
    ...(l.onde.crm ? [{ label: 'Abrir no CRM', action: () => abrirCrm(l) }] : []),
    ...(l.onde.vendas ? [{ label: 'Abrir em Vendas', action: () => opcoes.fora?.('ops', 'pessoas') }] : []),
  ];
  const chip = (text, cls) => el('span', { class: 'op-chip ' + (cls || ''), text });

  function pageTodos() {
    const lista = filtrarContatos(S.linhas, S.q, S.aba);
    const busca = el('input', { type: 'search', class: 'hub-search', placeholder: 'Buscar contatos', value: S.q, 'aria-label': 'Buscar contatos' });
    busca.addEventListener('input', () => { S.q = busca.value; const pos = busca.selectionStart; paint(); const n = page.querySelector('.hub-search'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } });
    const linhas = lista.map((l) => el('div', { class: 'op-tr click', role: 'row', tabindex: '0', onclick: () => editar(l),
      onkeydown: (e) => { if (e.key === 'Enter') editar(l); }, oncontextmenu: (e) => { e.preventDefault(); menuDaLinha(e, menu(l)); } },
    el('span', { class: 'col', style: 'gap:0' }, el('strong', { text: l.nome }), l.empresa && S.contas.get(l.empresa) ? el('span', { class: 'muted', style: 'font-size:11px', text: S.contas.get(l.empresa) }) : null),
    el('span', {}, ...l.papeis.map((p) => chip(PAPEL[p] || p))),
    el('span', { text: l.email }), el('span', { text: l.telefone }),
    el('span', { class: 'muted', text: [l.onde.crm ? 'CRM' : '', l.onde.vendas ? 'Vendas' : ''].filter(Boolean).join(' · ') })));
    return [
      el('div', { class: 'op-head' }, el('h2', { text: 'Contatos' }), el('div', { class: 'grow' }), busca,
        el('button', { class: 'btn primary', text: '+ Cadastro', onclick: async () => { if (await editarParceiro()) avisar(); } })),
      S.dups.length ? el('div', { class: 'op-hint', role: 'status' }, el('span', { class: 'grow', text: `${S.dups.length} ${S.dups.length === 1 ? 'grupo' : 'grupos'} de cadastros com o mesmo nome.` }),
        el('button', { class: 'btn', text: 'Ver possíveis duplicados', onclick: () => go('duplicados') })) : null,
      el('div', { class: 'seg', role: 'tablist' }, ...ABAS.map(([k, n]) => el('button', { role: 'tab', 'aria-selected': S.aba === k ? 'true' : 'false', class: S.aba === k ? 'on' : '', text: n, onclick: () => { S.aba = k; paint(); } }))),
      lista.length
        ? el('div', { class: 'op-table', role: 'table', style: '--grid:2fr 1.2fr 1.4fr 1fr .8fr' },
          el('div', { class: 'op-tr op-th', role: 'row' }, ...['Nome', 'Papel', 'E-mail', 'Telefone', 'Onde'].map((t) => el('span', { role: 'columnheader', text: t }))), ...linhas)
        : el('div', { class: 'empty op-empty', text: S.q ? 'Nada encontrado.' : 'Nenhum contato ainda. Cadastre aqui, em contas e contatos do CRM, ou em clientes e fornecedores de Vendas.' }),
      el('p', { class: 'muted op-legal', text: 'Um cadastro só para CRM e Vendas: mudar nome, CPF/CNPJ, e-mail ou telefone aqui muda nos dois. Clique para editar; botão direito para abrir no CRM ou em Vendas. Pessoas das contas abrem no CRM.' }),
    ];
  }

  async function juntar(grupo) {
    const opcoesFica = grupo.map((p) => [p.id, `${p.name} · ${rotuloPapeis(p)}${p.doc ? ` · ${fmtDoc(p.doc)}` : ''}`]);
    const r = await formDialog('Juntar cadastros', [{ key: 'fica', label: 'Qual cadastro fica', type: 'select', value: grupo.find((p) => p.doc)?.id ?? grupo[0].id, options: opcoesFica }], { ok: 'Continuar' });
    if (!r) return;
    const fica = Number(r.fica);
    const saem = grupo.filter((p) => p.id !== fica);
    const nome = S.partes.get(fica)?.name || '';
    if (!(await confirmBox(`Juntar ${saem.map((p) => `“${p.name}”`).join(', ')} em “${nome}”? Propostas, lançamentos, compras, faturas, vendas e contas do CRM passam para “${nome}”; papéis se somam e os campos vazios são completados. Não dá para desfazer.`, { ok: 'Juntar' }))) return;
    try {
      for (const p of saem) await invoke('op_party_merge', { fica, sai: p.id });
      toast('Cadastros juntados.');
    } catch (e) { toast(errMsg(e), true); }
    avisar();
  }

  function pageDuplicados() {
    return [
      el('div', { class: 'op-head' }, el('h2', { text: 'Possíveis duplicados' })),
      el('p', { class: 'muted', text: 'Cadastros com o mesmo nome (sem contar acentos, maiúsculas e Ltda/ME/S.A.). Mesmo CPF/CNPJ já é juntado sozinho; CPF/CNPJ diferentes são parceiros diferentes e não aparecem aqui.' }),
      ...(S.dups.length ? S.dups.map((g) => el('section', { class: 'card col', style: 'gap:6px;margin-bottom:10px', 'aria-label': `Possível duplicado: ${g[0].name}` },
        el('div', { class: 'op-table', role: 'table', style: '--grid:2fr 1.2fr 1.2fr 1.6fr' },
          el('div', { class: 'op-tr op-th', role: 'row' }, ...['Nome', 'Papel', 'CPF/CNPJ', 'Contato'].map((t) => el('span', { role: 'columnheader', text: t }))),
          ...g.map((p) => el('div', { class: 'op-tr', role: 'row' }, el('span', { text: p.name }), el('span', { text: rotuloPapeis(p) }), el('span', { text: fmtDoc(p.doc) || '—' }),
            el('span', { text: [p.email, p.phone].filter(Boolean).join(' · ') || '—' })))),
        el('div', { class: 'row', style: 'justify-content:flex-end' }, el('button', { class: 'btn', text: 'Juntar…', 'aria-label': `Juntar os cadastros de ${g[0].name}`, onclick: () => juntar(g) }))))
        : [el('div', { class: 'empty op-empty', text: 'Nenhum possível duplicado.' })]),
    ];
  }

  function paint() {
    pintarNav(nav, opcoes, 'Contatos', SECOES.map(([k, n, i]) => [k, k === 'duplicados' && S.dups.length ? `${n} (${S.dups.length})` : n, i]), S.sec, go);
    clear(page).append(...(S.sec === 'duplicados' ? pageDuplicados() : pageTodos()).filter(Boolean));
  }
  const onChanged = async () => { await load(); paint(); };
  document.addEventListener(MUDOU_HUB, onChanged);
  await load();
  paint();
  return { go, reload: onChanged, off: () => document.removeEventListener(MUDOU_HUB, onChanged) };
}
