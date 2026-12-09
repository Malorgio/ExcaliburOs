// Bainha — gerenciador de senhas (reconstrução do 1Password para o Excalibur).
// Contrato de app do Excalibur: mount(root, ctx) / unmount(). DOM só por el(); nada de texto externo em innerHTML.
// Segredos: a UI nunca recebe senha/CVV/chave TOTP em listas ou no detalhe; só ao clicar "Mostrar", ao editar
// ou indo direto do Rust para a área de transferência (limpa sozinha).
import { invoke, pickSave } from '../../api.js';
import { el, clear, toast, errMsg, confirmBox, debounce, overlayHooks, encolhivel } from '../../util.js';
import {
  CATEGORIAS, TIPOS_CAMPO, nomeCategoria, secreto, normalizarMestra, forca, nivelPorBits, ROTULOS_FORCA,
  filtrar, ordenar, contagens, agruparPorLetra, iniciais, quando, codigoTotp, mesAno, dataBr, urlSegura,
  dominio, secoes, lerTags, novoIdCampo, totalAchados,
} from './bainha-core.js';

// ---------- ícones (SVG estático, grade 24, traço 1.5 — mesmo desenho do registro de apps) ----------
const IC = {
  todos: ['M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z'],
  favoritos: ['M12 4l2.4 5 5.4.7-4 3.8 1 5.4L12 16.3 7.2 18.9l1-5.4-4-3.8 5.4-.7z'],
  sentinela: ['M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', 'M9 12l2.2 2.2L15.5 10'],
  cofre: ['M5 4h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z', 'M12 9a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z', 'M7 19v2M17 19v2'],
  login: ['M8 11.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z', 'M10.5 12.5L19 4M16 7l2 2M13.5 9.5l1.5 1.5'],
  senha: ['M4 8h16a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z', 'M7 12h.01M10.5 12h.01M14 12h.01M17.5 12h.01'],
  nota: ['M7 4h10a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M8.5 9h7M8.5 12.5h7M8.5 16h4'],
  cartao: ['M5 6h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z', 'M3 10h18M7 14.5h3'],
  identidade: ['M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z', 'M9 9a2 2 0 1 0 0 4a2 2 0 1 0 0-4z', 'M6 16.5c.6-1.3 1.7-2 3-2s2.4.7 3 2M14.5 10h4M14.5 13.5h4'],
  banco: ['M3 10l9-6 9 6', 'M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18'],
  api: ['M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5', 'M13.5 5l-3 14'],
  wifi: ['M2.5 9.5a14 14 0 0 1 19 0M5.5 12.8a9.5 9.5 0 0 1 13 0M8.6 16a5 5 0 0 1 6.8 0', 'M12 19.5h.01'],
  licenca: ['M6 3h12v18l-2.5-1.5L13 21l-2.5-1.5L8 21l-2-1.5z', 'M9 8h6M9 12h6'],
  tag: ['M3.5 12V4.5a1 1 0 0 1 1-1H12l8.5 8.5-8 8z', 'M8 8h.01'],
  arquivo: ['M3.5 5h17v4h-17z', 'M5 9v10h14V9M10 13h4'],
  lixeira: ['M4.5 7h15M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M6.5 7l.8 10.7A2.5 2.5 0 0 0 9.8 20h4.4a2.5 2.5 0 0 0 2.5-2.3L17.5 7'],
  gerador: ['M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z', 'M19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z'],
  ajustes: ['M4 7h9M17 7h3M4 17h3M11 17h9', 'M15 5a2 2 0 1 0 0 4a2 2 0 1 0 0-4zM9 15a2 2 0 1 0 0 4a2 2 0 1 0 0-4z'],
  bloquear: ['M6 10h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1z', 'M8 10V7a4 4 0 0 1 8 0v3'],
  bainha: ['M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z', 'M12 8.5a2 2 0 1 0 0 4a2 2 0 1 0 0-4z', 'M12 12.5V16'],
  mais: ['M12 5v14M5 12h14'],
  menu: ['M4 7h16M4 12h16M4 17h16'],
  voltar: ['M15 5l-7 7 7 7'],
  reticencias: ['M6 12h.01M12 12h.01M18 12h.01'],
};

function ico(nome, cls = 'bn-ico') {
  const NS = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', cls);
  s.setAttribute('aria-hidden', 'true');
  for (const d of IC[nome] || IC.nota) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    s.append(p);
  }
  return s;
}

const avatar = (resumo, grande = false) => {
  const usaInicial = resumo.categoria === 'login' && resumo.titulo;
  return el('div', { class: 'bn-av' + (grande ? ' g' : ''), 'data-cat': resumo.categoria, 'aria-hidden': 'true' },
    usaInicial ? iniciais(resumo.titulo) : ico(resumo.categoria, 'bn-ico'));
};

// ---------- estado do módulo ----------
let S = null;
let timers = [];
let desligar = [];

