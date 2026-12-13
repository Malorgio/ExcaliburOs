// Liga o player ao miniplayer (decisão #256). Música: janelinha sempre à frente (taliesin_mini.rs). Vídeo: imagem sobre
// imagem do próprio macOS, que também fica à frente de tudo. Abre sozinho ao minimizar o Taliesin, ou o Excalibur, com algo
// tocando (desligável no menu) e fecha ao voltar. Sem relógio próprio: a posição segue o `timeupdate`.
import { invoke, listen } from '../api.js';
import { toast, errMsg } from '../util.js';
import { decidirMini } from './taliesin-core.js';
import * as wm from '../windows/wm.js';

const CORES = ['--ac', '--ac-text'];

/** `janela()`: o elemento da janela do Taliesin; `atual()`: {titulo, sub, capa, video: bool} ou null; `acoes`: alternar, irPara(passo), mostrar. */
export function criarMini({ video, janela, atual, varios, acoes, auto }) {
  let aberto = false, sozinho = false, antes = false, ultimo = 0, unl = null, vivo = true;
  const minimizado = () => !!janela()?.classList.contains('min');
  const estado = () => {
    const x = atual(), c = getComputedStyle(document.documentElement);
    return { titulo: x?.titulo || '', sub: x?.sub || '', capa: x?.capa || '', pausado: video.paused, varios: varios(), t: video.currentTime || 0, dur: Number.isFinite(video.duration) ? video.duration : 0,
      tema: document.documentElement.dataset.theme, cores: Object.fromEntries(CORES.map((k) => [k, c.getPropertyValue(k).trim()])) };
  };
  const mandar = () => { if (aberto) invoke('tl_mini_estado', { estado: estado() }).catch(() => {}); };
  async function fechar() {
    if (document.pictureInPictureElement === video) document.exitPictureInPicture().catch(() => {});
    if (aberto) { aberto = false; await invoke('tl_mini_fechar').catch(() => {}); }
  }
  async function abrir({ porConta = false, seMinimizada = false } = {}) {
    const x = atual();
    if (!x) return false;
    if (x.video) {
      if (document.pictureInPictureElement === video) return true;
      try { await video.requestPictureInPicture(); sozinho = porConta; return true; } catch { if (!porConta) toast('Imagem sobre imagem não está disponível para este vídeo.', true); return false; }
    }
    try { aberto = await invoke('tl_mini_abrir', { estado: estado(), seMinimizada }); sozinho = porConta; if (aberto && !vivo) await fechar(); } catch (e) { if (!porConta) toast(errMsg(e), true); }
    return aberto;
  }
  const noPip = () => document.pictureInPictureElement === video;
  function conferir() {
    const escondido = minimizado();
    const d = decidirMini({ escondido, antes, tocando: !video.paused && !!atual(), aberto: aberto || noPip(), sozinho, auto: auto() });
    antes = escondido;
    if (d === 'abrir') abrir({ porConta: true }); else if (d === 'fechar') fechar();
  }
  // Excalibur minimizado: a animação leva um instante até o sistema responder que a janela está minimizada
  let t = 0;
  const aoVer = () => {
    clearTimeout(t);
    if (!document.hidden) { if (aberto && sozinho && !minimizado()) fechar(); return; }
    if (!video.paused && auto() && !aberto && !atual()?.video) t = setTimeout(() => abrir({ porConta: true, seMinimizada: true }), 600);
  };
  const aoTempo = () => { if (aberto && Date.now() - ultimo > 900) { ultimo = Date.now(); mandar(); } };
  wm.bus.addEventListener('change', conferir); document.addEventListener('visibilitychange', aoVer);
  for (const e of ['play', 'pause', 'durationchange', 'seeked']) video.addEventListener(e, mandar);
  video.addEventListener('timeupdate', aoTempo);
  listen('tl-mini', ({ payload: p }) => {
    if (!vivo || !p) return;
    if (p.acao === 'alternar') acoes.alternar();
    else if (p.acao === 'anterior') acoes.irPara(-1);
    else if (p.acao === 'proximo') acoes.irPara(1);
    else if (p.acao === 'posicao' && video.duration) video.currentTime = Math.min(1, Math.max(0, p.valor || 0)) * video.duration;
    else if (p.acao === 'fechar') aberto = false;
    else if (p.acao === 'expandir') { aberto = false; acoes.mostrar(); }
  }).then((u) => { if (vivo) unl = u; else u?.(); }).catch(() => {});
  return {
    mandar, abrir, aberto: () => aberto || noPip(), alternar: () => (aberto || noPip() ? fechar() : abrir()),
    parar: () => { vivo = false; clearTimeout(t); unl?.(); wm.bus.removeEventListener('change', conferir); document.removeEventListener('visibilitychange', aoVer); return fechar(); },
  };
}
