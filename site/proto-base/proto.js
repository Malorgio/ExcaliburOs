/* Excalibur OS: protótipo navegável. Substitui o núcleo em Rust por dados de exemplo guardados em memória. */
(() => {
const now = Math.floor(Date.now() / 1000), H = 3600, D = 86400, HOME = '/Users/marina';
const S = { accent: '', theme: 'hybrid', wallpaper: 'mares', lock_wallpaper: '', desktop_color: '', dock_autohide: false, dock_position: 'bottom', dock_order: [], dock_icons: 'plain', dock_bar: 'translucent', dock_size: 'medium', bars_dark: false, albion_hover: true, albion_date: false, albion_tab: '', hibernate_secs: 180, ai_endpoint: 'http://localhost:11434/v1', ai_model: 'llama3.2', clean_mode_default: false, weather_city: '', call_stun: '', global_shortcut: false, modo_excalibur: false };
try { localStorage.setItem('excalibur.mail.account', JSON.stringify({ email: 'marina@estudio.com', preset: 'gmail' })); } catch (e) {}
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const svgUri = (s) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
const cover = (t, a, c1, c2, ink = '#fff') => svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 450"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="300" height="450" fill="url(#g)"/><rect x="22" y="22" width="256" height="406" fill="none" stroke="${ink}" stroke-opacity=".35"/><text x="150" y="190" font-family="Georgia,serif" font-size="30" fill="${ink}" text-anchor="middle">${esc(t).split('|').map((l, i) => `<tspan x="150" dy="${i ? 36 : 0}">${l}</tspan>`).join('')}</text><text x="150" y="370" font-family="Helvetica,Arial,sans-serif" font-size="15" letter-spacing="2" fill="${ink}" fill-opacity=".8" text-anchor="middle">${esc(a)}</text></svg>`);
const art = (c1, c2, shape) => svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="400" height="400" fill="url(#g)"/>${shape || ''}</svg>`);
const pic = (w, h, c1, c2, extra) => svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/>${extra || ''}</svg>`);

/* ---------- dados ---------- */
const notes = [
  ['Trabalho', 'Reunião de pauta', ['cliente', 'prazo'], 20 * 60, '# Reunião de pauta\n\nDefinir o cronograma da campanha de verão com o cliente Atlas.\n\n## Decisões\n\n- Fechar o roteiro até **sexta-feira**\n- Revisar as peças com o cliente na terça\n- Base: [[Proposta Atlas]] e [[Roteiro do vídeo]]\n- Separar orçamento para mídia paga\n\n## Próximos passos\n\n- [x] Enviar o briefing para a equipe\n- [ ] Marcar a gravação no estúdio\n- [ ] Conferir o calendário de entregas\n\nVer também [[Roteiro do vídeo]].\n\n#cliente #prazo'],
  ['Trabalho', 'Roteiro do vídeo', ['campanha'], 3 * H, '# Roteiro do vídeo\n\n**Duração:** 30 segundos\n\n1. Abertura com a praia ao amanhecer\n2. O produto aparece na mesa do café\n3. Depoimento curto da Ana\n4. Assinatura com o logo\n\n#campanha'],
  ['Ideias', 'Lista de leitura', ['livros'], D, '# Lista de leitura\n\n- Dom Casmurro, de Machado de Assis\n- O Alienista\n- Iracema, de José de Alencar\n\nTodos já estão no Livreiro. Levar um na [[Viagem de janeiro]].\n\n#livros'],
  ['Pessoal', 'Viagem de janeiro', ['férias'], 2 * D, '# Viagem de janeiro\n\n- Passagens compradas\n- Reservar pousada em Paraty\n- Levar o livro que estou lendo\n\n#férias'],
  ['Trabalho', 'Proposta Atlas', ['cliente'], 4 * D, '# Proposta Atlas\n\nIdentidade visual e site com oito páginas. Entrega em seis semanas, duas rodadas de revisão.\n\n#cliente'],
  ['Ideias', 'Nomes para o produto', [], 6 * D, '# Nomes para o produto\n\n- Maré\n- Brisa\n- Farol'],
].map((n) => ({ path: `${n[0]}/${n[1]}.md`, name: n[1], folder: n[0], tags: n[2], modified: now - n[3], body: n[4] }));

const files = [['Clientes', 1, 0, 'pasta'], ['Projetos 2026', 1, 0, 'pasta'], ['Contratos', 1, 0, 'pasta'], ['Proposta Atlas.docx', 0, 86000, 'arquivo'], ['Orçamento 2027.xlsx', 0, 32000, 'arquivo'], ['Relatório anual.pdf', 0, 1240000, 'pdf'], ['Briefing campanha.md', 0, 6100, 'markdown'], ['Logo final.svg', 0, 18200, 'imagem'], ['Notas da reunião.txt', 0, 2400, 'texto'], ['Cronograma.csv', 0, 4100, 'texto']];

let txId = 20;
const tx = [['Projeto Atlas', 420000, 'in', 'Serviços', '2026-12-09'], ['Aluguel do estúdio', 210000, 'out', 'Moradia', '2026-12-05'], ['Mercado', 64030, 'out', 'Alimentação', '2026-12-08'], ['Curso de motion design', 18000, 'out', 'Educação', '2026-12-06'], ['Freela de ilustração', 180000, 'in', 'Serviços', '2026-12-03'], ['Internet', 12990, 'out', 'Contas', '2026-12-02'], ['Farmácia', 8950, 'out', 'Saúde', '2026-12-07']].map((r, i) => ({ id: i + 1, descr: r[0], cents: r[1], kind: r[2], cat: r[3], date: r[4] }));
const summary = () => { const inc = tx.filter((t) => t.kind === 'in').reduce((a, t) => a + t.cents, 0), out = tx.filter((t) => t.kind === 'out').reduce((a, t) => a + t.cents, 0); const cats = {}; tx.filter((t) => t.kind === 'out').forEach((t) => cats[t.cat] = (cats[t.cat] || 0) + t.cents); return { month: '2026-12', income: inc, expense: out, balance: inc - out, by_cat: Object.entries(cats).map(([cat, cents]) => ({ cat, cents })).sort((a, b) => b.cents - a.cents), plan: [{ name: 'Necessidades', target: inc * .5, actual: out - 18000 }, { name: 'Desejos', target: inc * .3, actual: 18000 }, { name: 'Poupança', target: inc * .2, actual: Math.max(0, inc - out - inc * .3) }] }; };

let evId = 20;
const events = [['Entrega Atlas', '2026-12-03T10:00', '2026-12-03T11:00', 'Estúdio', '#38b09d'], ['Reunião de pauta', '2026-12-08T10:00', '2026-12-08T11:00', 'Sala 2', '#6366f1'], ['Revisão das peças', '2026-12-11T14:00', '2026-12-11T15:30', 'Tavola', '#38b09d'], ['Café com Rafael', '2026-12-11T17:30', '2026-12-11T18:00', 'Padaria', '#f59e0b'], ['Gravação do vídeo', '2026-12-15T09:00', '2026-12-15T12:00', 'Estúdio', '#ef4444'], ['Fechamento do mês', '2026-12-18T16:00', '2026-12-18T17:00', '', '#6366f1'], ['Aniversário da Ana', '2026-12-22T19:00', '2026-12-22T22:00', '', '#f59e0b']].map((r, i) => ({ id: i + 1, title: r[0], start: r[1], end: r[2], all_day: false, location: r[3], notes: '', color: r[4], remind: 15, freq: '', until: '' }));
const reminders = [{ id: 1, title: 'Pagar o boleto da internet', at: '2026-12-12T09:00', done: false }, { id: 2, title: 'Mandar fotos para o cliente', at: '2026-12-11T18:00', done: false }, { id: 3, title: 'Comprar presente', at: '', done: true }];

const convs = [{ id: 1, title: 'Resumo do relatório anual', ts: now - 600 }, { id: 2, title: 'Ideias de título para o vídeo', ts: now - D }, { id: 3, title: 'E-mail para a diretoria', ts: now - 2 * D }];
const msgs = { 1: [['user', 'Resume o relatório anual em três pontos.'], ['assistant', 'Aqui vai o resumo:\n\n1. **Equipe maior e mais projetos.** O estúdio entregou 14 projetos, quatro a mais que no ano anterior.\n2. **Custos menores.** A infraestrutura ficou 18% mais barata depois da troca de fornecedor.\n3. **Próximo passo.** A meta para 2027 é abrir duas novas frentes de serviço.']], 2: [['user', 'Me dá cinco ideias de título para um vídeo de verão.'], ['assistant', '1. Verão sem pressa\n2. A maré virou\n3. Dias longos, ideias leves\n4. Sol na mesa\n5. O melhor da estação']], 3: [['user', 'Escreve um e-mail curto avisando a diretoria que o relatório está pronto.'], ['assistant', 'Olá a todos,\n\no relatório anual está pronto e anexado. Os destaques estão na primeira página.\n\nAbraço,\nMarina']] };

/* Fluxo */
const L = [{ id: 1, color: '#38b09d', name: 'Design' }, { id: 2, color: '#6366f1', name: 'Conteúdo' }, { id: 3, color: '#f59e0b', name: 'Cliente' }, { id: 4, color: '#ef4444', name: 'Urgente' }];
const Mb = [{ id: 1, name: 'Marina Costa', npub: '' }, { id: 2, name: 'Rafael Lima', npub: '' }, { id: 3, name: 'Ana Ribeiro', npub: '' }];
let cid = 0; const C = (t, lb, mb, due, ck, ct, cm, done) => ({ id: ++cid, title: t, notes: '', labels: lb, members: mb, start: '', due: due || '', done: !!done, cover: '', check_done: ck || 0, check_total: ct || 0, comments: cm || 0, attachments: 0 });
const board = { id: 1, title: 'Campanha de verão', bg: '', labels: L, members: Mb, lists: [
  { id: 1, title: 'A fazer', cards: [C('Roteiro do vídeo de 30s', [2], [1], '2026-12-15', 1, 4, 2), C('Fotos do produto em estúdio', [1, 3], [3], '2026-12-18'), C('Revisar textos da página', [2], [2])] },
  { id: 2, title: 'Fazendo', cards: [C('Peças para redes sociais', [1], [1, 3], '2026-12-12', 5, 8, 4), C('Página de lançamento', [1, 4], [2], '2026-12-11', 3, 6, 1)] },
  { id: 3, title: 'Revisão', cards: [C('Apresentação para o cliente', [3], [1], '2026-12-11', 4, 4, 3)] },
  { id: 4, title: 'Concluído', cards: [C('Briefing aprovado', [3], [1], '', 3, 3, 0, 1), C('Paleta e tipografia', [1], [3], '', 2, 2, 1, 1)] }] };
const findCard = (id) => { for (const l of board.lists) { const i = l.cards.findIndex((c) => c.id === id); if (i >= 0) return { l, i, c: l.cards[i] }; } return null; };

/* Livreiro */
const P = (...t) => t.map((x) => `<p>${x}</p>`).join('');
const books = [
  { id: 1, title: 'Dom Casmurro', author: 'Machado de Assis', c: ['#1f3b4d', '#0f1d26'], col: 'Clássicos', progress: .18, ch: [
    ['I. Do título', P('Uma noite destas, vindo da cidade para o Engenho Novo, encontrei no trem da Central um rapaz aqui do bairro, que eu conheço de vista e de chapéu. Cumprimentou-me, sentou-se ao pé de mim, falou da lua e dos ministros, e acabou recitando-me versos.', 'A viagem era curta, e os versos pode ser que não fossem inteiramente maus. Sucedeu, porém, que, como eu estava cansado, fechei os olhos três ou quatro vezes; tanto bastou para que ele interrompesse a leitura e metesse os versos no bolso.', 'No dia seguinte entrou a dizer de mim nomes feios, e acabou alcunhando-me Dom Casmurro. Os vizinhos, que não gostam dos meus hábitos reclusos e calados, deram curso à alcunha, que afinal pegou.')],
    ['II. Do livro', P('Agora que expliquei o título, passo a escrever o livro. Antes disso, porém, digamos os motivos que me põem a pena na mão.', 'O meu fim evidente era atar as duas pontas da vida, e restaurar na velhice a adolescência.')],
    ['III. A denúncia', P('Ia entrar na sala de visitas, quando ouvi proferir o meu nome e escondi-me atrás da porta.')]] },
  { id: 2, title: 'O Alienista', author: 'Machado de Assis', c: ['#5b2a2a', '#2a1212'], col: 'Clássicos', progress: .62, ch: [
    ['I. De como Itaguaí ganhou uma casa de Orates', P('As crônicas da vila de Itaguaí dizem que em tempos remotos vivera ali um certo médico, o Dr. Simão Bacamarte, filho da nobreza da terra e o maior dos médicos do Brasil, de Portugal e das Espanhas.')],
    ['II. Torrente de loucos', P('Três dias depois, numa expansão íntima com o boticário Crispim Soares, desvendou o alienista o mistério do seu coração.')]] },
  { id: 3, title: 'Iracema', author: 'José de Alencar', c: ['#2f6b4f', '#123326'], col: 'Clássicos', progress: 0, ch: [
    ['I', P('Verdes mares bravios de minha terra natal, onde canta a jandaia nas frondes da carnaúba;', 'Verdes mares, que brilhais como líquida esmeralda aos raios do sol nascente, perlongando as alvas praias ensombradas de coqueiros;')],
    ['II', P('Além, muito além daquela serra, que ainda azula no horizonte, nasceu Iracema.', 'Iracema, a virgem dos lábios de mel, que tinha os cabelos mais negros que a asa da graúna e mais longos que seu talhe de palmeira.')]] },
  { id: 4, title: 'Memórias Póstumas|de Brás Cubas', author: 'Machado de Assis', c: ['#d9c9a3', '#b9a57a'], ink: '#2a2418', col: 'Clássicos', progress: .05, ch: [
    ['Ao leitor', P('Que Stendhal confessasse haver escrito um de seus livros para cem leitores, coisa é que admira e consterna.')],
    ['I. Óbito do autor', P('Algum tempo hesitei se devia abrir estas memórias pelo princípio ou pelo fim, isto é, se poria em primeiro lugar o meu nascimento ou a minha morte.')]] },
  { id: 5, title: 'Guia de estilo|da marca', author: 'Estúdio Marina Costa', c: ['#38b09d', '#1a8283'], col: 'Trabalho', progress: .4, ch: [
    ['Cores', P('A cor principal é o turquesa. Use-o em uma ação por tela e deixe o resto em branco e cinza.')],
    ['Tipografia', P('Títulos curtos, em negrito, com espaçamento justo. Texto corrido em 17 pixels, com linhas de até setenta caracteres.')]] },
  { id: 6, title: 'Manual do|Excalibur OS', author: 'Equipe Excalibur', c: ['#22252c', '#0f1115'], col: 'Trabalho', progress: 1, ch: [
    ['Primeiros passos', P('Abra a busca universal com ⌘K e digite o nome de qualquer app, arquivo ou nota.')],
    ['Janelas', P('Arraste uma janela até a borda da tela para encaixá-la. Use ⌘M para minimizar.')]] },
].map((b, i) => ({ ...b, book: { id: b.id, path: `${HOME}/Livros/${b.title.replace('|', ' ')}.epub`, format: 'epub', title: b.title.replace('|', ' '), author: b.author, cover: cover(b.title, b.author.toUpperCase(), b.c[0], b.c[1], b.ink), collection: b.col, progress: b.progress, position: b.progress ? `${Math.min(b.ch.length - 1, Math.floor(b.progress * b.ch.length))}:0` : '', chapters: b.ch.length, added: now - (i + 2) * D, opened: b.progress ? now - i * H * 5 : 0, missing: false } }));
const highlights = { 1: [{ id: 1, book: 1, chapter: 0, text: 'falou da lua e dos ministros', note: 'Abertura genial.', color: '#fde68a', ts: now - D }] };

/* Taliesin */
const albums = [['Maré Alta', 'Lua Nova', '#1f6f8b', '#0b2a3a', 2024, 'MPB'], ['Cidade Acesa', 'Os Faróis', '#d97757', '#6b2f1a', 2023, 'Rock'], ['Noites de Estudo', 'Quarteto Areia', '#4a3b6b', '#1e1630', 2022, 'Jazz'], ['Brisa', 'Lua Nova', '#38b09d', '#0f5e52', 2021, 'MPB'], ['Sol de Inverno', 'Clara Ventura', '#e0b84f', '#7a5a12', 2025, 'Pop'], ['Ruas Molhadas', 'Os Faróis', '#55606b', '#1f252b', 2020, 'Rock']];
const acover = (a) => art(a[2], a[3], `<circle cx="200" cy="200" r="120" fill="#fff" fill-opacity=".12"/><circle cx="200" cy="200" r="60" fill="#fff" fill-opacity=".15"/><text x="30" y="370" font-family="Helvetica,Arial" font-size="28" font-weight="700" fill="#fff">${esc(a[0])}</text>`);
let tid = 0; const tracks = [];
albums.forEach((a) => ['Primeira luz', 'Devagar', 'Onde o mar começa', 'Fim de tarde', 'Volta pra casa'].forEach((t, k) => tracks.push({ id: ++tid, path: `${HOME}/Music/${a[1]}/${a[0]}/${k + 1}.flac`, kind: 'audio', title: t, artist: a[1], album_artist: a[1], album: a[0], year: a[4], track: k + 1, disc: 1, genre: a[5], dur: 170 + ((tid * 37) % 120), director: '', elenco: '', rating: null, cover: acover(a), thumb: '', playable: 1, nota: '', pos: 0, visto: false })));

/* Mosaico */
const mcols = [{ id: 1, name: 'Campanha de verão', count: 6 }, { id: 2, name: 'Tipografia', count: 3 }, { id: 3, name: 'Interfaces', count: 3 }];
const pins = [['#f6d365', '#fda085', 1, 'Praia ao amanhecer', 600, 800], ['#a1c4fd', '#c2e9fb', 1, 'Céu limpo', 600, 450], ['#38b09d', '#0f5e52', 1, 'Paleta turquesa', 600, 600], ['#fbc2eb', '#a6c1ee', 2, 'Cartaz suíço', 600, 850], ['#22252c', '#0f1115', 3, 'Tema escuro', 800, 500], ['#ffecd2', '#fcb69f', 1, 'Areia e sol', 600, 750], ['#e0c3fc', '#8ec5fc', 3, 'Cartões suaves', 600, 500], ['#f5f7fa', '#c3cfe2', 2, 'Grade e margens', 600, 700], ['#43e97b', '#38f9d7', 1, 'Folhagem', 600, 600], ['#fa709a', '#fee140', 1, 'Pôr do sol', 600, 820], ['#30cfd0', '#330867', 3, 'Gradiente noturno', 800, 520], ['#d4fc79', '#96e6a1', 2, 'Tipos em verde', 600, 600]].map((p, i) => ({ id: i + 1, collection: p[2], src: pic(p[4], p[5], p[0], p[1], `<circle cx="${p[4] * .7}" cy="${p[5] * .3}" r="${p[4] * .12}" fill="#fff" fill-opacity=".35"/>`), page: '', title: p[3], note: '', tags: '', w: p[4], h: p[5], ts: now - i * H }));

/* Arauto */
const arSrv = [{ id: 's1', name: 'Estúdio', icon: '', color: 265, description: 'Projetos, prazos e conversas do dia a dia.', created: now - 90 * D, unread: 3, mentions: 1, shared: true }, { id: 's2', name: 'Família', icon: '🏡', color: 180, description: '', created: now - 200 * D, unread: 0, mentions: 0, shared: true }];
const arCh = { s1: [['c1', 'geral', 'Avisos e conversa do dia a dia'], ['c2', 'campanha-verao', 'Tudo da campanha'], ['c3', 'referencias', 'Links e inspiração']], s2: [['c4', 'geral', '']] };
const arMem = [{ id: 'm', name: 'Marina Costa', me: true, avatar: 'robo-1', color: 325, role: 'Direção', status: '', email: '', phone: '' }, { id: 'r', name: 'Rafael Lima', me: false, avatar: 'robo-3', color: 215, role: 'Design', status: 'Em reunião até 15 h', email: 'rafael@exemplo.com', phone: '' }, { id: 'a', name: 'Ana Ribeiro', me: false, avatar: '', color: 145, role: '', status: '', email: '', phone: '' }];
const arPerfil = { name: 'Marina Costa', avatar: 'robo-1', color: 325, role: 'Direção', status: '', email: 'marina@exemplo.com', phone: '', share_email: false, share_phone: false, seen: false };
const arMsgs = { c2: [['r', 'Rafael Lima', 'Subi as versões novas do carrossel na pasta da campanha.', 90], ['a', 'Ana Ribeiro', 'Vi agora! A terceira ficou linda.', 70], ['m', 'Marina Costa', 'Concordo. Só ajustar o contraste do título e fechamos.', 50], ['r', 'Rafael Lima', 'Feito. Mando para o cliente às 15h?', 20], ['m', 'Marina Costa', 'Pode mandar. Valeu, time!', 5]] };

/* Repositórios */
const repos = [{ path: `${HOME}/code/site-atlas`, name: 'site-atlas', branch: 'main', exists: true }, { path: `${HOME}/code/excalibur-temas`, name: 'excalibur-temas', branch: 'dev', exists: true }, { path: `${HOME}/code/portfolio`, name: 'portfolio', branch: 'main', exists: true }];
const commits = [['Ajusta o contraste dos títulos', 2 * H], ['Página de contato com formulário', 26 * H], ['Troca a paleta para turquesa', 3 * D], ['Primeira versão da home', 6 * D], ['Estrutura inicial do projeto', 9 * D]].map((c, i) => ({ hash: (i + 'a7c9e21f4b').repeat(4).slice(0, 40), short: (i + 'a7c9e2').slice(0, 7), author: i % 2 ? 'Rafael Lima' : 'Marina Costa', email: '', at: now - c[1], subject: c[0], body: '' }));

/* ---------- comandos ---------- */
const M = {
  settings_get: () => S, settings_set: (a) => Object.assign(S, a?.patch || {}),
  apps_ausentes: () => [], account_get: () => ({ name: 'Marina', email: 'marina@estudio.com', phone: '', has_pin: false, lock_min: 0 }),
  conta_sessao: () => ({ contas: [], ativa: '', entrada_ok: true }), get_stats: () => ({ tor: false, blocked: 1284, ram_mb: 205 }),
  perf_modo: () => '', tabs_snapshot: () => ({ tabs: [], active: null, tor: false, clean: false }), downloads_list: () => [], bookmarks_list: () => [],
  system_stats: () => ({ ram_used_mb: 205, ram_total_mb: 8192, cpu: 6 }), tray_status: () => null, util_awake_state: () => false,
  // Notas
  notes_list: () => notes.map(({ body, ...n }) => n).sort((a, b) => b.modified - a.modified),
  notes_folders: () => ['Trabalho', 'Ideias', 'Pessoal'], notes_names: () => notes.map((n) => n.name),
  notes_tags: () => { const t = {}; notes.forEach((n) => n.tags.forEach((x) => t[x] = (t[x] || 0) + 1)); return Object.entries(t); },
  notes_graph: () => { // como no app: cada [[nota]] citada liga as duas
    const nodes = notes.map((n) => ({ id: n.name, path: n.path, links: 0 })), edges = [];
    notes.forEach((n, i) => { for (const m of (n.body || '').matchAll(/\[\[([^\]|]+)/g)) { const j = notes.findIndex((x) => x.name.toLowerCase() === m[1].trim().toLowerCase()); if (j >= 0 && j !== i) { edges.push([i, j]); nodes[i].links++; nodes[j].links++; } } });
    return { nodes, edges };
  },
  grafo_vizinhos: (a) => {
    const n = notes.find((x) => x.path === a.path), nome = n ? n.name : a.pessoa, texto = (n?.body || '').toLowerCase(), eu = nome.toLowerCase(), itens = [], curto = eu.split(' ').pop();
    const por = (tipo, titulo, motivo, x = {}) => itens.push({ tipo, titulo, motivo, id: 0, path: '', detalhe: '', quadro: 0, ...x });
    for (const o of notes) { if (o === n) continue; const daqui = texto.includes(`[[${o.name.toLowerCase()}`), la = (o.body || '').toLowerCase().includes(n ? `[[${eu}` : eu); if (daqui || la) por('nota', o.name, daqui && la ? 'Uma cita a outra' : daqui ? 'Citada nesta nota' : n ? 'Liga para esta nota' : 'Cita esta pessoa', { path: o.path }); }
    for (const e of events) if (e.title.toLowerCase().includes(eu) || (curto.length > 4 && e.title.toLowerCase().includes(curto))) por('evento', e.title, `Cita “${nome}”`, { id: e.id, detalhe: e.start });
    for (const l of board.lists) for (const c of l.cards) if (texto.includes(c.title.toLowerCase()) || c.title.toLowerCase().includes(eu)) por('cartao', c.title, 'Citado nesta nota', { id: c.id, quadro: 1, detalhe: `${board.title} › ${l.title}` });
    for (const f of files) if (!f[1] && f[0].toLowerCase().includes(eu)) por('arquivo', f[0], 'O nome do arquivo cita esta nota', { path: `${HOME}/Documents/${f[0]}` });
    return { nome, itens, mais: {}, parcial: false };
  },
  grafo_mapa: () => { // as mesmas regras do app, sobre os dados de exemplo
    const d = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), nos = [], ligacoes = [], vistos = new Set();
    const no = (tipo, titulo, x = {}) => nos.push({ tipo, titulo, id: 0, path: '', detalhe: '', quadro: 0, texto: '', ...x }) - 1;
    const liga = (de, para, motivo) => { const k = [de, para].sort().join(); if (de !== para && !vistos.has(k)) { vistos.add(k); ligacoes.push({ de, para, motivo }); } };
    notes.forEach((n) => no('nota', n.name, { path: n.path, texto: n.body || '' }));
    ['Bia Ramos', 'Téo Alves', 'Livia Martins', 'Otávio Reis'].forEach((n, i) => no('pessoa', n, { id: i + 1 }));
    events.forEach((e) => no('evento', e.title, { id: e.id, detalhe: e.start, texto: e.title + ' ' + (e.location || '') }));
    board.lists.forEach((l) => l.cards.forEach((c) => no('cartao', c.title, { id: c.id, quadro: 1, detalhe: `${board.title} › ${l.title}`, texto: c.title + ' ' + (c.notes || '') })));
    const n = nos.length, tags = {}, acha = (t) => nos.findIndex((x, i) => i < n && d(x.titulo) === d(t)), faltam = {};
    for (let i = 0; i < n; i++) {
      const eu = nos[i], t = d(eu.texto);
      for (const m of eu.texto.matchAll(/\[\[([^\]|]+)/g)) { const j = acha(m[1].trim()); liga(i, j >= 0 ? j : (faltam[d(m[1])] ??= no('nota', m[1].trim(), { detalhe: 'Ainda não existe' })), 'Ligação [[ ]]'); }
      for (let j = 0; j < n; j++) { const o = nos[j], nome = d(o.titulo), p = nome.split(' ').length > 1; if (i !== j && nome.length > 2 && t.includes(nome) && (o.tipo === 'pessoa' ? p : o.tipo === 'nota' ? eu.tipo !== 'nota' : eu.tipo === 'nota' && p)) liga(i, j, 'Cita o nome'); }
      for (const m of new Set([...eu.texto.matchAll(/(?:^|\s)#([\wÀ-ú]+)/g)].map((x) => x[1]))) (tags[m] ||= []).push(i);
    }
    for (const f of files) if (!f[1]) for (let j = 0; j < n; j++) if (d(eu0(f[0])).includes(d(nos[j].titulo)) || d(nos[j].texto).includes(d(f[0]))) { const k = nos.findIndex((x) => x.tipo === 'arquivo' && x.titulo === f[0]); liga(k >= 0 ? k : no('arquivo', f[0], { path: `${HOME}/Documents/${f[0]}` }), j, 'O nome do arquivo cita a nota'); }
    for (const [t, q] of Object.entries(tags)) if (q.length > 1) { const k = no('etiqueta', '#' + t); q.forEach((i) => liga(i, k, 'Etiqueta')); }
    return { nos: nos.map(({ texto, ...x }) => x), ligacoes, mais: {}, parcial: false };
    function eu0(s) { return s.replace(/\.[^.]+$/, ''); }
  },
  notes_read: (a) => (notes.find((n) => n.path === a.path) || {}).body || '',
  notes_write: (a) => { let n = notes.find((x) => x.path === a.path); if (!n) { n = { path: a.path, name: a.path.split('/').pop().replace(/\.md$/, ''), folder: a.path.includes('/') ? a.path.split('/')[0] : '', tags: [], modified: now }; notes.push(n); } n.body = a.content ?? a.text ?? ''; n.modified = Math.floor(Date.now() / 1000); n.tags = [...new Set((n.body.match(/#([\wÀ-ú]+)/g) || []).map((x) => x.slice(1)))]; return null; },
  notes_create: (a) => { const name = a?.name || 'Nova nota', path = (a?.folder ? a.folder + '/' : '') + name + '.md'; notes.push({ path, name, folder: a?.folder || '', tags: [], modified: Math.floor(Date.now() / 1000), body: `# ${name}\n\n` }); return path; },
  // Acervo
  ...(() => { // pastas do Excalibur e o que do Mac está compartilhado (só na memória da página)
    const C = { ajustavel: true, arvore: true, modo: 'escolhidas', inicio: HOME, pastas: [['Documents', false], ['Downloads', true]].map(([n, gravar]) => ({ path: `${HOME}/Mac/${n}`, nome: n === 'Documents' ? 'Documentos' : n, gravar, existe: true })) };
    const L = [['Início', '', 'inicio'], ['Mesa', '/Desktop', 'mesa'], ['Entrada', '/Downloads', 'downloads'], ['Documentos', '/Documents', 'documentos'], ['Notas', '/Notas', 'notas'], ['Projetos', '/Projetos', 'projetos'], ['Livros', '/Livros', 'livros'], ['Imagens', '/Pictures', 'imagens'], ['Músicas', '/Music', 'musicas'], ['Vídeos', '/Videos', 'videos'], ['Modelos', '/Modelos', 'modelos']];
    return {
      acesso_estado: () => structuredClone(C), mudanca_plano: () => ({ inicio: HOME, origens: [], desfazivel: false }),
      acesso_definir: (a) => { C.modo = a.modo; return true; }, acesso_gravacao: (a) => { C.pastas.find((p) => p.path === a.path).gravar = a.gravar; return true; },
      acesso_retirar: (a) => { C.pastas = C.pastas.filter((p) => p.path !== a.path); }, acesso_compartilhar: () => { throw 'Na demonstração não dá para escolher pastas do seu computador.'; },
      fs_places: () => [...L.map(([name, p, id]) => ({ name, path: HOME + p, id, exists: true })), ...(C.modo === 'escolhidas' ? C.pastas.map((p) => ({ name: `${p.nome} do Mac`, path: p.path, id: 'mac', exists: true, leitura: !p.gravar })) : [])],
    };
  })(),
  ...(() => { // disco de exemplo em memória: a Mesa e o Acervo criam, movem, renomeiam e apagam de verdade aqui
    const E = (dir, r, i) => ({ name: r[0], path: `${dir}/${r[0]}`, is_dir: !!r[1], size: r[2], modified: now - i * 7 * H, kind: r[3] });
    const D = { [HOME + '/Desktop']: [['Campanha de verão', 1, 0, 'pasta'], ['Clientes', 1, 0, 'pasta'], ['Proposta Atlas.docx', 0, 86000, 'arquivo'], ['Orçamento 2027.xlsx', 0, 32000, 'arquivo'], ['Praia.jpg', 0, 420000, 'imagem'], ['Roteiro.md', 0, 1800, 'markdown']].map((r, i) => E(HOME + '/Desktop', r, i)) };
    const dir = (p) => (D[p] ||= p.startsWith(HOME + '/Desktop/') ? [] : files.map((r, i) => E(p, r, i)));
    const pai = (p) => p.replace(/\/[^/]+$/, ''), nome = (p) => p.split('/').pop();
    const tira = (p) => { const l = dir(pai(p)), i = l.findIndex((e) => e.path === p); if (i < 0) throw 'Arquivo não encontrado.'; return l.splice(i, 1)[0]; };
    const poe = (d, e) => { const l = dir(d); let n = e.name, k = 1; while (l.some((x) => x.name === n)) n = e.name.replace(/(\.[^.]+)?$/, ` cópia ${k++}$1`); l.push({ ...e, name: n, path: `${d}/${n}`, modified: Math.floor(Date.now() / 1000) }); return `${d}/${n}`; };
    const lixo = {};
    return {
      fs_list: (a) => dir(a?.path || HOME + '/Documents'),
      fs_itens: (a) => a.paths.map((p) => /sumiu/.test(p) ? null : dir(pai(p)).find((e) => e.path === p) || { name: nome(p), path: p, is_dir: !/\.[^./]+$/.test(p), size: 86000, modified: now - 9000, kind: 'arquivo' }),
      fs_mkdir: (a) => { if (dir(a.parent).some((e) => e.name === a.name) || (a.parent === HOME && a.name === 'Desktop')) throw 'Já existe um item com esse nome.'; return poe(a.parent, { name: a.name, is_dir: true, size: 0, kind: 'pasta' }); },
      fs_rename: (a) => { const d = pai(a.path); if (dir(d).some((e) => e.name === a.newName)) throw 'Já existe um item com esse nome.'; const e = tira(a.path), r = poe(d, { ...e, name: a.newName }); if (D[a.path]) { D[r] = D[a.path].map((x) => ({ ...x, path: `${r}/${x.name}` })); delete D[a.path]; } return r; },
      fs_move: (a) => poe(a.toDir, tira(a.path)), fs_copy: (a) => poe(a.toDir, dir(pai(a.path)).find((e) => e.path === a.path) || { name: nome(a.path), size: 0, kind: 'arquivo' }),
      fs_write_text: (a) => { if (!dir(pai(a.path)).some((e) => e.path === a.path)) poe(pai(a.path), { name: nome(a.path), size: (a.content || '').length, kind: 'texto' }); return null; },
      fs_trash: (a) => { const id = 'l' + Math.random(); lixo[id] = [pai(a.path), tira(a.path)]; return id; }, trash_restore: (a) => { const x = lixo[a.id]; if (!x) return ''; delete lixo[a.id]; return poe(x[0], x[1]); },
      fs_info: (a) => ({ itens: (D[a.path] || []).length, tamanho: dir(pai(a.path)).find((e) => e.path === a.path)?.size || 0, criado: now - 9 * 86400, modificado: now - H }),
      fs_compactar: (a) => poe(pai(a.paths[0]), { name: (a.paths.length > 1 ? 'Arquivos' : nome(a.paths[0]).replace(/\.[^.]+$/, '')) + '.zip', size: 64000, kind: 'arquivo' }),
      fs_extrair: (a) => poe(pai(a.path), { name: nome(a.path).replace(/\.zip$/i, ''), is_dir: true, size: 0, kind: 'pasta' }),
      asset_liberar: (a) => (/\.svg$/i.test(a.path) ? art('#f6d365', '#d97757', '<circle cx="200" cy="170" r="90" fill="#fff" fill-opacity=".85"/><path d="M0 300q100-60 200 0t200 0v100H0z" fill="#1f6f8b"/>') : /\.(jpe?g|png|psd)$/i.test(a.path) ? 'praia.jpg' : a.path), mesa_vigiar: () => null,
    };
  })(),
  fs_home: () => HOME, dropbox_connected: () => false, cloud_providers: () => [],
  trash_list: () => [{ id: '1', name: 'Rascunho antigo.docx', original: HOME + '/Documents/Rascunho antigo.docx', deleted_at: now - D, is_dir: false }, { id: '2', name: 'Fotos repetidas', original: HOME + '/Pictures/Fotos repetidas', deleted_at: now - 3 * D, is_dir: true }],
  // Nova
  conv_list: () => convs, conv_messages: (a) => (msgs[a.id] || []).map((m, i) => ({ id: i + 1, role: m[0], content: m[1], refs: null, ts: now - 600 + i })),
  conv_create: (a) => { const id = convs.length + 1; convs.unshift({ id, title: a?.title || 'Nova conversa', ts: Math.floor(Date.now() / 1000) }); msgs[id] = []; return id; },
  ai_status: () => ({ ok: true, model: 'llama3.2', endpoint: S.ai_endpoint, models: ['llama3.2'] }),
  // Controle
  controle_list: () => tx.slice().sort((a, b) => b.date.localeCompare(a.date)), controle_summary: summary,
  controle_add: (a) => { const t = a?.tx || a; tx.push({ ...t, id: ++txId }); return txId; }, controle_delete: (a) => { const i = tx.findIndex((t) => t.id === a.id); if (i >= 0) tx.splice(i, 1); return null; },
  // Agenda
  agenda_range: () => events.map((e) => ({ ...e, occ_start: e.start, occ_end: e.end })), reminders_list: () => reminders,
  agenda_save: (a) => { const e = a?.event || a; if (e.id) Object.assign(events.find((x) => x.id === e.id) || {}, e); else events.push({ ...e, id: ++evId }); return e.id || evId; },
  agenda_delete: (a) => { const i = events.findIndex((e) => e.id === a.id); if (i >= 0) events.splice(i, 1); return null; },
  reminder_add: (a) => { reminders.push({ id: reminders.length + 10, title: a?.title || 'Lembrete', at: a?.at || '', done: false }); return null; },
  reminder_toggle: (a) => { const r = reminders.find((x) => x.id === a.id); if (r) r.done = !r.done; return null; },
  // Fluxo
  fluxo_boards: () => [{ id: 1, title: 'Campanha de verão', bg: '' }, { id: 2, title: 'Site Atlas', bg: '' }, { id: 3, title: 'Pessoal', bg: '' }],
  fluxo_galeria: () => ({ modelos: [], fundos: [], cores: ['#38b09d', '#6366f1', '#f59e0b'] }), fluxo_board_get: () => board,
  fluxo_card_move: (a) => { const f = findCard(a.id); if (!f) return null; f.l.cards.splice(f.i, 1); const t = board.lists.find((l) => l.id === a.toList); t.cards.splice(Math.min(a.index ?? t.cards.length, t.cards.length), 0, f.c); return null; },
  fluxo_card_create: (a) => { const c = C(a.title, [], [1]); board.lists.find((l) => l.id === a.list).cards.push(c); return c.id; },
  fluxo_card_update: (a) => { const f = findCard(a.id); if (f) Object.assign(f.c, Object.fromEntries(Object.entries(a.patch || {}).filter(([, v]) => v != null))); return null; },
  fluxo_card_get: (a) => { const f = findCard(a.id); return { ...f.c, notes: f.c.notes || 'Formatos 1:1 e 9:16. Usar a paleta aprovada e a tipografia da campanha.', board: 1, list: f.l.id, list_title: f.l.title, archived: false, checklists: f.c.check_total ? [{ id: 1, title: 'Entregas', items: Array.from({ length: f.c.check_total }, (_, i) => ({ id: i + 1, text: ['Rascunho', 'Revisão interna', 'Ajustes', 'Aprovação do cliente', 'Exportar formatos', 'Publicar', 'Medir resultado', 'Arquivar'][i % 8], done: i < f.c.check_done })) }] : [], comments_list: [{ id: 1, author: 'Rafael Lima', text: 'Subi as versões novas, dá uma olhada?', ts: now - H }], attachments_list: [], activity: [{ author: 'Ana Ribeiro', text: 'criou este cartão', ts: now - D }] }; },
  // Cofre
  bainha_status: () => ({ existe: true, aberta: false, pede_secret_key: false, cofre_antigo: false }), bainha_prefs: () => ({ bloqueio_min: 5, area_seg: 30, bloqueioMin: 5, areaSeg: 30 }),
  // Livreiro
  lv_capas: () => 0, lv_capa: () => null,
  lv_list: () => books.map((b) => b.book), lv_collections: () => ['Clássicos', 'Trabalho'],
  lv_epub_info: (a) => { const b = books.find((x) => x.id === a.id); return { title: b.book.title, author: b.author, chapters: b.ch.map((c, i) => ({ href: `c${i}.xhtml`, title: c[0] })) }; },
  lv_epub_chapter: (a) => { const b = books.find((x) => x.id === a.id), c = b.ch[a.index] || b.ch[0]; return `<html><head><meta charset="utf-8"></head><body><h2>${c[0]}</h2>${c[1]}</body></html>`; },
  lv_highlights: (a) => highlights[a.book] || [], lv_highlight_save: (a) => { const h = a?.highlight || a; (highlights[h.book] ||= []).push({ ...h, id: Date.now(), ts: Math.floor(Date.now() / 1000) }); return null; },
  lv_update: (a) => { const b = books.find((x) => x.id === a.id); if (b) Object.assign(b.book, Object.fromEntries(Object.entries(a.patch || {}).filter(([, v]) => v != null))); return null; },
  // Taliesin
  tl_folders: () => [{ path: HOME + '/Music', kind: 'audio', externa: false, existe: true, n: tracks.length }], tl_history: () => [], tl_watch: () => null, tl_lib_scan: () => ({ novos: 0 }),
  tl_lib_list: (a) => { const f = a?.filtro || {}; let l = tracks.filter((t) => !f.kind || f.kind === 'audio' || f.kind === t.kind); if (f.album) l = l.filter((t) => t.album === f.album); if (f.artist) l = l.filter((t) => t.artist === f.artist || t.album_artist === f.artist); if (f.genre) l = l.filter((t) => t.genre === f.genre); return l; },
  tl_lib_groups: (a) => { const by = a?.by || 'album'; if (by === 'album') return albums.map((x) => ({ nome: x[0], sub: x[1], n: 5, cover: acover(x), ano: x[4], dur: 1100 })); if (by === 'artist') return [...new Set(albums.map((x) => x[1]))].map((n) => { const x = albums.find((y) => y[1] === n); return { nome: n, sub: '', n: tracks.filter((t) => t.artist === n).length, cover: acover(x), ano: null, dur: 0 }; }); if (by === 'genre') return [...new Set(albums.map((x) => x[5]))].map((n) => ({ nome: n, sub: '', n: tracks.filter((t) => t.genre === n).length, cover: acover(albums.find((x) => x[5] === n)), ano: null, dur: 0 })); return []; },
  tl_stats: () => ({ audio_secs: 36000, video_secs: 0, artistas: [['Lua Nova', 14000, 40], ['Os Faróis', 9000, 26]], faixas: [], generos: [['MPB', 14000], ['Rock', 9000]], filmes: [], dias: [] }), tl_playlists: () => [],
  // Mosaico
  mosaic_collections: () => mcols, mosaic_pins: (a) => pins.filter((p) => !a?.collection || p.collection === a.collection),
  // Arauto
  ar_profile: () => ({ ...arPerfil }),
  ar_profile_save: ({ change: c }) => { for (const [k, v] of Object.entries({ role: c.role, status: c.status, share_email: c.shareEmail, share_phone: c.sharePhone, seen: c.seen })) if (v != null) arPerfil[k] = v; Object.assign(arMem[0], { role: arPerfil.role, status: arPerfil.status, email: arPerfil.share_email ? arPerfil.email : '' }); return { ...arPerfil }; },
  ar_server_edit: ({ id, ...r }) => { Object.assign(arSrv.find((s) => s.id === id), r); return null; }, ar_dm_open: () => 'c1',
  ar_state: () => ({ me: 'm', servers: arSrv }), ar_net_start: () => ({ active: true, relays: 3 }), ar_net_status: () => ({ active: true, relays: 3 }), ar_presence: () => ['r', 'a'], ar_invite: () => { throw 'Esta é a demonstração, sem rede. No aplicativo, aqui aparecem o QR e o código do convite.'; }, ar_web_devices: () => [], ar_servir: () => false,
  ar_server: (a) => ({ server: arSrv.find((s) => s.id === a.id) || arSrv[0], channels: (arCh[a.id] || arCh.s1).map((c) => ({ id: c[0], name: c[1], kind: 'text', topic: c[2], archived: false, unread: c[0] === 'c2' ? 3 : 0, mentions: 0, members: [] })), members: arMem }),
  ar_messages: (a) => (arMsgs[a.channel] || [['m', 'Marina Costa', 'Bom dia, pessoal!', 30]]).map((m, i) => ({ id: a.channel + i, channel: a.channel, author: m[0], author_name: m[1], parent: null, text: m[2], ts: (now - m[3] * 60) * 1000, edited: null, deleted: false, mine: m[0] === 'm', replies: 0, last_reply: null, reactions: i === 1 ? [{ emoji: '👍', count: 2, mine: true }] : [] })),
  ar_send: (a) => { (arMsgs[a.channel] ||= []).push(['m', 'Marina Costa', a.text, 0]); return null; }, ar_read: () => null,
  // Repositórios
  git_version: () => '2.47.1', repo_list: () => repos, git_accounts: () => [],
  repo_status: () => ({ branch: 'main', upstream: 'origin/main', ahead: 1, behind: 0, has_head: true, files: [{ path: 'src/index.html', orig: '', index: ' ', worktree: 'M' }, { path: 'src/estilos.css', orig: '', index: 'M', worktree: ' ' }, { path: 'img/capa.webp', orig: '', index: '?', worktree: '?' }], remote: 'https://github.com/marina/site-atlas', conflicts: false }),
  repo_log: () => commits, repo_branches: () => [{ name: 'main', current: true, remote: false, upstream: 'origin/main' }, { name: 'contato', current: false, remote: false, upstream: '' }],
  repo_diff: () => '@@ -12,7 +12,7 @@\n-  <h1 class="titulo">Bem-vindo</h1>\n+  <h1 class="titulo destaque">Bem-vindo à Atlas</h1>\n', repo_show: () => '',
  // Torrents
  torrent_list: () => [{ id: 1, name: 'ubuntu-24.04-desktop-amd64.iso', progress: .74, finished: false, paused: false, total_bytes: 6114656256, state: 'live', error: null }, { id: 2, name: 'debian-12-netinst.iso', progress: 1, finished: true, paused: false, total_bytes: 661651456, state: 'live', error: null }, { id: 3, name: 'acervo-dominio-publico.zip', progress: .31, finished: false, paused: true, total_bytes: 1181116006, state: 'paused', error: null }],
  // Rede, USB, Tavola, Segurança
  rede_estado: () => ({ ativo: true, ultima: now - 300, interface: { nome: 'en0', ip: '192.168.0.12', rede: '192.168.0.0/24', gateway: '192.168.0.1', ssid: 'Estúdio 5G' }, erro: null }),
  rede_lista: () => [['Roteador', '192.168.0.1', 'TP-Link', 'roteador'], ['MacBook da Marina', '192.168.0.12', 'Apple', 'este'], ['iPhone da Marina', '192.168.0.15', 'Apple', 'celular'], ['Impressora do estúdio', '192.168.0.30', 'HP', 'impressora'], ['Notebook do Rafael', '192.168.0.21', 'Lenovo', ''], ['TV da sala', '192.168.0.40', 'Samsung', 'tv']].map((d, i) => ({ mac: `a4:83:e7:1${i}:2c:9${i}`, ip: d[1], nome: d[0], apelido: d[0], fabricante: d[2], privado: false, primeiro: now - 60 * D, ultimo: now - i * 60, online: i !== 4, confiavel: i < 4, celular: d[3] === 'celular', papel: d[3], hoje: 1, desde: null })),
  rede_historico: () => [], rede_audit_list: () => [], rede_trafego: () => null, rede_trafego_apps: () => [],
  usb_estado: () => ({ plataforma: 'macos', vigiar: true, ejetar: false, sistemas: [['exfat', 'exFAT', true], ['apfs', 'APFS', true]] }),
  usb_inventario: () => ({ aparelhos: [{ id: '1', nome: 'Pendrive Kingston 64 GB', fabricante: 'Kingston', serie: 'A1B2C3', tipo: 'armazenamento', homologado: true }, { id: '2', nome: 'Teclado sem fio', fabricante: 'Logitech', serie: '', tipo: 'teclado', homologado: true }], discos: [{ id: 'disk4', nome: 'BACKUP', tamanho: 64000000000, livre: 21000000000, sistema: 'exFAT', montado: '/Volumes/BACKUP' }], plataforma: 'macos', avisos: [] }),
  usb_homologados: () => [['A1B2C3', 'Pendrive Kingston 64 GB', now - 20 * D]], usb_eventos: () => [],
  chat_identity: () => 'npub1marina', meet_state: () => ({ open: false, visible: false, url: null }),
  site_perms_list: () => [{ site: 'meet.google.com', kind: 'camera', decision: 'allow' }, { site: 'maps.example.com', kind: 'geolocation', decision: 'deny' }],
  xz_motor_info: () => ({ disponivel: true, caminho: 'stockfish' }),
  mail_presets: () => [{ id: 'gmail', name: 'Gmail' }, { id: 'outlook', name: 'Outlook' }, { id: 'icloud', name: 'iCloud' }],
  mail_folders: () => [{ name: 'INBOX', label: 'Caixa de entrada', role: 'inbox' }, { name: 'Sent', label: 'Enviados', role: 'sent' }, { name: 'Drafts', label: 'Rascunhos', role: 'drafts' }, { name: 'Archive', label: 'Arquivo', role: 'archive' }],
  mail_list: () => [['Marina, o cronograma foi aprovado', 'Equipe Atlas', '10:42'], ['Arquivos finais da marca', 'Rafael Lima', '09:15'], ['Seu extrato de novembro', 'Banco do Bairro', 'Ontem'], ['Café na quinta?', 'Ana Ribeiro', 'Ontem'], ['Orçamento dos notebooks', 'Fornecedor TI', 'Seg'], ['Convite: lançamento da coleção', 'Galeria Norte', '7 dez']].map((m, i) => ({ uid: i + 1, subject: m[0], from: m[1], date: m[2], seen: i > 1, flagged: i === 0 })),
  mail_read: (a) => ({ html: `<div style="font:15px/1.6 -apple-system,Inter,sans-serif;color:#1d1d1f;padding:8px 4px"><p>Oi, Marina!</p><p>O cliente aprovou o cronograma ontem à noite. Podemos começar a produção na segunda. Mandei a planilha em anexo com as datas de cada entrega.</p><p>Qualquer dúvida, me chama.</p><p>Abraço,<br>Equipe Atlas</p></div>`, blocked_remote: 2, attachments: [{ index: 0, name: 'Cronograma.xlsx', size: 32000 }] }),
};

/* Camelot */
const parties = [['Atlas Arquitetura', '12.345.678/0001-90', 'contato@atlas.com.br', 'São Paulo, SP', 1, 0], ['Padaria Bom Grão', '23.456.789/0001-01', 'pedidos@bomgrao.com.br', 'Campinas, SP', 1, 0], ['Clínica Sorriso', '34.567.890/0001-12', 'adm@sorriso.com.br', 'Santos, SP', 1, 0], ['Gráfica Prisma', '45.678.901/0001-23', 'vendas@prisma.com.br', 'São Paulo, SP', 0, 1], ['Papelaria Central', '56.789.012/0001-34', 'compras@central.com.br', 'Osasco, SP', 0, 1], ['Café Aurora', '67.890.123/0001-45', 'oi@cafeaurora.com.br', 'Sorocaba, SP', 1, 0]].map((p, i) => ({ id: i + 1, kind: 'pj', name: p[0], doc: p[1], email: p[2], phone: '(11) 5555-01' + (10 + i), address: p[3], notes: '', client: !!p[4], supplier: !!p[5] }));
const items = [['srv', 'ID-01', 'Identidade visual', 'un', 850000], ['srv', 'WEB-08', 'Site com até 8 páginas', 'un', 1200000], ['srv', 'SOC-30', 'Pacote de 30 posts', 'un', 390000], ['srv', 'HR-01', 'Hora de consultoria', 'h', 25000], ['prd', 'IMP-500', 'Cartões de visita (500 un)', 'cx', 18000], ['prd', 'BAN-01', 'Banner em lona 1×2 m', 'un', 22000]].map((x, i) => ({ id: i + 1, kind: x[0], code: x[1], name: x[2], unit: x[3], price: x[4] }));
const Ln = (d, q, u, p) => ({ description: d, qty: q, unit: u, price: p });
const proposals = [['2026-031', 1, 'Identidade e site Atlas', 'aceita', 30, [Ln('Identidade visual', 1, 'un', 850000), Ln('Site com até 8 páginas', 1, 'un', 1200000)]], ['2026-032', 2, 'Redes sociais de verão', 'enviada', 6, [Ln('Pacote de 30 posts', 2, 'un', 390000)]], ['2026-033', 3, 'Material da clínica', 'rascunho', 2, [Ln('Cartões de visita (500 un)', 4, 'cx', 18000), Ln('Banner em lona 1×2 m', 2, 'un', 22000)]], ['2026-030', 6, 'Cardápio e sinalização', 'recusada', 40, [Ln('Hora de consultoria', 12, 'h', 25000)]]].map((p, i) => { const tot = p[5].reduce((a, l) => a + l.qty * l.price, 0); return { id: i + 1, number: p[0], client: p[1], title: p[2], status: p[3], created: now - p[4] * D, valid_days: 15, discount: 0, terms: 'Pagamento em duas parcelas: 50% no aceite e 50% na entrega.', notes: '', lines: p[5], total: tot }; });
const entries = [['receber', 1, 'Atlas: 1ª parcela', 1025000, '2026-12-05', '2026-12-05', 1], ['receber', 1, 'Atlas: 2ª parcela', 1025000, '2027-01-20', '', 1], ['receber', 2, 'Bom Grão: redes sociais', 780000, '2026-12-20', '', 2], ['pagar', 4, 'Gráfica Prisma: impressão', 96000, '2026-12-12', '', null], ['pagar', 5, 'Papelaria Central', 23400, '2026-12-03', '2026-12-03', null], ['pagar', null, 'Aluguel do estúdio', 450000, '2026-12-10', '2026-12-10', null]].map((e, i) => ({ id: i + 1, kind: e[0], party: e[1], description: e[2], amount: e[3], due: e[4], paid: e[5], proposal: e[6] }));
const employees = [['Ana Ribeiro', 'Designer', 480000, 1, '2024-03-01'], ['Rafael Lima', 'Desenvolvedor', 620000, 0, '2023-08-15'], ['Bruno Alves', 'Atendimento', 320000, 2, '2025-02-10']].map((e, i) => ({ id: i + 1, name: e[0], cpf: `123.456.789-0${i}`, role: e[1], salary: e[2], dependents: e[3], admitted: e[4], active: true }));
const hub = { accounts: parties.filter((p) => p.client).map((p, i) => ({ id: i + 1, name: p.name, kind: i < 3 ? 'cliente' : 'prospect', industry: ['Arquitetura', 'Alimentação', 'Saúde', '', 'Alimentação'][i] || 'Serviços', doc: p.doc, email: p.email, phone: p.phone, website: '', city: p.address, notes: '', op_party: p.id, created: now - 90 * D, updated: now - i * D })), contacts: [{ id: 1, account: 1, name: 'Helena Prado', role: 'Diretora', email: 'helena@atlas.com.br', phone: '', notes: '', created: now - 80 * D, updated: now - D }, { id: 2, account: 2, name: 'Jorge Nunes', role: 'Sócio', email: 'jorge@bomgrao.com.br', phone: '', notes: '', created: now - 40 * D, updated: now - 3 * D }],
  leads: [['Livia Martins', 'Estúdio Pilates Ar', 'site', 'novo'], ['Otávio Reis', 'Reis Advocacia', 'indicação', 'contato'], ['Paula Dias', 'Doceria Lua', 'instagram', 'qualificado']].map((l, i) => ({ id: i + 1, name: l[0], company: l[1], email: '', phone: '', source: l[2], status: l[3], notes: '', account: null, contact: null, opp: null, created: now - (i + 1) * 4 * D, updated: now - i * D })),
  opps: [['Site Atlas', 1, 'ganha', 2050000, 100, 1, '2026-031', 'aceita'], ['Redes sociais de verão', 2, 'proposta', 780000, 65, 2, '2026-032', 'enviada'], ['Material da clínica', 3, 'negociacao', 116000, 80, 3, '2026-033', 'rascunho'], ['Rebranding Café Aurora', 4, 'qualificacao', 900000, 20, null, '', ''], ['Loja virtual Bom Grão', 2, 'prospeccao', 1500000, 10, null, '', '']].map((o, i) => ({ id: i + 1, title: o[0], account: o[1], contact: null, stage: o[2], amount: o[3], probability: o[4], close_date: '2026-12-' + (15 + i), notes: '', op_proposal: o[5], closed: o[2] === 'ganha' ? now - 5 * D : 0, created: now - 30 * D, updated: now - i * D, proposal_number: o[6], proposal_status: o[7] })),
  activities: [['ligacao', 'Ligar para a Helena sobre a 2ª fase', '2026-12-12', 'opp', 1], ['reuniao', 'Apresentar proposta à Clínica Sorriso', '2026-12-15', 'opp', 3], ['email', 'Enviar portfólio para a Doceria Lua', '2026-12-11', 'lead', 3]].map((a, i) => ({ id: i + 1, kind: a[0], subject: a[1], due: a[2], done: false, parent_kind: a[3], parent_id: a[4], notes: '', created: now - D, updated: now - D, in_agenda: false, agenda_event: null, agenda_reminder: null })) };
const stock = items.filter((x) => x.kind === 'prd').map((x, i) => ({ item: x.id, code: x.code, name: x.name, unit: x.unit, price: x.price, qty: [42, 6][i], min: [10, 8][i], cost: x.price * .45, value: x.price * .45 * [42, 6][i], last: '2026-12-0' + (i + 4) }));
const slip = (e) => { const inss = Math.round(e.salary * .11), irrf = Math.max(0, Math.round((e.salary - inss) * .15 - 38100)); return { employee: e.id, name: e.name, role: e.role, salary: e.salary, extras: [], gross: e.salary, inss, irrf, irrf_base: e.salary - inss, discounts: [], net: e.salary - inss - irrf, fgts: Math.round(e.salary * .08) }; };
Object.assign(M, {
  op_company_get: () => ({ name: 'Estúdio Marina Costa', doc: '98.765.432/0001-10', email: 'contato@estudiomc.com.br', phone: '(11) 5555-0100', address: 'Rua das Flores, 120, São Paulo, SP' }),
  op_parties: () => parties, op_items: () => items, op_proposals: () => proposals, op_entries: () => entries, op_employees: () => employees, op_stock: () => stock, op_stock_moves: () => [], hub_all: () => hub,
  op_payroll: (a) => { const sl = employees.map(slip); const sum = (k) => sl.reduce((x, s) => x + s[k], 0); return { month: a?.month || '2026-12', year: 2026, source: 'Tabelas 2026', slips: sl, adjust: [], total_gross: sum('gross'), total_net: sum('net'), total_inss: sum('inss'), total_irrf: sum('irrf'), total_fgts: sum('fgts') }; },
  op_proposal_save: (a) => { const p = a?.proposal || a; p.total = (p.lines || []).reduce((x, l) => x + l.qty * l.price, 0) - (p.discount || 0); if (p.id) Object.assign(proposals.find((x) => x.id === p.id) || {}, p); else proposals.unshift({ ...p, id: proposals.length + 1, number: '2026-0' + (34 + proposals.length - 4), created: Math.floor(Date.now() / 1000) }); return p.id || proposals.length; },
  op_entry_save: (a) => { const e = a?.entry || a; if (e.id) Object.assign(entries.find((x) => x.id === e.id) || {}, e); else entries.push({ ...e, id: entries.length + 1 }); return null; },
  mk_count: () => 0, mk_all: () => [], mk_stats: () => null, op_sales: () => [], op_cash_current: () => null, op_cash_sessions: () => [],
  /* Typo */
  font_faces: () => [['Inter', 'Regular', 400], ['Inter', 'Bold', 700], ['Source Serif 4', 'Regular', 400], ['Space Grotesk', 'Medium', 500], ['JetBrains Mono', 'Regular', 400], ['Lora', 'Italic', 400], ['Playfair Display', 'Bold', 700]].map((f, i) => ({ id: 'f' + i, source: 'sistema', folder: '/Library/Fonts', file: f[0].replace(/ /g, '') + '-' + f[1] + '.ttf', family: f[0], style: f[1], full_name: f[0] + ' ' + f[1], postscript: '', weight: f[2], italic: f[1] === 'Italic', width: 5, monospace: f[0].includes('Mono'), axes: [], glyphs: 900, version: '4.0', designer: '', manufacturer: '', copyright: '', license: 'OFL', license_url: '', vendor_url: '', designer_url: '', description: '', sample: '', active: true })),
  font_catalog: () => ({ source: 'Google Fonts', ts: now, families: [] }), font_library: () => [], font_favs: () => ['Inter'], font_collections: () => [{ id: 1, name: 'Campanha de verão', families: ['Inter', 'Lora'] }], font_folders: () => [],
  people_list: () => [], teams_list: () => [], teams_dismissed: () => [], chat_fetch: () => [], chat_live: () => null, rede_varrer: () => ({ novos: 0 }), studio_menu: () => null,
  perf_mark: () => null, browser_set_rect: () => null,
  xz_estado: () => ({ fens: ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'], san: [], uci: [], legais: ['a2a3','a2a4','b2b3','b2b4','c2c3','c2c4','d2d3','d2d4','e2e3','e2e4','f2f3','f2f4','g2g3','g2g4','h2h3','h2h4','b1a3','b1c3','g1f3','g1h3'], vez: 'w', xeque: false, fim: null }),
  /* Estúdio: abre a foto de exemplo */
  studio_ler: async (a) => { const r = await fetch(a.path.includes('Praia') ? 'praia.jpg' : 'praia.jpg'); return await r.arrayBuffer(); },
});

window.__MOCK = M;
const LISTY = /list|snapshot|recent|_all|search|history|tags|folders|items|entries|contas|accounts|_logs?$|eventos|homologados|devices|playlists|favs|collections/i;
const ACTION = /save|set|add|delete|remove|update|create|send|mark|toggle|rename|move|copy|archive|stage|commit|write|open|close|start|stop|mark|read|clear|pause|resume|ack|rect|suspend|activate|focus|hide|show|navigate|reload|pin|fav|perf_|log|cancel|apply|import|export|trash|restore|empty/i;
// PDF de exemplo: páginas desenhadas num canvas, com texto, sumário e busca
{ const P = Array.from({ length: 24 }, (_, i) => ({ largura: 612, altura: 792, rotacao: i === 6 ? 90 : 0, notas: 0 })), L = ['Cidades que respiram', 'O plano começa pelas ruas menores, onde a sombra', 'das árvores muda a temperatura e o passo de quem anda.', 'Cada quadra ganha um jardim de chuva e um banco.', 'O mapa mostra as três primeiras etapas da obra.'];
  const linhas = (n) => [{ t: `${n}. ${L[0]}`, x: .12, y: .1, w: .62, h: .04 }, ...Array.from({ length: 16 }, (_, k) => ({ t: L[1 + (k % 4)], x: .12, y: .2 + k * .04, w: .66, h: .022 }))];
  Object.assign(M, {
    fs_read_text: (a) => { const n = a.path.split('/').pop(), t = n.replace(/\.[^.]+$/, '');
      if (/\.csv$/i.test(n)) return 'Etapa,Início,Fim\nRoteiro,02/12,06/12\nFilmagem,09/12,11/12\nEdição,12/12,18/12\n';
      return /\.md$/i.test(n) ? `# ${t}\n\nCampanha de verão para o cliente **Atlas**.\n\n## Objetivos\n\n- Apresentar a nova linha\n- Três peças de vídeo e um cartaz\n- Entrega em 20 de dezembro\n` : `${t}\n\nPauta: prazos, fotografia e aprovação do orçamento.`; },
    olhar_imagem: async (a) => { // no app quem desenha é o macOS
      const c = document.createElement('canvas'), x = /\.(xlsx|csv|ods)$/i.test(a.path), s = /\.pptx$/i.test(a.path); c.width = s ? 1280 : 900; c.height = s ? 720 : 1160; const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#1b2430'; g.font = '600 34px system-ui'; g.fillText(a.path.split('/').pop().replace(/\.[^.]+$/, ''), 70, 100);
      if (x) { g.font = '20px system-ui'; ['Item,Qtd.,Valor', 'Identidade visual,1,R$ 8.400', 'Fotografia,2,R$ 3.200', 'Impressão,500,R$ 1.950', 'Total,,R$ 13.550'].forEach((l, i) => l.split(',').forEach((t, j) => { g.strokeStyle = '#d5dbe3'; g.strokeRect(70 + j * 250, 150 + i * 48, 250, 48); g.fillText(t, 84 + j * 250, 181 + i * 48); })); }
      else { g.fillStyle = '#d5dbe3'; for (let i = 0; i < (s ? 5 : 20); i++) g.fillRect(70, 160 + i * 42, (c.width - 140) * (i % 5 === 4 ? .55 : 1 - (i % 3) * .06), 12); }
      return (await new Promise((r) => c.toBlob(r))).arrayBuffer(); },
    pdf_visor: () => true, pdf_info: () => ({ paginas: P, titulo: '' }), pdf_camada: (a) => ({ linhas: linhas(a.pagina), elos: [] }),
    pdf_sumario: () => [['Cidades que respiram', 1, 0], ['Ruas menores', 3, 1], ['Jardins de chuva', 5, 1], ['O mapa das obras', 9, 0], ['Etapa um', 10, 1], ['Anexos', 20, 0]].map(([titulo, pagina, nivel]) => ({ titulo, pagina, nivel })),
    pdf_buscar: (a) => P.flatMap((_, i) => linhas(i + 1).filter((l) => l.t.toLowerCase().includes(a.texto.toLowerCase())).map((l) => ({ pagina: i + 1, trecho: l.t, caixas: [l] }))),
    pdf_pagina: async (a) => { const p = P[a.pagina - 1], d = p.rotacao === 90, c = document.createElement('canvas'); c.width = a.largura; c.height = Math.round(a.largura * (d ? 612 / 792 : 792 / 612)); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#1d2733'; g.textBaseline = 'middle';
      for (const l of linhas(a.pagina)) { const h = l.h * c.height; g.font = `${h * .8}px sans-serif`; g.save(); g.translate(l.x * c.width, (l.y + l.h / 2) * c.height); g.scale(l.w * c.width / g.measureText(l.t).width, 1); g.fillText(l.t, 0, 0); g.restore(); }
      if (a.pagina % 4 === 1) { g.fillStyle = '#2f8f86'; g.fillRect(c.width * .12, c.height * .86, c.width * .66, c.height * .08); } return (await new Promise((r) => c.toBlob(r, 'image/jpeg', .9))).arrayBuffer(); } }); }

const invoke = async (c, a) => {
  const f = M[c]; if (!f) (window.__MISS ||= []).push(c);
  if (f) { const r = await f(a || {}); try { return structuredClone(r); } catch (e) { return r; } }
  if (LISTY.test(c)) return [];
  if (ACTION.test(c)) return null;
  throw 'Indisponível no protótipo.';
};
window.__TAURI__ = { core: { invoke, convertFileSrc: (p) => p }, event: { listen: async () => () => {}, emit: async () => {} }, dialog: { open: async (o) => (JSON.stringify(o || {}).match(/jpe?g|png/) ? '/Users/marina/Pictures/Praia ao entardecer.jpg' : null), save: async () => null, message: async () => {}, ask: async () => true, confirm: async () => true }, window: { getCurrentWindow: () => new Proxy({}, { get: () => async () => () => {} }) }, webviewWindow: {}, opener: { openUrl: async () => {} }, clipboardManager: { writeText: async () => {}, readText: async () => '' } };
})();

// histórico de exemplo das telas iniciais do Estúdio e do Escritório
if (!localStorage.getItem('exc.recentes')) localStorage.setItem('exc.recentes', JSON.stringify([['Pictures/Cartaz do festival.svg', 'studio', 2], ['Documents/Proposta Atlas.docx', 'office', 5], ['Pictures/Praia ao entardecer.psd', 'studio', 26], ['Documents/Orçamento 2027.xlsx', 'office', 30], ['Documents/Revista, edição 4.pagina', 'studio', 100], ['Documents/Apresentação do cliente.pptx', 'office', 200]].map(([p, a, h]) => ({ p: `/Users/marina/${p}`, a, t: Date.now() - h * 36e5 }))));
