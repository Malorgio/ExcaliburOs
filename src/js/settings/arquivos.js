// Ajustes › Arquivos (decisões #241 e #243): o que do Mac o Excalibur alcança e a mudança para a árvore própria.
// Ampliar o alcance abre uma confirmação do sistema, feita pelo Rust; aqui só se pede. Carregado ao abrir a seção.
import { invoke } from '../api.js';
import { el, clear, toast, errMsg, confirmBox, fmtBytes } from '../util.js';
import * as wm from '../windows/wm.js';
import { curto, trocarNoArmazenamento } from './arquivos-core.js';

const MODOS = [
  ['excalibur', 'Só o Excalibur', 'Nenhuma pasta do Mac aparece nem pode ser aberta.'],
  ['escolhidas', 'Pastas escolhidas', 'A árvore do Excalibur e as pastas do Mac que você compartilhar.'],
  ['todo', 'Todo o Mac', 'Sua pasta pessoal inteira, menos chaves, senhas e dados protegidos.'],
];

export function arquivos(openApp) {
  const no = el('div', { class: 'col st-arquivos' });
  const nota = (t) => el('span', { class: 'muted st-ajuda', text: t });
  const grupo = (titulo, ...f) => el('div', { class: 'st-group' }, el('h3', { text: titulo }), ...f.filter(Boolean));
  /** Roda um pedido ao Rust e repinta: recusado na janela do sistema, o controle volta ao estado real. */
  const pedir = async (cmd, args, ok) => {
    try { if (await invoke(cmd, args) !== false && ok) toast(ok); } catch (e) { toast(errMsg(e), true); }
    await pintar();
  };

  async function fecharJanelas() {
    for (const w of wm.list()) if (w.appId !== 'settings') await wm.close(w.id);
    return wm.list().every((w) => w.appId === 'settings');
  }
  async function mudar(cmd, pergunta, ok, texto) {
    if (!(await confirmBox(pergunta, { ok, danger: false, texto }))) return;
    if (!(await fecharJanelas())) { toast('Feche as janelas com alterações não salvas e tente de novo.', true); return; }
    let r;
    try { r = await invoke(cmd); } catch (e) { toast(errMsg(e), true); await pintar(); return; }
    try { trocarNoArmazenamento(localStorage, r.pares); } catch { /* sem armazenamento: só os recentes ficam velhos */ }
    clear(no).append(grupo('Pronto', nota(`${r.movidos} ${r.movidos === 1 ? 'item mudou' : 'itens mudaram'} de lugar${r.ficaram ? `; ${r.ficaram} ficaram onde estavam, porque foram movidos ou apagados depois` : ''}. O Excalibur vai reabrir.`)));
    setTimeout(() => invoke('conta_reiniciar').catch((e) => toast(errMsg(e), true)), r.ficaram ? 4000 : 1500); // dá tempo de gravar o armazenamento e de ler
  }

  function arvore(e, p) {
    const abrir = el('button', { class: 'btn', type: 'button', text: 'Abrir no Acervo', onclick: () => openApp('files', { payload: { path: e.inicio } }) });
    if (!e.ajustavel) return grupo('Pastas do Excalibur', nota(`Esta conta usa só a própria pasta: ${curto(e.inicio)}.`), el('div', { class: 'row' }, abrir));
    if (e.arvore) {
      return grupo('Pastas do Excalibur', nota(`Mesa, Entrada, Documentos, Notas, Projetos, Livros, Imagens, Músicas, Vídeos e Modelos, em ${curto(e.inicio)}. Também aparecem no Finder.`),
        el('div', { class: 'row' }, abrir, p.desfazivel ? el('button', { class: 'btn', type: 'button', text: 'Desfazer a mudança…', onclick: () => mudar('mudanca_desfazer', 'Voltar às pastas de antes?', 'Desfazer',
          'O que foi trazido volta para Documentos, Downloads e Imagens do Mac, com as notas criadas depois. Outros arquivos novos continuam na árvore.') }) : null));
    }
    return grupo('Pastas do Excalibur',
      nota(`Uma pasta só sua, em ${curto(e.inicio)}, para tudo o que você faz aqui. Mesa, downloads, notas e documentos novos passam a ficar nela.`),
      p.origens.length ? el('ul', { class: 'st-contas', role: 'list' }, ...p.origens.map((o) => el('li', { class: 'st-origem' },
        el('span', { class: 'col' }, el('span', { text: o.nome }), nota(`${curto(o.de)} → ${curto(o.para)}`)),
        el('span', { class: 'muted st-ajuda', text: `${o.arquivos} ${o.arquivos === 1 ? 'arquivo' : 'arquivos'} · ${fmtBytes(o.bytes)}` })))) : null,
      nota(p.origens.length ? 'Só isto muda de lugar, porque foi o Excalibur que criou. Seus outros arquivos ficam onde estão.' : 'Seus arquivos ficam onde estão.'),
      el('div', { class: 'row' }, el('button', { class: 'btn primary', type: 'button', text: 'Usar as pastas do Excalibur…', onclick: () => mudar('mudanca_aplicar', 'Usar as pastas do Excalibur?', 'Mudar e reabrir',
        'A Mesa daqui passa a mostrar a pasta Mesa do Excalibur, e não a do Mac. As janelas abertas serão fechadas. Dá para desfazer depois.') })));
  }

  function acesso(e) {
    return grupo('O que o Excalibur alcança',
      el('div', { class: 'st-modos', role: 'radiogroup', 'aria-label': 'O que o Excalibur alcança' }, ...MODOS.map(([v, n, d]) => el('label', { class: 'st-modo' },
        el('input', { type: 'radio', name: 'acesso-modo', value: v, checked: e.modo === v || null, onchange: () => pedir('acesso_definir', { modo: v }) }),
        el('span', { class: 'col' }, el('span', { text: n }), nota(d))))),
      el('details', { class: 'st-mais' }, el('summary', { text: 'Limites' }),
        nota('Isto limita o Excalibur, não o Mac: programas que você roda pelo Código e pelo Repositórios enxergam o que o seu usuário enxerga. Um arquivo já aberto continua acessível até reabrir o Excalibur.')));
  }

  function pastas(e) {
    if (e.modo !== 'escolhidas') return null;
    return grupo('Pastas do Mac compartilhadas',
      e.pastas.length ? el('ul', { class: 'st-contas', role: 'list' }, ...e.pastas.map((p) => el('li', { class: 'st-origem' },
        el('span', { class: 'col' }, el('span', { text: p.nome }), nota(p.existe ? curto(p.path) : `${curto(p.path)} · não encontrada`)),
        el('select', { 'aria-label': `Acesso a ${p.nome}`, onchange: (ev) => pedir('acesso_gravacao', { path: p.path, gravar: ev.target.value === '1' }) },
          el('option', { value: '0', text: 'Só leitura', selected: !p.gravar || null }), el('option', { value: '1', text: 'Ler e gravar', selected: p.gravar || null })),
        el('button', { class: 'btn', type: 'button', text: 'Retirar', 'aria-label': `Deixar de compartilhar ${p.nome}`, onclick: () => pedir('acesso_retirar', { path: p.path }, `${p.nome} não está mais compartilhada. Os arquivos ficaram onde estão.`) }))))
        : nota('Nenhuma pasta compartilhada.'),
      el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', text: 'Compartilhar uma pasta…', onclick: () => pedir('acesso_compartilhar', { gravar: false }) })),
      nota('Uma pasta nova entra só para leitura.'));
  }

  async function pintar() {
    let e, p;
    try { e = await invoke('acesso_estado'); p = e.ajustavel ? await invoke('mudanca_plano') : null; } catch (er) { clear(no).append(nota(errMsg(er))); return; }
    const foco = no.contains(document.activeElement) && document.activeElement.value;
    clear(no).append(...[arvore(e, p), e.ajustavel ? acesso(e) : null, e.ajustavel ? pastas(e) : null].filter(Boolean));
    if (foco) no.querySelector(`input[value="${foco}"]`)?.focus();
  }
  pintar();
  return no;
}