export async function mount(root, ctx) {
  S = {
    status: { existe: false, aberta: false, pedeSecretKey: false },
    cofres: [], itens: [], filtro: { tipo: 'todos' }, busca: '', ordem: 'titulo',
    sel: null, det: null, revelados: new Map(), editando: null, tela: 'itens',
    relatorio: null, vazamentos: null, prefs: { bloqueioMin: 10, areaSeg: 30 }, lateralAberta: false,
  };
  const raiz = el('div', { class: 'bn-raiz' });
  root.append(raiz);

  const call = async (cmd, args) => {
    try { return await invoke(cmd, args); } catch (e) {
      const m = errMsg(e);
      if (m === 'Cofre bloqueado') { await bloqueou(); throw e; }
      toast(m, true); throw e;
    }
  };
  const copiar = (id, campo, rotulo) => call('bainha_copiar', { id, campo })
    .then((s) => toast(`${rotulo} copiado. A área de transferência será limpa em ${s} s.`)).catch(() => {});

  // ====================== bloqueio / criação ======================

  async function bloqueou() {
    S.itens = []; S.cofres = []; S.det = null; S.sel = null; S.revelados.clear(); S.editando = null; S.relatorio = null; S.vazamentos = null;
    fecharPops();
    S.status = await invoke('bainha_status').catch(() => S.status);
    S.status.aberta = false;
    ctx.win?.setTitle?.('');
    pintar();
  }

  function telaBloqueio() {
    const st = S.status;
    const mestra = el('input', { type: 'password', placeholder: 'Senha mestra', 'aria-label': 'Senha mestra', autocomplete: 'current-password' });
    const sk = el('input', { type: 'text', placeholder: 'Secret Key (B1-…)', 'aria-label': 'Secret Key', autocomplete: 'off', spellcheck: 'false', style: st.pedeSecretKey ? '' : 'display:none' });
    // padrão de login (decisão #154): cartão centralizado, uma ação principal, erro logo abaixo dela
    const btn = el('button', { class: 'btn primary lg', type: 'button', text: 'Desbloquear' });
    const msg = el('div', { class: 'bn-lock-msg', role: 'alert' });
    const ir = async () => {
      if (!mestra.value) { msg.textContent = 'Digite a senha mestra.'; return mestra.focus(); }
      btn.disabled = true; btn.textContent = 'Abrindo…'; msg.textContent = '';
      try {
        await invoke('bainha_desbloquear', { mestra: normalizarMestra(mestra.value), secretKey: sk.value.trim() || null });
        mestra.value = ''; sk.value = '';
        await abrir();
      } catch (e) {
        msg.textContent = errMsg(e);
        btn.disabled = false; btn.textContent = 'Desbloquear';
        mestra.select();
      }
    };
    for (const i of [mestra, sk]) i.addEventListener('keydown', (e) => e.key === 'Enter' && ir());
    btn.onclick = ir;
    setTimeout(() => (st.pedeSecretKey ? sk : mestra).focus(), 0);
    return el('div', { class: 'bn-lock' }, el('div', { class: 'bn-lock-card' },
      el('div', { class: 'logo' }, ico('bainha', 'bn-ico')),
      el('h1', { text: 'Cofre bloqueado' }),
      el('div', { class: 'muted', text: st.pedeSecretKey ? 'Este computador ainda não tem a Secret Key. Ela está no seu Kit de Emergência.' : 'Digite a senha mestra para abrir seus cofres.' }),
      sk, mestra, btn, msg,
      st.pedeSecretKey ? null : el('button', { class: 'btn link bn-lock-alt', type: 'button', text: 'Usar a Secret Key do Kit de Emergência', onclick: (e) => { sk.style.display = ''; e.target.remove(); sk.focus(); } }),
      el('div', { class: 'meta bn-lock-rodape', text: `Bloqueia após ${S.prefs.bloqueioMin} min sem uso · AES-256-GCM` })));
  }

  function telaCriar() {
    const m1 = el('input', { type: 'password', placeholder: 'Senha mestra (mín. 10 caracteres)', 'aria-label': 'Senha mestra', autocomplete: 'new-password' });
    const m2 = el('input', { type: 'password', placeholder: 'Repita a senha mestra', 'aria-label': 'Repita a senha mestra', autocomplete: 'new-password' });
    const medidor = medidorForca();
    m1.addEventListener('input', () => medidor.atualizar(m1.value));
    const ciente = el('input', { type: 'checkbox', id: 'bn-ciente' });
    const btn = el('button', { class: 'btn primary lg', type: 'button', text: 'Criar conta' });
    btn.onclick = async () => {
      if (m1.value.length < 10) return toast('A senha mestra precisa de pelo menos 10 caracteres.', true);
      if (m1.value !== m2.value) return toast('As senhas não conferem.', true);
      if (forca(m1.value).nivel < 2 && !(await confirmBox('Essa senha mestra é fraca e protege todas as outras. Usar assim mesmo?', { ok: 'Usar assim mesmo' }))) return;
      if (!ciente.checked) return toast('Marque que você entendeu que não há recuperação.', true);
      btn.disabled = true; btn.textContent = 'Criando…';
      try {
        const chave = await invoke('bainha_criar', { mestra: normalizarMestra(m1.value) });
        m1.value = m2.value = '';
        telaKit(chave, true);
      } catch (e) { toast(errMsg(e), true); btn.disabled = false; btn.textContent = 'Criar conta'; }
    };
    setTimeout(() => m1.focus(), 0);
    return el('div', { class: 'bn-lock' }, el('div', { class: 'bn-lock-card' },
      el('div', { class: 'logo' }, ico('bainha', 'bn-ico')),
      el('h1', { text: 'Bem-vindo ao Cofre' }),
      el('div', { class: 'muted', text: 'Crie a senha mestra que vai proteger todos os seus cofres. Ela nunca sai deste computador.' }),
      m1, medidor.node, m2,
      el('label', { class: 'switch', for: 'bn-ciente', style: 'text-align:left;font-size:12px' }, ciente,
        el('span', { text: 'Entendo que não existe recuperação: sem a senha mestra e a Secret Key, ninguém (nem eu) consegue abrir os dados.' })),
      btn));
  }

  /** Mostra a Secret Key com opção de imprimir o Kit de Emergência. */
  function telaKit(chave, primeiraVez) {
    clear(raiz);
    const ok = el('input', { type: 'checkbox', id: 'bn-guardei' });
    const seguir = el('button', { class: 'btn primary', text: primeiraVez ? 'Continuar' : 'Fechar' });
    seguir.onclick = async () => {
      if (primeiraVez && !ok.checked) return toast('Confirme que guardou a Secret Key.', true);
      kit.remove();
      if (primeiraVez) await abrir(); else pintar();
    };
    const kit = folhaKit(chave);
    document.body.append(kit);
    raiz.append(el('div', { class: 'bn-lock' }, el('div', { class: 'bn-lock-card', style: 'width:min(460px,100%)' },
      el('div', { class: 'logo' }, ico('bainha', 'bn-ico')),
      el('h1', { text: 'Sua Secret Key' }),
      el('div', { class: 'muted', text: 'A Secret Key se soma à senha mestra para cifrar seus dados. Ela fica guardada neste computador; para abrir a conta em outro computador ou a partir de um backup, você vai precisar dela.' }),
      el('div', { class: 'bn-sk', text: chave, 'aria-label': 'Secret Key' }),
      el('button', { class: 'btn', text: 'Imprimir Kit de Emergência', onclick: () => window.print() }),
      el('div', { class: 'warn', style: 'text-align:left;font-size:12px', text: 'Guarde o Kit impresso num lugar seguro e longe do computador. Não tire foto nem salve na nuvem sem cifrar.' }),
      primeiraVez ? el('label', { class: 'switch', for: 'bn-guardei', style: 'font-size:12px;text-align:left' }, ok, el('span', { text: 'Guardei minha Secret Key' })) : null,
      seguir)));
  }

  function folhaKit(chave) {
    const linha = (rot) => el('div', null, el('div', { style: 'font-size:11px;color:#555', text: rot }), el('div', { class: 'linha' }));
    return el('div', { class: 'bn-kit-print', 'aria-hidden': 'true' },
      el('h1', { style: 'font-size:22px;margin-bottom:4px', text: 'Cofre — Kit de Emergência' }),
      el('p', { text: `Gerado em ${new Date().toLocaleDateString('pt-BR')}. Guarde este papel em local seguro.` }),
      el('p', { style: 'margin-top:18px;font-weight:600', text: 'Secret Key' }), el('div', { class: 'bn-sk', text: chave }),
      el('p', { style: 'margin-top:18px;font-weight:600', text: 'Senha mestra (escreva à mão, se quiser)' }), linha(''),
      el('p', { style: 'margin-top:18px', text: 'Para abrir em outro computador: instale o Excalibur, copie o arquivo bainha.enc (backup) para a pasta de dados e, na tela de bloqueio, use “Abrir com a Secret Key do Kit de Emergência”.' }),
      linha('Observações'));
  }

  // ====================== carregar ======================

  async function abrir() {
    S.status = await invoke('bainha_status');
    if (!S.status.aberta) return pintar();
    await recarregar();
    pintar();
    if (S.status.cofreAntigo && !S.migracaoAdiada) migrarCofre();
  }

  /** O Cofre foi reconstruído (antes: Bainha): traz as entradas e os segredos dos outros apps (Távola, Courier…). */
  async function migrarCofre() {
    const m = el('input', { type: 'password', placeholder: 'Senha mestra do Cofre antigo', 'aria-label': 'Senha mestra do Cofre antigo', autocomplete: 'off' });
    const ok = await dialogo('Trazer o Cofre antigo', [
      el('div', { class: 'muted', text: 'O Cofre foi reconstruído. Digite a senha mestra do Cofre antigo para trazer as senhas dele (viram logins no primeiro cofre) e as chaves que a Távola, o Courier, os Repositórios, a Nuvem, a Nova e o Typo guardavam lá.' }),
      m,
      el('div', { class: 'muted', style: 'font-size:12px', text: 'O arquivo antigo não é apagado: fica renomeado como “.vault.enc.migrado” na pasta de dados do Excalibur.' }),
    ], 'Trazer', () => (m.value ? true : (m.focus(), false)));
    if (!ok) { S.migracaoAdiada = true; toast('Você pode trazer o Cofre antigo depois em Ajustes do Cofre.'); return; }
    const r = await call('bainha_migrar_cofre', { senha: m.value }).catch(() => null);
    m.value = '';
    if (!r) return;
    S.status.cofreAntigo = false;
    toast(`Cofre antigo trazido: ${r.itens} ${r.itens === 1 ? 'senha' : 'senhas'} e ${r.segredos} ${r.segredos === 1 ? 'chave de app' : 'chaves de apps'}.`);
    await recarregar(); pintar();
  }

  async function recarregar() {
    const [cofres, itens] = await Promise.all([call('bainha_cofres'), call('bainha_itens')]);
    S.cofres = cofres; S.itens = itens;
    if (S.sel && !itens.some((i) => i.id === S.sel)) { S.sel = null; S.det = null; }
    S.relatorio = await invoke('bainha_sentinela').catch(() => null);
  }

  async function selecionar(id) {
    if (S.editando && !(await descartarEdicao())) return;
    S.sel = id; S.revelados.clear(); S.editando = null;
    S.det = id ? await call('bainha_item', { id }).catch(() => null) : null;
    S.tela = 'itens';
    pintarLista(); pintarDetalhe();
    ctx.win?.setTitle?.(S.det?.titulo || '');
  }

  async function descartarEdicao() {
    if (!S.editando?.sujo) return true;
    return confirmBox('Descartar as alterações deste item?', { ok: 'Descartar' });
  }

  // ====================== layout ======================

  let side, lista, det, grade;

  function pintar() {
    clear(raiz);
    if (!S.status.existe) return raiz.append(telaCriar());
    if (!S.status.aberta) return raiz.append(telaBloqueio());
    side = encolhivel(el('nav', { class: 'bn-side', 'aria-label': 'Cofres e categorias' }), 'cofre', 'as categorias', { icones: true }); // decisão #132
    lista = el('section', { class: 'bn-list', 'aria-label': 'Itens' });
    det = el('section', { class: 'bn-det', 'aria-label': 'Detalhes do item', tabindex: '-1' });
    grade = el('div', { class: 'bn' }, side, lista, det);
    raiz.append(grade);
    pintarLateral(); pintarLista(); pintarDetalhe();
  }

  function pintarLateral() {
    if (!side) return;
    clear(side);
    side.classList.toggle('aberta', S.lateralAberta);
    const c = contagens(S.itens);
    const nav = (filtro, icone, texto, n, alerta = false) => {
      const on = S.tela === 'itens' && S.filtro.tipo === filtro.tipo && S.filtro.valor === filtro.valor;
      return el('button', { class: 'bn-nav' + (on ? ' on' : ''), 'aria-current': on ? 'true' : null, onclick: () => irPara(filtro) },
        ico(icone), el('span', { class: 't', text: texto }), n ? el('span', { class: 'n' + (alerta ? ' alerta' : ''), text: String(n) }) : null);
    };
    const achados = totalAchados(S.relatorio);
    side.append(side.botaoEncolher,
      el('div', { class: 'bn-conta' }, el('div', { class: 'bn-av', 'data-cat': 'login' }, ico('bainha')), el('span', { class: 'nome', text: 'Cofre' })),
      el('div', { style: 'height:8px' }),
      nav({ tipo: 'todos' }, 'todos', 'Todos os itens', c.todos),
      nav({ tipo: 'favoritos' }, 'favoritos', 'Favoritos', c.favoritos),
      el('button', { class: 'bn-nav' + (S.tela === 'sentinela' ? ' on' : ''), onclick: () => abrirSentinela() },
        ico('sentinela'), el('span', { class: 't', text: 'Sentinela' }), achados ? el('span', { class: 'n alerta', text: String(achados), title: 'Pontos de atenção' }) : null),
      el('div', { class: 'bn-label' }, el('span', { text: 'Cofres' }), el('button', { title: 'Novo cofre', 'aria-label': 'Novo cofre', text: '+', onclick: () => editarCofre(null) })),
      ...S.cofres.map((v) => nav({ tipo: 'cofre', valor: v.id }, 'cofre', v.nome, c.cofre[v.id])),
      el('div', { class: 'bn-label', text: 'Categorias' }),
      ...CATEGORIAS.filter((k) => c.categoria[k.id]).map((k) => nav({ tipo: 'categoria', valor: k.id }, k.id, k.plural, c.categoria[k.id])),
      Object.keys(c.tag).length ? el('div', { class: 'bn-label', text: 'Etiquetas' }) : '',
      ...Object.keys(c.tag).sort((a, b) => a.localeCompare(b, 'pt-BR')).map((t) => nav({ tipo: 'tag', valor: t }, 'tag', t, c.tag[t])),
      el('div', { class: 'bn-label', text: 'Outros' }),
      nav({ tipo: 'arquivo' }, 'arquivo', 'Arquivo', c.arquivo),
      nav({ tipo: 'excluidos' }, 'lixeira', 'Excluídos recentemente', c.excluidos),
      el('div', { class: 'bn-side-foot' },
        el('button', { class: 'bn-nav', onclick: (e) => abrirGerador(e.currentTarget, null) }, ico('gerador'), el('span', { class: 't', text: 'Gerador de senhas' })),
        el('button', { class: 'bn-nav', onclick: () => abrirAjustes() }, ico('ajustes'), el('span', { class: 't', text: 'Ajustes' })),
        el('button', { class: 'bn-nav', title: 'Bloquear (⌘⇧L)', onclick: () => invoke('bainha_bloquear').then(bloqueou) }, ico('bloquear'), el('span', { class: 't', text: 'Bloquear' }))));
  }

  async function irPara(filtro) {
    if (S.editando && !(await descartarEdicao())) return;
    S.filtro = filtro; S.tela = 'itens'; S.editando = null; S.lateralAberta = false;
    const visiveis = ordenar(filtrar(S.itens, S.filtro, S.busca), S.ordem);
    if (!visiveis.some((i) => i.id === S.sel)) { S.sel = null; S.det = null; }
    grade?.classList.remove('detalhe');
    pintarLateral(); pintarLista(); pintarDetalhe();
  }

  function tituloFiltro() {
    const f = S.filtro;
    if (f.tipo === 'favoritos') return 'Favoritos';
    if (f.tipo === 'arquivo') return 'Arquivo';
    if (f.tipo === 'excluidos') return 'Excluídos recentemente';
    if (f.tipo === 'cofre') return S.cofres.find((c) => c.id === f.valor)?.nome || 'Cofre';
    if (f.tipo === 'categoria') return CATEGORIAS.find((c) => c.id === f.valor)?.plural || '';
    if (f.tipo === 'tag') return '#' + f.valor;
    return 'Todos os itens';
  }

  // ---------- lista ----------
  let buscaIn;
  function pintarLista() {
    if (!lista) return;
    const tinhaFoco = document.activeElement === buscaIn;
    clear(lista);
    if (S.tela === 'sentinela') { lista.style.display = 'none'; return; }
    lista.style.display = '';
    buscaIn = el('input', { type: 'search', placeholder: S.filtro.tipo === 'todos' ? 'Buscar' : `Buscar em ${tituloFiltro()}`, value: S.busca, 'aria-label': 'Buscar itens',
      oninput: debounce((e) => { S.busca = e.target.value; pintarLinhas(); }, 80) });
    buscaIn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); moverSelecao(e.key === 'ArrowDown' ? 1 : -1); }
      if (e.key === 'Enter' && S.sel) det.focus();
      if (e.key === 'Escape' && S.busca) { S.busca = ''; e.target.value = ''; pintarLinhas(); }
    });
    const novo = el('button', { class: 'btn primary', title: 'Novo item (⌘N)', 'aria-label': 'Novo item', style: 'border-radius:15px;height:30px;display:inline-flex;align-items:center;gap:4px', onclick: (e) => menuNovo(e.currentTarget) }, ico('mais'), el('span', { text: 'Novo' }));
    const menuLat = el('button', { class: 'bn-ib bn-menu-lateral', 'aria-label': 'Mostrar barra lateral', onclick: () => { S.lateralAberta = !S.lateralAberta; pintarLateral(); } }, ico('menu'));
    lista.append(el('div', { class: 'bn-list-head' }, menuLat, buscaIn, S.filtro.tipo === 'excluidos' || S.filtro.tipo === 'arquivo' ? null : novo));
    const sub = el('div', { class: 'bn-list-sub' });
    lista.append(sub);
    linhas = el('div', { class: 'bn-rows', role: 'listbox', 'aria-label': tituloFiltro() });
    lista.append(linhas);
    pintarLinhas(sub);
    if (tinhaFoco) { buscaIn.focus(); buscaIn.setSelectionRange(buscaIn.value.length, buscaIn.value.length); }
  }

  let linhas;
  function visiveis() { return ordenar(filtrar(S.itens, S.filtro, S.busca), S.ordem); }

  function pintarLinhas(sub = lista?.querySelector('.bn-list-sub')) {
    if (!linhas) return;
    const v = visiveis();
    if (sub) {
      clear(sub).append(
        el('span', { text: `${v.length} ${v.length === 1 ? 'item' : 'itens'}` }),
        S.filtro.tipo === 'excluidos' && v.length
          ? el('button', { class: 'bn-ib', text: 'Esvaziar', onclick: esvaziarLixeira })
          : el('select', { 'aria-label': 'Ordenar', onchange: (e) => { S.ordem = e.target.value; pintarLinhas(); } },
            el('option', { value: 'titulo', text: 'Título (A–Z)', selected: S.ordem === 'titulo' }),
            el('option', { value: 'alterado', text: 'Alterados recentemente', selected: S.ordem === 'alterado' })));
    }
    clear(linhas);
    if (!v.length) {
      const vazio = S.busca ? 'Nada encontrado.' : S.filtro.tipo === 'excluidos' ? 'A lixeira está vazia. Itens excluídos ficam aqui por 30 dias.' : S.filtro.tipo === 'arquivo' ? 'Nenhum item arquivado. Arquive o que não usa mais sem apagar.' : S.filtro.tipo === 'favoritos' ? 'Marque itens com a estrela para vê-los aqui.' : 'Nenhum item ainda.';
      linhas.append(el('div', { class: 'bn-vazio' }, el('div', { text: vazio }),
        !S.busca && ['todos', 'cofre', 'categoria'].includes(S.filtro.tipo) ? el('button', { class: 'btn primary', text: 'Criar o primeiro login', onclick: () => novoItem('login') }) : null));
      return;
    }
    const grupos = S.ordem === 'titulo' ? agruparPorLetra(v) : [{ letra: '', itens: v }];
    for (const g of grupos) {
      if (g.letra) linhas.append(el('div', { class: 'bn-letra', 'aria-hidden': 'true', text: g.letra }));
      for (const i of g.itens) {
        const on = i.id === S.sel;
        linhas.append(el('button', { class: 'bn-row' + (on ? ' on' : ''), role: 'option', 'aria-selected': on ? 'true' : 'false', 'data-id': i.id, onclick: () => { grade?.classList.add('detalhe'); selecionar(i.id); } },
          avatar(i),
          el('div', { class: 'tx' }, el('div', { class: 't1', text: i.titulo }), el('div', { class: 't2', text: i.subtitulo || dominio(i.url) || nomeCategoria(i.categoria) })),
          i.favorito ? el('span', { class: 'fav', 'aria-label': 'Favorito', text: '★' }) : null));
      }
    }
    linhas.querySelector('.bn-row.on')?.scrollIntoView({ block: 'nearest' });
  }

  function moverSelecao(d) {
    const v = visiveis();
    if (!v.length) return;
    const i = v.findIndex((x) => x.id === S.sel);
    const n = v[Math.max(0, Math.min(v.length - 1, i < 0 ? 0 : i + d))];
    if (n) selecionar(n.id);
  }

  // ====================== detalhe ======================

  function pintarDetalhe() {
    if (!det) return;
    clear(det);
    grade?.classList.toggle('sentinela', S.tela === 'sentinela');
    if (S.tela === 'sentinela') { grade?.classList.add('detalhe'); det.append(telaSentinela()); return; }
    if (S.editando) { det.append(formulario()); return; }
    if (!S.det) {
      det.append(el('div', { class: 'bn-vazio', style: 'height:100%' }, el('div', { class: 'bn-av g', 'data-cat': 'login' }, ico('bainha')),
        el('div', { text: S.itens.length ? 'Escolha um item para ver os detalhes.' : 'Seus logins, cartões e notas seguras ficam aqui.' })));
      return;
    }
    const d = S.det;
    const cofre = S.cofres.find((c) => c.id === d.cofre);
    const naLixeira = d.estado === 'excluido';
    const voltar = el('button', { class: 'bn-ib bn-voltar', 'aria-label': 'Voltar à lista', onclick: () => grade?.classList.remove('detalhe') }, ico('voltar'));
    const acoes = el('div', { class: 'bn-acoes' },
      naLixeira
        ? [el('button', { class: 'btn', text: 'Restaurar', onclick: () => mudarEstado(d, 'ativo') }), el('button', { class: 'btn danger', text: 'Apagar de vez', onclick: () => apagarDeVez(d) })]
        : [el('button', { class: 'btn', text: 'Editar', title: 'Editar (⌘E)', onclick: () => editar(d) }),
          el('button', { class: 'bn-ib', 'aria-label': d.favorito ? 'Tirar dos favoritos' : 'Favoritar', title: d.favorito ? 'Tirar dos favoritos' : 'Favoritar', text: d.favorito ? '★' : '☆', style: d.favorito ? 'color:var(--ac);font-size:16px' : 'font-size:16px', onclick: () => favoritar(d) }),
          el('button', { class: 'bn-ib', 'aria-label': 'Mais ações', title: 'Mais ações', onclick: (e) => menuItem(e.currentTarget, d) }, ico('reticencias'))]);
    const corpo = el('div', { class: 'bn-det-in' },
      el('div', { class: 'bn-det-head' }, voltar, avatar(d, true),
        el('div', { class: 'grow', style: 'min-width:0' }, el('h1', { text: d.titulo }),
          el('div', { class: 'meta' }, el('span', { text: nomeCategoria(d.categoria) }), el('span', { text: '·' }), el('span', { text: cofre?.nome || '' }),
            d.estado === 'arquivado' ? el('span', { class: 'pill', text: 'Arquivado' }) : null, naLixeira ? el('span', { class: 'pill', text: 'Na lixeira' }) : null)),
        acoes));

    for (const s of secoes(d.campos)) {
      const card = el('div', { class: 'bn-card' }, ...s.campos.map((c) => linhaCampo(d, c)));
      corpo.append(s.nome ? el('div', null, el('div', { class: 'bn-card-tit', text: s.nome }), card) : card);
    }
    if (d.urls.length) {
      corpo.append(el('div', null, el('div', { class: 'bn-card-tit', text: d.urls.length > 1 ? 'Sites' : 'Site' }),
        el('div', { class: 'bn-card' }, ...d.urls.map((u) => {
          const seg = urlSegura(u);
          return el('div', { class: 'bn-f' },
            el('div', { class: 'lv' }, el('div', { class: 'l', text: seg.startsWith('http:') ? 'site (sem HTTPS)' : 'site' }),
              seg ? el('a', { class: 'bn-link v', href: '#', text: u, onclick: (e) => { e.preventDefault(); ctx.navigate?.(seg); } }) : el('div', { class: 'v', text: u })),
            el('div', { class: 'ops' }, seg ? el('button', { class: 'bn-ib', text: 'Abrir', onclick: () => ctx.navigate?.(seg) }) : null,
              el('button', { class: 'bn-ib', text: 'Copiar', onclick: () => navigator.clipboard?.writeText(u).then(() => toast('Endereço copiado.')) })));
        }))));
    }
    if (d.notas) corpo.append(el('div', null, el('div', { class: 'bn-card-tit', text: 'Notas' }), el('div', { class: 'bn-card' }, el('div', { class: 'bn-notas', text: d.notas }))));
    if (d.tags.length) corpo.append(el('div', { class: 'bn-tags' }, ...d.tags.map((t) => el('button', { class: 'bn-tag', text: '#' + t, onclick: () => irPara({ tipo: 'tag', valor: t }) }))));
    if (d.historico.length) corpo.append(historico(d));
    corpo.append(el('div', { class: 'bn-rodape' },
      el('div', { text: `Alterado ${quando(d.alterado)} · criado em ${new Date(d.criado * 1000).toLocaleDateString('pt-BR')}` }),
      d.senhaAlterada ? el('div', { text: `Senha trocada ${quando(d.senhaAlterada)}` }) : null));
    det.append(corpo);
  }

  function linhaCampo(d, c) {
    const valorNo = el('div', { class: 'v' });
    const ops = el('div', { class: 'ops' });
    const linha = el('div', { class: 'bn-f' }, el('div', { class: 'lv' }, el('div', { class: 'l', text: c.rotulo || 'campo' }), valorNo), ops);
    if (c.tipo === 'totp') {
      if (!c.preenchido) return null;
      const cod = el('span', { class: 'cod', text: '··· ···' });
      const NS = 'http://www.w3.org/2000/svg';
      const anel = document.createElementNS(NS, 'svg');
      anel.setAttribute('viewBox', '0 0 20 20'); anel.setAttribute('class', 'bn-anel'); anel.setAttribute('aria-hidden', 'true');
      const C = 2 * Math.PI * 8;
      for (const k of ['fundo', 'frente']) { const ci = document.createElementNS(NS, 'circle'); ci.setAttribute('cx', '10'); ci.setAttribute('cy', '10'); ci.setAttribute('r', '8'); ci.setAttribute('class', k); anel.append(ci); }
      const frente = anel.lastChild; frente.setAttribute('stroke-dasharray', String(C));
      valorNo.append(el('div', { class: 'bn-totp' }, cod, anel));
      let ultimo = '';
      const tique = async () => {
        if (!cod.isConnected) return clearInterval(t); // saiu da tela (outro item, edição, bloqueio)
        try {
          const r = await invoke('bainha_totp', { id: d.id });
          if (r.codigo !== ultimo) { ultimo = r.codigo; cod.textContent = codigoTotp(r.codigo); }
          frente.setAttribute('stroke-dashoffset', String(C * (1 - r.restante / r.periodo)));
          anel.classList.toggle('fim', r.restante <= 5);
          linha.setAttribute('aria-label', `Código ${r.codigo}, ${r.restante} segundos restantes`);
        } catch (e) { clearInterval(t); if (errMsg(e) === 'Cofre bloqueado') bloqueou(); else cod.textContent = 'erro na chave'; }
      };
      const t = setInterval(tique, 1000); timers.push(t); setTimeout(tique, 0); // depois de a linha entrar no DOM
      ops.append(el('button', { class: 'bn-ib', text: 'Copiar', onclick: () => copiar(d.id, 'totp', 'Código') }));
      return linha;
    }
    if (secreto(c.tipo)) {
      if (!c.preenchido) { valorNo.textContent = '—'; valorNo.classList.add('muted'); return linha; }
      const mostrar = el('button', { class: 'bn-ib', text: 'Mostrar' });
      const medidor = c.id === 'senha' ? medidorForca() : null;
      const pinta = () => {
        const v = S.revelados.get(c.id);
        valorNo.className = 'v' + (v == null ? ' mascara' : ' mono');
        valorNo.textContent = v == null ? '••••••••••' : v;
        mostrar.textContent = v == null ? 'Mostrar' : 'Ocultar';
        if (medidor) { medidor.node.style.display = v == null ? 'none' : ''; if (v != null) medidor.atualizar(v); }
      };
      mostrar.onclick = async () => {
        if (S.revelados.has(c.id)) S.revelados.delete(c.id);
        else S.revelados.set(c.id, await call('bainha_revelar', { id: d.id, campo: c.id }).catch(() => null));
        pinta();
      };
      ops.append(mostrar, el('button', { class: 'bn-ib', text: 'Copiar', onclick: () => copiar(d.id, c.id, c.rotulo ? c.rotulo[0].toUpperCase() + c.rotulo.slice(1) : 'Valor') }));
      if (medidor) linha.querySelector('.lv').append(medidor.node);
      pinta();
      return linha;
    }
    if (!c.valor) return null;
    valorNo.textContent = c.tipo === 'mesano' ? mesAno(c.valor) : c.tipo === 'data' ? dataBr(c.valor) : c.valor;
    if (c.tipo === 'url' && urlSegura(c.valor)) ops.append(el('button', { class: 'bn-ib', text: 'Abrir', onclick: () => ctx.navigate?.(urlSegura(c.valor)) }));
    ops.append(el('button', { class: 'bn-ib', text: 'Copiar', onclick: () => copiar(d.id, c.id, c.rotulo ? c.rotulo[0].toUpperCase() + c.rotulo.slice(1) : 'Valor') }));
    return linha;
  }

  function historico(d) {
    const aberto = el('details', null, el('summary', { class: 'bn-card-tit', style: 'cursor:pointer', text: `Senhas anteriores (${d.historico.length})` }));
    const card = el('div', { class: 'bn-card' });
    d.historico.forEach((ts, i) => {
      const v = el('div', { class: 'v mascara', text: '••••••••••' });
      card.append(el('div', { class: 'bn-f' }, el('div', { class: 'lv' }, el('div', { class: 'l', text: `até ${new Date(ts * 1000).toLocaleDateString('pt-BR')}` }), v),
        el('div', { class: 'ops' }, el('button', { class: 'bn-ib', text: 'Mostrar', onclick: async (e) => {
          if (v.classList.contains('mono')) { v.className = 'v mascara'; v.textContent = '••••••••••'; e.target.textContent = 'Mostrar'; return; }
          const s = await call('bainha_revelar_historico', { id: d.id, indice: i }).catch(() => null);
          if (s != null) { v.className = 'v mono'; v.textContent = s; e.target.textContent = 'Ocultar'; }
        } }))));
    });
    aberto.append(card);
    return aberto;
  }

  function medidorForca() {
    const barra = el('i', { style: 'width:0%' });
    const rot = el('span');
    const node = el('div', { class: 'bn-forca', 'aria-live': 'polite' }, el('div', { class: 'bar' }, barra), rot);
    return {
      node,
      atualizar(v) {
        const f = forca(v);
        node.dataset.n = String(f.nivel);
        barra.style.width = v ? `${Math.max(8, Math.min(100, (f.bits / 90) * 100))}%` : '0%';
        rot.textContent = v ? `${f.rotulo} · ~${Math.round(f.bits)} bits (estimativa)` : '';
      },
    };
  }

  // ---------- ações do item ----------

  async function favoritar(d) {
    await call('bainha_item_favorito', { id: d.id, favorito: !d.favorito }).catch(() => null);
    await recarregar(); await selecionar(d.id); pintarLateral();
  }

  async function mudarEstado(d, estado) {
    await call('bainha_item_estado', { id: d.id, estado }).catch(() => null);
    toast(estado === 'excluido' ? 'Movido para Excluídos recentemente (30 dias).' : estado === 'arquivado' ? 'Item arquivado.' : 'Item restaurado.');
    await recarregar();
    S.sel = null; S.det = null;
    pintarLateral(); pintarLista(); pintarDetalhe();
  }

  async function apagarDeVez(d) {
    if (!(await confirmBox(`Apagar “${d.titulo}” para sempre? Não dá para desfazer.`, { ok: 'Apagar de vez' }))) return;
    await call('bainha_item_apagar', { id: d.id }).catch(() => null);
    await recarregar(); S.sel = null; S.det = null; pintarLateral(); pintarLista(); pintarDetalhe();
  }

  async function esvaziarLixeira() {
    if (!(await confirmBox('Apagar para sempre todos os itens excluídos?', { ok: 'Esvaziar' }))) return;
    const n = await call('bainha_esvaziar_lixeira').catch(() => null);
    if (n != null) toast(`${n} ${n === 1 ? 'item apagado' : 'itens apagados'}.`);
    await recarregar(); S.sel = null; S.det = null; pintarLateral(); pintarLista(); pintarDetalhe();
  }

  function menuItem(ancora, d) {
    const outros = S.cofres.filter((c) => c.id !== d.cofre);
    pop(ancora, el('div', { class: 'bn-menu', role: 'menu' },
      ...outros.map((c) => el('button', { role: 'menuitem', onclick: async () => { fecharPops(); await call('bainha_item_mover', { id: d.id, cofre: c.id }).catch(() => null); toast(`Movido para ${c.nome}.`); await recarregar(); await selecionar(d.id); pintarLateral(); } }, ico('cofre'), el('span', { text: `Mover para ${c.nome}` }))),
      outros.length ? el('hr') : null,
      d.estado === 'arquivado'
        ? el('button', { role: 'menuitem', onclick: () => { fecharPops(); mudarEstado(d, 'ativo'); } }, ico('arquivo'), el('span', { text: 'Tirar do arquivo' }))
        : el('button', { role: 'menuitem', onclick: () => { fecharPops(); mudarEstado(d, 'arquivado'); } }, ico('arquivo'), el('span', { text: 'Arquivar' })),
      el('button', { role: 'menuitem', style: 'color:var(--danger-fg)', onclick: async () => { fecharPops(); if (await confirmBox(`Mover “${d.titulo}” para Excluídos recentemente? Fica lá por 30 dias.`, { ok: 'Excluir' })) mudarEstado(d, 'excluido'); } }, ico('lixeira'), el('span', { text: 'Excluir' }))));
  }

  // ====================== novo / editar ======================

  function menuNovo(ancora) {
    pop(ancora, el('div', { class: 'bn-menu', role: 'menu', 'aria-label': 'Novo item' },
      ...CATEGORIAS.map((k) => el('button', { role: 'menuitem', onclick: () => { fecharPops(); novoItem(k.id); } }, ico(k.id), el('span', { text: k.nome })))));
    pops[pops.length - 1]?.querySelector('button')?.focus();
  }

  async function novoItem(categoria) {
    if (S.editando && !(await descartarEdicao())) return;
    const campos = await call('bainha_modelo', { categoria }).catch(() => null);
    if (!campos) return;
    const cofre = S.filtro.tipo === 'cofre' ? S.filtro.valor : S.cofres[0]?.id;
    S.editando = { item: { id: '', cofre, categoria, titulo: '', campos, urls: categoria === 'login' ? [''] : [], notas: '', tags: [], favorito: false }, novo: true, sujo: false, existentes: new Set() };
    S.tela = 'itens';
    grade?.classList.add('detalhe');
    pintarDetalhe();
  }

  function editar(d) {
    S.editando = {
      item: { id: d.id, cofre: d.cofre, categoria: d.categoria, titulo: d.titulo, campos: d.campos.map((c) => ({ id: c.id, rotulo: c.rotulo, tipo: c.tipo, valor: secreto(c.tipo) ? '' : c.valor, secao: c.secao })), urls: [...d.urls], notas: d.notas, tags: [...d.tags], favorito: d.favorito },
      novo: false, sujo: false, existentes: new Set(d.campos.filter((c) => secreto(c.tipo) && c.preenchido).map((c) => c.id)),
    };
    pintarDetalhe();
  }

  function formulario() {
    const E = S.editando;
    const it = E.item;
    const sujar = () => { E.sujo = true; };
    const titulo = el('input', { class: 'bn-titulo-in', placeholder: 'Título', value: it.titulo, 'aria-label': 'Título', oninput: (e) => { it.titulo = e.target.value; sujar(); } });
    const cofreSel = el('select', { 'aria-label': 'Cofre', onchange: (e) => { it.cofre = e.target.value; sujar(); } }, ...S.cofres.map((c) => el('option', { value: c.id, text: c.nome, selected: c.id === it.cofre })));
    const camposCard = el('div', { class: 'bn-card bn-form' });
    const pintaCampos = () => {
      clear(camposCard);
      it.campos.forEach((c, idx) => camposCard.append(linhaEdicao(c, idx)));
      const tipos = el('select', { 'aria-label': 'Tipo do novo campo' }, ...TIPOS_CAMPO.map((t) => el('option', { value: t.id, text: t.nome })));
      camposCard.append(el('div', { class: 'bn-add' },
        el('span', { class: 'muted', style: 'align-self:center', text: 'Adicionar campo:' }), tipos,
        el('button', { class: 'bn-ib', text: '+ Adicionar', onclick: () => {
          const tipo = tipos.value;
          it.campos.push({ id: novoIdCampo(it.campos), rotulo: tipo === 'totp' ? 'senha de uso único' : TIPOS_CAMPO.find((t) => t.id === tipo).nome.toLowerCase(), tipo, valor: '', secao: '' });
          sujar(); pintaCampos(); camposCard.querySelectorAll('.bn-f')[it.campos.length - 1]?.querySelector('.lv input:not(.rot), .lv select')?.focus();
        } }),
        it.campos.some((c) => c.tipo === 'totp') ? null : el('button', { class: 'bn-ib', text: '+ Senha de uso único', onclick: () => {
          it.campos.push({ id: 'otp', rotulo: 'senha de uso único', tipo: 'totp', valor: '', secao: '' }); sujar(); pintaCampos();
        } })));
    };

    const linhaEdicao = (c, idx) => {
      const tipoIn = { email: 'email', url: 'url', telefone: 'tel', data: 'date', mesano: 'month', oculto: 'password' }[c.tipo] || 'text';
      const tinha = !E.novo && E.existentes.has(c.id);
      const valor = el('input', {
        type: tipoIn, value: c.valor, 'aria-label': c.rotulo || 'valor', autocomplete: 'off', spellcheck: secreto(c.tipo) ? 'false' : null,
        inputmode: c.tipo === 'numero' ? 'numeric' : null,
        placeholder: c.tipo === 'totp' ? (tinha ? 'Chave configurada (vazio = manter)' : 'Chave Base32 ou endereço otpauth://…') : secreto(c.tipo) && tinha ? '•••••••• (vazio = manter)' : '',
        oninput: (e) => { c.valor = e.target.value; sujar(); medidor?.atualizar(c.valor); },
      });
      if (c.tipo === 'totp') valor.classList.add('mono');
      const medidor = c.id === 'senha' ? medidorForca() : null;
      medidor?.atualizar(c.valor);
      const rot = el('input', { class: 'rot', value: c.rotulo, 'aria-label': 'Rótulo do campo', oninput: (e) => { c.rotulo = e.target.value; sujar(); } });
      const extras = [];
      if (c.tipo === 'oculto') {
        extras.push(el('button', { class: 'bn-ib', text: 'Ver', 'aria-label': 'Mostrar ou ocultar', onclick: (e) => { valor.type = valor.type === 'password' ? 'text' : 'password'; e.target.textContent = valor.type === 'password' ? 'Ver' : 'Ocultar'; } }));
        if (tinha) extras.push(el('button', { class: 'bn-ib', text: 'Atual', title: 'Carregar o valor atual para editar', onclick: async () => { const v = await call('bainha_revelar', { id: it.id, campo: c.id }).catch(() => null); if (v != null) { c.valor = v; valor.value = v; medidor?.atualizar(v); } } }));
        extras.push(el('button', { class: 'bn-ib', text: 'Gerar', onclick: (e) => abrirGerador(e.currentTarget, (v) => { c.valor = v; valor.value = v; valor.type = 'text'; sujar(); medidor?.atualizar(v); }) }));
      }
      return el('div', { class: 'bn-f' },
        el('div', { class: 'lv' }, rot, valor, medidor?.node),
        el('div', { class: 'row', style: 'gap:2px' }, ...extras,
          el('button', { class: 'bn-ib', 'aria-label': `Remover ${c.rotulo || 'campo'}`, title: 'Remover campo', text: '×', onclick: () => { it.campos.splice(idx, 1); sujar(); pintaCampos(); } })));
    };
    pintaCampos();

    const urlsCard = el('div', { class: 'bn-card bn-form' });
    const pintaUrls = () => {
      clear(urlsCard);
      it.urls.forEach((u, i) => urlsCard.append(el('div', { class: 'bn-f' },
        el('div', { class: 'lv' }, el('div', { class: 'l', text: 'site' }), el('input', { type: 'url', value: u, placeholder: 'https://…', 'aria-label': 'Endereço do site', oninput: (e) => { it.urls[i] = e.target.value; sujar(); } })),
        el('button', { class: 'bn-ib', 'aria-label': 'Remover site', text: '×', onclick: () => { it.urls.splice(i, 1); sujar(); pintaUrls(); } }))));
      urlsCard.append(el('div', { class: 'bn-add' }, el('button', { class: 'bn-ib', text: '+ Adicionar site', onclick: () => { it.urls.push(''); pintaUrls(); urlsCard.querySelectorAll('input')[it.urls.length - 1]?.focus(); } })));
    };
    pintaUrls();

    const notas = el('textarea', { placeholder: 'Notas', 'aria-label': 'Notas', oninput: (e) => { it.notas = e.target.value; sujar(); } });
    notas.value = it.notas;
    const tags = el('input', { value: it.tags.join(', '), placeholder: 'etiquetas separadas por vírgula (ex.: trabalho, bancos/pj)', 'aria-label': 'Etiquetas', style: 'width:100%', oninput: (e) => { it.tags = lerTags(e.target.value); sujar(); } });

    const salvar = async () => {
      if (!it.titulo.trim()) { titulo.focus(); return toast('Dê um título ao item.', true); }
      const id = await call('bainha_item_salvar', { item: { ...it, urls: it.urls.filter((u) => u.trim()) } }).catch(() => null);
      if (!id) return;
      S.editando = null;
      toast(E.novo ? 'Item criado.' : 'Alterações salvas.');
      await recarregar();
      S.sel = null;
      await selecionar(id);
      pintarLateral();
    };
    const cancelar = async () => { if (await descartarEdicao()) { S.editando = null; if (E.novo) grade?.classList.remove('detalhe'); pintarDetalhe(); } };
    const botaoSalvar = el('button', { type: 'submit', class: 'btn primary', text: E.novo ? 'Criar' : 'Salvar' });
    // botões sem type dentro do form seriam "submit": só o botão Salvar/Criar envia
    const form = el('form', { class: 'bn-det-in', 'aria-label': E.novo ? 'Novo item' : 'Editar item', onsubmit: (e) => { e.preventDefault(); if (!e.submitter || e.submitter === botaoSalvar) salvar(); } },
      el('div', { class: 'bn-det-head' }, avatar({ categoria: it.categoria, titulo: it.titulo }, true),
        el('div', { class: 'grow col', style: 'gap:6px;min-width:0' }, titulo,
          el('div', { class: 'row muted', style: 'font-size:12px' }, el('span', { text: nomeCategoria(it.categoria) }), el('span', { text: 'em' }), cofreSel))),
      camposCard,
      ['login', 'api'].includes(it.categoria) || it.urls.length ? el('div', null, el('div', { class: 'bn-card-tit', text: 'Sites' }), urlsCard) : null,
      el('div', null, el('div', { class: 'bn-card-tit', text: 'Notas' }), el('div', { class: 'bn-card bn-form' }, notas)),
      tags,
      el('div', { class: 'row', style: 'justify-content:flex-end' },
        el('button', { type: 'button', class: 'btn', text: 'Cancelar', onclick: cancelar }),
        botaoSalvar));
    form.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !pops.length) { e.preventDefault(); cancelar(); }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); salvar(); }
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); // Enter não envia sem querer
    });
    setTimeout(() => (E.novo ? titulo : null)?.focus(), 0);
    return form;
  }

  // ====================== gerador ======================

  const cfgGerador = { modo: 'aleatoria', tamanho: 20, digitos: true, simbolos: true, palavras: 6, separador: '-', maiusculas: true, pin: 6 };

  function abrirGerador(ancora, usar) {
    const saida = el('div', { class: 'saida', 'aria-live': 'polite' });
    const info = el('div', { class: 'muted', style: 'font-size:12px' });
    let atual = '';
    const gera = async () => {
      const c = cfgGerador;
      const pedido = c.modo === 'pin' ? { modo: 'pin', tamanho: c.pin } : c.modo === 'memoravel' ? { modo: 'memoravel', palavras: c.palavras, separador: c.separador, maiusculas: c.maiusculas } : { modo: 'aleatoria', tamanho: c.tamanho, digitos: c.digitos, simbolos: c.simbolos };
      const r = await call('bainha_gerar', { pedido }).catch(() => null);
      if (!r) return;
      atual = r.valor;
      clear(saida);
      for (const ch of Array.from(r.valor)) saida.append(/[0-9]/.test(ch) ? el('span', { class: 'd', text: ch }) : /[A-Za-z]/.test(ch) ? ch : el('span', { class: 's', text: ch }));
      info.textContent = `${ROTULOS_FORCA[nivelPorBits(r.bits)]} · ${r.bits} bits de entropia (valor exato do gerador)`;
    };
    const opcoes = el('div', { class: 'col' });
    const seg = el('div', { class: 'seg', role: 'tablist' });
    const pintaOpcoes = () => {
      const c = cfgGerador;
      clear(seg).append(...[['aleatoria', 'Aleatória'], ['memoravel', 'Memorável'], ['pin', 'PIN']].map(([m, t]) =>
        el('button', { role: 'tab', 'aria-selected': c.modo === m ? 'true' : 'false', class: c.modo === m ? 'on' : '', text: t, onclick: () => { c.modo = m; pintaOpcoes(); gera(); } })));
      const deslizante = (rot, chave, min, max) => {
        const n = el('span', { style: 'width:28px;text-align:right', text: String(c[chave]) });
        return el('label', { class: 'row' }, el('span', { style: 'width:80px', text: rot }),
          el('input', { type: 'range', min: String(min), max: String(max), value: String(c[chave]), 'aria-label': rot, oninput: (e) => { c[chave] = Number(e.target.value); n.textContent = e.target.value; gera(); } }), n);
      };
      const chk = (rot, chave) => el('label', { class: 'switch' }, el('input', { type: 'checkbox', checked: c[chave], onchange: (e) => { c[chave] = e.target.checked; gera(); } }), el('span', { text: rot }));
      clear(opcoes).append(...(c.modo === 'aleatoria' ? [deslizante('Tamanho', 'tamanho', 8, 64), el('div', { class: 'row', style: 'gap:14px' }, chk('Números', 'digitos'), chk('Símbolos', 'simbolos'))]
        : c.modo === 'memoravel' ? [deslizante('Palavras', 'palavras', 3, 12),
          el('label', { class: 'row' }, el('span', { style: 'width:80px', text: 'Separador' }),
            el('select', { onchange: (e) => { c.separador = e.target.value; gera(); } }, ...[['-', 'hífen'], ['.', 'ponto'], [' ', 'espaço'], ['_', 'sublinhado'], ['digitos', 'números']].map(([v, t]) => el('option', { value: v, text: t, selected: c.separador === v })))),
          chk('Iniciais maiúsculas', 'maiusculas')]
          : [deslizante('Dígitos', 'pin', 4, 12)]));
    };
    pintaOpcoes();
    const caixa = el('div', { class: 'bn-gen', role: 'dialog', 'aria-label': 'Gerador de senhas' },
      el('strong', { text: 'Gerador de senhas' }), seg, saida, info, opcoes,
      el('div', { class: 'row', style: 'justify-content:flex-end' },
        el('button', { class: 'btn', text: 'Gerar outra', onclick: gera }),
        el('button', { class: 'btn' + (usar ? '' : ' primary'), text: 'Copiar', onclick: () => call('bainha_copiar_texto', { texto: atual }).then((s) => toast(`Senha copiada. Limpeza em ${s} s.`)).catch(() => {}) }),
        usar ? el('button', { class: 'btn primary', text: 'Usar', onclick: () => { usar(atual); fecharPops(); } }) : null));
    pop(ancora, caixa, true);
    gera();
  }

  // ====================== Sentinela ======================

  async function abrirSentinela() {
    if (S.editando && !(await descartarEdicao())) return;
    S.editando = null; S.tela = 'sentinela'; S.lateralAberta = false;
    S.relatorio = await call('bainha_sentinela').catch(() => S.relatorio);
    ctx.win?.setTitle?.('Sentinela');
    pintarLateral(); pintarLista(); pintarDetalhe();
  }

  function telaSentinela() {
    const r = S.relatorio || { analisadas: 0, fortes: 0, fracas: [], reutilizadas: [], inseguras: [], antigas: [], cartoes: [] };
    const reut = r.reutilizadas.reduce((s, g) => s + g.length, 0);
    const blocos = [];
    const secao = (id, titulo, explica, achados) => {
      if (!achados.length) return;
      blocos.push(el('div', { id: 'bn-s-' + id }, el('div', { class: 'bn-card-tit', text: `${titulo} (${achados.length})` }), el('div', { class: 'muted', style: 'font-size:12px;padding:0 4px 6px', text: explica }),
        el('div', { class: 'bn-card' }, ...achados.map((a) => el('button', { class: 'bn-achado', onclick: () => { S.filtro = { tipo: 'todos' }; S.busca = ''; pintarLateral(); pintarLista(); selecionar(a.item); } },
          el('div', { class: 'grow' }, el('div', { text: a.titulo }), el('div', { class: 'm', text: a.motivo })), el('span', { class: 'muted', text: 'Abrir ›' }))))));
    };
    secao('fracas', 'Senhas fracas', 'Fáceis de adivinhar. Troque por uma senha gerada.', r.fracas);
    r.reutilizadas.forEach((g, i) => secao('reut' + i, `Senha reutilizada ${r.reutilizadas.length > 1 ? `· grupo ${i + 1}` : ''}`, 'Se um destes sites vazar, os outros ficam expostos. Use uma senha diferente em cada um.', g));
    secao('inseguras', 'Sites sem HTTPS', 'A conexão com estes endereços não é cifrada.', r.inseguras);
    secao('antigas', 'Senhas antigas', 'Sem troca há mais de um ano.', r.antigas);
    secao('cartoes', 'Cartões', 'Vencidos ou vencendo nos próximos dois meses.', r.cartoes);
    const card = (num, rot, alvo, ruim = true) => el('button', { class: 'card', onclick: () => document.getElementById('bn-s-' + alvo)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) },
      el('span', { class: 'num' + (num && ruim ? ' ruim' : ''), text: String(num) }), el('span', { class: 'muted', text: rot }));

    const vaz = el('div', { class: 'bn-card', style: 'padding:14px' });
    const pintaVaz = () => {
      clear(vaz);
      vaz.append(el('div', { style: 'font-weight:600', text: 'Senhas vazadas' }),
        el('div', { class: 'muted', style: 'font-size:12px;margin:4px 0 10px;line-height:1.5', text: 'Compara suas senhas com a base pública do Have I Been Pwned usando k-anonimato: só os 5 primeiros caracteres do hash SHA-1 de cada senha saem deste computador — nunca a senha nem o hash inteiro. Só roda quando você clica.' }));
      if (S.vazamentos) {
        vaz.append(S.vazamentos.length
          ? el('div', { class: 'bn-card' }, ...S.vazamentos.map((v) => el('button', { class: 'bn-achado', onclick: () => selecionar(v.item) },
            el('div', { class: 'grow' }, el('div', { text: v.titulo }), el('div', { class: 'm', style: 'color:var(--danger-fg)', text: `Apareceu em vazamentos ${v.vezes.toLocaleString('pt-BR')} ${v.vezes === 1 ? 'vez' : 'vezes'}` })), el('span', { class: 'muted', text: 'Abrir ›' }))))
          : el('div', { class: 'okbox', text: 'Nenhuma das suas senhas aparece na base de vazamentos.' }));
      }
      vaz.append(el('div', { style: 'margin-top:10px' }, el('button', { class: 'btn', text: S.vazamentos ? 'Verificar de novo' : 'Verificar vazamentos agora', onclick: async (e) => {
        if (!(await confirmBox('Consultar o Have I Been Pwned agora? Serão enviados só prefixos de 5 caracteres dos hashes (k-anonimato).', { ok: 'Verificar', danger: false }))) return;
        e.target.disabled = true; e.target.textContent = 'Verificando…';
        S.vazamentos = await call('bainha_vazamentos').catch(() => S.vazamentos);
        pintaVaz();
      } })));
    };
    pintaVaz();

    return el('div', { class: 'bn-sent' },
      el('div', { class: 'bn-det-head' }, el('button', { class: 'bn-ib bn-menu-lateral', 'aria-label': 'Mostrar barra lateral', onclick: () => { S.lateralAberta = !S.lateralAberta; pintarLateral(); } }, ico('menu')),
        el('div', { class: 'bn-av g', 'data-cat': 'login' }, ico('sentinela')),
        el('div', null, el('h1', { text: 'Sentinela' }), el('div', { class: 'meta', text: r.analisadas ? `${r.fortes} de ${r.analisadas} senhas estão boas ou melhores. Análise local, sem rede.` : 'Ainda não há senhas para analisar.' }))),
      el('div', { class: 'bn-placar' },
        card(r.fracas.length, 'fracas', 'fracas'), card(reut, 'reutilizadas', 'reut0'), card(r.inseguras.length, 'sem HTTPS', 'inseguras'),
        card(r.antigas.length, 'antigas', 'antigas'), card(r.cartoes.length, 'cartões', 'cartoes')),
      totalAchados(r) ? null : el('div', { class: 'okbox', text: 'Tudo em ordem por aqui.' }),
      ...blocos, vaz);
  }

  // ====================== cofres, ajustes, importação ======================

  async function editarCofre(cofre) {
    const nome = el('input', { value: cofre?.nome || '', placeholder: 'Nome do cofre (ex.: Trabalho)', 'aria-label': 'Nome do cofre' });
    const desc = el('input', { value: cofre?.descricao || '', placeholder: 'Descrição (opcional)', 'aria-label': 'Descrição' });
    const r = await dialogo(cofre ? 'Editar cofre' : 'Novo cofre', [nome, desc], cofre ? 'Salvar' : 'Criar', () => nome.value.trim() ? true : (toast('Dê um nome ao cofre.', true), false));
    if (!r) return;
    const id = await call('bainha_cofre_salvar', { cofre: { id: cofre?.id || '', nome: nome.value, descricao: desc.value } }).catch(() => null);
    if (!id) return;
    await recarregar();
    irPara({ tipo: 'cofre', valor: id });
  }

  async function abrirAjustes() {
    S.prefs = await call('bainha_prefs').catch(() => S.prefs);
    const sel = (opcoes, atual, onch) => el('select', { onchange: (e) => onch(Number(e.target.value)) }, ...opcoes.map(([v, t]) => el('option', { value: String(v), text: t, selected: v === atual })));
    const salvarPrefs = async () => { await call('bainha_prefs_salvar', { prefs: S.prefs }).catch(() => null); toast('Ajuste salvo.'); };
    const cofreImp = el('select', { 'aria-label': 'Cofre de destino' }, ...S.cofres.map((c) => el('option', { value: c.id, text: c.nome })));
    const arquivo = el('input', { type: 'file', accept: '.csv,text/csv', 'aria-label': 'Arquivo CSV' });
    const corpo = [
      el('div', { class: 'kv' },
        el('span', { text: 'Bloquear após' }), sel([[1, '1 minuto'], [5, '5 minutos'], [10, '10 minutos'], [30, '30 minutos'], [60, '1 hora'], [240, '4 horas']], S.prefs.bloqueioMin, (v) => { S.prefs.bloqueioMin = v; salvarPrefs(); }),
        el('span', { text: 'Limpar área de transferência' }), sel([[10, 'após 10 s'], [30, 'após 30 s'], [60, 'após 1 min'], [90, 'após 90 s']], S.prefs.areaSeg, (v) => { S.prefs.areaSeg = v; salvarPrefs(); })),
      el('hr', { style: 'border:0;border-top:1px solid var(--bd)' }),
      el('strong', { text: 'Cofres' }),
      el('div', { class: 'col', style: 'gap:4px' }, ...S.cofres.map((c) => el('div', { class: 'row' },
        el('span', { class: 'grow', text: `${c.nome} · ${c.itens} ${c.itens === 1 ? 'item' : 'itens'}` }),
        el('button', { class: 'bn-ib', text: 'Renomear', onclick: () => { fecharDialogo(); editarCofre(c); } }),
        S.cofres.length > 1 ? el('button', { class: 'bn-ib', text: 'Excluir', onclick: async () => {
          if (!(await confirmBox(`Excluir o cofre “${c.nome}”? Ele precisa estar vazio.`, { ok: 'Excluir cofre' }))) return;
          const ok = await call('bainha_cofre_excluir', { id: c.id }).then(() => true).catch(() => false);
          if (!ok) return;
          toast('Cofre excluído.'); fecharDialogo(); await recarregar(); irPara({ tipo: 'todos' });
        } }) : null))),
      el('hr', { style: 'border:0;border-top:1px solid var(--bd)' }),
      el('strong', { text: 'Segurança' }),
      el('div', { class: 'row', style: 'flex-wrap:wrap' },
        el('button', { class: 'btn', text: 'Trocar senha mestra', onclick: () => { fecharDialogo(); trocarMestra(); } }),
        el('button', { class: 'btn', text: 'Kit de Emergência', onclick: () => { fecharDialogo(); verKit(); } })),
      el('hr', { style: 'border:0;border-top:1px solid var(--bd)' }),
      el('strong', { text: 'Importar' }),
      S.status.cofreAntigo ? el('div', { class: 'row', style: 'flex-wrap:wrap' },
        el('span', { class: 'muted grow', style: 'font-size:12px', text: 'O Cofre antigo do Excalibur ainda não foi trazido.' }),
        el('button', { class: 'btn', text: 'Trazer o Cofre antigo…', onclick: () => { fecharDialogo(); migrarCofre(); } })) : null,
      el('div', { class: 'muted', style: 'font-size:12px', text: 'CSV exportado do 1Password, Bitwarden, Chrome/Edge/Brave ou Firefox. Depois de importar, apague o CSV: ele tem senhas em texto claro.' }),
      el('div', { class: 'row', style: 'flex-wrap:wrap' }, arquivo, cofreImp, el('button', { class: 'btn', text: 'Importar', onclick: async () => {
        const f = arquivo.files?.[0];
        if (!f) return toast('Escolha um arquivo CSV.', true);
        if (f.size > 20 * 1024 * 1024) return toast('Arquivo grande demais (máx. 20 MB).', true);
        const r = await call('bainha_importar', { texto: await f.text(), cofre: cofreImp.value }).catch(() => null);
        arquivo.value = '';
        if (!r) return;
        toast(`${r.importados} ${r.importados === 1 ? 'item importado' : 'itens importados'}${r.ignorados ? `, ${r.ignorados} linha(s) vazia(s) ignorada(s)` : ''}.`);
        fecharDialogo(); await recarregar(); irPara({ tipo: 'cofre', valor: cofreImp.value });
      } })),
      el('hr', { style: 'border:0;border-top:1px solid var(--bd)' }),
      el('strong', { text: 'Exportar e backup' }),
      el('div', { class: 'row', style: 'flex-wrap:wrap' },
        el('button', { class: 'btn', text: 'Backup cifrado…', title: 'Cópia do arquivo cifrado — só abre com senha mestra + Secret Key', onclick: backup }),
        el('button', { class: 'btn danger', text: 'Exportar CSV (texto claro)…', onclick: exportarCsv })),
      el('div', { class: 'muted', style: 'font-size:11px', text: 'O CSV sai no formato do 1Password e leva logins, senhas e notas. Cartões, identidades e outros tipos só vão no backup cifrado.' }),
    ];
    await dialogo('Ajustes', corpo, 'Fechar', null, true);
  }

  async function pedirMestra(titulo, texto, ok) {
    const m = el('input', { type: 'password', placeholder: 'Senha mestra', 'aria-label': 'Senha mestra', autocomplete: 'current-password' });
    const r = await dialogo(titulo, [el('div', { class: 'muted', text: texto }), m], ok);
    return r ? normalizarMestra(m.value) : null;
  }

  async function verKit() {
    const m = await pedirMestra('Kit de Emergência', 'Confirme a senha mestra para ver a Secret Key.', 'Mostrar');
    if (m == null) return;
    const chave = await call('bainha_kit', { mestra: m }).catch(() => null);
    if (chave) telaKit(chave, false);
  }

  async function trocarMestra() {
    const atual = el('input', { type: 'password', placeholder: 'Senha mestra atual', 'aria-label': 'Senha mestra atual' });
    const nova = el('input', { type: 'password', placeholder: 'Nova senha mestra (mín. 10)', 'aria-label': 'Nova senha mestra' });
    const conf = el('input', { type: 'password', placeholder: 'Repita a nova senha', 'aria-label': 'Repita a nova senha' });
    const med = medidorForca();
    nova.addEventListener('input', () => med.atualizar(nova.value));
    const ok = await dialogo('Trocar senha mestra', [atual, nova, med.node, conf, el('div', { class: 'muted', style: 'font-size:12px', text: 'A Secret Key continua a mesma. Backups antigos continuam abrindo com a senha antiga.' })], 'Trocar', () => {
      if (nova.value.length < 10) return toast('A nova senha precisa de pelo menos 10 caracteres.', true), false;
      if (nova.value !== conf.value) return toast('As senhas novas não conferem.', true), false;
      return true;
    });
    if (!ok) return;
    const r = await call('bainha_trocar_senha', { atual: normalizarMestra(atual.value), nova: normalizarMestra(nova.value) }).then(() => true).catch(() => false);
    if (r) toast('Senha mestra trocada.');
  }

  async function backup() {
    const p = await pickSave(`Cofre-backup-${new Date().toISOString().slice(0, 10)}.enc`, [{ name: 'Backup do Cofre', extensions: ['enc'] }]).catch(() => null);
    if (!p) return;
    await call('bainha_backup', { caminho: p }).then(() => toast('Backup cifrado salvo.')).catch(() => {});
  }

  async function exportarCsv() {
    if (!(await confirmBox('O CSV terá suas senhas em texto claro. Qualquer pessoa ou programa com acesso ao arquivo poderá lê-las. Continuar?', { ok: 'Entendi, continuar' }))) return;
    const m = await pedirMestra('Exportar CSV', 'Confirme a senha mestra para exportar.', 'Escolher destino…');
    if (m == null) return;
    const p = await pickSave('Cofre-export.csv', [{ name: 'CSV', extensions: ['csv'] }]).catch(() => null);
    if (!p) return;
    const n = await call('bainha_exportar_csv', { caminho: p, mestra: m }).catch(() => null);
    if (n != null) toast(`${n} ${n === 1 ? 'item exportado' : 'itens exportados'}. Apague o arquivo quando não precisar mais.`);
  }

  // ====================== popovers e diálogos ======================

  const pops = [];
  function pop(ancora, conteudo, dialogoGrande = false) {
    fecharPops();
    const veu = el('div', { class: 'bn-veu limpo', onmousedown: (e) => { if (e.target === veu) fecharPops(); } });
    const caixa = el('div', { class: 'bn-pop' }, conteudo);
    veu.append(caixa);
    document.body.append(veu);
    overlayHooks.push();
    const r = ancora.getBoundingClientRect();
    const w = caixa.offsetWidth, h = caixa.offsetHeight;
    caixa.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left))}px`;
    caixa.style.top = `${r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6}px`;
    veu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); fecharPops(); ancora.focus?.(); } });
    pops.push(veu);
    if (dialogoGrande) caixa.querySelector('button, input, select')?.focus();
    return caixa;
  }
  function fecharPops() { while (pops.length) { pops.pop().remove(); overlayHooks.pop(); } }

  let fecharDialogo = () => {};
  /** Diálogo modal com conteúdo livre. Resolve true (ok) ou false. `validar` pode impedir o fechamento. */
  function dialogo(titulo, nos, ok = 'OK', validar = null, soFechar = false) {
    return new Promise((resolve) => {
      const fim = (v) => { veu.remove(); overlayHooks.pop(); fecharDialogo = () => {}; resolve(v); };
      const confirmar = () => { if (!validar || validar()) fim(true); };
      const veu = el('div', { class: 'bn-veu', onmousedown: (e) => { if (e.target === veu) fim(false); } },
        el('div', { class: 'bn-dialogo', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo },
          el('h2', { text: titulo }), ...nos,
          el('div', { class: 'acoes' }, soFechar ? null : el('button', { class: 'btn', text: 'Cancelar', onclick: () => fim(false) }),
            el('button', { class: 'btn primary', text: ok, onclick: () => (soFechar ? fim(true) : confirmar()) }))));
      veu.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); fim(false); }
        if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'file' && !soFechar) { e.preventDefault(); confirmar(); }
      });
      fecharDialogo = () => fim(false);
      overlayHooks.push();
      document.body.append(veu);
      veu.querySelector('input:not([type=file]), select, button')?.focus();
    });
  }

  // ====================== atalhos e bloqueio automático ======================

  const teclas = (e) => {
    if (!S?.status.aberta || !raiz.isConnected || pops.length || document.querySelector('.bn-veu')) return;
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key.toLowerCase();
    if (mod && k === 'f') { e.preventDefault(); if (S.tela !== 'itens') irPara(S.filtro); setTimeout(() => buscaIn?.focus(), 0); }
    else if (mod && k === 'n' && !S.editando) { e.preventDefault(); novoItem('login'); }
    else if (mod && k === 'e' && S.det && !S.editando && S.det.estado !== 'excluido') { e.preventDefault(); editar(S.det); }
    else if (mod && e.shiftKey && k === 'l') { e.preventDefault(); invoke('bainha_bloquear').then(bloqueou); }
    else if (!mod && (k === 'arrowdown' || k === 'arrowup') && document.activeElement?.closest?.('.bn-rows')) { e.preventDefault(); moverSelecao(k === 'arrowdown' ? 1 : -1); }
  };
  raiz.addEventListener('keydown', teclas);
  desligar.push(() => raiz.removeEventListener('keydown', teclas));

  // reflete o bloqueio automático do backend (sem polling de dados: só o status)
  timers.push(setInterval(async () => {
    if (!S.status.aberta) return;
    const st = await invoke('bainha_status').catch(() => null);
    if (st && !st.aberta) bloqueou();
  }, 15000));

  S.prefs = await invoke('bainha_prefs').catch(() => S.prefs);
  await abrir();
}

export function unmount() {
  for (const t of timers) clearInterval(t);
  for (const f of desligar) f();
  timers = []; desligar = [];
  document.querySelectorAll('.bn-veu, .bn-kit-print').forEach((n) => n.remove());
  S = null;
}
