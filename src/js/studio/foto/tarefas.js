// Trabalhos pesados: rodam no Worker (trabalho.js) e, se ele não existir, na própria página.
import { FILTROS } from './filtros.js';
import './galeria.js';
import { AJUSTES } from './ajustes.js';
import { segmentar } from './segmentar.js';
import { escalar } from './costura.js';
import { aplicarCampo } from './malha.js';
export function tarefa({ tipo, id, d, w, h, v }) {
  if (tipo === 'ajuste') { AJUSTES[id].fn(v)(d); return d; } if (tipo === 'segmentar') return segmentar(d, w, h, v); if (tipo === 'costura') return escalar(d, w, h, v.w, v.h, v.p).d; if (tipo === 'campo') return aplicarCampo(d, w, h, v.c, v.w, v.h);
  return FILTROS[id].fn(d, w, h, v);
}
