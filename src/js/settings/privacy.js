// Privacidade / Escudo Tor. Só afirma "protegido" depois que tor_verify confirmar.
import { invoke } from '../api.js';
import * as wm from '../windows/wm.js';
import { el, clear, toast, errMsg, confirmBox } from '../util.js';

let timer = null;

export async function mount(root) {
  const S = { stats: { blocked: 0, tor: false }, check: null, clean: false, busy: false, perms: [] };
  const box = el('div', { class: 'page col', style: 'max-width:560px' });
  root.append(box);
  const refresh = async () => {
    try { S.stats = await invoke('get_stats'); } catch { /* ignora */ }
    try { S.perms = await invoke('site_perms_list'); } catch { /* ignora */ }
    paint();
  };
  const KIND = { camera: 'Câmera', microphone: 'Microfone' };

  const row = (title, desc, ctl) => el('div', { class: 'list-item row' }, el('div', { class: 'grow' }, el('div', { text: title }), el('div', { class: 'muted', style: 'font-size:11px', text: desc })), ctl);

  function paint() {
    clear(box);
    const c = S.check;
    const verdict = !c ? null : c.routed_through_tor === true ? 'Tráfego do navegador confirmado saindo pela rede Tor.'
      : c.routed_through_tor === false ? 'ATENÇÃO: a verificação indica que o tráfego NÃO está saindo pelo Tor.' : 'Não foi possível verificar.';
    box.append(el('h2', { text: 'Privacidade' }),
      row('Escudo Tor', 'Navegue pelo Tor para esconder seu endereço. ' + ({ embutido: 'O Tor vem dentro do Excalibur: não precisa instalar nada.', sistema: 'Usando o Tor instalado neste computador.' }[S.stats.tor_origem]
        || 'O Tor não veio neste pacote nem está instalado (brew install tor).'),
        el('button', { class: 'btn' + (S.stats.tor ? ' primary' : ''), text: S.stats.tor ? 'Desativar' : 'Ativar', disabled: S.busy,
          onclick: async () => { S.busy = true; try { await invoke('toggle_tor', { enable: !S.stats.tor }); S.check = null; } catch (e) { toast(errMsg(e), true); } S.busy = false; refresh(); } })),
      row('Verificar agora', 'Confirma se o navegador está mesmo saindo pelo Tor.',
        el('button', { class: 'btn', text: 'Verificar', onclick: async () => { try { S.check = await invoke('tor_verify'); } catch (e) { toast(errMsg(e), true); } paint(); } })),
      c ? el('div', { class: 'card col' }, el('strong', { text: verdict }), c.exit_ip ? el('div', { class: 'muted', text: 'IP de saída: ' + c.exit_ip }) : null, el('div', { class: 'muted', text: c.note })) : '',
      row('Modo Limpo', 'Remove distrações (barras laterais, recomendações, pop-ups) das páginas.',
        el('button', { class: 'btn' + (S.clean ? ' primary' : ''), text: S.clean ? 'Ligado' : 'Desligado',
          onclick: async () => { try { S.clean = await invoke('toggle_clean_mode', { enable: !S.clean }); } catch (e) { toast(errMsg(e), true); } paint(); } })),
      row('Rastreadores bloqueados', `${Number(S.stats.blocked) || 0} requisições bloqueadas nesta sessão.`, el('span')),
      row('Apagar dados de navegação', 'Fecha abas web e remove histórico e cache do navegador.',
        el('button', { class: 'btn danger', text: 'Apagar', onclick: async () => { if (!(await confirmBox('Fechar todas as abas web e apagar histórico e cache do navegador? Isso não pode ser desfeito.', { ok: 'Apagar' }))) return; try { await invoke('privacy_wipe'); toast('Dados apagados.'); } catch (e) { toast(errMsg(e), true); } } })),
      el('h3', { text: 'Permissões por site' }),
      el('div', { class: 'muted', style: 'font-size:11px', text: 'Quando um site pede câmera ou microfone, a Avalon pergunta antes. Localização e notificações são sempre negadas.' }),
      ...(S.perms.length ? S.perms.map((p) => row(`${p.site}`, `${KIND[p.kind] || p.kind}: ${p.decision === 'allow' ? 'permitido' : 'bloqueado'}`,
        el('button', { class: 'btn', text: 'Remover', 'aria-label': `Remover regra de ${p.site}`, onclick: async () => { try { await invoke('site_perm_delete', { site: p.site, kind: p.kind }); refresh(); } catch (e) { toast(errMsg(e), true); } } })))
        : [el('div', { class: 'empty', style: 'padding:8px', text: 'Nenhum site com permissão salva.' })]),
      el('div', { class: 'muted', style: 'font-size:11px', text: 'O Tor protege só as abas da Avalon; os outros apps usam a conexão normal. O bloqueio de rastreadores reduz, mas não impede totalmente, a identificação do navegador.' }));
  }
  await refresh();
  timer = setInterval(wm.soVisivel(root, refresh), 5000);
}
export function unmount() { clearInterval(timer); timer = null; }
