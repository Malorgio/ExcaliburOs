// Fluxo em duas instâncias (decisão #233): o mesmo app aberto duas vezes, cada um com o seu HOME, o seu Cofre e a sua
// conta, editando o mesmo quadro pela rede de verdade. Só no build `selftest`, com EXC_DUAS=a ou b; quem liga as duas é
// tools/fluxo-duas-instancias.sh. Os papéis combinam os passos por arquivos em Documents/duas, que o script copia de um
// HOME para o outro: nada do quadro passa por ali, só o convite e o resumo para comparar.
import { invoke } from '../api.js';
import { step, assert, sleep, waitFor, focusApp, byText, finish } from './selftest.js';

const eu = window.__EXC_DUAS__, outro = eu === 'a' ? 'b' : 'a';
const NOME = { a: 'Ana', b: 'Bruno' };
let pasta = '';
const dizer = (nome, valor = true) => invoke('fs_write_text', { path: `${pasta}/${eu}-${nome}.json`, content: JSON.stringify({ valor }) });
const ler = (nome) => invoke('fs_read_text', { path: `${pasta}/${outro}-${nome}.json` }).then((t) => JSON.parse(t).valor, () => undefined);
async function esperar(nome, ms = 60000) {
  let v;
  await waitFor(async () => { v = await ler(nome); return v !== undefined; }, ms, `${NOME[outro]} dizer “${nome}”`);
  return v;
}
/** Os dois chegaram até aqui. */
const juntos = async (nome) => { await dizer(nome); await esperar(nome); };

const quadro = async (titulo) => { const b = (await invoke('fluxo_boards')).find((x) => x.title === titulo); return b && invoke('fluxo_board_get', { id: b.id }); };
const cartoes = (b) => b.lists.flatMap((l) => l.cards);
const achar = (b, re) => cartoes(b).find((c) => re.test(c.title));

/** Tudo o que se vê do quadro, sem os números internos de cada banco. */
async function resumo(titulo) {
  const b = await quadro(titulo);
  if (!b) return null;
  const et = new Map(b.labels.map((l) => [l.id, `${l.color}:${l.name}`])), mb = new Map(b.members.map((m) => [m.id, m.name]));
  const arq = await invoke('fluxo_archived', { board: b.id });
  const ver = async (id) => {
    const c = await invoke('fluxo_card_get', { id });
    return { titulo: c.title, notas: c.notes, etiquetas: c.labels.map((i) => et.get(i)).sort(), membros: c.members.map((i) => mb.get(i)).sort(), inicio: c.start, prazo: c.due, feito: c.done, capa: c.cover,
      checklists: c.checklists.map((k) => [k.title, k.items.map((i) => [i.text, i.done])]), comentarios: c.comments_list.map((k) => [k.author, k.text]), anexos: c.attachments_list.map((a) => a.name) };
  };
  const listas = [];
  for (const l of b.lists) { const cs = []; for (const c of l.cards) cs.push(await ver(c.id)); listas.push([l.title, cs]); }
  const guardados = []; for (const [id] of arq.cards) guardados.push(await ver(id));
  guardados.sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1));
  return JSON.stringify({ titulo: b.title, fundo: b.bg, etiquetas: [...et.values()].sort(), membros: [...mb.values()].sort(), listas, guardados, listasGuardadas: arq.lists.map(([, t]) => t).sort() });
}

/** Espera os dois lados com `pronto` verdadeiro e o mesmo resumo, letra por letra. */
async function convergir(fase, titulo, pronto) {
  const t0 = Date.now();
  let meu = null, dele = null;
  await waitFor(async () => {
    meu = await resumo(titulo);
    await dizer(`resumo-${fase}`, meu);
    dele = await ler(`resumo-${fase}`);
    if (meu && meu === dele && pronto(await quadro(titulo))) return true;
    await sleep(250);
    return false;
  }, 60000, `${fase} convergir`).catch((e) => { throw new Error(`${e?.message ?? e}\n  ${eu}: ${meu}\n  ${outro}: ${dele}`); });
  await juntos(`ok-${fase}`);
  return `iguais em ${((Date.now() - t0) / 1000).toFixed(1)} s`;
}

