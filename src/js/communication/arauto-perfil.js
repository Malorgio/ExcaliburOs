// Perfil, cartão da pessoa e edição do servidor no Arauto (decisões #257 e #260). O perfil é a conta do Excalibur: mudar
// nome ou avatar aqui muda a conta. E-mail e telefone só aparecem para a equipe com a chave ligada, uma por servidor.
import { invoke } from '../api.js';
import { el, clear, toast, errMsg } from '../util.js';
import { avatarPessoa, escolherAvatar, nomeAvatar } from '../desktop/avatar.js';
import { contaAtiva, recarregarContas, setAccount } from '../desktop/lock.js';
import { dialogo, campo } from './arauto-dialogo.js';
import { iniciais } from './arauto-core.js';

const NEUTRA = 180;
/** Cores do servidor: nome para quem não vê a cor, matiz para o resto. 180 é "sem cor". */
export const CORES = [['Neutra', NEUTRA], ['Azul', 215], ['Violeta', 265], ['Rosa', 325], ['Vermelho', 0], ['Laranja', 25], ['Verde', 145]];
/** Atributos do quadrado do servidor: cor só quando alguém escolheu uma. */
export const corServidor = (s) => (s.color != null && s.color !== NEUTRA ? { 'data-cor': '', style: `--av-cor:${s.color}` } : {});

/** Nome, cargo, status e contatos: o mesmo bloco no cartão de alguém e na prévia do meu. */
function rosto(p, online) {
  return el('div', { class: 'ar-rosto' }, avatarPessoa(p, { classe: 'lg' + (online ? ' ar-on' : '') }),
    el('div', { class: 'col' }, el('strong', { text: p.name || 'Você' }),
      p.role ? el('span', { text: p.role }) : null,
      p.status ? el('span', { class: 'muted', text: p.status }) : null,
      online != null && !p.status ? el('span', { class: 'muted', text: online ? 'Online agora' : 'Fora da rede agora' }) : null));
}
const contatos = (p) => [p.email && ['E-mail', p.email], p.phone && ['Telefone', p.phone]].filter(Boolean);
const linhasContato = (p) => contatos(p).map(([k, v]) => el('div', { class: 'ar-contato' }, el('span', { class: 'muted', text: k }), el('span', { class: 'v', text: v })));

// ---------------------------------------------------------------- cartão da pessoa

let fecharAberto = null;
/** Cartão ao clicar num avatar. `acoes`: online, mensagem(), perfil(), escrever(email). */
export function abrirCartao(ancora, p, acoes) {
  fecharAberto?.();
  const fechar = (devolver = true) => {
    if (!no.isConnected) return;
    no.remove(); removeEventListener('pointerdown', fora, true); removeEventListener('resize', fechar); fecharAberto = null;
    if (devolver && ancora.isConnected) ancora.focus?.();
  };
  const fora = (e) => { if (!no.contains(e.target)) fechar(false); };
  const salvar = el('button', { class: 'btn', text: 'Salvar na agenda', onclick: async () => {
    salvar.disabled = true;
    try {
      const tem = (await invoke('people_list')).find((x) => (p.email && x.email === p.email) || (p.phone && x.phone === p.phone));
      if (tem) { toast(`${tem.name} já está na agenda.`); fechar(); return; }
      await invoke('person_save', { person: { id: 0, name: p.name, email: p.email || '', phone: p.phone || '', npub: '', notes: p.role || '' } });
      toast(`${p.name} foi para a agenda.`); fechar();
    } catch (e) { salvar.disabled = false; toast(errMsg(e), true); }
  } });
  const no = el('div', { class: 'ar-cartao', role: 'dialog', 'aria-label': `Perfil de ${p.name}` },
    rosto(p, p.me ? null : !!acoes.online), ...linhasContato(p),
    p.me
      ? el('div', { class: 'row' }, el('button', { class: 'btn primary', text: 'Editar perfil', onclick: () => { fechar(false); acoes.perfil(); } }))
      : el('div', { class: 'row' }, el('button', { class: 'btn primary', text: 'Mensagem', onclick: () => { fechar(false); acoes.mensagem(); } }),
        p.email ? el('button', { class: 'btn', text: 'E-mail', title: 'Escrever no Courier', onclick: () => { fechar(false); acoes.escrever(p.email); } }) : null,
        contatos(p).length ? salvar : null));
  no.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(); } });
  document.body.append(no);
  const r = ancora.getBoundingClientRect(), b = no.getBoundingClientRect();
  no.style.left = `${Math.max(8, Math.min(r.right + 8, innerWidth - b.width - 8))}px`;
  no.style.top = `${Math.max(8, Math.min(r.top, innerHeight - b.height - 8))}px`;
  setTimeout(() => addEventListener('pointerdown', fora, true), 0);
  addEventListener('resize', fechar);
  fecharAberto = () => fechar(false);
  no.querySelector('button')?.focus();
}
export const fecharCartao = () => fecharAberto?.();

