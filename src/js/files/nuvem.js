// Nuvem: os serviços de nuvem do usuário num lugar só. Cada serviço encontrado vira uma pasta no Acervo (seção Nuvem).
// Sem senhas e sem servidor do Excalibur: usa as pastas que os apps oficiais sincronizam; o Dropbox também pode ser
// conectado por token (guardado só no Cofre). Ver src-tauri/src/cloud.rs.
import { invoke } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, ask } from '../util.js';

const COLOR = { icloud: '#3693f3', dropbox: '#0061fe', 'dropbox-api': '#0061fe', gdrive: '#1fa463', onedrive: '#0a64d8', mega: '#d9272e', box: '#0061d5', pcloud: '#17bed0', proton: '#6d4aff', nextcloud: '#0082c9', sync: '#1e88e5' };

let inst = null;

export async function mount(root, ctx) {
  const box = el('div', { class: 'page nz' });
  root.append(box);

  async function load() {
    let list = [];
    try { list = await invoke('cloud_providers'); } catch (e) { toast(errMsg(e), true); }
    const found = list.filter((p) => p.mode !== 'ausente'), missing = list.filter((p) => p.mode === 'ausente');
    const dbxApi = found.some((p) => p.mode === 'api');
    const card = (p) => el('div', { class: 'nz-card' + (p.mode === 'ausente' ? ' off' : '') },
      el('span', { class: 'nz-ico', style: `background-color:${COLOR[p.id] || 'var(--accent)'}`, text: p.name[0] }),
      el('div', { class: 'col', style: 'gap:2px;min-width:0;flex:1' },
        el('strong', { text: p.name }),
        el('span', { class: 'muted', text: p.mode === 'pasta' ? (p.account ? `${p.account} · ` : '') + 'sincronizado pelo app oficial' : p.mode === 'api' ? 'conectado por API (token no Cofre)' : 'não instalado neste Mac' }),
        p.path && p.mode === 'pasta' ? el('code', { class: 'muted nz-path', text: p.path.replace(/^\/Users\/[^/]+/, '~'), title: p.path }) : null),
      p.mode === 'pasta' ? el('button', { class: 'btn primary', text: 'Abrir no Acervo', onclick: () => ctx.openApp('files', { payload: { path: p.path } }) })
        : p.mode === 'api' ? el('div', { class: 'row' }, el('button', { class: 'btn primary', text: 'Abrir', onclick: () => ctx.openApp('files') }),
          el('button', { class: 'btn', text: 'Desconectar', onclick: async () => { if (await confirmBox('Desconectar o Dropbox? O token sai do Cofre; seus arquivos no Dropbox não mudam.', { ok: 'Desconectar', danger: false })) { await invoke('dropbox_disconnect').catch((e) => toast(errMsg(e), true)); load(); } } }))
          : el('button', { class: 'btn', text: 'Baixar o app oficial', title: p.site, onclick: () => ctx.navigate(p.site) }));
    clear(box).append(...[
      el('h2', { text: 'Nuvem' }),
      el('p', { class: 'muted', text: 'Seus serviços de nuvem aparecem como pastas no Acervo, na seção Nuvem. O Excalibur não pede suas senhas: ele usa as pastas que os apps oficiais de cada serviço mantêm sincronizadas neste Mac.' }),
      el('h3', { text: found.length ? 'Neste Mac' : 'Nenhum serviço encontrado' }),
      ...found.map(card),
      dbxApi ? null : el('div', { class: 'nz-card' },
        el('span', { class: 'nz-ico', style: `background-color:${COLOR.dropbox}`, text: 'D' }),
        el('div', { class: 'col', style: 'gap:2px;flex:1' }, el('strong', { text: 'Dropbox por API (sem instalar o app)' }),
          el('span', { class: 'muted', text: 'Crie um token de acesso no App Console do Dropbox (permissões files.content.read/write) e cole aqui. Ele fica só no Cofre.' })),
        el('div', { class: 'row' },
          el('button', { class: 'btn', text: 'Como criar', onclick: () => ctx.navigate('https://www.dropbox.com/developers/apps') }),
          el('button', { class: 'btn primary', text: 'Conectar', onclick: async () => {
            const t = await ask('Token de acesso do Dropbox', { type: 'password', ok: 'Conectar' }); if (!t?.trim()) return;
            try { await invoke('dropbox_connect', { token: t.trim() }); toast('Dropbox conectado.'); load(); } catch (e) { toast(errMsg(e) + ' (o Cofre precisa estar desbloqueado)', true); }
          } }))),
      missing.length ? el('h3', { text: 'Outros serviços' }) : null,
      ...missing.map(card),
      el('p', { class: 'muted', style: 'font-size:11px', text: 'Depois de instalar o app de um serviço e entrar na sua conta, ele aparece aqui sozinho. O MEGA, o pCloud e o Nextcloud aparecem quando a pasta de sincronização está na sua pasta pessoal.' }),
    ].filter(Boolean));
  }
  inst = { load };
  await load();
}
export function onOpen() { inst?.load(); }
export function unmount() { inst = null; }
