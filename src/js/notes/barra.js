// Barra de formatação e painel de informações do Notas, no jeito do Bear (decisão #236). Desenhos próprios, SVG estático.
import { invoke, pickFile } from '../api.js';
import { el, clear, toast, errMsg } from '../util.js';
import { popMenu } from '../desktop/menu.js';
import * as F from './formatar.js';

const V = {
  titulo: '<path d="M6 5.5v13M18 5.5v13M6 12h12"/>',
  tarefa: '<rect x="4.5" y="4.5" width="15" height="15" rx="3"/><path d="M8.5 12.3l2.5 2.5 4.8-5.3"/>',
  lista: '<path d="M9.5 6.5h10M9.5 12h10M9.5 17.5h10"/><circle cx="5" cy="6.5" r="1"/><circle cx="5" cy="12" r="1"/><circle cx="5" cy="17.5" r="1"/>',
  negrito: '<path d="M7.5 5h5.2a3.4 3.4 0 0 1 0 6.8H7.5zM7.5 11.8h6a3.6 3.6 0 0 1 0 7.2h-6z" stroke-width="2.4"/>',
  italico: '<path d="M10.5 5h6M7.5 19h6M13.8 5l-3.6 14"/>',
  marca: '<path d="M9 14.5l7.4-8.2a1.8 1.8 0 0 1 2.6 0l.7.7a1.8 1.8 0 0 1-.1 2.6L11.4 17H9z"/><path d="M9 14.5L6.5 17 9 17M4.5 20.5h15"/>',
  ligacao: '<path d="M10.5 13.5a3.6 3.6 0 0 0 5.1 0l2.9-2.9a3.6 3.6 0 0 0-5.1-5.1l-1 1"/><path d="M13.5 10.5a3.6 3.6 0 0 0-5.1 0l-2.9 2.9a3.6 3.6 0 0 0 5.1 5.1l1-1"/>',
  tabela: '<rect x="4" y="5" width="16" height="14" rx="2.5"/><path d="M4 9.7h16M4 14.3h16M12 5v14"/>',
  imagem: '<rect x="4" y="5" width="16" height="14" rx="3"/><circle cx="9" cy="10" r="1.5"/><path d="M5 17l4.5-3.8 3 2.3 3-3L20 16"/>',
  mais: '<circle cx="12" cy="5.5" r=".9"/><circle cx="12" cy="12" r=".9"/><circle cx="12" cy="18.5" r=".9"/>',
  seta: '<path d="M8 10.5l4 4 4-4"/>',
  biu: '<path d="M3.5 7h2.6a2.2 2.2 0 0 1 0 4.6H3.5zM3.5 11.6h3a2.5 2.5 0 0 1 0 5h-3z" stroke-width="2.1"/><path d="M12.6 7l-1.6 9.6"/><path d="M15.5 7v5.6a2.5 2.5 0 0 0 5 0V7M15 19h6"/>',
  numeros: '<path d="M6 18.5v-7M10 18.5v-13M14 18.5v-9M18 18.5v-5"/>',
  sumario: '<path d="M8 6.5h11.5M11 12h8.5M11 17.5h8.5"/><circle cx="4.8" cy="6.5" r=".9"/><circle cx="7.6" cy="12" r=".9"/><circle cx="7.6" cy="17.5" r=".9"/>',
  volta: '<path d="M10 6.5L4.5 11.5 10 16.5v-3.2c5 0 7.8 1.3 9.5 4.2 0-5.3-3.5-8.3-9.5-8.3z"/>',
};
const svg = (k) => { const s = el('span', { class: 'nb-ico', 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 24 24">${V[k]}</svg>`; return s; }; // SVG estático
const botao = (k, nome, onclick, extra = {}) => el('button', { class: 'icb nb-b' + (extra['aria-haspopup'] ? ' com-seta' : ''), type: 'button', title: nome, 'aria-label': nome.replace(/ \(.*/, ''), onmousedown: (e) => e.preventDefault(), onclick, ...extra }, svg(k), extra['aria-haspopup'] === 'menu' && k !== 'mais' ? svg('seta') : null);

/** Troca o texto preservando o desfazer do campo: só o miolo que mudou é redigitado. */
export function aplicar(area, novo) {
  if (!novo) return;
  const v = area.value; let i = 0, j = 0;
  const max = Math.min(v.length, novo.t.length);
  while (i < max && v[i] === novo.t[i]) i++;
  while (j < max - i && v[v.length - 1 - j] === novo.t[novo.t.length - 1 - j]) j++;
  area.focus();
  if (v !== novo.t) {
    const miolo = novo.t.slice(i, novo.t.length - j);
    area.setSelectionRange(i, v.length - j);
    const ok = miolo ? document.execCommand('insertText', false, miolo) : document.execCommand('delete');
    if (!ok || area.value !== novo.t) { area.value = novo.t; area.dispatchEvent(new Event('input', { bubbles: true })); }
  }
  area.setSelectionRange(novo.a, novo.b);
}

const hoje = () => new Date().toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
const IMAGENS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'avif', 'bmp'];

export function barraFormatar(area) {
  const com = (fn, ...r) => () => aplicar(area, fn(area.value, area.selectionStart, area.selectionEnd, ...r));
  const menu = (itens) => (e) => { const r = e.currentTarget.getBoundingClientRect(); popMenu(r.left, r.top - 6, itens(), { anchor: 'bottom' }); };
  const por = (rel, nome) => aplicar(area, F.bloco(area.value, area.selectionEnd, area.selectionEnd, `![${nome}](${rel})`));
  const anexar = async (origem) => {
    try { const rel = await invoke('notes_anexar', { origem }); por(rel, rel.split('/').pop().replace(/\.[^.]+$/, '')); } catch (e) { toast(errMsg(e), true); }
  };
  const pegarImagem = async () => { const p = await pickFile([{ name: 'Imagens', extensions: IMAGENS }], 'Escolher imagem'); if (p) anexar(p); };

  area.addEventListener('paste', async (e) => {
    const f = [...(e.clipboardData?.files || [])].find((x) => /^image\//.test(x.type));
    if (!f || e.clipboardData.getData('text/plain')) return;
    e.preventDefault();
    try {
      const pasta = await invoke('notes_anexos'), ext = (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '');
      const nome = `imagem-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.${ext}`;
      const p = await invoke('fs_receber', new Uint8Array(await f.arrayBuffer()), { headers: { pasta: encodeURIComponent(pasta), nome: encodeURIComponent(nome) } });
      por('Anexos/' + p.split('/').pop(), 'imagem');
    } catch (x) { toast(errMsg(x), true); }
  });
  area.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing) return;
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
      const f = { b: com(F.envolver, '**'), i: com(F.envolver, '*'), u: com(F.envolver, '<u>', '</u>') }[e.key.toLowerCase()];
      if (f) { e.preventDefault(); e.stopPropagation(); f(); }
    } else if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && area.selectionStart === area.selectionEnd) {
      const n = F.continuar(area.value, area.selectionStart);
      if (n) { e.preventDefault(); aplicar(area, n); }
    }
  });

  const nivel = () => { const t = area.value, i = t.lastIndexOf('\n', area.selectionStart - 1) + 1; return (/^(#{1,6})\s/.exec(t.slice(i, i + 8))?.[1] || '').length; };
  return el('div', { class: 'nt-barra', role: 'toolbar', 'aria-label': 'Formatação' },
    botao('titulo', 'Título', menu(() => { const n = nivel(); return [{ label: 'Texto normal', checked: !n, action: com(F.titulo, 0) }, 'sep', ...[1, 2, 3, 4, 5, 6].map((k) => ({ label: `Título ${k}`, checked: n === k, action: com(F.titulo, k) }))]; }), { 'aria-haspopup': 'menu' }),
    botao('tarefa', 'Tarefa', com(F.lista, 'tarefa')),
    botao('lista', 'Lista', menu(() => [{ label: 'Lista com marcadores', action: com(F.lista, 'marcador') }, { label: 'Lista numerada', action: com(F.lista, 'numero') }]), { 'aria-haspopup': 'menu' }),
    el('i', { class: 'nb-sep' }),
    botao('negrito', 'Negrito (⌘B)', com(F.envolver, '**')),
    botao('italico', 'Itálico (⌘I)', com(F.envolver, '*')),
    botao('marca', 'Marca-texto', menu(() => [...F.CORES.map(([, nome, emoji]) => ({ label: nome, action: com(F.marcar, emoji) })), 'sep', { label: 'Sem marca-texto', action: com(F.marcar, null) }]), { 'aria-haspopup': 'menu' }),
    el('i', { class: 'nb-sep' }),
    botao('ligacao', 'Ligação', com(F.ligar)),
    botao('tabela', 'Tabela', com(F.tabela)),
    botao('imagem', 'Imagem', pegarImagem),
    botao('mais', 'Mais formatos', menu(() => [
      { label: 'Sublinhado', kbd: '⌘U', action: com(F.envolver, '<u>', '</u>') }, { label: 'Tachado', action: com(F.envolver, '~~') }, { label: 'Código', action: com(F.envolver, '`') }, 'sep',
      { label: 'Citação', action: com(F.citar) }, { label: 'Bloco de código', action: com(F.codigo) }, { label: 'Linha divisória', action: com(F.regua) }, 'sep',
      { label: 'Ligar a outra nota', action: () => { const a = area.selectionStart, b = area.selectionEnd; if (a !== b) return com(F.envolver, '[[', ']]')(); aplicar(area, F.inserir(area.value, a, b, '[[')); area.dispatchEvent(new Event('input', { bubbles: true })); } },
      { label: 'Data de hoje', action: () => aplicar(area, F.inserir(area.value, area.selectionStart, area.selectionEnd, hoje())) },
    ]), { 'aria-haspopup': 'menu' }));
}

const quando = (s) => (s ? new Date(s * 1000).toLocaleString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

/** Painel de informações: estatística, sumário e notas que apontam para esta. `dados()` → { texto, caminho, nome }. */
export function painelInfo({ dados, irPara, abrir, aoFechar }) {
  let aba = 'numeros', datas = null, vez = 0;
  const titulo = el('h3', { class: 'nif-t' }), corpo = el('div', { class: 'nif-c' });
  const ABAS = [['numeros', 'Estatística'], ['sumario', 'Sumário'], ['volta', 'Notas que ligam para esta']];
  const abas = el('div', { class: 'nif-abas', role: 'tablist', onkeydown: (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const i = ABAS.findIndex((x) => x[0] === aba); trocar(ABAS[(i + (e.key === 'ArrowRight' ? 1 : 2)) % 3][0]); abas.querySelector('[aria-selected="true"]').focus();
  } }, ...ABAS.map(([k, nome]) => el('button', { type: 'button', role: 'tab', 'data-aba': k, title: nome, 'aria-label': nome, onclick: () => trocar(k) }, svg(k))));
  const no = el('div', { class: 'nt-info', role: 'dialog', 'aria-label': 'Informações da nota', hidden: true }, titulo, abas, corpo);
  const cartao = (v, nome) => el('div', { class: 'nif-n' }, el('b', { text: v }), el('span', { text: nome }));
  const num = (n) => n.toLocaleString('pt-BR');
  function trocar(k) { aba = k; pintar(); }
  async function pintar() {
    if (no.hidden) return;
    const d = dados(), minha = ++vez;
    titulo.textContent = ABAS.find((x) => x[0] === aba)[1];
    abas.querySelectorAll('button').forEach((b) => { const on = b.dataset.aba === aba; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
    if (aba === 'numeros') {
      const e = F.estatistica(d.texto);
      clear(corpo).append(el('div', { class: 'nif-g' }, cartao(num(e.palavras), 'Palavras'), cartao(num(e.caracteres), 'Caracteres'), cartao(num(e.paragrafos), 'Parágrafos'), cartao(e.minutos ? `${num(e.minutos)} min` : '--', 'Tempo de leitura')),
        el('div', { class: 'nif-d' }, cartao(quando(datas?.modificado), 'Modificado em'), cartao(quando(datas?.criado), 'Criado em')));
    } else if (aba === 'sumario') {
      const s = F.sumario(d.texto), base = Math.min(...s.map((x) => x.nivel));
      clear(corpo).append(...(s.length ? s.map((x) => el('button', { type: 'button', class: 'nif-i', style: `padding-left:${10 + (x.nivel - base) * 14}px`, onclick: () => irPara(x.pos), text: x.texto })) : [el('p', { class: 'muted nif-v', text: 'Os títulos da nota aparecem aqui.' })]));
    } else {
      const hits = await invoke('notes_backlinks', { name: d.nome }).catch(() => []);
      if (minha !== vez || no.hidden) return;
      clear(corpo).append(...(hits.length ? hits.map((h) => el('button', { type: 'button', class: 'nif-i', onclick: () => abrir(h.path) }, el('b', { text: h.name }), el('span', { class: 'muted', text: h.snippet }))) : [el('p', { class: 'muted nif-v', text: `Nenhuma nota liga para esta. Escreva [[${d.nome}]] em outra nota.` })]));
    }
  }
  async function lerDatas() {
    const { caminho } = dados();
    try { datas = await invoke('fs_info', { path: `${await invoke('vault_path')}/${caminho}` }); } catch { datas = null; }
    if (aba === 'numeros') pintar();
  }
  const fora = (e) => { if (!no.contains(e.target) && !e.target.closest?.('[data-nt-info]')) fechar(); };
  const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); fechar(true); } };
  function fechar(foco = false) {
    if (no.hidden) return;
    no.hidden = true; removeEventListener('pointerdown', fora, true); no.removeEventListener('keydown', esc); aoFechar?.(foco);
  }
  function abrirPainel() {
    datas = null; no.hidden = false; pintar(); lerDatas();
    addEventListener('pointerdown', fora, true); no.addEventListener('keydown', esc);
    abas.querySelector('[aria-selected="true"]').focus();
  }
  return { no, pintar, lerDatas, fechar, alternar: () => (no.hidden ? abrirPainel() : fechar(true)) };
}
export const iconeBiu = () => svg('biu');
export const iconeMais = () => svg('mais');
