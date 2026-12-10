// Gera docs/studio/inventario-<app>.md a partir do código: cada item de menu e cada ferramenta com o estado real.
// "feito" e "parcial" saem dos comandos que existem; não há lista escrita à mão. Uso: node tools/studio-inventario.mjs [--conferir]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const raiz = fileURLToPath(new URL('../', import.meta.url)), conferir = process.argv.includes('--conferir'), g = globalThis;
// os módulos do editor são de navegador: um DOM que aceita tudo basta para carregar as tabelas
const X = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === Symbol.iterator ? function* () {} : X), apply: () => X, construct: () => X, set: () => true });
Object.assign(g, { window: { __TAURI__: { core: { invoke: async () => {} }, event: { listen() {} } } }, localStorage: { getItem: () => null, setItem() {} }, document: X, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), MutationObserver: class { observe() {} }, ResizeObserver: class { observe() {} }, requestAnimationFrame: () => 0 });
const im = (p) => import(pathToFileURL(raiz + 'src/js/studio/' + p)), S = { ...(await im('shell-core.js')), ...(await im('fora.js')) };
const M = { feito: '✓', parcial: '◐', falta: '·', fora: '–' }, APPS = [['foto', 'Foto'], ['vetor', 'Vetor'], ['pagina', 'Página']], tot = []; let ruim = false;

for (const [app, nome] of APPS) {
  const { MENUS } = await im(`${app}/menus.js`), { COMANDOS } = await im(`${app}/comandos.js`), { GRUPOS } = await im(`${app}/ferramentas.js`), n = S.contarEstados(MENUS, COMANDOS), fer = GRUPOS.flat().filter((t) => t.id), prontas = fer.filter((t) => t.pronta !== false).length;
  tot.push([nome, n, prontas, fer.length]);
  const o = [`# Inventário: ${nome}`, '', `Gerado por \`node tools/studio-inventario.mjs\` a partir do código. Não edite à mão.`, '', `- Menus: ${n.total} itens: ${n.feito} feitos, ${n.parcial} parciais, ${n.falta} faltam; ${n.fora} fora do produto (não aparecem; decisão #163).`, `- Ferramentas: ${prontas} de ${fer.length}.`, '', '✓ feito · ◐ parcial (a observação diz o que falta) · “·” falta (aparece no menu, desabilitado) · “–” fora do produto (não aparece no menu; a observação diz por quê)', '', '## Ferramentas', '', '| Estado | Ferramenta | Tecla |', '| --- | --- | --- |', ...fer.map((t) => `| ${t.pronta === false ? M.falta : M.feito} | ${t.nome} | ${t.tecla || ''} |`), ''];
  const an = (l, c) => { for (const i of l) { if (i === 'sep') continue; if (Array.isArray(i.items)) { an(i.items, [...c, i.label]); continue; } if (i.dinamico) { o.push(`| ${M.feito} | ${[...c, '(lista do documento)'].join(' › ')} | | |`); continue; } const e = S.estadoItem(i, COMANDOS), k = COMANDOS[i.id]; o.push(`| ${M[e]} | ${[...c, i.label].join(' › ')} | ${(i.kbd || '').replace(/\|/g, '\\|')} | ${e === 'parcial' ? k?.nota || '' : e === 'fora' ? S.foraDoProduto(i) : ''} |`); } };
  for (const m of MENUS) { o.push(`## ${m.label}`, '', '| Estado | Item | Atalho | Observação |', '| --- | --- | --- | --- |'); an(m.items, []); o.push(''); }
  const t = o.join('\n'), f = `${raiz}docs/studio/inventario-${app}.md`; if (conferir) { if (!existsSync(f) || readFileSync(f, 'utf8') !== t) { console.error(`desatualizado: docs/studio/inventario-${app}.md`); ruim = true; } } else writeFileSync(f, t);
}
for (const [nome, n, a, b] of tot) console.log(`${nome}: ${n.feito} feitos, ${n.parcial} parciais, ${n.falta} faltam de ${n.total} (+${n.fora} fora do produto); ferramentas ${a}/${b}`);
process.exit(ruim ? 1 : 0);