const janela = () => focusApp('Fluxo');
async function abrirQuadro(titulo) {
  const w = await janela();
  (await waitFor(() => w.querySelector(`.fxq-tile[aria-label="Abrir o quadro ${titulo}"]`), 60000, `quadro ${titulo} na tela Quadros`)).click();
  await waitFor(() => w.querySelector('.fluxo-list'), 5000, 'listas na tela');
  return w;
}
async function novoCartao(w, lista, titulo) {
  const col = () => [...w.querySelectorAll('.fluxo-list')][lista];
  col().querySelector('.fluxo-addcard').click();
  const ta = await waitFor(() => col().querySelector('textarea.fluxo-compose'), 3000, 'caixa de novo cartão');
  ta.value = titulo;
  ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await waitFor(() => col().textContent.includes(titulo), 4000, `cartão ${titulo}`);
  (await waitFor(() => col().querySelector('textarea.fluxo-compose'), 3000, 'caixa')).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
}
const naTela = (w, texto) => waitFor(() => [...w.querySelectorAll('.fluxo-card')].some((c) => c.textContent.includes(texto)), 30000, `“${texto}” na tela`);
const desligar = async () => { await invoke('ar_servir', { on: false }); await invoke('ar_net_stop', { owner: 'fluxo' }); await invoke('ar_net_stop', { owner: 'arauto' }); assert(!(await invoke('ar_net_status')).active, 'a rede continuou ligada'); };

