// Worker da Foto: filtros e ajustes longe da linha da interface. Sem rede e sem arquivos: só pixels que chegam por mensagem.
import { FILTROS } from './filtros.js';
import { AJUSTES } from './ajustes.js';
addEventListener('message', ({ data: m }) => {
  try {
    let d = m.d; if (m.tipo === 'ajuste') AJUSTES[m.id].fn(m.v)(d); else d = FILTROS[m.id].fn(d, m.w, m.h, m.v);
    postMessage({ n: m.n, d }, [d.buffer]);
  } catch (e) { postMessage({ n: m.n, erro: String(e?.message || e) }); }
});
