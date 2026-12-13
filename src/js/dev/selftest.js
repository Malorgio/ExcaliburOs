// Autoteste de ponta a ponta (só roda com a feature `selftest`; ver src-tauri/src/selftest.rs).
// Chama os comandos reais pela ponte IPC do WebView. Use SEMPRE com HOME temporário.
import { invoke, listen } from '../api.js';

const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function step(name, fn) {
  // EXC_SELFTEST_SO=<trecho> (tools/selftest.sh): só as etapas cujo nome contém o trecho
  const so = window.__EXC_SELFTEST_SO__;
  if (so && !so.split("|").some((t) => name.includes(t)) && !name.startsWith('HOME é temporário')) return;
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail: String(detail ?? '') });
  } catch (e) {
    results.push({ name, ok: false, detail: String(e?.message ?? e) });
  }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const rejects = async (p, re) => {
  try { await p; } catch (e) { const m = String(e?.message ?? e); assert(!re || re.test(m), `erro inesperado: ${m}`); return m; }
  throw new Error('deveria ter falhado');
};
/** Espera um evento cujo payload satisfaça `pred` (com timeout). */
function waitEvent(name, pred, ms) {
  return new Promise(async (resolve, reject) => {
    const t = setTimeout(() => { un?.(); reject(new Error(`timeout esperando ${name}`)); }, ms);
    const un = await listen(name, (e) => { if (pred(e.payload)) { clearTimeout(t); un(); resolve(e.payload); } });
  });
}

export async function run() {
  // o mouse de quem está no Mac não participa: parado na hora, ele abriria a Albion por cima dos passos
  addEventListener('pointerenter', (e) => { if (e.isTrusted) e.stopImmediatePropagation(); }, true);
  const home = await invoke('vault_path').then((p) => p.replace(/\/Documents\/ExcaliburVault$/, ''));

  await step('HOME é temporário (não toca dados reais)', async () => {
    assert(/\/(tmp|var\/folders|private)/.test(home), `HOME parece real: ${home}`);
    return home;
  });
  if (!results[0].ok) return finish();

  await step('Dock inicial enxuta (10 apps); os passos seguintes usam a Dock completa', async () => {
    const [{ DEFAULT_DOCK, APPS }, dock] = await Promise.all([import('../windows/registry.js'), import('../dock/dock.js')]);
    const naDock = [...document.querySelectorAll('#dock .dk')].map((b) => b.dataset.app).filter((a) => DEFAULT_DOCK.includes(a));
    assert(DEFAULT_DOCK.length === 10 && DEFAULT_DOCK.filter((a) => APPS[a]).every((a) => naDock.includes(a)), `Dock inicial: ${naDock}`);
    // os passos antigos clicam em apps que saíram da Dock padrão (Leitor, Cofre, Fluxo…): fixa todos, só neste HOME temporário
    dock.setPinned(['browser', 'apps', 'ai', 'files', 'notes', 'reader', 'library', 'player', 'office', 'studio', 'code', 'git', 'mosaic', 'fluxo', 'agenda', 'camelot', 'expenses', 'mail', 'chat', 'meet', 'vault', 'privacy', 'settings', 'trash'].filter((a) => APPS[a]));
    return `${DEFAULT_DOCK.join(', ')}`;
  });

  await step('Build: apps que esta compilação não tem somem da Dock e do registro', async () => {
    const { APPS, AUSENTES } = await import('../windows/registry.js');
    const wm = await import('../windows/wm.js');
    const fora = await invoke('apps_ausentes');
    for (const id of fora) {
      assert(!APPS[id] && AUSENTES[id], `${id} ainda está no registro`);
      assert(!document.querySelector(`#dock [data-app="${id}"]`), `${id} ainda está na Dock`);
      assert(wm.open(id) === null, `${id} abriu`);
    }
    const temMonaco = await fetch('vendor/monaco/vs/loader.js').then(async (r) => r.ok && (await r.text()).includes('AMDLoader')).catch(() => false);
    assert(temMonaco === !fora.includes('code'), `Monaco embutido: ${temMonaco}; ausentes: ${fora}`);
    return fora.length ? `build leve, sem: ${fora.join(', ')}` : 'build completo';
  });

  await step('Ajustes: barra lateral com as 10 seções e Sobre com a versão', async () => {
    const a = await invoke('system_about');
    assert(/^\d+\.\d+\.\d+/.test(a.version), JSON.stringify(a));
    await rejects(invoke('system_power', { action: 'formatar' }), /inválida/); // nunca suspende/desliga de verdade no teste
    const wm = await import('../windows/wm.js');
    wm.open('settings', { payload: { section: 'sobre' } });
    const w = await waitFor(() => [...document.querySelectorAll('#windows .win')].find((x) => x.getAttribute('aria-label') === 'Ajustes' && x.querySelector('.st-nav-btn')), 5000, 'Ajustes');
    const names = [...w.querySelectorAll('.st-nav-btn')].map((b) => b.textContent);
    assert(names.join('|') === 'Geral|Aparência|Mesa e Dock|Albion|Notificações|Privacidade|Arquivos|Conta|Rede|Sobre', names.join('|'));
    await waitFor(() => w.querySelector('.st-page h2')?.textContent === 'Sobre' && w.querySelector('.st-hero'), 3000, 'seção Sobre');
    [...w.querySelectorAll('.st-nav-btn')].find((b) => b.textContent === 'Mesa e Dock').click();
    await waitFor(() => w.querySelector('.st-page input.sw[role="switch"]'), 3000, 'chave deslizante');
    // busca rápida (decisão #154): sem acento acha com acento; Enter abre a seção
    const q = w.querySelector('.st-busca input'); q.value = 'notificacoes'; q.dispatchEvent(new Event('input'));
    assert([...w.querySelectorAll('.st-nav-btn')].map((b) => b.textContent).join('|') === 'Notificações', 'busca rápida dos Ajustes');
    q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await waitFor(() => w.querySelector('.st-page h2')?.textContent === 'Notificações', 2000, 'Enter abre a seção achada');
    w.querySelector('.win-ctl .c').click();
    return `versão ${a.version}; seções, busca rápida e chave deslizante ok`;
  });
  await step('Ajustes: salvar e ler', async () => {
    const s = await invoke('settings_set', { patch: { wallpaper: 'plain', theme: 'dark' } });
    assert(s.wallpaper === 'plain' && s.theme === 'dark', JSON.stringify(s));
    const g = await invoke('settings_get');
    assert(g.wallpaper === 'plain', 'não persistiu');
    const bad = await invoke('settings_set', { patch: { wallpaper: 'xyz' } });
    assert(bad.wallpaper === 'grid', 'valor inválido deveria voltar ao padrão');
    const img = await invoke('settings_set', { patch: { wallpaper: 'brumas', lock_wallpaper: 'poente' } });
    assert(img.wallpaper === 'brumas' && img.lock_wallpaper === 'poente', JSON.stringify(img));
    document.dispatchEvent(new CustomEvent('exc-apply', { detail: img }));
    const bg = getComputedStyle(document.getElementById('desktop')).backgroundImage;
    assert(bg.includes('/assets/wallpapers/brumas.svg'), bg);
    const ok = await fetch(bg.match(/url\("?([^")]+)/)[1]).then((r) => r.ok).catch(() => false);
    assert(ok, 'SVG do papel de parede não carregou');
    const back = await invoke('settings_set', { patch: { wallpaper: 'plain', lock_wallpaper: '' } });
    document.dispatchEvent(new CustomEvent('exc-apply', { detail: back }));
    return 'ok';
  });

  await step('Cofre: ciclo completo e segredos internos', async () => {
    let st = await invoke('bainha_status');
    assert(!st.existe, 'Cofre já existe no HOME temporário');
    await rejects(invoke('bainha_criar', { mestra: 'curta' }), /10 caracteres/);
    const sk = await invoke('bainha_criar', { mestra: 'senha-mestra-teste' });
    assert(/^B1-/.test(sk), `Secret Key inesperada: ${sk}`);
    const [cofre] = await invoke('bainha_cofres');
    const campos = [{ id: 'usuario', rotulo: 'nome de usuário', tipo: 'texto', valor: 'u', secao: '' }, { id: 'senha', rotulo: 'senha', tipo: 'oculto', valor: 'S3gredo!', secao: '' }];
    const id = await invoke('bainha_item_salvar', { item: { id: '', cofre: cofre.id, categoria: 'login', titulo: 'Banco', campos, urls: [], notas: '', tags: [] } });
    const itens = await invoke('bainha_itens');
    assert(itens.length === 1 && itens[0].id === id, JSON.stringify(itens));
    const det = await invoke('bainha_item', { id });
    const senha = det.campos.find((c) => c.id === 'senha');
    assert(senha.preenchido && senha.valor === '', 'o detalhe não pode devolver a senha');
    assert(await invoke('bainha_revelar', { id, campo: 'senha' }) === 'S3gredo!', 'revelar não devolveu a senha');
    // segredo interno (cofre oculto): o token do Dropbox vai para o Cofre e não aparece como item
    await invoke('dropbox_connect', { token: 'token-de-teste' });
    assert(await invoke('dropbox_connected'), 'segredo interno não foi gravado');
    assert((await invoke('bainha_itens')).length === 1, 'segredo interno apareceu como item');
    await invoke('bainha_bloquear');
    await rejects(invoke('bainha_itens'), /bloqueado/i);
    assert(!(await invoke('dropbox_connected')), 'segredo legível com a Cofre bloqueado');
    await rejects(invoke('bainha_desbloquear', { mestra: 'senha-errada-xyz', secretKey: null }), /incorreta/);
    await invoke('bainha_desbloquear', { mestra: 'senha-mestra-teste', secretKey: null });
    st = await invoke('bainha_status');
    assert(st.existe && st.aberta, JSON.stringify(st));
    assert(await invoke('dropbox_connected'), 'segredo interno sumiu depois de reabrir');
    await invoke('dropbox_disconnect');
    assert(!(await invoke('dropbox_connected')), 'desconectar não apagou o segredo');
    return `item ${id}; segredo interno gravado, protegido no bloqueio e apagado`;
  });

  await step('Acervo: criar, escrever, ler, listar', async () => {
    await invoke('fs_mkdir', { parent: home, name: 'teste' });
    const f = `${home}/teste/a.md`;
    await invoke('fs_write_text', { path: f, content: 'olá ção' });
    const t = await invoke('fs_read_text', { path: f });
    assert(t === 'olá ção', t);
    const ls = await invoke('fs_list', { path: `${home}/teste` });
    assert(ls.some((e) => e.name === 'a.md'), JSON.stringify(ls));
    return 'ok';
  });

  await step('Acervo: pastas protegidas e fora da home', async () => {
    await invoke('fs_mkdir', { parent: home, name: '.ssh' });
    await rejects(invoke('fs_write_text', { path: `${home}/.ssh/x`, content: 'x' }), /protegida/);
    await rejects(invoke('fs_read_text', { path: '/etc/hosts' }), /fora da sua pasta/);
    await rejects(invoke('fs_read_text', { path: `${home}/teste/../../etc/hosts` }));
    return 'negados';
  });

  await step('Lixeira: dois itens de mesmo nome e restauração', async () => {
    const f = `${home}/teste/dup.txt`;
    await invoke('fs_write_text', { path: f, content: '1' });
    await invoke('fs_trash', { path: f });
    await invoke('fs_write_text', { path: f, content: '2' });
    await invoke('fs_trash', { path: f });
    const tl = await invoke('trash_list');
    const dups = tl.filter((i) => i.name === 'dup.txt');
    assert(dups.length === 2, `esperava 2 na Lixeira, veio ${dups.length}`);
    for (const d of dups) await invoke('trash_restore', { id: d.id });
    const ls = await invoke('fs_list', { path: `${home}/teste` });
    assert(ls.filter((e) => e.name.startsWith('dup')).length === 2, JSON.stringify(ls.map((e) => e.name)));
    return 'ok';
  });

  await step('Notas: criar, salvar, buscar, excluir para a Lixeira', async () => {
    const rel = await invoke('notes_create', { name: 'Ideia', folder: '' });
    await invoke('notes_write', { path: rel, content: '# Ideia\nTexto com coração #tag [[Outra]]' });
    const txt = await invoke('notes_read', { path: rel });
    assert(txt.includes('coração'), txt);
    const hits = await invoke('notes_search', { query: 'coração' });
    assert(hits.some((h) => h.path === rel), JSON.stringify(hits));
    const tags = await invoke('notes_tags');
    assert(tags.some(([t]) => t === 'tag'), JSON.stringify(tags));
    await invoke('notes_delete', { path: rel });
    const tl = await invoke('trash_list');
    assert(tl.some((i) => i.name === 'Ideia.md'), 'nota não foi para a Lixeira');
    return rel;
  });

  await step('Notas: formatar pela barra, desfazer, continuar lista, imagem, caixinha, informações e camada alinhada (#236)', async () => {
    const wm = await import('../windows/wm.js'), path = 'Formatação.md';
    await invoke('notes_write', { path, content: 'Primeira linha simples\n\nsegunda' });
    await invoke('notes_write', { path: 'Aponta.md', content: 'Veja [[Formatação]] depois' });
    document.querySelectorAll('#windows .win[data-app="notes"] .win-ctl .c').forEach((b) => b.click()); await sleep(250);
    wm.open('notes', { query: 'open=' + encodeURIComponent(path) });
    const w = await waitFor(() => focusedWin()?.dataset.app === 'notes' && focusedWin(), 4000, 'Notas');
    const area = await waitFor(() => { const t = w.querySelector('.ed-folha textarea'); return t?.value.startsWith('Primeira') && t; }, 4000, 'nota aberta');
    const bt = (n) => w.querySelector(`.nt-barra button[aria-label="${n}"]`), sel = (t) => { const i = area.value.indexOf(t); area.focus(); area.setSelectionRange(i, i + t.length); };
    const menu = async (n, item) => { bt(n).click(); (await waitFor(() => [...document.querySelectorAll('.menu .it')].find((x) => x.querySelector('.lb').textContent === item), 2000, `${n} › ${item}`)).click(); await sleep(60); };
    const linha = (n) => area.value.split('\n')[n];
    sel('linha'); bt('Negrito').click();
    assert(linha(0) === 'Primeira **linha** simples', linha(0));
    document.execCommand('undo'); assert(linha(0) === 'Primeira linha simples', `desfazer: ${linha(0)}`);
    sel('linha'); area.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', metaKey: true, bubbles: true, cancelable: true }));
    assert(linha(0) === 'Primeira *linha* simples', linha(0));
    await menu('Título', 'Título 2'); assert(linha(0) === '## Primeira *linha* simples', linha(0));
    sel('simples'); await menu('Marca-texto', 'Verde'); assert(linha(0).endsWith('==🟢simples=='), linha(0));
    sel('segunda'); bt('Tarefa').click(); assert(linha(2) === '- [ ] segunda', linha(2));
    area.setSelectionRange(area.value.length, area.value.length);
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); document.execCommand('insertText', false, 'terceira');
    assert(linha(3) === '- [ ] terceira', `Enter na lista: ${linha(3)}`);
    // imagem: copiada para Anexos e mostrada na visualização
    const c = document.createElement('canvas'); c.width = 8; c.height = 8; c.getContext('2d').fillRect(0, 0, 8, 8);
    const png = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/png'))).arrayBuffer()), home = (await invoke('vault_path')).replace(/\/ExcaliburVault$/, '');
    const orig = await invoke('fs_receber', png, { headers: { pasta: encodeURIComponent(home), nome: encodeURIComponent('foto da nota (1).png') } });
    const rel = await invoke('notes_anexar', { origem: orig }), rel2 = await invoke('notes_anexar', { origem: orig });
    assert(rel === 'Anexos/foto-da-nota-1.png' && rel2 === 'Anexos/foto-da-nota-1-2.png', `${rel} ${rel2}`);
    await rejects(invoke('notes_anexar', { origem: '/etc/hosts' }), /./); await rejects(invoke('notes_anexar', { origem: home + '/ExcaliburVault/Aponta.md' }), /imagem/);
    area.setSelectionRange(area.value.length, area.value.length); document.execCommand('insertText', false, `\n\n![foto](${rel})\n`); await menu('Mais formatos', 'Linha divisória');
    // a camada colorida quebra as linhas igual ao campo, com negrito e itálico, em texto longo
    document.execCommand('insertText', false, ('texto **em negrito** e *em itálico* com ==marca== e `código` '.repeat(12) + '\n\n').repeat(8)); await sleep(200);
    const cam = w.querySelector('.nt-camada'); assert(getComputedStyle(cam).display !== 'none' && cam.textContent === area.value + '\n', 'camada com outro texto');
    assert(Math.abs(cam.scrollHeight - area.scrollHeight) <= 24 && area.scrollHeight > area.clientHeight, `camada ${cam.scrollHeight} px, campo ${area.scrollHeight} px`);
    area.scrollTop = 120; await sleep(80); assert(Math.abs(cam.scrollTop - area.scrollTop) <= 1, `rolagem ${cam.scrollTop} e ${area.scrollTop}`);
    // painel de informações
    const info = w.querySelector('button[aria-label="Informações da nota"]'); info.click();
    const pn = w.querySelector('.nt-info'); assert(!pn.hidden, 'painel fechado');
    await waitFor(() => /Palavras/.test(pn.textContent) && /Criado em/.test(pn.textContent) && !/—/.test(pn.textContent), 3000, `estatística com datas: ${pn.textContent}`);
    pn.querySelector('[data-aba="sumario"]').click(); assert(pn.querySelector('.nif-i')?.textContent.startsWith('Primeira linha'), `sumário: ${pn.textContent}`);
    pn.querySelector('[data-aba="volta"]').click(); await waitFor(() => /Aponta/.test(pn.textContent), 3000, 'nota que liga para esta');
    info.click(); assert(pn.hidden, 'painel não fechou');
    // visualização: imagem carregada e caixinha que muda o arquivo
    w.querySelector('button[aria-label="Visualizar"]').click();
    const img = await waitFor(() => { const i = w.querySelector('.preview img'); return i?.naturalWidth === 8 && i; }, 4000, 'imagem na visualização');
    assert(img && w.querySelector('.preview mark.verde') && w.querySelector('.nt-barra').hidden, 'visualização');
    w.querySelector('.preview .tarefa input').click();
    await waitFor(async () => /- \[x\] segunda/.test(await invoke('notes_read', { path })), 4000, 'caixinha salva');
    w.querySelector('button[aria-label="Editar"]').click();
    w.querySelector('button[aria-label="Barra de formatação"]').click(); assert(w.querySelector('.nt-barra').hidden, 'barra some'); w.querySelector('button[aria-label="Barra de formatação"]').click(); assert(!w.querySelector('.nt-barra').hidden, 'barra volta');
    w.querySelector('.win-ctl .c').click(); await sleep(300);
    for (const p of [path, 'Aponta.md']) await invoke('notes_delete', { path: p });
    return 'negrito, itálico, título, marca-texto, tarefa, imagem, caixinha, estatística, sumário e ligações';
  });

  await step('Árvore de pastas: só o Excalibur, pastas escolhidas e só leitura, estrutura protegida, e tudo volta como era (#238)', async () => {
    const wm = await import('../windows/wm.js'), vaultAntes = await invoke('vault_path'), casa = vaultAntes.replace(/\/Documents\/ExcaliburVault$/, '');
    let e = await invoke('acesso_estado');
    assert(e.ajustavel && !e.arvore && e.modo === 'todo', `instalação antiga deveria seguir com todo o Mac: ${JSON.stringify(e)}`);
    for (const d of ['Desktop', 'Documents', 'Downloads', 'Pictures']) if (!(await invoke('fs_list', { path: casa })).some((x) => x.name === d)) await invoke('fs_mkdir', { parent: casa, name: d });
    await invoke('fs_write_text', { path: `${casa}/Documents/arvore-mac.txt`, content: 'do mac' });
    await invoke('fs_write_text', { path: `${casa}/Pictures/arvore-fora.txt`, content: 'fora' });
    try {
      const ini = await invoke('selftest_arvore', { modo: 'escolhidas', pastas: [{ path: `${casa}/Documents`, gravar: false }, { path: `${casa}/Downloads`, gravar: true }] });
      const lugares = await invoke('fs_places');
      assert(lugares.map((p) => p.name).join() === 'Início,Mesa,Entrada,Documentos,Notas,Projetos,Livros,Imagens,Músicas,Vídeos,Modelos,Documentos do Mac,Downloads do Mac', lugares.map((p) => p.name).join());
      assert(lugares.every((p) => p.exists) && ini.startsWith(casa + '/Excalibur/'), ini);
      assert(await invoke('fs_read_text', { path: `${casa}/Documents/arvore-mac.txt` }) === 'do mac', 'ler na pasta só leitura');
      await rejects(invoke('fs_write_text', { path: `${casa}/Documents/arvore-mac.txt`, content: 'x' }), /só para leitura/);
      await rejects(invoke('fs_mkdir', { parent: `${casa}/Documents`, name: 'x' }), /só para leitura/);
      await rejects(invoke('fs_trash', { path: `${casa}/Documents/arvore-mac.txt` }), /só para leitura/);
      await rejects(invoke('fs_move', { path: `${casa}/Documents/arvore-mac.txt`, toDir: ini }), /só para leitura/);
      await rejects(invoke('code_create', { path: `${casa}/Documents/nova/a.js`, dir: false }), /só para leitura/);
      await rejects(invoke('fs_list', { path: `${casa}/Pictures` }), /não está compartilhada/); await rejects(invoke('fs_list', { path: casa }), /não está compartilhada/);
      await rejects(invoke('asset_liberar', { path: `${casa}/Pictures/arvore-fora.txt` }), /não está compartilhada/);
      const copia = await invoke('fs_copy', { path: `${casa}/Documents/arvore-mac.txt`, toDir: `${casa}/Downloads` }); await invoke('fs_trash', { path: copia });
      for (const p of [ini, `${ini}/Notas`, `${casa}/Excalibur`, `${casa}/Downloads`]) await rejects(invoke('fs_trash', { path: p }), /organização|não está compartilhada/);
      await rejects(invoke('fs_rename', { path: `${ini}/Documentos`, newName: 'Papéis' }), /organização/);
      // os apps passam a usar a árvore
      assert(await invoke('vault_path') === `${ini}/Notas`, 'Notas na árvore');
      const rel = await invoke('notes_create', { name: 'Na árvore', folder: null });
      assert((await invoke('fs_list', { path: `${ini}/Notas` })).some((x) => x.name === 'Na árvore.md'), 'nota na pasta Notas');
      await invoke('fs_write_text', { path: '~/Projetos/arvore-projeto.txt', content: 'p' });
      const achados = (await invoke('fs_search', { root: '~', query: 'arvore-', limit: 50 })).map((x) => x.name).sort().join();
      assert(achados === 'arvore-mac.txt,arvore-projeto.txt', `busca: ${achados}`);
      const sc = await invoke('nova_script', { linguagem: 'sh', codigo: `cat "${casa}/Documents/arvore-mac.txt"; cat "${ini}/Projetos/arvore-projeto.txt"` });
      assert(sc.codigo === 0 && sc.saida.trim() === 'do macp' && sc.pasta.startsWith(await invoke('fs_list', { path: ini }).then((l) => l.find((x) => x.name === 'Documentos').path)), JSON.stringify(sc));
      wm.open('files'); const w = await waitFor(() => focusedWin()?.dataset.app === 'files' && focusedWin(), 4000, 'Acervo');
      await waitFor(() => /Entrada/.test(w.querySelector('.ac-grupo[aria-label="Excalibur"]')?.textContent), 4000, 'grupo Excalibur no Acervo');
      const doMac = () => [...w.querySelectorAll('.ac-grupo[aria-label="Do Mac"] .ac-lugar')].map((b) => b.getAttribute('aria-label')).join();
      assert(doMac() === 'Documentos (só leitura),Downloads,Compartilhar uma pasta', `Do Mac: ${doMac()}`);
      await invoke('acesso_retirar', { path: `${casa}/Documents` }); await waitFor(() => doMac() === 'Downloads,Compartilhar uma pasta', 4000, 'a coluna acompanha a regra');
      await invoke('selftest_arvore', { modo: 'escolhidas', pastas: [{ path: `${casa}/Documents`, gravar: false }, { path: `${casa}/Downloads`, gravar: true }] });
      w.querySelector('.win-ctl .c').click();
      // a Mesa acompanha a troca de pasta e vigia a da árvore
      const mesa = await import('../desktop/mesa.js'); await mesa.iniciar();
      const naMesa = (n) => [...document.querySelectorAll('#mesa .ms-it')].some((x) => x.dataset.k === n);
      await sleep(400); await invoke('fs_write_text', { path: `${ini}/Mesa/arvore-mesa.txt`, content: 'm' });
      await waitFor(() => naMesa('arvore-mesa.txt'), 8000, 'Mesa da árvore'); await invoke('fs_trash', { path: `${ini}/Mesa/arvore-mesa.txt` });
      await waitFor(() => !naMesa('arvore-mesa.txt'), 8000, 'Mesa da árvore sem o arquivo');
      // restringir não pede nada; ampliar abriria a confirmação do sistema
      assert(await invoke('acesso_definir', { modo: 'excalibur' }) === true, 'restringir');
      await rejects(invoke('fs_read_text', { path: `${casa}/Documents/arvore-mac.txt` }), /não está compartilhada/);
      await rejects(invoke('util_clean', { paths: [] .concat(`${casa}/Library/Caches/x`) }), /restrito/);
      assert((await invoke('fs_search', { root: '~', query: 'arvore-', limit: 50 })).length === 1, 'busca só na árvore');
      await invoke('notes_delete', { path: rel }); await invoke('fs_trash', { path: `${ini}/Projetos/arvore-projeto.txt` });
    } finally { await invoke('selftest_arvore', { modo: null, pastas: [] }); }
    assert(await invoke('vault_path') === vaultAntes, 'o vault de sempre volta');
    await sleep(400); await invoke('fs_write_text', { path: `${casa}/Desktop/arvore-volta.txt`, content: 'm' });
    await waitFor(() => [...document.querySelectorAll('#mesa .ms-it')].some((x) => x.dataset.k === 'arvore-volta.txt'), 8000, 'a Mesa do Mac volta a ser vigiada'); await invoke('fs_trash', { path: `${casa}/Desktop/arvore-volta.txt` });
    for (const p of ['Documents/arvore-mac.txt', 'Pictures/arvore-fora.txt']) await invoke('fs_trash', { path: `${casa}/${p}` });
    return '13 lugares; só leitura, fora da lista e estrutura recusados no Rust; notas, busca, script e Acervo na árvore';
  });

  await step('Ajustes › Arquivos: regra de acesso na tela, mudança para as pastas do Excalibur e desfazer (#241 a #243)', async () => {
    const wm = await import('../windows/wm.js'), velho = await invoke('vault_path'), casa = velho.replace(/\/Documents\/ExcaliburVault$/, '');
    const rel = await invoke('notes_create', { name: 'Mudança', folder: 'Da mudança' });
    const ics = await invoke('agenda_export'); assert(ics.startsWith(`${casa}/Downloads/Excalibur/`), ics); // antes: a subpasta de sempre
    wm.open('settings', { payload: { section: 'arquivos' } });
    const w = await waitFor(() => focusedWin()?.dataset.app === 'settings' && focusedWin(), 4000, 'Ajustes');
    const botao = (t) => [...w.querySelectorAll('.st-arquivos button')].find((b) => b.textContent === t), modo = () => w.querySelector('.st-modos input:checked')?.value;
    await waitFor(() => botao('Usar as pastas do Excalibur…') && modo() === 'todo', 5000, 'seção Arquivos');
    const txt = w.querySelector('.st-arquivos').textContent; assert(/Notas/.test(txt) && /Downloads da Avalon/.test(txt), txt);
    try {
      // restringir pela tela: vale na hora, com Mesa, Documentos e Downloads na lista
      w.querySelector('.st-modos input[value="escolhidas"]').click();
      await waitFor(() => modo() === 'escolhidas' && botao('Compartilhar uma pasta…') && w.querySelectorAll('.st-arquivos select').length === 3, 4000, 'pastas escolhidas');
      const sel = w.querySelector('.st-arquivos select'); sel.value = '0'; sel.dispatchEvent(new Event('change'));
      await waitFor(async () => (await invoke('acesso_estado')).pastas[0].gravar === false, 3000, 'só leitura');
      await waitFor(() => w.querySelector('.st-arquivos select').value === '0', 3000, 'a tela mostra só leitura');
      w.querySelector('.st-arquivos button[aria-label^="Deixar de compartilhar"]').click();
      await waitFor(() => w.querySelectorAll('.st-arquivos select').length === 2, 3000, 'retirar');
    } finally { await invoke('selftest_arvore', { modo: null, pastas: [] }); }
    const plano = await invoke('mudanca_plano'); assert(plano.origens.length >= 2 && !plano.desfazivel, JSON.stringify(plano));
    // sem reabrir o app: a tela faz a mesma chamada e depois reinicia
    const r = await invoke('mudanca_aplicar'); let nova = '';
    try {
      const e = await invoke('acesso_estado'); assert(e.arvore && e.modo === 'todo', 'mudar de pasta não muda a regra');
      nova = await invoke('vault_path'); assert(nova === `${e.inicio}/Notas` && /Mudança/.test((await invoke('notes_list')).map((n) => n.path).join()), 'nota na pasta nova');
      const ics2 = r.pares.find((p) => p.de === ics)?.para; assert(ics2?.startsWith(`${e.inicio}/Entrada/`), JSON.stringify(r.pares));
      assert((await invoke('fs_read_text', { path: ics2 })).includes('VCALENDAR'), 'arquivo na Entrada');
      assert((await invoke('agenda_export')).startsWith(`${e.inicio}/Entrada/`), 'exportar vai para a Entrada, sem subpasta');
      assert((await invoke('mudanca_plano')).desfazivel, 'dá para desfazer'); await rejects(invoke('mudanca_aplicar'), /já usa/);
      await invoke('notes_create', { name: 'Depois da mudança', folder: null });
    } finally { await invoke('mudanca_desfazer'); }
    assert(await invoke('vault_path') === velho, 'vault de sempre');
    const notas = (await invoke('notes_list')).map((n) => n.path).join(); assert(/Da mudança\/Mudança/.test(notas) && /Depois da mudança/.test(notas), notas);
    assert((await invoke('fs_read_text', { path: ics })).includes('VCALENDAR'), 'o arquivo voltou');
    await rejects(invoke('mudanca_desfazer'), /Não há mudança/);
    for (const n of [rel, 'Depois da mudança.md']) await invoke('notes_delete', { path: n }); await invoke('fs_trash', { path: ics }); w.querySelector('.win-ctl .c').click();
    return `${r.movidos} itens foram e voltaram; regra, só leitura e retirar pela tela`;
  });

  await step('Notas: grafo da nota aberta com Notas, Agenda, Fluxo, pessoas e arquivos, navegar, voltar e abrir no app (#239)', async () => {
    const wm = await import('../windows/wm.js'), vault = await invoke('vault_path'), docs = vault.replace(/\/[^/]+$/, '');
    const ymdL = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10), dia = ymdL(new Date(Date.now() + 3 * 864e5));
    await invoke('notes_write', { path: 'Órion.md', content: 'Com a Lúcia Grafo Prado. Ver [[Órion base]], [[Órion que falta]] e custos-orion-teste.csv' });
    await invoke('notes_write', { path: 'Órion base.md', content: 'x' }); await invoke('notes_write', { path: 'Órion volta.md', content: 'de [[órion]]' });
    await invoke('fs_write_text', { path: `${docs}/custos-orion-teste.csv`, content: 'a' });
    const ev = await invoke('agenda_event_save', { event: { id: 0, title: 'Revisão do orion', start: dia + 'T10:00', end: dia + 'T11:00', all_day: false, location: '', notes: '', color: '', remind: -1, freq: '', until: '' } });
    const pessoa = await invoke('person_save', { person: { id: 0, name: 'Lúcia Grafo Prado', phone: '', email: 'lucia.grafo@exemplo.com', npub: '', notes: '' } });
    const quadro = await invoke('fluxo_board_create', { title: 'Quadro do grafo' }), lista = (await invoke('fluxo_board_get', { id: quadro })).lists[0].id;
    const cartao = await invoke('fluxo_card_create', { list: lista, title: 'Logo do Órion' });
    const fecha = (a) => wm.list().filter((x) => x.appId === a).forEach((x) => wm.close(x.id));
    try {
      const v = await invoke('grafo_vizinhos', { path: 'Órion.md' });
      const tem = (tipo, titulo) => v.itens.find((i) => i.tipo === tipo && i.titulo === titulo);
      assert(tem('nota', 'Órion base')?.path && tem('nota', 'Órion volta')?.motivo === 'Liga para esta nota' && tem('nota', 'Órion que falta')?.path === '', JSON.stringify(v.itens));
      assert(tem('evento', 'Revisão do orion')?.detalhe === dia + 'T10:00' && tem('pessoa', 'Lúcia Grafo Prado') && tem('cartao', 'Logo do Órion')?.quadro === quadro && tem('arquivo', 'custos-orion-teste.csv'), JSON.stringify(v.itens));
      await rejects(invoke('grafo_vizinhos', { path: '../fora.md' }), /não existe/);
      fecha('notes'); await sleep(300); wm.open('notes', { query: 'open=' + encodeURIComponent('Órion.md') });
      const w = await waitFor(() => focusedWin()?.dataset.app === 'notes' && focusedWin(), 4000, 'Notas');
      await waitFor(() => w.querySelector('.ed-folha textarea')?.value.startsWith('Com a Lúcia'), 4000, 'nota aberta');
      [...w.querySelectorAll('button[aria-label="Mais opções"]')].pop().click();
      (await waitFor(() => [...document.querySelectorAll('.menu button, [role=menuitem]')].find((b) => b.textContent.trim() === 'Grafo'), 2000, 'Grafo no menu')).click();
      const item = (t) => [...w.querySelectorAll('.gn-i')].find((b) => b.querySelector('b').textContent === t), centro = () => w.querySelector('.gn-meio b')?.textContent;
      await waitFor(() => item('Logo do Órion') && centro() === 'Órion', 5000, 'grafo da nota');
      const largo = w.querySelector('.gn-tela').clientWidth > 560, n = w.querySelectorAll('.gn-i').length;
      assert(n === 7, `esperava 7 vizinhos: ${[...w.querySelectorAll('.gn-i')].map((b) => b.innerText.replace(/\n/g, ' | ')).join(' / ')}`);
      assert(!largo || w.querySelectorAll('.gn-linhas path').length === n, `linhas: ${w.querySelectorAll('.gn-linhas path').length} de ${n}`);
      item('Lúcia Grafo Prado').click(); await waitFor(() => centro() === 'Lúcia Grafo Prado' && item('Órion'), 4000, 'grafo da pessoa');
      w.querySelector('.gn-meio .btn').click(); await waitFor(() => centro() === 'Órion', 4000, 'voltar');
      item('Órion base').click(); await waitFor(() => centro() === 'Órion base' && item('Órion') && /Órion base/.test(w.querySelector('.ed-bar .grow').textContent), 4000, 'a nota vizinha vira o centro e abre');
      w.querySelector('.gn-meio .btn').click(); await waitFor(() => item('Revisão do orion'), 4000, 'de volta');
      item('Revisão do orion').click(); const dlg = await waitFor(() => document.querySelector('.ag-dialog'), 5000, 'compromisso aberto na Agenda');
      assert(dlg.querySelector('input').value === 'Revisão do orion' && dlg.querySelector('input[type=date]').value === dia, 'compromisso errado');
      dlg.parentElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); fecha('agenda');
      item('Logo do Órion').click(); await waitFor(() => /Logo do Órion/.test(document.querySelector('.fx-back-wrap')?.textContent + (document.querySelector('.fx-back-wrap textarea, .fx-back-wrap input')?.value || '')), 6000, 'cartão aberto no Fluxo'); fecha('fluxo');
      w.querySelector('[data-grafo="todas"]').click(); await waitFor(() => w.querySelector('.gn-tela canvas'), 3000, 'todas as notas');
      w.querySelector('.graph').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); assert(w.querySelector('.graph').hidden, 'Esc fecha o grafo');
      return `${n} vizinhos de 5 lugares${largo ? ', com linhas' : ', em lista'}; pessoa, nota, Voltar, Agenda e Fluxo ok`;
    } finally {
      fecha('notes'); await invoke('agenda_event_delete', { id: ev }); await invoke('person_delete', { id: pessoa }); await invoke('fluxo_board_delete', { id: quadro });
      for (const p of ['Órion.md', 'Órion base.md', 'Órion volta.md']) await invoke('notes_delete', { path: p }); await invoke('fs_trash', { path: `${docs}/custos-orion-teste.csv` });
    }
  });

  await step('Grafo: mapa de tudo, busca, filtros, soltos, detalhe, teclado e abrir no app (#245)', async () => {
    const wm = await import('../windows/wm.js'), vault = await invoke('vault_path'), docs = vault.replace(/\/[^/]+$/, '');
    const dia = new Date(Date.now() + 4 * 864e5).toISOString().slice(0, 10);
    await invoke('notes_write', { path: 'Vésper.md', content: 'Com a Iara Mapa Dias, ver [[Vésper base]] e [[Vésper falta]]; custos-vesper-teste.csv #vespertag' });
    await invoke('notes_write', { path: 'Vésper base.md', content: 'x #vespertag' }); await invoke('notes_write', { path: 'Sozinha de todo.md', content: 'nada' });
    await invoke('fs_write_text', { path: `${docs}/custos-vesper-teste.csv`, content: 'a' }); await invoke('fs_write_text', { path: `${docs}/nada-a-ver-teste.csv`, content: 'a' });
    const ev = await invoke('agenda_event_save', { event: { id: 0, title: 'Revisão do vesper', start: dia + 'T10:00', end: dia + 'T11:00', all_day: false, location: '', notes: '', color: '', remind: -1, freq: '', until: '' } });
    const pessoa = await invoke('person_save', { person: { id: 0, name: 'Iara Mapa Dias', phone: '', email: 'iara@example.com', npub: '', notes: '' } });
    const quadro = await invoke('fluxo_board_create', { title: 'Quadro do mapa' }), cartao = await invoke('fluxo_card_create', { list: (await invoke('fluxo_board_get', { id: quadro })).lists[0].id, title: 'Cartaz do Vésper' });
    const fecha = (a) => wm.list().filter((x) => x.appId === a).forEach((x) => wm.close(x.id));
    try {
      const t = performance.now(), m = await invoke('grafo_mapa'), ms = Math.round(performance.now() - t);
      const liga = (a, b) => m.ligacoes.find((l) => [m.nos[l.de].titulo, m.nos[l.para].titulo].sort().join() === [a, b].sort().join())?.motivo;
      for (const [b, q] of [['Vésper base', 'Ligação [[ ]]'], ['Vésper falta', 'Ligação [[ ]]'], ['Iara Mapa Dias', 'Cita o nome'], ['custos-vesper-teste.csv', 'Cita o arquivo'], ['Revisão do vesper', 'Cita o nome'], ['Cartaz do Vésper', 'Cita o nome'], ['#vespertag', 'Etiqueta']]) assert(liga('Vésper', b) === q, `Vésper e ${b}: ${liga('Vésper', b)}`);
      assert(!m.nos.some((n) => n.titulo === 'nada-a-ver-teste.csv'), 'arquivo sem ligação não entra');
      const w = wm.open('grafo').el;
      const item = (n, onde = '.gm-lista') => [...w.querySelectorAll(`${onde} .gm-i`)].find((b) => b.querySelector('b').textContent === n);
      const busca = await waitFor(() => w.querySelector('.gm-topo input'), 5000, 'Grafo aberto');
      const digita = (v) => { busca.value = v; busca.dispatchEvent(new Event('input', { bubbles: true })); };
      await waitFor(() => w.querySelector('.gm-filtro'), 6000, 'mapa carregado');
      digita('vesper'); assert(item('Vésper') && item('Cartaz do Vésper') && !item('Iara Mapa Dias'), 'busca sem acento');
      w.querySelector('[data-aba=soltos]').click(); digita('sozinha'); assert(item('Sozinha de todo') && w.querySelectorAll('.gm-lista .gm-i').length === 1, 'soltos');
      w.querySelector('[data-aba=ligados]').click(); digita('');
      w.querySelector('.gm-filtro[data-tipo=cartao]').click(); assert(!item('Cartaz do Vésper') && w.querySelector('.gm-filtro[data-tipo=cartao]').getAttribute('aria-pressed') === 'false', 'filtro esconde');
      w.querySelector('.gm-filtro[data-tipo=cartao]').click(); digita('vesper');
      item('Vésper').click(); await waitFor(() => item('Iara Mapa Dias', '.gm-det'), 2000, 'detalhe com as ligações');
      assert(w.querySelectorAll('.gm-det .gm-i').length === 7, `ligações: ${w.querySelector('.gm-det').innerText}`);
      await waitFor(() => { const c = w.querySelector('.gm-tela'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i]) return true; return false; }, 3000, 'mapa desenhado');
      item('custos-vesper-teste.csv', '.gm-det').focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
      await waitFor(() => document.querySelector('.rq-palco pre')?.textContent === 'a', 4000, 'espaço num arquivo do Grafo');
      document.querySelector('.rq-veu').dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })); assert(!document.querySelector('.rq-veu'), 'espaço fecha');
      item('Cartaz do Vésper', '.gm-det').click(); w.querySelector('.gm-det > .btn').click();
      await waitFor(() => document.querySelector('.fx-back-wrap'), 6000, 'cartão aberto no Fluxo'); fecha('fluxo');
      return `${m.nos.length} itens e ${m.ligacoes.length} ligações em ${ms} ms`;
    } finally {
      fecha('grafo'); await invoke('agenda_event_delete', { id: ev }); await invoke('person_delete', { id: pessoa }); await invoke('fluxo_board_delete', { id: quadro });
      for (const p of ['Vésper.md', 'Vésper base.md', 'Sozinha de todo.md']) await invoke('notes_delete', { path: p });
      for (const p of ['custos-vesper-teste.csv', 'nada-a-ver-teste.csv']) await invoke('fs_trash', { path: `${docs}/${p}` });
    }
  });

  await step('Barra de espaço: prévia no Acervo com setas, PDF em páginas, Markdown e documento pela prévia do sistema (#247)', async () => {
    const wm = await import('../windows/wm.js'), casa = (await invoke('fs_places'))[0].path, pasta = `${casa}/olhar-teste`;
    await invoke('fs_mkdir', { parent: casa, name: 'olhar-teste' });
    await invoke('fs_write_text', { path: `${pasta}/a-nota.md`, content: '# Título\n\n**forte** <img src=x onerror=alert(1)>' });
    await invoke('fs_write_text', { path: `${pasta}/b-texto.txt`, content: 'só texto' });
    await invoke('fs_write_text', { path: `${pasta}/c-carta.rtf`, content: '{\\rtf1\\ansi Carta de teste}' });
    const obj = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]>>'];
    let pdf = '%PDF-1.4\n'; const pos = obj.map((o, i) => { const p = pdf.length; pdf += `${i + 1} 0 obj${o}endobj\n`; return p; }), x = pdf.length;
    pdf += `xref\n0 5\n0000000000 65535 f \n${pos.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size 5/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
    await invoke('fs_write_text', { path: `${pasta}/d-folhas.pdf`, content: pdf });
    const win = wm.open('files', { payload: { path: pasta } }), w = win.el;
    try {
      await waitFor(() => w.querySelectorAll('tr[data-path]').length === 4, 6000, 'pasta no Acervo');
      const tecla = (key, alvo = document.body) => alvo.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })), veu = () => document.querySelector('.rq-veu'), nome = () => veu()?.querySelector('.rq-nome').textContent;
      document.activeElement?.blur(); tecla('ArrowDown'); assert(/a-nota/.test(w.querySelector('.row-sel')?.textContent), 'a seta escolhe o primeiro');
      tecla(' '); const md = await waitFor(() => veu()?.querySelector('.rq-md'), 5000, 'Markdown formatado');
      assert(md.querySelector('h1')?.textContent === 'Título' && !md.querySelector('img'), `Markdown seguro: ${md.innerHTML}`);
      tecla('ArrowDown', veu()); await waitFor(() => veu().querySelector('pre')?.textContent === 'só texto', 4000, 'texto');
      assert(/b-texto/.test(w.querySelector('.row-sel')?.textContent), 'a seleção acompanha');
      tecla('ArrowDown', veu()); const r = await waitFor(() => /c-carta/.test(nome()) && (veu().querySelector('.rq-palco > img') || veu().querySelector('.rq-ficha .muted')), 14000, 'prévia do sistema');
      const sistema = r.tagName === 'IMG'; if (sistema) await waitFor(() => r.naturalWidth > 100, 3000, 'imagem da prévia'); else assert(/prévia/i.test(r.textContent), r.textContent);
      tecla('ArrowDown', veu()); await waitFor(() => veu().querySelectorAll('.rq-folha').length === 2 && veu().querySelector('.rq-folha img')?.naturalWidth > 200, 8000, 'páginas do PDF');
      assert(/2 páginas · 4 de 4/.test(veu().querySelector('.rq-dado').textContent), veu().querySelector('.rq-dado').textContent);
      tecla(' ', veu()); assert(!veu() && /d-folhas/.test(w.querySelector('.row-sel')?.textContent), 'espaço fecha e a seleção fica');
      return sistema ? 'rtf desenhado pela prévia do macOS' : 'a prévia do macOS não respondeu aqui: ficha com o motivo';
    } finally { wm.close(win.id); await invoke('fs_trash', { path: pasta }); }
  });

  await step('Estúdio em janela estreita e Mesa igual nos dois temas (#244, #246)', async () => {
    const wm = await import('../windows/wm.js'), win = wm.open('studio'), w = win.el, raiz = document.documentElement, tema = raiz.dataset.theme;
    try {
      await waitFor(() => w.querySelector('[data-modulo=vetor]'), 5000, 'Estúdio'); win.ctx.suite.ir('vetor');
      await waitFor(() => w.querySelector('.es-dock .es-pn'), 8000, 'Vetor');
      const larg = (n) => { w.style.width = n + 'px'; }, lado = w.querySelector('.su-lado'), dock = w.querySelector('.es-dock');
      larg(700); await waitFor(() => lado.classList.contains('lado-encolhido') && dock.hidden, 3000, 'coluna e painéis encolhem');
      const palco = w.querySelector('.es-palco').clientWidth; assert(palco > 420, `tela de desenho com ${palco} px`);
      [...w.querySelectorAll('.es-icones button')].find((b) => b.title === 'Camadas').click(); await waitFor(() => w.querySelector('.es-flut [data-painel]'), 2000, 'painel por cima');
      larg(1150); await waitFor(() => !lado.classList.contains('lado-encolhido') && !dock.hidden && !w.querySelector('.es-flut'), 3000, 'tudo volta');
      const casa = (await invoke('fs_places'))[0].path, pasta = `${casa}/Desktop`; await (await import('../desktop/mesa.js')).iniciar(); await invoke('fs_mkdir', { parent: casa, name: 'Desktop' }).catch(() => {}); await invoke('fs_write_text', { path: `${pasta}/tema-teste.md`, content: 'x' }); document.dispatchEvent(new CustomEvent('exc-arquivos'));
      const no = () => [...document.querySelectorAll('#mesa .ms-it')].find((n) => n.dataset.k === 'tema-teste.md'); await waitFor(no, 8000, 'arquivo na Mesa'); // a Mesa redesenha os ícones quando o disco avisa
      const cores = async (t) => { raiz.dataset.theme = t; await sleep(350); const p = getComputedStyle(no().querySelector('.ig path')); return p.fill + p.stroke; };
      const [a, b] = [await cores('dark'), await cores('light')];
      assert(a === b, `ícone muda com o tema: ${a} / ${b}`); const fundo = getComputedStyle(no().querySelector('.ms-nome')).backgroundColor; assert(/^(rgba\(0, 0, 0, 0\)|transparent)$/.test(fundo), `nome sem caixa: ${fundo}`);
      await invoke('fs_trash', { path: `${pasta}/tema-teste.md` });
      return `tela de desenho com ${palco} px numa janela de 700`;
    } finally { if (tema) raiz.dataset.theme = tema; else delete raiz.dataset.theme; wm.close(win.id); }
  });

  await step('Banco local: conversas, histórico, favoritos', async () => {
    const conv = await invoke('conv_new', { title: 'Teste' });
    const cl = await invoke('conv_list');
    assert(cl.some((c) => c.id === conv), JSON.stringify(cl));
    const fav = await invoke('bookmark_toggle', { url: 'https://example.com/', title: 'Ex' });
    assert(fav === true, 'favorito não marcado');
    const bl = await invoke('bookmarks_list');
    assert(bl.some((b) => b.url === 'https://example.com/'), JSON.stringify(bl));
    return `conv ${conv}`;
  });

  await step('Távola: contatos Nostr no banco local', async () => {
    const npub = 'npub10elfcs4fr0l0r8af98jlmgdh9c8tcxjvz9qkw038js35mp4dma8qzvjptg';
    await rejects(invoke('contact_save', { npub: npub.slice(0, -1) + 'h', name: 'Ana' }), /inválida/);
    await rejects(invoke('contact_save', { npub, name: '' }), /nome/);
    await invoke('contact_save', { npub, name: 'Ana' });
    await invoke('contact_save', { npub, name: 'Ana Souza' });
    let l = await invoke('contacts_list');
    assert(l.length === 1 && l[0].name === 'Ana Souza', JSON.stringify(l));
    await invoke('contact_delete', { npub });
    l = await invoke('contacts_list');
    assert(l.length === 0, JSON.stringify(l));
    return 'salvar, renomear, excluir; npub com checksum errado recusada';
  });

  await step('Nova: streaming real com Ollama', async () => {
    const st = await invoke('ai_status');
    if (!st.reachable) throw new Error(`Ollama inacessível: ${st.error}`);
    const model = st.models.find((m) => m.startsWith('qwen2.5')) || st.models[0];
    assert(model, 'nenhum modelo instalado');
    const conv = await invoke('conv_new', { title: null });
    let chunks = 0;
    const un = await listen('ai-chunk', (e) => { if (e.payload.conv === conv) chunks++; });
    const done = waitEvent('ai-done', (p) => p.conv === conv, 60000);
    await invoke('ai_send', { conv, content: 'Responda só com: Olá, informação.', context: null, model });
    const d = await done; un();
    assert(!d.error, d.error);
    const msgs = await invoke('conv_messages', { id: conv });
    const reply = msgs.filter((m) => m.role === 'assistant').pop()?.content || '';
    assert(reply && !reply.includes('�'), `resposta: ${reply}`);
    return `${chunks} pedaços, modelo ${model}: ${reply.slice(0, 60)}`;
  });

  await step('Nova agente com modelo real: pedidos em português viram ações nos apps', async () => {
    const st = await invoke('ai_status');
    if (!st.reachable) throw new Error(`Ollama inacessível: ${st.error}`);
    const { escolher, bilhoes } = await import('../ai/nova-modelos.js');
    const model = escolher(st.models, 'marque uma reunião');
    if (bilhoes(model) < 3) return 'pulado: sem modelo com ferramentas (4B ou mais) instalado';
    const { runAgent } = await import('../ai/nova-agent.js');
    await invoke('person_save', { person: { id: 0, name: 'Carlos Real', phone: '+5531966665555', email: 'carlos@exemplo.com', npub: '', notes: '' } });
    const asked = [];
    const confirm = async (c) => { asked.push(c.name); return false; };
    const t0 = Date.now();
    const d = new Date(); d.setDate(d.getDate() + 1);
    const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const a = await runAgent({ text: 'Marque na agenda "Reunião com Carlos" amanhã às 15h no escritório.', model, confirm });
    const occ = await invoke('agenda_range', { from: ymd + 'T00:00', to: ymd + 'T23:59' });
    const ev = occ.find((o) => /carlos/i.test(o.title));
    assert(ev && ev.occ_start.slice(11, 16) === '15:00', `evento: ${JSON.stringify(occ)} | passos ${JSON.stringify(a.steps.map((x) => [x.name, x.status, x.error, x.args]))} | ${a.reply}`);
    const b = await runAgent({ text: 'Crie uma nota chamada "Ideias do projeto" com três ideias curtas para um app de tarefas.', model, confirm });
    const notes = await invoke('notes_search', { query: 'Ideias do projeto' });
    assert(notes.length || b.steps.some((x) => x.name === 'create_note' && x.status === 'done'), `nota: ${JSON.stringify(b.steps.map((x) => [x.name, x.status, x.error]))} | ${b.reply}`);
    const c = await runAgent({ text: 'Apague da agenda o compromisso "Reunião com Carlos" de amanhã.', model, confirm });
    assert(asked.includes('delete_event'), `exclusão sem pedir confirmação: ${JSON.stringify(c.steps.map((x) => [x.name, x.status]))} | ${c.reply}`);
    const trail = [a, b, c].map((r) => r.steps.map((x) => `${x.name}:${x.status}`).join('+')).join(' | ');
    return `${model} em ${Math.round((Date.now() - t0) / 1000)}s: compromisso às 15h, nota criada, exclusão só com confirmação (negada) [${trail}] — “${c.reply.slice(0, 60)}”`;
  });

  await step('Avalon: favorito com o logo do site; botão com hidden some de verdade', async () => {
    await invoke('bookmark_toggle', { url: 'https://www.youtube.com/', title: 'YouTube' });
    const wm = await import('../windows/wm.js');
    wm.byApp('browser').forEach((x) => wm.close(x.id)); await sleep(300); // a tela inicial lê os favoritos ao abrir
    const w = wm.open('browser'); await w.ready;
    const selo = () => [...w.el.querySelectorAll('.hm-badge svg')].length;
    await waitFor(() => selo() > 0, 5000, 'logo do favorito');
    const n = selo();
    await invoke('bookmark_toggle', { url: 'https://www.youtube.com/', title: 'YouTube' });
    const b = document.createElement('button'); b.className = 'btn primary'; b.hidden = true; document.body.append(b);
    const d = getComputedStyle(b).display; b.remove();
    assert(d === 'none', `botão oculto com display ${d}`);
    return `${n} logo(s); botão oculto não aparece`;
  });

  await step('Browser: abrir aba, carregar página, fechar', async () => {
    // abas só têm WebView com a janela do Browser aberta
    document.querySelector('#dock button[aria-label="Avalon"]').click();
    await sleep(1500);
    const loaded = waitEvent('tabs-changed', (s) => s.tabs.some((t) => t.url.startsWith('https://example.com')), 30000);
    // decisão #141: o título real chega da página; o ícone só se o site tiver um (nunca um genérico)
    const meta = waitEvent('tabs-changed', (s) => s.tabs.some((t) => t.url.startsWith('https://example.com') && t.title === 'Example Domain'), 30000);
    const snap = await invoke('tab_new', { url: 'https://example.com' });
    assert(snap.tabs.length >= 1, JSON.stringify(snap));
    await loaded;
    const m = (await meta).tabs.find((t) => t.title === 'Example Domain');
    assert(m.icon == null || /^data:image\/png;base64,/.test(m.icon), `ícone inesperado: ${String(m.icon).slice(0, 40)}`);
    await sleep(300);
    const aba = [...document.querySelectorAll('.bw-tabs .tab')].find((x) => x.textContent.includes('Example Domain'));
    assert(aba, 'a aba deveria mostrar o título da página');
    assert(!!aba.querySelector('img.fav') === !!m.icon && !aba.querySelector('.fav:not(img)'), 'sem favicon do site, a aba não leva ícone');
    results.__tab = snap.active;
    return `aba ${snap.active}: “${m.title}”, ${m.icon ? 'favicon do site' : 'sem favicon (o site não tem)'}`;
  });

  await step('Isolamento: página web não chama comandos do app', async () => {
    const id = results.__tab;
    assert(id, 'sem aba');
    const probe = waitEvent('selftest-probe', (p) => p.tab === id, 15000);
    await invoke('selftest_probe_tab', { id });
    const p = await probe;
    assert(p.result !== 'allowed', `PÁGINA REMOTA CONSEGUIU CHAMAR bainha_status: ${p.detail}`);
    return `${p.result}: ${decodeURIComponent(p.detail || '')}`.slice(0, 160);
  });

  await step('Avalon: foto da página fica no lugar dela quando um painel abre', async () => {
    const wm = await import('../windows/wm.js');
    const w = wm.byApp('browser')[0] || wm.open('browser'); await w.ready;
    wm.restore(w.id); wm.focus(w.id); // o passo anterior clica na Dock, que pode ter minimizado a janela
    const c = await waitFor(() => { const x = w.el.querySelector('.bw-content')?.getBoundingClientRect(); return x?.width > 200 && x; }, 4000, 'Avalon à vista');
    await sleep(800);
    const t = performance.now(), b = await invoke('browser_foto'), ms = Math.round(performance.now() - t);
    const u = new Uint8Array(b);
    assert(u[0] === 0xff && u[1] === 0xd8, `não é JPEG: ${u.length} bytes, ${[...u.slice(0, 8)]}, ${Object.prototype.toString.call(b)}`);
    const i = await createImageBitmap(new Blob([b], { type: 'image/jpeg' }));
    assert(i.width >= c.width / 2, `foto de ${i.width}×${i.height} para uma página de ${c.width}×${c.height}`);
    return `${i.width}×${i.height}, ${Math.round(u.length / 1024)} KB em ${ms} ms`;
  });

  await step('Mosaico: Fixar no Mosaico a partir de uma aba da Avalon', async () => {
    const id = results.__tab;
    assert(id, 'sem aba');
    const col = await invoke('mosaic_collection_save', { id: null, name: 'Testes' });
    const pinned = waitEvent('mosaico-pinned', (p) => p.ok !== undefined, 15000);
    await invoke('mosaic_pick_mode', { tab: id, collection: col });
    await invoke('selftest_pin_click', { id });
    const r = await pinned;
    assert(r.ok, 'falhou: ' + r.error);
    const pins = await invoke('mosaic_pins', { collection: col, query: '' });
    assert(pins.length === 1 && pins[0].title === 'Quadrado de teste' && pins[0].page.startsWith('https://example.com') && pins[0].thumb.startsWith('data:image/jpeg') && pins[0].w === 2, JSON.stringify(pins.map((p) => ({ ...p, thumb: p.thumb.slice(0, 30) }))));
    await rejects(invoke('mosaic_add_url', { collection: col, src: 'http://127.0.0.1:8080/x.png', page: null, title: null }), /rede local/);
    await rejects(invoke('mosaic_add_url', { collection: col, src: 'http://192.168.0.1/x.png', page: null, title: null }), /rede local/);
    return 'clique na imagem da página virou pin com miniatura local; rede local recusada';
  });

  await step('Avalon: botões sobre a imagem baixam e fixam na coleção escolhida', async () => {
    const id = results.__tab;
    assert(id, 'sem aba');
    const baixou = waitEvent('downloads-changed', (l) => l.some((d) => d.name.startsWith('Foto de teste') && d.status === 'concluído'), 15000);
    await invoke('selftest_image_button', { id, botao: 0 });
    const d = (await baixou).find((x) => x.name.startsWith('Foto de teste'));
    const menu = waitEvent('selftest-colecoes', () => true, 15000);
    await invoke('selftest_image_button', { id, botao: 1 });
    const n = await menu;
    assert(n >= 1, 'menu sem coleções');
    const col = await invoke('mosaic_collection_save', { id: null, name: 'Pelo botão' });
    const pinned = waitEvent('mosaico-pinned', (p) => p.ok !== undefined, 15000);
    await invoke('mosaic_pin_pendente', { collection: col });
    const r = await pinned;
    assert(r.ok, 'falhou: ' + r.error);
    const pins = await invoke('mosaic_pins', { collection: col, query: '' });
    assert(pins.length === 1 && pins[0].title === 'Foto de teste', JSON.stringify(pins.map((p) => p.title)));
    await rejects(invoke('mosaic_pin_pendente', { collection: col }), /Nenhuma imagem/);
    return `${d.name} baixada; imagem fixada na coleção escolhida entre ${n}`;
  });

  // Pedidos reais de câmera não entram aqui: no autoteste o getUserMedia nunca chegou ao tratador
  // (provável bloqueio da autorização de câmera do macOS para o processo, sem diálogo). Ver docs/TESTE-MANUAL-FASE2.md.
  await step('Permissões por site: salvar, listar, validar e remover', async () => {
    await rejects(invoke('site_perm_set', { site: 'example.com', kind: 'geolocation', decision: 'allow' }), /inválida/);
    await rejects(invoke('site_perm_set', { site: 'a b/c', kind: 'camera', decision: 'allow' }), /inválido/);
    await invoke('site_perm_set', { site: 'Meet.Jit.Si', kind: 'camera', decision: 'allow' });
    await invoke('site_perm_set', { site: 'meet.jit.si', kind: 'camera', decision: 'block' });
    let l = await invoke('site_perms_list');
    assert(l.length === 1 && l[0].site === 'meet.jit.si' && l[0].decision === 'block', JSON.stringify(l));
    await invoke('site_perm_delete', { site: 'meet.jit.si', kind: 'camera' });
    l = await invoke('site_perms_list');
    assert(l.length === 0, JSON.stringify(l));
    return 'ok';
  });

  await step('Browser: download vai para ~/Downloads/Excalibur', async () => {
    const id = results.__tab;
    assert(id, 'sem aba');
    const done = waitEvent('downloads-changed', (l) => l.some((d) => d.name.startsWith('teste') && d.status !== 'baixando'), 20000);
    await invoke('selftest_download_in_tab', { id });
    const list = await done;
    const d = list.find((x) => x.name.startsWith('teste') && x.status !== 'baixando');
    assert(d.status === 'concluído', `status ${d.status}: ${JSON.stringify(d)}`);
    assert(d.path.startsWith(`${home}/Downloads/Excalibur/`), d.path);
    const txt = await invoke('fs_read_text', { path: d.path });
    assert(txt === 'conteúdo de teste do Excalibur', `conteúdo: ${txt}`);
    await invoke('tab_close', { id });
    return d.name;
  });

  await step('Sistema: consumo medido', async () => {
    const s = await invoke('system_stats');
    assert(s.rss_kb > 0, JSON.stringify(s));
    return `${Math.round(s.rss_kb / 1024)} MB (processo principal)`;
  });

  await runUi();
  await runLeakScenarios();
  finish();
}

// ---------------------------------------------------------------- interface (cliques no DOM real)
const jsErrors = [];
addEventListener('error', (e) => jsErrors.push(`${e.message} @ ${e.filename}:${e.lineno}`));
// diagnóstico: guarda o último comando que falhou com cada mensagem, para dizer de onde veio a rejeição
const failedCmds = new Map();
try {
  const core = window.__TAURI__.core, orig = core.invoke.bind(core);
  const wrapped = (cmd, args, o) => orig(cmd, args, o).catch((err) => { failedCmds.set(String(err?.message ?? err), `${cmd} ${JSON.stringify(args || {}).slice(0, 160)}`); throw err; });
  Object.defineProperty(core, 'invoke', { value: wrapped, configurable: true, writable: true });
} catch { /* objeto congelado: segue sem o diagnóstico */ }
addEventListener('unhandledrejection', (e) => { const m = String(e.reason?.message ?? e.reason); jsErrors.push(`rejeição: ${m}${failedCmds.has(m) ? ` [de ${failedCmds.get(m)}]` : ''}`); });
const errToasts = [];
new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.classList?.contains('err') && errToasts.push(n.textContent))))
  .observe(document.getElementById('toasts'), { childList: true });

async function waitFor(fn, ms = 4000, what = 'condição') {
  const t0 = Date.now();
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}`); await sleep(80); }
}
const focusedWin = () => document.querySelector('#windows .win.focused');
const byText = (root, sel, text) => [...root.querySelectorAll(sel)].find((n) => n.textContent.trim() === text);
function setInput(input, value) { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); }

export async function runUi() {
  // fecha o que o boot abriu para começar limpo
  document.querySelectorAll('#windows .win .win-ctl .c').forEach((b) => b.click());
  await sleep(300);

  for (const btn of [...document.querySelectorAll('#dock button[data-app]')]) {
    const label = btn.getAttribute('aria-label');
    await step(`UI: abrir ${label} pelo Dock`, async () => {
      const e0 = jsErrors.length, t0 = errToasts.length;
      btn.click();
      const w = await waitFor(() => { const f = focusedWin(); return f && f.getAttribute('aria-label') === label && f; }, 4000, `janela ${label}`);
      await sleep(700); // deixa o módulo carregar e fazer as primeiras chamadas
      const body = w.querySelector('.win-body');
      assert(body.children.length > 0 && !body.querySelector('.app-erro'), `corpo vazio ou falha: ${body.textContent.slice(0, 120)}`);
      assert(jsErrors.length === e0, `erro de JS: ${jsErrors.slice(e0).join(' | ')}`);
      const toasts = errToasts.slice(t0);
      return toasts.length ? `abriu; aviso(s) de erro: ${toasts.join(' | ')}` : 'abriu sem erros';
    });
  }

  await step('Acervo: cada formato aparece com seu ícone e tipo', async () => {
    const home = (await invoke('vault_path')).replace(/\/Documents\/ExcaliburVault$/, '');
    for (const n of ['foto.png', 'relatorio.pdf', 'planilha.xlsx', 'musica.mp3', 'codigo.rs', 'pacote.zip']) {
      await invoke('fs_write_text', { path: `${home}/teste/${n}`, content: 'x' });
    }
    const w = await focusApp('Acervo');
    const mod = await import('../files/explorer.js');
    if (mod.onOpen) mod.onOpen({ payload: { path: `${home}/teste` } });
    const rows = await waitFor(() => { const r = [...w.querySelectorAll('tbody tr')]; return r.some((x) => x.textContent.includes('relatorio.pdf')) && r; }, 5000, 'lista da pasta');
    const info = rows.map((r) => [r.querySelector('.name-cell span:last-child')?.textContent, r.children[1]?.textContent, !!r.querySelector('.fi svg')]);
    const want = { 'foto.png': 'Imagem', 'relatorio.pdf': 'PDF', 'planilha.xlsx': 'Planilha', 'musica.mp3': 'Áudio', 'codigo.rs': 'Código', 'pacote.zip': 'Arquivo compactado' };
    for (const [name, type] of Object.entries(want)) {
      const row = info.find((x) => x[0] === name);
      assert(row && row[1] === type && row[2], `${name}: ${JSON.stringify(row)}`);
    }
    assert(!w.textContent.includes('···') && !/\bTXT\b|\bIMG\b/.test(w.querySelector('tbody').textContent), 'rótulos antigos ainda aparecem');
    // barra de caminho embaixo, numa linha só, a partir do Início; exibir/ocultar; clicar sobe para a pasta
    const cam = w.querySelector('.ac-caminho'), nomes = () => [...cam.querySelectorAll('.ac-pasta')].map((x) => x.textContent);
    assert(nomes().join('/') === 'Início/teste' && cam.getBoundingClientRect().height < 34, `caminho: ${nomes()}`);
    assert(cam.getBoundingClientRect().top > w.querySelector('tbody').getBoundingClientRect().top, 'o caminho não está embaixo da lista');
    const alt = w.querySelector('.ac-status-b');
    alt.click(); assert(getComputedStyle(cam).display === 'none' && alt.textContent === 'Exibir caminho', 'ocultar caminho');
    alt.click(); assert(getComputedStyle(cam).display !== 'none' && alt.textContent === 'Ocultar caminho', 'exibir caminho');
    cam.querySelector('.ac-pasta').click();
    await waitFor(() => nomes().join('/') === 'Início', 3000, 'clicar em Início no caminho');
    // coluna da esquerda: pastas padrão do sistema na ordem do Finder; a que falta é criada no primeiro clique
    const lugares = () => [...w.querySelectorAll('.ac-grupo[aria-label="Favoritos"] .ac-lugar')];
    const ordem = lugares().map((x) => x.textContent).join(',');
    assert(/^Início,Mesa,Documentos,Downloads,Imagens,Músicas,(Filmes|Vídeos)$/.test(ordem), ordem);
    const mus = lugares().find((x) => x.textContent === 'Músicas');
    mus.click();
    await waitFor(() => nomes().join('/') === 'Início/Músicas', 4000, 'abrir Músicas pela coluna');
    assert(w.querySelector('.ac-lugar.on')?.textContent === 'Músicas' && (await invoke('fs_list', { path: (await invoke('fs_places')).find((p) => p.id === 'musicas').path })), 'Músicas marcada e existente');
    // encolhida, a coluna fica só com os ícones (decisão #130): nome no aria-label, texto escondido, a marcada continua
    const ladoAc = w.querySelector('.ac-lado');
    ladoAc.querySelector(':scope > .lado-encolher').click();
    try {
      await waitFor(() => ladoAc.offsetWidth === 52, 2000, 'Acervo encolhido em 52px').catch(() => { throw new Error(`largura ${ladoAc.offsetWidth}px`); });
      const icones = lugares().filter((x) => x.querySelector('.ac-lico').offsetWidth > 0 && x.querySelector('.lado-texto').getBoundingClientRect().width <= 1); // texto fora da tela, ainda no leitor de tela (#132)
      assert(icones.length === lugares().length && w.querySelector('.ac-lugar.on')?.getAttribute('aria-label') === 'Músicas', `ícones ${icones.length}/${lugares().length}`);
    } finally { ladoAc.querySelector(':scope > .lado-encolher').click(); }
    // grade: pasta, folha com o selo da extensão e miniatura da imagem (SVG de verdade, pelo protocolo asset)
    await invoke('fs_write_text', { path: `${home}/teste/desenho.svg`, content: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="#3a7"/></svg>' });
    mod.onOpen({ payload: { path: `${home}/teste` } });
    await waitFor(() => w.querySelector('tbody')?.textContent.includes('desenho.svg'), 4000, 'svg listado');
    w.querySelector('.seg-btn[aria-label="Ver em grade"]').click();
    const g = await waitFor(() => w.querySelector('.grid-view'), 3000, 'grade');
    const selo = [...g.querySelectorAll('.gi')].find((x) => x.textContent.endsWith('relatorio.pdf'))?.querySelector('.ext')?.textContent;
    assert(selo === 'PDF', `selo do PDF: ${selo}`);
    await waitFor(() => [...g.querySelectorAll('.gi')].find((x) => x.textContent.endsWith('desenho.svg'))?.querySelector('.com-mini img')?.naturalWidth > 0, 5000, 'miniatura da imagem');
    w.querySelector('.seg-btn[aria-label="Ver em lista"]').click();
    return `${info.length} linhas com ícone SVG e tipo em pt-BR; caminho embaixo navega e oculta; coluna com ${ordem}; grade com selo e miniatura`;
  });

  await step('Merlim: exibição por categoria (como o Iniciar do Windows), abrir categoria, grade A–Z', async () => {
    const w = await focusApp('Merlim');
    await waitFor(() => w.querySelector('.merlim-exib'), 5000, 'Merlim montado');
    const exib = async (nome) => {
      w.querySelector('.merlim-exib').click();
      const it = await waitFor(() => [...document.querySelectorAll('.menu .it')].find((x) => x.textContent.includes(nome)), 2000, `opção ${nome}`);
      it.click(); await sleep(150);
    };
    await exib('Categoria');
    const cats = [...w.querySelectorAll('.merlim-cat .merlim-cat-nome')].map((x) => x.textContent);
    assert(cats.includes('Produtividade') && cats.includes('Entretenimento') && cats.includes('Utilitários e Ferramentas'), `categorias: ${cats}`);
    const ent = [...w.querySelectorAll('.merlim-cat')].find((c) => c.textContent.includes('Entretenimento'));
    assert(ent.querySelectorAll('.merlim-mini').length >= 2, 'bloco sem ícones');
    ent.click();
    await waitFor(() => w.querySelector('.merlim-cat-cab h3')?.textContent === 'Entretenimento', 2000, 'categoria aberta');
    const nomes = [...w.querySelectorAll('.merlim-app .merlim-name')].map((x) => x.textContent);
    assert(nomes.includes('Taliesin') && nomes.includes('Livreiro'), `apps da categoria: ${nomes}`);
    byText(w, 'button', '‹ Todos').click(); await sleep(100);
    assert(w.querySelector('.merlim-quem') && w.querySelector('.merlim-energia'), 'rodapé com conta e energia');
    await exib('Grade');
    const todos = [...w.querySelectorAll('.merlim-app .merlim-name')].map((x) => x.textContent);
    assert(todos.length > 10 && todos.join() === [...todos].sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' })).join(), `grade fora de ordem: ${todos}`);
    return `${cats.length} categorias; Entretenimento abre Taliesin e Livreiro; grade com ${todos.length} apps em ordem`;
  });

  await step('Merlim: remover e fixar um app fechado muda o Dock', async () => {
    const w = await focusApp('Merlim');
    const dockHas = (l) => [...document.querySelectorAll('#dock button')].some((b) => b.getAttribute('aria-label') === l);
    const pin = () => [...w.querySelectorAll('.merlim-app')].find((c) => c.querySelector('.merlim-name')?.textContent === 'Leitor').querySelector('.merlim-pin');
    document.querySelectorAll('#windows .win[aria-label="Leitor"] .win-ctl .c').forEach((b) => b.click());
    await sleep(600);
    assert(dockHas('Leitor'), 'Leitor deveria começar no Dock');
    pin().click(); await sleep(300);
    assert(!dockHas('Leitor') && pin().textContent === 'Fixar na Dock', 'não saiu do Dock');
    pin().click(); await sleep(300);
    assert(dockHas('Leitor') && pin().textContent === 'Remover da Dock', 'não voltou ao Dock');
    const tops = [...w.querySelectorAll('.merlim-pin')].map((b) => Math.round(b.getBoundingClientRect().top));
    const rows = new Map(); [...w.querySelectorAll('.merlim-app')].forEach((c, i) => { const r = Math.round(c.getBoundingClientRect().top); rows.set(r, [...(rows.get(r) || []), tops[i]]); });
    assert([...rows.values()].every((t) => new Set(t).size === 1), 'botões desalinhados na mesma linha');
    return 'removido e fixado de novo; botões alinhados por linha';
  });

  await step('Dock: arrastar reordena, solto fora remove, do Merlim fixa no ponto e o menu remove', async () => {
    const order = () => [...document.querySelectorAll('#dock .dk[data-app]')].map((b) => b.dataset.app);
    const btn = (id) => document.querySelector(`#dock .dk[data-app="${id}"]`);
    const fire = (node, type, dt, x = 0, y = 0) => node.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
    const saved = await invoke('settings_get');
    const before = order();
    const dockMod = await import('../dock/dock.js');
    try {
    // 1) Lixeira para antes do Merlim (metade esquerda do alvo)
    let dt = new DataTransfer(), src = btn('trash'), t = btn('apps'), r = t.getBoundingClientRect();
    fire(src, 'dragstart', dt); fire(t, 'dragover', dt, r.left + 2, r.top + 4); fire(t, 'drop', dt, r.left + 2, r.top + 4); fire(src, 'dragend', dt);
    assert(order().indexOf('trash') === order().indexOf('apps') - 1, `não reordenou: ${order()}`);
    // 2) metade direita do último ícone: vira o último
    const last = order().filter((a) => a !== 'trash').pop();
    dt = new DataTransfer(); src = btn('trash'); t = btn(last); r = t.getBoundingClientRect();
    fire(src, 'dragstart', dt); fire(t, 'drop', dt, r.right - 2, r.top + 4); fire(src, 'dragend', dt);
    assert(order().at(-1) === 'trash', `não foi para o fim: ${order()}`);
    // 3) solto longe da Dock: sai da Dock
    const victim = ['privacy', 'vault', 'settings', 'mail'].find((a) => dockMod.isPinned(a) && btn(a));
    assert(victim, `nenhum app fixado para o teste: ${order()}`);
    dt = new DataTransfer(); src = btn(victim);
    const dr = document.getElementById('dock').getBoundingClientRect(), far = { x: Math.round(innerWidth / 2), y: Math.max(5, Math.round(dr.top - 200)) };
    let seen = null; const spy = (e) => { seen = [e.clientX, e.clientY, e.dataTransfer ? 'dt' : 'sem dt']; };
    document.addEventListener('dragover', spy, true);
    const okStart = fire(src, 'dragstart', dt); fire(document.body, 'dragover', dt, far.x, far.y);
    const marked = src.classList.contains('dragging');
    fire(src, 'dragend', dt, far.x, far.y);
    document.removeEventListener('dragover', spy, true);
    assert(!dockMod.isPinned(victim), `arrastar ${victim} para fora não removeu (marcado ${marked}; dock ${Math.round(dr.left)},${Math.round(dr.top)} ${Math.round(dr.width)}x${Math.round(dr.height)}; ponto ${far.x},${far.y}; dragover visto ${JSON.stringify(seen)}; dragstart ${okStart}; janela ${innerWidth}x${innerHeight})`);
    // 4) app vindo do Merlim solto sobre um ícone: fixa antes dele
    dt = new DataTransfer(); dt.setData('application/x-excalibur-app', victim); t = btn('chat'); r = t.getBoundingClientRect();
    fire(t, 'dragover', dt, r.left + 2, r.top + 4); fire(t, 'drop', dt, r.left + 2, r.top + 4);
    assert(dockMod.isPinned(victim) && order()[order().indexOf('chat') - 1] === victim, `do Merlim não fixou no ponto: ${order()}`);
    // 5) menu do botão direito: Remover da Dock e Manter na Dock
    const menuPick = async (id, label) => {
      btn(id).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      await sleep(150);
      // só dentro do menu aberto: o Merlim tem botões com o mesmo texto
      const it = [...document.querySelectorAll('.menu[role=menu] button, .menu[role=menu] [role=menuitem]')].find((x) => x.textContent.trim() === label);
      assert(it, `item “${label}” não apareceu`); it.click(); await sleep(200);
    };
    await menuPick('vault', 'Remover da Dock');
    // com a janela da Cofre aberto o ícone fica na Dock como app aberto (igual ao macOS); conta a lista fixa
    assert(!dockMod.isPinned('vault'), 'menu não removeu');
    await sleep(400);
    const disk = (await invoke('settings_get')).dock_order;
    assert(!disk.includes('vault') && disk.at(-1) === 'trash', `ordem não foi salva: ${disk}`);
    } finally {
      await invoke('settings_set', { patch: { dock_order: saved.dock_order.length ? saved.dock_order : before } });
      dockMod.setPinned(saved.dock_order.length ? saved.dock_order : before);
    }
    return 'reordenar, fim, remover arrastando, fixar do Merlim, menu e gravação ok';
  });

  // ---------- Mesa (decisão #220)
  const casaM = (await invoke('fs_places'))[0].path;
  const mesaT = async () => {
    const m = await import('../desktop/mesa.js'), wm = await import('../windows/wm.js');
    await m.iniciar();
    const pasta = `${casaM}/Desktop`;
    return { m, wm, pasta, no: document.getElementById('mesa'), de: (k) => [...document.querySelectorAll('#mesa .ms-it')].find((x) => x.dataset.k === k), nomes: async (d = pasta) => (await invoke('fs_list', { path: d })).map((e) => e.name) };
  };
  const clicaM = (n, x = {}) => { n.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, ...x })); n.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, ...x })); n.dispatchEvent(new MouseEvent('click', { bubbles: true, ...x })); };
  const solta = (src, alvo, { x = null, y = null, altKey = false } = {}) => {
    const dt = new DataTransfer(), r = src.getBoundingClientRect(), a = alvo.getBoundingClientRect();
    const ev = (n, t, cx, cy) => n.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: cx, clientY: cy, altKey }));
    const cx = x ?? a.left + a.width / 2, cy = y ?? a.top + a.height / 2;
    ev(src, 'dragstart', r.left + r.width / 2, r.top + r.height / 2);
    const aceito = !ev(alvo, 'dragover', cx, cy);
    if (aceito) ev(alvo, 'drop', cx, cy);
    if (src.isConnected) ev(src, 'dragend', cx, cy); else document.dispatchEvent(new DragEvent('dragend', { bubbles: true }));
    return aceito;
  };
  const confirmaM = async (texto) => (await waitFor(() => [...document.querySelectorAll('.alerta .btn')].find((b) => b.textContent === texto), 3000, `confirmação “${texto}”`)).click();

  await step('Mesa: criar e renomear no lugar, arrastar, pasta, seleção, copiar, Lixeira e desfazer', async () => {
    const { m, wm, pasta, no, de, nomes } = await mesaT();
    wm.list().forEach((w) => wm.close(w.id)); await sleep(400);
    await m.novaPasta({ c: 2, l: 1 });
    let campo = await waitFor(() => document.querySelector('#mesa .ms-campo'), 3000, 'nome em edição');
    assert(campo.value === 'Nova pasta' && m.estado().pos['Nova pasta'].c === 2 && m.estado().pos['Nova pasta'].l === 1, JSON.stringify(m.estado().pos));
    campo.value = 'a/b'; campo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await sleep(100);
    assert(document.querySelector('#mesa .ms-campo'), 'nome inválido deveria manter a edição');
    campo.value = 'Férias Mesa'; campo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await waitFor(() => de('Férias Mesa') && !document.querySelector('#mesa .ms-campo'), 4000, 'renomeada');
    assert(m.estado().pos['Férias Mesa'].c === 2, 'renomear perdeu o lugar');
    // mudança de fora, sem passar pela interface: o observador avisa
    await invoke('fs_write_text', { path: `${pasta}/a.md`, content: 'um' }); await invoke('fs_write_text', { path: `${pasta}/b.md`, content: 'dois' });
    await waitFor(() => de('a.md') && de('b.md'), 8000, 'observador da pasta');
    // mudar de lugar: três colunas à esquerda, e o lugar fica salvo
    const p0 = m.estado().pos['a.md'], t = m.estado().medida.t, r = de('a.md').getBoundingClientRect();
    assert(solta(de('a.md'), no, { x: r.left + r.width / 2 - 3 * t.w, y: r.top + r.height / 2 }), 'a Mesa não aceitou o ícone');
    assert(m.estado().pos['a.md'].c === p0.c + 3, `lugar: ${JSON.stringify([p0, m.estado().pos['a.md']])}`);
    assert(JSON.parse(localStorage.getItem('excalibur.mesa')).pos['a.md'].c === p0.c + 3, 'lugar não salvo');
    // seleção: clique, ⌘ clique e em área
    clicaM(de('a.md')); clicaM(de('b.md'), { metaKey: true });
    assert(m.estado().sel.length === 2, `⌘ clique: ${m.estado().sel}`);
    no.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 2, clientY: innerHeight - 4 }));
    dispatchEvent(new PointerEvent('pointermove', { clientX: innerWidth - 2, clientY: 32 })); dispatchEvent(new PointerEvent('pointerup', {}));
    assert(m.estado().sel.length === m.estado().itens.length && !document.querySelector('.ms-laco'), `em área: ${m.estado().sel}`);
    // dois itens para dentro da pasta, e ⌘Z traz de volta
    clicaM(de('a.md')); clicaM(de('b.md'), { metaKey: true });
    solta(de('a.md'), de('Férias Mesa'));
    await waitFor(() => !de('a.md') && !de('b.md'), 5000, 'mover para a pasta');
    assert((await nomes(`${pasta}/Férias Mesa`)).join() === 'a.md,b.md', 'conteúdo da pasta');
    no.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true }));
    await waitFor(() => de('a.md') && de('b.md'), 5000, 'desfazer mover');
    // copiar e colar, duplicar, Lixeira com confirmação e desfazer
    clicaM(de('a.md'));
    for (const key of ['c', 'v']) no.dispatchEvent(new KeyboardEvent('keydown', { key, metaKey: true, bubbles: true }));
    await waitFor(() => de('a cópia 1.md'), 5000, 'colar');
    clicaM(de('a cópia 1.md')); no.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    await confirmaM('Mover para a Lixeira');
    await waitFor(() => !de('a cópia 1.md'), 5000, 'apagar');
    no.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true }));
    await waitFor(() => de('a cópia 1.md'), 5000, 'desfazer apagar');
    // organizar por nome: pastas antes, e arrastar volta para "Livre"
    m.preferir({ ordem: 'nome' });
    assert(m.estado().pos['Férias Mesa'].c === 0 && m.estado().pos['Férias Mesa'].l === 0, 'pasta primeiro');
    solta(de('b.md'), no, { x: 60, y: 120 });
    assert(m.preferencias().ordem === '', 'arrastar deveria voltar para Livre');
    return 'observador, nome no lugar, grade, pasta, área, ⌘C/⌘V, Lixeira e ⌘Z';
  });

  await step('Mesa: soltar nos apps (Dock, janela, Acervo), arquivo de fora, .zip, app na Mesa e Enviar para a Mesa', async () => {
    const { m, wm, pasta, no, de, nomes } = await mesaT(), A = await import('../files/arquivos.js');
    const { entregar } = await import('../files/entregar.js');
    await invoke('fs_mkdir', { parent: casaM, name: 'Desktop' }).then(() => invoke('mesa_vigiar', { on: true })).catch(() => {}); // rodando sozinha, a pasta ainda não existe
    await invoke('fs_write_text', { path: `${pasta}/carta.md`, content: '# Carta\n\nOi' });
    await waitFor(() => de('carta.md'), 8000, 'carta na Mesa');
    // Dock: o Courier recebe como anexo; a Agenda recusa um .md
    const dk = (id) => document.querySelector(`#dock .dk[data-app="${id}"]`);
    const noCourier = dk('mail') && wm.byApp('mail');
    if (noCourier) {
      assert(solta(de('carta.md'), dk('mail')), 'a Dock não aceitou');
      const w = await waitFor(() => wm.byApp('mail')[0]?.el, 5000, 'Courier');
      await waitFor(() => /carta\.md/.test(w.textContent), 8000, 'anexo no Courier').catch(async () => { if (!/senha|conta|servidor/i.test(w.textContent)) throw new Error('anexo no Courier: ' + w.textContent.slice(0, 160)); });
      wm.close(wm.byApp('mail')[0].id);
    }
    if (dk('agenda')) assert(!solta(de('carta.md'), dk('agenda')), 'a Agenda não deveria aceitar .md');
    // janela: soltar no Acervo move para a pasta aberta; de volta, do Acervo para a Mesa
    await invoke('fs_mkdir', { parent: casaM, name: 'destino-mesa' });
    wm.open('files', { payload: { path: `${casaM}/destino-mesa` } });
    const ac = (await waitFor(() => wm.byApp('files')[0], 5000, 'Acervo')).el;
    const lista = await waitFor(() => ac.querySelector('[data-solta="acervo"]')?.textContent.includes('Pasta vazia') && ac.querySelector('[data-solta="acervo"]'), 6000, 'pasta vazia no Acervo');
    assert(solta(de('carta.md'), lista), 'o Acervo não aceitou');
    const linha = await waitFor(() => [...ac.querySelectorAll('tr[data-path]')].find((x) => x.dataset.path.endsWith('/carta.md')), 5000, 'arquivo no Acervo');
    await waitFor(() => !de('carta.md'), 5000, 'saiu da Mesa');
    solta(linha, no, { x: innerWidth - 60, y: 400 });
    await waitFor(() => de('carta.md'), 5000, 'voltou para a Mesa');
    assert(!(await nomes(`${casaM}/destino-mesa`)).length, 'ficou no Acervo');
    wm.close(wm.byApp('files')[0].id);
    // Notas: vira nota e o arquivo fica
    assert(await entregar('notes', [{ path: `${pasta}/carta.md`, name: 'carta.md', is_dir: false }]), 'Notas');
    assert((await invoke('notes_list')).some((n) => n.name === 'carta') && (await nomes()).includes('carta.md'), 'nota criada');
    wm.byApp('notes').forEach((w) => wm.close(w.id));
    // arquivo de outro programa: entra como cópia; o mesmo arquivo de novo não duplica
    const dt = new DataTransfer(); dt.items.add(new File(['de fora'], 'recebido.txt', { type: 'text/plain' }));
    no.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: 300, clientY: 300 }));
    await waitFor(() => de('recebido.txt'), 6000, 'arquivo de fora');
    assert(await invoke('fs_read_text', { path: `${pasta}/recebido.txt` }) === 'de fora', 'conteúdo do arquivo de fora');
    const e = (await invoke('fs_list', { path: pasta })).find((x) => x.name === 'recebido.txt');
    assert((await A.receber([new File(['de fora'], 'recebido.txt', { lastModified: e.modified * 1000 })], pasta, [e])).length === 0, 'duplicou o mesmo arquivo');
    await rejects(invoke('fs_receber', new Uint8Array([1]), { headers: { pasta: encodeURIComponent('/etc'), nome: 'x' } }), /negado/);
    await rejects(invoke('fs_receber', new Uint8Array([1]), { headers: { pasta: encodeURIComponent(pasta), nome: encodeURIComponent('../x') } }), /inválido/i);
    // compactar e extrair
    const z = await A.compactar([{ path: `${pasta}/carta.md`, name: 'carta.md' }]);
    assert(z?.endsWith('/carta.zip'), z);
    const x = await A.extrair({ path: z, name: 'carta.zip' });
    assert(x.endsWith('/carta cópia 1.md') && (await invoke('fs_read_text', { path: x })).startsWith('# Carta'), x);
    // app na Mesa: abre com dois cliques; Enviar para… › Mesa
    if (!m.temApp('help')) await m.alternarApp('help');
    const app = await waitFor(() => de('app:help'), 3000, 'atalho do Guia');
    app.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await waitFor(() => wm.byApp('help')[0], 5000, 'Guia aberto pela Mesa');
    wm.close(wm.byApp('help')[0].id); await m.alternarApp('help');
    assert(!de('app:help'), 'tirar o app da Mesa');
    const { enviarPara } = await import('../share.js');
    await enviarPara('mesa', { title: 'Resumo: hoje', text: 'conteúdo' });
    await waitFor(() => de('Resumo hoje.md'), 5000, 'Enviar para a Mesa');
    // visualização rápida e Mostrar a Mesa
    clicaM(de('carta.md')); no.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    await waitFor(() => document.querySelector('.rq-palco .rq-md h1')?.textContent === 'Carta', 5000, 'visualização rápida');
    document.querySelector('.rq-veu').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert(!document.querySelector('.rq-veu'), 'Esc fecha');
    const w = wm.open('trash'); await sleep(300);
    m.mostrarMesa(); assert(w.state === 'min', 'Mostrar a Mesa'); m.mostrarMesa(); assert(w.state !== 'min', 'trazer de volta'); wm.close(w.id);
    for (const n of await nomes()) await invoke('fs_trash', { path: `${pasta}/${n}` }); // as etapas seguintes contam o que há na Mesa
    await waitFor(() => !m.estado().itens.length, 6000, 'Mesa limpa');
    return 'Courier, Acervo ida e volta, Notas, arquivo de fora, zip, app e Enviar para a Mesa';
  });

  await step('Dock: visual pelos Ajustes (caixas coloridas, barra translúcida, tamanho) muda na hora e persiste', async () => {
    const wm = await import('../windows/wm.js');
    const saved = await invoke('settings_get');
    const dk = document.getElementById('dock');
    const first = () => dk.querySelector('.dk[data-app]');
    const w0 = first().offsetWidth; // offsetWidth ignora o zoom do hover (o ponteiro real pode estar sobre a Dock)
    const diag0 = `${first().dataset.app} ${first().className} css=${getComputedStyle(first()).width} --dk=${getComputedStyle(document.documentElement).getPropertyValue('--dk')} size=${dk.dataset.size}`;
    try {
      wm.open('settings', { payload: { section: 'mesa' } });
      const w = await waitFor(() => [...document.querySelectorAll('#windows .win')].find((x) => x.getAttribute('aria-label') === 'Ajustes' && x.querySelector('select[data-key="dock_icons"]')), 5000, 'Ajustes › Mesa e Dock');
      const pick = async (key, value) => {
        const sel = await waitFor(() => w.querySelector(`select[data-key="${key}"]`), 3000, key);
        sel.value = value; sel.dispatchEvent(new Event('change', { bubbles: true }));
        await waitFor(() => dk.dataset[{ dock_icons: 'icons', dock_bar: 'bar', dock_size: 'size' }[key]] === value, 3000, `${key}=${value} na Dock`);
      };
      await pick('dock_icons', 'tiles');
      const tile = getComputedStyle(first(), '::before');
      assert(tile.content !== 'none' && (/gradient/.test(tile.backgroundImage) || !/rgba\(0, 0, 0, 0\)|transparent/.test(tile.backgroundColor)), `caixa colorida não apareceu: ${tile.content} ${tile.backgroundImage} ${tile.backgroundColor}`);
      // a cor tem transição de .12s: espera em vez de conferir no mesmo instante
      // pacote de design dez/2026: glifo na cor da categoria (não mais branco); só não pode ficar na cor padrão do texto
      const padrao = getComputedStyle(document.documentElement).getPropertyValue('--fg').trim();
      await waitFor(() => getComputedStyle(first()).color !== 'rgb(255, 255, 255)' && getComputedStyle(first()).color !== padrao, 2000, 'glifo na cor da categoria')
        .catch(() => { throw new Error(`glifo não ficou na cor da categoria: ${getComputedStyle(first()).color}`); });
      await pick('dock_bar', 'translucent');
      const bf = getComputedStyle(dk).webkitBackdropFilter || getComputedStyle(dk).backdropFilter;
      assert(/blur\(12px\)/.test(bf), `barra translúcida sem o desfoque sóbrio: ${bf}`);
      await pick('dock_size', 'large');
      const w1 = first().offsetWidth;
      assert(w1 === 52 && w1 > w0, `tamanho grande não aplicou: ${w0} -> ${w1} (início: ${diag0})`);
      const disk = await invoke('settings_get');
      assert(disk.dock_icons === 'tiles' && disk.dock_bar === 'translucent' && disk.dock_size === 'large', `não persistiu: ${JSON.stringify([disk.dock_icons, disk.dock_bar, disk.dock_size])}`);
      // o arrastar continua: o ícone ainda é arrastável com o visual novo
      assert(first().getAttribute('draggable') === 'true', 'ícone deixou de ser arrastável');
      w.querySelector('.win-ctl .c').click();
    } finally {
      const back = await invoke('settings_set', { patch: { dock_icons: saved.dock_icons || 'plain', dock_bar: saved.dock_bar || 'solid', dock_size: saved.dock_size || 'medium' } });
      document.dispatchEvent(new CustomEvent('exc-apply', { detail: back }));
    }
    await waitFor(() => dk.dataset.icons === 'plain' && dk.dataset.bar === 'solid' && first().offsetWidth === w0, 3000, 'visual padrão')
      .catch(() => { throw new Error(`não voltou ao padrão: ícones ${dk.dataset.icons}, barra ${dk.dataset.bar}, ${first().offsetWidth}px (antes ${w0}px)`); });
    return `caixas, barra translúcida e ícone ${w0}→52px aplicados ao vivo e gravados; padrão restaurado`;
  });

  await step('Dock e Albion escuras no tema claro: o interruptor de Aparência escurece só as barras, com o destaque legível', async () => {
    const wm = await import('../windows/wm.js');
    const saved = await invoke('settings_get');
    const aplica = (s) => document.dispatchEvent(new CustomEvent('exc-apply', { detail: s }));
    const escuro = (cor) => { const [r, g, b] = (cor.match(/[\d.]+/g) || []).map(Number); return r + g + b < 200; }; // grafite suave (#2A2E35 = 141), decisão #191
    const dk = document.getElementById('dock'), notch = document.querySelector('.mb-notch');
    try {
      aplica(await invoke('settings_set', { patch: { theme: 'light', accent: '', bars_dark: false } }));
      assert(!escuro(getComputedStyle(dk).backgroundColor), `Dock escura sem a opção: ${getComputedStyle(dk).backgroundColor}`);
      wm.open('settings', { payload: { section: 'aparencia' } });
      const sw = await waitFor(() => [...document.querySelectorAll('#windows .win input[role="switch"]')].find((x) => x.getAttribute('aria-label') === 'Dock e Albion escuras no tema claro'), 5000, 'interruptor em Aparência');
      assert(!sw.checked, 'interruptor começou ligado');
      sw.click();
      await waitFor(() => document.documentElement.dataset.barras === 'escuras' && escuro(getComputedStyle(dk).backgroundColor), 3000, 'Dock escura (CSS sob demanda)')
        .catch(() => { throw new Error(`Dock não escureceu: ${getComputedStyle(dk).backgroundColor}`); });
      // em repouso a Albion não tem placa e usa a tinta do fundo (#248): confere a placa escura com ela à vista
      notch.querySelector('.mb-acao').focus(); await waitFor(() => getComputedStyle(notch, '::before').opacity === '1', 2000, 'placa da Albion pelo teclado');
      assert(escuro(getComputedStyle(notch, '::before').backgroundColor), `placa da Albion: ${getComputedStyle(notch, '::before').backgroundColor}`);
      const fundo = getComputedStyle(dk).backgroundColor, texto = getComputedStyle(notch).color, janela = getComputedStyle(document.body).backgroundColor;
      assert(escuro(fundo) && !escuro(texto) && !escuro(janela), `Dock ${fundo}, texto da Albion ${texto}, mesa ${janela}`);
      const ac = getComputedStyle(notch).getPropertyValue('--accent').trim();
      assert(ac.toUpperCase() === '#4FC2AE', `destaque do tema claro nas barras escuras: ${ac}`);
      assert((await invoke('settings_get')).bars_dark === true, 'não gravou');
      [...document.querySelectorAll('#windows .win')].find((x) => x.getAttribute('aria-label') === 'Ajustes')?.querySelector('.win-ctl .c')?.click(); // salvar redesenha o painel: o interruptor antigo já saiu da janela
    } finally {
      aplica(await invoke('settings_set', { patch: { theme: saved.theme, accent: saved.accent, bars_dark: saved.bars_dark } }));
    }
    return 'tema claro: Dock e Albion em grafite, janelas claras, destaque #4FC2AE, gravado; tema restaurado';
  });

  await step('Colunas laterais num só padrão (HIG): item escolhido tingido com ícone no destaque, sem barrinha nem preenchimento cheio, títulos iguais — claro e híbrido', async () => {
    const wm = await import('../windows/wm.js'), saved = await invoke('settings_get'), vistos = [];
    const aplica = async (t) => { document.dispatchEvent(new CustomEvent('exc-apply', { detail: await invoke('settings_set', { patch: { theme: t } }) })); await sleep(400); };
    const SEL = '.ac-lugar.on, .lv-nav.on, .st-nav-btn.on, .tl-lado-i.on, .mz-col.on, .fxq-aba.on, .gf-lugar.on, .tm-rail-btn.on';
    try {
      for (const tema of ['light', 'hybrid']) {
        await aplica(tema);
        const amostras = [];
        for (const id of ['files', 'library', 'settings', 'player', 'mosaic', 'typeface', 'fluxo', 'meet']) {
          const antes = new Set(document.querySelectorAll('#windows .win'));
          wm.open(id); // apps de janela única já abertos por um passo anterior só ganham o foco
          const w = await waitFor(() => [...document.querySelectorAll('#windows .win')].find((x) => !antes.has(x)) || (focusedWin()?.querySelector(SEL) && focusedWin()), 5000, `janela ${id}`);
          const nova = !antes.has(w);
          try {
            const e = await waitFor(() => w.querySelector(SEL), 5000, `item escolhido em ${id}`).catch((er) => { throw new Error(`${er.message} · ${w.getAttribute('aria-label')} ligada ${w.isConnected} ${w.offsetWidth}x${w.offsetHeight}: ${w.innerText.slice(0, 160)}`); });
            const c = getComputedStyle(e), b = getComputedStyle(e, '::before'), ic = e.querySelector('svg');
            assert(b.content === 'none' || b.content === 'normal', `${id}: barrinha na borda (${b.content})`);
            assert(c.fontWeight === '600', `${id}: escolhido com peso ${c.fontWeight}`);
            if (ic) assert(getComputedStyle(ic).color !== c.color, `${id}: ícone do escolhido sem o destaque`);
            amostras.push([id, c.backgroundColor, c.color]);
            for (const t of w.querySelectorAll('.ac-titulo, .st-nav-title, .tl-lado-sec, .gf-grupo, .lv-grupo-cab')) {
              const tc = getComputedStyle(t);
              assert(tc.textTransform === 'none' && tc.fontSize === '12px' && tc.fontWeight === '600', `${id}: título "${t.textContent.trim()}" ${tc.fontSize}/${tc.fontWeight}/${tc.textTransform}`);
            }
          } finally { if (nova) { w.querySelector('.win-ctl .c')?.click(); await sleep(200); } }
        }
        const fundos = new Set(amostras.map((a) => a[1])), textos = new Set(amostras.map((a) => a[2]));
        assert(fundos.size === 1 && textos.size === 1, `${tema}: escolhidos diferentes ${JSON.stringify(amostras)}`);
        vistos.push(`${tema}: ${amostras.length} apps iguais`);
      }
    } finally { await aplica(saved.theme); }
    return vistos.join('; ');
  });

  await step('Tema Híbrido: Dock, Albion e colunas da esquerda escuras com janelas claras; coluna das Notas encolhe e lembra', async () => {
    const wm = await import('../windows/wm.js');
    const saved = await invoke('settings_get');
    const aplica = (s) => document.dispatchEvent(new CustomEvent('exc-apply', { detail: s }));
    const escuro = (cor) => { const [r, g, b] = (cor.match(/[\d.]+/g) || []).map(Number); return r + g + b < 200; }; // grafite suave (#2A2E35 = 141), decisão #191
    const fecha = (nome) => [...document.querySelectorAll('#windows .win')].find((x) => x.getAttribute('aria-label') === nome)?.querySelector('.win-ctl .c')?.click();
    try { localStorage.removeItem('excalibur.lado.notas'); } catch { /* sem armazenamento */ }
    try {
      aplica(await invoke('settings_set', { patch: { theme: 'light', accent: '', bars_dark: false } }));
      wm.open('settings', { payload: { section: 'aparencia' } });
      const sel = await waitFor(() => [...document.querySelectorAll('#windows .win select')].find((x) => x.getAttribute('aria-label') === 'Tema'), 5000, 'lista de temas');
      assert([...sel.options].some((o) => o.value === 'hybrid'), 'sem a opção Híbrido');
      sel.value = 'hybrid'; sel.dispatchEvent(new Event('change', { bubbles: true }));
      const root = document.documentElement, dk = document.getElementById('dock');
      await waitFor(() => root.dataset.laterais === 'escuras' && escuro(getComputedStyle(dk).backgroundColor), 4000, 'Híbrido aplicado (CSS sob demanda)')
        .catch(() => { throw new Error(`Híbrido não aplicou: tema ${root.dataset.theme}, laterais ${root.dataset.laterais}, Dock ${getComputedStyle(dk).backgroundColor}`); });
      assert(root.dataset.theme === 'light' && (await invoke('settings_get')).theme === 'hybrid', `tema ${root.dataset.theme}, gravado ${(await invoke('settings_get')).theme}`);
      const nav = document.querySelector('#windows .st-nav');
      assert(nav && escuro(getComputedStyle(nav).backgroundColor), `coluna dos Ajustes não escureceu: ${nav && getComputedStyle(nav).backgroundColor}`);
      fecha('Ajustes');
      wm.open('notes');
      const lado = await waitFor(() => document.querySelector('#windows .notes > .side'), 5000, 'coluna das Notas');
      const editor = document.querySelector('#windows .notes .editor');
      assert(escuro(getComputedStyle(lado).backgroundColor) && !escuro(getComputedStyle(lado).color), `coluna das Notas ${getComputedStyle(lado).backgroundColor} / ${getComputedStyle(lado).color}`);
      assert(!escuro(getComputedStyle(editor).backgroundColor) || getComputedStyle(editor).backgroundColor === 'rgba(0, 0, 0, 0)', `editor escureceu: ${getComputedStyle(editor).backgroundColor}`);
      const ac = getComputedStyle(lado).getPropertyValue('--accent').trim();
      assert(ac.toUpperCase() === '#4FC2AE', `destaque na coluna escura: ${ac}`);
      const b = lado.querySelector(':scope > .lado-encolher');
      assert(b && b.getAttribute('aria-label') === 'Encolher as pastas', `botão de encolher: ${b?.getAttribute('aria-label')}`);
      const w0 = lado.offsetWidth;
      b.click();
      await waitFor(() => lado.offsetWidth === 52, 2000, 'coluna encolhida (só os ícones, decisão #132)').catch(() => { throw new Error(`não encolheu: ${w0} -> ${lado.offsetWidth}`); });
      assert(b.getAttribute('aria-expanded') === 'false' && localStorage.getItem('excalibur.lado.notas') === '1', 'estado do botão ou lembrança');
      fecha('Notas');
      wm.open('notes');
      const lado2 = await waitFor(() => document.querySelector('#windows .notes > .side'), 5000, 'Notas reaberta');
      await waitFor(() => lado2.offsetWidth === 52, 2000, 'reabre encolhida').catch(() => { throw new Error(`não lembrou: ${lado2.offsetWidth}px`); });
      lado2.querySelector(':scope > .lado-encolher').click();
      await waitFor(() => lado2.offsetWidth === w0, 2000, 'coluna de volta').catch(() => { throw new Error(`não voltou: ${lado2.offsetWidth}px (antes ${w0}px)`); });
      fecha('Notas');
      return `Híbrido: Dock e colunas escuras, janelas claras, grafite suave com destaque #4FC2AE; Notas ${w0}→52px, lembrado ao reabrir e de volta`;
    } finally {
      try { localStorage.removeItem('excalibur.lado.notas'); } catch { /* sem armazenamento */ }
      aplica(await invoke('settings_set', { patch: { theme: saved.theme, accent: saved.accent, bars_dark: saved.bars_dark } }));
    }
  });

  await step('Fluxo: quadro, cartões e mover entre listas', async () => {
    const id = await invoke('fluxo_board_create', { title: 'Lançamento' });
    let b = await invoke('fluxo_board_get', { id });
    const [afazer, fazendo] = b.lists.map((l) => l.id);
    const c1 = await invoke('fluxo_card_create', { list: afazer, title: 'Escrever release notes' });
    await invoke('fluxo_card_create', { list: afazer, title: 'Gerar .app' });
    await invoke('fluxo_card_update', { id: c1, patch: { label: 'vermelho', due: '2026-12-01', notes: 'ver STATUS.md' } });
    await invoke('fluxo_card_move', { id: c1, toList: fazendo, index: 0 });
    b = await invoke('fluxo_board_get', { id });
    assert(b.lists[0].cards.map((c) => c.title).join() === 'Gerar .app' && b.lists[1].cards[0].labels[0] === b.labels.find((l) => l.color === 'vermelho').id, JSON.stringify(b));
    const w = await focusApp('Fluxo');
    // o Fluxo abre na tela Quadros (modelo do trello-clone): entra no quadro pelo bloco dele
    const entrada = await waitFor(() => w.querySelector('.fxq-tile[aria-label="Abrir o quadro Lançamento"]') || w.querySelector('.fluxo-list'), 4000, 'tela Quadros');
    if (entrada.classList.contains('fxq-tile')) entrada.click();
    let cols = null;
    for (let i = 0; i < 25 && !cols; i++) { const c = [...w.querySelectorAll('.fluxo-list')]; if (c.length === 3) cols = c; else await sleep(200); }
    assert(cols, `colunas não apareceram; janela: ${w.querySelector('.win-body').innerText.slice(0, 200).replace(/\n/g, ' | ')} | quadros: ${JSON.stringify(await invoke('fluxo_boards'))}`);
    assert(cols[1].textContent.includes('Escrever release notes') && cols[1].querySelector('.fx-label.fx-c-vermelho'), 'cartão não aparece na coluna certa');
    const md = await invoke('fluxo_export', { id });
    const txt = await invoke('fs_read_text', { path: md });
    assert(txt.includes('## Fazendo') && txt.includes('- [ ] Escrever release notes #vermelho (prazo: 2026-12-01)'), txt);
    // como o usuário: "+ Adicionar um cartão", digita, Enter; a caixa continua aberta para o próximo
    const listN = () => [...w.querySelectorAll('.fluxo-list')][2];
    listN().querySelector('.fluxo-addcard').click();
    for (const t of ['Revisar ícones', 'Publicar']) {
      const ta = await waitFor(() => listN().querySelector('textarea.fluxo-compose'), 3000, 'caixa de novo cartão');
      ta.value = t;
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await waitFor(() => listN().textContent.includes(t), 3000, `cartão ${t}`);
    }
    const ta = await waitFor(() => listN().querySelector('textarea.fluxo-compose'), 3000, 'caixa continua aberta');
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await waitFor(() => listN().querySelector('.fluxo-addcard'), 3000, 'Esc fecha a caixa');
    b = await invoke('fluxo_board_get', { id });
    assert(b.lists[2].cards.map((c) => c.title).join() === 'Revisar ícones,Publicar', JSON.stringify(b.lists[2]));
    return '3 colunas; 2 cartões criados pela interface; exportado em Markdown';
  });

  await step('Fluxo como o Trello: cartão aberto, etiqueta, checklist, comentário, atalhos e desfazer', async () => {
    const w = await focusApp('Fluxo');
    const q = (sel) => w.querySelector(sel);
    const card = await waitFor(() => [...w.querySelectorAll('.fluxo-card')].find((c) => c.textContent.includes('Revisar ícones')), 4000, 'cartão Revisar ícones');
    card.click();
    await waitFor(() => q('.fx-back'), 3000, 'cartão aberto');
    const side = (t) => [...w.querySelectorAll('.fx-side-btn')].find((b) => b.textContent.trim() === t);
    side('Etiquetas').click();
    (await waitFor(() => w.querySelectorAll('.fx-pop .fx-lrow input')[3], 2000, 'lista de etiquetas')).click();
    await waitFor(() => w.querySelector('.fx-details .fx-label.fx-c-vermelho'), 3000, 'etiqueta vermelha no cartão');
    q('.fx-pop .ib').click();
    side('Checklist').click();
    (await waitFor(() => [...w.querySelectorAll('.fx-pop .btn')].find((b) => b.textContent === 'Adicionar'), 2000, 'botão Adicionar checklist')).click();
    (await waitFor(() => [...w.querySelectorAll('.fx-back .btn')].find((b) => b.textContent === 'Adicionar um item'), 3000, 'Adicionar um item')).click();
    const ta = await waitFor(() => w.querySelector('.fx-back .fx-sec textarea'), 2000, 'caixa do item');
    ta.value = 'Ícone da Avalon';
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await waitFor(() => [...w.querySelectorAll('.fx-item span')].some((s) => s.textContent === 'Ícone da Avalon'), 3000, 'item na checklist');
    const cm = q('.fx-comment'); cm.dispatchEvent(new FocusEvent('focus')); cm.value = 'Revisado no autoteste';
    [...w.querySelectorAll('.fx-back .btn')].find((b) => b.textContent === 'Salvar' && !b.hidden).click();
    await waitFor(() => [...w.querySelectorAll('.fx-ctext')].some((x) => x.textContent === 'Revisado no autoteste'), 3000, 'comentário');
    q('.fx-close').click();
    await waitFor(() => !q('.fx-back'), 3000, 'cartão fecha');
    const front = await waitFor(() => [...w.querySelectorAll('.fluxo-card')].find((c) => c.textContent.includes('Revisar ícones')), 3000, 'frente atualizada');
    assert(front.querySelector('.fx-label.fx-c-vermelho') && /0\/1/.test(front.textContent), `frente: ${front.textContent}`);
    // atalhos: passar o mouse + c arquiva; z desfaz
    front.dispatchEvent(new MouseEvent('mouseenter'));
    const shell = q('.fluxo');
    shell.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true }));
    await waitFor(() => ![...w.querySelectorAll('.fluxo-card')].some((c) => c.textContent.includes('Revisar ícones')), 3000, 'c arquiva');
    shell.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', bubbles: true }));
    await waitFor(() => [...w.querySelectorAll('.fluxo-card')].some((c) => c.textContent.includes('Revisar ícones')), 3000, 'z desfaz');
    return 'etiqueta, checklist e comentário pelo cartão aberto; c arquiva e z desfaz';
  });

  await step('Fluxo (modelo do trello-clone): tela Quadros, criar quadro com modelo e fundo, alterar fundo e voltar', async () => {
    const w = await focusApp('Fluxo');
    const voltar = await waitFor(() => w.querySelector('.fx-voltar') || w.querySelector('.fxq'), 4000, 'quadro ou tela Quadros');
    if (voltar.classList.contains('fx-voltar')) voltar.click();
    const novo = await waitFor(() => w.querySelector('.fxq-novo'), 4000, 'botão Criar novo quadro');
    assert(w.querySelector('.fxq-tile[aria-label="Abrir o quadro Lançamento"]'), 'o quadro Lançamento não aparece na tela Quadros');
    novo.click();
    const jan = await waitFor(() => w.querySelector('.fxq-janela'), 3000, 'janela Criar quadro');
    setInput(jan.querySelector('input[aria-label="Título do quadro"]'), 'Sprint pela UI');
    const sel = jan.querySelector('select[aria-label="Modelo"]'); sel.value = 'sprint'; sel.dispatchEvent(new Event('change', { bubbles: true }));
    jan.querySelector('.fxq-opcao[aria-label="Floresta"]').click();
    byText(jan, 'button', 'Criar').click();
    await waitFor(() => [...w.querySelectorAll('.fluxo-list')].length === 5, 4000, '5 listas do modelo Sprint');
    const quadro = (await invoke('fluxo_boards')).find((b) => b.title === 'Sprint pela UI');
    assert(quadro && quadro.bg === 'img:floresta', `fundo não gravado: ${JSON.stringify(quadro)}`);
    assert(/wallpapers\/floresta\.svg/.test(w.querySelector('.fluxo-board').style.backgroundImage), 'fundo da galeria não aplicado');
    const barra = w.querySelector('.fx-bar').getBoundingClientRect(), area = w.querySelector('.win-body').getBoundingClientRect();
    assert(barra.height < 100 && w.querySelector('.fluxo-board').getBoundingClientRect().top - area.top < 110, `vão acima das listas: barra com ${barra.height}px`);
    [...w.querySelectorAll('.fx-tbtn')].find((b) => b.textContent.trim() === 'Fundo').click();
    const gav = await waitFor(() => w.querySelector('.fxq-gaveta'), 3000, 'gaveta Alterar fundo');
    gav.querySelector('.fxq-opcao[aria-label="Azul"]').click();
    for (let i = 0; i < 20 && (await invoke('fluxo_board_get', { id: quadro.id })).bg !== 'azul'; i++) await sleep(100);
    assert((await invoke('fluxo_board_get', { id: quadro.id })).bg === 'azul', 'a gaveta não trocou o fundo');
    await rejects(invoke('fluxo_board_set', { id: quadro.id, patch: { bg: 'img:../../etc/passwd' } }), /inválido/);
    w.querySelector('.fx-voltar').click();
    await waitFor(() => w.querySelector('.fxq-tile[aria-label="Abrir o quadro Sprint pela UI"]'), 3000, 'voltar para Quadros');
    return 'quadro criado pela janela (modelo Sprint, fundo Floresta), fundo trocado pela gaveta, caminho estranho recusado';
  });

  await step('Controle: lançar pelo formulário, totais, 50/30/20 e CSV', async () => {
    const w = await focusApp('Controle');
    const fill = async (descr, valor, tipo, cat) => {
      const f = await waitFor(() => w.querySelector('.ctl-form'), 4000, 'formulário');
      const set = (sel, v) => { const i = f.querySelector(sel); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
      set('input[aria-label="Descrição"]', descr); set('input[aria-label="Valor em reais"]', valor);
      set('select[aria-label="Tipo"]', tipo); set('select[aria-label="Categoria"]', cat);
      f.requestSubmit();
      await waitFor(() => w.querySelector('.ctl-list')?.textContent.includes(descr), 4000, `linha ${descr}`);
    };
    await fill('Salário', '5.000,00', 'in', 'Outros');
    await fill('Aluguel', '1800', 'out', 'Moradia');
    await fill('Cinema', '60,5', 'out', 'Lazer');
    const metrics = [...w.querySelectorAll('.ctl-metrics strong')].map((x) => x.textContent.replace(/\s/g, ' '));
    assert(/1\.860,50/.test(metrics[0]) && /5\.000,00/.test(metrics[1]) && /3\.139,50/.test(metrics[2]), `métricas: ${metrics}`);
    const plan = [...w.querySelectorAll('.ctl-lower .ctl-panel')[1].querySelectorAll('.ctl-row')].map((r) => r.textContent.replace(/\s/g, ' '));
    assert(plan[0].includes('Necessidades') && /1\.800,00 de R\$ 2\.500,00/.test(plan[0]), `50/30/20: ${plan}`);
    const csvPath = await invoke('controle_export');
    const csv = await invoke('fs_read_text', { path: csvPath });
    assert(csv.includes('Salário,receita,Outros,5000.00') && csv.includes('Cinema,despesa,Lazer,60.50'), csv);
    const r = await invoke('controle_import', { path: csvPath });
    assert(r.imported === 3 && r.skipped.length === 0, JSON.stringify(r));
    return `métricas ${metrics.join(' | ')}; CSV exportado e reimportado`;
  });

  await step('Escritório: documento editado na folha, salvo em .docx e reaberto', async () => {
    const w = await focusApp('Escritório');
    if (await invoke('office_engine').catch(() => false)) return escritorioMotor(w, 'doc');
    (await waitFor(() => w.querySelector('.office-tile[aria-label="Novo Documento"]'), 4000, 'cartão Documento')).click();
    const paper = await waitFor(() => w.querySelector('.doc-paper'), 4000, 'folha');
    // digita como o usuário: título, parágrafo com negrito, lista numerada
    paper.focus();
    document.execCommand('insertText', false, 'Relatório anual');
    w.querySelector('select[aria-label="Estilo"]').value = 'h1';
    w.querySelector('select[aria-label="Estilo"]').dispatchEvent(new Event('change'));
    document.execCommand('insertParagraph');
    document.execCommand('formatBlock', false, 'p');
    document.execCommand('insertText', false, 'Receita ');
    w.querySelector('button[aria-label="Negrito (⌘B)"]').click();
    document.execCommand('insertText', false, 'cresceu');
    w.querySelector('button[aria-label="Negrito (⌘B)"]').click();
    document.execCommand('insertParagraph');
    w.querySelector('button[aria-label="Lista numerada"]').click();
    document.execCommand('insertText', false, 'Primeiro item');
    const { readDoc } = await import('../office/doc-model.js');
    const doc = readDoc(paper);
    const home = await invoke('vault_path').then((p) => p.replace(/\/Documents\/ExcaliburVault$/, ''));
    const path = `${home}/Documents/relatorio.docx`;
    await invoke('doc_save', { path, doc });
    const back = await invoke('doc_open', { path });
    const txt = (b) => b.runs.map((r) => r.text).join('');
    assert(back.blocks[0].style === 'h1' && txt(back.blocks[0]) === 'Relatório anual', `título: ${JSON.stringify(back.blocks[0])}`);
    const p2 = back.blocks[1];
    assert(txt(p2) === 'Receita cresceu' && p2.runs.find((r) => r.text === 'cresceu')?.b, `negrito: ${JSON.stringify(p2)}`);
    assert(back.blocks[2].list?.ordered && txt(back.blocks[2]) === 'Primeiro item', `lista: ${JSON.stringify(back.blocks[2])}`);
    await rejects(invoke('doc_save', { path: `${home}/.ssh/x.docx`, doc }), /negad|proteg|não permitid|fora/i);
    // fechar com alterações não salvas pede confirmação
    w.querySelector('.win-ctl .c').click();
    const discard = await waitFor(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Fechar sem salvar'), 3000, 'confirmação ao fechar');
    assert(document.body.contains(w), 'a janela fechou sem confirmar');
    discard.click();
    await waitFor(() => !document.body.contains(w), 3000, 'janela fechada');
    return `${back.blocks.length} blocos de volta do .docx; fechar pediu confirmação`;
  });

  await step('Escritório: planilha digitada na grade, salva em .xlsx e reaberta', async () => {
    const w = await focusApp('Escritório');
    if (await invoke('office_engine').catch(() => false)) return escritorioMotor(w, 'sheet');
    const homeBtn = await waitFor(() => w.querySelector('.office-tile[aria-label="Nova Planilha"]'), 4000, 'cartão Planilha');
    homeBtn.click();
    const ed = await waitFor(() => w.querySelector('.sh-edit'), 4000, 'grade');
    // digita como o usuário: o campo da célula recebe o texto (input) e Enter confirma
    const typeCell = (text, keyName = 'Enter') => {
      ed.value = text;
      ed.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      ed.dispatchEvent(new KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true }));
    };
    typeCell('Produto', 'Tab'); typeCell('Preço');
    ed.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    typeCell('Café', 'Tab'); typeCell('R$ 12,50');
    ed.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    typeCell('Chá', 'Tab'); typeCell('8');
    typeCell('=SOMA(B2:B3)');
    ed.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    ed.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', metaKey: true, bubbles: true, cancelable: true }));
    const shown = [...w.querySelectorAll('.sh-c')].map((c) => c.textContent.replace(/\s/g, ' '));
    assert(shown.includes('R$ 12,50') && shown.includes('20,5'), `grade: ${shown.join(' | ')}`);
    const { instances } = await import('../office/planilha.js');
    const sheetApi = instances.get(w.querySelector('.sh-editor')?.parentElement); // a raiz é a área do documento na suíte (#222), não a .office
    assert(sheetApi, 'instância da planilha');
    const book = sheetApi.model();
    const home = await invoke('vault_path').then((p) => p.replace(/\/Documents\/ExcaliburVault$/, ''));
    const path = `${home}/Documents/precos.xlsx`;
    await invoke('sheet_save', { path, book });
    const back = await invoke('sheet_open', { path });
    const cell = (r, c) => back.sheets[0].cells.find((x) => x.r === r && x.c === c);
    assert(cell(0, 0)?.v === 'Produto' && cell(1, 0)?.v === 'Café', `textos: ${JSON.stringify(back.sheets[0].cells.slice(0, 4))}`);
    assert(cell(1, 1)?.v === 12.5 && /R\$/.test(cell(1, 1)?.st?.fmt || ''), `moeda: ${JSON.stringify(cell(1, 1))}`);
    assert(cell(3, 1)?.f === 'SUM(B2:B3)' && cell(3, 1)?.v === 20.5 && cell(3, 1)?.st?.b, `fórmula: ${JSON.stringify(cell(3, 1))}`);
    await invoke('fs_mkdir', { parent: home, name: '.ssh' }).catch(() => {}); // já existe na rodada completa; sozinha, a etapa precisa dela para a recusa ser a da pasta protegida
    await rejects(invoke('sheet_save', { path: `${home}/.ssh/x.xlsx`, book }), /negad|proteg|não permitid|fora/i);
    // fechar com alterações não salvas pede confirmação
    w.querySelector('.win-ctl .c').click();
    const discard = await waitFor(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Fechar sem salvar'), 3000, 'confirmação ao fechar');
    discard.click();
    await waitFor(() => !document.body.contains(w), 3000, 'janela fechada');
    // reabre pelo Acervo: o .xlsx vai para o Escritório e aparece na grade
    const { openFile } = (await import('../windows/wm.js')).ctxBase;
    openFile(path);
    const w2 = await waitFor(() => { const f = focusedWin(); return f?.getAttribute('aria-label') === 'Escritório' && f.querySelector('.sh-c') && f; }, 5000, 'planilha reaberta');
    const again = [...w2.querySelectorAll('.sh-c')].map((c) => c.textContent.replace(/\s/g, ' '));
    assert(again.includes('20,5') && again.includes('R$ 12,50'), `reaberta: ${again.join(' | ')}`);
    w2.querySelector('.win-ctl .c').click();
    await waitFor(() => !document.body.contains(w2), 3000, 'segunda janela fechada');
    return `${back.sheets[0].cells.length} células de volta do .xlsx; =SOMA guardada como SUM; reaberta pelo Acervo`;
  });

  await step('Escritório: apresentação com slides, texto digitado, apresentação de slides, salva em .pptx e reaberta', async () => {
    if (!(await invoke('office_engine').catch(() => false))) return 'motor do Escritório ausente nesta compilação: passo não se aplica';
    const w = await focusApp('Escritório');
    (await waitFor(() => w.querySelector('.office-tile[aria-label="Nova Apresentação"]'), 4000, 'cartão Apresentação')).click();
    await waitFor(() => w.querySelector('.ap-folha canvas'), 8000, 'slide');
    const { telas } = await import('../office/apresentacao/tela.js');
    const api = await waitFor(() => telas.get(w.querySelector('.esc.apresentacao')?.parentElement), 4000, 'tela da apresentação');
    const m = api.motor, S = api.estado;
    // clica no título (slide 960×540 pt) e digita como o teclado: beforeinput no campo escondido
    const clicar = async (x, y) => { for (const tipo of ['down', 'up']) await m.chamar('ponteiro', { tipo, x, y, tol: 3 }); };
    const digitar = async (texto) => {
      const entrada = w.querySelector('.dc-entrada');
      for (const ch of texto) entrada.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: ch, bubbles: true, cancelable: true }));
      await S.digitos;
    };
    await clicar(480, 200); S.e = await m.chamar('estado'); await digitar('Plano 2027');
    await m.chamar('tecla', { key: 'Escape' });
    // Novo Slide pela faixa: o botão grande adiciona direto (a seta abre os layouts)
    w.querySelector('button[data-cmd="slide.new"]').click();
    await waitFor(() => w.querySelectorAll('.ap-mini').length === 2, 4000, 'segundo slide');
    await clicar(480, 70); S.e = await m.chamar('estado'); await digitar('Metas');
    await m.chamar('tecla', { key: 'Escape' });
    // anotações do orador
    const notas = w.querySelector('.ap-notas textarea');
    notas.value = 'Falar das metas'; notas.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 700));
    // apresentação de slides na janela: avança com →, Esc sai
    api.apresentar(0, { janela: true });
    const show = await waitFor(() => document.querySelector('.ap-show'), 4000, 'apresentação de slides');
    await sleep(300);
    show.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await sleep(1200); // a transição toca quadro a quadro
    assert(document.querySelector('.ap-show'), 'a apresentação caiu ao avançar');
    show.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await waitFor(() => !document.querySelector('.ap-show'), 3000, 'saiu da apresentação');
    // salva em .pptx (caminho passa pelo files::scoped) e reabre pelo Acervo
    const home = await invoke('vault_path').then((p) => p.replace(/\/Documents\/ExcaliburVault$/, ''));
    const path = `${home}/Documents/plano.pptx`;
    await m.exportar('file.saveAs', { format: 'pptx' }, path);
    await rejects(m.exportar('file.saveAs', { format: 'pptx' }, `${home}/.ssh/x.pptx`), /negad|proteg|não permitid|fora/i);
    w.querySelector('.win-ctl .c').click();
    const discard = await waitFor(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Fechar sem salvar'), 3000, 'confirmação ao fechar');
    discard.click();
    await waitFor(() => !document.body.contains(w), 3000, 'janela fechada');
    const { openFile } = (await import('../windows/wm.js')).ctxBase;
    openFile(path);
    const w2 = await waitFor(() => { const f = focusedWin(); return f?.getAttribute('aria-label') === 'Escritório' && f.querySelectorAll('.ap-mini').length === 2 && f; }, 8000, 'apresentação reaberta');
    const api2 = await waitFor(() => telas.get(w2.querySelector('.esc.apresentacao')?.parentElement), 4000, 'apresentação reaberta');
    await api2.motor.chamar('slide.go', { index: 1 });
    const e = await api2.motor.chamar('estado');
    assert(e.slides === 2 && e.notas === 'Falar das metas', `slides ${e.slides}, notas: ${e.notas}`);
    for (const t of ['Plano 2027', 'Metas']) assert((await api2.motor.chamar('text.find', { text: t, matchCase: true })).length === 1, `texto digitado "${t}" não voltou do .pptx`);
    assert(/plano\.pptx/.test(w2.querySelector('.win-title')?.textContent), `título: ${w2.querySelector('.win-title')?.textContent}`);
    w2.querySelector('.win-ctl .c').click();
    await waitFor(() => !document.body.contains(w2), 3000, 'segunda janela fechada');
    return `${e.slides} slides de volta do .pptx; Novo Slide direto; apresentação avançou e saiu com Esc`;
  });

  await step('Escritório › PDF: info, páginas, anotar, assinar (visual) e juntar, sempre em arquivo novo; tela abre', async () => {
    // PDF mínimo em texto, com a tabela xref calculada (n páginas A4, cada uma com "Pagina k")
    const pdfMinimo = (n) => {
      const objs = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${Array.from({ length: n }, (_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${n} /MediaBox [0 0 595 842] >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
      for (let k = 1; k <= n; k++) {
        const s = `BT /F1 24 Tf 72 720 Td (Pagina ${k}) Tj ET`;
        objs.push(`<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + (k - 1) * 2} 0 R >>`, `<< /Length ${s.length} >>\nstream\n${s}\nendstream`);
      }
      let out = '%PDF-1.4\n'; const offs = [];
      objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
      const x = out.length;
      out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
      return out;
    };
    const home = await invoke('vault_path').then((p) => p.replace(/\/Documents\/ExcaliburVault$/, ''));
    const a = `${home}/pdf-teste-a.pdf`, b = `${home}/pdf-teste-b.pdf`;
    await invoke('fs_write_text', { path: a, content: pdfMinimo(2) });
    await invoke('fs_write_text', { path: b, content: pdfMinimo(3) });
    const info = await invoke('pdf_info', { path: a });
    assert(info.paginas.length === 2 && Math.round(info.paginas[0].largura) === 595, `info: ${JSON.stringify(info)}`);
    await rejects(invoke('pdf_paginas', { path: a, saida: a, ordem: [1], giros: [] }), /arquivo novo/);
    await rejects(invoke('pdf_info', { path: `${home}/../fora.pdf` }));
    // páginas: inverte e gira a antiga 1
    const pag = await invoke('pdf_paginas', { path: a, saida: `${home}/pdf-teste-paginas.pdf`, ordem: [2, 1], giros: [{ pagina: 1, graus: 90 }] });
    const ip = await invoke('pdf_info', { path: pag.path });
    assert(ip.paginas.map((p) => p.rotacao).join() === '0,90', `giros: ${ip.paginas.map((p) => p.rotacao)}`);
    // anotações: nota, texto livre e realce na página 1
    const area = { x: 0.1, y: 0.1, w: 0.4, h: 0.08 };
    const an = await invoke('pdf_anotar', { path: a, saida: `${home}/pdf-teste-anotado.pdf`, notas: [
      { pagina: 1, tipo: 'nota', area, texto: 'Revisar ação' }, { pagina: 1, tipo: 'texto', area, texto: 'Aprovado' }, { pagina: 1, tipo: 'realce', area, texto: '' }] });
    assert((await invoke('pdf_info', { path: an.path })).paginas[0].notas === 3, 'três anotações na página 1');
    // assinatura: traço num canvas, PNG; vazia é recusada
    const c = document.createElement('canvas'); c.width = 300; c.height = 100;
    const g = c.getContext('2d'); g.lineWidth = 3; g.beginPath(); g.moveTo(20, 70); g.bezierCurveTo(80, 10, 140, 90, 280, 30); g.stroke();
    const ass = await invoke('pdf_assinar', { path: a, saida: `${home}/pdf-teste-assinado.pdf`, pagina: 2, area: { x: 0.6, y: 0.85, w: 0.32, h: 0.09 }, png: c.toDataURL('image/png') });
    assert(ass.paginas === 2, 'assinado mantém as páginas');
    const vazio = document.createElement('canvas'); vazio.width = 30; vazio.height = 10;
    await rejects(invoke('pdf_assinar', { path: a, saida: `${home}/pdf-teste-vazio.pdf`, pagina: 1, area, png: vazio.toDataURL('image/png') }), /vazia/);
    // juntar
    const j = await invoke('pdf_juntar', { paths: [a, b], saida: `${home}/pdf-teste-juntos.pdf` });
    assert(j.paginas === 5, `juntos: ${j.paginas}`);
    // a tela (decisão #229): miniaturas, páginas desenhadas, ir para uma página, buscar, girar e desfazer, assinar
    const wm = await import('../windows/wm.js');
    wm.open('office', { payload: { path: j.path } });
    const w = await waitFor(() => { const f = focusedWin(); return f?.querySelectorAll('.pm-i, .pdf-pag').length === 5 && f; }, 6000, 'PDF aberto no Escritório');
    const tecla = (k, x = {}) => w.querySelector('.pv').dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...x }));
    if (await invoke('pdf_visor')) {
      await waitFor(() => w.querySelector('.pv-dentro > img')?.naturalWidth > 100, 6000, 'página desenhada');
      await waitFor(() => w.querySelector('.pm-folha img')?.naturalWidth > 20, 6000, 'miniatura desenhada');
      const campo = w.querySelector('.pdf-campo-n'); campo.focus(); campo.value = '3'; campo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await waitFor(() => campo.value === '3' && w.querySelector('.pm-i[aria-current="page"] .pm-n')?.textContent === '3', 3000, 'página 3 pelo campo');
      tecla('ArrowRight'); await waitFor(() => campo.value === '4', 2000, 'próxima página pela seta');
      const busca = w.querySelector('.pdf-busca'); busca.value = 'zzzz'; busca.dispatchEvent(new Event('input', { bubbles: true }));
      await waitFor(() => /Nada encontrado/.test(w.querySelector('.pdf-busca-n')?.textContent || ''), 4000, 'busca sem resultado');
      busca.value = ''; busca.dispatchEvent(new Event('input', { bubbles: true })); await waitFor(() => w.querySelector('.pm')?.hidden === false, 3000, 'volta às miniaturas');
      w.querySelector('.pdf-lado-pe [aria-label^="Girar para a direita"]').click();
      await waitFor(() => /não salvas/.test(w.querySelector('.pdf-sub').textContent), 2000, 'giro pendente');
      tecla('z', { metaKey: true }); await waitFor(() => !/não salvas/.test(w.querySelector('.pdf-sub').textContent), 2000, 'desfazer');
    }
    w.querySelector('[data-f="assinar"]').click();
    await waitFor(() => /Não é assinatura digital/.test(w.querySelector('.pdf-aviso')?.textContent || ''), 2000, 'aviso de assinatura visual');
    w.querySelector('.win-ctl .c').click();
    await waitFor(() => !document.body.contains(w), 3000, 'janela fechada');
    return '2 páginas lidas; giro e ordem; 3 anotações; assinatura visual na página 2 e vazia recusada; 2 + 3 = 5 páginas juntas; miniaturas, ir à página, busca, giro e desfazer na tela';
  });

  await step('Estúdio › Vetor: desenhar, desfazer, Pathfinder, salvar .svg e PDF, reabrir', async () => {
    const w = await focusApp('Estúdio');
    (await waitFor(() => w.querySelector('.office-tile[aria-label="Novo Vetor"]'), 4000, 'cartão Vetor')).click();
    const { A } = await waitFor(() => w.querySelector('.studio').excEditor, 6000, 'editor do Vetor');
    await waitFor(() => A.s?.vista.pronta, 4000, 'prancheta na tela');
    const { COMANDOS, pf } = await import('../studio/vetor/comandos.js');
    const { paraPdf } = await import('../studio/vetor/io.js');
    const P = A.casca.palco, r = P.getBoundingClientRect(); P.setPointerCapture = () => {};
    const arrasta = (t, ...p) => { A.casca.usar(t); [['pointerdown', 0], ['pointermove', 2], ['pointerup', 2]].forEach(([n, i]) => { const [x, y] = A.palco.paraTela(p[i], p[i + 1]); P.dispatchEvent(new PointerEvent(n, { bubbles: true, clientX: r.left + x, clientY: r.top + y, button: 0, pointerId: 1 })); }); };
    arrasta('rectangle', 100, 100, 250, 220); arrasta('ellipse', 180, 140, 330, 260); arrasta('lineSegment', 100, 400, 400, 420);
    const f = () => A.d.camadas[0].filhos;
    assert(f().length === 3 && f()[0].subs[0].p.length === 4, `formas: ${f().length}`);
    COMANDOS['edit.undo'].run(A); assert(f().length === 2, 'desfazer'); COMANDOS['edit.redo'].run(A); assert(f().length === 3, 'refazer');
    A.d.sel = f().slice(0, 2).map((o) => o.id); await pf(A, 'unite'); assert(f().length === 2 && f()[0].subs[0].p.some((q) => q.ox !== q.x), 'a união perdeu a curva');
    const home = await invoke('vault_path').then((p) => p.replace(/\/Documents\/ExcaliburVault$/, '')), svg = `${home}/Documents/ilustracao.svg`;
    A.s.path = svg; assert(await A.salvar(), 'salvar'); assert(!A.sujo(), 'continua marcado como não salvo');
    const pdf = await paraPdf(A.d); assert(new TextDecoder().decode(pdf.slice(0, 5)) === '%PDF-', 'PDF inválido'); await A.gravar(`${home}/Documents/ilustracao.pdf`, pdf);
    await rejects(A.gravar(`${home}/Documents/x.sh`, 'a'), /não/);
    const { open } = await import('../windows/wm.js'), w2 = open('studio', { payload: { path: svg } }).el;
    await waitFor(() => w2.querySelector('.studio')?.excEditor?.A.d?.camadas[0].filhos.length === 2, 6000, 'ilustração reaberta');
    for (const x of [w2, w]) { x.querySelector('.win-ctl .c').click(); await waitFor(() => !document.body.contains(x), 3000, 'janela fechada'); }
    return `3 formas; união com curvas; .svg reaberto; PDF de ${Math.round(pdf.length / 1024)} KB`;
  });

  await step('Estúdio: clique direito como no original — Foto por ferramenta (seleção, zoom, conta-gotas, pintura) e Vetor com Transformar ▸ e Organizar ▸', async () => {
    const itens = () => [...document.querySelectorAll('.menu[data-depth="0"] [role^=menuitem]')].map((x) => x.querySelector('.lb')?.textContent.trim());
    const fechar = async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(120); };
    const direito = async (A) => { const P = A.casca.palco, r = P.getBoundingClientRect(); P.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 })); await sleep(150); return itens(); };
    // janelas abertas por esta etapa: fechadas no fim, mesmo se algo falhar (documentos novos pedem confirmação)
    const antesDela = new Set(document.querySelectorAll('#windows .win'));
    const limpar = async () => {
      for (const x of [...document.querySelectorAll('#windows .win')].filter((x) => !antesDela.has(x))) {
        x.querySelector('.win-ctl .c')?.click();
        for (let k = 0; k < 20 && document.body.contains(x); k++) {
          const b = [...document.querySelectorAll('button')].find((y) => y.textContent.trim() === 'Fechar sem salvar');
          if (b) b.click();
          await sleep(100);
        }
      }
    };
    try {
    // Foto
    let w = await focusApp('Estúdio');
    (await waitFor(() => w.querySelector('[aria-label="Novo Foto"]'), 4000, 'bloco Foto')).click();
    let { A } = await waitFor(() => w.querySelector('.studio').excEditor, 6000, 'editor da Foto');
    const D = await import('../studio/foto/doc.js'), { COMANDOS } = await import('../studio/foto/comandos.js');
    A.abrirDoc(D.novoDoc({ w: 320, h: 200 })); await waitFor(() => A.s.vista.pronta, 4000, 'imagem na tela');
    A.casca.usar('rectMarquee');
    let l = await direito(A); await fechar();
    assert(l.some((x) => /^(Selecionar )?[Tt]udo$/.test(x)) && l.includes('Selecionar novamente') && !l.includes('Desmarcar'), `seleção vazia: ${l}`);
    COMANDOS['select.all'].run(A);
    l = await direito(A); await fechar();
    assert(['Desmarcar', 'Difusão…', 'Camada via cópia', 'Transformação livre', 'Traçado…'].every((x) => l.includes(x)), `com seleção: ${l}`);
    A.casca.usar('zoom'); l = await direito(A); await fechar();
    assert(l.includes('Ajustar à tela') && l.includes('Aumentar zoom'), `zoom: ${l}`);
    A.casca.usar('eyedropper'); l = await direito(A); await fechar();
    assert(l.includes('Média de 5 × 5') && l.includes('Copiar código hexadecimal da cor'), `conta-gotas: ${l}`);
    A.casca.usar('brush'); l = await direito(A); await fechar();
    assert(l.includes('Multiplicação') && l.includes('Normal'), `modos do pincel: ${l}`);
    // Vetor numa janela nova do Estúdio (a da Foto fica aberta): desenha um retângulo e abre o menu sobre ele
    const antes = focusedWin();
    (await import('../windows/wm.js')).open('studio');
    w = await waitFor(() => focusedWin() !== antes && focusedWin()?.querySelector('.office-home') && focusedWin(), 6000, 'janela nova do Estúdio');
    (await waitFor(() => w.querySelector('.office-tile[aria-label="Novo Vetor"]'), 6000, 'cartão Vetor')).click();
    ({ A } = await waitFor(() => w.querySelector('.studio').excEditor, 6000, 'editor do Vetor'));
    await waitFor(() => A.s?.vista.pronta, 4000, 'prancheta na tela');
    l = await direito(A); await fechar();
    assert(l.includes('Colar') && l.some((x) => /^(Selecionar )?[Tt]udo$/.test(x)) && !l.includes('Transformar'), `Vetor sem seleção: ${l}`);
    const P = A.casca.palco, r = P.getBoundingClientRect(); P.setPointerCapture = () => {};
    A.casca.usar('rectangle');
    const c = A.palco.paraTela(0, 0), meio = [r.left + r.width / 2, r.top + r.height / 2];
    for (const [n, dx] of [['pointerdown', -40], ['pointermove', 40], ['pointerup', 40]]) P.dispatchEvent(new PointerEvent(n, { bubbles: true, clientX: meio[0] + dx, clientY: meio[1] + dx, button: 0, buttons: n === 'pointerup' ? 0 : 1, pointerId: 1 }));
    await waitFor(() => A.d.sel.length, 3000, 'retângulo selecionado');
    l = await direito(A);
    assert(l.includes('Transformar') && l.includes('Organizar') && l.includes('Agrupar'), `Vetor com seleção: ${l}`);
    // o submenu abre e traz os itens da barra (Objeto › Organizar)
    const org = [...document.querySelectorAll('.menu[data-depth="0"] [role=menuitem]')].find((x) => x.querySelector('.lb')?.textContent.trim() === 'Organizar');
    org.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    const sub = await waitFor(() => { const l = [...document.querySelectorAll('.menu[data-depth="1"] [role^=menuitem] .lb')].map((x) => x.textContent.trim()); return l.length ? l : null; }, 3000, 'submenu Organizar abrir').catch(() => []);
    await fechar();
    assert(sub.length >= 4, `submenu Organizar: ${sub}`);
    void c;
    return `Foto: 5 menus por ferramenta; Vetor: sem/com seleção, submenu Organizar com ${sub.length} itens (${sub.slice(0, 2).join(', ')}…)`;
    } finally { await limpar(); }
  });

  await step('Estúdio › Foto: Janela › Organizar — 3 janelas empilhadas, clicar troca o ativo, corresponder zoom e voltar às abas', async () => {
    const antesDela = new Set(document.querySelectorAll('#windows .win'));
    try {
      const wm = await import('../windows/wm.js');
      wm.open('studio');
      const w = await waitFor(() => !antesDela.has(focusedWin()) && focusedWin()?.querySelector('[aria-label="Novo Foto"]') && focusedWin(), 6000, 'janela nova do Estúdio');
      w.querySelector('[aria-label="Novo Foto"]').click();
      const { A } = await waitFor(() => w.querySelector('.studio').excEditor, 6000, 'editor da Foto');
      const D = await import('../studio/foto/doc.js'), { COMANDOS } = await import('../studio/foto/comandos.js');
      for (const [w2, h2] of [[300, 200], [200, 300], [400, 400]]) A.abrirDoc(D.novoDoc({ w: w2, h: h2 }));
      await waitFor(() => A.s.vista.pronta, 4000, 'imagem na tela');
      assert(!COMANDOS['window.arrange.fourUp'].on(A), '4 janelas com só 3 documentos deveria ficar desabilitado');
      COMANDOS['window.arrange.threeUpStacked'].run(A);
      const P = A.casca.palco;
      await waitFor(() => P.querySelectorAll('.fo-passiva').length === 2, 3000, 'duas células passivas');
      const pr = P.querySelector('.fo-principal').getBoundingClientRect(), tudo = P.getBoundingClientRect();
      assert(pr.width < tudo.width * 0.6, `o palco do ativo deveria ser uma célula (${Math.round(pr.width)} de ${Math.round(tudo.width)})`);
      assert(COMANDOS['window.arrange.threeUpStacked'].ck(A), 'marca no menu');
      const antes = A.i, cel = P.querySelector('.fo-passiva');
      cel.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
      await waitFor(() => A.i !== antes && P.querySelectorAll('.fo-passiva').length === 2, 3000, 'clicar numa célula ativa o documento dela');
      A.v.z = 0.37; COMANDOS['window.arrange.matchZoom'].run(A);
      assert(A.docs.every((s) => s.vista.z === 0.37), 'corresponder zoom');
      COMANDOS['window.arrange.consolidateAllToTabs'].run(A);
      await waitFor(() => !P.querySelector('.fo-passiva') && !A.lado, 3000, 'de volta às abas');
      const pr2 = P.querySelector('.fo-principal').getBoundingClientRect();
      assert(Math.abs(pr2.width - tudo.width) < 2, 'o palco volta a ocupar tudo');
      return '3 janelas empilhadas (2 células + a ativa); clique trocou o ativo; zoom correspondido; consolidado em abas';
    } finally {
      for (const x of [...document.querySelectorAll('#windows .win')].filter((x) => !antesDela.has(x))) {
        x.querySelector('.win-ctl .c')?.click();
        for (let k = 0; k < 20 && document.body.contains(x); k++) { const b = [...document.querySelectorAll('button')].find((y) => y.textContent.trim() === 'Fechar sem salvar'); if (b) b.click(); await sleep(100); }
      }
    }
  });

  await step('Estúdio › Foto: Texto › OpenType — recursos por camada mudam o desenho (variante FontFace no canvas), marca no menu e numerais de escolha única', async () => {
    const antesDela = new Set(document.querySelectorAll('#windows .win'));
    try {
      const wm = await import('../windows/wm.js');
      wm.open('studio');
      const w = await waitFor(() => !antesDela.has(focusedWin()) && focusedWin()?.querySelector('[aria-label="Novo Foto"]') && focusedWin(), 6000, 'janela nova do Estúdio');
      w.querySelector('[aria-label="Novo Foto"]').click();
      const { A } = await waitFor(() => w.querySelector('.studio').excEditor, 6000, 'editor da Foto');
      const D = await import('../studio/foto/doc.js'), { COMANDOS } = await import('../studio/foto/comandos.js'), { Plano } = await import('../studio/foto/plano.js'), { redesenhar } = await import('../studio/foto/texto.js');
      A.abrirDoc(D.novoDoc({ w: 700, h: 160 }));
      await waitFor(() => A.s.vista.pronta, 4000, 'imagem na tela');
      const c = D.camada({ tipo: 'texto', nome: 'Texto OT', px: new Plano(4), txt: { ...A.op.type, fonte: 'Hoefler Text', peso: '400', it: false, tam: 56, t: 'Th fi ffl & Qu 1/2', cor: '#000000', al: 'left', larg: null, m: null, warp: null, x: 20, y: 100 } });
      redesenhar(c); A.d.camadas.push(c); A.d.ativas = [c.id]; A.mudou(); A.casca.atualizar();
      const px = () => { const l = c.px.limites(); return l ? c.px.ler(l.x, l.y, l.w, l.h).join(',') : ''; };
      const antes = px();
      assert(antes, 'texto não desenhou');
      assert(COMANDOS['type.openType.standardLigatures'].ck(A), 'ligaduras padrão começam ligadas');
      for (const id of ['discretionaryLigatures', 'swash', 'fractions']) COMANDOS[`type.openType.${id}`].run(A);
      assert(['discretionaryLigatures', 'swash', 'fractions'].every((id) => COMANDOS[`type.openType.${id}`].ck(A)), 'marcas no menu');
      await waitFor(() => px() !== antes, 6000, 'o desenho mudou com a variante OpenType');
      COMANDOS['type.openType.numerals.tabularOldstyle'].run(A);
      assert(COMANDOS['type.openType.numerals.tabularOldstyle'].ck(A) && !COMANDOS['type.openType.numerals.default'].ck(A), 'numerais: escolha única');
      COMANDOS['type.openType.numerals.default'].run(A);
      for (const id of ['discretionaryLigatures', 'swash', 'fractions']) COMANDOS[`type.openType.${id}`].run(A);
      assert(!Object.keys(c.txt.ot || {}).length, `de volta ao padrão: ${JSON.stringify(c.txt.ot)}`);
      await waitFor(() => px() === antes, 6000, 'de volta ao desenho original');
      return 'Hoefler Text: ligaduras discricionárias, floreio e frações mudaram o desenho; numerais tabulares de estilo antigo; tudo desligado volta ao original';
    } finally {
      for (const x of [...document.querySelectorAll('#windows .win')].filter((x) => !antesDela.has(x))) {
        x.querySelector('.win-ctl .c')?.click();
        for (let k = 0; k < 20 && document.body.contains(x); k++) { const b = [...document.querySelectorAll('button')].find((y) => y.textContent.trim() === 'Fechar sem salvar'); if (b) b.click(); await sleep(100); }
      }
    }
  });

  await step('Estúdio › Foto: pincel, camada, ajuste, filtro, desfazer e .psd de ida e volta', async () => {
    const w = await focusApp('Estúdio');
    (await waitFor(() => w.querySelector('[aria-label="Novo Foto"]'), 4000, 'bloco Foto')).click();
    const { A } = await waitFor(() => w.querySelector('.studio').excEditor, 6000, 'editor da Foto');
    const D = await import('../studio/foto/doc.js'), { COMANDOS } = await import('../studio/foto/comandos.js'), { filtrar } = { filtrar: (id, d, v) => A.processar('filtro', id, d, A.d.w, A.d.h, v) };
    A.abrirDoc(D.novoDoc({ w: 320, h: 200 })); await waitFor(() => A.s.vista.pronta, 4000, 'imagem na tela'); COMANDOS['x.novaDireta'].run(A); A.cor('fg', '#ff0000');
    const P = A.casca.palco, r = P.getBoundingClientRect(); P.setPointerCapture = () => {}; A.casca.usar('brush'); A.op.brush.r = 15;
    for (const [n, x, y] of [['pointerdown', 60, 100], ['pointermove', 160, 100], ['pointerup', 160, 100]]) { const [a, b] = A.palco.paraTela(x, y); P.dispatchEvent(new PointerEvent(n, { bubbles: true, clientX: r.left + a, clientY: r.top + b, button: 0, pointerId: 1, pressure: 0.5 })); }
    const cor = () => [...D.compor(A.d, 100, 100, 1, 1)].join(); await waitFor(() => cor() === '255,0,0,255', 3000, `traço vermelho (${cor()})`);
    const n = A.s.hist.i; COMANDOS['edit.undo'].run(A); assert(cor() === '255,255,255,255', `desfazer: ${cor()}`); A.ir(n);
    const { FILTROS, padraoFiltro } = await import('../studio/foto/filtros.js'), id = Object.keys(FILTROS).find((k) => /gauss/i.test(k)), borrado = await filtrar(id, D.compor(A.d), padraoFiltro(id)); assert(borrado.length === 320 * 200 * 4, 'filtro no Worker');
    const home = await invoke('vault_path').then((p) => p.replace(/\/Documents\/ExcaliburVault$/, '')); A.s.path = `${home}/Documents/foto.psd`; assert(await A.salvar(), 'salvar .psd');
    const c = A.d.camadas.length; A.docs.length = 0; A.i = -1; await A.abrir(`${home}/Documents/foto.psd`); assert(A.d?.camadas.length === c && cor() === '255,0,0,255', `reaberto: ${A.d?.camadas.length} camadas, ${cor()}`);
    w.querySelector('.win-ctl .c').click(); await waitFor(() => !document.body.contains(w), 3000, 'janela fechada');
    return `${c} camadas no .psd; pincel, desfazer e filtro conferidos`;
  });

  await step('Estúdio › Página: texto encadeado, nota de rodapé, alterações, mestre com número, PDF e .pagina de ida e volta', async () => {
    const w = await focusApp('Estúdio');
    (await waitFor(() => w.querySelector('[aria-label="Novo Página"]'), 4000, 'bloco Página')).click();
    const { A } = await waitFor(() => w.querySelector('.studio').excEditor, 6000, 'editor da Página');
    await waitFor(() => A.s?.vista.pronta, 4000, 'página na tela');
    const D = await import('../studio/pagina/doc.js'), T = await import('../studio/pagina/texto.js'), { paraPdf } = await import('../studio/pagina/io.js');
    const P = A.casca.palco, r = P.getBoundingClientRect(); P.setPointerCapture = () => {};
    const gesto = (...p) => [['pointerdown', 0], ['pointermove', 2], ['pointerup', 2]].forEach(([n, i]) => { const [x, y] = A.palco.paraTela(p[i], p[i + 1]); P.dispatchEvent(new PointerEvent(n, { bubbles: true, clientX: r.left + x, clientY: r.top + y, button: 0, pointerId: 1 })); });
    A.casca.usar('type'); gesto(60, 60, 260, 160); const ta = await waitFor(() => P.querySelector('.es-foco-txt'), 2000, 'cursor de texto');
    ta.value = 'Texto que corre de um quadro para o outro. '.repeat(20); ta.dispatchEvent(new InputEvent('input', { bubbles: true })); const mt = A.te.mt; assert(D.compor(A.d, mt, A.ger).sobra, 'devia sobrar texto');
    A.E.fechar(); A.casca.usar('selection'); const s = A.portas(D.indice(A.d, A.ger).get(A.d.mat[mt].qs[0])).s; gesto(...s, ...s); assert(A.carga(), 'a porta de saída não carregou o cursor'); gesto(60, 300, 60, 300);
    assert(A.d.mat[mt].qs.length === 2 && !D.compor(A.d, mt, A.ger).sobra, 'encadeamento'); A.rodar('edit.undo'); assert(A.d.mat[mt].qs.length === 1, 'desfazer'); A.rodar('edit.redo'); assert(A.d.mat[mt].qs.length === 2, 'refazer');
    A.casca.usar('type'); A.E.abrir(D.indice(A.d, A.ger).get(A.d.mat[mt].qs[0])); A.E.ir(5); A.rodar('type.footnote.insert'); A.E.digitar('Nota do autoteste'); const nt = D.compor(A.d, mt, A.ger).areas[0].n; assert(nt.length === 1 && nt[0].l.length, 'nota de rodapé');
    A.E.abrir(D.indice(A.d, A.ger).get(A.d.mat[mt].qs[0])); A.E.ir(0); A.rodar('type.track.story'); A.E.digitar('NOVO '); assert(T.alteracoes(A.d.mat[mt].ps).length === 1, 'alteração marcada'); A.E.ir(2); A.rodar('type.track.reject'); assert(!T.texto(A.d.mat[mt].ps).includes('NOVO'), 'alteração rejeitada'); A.rodar('type.track.story'); A.E.fechar(); A.casca.usar('selection');
    D.entrarMestre(A.d, A.d.mestres[0].id); const q = D.quadroDe(A.d, { x: A.d.pr[A.d.pr.length - 1].x + 40, y: 800, w: 100, h: 20 }); A.d.mat[q.mt].ps = [T.P(T.X.pagina)]; A.d.camadas[0].filhos.push(q); D.sairMestre(A.d); A.mudou(); A.rodar('layout.pages.add'); A.rodar('layout.pages.add');
    assert(A.d.pr.length === 3 && D.compor(A.d, q.mt, A.ger, 2).areas[0].l[0].pc[0].t === '3', 'número da página pela mestre');
    const home = await invoke('vault_path').then((p) => p.replace(/\/Documents\/ExcaliburVault$/, '')), arq = `${home}/Documents/revista.pagina`; const pdf = await paraPdf(A.d); assert(new TextDecoder().decode(pdf.slice(0, 5)) === '%PDF-' && !pdf.semFonte.length, `PDF sem a fonte ${pdf.semFonte}`); await A.gravar(`${home}/Documents/revista.pdf`, pdf);
    A.s.path = arq; assert(await A.salvar() && !A.sujo(), 'salvar .pagina'); A.docs.length = 0; A.i = -1; await A.abrir(arq); assert(A.d?.pr.length === 3 && Object.keys(A.d.notas).length === 1 && Object.values(A.d.mat).some((m) => m.qs.length === 2), 'reaberto');
    w.querySelector('.win-ctl .c').click(); await waitFor(() => !document.body.contains(w), 3000, 'janela fechada');
    return `3 páginas, 2 quadros encadeados; PDF de ${Math.round(pdf.length / 1024)} KB com texto`;
  });

  await step('Estúdio › Foto: Cores indexadas, Tabela de cores e Bitmap; .cube das camadas de ajuste; demarcadores abertos no Vetor; registro de medidas', async () => {
    const antesDela = new Set(document.querySelectorAll('#windows .win'));
    try {
      (await import('../windows/wm.js')).open('studio');
      const w = await waitFor(() => !antesDela.has(focusedWin()) && focusedWin()?.querySelector('[aria-label="Novo Foto"]') && focusedWin(), 6000, 'janela nova do Estúdio');
      w.querySelector('[aria-label="Novo Foto"]').click();
      const { A } = await waitFor(() => w.querySelector('.studio').excEditor, 6000, 'editor da Foto');
      const D = await import('../studio/foto/doc.js'), { COMANDOS, novoAjuste } = await import('../studio/foto/comandos.js'), M = await import('../studio/foto/modos.js'), S = await import('../studio/foto/selecao.js'), { dePixels } = await import('../studio/foto/plano.js'), { lerBytes } = await import('../studio/foto/foto.js'), C = await import('../studio/caminho.js'), VD = await import('../studio/vetor/doc.js'), { deSvg } = await import('../studio/vetor/io.js');
      const ok = async () => (await waitFor(() => A.host.querySelector('.es-dlg .btn.primary'), 3000, 'diálogo')).click();
      const home = await invoke('vault_path').then((p) => p.replace(/\/Documents\/ExcaliburVault$/, ''));
      const cores = () => { const c = D.compor(A.d), s = new Set(); for (let i = 0; i < c.length; i += 4) s.add(`${c[i]},${c[i + 1]},${c[i + 2]}`); return s; };
      A.abrirDoc(D.novoDoc({ w: 120, h: 60 })); await waitFor(() => A.s.vista.pronta, 4000, 'imagem na tela');
      const g = new Uint8ClampedArray(120 * 60 * 4); for (let y = 0; y < 60; y++) for (let x = 0; x < 120; x++) g.set([x * 2, y * 4, 255 - x * 2, 255], (y * 120 + x) * 4); A.d.camadas[0].px = dePixels(120, 60, g); A.mudou();
      assert(COMANDOS['image.mode.rgb'].ck(A) && !COMANDOS['image.mode.colorTable'].on(A) && cores().size > 1000, 'começa em RGB, com milhares de cores');
      let r = COMANDOS['image.mode.indexedColor'].run(A); await ok(); await r;
      assert(A.d.pal?.length === 256 && cores().size <= 256 && COMANDOS['image.mode.indexedColor'].ck(A) && !COMANDOS['image.mode.rgb'].ck(A), `indexada: ${cores().size} cores`);
      COMANDOS['image.mode.colorTable'].run(A); const inp = await waitFor(() => A.host.querySelector('.es-tabela-cores input'), 2000, 'tabela de cores'), velha = A.d.pal[0].join();
      inp.value = '#ff00ff'; inp.dispatchEvent(new Event('input')); await ok(); assert(A.d.pal[0].join() === '255,0,255' && cores().has('255,0,255') && !cores().has(velha), 'a cor trocada na tabela mudou na imagem');
      r = COMANDOS['image.mode.bitmap'].run(A); await ok(); await r; assert([...cores()].every((c) => c === '0,0,0' || c === '255,255,255') && COMANDOS['image.mode.bitmap'].ck(A), 'bitmap só em preto e branco');
      COMANDOS['image.mode.rgb'].run(A); assert(COMANDOS['image.mode.rgb'].ck(A) && !A.d.pal, 'de volta a RGB');
      assert(!COMANDOS['file.export.colorLookupTables'].on(A), 'sem camada de ajuste, sem tabela'); novoAjuste(A, 'invert');
      const cube = `${home}/Documents/inverter.cube`; await COMANDOS['file.export.colorLookupTables'].run(A, { path: cube }); const L = M.lerCube(new TextDecoder().decode(await lerBytes(cube)));
      assert(L.n === 33 && L.dados[0] === 1 && L.dados[1] === 1 && L.dados[L.dados.length - 1] === 0, `.cube do Inverter: ${L.dados.slice(0, 3)}`);
      A.d.caminhos.push({ id: 'k-auto', nome: 'Contorno <1>', subs: C.retangulo(10, 12, 50, 30) }); const svg = `${home}/Documents/demarcadores.svg`; await COMANDOS['file.export.pathsToVector'].run(A, { path: svg });
      const v = deSvg(new TextDecoder().decode(await lerBytes(svg))), cams = [...VD.todos(v.camadas)].filter((o) => o.tipo === 'cam'), b = cams[0] && VD.caixa(cams[0]);
      assert(cams.length === 1 && Math.round(b.x) === 10 && Math.round(b.y) === 12 && Math.round(b.w) === 50 && Math.round(b.h) === 30, `no Vetor: ${cams.length} caminho(s), ${JSON.stringify(b)}`);
      r = COMANDOS['image.analysis.setMeasurementScale'].run(A); await ok(); await r; assert(!A.d.escala, 'escala padrão: pixels');
      A.d.escala = { px: 10, log: 1, unid: 'cm' }; S.gravarSel(A.d, S.retangulo(A.d, 10, 10, 20, 10)); COMANDOS['image.analysis.recordMeasurements'].run(A);
      const m = A.medidas.at(-1); const perto = (a, b) => Math.abs(a - b) < 1e-9; assert(perto(m.area, 2) && perto(m.largura, 2) && perto(m.altura, 1) && perto(m.perimetro, 6) && m.unid === 'cm', `medida: ${JSON.stringify(m)}`);
      await waitFor(() => A.host.querySelector('.es-tab-medidas tbody tr'), 3000, 'linha no painel Registro de medidas');
      return 'gradiente → 256 cores, tabela trocou magenta na imagem, bitmap P&B; .cube 33³ do Inverter; demarcador aberto no Vetor; 2 cm² medidos';
    } finally {
      for (const x of [...document.querySelectorAll('#windows .win')].filter((x) => !antesDela.has(x))) {
        x.querySelector('.win-ctl .c')?.click();
        for (let k = 0; k < 20 && document.body.contains(x); k++) { const b = [...document.querySelectorAll('button')].find((y) => y.textContent.trim() === 'Fechar sem salvar'); if (b) b.click(); await sleep(100); }
      }
    }
  });

  await step('Estúdio › Vetor e Página: Novo a partir de modelo, Ajustar ao ponto arrastando e Predefinições de documento no Novo documento', async () => {
    const antesDela = new Set(document.querySelectorAll('#windows .win')), K = 'studio-pagina-predef-doc', guardado = localStorage.getItem(K);
    try {
      const wm = await import('../windows/wm.js'); wm.open('studio');
      let w = await waitFor(() => !antesDela.has(focusedWin()) && focusedWin()?.querySelector('.office-home') && focusedWin(), 6000, 'janela nova do Estúdio');
      (await waitFor(() => w.querySelector('.office-tile[aria-label="Novo Vetor"]'), 6000, 'cartão Vetor')).click();
      const { A } = await waitFor(() => w.querySelector('.studio').excEditor, 6000, 'editor do Vetor'); await waitFor(() => A.s?.vista.pronta, 4000, 'prancheta na tela');
      const VD = await import('../studio/vetor/doc.js'), C = await import('../studio/caminho.js'), { COMANDOS } = await import('../studio/vetor/comandos.js'), { paraSvg } = await import('../studio/vetor/io.js');
      const home = await invoke('vault_path').then((p) => p.replace(/\/Documents\/ExcaliburVault$/, '')), modelo = `${home}/Documents/cartaz (modelo).svg`;
      const d0 = VD.novoDoc(); d0.camadas[0].filhos.push(VD.obj({ ...VD.AP, tipo: 'cam', subs: C.retangulo(40, 40, 100, 60) })); await A.gravar(modelo, paraSvg(d0));
      const n = A.docs.length; await COMANDOS['file.newFromTemplate'].run(A, { path: modelo }); await waitFor(() => A.s?.vista.pronta, 4000, 'modelo na tela');
      assert(A.docs.length === n + 1 && !A.s.path && /^Sem título/.test(A.d.nome) && [...VD.todos(A.d.camadas)].filter((o) => o.tipo === 'cam').length === 1, `modelo: ${A.d.nome}, caminho ${A.s.path}`);
      assert(COMANDOS['view.snapToPoint'].ck(A), 'Ajustar ao ponto começa ligado');
      const q = VD.obj({ ...VD.AP, tipo: 'cam', subs: C.retangulo(200, 200, 30, 30) }); A.d.camadas[0].filhos.push(q); A.d.sel = [q.id]; A.mudou(); A.mudouSel(); A.casca.usar('selection');
      // a prancheta ainda se ajusta logo depois de abrir: só arrasta com o tamanho e o zoom parados
      for (let k = 0, v = ''; k < 40; k++) { const r = A.casca.palco.getBoundingClientRect(), n = [r.left, r.top, r.width, r.height, A.v.z, ...A.palco.paraTela(0, 0)].join(); if (n === v) break; v = n; await sleep(120); }
      Object.assign(A.v, { z: 1, x: 175, y: 140 }); A.palco.pedir(); await sleep(60); // numa janela baixa o zoom cai e o clique no centro pegaria a alça, não o objeto
      const P = A.casca.palco, rc = P.getBoundingClientRect(); P.setPointerCapture = () => {};
      const arrasta = (x0, y0, x1, y1) => [['pointerdown', x0, y0], ['pointermove', (x0 + x1) / 2, (y0 + y1) / 2], ['pointermove', x1, y1], ['pointerup', x1, y1]].forEach(([t, x, y]) => { const [a, b] = A.palco.paraTela(x, y); P.dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: rc.left + a, clientY: rc.top + b, button: 0, pointerId: 1 })); });
      const tol = 3 / A.v.z, px1 = 0.9 / A.v.z; arrasta(215, 215, 140 + tol, 100); let bq = VD.caixa(VD.achar(A.d, q.id).o);
      assert(Math.abs(bq.x - 125) < px1 && Math.abs(bq.y - 85) < px1, `o ponto arrastado encostou na âncora (140, 100): ${bq.x}, ${bq.y}; zoom ${A.v.z}, palco ${Math.round(rc.width)}×${Math.round(rc.height)}, alvo em ${A.palco.paraTela(215, 215).map(Math.round)} → ${A.palco.paraTela(140, 100).map(Math.round)}, ver ${JSON.stringify(A.ver)}`);
      COMANDOS['view.snapToPoint'].run(A); assert(!COMANDOS['view.snapToPoint'].ck(A), 'desligado'); A.ver.smart = false;
      arrasta(140, 100, 140 + tol, 40); bq = VD.caixa(VD.achar(A.d, q.id).o); assert(Math.abs(bq.x - (125 + tol)) < px1 && Math.abs(bq.y - 25) < px1, `desligado não encaixa na âncora (140, 40): ${bq.x}, ${bq.y}`); A.ver.smart = true; COMANDOS['view.snapToPoint'].run(A);
      // Página: a predefinição definida aparece e preenche o Novo documento
      const PC = await import('../studio/pagina/comandos.js'); PC.gravarPredefsDoc([{ nome: 'Revista do autoteste', w: 205, h: 275, n: 4, esp: true, principal: false, c: 3, g: 4, t: 10, b: 10, i: 12, e: 8, s: 3 }]);
      wm.open('studio'); const w2 = await waitFor(() => !antesDela.has(focusedWin()) && focusedWin() !== w && focusedWin()?.querySelector('[aria-label="Novo Página"]') && focusedWin(), 6000, 'outra janela do Estúdio');
      w2.querySelector('[aria-label="Novo Página"]').click(); const B = (await waitFor(() => w2.querySelector('.studio').excEditor, 6000, 'editor da Página')).A;
      PC.COMANDOS['file.documentPresets.define'].run(B); const op = await waitFor(() => B.host.querySelector('.es-lista-predef [role="option"]'), 2000, 'lista de predefinições'); assert(/Revista do autoteste/.test(op.textContent), op.textContent);
      [...B.host.querySelectorAll('.es-dlg button')].find((x) => x.textContent === 'Concluído').click();
      const r = PC.COMANDOS['file.new.document'].run(B), sel = await waitFor(() => B.host.querySelector('.es-dlg select[aria-label="Predefinição de documento"]'), 3000, 'campo Predefinição de documento');
      sel.value = '0'; sel.dispatchEvent(new Event('change')); B.host.querySelector('.es-dlg .btn.primary').click(); await r; await waitFor(() => B.s?.vista.pronta, 4000, 'documento novo na tela');
      assert(B.d.pr.length === 4 && B.d.cols.n === 3 && Math.round(B.d.w / (72 / 25.4)) === 205, `pela predefinição: ${B.d.pr.length} páginas, ${B.d.cols.n} colunas, ${B.d.w} pt`);
      return 'modelo abriu sem caminho; arrasto encostou na âncora e, desligado, não; predefinição deu 4 páginas de 205 mm em 3 colunas';
    } finally {
      if (guardado == null) localStorage.removeItem(K); else localStorage.setItem(K, guardado);
      for (const x of [...document.querySelectorAll('#windows .win')].filter((x) => !antesDela.has(x))) {
        x.querySelector('.win-ctl .c')?.click();
        for (let k = 0; k < 20 && document.body.contains(x); k++) { const b = [...document.querySelectorAll('button')].find((y) => y.textContent.trim() === 'Fechar sem salvar'); if (b) b.click(); await sleep(100); }
      }
    }
  });

  await step('Estúdio › mais itens do original: guias selecionadas, fontes ausentes, marcador de escala, halo e anotações (Foto); cores indexadas, fiapos, modelo, grade e Roda de cores (Vetor); predefinições de PDF (Página)', async () => {
    const antesDela = new Set(document.querySelectorAll('#windows .win')), KS = ['studio-vetor-grades', 'studio-pagina-predef-pdf'], guardado = KS.map((k) => localStorage.getItem(k));
    try {
      const wm = await import('../windows/wm.js'); wm.open('studio');
      const w = await waitFor(() => !antesDela.has(focusedWin()) && focusedWin()?.querySelector('[aria-label="Novo Foto"]') && focusedWin(), 6000, 'janela nova do Estúdio');
      w.querySelector('[aria-label="Novo Foto"]').click();
      const { A } = await waitFor(() => w.querySelector('.studio').excEditor, 6000, 'editor da Foto');
      const D = await import('../studio/foto/doc.js'), { COMANDOS: K } = await import('../studio/foto/comandos.js'), { dePixels, Plano } = await import('../studio/foto/plano.js'), { redesenhar } = await import('../studio/foto/texto.js');
      const ok = async (B = A) => (await waitFor(() => B.host.querySelector('.es-dlg .btn.primary'), 3000, 'diálogo')).click();
      const home = await invoke('vault_path').then((p) => p.replace(/\/Documents\/ExcaliburVault$/, ''));
      A.abrirDoc(D.novoDoc({ w: 200, h: 100 })); await waitFor(() => A.s.vista.pronta, 4000, 'imagem na tela');
      // guias selecionadas
      A.d.guias.push({ v: true, p: 50 }, { v: false, p: 30 }, { v: true, p: 120 }); A.guiasSel = [A.d.guias[0], A.d.guias[2]];
      let r = K['view.editSelectedGuides'].run(A); const dx = await waitFor(() => A.host.querySelector('.es-dlg input[aria-label="Mover as verticais"]'), 2000, 'campo mover');
      dx.value = '10'; dx.dispatchEvent(new Event('input')); dx.dispatchEvent(new Event('change')); await ok(); await r;
      assert(A.d.guias[0].p === 60 && A.d.guias[2].p === 130 && A.d.guias[1].p === 30, `guias editadas: ${A.d.guias.map((g) => g.p)}`);
      K['view.clearSelectedGuides'].run(A); assert(A.d.guias.length === 1 && !A.d.guias[0].v, 'só a horizontal ficou');
      // fontes ausentes
      await waitFor(() => A.fontes?.length, 5000, 'lista de fontes');
      const t = D.camada({ tipo: 'texto', nome: 'Texto', px: new Plano(4), txt: { ...A.op.type, fonte: 'Fonte Que Não Existe', t: 'Olá', tam: 30, cor: '#000000', x: 10, y: 60 } }); redesenhar(t); A.d.camadas.push(t); A.mudou();
      assert(K['type.resolveMissingFonts'].on(A), 'fonte ausente detectada'); K['type.replaceAllMissingFonts'].run(A); assert(A.fontes.includes(t.txt.fonte) && !K['type.replaceAllMissingFonts'].on(A), `trocada por ${t.txt.fonte}`);
      // marcador de escala
      A.d.escala = { px: 10, log: 1, unid: 'cm' }; const n0 = A.d.camadas.length; r = K['image.analysis.placeScaleMarker'].run(A); await ok(); await r;
      const mk = A.d.camadas.find((c) => c.nome === 'Marcador de escala de medida'), lm = mk?.px.limites(); assert(A.d.camadas.length === n0 + 1 && lm && lm.w >= 39 && lm.w <= 45, `marcador: ${JSON.stringify(lm)}`);
      // pontos de dados, extras e pixel art
      r = K['image.analysis.selectDataPoints'].run(A); await ok(); await r; r = K['view.show.showExtrasOptions'].run(A); await ok(); await r;
      K['view.pixelArtPreview'].run(A); assert(K['view.pixelArtPreview'].ck(A), 'pixel art ligado'); K['view.pixelArtPreview'].run(A);
      // descontaminar: borda verde semitransparente junto de vermelho opaco
      const b = new Uint8ClampedArray(200 * 100 * 4); for (let y = 0; y < 100; y++) for (let x = 0; x < 60; x++) b.set(x < 50 ? [220, 0, 0, 255] : [0, 255, 0, 120], (y * 200 + x) * 4);
      const hc = D.camada({ nome: 'Recorte', px: dePixels(200, 100, b) }); D.inserir(A.d, hc); A.d.ativas = [hc.id]; A.mudou();
      r = K['layer.matting.colorDecontaminate'].run(A); await ok(); await r; const px = hc.px.ler(52, 10, 1, 1); assert(px[0] > 200 && px[1] < 10 && px[3] === 120, `halo: ${[...px]}`);
      // anotações de outro .psd e modo gravado no .psd
      A.d.notas.push({ x: 20, y: 20, t: 'Revisar o céu', autor: 'autoteste' }); r = K['image.mode.indexedColor'].run(A); await ok(); (await waitFor(() => [...document.querySelectorAll('button')].find((y) => y.textContent.trim() === 'Achatar'), 3000, 'pergunta Achatar')).click(); await r;
      const psd = `${home}/Documents/notas.psd`; A.s.path = psd; assert(await A.salvar(), 'salvar .psd');
      A.docs.length = 0; A.i = -1; await A.abrir(psd); assert(A.d.modo === 'indexada' && A.d.pal?.length && A.d.escala?.unid === 'cm', `modo no .psd: ${A.d.modo}`);
      A.abrirDoc(D.novoDoc({ w: 200, h: 100 })); await K['file.import.notes'].run(A, { path: psd }); assert(A.d.notas.length === 1 && A.d.notas[0].t === 'Revisar o céu', 'anotação importada');
      // Vetor
      wm.open('studio'); const w2 = await waitFor(() => !antesDela.has(focusedWin()) && focusedWin() !== w && focusedWin()?.querySelector('.office-home') && focusedWin(), 6000, 'janela do Vetor');
      (await waitFor(() => w2.querySelector('.office-tile[aria-label="Novo Vetor"]'), 6000, 'cartão Vetor')).click();
      const V = (await waitFor(() => w2.querySelector('.studio').excEditor, 6000, 'editor do Vetor')).A; await waitFor(() => V.s?.vista.pronta, 4000, 'prancheta');
      const VD = await import('../studio/vetor/doc.js'), C = await import('../studio/caminho.js'), { COMANDOS: KV, predefsGrade } = await import('../studio/vetor/comandos.js');
      const ret = (x, y, w0, h0, fill) => VD.obj({ ...VD.AP, tipo: 'cam', fill, stroke: null, subs: C.retangulo(x, y, w0, h0) }), cs = [ret(10, 10, 40, 40, '#ff0000'), ret(60, 10, 40, 40, '#f00a0a'), ret(110, 10, 40, 40, '#0000ff'), ret(10, 80, 100, 0.2, '#000000')];
      V.d.camadas[0].filhos.push(...cs); V.d.sel = cs.slice(0, 3).map((o) => o.id); V.mudou(); V.mudouSel();
      r = KV['ui.indexedColorDialog'].run(V); const nc = await waitFor(() => V.host.querySelector('.es-dlg input[aria-label="Cores"]'), 2000, 'campo cores'); nc.value = '2'; nc.dispatchEvent(new Event('input')); nc.dispatchEvent(new Event('change')); await ok(V); await r;
      assert(new Set(cs.slice(0, 3).map((o) => o.fill)).size === 2 && cs[0].fill === cs[1].fill, `cores indexadas: ${cs.map((o) => o.fill)}`);
      r = KV['select.object.hairlineSlivers'].run(V); await ok(V); await r; assert(V.d.sel.length === 1 && V.d.sel[0] === cs[3].id, 'fiapo selecionado');
      Object.assign(V.d.camadas[0], { modelo: true, trava: true, naoImp: true, op: 0.5 }); assert(KV['view.template'].rotulo(V) === 'Ocultar Modelo', 'rótulo'); KV['view.template'].run(V); assert(!V.d.camadas[0].vis && KV['view.template'].rotulo(V) === 'Mostrar Modelo', 'modelo oculto'); KV['view.template'].run(V);
      KV['perspective.grid.lockStation'].run(V); assert(KV['perspective.grid.lockStation'].ck(V) && V.d.persp.est, 'ponto de estação bloqueado');
      localStorage.removeItem('studio-vetor-grades'); r = KV['ui.savePerspectivePreset'].run(V); await ok(V); await r; assert(predefsGrade().length === 1 && predefsGrade()[0].G.est, 'grade salva');
      V.d.persp = null; KV['ui.perspectivePresetsDialog'].run(V); (await waitFor(() => V.host.querySelector('.es-lista-predef [role="option"]'), 2000, 'grade na lista')).click(); await ok(V); assert(V.d.persp?.est, 'grade aplicada');
      V.casca.mostrarPainel('colorWheel', false); assert(await waitFor(() => V.host.querySelector('canvas.es-roda'), 3000, 'Roda de cores'), 'painel');
      // Página
      const PC = await import('../studio/pagina/comandos.js'); PC.gravarPredefsPdf([{ nome: 'Gráfica do autoteste', ppi: '150', sang: true, marcas: true, esp: false }]);
      wm.open('studio'); const w3 = await waitFor(() => !antesDela.has(focusedWin()) && ![w, w2].includes(focusedWin()) && focusedWin()?.querySelector('[aria-label="Novo Página"]') && focusedWin(), 6000, 'janela da Página');
      w3.querySelector('[aria-label="Novo Página"]').click(); const B = (await waitFor(() => w3.querySelector('.studio').excEditor, 6000, 'editor da Página')).A; await waitFor(() => B.s?.vista.pronta, 4000, 'página');
      PC.COMANDOS['file.export'].run(B); const sp = await waitFor(() => B.host.querySelector('.es-dlg select[aria-label="Predefinição de PDF"]'), 3000, 'campo Predefinição de PDF'); sp.value = '0'; sp.dispatchEvent(new Event('change'));
      assert(B.host.querySelector('.es-dlg select[aria-label="Imagens: reduzir para"]').value === '150', 'a predefinição preencheu os campos'); [...B.host.querySelectorAll('.es-dlg button')].find((x) => x.textContent === 'Cancelar').click();
      return 'guias movidas e limpas, fonte trocada, marcador de 4 cm, halo vermelho, modo e anotação no .psd; 3 cores → 2, fiapo, modelo, grade salva e aplicada, Roda de cores; PDF a 150 ppi pela predefinição';
    } finally {
      KS.forEach((k, i) => (guardado[i] == null ? localStorage.removeItem(k) : localStorage.setItem(k, guardado[i])));
      for (const x of [...document.querySelectorAll('#windows .win')].filter((x) => !antesDela.has(x))) {
        x.querySelector('.win-ctl .c')?.click();
        for (let k = 0; k < 20 && document.body.contains(x); k++) { const b = [...document.querySelectorAll('button')].find((y) => y.textContent.trim() === 'Fechar sem salvar'); if (b) b.click(); await sleep(100); }
      }
    }
  });

  await step('Estúdio › terceira leva: variáveis e conjuntos de dados, alinhar e mesclar, panorama, HDR, árvore, recursos, registro e teclas presas (Foto); mistura sólida, objetos no caminho, coluna, meio-tom, edição global e comprovação (Vetor); espaçador e preferências (Página)', async () => {
    const antesDela = new Set(document.querySelectorAll('#windows .win')), KS = ['studio-foto-registro', 'studio-pagina-exibicao', 'studio-pagina-composicao'], guardado = KS.map((k) => localStorage.getItem(k));
    try {
      const wm = await import('../windows/wm.js'); wm.open('studio');
      const w = await waitFor(() => !antesDela.has(focusedWin()) && focusedWin()?.querySelector('[aria-label="Novo Foto"]') && focusedWin(), 6000, 'janela nova do Estúdio');
      w.querySelector('[aria-label="Novo Foto"]').click();
      const { A } = await waitFor(() => w.querySelector('.studio').excEditor, 6000, 'editor da Foto');
      const D = await import('../studio/foto/doc.js'), { COMANDOS: K } = await import('../studio/foto/comandos.js'), { dePixels, Plano } = await import('../studio/foto/plano.js'), { redesenhar } = await import('../studio/foto/texto.js'), F = await import('../studio/foto/foto.js');
      const ok = async (B = A) => (await waitFor(() => B.host.querySelector('.es-dlg .btn.primary'), 3000, 'diálogo')).click();
      const home = await invoke('vault_path').then((p) => p.replace(/\/Documents\/ExcaliburVault$/, '')), docs = `${home}/Documents`;
      // cena com detalhe em várias escalas
      const cena = F.tela(320, 200), cg = cena.getContext('2d'); let sd = 9; const rn = () => ((sd = (sd * 1664525 + 1013904223) >>> 0) / 4294967296);
      const gr = cg.createLinearGradient(0, 0, 320, 200); gr.addColorStop(0, '#2a5d8f'); gr.addColorStop(1, '#e8c07a'); cg.fillStyle = gr; cg.fillRect(0, 0, 320, 200);
      for (let i = 0; i < 90; i++) { cg.fillStyle = `hsl(${Math.floor(rn() * 360)},60%,${30 + Math.floor(rn() * 40)}%)`; cg.beginPath(); cg.arc(rn() * 320, rn() * 200, 3 + rn() * 18, 0, 7); cg.fill(); }
      const corte = (x, w0, k = 1, soma = 0) => { const c = F.tela(w0, 200), g = c.getContext('2d'); g.drawImage(cena, -x, 0); if (k !== 1 || soma) { const d = g.getImageData(0, 0, w0, 200); for (let i = 0; i < d.data.length; i += 4) for (let z = 0; z < 3; z++) d.data[i + z] = d.data[i + z] * k + soma; g.putImageData(d, 0, 0); } return c; };
      const grava = async (nome, c) => { const p = `${docs}/${nome}`; await F.gravarBytes(p, await F.bytesDe(c, 'image/png')); return p; };
      const pa = await grava('pano-1.png', corte(0, 200)), pb = await grava('pano-2.png', corte(120, 200));
      await K['file.automate.photomerge'].run(A, { paths: [pb, pa] }); assert(A.d.w >= 318 && A.d.w <= 322 && A.d.h === 200 && A.d.camadas.length === 2 && A.d.camadas.every((c) => c.mask), `panorama ${A.d.w}×${A.d.h}`);
      const hx = [await grava('hdr-escura.png', corte(0, 320, 0.45)), await grava('hdr-clara.png', corte(0, 320, 1.2, 90))]; await K['file.automate.mergeToHdrPro'].run(A, { paths: hx }); assert(A.d.w === 320 && A.d.nome.includes('HDR'), 'HDR');
      // alinhar e empilhar
      A.abrirDoc(D.novoDoc({ w: 320, h: 200 })); await waitFor(() => A.s.vista.pronta, 4000, 'imagem na tela'); const base = cg.getImageData(0, 0, 320, 200).data;
      const c1 = D.camada({ nome: 'Ref', px: dePixels(320, 200, base) }), c2 = D.camada({ nome: 'Deslocada', px: new Plano(4) }); c2.px.gravar(7, 4, 320, 200, base); A.d.camadas = [c1, c2]; A.d.ativas = [c1.id, c2.id]; A.mudou();
      let r = K['edit.autoAlignLayers'].run(A); await ok(); await r; assert(c2.x === -7 && c2.y === -4, `alinhou ${c2.x},${c2.y}`);
      r = K['edit.autoBlendLayers'].run(A); const sm = await waitFor(() => A.host.querySelector('.es-dlg select[aria-label="Método de mesclagem"]'), 2000, 'método'); sm.value = 'pilha'; sm.dispatchEvent(new Event('change')); await ok(); await r; assert(c1.mask && c2.mask, 'máscaras de foco');
      // árvore, malha, idioma
      await K['filter.render.tree'].run(A, { v: { tipo: 'folhosa', alt: 80, x: 50, ramos: 5, folhas: 60, folha: '#3f7d2c', tronco: '#5a3d26', semente: 2 } }); assert(A.c.nome === 'Árvore' && A.c.px.limites()?.h > 100, 'árvore');
      K['view.show.mesh'].run(A); assert(!K['view.show.mesh'].ck(A), 'malha oculta'); K['view.show.mesh'].run(A); K['view.show.editPins'].run(A); K['view.show.editPins'].run(A); assert(K['type.languageOptions.defaultFeatures'].ck(A), 'recursos padrão');
      // teclas modificadoras presas: um botão de teste dentro do palco recebe o Shift
      A.casca.mostrarPainel('modifierKeys', false); const tq = await waitFor(() => [...A.host.querySelectorAll('.es-tecla-mod')].find((b) => b.textContent.includes('Shift')), 3000, 'botão Shift'); tq.click(); assert(A.modsFixos.shift, 'Shift preso');
      const bt = document.createElement('button'); A.casca.palco.append(bt); const vis = []; bt.addEventListener('pointerdown', (e) => vis.push(e.shiftKey)); bt.addEventListener('pointermove', (e) => vis.push(e.shiftKey)); bt.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); bt.dispatchEvent(new PointerEvent('pointermove', { bubbles: true })); bt.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); bt.remove(); tq.click();
      assert(vis.length === 2 && vis.every(Boolean) && !A.modsFixos.shift, `teclas presas: ${vis}`);
      // registro do histórico nos metadados
      localStorage.setItem('studio-foto-registro', JSON.stringify({ on: true, onde: 'meta', nivel: 'detalhado', arq: '' })); A.registrar('Passo do autoteste'); assert(A.d.registroHist?.some((l) => l.includes('Passo do autoteste')), 'registro do histórico');
      // variáveis, .csv, conjuntos e exportação
      const t = D.camada({ tipo: 'texto', nome: 'Nome', px: new Plano(4), txt: { ...A.op.type, t: 'Fulano', tam: 30, cor: '#000000', x: 10, y: 60 } }); redesenhar(t); D.inserir(A.d, t); A.d.ativas = [t.id]; A.mudou();
      r = K['image.variables.define'].run(A); const cx = await waitFor(() => A.host.querySelectorAll('.es-dlg input[type=checkbox]').length >= 2 && [...A.host.querySelectorAll('.es-dlg input[type=checkbox]')], 2000, 'caixas'); cx[0].click(); cx[1].click(); await ok(); await r; assert(t.vars?.txt === 'Nome' && t.vars?.vis, 'variáveis');
      const csv = `${docs}/dados.csv`; await F.gravarBytes(csv, new TextEncoder().encode(`Nome;${t.vars.vis}\nAna;sim\n"Beto; o segundo";não\n`)); await K['file.import.variableDataSets'].run(A, { path: csv }); assert(A.d.conjuntos?.length === 2, 'conjuntos importados');
      r = K['image.applyDataSet'].run(A); const sc = await waitFor(() => A.host.querySelector('.es-dlg select[aria-label="Conjunto"]'), 2000, 'conjunto'); sc.value = '1'; sc.dispatchEvent(new Event('change')); await ok(); await r; assert(t.txt.t === 'Beto; o segundo' && !t.vis, `aplicado: ${t.txt.t}/${t.vis}`);
      await invoke('fs_mkdir', { parent: docs, name: 'conjuntos' }).catch(() => {}); await K['file.export.dataSetsAsFiles'].run(A, { pasta: `${docs}/conjuntos`, f: 'png' }); const ex = await F.lerBytes(`${docs}/conjuntos/${A.d.nome.replace(/\.\w+$/, '')}_Conjunto de dados 2.png`).catch(() => null); assert(ex?.length > 100 && t.txt.t === 'Beto; o segundo', 'conjunto exportado e estado de volta');
      // recursos de imagem ao salvar
      const lg = D.camada({ nome: '50% logo.png', px: D.cheio(320, 200, '#cc3300') }); D.inserir(A.d, lg); A.mudou(); const psd = `${docs}/recursos.psd`; A.s.path = psd; assert(await A.salvar(), 'salvar'); await K['file.generate.imageAssets'].run(A);
      const lb = await F.lerBytes(`${docs}/recursos-recursos/logo.png`), li = await F.imagemDe(lb, 'image/png'); assert(li.width === 160 && li.height === 100, `recurso ${li.width}×${li.height}`);
      assert(K['layer.smartObjects.revealInFinder'].on(A) === false, 'Mostrar no Finder só para vinculados');
      // Vetor
      wm.open('studio'); const w2 = await waitFor(() => !antesDela.has(focusedWin()) && focusedWin() !== w && focusedWin()?.querySelector('.office-home') && focusedWin(), 6000, 'janela do Vetor');
      (await waitFor(() => w2.querySelector('.office-tile[aria-label="Novo Vetor"]'), 6000, 'cartão Vetor')).click();
      const V = (await waitFor(() => w2.querySelector('.studio').excEditor, 6000, 'editor do Vetor')).A; await waitFor(() => V.s?.vista.pronta, 4000, 'prancheta');
      const VD = await import('../studio/vetor/doc.js'), C = await import('../studio/caminho.js'), { COMANDOS: KV } = await import('../studio/vetor/comandos.js'), { EF } = await import('../studio/vetor/efeitos.js'), { comprovar } = await import('../studio/vetor/paineis2.js'), PE = await import('../studio/vetor/perspectiva.js');
      const ob = (s, fill, st) => VD.obj({ ...VD.AP, tipo: 'cam', fill, stroke: st || null, sw: 1, subs: s }), cen = (o) => { const b = VD.caixa(o); return [b.x + b.w / 2, b.y + b.h / 2]; }, perto = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.6;
      const mix = VD.obj({ tipo: 'grupo', filhos: [ob(C.retangulo(0, 0, 60, 60), '#00ffff'), ob(C.retangulo(30, 0, 60, 60), '#ff00ff')] }); assert(EF['pf:HardMix'].vis(mix, {}).some((o) => o.fill === '#0000ff'), 'mistura sólida: ciano + magenta = azul');
      const cam = ob([{ f: false, p: [C.pt(100, 300), C.pt(400, 300)] }], null, '#888'), os = [0, 1, 2].map((i) => ob(C.retangulo(10 + i * 30, 500, 20, 20), '#e0007a')); V.d.camadas[0].filhos.push(cam, ...os); V.d.sel = [cam.id, ...os.map((o) => o.id)]; V.mudouSel();
      r = KV['object.objectsOnPath.attach'].run(V); await ok(V); await r; const oc = V.d.camadas[0].filhos.find((o) => o.oc); assert(oc && perto(cen(oc.filhos[1]), [100, 300]) && perto(cen(oc.filhos[3]), [400, 300]) && perto(cen(oc.filhos[2]), [250, 300]), 'objetos no caminho');
      KV['object.objectsOnPath.expand'].run(V); assert(!oc.oc, 'expandido');
      const a = ob(C.elipse(50, 600, 20, 20), '#00a0e0'), b = ob(C.elipse(150, 600, 20, 20), '#f0e000'), esp = ob([{ f: false, p: [C.pt(60, 700), C.pt(260, 760)] }], null, '#999'); V.d.camadas[0].filhos.push(a, b); V.d.sel = [a.id, b.id]; V.mudouSel(); KV['object.blend.make'].run(V);
      const ms = V.d.camadas[0].filhos.find((o) => o.mist != null); V.d.camadas[0].filhos.push(esp); V.d.sel = [ms.id, esp.id]; V.mudouSel(); KV['object.blend.replaceSpine'].run(V); assert(perto(cen(ms.filhos[0]), [60, 700]) && perto(cen(ms.filhos.at(-1)), [260, 760]), 'coluna substituída');
      KV['object.blend.reverseSpine'].run(V); assert(perto(cen(ms.filhos[0]), [260, 760]), 'coluna invertida');
      const pr = ob(C.retangulo(300, 500, 80, 80), '#000000'); V.d.camadas[0].filhos.push(pr); V.d.sel = [pr.id]; V.mudouSel(); r = KV['object.vectorHalftone'].run(V); await ok(V); await r; const mt = V.d.camadas[0].filhos.find((o) => o.nome === 'Meio-tom'); assert(mt?.subs.length > 20, `meio-tom ${mt?.subs.length}`);
      const iguais = [0, 1, 2].map((i) => ob(C.retangulo(500 + i * 10, 100 + i * 40, 30, 20), '#123456')), dif = ob(C.retangulo(500, 300, 31, 20), '#123456'); V.d.camadas[0].filhos.push(...iguais, dif); V.d.sel = [iguais[1].id]; V.mudouSel(); KV['select.globalEdit'].run(V); assert(V.d.sel.length === 3 && !V.d.sel.includes(dif.id), `edição global ${V.d.sel.length}`);
      const t1 = VD.obj({ ...VD.TXT, tipo: 'texto', t: 'um', m: [1, 0, 0, 1, 20, 20], larg: 80, alt: 30 }), t2 = VD.obj({ ...VD.TXT, tipo: 'texto', t: '', m: [1, 0, 0, 1, 20, 80], larg: 80, alt: 30 }); t1.prox = t2.id; t2.ant = t1.id; V.d.camadas[0].filhos.push(t1, t2); V.d.sel = [t2.id]; V.mudouSel(); KV['select.same.linkBlockSeries'].run(V); assert(V.d.sel.length === 2, 'série de blocos');
      const fino = ob(C.retangulo(10, 10, 40, 40), null, '#000'); fino.sw = 0.1; V.d.camadas[0].filhos.push(fino); V.mudou(); assert(comprovar(V).some(([o, k]) => o === fino && k === 'Traçado fino'), 'comprovação');
      V.d.persp = PE.padrao(V.d.pr[0]); KV['perspective.grid.rulers'].run(V); assert(V.d.persp.reg && PE.reguas(V.d.persp).length > 20, 'réguas da perspectiva');
      // Página
      wm.open('studio'); const w3 = await waitFor(() => !antesDela.has(focusedWin()) && ![w, w2].includes(focusedWin()) && focusedWin()?.querySelector('[aria-label="Novo Página"]') && focusedWin(), 6000, 'janela da Página');
      w3.querySelector('[aria-label="Novo Página"]').click(); const B = (await waitFor(() => w3.querySelector('.studio').excEditor, 6000, 'editor da Página')).A; await waitFor(() => B.s?.vista.pronta, 4000, 'página');
      const PC = await import('../studio/pagina/comandos.js'); PC.COMANDOS['view.screenMode'].run(B, { m: 'espacador' }); assert(B.ver.modo === 'espacador' && PC.COMANDOS['view.screenMode'].ck(B, { m: 'espacador' }), 'modo espaçador');
      r = PC.COMANDOS['edit.preferences'].run(B, { page: 'exibicao' }); const de = await waitFor(() => B.host.querySelector('.es-dlg select[aria-label="Visualização padrão"]'), 2000, 'visualização padrão'); de.value = 'rapida'; de.dispatchEvent(new Event('change')); await ok(B); await r; assert(PC.dispPadrao() === 'rapida' && B.ver.disp === 'rapida', 'desempenho de exibição');
      r = PC.COMANDOS['edit.preferences'].run(B, { page: 'composicao' }); await ok(B); await r; assert(PC.composicao().fontesSub, 'composição');
      return 'panorama 320×200 com costura, HDR, alinhou (−7, −4), foco, árvore, Shift preso, registro, 2 conjuntos do .csv e exportação, recurso 50%; mistura sólida, objetos no caminho, coluna, meio-tom, edição global, blocos, comprovação, réguas; espaçador e preferências';
    } finally {
      KS.forEach((k, i) => (guardado[i] == null ? localStorage.removeItem(k) : localStorage.setItem(k, guardado[i])));
      for (const x of [...document.querySelectorAll('#windows .win')].filter((x) => !antesDela.has(x))) {
        x.querySelector('.win-ctl .c')?.click();
        for (let k = 0; k < 20 && document.body.contains(x); k++) { const b = [...document.querySelectorAll('button')].find((y) => y.textContent.trim() === 'Fechar sem salvar'); if (b) b.click(); await sleep(100); }
      }
    }
  });

  await step('Estúdio › quarta leva: empacotar, pincel guardado, gerenciador de predefinições, padrões RAW, prévia de fontes, guias de prancheta e prévia do pincel (Foto); empacotar, PDF com predefinição e sangria, vetorização, escala do texto, widget de canto, anotador, ajuste ao pixel e painel Mesclar (Vetor); editor de matérias e área de transferência (Página)', async () => {
    const antesDela = new Set(document.querySelectorAll('#windows .win')), KS = ['studio-foto-pinceis', 'studio-foto-rawPadrao', 'studio-previa-fonte', 'studio-vetor-pixelSnap', 'studio-vetor-pdfPre', 'studio-pagina-editor', 'studio-pagina-transferencia'], guardado = KS.map((k) => localStorage.getItem(k));
    try {
      const wm = await import('../windows/wm.js'); wm.open('studio');
      const w = await waitFor(() => !antesDela.has(focusedWin()) && focusedWin()?.querySelector('[aria-label="Novo Foto"]') && focusedWin(), 6000, 'janela nova do Estúdio');
      w.querySelector('[aria-label="Novo Foto"]').click();
      const { A } = await waitFor(() => w.querySelector('.studio').excEditor, 6000, 'editor da Foto');
      const D = await import('../studio/foto/doc.js'), { COMANDOS: K } = await import('../studio/foto/comandos.js'), F = await import('../studio/foto/foto.js'), { padraoFiltro } = await import('../studio/foto/filtros.js');
      const home = await invoke('vault_path').then((p) => p.replace(/\/Documents\/ExcaliburVault$/, '')), docs = `${home}/Documents`, txt = async (p) => new TextDecoder().decode(await F.lerBytes(p));
      if (!A.s) { K['file.new'].run(A); await (await waitFor(() => A.host.querySelector('.es-dlg .btn.primary'), 3000, 'novo')).click(); } await waitFor(() => A.s, 3000, 'documento');
      // texto com fonte, para o relatório do pacote
      const t = D.camada({ nome: 'Título', txt: { ...A.op.type, t: 'Olá', fonte: 'Georgia', tam: 40 } }); D.inserir(A.d, t); A.mudou();
      const P = await K['file.package'].run(A, { pasta: docs }); assert(P, 'pacote gravado'); const rel = await txt(`${P}/Relatório.txt`); assert(rel.includes('- Georgia'), 'relatório lista a fonte'); assert((await F.lerBytes(`${P}/${A.d.nome.replace(/\.\w+$/, '')}.psd`)).length > 100, '.psd no pacote');
      A.casca.usar('brush'); A.op.brush.r = 21; await K['edit.defineBrushPreset'].run(A, { nome: 'Teste 42' }); assert(JSON.parse(localStorage.getItem('studio-foto-pinceis')).some((x) => x.n === 'Teste 42' && x.r === 21), 'pincel guardado');
      A.casca.mostrarPainel('brushes', false); await waitFor(() => [...A.host.querySelectorAll('.es-lista .nm')].some((x) => x.textContent === 'Teste 42'), 2000, 'pincel no painel');
      const g = K['edit.presets.presetManager'].run(A); const ex = await waitFor(() => [...A.host.querySelectorAll('.es-dlg .btn')].find((x) => x.textContent === 'Excluir'), 2000, 'gerenciador'); ex.click(); assert(!JSON.parse(localStorage.getItem('studio-foto-pinceis')).some((x) => x.n === 'Teste 42'), 'gerenciador excluiu'); g.fechar();
      localStorage.setItem('studio-foto-rawPadrao', JSON.stringify({ ex: 1.5 })); assert(padraoFiltro('cameraRaw').ex === 1.5 && padraoFiltro('blur.gaussianBlur') && !('ex' in padraoFiltro('blur.gaussianBlur')), 'padrões RAW na Revelação RAW');
      K['type.fontPreviewSize.large'].run(A); assert(K['type.fontPreviewSize.large'].ck(A) && !K['type.fontPreviewSize.small'].ck(A), 'tamanho da prévia de fontes'); A.casca.usar('type');
      const fb = await waitFor(() => A.host.querySelector('.es-fonte-btn'), 2000, 'seletor de fonte'); fb.click(); const op = await waitFor(() => document.querySelector('.es-fonte-op .amostra'), 2000, 'prévia das fontes'); assert(op.style.fontSize === '18px', 'prévia no tamanho Grande'); document.querySelector('.es-fonte-busca').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      const pb = (await import('../studio/foto/prancheta.js')).nova(A, { x: 0, y: 0, w: 400, h: 300 }); void pb; const lg = K['view.newGuideLayout'].run(A); const al = await waitFor(() => A.host.querySelector('.es-dlg select[aria-label="Aplicar a"]'), 2000, 'Aplicar a'); al.value = 'todas'; al.dispatchEvent(new Event('change')); await (await waitFor(() => A.host.querySelector('.es-dlg .btn.primary'), 2000, 'ok')).click(); await lg;
      const pbs = D.pranchetas(A.d); assert(pbs.length && pbs.every((c) => c.pb.guias?.length >= 2), 'guias nas pranchetas'); assert(K['view.show.artboardGuides'].ck(A), 'guias da prancheta visíveis');
      A.d.ativas = [pbs[0].id]; K['view.clearSelectedArtboardGuides'].run(A); assert(!D.pranchetas(A.d)[0].pb.guias.length, 'limpou as guias da prancheta'); K['view.show.artboardGuides'].run(A); assert(!K['view.show.artboardGuides'].ck(A), 'ocultou');
      A.casca.usar('brush'); K['view.show.brushPreview'].run(A); assert(K['view.show.brushPreview'].ck(A), 'prévia do pincel');
      // Vetor
      wm.open('studio'); const w2 = await waitFor(() => !antesDela.has(focusedWin()) && focusedWin() !== w && focusedWin()?.querySelector('.office-home') && focusedWin(), 6000, 'janela do Vetor');
      (await waitFor(() => w2.querySelector('.office-tile[aria-label="Novo Vetor"]'), 6000, 'cartão Vetor')).click();
      const V = (await waitFor(() => w2.querySelector('.studio').excEditor, 6000, 'editor do Vetor')).A; await waitFor(() => V.s?.vista.pronta, 4000, 'prancheta');
      const VD = await import('../studio/vetor/doc.js'), C = await import('../studio/caminho.js'), { COMANDOS: KV } = await import('../studio/vetor/comandos.js'), CA = await import('../studio/vetor/canto.js');
      const ret = VD.obj({ ...VD.AP, tipo: 'cam', fill: '#ff8800', stroke: '#000000', sw: 1, subs: C.retangulo(100, 100, 200, 120) }), tx = VD.obj({ ...VD.TXT, tipo: 'texto', t: 'Escala', fonte: 'Georgia', tam: 10, m: [2, 0, 0, 2, 50, 400] }); V.d.camadas[0].filhos.push(ret, tx); V.mudou();
      const PV = await KV['ui.packageDialog'].run(V, { pasta: docs }); assert(PV, 'pacote do Vetor'); assert((await txt(`${PV}/${V.d.nome.replace(/\.\w+$/, '')}.svg`)).includes('<svg'), '.svg no pacote'); assert((await txt(`${PV}/Relatório.txt`)).includes('- Georgia'), 'relatório do Vetor');
      const a0 = V.d.pr[V.d.pa], pdfP = `${docs}/sangria.pdf`; assert(await KV['file.export.pdf'].run(V, { v: { pr: 'ativa', s: 8.5 }, path: pdfP }) === pdfP, 'PDF gravado'); const pdf = new TextDecoder('latin1').decode(await (await import('../studio/vetor/io.js')).paraPdf(V.d, { pranchetas: [a0], sangria: 8.5 })); assert(new RegExp(`MediaBox\\s*\\[\\s*0\\s+0\\s+${a0.w + 17}(\\.0+)?\\s+${a0.h + 17}`).test(pdf), 'PDF com sangria de 8,5 pt');
      const gp = KV['ui.pdfPresetsDialog'].run(V); assert((await waitFor(() => V.host.querySelectorAll('.es-gerente .nm').length >= 3 && V.host.querySelectorAll('.es-gerente .nm'), 2000, 'predefinições de PDF'))[1].textContent.includes('sangria'), 'predefinição de gráfica'); gp.fechar();
      const gr = KV['ui.tracingPresetsDialog'].run(V); (await waitFor(() => V.host.querySelectorAll('.es-gerente .es-li')[7], 2000, 'vetorização')).click(); [...V.host.querySelectorAll('.es-dlg .btn')].find((x) => x.textContent === 'Usar').click(); assert(V.rasV.m === 'p' && V.rasV.n === 2, 'predefinição de vetorização'); gr.fechar();
      V.d.sel = [tx.id]; V.mudouSel(); assert(KV['type.scaleTextAttributes'].on(V), 'texto com escala'); KV['type.scaleTextAttributes'].run(V); const tx2 = VD.achar(V.d, tx.id).o; assert(tx2.tam === 20 && Math.abs(tx2.m[0] - 1) < 1e-9, 'escala no corpo');
      V.d.sel = [ret.id]; V.mudouSel(); V.casca.usar('directSelection'); const z = CA.cantosRetos(ret.subs)[0], dz = 14 / V.v.z, e = { shiftKey: false, altKey: false, metaKey: false }; V.F.down({ x: z.x + z.bis[0] * dz, y: z.y + z.bis[1] * dz, e }); V.F.move({ x: z.x + z.bis[0] * 25, y: z.y + z.bis[1] * 25, e }); V.F.up({ x: z.x + z.bis[0] * 25, y: z.y + z.bis[1] * 25, e });
      assert(CA.cantosRetos(VD.achar(V.d, ret.id).o.subs).length === 0, 'widget de canto arredondou'); KV['edit.undo'].run(V); assert(CA.cantosRetos(VD.achar(V.d, ret.id).o.subs).length === 4, 'desfazer volta os cantos');
      KV['view.cornerWidget'].run(V); assert(KV['view.cornerWidget'].rotulo(V) === 'Mostrar Widget de Canto', 'ocultou o widget'); KV['view.cornerWidget'].run(V);
      KV['view.gradientAnnotator'].run(V); assert(V.ver.anotador === false && KV['view.gradientAnnotator'].rotulo(V).startsWith('Mostrar'), 'anotador'); KV['view.gradientAnnotator'].run(V);
      let r = KV['view.snapToPixel.options'].run(V); const cb = await waitFor(() => V.host.querySelectorAll('.es-dlg input[type=checkbox]')[1], 2000, 'opções de pixel'); cb.click(); await (await waitFor(() => V.host.querySelector('.es-dlg .btn.primary'), 2000, 'ok')).click(); await r; assert(JSON.parse(localStorage.getItem('studio-vetor-pixelSnap')).mover === false, 'ajuste ao pixel');
      const b1 = VD.obj({ ...VD.AP, tipo: 'cam', fill: '#ff0000', subs: C.retangulo(400, 100, 30, 30) }), b2 = VD.obj({ ...VD.AP, tipo: 'cam', fill: '#0000ff', subs: C.retangulo(600, 200, 30, 30) }); V.d.camadas[0].filhos.push(b1, b2); V.d.sel = [b1.id, b2.id]; V.mudou(); V.casca.usar('selection'); V.casca.mostrarPainel('blend', false);
      (await waitFor(() => [...V.host.querySelectorAll('.es-pe.es-quebra .btn')].find((x) => x.textContent === 'Criar' && !x.disabled), 2000, 'painel Mesclar')).click(); await waitFor(() => VD.selecionados(V.d).some((o) => o.mist != null), 2000, 'mistura criada');
      // Página
      wm.open('studio'); const w3 = await waitFor(() => !antesDela.has(focusedWin()) && ![w, w2].includes(focusedWin()) && focusedWin()?.querySelector('[aria-label="Novo Página"]') && focusedWin(), 6000, 'janela da Página');
      w3.querySelector('[aria-label="Novo Página"]').click(); const B = (await waitFor(() => w3.querySelector('.studio').excEditor, 6000, 'editor da Página')).A; await waitFor(() => B.s?.vista.pronta, 4000, 'página');
      const PC = await import('../studio/pagina/comandos.js'); r = PC.COMANDOS['edit.preferences'].run(B, { page: 'editor' }); const tm = await waitFor(() => B.host.querySelector('.es-dlg select[aria-label="Tema"]'), 2000, 'tema'); tm.value = 'escuro'; tm.dispatchEvent(new Event('change')); await (await waitFor(() => B.host.querySelector('.es-dlg .btn.primary'), 2000, 'ok')).click(); await r; assert(PC.prefsEditor().tema === 'escuro' && PC.estiloEditor().includes('#1e1e1e'), 'tema do editor');
      r = PC.COMANDOS['edit.preferences'].run(B, { page: 'transferencia' }); const fm = await waitFor(() => B.host.querySelector('.es-dlg select'), 2000, 'transferência'); fm.value = 'false'; fm.dispatchEvent(new Event('change')); await (await waitFor(() => B.host.querySelector('.es-dlg .btn.primary'), 2000, 'ok')).click(); await r; assert(PC.transferencia().formatacao === false && PC.transferencia().sistema === true, 'área de transferência');
      return 'pacote com .psd e fontes, pincel guardado e excluído, Padrões RAW, prévia Grande, guias nas pranchetas, prévia do pincel; pacote .svg, PDF com sangria, vetorização, escala no corpo, widget de canto com desfazer, anotador, ajuste ao pixel, mistura pelo painel; tema do editor e transferência';
    } finally {
      KS.forEach((k, i) => (guardado[i] == null ? localStorage.removeItem(k) : localStorage.setItem(k, guardado[i])));
      for (const x of [...document.querySelectorAll('#windows .win')].filter((x) => !antesDela.has(x))) {
        x.querySelector('.win-ctl .c')?.click();
        for (let k = 0; k < 20 && document.body.contains(x); k++) { const b = [...document.querySelectorAll('button')].find((y) => y.textContent.trim() === 'Fechar sem salvar'); if (b) b.click(); await sleep(100); }
      }
    }
  });
  await step('Estúdio › quinta leva: distorção de perspectiva, desfoque de demarcador, chama e reiluminar (Foto); painel OpenType e gráficos com projeto (Vetor); definir listas (Página)', async () => {
    const antesDela = new Set(document.querySelectorAll('#windows .win')), espera = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      const wm = await import('../windows/wm.js'); wm.open('studio');
      const w = await waitFor(() => !antesDela.has(focusedWin()) && focusedWin()?.querySelector('[aria-label="Novo Foto"]') && focusedWin(), 6000, 'janela nova do Estúdio');
      w.querySelector('[aria-label="Novo Foto"]').click();
      const { A } = await waitFor(() => w.querySelector('.studio').excEditor, 6000, 'editor da Foto');
      const { COMANDOS: K } = await import('../studio/foto/comandos.js'), { dePixels } = await import('../studio/foto/plano.js');
      if (!A.s) { K['file.new'].run(A); await (await waitFor(() => A.host.querySelector('.es-dlg .btn.primary'), 3000, 'novo')).click(); } await waitFor(() => A.s, 3000, 'documento');
      const W = 240, H = 160, px = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < W * H; i++) { const x = i % W, y = (i / W) | 0, q = ((x >> 3) + (y >> 3)) & 1; px.set([q ? 220 : 30, 120, 60, 255], i * 4); }
      A.c.px = dePixels(W, H, px, 4, 0, 0); A.mudou(); const lim = () => A.c.px.limites(), ult = () => A.s.hist.l.at(-1).nome;
      // distorção de perspectiva: o canto de cima puxado para dentro estreita a camada no alto
      const P = K['edit.perspectiveWarp'].run(A); assert(A.host.querySelector('.es-pw') && A.F.atual() === 'perspWarp', 'barra da distorção');
      const l0 = P.lay.map((p) => [...p]); P.fase('deformar'); P.alvo = [[l0[0][0] + 40, l0[0][1]], [l0[1][0] - 40, l0[1][1]], l0[2], l0[3]]; P.fim(true);
      assert(ult() === 'Distorção de perspectiva' && !A.host.querySelector('.es-pw') && A.F.atual() !== 'perspWarp', 'distorção aplicada');
      const lin = (y) => { const l = lim(), d = A.c.px.ler(l.x, y, l.w, 1); let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i] > 0; return n; }; assert(lin(lim().y + 2) < lin(lim().y + lim().h - 3), `topo mais estreito: ${lin(lim().y + 2)} × ${lin(lim().y + lim().h - 3)}`);
      // filtros pelos diálogos; Desfoque de demarcador e Chama seguem o demarcador (aqui, uma linha sobre a camada)
      const CF = await import('../studio/caminho.js'); A.d.caminhos = [...(A.d.caminhos || []), { id: 'st' + Date.now(), nome: 'Linha do autoteste', subs: CF.linha(20, 120, 220, 120) }];
      const { FILTROS } = await import('../studio/foto/filtros.js'); assert(JSON.stringify(FILTROS['render.flame'].extra(A).linhas[0][0]) === '[20,120]', 'chama usa o demarcador');
      const soma = () => { const l = lim(), d = A.c.px.ler(l.x, l.y, l.w, l.h); let s = 0; for (let i = 0; i < d.length; i += 13) s += d[i]; return s; };
      for (const [id, nome] of [['blurGallery.pathBlur', 'Desfoque de demarcador'], ['render.flame', 'Chama'], ['render.relight', 'Reiluminar']]) { const s0 = soma(), r = K['filter.' + id].run(A); await (await waitFor(() => A.host.querySelector('.es-dlg .btn.primary'), 3000, nome)).click(); await r; assert(ult() === nome && soma() !== s0, `${nome} mudou os pixels`); }
      // Vetor
      wm.open('studio'); const w2 = await waitFor(() => !antesDela.has(focusedWin()) && focusedWin() !== w && focusedWin()?.querySelector('.office-home') && focusedWin(), 6000, 'janela do Vetor');
      (await waitFor(() => w2.querySelector('.office-tile[aria-label="Novo Vetor"]'), 6000, 'cartão Vetor')).click();
      const B = (await waitFor(() => w2.querySelector('.studio').excEditor, 6000, 'editor do Vetor')).A; await waitFor(() => B.s?.vista.pronta, 4000, 'prancheta');
      const VD = await import('../studio/vetor/doc.js'), C = await import('../studio/caminho.js'), VI = await import('../studio/vetor/io.js'), G = await import('../studio/vetor/graficos.js'), { COMANDOS: KV } = await import('../studio/vetor/comandos.js');
      const t = VD.obj({ ...VD.AP, ...VD.TXT, tipo: 'texto', t: 'Office 1234', fonte: 'Georgia', tam: 30, fill: '#000000', stroke: null, m: [1, 0, 0, 1, 40, 80] }); B.inserir(t, 't'); B.d.sel = [t.id]; B.mudou(); B.mudouSel();
      B.casca.mostrarPainel('openType', false); const dl = await waitFor(() => [...B.host.querySelectorAll('.es-ot-b')].find((x) => x.title === 'Ligaduras discricionárias'), 3000, 'painel OpenType'); dl.click();
      const nu = await waitFor(() => B.host.querySelector('select[aria-label="Numerais"]'), 2000, 'numerais'); nu.value = 'tabularOldstyle'; nu.dispatchEvent(new Event('change'));
      const t2 = [...VD.todos(B.d.camadas)].find((o) => o.id === t.id); assert(t2.ot?.dlig === 1 && t2.ot.tnum === 1 && t2.ot.onum === 1, `recursos: ${JSON.stringify(t2.ot)}`);
      await waitFor(() => VD.css(t2).includes('excot-'), 4000, 'variante da fonte com os recursos'); const sv = VI.paraSvg(B.d); assert(/font-feature-settings:[^"]*dlig/.test(sv), 'recursos no .svg');
      const t3 = [...VD.todos(VI.deSvg(sv).camadas)].find((o) => o.tipo === 'texto'); assert(t3?.ot?.dlig === 1, 'recursos voltam ao reabrir');
      const q = VD.obj({ ...VD.AP, tipo: 'cam', subs: C.retangulo(0, 0, 10, 10), fill: '#cc3300', stroke: null }); B.inserir(q, 'q'); B.d.sel = [q.id]; const pid = await KV['graph.design'].run(B, { nome: 'Tijolo' }); assert(B.d.projG?.length === 1 && pid, 'projeto guardado');
      const g = G.desenharGrafico({ t: 'coluna', dados: 'a;10\nb;30', b: { x: 300, y: 300, w: 200, h: 150 } }); B.inserir(g, 'g'); B.d.sel = [g.id]; B.mudouSel();
      await KV['graph.column'].run(B, { id: pid, modo: 'repetir', und: 10 }); const gg = [...VD.todos(B.d.camadas)].find((o) => o.graf); assert(gg.filhos.filter((o) => o.fill === '#cc3300').length === 4 && gg.graf.pc.modo === 'repetir', 'colunas com o projeto repetido');
      const re = [...VD.todos(VI.deSvg(VI.paraSvg(B.d)).camadas)].find((o) => o.graf); assert(re?.graf.pc?.modo === 'repetir', 'projeto da coluna salvo');
      const nv = G.desenharGrafico({ t: 'linha', dados: 'a;10\nb;30', b: { x: 300, y: 500, w: 200, h: 150 } }); B.inserir(nv, 'l'); B.d.sel = [nv.id]; B.mudouSel(); assert(KV['graph.marker'].on(B) && !KV['graph.column'].on(B), 'marcador só em gráfico de linha');
      await KV['graph.marker'].run(B, { id: pid }); const gm = [...VD.todos(B.d.camadas)].filter((o) => o.graf?.t === 'linha').at(-1); assert(gm?.graf.pm && gm.filhos.filter((o) => o.fill === '#cc3300').length === 2, 'marcadores com o projeto');
      // Página
      wm.open('studio'); const w3 = await waitFor(() => !antesDela.has(focusedWin()) && ![w, w2].includes(focusedWin()) && focusedWin()?.querySelector('[aria-label="Novo Página"]') && focusedWin(), 6000, 'janela da Página');
      w3.querySelector('[aria-label="Novo Página"]').click(); const Pg = (await waitFor(() => w3.querySelector('.studio').excEditor, 6000, 'editor da Página')).A; await waitFor(() => Pg.s?.vista.pronta, 4000, 'página');
      const PC = await import('../studio/pagina/comandos.js'), PI = await import('../studio/pagina/io.js');
      const lid = await PC.COMANDOS['type.list.define'].run(Pg, { nome: 'Etapas', fmt: 'I', sep: ')' }); assert(Pg.d.listas?.[0]?.id === lid && Pg.d.listas[0].fmt === 'I', 'lista definida');
      const r = PC.COMANDOS['type.list.define'].run(Pg); const sel = await waitFor(() => Pg.host.querySelector('.es-dlg select'), 2000, 'diálogo das listas'); sel.value = lid; sel.dispatchEvent(new Event('change')); await espera(50);
      assert(Pg.host.querySelector('.es-dlg input').value === 'Etapas', 'diálogo mostra a lista escolhida'); [...Pg.host.querySelectorAll('.es-dlg .btn')].find((x) => x.textContent === 'Excluir').click(); await r; assert(!Pg.d.listas.length, 'lista excluída');
      await PC.COMANDOS['type.list.define'].run(Pg, { nome: 'Passos', fmt: 'a', pre: '(', sep: ')' }); const dj = PI.revive(JSON.parse(PI.paraJson(Pg.d))); assert(dj.listas?.[0]?.nome === 'Passos' && dj.listas[0].pre === '(', 'listas salvas no arquivo');
      return 'perspectiva com barra e desfazer, desfoque de demarcador, chama, reiluminar; OpenType na tela, no .svg e ao reabrir; colunas repetidas e marcadores com projeto, salvos; listas definidas, editadas, excluídas e salvas';
    } finally {
      for (const x of [...document.querySelectorAll('#windows .win')].filter((x) => !antesDela.has(x))) {
        x.querySelector('.win-ctl .c')?.click();
        for (let k = 0; k < 20 && document.body.contains(x); k++) { const b = [...document.querySelectorAll('button')].find((y) => y.textContent.trim() === 'Fechar sem salvar'); if (b) b.click(); await sleep(100); }
      }
    }
  });
  await step('Estúdio › sexta leva: mascarar todos os objetos (Foto); texto dinâmico e ajustar ao glifo (Vetor); captador de conteúdo, cantos dinâmicos e margens do Editor de matérias (Página)', async () => {
    const antesDela = new Set(document.querySelectorAll('#windows .win')), espera = (ms) => new Promise((r) => setTimeout(r, ms)), guardado = localStorage.getItem('studio-pagina-editorVer');
    try {
      const wm = await import('../windows/wm.js'); wm.open('studio');
      const w = await waitFor(() => !antesDela.has(focusedWin()) && focusedWin()?.querySelector('[aria-label="Novo Foto"]') && focusedWin(), 6000, 'janela nova do Estúdio');
      w.querySelector('[aria-label="Novo Foto"]').click();
      const { A } = await waitFor(() => w.querySelector('.studio').excEditor, 6000, 'editor da Foto');
      const { COMANDOS: K } = await import('../studio/foto/comandos.js'), { dePixels } = await import('../studio/foto/plano.js');
      if (!A.s) { K['file.new'].run(A); await (await waitFor(() => A.host.querySelector('.es-dlg .btn.primary'), 3000, 'novo')).click(); } await waitFor(() => A.s, 3000, 'documento');
      const W = A.d.w, H = A.d.h, px = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < W * H; i++) { const x = i % W, y = (i / W) | 0; let c = [235, 235, 230]; if (Math.hypot(x - W * 0.25, y - H * 0.5) < H * 0.18) c = [200, 40, 40]; else if (x > W * 0.6 && x < W * 0.85 && y > H * 0.3 && y < H * 0.7) c = [30, 60, 190]; px.set([...c, 255], i * 4); }
      A.c.px = dePixels(W, H, px, 4, 0, 0); A.mudou();
      const n = await K['layer.maskAllObjects'].run(A), g = A.d.camadas.find((c) => c.nome === 'Objetos'); assert(n === 2 && g?.filhos.length === 2 && A.s.hist.l.at(-1).nome === 'Mascarar todos os objetos', `objetos: ${n}`);
      const cob = g.filhos.map((q) => { const m = q.mask.ler(0, 0, W, H); let s = 0; for (let i = 0; i < m.length; i += 7) s += m[i] > 127; return (s * 7) / (W * H); }); assert(Math.abs(cob[0] - 0.1) < 0.02 && Math.abs(cob[1] - (Math.PI * 0.0324 * H) / W) < 0.02, `máscaras: ${cob}`);
      // Vetor
      wm.open('studio'); const w2 = await waitFor(() => !antesDela.has(focusedWin()) && focusedWin() !== w && focusedWin()?.querySelector('.office-home') && focusedWin(), 6000, 'janela do Vetor');
      (await waitFor(() => w2.querySelector('.office-tile[aria-label="Novo Vetor"]'), 6000, 'cartão Vetor')).click();
      const B = (await waitFor(() => w2.querySelector('.studio').excEditor, 6000, 'editor do Vetor')).A; await waitFor(() => B.s?.vista.pronta, 4000, 'prancheta');
      const VD = await import('../studio/vetor/doc.js'), VI = await import('../studio/vetor/io.js'), { COMANDOS: KV } = await import('../studio/vetor/comandos.js');
      const t = VD.obj({ ...VD.AP, ...VD.TXT, tipo: 'texto', t: 'Texto em arco', fonte: 'Georgia', tam: 30, fill: '#000000', stroke: null, m: [1, 0, 0, 1, 150, 200] }); B.inserir(t, 't'); B.d.sel = [t.id]; B.mudou(); B.mudouSel();
      KV['type.dynamicTextPreset'].run(B, { preset: 'arch' }); const t1 = [...VD.todos(B.d.camadas)].find((o) => o.id === t.id); assert(t1.din?.p === 'arch' && t1.cam?.[0]?.f === false && KV['type.dynamicText'].ck(B), 'abóbada');
      const r = KV['type.dynamicText'].run(B); const s = await waitFor(() => B.host.querySelector('.es-dlg select'), 2000, 'diálogo do texto dinâmico'); s.value = 'circle'; s.dispatchEvent(new Event('change')); await espera(80); B.host.querySelector('.es-dlg .btn.primary').click(); await r;
      assert(t1.din.p === 'circle' && t1.cam[0].f === true, 'círculo pelo diálogo'); const re = [...VD.todos(VI.deSvg(VI.paraSvg(B.d)).camadas)].find((o) => o.tipo === 'texto'); assert(re?.din?.p === 'circle', 'forma salva');
      const h = VD.obj({ ...VD.AP, ...VD.TXT, tipo: 'texto', t: 'Hxg', fonte: 'Georgia', tam: 100, fill: '#000000', stroke: null, m: [1, 0, 0, 1, 100, 500] }); B.inserir(h, 'h'); B.ver.smart = false; if (!KV['view.snapToGlyph'].ck(B)) KV['view.snapToGlyph'].run(B);
      const sn = B.fer.snap([]); assert(sn.Y.includes(500) && sn.Y.some((y) => y > 440 && y < 470) && sn.Y.some((y) => y > 505 && y < 535), `linhas do glifo: ${sn.Y.map(Math.round)}`); assert(B.fer.encaixa(300, 503, sn)[1] === 500, 'encaixa na linha de base');
      // Página
      wm.open('studio'); const w3 = await waitFor(() => !antesDela.has(focusedWin()) && ![w, w2].includes(focusedWin()) && focusedWin()?.querySelector('[aria-label="Novo Página"]') && focusedWin(), 6000, 'janela da Página');
      w3.querySelector('[aria-label="Novo Página"]').click(); const Pg = (await waitFor(() => w3.querySelector('.studio').excEditor, 6000, 'editor da Página')).A; await waitFor(() => Pg.s?.vista.pronta, 4000, 'página');
      const PC = await import('../studio/pagina/comandos.js'), PD = await import('../studio/pagina/doc.js'), PT = await import('../studio/pagina/texto.js'), C = await import('../studio/caminho.js');
      const cv = document.createElement('canvas'); cv.width = 200; cv.height = 150; const cg = cv.getContext('2d'); cg.fillStyle = '#3a7'; cg.fillRect(0, 0, 200, 150); const src = cv.toDataURL(); await Pg.imagemDe?.(src);
      const o = VD.obj({ ...VD.AP, tipo: 'cam', subs: C.retangulo(100, 100, 200, 150), fill: null, stroke: '#000000', sw: 1, im: { src, w: 200, h: 150, nome: 'teste', m: [1, 0, 0, 1, 100, 100] } }); VD.ativa(Pg.d).filhos.push(o); Pg.mudou();
      const F = Pg.T, p = (x, y) => ({ x, y, sx: 0, sy: 0, e: { shiftKey: false, altKey: false, metaKey: false } }); Pg.casca.usar('selection'); F.selection.down(p(200, 175)); F.selection.move(p(230, 185)); F.selection.up(p(230, 185));
      const o2 = [...VD.todos(Pg.d.camadas)].find((q) => q.id === o.id); assert(o2.im.m[4] === 130 && o2.subs[0].p[0].x === 100 && Pg.s.hist.l.at(-1).nome === 'Mover conteúdo', 'captador move a imagem e não o quadro');
      PC.COMANDOS['view.contentGrabber'].run(Pg); assert(!PC.COMANDOS['view.contentGrabber'].ck(Pg), 'captador desligado'); PC.COMANDOS['view.contentGrabber'].run(Pg);
      Pg.casca.usar('directSelection'); Pg.d.sel = [o2.id]; Pg.mudouSel(); const dd = 14 / Pg.v.z / Math.SQRT2; F.directSelection.down(p(100 + dd, 100 + dd)); F.directSelection.move(p(115 + dd, 115 + dd)); F.directSelection.up(p(115 + dd, 115 + dd));
      assert([...VD.todos(Pg.d.camadas)].find((q) => q.id === o.id).subs[0].p.length === 8 && Pg.s.hist.l.at(-1).nome === 'Arredondar cantos', 'cantos dinâmicos no quadro');
      localStorage.removeItem('studio-pagina-editorVer'); const q = PD.quadroDe(Pg.d, { x: 60, y: 300, w: 250, h: 300 }); Pg.d.mat[q.mt].ps = PT.deTexto('Primeiro parágrafo comprido o bastante para quebrar.\nSegundo.\nTerceiro.'); Pg.d.camadas[0].filhos.push(q); Pg.d.sel = [q.id]; Pg.mudou(); Pg.mudouSel();
      const re2 = PC.COMANDOS['edit.storyEditor'].run(Pg); const gl = await waitFor(() => Pg.host.querySelector('.es-mat-g')?.children.length === 3 && Pg.host.querySelector('.es-mat-g'), 3000, 'coluna de estilos'), rg = Pg.host.querySelector('.es-mat-r');
      const tops = [...gl.children].map((x) => parseFloat(x.style.top)); assert(tops[0] < tops[1] && tops[1] < tops[2] && rg.children.length === 3 && rg.children[0].textContent.startsWith('0'), 'estilos e régua por parágrafo');
      PC.COMANDOS['view.storyRuler'].run(Pg); assert(rg.hidden && !PC.COMANDOS['view.storyRuler'].ck(Pg), 'régua oculta'); [...Pg.host.querySelectorAll('.es-dlg .btn')].find((x) => x.textContent === 'Cancelar').click(); await re2;
      return 'dois objetos mascarados em grupo; abóbada e círculo dinâmicos, salvos; encaixe na linha de base e altura x; captador, cantos dinâmicos, coluna de estilos e régua de profundidade';
    } finally {
      if (guardado == null) localStorage.removeItem('studio-pagina-editorVer'); else localStorage.setItem('studio-pagina-editorVer', guardado);
      for (const x of [...document.querySelectorAll('#windows .win')].filter((x) => !antesDela.has(x))) {
        x.querySelector('.win-ctl .c')?.click();
        for (let k = 0; k < 20 && document.body.contains(x); k++) { const b = [...document.querySelectorAll('button')].find((y) => y.textContent.trim() === 'Fechar sem salvar'); if (b) b.click(); await sleep(100); }
      }
    }
  });
  await step('Estúdio › sétima leva: grande angular (Foto); temas de cores, interatividade SVG e variáveis (Vetor); botões, ordem de tabulação e transições no PDF (Página)', async () => {
    const antesDela = new Set(document.querySelectorAll('#windows .win')), espera = (ms) => new Promise((r) => setTimeout(r, ms)), bt = (h, t) => [...h.querySelectorAll('button')].find((x) => x.textContent === t);
    try {
      const wm = await import('../windows/wm.js'); wm.open('studio');
      const w = await waitFor(() => !antesDela.has(focusedWin()) && focusedWin()?.querySelector('[aria-label="Novo Foto"]') && focusedWin(), 6000, 'janela nova do Estúdio');
      w.querySelector('[aria-label="Novo Foto"]').click();
      const { A } = await waitFor(() => w.querySelector('.studio').excEditor, 6000, 'editor da Foto');
      const { COMANDOS: K } = await import('../studio/foto/comandos.js'), { dePixels } = await import('../studio/foto/plano.js');
      if (!A.s) { K['file.new'].run(A); await (await waitFor(() => A.host.querySelector('.es-dlg .btn.primary'), 3000, 'novo')).click(); } await waitFor(() => A.s, 3000, 'documento');
      const W = 240, H = 160, px = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < W * H; i++) { const x = i % W, y = (i / W) | 0; px.set(x % 16 < 2 || y % 16 < 2 ? [0, 0, 0, 255] : [240, 240, 240, 255], i * 4); }
      A.c.px = dePixels(W, H, px, 4, 0, 0); A.mudou(); const soma = () => { const d = A.c.px.ler(0, 0, W, H); let s = 0; for (let i = 0; i < d.length; i += 13) s += d[i]; return s; }, s0 = soma();
      const rf = K['filter.adaptiveWideAngle'].run(A); await (await waitFor(() => A.host.querySelector('.es-dlg .btn.primary'), 3000, 'grande angular')).click(); await rf;
      assert(A.s.hist.l.at(-1).nome === 'Grande angular adaptável' && soma() !== s0, 'grande angular mudou a imagem');
      // Vetor
      wm.open('studio'); const w2 = await waitFor(() => !antesDela.has(focusedWin()) && focusedWin() !== w && focusedWin()?.querySelector('.office-home') && focusedWin(), 6000, 'janela do Vetor');
      (await waitFor(() => w2.querySelector('.office-tile[aria-label="Novo Vetor"]'), 6000, 'cartão Vetor')).click();
      const B = (await waitFor(() => w2.querySelector('.studio').excEditor, 6000, 'editor do Vetor')).A; await waitFor(() => B.s?.vista.pronta, 4000, 'prancheta');
      const VD = await import('../studio/vetor/doc.js'), VI = await import('../studio/vetor/io.js'), { COMANDOS: KV } = await import('../studio/vetor/comandos.js'), C = await import('../studio/caminho.js');
      const r = VD.obj({ ...VD.AP, tipo: 'cam', subs: C.retangulo(40, 40, 80, 80), fill: '#cc3333' }), t = VD.obj({ ...VD.AP, ...VD.TXT, tipo: 'texto', t: 'Olá', fonte: 'Georgia', tam: 24, fill: '#000000', stroke: null, m: [1, 0, 0, 1, 40, 200] });
      B.inserir(r, 'r'); B.inserir(t, 't'); B.d.sel = [r.id]; B.foco = 'fill'; B.mudou(); B.mudouSel();
      const abre = async (k, rot) => { if (!KV['window.panel'].ck?.(B, { panel: k })) KV['window.panel'].run(B, { panel: k }); await espera(150); if (!B.host.querySelector(rot)) { KV['window.panel'].run(B, { panel: k }); await espera(150); } return waitFor(() => B.host.querySelector(rot), 2000, k); };
      const rg = await abre('colorThemes', 'select[aria-label="Regra de harmonia"]'); rg.value = 'triade'; rg.dispatchEvent(new Event('change')); await espera(120);
      (await waitFor(() => B.host.querySelectorAll('button[aria-label^="Aplicar #"]')[1], 2000, 'cores do tema')).click(); await espera(80); assert(r.fill === '#33cc33' || [...VD.todos(B.d.camadas)].find((o) => o.id === r.id).fill === '#33cc33', 'cor da tríade aplicada');
      const ta = await abre('svgInteractivity', 'textarea[aria-label="JavaScript"]'); ta.value = "alert('oi')"; bt(B.host, 'Adicionar').click(); await espera(80);
      const r1 = () => [...VD.todos(B.d.camadas)].find((o) => o.id === r.id); assert(r1().evt?.onclick === "alert('oi')" && VI.paraSvg(B.d).includes(`onclick="alert('oi')"`), 'evento no .svg');
      await abre('variables', 'button'); B.d.sel = [t.id]; B.mudouSel(); await espera(150); bt(B.host, 'Ligar texto').click(); await espera(100); B.d.sel = [r.id]; B.mudouSel(); await espera(150); bt(B.host, 'Ligar visibilidade').click(); await espera(100);
      bt(B.host, 'Capturar conjunto').click(); await espera(100); const t1 = () => [...VD.todos(B.d.camadas)].find((o) => o.id === t.id); t1().t = 'Tchau'; r1().vis = false; B.mudou(); B.registrar('teste'); await espera(150); bt(B.host, 'Capturar conjunto').click(); await espera(100);
      const cs = await waitFor(() => B.host.querySelector('select[aria-label="Conjunto de dados"]'), 2000, 'conjuntos'); cs.value = '0'; cs.dispatchEvent(new Event('change')); await espera(100);
      assert(B.d.vars.length === 2 && B.d.conjs.length === 2 && t1().t === 'Olá' && r1().vis === true, `conjunto aplicado: ${B.d.vars.length}/${B.d.conjs.length} ${t1().t}`);
      const re = VI.deSvg(VI.paraSvg(B.d, { nativo: true })); assert(re.vars?.length === 2 && re.conjs?.length === 2 && [...VD.todos(re.camadas)].some((o) => o.evt?.onclick), 'variáveis e eventos salvos');
      // Página
      wm.open('studio'); const w3 = await waitFor(() => !antesDela.has(focusedWin()) && ![w, w2].includes(focusedWin()) && focusedWin()?.querySelector('[aria-label="Novo Página"]') && focusedWin(), 6000, 'janela da Página');
      w3.querySelector('[aria-label="Novo Página"]').click(); const Pg = (await waitFor(() => w3.querySelector('.studio').excEditor, 6000, 'editor da Página')).A; await waitFor(() => Pg.s?.vista.pronta, 4000, 'página');
      const PC = (await import('../studio/pagina/comandos.js')).COMANDOS, PI = await import('../studio/pagina/io.js');
      while (Pg.d.pr.length < 3) PC['layout.pages.add'].run(Pg, {});
      const p0 = Pg.d.pr[0], q = (x) => VD.obj({ ...VD.AP, tipo: 'cam', subs: C.retangulo(x, p0.y + 60, 100, 40) }), a = q(p0.x + 40), b = q(p0.x + 200); Pg.inserir(a, 'a'); Pg.inserir(b, 'b');
      Pg.d.sel = [a.id]; PC['object.interactive.button'].run(Pg); Pg.d.sel = [b.id]; PC['object.interactive.button'].run(Pg); assert(PC['object.interactive.button'].ck(Pg) && PI.botoes(Pg.d).length === 2, 'dois botões');
      a.botao = { ...a.botao, acao: 'url', alvo: 'https://example.com' }; b.botao = { ...b.botao, acao: 'pagina', alvo: Pg.d.pr[2].id };
      const ro = PC['object.interactive.tabOrder'].run(Pg); await waitFor(() => Pg.tabOrdem, 2000, 'ordem de tabulação'); Pg.tabOrdem.mv(1); Pg.tabOrdem.ok(); await ro; assert(PI.botoes(Pg.d)[0].id === b.id, 'ordem trocada');
      if (!PC['window.panel.transitions'].ck?.(Pg)) PC['window.panel.transitions'].run(Pg); const ts = await waitFor(() => Pg.host.querySelector('select[aria-label="Transição"]'), 2000, 'painel de transições'); ts.value = 'Dissolve'; ts.dispatchEvent(new Event('change')); await espera(100); bt(Pg.host, 'Aplicar a todas as páginas').click();
      assert(Pg.d.pr.every((p) => p.trans?.s === 'Dissolve'), 'transição em todas as páginas');
      const txt = new TextDecoder('latin1').decode(await PI.paraPdf(Pg.d)); assert((txt.match(/\/Subtype\/Link/g) || []).length === 2 && txt.includes('/URI(https://example.com)') && /\/Dest\[\d+ 0 R\/Fit\]/.test(txt) && (txt.match(/\/Trans<<\/Type\/Trans\/S\/Dissolve/g) || []).length === 3, 'botões e transições no PDF');
      const d2 = PI.revive(JSON.parse(PI.paraJson(Pg.d))); assert(PI.botoes(d2).length === 2 && d2.pr.every((p) => p.trans?.s === 'Dissolve') && PI.botoes(d2).some((o) => d2.pr.some((p) => p.id === o.botao.alvo)), 'botões e transições salvos');
      return 'grande angular; tríade aplicada, evento no .svg, dois conjuntos de dados trocados e salvos; dois botões, ordem de tabulação e transições no PDF e no arquivo';
    } finally {
      for (const x of [...document.querySelectorAll('#windows .win')].filter((x) => !antesDela.has(x))) {
        x.querySelector('.win-ctl .c')?.click();
        for (let k = 0; k < 20 && document.body.contains(x); k++) { const b = [...document.querySelectorAll('button')].find((y) => y.textContent.trim() === 'Fechar sem salvar'); if (b) b.click(); await sleep(100); }
      }
    }
  });
  await step('Estúdio › oitava leva: entrelaçar, inflar 3D, painel 3D e Materiais, opções de padrão e margem óptica (Vetor)', async () => {
    const antesDela = new Set(document.querySelectorAll('#windows .win')), espera = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      const wm = await import('../windows/wm.js'); wm.open('studio');
      const w2 = await waitFor(() => !antesDela.has(focusedWin()) && focusedWin()?.querySelector('.office-home') && focusedWin(), 6000, 'janela do Vetor');
      (await waitFor(() => w2.querySelector('.office-tile[aria-label="Novo Vetor"]'), 6000, 'cartão Vetor')).click();
      const B = (await waitFor(() => w2.querySelector('.studio').excEditor, 6000, 'editor do Vetor')).A; await waitFor(() => B.s?.vista.pronta, 4000, 'prancheta');
      const VD = await import('../studio/vetor/doc.js'), VI = await import('../studio/vetor/io.js'), { COMANDOS: KV } = await import('../studio/vetor/comandos.js'), C = await import('../studio/caminho.js');
      const pinta = () => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 400, 300); VD.desenhar(x, B.d.camadas, {}); return (a, b) => [...x.getImageData(a, b, 1, 1).data].slice(0, 3).join(','); };
      const anel = (x, cor) => VD.obj({ ...VD.AP, tipo: 'cam', subs: C.elipse(x, 100, 80, 80), fill: null, stroke: cor, sw: 10 }), a = anel(100, '#2255aa'), b = anel(150, '#cc2222'); B.inserir(a, 'a'); B.inserir(b, 'b'); B.d.sel = [a.id, b.id]; B.mudou(); B.mudouSel();
      assert(KV['object.intertwine.make'].run(B) === 2 && B.s.hist.l.at(-1).nome === 'Criar entrelaçado', 'entrelaçado com duas zonas');
      let p = pinta(); assert(p(165, 109) === '34,85,170' && p(165, 171) === '204,34,34', `zonas: ${p(165, 109)} / ${p(165, 171)}`);
      const re = KV['object.intertwine.edit'].run(B); const dl = await waitFor(() => B.host.querySelector('.es-dlg'), 2000, 'editar entrelaçado'); const cb = [...dl.querySelectorAll('input[type=checkbox]')].filter((x) => /Zona/.test(x.closest('label')?.textContent || '')); cb[0].click(); cb[1].click(); await espera(100); dl.querySelector('.btn.primary').click(); await re;
      p = pinta(); assert(p(165, 109) === '204,34,34' && p(165, 171) === '34,85,170', 'zonas trocadas');
      const g = [...VD.todos(VI.deSvg(VI.paraSvg(B.d)).camadas)].find((o) => o.entre); assert(g?.entre.z.join() === 'false,true', 'entrelaçado salvo');
      KV['object.intertwine.release'].run(B); assert(!B.d.camadas.some((c) => [...VD.todos([c])].some((o) => o.entre)) && VD.selecionados(B.d).length === 2, 'liberado');
      // inflar e painel 3D
      const o = VD.obj({ ...VD.AP, tipo: 'cam', subs: C.retangulo(60, 200, 120, 80), fill: '#3366cc', stroke: null }); B.inserir(o, 'o'); B.d.sel = [o.id]; B.mudouSel();
      const ri = KV['effect.dialog'].run(B, { q: '3D: Inflate' }); await (await waitFor(() => B.host.querySelector('.es-dlg .btn.primary'), 2000, 'inflar')).click(); await ri;
      assert(VD.selecionados(B.d)[0].ef.some((e) => e.id === 'i3d') && (VI.paraSvg(B.d).match(/fill="#[0-9a-f]{6}"/g) || []).length >= 6, 'inflar em cascas');
      if (!KV['window.panel'].ck?.(B, { panel: 'threeD' })) KV['window.panel'].run(B, { panel: 'threeD' }); const s3 = await waitFor(() => B.host.querySelector('select[aria-label="Tipo de objeto 3D"]'), 2000, 'painel 3D'); assert(s3.value === 'i3d', 'painel mostra o inflar');
      s3.value = 'x3d'; s3.dispatchEvent(new Event('change')); await espera(100); assert(VD.selecionados(B.d)[0].ef.map((e) => e.id).join() === 'x3d' && B.s.hist.l.at(-1).nome === '3D e Materiais', 'trocou para extrusão');
      // opções de padrão
      const q = VD.obj({ ...VD.AP, tipo: 'cam', subs: C.retangulo(250, 220, 100, 100), stroke: null, fill: { t: 'padrao', w: 10, h: 10, f: [{ subs: C.retangulo(0, 0, 5, 5), c: '#000000' }], tipo: 'grade', esc: 1, ang: 0, ps: [{ p: 0, c: '#000000' }, { p: 1, c: '#000000' }], a: [0, 0], b: [1, 0] } }); B.inserir(q, 'q'); B.d.sel = [q.id]; B.foco = 'fill'; B.mudouSel();
      if (!KV['window.panel'].ck?.(B, { panel: 'patternOptions' })) KV['window.panel'].run(B, { panel: 'patternOptions' }); const es = await waitFor(() => B.host.querySelector('input[aria-label="Escala"]'), 2000, 'opções de padrão'); es.value = '2'; es.dispatchEvent(new Event('change')); await espera(100);
      assert(VD.selecionados(B.d)[0].fill.esc === 2 && B.s.hist.l.at(-1).nome === 'Opções de padrão', 'escala do padrão');
      // margem óptica
      const t = VD.obj({ ...VD.AP, ...VD.TXT, tipo: 'texto', t: '“Aspas” abrem a linha e o texto continua até quebrar.', fonte: 'Georgia', tam: 20, larg: 200, fill: '#000000', stroke: null, m: [1, 0, 0, 1, 40, 400] }); B.inserir(t, 't'); B.d.sel = [t.id]; B.mudouSel();
      KV['type.opticalMarginAlignment'].run(B); const t1 = VD.selecionados(B.d)[0], L = VD.linhas(t1); assert(t1.oma && L[0].x < -3 && L[1].x === 0 && KV['type.opticalMarginAlignment'].ck(B), `aspas penduradas: ${L[0].x}`);
      assert([...VD.todos(VI.deSvg(VI.paraSvg(B.d)).camadas)].some((x) => x.oma), 'margem óptica salva');
      return 'duas zonas entrelaçadas, trocadas, salvas e liberadas; inflar em cascas e painel 3D; escala do padrão pelo painel; aspas para fora da margem';
    } finally {
      for (const x of [...document.querySelectorAll('#windows .win')].filter((x) => !antesDela.has(x))) {
        x.querySelector('.win-ctl .c')?.click();
        for (let k = 0; k < 20 && document.body.contains(x); k++) { const b = [...document.querySelectorAll('button')].find((y) => y.textContent.trim() === 'Fechar sem salvar'); if (b) b.click(); await sleep(100); }
      }
    }
  });
  await step('Estúdio › nona leva: envelope com malha, opções do envelope, editar conteúdo e guias de tabulação (Vetor)', async () => {
    const antesDela = new Set(document.querySelectorAll('#windows .win')), espera = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      const wm = await import('../windows/wm.js'); wm.open('studio');
      const w2 = await waitFor(() => !antesDela.has(focusedWin()) && focusedWin()?.querySelector('.office-home') && focusedWin(), 6000, 'janela do Vetor');
      (await waitFor(() => w2.querySelector('.office-tile[aria-label="Novo Vetor"]'), 6000, 'cartão Vetor')).click();
      const B = (await waitFor(() => w2.querySelector('.studio').excEditor, 6000, 'editor do Vetor')).A; await waitFor(() => B.s?.vista.pronta, 4000, 'prancheta');
      const VD = await import('../studio/vetor/doc.js'), VI = await import('../studio/vetor/io.js'), { COMANDOS: KV } = await import('../studio/vetor/comandos.js'), C = await import('../studio/caminho.js');
      const o = VD.obj({ ...VD.AP, tipo: 'cam', subs: C.retangulo(100, 100, 200, 100), fill: '#3366cc', stroke: null }); B.inserir(o, 'o'); B.d.sel = [o.id]; B.mudouSel();
      const rm = KV['object.envelope.makeWithMesh'].run(B); await (await waitFor(() => B.host.querySelector('.es-dlg .btn.primary'), 2000, 'malha')).click(); await rm;
      const sel = () => VD.selecionados(B.d)[0]; assert(sel().ef.some((e) => e.id === 'envM' && e.v.p.length === 25) && B.casca.atual?.() !== 'x', 'malha 4×4');
      const T = B.T.directSelection, p = (x, y) => ({ x, y, sx: 0, sy: 0, e: { shiftKey: false, altKey: false, metaKey: false } }); B.casca.usar('directSelection'); T.down(p(200, 100)); T.move(p(200, 60)); T.up(p(200, 60));
      const g1 = C.limites(VD.geo(sel())); assert(Math.round(g1.y) === 60 && B.s.hist.l.at(-1).nome === 'Mover ponto da malha', `ponto da malha puxado: ${g1.y}`);
      const ro = KV['object.envelope.options'].run(B); const fx = await waitFor(() => B.host.querySelector('.es-dlg input[type=range]'), 2000, 'opções'); fx.value = '5'; fx.dispatchEvent(new Event('input')); fx.dispatchEvent(new Event('change')); B.host.querySelector('.es-dlg .btn.primary').click(); await ro;
      KV['object.envelope.editContents'].run(B); assert(KV['object.envelope.editContents'].ck(B) && Math.round(C.limites(VD.geo(sel())).y) === 100, 'conteúdo sem o envelope');
      const re = [...VD.todos(VI.deSvg(VI.paraSvg(B.d)).camadas)].find((x) => x.ef?.some((e) => e.id === 'envM')); assert(re?.ef[0].v.p[2][1] === -0.4 && re.ef[0].v.fid === 5 && re.ef[0].cont, 'malha salva');
      KV['object.envelope.editContents'].run(B); assert(!KV['object.envelope.editContents'].ck(B) && Math.round(C.limites(VD.geo(sel())).y) === 60, 'envelope de volta');
      // tabulações
      const t = VD.obj({ ...VD.AP, ...VD.TXT, tipo: 'texto', t: 'Item\tPreço\nCafé\t3,50\nPão\t12,00', fonte: 'Georgia', tam: 16, fill: '#000000', stroke: null, m: [1, 0, 0, 1, 60, 320] }); B.inserir(t, 't'); B.d.sel = [t.id]; B.mudouSel(); await espera(100);
      assert(VD.linhas(t)[1].x === 36, 'parada padrão de meia polegada');
      if (!KV['window.panel'].ck?.(B, { panel: 'tabs' })) KV['window.panel'].run(B, { panel: 'tabs' }); const x = await waitFor(() => B.host.querySelector('input[aria-label="Posição da nova parada (pt)"]'), 2000, 'painel Guias');
      x.value = '200'; B.host.querySelector('select[aria-label="Alinhamento da nova parada"]').value = 'dec'; B.host.querySelector('button[aria-label="Adicionar parada de tabulação"]').click(); await espera(100);
      const L = VD.linhas(sel()), cafe = L.find((l) => l.t === '3,50'); assert(sel().tabs?.[0].al === 'dec' && Math.abs(cafe.x + VD.linhas({ ...sel(), t: '3' })[0].w - 200) < 0.5, `vírgula na parada: ${cafe.x}`);
      assert([...VD.todos(VI.deSvg(VI.paraSvg(B.d)).camadas)].some((q) => q.tabs?.[0]?.x === 200), 'tabulações salvas');
      return 'malha 4×4 arrastada, fidelidade, conteúdo e envelope alternados e salvos; parada decimal alinha a vírgula';
    } finally {
      for (const x of [...document.querySelectorAll('#windows .win')].filter((x) => !antesDela.has(x))) {
        x.querySelector('.win-ctl .c')?.click();
        for (let k = 0; k < 20 && document.body.contains(x); k++) { const b = [...document.querySelectorAll('button')].find((y) => y.textContent.trim() === 'Fechar sem salvar'); if (b) b.click(); await sleep(100); }
      }
    }
  });
  await step('Estúdio › comum: corretor do macOS, ação gravada e repetida, texto encadeado salvo e reaberto', async () => {
    const r = await invoke('studio_ortografia', { texto: 'Uma frase com erroo de digitaçao.', idioma: 'pt_BR' }), erradas = r.erros.map(([a, b]) => 'Uma frase com erroo de digitaçao.'.slice(a, a + b));
    assert(erradas.includes('erroo') && !erradas.includes('frase'), `corretor: ${JSON.stringify(erradas)}`); const sug = await invoke('studio_sugestoes', { palavra: 'erroo', idioma: 'pt_BR' }); assert(sug.includes('erro'), `sugestões: ${sug.slice(0, 5)}`);
    const w = await focusApp('Estúdio');
    (await waitFor(() => w.querySelector('.office-tile[aria-label="Novo Vetor"]'), 4000, 'cartão Vetor')).click();
    const { A } = await waitFor(() => w.querySelector('.studio').excEditor, 6000, 'editor do Vetor'); await waitFor(() => A.s?.vista.pronta, 4000, 'prancheta na tela');
    const D = await import('../studio/vetor/doc.js'), C = await import('../studio/caminho.js'), { executar } = await import('../studio/shell-core.js'), { tocar } = await import('../studio/acoes.js');
    const q = (x) => D.obj({ ...D.AP, tipo: 'cam', subs: C.retangulo(x, 40, 30, 30) }), a = q(40), b = q(90); A.inserir(a, 'a'); A.inserir(b, 'b'); A.d.sel = [a.id, b.id];
    A.acoes.gravando = { i: 0, passos: [] }; await executar(A, A.cmds, { id: 'object.group' }); const passos = A.acoes.gravando.passos; A.acoes.gravando = null; assert(passos.length === 1, 'passo gravado');
    A.rodar('edit.undo'); A.d.sel = [a.id, b.id]; await tocar(A, A.cmds, { nome: 'Agrupar', passos }); assert(D.selecionados(A.d)[0]?.tipo === 'grupo', 'ação repetida');
    const t = { ...D.AP, ...D.TXT, tipo: 'texto', fill: '#000000', stroke: null, tam: 12 }, t1 = D.obj({ ...t, t: 'Texto que corre de um quadro para o outro. '.repeat(12), m: [1, 0, 0, 1, 40, 120], larg: 160, alt: 60 }), t2 = D.obj({ ...t, t: '', m: [1, 0, 0, 1, 240, 120], larg: 160, alt: 300 });
    A.inserir(t1, 'a'); A.inserir(t2, 'b'); A.d.sel = [t1.id, t2.id]; A.rodar('text.thread.create'); D.fluir(A.d); assert(t1.prox === t2.id && t2._t.length > 0, 'texto passou para o segundo quadro');
    const home = await invoke('vault_path').then((p) => p.replace(/\/Documents\/ExcaliburVault$/, '')), arq = `${home}/Documents/fios.svg`; A.s.path = arq; assert(await A.salvar(), 'salvar .svg');
    A.docs.length = 0; A.i = -1; await A.abrir(arq); const ts = [...D.todos(A.d.camadas)].filter((o) => o.tipo === 'texto'), h = ts.find((o) => o.prox); assert(h && ts.some((o) => o.ant === h.id), 'encadeamento reaberto');
    w.querySelector('.win-ctl .c').click(); await waitFor(() => !document.body.contains(w), 3000, 'janela fechada');
    return `corretor marcou “erroo” e sugeriu “erro”; ação repetida; ${ts.length} quadros encadeados no .svg`;
  });

  await step('Conta, senha, tela de bloqueio e contas do computador', async () => {
    const a = await invoke('account_set', { patch: { name: 'Teste Excalibur', email: 'Teste@Exemplo.com', phone: '(11) 98765-4321', lockMin: 5 } });
    assert(a.phone === '+5511987654321' && a.email === 'teste@exemplo.com' && a.lock_min === 5, JSON.stringify(a));
    await rejects(invoke('account_set', { patch: { email: 'sem-arroba' } }), /inválido/);
    await rejects(invoke('conta_criar', { nome: 'Bia', senha: 'segredo-bia' }), /senha para a sua conta/);
    await rejects(invoke('pin_set', { current: null, pin: '12345' }), /6 a 128/);
    let acc = await invoke('pin_set', { current: null, pin: 'céu azul 7' });
    assert(acc.has_pin, 'senha não ficou definida');
    assert((await invoke('pin_verify', { pin: 'errada!' })) === false && (await invoke('pin_verify', { pin: 'céu azul 7' })) === true, 'verificação da senha');

    // segunda conta: pastas próprias, fora do alcance da principal
    const bia = await invoke('conta_criar', { nome: 'Bia', senha: 'segredo-bia' });
    assert(bia.id === 'bia' && bia.tem_senha && /\/Excalibur\/Contas\/bia$/.test(bia.pasta), JSON.stringify(bia));
    // avatares prontos: conta nova nasce com um robô; a principal escolhe o dela; nome fora da lista é recusado
    assert(bia.avatar === 'robo-1', `avatar da conta nova: ${bia.avatar}`);
    assert((await invoke('conta_avatar', { id: 'principal', avatar: 'robo-3' })).avatar === 'robo-3', 'avatar da principal');
    await rejects(invoke('conta_avatar', { id: 'principal', avatar: '../segredo' }), /desconhecido/);
    await rejects(invoke('conta_avatar', { id: 'principal', avatar: 'robo-9' }), /desconhecido/);
    const pastas = (await invoke('fs_list', { path: bia.pasta }).catch((e) => e)); // a principal não lista a pasta da outra conta
    assert(!Array.isArray(pastas) && /negado/i.test(String(pastas?.message ?? pastas)), 'principal alcançou a pasta da outra conta');
    await rejects(invoke('pin_clear', { current: 'céu azul 7' }), /toda conta precisa de senha/);
    const lockMod = await import('../desktop/lock.js');
    await lockMod.recarregarContas();
    assert(lockMod.getSessao().contas.length === 2, 'sessão sem a conta nova');
    lockMod.setAccount(acc);

    assert(lockMod.lock(), 'não bloqueou');
    const lk = await waitFor(() => document.getElementById('lock'), 2000, 'tela de bloqueio');
    await waitFor(() => getComputedStyle(lk).visibility !== 'hidden', 3000, 'CSS da tela de bloqueio');
    assert(lk.textContent.includes('Teste Excalibur') && /\d{2}:\d{2}/.test(lk.querySelector('.lk-clock').textContent), 'nome e relógio no bloqueio');
    assert(lk.querySelector('.lk-date').textContent.match(/\d{4}$/), 'data completa');
    const senha = lk.querySelector('.lk-senha');
    assert(lk.querySelector('.lk-card .lk-campo .lk-senha') && lk.querySelector('.lk-campo .lk-ir')?.getAttribute('aria-label') === 'Desbloquear' && lk.querySelector('.lk-rodape .lk-acoes') && lk.querySelector('.lk-caps'), 'cartão com campo, botão Desbloquear, aviso de Caps Lock e barra de ações');
    assert(document.getElementById('dock').inert && document.getElementById('windows').inert, 'janelas e Dock fora do alcance do teclado e do leitor de tela');
    lk.querySelector('.lk-olho').click(); assert(senha.type === 'text', 'mostrar senha'); lk.querySelector('.lk-olho').click();
    // teclado virtual digita no campo
    lk.querySelector('.lk-teclado-b').click();
    const tecla = (r) => [...lk.querySelectorAll('.lk-vk-t')].find((b) => b.getAttribute('aria-label') === r).click();
    for (const c of 'xy') tecla(c); tecla('Apagar');
    assert(senha.value === 'x', `teclado virtual: “${senha.value}”`);
    tecla('Entrar');
    await waitFor(() => lk.querySelector('.lk-msg').textContent.includes('incorreta'), 3000, 'aviso de senha incorreta');
    lk.querySelector('.lk-teclado-b').click(); assert(!lk.querySelector('.lk-vk'), 'teclado virtual não fechou');
    assert([...lk.querySelectorAll('.lk-acao')].map((b) => b.textContent).join('|') === 'Suspender|Mudar usuário', 'ações de baixo');
    // Mudar usuário: escolhe a Bia; senha errada avisa; a certa pede reinício (não reiniciamos aqui)
    [...lk.querySelectorAll('.lk-acao')].find((b) => b.textContent === 'Mudar usuário').click();
    const cartoes = await waitFor(() => lk.querySelectorAll('.lk-conta').length === 2 && lk.querySelectorAll('.lk-conta'), 2000, 'lista de contas');
    const robo = [...cartoes].find((b) => b.textContent.includes('Bia')).querySelector('img.av-robo');
    assert(robo && robo.getAttribute('src') === 'assets/avatares/robo-1.svg', 'avatar de robô na lista de contas');
    await waitFor(() => robo.complete && robo.naturalWidth > 0, 3000, 'imagem do robô carregada');
    [...cartoes].find((b) => b.textContent.includes('Bia')).click();
    await waitFor(() => lk.querySelector('.lk-name')?.textContent === 'Bia' && lk.querySelector('.lk-sub'), 2000, 'conta Bia escolhida');
    const r1 = await invoke('conta_entrar', { id: 'bia', senha: 'errada!' });
    assert(!r1.ok, 'senha errada da Bia passou');
    const r2 = await invoke('conta_entrar', { id: 'bia', senha: 'segredo-bia' });
    assert(r2.ok && r2.reiniciar, JSON.stringify(r2));
    // volta para a própria conta e entra com a senha
    [...lk.querySelectorAll('.lk-acao')].find((b) => b.textContent === 'Mudar usuário').click();
    (await waitFor(() => [...lk.querySelectorAll('.lk-conta')].find((b) => b.textContent.includes('Teste Excalibur')), 2000, 'conta principal na lista')).click();
    const campo = await waitFor(() => lk.querySelector('.lk-senha'), 2000, 'campo de senha');
    campo.value = 'céu azul 7'; lk.querySelector('.lk-ir').click();
    await waitFor(() => !document.getElementById('lock'), 4000, 'desbloquear');
    assert(![...document.body.children].some((e) => e.inert), 'desbloqueado, tudo volta a responder');
    const r3 = await invoke('conta_entrar', { id: 'principal', senha: 'céu azul 7' }); // o passe da Bia é desfeito: continua na principal
    assert(r3.ok && !r3.reiniciar, JSON.stringify(r3));

    await rejects(invoke('conta_remover', { id: 'bia', confirmacao: 'bia' }), /Digite o nome/);
    await invoke('conta_remover', { id: 'bia', confirmacao: 'Bia' });
    assert((await invoke('contas_listar')).length === 1, 'conta não saiu da lista');
    assert((await invoke('trash_list')).some((t) => t.name === 'Conta Bia (arquivos)'), 'pastas da Bia não foram para a Lixeira');
    await lockMod.recarregarContas();
    acc = await invoke('pin_clear', { current: 'céu azul 7' });
    lockMod.setAccount(acc);
    assert(!acc.has_pin && !lockMod.lock(), 'senha não foi removida');
    return 'senha com hash; olho, teclado virtual, Suspender e Mudar usuário; conta Bia com pastas próprias, negada à principal, senha conferida e removida para a Lixeira';
  });

  await step('Notas › Exportar .docx e Enviar para… › Fluxo', async () => {
    const { markdownToDoc } = await import('../export.js');
    const home = await invoke('vault_path').then((p) => p.replace(/\/Documents\/ExcaliburVault$/, ''));
    const path = `${home}/Documents/nota-exportada.docx`;
    await invoke('doc_save', { path, doc: markdownToDoc('# Ata\n\nDecidimos **lançar** sexta.\n\n1. testar\n2. publicar') });
    const back = await invoke('doc_open', { path });
    assert(back.blocks[0].style === 'h1' && back.blocks[1].runs.some((r) => r.b && r.text === 'lançar') && back.blocks[2].list?.ordered, JSON.stringify(back.blocks));
    const { share } = await import('../share.js');
    share({ from: 'notes', title: 'Ata da reunião', text: 'Decidimos lançar sexta.' });
    const row = (t) => waitFor(() => [...document.querySelectorAll('.share-row')].find((r) => r.textContent.startsWith(t)), 3000, `opção ${t}`);
    (await row('Fluxo')).click();
    (await row('Lançamento')).click();
    (await row('A fazer')).click();
    await waitFor(() => !document.querySelector('.share-overlay'), 3000, 'painel fecha');
    const boards = await invoke('fluxo_boards');
    const b = await invoke('fluxo_board_get', { id: boards.find((x) => x.title === 'Lançamento').id });
    const card = b.lists[0].cards.find((c) => c.title === 'Ata da reunião');
    assert(card && card.notes === 'Decidimos lançar sexta.', JSON.stringify(b.lists[0]));
    return '.docx com título, negrito e lista; cartão criado pelo painel Enviar para…';
  });

  await step('Arauto: servidor sem administrador, canal, mensagem em Markdown, fio, reação, busca, canal privado, DM, rede local e convite', async () => {
    document.querySelectorAll('#windows .win[aria-label="Arauto"] .win-ctl .c').forEach((b) => b.click());
    await sleep(300);
    const w = await focusApp('Arauto');
    (await waitFor(() => w.querySelector('.ar-srv.mais'), 4000, 'botão +')).click();
    (await waitFor(() => [...document.querySelectorAll('.ar-dialogo button')].find((x) => x.textContent === 'Criar servidor'), 2000, 'escolha Criar servidor')).click();
    const campo = await waitFor(() => [...document.querySelectorAll(':is(.card, .alerta) input')].find((i) => i.closest(':is(.card, .alerta)').textContent.includes('Nome do novo servidor')), 2000, 'pergunta do nome');
    campo.value = 'Equipe Teste';
    campo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await waitFor(() => w.querySelector('.ar-side h2')?.textContent === 'Equipe Teste' && /geral/.test(w.querySelector('.ar-main .ar-cab h3')?.textContent || ''), 4000, 'servidor aberto em #geral');
    const caixa = w.querySelector('.ar-main textarea');
    caixa.value = 'Olá **equipe**\n```\nconst x = 1;\n```';
    caixa.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const msg = await waitFor(() => w.querySelector('.ar-main .ar-msg .ar-texto strong'), 4000, 'mensagem na tela');
    assert(msg.textContent === 'equipe' && msg.closest('.ar-texto').querySelector('pre code')?.textContent === 'const x = 1;', msg.closest('.ar-texto').innerHTML);
    const v = await invoke('ar_state');
    const srv = v.servers.find((s) => s.name === 'Equipe Teste');
    const vs = await invoke('ar_server', { id: srv.id });
    assert(vs.members.length === 1 && vs.members[0].me && vs.channels.some((c) => c.name === 'geral'), JSON.stringify(vs));
    const geral = vs.channels.find((c) => c.name === 'geral');
    const [raiz] = (await invoke('ar_messages', { channel: geral.id, before: null })).slice(-1);
    await invoke('ar_send', { channel: geral.id, text: 'resposta no fio', parent: raiz.id });
    const fio = await invoke('ar_thread', { id: raiz.id });
    assert(fio.length === 2 && fio[1].parent === raiz.id, JSON.stringify(fio));
    const r = await invoke('ar_react', { id: raiz.id, emoji: '👍' });
    assert(r.reactions[0]?.emoji === '👍' && r.reactions[0].mine, JSON.stringify(r.reactions));
    const achou = await invoke('ar_search', { server: srv.id, query: 'ÉQUIPE' });
    assert(achou.length === 1 && achou[0].msg.id === raiz.id, JSON.stringify(achou));
    const priv = await invoke('ar_channel_create', { server: srv.id, name: 'Diretoria Geral', private: true, topic: null, members: null });
    const dm = await invoke('ar_dm_open', { server: srv.id, members: [] });
    assert(dm === await invoke('ar_dm_open', { server: srv.id, members: [] }), 'DM de anotações duplicada');
    const vs2 = await invoke('ar_server', { id: srv.id });
    assert(vs2.channels.find((c) => c.id === priv)?.name === 'diretoria-geral' && vs2.channels.find((c) => c.id === dm)?.kind === 'dm', JSON.stringify(vs2.channels));
    await rejects(invoke('ar_send', { channel: geral.id, text: '   ', parent: null }), /Escreva/);
    // Etapa 3 (#153): rede local e convite (com o Cofre desbloqueado lá em cima; bloqueado, o erro tem de ser o amigável)
    let rede = '';
    const net = await invoke('ar_net_start').catch((e) => ({ erro: String(e) }));
    if (net.erro) {
      assert(/desbloqueie o Cofre/.test(net.erro), net.erro);
      await rejects(invoke('ar_invite', { server: srv.id }), /Cofre/);
      rede = '; rede: Cofre bloqueado, recusa amigável';
    } else {
      assert(net.active && net.port > 0 && (await invoke('ar_net_status')).active, JSON.stringify(net));
      assert((await invoke('ar_presence', { server: srv.id })).includes(vs.members[0].id), 'eu fora da presença');
      const cv = await invoke('ar_invite', { server: srv.id }).catch((e) => ({ erro: String(e) }));
      if (cv.erro) assert(/rede local/.test(cv.erro), cv.erro); // máquina sem Wi‑Fi/cabo
      else assert(/^ARAUTO-[A-Za-z0-9_-]{70,76}$/.test(cv.code) && cv.svg.startsWith('<svg') && cv.port === net.port, JSON.stringify(cv));
      assert(cv.erro || (await invoke('ar_state')).servers.find((s) => s.id === srv.id)?.shared, 'servidor não marcado como em rede');
      await rejects(invoke('ar_join', { code: 'ARAUTO-lixo' }), /inválido/);
      rede = cv.erro ? '; rede ligada (sem IP local para convite)' : `; rede ligada na porta ${net.port}, convite de ${cv.code.length} caracteres com QR`;
      if (!cv.erro) {
        // Arauto pelo navegador: o QR leva a um endereço (não ao texto ARAUTO-…, que a câmera só sabe pesquisar)
        assert(/^http:\/\/[\d.]+:\d+\/#c=[A-Za-z0-9_-]{20,}$/.test(cv.web), `endereço do navegador: ${cv.web}`);
        // pela tela: QR, passos e o servidor mantido ligado (#254)
        w.querySelector('.ar-srv-menu, [aria-label="Opções do servidor"]')?.click();
        (await waitFor(() => byText(document, '.ar-dialogo button', 'Convidar pessoas…'), 3000, 'Convidar pessoas…')).click();
        const dlg = await waitFor(() => document.querySelector('.ar-cv .ar-qr svg') && document.querySelector('.ar-cv'), 5000, 'QR na tela');
        assert(dlg.querySelectorAll('.ar-cv-passos li').length === 3 && dlg.querySelector('.ar-cv-servir input').checked, dlg.textContent);
        byText(dlg, 'button', 'Fechar').click();
        await invoke('bainha_bloquear'); // o convite vale 15 min e o Cofre se tranca antes: quem lê o QR entra do mesmo jeito
        const geralWeb = await invoke('ar_web_teste', { url: cv.web }); // celular: página, recusas, entra e manda mensagem
        for (const owner of ['arauto', 'servidor']) await invoke('ar_net_stop', { owner });
        assert(!(await invoke('ar_net_status')).active, 'rede não desligou');
        await invoke('bainha_desbloquear', { mestra: 'senha-mestra-teste', secretKey: null });
        await waitFor(async () => (await invoke('ar_net_status')).active, 5000, 'servidor volta quando o Cofre abre');
        const ms = await invoke('ar_messages', { channel: geralWeb, before: null });
        const doCel = ms.find((m) => m.text === 'Oi do celular de teste');
        assert(doCel && doCel.author_name === 'Celular de teste' && !doCel.mine, `mensagem do navegador: ${JSON.stringify(ms.slice(-2))}`);
        const ap = await invoke('ar_web_devices', { server: srv.id });
        assert(ap.length === 1 && ap[0].name === 'Celular de teste', JSON.stringify(ap));
        // perfil escrito no navegador, conversa direta e volta como a mesma pessoa (#257 a #260)
        const cel = async () => (await invoke('ar_server', { id: srv.id })).members.filter((m) => m.name === 'Celular de teste');
        const [cel1] = await cel();
        assert(cel1?.avatar === 'robo-4' && cel1.role === 'Campo' && cel1.email === 'cel@exemplo.com', `perfil da web: ${JSON.stringify(cel1)}`);
        const direta = (await invoke('ar_server', { id: srv.id })).channels.find((c) => c.kind === 'dm' && c.members.includes(cel1.id));
        assert(direta?.unread === 1, `direta do navegador: ${JSON.stringify(direta)}`);
        assert(ap[0].out, 'quem saiu não aparece como fora');
        const volta = await invoke('ar_web_return', { server: srv.id, id: ap[0].id });
        assert(volta.svg.startsWith('<svg'), 'link de retorno sem QR');
        assert(await invoke('ar_web_teste', { url: volta.web }) === cel1.id && (await cel()).length === 1, 'voltou como outra pessoa');
        ap[0] = (await invoke('ar_web_devices', { server: srv.id }))[0];
        assert(!ap[0].out, 'quem voltou continua como fora');
        // cartão da pessoa pela tela: cargo, contato e Salvar na agenda
        await waitFor(() => [...w.querySelectorAll('.ar-av')].some((b) => /Celular de teste/.test(b.getAttribute('aria-label'))), 4000, 'avatar do celular na conversa').catch(() => {});
        w.querySelector('.ar-side [aria-current="page"], .ar-item')?.click();
        const av = await waitFor(() => [...w.querySelectorAll('.ar-av')].find((b) => /Celular de teste/.test(b.getAttribute('aria-label'))), 4000, 'mensagem do celular com avatar');
        assert(av.querySelector('img.av-robo'), 'avatar do robô não apareceu');
        av.click();
        const cart = await waitFor(() => document.querySelector('.ar-cartao'), 2000, 'cartão da pessoa');
        assert(/Campo/.test(cart.textContent) && /cel@exemplo\.com/.test(cart.textContent), cart.textContent);
        byText(cart, 'button', 'Salvar na agenda').click();
        const salvo = await waitFor(async () => (await invoke('people_list')).find((x) => x.email === 'cel@exemplo.com'), 3000, 'contato na agenda');
        await invoke('person_delete', { id: salvo.id });
        await invoke('ar_web_revoke', { server: srv.id, id: ap[0].id });
        assert(!(await invoke('ar_web_devices', { server: srv.id })).length, 'acesso não saiu');
        rede += '; celular pelo navegador entrou pelo QR, mandou mensagem (autor “Celular de teste”) e teve o acesso tirado';
      }
    }
    // o meu perfil vem da conta; e-mail só aparece com a chave ligada, e só neste servidor
    const antes = await invoke('account_get');
    await invoke('account_set', { patch: { name: 'Pessoa Teste', email: 'eu@exemplo.com' } });
    const eu = async () => (await invoke('ar_server', { id: srv.id })).members.find((m) => m.me);
    await invoke('ar_profile_save', { server: srv.id, change: { role: 'Testes', status: 'rodando', seen: true } });
    assert((await eu()).role === 'Testes' && !(await eu()).email, JSON.stringify(await eu()));
    w.querySelector('.ar-eu').click();
    const pf = await waitFor(() => document.querySelector('.ar-dialogo .ar-previa')?.closest('.ar-dialogo'), 3000, 'diálogo Meu perfil');
    pf.querySelector('.ar-chave .sw').click();
    assert(/eu@exemplo\.com/.test(pf.querySelector('.ar-previa').textContent), 'prévia sem o e-mail ligado');
    byText(pf, 'button', 'Salvar').click();
    await waitFor(async () => (await eu()).email === 'eu@exemplo.com', 4000, 'e-mail no cartão depois de ligar a chave');
    await invoke('account_set', { patch: { name: antes.name, email: antes.email } });
    // editar o servidor pela tela
    await waitFor(() => !document.querySelector('.ar-dialogo'), 3000, 'diálogo fechado');
    w.querySelector('[aria-label="Opções do servidor"]').click();
    (await waitFor(() => byText(document, '.ar-dialogo button', 'Editar servidor…'), 3000, 'Editar servidor…')).click();
    const ed = await waitFor(() => document.querySelector('.ar-dialogo .ar-cores')?.closest('.ar-dialogo'), 3000, 'diálogo Editar servidor');
    ed.querySelector('.ar-cores [aria-label="Azul"]').click();
    ed.querySelector('input[maxlength="8"]').value = '🚀';
    ed.querySelector('textarea').value = 'Servidor do autoteste';
    byText(ed, 'button', 'Salvar').click();
    await waitFor(() => w.querySelector('.ar-srv.on')?.textContent.includes('🚀'), 4000, 'ícone novo na coluna');
    const s2 = (await invoke('ar_state')).servers.find((s) => s.id === srv.id);
    assert(s2.icon === '🚀' && s2.color === 215 && s2.description === 'Servidor do autoteste' && s2.name === 'Equipe Teste', JSON.stringify(s2));
    rede += '; perfil da conta (e-mail só com a chave), cartão, link de retorno e edição do servidor';
    await invoke('ar_server_delete', { id: srv.id });
    assert(!(await invoke('ar_state')).servers.some((s) => s.id === srv.id), 'servidor não saiu');
    w.querySelector('.win-ctl .c').click();
    await sleep(200);
    await invoke('ar_net_stop');
    if (/QR/.test(rede)) {
      assert((await invoke('ar_net_status')).active, 'o servidor mantido ligado caiu ao fechar o Arauto');
      await invoke('ar_servir', { on: false });
      rede += '; com o Cofre trancado; servidor continuou ligado com a janela fechada até a chave ser desligada';
    }
    assert(!(await invoke('ar_net_status')).active, 'rede continuou ligada');
    return 'servidor criado (sem admin), #geral, negrito e bloco de código renderizados, fio, 👍, busca sem acento, #diretoria-geral privado, DM de anotações única' + rede;
  });

  await step('Fluxo compartilhado: escolher o servidor do Arauto, editar, quem está vendo, sair e parar', async () => {
    const id = await invoke('fluxo_board_create', { title: 'Quadro da equipe' });
    const rede0 = (await invoke('ar_net_status')).active;
    document.querySelectorAll('#windows .win[aria-label="Fluxo"] .win-ctl .c').forEach((b) => b.click());
    await sleep(300);
    const w = await focusApp('Fluxo');
    (await waitFor(() => w.querySelector('.fxq-tile[aria-label="Abrir o quadro Quadro da equipe"]'), 4000, 'quadro na tela')).click();
    const botao = () => w.querySelector('.fx-compartilhar');
    (await waitFor(botao, 3000, 'botão Compartilhar')).click();
    // sem servidor no Arauto: explica e leva até lá, sem compartilhar nada
    const vazio = (await invoke('ar_state')).servers.length === 0;
    const p0 = await waitFor(() => w.querySelector('.fx-pop'), 3000, 'painel Compartilhar quadro');
    if (vazio) assert(/crie um servidor no Arauto/.test(p0.textContent) && byText(p0, 'button', 'Abrir o Arauto'), p0.textContent);
    p0.querySelector('.ib').click();
    const srv = await invoke('ar_server_create', { name: 'Equipe do Fluxo' });
    assert((await invoke('fluxo_board_get', { id })).share === null, 'compartilhou sem ninguém pedir');
    botao().click();
    const p = await waitFor(() => w.querySelector('.fx-pop .fx-servidor') && w.querySelector('.fx-pop'), 4000, 'lista de servidores');
    const linha = [...p.querySelectorAll('.fx-servidor')].find((l) => l.textContent.includes('Equipe do Fluxo'));
    assert(/Só você por enquanto/.test(linha.textContent), linha.textContent);
    if (!linha.querySelector('input').checked) linha.querySelector('input').click();
    byText(p, 'button', 'Compartilhar').click();
    await waitFor(() => botao()?.textContent.trim() === 'Compartilhado', 5000, 'barra com Compartilhado');
    const eq = await waitFor(() => /compartilhado por você/.test(w.querySelector('.fx-pop')?.textContent || '') && w.querySelector('.fx-pop'), 4000, 'painel do quadro compartilhado');
    await waitFor(() => /Só você está no servidor/.test(eq.textContent) && /você/.test(eq.querySelector('[role=listitem]')?.textContent || ''), 4000, 'pessoas');
    eq.querySelector('.ib').click();
    const b = await invoke('fluxo_board_get', { id });
    assert(b.share.server === srv && b.share.mine && b.share.server_name === 'Equipe do Fluxo', JSON.stringify(b.share));
    await invoke('fluxo_card_create', { list: b.lists[0].id, title: 'Cartão compartilhado' });
    const gente = await invoke('fluxo_share_people', { board: id });
    // ninguém foi convidado para servidor nenhum: o Fluxo não liga a rede à toa, e sem rede não há presença
    const rede = (await invoke('ar_net_status')).active;
    assert(gente.length === 1 && gente[0].me && gente[0].viewing === rede, JSON.stringify({ gente, rede }));
    await rejects(invoke('fluxo_share', { board: id, server: srv }), /já/);
    botao().click();
    (await waitFor(() => w.querySelector('.fx-pop') && byText(w.querySelector('.fx-pop'), 'button', 'Parar de compartilhar…'), 4000, 'Parar de compartilhar…')).click();
    (await waitFor(() => byText(document, '.alerta button, .card button', 'Parar de compartilhar'), 3000, 'confirmação')).click();
    await waitFor(() => botao()?.textContent.trim() === 'Compartilhar', 5000, 'barra de volta');
    const fim = await invoke('fluxo_board_get', { id });
    assert(fim.share === null && fim.lists[0].cards[0]?.title === 'Cartão compartilhado', JSON.stringify(fim));
    // apagar o servidor no Arauto também solta o quadro, que continua aqui
    await invoke('fluxo_share', { board: id, server: srv });
    await invoke('ar_server_delete', { id: srv });
    assert((await invoke('fluxo_board_get', { id })).share === null, 'quadro preso a um servidor apagado');
    await invoke('fluxo_board_delete', { id });
    w.querySelector('.win-ctl .c').click();
    await waitFor(async () => (await invoke('ar_net_status')).active === rede0, 3000, 'rede como estava');
    return `compartilhado e parado pela interface, cartões intactos${vazio ? '; sem servidor, explica o caminho' : ''}; duas instâncias de verdade em tools/fluxo-duas-instancias.sh`;
  });
  await step('Código: abre pasta, edita no Monaco, salva com ⌘S, ⌘P, ⇧⌘P e Localizar nos arquivos', async () => {
    const home = (await invoke('fs_places'))[0].path;
    assert(/\/(tmp|var\/folders|private)/.test(home), `HOME parece real: ${home}`);
    const dir = `${home}/projeto-codigo`;
    await invoke('code_create', { path: `${dir}/src`, dir: true });
    await invoke('fs_write_text', { path: `${dir}/src/app.js`, content: 'const nome = 1;\n' });
    await invoke('code_create', { path: `${dir}/node_modules/x`, dir: true });
    await invoke('fs_write_text', { path: `${dir}/node_modules/x/i.js`, content: 'nome' });
    await rejects(invoke('code_create', { path: `${dir}/src/app.js`, dir: false }), /Já existe/);
    await rejects(invoke('code_read', { path: `${home}/.ssh/id` }), /negado|protegida|inexistente/);
    const files = await invoke('code_files', { root: dir });
    assert(files.includes('src/app.js') && !files.some((f) => f.startsWith('node_modules')), JSON.stringify(files));
    const wmod = await import('../windows/wm.js');
    document.querySelectorAll('#windows .win[aria-label="Código"] .win-ctl .c').forEach((b) => b.click());
    await sleep(300);
    wmod.open('code', { payload: { folder: dir } });
    const w = await waitFor(() => [...document.querySelectorAll('#windows .win')].find((x) => x.getAttribute('aria-label') === 'Código' && x.querySelector('.cd-row')), 15000, 'Explorador do Código');
    [...w.querySelectorAll('.cd-row')].find((r) => r.textContent.includes('src')).click();
    (await waitFor(() => [...w.querySelectorAll('.cd-row')].find((r) => r.textContent.includes('app.js')), 4000, 'app.js na árvore')).click();
    await waitFor(() => w.querySelector('.cd-tab') && window.monaco?.editor.getEditors().some((e) => e.getModel()?.uri.path.endsWith('/src/app.js')), 8000, 'Monaco com o arquivo');
    const ed = window.monaco.editor.getEditors().find((e) => e.getModel()?.uri.path.endsWith('/src/app.js'));
    ed.setPosition({ lineNumber: 1, column: 1 }); ed.focus();
    ed.trigger('teste', 'type', { text: '// editado no Código\n' });
    await waitFor(() => w.querySelector('.cd-tab.mod'), 2000, 'aba marcada como não salva');
    dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', metaKey: true, bubbles: true, cancelable: true }));
    await waitFor(() => !w.querySelector('.cd-tab.mod'), 4000, 'salvar com ⌘S');
    const disk = await invoke('fs_read_text', { path: `${dir}/src/app.js` });
    assert(disk === '// editado no Código\nconst nome = 1;\n', JSON.stringify(disk));
    dispatchEvent(new KeyboardEvent('keydown', { key: 'p', code: 'KeyP', metaKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    const pal = await waitFor(() => w.querySelector('.cd-pal input'), 2000, 'Paleta de Comandos');
    assert(pal.value === '>' && w.querySelectorAll('.cd-pal-row').length > 10, 'paleta sem comandos');
    pal.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const r = await invoke('code_search', { root: dir, query: 'nome', regex: false, case: false, word: true, include: null });
    assert(r.hits.length === 1 && r.hits[0].file === 'src/app.js' && r.hits[0].line === 2, JSON.stringify(r));
    w.querySelector('.win-ctl .c').click();
    return 'Monaco carregado; salvo pela tela; paleta e busca ok';
  });
  await step('Repositórios: criar, alterar, commit pela tela, branch, mesclar e desfazer (sem rede)', async () => {
    const v = await invoke('git_version');
    const home = (await invoke('fs_places'))[0].path;
    assert(/\/(tmp|var\/folders|private)/.test(home), `HOME parece real: ${home}`);
    const author = { name: 'Teste', email: 'teste@exemplo.com' };
    const path = await invoke('repo_create', { repo: { parent: home + '/Repositórios', name: 'demo', description: 'Projeto de teste', readme: true, gitignore: 'macos', license: 'mit', author } });
    let log = await invoke('repo_log', { path });
    assert(log.length === 1 && log[0].subject === 'Commit inicial', JSON.stringify(log));
    await invoke('fs_write_text', { path: path + '/README.md', content: '# demo\n\nNova linha.\n' });
    let st = await invoke('repo_status', { path });
    assert(st.files.length === 1 && st.files[0].path === 'README.md' && st.files[0].worktree === 'M', JSON.stringify(st));
    const diff = await invoke('repo_diff', { path, file: 'README.md', staged: false, untracked: false });
    assert(diff.includes('+Nova linha.'), diff);
    await rejects(invoke('repo_diff', { path, file: '../../etc/passwd', staged: false, untracked: false }), /inválido/);
    // commit pela interface
    const wm = await import('../windows/wm.js');
    document.querySelectorAll('#windows .win[aria-label="Repositórios"] .win-ctl .c').forEach((b) => b.click());
    await sleep(400);
    wm.open('git');
    const w = await waitFor(() => [...document.querySelectorAll('#windows .win')].find((x) => x.getAttribute('aria-label') === 'Repositórios' && x.querySelector('.rp-file')), 8000, 'lista de alterações');
    w.querySelector('.rp-file').click();
    await waitFor(() => w.querySelector('.rp-ln.add'), 4000, 'diferença na tela');
    const sum = w.querySelector('input[aria-label="Resumo do commit"]');
    sum.value = 'Atualiza o README';
    w.querySelector('.rp-commit-btn').click();
    await waitFor(() => !w.querySelector('.rp-file'), 6000, 'lista limpa depois do commit');
    log = await invoke('repo_log', { path });
    assert(log[0].subject === 'Atualiza o README' && log.length === 2, JSON.stringify(log.map((c) => c.subject)));
    // branch, mesclar, desfazer
    await invoke('repo_branch', { path, action: 'create', name: 'recurso/x' });
    await invoke('fs_write_text', { path: path + '/novo.txt', content: 'oi\n' });
    await invoke('repo_stage', { path, files: ['novo.txt'], stage: true });
    await invoke('repo_commit', { path, summary: 'Arquivo novo', description: '', author });
    await invoke('repo_branch', { path, action: 'switch', name: 'main' });
    await invoke('repo_branch', { path, action: 'merge', name: 'recurso/x' });
    st = await invoke('repo_status', { path });
    assert(st.branch === 'main' && st.files.length === 0, JSON.stringify(st));
    await rejects(invoke('repo_branch', { path, action: 'create', name: '../x' }), /inválido/);
    await invoke('repo_undo_commit', { path });
    st = await invoke('repo_status', { path });
    assert(st.files.some((f) => f.path === 'novo.txt'), 'desfazer não devolveu o arquivo');
    await rejects(invoke('repo_sync', { path, op: 'push' }), /.+/); // sem remoto: erro claro, nada de rede
    await rejects(invoke('repo_clone', { url: 'git@github.com:a/b.git', parent: home }), /https/);
    w.querySelector('.win-ctl .c').click();
    return `git ${v}; init/commit/diff/branch/merge/undo ok; commit feito pela tela`;
  });
  await step('Tavola: chamadas próprias, convites validados, equipes e canais', async () => {
    const audio = await invoke('call_room', { mode: 'audio' });
    assert(/^tavola:[a-z0-9]{16}$/.test(audio), audio);
    const video = await invoke('call_room', { mode: 'video' });
    assert(video !== audio, 'id repetido');
    await rejects(invoke('call_room', { mode: 'tela' }), /inválido/);
    const npub = 'npub180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6';
    const meta = (o) => ({ conv: '', subject: '', call: null, team: null, sig: null, ...o });
    await rejects(invoke('chat_send_group', { members: ['npub1ruim'], text: 'oi', meta: meta({}) }), /inválidos/);
    await rejects(invoke('chat_send_group', { members: [npub], text: 'oi', meta: meta({ call: { url: 'https://evil.example/x', mode: 'video' } }) }), /inválida/);
    await rejects(invoke('chat_send_group', { members: [npub], text: 'x', meta: meta({ sig: { call: 'abc', kind: 'hack', to: '' } }) }), /inválido/);
    const id = await invoke('team_create', { name: 'Equipe Teste', me: { npub, name: 'Eu' }, members: [] });
    await invoke('team_channel_create', { team: id, name: 'Design' });
    await invoke('team_accept', { invite: { id: 'conv1dado', name: 'Convidada', channels: [['c1', 'Vendas']] }, from: npub, members: [{ npub, name: 'Eu' }] });
    const teams = await invoke('teams_list');
    const t = teams.find((x) => x.id === id), inv = teams.find((x) => x.id === 'conv1dado');
    assert(t.channels.map((c) => c.name).join() === 'Geral,Design' && inv.channels.length === 2, JSON.stringify(teams));
    await invoke('team_leave', { team: 'conv1dado' });
    assert((await invoke('teams_dismissed')).includes('conv1dado'), 'sair registra recusa');
    return 'chamadas tavola:<id> de vídeo/áudio; convites e sinais inválidos recusados; equipe com canais';
  });

  await step('Agenda: evento pela interface, repetição, lembrete e .ics', async () => {
    const w = await focusApp('Agenda');
    const ag = await waitFor(() => w.querySelector('.ag'), 4000, 'agenda');
    ag.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', metaKey: true, bubbles: true }));
    const dlg = await waitFor(() => document.querySelector('[role=dialog][aria-label="Novo evento"]'), 3000, 'diálogo ⌘N');
    const p = (n) => String(n).padStart(2, '0'), d = new Date(), today = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    dlg.querySelector('[aria-label="Título"]').value = 'Daily do time';
    dlg.querySelector('[aria-label="Data de início"]').value = today; dlg.querySelector('[aria-label="Hora de início"]').value = '09:00';
    dlg.querySelector('[aria-label="Data de término"]').value = today; dlg.querySelector('[aria-label="Hora de término"]').value = '09:15';
    dlg.querySelector('[aria-label="Repetir"]').value = 'daily';
    [...dlg.querySelectorAll('button')].find((b) => b.textContent === 'Salvar').click();
    await waitFor(() => !document.querySelector('[role=dialog][aria-label="Novo evento"]'), 3000, 'diálogo fecha');
    const end = new Date(d.getTime() + 7 * 864e5), to = `${end.getFullYear()}-${p(end.getMonth() + 1)}-${p(end.getDate())}T00:00`;
    const occ = await invoke('agenda_range', { from: today + 'T00:00', to });
    assert(occ.filter((o) => o.title === 'Daily do time').length === 7, `ocorrências: ${occ.length}`);
    await invoke('reminder_save', { reminder: { id: 0, title: 'Pagar a luz', at: today + 'T18:00', done: false, notes: '' } });
    assert((await invoke('reminders_list')).some((r) => r.title === 'Pagar a luz'), 'lembrete');
    const ics = await invoke('agenda_export');
    const txt = await invoke('fs_read_text', { path: ics });
    assert(txt.includes('SUMMARY:Daily do time') && txt.includes('RRULE:FREQ=DAILY'), txt.slice(0, 300));
    const n = await invoke('agenda_import', { path: ics });
    assert(n >= 1, 'importou ' + n);
    await rejects(invoke('agenda_event_save', { event: { id: 0, title: 'x', start: '10/12/2026', end: '', all_day: false, location: '', notes: '', color: '', remind: -1, freq: '', until: '' } }), /inválido/);
    return '7 ocorrências diárias na semana; lembrete; .ics exportado e reimportado';
  });

  await step('Nova agente: organizar com desfazer, duplicatas para a Lixeira e lembrete pelo chat', async () => {
    const mac = await invoke('vault_path').then((p) => p.replace(/\/Documents\/ExcaliburVault$/, ''));
    await invoke('fs_mkdir', { parent: mac, name: 'Desktop' }).catch(() => {});
    await rejects(invoke('org_plan', { dirs: [`${mac}/Desktop`], root: mac }), /Ajustes › Arquivos/); // sem a árvore, não mexe em nada (#242)
    const home = await invoke('selftest_arvore', { modo: 'todo', pastas: [] });
    try {
    await rejects(invoke('org_plan', { dirs: [`${mac}/Desktop`], root: home }), /só mexe nas pastas do Excalibur/);
    await rejects(invoke('org_plan', { dirs: [`${home}/Mesa`], root: `${mac}/Documents` }), /só mexe nas pastas do Excalibur/);
    await rejects(invoke('dup_scan', { dirs: [`${mac}/Desktop`] }), /só mexe nas pastas do Excalibur/);
    await invoke('fs_write_text', { path: `${home}/Mesa/Relatorio.pdf`, content: '%PDF-1.4 teste' });
    await invoke('fs_write_text', { path: `${home}/Mesa/Captura de Tela 2026-01-01 às 10.00.00.png`, content: 'png' });
    const plan = await invoke('org_plan', { dirs: [`${home}/Mesa`], root: home, minAge: 0 });
    assert(plan.length === 2 && plan.some((m) => m.category === 'Documentos › PDFs') && plan.some((m) => m.category === 'Imagens › Capturas de tela'), JSON.stringify(plan));
    await rejects(invoke('org_apply', { moves: [{ ...plan[0], to: `${home}/../fora.pdf` }], root: home }), /inválido|negado/);
    const [batch, n] = await invoke('org_apply', { moves: plan, root: home });
    assert(n === 2, 'moveu ' + n);
    const pdfs = await invoke('fs_list', { path: `${home}/Documentos/PDFs` });
    assert(pdfs.some((e) => e.name === 'Relatorio.pdf'), 'PDF no lugar');
    assert((await invoke('org_undo', { batch })) === 2, 'desfazer');
    const mesa = (await invoke('fs_list', { path: `${home}/Mesa` })).map((e) => e.name);
    assert(mesa.length === 2, 'voltaram para a Mesa: ' + mesa.join(', '));
    const big = 'excalibur '.repeat(300);
    await invoke('fs_write_text', { path: `${home}/Entrada/foto.txt`, content: big });
    await invoke('fs_write_text', { path: `${home}/Mesa/foto cópia.txt`, content: big });
    const groups = await invoke('dup_scan', { dirs: [`${home}/Entrada`, `${home}/Mesa`] });
    const g = groups.find((x) => x.some((f) => f.path.endsWith('foto.txt')));
    assert(g && g.length === 2, JSON.stringify(groups));
    const [k] = await invoke('dup_trash', { choices: [{ keep: g[0].path, remove: [g[1].path] }] });
    assert(k === 1 && (await invoke('trash_list')).some((t) => t.name.startsWith('foto')), 'cópia na Lixeira');
    const [k2] = await invoke('dup_trash', { choices: [{ keep: g[0].path, remove: [g[0].path] }] });
    assert(k2 === 0, 'nunca remove a cópia mantida');
    } finally { await invoke('selftest_arvore', { modo: null, pastas: [] }); }
    const w = await focusApp('Nova');
    const inp = await waitFor(() => w.querySelector('.ai-in textarea'), 4000, 'chat da Nova');
    inp.value = 'me lembra de regar as plantas amanhã às 8h';
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    // sem modelo com ferramentas: cartão do leitor offline; com modelo: o agente cria direto (com Desfazer)
    const st = await invoke('ai_status').catch(() => ({ reachable: false, models: [] }));
    const { escolher, bilhoes } = await import('../ai/nova-modelos.js');
    const agentOn = st.reachable && bilhoes(w.querySelector('select[aria-label="Modelo"]')?.value || escolher(st.models, inp.value)) >= 3;
    if (!agentOn) {
      const card = await waitFor(() => w.querySelector('.nv-intent'), 3000, 'cartão de confirmação');
      [...card.querySelectorAll('button')].find((b) => b.textContent === 'Criar').click();
    }
    let made = false;
    for (let i = 0; i < (agentOn ? 600 : 30) && !made; i++) { made = (await invoke('reminders_list')).some((r) => /plantas/i.test(r.title) && r.at.endsWith('T08:00')); if (!made) await sleep(100); }
    assert(made, `lembrete criado pelo chat (${agentOn ? 'agente' : 'leitor offline'}): ${JSON.stringify(await invoke('reminders_list'))}`);
    return `2 arquivos organizados e desfeitos; 1 duplicata na Lixeira; lembrete criado pelo chat (${agentOn ? 'agente com modelo' : 'leitor offline'})`;
  });

  await step('Nuvem: serviços viram pastas no Acervo', async () => {
    const home = await invoke('vault_path').then((p) => p.replace(/\/Documents\/ExcaliburVault$/, ''));
    const mk = async (parent, ...names) => { let p = parent; for (const n of names) { await invoke('fs_mkdir', { parent: p, name: n }).catch(() => {}); p += '/' + n; } return p; };
    const icloud = await mk(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs');
    await mk(home, 'Library', 'CloudStorage', 'GoogleDrive-teste@exemplo.com');
    await invoke('fs_write_text', { path: icloud + '/no iCloud.txt', content: 'oi' });
    const list = await invoke('cloud_providers');
    const found = list.filter((p) => p.mode === 'pasta').map((p) => p.id + ':' + p.account);
    assert(found.includes('icloud:') && found.includes('gdrive:teste@exemplo.com'), JSON.stringify(found));
    assert(list.some((p) => p.id === 'onedrive' && p.mode === 'ausente'), 'serviços ausentes listados');
    document.querySelectorAll('#windows .win[aria-label="Acervo"] .win-ctl .c').forEach((b) => b.click());
    await sleep(300);
    const w = await focusApp('Acervo');
    const item = await waitFor(() => [...w.querySelectorAll('.ac-lugar')].find((x) => x.textContent.startsWith('iCloud Drive')), 4000, 'iCloud Drive na seção Nuvem');
    item.click();
    await waitFor(() => w.textContent.includes('no iCloud.txt'), 4000, 'arquivo do iCloud listado');
    return 'iCloud Drive e Google Drive (com a conta) na seção Nuvem; pasta abre no Acervo';
  });

  await step('Protocolo asset: arquivo da home só carrega depois de liberado (files::scoped), pastas proibidas recusadas', async () => {
    const T = window.__TAURI__;
    const home = (await invoke('fs_places'))[0].path;
    const alvo = `${home}/Documents/escopo/fechado.mp4`; // fora das pastas da biblioteca do Taliesin, que libera os filmes dela para as miniaturas
    const carrega = (src) => new Promise((ok) => {
      const v = document.createElement('video'); v.muted = true; v.preload = 'metadata';
      const fim = (r) => { v.removeAttribute('src'); v.load(); ok(r); };
      v.onloadedmetadata = () => fim(true); v.onerror = () => fim(false); setTimeout(() => fim(false), 6000);
      v.src = src;
    });
    assert(!(await carrega(T.core.convertFileSrc(alvo))), 'arquivo da home carregou SEM ser liberado (escopo aberto demais)');
    const p = await invoke('asset_liberar', { path: alvo, pasta: false });
    assert(await carrega(T.core.convertFileSrc(p)), 'arquivo liberado não carregou');
    await rejects(invoke('asset_liberar', { path: `${home}/.ssh/id_ed25519`, pasta: false }), /.+/);
    return 'fechado antes, aberto depois de liberar; .ssh recusado';
  });

  await step('Taliesin: abrir pelo Acervo, tocar, fila da pasta, próxima faixa, histórico e formato sem suporte', async () => {
    const home = (await invoke('fs_places'))[0].path;
    const dir = `${home}/Musica-teste`;
    await invoke('fs_mkdir', { parent: home, name: 'Musica-teste' }).catch(() => {});
    await invoke('selftest_make_wav', { path: `${dir}/faixa 2.wav`, secs: 1.2 });
    await invoke('selftest_make_wav', { path: `${dir}/faixa 10.wav`, secs: 1.2 });
    await invoke('fs_write_text', { path: `${dir}/Filme.mkv`, content: 'não é vídeo' });
    await invoke('fs_write_text', { path: `${dir}/Filme.srt`, content: '1\n00:00:01,000 --> 00:00:02,000\nOlá\n' });
    const fila = await invoke('tl_scan', { dir });
    assert(fila.map((p) => p.split('/').pop()).join('|') === 'faixa 2.wav|faixa 10.wav|Filme.mkv', `ordem da pasta: ${fila}`);
    const info = await invoke('tl_info', { path: `${dir}/Filme.mkv` });
    assert(info.kind === 'video' && info.subs.some((p) => p.endsWith('Filme.srt')), JSON.stringify(info));
    await rejects(invoke('tl_info', { path: `${home}/.ssh/id_rsa` }), /./);
    await rejects(window.__TAURI__.core.invoke('tl_snapshot', new Uint8Array([1, 2, 3]), { headers: { 'x-nome': 'x' } }), /inválida/);
    const wm = await import('../windows/wm.js');
    wm.ctxBase.openFile(`${dir}/faixa 2.wav`);
    const w = await waitFor(() => focusedWin()?.getAttribute('aria-label') === 'Taliesin' && focusedWin(), 4000, 'janela do Taliesin');
    const v = await waitFor(() => w.querySelector('.tl video.tl-video'), 4000, 'player carregado');
    // fila: a pasta inteira, para testar "próxima faixa"
    const mod = await import('../media/taliesin.js'); mod.onOpen({ payload: { path: `${dir}/faixa 2.wav` } });
    await sleep(300);
    if (v.paused) w.querySelector('.tl-b.grande').click(); // se o WebKit exigir um clique para tocar
    let t0 = 0; for (let i = 0; i < 30 && !(v.currentTime > 0.3); i++) { await sleep(100); t0 = v.currentTime; }
    const tocou = v.currentTime;
    assert(tocou > 0.3, `não tocou: currentTime=${t0} paused=${v.paused} erro=${v.error?.code}`);
    assert(w.querySelector('.tl.musica'), 'arquivo de áudio deveria abrir no modo música');
    // espaço pausa
    w.querySelector('.tl').dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    await waitFor(() => v.paused, 2000, 'espaço pausa');
    // o próprio app grava a posição ao pausar (faixa de 1,2 s: perto do fim conta como vista, posição 0)
    let h = [];
    for (let i = 0; i < 20 && !h.some((x) => x.path.endsWith('faixa 2.wav')); i++) { await sleep(100); h = await invoke('tl_history'); }
    assert(h.some((x) => x.path.endsWith('faixa 2.wav') && x.kind === 'audio' && x.dur > 1), `histórico automático: ${JSON.stringify(h)}`);
    await sleep(300);
    await invoke('tl_history_save', { path: `${dir}/faixa 2.wav`, pos: 30, dur: 100 });
    h = await invoke('tl_history');
    assert(h.some((x) => x.path.endsWith('faixa 2.wav') && x.pos === 30), `continuar de onde parou: ${JSON.stringify(h)}`);
    // formato sem suporte: aviso honesto, nada "tocando"
    mod.onOpen({ payload: { path: `${dir}/Filme.mkv` } });
    await waitFor(() => /não é reproduzido|inválido|danificado/.test(w.querySelector('.tl-musica')?.textContent || ''), 5000, 'aviso de formato sem suporte (MKV falso)');
    return `tocou ${tocou.toFixed(1)} s; pasta em ordem natural; histórico; MKV falso com aviso; caminhos fora do escopo e PNG falso recusados`;
  });

  await step('Taliesin: miniplayer sempre à frente ao minimizar, comanda o player e a música não para', async () => {
    const home = (await invoke('fs_places'))[0].path, dir = `${home}/Mini-teste`;
    await invoke('fs_mkdir', { parent: home, name: 'Mini-teste' }).catch(() => {});
    for (const n of ['um', 'dois']) await invoke('selftest_make_wav', { path: `${dir}/${n}.wav`, secs: 9 });
    const wm = await import('../windows/wm.js'), mod = await import('../media/taliesin.js');
    wm.ctxBase.openFile(`${dir}/um.wav`);
    const w = await waitFor(() => focusedWin()?.getAttribute('aria-label') === 'Taliesin' && focusedWin(), 4000, 'janela do Taliesin');
    const v = await waitFor(() => w.querySelector('video.tl-video'), 4000, 'player');
    await waitFor(() => mod.player(), 4000, 'player montado');
    await mod.player().tocar([`${dir}/um.wav`, `${dir}/dois.wav`]);
    await waitFor(() => v.currentTime > 0.2 && !v.paused, 5000, 'tocando');
    const id = mod.player().janela, mini = (x = {}) => invoke('selftest_mini', { clicar: null, minimizar: null, ...x });
    assert(!(await mini()).aberto, 'miniplayer aberto sem pedir');
    wm.minimize(id);
    await waitFor(async () => (await mini()).topo, 5000, 'miniplayer à vista e sempre à frente');
    assert(!v.paused, 'minimizar parou a música');
    await sleep(900); // a página da janelinha carrega e recebe o estado
    await mini({ clicar: 'Pausar' }); await waitFor(() => v.paused, 3000, 'Pausar no miniplayer');
    await sleep(200); await mini({ clicar: 'Reproduzir' }); await waitFor(() => !v.paused, 3000, 'Reproduzir no miniplayer');
    await mini({ clicar: 'Próximo' }); await waitFor(() => mod.player().estado().tocando?.path.endsWith('dois.wav') && !v.paused, 4000, 'Próximo no miniplayer');
    await mini({ clicar: 'Voltar ao Taliesin' });
    await waitFor(async () => !(await mini()).aberto && !w.classList.contains('min'), 4000, 'voltou ao Taliesin e fechou o miniplayer');
    // o Excalibur inteiro minimizado: continua tocando e passa de faixa
    await mod.player().tocar([`${dir}/um.wav`, `${dir}/dois.wav`]); await waitFor(() => v.currentTime > 0.2 && !v.paused, 4000, 'tocando de novo');
    await mini({ minimizar: true });
    await waitFor(async () => (await mini()).minimizada, 4000, 'Excalibur minimizado');
    await waitFor(() => mod.player().estado().tocando?.path.endsWith('dois.wav') && v.currentTime > 0.3 && !v.paused, 15000, 'passou de faixa com o Excalibur minimizado');
    if (!(await mini()).aberto) await mod.player().mini.abrir({ porConta: true, seMinimizada: true }); // a compilação de teste desliga o aviso de janela escondida do WebKit
    assert((await mini()).topo, 'miniplayer não abriu com o Excalibur minimizado');
    await mini({ minimizar: false });
    await waitFor(async () => !(await mini()).minimizada, 4000, 'Excalibur de volta');
    await mini({ clicar: 'Fechar o miniplayer (a música continua)' });
    await waitFor(async () => !(await mini()).aberto, 3000, 'miniplayer fechado');
    assert(!v.paused, 'fechar o miniplayer parou a música');
    v.pause();
    return 'abre ao minimizar, fica à frente, pausa, toca, passa de faixa e volta; com o Excalibur minimizado a fila segue';
  });

  await step('Taliesin: vídeo MP4 toca com imagem', async () => {
    const home = (await invoke('fs_places'))[0].path;
    const mp4 = `${home}/Movies/amostra.mp4`;
    const ok = await invoke('tl_info', { path: mp4 }).catch((e) => String(e));
    assert(typeof ok === 'object', `amostra não encontrada (tools/selftest.sh copia uma do macOS): ${ok}`);
    const mod = await import('../media/taliesin.js'); mod.onOpen({ payload: { path: mp4 } });
    const w = await waitFor(() => focusedWin()?.getAttribute('aria-label') === 'Taliesin' && focusedWin(), 4000, 'janela do Taliesin');
    const v = w.querySelector('video.tl-video');
    for (let i = 0; i < 40 && !(v.videoWidth > 0); i++) await sleep(100);
    assert(v.videoWidth > 0, `sem imagem: readyState=${v.readyState} erro=${v.error?.code} ${v.error?.message || ''} src=${v.currentSrc.slice(0, 60)}`);
    if (v.paused) w.querySelector('.tl-b.grande').click();
    let t = 0; for (let i = 0; i < 30 && !(v.currentTime > 0.3); i++) { await sleep(100); t = v.currentTime; }
    assert(v.currentTime > 0.3, `vídeo não avançou: currentTime=${t} paused=${v.paused}`);
    assert(!w.querySelector('.tl.musica') && getComputedStyle(v).opacity !== '0', 'vídeo escondido pelo modo música');
    // nada pode estar por cima da imagem (o cartão do modo música já cobriu o vídeo com o som tocando)
    const r = v.getBoundingClientRect(), topo = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    assert(topo === v, `algo cobre o vídeo: ${topo?.className || topo?.tagName}`);
    assert(getComputedStyle(w.querySelector('.tl-dica')).display === 'none', 'miniatura da barra aparecendo sem o ponteiro em cima');
    const tocou = v.currentTime;
    v.pause();
    return `${v.videoWidth}×${v.videoHeight}, tocou ${tocou.toFixed(1)} s; imagem sobre imagem ${document.pictureInPictureEnabled ? 'liberada' : 'indisponível'}`;
  });

  await step('Taliesin: vídeo longo e pesado toca sem travar e avança', async () => {
    const home = (await invoke('fs_places'))[0].path, wm = await import('../windows/wm.js'), linhas = [];
    for (const m of ['fim', 'inicio']) {
      const path = `${home}/Documents/escopo/longo-${m}.mp4`;
      const ok = await invoke('tl_info', { path }).catch((e) => String(e));
      assert(typeof ok === 'object', `vídeo longo não foi gerado: ${ok}`);
      await wm.open('player', { payload: { path } }).ready;
      const v = await waitFor(() => { const x = document.querySelector('video.tl-video'); return x?.src.includes(`longo-${m}`) && x.readyState >= 2 && x; }, 10000, `vídeo ${m} carregado`);
      v.muted = true;
      if (v.paused) await v.play();
      let maior = 0, ant = v.currentTime, parado = 0, coberta = 0, pausas = 0;
      const contaPausa = () => { pausas++; }; v.addEventListener('pause', contaPausa);
      const t0 = performance.now(), medir = async (seg) => {
        for (const fim = performance.now() + seg * 1000; performance.now() < fim;) {
          await sleep(200);
          if (document.hidden) coberta += 0.2;
          if (v.currentTime === ant) { parado += 0.2; maior = Math.max(maior, parado); } else parado = 0;
          ant = v.currentTime;
        }
      };
      await medir(15);
      const tocou = v.currentTime;
      linhas.push(`${m}: ${tocou.toFixed(1)} s em ${((performance.now() - t0) / 1000).toFixed(1)} s, maior parada ${maior.toFixed(1)} s`);
      assert(tocou > 13 && maior < 1, `travou (${linhas.at(-1)}; readyState=${v.readyState} rede=${v.networkState} janela coberta ${coberta.toFixed(1)} s, pausas ${pausas}, pausado ${v.paused}, carregado até ${v.buffered.length ? v.buffered.end(v.buffered.length - 1).toFixed(1) : 0})`);
      v.currentTime = 30; maior = parado = 0; await medir(4);
      assert(v.currentTime > 32.5, `depois de avançar para 30 s parou em ${v.currentTime.toFixed(1)} (readyState=${v.readyState} janela coberta ${coberta.toFixed(1)} s, pausas ${pausas}, pausado ${v.paused})`);
      v.removeEventListener('pause', contaPausa); v.pause();
    }
    return linhas.join('; ') + '; avanço para 30 s ok';
  });

  await step('Taliesin: voltar à biblioteca mantém o vídeo tocando em miniatura, e uma parada sozinha é retomada', async () => {
    const home = (await invoke('fs_places'))[0].path, wm = await import('../windows/wm.js');
    localStorage.removeItem('excalibur.taliesin.paradas');
    const w = wm.open('player', { payload: { path: `${home}/Documents/escopo/longo-inicio.mp4` } }); await w.ready;
    const tl = await waitFor(() => document.querySelector('.tl.video.tocando'), 8000, 'vídeo aberto no player');
    const v = tl.querySelector('video.tl-video'); v.muted = true;
    await waitFor(() => v.readyState >= 2, 8000, 'vídeo carregado');
    if (v.paused) await v.play();
    await sleep(800);
    tl.querySelector('.tl-voltar').click(); await sleep(400);
    await waitFor(() => v.getBoundingClientRect().width > 200, 4000, 'janela assentada').catch(() => {}); // a medida no meio de uma animação da janela sai reduzida
    const a = v.currentTime, q = v.getBoundingClientRect(), b = tl.getBoundingClientRect();
    await sleep(900);
    assert(!v.paused && v.currentTime > a + 0.4, `vídeo parou ao voltar (${a} → ${v.currentTime})`);
    assert(q.width > 200 && q.width < 300 && q.right <= b.right && q.bottom < tl.querySelector('.tl-osc').getBoundingClientRect().top, `miniatura fora do lugar: ${JSON.stringify(q)}`);
    assert(tl.querySelector('.tl-biblio').getBoundingClientRect().width > 300, 'a biblioteca não apareceu');
    tl.querySelector('.tl-palco').click(); await sleep(200);
    assert(tl.classList.contains('tocando') && !v.paused, 'clicar na miniatura deveria abrir o player sem pausar');
    // janela coberta: o macOS pausa vídeo sem som; ao voltar ele continua sozinho, e a pausa de quem assiste fica
    const cobrir = (x) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => x }); };
    try {
      cobrir(true); v.pause(); await sleep(250); cobrir(false); document.dispatchEvent(new Event('visibilitychange'));
      await waitFor(() => !v.paused, 3000, 'continuar depois de coberta');
      v.pause(); await sleep(250); document.dispatchEvent(new Event('visibilitychange')); await sleep(300);
      assert(v.paused, 'a pausa de quem assiste deveria ficar');
    } finally { delete document.hidden; }
    await v.play();
    // simula o relógio do WebKit congelado: o vigia tem de recarregar o arquivo no mesmo ponto
    await sleep(2200);
    const ponto = v.currentTime;
    Object.defineProperty(v, 'currentTime', { configurable: true, get: () => ponto, set: () => {} });
    try { await waitFor(() => /\?r=1$/.test(v.src), 9000, 'o vigia recarregar o arquivo').catch((e) => { throw new Error(`${e.message} (janela coberta: ${document.hidden}, pausado: ${v.paused}, app em foco: ${document.hasFocus()}, fonte ${v.src.slice(-14)}, buscando ${v.seeking}, janela de cima ${wm.topVisible()?.appId}, paradas ${localStorage.getItem('excalibur.taliesin.paradas')})`); }); } finally { delete v.currentTime; }
    await waitFor(() => !v.paused && v.readyState >= 3 && v.currentTime > ponto, 8000, `retomar em ${ponto.toFixed(1)} s`);
    assert(v.currentTime < ponto + 8, `voltou no ponto errado: ${v.currentTime}`);
    const anot = JSON.parse(localStorage.getItem('excalibur.taliesin.paradas') || '[]');
    assert(anot.length === 1 && anot[0].motivo === 'relogio' && anot[0].tipo === 'mp4' && !JSON.stringify(anot).includes('longo'), `anotação: ${JSON.stringify(anot)}`);
    v.pause(); await sleep(1300);
    return `miniatura de ${Math.round(q.width)} px tocando; parada simulada em ${ponto.toFixed(1)} s retomada`;
  });

  await step('Taliesin: biblioteca varre Música e Filmes, busca, editor grava etiquetas no arquivo e a fila recebe e reordena por arrastar', async () => {
    const home = (await invoke('fs_places'))[0].path;
    await invoke('fs_mkdir', { parent: home, name: 'Music' }).catch(() => {});
    await invoke('fs_mkdir', { parent: `${home}/Music`, name: 'Autoteste' }).catch(() => {});
    for (const n of ['01 Alfa', '02 Beta', '03 Gama']) await invoke('selftest_make_wav', { path: `${home}/Music/Autoteste/${n}.wav`, secs: 1.5 });
    const pastas = await invoke('tl_folders');
    assert(pastas.some((x) => x.path.endsWith('/Music') && x.kind === 'musica') && pastas.some((x) => x.path.endsWith('/Movies') && x.kind === 'filmes'), `pastas padrão: ${JSON.stringify(pastas)}`);
    await rejects(invoke('tl_folder_add', { path: `${home}/.ssh`, kind: 'musica' }), /./);
    // a varredura roda em fundo (o Taliesin aberto já começou uma); repete até as três faixas aparecerem
    let faixas = [];
    for (let i = 0; i < 60 && faixas.length < 3; i++) { await invoke('tl_lib_scan'); await sleep(250); faixas = await invoke('tl_lib_list', { filtro: { kind: 'audio', ordem: 'titulo' } }); faixas = faixas.filter((x) => x.path.includes('/Autoteste/')); }
    assert(faixas.length === 3 && faixas.map((x) => x.title).join(',') === 'Alfa,Beta,Gama' && faixas[0].track === 1, `faixas: ${JSON.stringify(faixas.map((x) => [x.title, x.track]))}`);
    const filmes = await invoke('tl_lib_list', { filtro: { kind: 'video' } });
    const mkv = filmes.find((x) => x.path.endsWith('Filme do Autoteste.mkv'));
    assert(filmes.some((x) => x.path.endsWith('amostra.mp4') && x.playable === 1), `filmes: ${filmes.map((x) => x.path.split('/').pop())}`);
    assert(!mkv || mkv.playable === 2, `MKV deveria ir para conversão: ${JSON.stringify(mkv)}`);
    // interface: Todas as faixas, busca ao vivo
    const wm = await import('../windows/wm.js'); wm.open('player');
    const win = await waitFor(() => [...document.querySelectorAll('#windows .win')].find((x) => x.querySelector('.tl .tl-biblio')), 4000, 'janela do Taliesin com a biblioteca');
    const mod = await import('../media/taliesin.js');
    mod.player().biblioteca();
    [...win.querySelectorAll('.tl-lado-i')].find((b) => b.textContent === 'Músicas').click();
    await waitFor(() => win.querySelectorAll('.tl-faixa').length >= 3, 4000, 'linhas da lista de faixas');
    setInput(win.querySelector('.tl-busca'), 'gama');
    await waitFor(() => { const l = [...win.querySelectorAll('.tl-faixa')]; return l.length === 1 && l[0].textContent.includes('Gama'); }, 3000, 'busca ao vivo filtra para Gama');
    setInput(win.querySelector('.tl-busca'), '');
    await waitFor(() => win.querySelectorAll('.tl-faixa').length >= 3, 3000, 'busca limpa');
    // editor de etiquetas pelo menu de contexto, gravando no arquivo (com confirmação)
    const alfa = [...win.querySelectorAll('.tl-faixa')].find((x) => x.textContent.includes('Alfa'));
    const r = alfa.getBoundingClientRect();
    alfa.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 30, clientY: r.top + 5 }));
    (await waitFor(() => [...document.querySelectorAll('.menu .it')].find((x) => x.textContent.startsWith('Editar etiquetas')), 2000, 'menu Editar etiquetas')).click();
    const ed = await waitFor(() => document.querySelector('.tl-ed'), 4000, 'editor de etiquetas');
    setInput(ed.querySelector('#tl-ed-artist'), 'Banda do Autoteste');
    setInput(ed.querySelector('#tl-ed-genre'), 'Teste');
    [...ed.querySelectorAll('button')].find((b) => b.textContent.startsWith('Gravar nos arquivos')).click();
    (await waitFor(() => [...document.querySelectorAll('button.btn.primary')].find((b) => b.textContent === 'Gravar'), 2000, 'confirmação de gravar no arquivo')).click();
    await waitFor(() => !document.querySelector('.tl-ed'), 5000, 'editor fecha depois de gravar');
    const [d] = await invoke('tl_media_get', { ids: [faixas[0].id] });
    assert(d.grava === 'arquivo' && d.campos.artist === 'Banda do Autoteste' && d.campos.genre === 'Teste', `etiquetas: ${JSON.stringify(d)}`);
    const gens = await invoke('tl_lib_groups', { kind: 'audio', by: 'genre' });
    assert(gens.some((g) => g.nome === 'Teste'), `gênero no agrupamento: ${gens.map((g) => g.nome)}`);
    // fila: toca as três; arrasta Gama da biblioteca para o topo; ⌥↓ reordena; Delete tira
    await mod.player().tocar(faixas.map((x) => ({ path: x.path, title: x.title, dur: x.dur, kind: 'audio', id: x.id, playable: 1 })), 0);
    await sleep(300);
    win.querySelector('video.tl-video').pause();
    const titulos = () => [...win.querySelectorAll('.tl-fila-lista li[data-k] .tx .t')].map((x) => x.textContent).join(',');
    if (!win.querySelector('.tl.com-fila')) win.querySelector('.tl-osc [aria-label="Fila"]').click(); // a fila começa fechada
    await waitFor(() => titulos() === 'Alfa,Beta,Gama', 3000, `fila inicial (${titulos()})`);
    const fila = win.querySelector('.tl-fila'), primeiro = fila.querySelector('li[data-k="0"]').getBoundingClientRect();
    const dt = new DataTransfer();
    dt.setData('application/x-taliesin', JSON.stringify([{ path: faixas[2].path, title: 'Gama', dur: faixas[2].dur, kind: 'audio', playable: 1 }]));
    const ev = (tipo) => new DragEvent(tipo, { bubbles: true, cancelable: true, clientX: primeiro.left + 20, clientY: primeiro.top + 2, dataTransfer: dt });
    fila.querySelector('li[data-k="0"]').dispatchEvent(ev('dragover'));
    fila.querySelector('li[data-k="0"]').dispatchEvent(ev('drop'));
    await waitFor(() => titulos() === 'Gama,Alfa,Beta,Gama', 3000, `arrastar para o topo (${titulos()})`);
    const b0 = fila.querySelector('li[data-k="0"] .tl-fila-item');
    b0.focus(); b0.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }));
    await waitFor(() => titulos() === 'Alfa,Gama,Beta,Gama', 3000, `⌥↓ reordena (${titulos()})`);
    fila.querySelector('li[data-k="3"] .tl-fila-item').dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    await waitFor(() => titulos() === 'Alfa,Gama,Beta', 3000, `Delete tira da fila (${titulos()})`);
    assert(/3 itens · /.test(fila.querySelector('.tl-fila-total').textContent), `duração total: ${fila.querySelector('.tl-fila-total').textContent}`);
    assert(fila.querySelector('li.atual .tx .t')?.textContent === 'Alfa', 'o item tocando continua marcado depois de reordenar');
    return `3 faixas varridas, ${filmes.length} filme(s)${mkv ? ' (MKV marcado para conversão)' : ''}; busca; etiquetas gravadas no WAV; fila: arrastar, ⌥↓ e Delete`;
  });

  await step('Taliesin: MKV (H.264 + AAC) convertido para MP4 no cache e tocando com imagem', async () => {
    const home = (await invoke('fs_places'))[0].path;
    const path = `${home}/Movies/Filme do Autoteste.mkv`;
    const ok = await invoke('tl_info', { path }).catch((e) => String(e));
    assert(typeof ok === 'object', `MKV de amostra não encontrado (tools/selftest.sh monta com tools/mkv-amostra.py): ${ok}`);
    const mod = await import('../media/taliesin.js'); mod.onOpen({ payload: { path } });
    const win = await waitFor(() => [...document.querySelectorAll('#windows .win')].find((x) => x.querySelector('.tl')), 4000, 'janela do Taliesin');
    const v = win.querySelector('video.tl-video');
    for (let i = 0; i < 150 && !(v.videoWidth > 0 && /remux/.test(v.currentSrc)); i++) await sleep(100);
    assert(v.videoWidth > 0 && /remux/.test(v.currentSrc), `MKV sem imagem: ${win.querySelector('.tl-musica')?.textContent || ''} readyState=${v.readyState} erro=${v.error?.code} src=${v.currentSrc.slice(-60)}`);
    if (v.paused) win.querySelector('.tl-b.grande').click();
    let t = 0; for (let i = 0; i < 30 && !(v.currentTime > 0.3); i++) { await sleep(100); t = v.currentTime; }
    assert(v.currentTime > 0.3, `MKV convertido não avançou: currentTime=${t} paused=${v.paused}`);
    const faixasSom = v.audioTracks ? v.audioTracks.length : -1;
    assert(faixasSom !== 0, 'o MP4 convertido ficou sem a faixa de som');
    v.pause();
    // a segunda abertura usa o cache (sem converter de novo)
    const t0 = performance.now(); const r = await invoke('tl_remux', { path }); const ms = performance.now() - t0;
    assert(r.mp4.includes('/remux/'), `cache: ${r.mp4}`);
    return `${v.videoWidth}×${v.videoHeight}, ${faixasSom < 0 ? 'som não inspecionável' : faixasSom + ' faixa(s) de som'}; reabrir do cache em ${Math.round(ms)} ms`;
  });

  await step('Livreiro e Leitor: PDF de 40 páginas abre por blob: (nunca asset://) e o app continua de pé', async () => {
    // Antes, o PDF ia ao <embed> por asset://; o visualizador do WebKit pede pedaços e cancela pedidos, e a resposta do
    // wry a um pedido cancelado derrubava o app (abort). Agora vem da memória (pdf_bytes → blob:).
    const home = (await invoke('fs_places'))[0].path;
    const caminho = `${home}/Documents/Livros/autoteste-paginas.pdf`;
    // PDF mínimo válido, montado aqui (só ASCII: posição em caracteres = posição em bytes)
    const objs = [], kids = [];
    const N = 40;
    objs.push('<< /Type /Catalog /Pages 2 0 R >>');
    objs.push('PAGES');
    objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
    for (let i = 0; i < N; i++) {
      const txt = `BT /F1 36 Tf 72 700 Td (Pagina ${i + 1} do autoteste) Tj ET`;
      objs.push(`<< /Length ${txt.length} >>\nstream\n${txt}\nendstream`);
      objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objs.length} 0 R >>`);
      kids.push(`${objs.length} 0 R`);
    }
    objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${N} >>`;
    let pdf = '%PDF-1.4\n'; const off = [];
    objs.forEach((o, i) => { off.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = pdf.length;
    pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + off.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
    pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    await invoke('fs_mkdir', { parent: `${home}/Documents`, name: 'Livros' }).catch(() => {});
    await invoke('fs_write_text', { path: caminho, content: pdf });
    const wm = await import('../windows/wm.js');
    wm.open('library', { payload: { path: caminho } });
    const w = await waitFor(() => focusedWin()?.getAttribute('aria-label') === 'Livreiro' && focusedWin(), 5000, 'janela do Livreiro');
    const capa = await waitFor(() => [...w.querySelectorAll('.lv-book')].find((b) => (b.title || '').includes('autoteste paginas')), 8000, 'PDF na estante');
    // a capa é a primeira página do PDF, não um desenho genérico (decisão #224)
    if (await invoke('pdf_visor')) await waitFor(() => [...w.querySelectorAll('.lv-book')].find((b) => (b.title || '').includes('autoteste paginas'))?.querySelector('img')?.naturalWidth > 40, 10000, 'capa do PDF na estante');
    // a busca com lupa tem UMA moldura: o campo de dentro não desenha borda nem fundo próprios
    const bi = w.querySelector('.lv-busca input'), cs = bi && getComputedStyle(bi);
    assert(cs && cs.borderTopWidth === '0px' && /rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor), `busca com moldura dupla: borda ${cs?.borderTopWidth}, fundo ${cs?.backgroundColor}`);
    capa.click();
    const emb = await waitFor(() => w.querySelector('embed.lv-pdf'), 8000, 'visualizador de PDF no Livreiro');
    assert(emb.src.startsWith('blob:') && !/asset/.test(emb.src), `PDF do Livreiro por ${emb.src.slice(0, 40)}`);
    await sleep(4000); // o visualizador carrega e pagina; com asset:// era aqui que o app caía
    assert((await invoke('fs_places')).length > 0, 'o app parou de responder');
    w.querySelector('.lv-rhead button[aria-label="Biblioteca"]')?.click();
    // Leitor
    wm.open('reader', { payload: { path: caminho } });
    const r = await waitFor(() => focusedWin()?.getAttribute('aria-label')?.startsWith('Leitor') && focusedWin()?.querySelector('embed[type="application/pdf"][src^="blob:"]') && focusedWin(), 8000, 'PDF no Leitor por blob:');
    await sleep(3000);
    assert((await invoke('fs_places')).length > 0, 'o app parou de responder depois do Leitor');
    r.querySelectorAll('.win-ctl .c').forEach((b) => b.click());
    return `${N} páginas; Livreiro e Leitor por blob:, app de pé depois de 7 s com o visualizador aberto`;
  });

  await step('Livreiro: abrir EPUB, ler o capítulo e marcar um destaque selecionando o texto', async () => {
    const home = (await invoke('fs_places'))[0].path;
    const caminho = `${home}/Documents/Livros/autoteste.epub`;
    (await import('../windows/wm.js')).open('library', { payload: { path: caminho } });
    const w = await waitFor(() => focusedWin()?.getAttribute('aria-label') === 'Livreiro' && focusedWin(), 5000, 'janela do Livreiro');
    const capa = await waitFor(() => [...w.querySelectorAll('.lv-book')].find((b) => (b.title || '').includes('O Livro do Autoteste')), 6000, 'livro na estante');
    capa.click();
    const frame = await waitFor(() => w.querySelector('iframe.lv-frame'), 5000, 'leitor');
    await waitFor(() => frame.contentDocument?.body?.textContent.includes('espada da pedra'), 6000, 'capítulo 1 na tela');
    // seleciona "espada da pedra" e solta o mouse, como o usuário. O capítulo pode ser recarregado logo depois de abrir
    // (restaura a posição): cada tentativa pega o documento ATUAL do iframe.
    let ponto = null;
    for (let k = 0; k < 25 && !ponto; k++) {
      const d = frame.contentDocument;
      const tw = d?.body && d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT);
      let no = null; for (let n = tw?.nextNode(); n; n = tw.nextNode()) if (n.nodeValue.includes('espada da pedra')) { no = n; break; }
      if (no) {
        const i0 = no.nodeValue.indexOf('espada da pedra');
        const r = d.createRange(); r.setStart(no, i0); r.setEnd(no, i0 + 'espada da pedra'.length);
        const sel = d.getSelection(); sel.removeAllRanges(); sel.addRange(r);
        d.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      }
      await sleep(200);
      ponto = w.querySelector('.lv-dot[aria-label="Destacar em amarelo"]');
    }
    assert(ponto, `barra de destaque não apareceu ao selecionar texto (seleção: “${frame.contentDocument?.getSelection()?.toString()}”)`);
    ponto.click();
    const livro = (await invoke('lv_list')).find((b) => b.title === 'O Livro do Autoteste');
    let hl = [];
    for (let k = 0; k < 30 && !hl.length; k++) { await sleep(150); hl = await invoke('lv_highlights', { book: livro.id }); }
    assert(hl.length === 1 && hl[0].text === 'espada da pedra' && hl[0].color === 'amarelo', `destaque: ${JSON.stringify(hl)}`);
    await waitFor(() => frame.contentDocument?.querySelector('mark.lvhl')?.textContent === 'espada da pedra', 5000, 'destaque marcado no texto');
    await invoke('lv_highlight_delete', { id: hl[0].id });
    return `EPUB com ${livro.title}; destaque “espada da pedra” salvo e marcado no texto`;
  });

  await step('Torrents: .torrent local pela interface, confere as peças (100% sem rede) e remover manda os arquivos para a Lixeira', async () => {
    const home = (await invoke('fs_places'))[0].path;
    (await import('../windows/wm.js')).open('torrents');
    const w = await waitFor(() => focusedWin()?.getAttribute('aria-label') === 'Torrents' && focusedWin(), 5000, 'janela dos Torrents');
    const origem = await waitFor(() => w.querySelector('input[aria-label="Origem do torrent"]'), 3000, 'campo de origem');
    origem.value = `${home}/Downloads/autoteste.torrent`;
    byText(w, '.btn', 'Adicionar').click();
    let row;
    for (let i = 0; i < 80; i++) { row = (await invoke('torrent_list')).find((r) => r.name === 'autoteste.bin'); if (row?.finished) break; await sleep(250); }
    assert(row?.finished && Math.round(row.progress) === 100, `não chegou a 100%: ${JSON.stringify(row)} · avisos: ${[...document.querySelectorAll('#toasts .toast')].map((t) => t.textContent).join(' | ')}`);
    (await waitFor(() => w.querySelector('button[aria-label="Remover autoteste.bin"]'), 4000, 'botão Remover')).click();
    (await waitFor(() => byText(document.body, '.btn', 'Remover') && [...document.querySelectorAll(':is(.card, .alerta) .btn')].find((b) => b.textContent === 'Remover'), 3000, 'confirmar remoção')).click();
    (await waitFor(() => [...document.querySelectorAll(':is(.card, .alerta) .btn')].find((b) => b.textContent === 'Mover para a Lixeira'), 3000, 'confirmar Lixeira')).click();
    let lixo = [];
    for (let i = 0; i < 30 && !lixo.length; i++) { await sleep(150); lixo = (await invoke('trash_list')).filter((t) => (t.name || t.original || '').includes('autoteste.bin')); }
    assert(lixo.length, 'arquivo não foi para a Lixeira do Excalibur');
    assert(!(await invoke('torrent_list')).some((r) => r.name === 'autoteste.bin'), 'torrent continua na lista');
    return `96 KB conferidos sem rede; removido com arquivos para a Lixeira (${lixo.length} item)`;
  });

  await step('Camelot › CRM: novo lead pelo formulário, converter em conta/contato/oportunidade e mover a oportunidade no Funil pelo teclado', async () => {
    (await import('../windows/wm.js')).open('hub', { payload: { section: 'leads' } });
    const w = await waitFor(() => focusedWin()?.getAttribute('aria-label') === 'Camelot' && focusedWin()?.querySelector('[data-modulo="crm"]') && focusedWin(), 5000, 'Camelot › CRM');
    const dialogo = (titulo) => waitFor(() => document.querySelector(`[role="dialog"][aria-label="${titulo}"]`), 3000, `diálogo ${titulo}`);
    const preencher = (d, rotulo, valor) => { const i = d.querySelector(`[aria-label="${rotulo}"]`); assert(i, `campo ${rotulo}`); i.value = valor; i.dispatchEvent(new Event('input', { bubbles: true })); };
    const nome = `Lead Autoteste ${Date.now() % 100000}`;
    (await waitFor(() => byText(w, '.btn', 'Novo lead'), 4000, 'botão Novo lead')).click();
    let d = await dialogo('Novo lead');
    preencher(d, 'Nome', nome); preencher(d, 'Empresa', 'Távola Redonda Ltda'); preencher(d, 'E-mail', 'artur@exemplo.com');
    byText(d, '.btn', 'Salvar').click();
    const linha = await waitFor(() => [...w.querySelectorAll('*')].find((n) => n.children.length === 0 && n.textContent === nome), 4000, 'lead na lista');
    linha.click();
    (await waitFor(() => byText(w, '.btn', 'Converter…'), 4000, 'botão Converter')).click();
    d = await dialogo(`Converter ${nome}`);
    preencher(d, 'Valor estimado (R$)', '12.500,00');
    byText(d, '.btn', 'Converter').click();
    let dados;
    for (let i = 0; i < 30; i++) { dados = await invoke('hub_all'); if (dados.opps.some((o) => o.title === 'Távola Redonda Ltda')) break; await sleep(150); }
    const opp = dados.opps.find((o) => o.title === 'Távola Redonda Ltda');
    assert(opp && opp.amount === 1250000, `oportunidade: ${JSON.stringify(opp)}`);
    assert(dados.accounts.some((a) => a.name === 'Távola Redonda Ltda'), 'conta não criada');
    assert(dados.contacts.some((c) => (c.name || `${c.first_name || ''} ${c.last_name || ''}`).includes('Lead Autoteste')), 'contato não criado');
    assert(dados.leads.find((l) => l.name === nome)?.status === 'convertido', 'lead não marcado como convertido');
    byText(w, '.st-nav-btn', 'Funil').click();
    const cartao = await waitFor(() => [...w.querySelectorAll('.hub-card')].find((c) => c.textContent.includes('Távola Redonda Ltda')), 4000, 'cartão no Funil');
    const antes = opp.stage;
    cartao.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    let depois = antes;
    for (let i = 0; i < 30 && depois === antes; i++) { await sleep(150); depois = (await invoke('hub_all')).opps.find((o) => o.id === opp.id).stage; }
    assert(depois !== antes, `seta → não mudou a etapa (${antes})`);
    return `${nome} → conta, contato e oportunidade de R$ 12.500,00; etapa ${antes} → ${depois}`;
  });

  await step('Camelot › Marketing: segmento pela tela com contagem ao vivo, e-mail em blocos, campanha A/B pelo Brevo (de teste, em 127.0.0.1), vencedora, resultados e descadastro', async () => {
    await invoke('bainha_itens').catch(() => invoke('bainha_desbloquear', { mestra: 'senha-mestra-teste', secretKey: null }));
    await invoke('mk_selftest_provider'); // Brevo de mentira: exige rodapé e List-Unsubscribe; devolve entregas, aberturas, cliques e um descadastro
    for (let i = 0; i < 9; i++) await invoke('hub_lead_save', { lead: { id: 0, name: `Pessoa Marketing ${i}`, email: `mk${i}@mkteste.com`, source: 'evento', status: 'novo', company: 'Camelot' } });
    await invoke('mk_settings_save', { sender: { nome: 'Távola Redonda', email: 'contato@tavola.com.br', endereco: 'Rua do Castelo, 1 — Camelot' } });
    (await import('../windows/wm.js')).open('hub', { payload: { section: 'marketing' } });
    const w = await waitFor(() => focusedWin()?.getAttribute('aria-label') === 'Camelot' && focusedWin()?.querySelector('.mk-abas') && focusedWin(), 6000, 'Camelot › Marketing');
    // segmento pela tela: origem = evento E domínio = mkteste.com
    byText(w, '[role="tab"]', 'Segmentos').click();
    (await waitFor(() => byText(w, '.btn', 'Novo segmento'), 3000, 'botão Novo segmento')).click();
    const nome = await waitFor(() => w.querySelector('[aria-label="Nome do segmento"]'), 3000, 'editor de segmento');
    nome.value = 'Autoteste eventos'; nome.dispatchEvent(new Event('input'));
    const valor = await waitFor(() => w.querySelector('.mk-cond select[aria-label="Valor"]'), 3000, 'condição inicial');
    valor.value = 'evento'; valor.dispatchEvent(new Event('change'));
    byText(w, '.btn', '+ Condição').click();
    const campos = await waitFor(() => w.querySelectorAll('.mk-cond select[aria-label="Campo"]').length === 2 && w.querySelectorAll('.mk-cond select[aria-label="Campo"]'), 3000, 'segunda condição');
    campos[1].value = 'dominio'; campos[1].dispatchEvent(new Event('change'));
    const cmp = await waitFor(() => w.querySelectorAll('.mk-cond select[aria-label="Comparação"]')[1], 3000, 'comparação');
    cmp.value = 'igual'; cmp.dispatchEvent(new Event('change'));
    const dom = await waitFor(() => w.querySelectorAll('.mk-cond input[aria-label="Valor"]')[0], 3000, 'valor do domínio');
    dom.value = 'MKTESTE.com'; dom.dispatchEvent(new Event('input'));
    await waitFor(() => /^9 pessoa/.test(w.querySelector('.mk-conta')?.textContent || ''), 4000, `contagem ao vivo = 9 (veio “${w.querySelector('.mk-conta')?.textContent}”)`);
    assert(w.querySelector('.mk-desc').textContent === 'Origem do lead é Evento E Domínio do e-mail é “MKTESTE.com”', w.querySelector('.mk-desc').textContent);
    byText(w, '.btn', 'Salvar').click();
    let d;
    for (let i = 0; i < 30; i++) { d = await invoke('mk_all'); if (d.segments.some((x) => x.name === 'Autoteste eventos')) break; await sleep(150); }
    const seg = d.segments.find((x) => x.name === 'Autoteste eventos');
    assert(seg?.count === 9, `segmento salvo: ${JSON.stringify(seg)}`);
    // e-mails A e B; o editor monta a prévia com o rodapé e aceita bloco novo
    const bloco = (t) => [{ t: 'titulo', texto: `${t}, {{primeiro_nome}}!` }, { t: 'texto', texto: 'Você está convidado.' }, { t: 'botao', texto: 'Confirmar', url: 'https://tavola.com.br/rsvp' }];
    const ea = await invoke('mk_email_save', { email: { id: 0, name: 'Autoteste A', subject: 'Convite, {{primeiro_nome}}', preheader: '', blocks: bloco('Olá') } });
    const eb = await invoke('mk_email_save', { email: { id: 0, name: 'Autoteste B', subject: '{{primeiro_nome}}, guarde a data', preheader: '', blocks: bloco('Oi') } });
    byText(w, '[role="tab"]', 'E-mails').click();
    (await waitFor(() => [...w.querySelectorAll('.op-tr')].find((r) => r.textContent.includes('Autoteste A')), 3000, 'e-mail na lista')).click();
    const frame = await waitFor(() => w.querySelector('.mk-frame[srcdoc]'), 4000, 'prévia do e-mail');
    assert(frame.getAttribute('sandbox') === '' && frame.getAttribute('srcdoc').includes('Descadastrar') && frame.getAttribute('srcdoc').includes('Olá, Maria!'), 'prévia sem rodapé, sem etiqueta trocada ou sem sandbox');
    const antes = w.querySelectorAll('.mk-bloco').length;
    w.querySelector('.mk-peca[aria-label="Adicionar Divisor"]').click();
    await waitFor(() => w.querySelectorAll('.mk-bloco').length === antes + 1, 2000, 'bloco novo pela paleta');
    // campanha A/B (25% cada) enviada pela tela
    const id = await invoke('mk_campaign_save', { campaign: { id: 0, name: 'Autoteste Natal', segment: seg.id, email_a: ea, email_b: eb, ab_pct: 25 } });
    byText(w, '.btn', '‹ Voltar').click();
    byText(w, '[role="tab"]', 'Campanhas').click();
    (await waitFor(() => [...w.querySelectorAll('.op-tr')].find((r) => r.textContent.includes('Autoteste Natal')), 3000, 'campanha na lista')).click();
    (await waitFor(() => byText(w, '.btn', 'Enviar agora…'), 3000, 'Enviar agora')).click();
    (await waitFor(() => [...document.querySelectorAll(':is(.card, .alerta) .btn')].find((b) => b.textContent === 'Enviar'), 3000, 'confirmar envio')).click();
    let st;
    for (let i = 0; i < 60; i++) { st = await invoke('mk_stats', { id }); if (st.total.enviados + st.total.erros === 6 && !st.total.fila) break; await sleep(200); }
    assert(st.a.enviados === 3 && st.b.enviados === 3 && !st.total.erros, `teste A/B: ${JSON.stringify(st.total)} a=${st.a.enviados} b=${st.b.enviados}`);
    (await waitFor(() => byText(w, '.btn', 'Enviar B ao restante…'), 5000, 'botão da vencedora')).click();
    (await waitFor(() => [...document.querySelectorAll(':is(.card, .alerta) .btn')].find((b) => b.textContent === 'Enviar'), 3000, 'confirmar vencedora')).click();
    let c;
    for (let i = 0; i < 60; i++) { c = (await invoke('mk_all')).campaigns.find((x) => x.id === id); if (c.status === 'enviada') break; await sleep(200); }
    assert(c.status === 'enviada' && c.winner === 'b', `campanha: ${c.status} ${c.winner} ${c.last_error}`);
    const novos = await invoke('mk_sync', { id });
    st = await invoke('mk_stats', { id });
    assert(novos > 9 && st.total.enviados === 9 && st.total.entregues === 9 && st.total.aberturas >= 4 && st.total.cliques >= 2 && st.total.descadastros === 1, `resultados: ${novos} ${JSON.stringify(st.total)}`);
    assert(st.b.enviados === 6 && st.links[0]?.[0] === 'https://exemplo.com/oferta', `versão B ou links: ${st.b.enviados} ${JSON.stringify(st.links)}`);
    const sup = await invoke('mk_unsubs_list');
    assert(sup.some(([, m]) => m === 'descadastro'), 'descadastro não entrou na supressão');
    assert((await invoke('mk_count', { rule: seg.rule })) === 8, 'quem saiu continua no segmento');
    const csv = await invoke('mk_report_csv', { what: 'destinatarios', id });
    assert(csv.trim().split('\n').length === 10, 'CSV de destinatários');
    return `9 no segmento; A/B 3+3, B para mais 3; ${novos} eventos; aberturas ${st.total.aberturas}, cliques ${st.total.cliques}; 1 descadastro suprimido`;
  });

  await step('Albion: Ctrl duas vezes abre e fecha; ⌘ duas vezes também; ⌘C não conta', async () => {
    // decisão #195: mesma regra do Shift duas vezes (toques curtos, sozinhos, mesma tecla)
    const toque = async (key) => { dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); await sleep(40); dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true })); await sleep(60); };
    document.getElementById('notch')?.remove();
    await sleep(450);
    // com o Mac ocupado, os 40 ms do toque simulado passam dos 300 ms da regra: tenta de novo, sem afrouxar a regra
    const duas = async (key, pronto, oque) => { for (let i = 0; i < 4; i++) { await toque(key); await toque(key); if (await waitFor(pronto, 1500, oque).catch(() => null)) return; await sleep(450); } throw new Error(oque); };
    await duas('Control', () => document.getElementById('notch'), 'Ctrl Ctrl abriu a Albion');
    await sleep(450);
    await duas('Control', () => !document.getElementById('notch'), 'Ctrl Ctrl fechou a Albion');
    await sleep(450);
    await duas('Meta', () => document.getElementById('notch'), '⌘ ⌘ abriu a Albion');
    await sleep(450);
    await duas('Control', () => !document.getElementById('notch'), 'fechou de novo');
    await sleep(450);
    dispatchEvent(new KeyboardEvent('keydown', { key: 'Meta', bubbles: true })); dispatchEvent(new KeyboardEvent('keydown', { key: 'c', metaKey: true, bubbles: true }));
    dispatchEvent(new KeyboardEvent('keyup', { key: 'Meta', bubbles: true })); await sleep(60);
    await toque('Meta'); await sleep(300);
    assert(!document.getElementById('notch'), '⌘C seguido de ⌘ abriu a Albion');
    return 'Ctrl Ctrl e ⌘ ⌘ alternam a Albion; ⌘C no meio não dispara';
  });

  await step('Rede: liga o módulo, varre a rede local de verdade, acha o roteador e este Mac, apelida, registra e lê o tráfego', async () => {
    await invoke('rede_configurar', { ativo: true });
    const e = await invoke('rede_estado');
    if (e.erro) { await invoke('rede_configurar', { ativo: false }); return `sem rede neste computador (${e.erro})`; }
    let r = null, semPermissao = '';
    try { r = await invoke('rede_varrer', {}); } catch (er) { semPermissao = String(er); } // antes da janela: com varredura recente ela não varre de novo
    (await import('../windows/wm.js')).open('rede');
    const w = await waitFor(() => focusedWin()?.getAttribute('aria-label') === 'Rede' && focusedWin(), 4000, 'janela da Rede');
    if (semPermissao) {
      // o binário do autoteste não é assinado nem tem a permissão de Rede Local: o macOS esconde a tabela de vizinhos.
      // O app tem que dizer isso (nunca mostrar uma rede vazia como se fosse real) e o resto tem que funcionar.
      assert(/Rede Local/.test(semPermissao), `varredura falhou: ${semPermissao}`);
      assert((await invoke('rede_lista')).length === 0, 'gravou aparelhos sem ver a tabela');
      const varrer = await waitFor(() => w.querySelector('.rd-topo .btn.primary'), 4000, 'botão Varrer agora');
      if (!varrer.disabled) varrer.click(); // ao abrir sem varredura recente a janela já varre sozinha
      await waitFor(() => w.querySelector('.rd-aviso')?.textContent.includes('Rede Local'), 6000, 'aviso de permissão na janela');
      const a = await invoke('rede_trafego');
      await new Promise((ok) => setTimeout(ok, 1100));
      const b = await invoke('rede_trafego');
      assert(a.iface === e.interface.nome && b.rx >= a.rx && b.ms > a.ms, `contadores da interface: ${JSON.stringify([a, b])}`);
      [...w.querySelectorAll('.rd-aba')].find((x) => x.textContent === 'Registro').click();
      await waitFor(() => w.textContent.includes('módulo ligado'), 3000, 'registro');
      await invoke('rede_configurar', { ativo: false });
      return `sem permissão de Rede Local neste binário: aviso mostrado, nada gravado; contadores de ${a.iface} ok (${e.interface.cidr})`;
    }
    const l = await invoke('rede_lista');
    const rot = l.find((d) => d.papel === 'roteador'), eu = l.find((d) => d.papel === 'este-mac');
    assert(rot && rot.ip === e.interface.gateway && rot.online, `roteador não achado: ${JSON.stringify(l.map((d) => [d.ip, d.papel]))}`);
    assert(eu && eu.mac === e.interface.mac, 'este Mac não entrou na lista');
    await waitFor(() => w.querySelectorAll('.rd-item').length >= 2, 6000, 'lista na janela');
    const antes = await invoke('rede_apelidar', { mac: rot.mac, apelido: 'Roteador de teste', actor: 'nova' });
    assert((await invoke('rede_lista')).find((d) => d.mac === rot.mac).apelido === 'Roteador de teste', 'apelido não salvo');
    await invoke('rede_apelidar', { mac: rot.mac, apelido: antes, actor: 'nova' });
    const h = await invoke('rede_historico', { mac: rot.mac });
    assert(h.dias.length === 14 && h.sessoes.some(([, f]) => f == null), 'histórico sem sessão aberta');
    const a = await invoke('rede_trafego');
    await new Promise((ok) => setTimeout(ok, 1100));
    const b = await invoke('rede_trafego');
    assert(a.iface === e.interface.nome && b.rx >= a.rx && b.ms > a.ms, `contadores da interface: ${JSON.stringify([a, b])}`);
    // Nova aponta anomalias com a lista real (o roteador conhecido no IP do gateway não pode virar "roteador mudou") e fica no Registro
    const an = await (await import('../ai/nova-tools.js')).byName.get('rede_anomalias').run({});
    assert(!/O roteador mudou|responde como o roteador/.test(an.text), `falso alarme do roteador: ${an.text}`);
    [...w.querySelectorAll('.rd-aba')].find((x) => x.textContent === 'Registro').click();
    await waitFor(() => w.textContent.includes('varredura') && w.textContent.includes('Nova') && w.textContent.includes('anomalias'), 3000, 'registro com a varredura, a Nova e as anomalias');
    await invoke('rede_configurar', { ativo: false });
    assert((await invoke('rede_lista')).every((d) => !d.online), 'desligar não fechou as sessões');
    return `${r.online} aparelho(s) em ${e.interface.cidr}, roteador ${rot.fabricante || 'sem fabricante conhecido'}; contadores de ${a.iface}`;
  });

  await step('USB: unidade externa (imagem de disco real) aparece, disco interno protegido, formatar com o nome digitado, apagar, ejetar, homologar e histórico', async () => {
    const disco = await invoke('usb_selftest_imagem', { criar: true });
    try {
      let inv = await invoke('usb_inventario');
      const d = inv.discos.find((x) => x.id === disco);
      assert(d && d.protegido == null && d.volumes[0]?.nome === 'AUTOTESTE', `unidade de teste: ${JSON.stringify(inv.discos.map((x) => [x.id, x.protegido, x.volumes.map((v) => v.nome)]))}`);
      assert(!inv.discos.some((x) => x.interno || x.sistema), 'disco interno ou do sistema apareceu na lista');
      // o Rust relê o disco e recusa o interno mesmo que a interface peça
      const interno = await invoke('usb_formatar', { disco: 'disk0', fs: 'exfat', esquema: 'gpt', rotulo: 'X', confirmacao: 'disk0' }).then(() => 'formatou!', (e) => String(e));
      assert(/não está mais conectada|interno|sistema/.test(interno), `disco interno: ${interno}`);
      const errada = await invoke('usb_formatar', { disco, fs: 'exfat', esquema: 'gpt', rotulo: 'X', confirmacao: 'autoteste' }).then(() => 'formatou!', (e) => String(e));
      assert(errada.includes('AUTOTESTE'), `confirmação errada passou: ${errada}`);
      // formatar pela janela: o botão só libera com o nome digitado
      (await import('../windows/wm.js')).open('usb');
      const w = await waitFor(() => focusedWin()?.getAttribute('aria-label') === 'USB' && focusedWin(), 4000, 'janela do USB');
      (await waitFor(() => [...w.querySelectorAll('.ub-aba')].find((b) => b.textContent === 'Unidades'), 4000, 'aba Unidades')).click();
      const fmt = await waitFor(() => [...w.querySelectorAll('.ub-disco')].find((s) => s.textContent.includes(disco))?.querySelector('.ub-acoes .btn:not(.danger)'), 6000, 'botão Formatar');
      fmt.click();
      const dlg = await waitFor(() => document.querySelector('.ub-dlg'), 3000, 'diálogo de formatar');
      const nome = dlg.querySelector('input[aria-label="Nome da unidade"]'), conf = dlg.querySelector('input[aria-label^="Digite"]'), ok = dlg.querySelector('.btn.danger');
      nome.value = 'Fotos'; nome.dispatchEvent(new Event('input'));
      assert(ok.disabled, 'formatar liberado sem confirmação');
      conf.value = 'AUTOTESTE'; conf.dispatchEvent(new Event('input'));
      assert(!ok.disabled, 'confirmação certa não liberou');
      ok.click();
      let formatada = false;
      for (let i = 0; i < 60 && !formatada; i++) {
        await sleep(500);
        formatada = (await invoke('usb_inventario')).discos.find((x) => x.id === disco)?.volumes.some((v) => v.nome === 'Fotos' && /exfat/i.test(v.fs));
      }
      assert(formatada, 'unidade não ficou formatada como Fotos (exFAT)');
      // apagar com sobrescrita (zeros) pelo comando, com a confirmação nova
      await invoke('usb_apagar', { disco, aleatorio: false, confirmacao: 'Fotos' });
      inv = await invoke('usb_inventario');
      assert(inv.discos.find((x) => x.id === disco)?.volumes.length === 0, 'apagar deixou volume');
      await invoke('usb_formatar', { disco, fs: 'fat32', esquema: 'mbr', rotulo: 'pen', confirmacao: disco });
      assert((await invoke('usb_inventario')).discos.find((x) => x.id === disco)?.volumes.some((v) => v.nome === 'PEN'), 'FAT32 com nome em maiúsculas');
      await invoke('usb_ejetar', { disco });
      assert(!(await invoke('usb_inventario')).discos.some((x) => x.id === disco), 'ejetar não tirou a unidade');
      await invoke('usb_homologar', { chave: '0781:5581', nome: 'Pendrive de teste', valor: true });
      assert((await invoke('usb_homologados')).some(([k]) => k === '0781:5581'), 'homologação');
      await invoke('usb_homologar', { chave: '0781:5581', nome: 'Pendrive de teste', valor: false });
      const ev = (await invoke('usb_eventos', {})).map((e) => e[2]);
      for (const t of ['formatado', 'apagado', 'ejetado', 'homologado', 'homologação retirada']) assert(ev.includes(t), `histórico sem “${t}”: ${ev.join(', ')}`);
      // Nova: histórico com o resumo certo, e consultar fica no próprio histórico (decisão #161)
      const nh = await (await import('../ai/nova-tools.js')).byName.get('usb_historico').run({ periodo: 'dia' });
      assert(/[1-9]\d* formatações/.test(nh.text) && /[1-9]\d* apagamentos/.test(nh.text), `resumo da Nova: ${nh.text.split('\n')[0]}`);
      assert((await invoke('usb_eventos', {})).some((e) => e[2] === 'consultou histórico' && e[1] === 'nova'), 'consulta da Nova fora do histórico');
      return `${disco}: exFAT “Fotos” pela janela, apagado com zeros, FAT32 MBR “PEN”, ejetado; disco interno recusado; ${inv.aparelhos.length} aparelho(s) USB reais listados`;
    } finally { await invoke('usb_selftest_imagem', { criar: false }).catch(() => {}); }
  });

  await step('Avalon: buscador trocado nos Ajustes vale na tela inicial e na próxima pesquisa', async () => {
    const wm = await import('../windows/wm.js');
    wm.open('settings', { payload: { section: 'geral' } });
    const w = await waitFor(() => [...document.querySelectorAll('#windows .win')].find((x) => x.getAttribute('aria-label') === 'Ajustes' && x.querySelector('select[data-key="search_engine"]')), 5000, 'campo Buscador');
    const trocar = async (id) => { const c = w.querySelector('select[data-key="search_engine"]'); c.value = id; c.dispatchEvent(new Event('change', { bubbles: true })); for (let i = 0; i < 30 && (await invoke('settings_get')).search_engine !== id; i++) await sleep(100); assert((await invoke('settings_get')).search_engine === id, `não salvou ${id}`); };
    const { buscador } = await import('../navigation/buscadores.js');
    try {
      assert(w.querySelectorAll('select[data-key="search_engine"] option').length === 8, 'oito buscadores');
      await trocar('google');
      await waitFor(() => buscador() === 'Google', 2000, 'nome na interface');
      await rejects(invoke('settings_set', { patch: { search_engine: 'altavista' } }), /desconhecido/);
      const t = (await invoke('tab_new', { url: 'excalibur teste' })).tabs.find((x) => x.url.includes('excalibur+teste'));
      assert(t?.url.startsWith('https://www.google.com/search?q=excalibur+teste'), t?.url || 'aba não achada');
      await invoke('tab_close', { id: t.id });
    } finally { await trocar('duckduckgo'); w.querySelector('.win-ctl .c')?.click(); }
    return 'Google pelos Ajustes; pesquisa aberta no Google; volta ao DuckDuckGo';
  });

  await step('Atalho global ⌃⌥Espaço: registrado no sistema ao abrir; o toggle dos Ajustes desliga e religa de verdade', async () => {
    assert(await invoke('atalho_global_estado'), 'atalho não ficou registrado ao abrir (outro app usando ⌃⌥Espaço?)');
    (await import('../windows/wm.js')).open('settings', { payload: { section: 'geral' } });
    const w = await waitFor(() => [...document.querySelectorAll('#windows .win')].find((x) => x.getAttribute('aria-label') === 'Ajustes' && x.querySelector('input[aria-label="Atalho global ⌃⌥Espaço"]')), 5000, 'toggle do atalho');
    const chave = w.querySelector('input[aria-label="Atalho global ⌃⌥Espaço"]');
    assert(chave.checked, 'toggle deveria começar ligado');
    chave.checked = false; chave.dispatchEvent(new Event('change', { bubbles: true }));
    let reg = true; for (let i = 0; i < 20 && reg; i++) { await sleep(100); reg = await invoke('atalho_global_estado'); }
    assert(!reg, 'desligar nos Ajustes não tirou o registro');
    chave.checked = true; chave.dispatchEvent(new Event('change', { bubbles: true }));
    for (let i = 0; i < 20 && !reg; i++) { await sleep(100); reg = await invoke('atalho_global_estado'); }
    assert(reg, 'religar nos Ajustes não registrou de novo');
    return 'registrado; desligado e religado pelos Ajustes (a tecla em si só é testável à mão)';
  });

  await step('Consultas periódicas param com a tela coberta, minimizada ou em outra mesa, e voltam depois', async () => {
    const wm = await import('../windows/wm.js');
    const t = wm.open('torrents'); await t.ready; wm.focus(t.id);
    let n = 0; const cons = wm.soVisivel(t.body, () => { n++; });
    const conta = () => { n = 0; cons(); return n; };
    assert(conta() === 1, `à vista deveria consultar (app escondido: ${document.hidden})`);
    const cima = wm.open('editor'); await cima.ready;
    if (cima.state !== 'max') wm.toggleMax(cima.id);
    assert(conta() === 0, 'coberta por janela maximizada deveria parar');
    wm.minimize(cima.id); assert(conta() === 1, 'descoberta deveria voltar');
    wm.minimize(t.id); assert(conta() === 0, 'minimizada deveria parar');
    wm.restore(t.id); wm.focus(t.id); assert(conta() === 1, 'restaurada deveria voltar');
    const base = wm.espacos().atual, m = wm.novoEspaco(); wm.irParaEspaco(m);
    assert(conta() === 0, 'em outra mesa deveria parar');
    wm.irParaEspaco(base); wm.removerEspaco(m); assert(conta() === 1, 'de volta à mesa deveria voltar');
    await wm.close(cima.id, { force: true }); await wm.close(t.id, { force: true });
    return 'coberta, minimizada e outra mesa: 0 consultas; à vista: volta';
  });

  await step('Espaços e visão geral: janela por espaço, ⌃⌥←/→, Shift duas vezes, teclas e botão da Dock, sem sobrepor, clicar foca, remover espaço devolve as janelas', async () => {
    const wm = await import('../windows/wm.js');
    const tecla = (key, extra = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, altKey: true, bubbles: true, cancelable: true, ...extra }));
    const base = wm.espacos().atual;
    const notas = wm.open('notes'); const acervo = wm.open('files');
    await sleep(300);
    const n = wm.novoEspaco();
    assert(n, 'nova mesa');
    tecla('ArrowRight'); await sleep(120);
    assert(wm.espacos().atual === n, `⌃⌥→ não foi para a mesa nova (${wm.espacos().atual})`);
    assert(notas.el.classList.contains('outra-mesa') && getComputedStyle(notas.el).display === 'none', 'janela da mesa 1 continua visível');
    assert(wm.topVisible() === null, 'topVisible deveria estar vazio numa mesa sem janelas');
    const lixo = wm.open('editor'); await sleep(200); // app de várias janelas: abre uma nova aqui (um app de janela única focaria a existente, na mesa dela)
    assert(lixo.espaco === n, 'janela nova deveria nascer na mesa atual');
    await sleep(300);
    tecla('ArrowLeft'); await sleep(120);
    assert(wm.espacos().atual === base && !notas.el.classList.contains('outra-mesa') && lixo.el.classList.contains('outra-mesa'), '⌃⌥← não voltou');
    tecla('ArrowUp'); await sleep(400);
    const visao = document.getElementById('visao');
    assert(visao, 'visão geral não abriu'); await waitFor(() => getComputedStyle(document.getElementById('menubar')).visibility === 'hidden', 2000, 'a Albion some na visão geral (#240)');
    assert(visao.querySelectorAll('.mesa').length === 2, 'faixa deveria mostrar 2 mesas');
    const alvos = [...visao.querySelectorAll('.visao-alvo')].map((b) => b.getBoundingClientRect());
    const vis = wm.list().filter((w) => w.state !== 'min' && w.espaco === base).length;
    assert(alvos.length === vis, `alvos ${alvos.length} ≠ janelas visíveis ${vis}`);
    for (let i = 0; i < alvos.length; i++) for (let k = i + 1; k < alvos.length; k++) {
      const a = alvos[i], b = alvos[k];
      assert(!(a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1), 'miniaturas sobrepostas');
    }
    assert(/scale\(0?\.\d+/.test(notas.el.style.transform), `janela não encolheu: ${notas.el.style.transform}`);
    assert(wm.overlayActive(), 'visão geral deveria esconder as páginas nativas');
    wm.moverParaEspaco(acervo.id, n); await sleep(100);
    assert(visao.querySelectorAll('.visao-alvo').length === vis - 1, 'mover para outra mesa não tirou a janela da visão');
    const alvoNotas = [...visao.querySelectorAll('.visao-alvo')].find((b) => b.textContent.includes('Notas'));
    alvoNotas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    await sleep(150);
    assert(!document.getElementById('visao') && !wm.overlayActive(), 'clicar numa janela deveria fechar a visão geral'); assert(getComputedStyle(document.getElementById('menubar')).visibility === 'visible', 'a Albion deveria voltar');
    assert(wm.focusedWin() === notas && notas.el.style.transform === '', 'janela clicada deveria ficar em foco e no tamanho normal');
    // decisão #131: Shift duas vezes abre; dentro dela → sem modificador troca de mesa; Esc fecha; botão da Dock abre e fecha
    const shift = (tipo) => dispatchEvent(new KeyboardEvent(tipo, { key: 'Shift', shiftKey: tipo === 'keydown', bubbles: true }));
    for (let i = 0; i < 2; i++) { shift('keydown'); shift('keyup'); await sleep(60); }
    await waitFor(() => document.getElementById('visao'), 2000, 'Shift duas vezes abre a visão geral');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })); await sleep(150);
    assert(wm.espacos().atual === n, `→ dentro da visão geral não trocou de mesa (${wm.espacos().atual})`);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await sleep(150);
    assert(!document.getElementById('visao'), 'Esc não fechou a visão geral');
    await sleep(300); // a mesma ação repetida em < 250 ms conta uma vez
    document.querySelector('#dock .dk-visao').click();
    await waitFor(() => document.getElementById('visao'), 2000, 'botão da Dock abre a visão geral');
    await sleep(300);
    document.querySelector('#dock .dk-visao').click(); await sleep(150);
    assert(!document.getElementById('visao'), 'botão da Dock não fechou');
    wm.irParaEspaco(base); await sleep(100);
    wm.removerEspaco(n); await sleep(100);
    assert(wm.espacos().lista.length === 1 && acervo.espaco === base && lixo.espaco === base && !lixo.el.classList.contains('outra-mesa'), 'remover a mesa deveria trazer as janelas');
    for (const w of [notas, acervo, lixo]) await wm.close(w.id, { force: true });
    return `2 mesas, ${vis} miniaturas sem sobrepor`;
  });

  await step('Modo Excalibur: tela cheia de verdade, ⌘Tab abre o alternador das janelas, soltar foca, segurar Esc 2 s sai e devolve o tamanho', async () => {
    const wm = await import('../windows/wm.js');
    const modo = await import('../desktop/modo.js');
    try { localStorage.setItem('exc.modoExcalibur.visto', '1'); } catch { /* sem armazenamento */ }
    const antes = { w: innerWidth, h: innerHeight };
    const a = wm.open('notes'), b = wm.open('files'); await sleep(300);
    wm.focus(b.id); await sleep(50);
    assert(await modo.ligar(true), 'o modo não ligou');
    await waitFor(() => innerWidth >= screen.width - 2 && innerHeight >= screen.height - 2, 4000, `tela cheia (${innerWidth}×${innerHeight} de ${screen.width}×${screen.height})`);
    assert(document.documentElement.classList.contains('modo-excalibur'), 'classe do modo');
    const k = (tipo, key, extra = {}) => dispatchEvent(new KeyboardEvent(tipo, { key, bubbles: true, cancelable: true, ...extra }));
    k('keydown', 'Tab', { metaKey: true }); await sleep(100);
    const painel = document.querySelector('.alt-faixa[role=listbox]');
    assert(painel, '⌘Tab não abriu o alternador');
    const sel = painel.querySelector('[aria-selected=true]');
    assert(sel && /Notas/.test(sel.getAttribute('aria-label')), `a janela anterior deveria vir marcada: ${sel?.getAttribute('aria-label')}`);
    assert(wm.overlayActive(), 'o alternador deveria esconder as páginas nativas');
    k('keyup', 'Meta'); await sleep(100);
    assert(!document.querySelector('.alt-raiz') && wm.focusedWin()?.id === a.id && !wm.overlayActive(), 'soltar ⌘ deveria trazer as Notas');
    // soltar antes da hora: o disco apareceu enchendo, esvazia e o modo continua
    const cheio = () => 100 - parseFloat(getComputedStyle(document.querySelector('.modo-disco .prog')).strokeDashoffset);
    k('keydown', 'Escape'); await waitFor(() => document.querySelector('.modo-disco') && cheio() > 20, 2000, 'disco enchendo');
    const f1 = cheio(); await sleep(400); assert(cheio() > f1 + 5, `o disco não anda: ${f1} e ${cheio()}`);
    assert(wm.overlayActive(), 'as páginas nativas cobririam o disco');
    k('keyup', 'Escape'); await waitFor(() => !document.querySelector('.modo-disco'), 3000, 'disco some ao soltar');
    assert(modo.estaAtivo() && !wm.overlayActive(), 'soltar antes da hora não pode sair do modo');
    k('keydown', 'Escape'); await waitFor(() => !modo.estaAtivo(), 8000, 'sair segurando Esc');
    k('keyup', 'Escape'); await waitFor(() => !document.querySelector('.modo-disco'), 2000, 'disco some ao sair');
    assert(!modo.estaAtivo() && !document.documentElement.classList.contains('modo-excalibur'), 'segurar Esc 2 s não saiu do modo');
    await waitFor(() => Math.abs(innerWidth - antes.w) <= 2 && Math.abs(innerHeight - antes.h) <= 2, 4000, `tamanho de volta (${innerWidth}×${innerHeight}, era ${antes.w}×${antes.h})`);
    k('keydown', 'Tab', { metaKey: true }); await sleep(80);
    assert(!document.querySelector('.alt-raiz'), 'fora do modo, ⌘Tab é do sistema');
    for (const w of [a, b]) await wm.close(w.id, { force: true });
    return `tela cheia ${screen.width}×${screen.height}, volta a ${antes.w}×${antes.h}`;
  });

  await step('Guia: ⌘? abre, primeiros passos conferidos de verdade, busca sem acento, botão abre o app, coluna encolhe', async () => {
    const wm = await import('../windows/wm.js');
    dispatchEvent(new KeyboardEvent('keydown', { key: '?', metaKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    const w = await waitFor(() => focusedWin()?.getAttribute('aria-label') === 'Guia' && focusedWin(), 4000, 'janela do Guia');
    const conta = await invoke('account_get'), cofre = await invoke('bainha_status');
    const esperado = (conta.has_pin ? 1 : 0) + (cofre.existe ? 1 : 0);
    // a primeira pintura sai antes da conferência (assíncrona): espera o número certo
    await waitFor(() => w.querySelector('.gu-prog')?.textContent.startsWith(`${esperado} de 2`), 3000, 'progresso')
      .catch(() => { throw new Error(`progresso "${w.querySelector('.gu-prog')?.textContent}", esperado ${esperado} (senha ${conta.has_pin}, Cofre ${cofre.existe})`); });
    assert(!!w.querySelector('[data-id="senha"]').classList.contains('feito') === !!conta.has_pin, 'marca da senha não bate com a conta');
    const busca = w.querySelector('.gu-busca');
    busca.value = 'ESPAÇOS shift'; busca.dispatchEvent(new Event('input')); // "Mesa, janelas e espaços" (título do tópico) + "Shift" (texto)
    const titulos = [...w.querySelectorAll('.gu-item h3')].map((h) => h.textContent);
    assert(titulos.includes('Visão geral das janelas') && w.querySelector('#gu-t-janelas') && !w.querySelector('#gu-t-privacidade'), `busca: ${titulos}`);
    busca.value = 'xyzzy'; busca.dispatchEvent(new Event('input'));
    assert(w.querySelector('.gu-vazio'), 'busca sem resultado deveria dizer');
    busca.value = ''; busca.dispatchEvent(new Event('input'));
    [...w.querySelectorAll('.gu-nav-btn')].find((b) => b.getAttribute('aria-label') === 'Apps').click();
    const apps = w.querySelectorAll('.gu-apps .gu-item').length;
    assert(apps >= 20, `tópico Apps com ${apps} apps`);
    [...w.querySelectorAll('.gu-apps .gu-item')].find((a) => a.querySelector('h3').textContent === 'Lixeira').querySelector('button').click();
    await waitFor(() => focusedWin()?.getAttribute('aria-label') === 'Lixeira', 4000, 'botão Abrir levou à Lixeira');
    const nav = w.querySelector('.gu-nav');
    nav.querySelector(':scope > .lado-encolher').click();
    try { await waitFor(() => nav.offsetWidth === 52, 2000, 'coluna do Guia encolhida').catch(() => { throw new Error(`coluna ${nav.offsetWidth}px`); }); }
    finally { nav.querySelector(':scope > .lado-encolher').click(); try { localStorage.removeItem('excalibur.lado.guia'); } catch { /* sem armazenamento */ } }
    for (const x of wm.list().filter((j) => j.appId === 'help' || j.appId === 'trash')) await wm.close(x.id, { force: true });
    return `${esperado}/2 passos conferidos, ${apps} apps descritos`;
  });

  await step('Suítes: passar de um aplicativo a outro sem fechar, histórico de arquivos e abrir pelo Acervo', async () => {
    const wm = await import('../windows/wm.js'), home = (await invoke('fs_places'))[0].path, nome = `suite-teste-${Date.now()}.svg`, arq = `${home}/Documents/${nome}`; // nome único: o armazenamento do WebView passa de uma rodada para outra
    await invoke('fs_write_text', { path: arq, content: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect x="10" y="10" width="80" height="60" fill="#123456"/></svg>' });
    const antes = new Set(document.querySelectorAll('#windows .win'));
    wm.open('studio');
    const w = await waitFor(() => !antes.has(focusedWin()) && focusedWin()?.querySelector('.office-home') && focusedWin(), 6000, 'janela do Estúdio');
    try {
      const item = (m) => w.querySelector(`.su-lado [data-modulo="${m}"]`);
      item('vetor').click(); const A = await waitFor(() => w.querySelector('.su-area[data-modulo="vetor"]')?.parentNode && w.querySelector('.studio').excEditor, 8000, 'Vetor');
      w.querySelector('.su-lado [data-alvo="inicio"]').click(); await waitFor(() => w.querySelector('.office-home'), 2000, 'Início');
      assert(w.querySelector('.su-area[data-modulo="vetor"]').classList.contains('su-fora'), 'o Vetor deveria continuar aberto, fora de vista');
      item('foto').click(); await waitFor(() => w.querySelector('.studio').excEditor && w.querySelector('.studio').excEditor !== A, 8000, 'Foto');
      item('vetor').click(); await waitFor(() => w.querySelector('.studio').excEditor === A, 3000, 'volta ao mesmo Vetor');
      // abrir pelo Acervo: "Abrir…" na tela inicial mostra o seletor do Excalibur; escolher leva o arquivo ao Vetor e ao histórico
      w.querySelector('.su-lado [data-alvo="inicio"]').click();
      (await waitFor(() => w.querySelector('.office-topo .btn'), 2000, 'Abrir…')).click();
      const d = await waitFor(() => document.querySelector('.esa'), 4000, 'seletor do Acervo');
      const busca = d.querySelector('.esa-busca');
      const doc = await waitFor(() => [...d.querySelectorAll('.esa-lado button')].find((b) => /Documentos/.test(b.textContent)), 3000, 'lugar Documentos'); doc.click(); await sleep(400);
      setInput(busca, nome.slice(0, -4));
      const it = await waitFor(() => d.querySelector(`.esa-item[data-path$="/${nome}"]`), 8000, 'arquivo na lista').catch((e) => { throw new Error(`${e.message}; na lista: ${[...d.querySelectorAll('.esa-item')].slice(0, 5).map((x) => x.dataset.path).join(', ') || d.querySelector('.esa-lista')?.textContent}`); });
      it.click(); await sleep(80); byText(d, '.esa-pe .btn', 'Abrir').click();
      await waitFor(() => !document.querySelector('.esa') && JSON.parse(localStorage.getItem('exc.recentes') || '[]').some((x) => x.p.endsWith('/' + nome)) && w.querySelector('.studio').excEditor?.A.s?.path?.endsWith('/' + nome), 6000, 'arquivo aberto e no histórico');
      w.querySelector('.su-lado [data-alvo="inicio"]').click();
      await waitFor(() => w.querySelector(`.rc-abrir[data-path$="/${nome}"]`), 3000, 'arquivo em Abertos recentemente');
    } finally {
      document.querySelector('.esa .esa-pe .btn')?.click(); w.querySelector('.win-ctl .c').click(); await sleep(300);
      [...document.querySelectorAll('button')].find((b) => /Fechar sem salvar/.test(b.textContent))?.click(); await sleep(300);
    }
    return 'Vetor → Início → Foto → o mesmo Vetor; arquivo escolhido no Acervo abre e entra no histórico';
  });

  await step('Barras laterais recolhidas: a mesma grade em todos os apps (52 px, ícone de 20 a 26 px, sem barra de rolagem)', async () => {
    const wm = await import('../windows/wm.js'), ruins = [], vistos = [];
    if (!(await invoke('bainha_status')).existe) await invoke('bainha_criar', { mestra: 'senha-mestra-teste' });
    await invoke('bainha_itens').catch(() => invoke('bainha_desbloquear', { mestra: 'senha-mestra-teste', secretKey: null }));
    for (const id of ['files', 'notes', 'mail', 'chat', 'agenda', 'mosaic', 'ai', 'typeface', 'library', 'player', 'settings', 'help', 'vault', 'chess', 'studio', 'office']) {
      const antes = new Set(document.querySelectorAll('#windows .win'));
      wm.open(id); await sleep(700);
      const w = await waitFor(focusedWin, 3000, id);
      const col = () => [...w.querySelectorAll('.lado-icones')].find((x) => x.getClientRects().length);
      let c; try { c = await waitFor(col, 2500, 'coluna'); } catch { if (!antes.has(w)) w.querySelector('.win-ctl .c').click(); continue; } // app em tela sem coluna (conta por conectar)
      const abriu = !c.classList.contains('lado-encolhido'); if (abriu) { c.querySelector('.lado-encolher').click(); await sleep(350); c = col(); }
      const a = c.getBoundingClientRect();
      if (Math.abs(a.width - 52) > 1) ruins.push(`${id}: largura ${a.width}`);
      if (c.offsetWidth - c.clientWidth > 2) ruins.push(`${id}: barra de rolagem à vista`);
      const bs = [...c.querySelectorAll('button, .list-item')].filter((b) => b.getClientRects().length);
      bs.forEach((b, i) => {
        const r = b.getBoundingClientRect(), v = b.querySelector('svg')?.getBoundingClientRect(), y = r.top - a.top + c.scrollTop;
        if (v && (Math.abs(v.width - 20) > 0.6 || Math.abs(v.left + v.width / 2 - a.left - 26) > 1)) ruins.push(`${id}: ícone ${i} de ${v.width.toFixed(1)} a ${(v.left + v.width / 2 - a.left).toFixed(1)}`);
        if (Math.abs(r.height - 40) > 0.6 || (i < 2 && Math.abs(y - [10, 56][i]) > 1)) ruins.push(`${id}: item ${i} a ${y.toFixed(1)} com ${r.height}`);
      });
      vistos.push(id);
      if (abriu) { col()?.querySelector('.lado-encolher').click(); await sleep(150); }
      if (!antes.has(w)) { w.querySelector('.win-ctl .c').click(); await sleep(200); }
    }
    assert(!ruins.length, ruins.slice(0, 8).join('; '));
    assert(vistos.length >= 12 && vistos.includes('vault'), `medidos: ${vistos}`);
    return `${vistos.length} apps: ${vistos.join(', ')}`;
  });

  await step('Colunas: arrastar a borda muda a largura, que fica lembrada; dois cliques voltam ao original', async () => {
    const wm = await import('../windows/wm.js'), ruins = [], vistos = [];
    const SEL = '.st-nav, .ac-lado, .notes > .side, .notes > .side + div, .mail-folders, .ai-side, .ar-side, .ag-side, .bn-side, .bn-list, .lv-lado, .mz-side, .tl-lado, .gf-drawer, .gb-lado, .gb-painel, .cd-side, .rp-left, .tm > .tm-rail + *';
    const acha = (w, i) => [...w.querySelectorAll(SEL)].filter((x) => x.getClientRects().length && !x.classList.contains('lado-encolhido'))[i];
    const ev = (t, alvo, x, y, buttons) => alvo.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, button: t === 'pointermove' ? -1 : 0, buttons, pointerId: 7, clientX: x, clientY: y }));
    const fechar = async (w) => { w.querySelector('.win-ctl .c').click(); await sleep(250); };
    for (const id of ['files', 'notes', 'ai', 'agenda', 'mosaic', 'typeface', 'library', 'player', 'settings', 'help', 'vault', 'chess', 'code', 'office', 'studio']) {
      [...document.querySelectorAll(`#windows .win[data-app="${id}"]`)].forEach((w) => w.querySelector('.win-ctl .c').click()); await sleep(250);
      const abrir = async () => { wm.open(id); await sleep(900); return waitFor(() => focusedWin()?.dataset.app === id && focusedWin(), 3000, id); };
      let w = await abrir();
      const n = [0, 1, 2].filter((i) => acha(w, i)).length;
      if (!n) { await fechar(w); continue; }
      for (let i = 0; i < n; i++) {
        const c = acha(w, i), r = c.getBoundingClientRect(), esq = c.matches('.gb-painel'), x = esq ? r.left : r.right, y = r.top + r.height / 2, dx = esq ? 30 : -30;
        const nome = `${id}/${c.className.split(' ')[0] || 'lista'}`;
        ev('pointermove', c, x, y, 0);
        if (!c.classList.contains('col-borda')) { ruins.push(`${nome}: borda não reage`); continue; }
        ev('pointerdown', c, x, y, 1); ev('pointermove', c, x + dx, y, 1); ev('pointerup', c, x + dx, y, 0);
        const d = acha(w, i).getBoundingClientRect().width - r.width;
        if (Math.abs(d + 30) > 1.5) ruins.push(`${nome}: mudou ${d.toFixed(1)} em vez de -30`);
        vistos.push([id, i, nome, r.width]);
        await sleep(30);
      }
      await fechar(w); w = await abrir();
      for (const [, i, nome, antes] of vistos.filter((v) => v[0] === id)) {
        const c = acha(w, i), r = c.getBoundingClientRect(), x = c.matches('.gb-painel') ? r.left : r.right, y = r.top + r.height / 2;
        if (Math.abs(r.width - antes + 30) > 1.5) ruins.push(`${nome}: reaberta com ${r.width}, esperava ${antes - 30}`);
        for (let k = 0; k < 2; k++) { ev('pointerdown', c, x, y, 1); ev('pointerup', c, x, y, 0); }
        if (Math.abs(acha(w, i).getBoundingClientRect().width - antes) > 1.5) ruins.push(`${nome}: dois cliques não voltaram a ${antes}`);
      }
      // pelo teclado, no botão de encolher
      const b = w.querySelector('.lado-encolher');
      if (id === 'files') { const c = acha(w, 0), a = c.getBoundingClientRect().width; b.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })); if (Math.abs(c.getBoundingClientRect().width - a - 16) > 1.5) ruins.push('teclado não alargou'); b.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })); }
      await fechar(w);
    }
    assert(!document.documentElement.classList.contains('col-arrasta'), 'arraste ficou preso');
    assert(!ruins.length, ruins.slice(0, 10).join('; '));
    assert(vistos.length >= 12, `medidas: ${vistos.map((v) => v[2])}`);
    return `${vistos.length} colunas: ${vistos.map((v) => v[2]).join(', ')}`;
  });

  await step('Xadrez: lances por clique e digitados, navegação, PGN, partida guardada e jogo contra o motor (UCI falso)', async () => {
    (await import('../windows/wm.js')).open('chess');
    const w = await waitFor(() => focusedWin()?.getAttribute('aria-label') === 'Xadrez' && focusedWin(), 4000, 'janela do Xadrez');
    const casa = (n) => w.querySelector(`.gb-c[data-s="${(n.charCodeAt(1) - 49) * 8 + (n.charCodeAt(0) - 97)}"]`);
    await waitFor(() => casa('e1')?.querySelector('.gb-pc.w'), 3000, 'tabuleiro desenhado');
    const r = casa('e1').getBoundingClientRect();
    assert(r.width >= 30, `casa pequena demais: ${r.width}px`);
    { const topo = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); assert(casa('e1').contains(topo), `algo cobre o tabuleiro: ${topo?.id || ''} ${topo?.className?.baseVal ?? topo?.className ?? topo?.tagName}`); }
    const clicar = (n) => { const b = casa(n).getBoundingClientRect(); for (const t of ['pointerdown', 'pointerup']) casa(n).dispatchEvent(new PointerEvent(t, { bubbles: true, button: 0, pointerId: 1, clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 })); };
    const lances = () => [...w.querySelectorAll('.gb-l:not(.vazio)')].map((b) => b.textContent);
    clicar('e2'); await sleep(50);
    assert(w.querySelectorAll('.gb-c.alvo').length === 2, `e2 deveria mostrar 2 destinos, mostrou ${w.querySelectorAll('.gb-c.alvo').length}`);
    clicar('e4');
    await waitFor(() => lances().join(' ') === 'e4', 3000, 'lance e4 por clique');
    const dig = w.querySelector('.gb-digitar');
    for (const t of ['e5', 'Nf3']) { dig.value = t; dig.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await waitFor(() => lances().at(-1) === t, 3000, `lance ${t} digitado`); }
    assert(casa('f3').querySelector('.gb-pc.w'), 'cavalo não está em f3');
    dig.value = 'Ke3'; dig.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await sleep(300);
    assert(lances().length === 3, 'lance ilegal foi aceito');
    w.querySelector('.gb').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    assert(w.querySelector('.gb-l.at')?.textContent === 'e5', 'seta ← não voltou um lance');
    const pgn = await invoke('xz_pgn_gerar', { fenInicial: null, lances: ['e2e4', 'e7e5', 'g1f3'], cab: { evento: 'Autoteste' } });
    const lido = await invoke('xz_pgn_ler', { texto: pgn });
    assert(lido[0].san.join(' ') === 'e4 e5 Nf3', `PGN ida e volta: ${lido[0].san}`);
    const antes = (await invoke('xz_partidas', { soFavoritas: false })).length;
    // contra o computador: o selftest.sh aponta EXCALIBUR_STOCKFISH para um motor UCI falso (responde e7e5)
    assert([...w.querySelectorAll('.gb-lado .gb-aba')].length === 5, 'cinco modos na coluna');
    w.querySelector('.gb-aba[data-aba="jogar"]').click();
    const nova = await waitFor(() => [...w.querySelectorAll('.gb-config button')].find((b) => b.textContent === 'Nova partida' && !b.disabled), 3000, 'botão Nova partida (motor encontrado)');
    nova.click();
    await waitFor(() => lances().length === 0 && w.querySelector('.gb-rel:not([hidden])'), 3000, 'partida nova com relógio');
    clicar('e2'); await sleep(50); clicar('e4');
    await waitFor(() => lances().join(' ') === 'e4 e5', 5000, 'resposta do motor');
    w.querySelector('.gb-acoes .btn').click(); // Abandonar
    let depois = antes; for (let i = 0; i < 30 && depois !== antes + 1; i++) { await sleep(100); depois = (await invoke('xz_partidas', { soFavoritas: false })).length; }
    assert(depois === antes + 1, `partida não guardada ao abandonar (${antes} → ${depois})`);
    const p = (await invoke('xz_partidas', { soFavoritas: false }))[0];
    assert(p.modo === 'computador' && p.resultado === '0-1' && p.lances === 'e2e4 e7e5', `partida guardada: ${JSON.stringify(p)}`);
    await invoke('xz_partida_favoritar', { id: p.id, favorita: true });
    assert((await invoke('xz_partidas', { soFavoritas: true })).some((x) => x.id === p.id), 'favorita');
    await invoke('xz_partida_apagar', { id: p.id });
    return `tabuleiro ${Math.round(r.width * 8)} px, ${lances().length} lances, PGN e banco ok`;
  });

  await step('Taliesin: legenda .srt da mesma pasta ativa no vídeo e captura de quadro salva em Imagens/Taliesin', async () => {
    const home = (await invoke('fs_places'))[0].path;
    (await import('../windows/wm.js')).open('player'); // as etapas anteriores podem ter fechado a janela
    const w = await waitFor(() => [...document.querySelectorAll('#windows .win')].find((x) => x.getAttribute('aria-label') === 'Taliesin'), 4000, 'janela do Taliesin');
    await waitFor(() => w.querySelector('.tl'), 4000, 'Taliesin montado');
    const mod = await import('../media/taliesin.js'); mod.onOpen({ payload: { path: `${home}/Movies/amostra.mp4` } });
    const v = await waitFor(() => w.querySelector('video.tl-video'), 4000, 'vídeo do Taliesin');
    for (let i = 0; i < 40 && !(v.videoWidth > 0); i++) await sleep(100);
    const trilha = await waitFor(() => [...v.textTracks].find((t) => t.mode === 'showing' && t.cues?.length), 5000, 'legenda ativa');
    assert([...trilha.cues].some((c) => c.text.includes('Legenda do autoteste')), 'texto da legenda');
    // o passo anterior deixa um quadro 960×500 (o MKV convertido) no player: espera o quadro do MP4 novo antes de capturar
    await waitFor(() => /amostra\.mp4$/.test(decodeURIComponent(v.currentSrc)) && v.readyState >= 2 && v.videoWidth > 0, 6000, 'quadro do MP4 carregado');
    w.querySelector('.tl').dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true }));
    let fotos = [];
    for (let i = 0; i < 40 && !fotos.length; i++) { await sleep(150); fotos = (await invoke('fs_list', { path: `${home}/Pictures/Taliesin` }).catch(() => [])).filter((e) => e.name.endsWith('.png')); }
    assert(fotos.length, `nenhuma captura em Imagens/Taliesin (aviso na tela: “${w.querySelector('.tl-osd')?.textContent || ''}”)`);
    v.pause();
    return `legenda “${[...trilha.cues][0].text}”; captura ${fotos[0].name}`;
  });

  await step('Albion: lupa, hora no centro e energia, cinco abas com nome, menu do sistema, menus do app na Dock, calculadora, anotar vira compromisso e Esc fecha', async () => {
    const toca = document.querySelector('.mb-notch'), r = toca.getBoundingClientRect();
    const h = document.querySelector('.mb-clock').getBoundingClientRect();
    assert(Math.abs(r.left + r.width / 2 - innerWidth / 2) < 2 && Math.abs(h.left + h.width / 2 - innerWidth / 2) < 2, `fora do centro: ${r.left + r.width / 2} / ${h.left + h.width / 2}`);
    // em repouso é só a hora sobre o fundo, sem placa; lupa e energia aparecem com o mouse ou o teclado (#248)
    document.activeElement?.blur(); await sleep(400);
    const vista = () => [getComputedStyle(toca, '::before').opacity, getComputedStyle(toca.querySelector('.mb-acao')).opacity, getComputedStyle(toca).backgroundColor].join();
    if (!toca.matches(':hover')) assert(vista() === '0,0,rgba(0, 0, 0, 0)', `Albion em repouso com placa: ${vista()}`);
    toca.querySelector('.mb-acao').focus(); await waitFor(() => vista().startsWith('1,1'), 2000, 'a placa aparece pelo teclado'); document.activeElement.blur();
    // notch fechada: lupa à esquerda, energia à direita; a energia abre o menu do sistema sem abrir o painel
    const lupa = toca.querySelector('.mb-acao[aria-label^="Buscar"]'), pw = toca.querySelector('.mb-acao[aria-haspopup]');
    assert(lupa && pw && lupa.getBoundingClientRect().right <= h.left && pw.getBoundingClientRect().left >= h.right, 'lupa e energia nos lados da hora');
    pw.click();
    await waitFor(() => [...document.querySelectorAll('.menu .it')].some((x) => x.textContent.includes('Suspender')), 2000, 'energia da notch fechada abre o menu do sistema');
    assert(!document.getElementById('notch'), 'a energia abriu o painel');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await waitFor(() => !document.querySelector('.menu'), 2000, 'Esc fecha o menu do sistema');
    await focusApp('Taliesin'); await sleep(200);
    document.querySelector('.mb-clock').click();
    const n = await waitFor(() => document.getElementById('notch'), 4000, 'painel da notch');
    const abrir = async (a) => { n.querySelector(`[data-aba=${a}]`).click(); await sleep(350); };
    const abas = [...n.querySelectorAll('.nt-aba')].map((b) => b.textContent);
    assert(abas.join(',') === 'Hoje,Controles,Arquivos,Copiados,Calculadora', `abas: ${abas}`);
    // menu do sistema no botão de energia (decisão #110)
    n.querySelector('[aria-label^="Sistema"]').click();
    await waitFor(() => [...document.querySelectorAll('.menu .it')].some((x) => x.textContent.includes('Bloquear a tela')), 2000, 'menu do sistema abre no botão de energia');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); // o menu escuta na janela; a Albion, no documento
    await waitFor(() => !document.querySelector('.menu'), 2000, 'Esc fecha o menu');
    assert(document.getElementById('notch'), 'fechar o menu fechou a Albion');
    await abrir('controles');
    await waitFor(() => n.querySelectorAll('.nt-bola .nt-rot').length >= 3, 8000, 'controles com nome');
    await abrir('arquivos'); await waitFor(() => n.querySelector('.nt-bloco[aria-label="Estante"] .nt-link') && n.querySelector('.nt-bloco[aria-label="Downloads"]'), 4000, 'seções Estante e Downloads');
    await abrir('copiados');
    await abrir('calculadora');
    for (const t of ['C', '2', '0', '0', '+', '1', '0', '%']) n.querySelector(`.nt-teclas [data-t="${t}"]`).click();
    assert(n.querySelector('.nt-res').textContent === '220', `200 + 10% = ${n.querySelector('.nt-res').textContent}`);
    n.querySelector('.nt-teclas .igual').click();
    assert(n.querySelector('.nt-conta').value === '220' && n.querySelector('.nt-antes button'), 'igual');
    await abrir('hoje');
    [...n.querySelectorAll('.nt-sec .nt-link')].find((b) => b.textContent === '+ Novo').click();
    setInput(n.querySelector('.nt-novo input'), 'reunião da notch amanhã às 11h');
    n.querySelector('form.nt-novo').requestSubmit();
    await waitFor(() => /notch/i.test(n.querySelector('.nt-lista').textContent), 5000, 'compromisso na lista do dia');
    n.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert(!document.getElementById('notch'), 'Esc não fechou');
    const st = await invoke('settings_set', { patch: { albion_date: true, albion_tab: 'inventada' } });
    assert(st.albion_date && st.albion_hover && st.albion_tab === '', JSON.stringify(st));
    document.dispatchEvent(new CustomEvent('exc-apply', { detail: st })); await sleep(50);
    assert(/\d{4} \| \d\d:\d\d$/.test(document.querySelector('.mb-clock').textContent), 'data ao lado da hora');
    document.dispatchEvent(new CustomEvent('exc-apply', { detail: await invoke('settings_set', { patch: { albion_date: false } }) }));
    // os menus do app (Arquivo, Reprodução…) saíram da barra e ficam no clique direito do ícone na Dock
    document.querySelector('#dock button[aria-label="Taliesin"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: innerHeight - 40 }));
    const nomes = await waitFor(() => { const l = [...document.querySelectorAll('.menu .it')].map((x) => x.textContent); return l.some((t) => t.includes('Reprodução')) && l; }, 2000, 'menu Reprodução na Dock');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await waitFor(() => !document.querySelector('.menu'), 2000, 'Esc fecha o menu da Dock');
    return nomes.filter((t) => /Arquivo|Reprodução|Editar/.test(t)).join(' · ');
  });

  await step('UI: Cofre — novo login pelo formulário', async () => {
    // o Cofre se bloqueia sozinho depois de minutos parado; numa rodada longa ele já pode estar fechado
    await invoke('bainha_itens').catch(() => invoke('bainha_desbloquear', { mestra: 'senha-mestra-teste', secretKey: null }));
    document.querySelector('#dock button[aria-label="Cofre"]').click();
    const w = await waitFor(() => focusedWin()?.getAttribute('aria-label') === 'Cofre' && focusedWin(), 4000, 'Cofre');
    await waitFor(() => w.querySelector('.bn-list'), 4000, 'lista de itens (Cofre aberto)');
    const antes = (await invoke('bainha_itens')).length;
    w.querySelector('button[aria-label="Novo item"]').click();
    const login = await waitFor(() => document.querySelector('.bn-menu[aria-label="Novo item"] button'), 3000, 'menu Novo item');
    login.click(); // primeira categoria: Login
    const titulo = await waitFor(() => w.querySelector('input[aria-label="Título"]'), 4000, 'campo Título');
    setInput(titulo, 'Login pela UI');
    byText(w, 'button', 'Criar').click();
    for (let i = 0; i < 50 && (await invoke('bainha_itens')).length === antes; i++) await sleep(100);
    const itens = await invoke('bainha_itens');
    assert(itens.some((i) => i.titulo === 'Login pela UI' && i.categoria === 'login'), JSON.stringify(itens));
    return 'salvo pela interface';
  });

  await step('Cofre na Avalon: oferece o login do site, preenche uma e duas telas, não mexe em cadastro, atualiza e guarda', async () => {
    const mestra = 'senha-mestra-teste';
    await invoke('bainha_itens').catch(() => invoke('bainha_desbloquear', { mestra, secretKey: null }));
    const porta = await invoke('cofre_site_teste'), site = (h, c) => `http://${h}:${porta}${c}`;
    const [cf] = await invoke('bainha_cofres');
    const item = (titulo, usuario, senha, url) => invoke('bainha_item_salvar', { item: { id: '', cofre: cf.id, categoria: 'login', titulo, urls: [url], notas: '', tags: [],
      campos: [{ id: 'usuario', rotulo: 'usuário', tipo: 'texto', valor: usuario, secao: '' }, { id: 'senha', rotulo: 'senha', tipo: 'oculto', valor: senha, secao: '' }] } });
    const id = await item('Site de teste', 'ana@teste.com', 'Senha"1\\x', site('127.0.0.1', '')), outro = await item('Outro site', 'bia', 'dois', 'https://outro.com');
    await invoke('bainha_bloquear');
    document.querySelector('#dock button[aria-label="Avalon"]').click();
    const w = await waitFor(() => focusedWin()?.getAttribute('aria-label') === 'Avalon' && focusedWin(), 4000, 'Avalon');
    await sleep(1500); // a aba só ganha WebView com a Avalon já montada
    const barra = (re, ms = 8000) => waitFor(() => { const b = w.querySelector('.cofre-bar'); return !b.hidden && re.test(b.textContent) && b; }, ms, `barra do Cofre ${re} (agora: “${w.querySelector('.cofre-bar').textContent}”)`);
    const abas = [], abrir = async (url) => { const t = (await invoke('tab_new', { url })).active; abas.push(t); return t; };
    const pag = (tab, js) => invoke('cofre_aba_teste', { tab, js });
    const ate = async (tab, js, ok, oque) => { let r; for (let i = 0; i < 40; i++) { r = await pag(tab, js).catch(() => null); if (r && ok(r)) return r; await sleep(150); } throw new Error(`${oque}: ${JSON.stringify(r)}`); };
    const VALORES = "({e:document.querySelector('[name=email]').value,s:document.querySelector('[type=password]').value,b:(document.querySelector('[name=busca]')||{}).value||''})";
    const digitar = (u, s) => `(()=>{${u ? `document.querySelector('[name=email]').value=${JSON.stringify(u)};` : ''}document.querySelector('[name=senha]').value=${JSON.stringify(s)};document.querySelector('#b').click();return {ok:1};})()`;
    try {
      // 1. Cofre fechado: a barra pede para abrir, e abre ali mesmo
      const t1 = await abrir(site('127.0.0.1', '/entrar'));
      byText(await barra(/Desbloqueie o Cofre/), 'button', 'Desbloquear').click();
      const campo = await waitFor(() => document.querySelector('.veu input[type="password"]'), 3000, 'pedido da senha mestra');
      setInput(campo, mestra); campo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      // 2. uma tela
      byText(await barra(/Entrar em 127\.0\.0\.1 como ana@teste\.com/), 'button', 'Preencher').click();
      const r1 = await ate(t1, VALORES, (r) => r.s, 'uma tela');
      assert(r1.e === 'ana@teste.com' && r1.s === 'Senha"1\\x' && !r1.b, `preencheu errado: ${JSON.stringify(r1)}`);
      await rejects(invoke('cofre_preencher', { tab: t1, id: outro }), /não é deste site/);
      // 3. entrou com outra senha: oferece atualizar
      await pag(t1, digitar('', 'trocada-2'));
      byText(await barra(/Atualizar no Cofre a senha de ana@teste\.com/), 'button', 'Atualizar').click();
      for (let i = 0; i < 30 && await invoke('bainha_revelar', { id, campo: 'senha' }) !== 'trocada-2'; i++) await sleep(100);
      assert(await invoke('bainha_revelar', { id, campo: 'senha' }) === 'trocada-2', 'a senha não foi atualizada');
      // 4. duas telas: a senha entra quando o campo aparece
      const t2 = await abrir(site('127.0.0.1', '/duas'));
      byText(await barra(/Entrar em/), 'button', 'Preencher').click();
      await ate(t2, "({u:(document.querySelector('[name=identifier]')||{}).value||''})", (r) => r.u === 'ana@teste.com', 'usuário na primeira tela');
      await pag(t2, "(()=>{document.querySelector('#b').click();return {ok:1};})()");
      await ate(t2, "({s:(document.querySelector('#s')||{}).value||''})", (r) => r.s === 'trocada-2', 'senha na segunda tela');
      // 5. cadastro: senha guardada nunca entra em campo de senha nova
      const t3 = await abrir(site('127.0.0.1', '/cadastro'));
      await ate(t3, '({t:document.title})', (r) => r.t === 'Cadastro', 'página de cadastro');
      await invoke('cofre_preencher', { tab: t3, id }).catch(() => {});
      await sleep(1500);
      const r3 = await pag(t3, "({s:[].map.call(document.querySelectorAll('[type=password]'),function(x){return x.value}).join('')})");
      assert(r3.s === '', 'preencheu a senha guardada num cadastro');
      // 6. login novo: oferece guardar
      const t4 = await abrir(site('localhost', '/entrar'));
      await ate(t4, '({t:document.title})', (r) => r.t === 'Entrar', 'página em localhost');
      await pag(t4, digitar('caio@teste.com', 'nova-3'));
      byText(await barra(/Guardar no Cofre o login de caio@teste\.com em localhost/), 'button', 'Guardar').click();
      let novo; for (let i = 0; i < 30 && !novo; i++) { await sleep(100); novo = (await invoke('bainha_itens')).find((x) => x.titulo === 'localhost'); }
      assert(novo && await invoke('bainha_revelar', { id: novo.id, campo: 'senha' }) === 'nova-3', 'o login novo não foi guardado');
      return 'fechado → abre ali; uma tela; site errado recusado; atualiza; duas telas; cadastro intocado; guarda o novo';
    } catch (e) {
      const t = abas.at(-1), pede = (c, x) => invoke(c, x).then(JSON.stringify, String);
      throw new Error(`${e.message} | sugestões: ${t && await pede('cofre_sugestoes', { tab: t })} | preencher: ${t && await pede('cofre_preencher', { tab: t, id })} | página: ${t && await pede('cofre_aba_teste', { tab: t, js: '({h:document.documentElement.outerHTML.slice(0,200),u:location.href,n:[].map.call(document.querySelectorAll("input"),function(x){var r=x.getBoundingClientRect();return r.width+"x"+r.height})})' })}`);
    } finally { for (const t of abas) await invoke('tab_close', { id: t }).catch(() => {}); }
  });

  await step('Courier: a tela de conexão reconhece o provedor, orienta a senha de app e diz a verdade sobre o Outlook', async () => {
    const wm = await import('../windows/wm.js'), w = wm.open('mail'); await w.ready;
    const f = await waitFor(() => w.el.querySelector('form.ml-conectar'), 5000, 'formulário de conexão');
    const email = f.querySelector('input[type="email"]'), senha = f.querySelector('input[type="password"]'), prov = f.querySelector('select').closest('label'), ok = f.querySelector('[type="submit"]'), vis = (x) => x.getClientRects().length > 0;
    setInput(email, 'ana@gmail.com');
    assert(!vis(prov) && /Gmail pede uma senha só para o Courier.*duas etapas/.test(f.textContent), `Gmail: ${f.textContent}`);
    ok.click(); await sleep(100);
    assert(/Cole a senha de app/.test(f.querySelector('.ml-erro').textContent), 'sem senha deveria avisar');
    setInput(email, 'ana@empresa.com.br'); assert(vis(prov), 'domínio próprio deveria perguntar o provedor');
    setInput(email, 'ana@outlook.com'); assert(!vis(ok) && !vis(senha) && /não aceita mais senha/.test(f.textContent), `Outlook: ${f.textContent}`);
    setInput(email, 'ana'); ok.click(); await sleep(100);
    assert(/Confira o endereço/.test(f.querySelector('.ml-erro').textContent), 'e-mail inválido deveria avisar');
    await rejects(invoke('mail_abrir_senha_de_app', { preset: 'https://mau.com' }), /./);
    wm.close(w.id);
    return 'Gmail, domínio próprio, Outlook e erros de digitação';
  });

  await step('UI: Notas — criar nota pela interface', async () => {
    document.querySelector('#dock button[aria-label="Notas"]').click();
    const w = await waitFor(() => focusedWin()?.getAttribute('aria-label') === 'Notas' && focusedWin(), 4000, 'Notas');
    const before = (await invoke('notes_list')).length;
    const novo = await waitFor(() => byText(w, 'button', 'Nova nota'), 4000, `botão "Nova nota" (botões: ${[...w.querySelectorAll('button')].map((b) => b.textContent.trim()).join(', ')})`);
    novo.click();
    // o app pergunta o nome num diálogo (util.ask)
    const overlay = await waitFor(() => [...document.body.children].reverse().find((d) => d.classList.contains('veu') || d.style.zIndex === '100010'), 3000, `diálogo de nome (últimos filhos do body: ${[...document.body.children].slice(-3).map((d) => d.id || d.getAttribute('style')?.slice(0, 60)).join(' / ')})`);
    setInput(overlay.querySelector('input'), 'Nota pela UI');
    const ok = [...overlay.querySelectorAll('button')].pop();
    ok.click();
    await waitFor(() => w.textContent.includes('Nota pela UI'), 4000, 'nota na lista');
    const after = await invoke('notes_list');
    assert(after.length === before + 1 && after.some((n) => n.name === 'Nota pela UI'), JSON.stringify(after.map((n) => n.name)));
    return 'criada pela interface';
  });

  await step('UI: magnetismo — arrastar ao canto encaixa em um quarto', async () => {
    document.querySelector('#dock button[aria-label="Lixeira"]').click();
    const w = await waitFor(() => focusedWin()?.getAttribute('aria-label') === 'Lixeira' && focusedWin(), 4000, 'Lixeira');
    const before = ` `;
    const bar = w.querySelector('.win-bar');
    const r = bar.getBoundingClientRect();
    const fire = (type, x, y, target) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 1 }));
    fire('pointerdown', r.left + 120, r.top + 10, bar);
    fire('pointermove', innerWidth - 2, document.getElementById('windows').getBoundingClientRect().top + 20, window);
    fire('pointerup', innerWidth - 2, document.getElementById('windows').getBoundingClientRect().top + 20, window);
    await sleep(100);
    const area = document.getElementById('windows').getBoundingClientRect();
    const width = parseFloat(w.style.width), left = parseFloat(w.style.left);
    assert(Math.abs(width - area.width / 2) <= 1 && Math.abs(left - area.width / 2) <= 1 && parseFloat(w.style.top) === 0, `antes: ${before} | depois: ${w.className} ${w.style.cssText} | área ${area.width}x${area.height} top ${area.top}`);
    return `quarto direito ${Math.round(width)}px`;
  });

  await step('Janela maximizada: barra na faixa da Albion só com o documento e os controles, ferramentas dentro da janela, Avalon numa linha e modo foco (decisões #117 e #139)', async () => {
    const wm = await import('../windows/wm.js');
    const faixa = document.getElementById('menubar').getBoundingClientRect().height;
    const topoDe = (n) => Math.round(n.getBoundingClientRect().top);
    // Notas: a barra da nota sobe para a barra da janela; o conteúdo começa logo abaixo da faixa
    const n = wm.open('notes'); await n.ready;
    if (n.state === 'max') wm.toggleMax(n.id);
    const edNormal = n.el.querySelector('.editor .ed-main');
    const notasNormal = topoDe(edNormal) - topoDe(n.el);
    wm.toggleMax(n.id);
    const bar = n.el.querySelector('.win-bar').getBoundingClientRect();
    assert(Math.round(bar.top) === 0 && Math.round(bar.height) === Math.round(faixa), `barra da janela em ${bar.top}, altura ${bar.height} (faixa ${faixa})`);
    assert(document.getElementById('menubar').classList.contains('cheia'), 'a faixa deveria deixar o clique passar para a barra da janela');
    // decisão #139: a faixa é zona do sistema — documento e controles à direita da notch; a barra da nota continua dentro da janela, na altura normal, e nada encosta na notch
    assert(n.el.querySelector('.editor > .ed-bar'), 'a barra da nota deveria ficar dentro da janela');
    assert(!n.el.querySelector('.wb-menu, .wb-nome') && !n.el.querySelector('.wb-esq button'), 'a faixa não leva mais o menu com o nome do app (#228)');
    n.ctx.win.setTitle('Plano de viagem');
    const doc = n.el.querySelector('.wb-doc'), nt = document.querySelector('#menubar .mb-notch')?.getBoundingClientRect();
    assert(doc.textContent === 'Plano de viagem' && doc.getBoundingClientRect().width > 20, 'documento na faixa');
    if (nt?.width) for (const x of n.el.querySelectorAll('.win-bar button, .wb-doc')) { const r = x.getBoundingClientRect(); if (r.width) assert(r.right <= nt.left - 8 || r.left >= nt.right + 8, `encostado na notch: ${x.className}`); }
    for (const x of n.el.querySelectorAll('.win-bar button')) { const r = x.getBoundingClientRect(); if (r.width) assert(r.height >= 24 && x.getAttribute('aria-label'), `botão espremido ou sem nome na faixa: ${x.className} ${r.height}`); }
    const notasMax = topoDe(edNormal) - topoDe(n.el.querySelector('.win-bar'));
    wm.toggleMax(n.id);
    assert(n.el.querySelector('.editor > .ed-bar') && getComputedStyle(n.el.querySelector('.wb-doc')).display === 'none', 'restaurada, a janela volta ao título normal');
    wm.close(n.id, { force: true });
    // Avalon (decisão #179): faixa de abas em cima e navegação embaixo, iguais na janela normal e na maximizada
    const a = await focusApp('Avalon'), w = wm.focusedWin(); await w.ready;
    if (w.state === 'max') wm.toggleMax(w.id);
    const avalonNormal = topoDe(a.querySelector('.bw-content')) - topoDe(a);
    wm.toggleMax(w.id);
    await sleep(50);
    const faixaAbas = a.querySelector('.bw-tabs'), comp = a.querySelector('.bw-tool');
    assert(faixaAbas?.getClientRects().length && comp?.getClientRects().length && faixaAbas.getBoundingClientRect().bottom <= comp.getBoundingClientRect().top + 1, 'a faixa de abas deveria ficar acima da barra de navegação');
    assert(faixaAbas.querySelector('.tabs') && faixaAbas.querySelector('.bw-inicio') && comp.querySelector('.bw-end') && comp.querySelector('[aria-label="Downloads"]') && comp.querySelector('.bw-star'), 'faltou comando no cromo da Avalon');
    { const j = a.getBoundingClientRect(), e = comp.querySelector('.bw-end').getBoundingClientRect(); assert(Math.abs((e.left + e.right) / 2 - (j.left + j.right) / 2) <= 2, 'o endereço deveria ficar no centro da janela'); }
    (await import('../navigation/browser.js')).onOpen({ payload: { focusUrl: true } }); await sleep(120);
    assert(document.activeElement === comp.querySelector('.bw-end input'), '⌘L não foi ao endereço');
    document.activeElement.blur();
    // decisão #133: o endereço fica sempre à vista, junto com as abas
    assert(comp.querySelector('.bw-end').getClientRects().length && faixaAbas.querySelector('.tabs').getClientRects().length && comp.querySelector('.bw-end').offsetWidth >= 200, 'endereço e abas deveriam estar à vista juntos');
    const avalonMax = topoDe(a.querySelector('.bw-content')) - topoDe(a);
    // modo foco: some a barra e a faixa; a borda de cima traz de volta
    wm.alternarFoco(w.id);
    assert(document.body.classList.contains('foco') && !a.querySelector('.win-bar').getClientRects().length && comp.getClientRects().length === 0, 'o modo foco não escondeu o cromo');
    const focoTopo = topoDe(a.querySelector('.bw-content'));
    dispatchEvent(new PointerEvent('pointermove', { clientX: 400, clientY: 1 }));
    assert(document.body.classList.contains('foco-ver') && a.querySelector('.win-bar').getClientRects().length, 'a borda de cima não mostrou o cromo');
    dispatchEvent(new PointerEvent('pointermove', { clientX: 400, clientY: innerHeight - 200 }));
    assert(!document.body.classList.contains('foco-ver'), 'descer para o conteúdo deveria esconder o cromo');
    wm.alternarFoco(w.id);
    assert(!document.body.classList.contains('foco') && w.state === 'max', 'sair do foco deveria manter a janela maximizada');
    wm.toggleMax(w.id);
    assert(comp.getClientRects().length && faixaAbas.getClientRects().length, 'restaurada, a janela mantém as duas linhas');
    // antes do #117 a janela maximizada começava abaixo da faixa com o mesmo cromo da janela normal
    return `cromo acima do conteúdo, maximizada: Notas ${faixa + notasNormal} → ${notasMax} px; Avalon ${faixa + avalonNormal} → ${avalonMax} px; Avalon em foco ${focoTopo} px`;
  });

  await step('UI: nenhum erro de JavaScript durante os testes', async () => {
    assert(jsErrors.length === 0, jsErrors.join(' | '));
    return errToasts.length ? `avisos de erro vistos: ${errToasts.length}` : 'nenhum aviso de erro';
  });
}

// ---------------------------------------------------------------- abas nativas não podem "vazar" para fora do Browser
const tabState = () => invoke('selftest_tab_state');
const dockBtn = (label) => document.querySelector(`#dock button[aria-label="${label}"]`);
/**
 * Documento e Planilha sobre o motor do Escritório: digita pela tela, salva no formato do Office,
 * recusa caminho protegido, fecha com confirmação e reabre pelo Acervo conferindo o conteúdo.
 */
async function escritorioMotor(w, qual) {
  const doc = qual === 'doc';
  (await waitFor(() => w.querySelector(`.office-tile[aria-label="${doc ? 'Novo Documento' : 'Nova Planilha'}"]`), 4000, 'cartão')).click();
  const { telas } = await import(doc ? '../office/documento/tela.js' : '../office/planilha/tela.js');
  const api = await waitFor(() => telas.get(w.querySelector(`.esc.${doc ? 'documento' : 'planilha'}`)?.parentElement), 8000, 'tela do motor');
  const m = api.motor;
  if (doc) {
    // digita como o teclado: beforeinput no campo escondido da folha
    const entrada = w.querySelector('.dc-entrada');
    const tecla = (data, inputType = 'insertText') => entrada.dispatchEvent(new InputEvent('beforeinput', { inputType, data, bubbles: true, cancelable: true }));
    for (const ch of 'Relatório anual') tecla(ch);
    tecla(null, 'insertParagraph');
    for (const ch of 'Receita cresceu') tecla(ch);
    await sleep(800); // a digitação vai em fila para o motor
  } else {
    await m.chamar('range.setValues', { range: 'A1', values: [['Produto', 'Preço'], ['Café', 12.5], ['Chá', 8], ['Total', '=SUM(B2:B3)']] });
  }
  const home = await invoke('vault_path').then((p) => p.replace(/\/Documents\/ExcaliburVault$/, ''));
  const path = `${home}/Documents/${doc ? 'relatorio.docx' : 'precos.xlsx'}`;
  await m.exportar('file.saveAs', {}, path);
  await invoke('fs_mkdir', { parent: home, name: '.ssh' }).catch(() => {}); // rodando sozinha, a etapa precisa da pasta protegida
  await rejects(m.exportar('file.saveAs', {}, `${home}/.ssh/x.${doc ? 'docx' : 'xlsx'}`), /negad|proteg|não permitid|fora/i);
  // deixa alterações para a confirmação ao fechar
  if (doc) { w.querySelector('.dc-entrada').dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: '!', bubbles: true, cancelable: true })); await sleep(500); }
  else { await m.chamar('cell.set', { input: 'alterada' }); api.estado.e = await m.chamar('estado'); }
  w.querySelector('.win-ctl .c').click();
  const discard = await waitFor(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Fechar sem salvar'), 3000, 'confirmação ao fechar');
  discard.click();
  await waitFor(() => !document.body.contains(w), 3000, 'janela fechada');
  const { openFile } = (await import('../windows/wm.js')).ctxBase;
  openFile(path);
  const w2 = await waitFor(() => { const f = focusedWin(); return f?.getAttribute('aria-label') === 'Escritório' && f.querySelector(`.esc.${doc ? 'documento' : 'planilha'}`) && f; }, 8000, 'arquivo reaberto');
  const api2 = await waitFor(() => telas.get(w2.querySelector('.esc')?.parentElement), 4000, 'tela reaberta');
  let resumo;
  if (doc) {
    const r = await api2.motor.chamar('document.text');
    const t = typeof r === 'string' ? r : r?.text || '';
    assert(/Relatório anual/.test(t) && /Receita cresceu/.test(t), `texto: ${t.slice(0, 120)}`);
    resumo = 'texto digitado voltou do .docx';
  } else {
    const c = await api2.motor.chamar('celula', { l: 3, c: 1 });
    assert(/SUM\(B2:B3\)/i.test(c.editar || '') && /20[.,]5/.test(c.texto), `B4: ${JSON.stringify({ e: c.editar, t: c.texto })}`);
    const a = await api2.motor.chamar('celula', { l: 1, c: 0 });
    assert(a.texto === 'Café', `A2: ${a.texto}`);
    resumo = '=SUM(B2:B3) = 20,5 de volta do .xlsx';
  }
  w2.querySelector('.win-ctl .c').click();
  await waitFor(() => !document.body.contains(w2), 3000, 'segunda janela fechada');
  return `${resumo}; caminho protegido recusado; reaberto pelo Acervo`;
}

async function focusApp(label) {
  // clicar no Dock num app que já está em foco minimiza a janela: só clica se precisar
  if (focusedWin()?.getAttribute('aria-label') !== label) {
    const b = dockBtn(label);
    if (b) b.click();
    else {
      // passos anteriores mexem na Dock (remover/fixar/arrastar): sem botão, abre pelo gerenciador de janelas
      const [{ APPS }, wm] = await Promise.all([import('../windows/registry.js'), import('../windows/wm.js')]);
      const id = Object.keys(APPS).find((k) => APPS[k].title === label);
      if (!id) throw new Error(`app "${label}" não existe; Dock: ${[...document.querySelectorAll('#dock button')].map((x) => x.getAttribute('aria-label')).join(', ')}`);
      wm.open(id);
    }
  }
  return waitFor(() => focusedWin()?.getAttribute('aria-label') === label && focusedWin(), 4000, label);
}
/** Garante a tela inicial da Avalon visível (sem aba ativa) e devolve o campo de busca. */
async function avalonHome() {
  const w = await focusApp('Avalon');
  if (!w.querySelector('.search input')) {
    const nova = await waitFor(() => w.querySelector('.search input') ? 'pronta' : [...w.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.startsWith('Nova aba')), 5000, 'cromo da Avalon desenhado');
    if (nova !== 'pronta') nova.click();
  }
  return waitFor(() => w.querySelector('.search input'), 5000, 'busca da Avalon');
}
async function searchFromAvalon(q) {
  const input = await avalonHome();
  input.value = q;
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  for (let i = 0; i < 60; i++) { const s = await tabState(); if (s.shown.length) return s; await sleep(250); }
  return tabState();
}

export async function runLeakScenarios() {
  await step('Avalon: busca abre a aba na própria janela da Avalon', async () => {
    const s = await searchFromAvalon('https://example.com');
    const wins = [...document.querySelectorAll('#windows .win')].map((x) => x.getAttribute('aria-label'));
    assert(s.shown.length === 1 && s.visible, JSON.stringify(s) + ' ui=' + JSON.stringify((await import('../navigation/browser.js'))._debug()));
    assert(wins.filter((x) => x === 'Avalon').length === 1 && !wins.includes('Excalibur Browser'), `janelas: ${wins}`);
    return JSON.stringify(s);
  });
  await step('Avalon: "+" volta para a tela inicial e esconde a página', async () => {
    const w = focusedWin();
    [...w.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.startsWith('Nova aba')).click();
    await waitFor(() => w.querySelector('.search input'), 4000, 'tela inicial');
    await sleep(400);
    const s = await tabState();
    assert(s.shown.length === 0 && s.active === null && s.existing.length === 1, JSON.stringify(s));
    w.querySelector('.tab')?.click(); // volta para a aba
    for (let i = 0; i < 20 && !(await tabState()).shown.length; i++) await sleep(200);
    return 'aba continua aberta na barra; ' + JSON.stringify(await tabState());
  });
  await step('Abas: outro app por cima esconde a página', async () => {
    await focusApp('Notas'); await sleep(600);
    const s = await tabState();
    assert(s.shown.length === 0, `página continua visível: ${JSON.stringify(s)}`);
    return JSON.stringify(s);
  });
  await step('Abas: minimizar a Avalon esconde a página', async () => {
    await focusApp('Avalon'); await sleep(600);
    focusedWin().querySelector('.win-ctl .m').click(); await sleep(600);
    const s = await tabState();
    assert(s.shown.length === 0, JSON.stringify(s));
    return JSON.stringify(s);
  });
  await step('Abas: fechar a Avalon remove as páginas', async () => {
    await focusApp('Avalon'); await sleep(600);
    focusedWin().querySelector('.win-ctl .c').click(); await sleep(1200);
    const s = await tabState();
    assert(s.existing.length === 0 && s.shown.length === 0, JSON.stringify(s));
    return JSON.stringify(s);
  });
  await step('Avalon: reabrir restaura as abas sem carregar nada', async () => {
    const w = await focusApp('Avalon');
    await waitFor(() => w.querySelector('.search input'), 5000, 'tela inicial');
    await sleep(800);
    const s = await tabState();
    const tabs = w.querySelectorAll('.tab').length;
    assert(tabs >= 1 && s.existing.length === 0 && s.active === null, `abas na barra: ${tabs}; ${JSON.stringify(s)}`);
    return `${tabs} aba(s) hibernada(s) na barra, nenhum WebView criado`;
  });
  await step('Camelot: grade de módulos, abrir e voltar, ids antigos, Contatos unificados sem duplicar e Nova proposta indo para Vendas', async () => {
    const wm = await import('../windows/wm.js');
    document.querySelectorAll('#windows .win[aria-label="Camelot"] .win-ctl .c').forEach((b) => b.click());
    await sleep(300);
    wm.open('camelot');
    const w = await waitFor(() => focusedWin()?.getAttribute('aria-label') === 'Camelot' && focusedWin()?.querySelector('.office-grid') && focusedWin(), 5000, 'grade do Camelot');
    const tiles = [...w.querySelectorAll('.office-tile strong')].map((s) => s.textContent);
    for (const m of ['CRM', 'Vendas', 'Financeiro', 'RH e Folha', 'Marketing', 'Contatos', 'Configurações', 'Estoque', 'Compras', 'Faturamento', 'PDV']) assert(tiles.includes(m), `falta o módulo ${m}: ${tiles}`);
    const tile = (nome) => [...w.querySelectorAll('.office-tile')].find((x) => x.querySelector('strong')?.textContent === nome);
    tile('Financeiro').click();
    await waitFor(() => w.querySelector('[data-modulo="financeiro"] .op-kpis'), 4000, 'Financeiro › Visão geral');
    assert(w.querySelector('.win-title').textContent === 'Financeiro — Camelot', w.querySelector('.win-title').textContent);
    // Nova proposta mora em Vendas: a mesma janela troca de módulo e abre o editor
    byText(w, '.btn', 'Nova proposta').click();
    await waitFor(() => w.querySelector('[data-modulo="vendas"] .op-lines'), 4000, 'editor de proposta em Vendas');
    byText(w, '.st-nav-btn', 'Camelot').click();
    await waitFor(() => w.querySelector('.office-grid'), 3000, 'voltou à grade');
    // id antigo reaproveita a janela
    const n = wm.byApp('camelot').length;
    wm.open('hub', { payload: { section: 'contas' } });
    await waitFor(() => w.querySelector('[data-modulo="crm"]'), 4000, 'hub → Camelot › CRM');
    assert(wm.byApp('camelot').length === n, 'o id antigo abriu outra janela');
    // cadastro único (#149): a conta nova do CRM já nasce com parceiro; aparece uma vez em Contatos e a ficha edita os dois
    const nome = `Contato Unificado ${Date.now() % 100000}`;
    const conta = await invoke('hub_account_save', { account: { id: 0, name: nome, kind: 'cliente', industry: '', doc: '', email: 'unif@exemplo.com', phone: '', website: '', city: '', notes: '', op_party: null } });
    const parte = (await invoke('hub_all')).accounts.find((a) => a.id === conta)?.op_party;
    assert(parte && (await invoke('op_parties')).find((p) => p.id === parte)?.client === true, 'conta cliente sem parceiro cliente');
    assert(await invoke('hub_account_to_operador', { id: conta }) === parte, 'hub_account_to_operador criou outro parceiro');
    byText(w, '.st-nav-btn', 'Camelot').click();
    (await waitFor(() => tile('Contatos'), 3000, 'módulo Contatos')).click();
    const linhas = await waitFor(() => w.querySelector('[data-modulo="contatos"] .op-table') && [...w.querySelectorAll('[data-modulo="contatos"] .op-tr')].filter((r) => r.textContent.includes(nome)), 4000, 'lista de Contatos');
    assert(linhas.length === 1 && linhas[0].textContent.includes('CRM · Vendas'), `esperava 1 linha CRM · Vendas: ${linhas.map((l) => l.textContent)}`);
    linhas[0].click();
    const ficha = await waitFor(() => document.querySelector('.share-overlay [role="dialog"][aria-label="Editar cadastro"]'), 3000, 'ficha do parceiro');
    ficha.querySelector('input[type="email"]').value = 'novo@exemplo.com';
    byText(ficha, 'button', 'Salvar').click();
    await sleep(600);
    assert((await invoke('hub_all')).accounts.find((a) => a.id === conta)?.email === 'novo@exemplo.com', 'e-mail editado em Contatos não chegou à conta do CRM');
    // mesmo nome sem documento: possível duplicado; juntar passa a proposta para o que fica
    const copia = await invoke('op_party_save', { party: { id: 0, kind: 'fornecedor', name: `${nome.toUpperCase()} LTDA`, doc: '', email: '', phone: '', address: '', notes: '' } });
    const prop = await invoke('op_proposal_save', { proposal: { id: 0, number: '', client: copia, title: 'Duplicado', status: 'rascunho', created: 0, valid_days: 15, discount: 0, terms: '', notes: '', lines: [{ description: 'x', qty: 1, unit: 'un', price: 100 }] } });
    document.dispatchEvent(new CustomEvent('exc-hub-changed')); // Contatos relê os parceiros
    (await waitFor(() => [...w.querySelectorAll('.st-nav-btn')].find((b) => b.textContent.trim().startsWith('Possíveis duplicados (')), 3000, 'contagem de duplicados')).click();
    await waitFor(() => w.textContent.includes(`${nome.toUpperCase()} LTDA`), 3000, 'grupo de possíveis duplicados');
    await invoke('op_party_merge', { fica: parte, sai: copia });
    const depois = await invoke('op_parties');
    assert(!depois.some((p) => p.id === copia) && depois.find((p) => p.id === parte)?.supplier === true, 'junção não somou os papéis');
    assert((await invoke('op_proposals')).find((p) => p.id === prop)?.client === parte, 'proposta não passou para o cadastro que fica');
    await rejects(invoke('op_party_delete', { id: parte }), /conta/);
    w.querySelector('.win-ctl .c').click();
    return `${tiles.length} módulos; Financeiro → Vendas; hub → mesma janela; “${nome}” uma vez em Contatos, editado nos dois lados e juntado ao duplicado`;
  });
  await step('Camelot › Estoque e Compras: produto no mínimo vira pedido, recebido pela tela entra no estoque e em A pagar', async () => {
    const wm = await import('../windows/wm.js');
    const sufixo = Date.now() % 100000;
    const nome = `Parafuso Teste ${sufixo}`;
    const item = await invoke('op_item_save', { item: { id: 0, kind: 'produto', code: `PT-${sufixo}`, name: nome, unit: 'un', price: 100 } });
    const forn = await invoke('op_party_save', { party: { id: 0, kind: 'fornecedor', name: `Ferragens ${sufixo}`, doc: '', email: '', phone: '', address: '', notes: '' } });
    await invoke('op_stock_min_set', { item, min: 10 });
    await rejects(invoke('op_stock_move', { movement: { item, kind: 'saida', qty: 1, cost: null, date: '2026-12-01', note: '' } }), /Saldo insuficiente/);
    document.querySelectorAll('#windows .win[aria-label="Camelot"] .win-ctl .c').forEach((b) => b.click());
    await sleep(300);
    wm.open('camelot', { payload: { modulo: 'estoque' } });
    const w = await waitFor(() => focusedWin()?.querySelector('[data-modulo="estoque"] .op-kpis') && focusedWin(), 5000, 'Estoque');
    const linhaEstoque = () => [...w.querySelectorAll('[data-modulo="estoque"] .op-tr')].find((r) => r.textContent.includes(nome));
    assert((await waitFor(linhaEstoque, 3000, 'produto no Estoque')).textContent.includes('Sem estoque'), linhaEstoque()?.textContent);
    // reposição: o Estoque monta o pedido em Compras com o que está no mínimo
    byText(w, '.btn', 'Pedir em Compras').click();
    const linha = await waitFor(() => [...w.querySelectorAll('[data-modulo="compras"] .cm-compra-line:not(.op-lhead)')].find((l) => l.querySelector('input')?.value === nome), 4000, 'pedido sugerido em Compras');
    assert(linha.querySelectorAll('input')[1].value === '20', `quantidade sugerida: ${linha.querySelectorAll('input')[1].value}`);
    const sel = w.querySelector('[data-modulo="compras"] select[aria-label="Fornecedor"]');
    sel.value = String(forn); sel.dispatchEvent(new Event('change'));
    const custo = linha.querySelector('input[aria-label="Custo unitário"]');
    custo.value = '2,50'; custo.dispatchEvent(new Event('input'));
    byText(w, '.btn', 'Salvar').click();
    await waitFor(() => /Pedido C\d{4}-\d{3}/.test(w.querySelector('[data-modulo="compras"] .op-head h2')?.textContent || ''), 4000, 'pedido salvo');
    const numero = w.querySelector('[data-modulo="compras"] .op-head h2').textContent.replace('Pedido ', '');
    byText(w, '.btn', 'Receber…').click();
    (await waitFor(() => byText(document, '.share-overlay .btn.primary', 'Receber'), 3000, 'diálogo de recebimento')).click();
    await waitFor(() => w.textContent.includes('Recebido em'), 4000, 'pedido recebido');
    const s = (await invoke('op_stock')).find((x) => x.item === item);
    assert(s && s.qty === 20 && s.cost === 250 && s.value === 5000, JSON.stringify(s));
    const pagar = (await invoke('op_entries')).filter((e) => e.kind === 'pagar' && e.description.includes(numero));
    assert(pagar.length === 1 && pagar[0].amount === 5000 && pagar[0].party === forn, JSON.stringify(pagar));
    const pid = (await invoke('op_purchases')).find((x) => x.number === numero)?.id;
    await rejects(invoke('op_purchase_delete', { id: pid }), /não se exclui/);
    await invoke('op_stock_move', { movement: { item, kind: 'ajuste', qty: 18, cost: null, date: new Date().toISOString().slice(0, 10), note: 'contagem' } });
    const movs = await invoke('op_stock_moves', { item });
    assert(movs.length === 2 && movs.some((m) => m.kind === 'compra' && m.purchase === pid) && movs.some((m) => m.kind === 'ajuste' && m.qty === -2), JSON.stringify(movs));
    // a outra ponta: o Estoque desta janela mostra o saldo novo
    byText(w, '.st-nav-btn', 'Camelot').click();
    (await waitFor(() => [...w.querySelectorAll('.office-tile')].find((x) => x.querySelector('strong')?.textContent === 'Estoque'), 3000, 'grade')).click();
    await waitFor(() => linhaEstoque()?.textContent.includes('18 un') && linhaEstoque().textContent.includes('Em estoque'), 4000, 'saldo 18 no Estoque');
    w.querySelector('.win-ctl .c').click();
    return `${numero}: 20 un a R$ 2,50 recebidas (A pagar R$ 50,00), inventário 18; recebido não se exclui`;
  });
  await step('Camelot › Faturamento: proposta aceita faturada pela tela troca as parcelas, baixa o estoque e o cancelamento estorna', async () => {
    const wm = await import('../windows/wm.js');
    const sufixo = Date.now() % 100000;
    const produto = `Lâmpada Teste ${sufixo}`;
    const item = await invoke('op_item_save', { item: { id: 0, kind: 'produto', code: '', name: produto, unit: 'un', price: 1500 } });
    await invoke('op_stock_move', { movement: { item, kind: 'entrada', qty: 5, cost: 800, date: '2026-12-01', note: '' } });
    const client = await invoke('op_party_save', { party: { id: 0, kind: 'cliente', name: `Cliente Fatura ${sufixo}`, doc: '', email: '', phone: '', address: '', notes: '' } });
    const pid = await invoke('op_proposal_save', { proposal: { id: 0, number: '', client, title: 'Iluminação', status: 'rascunho', created: 0, valid_days: 15, discount: 0, terms: '', notes: '',
      lines: [{ description: produto, qty: 2, unit: 'un', price: 1500 }, { description: 'Instalação', qty: 1, unit: 'h', price: 9000 }] } });
    await invoke('op_proposal_accept', { id: pid, firstDue: '2027-01-10', installments: 2 });
    document.querySelectorAll('#windows .win[aria-label="Camelot"] .win-ctl .c').forEach((b) => b.click());
    await sleep(300);
    wm.open('camelot', { payload: { modulo: 'vendas', section: 'propostas', proposal: pid } });
    const w = await waitFor(() => focusedWin()?.querySelector('[data-modulo="vendas"] .op-lines') && focusedWin(), 5000, 'proposta em Vendas');
    (await waitFor(() => byText(w, '.btn', 'Faturar…'), 3000, 'botão Faturar')).click();
    await waitFor(() => /Fatura F\d{4}-\d{3}/.test(w.querySelector('[data-modulo="faturamento"] .op-head h2')?.textContent || ''), 4000, 'rascunho da fatura');
    const numero = w.querySelector('[data-modulo="faturamento"] .op-head h2').textContent.replace('Fatura ', '');
    assert(w.querySelector('[data-modulo="faturamento"] .cm-compra-line:not(.op-lhead) select').value === String(item), 'item da proposta ligado ao produto do catálogo');
    byText(w, '.btn', 'Emitir…').click();
    const dlg = await waitFor(() => document.querySelector('.share-overlay'), 3000, 'diálogo de emissão');
    assert(dlg.querySelector('input[type="checkbox"]')?.checked, 'baixa no estoque marcada por padrão');
    byText(dlg, '.btn.primary', 'Emitir').click();
    await waitFor(() => w.textContent.includes('Emitida em'), 4000, 'fatura emitida');
    const entradas = await invoke('op_entries');
    assert(!entradas.some((e) => e.proposal === pid), 'parcelas da proposta continuam no Financeiro');
    const fat = (await invoke('op_invoices')).find((f) => f.number === numero);
    assert(fat && fat.total === 12000 && fat.parcelas.length === 1 && fat.parcelas[0].amount === 12000 && fat.stock, JSON.stringify(fat));
    assert((await invoke('op_stock')).find((s) => s.item === item)?.qty === 3, 'baixa de 2 unidades');
    await rejects(invoke('op_invoice_from_proposal', { proposal: pid }), /já tem a fatura/);
    await invoke('op_invoice_cancel', { id: fat.id, date: '2026-12-09' });
    assert((await invoke('op_stock')).find((s) => s.item === item)?.qty === 5, 'estorno devolveu ao estoque');
    assert(!(await invoke('op_entries')).some((e) => fat.parcelas.some((p) => p.id === e.id)), 'parcelas da fatura cancelada continuam');
    w.querySelector('.win-ctl .c').click();
    return `${numero}: R$ 120,00 em A receber no lugar das parcelas da proposta; 2 un baixadas e estornadas ao cancelar`;
  });
  await step('Camelot › PDV: caixa aberto, código de barras + Enter, troco, F2 conclui (estoque e Financeiro), cancelar estorna e fechamento com diferença', async () => {
    const wm = await import('../windows/wm.js');
    const codigo = `789${String(Date.now()).slice(-10)}`;
    const item = await invoke('op_item_save', { item: { id: 0, kind: 'produto', code: codigo, name: `Café Teste ${codigo.slice(-4)}`, unit: 'un', price: 1890 } });
    await invoke('op_stock_move', { movement: { item, kind: 'entrada', qty: 3, cost: 1200, date: '2026-12-01', note: '' } });
    document.querySelectorAll('#windows .win[aria-label="Camelot"] .win-ctl .c').forEach((b) => b.click());
    await sleep(300);
    // caixa fechado não vende (decisão #148); abre com fundo de R$ 100,00
    if (await invoke('op_cash_current')) await invoke('op_cash_close', { counted: 0, notes: 'autoteste' });
    await rejects(invoke('op_sale_finish', { sale: { payment: 'pix', discount: 0, received: 0, lines: [{ item, qty: 1, price: 1890 }] } }), /caixa está fechado/);
    await invoke('op_cash_open', { opening: 10000 });
    wm.open('camelot', { payload: { modulo: 'pdv' } });
    const w = await waitFor(() => focusedWin()?.querySelector('[data-modulo="pdv"] .cm-pdv-busca input') && focusedWin(), 5000, 'PDV');
    const ler = async () => {
      const b = w.querySelector('.cm-pdv-busca input');
      b.value = codigo; b.dispatchEvent(new Event('input'));
      w.querySelector('.cm-pdv-busca input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await sleep(100);
    };
    await ler(); await ler();
    const linha = await waitFor(() => w.querySelector('.cm-pdv-linha'), 2000, 'item no carrinho');
    assert(w.querySelectorAll('.cm-pdv-linha').length === 1 && linha.querySelector('input').value === '2', 'o mesmo código soma no carrinho');
    const rec = w.querySelector('input[aria-label="Valor recebido em dinheiro"]');
    rec.value = '50,00'; rec.dispatchEvent(new Event('change'));
    await waitFor(() => w.querySelector('.cm-pdv-carrinho')?.textContent.includes('12,20'), 2000, 'troco de R$ 12,20');
    w.querySelector('.cm-pdv-busca input').dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }));
    await waitFor(() => w.textContent.includes('Última venda') && !w.querySelector('.cm-pdv-linha'), 4000, 'venda concluída');
    const hoje = (await invoke('op_sales', { date: null }))[0];
    assert(hoje && hoje.total === 3780 && hoje.received === 5000 && hoje.payment === 'dinheiro' && hoje.status === 'concluida', JSON.stringify(hoje));
    assert((await invoke('op_stock')).find((s) => s.item === item)?.qty === 1, 'baixa de 2');
    const lanc = (await invoke('op_entries')).find((e) => e.description.startsWith(`Venda ${hoje.number}`));
    assert(lanc && lanc.amount === 3780 && lanc.paid === lanc.due, JSON.stringify(lanc));
    await rejects(invoke('op_sale_finish', { sale: { payment: 'pix', discount: 0, received: 0, lines: [{ item, qty: 2, price: 1890 }] } }), /Saldo insuficiente/);
    await invoke('op_sale_cancel', { id: hoje.id });
    assert((await invoke('op_stock')).find((s) => s.item === item)?.qty === 3, 'estorno');
    assert(!(await invoke('op_entries')).some((e) => e.id === lanc.id), 'lançamento da venda cancelada continua');
    // sessão de caixa: sangria acima do esperado recusa; suprimento soma; fechamento mostra a diferença
    await rejects(invoke('op_cash_move', { kind: 'sangria', amount: 20000, note: '' }), /Não há tanto dinheiro/);
    await invoke('op_cash_move', { kind: 'suprimento', amount: 1000, note: 'moedas' });
    const nav = [...w.querySelectorAll('.st-nav button')].find((b) => b.textContent.includes('Caixa'));
    nav.click();
    await waitFor(() => w.textContent.includes('Esperado na gaveta') && w.textContent.includes('110,00'), 3000, 'caixa: esperado R$ 110,00 (venda cancelada não conta)');
    const f = await invoke('op_cash_close', { counted: 10950, notes: '' });
    assert(f.expected === 11000 && f.diff === -50 && f.sales === 0, JSON.stringify(f));
    await rejects(invoke('op_sale_cancel', { id: hoje.id }), /./);
    w.querySelector('.win-ctl .c').click();
    return `${hoje.number}: 2 × R$ 18,90 em dinheiro, troco R$ 12,20; estoque 3 → 1 → 3 ao cancelar; caixa fechado com falta de R$ 0,50`;
  });
  await step('Camelot › Vendas e RH: proposta aceita vira conta a receber; folha de 2026 calculada e mostrada na tela', async () => {
    await rejects(invoke('op_party_save', { party: { id: 0, kind: 'cliente', name: 'X', doc: '111.111.111-11', email: '', phone: '', address: '', notes: '' } }), /inválido/);
    await invoke('op_company_set', { company: { name: 'Oficina Teste Ltda', doc: '11.222.333/0001-81', email: 'contato@teste.com', phone: '', address: 'Rua A, 1' } });
    const client = await invoke('op_party_save', { party: { id: 0, kind: 'cliente', name: 'Cliente Teste', doc: '529.982.247-25', email: '', phone: '', address: '', notes: '' } });
    const pid = await invoke('op_proposal_save', { proposal: { id: 0, number: '', client, title: 'Site novo', status: 'rascunho', created: 0, valid_days: 15, discount: 5000, terms: '', notes: '',
      lines: [{ description: 'Design', qty: 10, unit: 'h', price: 15000 }, { description: 'Hospedagem', qty: 12, unit: 'mês', price: 4990 }] } });
    const props = await invoke('op_proposals');
    const p = props.find((x) => x.id === pid);
    // número sequencial do ano: as etapas do Camelot anteriores (Faturamento, PDV) já criam propostas neste HOME
    assert(p && /^\d{4}-\d{3}$/.test(p.number) && p.total === 150000 + 59880 - 5000, JSON.stringify(p));
    await invoke('op_proposal_accept', { id: pid, firstDue: '2026-06-10', installments: 3 });
    const rec = (await invoke('op_entries')).filter((e) => e.proposal === pid);
    assert(rec.length === 3 && rec.reduce((s, e) => s + e.amount, 0) === p.total && rec[2].due === '2026-08-10', JSON.stringify(rec));
    await invoke('op_employee_save', { employee: { id: 0, name: 'Ana Teste', cpf: '529.982.247-25', role: 'Analista', salary: 590000, dependents: 0, admitted: '2026-01-05', active: true } });
    const pr = await invoke('op_payroll', { month: '2026-05' });
    const s = pr.slips.find((x) => x.name === 'Ana Teste');
    assert(s && s.irrf > 0 && s.net === s.gross - s.inss - s.irrf && s.fgts === 47200, JSON.stringify(s));
    const wm = await import('../windows/wm.js');
    document.querySelectorAll('#windows .win[aria-label="Camelot"] .win-ctl .c').forEach((b) => b.click());
    await sleep(300);
    wm.open('ops', { payload: { section: 'folha' } });
    const w = await waitFor(() => [...document.querySelectorAll('#windows .win')].find((x) => x.getAttribute('aria-label') === 'Camelot' && x.querySelector('[data-modulo="rh"] .op-table')), 6000, 'folha na tela');
    assert(w.textContent.includes('Ana Teste'), 'funcionário não aparece');
    wm.open('ops', { payload: { section: 'propostas' } }); // Propostas mora em Vendas: a mesma janela troca de módulo
    await waitFor(() => w.textContent.includes('Site novo') && w.querySelector('.op-chip.aceita'), 3000, 'proposta aceita na lista');
    w.querySelector('.win-ctl .c').click();
    return `proposta ${p.number} em 3 parcelas; líquido R$ ${(s.net / 100).toFixed(2)} (INSS ${(s.inss / 100).toFixed(2)}, IRRF ${(s.irrf / 100).toFixed(2)})`;
  });
  await step('Camelot › RH: férias, 13º e rescisão calculados; rescisão pela tela, lançada a pagar e funcionário inativado', async () => {
    const ana = (await invoke('op_employees')).find((e) => e.name === 'Ana Teste');
    assert(ana, 'funcionária da etapa anterior');
    const amt = (st, re) => st.lines.find((l) => re.test(l.label))?.amount ?? 0;
    const d13 = await invoke('op_thirteenth', { employee: ana.id, year: 2026, average: 0, firstPaid: null });
    assert(amt(d13, /^13º salário \(12\/12/) === 590000 && amt(d13, /^1ª parcela/) === 295000 && d13.net === d13.gross - d13.discounts && amt(d13, /^INSS/) > 0, JSON.stringify(d13));
    const fer = await invoke('op_vacation', { employee: ana.id, start: '2026-12-01', absences: 0, days: 0, sell: true, average: 0 });
    assert(amt(fer, /^Férias \(20 dias\)/) === 393333 && amt(fer, /^Abono pecuniário/) === 196667 && fer.fgts > 0, JSON.stringify(fer.lines));
    await rejects(invoke('op_vacation', { employee: ana.id, start: '2026-12-01', absences: 40, days: 0, sell: false, average: 0 }), /faltas/);
    // rescisão pela tela: botão direito › Rescisão… › Calcular
    const wm = await import('../windows/wm.js');
    document.querySelectorAll('#windows .win[aria-label="Camelot"] .win-ctl .c').forEach((b) => b.click());
    await sleep(300);
    wm.open('ops', { payload: { section: 'folha' } });
    const w = await waitFor(() => [...document.querySelectorAll('#windows .win')].find((x) => x.getAttribute('aria-label') === 'Camelot' && x.querySelector('[data-modulo="rh"] .op-table')), 6000, 'folha na tela');
    const row = [...w.querySelectorAll('.op-tr')].find((r) => r.textContent.includes('Ana Teste'));
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 300 }));
    const item = await waitFor(() => [...document.querySelectorAll('.menu .it')].find((x) => x.textContent.includes('Rescisão…')), 2000, 'menu Rescisão');
    item.click();
    const dlg = await waitFor(() => document.querySelector('[role="dialog"][aria-label^="Rescisão — Ana"]'), 3000, 'formulário da rescisão');
    const endI = dlg.querySelector('input[type="date"]');
    endI.value = '2026-06-15';
    [...dlg.querySelectorAll('.btn.primary')].find((b) => b.textContent === 'Calcular').click();
    const stD = await waitFor(() => document.querySelector('.op-stmt'), 5000, 'demonstrativo');
    const txt = stD.textContent;
    for (const want of ['Saldo de salário (15 dias)', 'Aviso prévio indenizado (30 dias)', '13º proporcional (7/12)', 'Férias proporcionais (6/12)', 'Saque de 100% do FGTS'])
      assert(txt.includes(want), `faltou “${want}” em: ${txt.slice(0, 400)}`);
    [...stD.querySelectorAll('.btn')].find((b) => b.textContent === 'Lançar a pagar').click();
    const due = await waitFor(() => document.querySelector('[role="dialog"][aria-label="Lançar a pagar"]'), 3000, 'vencimento');
    [...due.querySelectorAll('.btn.primary')].find((b) => b.textContent === 'Lançar').click();
    const until = async (fn, what) => { for (let i = 0; i < 50; i++) { const v = await fn(); if (v) return v; await sleep(80); } throw new Error(`timeout: ${what}`); };
    const entry = await until(async () => (await invoke('op_entries')).find((e) => e.kind === 'pagar' && /Rescisão/.test(e.description)), 'conta a pagar');
    assert(entry.amount > 0, JSON.stringify(entry));
    [...stD.querySelectorAll('.btn')].find((b) => b.textContent === 'Marcar como inativo').click();
    const ok = await waitFor(() => [...document.querySelectorAll('.btn')].find((b) => b.textContent === 'Marcar inativo'), 3000, 'confirmação');
    ok.click();
    await until(async () => (await invoke('op_employees')).find((e) => e.id === ana.id && !e.active), 'inativa');
    [...stD.querySelectorAll('.btn')].find((b) => b.textContent === 'Fechar').click();
    w.querySelector('.win-ctl .c').click();
    return `13º R$ ${(d13.net / 100).toFixed(2)} líquido na 2ª parcela; férias com abono; rescisão R$ ${(entry.amount / 100).toFixed(2)} lançada a pagar; Ana inativa`;
  });
  await step('Typo (estilo Google Fonts): catálogo sob clique, sistema e pastas no índice, baixar pela tela, Amostra/Testar/Glifos/Sobre, favorito, coleção por arrastar, ativar sem sobrescrever, CSS e outros apps', async () => {
    const home = (await invoke('vault_path')).replace(/\/Documents\/ExcaliburVault$/, '');
    // a janela do autoteste é um app real: começa de um estado conhecido
    for (const f of await invoke('font_library')) await invoke('font_remove', { family: f.family });
    const ts0 = (await invoke('font_catalog')).ts;
    const wm = await import('../windows/wm.js');
    const fonte = await import('../fonts/fonte.js');
    wm.open('typeface');
    const w = await waitFor(() => focusedWin()?.getAttribute('aria-label') === 'Typo' && focusedWin()?.querySelector('.gf') && focusedWin(), 8000, 'janela do Typo');
    await waitFor(() => !/Lendo as fontes/.test(w.querySelector('.gf-count')?.textContent || 'Lendo as fontes'), 60000, 'índice das fontes do computador');
    await sleep(1200);
    assert((await invoke('font_catalog')).ts === ts0, 'o catálogo foi baixado sem clique');
    const fams = () => fonte._debug().families();
    const sys = fams().filter((f) => f.sources.includes('sistema'));
    assert(sys.length > 10 && sys.some((f) => f.faces.length > 1), `fontes do sistema no índice: ${sys.length}`);
    // origem pela barra lateral
    // barra lateral com nomes (decisão #219): nenhum item só de ícone; o lugar escolhido é um só
    const lugares = [...w.querySelectorAll('.gf-lugar')];
    assert(lugares.length >= 6 && lugares.every((b) => b.querySelector('.t').getClientRects()[0]?.width > 20), 'item da barra lateral sem nome visível');
    w.querySelector('.gf-lugar[data-src="sistema"]').click();
    await waitFor(() => w.querySelectorAll('.gf-card').length > 0 && [...w.querySelectorAll('.gf-card')].every((c) => fams().find((f) => f.key === c.dataset.family)?.sources.includes('sistema')), 6000, 'filtro Sistema');
    assert(w.querySelectorAll('.gf-lugar.on').length === 1 && w.querySelector('.gf-res-head h2').textContent === 'Sistema', 'lugar escolhido');
    w.querySelector('.gf-chip[data-filtro="Alfabeto"]').click();
    (await waitFor(() => [...document.querySelectorAll('.menu .it')].find((x) => x.textContent.includes('Grego')), 2000, 'menu Alfabeto')).click();
    await waitFor(() => /Alfabeto: Grego/.test(w.querySelector('.gf-filtros').textContent), 2000, 'filtro aplicado');
    byText(w, 'button', 'Limpar filtros').click();
    byText(w, '.gf-lugar .t', 'Todas as fontes').click();
    // catálogo pelo clique (faixa "Baixar catálogo" ou ícone de atualizar)
    await sleep(1100);
    (byText(w, 'button', 'Baixar catálogo') || w.querySelector('.gf-lugar[data-src="google"]').click() || w.querySelector('button[aria-label="Atualizar catálogo do Google Fonts"]')).click();
    const cat = await (async () => { for (let i = 0; i < 300; i++) { const c = await invoke('font_catalog'); if (c.ts > ts0) return c; await sleep(200); } throw new Error('catálogo não atualizou em 60 s'); })();
    assert(cat.families.length > 1000, `catálogo: ${cat.families.length}`);
    // buscar e baixar pela tela
    setInput(w.querySelector('.gf-search input'), 'Lora');
    const baixar = await waitFor(() => w.querySelector('.gf-card[data-family="lora"] button[aria-label="Baixar Lora"]'), 6000, 'Baixar Lora no cartão');
    baixar.click();
    await waitFor(() => w.querySelector('.gf-card[data-family="lora"] .gf-prev:not(.loading)'), 90000, 'Lora baixada e desenhada');
    const lora = fams().find((f) => f.key === 'lora');
    assert(lora.faces.length >= 2 && lora.variable && lora.sources.includes('biblioteca') && lora.sources.includes('google'), JSON.stringify(lora.sources));
    assert(!w.querySelector('.gf-card[data-family="lora"] .gf-prev.err'), 'amostra com erro');
    // página da família
    w.querySelector('.gf-card[data-family="lora"]').click();
    await waitFor(() => w.querySelector('.gf-tab[data-tab="amostra"].on') && w.querySelectorAll('.gf-style .gf-prev:not(.loading)').length >= 2, 8000, 'Amostra');
    w.querySelector('.gf-tab[data-tab="testar"]').click();
    const wght = await waitFor(() => w.querySelector('input[data-axis="wght"]'), 6000, 'eixo wght');
    wght.value = '700'; wght.dispatchEvent(new Event('input', { bubbles: true }));
    assert(/"wght" 700/.test(w.querySelector('.gf-area').style.fontVariationSettings), 'eixo não aplicado');
    const feat = await waitFor(() => w.querySelector('.gf-feats [data-feat]'), 8000, 'recursos OpenType');
    const tag = feat.dataset.feat; feat.click();
    // o WebKit escreve `"liga" 1` como `"liga"` (1 é o valor padrão)
    await waitFor(() => new RegExp(`"${tag}"(\\s+1)?\\s*(,|$)`).test(w.querySelector('.gf-area')?.style.fontFeatureSettings || ''), 4000, 'recurso aplicado');
    w.querySelector('.gf-tab[data-tab="glifos"]').click();
    await waitFor(() => w.querySelectorAll('.gf-glyph').length > 100, 8000, 'grade de glifos');
    w.querySelector('.gf-glyph').click();
    assert(!w.querySelector('.gf-glyph-big').hidden, 'glifo ampliado');
    w.querySelector('.gf-tab[data-tab="sobre"]').click();
    await waitFor(() => /SIL Open Font License/i.test(w.querySelector('.gf-license')?.textContent || ''), 6000, 'licença');
    // favorito pela página e coleção arrastando o cartão
    w.querySelector('.gf-fam-head button[aria-label="Favoritar"]').click();
    await sleep(400);
    assert((await invoke('font_favs')).includes('Lora'), 'favorito');
    const colId = await invoke('font_collection_save', { collection: { id: 0, name: 'Projeto X', families: [] } });
    await fonte._debug().reload();
    w.querySelector('button[aria-label="Voltar para a lista"]').click();
    const cardEl = await waitFor(() => w.querySelector('.gf-card[data-family="lora"]'), 4000, 'cartão Lora');
    const colEl = await waitFor(() => w.querySelector(`.gf-col[data-col="${colId}"]`), 4000, 'coleção na barra lateral');
    const dt = new DataTransfer();
    cardEl.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
    colEl.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    colEl.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    for (let i = 0; i < 20 && !(await invoke('font_collections')).find((c) => c.id === colId)?.families.includes('Lora'); i++) await sleep(150);
    assert((await invoke('font_collections')).find((c) => c.id === colId).families.includes('Lora'), 'arrastar para a coleção');
    // ativar no "Mac" (HOME temporário): não sobrescreve um arquivo que já existe
    const sysDir = `${home}/Library/Fonts`;
    await invoke('fs_mkdir', { parent: home, name: 'Library' }).catch(() => {});
    await invoke('fs_mkdir', { parent: `${home}/Library`, name: 'Fonts' }).catch(() => {});
    await invoke('fs_write_text', { path: `${sysDir}/${lora.faces[0].file}`, content: 'arquivo do usuario' });
    const act = await invoke('font_activate', { ids: lora.faces.map((f) => f.id) });
    assert(act.skipped.includes(lora.faces[0].file) && act.activated === lora.faces.length - 1, JSON.stringify(act));
    assert((await invoke('font_deactivate', { ids: lora.faces.map((f) => f.id) })) === act.activated, 'desativar');
    assert((await invoke('fs_read_text', { path: `${sysDir}/${lora.faces[0].file}` })) === 'arquivo do usuario', 'mexeu no arquivo do usuário');
    // exportar @font-face e usar a pasta exportada como "pasta de fontes"
    const out = await invoke('font_export_css', { families: ['Lora'], dest: home });
    const css = await invoke('fs_read_text', { path: `${out}/fontes.css` });
    assert(css.includes('font-family: "Lora";'), css.slice(0, 160));
    const withFolder = await invoke('font_folder_add', { path: out });
    assert(withFolder.some((f) => f.source === 'pasta' && f.family === 'Lora'), 'pasta não entrou no índice');
    await invoke('font_folder_remove', { path: out });
    // glifos de uma fonte do sistema e ids inválidos recusados
    const helv = sys.find((f) => /helvetica|arial|geneva/i.test(f.family)) || sys[0];
    const det = await invoke('font_face_detail', { id: helv.faces[0].id });
    assert(det.chars.includes(65), `glifos de ${helv.family}`);
    await rejects(invoke('font_face_bytes', { id: '../../etc/passwd' }), /não encontrada/);
    await rejects(invoke('font_file', { family: 'Lora', file: '../../settings.json' }), /fora da família/);
    // Estúdio › Vetor e Escritório › Documento enxergam a família baixada
    const { familias } = await import('../studio/fontes.js');
    const V = await import('../studio/vetor/doc.js');
    assert((await familias(true)).includes('Lora'), 'Lora fora do seletor do Vetor');
    const txt = (fonte) => V.caixa(V.obj({ ...V.AP, ...V.TXT, tipo: 'texto', t: 'Agora Lora', tam: 64, fonte, m: [1, 0, 0, 1, 0, 0] })).w;
    assert(Math.abs(txt('Lora') - txt('Helvetica')) > 1, 'texto em Lora com a largura da Helvetica');
    const { createDocumento } = await import('../office/documento.js');
    const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:-9999px;top:0;width:800px;height:600px'; document.body.append(host);
    try { createDocumento(host); await waitFor(() => [...host.querySelectorAll('select[aria-label="Fonte"] option')].some((o) => o.value === 'Lora'), 4000, 'Lora no Documento'); } finally { host.remove(); }
    return `${cat.families.length} no Google Fonts; ${sys.length} famílias do sistema; Lora baixada pela tela (${lora.faces.length} faces) com eixo, recurso “${tag}”, glifos e licença; coleção por arrastar; ativar preservou o arquivo do usuário; pasta local indexada; Vetor e Documento ok`;
  });

  await step('Nova: rosto animado reage ao que você escreve (janela e Nova rápida)', async () => {
    (await import('../windows/wm.js')).open('ai');
    const w = await waitFor(() => focusedWin()?.getAttribute('aria-label') === 'Nova' && focusedWin(), 5000, 'janela da Nova');
    // uma conversa de um passo anterior pode estar aberta: começa outra (a tela vazia é a do rosto grande)
    if (!w.querySelector('.ai-ola')) [...w.querySelectorAll('button')].find((b) => b.textContent.includes('Nova conversa'))?.click();
    const grande = await waitFor(() => w.querySelector('.ai-ola .nr'), 4000, 'rosto na conversa vazia');
    // decisão #168: sem o rosto pequeno na caixa de texto; só o grande reage
    const caixa = w.querySelector('.ai-caixa textarea');
    const vistos = [];
    for (const [t, esperado] of [['obrigado, Nova!', 'apaixonada'], ['meu gato morreu', 'chorando'], ['abra a agenda', 'neutra']]) {
      caixa.value = t; caixa.dispatchEvent(new Event('input', { bubbles: true }));
      assert(grande.dataset.x === esperado, `“${t}” → ${grande.dataset.x}, esperado ${esperado}`);
      vistos.push(grande.getAttribute('aria-label'));
    }
    caixa.value = ''; caixa.dispatchEvent(new Event('input', { bubbles: true }));
    const anim = getComputedStyle(grande.querySelector('.nr-pisca')).animationName;
    const reduzir = matchMedia('(prefers-reduced-motion: reduce)').matches;
    assert(reduzir ? anim === 'none' : anim === 'nr-piscar', `piscar: ${anim}`);
    // decisão #129: cócegas ao clicar (ri, depois brinca) e o olhar segue o ponteiro
    grande.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    assert(grande.classList.contains('cocegas') && grande.dataset.x === 'rindo', `cócegas: ${grande.dataset.x}`);
    for (let i = 0; i < 3; i++) grande.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    assert(grande.dataset.x === 'lingua', `4 cliques: ${grande.dataset.x}`);
    await waitFor(() => !grande.classList.contains('cocegas') && grande.dataset.x === 'neutra', 3000, 'volta da cócegas à expressão de antes');
    if (!reduzir) {
      const r = grande.getBoundingClientRect();
      dispatchEvent(new PointerEvent('pointermove', { clientX: r.left - 400, clientY: r.top + r.height / 2 }));
      await waitFor(() => Number(grande.style.getPropertyValue('--gx')) < -0.5, 2000, 'olhar para a esquerda');
      vistos.push(`cócegas e olhar (gx ${grande.style.getPropertyValue('--gx')})`);
    }
    const quick = await import('../ai/nova-quick.js');
    quick.toggle(true);
    const nq = await waitFor(() => document.querySelector('.nq-bar .nr'), 3000, 'rosto na Nova rápida');
    const campo = document.querySelector('.nq-bar input');
    campo.value = 'kkkk que piada'; campo.dispatchEvent(new Event('input', { bubbles: true }));
    assert(nq.dataset.x === 'rindo', `Nova rápida: ${nq.dataset.x}`);
    quick.toggle();
    assert(!document.querySelector('.nq-bar'), 'Nova rápida não fechou');
    return vistos.join(' · ');
  });

  await step('Nova agente: ferramentas reais nos apps (modelo simulado), Desfazer, confirmação obrigatória e modo total de acesso', async () => {
    const { runAgent } = await import('../ai/nova-agent.js');
    await invoke('person_save', { person: { id: 0, name: 'Bruna Agente', phone: '+5531977776666', email: 'bruna@exemplo.com', npub: '', notes: '' } });
    // o "modelo" pede ferramentas em sequência, como um modelo com tools faria
    const script = [
      [{ id: 'c1', name: 'search_contacts', arguments: '{"query":"bruna"}' }],
      [{ id: 'c2', name: 'create_event', arguments: '{"title":"Café com Bruna","start":"2026-12-03T10:00","location":"Padaria"}' },
       { id: 'c3', name: 'create_note', arguments: '{"title":"Pauta do café","content":"- orçamento\\n- prazos"}' }],
      [{ id: 'c4', name: 'delete_event', arguments: '{"id":999999,"title":"Reunião antiga"}' }],
      null,
    ];
    const seen = [];
    let round = 0;
    const complete = async (msgs, tools) => {
      seen.push(msgs[msgs.length - 1]);
      assert(tools.some((t) => t.function.name === 'create_event') && msgs[0].role === 'system' && /Nova/.test(msgs[0].content), 'prompt/ferramentas');
      const calls = script[round++];
      return calls ? { content: '', tool_calls: calls } : { content: 'Marquei o café com a Bruna na quarta às 10h e criei a pauta.', tool_calls: [] };
    };
    const asked = [];
    const { reply, steps } = await runAgent({ text: 'marca um café com a Bruna quarta 10h, cria a pauta e apaga a reunião antiga', complete, confirm: async (c) => { asked.push(c.name); return false; } });
    assert(/café/i.test(reply), reply);
    assert(seen.some((m) => m.role === 'tool' && /Bruna Agente/.test(m.content)), 'resultado da busca não voltou ao modelo');
    assert(asked.join() === 'delete_event', `confirmação: ${asked}`);
    const st = Object.fromEntries(steps.map((x) => [x.name, x]));
    assert(st.create_event.status === 'done' && st.create_note.status === 'done' && st.delete_event.status === 'denied', JSON.stringify(steps.map((x) => [x.name, x.status, x.error])));
    const occ = await invoke('agenda_range', { from: '2026-12-03T00:00', to: '2026-12-04T00:00' });
    assert(occ.some((o) => o.title === 'Café com Bruna' && o.location === 'Padaria'), 'compromisso não criado');
    const notes = await invoke('notes_search', { query: 'orçamento' });
    assert(notes.some((n) => /Pauta do café/.test(n.name)), 'nota não criada');
    await st.create_event.undo();
    const after = await invoke('agenda_range', { from: '2026-12-03T00:00', to: '2026-12-04T00:00' });
    assert(!after.some((o) => o.title === 'Café com Bruna'), 'Desfazer não apagou');
    await st.create_note.undo();
    // ferramenta inexistente e data inválida viram erro para o modelo, sem quebrar
    let r2 = 0;
    const { steps: s2 } = await runAgent({ text: 'x', complete: async () => (r2++ === 0 ? { content: '', tool_calls: [{ id: 'z', name: 'format_disk', arguments: '{}' }, { id: 'y', name: 'create_event', arguments: '{"title":"x","start":"amanhã"}' }] } : { content: 'ok', tool_calls: [] }) });
    assert(s2.every((x) => x.status === 'error'), JSON.stringify(s2));
    // decisão #137: a frase de ativação responde sem modelo; no modo total vão todas as ferramentas;
    // mandar pela Távola (que envia de verdade) pede o "sim" mesmo sendo uma ação comum
    const ag = await import('../ai/nova-agent.js'), { toolSchemas } = await import('../ai/nova-tools.js');
    const at = await runAgent({ text: 'Ativar modo total de acesso para a Nova no Excalibur.', complete: async () => { throw new Error('a ativação não deveria chamar o modelo'); } });
    assert(ag.modoTotal() && /Modo total de acesso ligado/.test(at.reply) && /Cofre fica fora/.test(at.reply), at.reply);
    let enviadas = 0;
    const pedido = [];
    const r3 = await runAgent({ text: 'oi', confirm: async (c) => { pedido.push(c.name); return false; }, complete: async (msgs, tools) => {
      enviadas = enviadas || tools.length;
      assert(/Modo total de acesso ligado/.test(msgs[0].content) && /nunca lê o Cofre/.test(msgs[0].content), 'prompt do modo total');
      return msgs.some((m) => m.role === 'tool') ? { content: 'ok', tool_calls: [] } : { content: '', tool_calls: [{ id: 'm1', name: 'message_contact', arguments: '{"who":"Bruna Agente","service":"tavola","text":"Oi, Bruna!"}' }] };
    } });
    assert(enviadas === toolSchemas().length, `modo total levou ${enviadas} de ${toolSchemas().length} ferramentas`);
    assert(pedido.join() === 'message_contact' && r3.steps[0].status === 'denied', `Távola sem confirmação: ${JSON.stringify(r3.steps.map((x) => [x.name, x.status]))}`);
    const des = await runAgent({ text: 'desativar modo total' });
    assert(!ag.modoTotal() && /desligado/.test(des.reply), des.reply);
    // Nova rápida abre com ⌥Espaço e fecha com Esc
    dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', altKey: true, bubbles: true }));
    const q = await waitFor(() => document.querySelector('.nq input'), 4000, 'Nova rápida');
    q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await waitFor(() => !document.querySelector('.nq'), 2000, 'fechar Nova rápida');
    return '4 rodadas: busca, compromisso, nota, exclusão negada; Desfazer ok; erros devolvidos ao modelo; modo total com todas as ferramentas; Távola pede o sim; ⌥Espaço ok';
  });

  await step('Nova núcleo: semana planejada pelos padrões sem ninguém no meio (uma confirmação para criar tudo), busca unificada, conflito e script na caixa de areia', async () => {
    // decisão #197; o modelo é simulado (sequência fixa de chamadas), as ferramentas e os dados são os reais
    const home = (await invoke('vault_path')).replace(/\/Documents\/ExcaliburVault$/, '');
    const { runAgent } = await import('../ai/nova-agent.js');
    const { proximaSegunda } = await import('../ai/nova-nucleo.js');
    const ymd = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    const hoje = new Date(), seg = proximaSegunda(hoje), criados = [];
    const salvar = async (title, start, end) => criados.push(await invoke('agenda_event_save', { event: { id: 0, title, start, end, all_day: false, location: '', notes: '', color: '', remind: -1, freq: '', until: '' } }));
    for (let k = 1; k <= 4; k++) { // 4 segundas e 3 quartas para trás: "Planejamento núcleo" e "1:1 com Bruna Núcleo"
      const s2 = new Date(seg); s2.setDate(s2.getDate() - 7 * k);
      await salvar('Planejamento núcleo', ymd(s2) + 'T10:30', ymd(s2) + 'T11:00'); // até 11h: num domingo, a "reunião da notch amanhã às 11h" cai nesta segunda; 9h já tem o "Daily do time" diário da etapa da Agenda
      if (k <= 3) { const q4 = new Date(s2); q4.setDate(q4.getDate() + 2); await salvar('1:1 com Bruna Núcleo', ymd(q4) + 'T15:00', ymd(q4) + 'T15:30'); }
    }
    const qua = new Date(seg); qua.setDate(qua.getDate() + 2);
    await salvar('Cliente núcleo', ymd(qua) + 'T15:00', ymd(qua) + 'T16:00'); // ocupa o horário de costume do 1:1
    await salvar('Revisão núcleo', ymd(qua) + 'T15:30', ymd(qua) + 'T16:30'); // e bate com o Cliente
    const pessoa = await invoke('person_save', { person: { id: 0, name: 'Bruna Núcleo', phone: '', email: 'bruna.nucleo@exemplo.com', npub: '', notes: '' } });
    const roteiro = [
      () => [{ id: 'p1', name: 'planejar_semana', arguments: '{}' }],
      (ult) => { const j = /JSON para criar_varios: (.*)$/m.exec(ult)?.[1]; assert(j, 'planejar_semana não devolveu o plano: ' + ult); return [{ id: 'p2', name: 'criar_varios', arguments: JSON.stringify({ events: JSON.parse(j) }) }]; },
      () => [{ id: 'p3', name: 'agenda_conflitos', arguments: JSON.stringify({ from: ymd(seg), to: ymd(new Date(seg.getTime() + 7 * 864e5)) }) }],
      () => [{ id: 'p4', name: 'contexto_unificado', arguments: '{"query":"núcleo"}' }],
      () => [{ id: 'p5', name: 'executar_script', arguments: JSON.stringify({ language: 'shell', goal: 'contar e testar a caixa de areia', code: 'echo feito > resultado.txt; cat resultado.txt; (curl -sm3 https://example.com >/dev/null && echo REDE-ABERTA) || echo sem-rede; (echo x > "$HOME/fora-da-caixa.txt" && echo ESCREVEU-FORA) 2>/dev/null || echo escrita-bloqueada' }) }],
    ];
    let passo = 0;
    const pedidos = [];
    const { reply, steps } = await runAgent({ text: 'Planeje minha próxima semana pelos meus padrões e me diga o que está em andamento no núcleo.', confirm: async (c) => { pedidos.push(c.name); return true; },
      complete: async (msgs) => {
        const ult = [...msgs].reverse().find((m) => m.role === 'tool')?.content || '';
        if (passo < roteiro.length) return { content: '', tool_calls: roteiro[passo++](ult) };
        return { content: 'Missão executada.', tool_calls: [] };
      } });
    const st = Object.fromEntries(steps.map((x) => [x.name, x]));
    assert(steps.every((x) => x.status === 'done'), JSON.stringify(steps.map((x) => [x.name, x.status, x.error])));
    assert(pedidos.join() === 'criar_varios,executar_script', `confirmações: ${pedidos}`);
    const semana = await invoke('agenda_range', { from: ymd(seg) + 'T00:00', to: ymd(new Date(seg.getTime() + 7 * 864e5)) + 'T00:00' });
    const plan = semana.find((o) => o.title === 'Planejamento núcleo'), um = semana.find((o) => o.title === '1:1 com Bruna Núcleo');
    assert(plan?.occ_start.endsWith('T10:30'), `Planejamento não caiu na segunda às 10h30: ${plan?.occ_start} · ${st.planejar_semana?.say}`);
    assert(um && !um.occ_start.endsWith('T15:00'), `1:1 deveria sair das 15h ocupadas: ${um?.occ_start}`);
    const confl = steps.find((x) => x.name === 'agenda_conflitos');
    assert(/conflito/.test(confl.say), 'conflito Cliente × Revisão não apareceu: ' + confl.say);
    const ctx = st.contexto_unificado;
    assert(/[1-9]\d* item/.test(ctx.say), ctx.say);
    const exec = st.executar_script;
    assert(/rodou/.test(exec.say), exec.say);
    const pastas = await invoke('fs_search', { root: home + '/Documents/Nova/Scripts', query: 'resultado', limit: 5 });
    assert(pastas.length, 'o script não gravou na pasta da execução');
    const saida = await invoke('fs_read_text', { path: pastas[0].path.replace(/resultado\.txt$/, 'saida.txt') });
    assert(/feito/.test(saida) && /sem-rede/.test(saida) && /escrita-bloqueada/.test(saida) && !/REDE-ABERTA|ESCREVEU-FORA/.test(saida), 'caixa de areia: ' + saida);
    await st.criar_varios.undo();
    assert(!(await invoke('agenda_range', { from: ymd(seg) + 'T00:00', to: ymd(new Date(seg.getTime() + 7 * 864e5)) + 'T00:00' })).some((o) => o.title === 'Planejamento núcleo'), 'Desfazer não apagou o plano');
    for (const id of criados) await invoke('agenda_event_delete', { id });
    await invoke('person_delete', { id: pessoa });
    return `${steps.length} ferramentas em cadeia, 2 confirmações (criar o plano, rodar o script); plano: Planejamento seg 10h30, 1:1 movido para ${um.occ_start.slice(11)}; conflito apontado; script sem rede e sem escrever fora; "${reply}"`;
  });
  await step('Merlim › Utilidades: área de transferência (sem senhas), trechos, endereço limpo, monitor, estante, acordado, desinstalador e caches', async () => {
    const home = (await invoke('fs_places'))[0].path;
    assert(/\/(tmp|var\/folders|private)/.test(home), `HOME parece real: ${home}`);
    // histórico: liga, copia um texto comum e um texto sensível (copy_sensitive, como o Cofre); só o comum entra
    await invoke('util_clip_set_prefs', { prefs: { on: true, days: 7 } });
    await sleep(1200);
    const marca = 'Excalibur teste ' + Date.now();
    await invoke('util_copy', { text: marca });
    let clips = [];
    for (let i = 0; i < 20 && !clips.some((c) => c.text === marca); i++) { await sleep(300); clips = await invoke('util_clips', { query: 'Excalibur teste' }); }
    assert(clips.some((c) => c.text === marca), 'texto copiado não entrou no histórico');
    await invoke('copy_sensitive', { text: 'senha-do-cofre-' + Date.now() });
    await sleep(2200);
    assert(!(await invoke('util_clips', { query: 'senha-do-cofre' })).length, 'texto sensível entrou no histórico');
    // trechos com variáveis
    const sid = await invoke('util_snippet_save', { snippet: { id: 0, name: 'Assinatura', text: 'Abraço, Felipe — {data}' } });
    const out = await invoke('util_snippet_copy', { id: sid });
    assert(/^Abraço, Felipe — \d{2}\/\d{2}\/\d{4}$/.test(out), out);
    // endereço limpo
    const c = await invoke('util_clean_url', { url: 'https://loja.com/p?id=7&utm_source=news&fbclid=x' });
    assert(c.url === 'https://loja.com/p?id=7' && c.removed.length === 2, JSON.stringify(c));
    // monitor (medido de verdade)
    const sys = await invoke('util_system');
    assert(sys.mem_total > 0 && sys.cores > 0 && sys.disk_total > 0 && sys.mem_used > 0, JSON.stringify(sys).slice(0, 200));
    // estante
    await invoke('fs_write_text', { path: home + '/estante.txt', content: 'oi' });
    await invoke('util_shelf_add', { paths: [home + '/estante.txt'] });
    assert((await invoke('util_shelf')).some((f) => f.name === 'estante.txt' && f.exists), 'estante');
    await rejects(invoke('util_shelf_add', { paths: ['/etc/hosts'] }), /negado/);
    // manter acordado (caffeinate) liga e desliga
    const aw = await invoke('util_awake', { minutes: 1, on: true });
    assert(aw.on && (await invoke('util_awake_state')).on, 'caffeinate não ligou');
    await invoke('util_awake', { minutes: 0, on: false });
    assert(!(await invoke('util_awake_state')).on, 'caffeinate não desligou');
    // desinstalador: lista apps, recusa apps da Apple e caminhos de fora; limpador recusa fora de Caches
    const apps = await invoke('util_apps');
    assert(apps.length > 0, 'nenhum app em /Applications');
    if (apps.some((a) => a.name === 'Safari')) await rejects(invoke('util_app_scan', { path: '/Applications/Safari.app' }), /Apple|Applications/);
    await rejects(invoke('util_uninstall', { path: '/etc', leftovers: [], removeApp: true }), /Applications|encontrado/);
    for (const [parent, name] of [[home, 'Library'], [home + '/Library', 'Caches'], [home + '/Library/Caches', 'com.teste.app']]) await invoke('fs_mkdir', { parent, name }).catch(() => {});
    await invoke('fs_write_text', { path: home + '/Library/Caches/com.teste.app/cache.bin', content: 'x'.repeat(5000) });
    const caches = await invoke('util_caches');
    assert(caches.some((x) => x.name === 'com.teste.app'), 'cache de teste não listado');
    await rejects(invoke('util_clean', { paths: [home + '/Documents'] }), /Caches/);
    assert((await invoke('util_clean', { paths: [home + '/Library/Caches/com.teste.app'] })) === 1, 'limpeza');
    // tela: Utilidades no Merlim mostra o histórico e os trechos
    document.querySelectorAll('#windows .win[aria-label="Merlim"] .win-ctl .c').forEach((b) => b.click());
    await sleep(300);
    const wm = await import('../windows/wm.js');
    wm.open('apps', { payload: { tab: 'utilidades', tool: 'clip' } });
    const w = await waitFor(() => [...document.querySelectorAll('#windows .win')].find((x) => x.getAttribute('aria-label') === 'Merlim' && x.querySelector('.mu-clip-text')), 6000, 'histórico na tela');
    assert(w.textContent.includes(marca), 'item do histórico não aparece');
    [...w.querySelectorAll('.mu-nav-btn')].find((b) => b.textContent === 'Trechos').click();
    await waitFor(() => w.textContent.includes('Assinatura'), 3000, 'trecho na tela');
    await invoke('util_clip_set_prefs', { prefs: { on: false, days: 7 } });
    w.querySelector('.win-ctl .c').click();
    const brew = await invoke('util_brew_list').catch((e) => ({ installed: false, err: String(e) }));
    return `histórico sem o texto sensível; trecho “${out}”; CPU ${(sys.cpu_user + sys.cpu_sys).toFixed(0)}%; ${apps.length} apps; Homebrew ${brew.installed ? brew.packages.length + ' pacotes' : 'ausente'}`;
  });
  await step('Tavola: WebRTC ponto a ponto entre duas chamadas (sinais trocados em memória)', async () => {
    assert(isSecureContext, 'a interface não é um contexto seguro');
    assert(typeof RTCPeerConnection === 'function' && navigator.mediaDevices?.getUserMedia, 'WebRTC ou getUserMedia ausente');
    const { TavolaCall } = await import('../communication/tavola-rtc.js');
    const fake = () => { const c = document.createElement('canvas'); c.width = 160; c.height = 90; const g = c.getContext('2d'); const t = setInterval(() => { g.fillStyle = `hsl(${Date.now() % 360} 60% 50%)`; g.fillRect(0, 0, 160, 90); }, 50); const st = c.captureStream(15); st.stop = () => clearInterval(t); return st; };
    const A = 'npub1aaaa', B = 'npub1bbbb', calls = {};
    const mk = (me) => new TavolaCall({ id: 'teste123', mode: 'video', me, iceServers: [], send: async (kind, to, text) => {
      for (const [who, c] of Object.entries(calls)) if (who !== me && (!to || to === who)) setTimeout(() => c.onSignal(me, { call: 'teste123', kind, to }, text), 0);
    } });
    calls[A] = mk(A); calls[B] = mk(B);
    const streams = [fake(), fake()];
    Object.values(calls).forEach((c, i) => { c.local = streams[i]; c.active = true; c.started = Date.now(); });
    await calls[B].send('join', '', 'video'); // B chega; A oferece; B responde
    let ok = false;
    for (let i = 0; i < 60 && !ok; i++) { await sleep(250); ok = calls[A].peers.get(B)?.state === 'conectado' && calls[B].peers.get(A)?.state === 'conectado' && calls[B].peers.get(A).stream.getVideoTracks().length > 0; }
    const st = `${calls[A].peers.get(B)?.state} / ${calls[B].peers.get(A)?.state}`;
    await Promise.all(Object.values(calls).map((c) => c.hangup()));
    streams.forEach((x) => x.stop());
    assert(ok, `não conectou: ${st}`);
    return 'oferta/resposta trocadas, conexão direta e vídeo recebido; encerrado';
  });
  await step('Tavola: reunião do Google Meet abre dentro da própria janela, não na Avalon', async () => {
    const tabsBefore = (await tabState()).existing.length;
    const w = await focusApp('Tavola');
    (await waitFor(() => [...w.querySelectorAll('.tm-rail-btn')].find((b) => b.textContent.includes('Chamadas')), 5000, 'seção Chamadas')).click();
    const link = await waitFor(() => w.querySelector('input[aria-label="Link da reunião"]'), 3000, 'campo do link');
    link.value = 'https://meet.google.com/abc-defg-hij';
    link.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    let st = null;
    for (let i = 0; i < 40; i++) { st = await invoke('meet_state'); if (st.open && st.visible) break; await sleep(250); }
    await sleep(4000); st = await invoke('meet_state'); // o Meet redireciona se recusar o navegador
    assert(st.open && st.visible && /^https:\/\/[a-z.]*google\.com\//.test(st.url || '') && !/unsupported/.test(st.url), JSON.stringify(st));
    const s = await tabState();
    assert(s.existing.length === tabsBefore, `abriu aba na Avalon: ${JSON.stringify(s)}`);
    assert(w.querySelector('.meet-stage') && [...w.querySelectorAll('.tm-head .btn')].some((b) => b.textContent === 'Sair'), 'tela da chamada');
    return `${st.url} dentro da janela da Tavola; nenhuma aba criada`;
  });
  await step('Chamada: outro app por cima esconde a chamada', async () => {
    await focusApp('Notas'); await sleep(500);
    const st = await invoke('meet_state');
    assert(st.open && !st.visible, JSON.stringify(st));
    await focusApp('Tavola'); await sleep(500);
    const back = await invoke('meet_state');
    assert(back.visible, `não voltou a aparecer: ${JSON.stringify(back)}`);
    return 'escondida e reexibida';
  });
  await step('Chamada: link de outro site é recusado', async () => {
    await rejects(invoke('meet_open', { url: 'https://evil.com/?meet.google.com' }), /Só são aceitos/);
    await rejects(invoke('meet_open', { url: 'https://zoom.us.evil.com/j/1' }), /Só são aceitos/);
    await rejects(invoke('meet_open', { url: 'https://meet.jit.si/sala' }), /Só são aceitos/);
    return 'recusados';
  });
  await step('Chamada: fechar a janela encerra a chamada', async () => {
    const w = await focusApp('Tavola');
    w.querySelector('.win-ctl .c').click();
    await sleep(1200);
    const st = await invoke('meet_state');
    assert(!st.open, `WebView da chamada continua: ${JSON.stringify(st)}`);
    return 'WebView fechado (câmera/microfone liberados)';
  });
  await step('Abas: fechar a Avalon durante a abertura de uma aba', async () => {
    const input = await avalonHome();
    input.value = 'https://example.org';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    focusedWin().querySelector('.win-ctl .c').click();
    await sleep(4000);
    const s = await tabState();
    assert(s.shown.length === 0 && s.existing.length === 0, `WebView órfão depois de fechar: ${JSON.stringify(s)}`);
    return JSON.stringify(s);
  });
}

function finish() {
  invoke('selftest_report', { results: results.filter((r) => r && r.name) });
}

// usados por fluxo-duas.js (duas instâncias; EXC_DUAS, tools/fluxo-duas-instancias.sh)
export { step, assert, sleep, waitFor, focusApp, byText, finish };

await sleep(800); // deixa o boot do desktop terminar
if (window.__EXC_DUAS__) import('./fluxo-duas.js').then((m) => m.run());
else run();
