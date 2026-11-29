// Autoteste de ponta a ponta (só roda com a feature `selftest`; ver src-tauri/src/selftest.rs).
// Chama os comandos reais pela ponte IPC do WebView. Use SEMPRE com HOME temporário.
import { invoke, listen } from '../api.js';

const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function step(name, fn) {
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
  const home = await invoke('vault_path').then((p) => p.replace(/\/Documents\/ExcaliburVault$/, ''));

  await step('HOME é temporário (não toca dados reais)', async () => {
    assert(/\/(tmp|var\/folders|private)/.test(home), `HOME parece real: ${home}`);
    return home;
  });
  if (!results[0].ok) return finish();

  await step('Ajustes: salvar e ler', async () => {
    const s = await invoke('settings_set', { patch: { wallpaper: 'grid', theme: 'dark' } });
    assert(s.wallpaper === 'grid' && s.theme === 'dark', JSON.stringify(s));
    const g = await invoke('settings_get');
    assert(g.wallpaper === 'grid', 'não persistiu');
    const bad = await invoke('settings_set', { patch: { wallpaper: 'xyz' } });
    assert(bad.wallpaper === 'waves', 'valor inválido deveria voltar ao padrão');
    return 'ok';
  });

  await step('Cofre: ciclo completo', async () => {
    let st = await invoke('vault_status');
    assert(!st.exists, 'cofre já existe no HOME temporário');
    await rejects(invoke('vault_create', { master: 'curta' }), /10 caracteres/);
    await invoke('vault_create', { master: 'senha-mestra-teste' });
    const id = await invoke('vault_save_entry', { entry: { id: '', title: 'Banco', username: 'u', password: 'S3gredo!', url: '', notes: '', category: '', favorite: false } });
    const list = await invoke('vault_list');
    assert(list.length === 1 && list[0].id === id, JSON.stringify(list));
    assert(!('password' in list[0]), 'vault_list não pode devolver a senha');
    await invoke('vault_lock');
    await rejects(invoke('vault_list'), /bloqueado/i);
    await rejects(invoke('vault_unlock', { master: 'senha-errada-xyz' }), /incorreta/);
    await invoke('vault_unlock', { master: 'senha-mestra-teste' });
    st = await invoke('vault_status');
    assert(st.exists && st.unlocked, JSON.stringify(st));
    return `entrada ${id}`;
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

  await step('Browser: abrir aba, carregar página, fechar', async () => {
    const loaded = waitEvent('tabs-changed', (s) => s.tabs.some((t) => t.url.startsWith('https://example.com')), 30000);
    const snap = await invoke('tab_new', { url: 'https://example.com' });
    assert(snap.tabs.length >= 1, JSON.stringify(snap));
    await loaded;
    results.__tab = snap.active;
    return `aba ${snap.active}`;
  });

  await step('Isolamento: página web não chama comandos do app', async () => {
    const id = results.__tab;
    assert(id, 'sem aba');
    const probe = waitEvent('selftest-probe', (p) => p.tab === id, 15000);
    await invoke('selftest_probe_tab', { id });
    const p = await probe;
    assert(p.result !== 'allowed', `PÁGINA REMOTA CONSEGUIU CHAMAR vault_status: ${p.detail}`);
    await invoke('tab_close', { id });
    return `${p.result}: ${decodeURIComponent(p.detail || '')}`.slice(0, 160);
  });

  await step('Sistema: consumo medido', async () => {
    const s = await invoke('system_stats');
    assert(s.rss_kb > 0, JSON.stringify(s));
    return `${Math.round(s.rss_kb / 1024)} MB (processo principal)`;
  });

  finish();
}

function finish() {
  invoke('selftest_report', { results: results.filter((r) => r && r.name) });
}

await sleep(800); // deixa o boot do desktop terminar
run();
