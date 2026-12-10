// Partes puras da casca do Estúdio: do dado do menu (gerado da especificação) aos itens na tela, atalhos e inventário.
// Um comando é { run(app, args), on?(app, args), ck?(app, args), rotulo?(app, args), aceita?(args), nota? }.
// Sem comando = item no lugar certo, desabilitado. `nota` = funciona, mas não cobre tudo do original.
import { parseKbd, matches } from './commands.js';
import { foraDoProduto } from './fora.js';

const aceita = (c, args) => !!c && (!c.aceita || !!c.aceita(args));

/** 'feito' | 'parcial' | 'falta' | 'fora' (sem comando e sem sentido neste produto: não aparece no menu; decisão #163) */
export function estadoItem(item, cmds) {
  const c = cmds[item.id];
  if (!aceita(c, item.args)) return foraDoProduto(item) ? 'fora' : 'falta';
  return c.nota ? 'parcial' : 'feito';
}

/** O menu sem os itens 'fora' (e sem submenus que ficaram vazios). */
export function semFora(items, cmds) {
  const out = [];
  for (const it of items) {
    if (it === 'sep' || it.dinamico) { out.push(it); continue; }
    if (it.items) { const sub = semFora(it.items, cmds); if (sub.some((x) => x !== 'sep')) out.push({ ...it, items: sub }); continue; }
    if (estadoItem(it, cmds) !== 'fora') out.push(it);
  }
  return out;
}

export function podeRodar(item, cmds, app) {
  const c = cmds[item.id];
  if (!aceita(c, item.args)) return false;
  try { return c.on ? !!c.on(app, item.args) : true; } catch { return false; }
}

/** Todo comando de menu ou atalho passa por aqui (as Ações gravam neste ponto). */
export const executar = (app, cmds, i) => { app.aoExecutar?.(i.id, i.args); return cmds[i.id].run(app, i.args); };

/** Itens no formato de desktop/menu.js. `dinamicos`: { chave: (app) => [itens] } para o que é montado na hora. */
export function itensMenu(items, cmds, app, dinamicos = {}) {
  const out = [];
  for (const it of semFora(items, cmds)) {
    if (it === 'sep') { if (out.length && out[out.length - 1] !== 'sep') out.push('sep'); continue; }
    if (it.dinamico) { const k = Object.keys(dinamicos).find((d) => it.dinamico.startsWith(d)); if (k) out.push(...dinamicos[k](app)); continue; }
    if (it.items) { out.push({ label: it.label, items: () => itensMenu(it.items, cmds, app, dinamicos) }); continue; }
    const c = cmds[it.id], on = podeRodar(it, cmds, app);
    let label = it.label, checked;
    try { if (on && c.rotulo) label = c.rotulo(app, it.args) || label; } catch { /* fica o rótulo da especificação */ }
    try { if (c?.ck) checked = !!c.ck(app, it.args); } catch { /* sem marca */ }
    out.push({ label, kbd: it.kbd, disabled: !on, checked, action: () => executar(app, cmds, it) });
  }
  while (out[out.length - 1] === 'sep') out.pop();
  return out;
}

/**
 * Menu de contexto (clique direito) a partir dos MESMOS comandos da barra de menus: rótulo, atalho, marca e habilitação
 * vêm do item da barra. `spec`: 'sep' | id de comando | { id, label } (rótulo próprio do contexto, ex.: "Criar máscara de
 * recorte" no lugar do "Criar" do submenu) | { menu: ['Objeto', 'Transformar'], label? } (submenu inteiro da
 * barra) | { label, items: spec } (submenu montado aqui) | item pronto do desktop/menu.js ({ label, action, … }).
 * Ids sem comando (ainda não feitos) são omitidos, como nos originais; os que existem mas não podem rodar agora ficam
 * desabilitados.
 */
