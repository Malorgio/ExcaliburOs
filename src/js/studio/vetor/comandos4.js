// Comandos do Vetor, quarta parte: coluna da mistura (substituir e inverter), Objetos no caminho, Meio-tom vetorial,
// Série de blocos vinculados, Iniciar edição global e Mostrar réguas da grade de perspectiva.
import { dialogo } from '../ui.js';
import * as C from '../caminho.js';
import * as D from './doc.js';
import { distribuir, meioTom, mesmaForma } from './aocaminho.js';

const centro = (o) => { const b = D.caixa(o); return b ? [b.x + b.w / 2, b.y + b.h / 2] : [0, 0]; };
const moverPara = (o, x, y) => { const [cx, cy] = centro(o); if (cx !== x || cy !== y) D.transformar(o, [1, 0, 0, 1, x - cx, y - cy]); };

/** Mistura com coluna: depois de calcular as etapas, põe cada uma ao longo da coluna (chamado por passos()). */
export function naColuna(g) { if (!g.esp) return; const p = distribuir(g.esp, g.filhos.length); g.filhos.forEach((o, i) => p[i] && moverPara(o, p[i].x, p[i].y)); }

export function instalar4(X, { reg, doc, ed, fim, trocar, marcar, poe, fol, passos }) {
  const mist = (A) => ed(A).filter((g) => g.mist != null), cam1 = (A) => ed(A).filter((o) => o.tipo === 'cam' && o.subs?.[0]?.p.length > 1);
  const oc = (A) => ed(A).filter((g) => g.oc);
  reg({
    'object.blend.replaceSpine': { on: (A) => mist(A).length === 1 && cam1(A).length === 1 && ed(A).length === 2, run: (A) => {
      const g = mist(A)[0], p = cam1(A)[0]; g.esp = C.copiar([p.subs[0]])[0]; D.remover(A.d, [p.id]); passos(g, g.mist); marcar(A, [g]); fim(A, 'Substituir coluna');
    } },
    'object.blend.reverseSpine': { on: (A) => mist(A).length > 0, run: (A) => {
      for (const g of mist(A)) { if (g.esp) g.esp = C.inverterSub(g.esp); else { const a = g.filhos[0], b = g.filhos[g.filhos.length - 1], [ax, ay] = centro(a), [bx, by] = centro(b); moverPara(a, bx, by); moverPara(b, ax, ay); } passos(g, g.mist); }
      fim(A, 'Inverter coluna');
    } },
    'object.objectsOnPath.attach': { nota: 'A distribuição é feita uma vez; se o caminho mudar depois, anexe de novo.', on: (A) => ed(A).length > 1 && cam1(A).length > 0, run: async (A) => {
      const l = ed(A), abertos = cam1(A).filter((o) => !o.subs[0].f), cam = abertos[abertos.length - 1] || cam1(A)[cam1(A).length - 1], objs = l.filter((o) => o !== cam);
      const v = await dialogo(A.host, { titulo: 'Objetos no caminho', ok: 'Anexar', campos: [{ k: 'gira', tipo: 'caixa', rotulo: 'Girar acompanhando o caminho', padrao: false }, { k: 'ordem', tipo: 'lista', rotulo: 'Ordem', opcoes: [['x', 'Da esquerda para a direita'], ['z', 'Do fundo para a frente']] }, { tipo: 'nota', rotulo: `${objs.length} ${objs.length === 1 ? 'objeto' : 'objetos'} em distâncias iguais ${cam.subs[0].f ? 'em volta do caminho fechado' : 'de uma ponta à outra'} do caminho ${cam.nome ? `“${cam.nome}”` : 'da frente'}.` }] }); if (!v) return;
      const ord = v.ordem === 'x' ? [...objs].sort((a, b) => centro(a)[0] - centro(b)[0]) : objs, pos = distribuir(cam.subs[0], ord.length);
      ord.forEach((o, i) => { const p = pos[i]; if (!p) return; moverPara(o, p.x, p.y); if (v.gira) D.transformar(o, C.mGirar(p.ang, p.x, p.y)); });
      const g = D.obj({ tipo: 'grupo', nome: 'Objetos no caminho', oc: { gira: !!v.gira }, filhos: [cam, ...ord].map(D.duplicar) }), t = D.achar(A.d, l[l.length - 1].id); t.l.splice(t.i + 1, 0, g); D.remover(A.d, l.map((o) => o.id)); marcar(A, [g]); fim(A, 'Objetos no caminho');
    } },
    'object.objectsOnPath.expand': { on: (A) => oc(A).length > 0, run: (A) => { for (const g of oc(A)) { delete g.oc; g.nome = 'Grupo'; } fim(A, 'Expandir objetos no caminho'); } },
    'object.vectorHalftone': { on: (A) => ed(A).length > 0, run: async (A) => {
      const l = ed(A), b = D.caixas(l, true); if (!b?.w || !b?.h) return;
      const v = await dialogo(A.host, { titulo: 'Meio-tom vetorial', campos: [{ k: 'cel', tipo: 'num', rotulo: 'Tamanho da célula', padrao: Math.max(2, Math.round(Math.min(b.w, b.h) / 40)), min: 0.5, max: 200, passo: 0.5, sufixo: 'pt' }, { k: 'ang', tipo: 'num', rotulo: 'Ângulo', padrao: 45, min: -90, max: 90, sufixo: '°' }, { k: 'k', tipo: 'faixa', rotulo: 'Tamanho do ponto', padrao: 100, min: 10, max: 200, sufixo: '%' }, { k: 'cor', tipo: 'cor', rotulo: 'Cor', padrao: '#000000' }, { k: 'manter', tipo: 'caixa', rotulo: 'Manter o original', padrao: false }] }); if (!v) return;
      try {
        const k = Math.max(0.25, Math.min(4, 8 / v.cel)), url = await A.raster(b, k, 'url', null, l), i = new Image(); i.src = url; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d'); g.drawImage(i, 0, 0);
        const P = meioTom(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, v.cel * k, v.ang, v.k / 100); if (!P.length) return A.aviso('A seleção é clara demais para dar pontos.');
        if (P.length > 60000) return A.aviso(`Daria ${P.length} pontos; aumente o tamanho da célula.`);
        const subs = P.flatMap(([x, y, r]) => C.elipse(b.x + (x - r) / k, b.y + (y - r) / k, (2 * r) / k, (2 * r) / k)), n = D.obj({ ...D.AP, tipo: 'cam', nome: 'Meio-tom', fill: v.cor, stroke: null, subs });
        if (v.manter) { const q = D.achar(A.d, l[l.length - 1].id); q.l.splice(q.i + 1, 0, n); marcar(A, [n]); } else trocar(A, l, [n]); fim(A, 'Meio-tom vetorial');
      } catch (e) { A.erro(e); }
    } },
    'select.same.linkBlockSeries': { on: (A) => ed(A).some((o) => o.tipo === 'texto' && (o.prox || o.ant)), run: (A) => {
      const todos = [...D.todos(A.d.camadas)], por = new Map(todos.map((o) => [o.id, o])), s = new Set();
      for (const o of ed(A).filter((x) => x.tipo === 'texto')) { let a = o; const vistos = new Set(); while (a.ant && por.get(a.ant) && !vistos.has(a)) { vistos.add(a); a = por.get(a.ant); } for (let q = a; q && !s.has(q); q = q.prox && por.get(q.prox)) s.add(q); }
      poe(A, [...s]);
    } },
    'select.globalEdit': { nota: 'Seleciona as cópias com a mesma forma (sem rotação); as mudanças valem para todas enquanto estiverem selecionadas.', on: (A) => ed(A).length === 1 && !ed(A)[0].filhos, run: (A) => {
      const r = ed(A)[0], igual = (o) => o.tipo === r.tipo && (o.tipo === 'cam' ? mesmaForma(o.subs, r.subs) : o.tipo === 'texto' ? o.t === r.t && o.tam === r.tam && o.fonte === r.fonte : o.tipo === 'img' ? o.src === r.src && Math.abs(o.w - r.w) < 0.01 && Math.abs(o.h - r.h) < 0.01 : false);
      const l = fol(A).filter(igual); poe(A, l.length ? l : [r]); A.aviso(`${l.length} ${l.length === 1 ? 'objeto' : 'objetos iguais'} na edição global.`);
    } },
    'perspective.grid.rulers': { on: (A) => !!A.d?.persp, ck: (A) => !!A.d?.persp?.reg, rotulo: (A) => (A.d?.persp?.reg ? 'Ocultar Réguas' : 'Mostrar Réguas'), run: (A) => { A.d.persp.reg = !A.d.persp.reg; A.palco?.pedir?.(); A.mudou(); } },
  }, doc);
}