// ---------------------------------------------------------------- meu perfil

const vistos = new Map(); // servidor → já viu a faixa? (lido uma vez por sessão; o resto da tela redesenha muito)
/** Na primeira vez num servidor com mais gente: como a equipe vê você, com o caminho para mudar. */
export function faixaPerfil(servidor, eu, abrir) {
  if (!servidor.shared || !eu || vistos.get(servidor.id)) return null;
  const no = el('div', { class: 'ar-faixa', hidden: true });
  const dispensar = () => { vistos.set(servidor.id, true); no.remove(); invoke('ar_profile_save', { server: servidor.id, change: { seen: true } }).catch(() => {}); };
  const mostrar = () => {
    no.append(avatarPessoa(eu, { classe: 'sm' }), el('span', { class: 'grow' }, 'A equipe vê você como ', el('strong', { text: eu.name || 'Você' }), '. E-mail e telefone não aparecem.'),
      el('button', { class: 'btn', text: 'Editar perfil', onclick: () => { dispensar(); abrir(); } }), el('button', { class: 'btn', text: 'Está bom assim', onclick: dispensar }));
    no.hidden = false;
  };
  if (vistos.has(servidor.id)) mostrar();
  else invoke('ar_profile', { server: servidor.id }).then((p) => { vistos.set(servidor.id, p.seen); if (p.seen) no.remove(); else mostrar(); }).catch(() => no.remove());
  return no;
}

/** Diálogo "Meu perfil": nome e avatar são os da conta; cargo e status valem em todos os servidores. */
export async function meuPerfil(servidor, { aoMudar, abrirConta }) {
  let p;
  try { p = await invoke('ar_profile', { server: servidor.id }); } catch (e) { toast(errMsg(e), true); return; }
  let avatar = p.avatar || '';
  const nome = el('input', { maxlength: '80', autocomplete: 'name', value: p.name || '' });
  const cargo = el('input', { maxlength: '60', value: p.role || '', placeholder: 'Opcional: Design, Vendas…' });
  const status = el('input', { maxlength: '80', value: p.status || '', placeholder: 'Opcional: em reunião até 15 h' });
  const chave = (rotulo, valor, ligada) => {
    const c = el('input', { type: 'checkbox', class: 'sw', disabled: !valor }); c.checked = !!(valor && ligada);
    c.addEventListener('change', () => pintar());
    return [c, el('label', { class: 'ar-chave' }, el('span', { class: 'col', style: 'gap:2px' }, el('span', { text: rotulo }), el('span', { class: 'muted', text: valor || 'Não está na sua conta' })), c)];
  };
  const [cEmail, lEmail] = chave(`Mostrar o meu e-mail em ${servidor.name}`, p.email, p.share_email);
  const [cFone, lFone] = chave(`Mostrar o meu telefone em ${servidor.name}`, p.phone, p.share_phone);
  const previa = el('div', { class: 'ar-previa', 'aria-live': 'polite', 'aria-label': 'Como a equipe vai ver você' });
  const pintar = () => {
    const v = { name: nome.value.trim(), avatar, color: p.color, role: cargo.value.trim(), status: status.value.trim(), email: cEmail.checked ? p.email : '', phone: cFone.checked ? p.phone : '' };
    clear(previa).append(rosto(v, null), ...linhasContato(v));
  };
  for (const i of [nome, cargo, status]) i.addEventListener('input', pintar);
  pintar();
  const fechar = dialogo('Meu perfil', [
    previa,
    el('button', { class: 'btn', type: 'button', style: 'align-self:flex-start', text: 'Trocar avatar…', onclick: async () => {
      const a = await escolherAvatar({ avatar, cor: p.color, nome: nome.value });
      if (a != null) { avatar = a; pintar(); }
    } }),
    campo('Nome', nome), campo('Cargo', cargo), campo('Status', status),
    el('div', { class: 'ar-chaves' }, lEmail, lFone),
    el('p', { class: 'muted ar-cv-nota' }, 'Nome, avatar, cargo e status aparecem em todos os seus servidores. Desligar um contato tira ele do cartão, mas quem já recebeu pode ter guardado. ',
      !p.email || !p.phone ? el('button', { class: 'ar-link', type: 'button', text: 'Abrir a minha conta', onclick: () => { fechar(); abrirConta(); } }) : null),
  ], { aoOk: async () => {
    if (!nome.value.trim()) { toast('Escreva o seu nome.', true); nome.focus(); return false; }
    try {
      if (nome.value.trim() !== p.name) setAccount(await invoke('account_set', { patch: { name: nome.value } }));
      if (avatar !== (p.avatar || '')) { await invoke('conta_avatar', { id: contaAtiva()?.id || 'principal', avatar }); await recarregarContas(); }
      await invoke('ar_profile_save', { server: servidor.id, change: { role: cargo.value, status: status.value, shareEmail: cEmail.checked, sharePhone: cFone.checked, seen: true } });
      vistos.set(servidor.id, true);
      await aoMudar();
      toast(avatar !== (p.avatar || '') ? `Perfil salvo. Avatar: ${nomeAvatar(avatar)}.` : 'Perfil salvo.');
      return true;
    } catch (e) { toast(errMsg(e), true); return false; }
  } });
}