export async function run() {
  const home = (await invoke('fs_places'))[0].path;
  await step('HOME é temporário (não toca dados reais)', async () => { assert(/\/(tmp|var\/folders|private)/.test(home), `HOME parece real: ${home}`); return home; });
  if (!/\/(tmp|var\/folders|private)/.test(home)) return finish();
  pasta = `${home}/Documents/duas`;
  const T = 'Obra da sede', C = 'Comprar tinta';
  let falhou = false, servidor = '', w = null;
  // um passo depende do outro: na primeira falha, para e avisa
  const passo = async (nome, fn) => {
    if (falhou) return;
    await step(nome, async () => { try { return await fn(); } catch (e) { falhou = true; throw e; } });
  };

  await passo('Conta, Cofre e convite', async () => {
    await invoke('account_set', { patch: { name: NOME[eu] } });
    await invoke('bainha_criar', { mestra: 'senha-mestra-teste' });
    if (eu === 'a') {
      servidor = await invoke('ar_server_create', { name: 'Equipe da Obra' });
      const { code } = await invoke('ar_invite', { server: servidor });
      await dizer('convite', code);
      await esperar('entrou');
    } else {
      servidor = await invoke('ar_join', { code: await esperar('convite') });
      await waitFor(async () => (await invoke('ar_state')).servers.some((s) => s.name === 'Equipe da Obra'), 20000, 'cópia do servidor');
      await dizer('entrou');
    }
    const n = await invoke('ar_net_status');
    return `porta ${n.port}; farol ${n.discovery ? 'ouvindo' : 'surdo (porta 47851 já em uso neste computador)'}`;
  });

  await passo('Ana compartilha pela interface; só esse quadro chega ao Bruno', async () => {
    if (eu === 'a') {
      await invoke('fluxo_board_create', { title: 'Só da Ana' });
      const id = await invoke('fluxo_board_create', { title: T });
      const b = await invoke('fluxo_board_get', { id });
      for (const t of [C, 'Chamar o eletricista', 'Medir as portas']) await invoke('fluxo_card_create', { list: b.lists[0].id, title: t });
      w = await abrirQuadro(T);
      w.querySelector('.fx-compartilhar').click();
      const p = await waitFor(() => w.querySelector('.fx-pop .fx-servidor') && w.querySelector('.fx-pop'), 4000, 'escolha do servidor');
      const r = p.querySelector('.fx-servidor input'); if (!r.checked) r.click();
      byText(p, 'button', 'Compartilhar').click();
      await waitFor(async () => (await quadro(T)).share?.mine, 5000, 'quadro compartilhado');
      await waitFor(() => /compartilhado por você/.test(w.querySelector('.fx-pop')?.textContent || ''), 5000, 'painel do quadro compartilhado');
      w.querySelector('.fx-pop .ib').click();
      return 'Equipe da Obra escolhida; painel aberto depois de compartilhar';
    }
    w = await abrirQuadro(T);
    await naTela(w, C);
    const l = await invoke('fluxo_boards');
    assert(!l.some((b) => b.title === 'Só da Ana'), 'o quadro não compartilhado saiu do computador');
    const b = await quadro(T);
    assert(b.share && !b.share.mine && b.share.owner_name === 'Ana', JSON.stringify(b.share));
    return 'quadro apareceu sozinho na tela Quadros; “Só da Ana” ficou lá';
  });

  await passo('Quem está vendo', async () => {
    await dizer('aberto'); await esperar('aberto');
    const id = (await quadro(T)).id;
    await waitFor(async () => (await invoke('fluxo_share_people', { board: id })).some((p) => p.name === NOME[outro] && p.viewing), 40000, `${NOME[outro]} vendo`);
    await waitFor(() => w.querySelector(`.fx-avatar.vendo[aria-label="${NOME[outro]}, vendo agora"]`), 5000, 'ponto na barra');
    await juntos('viu');
    return `${NOME[outro]} com o ponto de presença na barra`;
  });

  await passo('Edição dos dois lados, pela interface', async () => {
    const meu = eu === 'a' ? 'Encomendar o piso' : 'Alugar a betoneira', dele = eu === 'a' ? 'Alugar a betoneira' : 'Encomendar o piso';
    const t0 = Date.now();
    await novoCartao(w, eu === 'a' ? 0 : 1, meu);
    await naTela(w, dele);
    const t = ((Date.now() - t0) / 1000).toFixed(1);
    return `cartão do outro na tela em ${t} s; ${await convergir('ida-e-volta', T, (b) => achar(b, /piso/) && achar(b, /betoneira/))}`;
  });

  await passo('O mesmo cartão ao mesmo tempo, com rede', async () => {
    const b = await quadro(T), c = achar(b, /tinta/), afazer = b.lists[0].id, fazendo = b.lists[1].id;
    await juntos('ja');
    if (eu === 'a') {
      await invoke('fluxo_card_update', { id: c.id, patch: { title: `${C} branca` } });
      await invoke('fluxo_card_update', { id: c.id, patch: { due: '2026-12-20' } });
      await invoke('fluxo_card_move', { id: c.id, toList: fazendo, index: 0 });
      await invoke('fluxo_comment_add', { card: c.id, text: 'Orçamento pedido.' });
    } else {
      await invoke('fluxo_card_update', { id: c.id, patch: { title: `${C} azul` } });
      await invoke('fluxo_card_update', { id: c.id, patch: { notes: 'Duas latas.' } });
      await invoke('fluxo_card_toggle_label', { card: c.id, label: b.labels[0].id });
      await invoke('fluxo_card_move', { id: achar(b, /eletricista/).id, toList: afazer, index: 2 });
      await invoke('fluxo_comment_add', { card: c.id, text: 'A loja fecha às 18h.' });
    }
    await juntos('feito');
    const r = await convergir('ao-mesmo-tempo', T, (q) => { const k = achar(q, /tinta/); return k && k.due === '2026-12-20' && k.notes === 'Duas latas.' && k.labels.length === 1 && k.comments === 2 && q.lists[1].cards.some((x) => x.id === k.id); });
    const k = achar(await quadro(T), /tinta/);
    assert([`${C} branca`, `${C} azul`].includes(k.title), k.title);
    const full = await invoke('fluxo_card_get', { id: k.id });
    assert(full.comments_list.map((x) => x.author).sort().join() === 'Ana,Bruno', JSON.stringify(full.comments_list));
    return `${r}; campos diferentes somados, título ficou “${k.title}” nos dois, comentários com o autor certo`;
  });

  await passo('Sem rede: os dois continuam editando e se acertam na volta', async () => {
    await desligar(); await juntos('sem-rede');
    const b = await quadro(T);
    if (eu === 'a') {
      await invoke('fluxo_card_update', { id: achar(b, /portas/).id, patch: { title: 'Medir as portas do térreo' } });
      await invoke('fluxo_card_archive', { id: achar(b, /eletricista/).id, archived: true });
      await novoCartao(w, 2, 'Feito offline pela Ana');
      await invoke('fluxo_list_create', { board: b.id, title: 'Vistoria' });
    } else {
      const k = await invoke('fluxo_checklist_add', { card: achar(b, /portas/).id, title: 'Medidas' });
      await invoke('fluxo_item_add', { checklist: k, text: 'Porta da frente' });
      await invoke('fluxo_comment_add', { card: achar(b, /eletricista/).id, text: 'Ele vem na terça.' });
      await novoCartao(w, 1, 'Feito offline pelo Bruno');
      await invoke('fluxo_list_move', { id: b.lists[2].id, index: 0 });
    }
    await juntos('editou-sem-rede');
    await sleep(4000);
    const so = await quadro(T);
    assert(!achar(so, eu === 'a' ? /pelo Bruno/ : /pela Ana/), 'mudança chegou com a rede desligada');
    await juntos('conferiu-sem-rede');
    const net = await invoke('ar_net_start', { owner: 'fluxo' });
    assert(net.active, JSON.stringify(net));
    const r = await convergir('volta', T, (q) => achar(q, /pelo Bruno/) && achar(q, /pela Ana/) && achar(q, /térreo/)?.check_total === 1 && q.lists.some((l) => l.title === 'Vistoria') && !achar(q, /eletricista/));
    await naTela(w, eu === 'a' ? 'Feito offline pelo Bruno' : 'Feito offline pela Ana');
    return `nada passou com a rede desligada; na volta, ${r}`;
  });

  await passo('Parar de compartilhar: o Bruno fica com uma cópia que não recebe nem envia', async () => {
    if (eu === 'a') {
      w.querySelector('.fx-compartilhar').click();
      (await waitFor(() => w.querySelector('.fx-pop') && byText(w.querySelector('.fx-pop'), 'button', 'Parar de compartilhar…'), 4000, 'Parar de compartilhar')).click();
      (await waitFor(() => byText(document, '.alerta button, .card button', 'Parar de compartilhar'), 3000, 'confirmação')).click();
      await waitFor(async () => !(await quadro(T)).share, 5000, 'deixar de ser compartilhado');
      await esperar('virou-copia');
      await novoCartao(w, 0, 'Depois de parar, Ana');
      // uma mensagem no servidor prova que os dois sincronizaram depois da edição
      await invoke('ar_net_start', { owner: 'fluxo' });
      const geral = (await invoke('ar_server', { id: servidor })).channels.find((c) => c.name === 'geral').id;
      await invoke('ar_send', { channel: geral, text: 'sinal da Ana', parent: null });
      await waitFor(async () => (await invoke('ar_messages', { channel: geral, before: null })).some((m) => m.text === 'sinal do Bruno'), 60000, 'sinal do Bruno');
      assert(!achar(await quadro(T), /parar, Bruno/), 'edição da cópia do Bruno chegou à Ana');
    } else {
      await waitFor(async () => !(await quadro(T)).share, 40000, 'saber que a Ana parou');
      await waitFor(() => w.querySelector('.fx-compartilhar')?.textContent.trim() === 'Compartilhar', 5000, 'barra sem “Compartilhado”');
      await novoCartao(w, 0, 'Depois de parar, Bruno');
      await dizer('virou-copia');
      const geral = (await invoke('ar_server', { id: servidor })).channels.find((c) => c.name === 'geral').id;
      await waitFor(async () => (await invoke('ar_messages', { channel: geral, before: null })).some((m) => m.text === 'sinal da Ana'), 60000, 'sinal da Ana');
      await invoke('ar_send', { channel: geral, text: 'sinal do Bruno', parent: null });
      const q = await quadro(T);
      assert(achar(q, /pela Ana/) && !achar(q, /parar, Ana/), 'a cópia perdeu cartões ou recebeu mudança depois do fim');
    }
    await juntos('fim');
    return eu === 'a' ? 'edição do Bruno depois do fim não chegou aqui' : 'cópia completa aqui, sem as edições da Ana depois do fim';
  });
  if (falhou) await dizer('falhou');
  finish();
}
