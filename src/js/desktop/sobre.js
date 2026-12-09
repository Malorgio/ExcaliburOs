// Sobre este Excalibur (decisão #156): janela pequena e fixa, no espírito do "Sobre este Mac". Ícone do app à esquerda,
// nome e versão grandes, ficha do computador com dados medidos (system_about + util_system) e duas ações.
// Carregada só quando o menu do sistema pede; o CSS vem junto (sob-demanda/sobre.css). Uma janela por vez.
import { invoke } from '../api.js';
import { el, usarCss } from '../util.js';
import * as wm from '../windows/wm.js';

let aberta = null;

const GB = (b) => (b / 1024 ** 3 >= 100 ? Math.round(b / 1024 ** 3) : (b / 1024 ** 3).toFixed(1).replace('.', ',')) + ' GB';
const SO = { macos: 'macOS', windows: 'Windows', linux: 'Linux', android: 'Android' };
const ARQ = { aarch64: 'Apple Silicon (arm64)', x86_64: 'Intel (x86-64)' };

export async function abrir() {
  if (aberta) { aberta.querySelector('.sb-fechar')?.focus(); return; }
  await usarCss('sob-demanda/sobre');
  const versao = el('div', { class: 'sb-versao', text: 'Versão …' });
  // linhas em ordem fixa (as duas consultas voltam em qualquer ordem); cada uma só aparece quando tem valor
  const slot = {}; const ficha = el('dl', { class: 'sb-ficha' },
    ['Sistema', 'Processador', 'Memória', 'Disco', 'Módulos'].map((k) => (slot[k] = el('div', { hidden: true }, el('dt', { text: k }), el('dd')))));
  const linha = (k, v) => { if (v) { slot[k].lastChild.textContent = v; slot[k].hidden = false; } };
  const fechar = el('button', { class: 'sb-fechar', type: 'button', 'aria-label': 'Fechar', title: 'Fechar (Esc)', onclick: () => sair() });
  fechar.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>'; // SVG estático
  const topo = el('div', { class: 'sb-topo' }, fechar, el('span', { class: 'sb-titulo', text: 'Sobre este Excalibur' }));
  const acao = (t, fn) => el('button', { class: 'btn', type: 'button', text: t, onclick: () => { sair(); fn(); } });
  const caixa = el('div', { class: 'sb', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'sb-nome', tabindex: '-1' },
    topo,
    el('div', { class: 'sb-corpo' },
      el('img', { class: 'sb-icone', src: 'assets/app-icon.svg', alt: '', width: '148', height: '148' }),
      el('div', { class: 'sb-info' },
        el('h1', { id: 'sb-nome', class: 'sb-nome' }, el('strong', { text: 'Excalibur' }), ' OS'),
        versao, ficha,
        el('div', { class: 'sb-acoes' },
          acao('Atualização de software…', () => wm.open('settings', { payload: { section: 'sobre', check: true } })),
          acao('Mais informações…', () => wm.open('settings', { payload: { section: 'sobre' } }))))),
    el('p', { class: 'sb-rodape', text: 'Gratuito, sem anúncios e sem telemetria. Seus dados ficam neste computador.' }));

  // arrastar pela faixa do alto
  topo.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const r = caixa.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    const mover = (m) => { caixa.style.left = Math.max(0, Math.min(innerWidth - r.width, m.clientX - dx)) + 'px'; caixa.style.top = Math.max(0, Math.min(innerHeight - 40, m.clientY - dy)) + 'px'; caixa.style.transform = 'none'; };
    topo.setPointerCapture(e.pointerId);
    topo.addEventListener('pointermove', mover);
    topo.addEventListener('pointerup', () => topo.removeEventListener('pointermove', mover), { once: true });
  });
  const tecla = (e) => { if (e.key === 'Escape') { e.preventDefault(); sair(); } };
  function sair() { removeEventListener('keydown', tecla, true); caixa.remove(); aberta = null; }
  addEventListener('keydown', tecla, true);
  document.body.append(caixa); aberta = caixa; caixa.focus();

  // dados reais; o que não vier fica de fora (nada inventado)
  invoke('system_about').then((a) => {
    versao.textContent = `Versão ${a.version}`;
    linha('Sistema', [SO[a.os] || a.os, ARQ[a.arch] || a.arch].filter(Boolean).join(' · '));
    linha('Módulos', a.features?.length ? a.features.join(', ') : 'básico');
  }).catch(() => { versao.textContent = ''; });
  invoke('util_system').then((s) => {
    linha('Processador', s?.cores > 0 ? `${s.cores} núcleos` : '');
    linha('Memória', s?.mem_total > 0 ? GB(s.mem_total) : '');
    linha('Disco', s?.disk_total > 0 ? `${GB(s.disk_free)} livres de ${GB(s.disk_total)}` : '');
  }).catch(() => {});
}
