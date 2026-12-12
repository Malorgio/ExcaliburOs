// Worker da Foto: filtros, ajustes e seleções automáticas longe da linha da interface. Sem rede e sem arquivos.
import { tarefa } from './tarefas.js';
addEventListener('message', ({ data: m }) => { try { const d = tarefa(m); postMessage({ n: m.n, d }, Array.isArray(d) ? d.map((x) => x.buffer) : [d.buffer]); } catch (e) { postMessage({ n: m.n, erro: String(e?.message || e) }); } });