export function menuContexto(spec, menus, cmds, app, dinamicos = {}) {
  const porId = new Map(achatar(menus).map((i) => [i.id, i]));
  const subBarra = (caminho) => {
    let l = menus;
    for (const r of caminho) { const m = l.find((x) => x && x !== 'sep' && x.label === r); if (!m?.items) return null; l = m.items; }
    return l;
  };
  const out = [];
  for (const x of spec) {
    if (x === 'sep') { if (out.length && out[out.length - 1] !== 'sep') out.push('sep'); continue; }
    if (typeof x === 'string' || (x.id && !x.action)) {
      const id = typeof x === 'string' ? x : x.id, it = porId.get(id);
      if (it && cmds[id]) out.push(...itensMenu([typeof x === 'string' ? it : { ...it, label: x.label || it.label, ...(x.args ? { args: x.args } : {}) }], cmds, app, dinamicos));
      continue;
    }
    if (x.menu) { const l = subBarra(x.menu); if (l) out.push({ label: x.label || x.menu[x.menu.length - 1], items: () => itensMenu(l, cmds, app, dinamicos) }); continue; }
    if (x.items && !x.action) { const filhos = menuContexto(x.items, menus, cmds, app, dinamicos); if (filhos.length) out.push({ label: x.label, items: filhos }); continue; }
    out.push(x);
  }
  while (out[out.length - 1] === 'sep') out.pop();
  return out;
}

/** Todos os itens com comando (achatados). */
export function achatar(menus) {
  const out = [];
  const andar = (l, caminho) => { for (const i of l) { if (i === 'sep' || i.dinamico) continue; if (i.items) andar(i.items, [...caminho, i.label]); else out.push({ ...i, caminho }); } };
  andar(menus, []);
  return out;
}

/** Tabela de atalhos: extras (comandos fora do menu) primeiro, depois a barra de menus. */
export function tabelaAtalhos(menus, extras = []) {
  const l = achatar(menus).filter((i) => i.kbd); // os escolhidos pelo usuário ganham de todos
  return [...l.filter((i) => i.proprio), ...extras.map(([kbd, id, args]) => ({ kbd, id, args })), ...l.filter((i) => !i.proprio)]
    .flatMap((i) => String(i.kbd).split(' / ').map((k) => ({ ...i, tecla: parseKbd(k) }))).filter((i) => i.tecla);
}

/** Primeiro atalho que casa e está habilitado; `null` se nenhum casa; `false` se casa mas está desabilitado. */
export function acharAtalho(tabela, e, cmds, app) {
  let casou = false;
  for (const i of tabela) {
    if (!matches(i.tecla, e)) continue;
    casou = true;
    if (podeRodar(i, cmds, app)) return i;
  }
  return casou ? false : null;
}

/** Letra da ferramenta: a visível do grupo; com Shift, a próxima do mesmo grupo. `visivel`: { índiceDoGrupo: id }. */
export function ferramentaDaTecla(grupos, letra, atual, visivel = {}, girar = false) {
  const k = letra.toUpperCase();
  if (girar) for (const g of grupos) for (const t of g) if (t.tecla === '⇧' + k && t.pronta !== false) return t.id; // atalho próprio com Shift
  for (let g = 0; g < grupos.length; g++) {
    const com = grupos[g].filter((t) => t.tecla === k && t.pronta !== false);
    if (!com.length) continue;
    const i = com.findIndex((t) => t.id === atual);
    if (girar && i >= 0) return com[(i + 1) % com.length].id;
    return (com.find((t) => t.id === visivel[g]) || com[0]).id;
  }
  return null;
}

export function contarEstados(menus, cmds) {
  const n = { feito: 0, parcial: 0, falta: 0, fora: 0 };
  for (const i of achatar(menus)) n[estadoItem(i, cmds)]++;
  return { ...n, total: n.feito + n.parcial + n.falta }; // total = o que aparece no menu
}

/** Tira o painel de onde estiver e põe em outro grupo (ou num grupo novo na posição). */
export function moverPainel(grupos, id, destino, novo = false) {
  const g = grupos.map((x) => ({ ...x, abas: x.abas.filter((a) => a !== id) }));
  if (novo) g.splice(destino, 0, { abas: [id], ativa: id });
  else g[destino].abas.push(id), (g[destino].ativa = id);
  return g.filter((x) => x.abas.length).map((x) => ({ ...x, ativa: x.abas.includes(x.ativa) ? x.ativa : x.abas[0] }));
}
