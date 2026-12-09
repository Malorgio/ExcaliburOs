// Motor das chamadas da Tavola: WebRTC ponto a ponto em malha (cada pessoa conecta direto com cada outra; bom até ~6).
// Áudio e vídeo vão cifrados de ponta a ponta pelo próprio WebRTC (DTLS-SRTP), sem servidor de mídia.
// Sinalização (oferta/resposta SDP, ICE já reunido) vai pelo canal Nostr cifrado (NIP-17) — nenhum serviço de terceiros.
// Servidor STUN é opcional (Ajustes da Tavola): sem ele, conecta na mesma rede ou com IPv6/NAT amigável.
import { forMe, yields } from './tavola-core.js';

const GATHER_MS = 3500; // espera o ICE reunir candidatos (sinalização não é "trickle": vai tudo numa mensagem)

export class TavolaCall extends EventTarget {
  /**
   * @param {{ id: string, mode: 'video'|'audio', me: string, send: (kind: string, to: string, text: string) => Promise<void>, iceServers: RTCIceServer[] }} o
   */
  constructor(o) {
    super();
    Object.assign(this, { id: o.id, mode: o.mode, me: o.me, send: o.send, ice: o.iceServers || [] });
    this.peers = new Map(); // npub → { pc, stream, state }
    this.local = null; this.screen = null;
    this.mic = true; this.cam = o.mode === 'video';
    this.active = false; this.started = 0;
  }

  emit() { this.dispatchEvent(new Event('update')); }

  async start() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este sistema não oferece câmera e microfone para o Excalibur.');
    try {
      this.local = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: this.mode === 'video' ? { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } : false,
      });
    } catch (e) {
      if (e?.name === 'NotAllowedError') throw new Error('Sem permissão para a câmera ou o microfone. Libere em Ajustes do Sistema › Privacidade e Segurança.');
      if (e?.name === 'NotFoundError') throw new Error(this.mode === 'video' ? 'Nenhuma câmera encontrada. Tente uma chamada de áudio.' : 'Nenhum microfone encontrado.');
      throw e;
    }
    this.active = true; this.started = Date.now();
    this.emit();
    await this.send('join', '', this.mode);
  }

  peer(npub) {
    const old = this.peers.get(npub);
    if (old) { try { old.pc.close(); } catch { /* ignora */ } }
    const pc = new RTCPeerConnection({ iceServers: this.ice, bundlePolicy: 'max-bundle' });
    const p = { pc, stream: new MediaStream(), state: 'conectando', npub };
    for (const t of this.local?.getTracks() || []) pc.addTrack(t, this.local);
    if (this.screen) this.replaceVideo(this.screen.getVideoTracks()[0], pc);
    pc.ontrack = (e) => { if (!p.stream.getTracks().includes(e.track)) p.stream.addTrack(e.track); this.emit(); };
    pc.onconnectionstatechange = () => {
      p.state = { connected: 'conectado', failed: 'falhou', disconnected: 'instável', closed: 'saiu' }[pc.connectionState] || 'conectando';
      this.emit();
    };
    this.peers.set(npub, p);
    this.emit();
    return p;
  }

  async gather(pc) {
    if (pc.iceGatheringState === 'complete') return;
    await new Promise((res) => {
      const t = setTimeout(res, GATHER_MS);
      pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
    });
  }

  async offerTo(npub) {
    const { pc } = this.peer(npub);
    await pc.setLocalDescription(await pc.createOffer());
    await this.gather(pc);
    await this.send('offer', npub, pc.localDescription.sdp);
  }

  /** Sinal vindo do canal Nostr (mensagem `chat-live` com meta.sig). */
  async onSignal(from, sig, text) {
    if (!this.active || !forMe(this.me, this.id, from, sig)) return;
    try {
      if (sig.kind === 'join') return await this.offerTo(from); // quem já está oferece a quem chegou
      if (sig.kind === 'offer') {
        const cur = this.peers.get(from);
        if (cur?.pc.signalingState === 'have-local-offer' && !yields(this.me, from)) return; // colisão: a minha vale
        const { pc } = this.peer(from);
        await pc.setRemoteDescription({ type: 'offer', sdp: text });
        await pc.setLocalDescription(await pc.createAnswer());
        await this.gather(pc);
        return await this.send('answer', from, pc.localDescription.sdp);
      }
      if (sig.kind === 'answer') {
        const p = this.peers.get(from);
        if (p?.pc.signalingState === 'have-local-offer') await p.pc.setRemoteDescription({ type: 'answer', sdp: text });
        return;
      }
      if (sig.kind === 'bye' || sig.kind === 'decline') {
        const p = this.peers.get(from);
        if (p) { try { p.pc.close(); } catch { /* ignora */ } this.peers.delete(from); }
        this.dispatchEvent(new CustomEvent('left', { detail: { npub: from, declined: sig.kind === 'decline' } }));
        this.emit();
      }
    } catch (e) {
      this.dispatchEvent(new CustomEvent('error', { detail: e }));
    }
  }

  setMic(on) { this.mic = on; this.local?.getAudioTracks().forEach((t) => { t.enabled = on; }); this.emit(); }
  setCam(on) { if (this.mode !== 'video') return; this.cam = on; this.local?.getVideoTracks().forEach((t) => { t.enabled = on; }); this.emit(); }

  replaceVideo(track, only) {
    for (const { pc } of only ? [{ pc: only }] : this.peers.values()) {
      const tr = pc.getTransceivers().find((x) => x.sender.track?.kind === 'video' || x.receiver.track?.kind === 'video');
      if (tr) tr.sender.replaceTrack(track).catch(() => {});
    }
  }

  get canShare() { return this.mode === 'video' && !!navigator.mediaDevices?.getDisplayMedia; }

  async shareScreen() {
    if (!this.canShare) throw new Error('Compartilhar a tela não está disponível nesta versão do macOS.');
    if (this.screen) return this.stopShare();
    this.screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    const t = this.screen.getVideoTracks()[0];
    t.addEventListener('ended', () => this.stopShare());
    this.replaceVideo(t);
    this.emit();
  }

  stopShare() {
    if (!this.screen) return;
    this.screen.getTracks().forEach((t) => t.stop());
    this.screen = null;
    this.replaceVideo(this.local?.getVideoTracks()[0] || null);
    this.emit();
  }

  async hangup() {
    if (!this.active) return;
    this.active = false;
    this.send('bye', '', 'bye').catch(() => {});
    for (const { pc } of this.peers.values()) { try { pc.close(); } catch { /* ignora */ } }
    this.peers.clear();
    this.stopShare();
    this.local?.getTracks().forEach((t) => t.stop()); // apaga a luz da câmera
    this.local = null;
    this.emit();
  }
}