// ---------------------------------------------------------------- servidor

export function editarServidor(s, { aoMudar }) {
  let cor = s.color ?? NEUTRA;
  const nome = el('input', { maxlength: '60', value: s.name });
  const icone = el('input', { maxlength: '8', value: s.icon || '', placeholder: iniciais(s.name), style: 'width:96px' });
  const descricao = el('textarea', { rows: '2', maxlength: '250', placeholder: 'Opcional: para que serve este servidor' }); descricao.value = s.description || '';
  const previa = el('span', { class: 'ar-srv', 'aria-hidden': 'true' });
  const cores = el('div', { class: 'ar-cores', role: 'radiogroup', 'aria-label': 'Cor do servidor' });
  const pintar = () => {
    previa.textContent = icone.value.trim() || iniciais(nome.value);
    previa.toggleAttribute('data-cor', cor !== NEUTRA); previa.style.setProperty('--av-cor', cor);
    for (const b of cores.children) { const on = Number(b.dataset.h) === cor; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; }
  };
  cores.append(...CORES.map(([n, h]) => el('button', { type: 'button', role: 'radio', title: n, 'aria-label': n, 'data-h': String(h), class: h === NEUTRA ? 'neutra' : '', style: `--av-cor:${h}`, onclick: () => { cor = h; pintar(); } })));
  cores.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    const i = CORES.findIndex(([, h]) => h === cor);
    cor = CORES[(Math.max(0, i) + d + CORES.length) % CORES.length][1]; pintar();
    cores.querySelector('[aria-checked="true"]')?.focus();
  });
  for (const i of [nome, icone]) i.addEventListener('input', pintar);
  pintar();
  dialogo('Editar servidor', [
    el('div', { class: 'row', style: 'gap:12px;align-items:flex-end' }, previa, campo('Ícone: duas letras ou um emoji', icone)),
    cores, campo('Nome', nome), campo('Descrição', descricao),
    el('p', { class: 'muted ar-cv-nota', text: 'Qualquer membro pode editar; a última mudança vale para todos.' }),
  ], { aoOk: async () => {
    if (!nome.value.trim()) { toast('Dê um nome ao servidor.', true); nome.focus(); return false; }
    try { await invoke('ar_server_edit', { id: s.id, name: nome.value, icon: icone.value, color: cor, description: descricao.value }); await aoMudar(); return true; }
    catch (e) { toast(errMsg(e), true); return false; }
  } });
}
