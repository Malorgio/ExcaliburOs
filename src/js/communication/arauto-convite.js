// Convidar pessoas para um servidor do Arauto (decisão #254): escolhe-se como a pessoa vai entrar (celular/navegador ou
// Excalibur) e a tela mostra só os passos daquele caminho. O Cofre trancado é um passo com botão, não um erro: as chaves do
// servidor ficam nele. Quem recebe é este computador; o servidor pode continuar ligado com a janela do Arauto fechada.
import { invoke, listen } from '../api.js';
import { el, clear, toast, errMsg, confirmBox } from '../util.js';
import { destravarCofre } from '../cofre-ui.js';
import { hora } from './arauto-core.js';
import { dialogo } from './arauto-dialogo.js';

const ICO = {
  celular: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>',
  computador: '<rect x="3.5" y="5" width="17" height="11" rx="2"/><path d="M9 20h6M12 16v4"/>',
  cofre: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  alerta: '<circle cx="12" cy="12" r="8.5"/><path d="M12 8v4.5M12 16h.01"/>',
};
function ico(nome) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = ICO[nome]; // SVG estático deste arquivo
  return s;
}

/**
 * Corpo do diálogo de convite. `servidor`: {id, name}; `aoGerar`: o servidor passou a estar na rede (atualizar a tela).
 * Devolve `{ nos, parar }`; `parar` solta os avisos e o relógio quando o diálogo fecha.
 */
export function corpoConvite(servidor, { aoGerar = null } = {}) {
  let jeito = 'web', c = null, situacao = 'gerando', erro = '', vivo = true, relogio = 0, unl = null, aparelhos = [], conhecidos = null, pintados = '', vencido = false;
  const abas = el('div', { class: 'seg ar-cv-abas', role: 'group', 'aria-label': 'Como a pessoa vai entrar' });
  const miolo = el('div', { class: 'ar-cv-miolo', 'aria-live': 'polite' });
  const pe = el('div', { class: 'col', style: 'gap:10px' });

  const copiar = (texto, oque) => el('button', { class: 'btn', text: 'Copiar', onclick: async (e) => {
    try { await navigator.clipboard.writeText(texto); toast(`${oque} copiado.`); } catch { e.target.parentNode.querySelector('input')?.select(); toast('Selecione e copie com ⌘C.', true); }
  } });
  const linha = (valor, rotulo, oque) => el('div', { class: 'row', style: 'gap:6px' }, el('input', { readonly: true, spellcheck: 'false', 'aria-label': rotulo, value: valor, onfocus: (e) => e.target.select() }), copiar(valor, oque));
  const passos = (...l) => el('ol', { class: 'ar-cv-passos' }, ...l.map((t) => el('li', { text: t })));
  const parada = (icone, titulo, texto, ...botoes) => el('div', { class: 'ar-cv-parada' }, ico(icone), el('strong', { text: titulo }), el('p', { class: 'muted', text: texto }), ...botoes);

  async function gerar() {
    situacao = 'gerando'; erro = ''; vencido = false; clearTimeout(relogio); pintar();
    try {
      const r = await invoke('ar_invite', { server: servidor.id });
      if (!vivo) return;
      c = r; situacao = 'pronto';
      if (c.expires) relogio = setTimeout(() => { vencido = true; if (vivo) pintar(); }, Math.max(0, c.expires - Date.now()));
      aoGerar?.();
    } catch (e) {
      if (!vivo) return;
      erro = errMsg(e); situacao = /cofre/i.test(erro) ? 'cofre' : 'erro';
    }
    pintar();
  }
  async function abrirCofre() {
    if (await destravarCofre('As chaves do servidor ficam no Cofre. Depois de desbloquear, o convite aparece aqui.')) gerar();
  }

  function pintarMiolo() {
    if (situacao === 'gerando') return el('div', { class: 'ar-cv-parada' }, el('p', { class: 'muted', text: 'Preparando o convite…' }));
    if (situacao === 'cofre') return parada('cofre', 'Desbloqueie o Cofre para convidar', 'As chaves deste servidor ficam guardadas nele. É só uma vez: depois o QR aparece aqui.', el('button', { class: 'btn primary', text: 'Desbloquear o Cofre', onclick: abrirCofre }));
    if (situacao === 'erro') return parada('alerta', 'Não deu para criar o convite', erro, el('button', { class: 'btn', text: 'Tentar de novo', onclick: gerar }));
    if (jeito === 'app') {
      return el('div', { class: 'col', style: 'gap:12px' },
        passos('Envie o código abaixo para a pessoa.', 'No Excalibur dela: Arauto › + › Entrar com convite.', 'Ela cola o código e já vê os canais.'),
        linha(c.code, 'Código do convite', 'Código'),
        el('p', { class: 'muted ar-cv-nota', text: 'Os dois computadores precisam estar na mesma rede. A conversa vai direto entre eles, cifrada. O código não vence: mande só para quem deve entrar.' }));
    }
    if (!c.web) return parada('alerta', 'O acesso pelo navegador não ligou', 'As portas 8795 a 8798 estão ocupadas neste computador. Feche o programa que as usa e tente de novo. O convite para quem tem o Excalibur continua valendo.', el('button', { class: 'btn', text: 'Tentar de novo', onclick: gerar }));
    if (vencido) return parada('alerta', 'Este convite venceu', 'O QR vale 15 minutos. Quem já entrou continua com acesso.', el('button', { class: 'btn primary', text: 'Gerar outro', onclick: gerar }));
    const quadro = el('div', { class: 'ar-qr', role: 'img', 'aria-label': 'QR do convite' });
    quadro.innerHTML = c.svg; // SVG gerado no Rust a partir do QR (só <rect>/<path>, sem texto externo)
    return el('div', { class: 'col', style: 'gap:12px' },
      el('div', { class: 'ar-cv-qr' }, quadro, el('div', { class: 'col', style: 'gap:10px;min-width:0' },
        passos('Conecte o aparelho ao mesmo Wi‑Fi deste computador.', 'Aponte a câmera para o QR e toque no endereço.', 'Escolha um avatar, escreva o nome e entre.'),
        el('p', { class: 'muted ar-cv-nota' }, `Vale até ${hora(c.expires)}, para quantas pessoas abrirem. `, el('button', { class: 'ar-link', text: 'Gerar outro', onclick: gerar })))),
      linha(c.web, 'Link do convite', 'Link'),
      el('details', { class: 'ar-cv-ajuda' }, el('summary', { text: 'O endereço não abre no aparelho?' }),
        el('ul', {},
          el('li', { text: `Confira se ele está no mesmo Wi‑Fi (este computador é ${c.host}). Rede de convidados costuma isolar os aparelhos.` }),
          el('li', { text: 'Se o computador perguntar se o Excalibur pode aceitar conexões, permita. No Mac isso fica em Ajustes do Sistema › Rede › Firewall.' }),
          el('li', { text: 'Este computador precisa estar ligado e acordado.' }))),
      el('p', { class: 'ar-aviso', text: 'Qualquer pessoa com o link entra no servidor enquanto ele valer. No navegador a conexão não é cifrada: use em uma rede de confiança.' }));
  }
  function pintar() {
    clear(abas).append(...[['web', 'celular', 'Celular ou navegador'], ['app', 'computador', 'Quem tem o Excalibur']].map(([id, i, t]) => el('button', {
      type: 'button', class: jeito === id ? 'on' : '', 'aria-pressed': String(jeito === id), onclick: () => { jeito = id; pintar(); abas.querySelector('.on')?.focus(); },
    }, ico(i), el('span', { text: t }))));
    clear(miolo).append(pintarMiolo());
    clear(pe);
    if (situacao !== 'pronto') return;
    const chave = el('input', { type: 'checkbox', class: 'sw', 'aria-describedby': 'ar-cv-servir' }); chave.checked = !!c.serving;
    chave.addEventListener('change', async () => {
      try { c.serving = await invoke('ar_servir', { on: chave.checked }); } catch (e) { chave.checked = !chave.checked; toast(errMsg(e), true); }
    });
    pe.append(el('label', { class: 'ar-cv-servir' }, el('span', { class: 'col', style: 'gap:2px' }, el('span', { text: 'Manter o servidor ligado com o Arauto fechado' }),
      el('span', { class: 'muted', id: 'ar-cv-servir', text: 'O servidor é este computador: a equipe conversa enquanto o Excalibur estiver aberto nele.' })), chave));
    pintados = aparelhos.map((a) => a.id + a.out).join();
    if (aparelhos.length) {
      pe.append(el('div', { class: 'col', style: 'gap:4px' }, el('strong', { style: 'font-size:13px', text: 'Entraram pelo navegador' }), ...aparelhos.map((a) => el('div', { class: 'row', style: 'gap:8px;align-items:center' },
        el('span', { style: 'flex:1', text: a.name }), el('span', { class: 'muted', style: 'font-size:12px', text: `${a.out ? 'saiu' : 'visto'} ${new Date(a.seen).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` }),
        el('button', { class: 'btn', text: 'Link de retorno', title: 'Para a pessoa voltar com o mesmo nome e histórico', onclick: () => retorno(a) }),
        el('button', { class: 'btn', text: 'Tirar acesso', onclick: async () => {
          if (!(await confirmBox(`Tirar o acesso de “${a.name}”? O aparelho sai do servidor; as mensagens dele continuam no histórico.`, { ok: 'Tirar acesso' }))) return;
          try { await invoke('ar_web_revoke', { server: servidor.id, id: a.id }); toast('Acesso removido.'); lerAparelhos(); } catch (e) { toast(errMsg(e), true); }
        } })))));
    }
  }
  /** Quem trocou de navegador ou perdeu o acesso volta como a mesma pessoa, em vez de virar um segundo membro. */
  async function retorno(a) {
    try {
      const v = await invoke('ar_web_return', { server: servidor.id, id: a.id });
      const quadro = el('div', { class: 'ar-qr', role: 'img', 'aria-label': `QR de retorno de ${a.name}` });
      quadro.innerHTML = v.svg; // SVG gerado no Rust
      dialogo(`${a.name} volta ao servidor`, [
        el('div', { class: 'ar-cv-qr' }, quadro, el('div', { class: 'col', style: 'gap:10px;min-width:0' }, passos('Conecte o aparelho ao mesmo Wi‑Fi.', 'Aponte a câmera para o QR.', 'Toque em Continuar.'),
          el('p', { class: 'muted ar-cv-nota', text: `Vale uma vez, até ${hora(v.expires)}. Quando for usado, o acesso antigo de ${a.name} deixa de valer.` }))),
        linha(v.web, 'Link de retorno', 'Link'),
        el('p', { class: 'ar-aviso', text: `Mande só para ${a.name}: quem abrir este link entra no lugar dessa pessoa.` }),
      ], { aoOk: null, classe: 'ar-cv' });
    } catch (e) { toast(errMsg(e), true); }
  }
  async function lerAparelhos() {
    try { aparelhos = await invoke('ar_web_devices', { server: servidor.id }); } catch { return; }
    if (!vivo) return;
    const novos = conhecidos ? aparelhos.filter((a) => !conhecidos.has(a.id)) : [];
    conhecidos = new Set(aparelhos.map((a) => a.id));
    if (novos.length) toast(`${novos.map((a) => a.name).join(', ')} entrou no servidor.`);
    const assinatura = aparelhos.map((a) => a.id + a.out).join();
    if (assinatura !== pintados && situacao === 'pronto') pintar();
  }
  listen('arauto', (e) => { if (vivo && e?.payload?.tipo === 'mudou' && e.payload.server === servidor.id) lerAparelhos(); }).then((u) => { if (vivo) unl = u; else u?.(); }).catch(() => {});
  gerar().then(lerAparelhos);
  return { nos: [abas, miolo, pe], parar: () => { vivo = false; clearTimeout(relogio); unl?.(); } };
}
